import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { enrichmentUpdateSchema, kindLabels, type Transaction } from "@shared/contracts/transaction";
import { rialToToman, tomanToRial } from "@shared/money";
import { formatJalaliDateTime, jalaliMonthLength, jalaliToIso } from "@shared/parsing/jalali";
import { normalizeDigits } from "@shared/parsing/sms";
import { Button } from "@/components/ui/button";
import { transactionKeys } from "@/features/transactions/api";
import { enrichmentKeys, verifyDraft } from "./api";

const number = new Intl.NumberFormat("fa-IR");

function verificationValues(draft: Transaction) {
  if (draft.status !== "needs_review" || draft.source !== "ios_shortcut" ||
      draft.dateWasInferred || !draft.bankId || !Number.isSafeInteger(draft.amountRial)) return null;

  // Only submit dates whose full bank timestamp can be verified without using
  // the parser's fallback year or midnight defaults.
  const date = normalizeDigits(draft.sourceDateText ?? "");
  const match = date.match(/^(1[34]\d{2})[/.](\d{1,2})[/.](\d{1,2})[-_\s](\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const [year, month, day, hour, minute] = match.slice(1).map(Number);
  if (month < 1 || month > 12 || day < 1 || day > jalaliMonthLength(year, month) ||
      hour > 23 || minute > 59 || jalaliToIso(year, month, day, hour, minute) !== draft.occurredAt) return null;

  const amountToman = rialToToman(draft.amountRial);
  if (tomanToRial(amountToman) !== draft.amountRial) return null;
  const input = enrichmentUpdateSchema.safeParse({
    kind: draft.kind,
    amountToman,
    note: draft.userNote ?? "",
    occurredAt: draft.occurredAt,
  });
  return input.success ? input.data : null;
}

export function IosGroupReview({ drafts, onReview }: { drafts: Transaction[]; onReview: (id: string) => void }) {
  const queryClient = useQueryClient();
  const [selection, setSelection] = useState<Set<string>>(new Set());
  const rows = drafts.map((draft) => ({ draft, values: verificationValues(draft) }));
  const selected = rows.filter(({ draft, values }) => values && selection.has(draft.id));
  const approval = useMutation({
    mutationFn: async (entries: typeof selected) => {
      const succeeded: string[] = [];
      for (const { draft, values } of entries) {
        if (!values) continue;
        try {
          await verifyDraft(draft.id, values);
          succeeded.push(draft.id);
        } catch {
          // Other explicitly selected drafts can still be approved. The
          // failed entries remain selected if they are still pending.
        }
      }
      return { succeeded, failures: entries.length - succeeded.length };
    },
    onSuccess: async ({ succeeded }) => {
      setSelection((previous) => {
        const remaining = new Set(previous);
        for (const id of succeeded) remaining.delete(id);
        return remaining;
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: enrichmentKeys.all }),
        queryClient.invalidateQueries({ queryKey: transactionKeys.all }),
      ]);
    },
  });

  return (
    <section aria-labelledby="ios-group-heading" className="space-y-3 rounded-xl border border-border bg-surface p-4">
      <h2 className="font-semibold" id="ios-group-heading">بررسی گروهی پیش‌نویس‌های iOS</h2>
      <p className="text-sm text-muted-foreground">اطلاعات هر تراکنش را بررسی کن و مواردی را که می‌خواهی تأیید شوند انتخاب کن.</p>
      <ul className="divide-y divide-border">
        {rows.map(({ draft, values }) => {
          const label = `${draft.bankId ?? "پیام بانکی"}، ${kindLabels[draft.kind]}، ${number.format(rialToToman(draft.amountRial))} تومان، ${formatJalaliDateTime(draft.occurredAt)}`;
          return (
            <li className="flex flex-wrap items-center justify-between gap-2 py-3" key={draft.id}>
              <label className="flex items-start gap-2 text-sm">
                <input
                  checked={values !== null && selection.has(draft.id)}
                  disabled={!values || approval.isPending}
                  onChange={(event) => {
                    const checked = event.currentTarget.checked;
                    setSelection((previous) => {
                      const next = new Set(previous);
                      if (checked) next.add(draft.id);
                      else next.delete(draft.id);
                      return next;
                    });
                  }}
                  type="checkbox"
                />
                <span>{label}{!values && <small className="block text-muted-foreground">نیازمند بررسی تکی</small>}</span>
              </label>
              <Button aria-label={`بررسی تکی ${label}`} disabled={approval.isPending} onClick={() => onReview(draft.id)} size="sm" type="button" variant="outline">بررسی تکی</Button>
            </li>
          );
        })}
      </ul>
      <Button disabled={selected.length === 0 || approval.isPending} onClick={() => approval.mutate(selected)} type="button">
        {approval.isPending ? "در حال تأیید" : `تأیید موارد انتخاب‌شده (${number.format(selected.length)})`}
      </Button>
      {approval.data && approval.data.failures > 0 && (
        <p className="text-sm text-expense" role="alert">
          {number.format(approval.data.succeeded.length)} مورد تأیید شد. تأیید {number.format(approval.data.failures)} مورد انجام نشد.
        </p>
      )}
      {approval.data && approval.data.failures === 0 && <p className="text-sm" role="status">موارد انتخاب‌شده تأیید شدند.</p>}
    </section>
  );
}
