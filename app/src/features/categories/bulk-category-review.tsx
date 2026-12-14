import { useId, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { categoryBulkPreviewSchema, categoryTypeFor, type Category } from "@shared/contracts/category";
import { editableTransactionKinds, kindLabels, type EditableTransactionKind } from "@shared/contracts/transaction";
import { rialToToman } from "@shared/money";
import { Button } from "@/components/ui/button";
import { FlowActions, FlowButton } from "@/components/ui/flow-screen";
import { WaitingIndicator } from "@/components/ui/waiting-indicator";
import { formatJalaliDateTime } from "@shared/parsing/jalali";
import { Input } from "@/components/ui/input";
import { transactionKeys } from "@/features/transactions/api";
import { api } from "@/shared/api/client";
import { parseCategoryMapping } from "./category-mapping";
import { categoryPreferencesQuery } from "./api";

const supportedKinds = editableTransactionKinds.filter((kind) => categoryTypeFor(kind) !== null);
const persian = new Intl.NumberFormat("fa-IR");
type Cue = { kind: EditableTransactionKind; note: string; exclude?: string; categoryId: string };

export function BulkCategoryReview({ categories }: { categories: Category[] }) {
  const title = useId();
  const client = useQueryClient();
  const [cue, setCue] = useState<Cue>({ kind: "expense", note: "", categoryId: "" });
  const [open, setOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [appliedCount, setAppliedCount] = useState(0);
  const [state, setState] = useState<"preview" | "applied" | "undone">("preview");
  const preview = useMutation({
    mutationFn: async (input: Cue) => categoryBulkPreviewSchema.parse(await api<unknown>("/api/categories/bulk-preview", {
      method: "POST",
      body: JSON.stringify(input),
    })),
    onSuccess: () => {
      setSelectedIds([]);
      setState("preview");
      setOpen(true);
    },
  });
  const transition = useMutation({
    mutationFn: (input: { token: string; action: "apply" | "undo"; ids?: string[] }) => api<{ status: "applied" | "undone" }>(
      `/api/categories/bulk-${input.action}`, {
        method: "POST",
        body: JSON.stringify({ token: input.token, ids: input.ids }),
      },
    ),
    onSuccess: async ({ status }, { ids }) => {
      if (status === "applied") {
        setAppliedCount(ids?.length ?? 0);
        setOpen(false);
      }
      setState(status);
      await Promise.all([client.invalidateQueries({ queryKey: transactionKeys.all }), client.invalidateQueries({ queryKey: categoryPreferencesQuery.queryKey })]);
    },
  });
  const pending = preview.isPending || transition.isPending;
  const result = preview.data;
  const matches = result?.matches ?? [];
  const allSelected = matches.length > 0 && selectedIds.length === matches.length;
  const allowed = categories.filter((item) => !item.archived && item.type === categoryTypeFor(cue.kind));
  const mapping = parseCategoryMapping(cue.note, allowed);
  const note = mapping?.note ?? cue.note.trim();
  const categoryId = mapping?.categoryId ?? cue.categoryId;
  const selectClass = "flow-select mt-1.5";

  function change(input: Partial<Cue>) {
    setOpen(false);
    setSelectedIds([]);
    setCue((previous) => ({ ...previous, ...input }));
    preview.reset();
    transition.reset();
    setState("preview");
  }

  return <section aria-labelledby={title} className="flex min-h-[calc(100dvh-100px)] flex-col gap-3 lg:min-h-0">
    <h2 id={title} className="sr-only">مرور گروهی تراکنش‌های بدون دسته</h2>
    <form onSubmit={(event) => {
      event.preventDefault();
      transition.reset();
      if (note && categoryId) preview.mutate({ ...cue, note, categoryId });
    }}>
      <fieldset className="grid gap-3" disabled={pending || state === "applied"}>
        <label className="flow-label">عبارت در توضیح تراکنش
          <Input aria-label="توضیح دقیق تراکنش‌ها" className="flow-input mt-1.5" placeholder="مثلاً سوپرمارکت" required maxLength={123} value={cue.note} onChange={(event) => change({ note: event.target.value })} />
        </label>
        <label className="flow-label">دسته مقصد
          <select aria-label="دسته موردنظر" className={selectClass} required value={categoryId} disabled={mapping !== null} onChange={(event) => change({ categoryId: event.target.value })}>
            <option value="">انتخاب دسته</option>
            {allowed.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
          </select>
        </label>
        <FlowButton type="submit" variant="secondary" disabled={!note || note.length > 60 || !categoryId}>پیش‌نمایش تغییر گروهی</FlowButton>
        <details className="flow-hint">
          <summary className="cursor-pointer">گزینه‌های جست‌وجو</summary>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <Input aria-label="عبارت استثنا" className="flow-input" placeholder="عبارت استثنا (اختیاری)" maxLength={60} value={cue.exclude ?? ""} onChange={(event) => change({ exclude: event.target.value })} />
            <select aria-label="نوع تراکنش‌های گروهی" className="flow-select" value={cue.kind}
              onChange={(event) => change({ kind: event.target.value as EditableTransactionKind, categoryId: "" })}>
              {supportedKinds.map((kind) => <option value={kind} key={kind}>{kindLabels[kind]}</option>)}
            </select>
          </div>
        </details>
      </fieldset>
    </form>
    {mapping && !categoryId && <p className="text-sm text-expense" role="status">نام دسته را مطابق دسته‌های فعال این نوع وارد کن.</p>}
    {preview.isPending && <WaitingIndicator label="در حال جست‌وجوی تراکنش‌ها" />}
    {open && <section aria-label="پیش‌نمایش تغییر گروهی" className="flex flex-1 flex-col gap-3">
      <div className="flow-card space-y-2">
        {matches.length > 0 ? <>
          <div className="flex items-center justify-between gap-2">
            <p className="font-semibold" role="status">{persian.format(selectedIds.length)} تراکنش انتخاب شده</p>
            <Button disabled={pending} onClick={() => setSelectedIds(allSelected ? [] : matches.map(({ id }) => id))} variant="ghost" size="sm">
              {allSelected ? "لغو انتخاب همه" : "انتخاب همه"}
            </Button>
          </div>
          <ul className="max-h-80 space-y-1 overflow-y-auto overscroll-contain">
            {matches.map((item) => <li key={item.id}>
              <label className="flow-row min-h-9 cursor-pointer py-1">
                <input type="checkbox" className="shrink-0 accent-primary" disabled={pending} checked={selectedIds.includes(item.id)}
                  onChange={(event) => {
                    const checked = event.target.checked;
                    setSelectedIds((ids) => checked ? [...ids, item.id] : ids.filter((id) => id !== item.id));
                  }} />
                <span className="min-w-0 flex-1 break-words text-muted-foreground" title={formatJalaliDateTime(item.occurredAt)}>{item.note}</span>
                <strong>{persian.format(rialToToman(item.amountRial))}</strong>
              </label>
            </li>)}
          </ul>
          <p className="flow-hint">مبلغ‌ها به تومان هستند.</p>
        </> : <p role="status">تراکنش بدون دسته مطابق جست‌وجو پیدا نشد.</p>}
        {result?.truncated && <p className="flow-hint">جست‌وجو به ۵۰۰ تراکنش تأییدشده اخیر محدود است.</p>}
        {transition.error && <p className="text-sm text-expense" role="alert">{transition.error.message}</p>}
      </div>
      <FlowActions className="settings-actions mt-auto">
        {result?.token && <FlowButton disabled={pending || !selectedIds.length} type="button" onClick={() =>
          transition.mutate({ token: result.token!, action: "apply", ids: selectedIds })}>اعمال دسته</FlowButton>}
        <FlowButton type="button" disabled={pending} variant="secondary" onClick={() => change({})}>انصراف</FlowButton>
      </FlowActions>
    </section>}
    {result?.token && state === "applied" && <div className="flex flex-wrap items-center gap-2" aria-live="polite">
      <p>دسته روی {persian.format(appliedCount)} تراکنش اعمال شد.</p>
      <Button disabled={pending} type="button" variant="outline" onClick={() =>
        transition.mutate({ token: result.token!, action: "undo" })}>بازگردانی تغییر گروهی</Button>
      <Button disabled={pending} type="button" variant="ghost" onClick={() => change({})}>پایان مرور</Button>
    </div>}
    {state === "undone" && <p role="status">تغییر گروهی بازگردانده شد.</p>}
    {(preview.error || (!open && transition.error)) && <p className="text-sm text-expense" role="alert">{(preview.error ?? transition.error)?.message}</p>}
  </section>;
}
