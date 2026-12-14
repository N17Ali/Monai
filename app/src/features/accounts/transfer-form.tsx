import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { jalaliToIso } from "@shared/parsing/jalali";
import { WaitingIndicator } from "@/components/ui/waiting-indicator";
import { FlowActions, FlowButton } from "@/components/ui/flow-screen";
import { Input } from "@/components/ui/input";
import { DateTimePicker } from "@/features/transactions/date-time-picker";
import { transactionFormDate } from "@/features/transactions/transaction-form";
import { transactionKeys } from "@/features/transactions/api";
import { api } from "@/shared/api/client";
import { accountsQuery } from "./api";

export function TransferForm({ onCancel, onSaved }: { onCancel: () => void; onSaved: () => void }) {
  const { data, isLoading, isError } = useQuery(accountsQuery);
  const cache = useQueryClient();
  const [when, setWhen] = useState(() => transactionFormDate(new Date().toISOString()));
  const active = data?.accounts.filter((account) => account.status === "active") ?? [];
  const mutation = useMutation({
    mutationFn: (body: object) => api("/api/transfers", { method: "POST", body: JSON.stringify(body) }),
    onSuccess: async () => {
      await Promise.all([
        cache.invalidateQueries({ queryKey: accountsQuery.queryKey }),
        cache.invalidateQueries({ queryKey: transactionKeys.all }),
      ]);
      toast.success("انتقال ثبت شد.");
      onSaved();
    },
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    mutation.mutate({
      fromAccountRef: form.get("from"),
      toAccountRef: form.get("to"),
      occurredAt: jalaliToIso(when.year, when.month, when.day, when.hour, when.minute),
      amountRial: Number(form.get("amount")),
      feeRial: Number(form.get("fee")),
      note: form.get("note"),
    });
  }
  if (isLoading) return <WaitingIndicator label="در حال دریافت حساب‌ها" />;
  if (isError) return <p className="flow-body" role="alert">دریافت حساب‌ها انجام نشد.</p>;
  if (active.length < 2) return <p className="flow-body">برای ثبت انتقال، دست‌کم دو حساب فعال لازم است.</p>;

  return <form className="flex min-h-0 flex-1 flex-col" onSubmit={submit}>
    <fieldset className="flow-body" disabled={mutation.isPending}>
      {([["from", "حساب مبدأ"], ["to", "حساب مقصد"]] as const).map(([field, label]) => <div key={field}>
        <label className="flow-label" htmlFor={`transfer-${field}`}>{label}</label>
        <select className="flow-select mt-1.5" id={`transfer-${field}`} name={field} required>
          <option value="">انتخاب حساب</option>
          {active.map((account) => <option key={account.id} value={account.id}>{account.name}{account.maskedIdentifier && ` · ${account.maskedIdentifier}`}</option>)}
        </select>
      </div>)}
      <div className="grid grid-cols-2 gap-3.5">
        <label className="flow-label">مبلغ (ریال)<Input className="flow-input mt-1.5 text-right" dir="ltr" min={1} name="amount" required step={1} type="number" /></label>
        <label className="flow-label">کارمزد (ریال)<Input className="flow-input mt-1.5 text-right" defaultValue={0} dir="ltr" min={0} name="fee" step={1} type="number" /></label>
      </div>
      <div className="space-y-1.5"><span className="flow-label">زمان انتقال</span>
        <DateTimePicker compact onChange={setWhen} subtitle="ثبت تراکنش" value={when} />
      </div>
      <label className="flow-label">یادداشت (اختیاری)<Input className="flow-input mt-1.5" maxLength={300} name="note" /></label>
      {mutation.isError && <p className="text-expense" role="alert">{mutation.error.message}</p>}
    </fieldset>
    <FlowActions>
      <FlowButton disabled={mutation.isPending} type="submit">ثبت انتقال</FlowButton>
      <FlowButton disabled={mutation.isPending} onClick={onCancel} type="button" variant="secondary">انصراف</FlowButton>
    </FlowActions>
  </form>;
}
