import { useId, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { categoryBulkPreviewSchema, categoryTypeFor, type Category } from "@shared/contracts/category";
import { editableTransactionKinds, kindLabels, type EditableTransactionKind } from "@shared/contracts/transaction";
import { rialToToman } from "@shared/money";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { transactionKeys } from "@/features/transactions/api";
import { api } from "@/shared/api/client";
import { categoryPreferencesQuery } from "./api";

const supportedKinds = editableTransactionKinds.filter((kind) => categoryTypeFor(kind) !== null);
const persian = new Intl.NumberFormat("fa-IR");
type Cue = { kind: EditableTransactionKind; note: string; categoryId: string };

export function BulkCategoryReview({ categories }: { categories: Category[] }) {
  const title = useId();
  const client = useQueryClient();
  const [cue, setCue] = useState<Cue>({ kind: "expense", note: "", categoryId: "" });
  const [state, setState] = useState<"preview" | "applied" | "undone">("preview");
  const preview = useMutation({
    mutationFn: async (input: Cue) => categoryBulkPreviewSchema.parse(await api<unknown>("/api/categories/bulk-preview", {
      method: "POST",
      body: JSON.stringify(input),
    })),
    onSuccess: () => setState("preview"),
  });
  const transition = useMutation({
    mutationFn: (input: { token: string; action: "apply" | "undo" }) => api<{ status: "applied" | "undone" }>(
      `/api/categories/bulk-${input.action}`, {
        method: "POST",
        body: JSON.stringify({ token: input.token }),
      },
    ),
    onSuccess: async ({ status }) => {
      setState(status);
      await Promise.all([client.invalidateQueries({ queryKey: transactionKeys.all }), client.invalidateQueries({ queryKey: categoryPreferencesQuery.queryKey })]);
    },
  });
  const pending = preview.isPending || transition.isPending;
  const result = preview.data;
  const allowed = categories.filter((item) => !item.archived && item.type === categoryTypeFor(cue.kind));
  const selectClass = "min-h-10 rounded-lg border border-border bg-surface px-3 text-sm";

  function change(input: Partial<Cue>) {
    setCue((previous) => ({ ...previous, ...input }));
    preview.reset();
    transition.reset();
    setState("preview");
  }

  return <section aria-labelledby={title} className="space-y-3 border-t border-border pt-4">
    <h3 id={title} className="font-semibold">مرور گروهی تراکنش‌های بدون دسته</h3>
    <p className="text-sm text-muted-foreground">تطبیق توضیح دقیق در ۵۰۰ تراکنش تأییدشدهٔ اخیر، حداکثر ۳۰ مورد در هر پیش‌نمایش.</p>
    <form onSubmit={(event) => {
      event.preventDefault();
      transition.reset();
      preview.mutate(cue);
    }}>
      <fieldset className="grid gap-2 sm:grid-cols-2" disabled={pending || state === "applied"}>
        <Input aria-label="توضیح دقیق تراکنش‌ها" placeholder="توضیح دقیق تراکنش‌ها" required maxLength={60} value={cue.note}
          onChange={(event) => change({ note: event.target.value })} />
        <select aria-label="نوع تراکنش‌های گروهی" className={selectClass} value={cue.kind}
          onChange={(event) => change({ kind: event.target.value as EditableTransactionKind, categoryId: "" })}>
          {supportedKinds.map((kind) => <option value={kind} key={kind}>{kindLabels[kind]}</option>)}
        </select>
        <select aria-label="دستهٔ موردنظر" className={selectClass} required value={cue.categoryId}
          onChange={(event) => change({ categoryId: event.target.value })}>
          <option value="">انتخاب دسته</option>
          {allowed.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
        </select>
        <Button type="submit" disabled={!cue.note.trim() || !cue.categoryId}>پیش‌نمایش تغییر گروهی</Button>
      </fieldset>
    </form>
    {result && state === "preview" && <div className="space-y-2 rounded-lg bg-surface-muted p-3" aria-live="polite">
      <p>{persian.format(result.count)} تراکنش · {persian.format(rialToToman(result.amountRial))} تومان</p>
      {result.truncated && <p className="text-sm text-muted-foreground">این پیش‌نمایش محدود به بازهٔ بررسی و سقف انتخاب است.</p>}
      <div className="flex flex-wrap gap-2">
        {result.token && <Button disabled={pending} type="button" onClick={() =>
          transition.mutate({ token: result.token!, action: "apply" })}>تأیید و اعمال دسته</Button>}
        <Button disabled={pending} type="button" variant="outline" onClick={() => change({})}>بستن پیش‌نمایش</Button>
      </div>
    </div>}
    {result?.token && state === "applied" && <div className="flex flex-wrap items-center gap-2" aria-live="polite">
      <p>دسته روی {persian.format(result.count)} تراکنش اعمال شد.</p>
      <Button disabled={pending} type="button" variant="outline" onClick={() =>
        transition.mutate({ token: result.token!, action: "undo" })}>بازگردانی تغییر گروهی</Button>
      <Button disabled={pending} type="button" variant="ghost" onClick={() => change({})}>پایان مرور</Button>
    </div>}
    {state === "undone" && <p role="status">تغییر گروهی بازگردانده شد.</p>}
    {(preview.error || transition.error) && <p className="text-sm text-expense" role="alert">{(preview.error ?? transition.error)?.message}</p>}
  </section>;
}
