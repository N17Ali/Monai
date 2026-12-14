import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useRef, useState, type RefObject } from "react";
import { Controller, useForm } from "react-hook-form";
import { clipboardImportSchema } from "@shared/contracts/transaction";
import { bankLabels } from "@shared/parsing/banks";
import { FlowActions, FlowButton, FlowDrawer } from "@/components/ui/flow-screen";
import { Textarea } from "@/components/ui/textarea";
import { Spinner } from "@/components/ui/spinner";
import { formatJalaliShort, formatToman } from "@/lib/utils";
import { useClipboardImport } from "./capture";

function ClipboardImportForm({ onDone, onCreated, onSaved, textRef }: {
  onDone: () => void; onCreated: (id?: string) => void; onSaved: (saved: boolean) => void; textRef: RefObject<HTMLTextAreaElement | null>;
}) {
  const form = useForm({ resolver: zodResolver(clipboardImportSchema), defaultValues: { text: "" } });
  const [clipboardMessage, setClipboardMessage] = useState("");
  const { mutation, created, draft } = useClipboardImport();

  async function readClipboard(manual = false) {
    try {
      const text = await navigator.clipboard.readText();
      if (text && (manual || !form.getValues("text"))) {
        form.setValue("text", text, { shouldValidate: true });
        if (manual) setClipboardMessage("پیام از کلیپ‌بورد خوانده شد");
      }
    } catch {
      if (manual) setClipboardMessage("دسترسی به کلیپ‌بورد ممکن نیست. پیام را دستی در کادر جای‌گذاری کن.");
    }
    if (manual) textRef.current?.focus();
  }

  useEffect(() => { void readClipboard(); }, []);
  useEffect(() => { if (created) onSaved(true); }, [created, onSaved]);

  if (created) return <>
    <div className="flow-body">
      <div className="flow-card" role="status">
        <h2 className="font-semibold text-income">پیش‌نویس آماده بررسی است</h2>
        <p className="flow-hint mt-2">پس از تأیید، این تراکنش در گزارش‌ها نمایش داده می‌شود.</p>
      </div>
      {draft && <dl className="flow-card space-y-2">
        <div className="flow-row"><dt className="text-muted-foreground">مبلغ</dt><dd className="font-semibold">{formatToman(draft.amountRial)}</dd></div>
        <div className="flow-row"><dt className="text-muted-foreground">بانک</dt><dd className="font-semibold">{draft.bankId ? bankLabels.get(draft.bankId) ?? draft.bankId : "نامشخص"}</dd></div>
        <div className="flow-row"><dt className="text-muted-foreground">تاریخ</dt><dd className="font-semibold">{formatJalaliShort(draft.occurredAt, true)}</dd></div>
      </dl>}
    </div>
    <FlowActions>
      <FlowButton autoFocus onClick={() => onCreated(created.id)}>بررسی پیش‌نویس</FlowButton>
      <FlowButton onClick={onDone} variant="secondary">بعداً</FlowButton>
    </FlowActions>
  </>;

  return <form className="flex min-h-0 flex-1 flex-col" onSubmit={form.handleSubmit((values) => mutation.mutate(values))}>
    <div className="flow-body">
      <h2 className="text-base font-bold">متن پیام بانکی</h2>
      <p className="flow-hint">متن کامل پیام را وارد کن تا مبلغ و تاریخ استخراج شوند.</p>
      <Controller name="text" control={form.control} render={({ field, fieldState }) => <>
        <Textarea {...field} ref={(node) => { textRef.current = node; field.ref(node); }}
          aria-label="متن پیام" aria-invalid={fieldState.invalid} className="min-h-[165px] resize-none rounded-[15px] bg-surface text-[13px] placeholder:text-[13px] dark:bg-surface"
          placeholder="پیام بانکی را اینجا جای‌گذاری کنید" />
        {fieldState.error && <p className="text-sm text-expense" role="alert">{fieldState.error.message}</p>}
      </>} />
      <FlowButton className="w-full" disabled={mutation.isPending} onClick={() => void readClipboard(true)} type="button" variant="secondary">جای‌گذاری از کلیپ‌بورد</FlowButton>
      {clipboardMessage && <p className="flow-hint" role="status">{clipboardMessage}</p>}
      <div className="flow-card">
        <h2 className="flow-card-title">پیش از تأیید</h2>
        <p className="flow-hint mt-2">پیام به پیش‌نویس تبدیل می‌شود. بعد از تأیید، تراکنش در گزارش‌ها نمایش داده می‌شود.</p>
      </div>
      <p className="flow-hint">پیام‌های حاوی رمز ذخیره نمی‌شوند.</p>
    </div>
    <FlowActions>
      <FlowButton aria-busy={mutation.isPending || undefined} disabled={mutation.isPending} type="submit">{mutation.isPending && <Spinner />}ذخیره پیش‌نویس</FlowButton>
    </FlowActions>
  </form>;
}

export function ClipboardImportDialog({ open, onBack, onDone, onCreated }: {
  open: boolean; onBack: () => void; onDone: () => void; onCreated: (id?: string) => void;
}) {
  const [saved, setSaved] = useState(false);
  const textRef = useRef<HTMLTextAreaElement>(null);
  // A new import begins with a fresh heading and form.
  useEffect(() => { if (!open) setSaved(false); }, [open]);
  return <FlowDrawer open={open} onBack={saved ? onDone : onBack} initialFocus={textRef} title="ورود پیام بانکی" subtitle={saved ? "پیش‌نویس ذخیره شد" : undefined}>
    {open && <ClipboardImportForm onDone={onDone} onCreated={onCreated} onSaved={setSaved} textRef={textRef} />}
  </FlowDrawer>;
}
