import { zodResolver } from "@hookform/resolvers/zod";
import type { FormEvent } from "react";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";
import { kindLabels, type EditableTransactionKind } from "@shared/contracts/transaction";
import { categoryTypeFor } from "@shared/contracts/category";
import { jalaliToIso, nowJalaliTehran } from "@shared/parsing/jalali";
import { DateTimePicker, type PickedDateTime } from "./date-time-picker";
import { FlowActions, FlowButton } from "@/components/ui/flow-screen";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { AccountSelect } from "@/features/accounts/account-select";
import { CategoryPicker } from "@/features/categories/category-picker";

const kinds = ["expense", "income", "transfer_out", "transfer_in"] as const;
const amountFormatter = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const persianAmount = new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 0 });

function amountDigits(value: string) {
  const latinDigits = value
    .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)));
  return latinDigits.replace(/\D/g, "");
}

const formSchema = z.object({
  accountRef: z.string().uuid().nullable().optional(),
  kind: z.enum(kinds),
  amountToman: z.number().positive("مبلغ باید بیشتر از صفر باشد"),
  occurredAt: z.custom<PickedDateTime>((value) => value != null, "تاریخ را وارد کنید"),
  note: z.string().trim().max(300),
  categoryId: z.string().nullable().optional(),
});

export type TransactionFormValues = z.infer<typeof formSchema>;
export type TransactionFormSubmit = {
  accountRef?: string | null;
  kind: EditableTransactionKind;
  amountToman: number;
  occurredAt: string;
  note: string;
  categoryId?: string | null;
};

export function transactionFormDate(iso: string): PickedDateTime {
  const date = nowJalaliTehran(new Date(iso));
  return { year: date.jy, month: date.jm, day: date.jd, hour: date.hour, minute: date.minute };
}

export function newTransactionFormValues(): TransactionFormValues {
  const now = nowJalaliTehran();
  return { kind: "expense", amountToman: 0, occurredAt: { year: now.jy, month: now.jm, day: now.jd, hour: now.hour, minute: now.minute }, note: "" };
}

export function TransactionForm({ defaultValues, resetKey, pending, submitLabel, onSubmit, onCategoryOnlySubmit, onCancel, onDelete }: {
  defaultValues: TransactionFormValues;
  resetKey: string;
  pending: boolean;
  submitLabel: string;
  onSubmit: (values: TransactionFormSubmit) => void;
  onCategoryOnlySubmit?: (categoryId: string | null) => void;
  onCancel?: () => void;
  onDelete?: () => void;
}) {
  const form = useForm<TransactionFormValues>({ resolver: zodResolver(formSchema), defaultValues });
  const submitFullForm = form.handleSubmit((values) => {
    const picked = values.occurredAt;
    onSubmit({
      kind: values.kind,
      amountToman: values.amountToman,
      occurredAt: jalaliToIso(picked.year, picked.month, picked.day, picked.hour, picked.minute),
      note: values.note,
      ...(form.formState.dirtyFields.accountRef ? { accountRef: values.accountRef } : {}),
      categoryId: form.getFieldState("categoryId").isDirty ? values.categoryId : undefined,
    });
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    const categoryId = form.getFieldState("categoryId").isDirty ? form.getValues("categoryId") : undefined;
    if (categoryId !== undefined && onCategoryOnlySubmit &&
      !form.getFieldState("kind").isDirty && !form.getFieldState("amountToman").isDirty &&
      !form.getFieldState("occurredAt").isDirty && !form.getFieldState("note").isDirty && !form.getFieldState("accountRef").isDirty) {
      event.preventDefault();
      onCategoryOnlySubmit(categoryId);
      return;
    }
    void submitFullForm(event);
  }

  const compact = !!onCancel;
  const editing = !!onDelete;
  const kindLabel = "نوع تراکنش";
  function updateKind(kind: (typeof kinds)[number]) {
    if (categoryTypeFor(form.getValues("kind")) !== categoryTypeFor(kind) && form.getValues("categoryId")) {
      form.setValue("categoryId", null, { shouldDirty: true });
    }
    form.setValue("kind", kind, { shouldDirty: true });
  }
  const account = <Controller name="accountRef" control={form.control} render={({ field }) => <AccountSelect value={field.value} onChange={field.onChange} />} />;
  const category = <Controller name="categoryId" control={form.control} render={({ field }) =>
    <CategoryPicker compact={compact} kind={form.watch("kind")} note={form.watch("note")} value={field.value} onChange={field.onChange} />
  } />;

  const kindSelect = <label className="flow-label">{kindLabel}
    <select className="flow-select mt-1.5" value={form.watch("kind")} onChange={(event) => updateKind(event.target.value as (typeof kinds)[number])}>
      {kinds.map((kind) => <option value={kind} key={kind}>{kindLabels[kind]}</option>)}
    </select>
  </label>;

  return <form aria-busy={pending} className={compact ? "flex min-h-0 flex-1 flex-col" : "mt-5"} onSubmit={submit}>
    <fieldset className={cn("space-y-4 disabled:opacity-70", compact && "flow-body flow-fields")} disabled={pending}>
    {!compact && account}
    {!editing && <Controller name="kind" control={form.control} render={({ field }) => <fieldset>
      <legend className={compact ? "sr-only" : "mb-2 text-sm font-medium"}>نوع تراکنش</legend>
      <div className="grid grid-cols-2 gap-2.5">
        {kinds.map((kind) => <Button aria-pressed={field.value === kind} className={cn("h-11 rounded-[13px] font-semibold", field.value !== kind && "text-foreground")} variant={field.value === kind ? "default" : "secondary"} key={kind} type="button" onClick={() => {
          updateKind(kind);
        }}>{kindLabels[kind]}</Button>)}
      </div>
    </fieldset>} />}
    <Controller name="amountToman" control={form.control} render={({ field }) => <label className="block text-sm font-medium">مبلغ به تومان
      <Input className="mt-1.5 h-[50px] rounded-[13px] bg-surface text-right dark:bg-surface" dir="ltr" inputMode="numeric" placeholder="۴۸۰٬۰۰۰" type="text" value={Number.isFinite(field.value) && field.value > 0 ? (editing ? persianAmount : amountFormatter).format(field.value) : ""} onBlur={field.onBlur} onChange={(event) => { const digits = amountDigits(event.target.value); field.onChange(digits ? Number(digits) : Number.NaN); }} ref={field.ref} />
    </label>} />
    {form.formState.errors.amountToman?.message && <p className="text-sm text-expense">{form.formState.errors.amountToman.message}</p>}
    {compact && account}
    {editing && kindSelect}
    <div className={compact ? "grid grid-cols-2 items-start gap-3" : undefined}>
    <Controller name="occurredAt" control={form.control} render={({ field }) => <div>
      <span className="block text-sm font-medium">تاریخ و ساعت</span>
      <div className="mt-2"><DateTimePicker compact={compact} subtitle={editing ? "ویرایش تراکنش" : "ثبت دستی"} key={resetKey} onChange={field.onChange} value={field.value} /></div>
    </div>} />
    {compact && category}
    </div>
    {form.formState.errors.occurredAt?.message && <p className="text-sm text-expense">{form.formState.errors.occurredAt.message}</p>}
    <label className="block text-sm font-medium">{compact && !editing ? "توضیح (اختیاری)" : "توضیح"}
      <Textarea className={cn("mt-2", compact ? "min-h-[50px] resize-none rounded-[13px] bg-surface dark:bg-surface" : "min-h-20")} {...form.register("note")} />
    </label>
    {editing && <FlowButton className="w-full" onClick={onDelete} type="button" variant="secondary">حذف تراکنش</FlowButton>}
    {!compact && category}
    {!compact && <Button className="w-full" type="submit">{pending ? "در حال ذخیره..." : submitLabel}</Button>}
    </fieldset>
    {compact && <FlowActions>
      <FlowButton disabled={pending} type="submit">{pending ? "در حال ذخیره..." : submitLabel}</FlowButton>
      <FlowButton disabled={pending} onClick={onCancel} type="button" variant="secondary">انصراف</FlowButton>
    </FlowActions>}
  </form>;
}
