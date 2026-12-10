import { createTransferSchema, matchTransferSchema } from "../../../shared/contracts/accounts";
import type { Account, TransferLink } from "../../../shared/contracts/accounts";
import type { Transaction } from "../../../shared/contracts/transaction";
import { json, parseJson } from "../../shared/http";
import type { NewVerifiedTransaction, TransactionStorage } from "../transactions/transaction.storage";
import { requireActiveAccount, type AccountStorage } from "./accounts.storage";

const transferWindowMs = 10 * 60 * 1000;

function canonicalAccount(id: string | null | undefined, accounts: Account[]) {
  let account = accounts.find((item) => item.id === id);
  while (account?.mergedIntoAccountRef) {
    const parent = account.mergedIntoAccountRef;
    account = accounts.find((item) => item.id === parent);
  }
  return account;
}

export function isCandidate(out: Transaction, incoming: Transaction, accounts: Account[]) {
  const outgoingAccount = canonicalAccount(out.accountRef, accounts);
  const incomingAccount = canonicalAccount(incoming.accountRef, accounts);
  return outgoingAccount !== undefined && incomingAccount !== undefined && outgoingAccount.id !== incomingAccount.id &&
    (out.kind === "transfer_out" || (out.kind === "cash_withdrawal" && incomingAccount.type === "cash")) &&
    incoming.kind === "transfer_in" && out.amountRial > 0 && out.amountRial === incoming.amountRial &&
    !out.dateWasInferred && !incoming.dateWasInferred &&
    Math.abs(Date.parse(out.occurredAt) - Date.parse(incoming.occurredAt)) <= transferWindowMs;
}

export function listTransferSuggestions(
  ledger: Transaction[], accounts: Account[], links: TransferLink[], amountRial: number | undefined, limit: number,
) {
  const claimed = new Set(links.flatMap((link) => [link.outTxId, link.inTxId]));
  const incomingByAmount = new Map<number, Transaction[]>();
  const available = ledger.filter((item) => item.status === "verified" && !claimed.has(item.id) &&
    (amountRial === undefined || item.amountRial === amountRial) && !item.dateWasInferred);
  for (const item of available) {
    if (item.kind !== "transfer_in") continue;
    const bucket = incomingByAmount.get(item.amountRial) ?? [];
    bucket.push(item);
    incomingByAmount.set(item.amountRial, bucket);
  }
  const candidates: Array<{ out: Transaction; incoming: Transaction }> = [];
  for (const out of available) {
    if (out.kind !== "transfer_out" && out.kind !== "cash_withdrawal") continue;
    for (const incoming of incomingByAmount.get(out.amountRial) ?? []) {
      if (!isCandidate(out, incoming, accounts)) continue;
      candidates.push({ out, incoming });
      if (candidates.length === limit) return candidates;
    }
  }
  return candidates;
}

export function createTransferRoutes(accounts: AccountStorage, transactions: TransactionStorage) {
  return async function transferRoutes(request: Request, path: string): Promise<Response | null> {
    if (path === "/api/transfers" && request.method === "GET" && transactions.listTransferLinks) {
      return json({ links: await transactions.listTransferLinks() });
    }
    if (path === "/api/transfers" && request.method === "POST" && transactions.createTransfer) {
      const input = await parseJson(request, createTransferSchema);
      await Promise.all([requireActiveAccount(accounts, input.fromAccountRef), requireActiveAccount(accounts, input.toAccountRef)]);
      const occurredAt = new Date(input.occurredAt).toISOString();
      const now = new Date().toISOString();
      const outTxId = crypto.randomUUID();
      const inTxId = crypto.randomUUID();
      const feeTxId = input.feeRial ? crypto.randomUUID() : null;
      const common = { source: "manual", occurredAt, createdAt: now, verifiedAt: now, userNote: input.note || null } as const;
      const legs: [NewVerifiedTransaction, NewVerifiedTransaction, ...NewVerifiedTransaction[]] = [
        { ...common, id: outTxId, kind: "transfer_out", accountRef: input.fromAccountRef, amountRial: input.amountRial },
        { ...common, id: inTxId, kind: "transfer_in", accountRef: input.toAccountRef, amountRial: input.amountRial },
      ];
      if (feeTxId) legs.push({ ...common, id: feeTxId, kind: "fee", accountRef: input.fromAccountRef, amountRial: input.feeRial });
      const link = { id: crypto.randomUUID(), createdAt: now, outTxId, inTxId, feeTxId };
      await transactions.createTransfer(link, legs);
      return json({ link }, { status: 201 });
    }
    if (path === "/api/transfers/match" && transactions.matchTransfer && transactions.listTransferLinks) {
      const [ledger, links, list] = await Promise.all([transactions.listVerified(), transactions.listTransferLinks(), accounts.list()]);
      const claimed = new Set(links.flatMap((link) => [link.outTxId, link.inTxId]));
      const available = ledger.filter((item) => !claimed.has(item.id));
      if (request.method === "GET") {
        const out = available.find((item) => item.id === new URL(request.url).searchParams.get("outTxId"));
        return json({
          candidates: out ? available.filter((item) => isCandidate(out, item, list)).map((item) => ({
            outTxId: out.id, inTxId: item.id, accountRef: item.accountRef, occurredAt: item.occurredAt, amountRial: item.amountRial,
          })) : [],
        });
      }
      if (request.method === "POST") {
        const input = await parseJson(request, matchTransferSchema);
        const out = available.find((item) => item.id === input.outTxId);
        const incoming = available.find((item) => item.id === input.inTxId);
        const link: TransferLink = { ...input, id: crypto.randomUUID(), feeTxId: null, createdAt: new Date().toISOString() };
        if (out && incoming && isCandidate(out, incoming, list) && await transactions.matchTransfer(link)) {
          return json({ link }, { status: 201 });
        }
        return json({ error: "تطبیق انتقال در دسترس نیست" }, { status: 409 });
      }
    }
    const match = /^\/api\/transfers\/([^/]+)\/link$/.exec(path);
    if (match && request.method === "DELETE" && transactions.unlinkTransfer) {
      return await transactions.unlinkTransfer(match[1]) ? json({ id: match[1] }) : json({ error: "ارتباط انتقال پیدا نشد" }, { status: 404 });
    }
    return null;
  };
}
