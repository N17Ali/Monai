import { WaitingIndicator } from "@/components/ui/waiting-indicator";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { CategoryInput, CategoryType } from "@shared/contracts/category";
import { kindLabels, type TransactionKind } from "@shared/contracts/transaction";
import chevron from "@/assets/figma/field-chevron.svg?no-inline";
import { FlowActions, FlowButton } from "@/components/ui/flow-screen";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/shared/api/client";
import { categoriesQuery, categoryKeys, categoryRulesQuery } from "./api";
import { parseCategoryMapping } from "./category-mapping";
import { BulkCategoryReview } from "./bulk-category-review";

const labels = { expense: "هزینه", income: "درآمد", other: "سایر" };
const selectClass = "flow-select mt-1.5";

export function CategorySettings({ section }: { section: "categories" | "rules" | "bulk" }) {
  const client = useQueryClient();
  const categories = useQuery(categoriesQuery);
  const rules = useQuery({ ...categoryRulesQuery, enabled: categories.data?.enabled === true && section === "rules" });
  const [name, setName] = useState("");
  const [type, setType] = useState<CategoryType>("expense");
  const [parent, setParent] = useState("");
  const [adding, setAdding] = useState(false);
  const [filter, setFilter] = useState<CategoryType>("expense");
  const [editing, setEditing] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [target, setTarget] = useState("");
  const [kind, setKind] = useState<"expense" | "income">("expense");
  const items = categories.data?.categories ?? [];
  const allowed = items.filter((item) => !item.archived && item.type === kind);
  const mapping = parseCategoryMapping(note, allowed);
  const ruleNote = mapping?.note ?? note.trim();
  const ruleTarget = mapping?.categoryId ?? target;

  const save = useMutation({
    mutationFn: (input: CategoryInput) => api(editing ? `/api/categories/${editing}` : "/api/categories", {
      method: editing ? "PATCH" : "POST",
      body: JSON.stringify(editing ? { name: input.name } : input),
    }),
    onSuccess: async () => {
      if (adding) setFilter(type);
      setName("");
      setEditing(null);
      setAdding(false);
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
  if (categories.isLoading) return <WaitingIndicator label="در حال دریافت دسته‌ها" />;
  if (section === "rules" && rules.isLoading) return <WaitingIndicator label="در حال دریافت قواعد" />;
  if (!categories.data?.enabled) return <p>دسته‌بندی در دسترس نیست.</p>;
  if (section === "bulk") return <BulkCategoryReview categories={items} />;
  const error = save.error ?? patch.error ?? rule.error;
  const visible = items.filter((item) => item.type === filter && !item.archived);
  function closeForm() {
    setName("");
    setEditing(null);
    setAdding(false);
    setParent("");
  }

  return <section className={section === "categories" ? "flex min-h-[calc(100dvh-100px)] flex-col gap-3 lg:min-h-0" : "space-y-3"}>
    {section === "categories" ? <>
      <div aria-label="نوع دسته‌ها" className="grid auto-cols-fr grid-flow-col gap-2.5" role="group">
        {(["expense", "income", ...(items.some((item) => item.type === "other") || filter === "other" ? ["other" as const] : [])] as const).map((value) =>
          <Button aria-pressed={filter === value} className="h-11 rounded-xl" key={value} onClick={() => { setFilter(value); closeForm(); }} type="button" variant={filter === value ? "default" : "secondary"}>{labels[value]}</Button>
        )}
      </div>
      {(adding || editing) && <form className="flow-card grid gap-2" onSubmit={(event) => {
        event.preventDefault();
        save.mutate({ name, type, parentId: parent || null });
      }}>
        <label className="flow-label">نام دسته<Input autoFocus className="flow-input mt-1.5" placeholder="نام دسته" required maxLength={60} value={name} onChange={(event) => setName(event.target.value)} /></label>
        {!editing && <>
          <label className="flow-label">نوع دسته
            <select className={selectClass} value={type} onChange={(event) => { setType(event.target.value as CategoryType); setParent(""); }}>
              {Object.entries(labels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
          <label className="flow-label">دسته اصلی
            <select className={selectClass} value={parent} onChange={(event) => setParent(event.target.value)}>
              <option value="">بدون دسته اصلی</option>
              {items.filter((item) => !item.parentId && !item.archived && item.type === type).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
        </>}
        <div className="flex flex-wrap gap-2">
          <FlowButton disabled={save.isPending} type="submit">{editing ? "ذخیره نام" : "افزودن دسته"}</FlowButton>
          <FlowButton type="button" variant="secondary" onClick={closeForm}>انصراف</FlowButton>
        </div>
      </form>}
      <ul className="space-y-3">
        {visible.map((item) => {
          const children = visible.filter((child) => child.parentId === item.id).map((child) => child.name);
          const parentName = item.parentId && items.find((category) => category.id === item.parentId)?.name;
          return <li key={item.id}><details className="flow-card">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2">
              <span><strong className="block font-semibold">{item.name}</strong>
                {(children.length > 0 || parentName) && <span className="flow-hint">{parentName || children.join("، ")}</span>}
              </span>
              <img alt="" className="monai-icon" src={chevron} />
            </summary>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button size="sm" type="button" variant="secondary" onClick={() => { closeForm(); setEditing(item.id); setType(item.type); setName(item.name); }}>ویرایش نام</Button>
              <Button size="sm" type="button" disabled={patch.isPending} variant="outline" onClick={() => patch.mutate({ path: `/api/categories/${item.id}`, data: { archived: true } })}>بایگانی</Button>
            </div>
          </details></li>;
        })}
      </ul>
      {items.some((item) => item.type === filter && item.archived) && <details className="flow-card">
        <summary className="cursor-pointer">دسته‌های بایگانی‌شده</summary>
        <ul className="mt-2 space-y-2">{items.filter((item) => item.type === filter && item.archived).map((item) =>
          <li className="flow-row" key={item.id}>{item.name}<Button disabled={patch.isPending} onClick={() => patch.mutate({ path: `/api/categories/${item.id}`, data: { archived: false } })} size="sm" type="button" variant="secondary">بازیابی</Button></li>
        )}</ul>
      </details>}
      <FlowActions className="settings-actions mt-auto">
        <FlowButton onClick={() => { closeForm(); setType(filter); setAdding(true); }} type="button"><span aria-hidden="true">＋</span> دسته جدید</FlowButton>
      </FlowActions>
    </> : <>
      <form className="grid gap-3" onSubmit={(event) => { event.preventDefault(); if (ruleNote && ruleTarget) rule.mutate({ note: ruleNote, categoryId: ruleTarget, kind }); }}>
        <label className="flow-label">عبارت در توضیح تراکنش
          <Input aria-label="توضیح دقیق قاعده" className="flow-input mt-1.5" placeholder="مثلاً سوپرمارکت" required maxLength={123} value={note} onChange={(event) => setNote(event.target.value)} />
        </label>
        <label className="flow-label">دسته پیشنهادی
          <select aria-label="دسته قاعده" className={selectClass} required value={ruleTarget} disabled={mapping !== null} onChange={(event) => setTarget(event.target.value)}>
            <option value="">انتخاب دسته</option>
            {allowed.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <FlowButton type="submit" disabled={rule.isPending || !ruleNote || ruleNote.length > 60 || !ruleTarget}>افزودن قاعده پیشنهاد</FlowButton>
        <details className="flow-hint" open={kind === "income" || undefined}>
          <summary className="cursor-pointer">نوع تراکنش قاعده</summary>
          <select aria-label="نوع تراکنش قاعده" className={selectClass} value={kind} onChange={(event) => { setKind(event.target.value as typeof kind); setTarget(""); }}>
            <option value="expense">هزینه</option><option value="income">درآمد</option>
          </select>
        </details>
      </form>
      {mapping && !ruleTarget && <p className="text-sm text-expense" role="status">نام دسته را مطابق دسته‌های فعال این نوع وارد کن.</p>}
      <h2 className="font-bold">قواعد موجود</h2>
      <ul className="space-y-3">
        {rules.data?.rules.map((item) => <li className="flow-card space-y-2" key={item.id}>
          <div className="flow-row">
            <span className="min-w-0 break-words text-muted-foreground">{item.note ?? "عبارت قاعده قدیمی در دسترس نیست"}</span>
            <strong>{items.find((category) => category.id === item.categoryId)?.name ?? kindLabels[item.kind]}</strong>
          </div>
          <FlowButton className="w-full" type="button" variant="secondary" disabled={patch.isPending} onClick={() => patch.mutate({ path: `/api/category-rules/${item.id}`, data: { enabled: !item.enabled } })}>{item.enabled ? "غیرفعال‌کردن" : "فعال‌کردن"}</FlowButton>
        </li>)}
      </ul>
    </>}
    {error && <p className="text-sm text-expense" role="alert">{error.message}</p>}
  </section>;
}
