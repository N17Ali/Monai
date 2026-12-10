import { categorySignature, defaults } from "./category.domain";
import type { CategoryStorage, StoredCategory, StoredCategoryRule } from "./category.storage";

export function createMemoryCategoryStorage(userId: string): CategoryStorage {
  const categories = new Map(defaults.map((category) => [category.id, category]));
  const rules = new Map<string, StoredCategoryRule>();
  const favorites = new Set<string>();
  const isDuplicate = (candidate: StoredCategory) => [...categories.values()].some((item) =>
    item.id !== candidate.id && item.type === candidate.type && item.parentId === candidate.parentId && item.normalizedName === candidate.normalizedName);
  return {
    listFavorites: async () => [...favorites].filter((id) => !categories.get(id)?.archived),
    setFavorite: async (id, favorite) => {
      const category = categories.get(id);
      if (!category || (favorite && category.archived)) return false;
      if (favorite) favorites.add(id);
      else favorites.delete(id);
      return true;
    },
    list: async () => [...categories.values()],
    create: async (category) => {
      if (categories.has(category.id) || isDuplicate(category)) return false;
      categories.set(category.id, category);
      return true;
    },
    update: async (previous, category) => {
      if (categories.get(previous.id) !== previous || isDuplicate(category)) return false;
      categories.set(category.id, category);
      return true;
    },
    listRules: async () => [...rules.values()],
    matchRules: async (kind, note) => {
      const signature = await categorySignature(userId, note);
      return [...rules.values()].filter((rule) => rule.enabled && rule.kind === kind && rule.signature === signature).map((rule) => rule.categoryId);
    },
    createRule: async (rule, note) => {
      const signature = await categorySignature(userId, note);
      if (!signature || [...rules.values()].some((item) =>
        item.signature === signature && item.categoryId === rule.categoryId && item.kind === rule.kind)) return false;
      rules.set(rule.id, { ...rule, signature });
      return true;
    },
    setRuleEnabled: async (id, enabled) => {
      const rule = rules.get(id);
      if (!rule) return false;
      rules.set(id, { ...rule, enabled });
      return true;
    },
  };
}
