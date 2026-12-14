import type { Database } from "../../infrastructure/db/client";
import { categorySignature, defaults } from "./category.domain";
import type { CategoryStorage, StoredCategory, StoredCategoryRule } from "./category.storage";

const categoryColumns = "id,parent_id AS parentId,name,normalized_name AS normalizedName,type,archived";
const ruleColumns = "id,category_id AS categoryId,kind,signature,enabled,note";

export function createD1CategoryStorage(db: Database, userId: string): CategoryStorage {
  const stmt = (sql: string, ...params: (string | number | null)[]) => db.$client.prepare(sql).bind(userId, ...params);
  return {
    listFavorites: async () => {
      const { results } = await stmt("SELECT id FROM categories WHERE user_id=?1 AND favorite=1 AND archived=0 ORDER BY name,id")
        .all<{ id: string }>();
      return results.map(({ id }) => id);
    },
    setFavorite: async (id, favorite) => {
      const result = await stmt("UPDATE categories SET favorite=?3 WHERE user_id=?1 AND id=?2 AND (archived=0 OR ?3=0)", id, Number(favorite)).run();
      return result.meta.changes === 1;
    },
    list: async () => {
      // Only seed missing IDs. Renamed or archived seeded categories persist.
      const ids = await stmt("SELECT id FROM categories WHERE user_id = ?1").all<{ id: string }>();
      const present = new Set(ids.results.map(({ id }) => id));
      const missing = defaults.filter(({ id }) => !present.has(id));
      if (missing.length) {
        await db.$client.batch(missing.map(({ id, name, normalizedName, type }) => stmt(
          "INSERT OR IGNORE INTO categories(user_id,id,name,normalized_name,type) VALUES (?1,?2,?3,?4,?5)",
          id, name, normalizedName, type,
        )));
      }
      const { results } = await stmt(`SELECT ${categoryColumns} FROM categories WHERE user_id = ?1 ORDER BY name,id`).all<StoredCategory>();
      return results.map((item) => ({ ...item, archived: Boolean(item.archived) }));
    },
    create: async (category) => {
      const result = await stmt("INSERT OR IGNORE INTO categories(user_id,id,parent_id,name,normalized_name,type) VALUES (?1,?2,?3,?4,?5,?6)",
        category.id, category.parentId, category.name, category.normalizedName, category.type).run();
      return result.meta.changes === 1;
    },
    update: async (previous, category) => {
      const result = await stmt("UPDATE OR IGNORE categories SET name=?3,normalized_name=?4,archived=?5 WHERE user_id=?1 AND id=?2 AND name=?6 AND archived=?7",
        category.id, category.name, category.normalizedName, Number(category.archived), previous.name, Number(previous.archived)).run();
      return result.meta.changes === 1;
    },
    listRules: async () => {
      const { results } = await stmt(`SELECT ${ruleColumns} FROM category_rules WHERE user_id=?1 ORDER BY id`).all<StoredCategoryRule>();
      return results.map((item) => ({ ...item, enabled: Boolean(item.enabled) }));
    },
    matchRules: async (kind, note) => {
      const signature = await categorySignature(userId, note);
      if (!signature) return [];
      const { results } = await stmt("SELECT category_id AS categoryId FROM category_rules WHERE user_id=?1 AND kind=?2 AND signature=?3 AND enabled=1",
        kind, signature).all<{ categoryId: string }>();
      return results.map(({ categoryId }) => categoryId);
    },
    createRule: async (rule, note) => {
      const signature = await categorySignature(userId, note);
      if (!signature) return false;
      const result = await stmt("INSERT OR IGNORE INTO category_rules(user_id,id,category_id,kind,signature,note) VALUES (?1,?2,?3,?4,?5,?6)",
        rule.id, rule.categoryId, rule.kind, signature, rule.note).run();
      return result.meta.changes === 1;
    },
    setRuleEnabled: async (id, enabled) => {
      const result = await stmt("UPDATE category_rules SET enabled=?3 WHERE user_id=?1 AND id=?2", id, Number(enabled)).run();
      return result.meta.changes === 1;
    },
  };
}
