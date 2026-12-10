import type { Account, AccountAlias, AccountMerge, AccountSnapshot, ReconciliationReview } from "../../../shared/contracts/accounts";
import { ApiError } from "../../../shared/contracts/api";

export type AccountUpdate = Partial<Pick<Account, "name" | "bankId" | "maskedIdentifier" | "type" | "includeInLiquidity" | "status">>;

export interface AccountStorage {
  list(): Promise<Account[]>;
  listSnapshots(): Promise<AccountSnapshot[]>;
  create(account: Account, opening: AccountSnapshot | undefined): Promise<void>;
  update(id: string, patch: AccountUpdate): Promise<boolean>;
  addSnapshot(snapshot: AccountSnapshot): Promise<boolean>;
  listReviews(accountRef: string): Promise<ReconciliationReview[]>;
  saveReview(review: ReconciliationReview): Promise<void>;
  listMerges(): Promise<AccountMerge[]>;
  merge(record: AccountMerge): Promise<boolean>;
  listAliases(): Promise<AccountAlias[]>;
  confirmAlias(alias: AccountAlias, extractedAccountId: string): Promise<number | null>;
}

export async function requireActiveAccount(storage: AccountStorage | undefined, accountRef: string | null | undefined) {
  if (accountRef == null) return;
  const accounts = await storage?.list();
  if (!accounts?.some((account) => account.id === accountRef && account.status === "active")) {
    throw new ApiError(400, "حساب انتخاب‌شده در دسترس نیست");
  }
}
