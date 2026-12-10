import { and, desc, eq, lt, or, sql } from "drizzle-orm";
import type { Transaction } from "../../../shared/contracts/transaction";
import type { Database } from "../../infrastructure/db/client";
import { transactions, type TransactionRow } from "../../infrastructure/db/schema";
import { createD1CategoryBulk } from "../categories/category.bulk.d1";
import type { NewVerifiedTransaction, TransactionStorage } from "./transaction.storage";

function toTransaction(row: TransactionRow): Transaction {
  return {
    id: row.id,
    source: row.source as Transaction["source"],
    status: row.status as Transaction["status"],
    kind: row.kind as Transaction["kind"],
    amountRial: row.amountRial,
    occurredAt: row.occurredAt,
    sourceDateText: row.sourceDateText,
    dateWasInferred: row.dateWasInferred,
    bankId: row.bankId,
    accountId: row.accountId,
    balanceAfterRial: row.balanceAfterRial,
    bankDescription: row.bankDescription,
    userNote: row.userNote,
    categoryId: row.categoryId,
    categorySource: row.categorySource,
    categoryAssignedAt: row.categoryAssignedAt,
    originalMessage: row.originalMessage,
  };
}

function assignment(categoryId: string | null | undefined) {
  if (categoryId === undefined) return {};
  return { categoryId, categorySource: "manual" as const, categoryAssignedAt: new Date().toISOString() };
}

function isUniqueViolation(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return /unique constraint|constraint failed|constraint/i.test(message);
}

// D1 adapter behind the transaction persistence seam. Identity is closed over
// here, so no route or domain module needs the user id or a Drizzle handle.
export function createD1TransactionStorage(db: Database, userId: string): TransactionStorage {
  const verifiedById = (id: string) => and(eq(transactions.id, id), eq(transactions.userId, userId), eq(transactions.status, "verified"));
  return {
    categoryBulk: createD1CategoryBulk(db, userId),
    createDraft: async (draft) => {
      try {
        await db.insert(transactions).values({
          id: draft.id,
          userId,
          source: draft.source,
          status: "needs_review",
          kind: draft.kind,
          amountRial: draft.amountRial,
          occurredAt: draft.occurredAt,
          sourceDateText: draft.sourceDateText,
          dateWasInferred: draft.dateWasInferred,
          bankId: draft.bankId,
          accountId: draft.accountId,
          balanceAfterRial: draft.balanceAfterRial,
          originalMessage: draft.originalMessage,
          fingerprint: draft.fingerprint,
          extractionMeta: draft.extractionMeta,
          createdAt: new Date().toISOString(),
        });
        return { status: "created", id: draft.id };
      } catch (error) {
        if (isUniqueViolation(error)) return { status: "duplicate" };
        throw error;
      }
    },
    createVerified: async (transaction: NewVerifiedTransaction) => {
      await db.insert(transactions).values({
        id: transaction.id,
        userId,
        source: transaction.source,
        status: "verified",
        kind: transaction.kind,
        amountRial: transaction.amountRial,
        occurredAt: transaction.occurredAt,
        sourceDateText: transaction.sourceDateText ?? null,
        dateWasInferred: transaction.dateWasInferred ?? false,
        bankId: transaction.bankId ?? null,
        accountId: transaction.accountId ?? null,
        balanceAfterRial: transaction.balanceAfterRial ?? null,
        bankDescription: transaction.bankDescription ?? null,
        userNote: transaction.userNote,
        ...assignment(transaction.categoryId),
        originalMessage: transaction.originalMessage ?? null,
        createdAt: transaction.createdAt,
        verifiedAt: transaction.verifiedAt,
      });
    },
    listDrafts: async () =>
      (await db
        .select()
        .from(transactions)
        .where(and(eq(transactions.userId, userId), eq(transactions.status, "needs_review")))
        .orderBy(desc(transactions.createdAt))).map(toTransaction),
    listVerified: async () =>
      (await db
        .select()
        .from(transactions)
        .where(and(eq(transactions.userId, userId), eq(transactions.status, "verified")))
        .orderBy(desc(transactions.occurredAt))).map(toTransaction),
    listRecentCategoryIds: async (categoryIds, limit) => {
      if (categoryIds.length === 0) return [];
      const appliedAt = sql<string>`max(coalesce(${transactions.categoryAssignedAt},${transactions.occurredAt}))`;
      const rows = await db.select({ id: transactions.categoryId }).from(transactions)
        .where(and(eq(transactions.userId, userId), eq(transactions.status, "verified"),
          sql`${transactions.categoryId} in (select value from json_each(${JSON.stringify(categoryIds)}))`))
        .groupBy(transactions.categoryId).orderBy(desc(appliedAt), transactions.categoryId).limit(limit);
      return rows.flatMap(({ id }) => id ? [id] : []);
    },
    listVerifiedPage: async ({ limit, after }) => {
      const scope = and(eq(transactions.userId, userId), eq(transactions.status, "verified"));
      const where = after
        ? and(scope, or(
            lt(transactions.occurredAt, after.occurredAt),
            and(eq(transactions.occurredAt, after.occurredAt), lt(transactions.id, after.id)),
          ))
        : scope;
      return (await db.select().from(transactions).where(where).orderBy(desc(transactions.occurredAt), desc(transactions.id)).limit(limit)).map(toTransaction);
    },
    verify: async (id, correction) => {
      const update: Record<string, unknown> = {
        kind: correction.kind,
        amountRial: correction.amountRial,
        userNote: correction.userNote,
        status: "verified",
        verifiedAt: new Date().toISOString(),
        ...assignment(correction.categoryId),
      };
      if (correction.occurredAt != null) update.occurredAt = correction.occurredAt;
      const rows = await db
        .update(transactions)
        .set(update)
        .where(and(eq(transactions.id, id), eq(transactions.userId, userId), eq(transactions.status, "needs_review")))
        .returning({ id: transactions.id });
      return rows.length > 0;
    },
    reject: async (id) => {
      const rows = await db
        .update(transactions)
        .set({ status: "rejected" })
        .where(and(eq(transactions.id, id), eq(transactions.userId, userId), eq(transactions.status, "needs_review")))
        .returning({ id: transactions.id });
      return rows.length > 0;
    },
    updateVerified: async (id, correction) => {
      const rows = await db
        .update(transactions)
        .set({ kind: correction.kind, amountRial: correction.amountRial, userNote: correction.userNote, occurredAt: correction.occurredAt, ...assignment(correction.categoryId) })
        .where(and(eq(transactions.id, id), eq(transactions.userId, userId), eq(transactions.status, "verified")))
        .returning({ id: transactions.id });
      return rows.length > 0;
    },
    getVerifiedKind: async (id) => {
      const [row] = await db.select({ kind: transactions.kind }).from(transactions).where(verifiedById(id)).limit(1);
      return (row?.kind as Transaction["kind"] | undefined) ?? null;
    },
    setVerifiedCategory: async (id, expectedKind, categoryId) => {
      const now = new Date().toISOString();
      try {
        const rows = await db.update(transactions)
          .set({
            categoryId,
            categorySource: "manual",
            categoryAssignedAt: sql`case when ${transactions.categoryId} is ${categoryId} and ${transactions.categorySource} = 'manual'
              then ${transactions.categoryAssignedAt} else ${now} end`,
          })
          .where(and(verifiedById(id), eq(transactions.kind, expectedKind)))
          .returning({ id: transactions.id });
        return rows.length > 0;
      } catch (error) {
        // The category can be archived between the application check and the write.
        const cause = error instanceof Error ? error.cause : null;
        if ([error, cause].some((item) => item instanceof Error && item.message.includes("invalid_transaction_category"))) return false;
        throw error;
      }
    },
    deleteVerified: async (id) => {
      const rows = await db
        .delete(transactions)
        .where(and(eq(transactions.id, id), eq(transactions.userId, userId), eq(transactions.status, "verified")))
        .returning({ id: transactions.id });
      return rows.length > 0;
    },
  };
}
