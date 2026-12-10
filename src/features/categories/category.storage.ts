import type { Category, CategoryRule } from "../../../shared/contracts/category";
import type { TransactionKind } from "../../../shared/contracts/transaction";

export type StoredCategory = Category & { normalizedName: string };
export type StoredCategoryRule = CategoryRule & { signature: string };

export interface CategoryStorage {
  listFavorites(): Promise<string[]>;
  setFavorite(id: string, favorite: boolean): Promise<boolean>;
  list(): Promise<StoredCategory[]>;
  create(category: StoredCategory): Promise<boolean>;
  update(previous: StoredCategory, category: StoredCategory): Promise<boolean>;
  listRules(): Promise<StoredCategoryRule[]>;
  matchRules(kind: TransactionKind, note: string): Promise<string[]>;
  createRule(rule: Omit<StoredCategoryRule, "signature">, note: string): Promise<boolean>;
  setRuleEnabled(id: string, enabled: boolean): Promise<boolean>;
}
