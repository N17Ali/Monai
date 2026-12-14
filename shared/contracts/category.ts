import { z } from "zod";
import type { TransactionKind } from "./transaction";

export const categoryType = z.enum(["expense", "income", "other"]);
export const categoryIdSchema = z.string().min(1).max(100);
export const transactionCategoryPatch = z.object({ categoryId: categoryIdSchema.nullable() }).strict();
export const categoryInput = z.object({
  name: z.string().trim().min(1).max(60),
  type: categoryType,
  parentId: categoryIdSchema.nullable().optional(),
}).strict();
export const categoryPatch = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  archived: z.boolean().optional(),
}).strict();
export const suggestionInput = z.object({
  kind: z.enum(["expense", "income", "refund", "fee", "cash_withdrawal", "transfer_in", "transfer_out", "unknown"]),
  note: z.string().trim().max(300),
}).strict();
export const categoryRuleInput = suggestionInput.extend({
  categoryId: categoryIdSchema,
}).strict();
export const categoryBulkInput = categoryRuleInput.extend({ exclude: z.string().trim().max(60).optional() }).strict();
export type CategoryBulkCue = CategoryCue & { exclude?: string };
export const categoryBulkTokenInput = z.object({ token: z.uuid() }).strict();
export const categoryBulkApplyInput = categoryBulkTokenInput.extend({ ids: z.array(z.string().min(1).max(100)).min(1).max(500).optional() }).strict();
export const categoryFavoritesPatch = z.object({ favorite: z.boolean() }).strict();
export const categoryPreferencesSchema = z.object({
  favorites: z.array(categoryIdSchema),
  recent: z.array(categoryIdSchema),
});
export const categoryBulkPreviewSchema = z.object({
  token: z.uuid().nullable(),
  count: z.number().int().nonnegative(),
  amountRial: z.number().int().nonnegative(),
  truncated: z.boolean(),
  notes: z.array(z.string()),
  matches: z.array(z.object({ id: z.string(), note: z.string(), amountRial: z.number(), occurredAt: z.string() })),
  expiresAt: z.iso.datetime().nullable(),
});

export type CategoryType = z.infer<typeof categoryType>;
export type CategoryInput = z.infer<typeof categoryInput>;
export type CategoryPatch = z.infer<typeof categoryPatch>;
export type CategoryCue = z.infer<typeof suggestionInput>;
export const categorySchema = z.object({
  id: categoryIdSchema,
  parentId: categoryIdSchema.nullable(),
  name: z.string(),
  type: categoryType,
  archived: z.boolean(),
});
export const categoryListSchema = z.object({ enabled: z.boolean(), categories: z.array(categorySchema) });
export type Category = z.infer<typeof categorySchema>;
export type CategoryRule = {
  id: string;
  categoryId: string;
  kind: TransactionKind;
  enabled: boolean;
  note: string | null;
};
export type CategorySuggestion = {
  categoryId: string;
  reason: "rule" | "previous_choices";
};
export function categoryTypeFor(kind: TransactionKind): CategoryType | null {
  if (kind === "expense" || kind === "fee" || kind === "cash_withdrawal") return "expense";
  if (kind === "income" || kind === "refund") return "income";
  return null;
}
