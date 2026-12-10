import type { Category, CategoryCue, CategorySuggestion, CategoryType } from "../../../shared/contracts/category";
import type { Transaction } from "../../../shared/contracts/transaction";

export const defaults: ReadonlyArray<Category & { normalizedName: string }> = [
  ["housing", "مسکن", "expense"], ["food", "خوراک", "expense"], ["transport", "حمل‌ونقل", "expense"],
  ["health", "درمان", "expense"], ["education", "آموزش", "expense"], ["shopping", "خرید", "expense"],
  ["leisure", "تفریح", "expense"], ["subscriptions", "اشتراک", "expense"], ["fees", "کارمزد", "expense"],
  ["salary", "حقوق", "income"], ["income", "سایر درآمدها", "income"],
].map(([id, name, type]) => ({ id: `default-${id}`, parentId: null, name, type: type as CategoryType, archived: false, normalizedName: normalizeCategoryText(name) }));

export function normalizeCategoryText(value: string) {
  return value.normalize("NFKC").replace(/[يى]/g, "ی").replace(/ك/g, "ک")
    .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/[\s\u200c]+/g, " ").trim().toLowerCase();
}

export function eligibleNote(note: string) {
  const clean = normalizeCategoryText(note);
  return /^[\p{L}\p{M} ]{2,60}$/u.test(clean) && !/(رمز|یک بار مصرف|یکبار مصرف|otp|password)/i.test(clean) ? clean : null;
}

export async function categorySignature(userId: string, note: string) {
  const clean = eligibleNote(note);
  if (!clean) return null;
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify([userId, clean])));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function inferCategory(
  cue: CategoryCue,
  ruleIds: string[],
  categoryIds: Set<string>,
  history: Transaction[],
): { suggestions: CategorySuggestion[]; conflict?: boolean } {
  const matchingRules = [...new Set(ruleIds.filter((id) => categoryIds.has(id)))];
  if (matchingRules.length > 1) return { suggestions: [], conflict: true };
  if (matchingRules.length === 1) return { suggestions: [{ categoryId: matchingRules[0], reason: "rule" }] };
  const clean = eligibleNote(cue.note);
  if (!clean) return { suggestions: [] };
  const tallies = new Map<string, number>();
  let total = 0;
  for (const transaction of history) {
    if (transaction.kind !== cue.kind || transaction.categorySource !== "manual" || eligibleNote(transaction.userNote ?? "") !== clean) continue;
    total++;
    if (transaction.categoryId && categoryIds.has(transaction.categoryId)) {
      tallies.set(transaction.categoryId, (tallies.get(transaction.categoryId) ?? 0) + 1);
    }
  }
  for (const [categoryId, count] of tallies) {
    if (count >= 3 && count / total >= 0.9) return { suggestions: [{ categoryId, reason: "previous_choices" }] };
  }
  return { suggestions: [] };
}
