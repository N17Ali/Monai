import { and, eq, exists, isNull } from "drizzle-orm";
import type { Database } from "../../infrastructure/db/client";
import { accounts, accountAliases, accountMerges, balanceSnapshots, reconciliationReviews, transactions } from "../../infrastructure/db/schema";
import type { AccountStorage } from "./accounts.storage";

export function createD1AccountStorage(db: Database, userId: string): AccountStorage {
  const owns = (id: string) => and(eq(accounts.userId, userId), eq(accounts.id, id));
  const listMerges = async () => (await db.select().from(accountMerges).where(eq(accountMerges.userId, userId)))
    .map(({ userId: _userId, ...entry }) => entry);
  return {
    listMerges,
    merge: async (record) => {
      try {
        return (await db.insert(accountMerges).values({ ...record, userId }).onConflictDoNothing().returning({ id: accountMerges.id })).length > 0;
      } catch (error) {
        const cause = error instanceof Error ? error.cause ?? error : error;
        if (String(cause).includes("invalid account merge")) return false;
        throw error;
      }
    },
    listAliases: async () => (await db.select().from(accountAliases).where(eq(accountAliases.userId, userId)))
      .map(({ userId: _userId, ...entry }) => entry),
    confirmAlias: async (entry, extractedAccountId) => {
      try {
        const mine = db.select({ id: accountAliases.id }).from(accountAliases).where(and(
          eq(accountAliases.userId, userId), eq(accountAliases.bankId, entry.bankId),
          eq(accountAliases.identifierKey, entry.identifierKey), eq(accountAliases.accountRef, entry.accountRef),
        ));
        const [, changed, confirmed] = await db.batch([
          db.insert(accountAliases).values({ ...entry, userId }).onConflictDoNothing(),
          db.update(transactions).set({ accountRef: entry.accountRef }).where(and(
            eq(transactions.userId, userId), eq(transactions.status, "verified"), isNull(transactions.accountRef),
            eq(transactions.bankId, entry.bankId), eq(transactions.accountId, extractedAccountId), exists(mine),
          )),
          mine,
        ]);
        if (confirmed.length === 0) return null;
        return changed.meta.changes ?? 0;
      } catch (error) {
        const cause = error instanceof Error ? error.cause ?? error : error;
        if (/invalid account alias|invalid account reference/.test(String(cause))) return null;
        throw error;
      }
    },
    listReviews: async (accountRef) => (await db.select().from(reconciliationReviews).where(and(
      eq(reconciliationReviews.userId, userId), eq(reconciliationReviews.accountRef, accountRef),
    ))).map(({ userId: _userId, ...review }) => review),
    saveReview: async (review) => {
      const { caseVersion, status, note, updatedAt } = review;
      await db.insert(reconciliationReviews).values({ ...review, userId }).onConflictDoUpdate({
        target: [reconciliationReviews.userId, reconciliationReviews.accountRef, reconciliationReviews.fromSnapshotId, reconciliationReviews.toSnapshotId],
        set: { caseVersion, status, note, updatedAt },
      });
    },
    list: async () => {
      const [rows, records] = await Promise.all([db.select().from(accounts).where(eq(accounts.userId, userId)), listMerges()]);
      const destinations = new Map(records.map((record) => [record.sourceAccountRef, record.targetAccountRef]));
      return rows.map(({ userId: _userId, ...account }) => {
        const target = destinations.get(account.id);
        return target ? { ...account, mergedIntoAccountRef: target } : account;
      });
    },
    listSnapshots: async () => (await db.select().from(balanceSnapshots).where(eq(balanceSnapshots.userId, userId)))
      .map(({ userId: _userId, ...snapshot }) => snapshot),
    create: async (account, opening) => {
      const insert = db.insert(accounts).values({ ...account, userId });
      if (opening) {
        await db.batch([insert, db.insert(balanceSnapshots).values({ ...opening, userId })]);
      } else {
        await insert;
      }
    },
    update: async (id, patch) => {
      if (!Object.keys(patch).length) return (await db.select({ id: accounts.id }).from(accounts).where(owns(id))).length > 0;
      try {
        return (await db.update(accounts).set(patch).where(owns(id)).returning({ id: accounts.id })).length > 0;
      } catch (error) {
        const cause = error instanceof Error ? error.cause ?? error : error;
        if (String(cause).includes("merged account must stay archived")) return false;
        throw error;
      }
    },
    addSnapshot: async (snapshot) => {
      if (!(await db.select({ id: accounts.id }).from(accounts).where(owns(snapshot.accountRef))).length) return false;
      const inserted = await db.insert(balanceSnapshots).values({ ...snapshot, userId }).onConflictDoNothing().returning({ id: balanceSnapshots.id });
      return inserted.length > 0;
    },
  };
}
