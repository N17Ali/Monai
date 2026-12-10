import type { Account, AccountSnapshot } from "../../../shared/contracts/accounts";
import type { AccountStorage } from "./accounts.storage";

export function createMemoryAccountStorage(): AccountStorage {
  const accounts = new Map<string, Account>();
  const snapshots = new Map<string, AccountSnapshot>();
  return {
    list: async () => [...accounts.values()],
    listSnapshots: async () => [...snapshots.values()],
    create: async (account, opening) => {
      accounts.set(account.id, account);
      if (opening) snapshots.set(opening.id, opening);
    },
    update: async (id, patch) => {
      const current = accounts.get(id);
      if (!current) return false;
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
