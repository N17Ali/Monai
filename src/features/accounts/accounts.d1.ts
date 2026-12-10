import { and, eq } from "drizzle-orm";
import type { Database } from "../../infrastructure/db/client";
import { accounts, balanceSnapshots, reconciliationReviews } from "../../infrastructure/db/schema";
import type { AccountStorage } from "./accounts.storage";

export function createD1AccountStorage(db: Database, userId: string): AccountStorage {
  const owns = (id: string) => and(eq(accounts.userId, userId), eq(accounts.id, id));
  return {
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
    list: async () => (await db.select().from(accounts).where(eq(accounts.userId, userId)))
      .map(({ userId: _userId, ...account }) => account),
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
      return (await db.update(accounts).set(patch).where(owns(id)).returning({ id: accounts.id })).length > 0;
    },
    addSnapshot: async (snapshot) => {
      if (!(await db.select({ id: accounts.id }).from(accounts).where(owns(snapshot.accountRef))).length) return false;
      const inserted = await db.insert(balanceSnapshots).values({ ...snapshot, userId }).onConflictDoNothing().returning({ id: balanceSnapshots.id });
      return inserted.length > 0;
    },
  };
}
