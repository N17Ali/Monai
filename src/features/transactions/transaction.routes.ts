import { manualTransactionSchema, verifiedTransactionUpdateSchema, type Transaction } from "../../../shared/contracts/transaction";
import { tomanToRial } from "../../../shared/money";
import { withLegacyBalances } from "../../../shared/parsing/balance";
import { json, parseJson } from "../../shared/http";
import { requireActiveAccount, type AccountStorage } from "../accounts/accounts.storage";
import type { TransactionStorage } from "./transaction.storage";

const MAX_PAGE_SIZE = 100;

function publicTransactions(transactions: Transaction[]) {
  return withLegacyBalances(transactions).map(({ originalMessage: _originalMessage, ...transaction }) => transaction);
}

export function transactionsCursor(transaction: { occurredAt: string; id: string }) {
  return `${transaction.occurredAt}|${transaction.id}`;
}

// Transaction HTTP module. The storage port is injected, so the Worker and the
// Vite dev server run the same route logic over different adapters.
export function createTransactionRoutes(storage: TransactionStorage, accounts?: AccountStorage) {
  return async function transactionRoutes(request: Request, path: string): Promise<Response | null> {
    if (path === "/api/transactions" && request.method === "GET") {
      const params = new URL(request.url).searchParams;
      const limitParam = params.get("limit");
      const limit = limitParam == null ? MAX_PAGE_SIZE : Number(limitParam);
      if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) return json({ error: "اندازه صفحه معتبر نیست" }, { status: 400 });
      const cursor = params.get("cursor");
      let after: { occurredAt: string; id: string } | undefined;
      if (cursor != null) {
        const separator = cursor.indexOf("|");
        if (separator <= 0 || separator === cursor.length - 1) return json({ error: "پارامتر صفحه‌بندی معتبر نیست" }, { status: 400 });
        after = { occurredAt: cursor.slice(0, separator), id: cursor.slice(separator + 1) };
      }
      const rows = await storage.listVerifiedPage({ limit, after });
      const last = rows.at(-1);
      return json({ transactions: publicTransactions(rows), nextCursor: rows.length === limit && last ? transactionsCursor(last) : null });
    }
    if (path === "/api/transactions/manual" && request.method === "POST") {
      const input = await parseJson(request, manualTransactionSchema);
      await requireActiveAccount(accounts, input.accountRef);
      const now = new Date(input.occurredAt).toISOString();
      const id = crypto.randomUUID();
      await storage.createVerified({ id, source: "manual", kind: input.kind, amountRial: tomanToRial(input.amountToman), occurredAt: now, userNote: input.note || null, createdAt: now, verifiedAt: now, accountRef: input.accountRef });
      return json({ status: "verified", id }, { status: 201 });
    }
    const transactionMatch = path.match(/^\/api\/transactions\/([^/]+)$/);
    if (transactionMatch && request.method === "PATCH") {
      const id = decodeURIComponent(transactionMatch[1]);
      const input = await parseJson(request, verifiedTransactionUpdateSchema);
      await requireActiveAccount(accounts, input.accountRef);
      const updated = await storage.updateVerified(id, {
        kind: input.kind,
        amountRial: tomanToRial(input.amountToman),
        userNote: input.note || null,
        occurredAt: new Date(input.occurredAt).toISOString(),
        ...(input.accountRef !== undefined ? { accountRef: input.accountRef } : {}),
      });
      return updated ? json({ status: "updated", id }) : json({ error: "تراکنش پیدا نشد" }, { status: 404 });
    }
    if (transactionMatch && request.method === "DELETE") {
      const id = decodeURIComponent(transactionMatch[1]);
      const deleted = await storage.deleteVerified(id);
      return deleted ? json({ status: "deleted", id }) : json({ error: "تراکنش پیدا نشد" }, { status: 404 });
    }
    return null;
  };
}
