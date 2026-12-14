import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { categoryTypeFor, type CategorySuggestion } from "@shared/contracts/category";
import type { TransactionKind } from "@shared/contracts/transaction";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { api } from "@/shared/api/client";
import { categoriesQuery, categoryPreferencesQuery } from "./api";

export function CategoryPicker({ kind, note, value, onChange, compact = false }: {
  compact?: boolean;
  kind: TransactionKind;
  note: string;
  value: string | null | undefined;
  onChange: (value: string | null) => void;
}) {
  const { data } = useQuery(categoriesQuery);
  const queryClient = useQueryClient();
  const preferences = useQuery({ ...categoryPreferencesQuery, enabled: data?.enabled === true });
  const toggleFavorite = useMutation({
    mutationFn: ({ id, favorite }: { id: string; favorite: boolean }) => api(`/api/categories/${encodeURIComponent(id)}/favorite`, {
      method: "PATCH",
      body: JSON.stringify({ favorite }),
    }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: categoryPreferencesQuery.queryKey }),
  });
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
  const matching = new Map(options.map((item) => [item.id, item]));
  const favorites = new Set(preferences.data?.favorites);
  const recent = new Set(preferences.data?.recent);
  const renderOption = (item: (typeof options)[number]) =>
    <option value={item.id} key={item.id}>{item.parentId ? `${byId.get(item.parentId)?.name ?? ""} / ${item.name}` : item.name}</option>;
  const favoriteOptions = options.filter((item) => favorites.has(item.id));
  const recentOptions = [...recent].flatMap((id) => {
    const item = matching.get(id);
    return item && !favorites.has(id) ? [item] : [];
  });
  const remainingOptions = options.filter((item) => !favorites.has(item.id) && !recent.has(item.id));
  const eligibleHint = !value && hint?.note === trimmedNote && hint.kind === kind ? hint : null;
  const hintItem = eligibleHint?.suggestions[0];
  const suggested = hintItem ? byId.get(hintItem.categoryId) : undefined;

  return <fieldset className="space-y-2">
    <legend className="mb-2 text-sm font-medium">{compact ? "دسته" : "دسته‌بندی"}</legend>
    {!compact && selectable.length > 5 && <Input aria-label="جست‌وجوی دسته" placeholder="جست‌وجوی دسته" value={search} onChange={(event) => setSearch(event.target.value)} />}
    <div className={compact ? "flex items-center gap-1.5" : "space-y-2"}>
      <select aria-label="دسته تراکنش" className={cn("min-h-11 w-full rounded-lg border border-border bg-surface px-3 text-sm", compact && "min-w-0 flex-1")} value={value ?? ""} onChange={(event) => onChange(event.target.value || null)}>
        <option value="">دسته‌بندی‌نشده</option>
        {value && !options.some((item) => item.id === value) && <option value={value} disabled>{chosen?.name ?? "دسته ثبت‌شده قبلی"}</option>}
        {favoriteOptions.length > 0 && <optgroup label="محبوب">{favoriteOptions.map(renderOption)}</optgroup>}
        {recentOptions.length > 0 && <optgroup label="اخیر">{recentOptions.map(renderOption)}</optgroup>}
        {remainingOptions.map(renderOption)}
      </select>
      {chosen && !chosen.archived && chosen.type === type && preferences.isSuccess && <Button
        aria-label="دسته محبوب"
        className={compact ? "size-9 text-lg text-primary" : undefined}
        size={compact ? "icon" : "default"}
        aria-pressed={favorites.has(chosen.id)}
        disabled={toggleFavorite.isPending}
        onClick={() => toggleFavorite.mutate({ id: chosen.id, favorite: !favorites.has(chosen.id) })}
        type="button"
        variant="ghost"
      >{compact ? <span aria-hidden="true">{favorites.has(chosen.id) ? "★" : "☆"}</span> : favorites.has(chosen.id) ? "حذف از دسته‌های محبوب" : "افزودن به دسته‌های محبوب"}</Button>}
    </div>
    {toggleFavorite.isError && <p className="text-sm text-expense" role="alert">ذخیره دسته محبوب انجام نشد.</p>}
    {eligibleHint?.conflict && <p className="text-sm text-muted-foreground" role="status">چند قاعده متفاوت برای این توضیح وجود دارد.</p>}
    {suggested && hintItem && <Button className={compact ? "h-auto max-w-full whitespace-normal" : undefined} onClick={() => onChange(suggested.id)} type="button" variant="outline">
      {suggested.name} · {hintItem.reason === "rule" ? "بر اساس قاعده شما" : "بر اساس انتخاب‌های قبلی شما"}
    </Button>}
  </fieldset>;
}
