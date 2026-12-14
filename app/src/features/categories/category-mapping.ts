import type { Category } from "@shared/contracts/category";

const nameKey = (name: string) => name.normalize("NFKC").replace(/[يى]/g, "ی").replace(/ك/g, "ک").replace(/[\s\u200c]+/g, "").toLowerCase();

export function parseCategoryMapping(value: string, categories: Category[]) {
  const [note, name, ...rest] = value.split("=");
  if (name === undefined) return null;
  const matches = categories.filter((category) => nameKey(category.name) === nameKey(name));
  return { note: note.trim(), categoryId: !rest.length && matches.length === 1 ? matches[0].id : "" };
}
