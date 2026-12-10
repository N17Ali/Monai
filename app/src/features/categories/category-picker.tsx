import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { categoryTypeFor, type CategorySuggestion } from "@shared/contracts/category";
import type { TransactionKind } from "@shared/contracts/transaction";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/shared/api/client";
import { categoriesQuery } from "./api";

export function CategoryPicker({ kind, note, value, onChange }: {
  kind: TransactionKind;
  note: string;
  value: string | null | undefined;
  onChange: (value: string | null) => void;
}) {
  const { data } = useQuery(categoriesQuery);
  const [search, setSearch] = useState("");
  const [hint, setHint] = useState<{ kind: TransactionKind; note: string; suggestions: CategorySuggestion[]; conflict?: boolean } | null>(null);
  const type = categoryTypeFor(kind);
  const trimmedNote = note.trim();
  useEffect(() => {
    if (!data?.enabled || !type || value || !/^[\p{L}\p{M}\s\u200c]{2,60}$/u.test(trimmedNote) || /(رمز|یک بار مصرف|یکبار مصرف|otp|password)/i.test(trimmedNote)) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => {
      void api<{ suggestions: CategorySuggestion[]; conflict?: boolean }>("/api/categories/suggest", {
        method: "POST",
        body: JSON.stringify({ kind, note: trimmedNote }),
        signal: controller.signal,
      }).then((result) => {
        if (!controller.signal.aborted) setHint({ kind, note: trimmedNote, ...result });
      }).catch(() => undefined);
    }, 350);
    return () => { clearTimeout(timeout); controller.abort(); };
  }, [data?.enabled, kind, trimmedNote, type, value]);

  if (!type || !data?.enabled) return null;
  const byId = new Map(data.categories.map((item) => [item.id, item]));
  const chosen = value ? byId.get(value) : undefined;
  const selectable = data.categories.filter((item) => item.type === type && !item.archived);
  const options = selectable.filter((item) => item.id === value || item.name.includes(search.trim()));
  const eligibleHint = !value && hint?.note === trimmedNote && hint.kind === kind ? hint : null;
  const hintItem = eligibleHint?.suggestions[0];
  const suggested = hintItem ? byId.get(hintItem.categoryId) : undefined;

  return <fieldset className="space-y-2">
    <legend className="mb-2 text-sm font-medium">دسته‌بندی</legend>
    {selectable.length > 5 && <Input aria-label="جست‌وجوی دسته" placeholder="جست‌وجوی دسته" value={search} onChange={(event) => setSearch(event.target.value)} />}
    <select aria-label="دسته تراکنش" className="min-h-11 w-full rounded-lg border border-border bg-surface px-3 text-sm" value={value ?? ""} onChange={(event) => onChange(event.target.value || null)}>
      <option value="">دسته‌بندی‌نشده</option>
      {value && !options.some((item) => item.id === value) && <option value={value} disabled>{chosen?.name ?? "دستهٔ ثبت‌شدهٔ قبلی"}</option>}
      {options.map((item) => <option value={item.id} key={item.id}>{item.parentId ? `${byId.get(item.parentId)?.name ?? ""} / ${item.name}` : item.name}</option>)}
    </select>
    {eligibleHint?.conflict && <p className="text-sm text-muted-foreground" role="status">چند قاعدهٔ متفاوت برای این توضیح وجود دارد.</p>}
    {suggested && hintItem && <Button onClick={() => onChange(suggested.id)} type="button" variant="outline">
      {suggested.name} · {hintItem.reason === "rule" ? "بر اساس قاعدهٔ شما" : "بر اساس انتخاب‌های قبلی شما"}
    </Button>}
  </fieldset>;
}
