import { createAccountSchema, createSnapshotSchema, updateAccountSchema } from "../../../shared/contracts/accounts";
import type { Account, AccountSnapshot } from "../../../shared/contracts/accounts";
import { withLegacyBalances } from "../../../shared/parsing/balance";
import { json, parseJson } from "../../shared/http";
import type { TransactionStorage } from "../transactions/transaction.storage";
import type { AccountStorage } from "./accounts.storage";
import { projectAccounts, projectAccountHistory, reconcileAccount } from "./ledger";

export function createAccountRoutes(accounts: AccountStorage, transactions: TransactionStorage) {
  const notFound = () => json({ error: "حساب پیدا نشد" }, { status: 404 });
  const listLedger = () => Promise.all([accounts.list(), accounts.listSnapshots(), transactions.listVerified()]);
  return async function accountRoutes(request: Request, path: string): Promise<Response | null> {
    if (path === "/api/accounts" && request.method === "GET") {
      const [list, snapshots, ledger] = await listLedger();
      const observed = withLegacyBalances(ledger);
      return json({
        ...projectAccounts(list, snapshots, observed),
        ...(new URL(request.url).searchParams.has("history") ? { history: projectAccountHistory(list, snapshots, observed) } : {}),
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
    if (request.method === "GET" && action === "reconciliation") {
      const [list, snapshots, ledger] = await listLedger();
      if (!list.some((item) => item.id === id)) return notFound();
      return json({ cases: reconcileAccount(id, snapshots, withLegacyBalances(ledger)) });
    }
    return null;
  };
}
