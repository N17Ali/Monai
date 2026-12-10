import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { CategoryInput, CategoryType } from "@shared/contracts/category";
import { kindLabels, type TransactionKind } from "@shared/contracts/transaction";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/shared/api/client";
import { categoriesQuery, categoryKeys, categoryRulesQuery } from "./api";
import { BulkCategoryReview } from "./bulk-category-review";

const labels = { expense: "هزینه", income: "درآمد", other: "سایر" };
const selectClass = "min-h-10 rounded-lg border border-border bg-surface px-3 text-sm";

export function CategorySettings() {
  const client = useQueryClient();
  const categories = useQuery(categoriesQuery);
  const rules = useQuery({ ...categoryRulesQuery, enabled: categories.data?.enabled === true });
  const [name, setName] = useState("");
  const [type, setType] = useState<CategoryType>("expense");
  const [parent, setParent] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [target, setTarget] = useState("");
  const [kind, setKind] = useState<"expense" | "income">("expense");
  const items = categories.data?.categories ?? [];

  const save = useMutation({
    mutationFn: (input: CategoryInput) => api(editing ? `/api/categories/${editing}` : "/api/categories", {
      method: editing ? "PATCH" : "POST",
      body: JSON.stringify(editing ? { name: input.name } : input),
    }),
    onSuccess: async () => {
      setName("");
      setEditing(null);
      await client.invalidateQueries({ queryKey: categoryKeys.all });
    },
  });
  const patch = useMutation({
    mutationFn: ({ path, data }: { path: string; data: { archived: boolean } | { enabled: boolean } }) =>
      api(path, { method: "PATCH", body: JSON.stringify(data) }),
    onSuccess: () => client.invalidateQueries({ queryKey: categoryKeys.all }),
  });
  const rule = useMutation({
    mutationFn: ({ note, categoryId, kind }: { note: string; categoryId: string; kind: TransactionKind }) =>
      api("/api/category-rules", { method: "POST", body: JSON.stringify({ note, categoryId, kind }) }),
    onSuccess: async () => {
      setNote("");
      await client.invalidateQueries({ queryKey: categoryKeys.all });
    },
  });

  if (categories.isError || rules.isError) return <p role="status">دریافت دسته‌ها انجام نشد.</p>;
  if (!categories.data?.enabled) return null;
  return <section className="space-y-4 rounded-xl border border-border bg-surface p-5">
    <h2 className="font-semibold">دسته‌ها و قواعد</h2>
    <form className="grid gap-2 sm:grid-cols-2" onSubmit={(event) => { event.preventDefault(); save.mutate({ name, type, parentId: parent || null }); }}>
      <Input aria-label="نام دسته" placeholder="نام دسته" required maxLength={60} value={name} onChange={(event) => setName(event.target.value)} />
      {!editing && <>
        <select aria-label="نوع دسته" className={selectClass} value={type} onChange={(event) => { setType(event.target.value as CategoryType); setParent(""); }}>
          {Object.entries(labels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
        <select aria-label="دستهٔ اصلی" className={selectClass} value={parent} onChange={(event) => setParent(event.target.value)}>
          <option value="">بدون دستهٔ اصلی</option>
          {items.filter((item) => !item.parentId && !item.archived && item.type === type).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </>}
      <Button disabled={save.isPending} type="submit">{editing ? "ذخیرهٔ نام" : "افزودن دسته"}</Button>
      {editing && <Button type="button" variant="outline" onClick={() => { setName(""); setEditing(null); }}>انصراف</Button>}
    </form>
    <ul className="divide-y divide-border">
      {items.map((item) => <li className="flex flex-wrap items-center justify-between gap-2 py-2" key={item.id}>
        <span>{item.name} · {labels[item.type]}{item.archived ? " · بایگانی" : ""}</span>
        <div className="flex gap-2">
          <Button size="sm" type="button" variant="ghost" onClick={() => { setEditing(item.id); setName(item.name); }}>ویرایش نام</Button>
          <Button size="sm" type="button" disabled={patch.isPending} variant="outline" onClick={() => patch.mutate({ path: `/api/categories/${item.id}`, data: { archived: !item.archived } })}>{item.archived ? "بازیابی" : "بایگانی"}</Button>
        </div>
      </li>)}
    </ul>
    <form className="grid gap-2 sm:grid-cols-2" onSubmit={(event) => { event.preventDefault(); rule.mutate({ note, categoryId: target, kind }); }}>
      <Input aria-label="توضیح دقیق قاعده" placeholder="توضیح دقیق تراکنش" required maxLength={60} value={note} onChange={(event) => setNote(event.target.value)} />
      <select aria-label="نوع تراکنش قاعده" className={selectClass} value={kind} onChange={(event) => { setKind(event.target.value as typeof kind); setTarget(""); }}>
        <option value="expense">هزینه</option><option value="income">درآمد</option>
      </select>
      <select aria-label="دستهٔ قاعده" className={selectClass} required value={target} onChange={(event) => setTarget(event.target.value)}>
        <option value="">انتخاب دسته</option>
        {items.filter((item) => !item.archived && item.type === kind).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
      <Button type="submit" disabled={rule.isPending}>افزودن قاعدهٔ پیشنهاد</Button>
    </form>
    <ul className="divide-y divide-border">
      {rules.data?.rules.map((item) => <li className="flex items-center justify-between gap-2 py-2" key={item.id}>
        <span>{items.find((category) => category.id === item.categoryId)?.name} · {kindLabels[item.kind]}</span>
        <Button type="button" size="sm" variant="outline" disabled={patch.isPending} onClick={() => patch.mutate({ path: `/api/category-rules/${item.id}`, data: { enabled: !item.enabled } })}>{item.enabled ? "غیرفعال‌کردن" : "فعال‌کردن"}</Button>
      </li>)}
    </ul>
    {(save.error || patch.error || rule.error) && <p className="text-sm text-expense" role="alert">{(save.error ?? patch.error ?? rule.error)?.message}</p>}
    <BulkCategoryReview categories={items} />
  </section>;
}
