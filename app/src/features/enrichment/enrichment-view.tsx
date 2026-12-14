import { WaitingIndicator } from "@/components/ui/waiting-indicator";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { DatePicker } from "@jalali-js/react";
import { editableKindOf, enrichmentUpdateSchema, kindLabels, type EnrichmentUpdateInput, type Transaction } from "@shared/contracts/transaction";
import { rialToToman } from "@shared/money";
import { jalaliToIso, nowJalaliTehran } from "@shared/parsing/jalali";
import { FlowActions, FlowButton, FlowHeading } from "@/components/ui/flow-screen";
import { bankLabels } from "@shared/parsing/banks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { formatJalaliShort } from "@/lib/utils";
import { api } from "@/shared/api/client";
import { TransferEvidence } from "@/features/accounts/transfer-evidence";
import { AccountSelect } from "@/features/accounts/account-select";
import { accountsQuery } from "@/features/accounts/api";
import { transactionKeys } from "@/features/transactions/api";
import { enrichmentKeys, enrichmentQuery, verifyDraft } from "./api";
import { IosGroupReview } from "./ios-group-review";

import { categoryTypeFor } from "@shared/contracts/category";
import { categoryPreferencesQuery } from "@/features/categories/api";
import { CategoryPicker } from "@/features/categories/category-picker";

const kinds = ["expense", "income", "transfer_out", "transfer_in"] as const;
const amountFormatter = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

function amountDigits(value: string) {
  const latinDigits = value.replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit))).replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)));
  return latinDigits.replace(/\D/g, "");
}

function draftDefaults(draft: Transaction): EnrichmentUpdateInput {
  return { kind: editableKindOf(draft.kind), amountToman: rialToToman(draft.amountRial), note: draft.userNote ?? "", occurredAt: draft.occurredAt, categoryId: draft.categoryId, accountRef: draft.accountRef };
}

function jalaliPartsFromIso(iso: string) {
  const parts = nowJalaliTehran(new Date(iso));
  return { precision: "datetime", system: "jalali", year: parts.jy, month: parts.jm, day: parts.jd, hour: parts.hour, minute: parts.minute, second: 0, millisecond: 0 } as const;
}

function DraftForm({ draft, onAdvance }: { draft: Transaction; onAdvance: () => void }) {
  const queryClient = useQueryClient();
  const form = useForm<EnrichmentUpdateInput>({ resolver: zodResolver(enrichmentUpdateSchema), defaultValues: draftDefaults(draft) });
  const mutation = useMutation({ mutationFn: (values: EnrichmentUpdateInput) => verifyDraft(draft.id, values), onSuccess: async () => { await Promise.all([queryClient.invalidateQueries({ queryKey: enrichmentKeys.all }), queryClient.invalidateQueries({ queryKey: transactionKeys.all }), queryClient.invalidateQueries({ queryKey: accountsQuery.queryKey }), queryClient.invalidateQueries({ queryKey: categoryPreferencesQuery.queryKey })]); toast.success("تراکنش تأیید شد"); onAdvance(); }, onError: () => toast.error("تأیید تراکنش انجام نشد. اطلاعاتت حفظ شد.") });
  const reject = useMutation({ mutationFn: () => api(`/api/enrichment/${draft.id}`, { method: "DELETE" }), onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: enrichmentKeys.all }); toast.success("پیش‌نویس نادیده گرفته شد"); onAdvance(); }, onError: () => toast.error("نادیده گرفتن پیش‌نویس انجام نشد") });
  const errors = form.formState.errors;
  const errorText = (name: keyof EnrichmentUpdateInput) => errors[name]?.message;
  useEffect(() => { form.reset(draftDefaults(draft)); }, [draft.id]);
  const pending = mutation.isPending || reject.isPending;
  return <form className="flow-fields space-y-3" onSubmit={form.handleSubmit((values) => mutation.mutate({ ...values, categoryId: form.getFieldState("categoryId").isDirty ? values.categoryId : undefined }))}>
    <dl className="flow-card space-y-2">
      {draft.source === "ios_shortcut" && <div className="text-xs text-primary">میانبر iOS</div>}
      <div className="flow-row"><dt className="text-muted-foreground">بانک</dt><dd className="font-semibold">{draft.bankId ? bankLabels.get(draft.bankId) ?? draft.bankId : "پیام بانکی"}</dd></div>
      <div className="flow-row"><dt className="text-muted-foreground">مبلغ استخراج‌شده</dt><dd className="font-semibold">{new Intl.NumberFormat("fa-IR").format(rialToToman(draft.amountRial))} تومان</dd></div>
      <div className="flow-row"><dt className="text-muted-foreground">تاریخ استخراج‌شده</dt><dd className="font-semibold"><bdi>{draft.sourceDateText ?? formatJalaliShort(draft.occurredAt, true)}</bdi></dd></div>
    </dl>
    {draft.dateWasInferred && <p className="flow-card text-warning" role="status">این تاریخ از متن پیام حدس زده شده است. لطفاً بررسی کن.</p>}
    <Controller name="accountRef" control={form.control} render={({ field }) => <>
      <AccountSelect bankAlias={draft} draftId={draft.id} value={field.value} onChange={field.onChange} />
      <TransferEvidence accountRef={field.value} draftId={draft.id} onDone={onAdvance} />
    </>} />
    <div className="grid grid-cols-2 items-start gap-3.5">
      <label className="flow-label">نوع تراکنش
        <select className="flow-select mt-1.5" value={form.watch("kind")} onChange={(event) => {
          const kind = editableKindOf(event.target.value as EnrichmentUpdateInput["kind"]);
          if (categoryTypeFor(form.getValues("kind")) !== categoryTypeFor(kind) && form.getValues("categoryId")) form.setValue("categoryId", null, { shouldDirty: true });
          form.setValue("kind", kind, { shouldValidate: true });
        }}>
          {kinds.map((kind) => <option value={kind} key={kind}>{kindLabels[kind]}</option>)}
        </select>
        {errorText("kind") && <span className="text-expense">{errorText("kind")}</span>}
      </label>
      <Controller name="categoryId" control={form.control} render={({ field }) => <CategoryPicker compact kind={form.watch("kind")} note={form.watch("note")} value={field.value} onChange={field.onChange} />} />
    </div>
    <label className="flow-label" htmlFor="note">توضیح (اختیاری)
      <Textarea aria-invalid={!!errorText("note")} className="mt-1.5 min-h-[50px] resize-none rounded-[13px] bg-surface dark:bg-surface" id="note" {...form.register("note")} />
      {errorText("note") && <span className="text-expense">{errorText("note")}</span>}
    </label>
    {draft.originalMessage && <details className="text-sm">
      <summary className="flow-disclosure">مشاهده پیام اصلی</summary>
      <p className="flow-card mt-2 whitespace-pre-wrap leading-7">{draft.originalMessage}</p>
    </details>}
    <details className="text-sm" open={errors.amountToman || errors.occurredAt ? true : undefined}>
      <summary className="cursor-pointer text-muted-foreground">اصلاح مبلغ یا تاریخ</summary>
      <div className="mt-2 grid gap-3 sm:grid-cols-2">
        <Controller name="amountToman" control={form.control} render={({ field }) => <label className="flow-label" htmlFor="amountToman">مبلغ به تومان<Input aria-describedby={errorText("amountToman") ? "amountToman-error" : undefined} aria-invalid={errorText("amountToman") ? true : undefined} className="flow-input mt-2 text-right" dir="ltr" id="amountToman" inputMode="numeric" placeholder="45,000" type="text" value={Number.isFinite(field.value) && field.value > 0 ? amountFormatter.format(field.value) : ""} onBlur={field.onBlur} onChange={(event) => { const digits = amountDigits(event.target.value); field.onChange(digits ? Number(digits) : Number.NaN); }} ref={field.ref} />{errorText("amountToman") && <span className="mt-1 block text-sm text-expense" id="amountToman-error">{errorText("amountToman")}</span>}</label>} />
        <Controller name="occurredAt" control={form.control} render={({ field }) => <label className="flow-label">تاریخ و ساعت<DatePicker className="mt-2" defaultDate={field.value ? jalaliPartsFromIso(field.value) : null} locale="fa" minuteStep={1} onChange={(_, date) => { if (date.precision === "datetime") field.onChange(jalaliToIso(date.year, date.month, date.day, date.hour, date.minute)); }} precision="datetime" system="jalali" /></label>} />
      </div>
    </details>
    {mutation.isError && <p className="flow-card text-expense" role="alert">تأیید تراکنش انجام نشد. اطلاعات واردشده حفظ شده است.</p>}
    <FlowActions className="settings-actions mt-auto">
      <FlowButton aria-label="تأیید تراکنش" disabled={pending} type="submit">{mutation.isPending ? "در حال ذخیره" : "تأیید و بعدی"}</FlowButton>
      <FlowButton disabled={pending} onClick={() => { if (window.confirm("این پیش‌نویس حذف شود؟")) reject.mutate(); }} type="button" variant="secondary">نادیده گرفتن</FlowButton>
    </FlowActions>
  </form>;
}

export function EnrichmentView({ initialReviewId, onBack }: { initialReviewId?: string; onBack?: () => void } = {}) {
  const { data, isPending, isError, refetch } = useQuery(enrichmentQuery);
  const [iosOnly, setIosOnly] = useState(false);
  const [reviewId, setReviewId] = useState<string | null>(initialReviewId ?? null);
  if (isPending) return <WaitingIndicator label="در حال دریافت پیش‌نویس‌ها" />;
  if (isError) return <div role="alert"><p className="text-sm text-expense">پیش‌نویس‌ها بارگذاری نشدند.</p><Button className="mt-3" onClick={() => void refetch()} variant="secondary">تلاش دوباره</Button></div>;
  if (!data?.drafts.length) return <div className="grid min-h-72 place-content-center text-center"><h2 className="font-bold">همه تراکنش‌ها بررسی شده‌اند</h2><p className="mt-2 text-sm text-muted-foreground">پیام‌های جدید اینجا نمایش داده می‌شوند.</p></div>;
  const iosDrafts = data.drafts.filter((draft) => draft.source === "ios_shortcut");
  const showIosOnly = iosOnly && iosDrafts.length > 0;
  const drafts = showIosOnly ? iosDrafts : data.drafts;
  const reviewIndex = drafts.findIndex((draft) => draft.id === reviewId);
  const currentIndex = Math.max(0, reviewIndex);
  const order = new Intl.NumberFormat("fa-IR");
  const progress = `تراکنش ${order.format(currentIndex + 1)} از ${order.format(drafts.length)}`;
  return (
    <div className="draft-review space-y-3">
      {onBack ? <div className="draft-review-heading sticky top-0 z-20 bg-background lg:static"><FlowHeading onBack={onBack} title={showIosOnly && reviewIndex < 0 ? "بررسی گروهی پیش‌نویس‌ها" : "بررسی پیش‌نویس"} subtitle={<span aria-live="polite">{showIosOnly && reviewIndex < 0 ? `${order.format(iosDrafts.length)} پیش‌نویس` : progress}</span>} /></div> : <p aria-live="polite">{progress}</p>}
      {iosDrafts.length > 0 && (
        <div aria-label="فیلتر منبع پیش‌نویس" className="flex flex-wrap gap-2" role="group">
          <Button aria-pressed={!showIosOnly} onClick={() => { setIosOnly(false); setReviewId(null); }} size="sm" type="button" variant={showIosOnly ? "outline" : "secondary"}>همه پیش‌نویس‌ها</Button>
          <Button aria-pressed={showIosOnly} onClick={() => { setIosOnly(true); setReviewId(null); }} size="sm" type="button" variant={showIosOnly ? "secondary" : "outline"}>
            پیش‌نویس‌های iOS ({new Intl.NumberFormat("fa-IR").format(iosDrafts.length)})
          </Button>
        </div>
      )}
      {showIosOnly && reviewIndex < 0 ? <IosGroupReview drafts={iosDrafts} onReview={setReviewId} /> : (
        <>
          {showIosOnly && <Button onClick={() => setReviewId(null)} size="sm" type="button" variant="outline">بازگشت به گروه iOS</Button>}
          <DraftForm draft={drafts[currentIndex]} key={drafts[currentIndex].id} onAdvance={() => {
            setReviewId(null);
            if (showIosOnly && iosDrafts.length === 1) setIosOnly(false);
          }} />
        </>
      )}
    </div>
  );
}
