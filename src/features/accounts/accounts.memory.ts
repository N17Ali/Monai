import type { Account, AccountAlias, AccountMerge, AccountSnapshot, ReconciliationReview } from "../../../shared/contracts/accounts";
import type { TransactionStorage } from "../transactions/transaction.storage";
import type { AccountStorage } from "./accounts.storage";

export function createMemoryAccountStorage(transactions?: TransactionStorage): AccountStorage {
  const accounts = new Map<string, Account>();
  const snapshots = new Map<string, AccountSnapshot>();
  const reviews = new Map<string, ReconciliationReview>();
  const merges = new Map<string, AccountMerge>();
  const aliases = new Map<string, AccountAlias>();
  return {
    listMerges: async () => [...merges.values()],
    merge: async (record) => {
      const source = accounts.get(record.sourceAccountRef);
      const target = accounts.get(record.targetAccountRef);
      if (!source || !target || source.id === target.id || source.status !== "active" || target.status !== "active" ||
          source.type !== target.type || (source.bankId && target.bankId && source.bankId !== target.bankId)) return false;
      accounts.set(source.id, { ...source, status: "archived", mergedIntoAccountRef: target.id });
      for (const [key, alias] of aliases) {
        if (alias.accountRef === source.id) aliases.set(key, { ...alias, accountRef: target.id });
      }
      merges.set(record.id, record);
      return true;
    },
    listAliases: async () => [...aliases.values()],
    confirmAlias: async (alias, extractedAccountId) => {
      const account = accounts.get(alias.accountRef);
      const existing = aliases.get(alias.identifierKey);
      if (!account || account.status !== "active" || account.type !== "bank" || (account.bankId && account.bankId !== alias.bankId) ||
          (existing && existing.accountRef !== account.id)) return null;
      aliases.set(alias.identifierKey, existing ?? alias);
      return transactions?.assignLegacyAccount?.(alias.bankId, extractedAccountId, alias.accountRef) ?? 0;
    },
    listReviews: async (accountRef) => [...reviews.values()].filter((item) => item.accountRef === accountRef),
    saveReview: async (review) => {
      if (!accounts.has(review.accountRef)) throw new Error("Missing reconciliation account");
      reviews.set(JSON.stringify([review.accountRef, review.fromSnapshotId, review.toSnapshotId]), review);
    },
    list: async () => [...accounts.values()],
    listSnapshots: async () => [...snapshots.values()],
    create: async (account, opening) => {
      accounts.set(account.id, account);
      if (opening) snapshots.set(opening.id, opening);
    },
    update: async (id, patch) => {
      const current = accounts.get(id);
      if (!current || (current.mergedIntoAccountRef && patch.status === "active")) return false;
      accounts.set(id, { ...current, ...patch });
      return true;
    },
    addSnapshot: async (snapshot) => {
      if (!accounts.has(snapshot.accountRef)) return false;
      if (snapshot.source === "opening" && [...snapshots.values()].some((item) => item.source === "opening" && item.accountRef === snapshot.accountRef)) return false;
      snapshots.set(snapshot.id, snapshot);
      return true;
    },
  };
}
