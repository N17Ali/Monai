import type { Database } from "../../infrastructure/db/client";
import { bulkCandidates, bulkLifetimeMs, bulkReviewWindow, previewResult, type BulkOperation } from "./category.bulk";
import type { CategoryBulkStorage } from "../transactions/transaction.storage";
import type { Transaction } from "../../../shared/contracts/transaction";

export function createD1CategoryBulk(db: Database, userId: string): CategoryBulkStorage {
  const stmt = (sql: string, ...params: (number | string)[]) => db.$client.prepare(sql).bind(userId, ...params);
  async function get(token: string) {
    const { results } = await stmt(
      "SELECT id AS token,target_category_id AS categoryId,kind,state,expires_at AS expiresAt FROM category_bulk_operations WHERE user_id=?1 AND id=?2",
      token,
    ).all<BulkOperation>();
    return results[0] ?? null;
  }
  return {
    get,
    preview: async (cue, categoryId, now) => {
      const { results } = await stmt(
        `SELECT id,kind,status,category_id AS categoryId,user_note AS userNote,amount_rial AS amountRial,category_revision AS revision
        FROM transactions WHERE user_id=?1 AND status='verified' ORDER BY occurred_at DESC,id DESC LIMIT ?2`,
        bulkReviewWindow,
      ).all<Pick<Transaction, "id" | "kind" | "status" | "categoryId" | "userNote" | "amountRial"> & { revision: number }>();
      const selection = bulkCandidates(results, cue);
      if (!selection.entries.length) return previewResult(null, selection);
      const operation = { token: crypto.randomUUID(), categoryId, kind: cue.kind, state: "previewed" as const, expiresAt: now + bulkLifetimeMs };
      await db.$client.batch([
        stmt("DELETE FROM category_bulk_operations WHERE user_id=?1 AND id IN (SELECT id FROM category_bulk_operations WHERE user_id=?1 AND expires_at<?2 LIMIT 100)", now - 86_400_000),
        stmt(
          "INSERT INTO category_bulk_operations(user_id,id,target_category_id,kind,entries,state,expires_at,changed_at) VALUES(?1,?2,?3,?4,?5,'previewed',?6,?7)",
          operation.token, categoryId, cue.kind, JSON.stringify(selection.entries), operation.expiresAt, new Date(now).toISOString(),
        ),
      ]);
      return previewResult(operation, selection);
    },
    transition: async (operation, action, now) => {
      const next = action === "apply" ? "applied" : "undone";
      const previous = action === "apply" ? "previewed" : "applied";
      try {
        const update = await stmt(
          "UPDATE category_bulk_operations SET state=?3,expires_at=?4,changed_at=?5 WHERE user_id=?1 AND id=?2 AND state=?6 AND expires_at>=?7",
          operation.token, next, action === "apply" ? now + bulkLifetimeMs : operation.expiresAt, new Date(now).toISOString(), previous, now,
        ).run();
        return update.meta.changes === 1 || (await get(operation.token))?.state === next;
      } catch (error) {
        const cause = error instanceof Error ? error.cause : null;
        if ([error, cause].some((item) => item instanceof Error &&
          /stale_category_bulk|invalid_transaction_category/.test(item.message))) return false;
        throw error;
      }
    },
  };
}
