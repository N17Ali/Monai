import { z } from "zod";
import { ApiError } from "../../../shared/contracts/api";
import { categoryBulkApplyInput, categoryBulkInput, categoryBulkTokenInput, categoryFavoritesPatch, categoryInput, categoryPatch, categoryRuleInput, categoryTypeFor, suggestionInput } from "../../../shared/contracts/category";
import type { TransactionKind } from "../../../shared/contracts/transaction";
import { json, parseJson } from "../../shared/http";
import type { TransactionStorage } from "../transactions/transaction.storage";
import { eligibleNote, inferCategory, normalizeCategoryText } from "./category.domain";
import type { CategoryStorage } from "./category.storage";

export async function assertSelectableCategory(storage: CategoryStorage | undefined, id: string | null | undefined, kind: TransactionKind) {
  if (!storage && id !== undefined) throw new ApiError(404, "دسته‌بندی فعال نیست");
  if (id == null) return;
  const category = (await storage?.list())?.find((item) => item.id === id);
  if (!category || category.archived || category.type !== categoryTypeFor(kind)) {
    throw new ApiError(400, "دسته برای این نوع تراکنش معتبر نیست");
  }
}

export function createCategoryRoutes(storage: CategoryStorage | undefined, transactions: TransactionStorage) {
  return async (request: Request, path: string): Promise<Response | null> => {
    const { method } = request;
    if (path === "/api/categories" && method === "GET") {
      return json({ enabled: !!storage, categories: (await storage?.list() ?? []).map(({ normalizedName, ...item }) => item) });
    }
    if (!storage) return null;
    if (path === "/api/categories/preferences" && method === "GET") {
      const active = (await storage.list()).filter(({ archived }) => !archived).map(({ id }) => id);
      const [favorites, recent] = await Promise.all([
        storage.listFavorites(),
        transactions.listRecentCategoryIds(active, 12),
      ]);
      return json({ favorites, recent });
    }
    const favoriteMatch = path.match(/^\/api\/categories\/([^/]+)\/favorite$/);
    if (favoriteMatch && method === "PATCH") {
      const { favorite } = await parseJson(request, categoryFavoritesPatch);
      await storage.list();
      if (!await storage.setFavorite(decodeURIComponent(favoriteMatch[1]), favorite)) throw new ApiError(404, "دسته پیدا نشد");
      return json({ favorite });
    }
    if (path === "/api/categories/bulk-preview" && method === "POST") {
      const { categoryId, ...cue } = await parseJson(request, categoryBulkInput);
      await assertSelectableCategory(storage, categoryId, cue.kind);
      if (!eligibleNote(cue.note) || (cue.exclude && !eligibleNote(cue.exclude))) throw new ApiError(400, "برای مرور گروهی یک توضیح کوتاه بدون شماره وارد کنید");
      return json(await transactions.categoryBulk.preview(cue, categoryId, Date.now()));
    }
    if ((path === "/api/categories/bulk-apply" || path === "/api/categories/bulk-undo") && method === "POST") {
      const action = path === "/api/categories/bulk-apply" ? "apply" : "undo";
      const { token, ids } = action === "apply"
        ? await parseJson(request, categoryBulkApplyInput)
        : { ...await parseJson(request, categoryBulkTokenInput), ids: undefined };
      const operation = await transactions.categoryBulk.get(token);
      if (!operation) throw new ApiError(404, "پیش‌نمایش پیدا نشد");
      const next = action === "apply" ? "applied" : "undone";
      if (operation.state === next && !ids) return json({ status: next });
      if (action === "apply") {
        const target = (await storage.list()).find((category) => category.id === operation.categoryId);
        if (!target || target.archived || target.type !== categoryTypeFor(operation.kind)) {
          throw new ApiError(409, "دسته از زمان پیش‌نمایش تغییر کرده است");
        }
      }
      const changed = await transactions.categoryBulk.transition(operation, action, Date.now(), ids);
      if (!changed) throw new ApiError(409, "تراکنش‌ها تغییر کرده‌اند یا مهلت اقدام گذشته است");
      return json({ status: next });
    }
    if (path === "/api/categories" && method === "POST") {
      const input = await parseJson(request, categoryInput);
      const parentId = input.parentId ?? null;
      if (parentId) {
        const parent = (await storage.list()).find(({ id }) => id === parentId);
        if (!parent || parent.parentId || parent.archived || parent.type !== input.type) {
          throw new ApiError(400, "دسته اصلی معتبر نیست");
        }
      } else {
        await storage.list();
      }
      const category = { ...input, parentId, id: crypto.randomUUID(), archived: false };
      if (!await storage.create({ ...category, normalizedName: normalizeCategoryText(category.name) })) {
        throw new ApiError(409, "این نام دسته تکراری است");
      }
      return json({ category }, { status: 201 });
    }
    if (path === "/api/categories/suggest" && method === "POST") {
      const cue = await parseJson(request, suggestionInput);
      if (!eligibleNote(cue.note) || !categoryTypeFor(cue.kind)) return json({ suggestions: [] });
      const categories = (await storage.list()).filter((item) => !item.archived && item.type === categoryTypeFor(cue.kind));
      const activeIds = new Set(categories.map((item) => item.id));
      const ruleIds = await storage.matchRules(cue.kind, cue.note);
      const matched = inferCategory(cue, ruleIds, activeIds, []);
      if (matched.conflict || matched.suggestions.length) return json(matched);
      const history = await transactions.listVerifiedPage({ limit: 500 });
      return json(inferCategory(cue, [], activeIds, history));
    }
    const categoryMatch = path.match(/^\/api\/categories\/([^/]+)$/);
    if (categoryMatch && method === "PATCH") {
      const id = decodeURIComponent(categoryMatch[1]);
      const input = await parseJson(request, categoryPatch);
      const previous = (await storage.list()).find((item) => item.id === id);
      if (!previous) throw new ApiError(404, "دسته پیدا نشد");
      const name = input.name ?? previous.name;
      const category = { ...previous, name, normalizedName: normalizeCategoryText(name), archived: input.archived ?? previous.archived };
      if (!await storage.update(previous, category)) throw new ApiError(409, "نام دسته تکراری است یا دسته تغییر کرده است");
      const { normalizedName, ...result } = category;
      return json({ category: result });
    }
    if (path === "/api/category-rules" && method === "GET") {
      return json({ rules: (await storage.listRules()).map(({ signature, ...item }) => item) });
    }
    if (path === "/api/category-rules" && method === "POST") {
      const input = await parseJson(request, categoryRuleInput);
      await assertSelectableCategory(storage, input.categoryId, input.kind);
      if (!eligibleNote(input.note)) throw new ApiError(400, "برای قاعده یک توضیح کوتاه بدون شماره وارد کنید");
      const rule = { id: crypto.randomUUID(), categoryId: input.categoryId, kind: input.kind, enabled: true, note: input.note };
      if (!await storage.createRule(rule, input.note)) throw new ApiError(409, "این قاعده تکراری است");
      return json({ rule }, { status: 201 });
    }
    const ruleMatch = path.match(/^\/api\/category-rules\/([^/]+)$/);
    if (ruleMatch && method === "PATCH") {
      const input = await parseJson(request, z.object({ enabled: z.boolean() }).strict());
      if (!await storage.setRuleEnabled(decodeURIComponent(ruleMatch[1]), input.enabled)) throw new ApiError(404, "قاعده پیدا نشد");
      return json({ enabled: input.enabled });
    }
    return null;
  };
}
