import { createAccountSchema, createSnapshotSchema, reconciliationReviewSchema, updateAccountSchema } from "../../../shared/contracts/accounts";
import type { Account, AccountSnapshot, ReconciliationCase } from "../../../shared/contracts/accounts";
import type { Transaction } from "../../../shared/contracts/transaction";
import { summarizeBalances, withLegacyBalances } from "../../../shared/parsing/balance";
import { json, parseJson } from "../../shared/http";
import type { TransactionStorage } from "../transactions/transaction.storage";
import type { AccountStorage } from "./accounts.storage";
import { projectAccounts, projectAccountHistory, reconcileAccount } from "./ledger";

async function caseVersion(item: ReconciliationCase, transactions: ReadonlyMap<string, Transaction>) {
  const resolvedLegs = item.transactionIds.map((id) => {
    const tx = transactions.get(id);
    return [id, tx?.kind, tx?.amountRial, tx?.occurredAt, tx?.smsObservedAt, tx?.dateWasInferred];
  });
  const data = new TextEncoder().encode(JSON.stringify([item, resolvedLegs]));
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  return Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function createAccountRoutes(accounts: AccountStorage, transactions: TransactionStorage, ledgerEnabled = true) {
  const notFound = () => json({ error: "حساب پیدا نشد" }, { status: 404 });
  const listLedger = () => Promise.all([accounts.list(), accounts.listSnapshots(), transactions.listVerified()]);
  return async function accountRoutes(request: Request, path: string): Promise<Response | null> {
    if (path === "/api/accounts" && request.method === "GET") {
      const [list, snapshots, ledger] = await listLedger();
      const observed = withLegacyBalances(ledger);
      const options = new URL(request.url).searchParams;
      const projection = projectAccounts(list, snapshots, observed);
      return json({
        ...projection,
        ...(!ledgerEnabled ? { ledgerEnabled } : {}),
        ...(options.has("history") ? { history: projectAccountHistory(list, snapshots, observed) } : {}),
        ...(options.has("comparison") ? { comparison: {
          legacyTotalRial: summarizeBalances(observed).totalRial,
          ledgerTotalRial: projection.totalRial,
          unassignedTransactionCount: projection.unassignedTransactionCount,
          incompleteAccountCount: projection.incompleteAccountIds.length,
        } } : {}),
      });
    }
    if (path === "/api/accounts" && request.method === "POST") {
      const { opening, ...fields } = await parseJson(request, createAccountSchema);
      const account: Account = { ...fields, id: crypto.randomUUID(), createdAt: new Date().toISOString(), status: "active", currency: "IRR" };
      const snapshot: AccountSnapshot | undefined = opening && {
        ...opening, observedAt: new Date(opening.observedAt).toISOString(),
        id: crypto.randomUUID(), accountRef: account.id, source: "opening", quality: "verified", sourceTransactionId: null, note: null,
      };
      await accounts.create(account, snapshot);
      return json({ account }, { status: 201 });
    }
    const match = /^\/api\/accounts\/([^/]+)(?:\/(snapshots|reconciliation))?$/.exec(path);
    if (!match) return null;
    const [, id, action] = match;
    if (request.method === "PATCH" && !action) {
      const patch = await parseJson(request, updateAccountSchema);
      return (await accounts.update(id, patch)) ? json({ id }) : notFound();
    }
    if (request.method === "POST" && action === "snapshots") {
      if (!(await accounts.list()).some((account) => account.id === id)) return notFound();
      const input = await parseJson(request, createSnapshotSchema);
      const snapshot: AccountSnapshot = {
        ...input, observedAt: new Date(input.observedAt).toISOString(), id: crypto.randomUUID(),
        accountRef: id, quality: "verified", sourceTransactionId: null,
      };
      return await accounts.addSnapshot(snapshot)
        ? json({ snapshot }, { status: 201 })
        : json({ error: "مانده آغازین قبلاً ثبت شده است" }, { status: 409 });
    }
    if (action === "reconciliation" && (request.method === "GET" || request.method === "PATCH")) {
      const [list, snapshots, ledger] = await listLedger();
      if (!list.some((item) => item.id === id)) return notFound();
      const observed = withLegacyBalances(ledger);
      const byId = new Map(observed.map((item) => [item.id, item]));
      const cases = reconcileAccount(id, snapshots, observed, list);
      if (request.method === "PATCH") {
        const input = await parseJson(request, reconciliationReviewSchema);
        const item = cases.find((entry) => entry.fromSnapshotId === input.fromSnapshotId && entry.toSnapshotId === input.toSnapshotId);
        if (!item || await caseVersion(item, byId) !== input.caseVersion) {
          return json({ error: "مغایرت تغییر کرده است. جزئیات را دوباره بررسی کنید." }, { status: 409 });
        }
        const review = { ...input, accountRef: id, updatedAt: new Date().toISOString() };
        await accounts.saveReview(review);
        return json({ review });
      }
      const reviews = new Map((await accounts.listReviews(id)).map((item) => [item.caseVersion, item]));
      return json({ cases: await Promise.all(cases.map(async (item) => {
        const version = await caseVersion(item, byId);
        return { ...item, caseVersion: version, review: reviews.get(version) ?? null };
      })) });
    }
    return null;
  };
}
