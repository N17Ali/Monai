import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import type { AccountBalance, ReviewedReconciliationCase, ReconciliationReview } from "@shared/contracts/accounts";
import { formatJalaliDateTime } from "@shared/parsing/jalali";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatToman } from "@/lib/utils";
import { api } from "@/shared/api/client";
import { transactionKeys } from "@/features/transactions/api";
import { accountsQuery } from "./api";
import { TransferManagement } from "./transfer-management";
import { AccountMapping, AccountMergeForm } from "./account-mapping";

const typeLabels = { bank: "بانکی", cash: "وجه نقد", other: "سایر" };
const confidenceLabels = { known: "قابل محاسبه", uncertain: "نیازمند بررسی", unknown: "نامشخص" };
const money = (value: number | null) => value === null ? "نامشخص" : formatToman(value);
const controlClass = "w-full rounded-lg border border-border bg-surface px-3 py-2";

function TransferForm({ accounts }: { accounts: AccountBalance[] }) {
  const cache = useQueryClient();
  const active = accounts.filter((account) => account.status === "active");
  const mutation = useMutation({
    mutationFn: (body: object) => api("/api/transfers", { method: "POST", body: JSON.stringify(body) }),
    onSuccess: () => Promise.all([
      cache.invalidateQueries({ queryKey: accountsQuery.queryKey }),
      cache.invalidateQueries({ queryKey: transactionKeys.all }),
    ]),
  });
  if (active.length < 2) return null;
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    mutation.mutate({
      fromAccountRef: form.get("from"), toAccountRef: form.get("to"),
      occurredAt: new Date(String(form.get("occurredAt"))).toISOString(),
      amountRial: Number(form.get("amount")), feeRial: Number(form.get("fee")), note: form.get("note"),
    });
  }
  return <details>
    <summary className="cursor-pointer font-semibold">انتقال بین حساب‌های خودم</summary>
    <form className="mt-3 grid gap-2" onSubmit={submit}>
      <label>حساب مبدأ <select className={controlClass} name="from" required>
        <option value="">انتخاب حساب</option>
        {active.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
      </select></label>
      <label>حساب مقصد <select className={controlClass} name="to" required>
        <option value="">انتخاب حساب</option>
        {active.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
      </select></label>
      <label>زمان انتقال <Input name="occurredAt" required type="datetime-local" /></label>
      <label>مبلغ (ریال) <Input min={1} name="amount" required step={1} type="number" /></label>
      <label>کارمزد (ریال) <Input min={0} name="fee" step={1} type="number" /></label>
      <label>یادداشت <Input maxLength={300} name="note" /></label>
      {mutation.isError && <p role="alert">{mutation.error.message}</p>}
      {mutation.isSuccess && <p role="status">انتقال ثبت شد.</p>}
      <Button disabled={mutation.isPending} type="submit">ثبت انتقال</Button>
    </form>
  </details>;
}

function AccountForm({ account, onDone }: { account?: AccountBalance; onDone: () => void }) {
  const cache = useQueryClient();
  const mutation = useMutation({
    mutationFn: (body: object) => api(account ? `/api/accounts/${account.id}` : "/api/accounts", {
      method: account ? "PATCH" : "POST", body: JSON.stringify(body),
    }),
    onSuccess: async () => { await cache.invalidateQueries({ queryKey: accountsQuery.queryKey }); onDone(); },
  });
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const date = String(form.get("openingDate") ?? "");
    const amount = String(form.get("openingRial") ?? "");
    mutation.mutate({
      name: form.get("name"), type: form.get("type"), bankId: form.get("bankId") || null,
      maskedIdentifier: form.get("maskedIdentifier") || null, includeInLiquidity: form.has("include"),
      ...(!account && date && amount ? { opening: { observedAt: new Date(date).toISOString(), balanceRial: Number(amount) } } : {}),
    });
  }
  return <form className="space-y-3 rounded-xl border border-border bg-surface p-4" onSubmit={save}>
    <h3 className="font-semibold">{account ? "ویرایش حساب" : "حساب جدید"}</h3>
    <label className="block">نام <Input defaultValue={account?.name} maxLength={80} name="name" required /></label>
    <label className="block">نوع <select className={controlClass} defaultValue={account?.type ?? "bank"} name="type">
      {Object.entries(typeLabels).map(([type, label]) => <option key={type} value={type}>{label}</option>)}
    </select></label>
    <label className="block">شناسه بانک <Input defaultValue={account?.bankId ?? ""} maxLength={40} name="bankId" /></label>
    <label className="block">رقم‌های پایانی حساب <Input defaultValue={account?.maskedIdentifier ?? ""} dir="ltr" maxLength={12} name="maskedIdentifier" /></label>
    {!account && <div className="grid gap-3 sm:grid-cols-2">
      <label className="block">ماندهٔ آغازین (ریال) <Input name="openingRial" step={1} type="number" /></label>
      <label className="block">تاریخ و زمان ماندهٔ آغازین <Input name="openingDate" type="datetime-local" /></label>
    </div>}
    <label className="flex items-center gap-2"><input defaultChecked={account?.includeInLiquidity ?? true} name="include" type="checkbox" /> در مجموع نقدینگی لحاظ شود</label>
    {mutation.isError && <p role="alert">{mutation.error.message}</p>}
    <div className="flex flex-wrap gap-2">
      <Button disabled={mutation.isPending} type="submit">ذخیره حساب</Button>
      <Button disabled={mutation.isPending} onClick={onDone} type="button" variant="outline">بازگشت</Button>
    </div>
  </form>;
}

function AccountDetails({ account }: { account: AccountBalance }) {
  const cache = useQueryClient();
  const key = ["accounts", account.id, "reconciliation"];
  const cases = useQuery({ queryKey: key, queryFn: () => api<{ cases: ReviewedReconciliationCase[] }>(`/api/accounts/${account.id}/reconciliation`) });
  const snapshot = useMutation({
    mutationFn: (body: object) => api(`/api/accounts/${account.id}/snapshots`, { method: "POST", body: JSON.stringify(body) }),
    onSuccess: () => cache.invalidateQueries({ queryKey: accountsQuery.queryKey }),
  });
  function record(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    snapshot.mutate({
      source: "manual", balanceRial: Number(form.get("balanceRial")), note: form.get("note"),
      observedAt: new Date(String(form.get("observedAt"))).toISOString(),
    });
  }
  return <div className="mt-4 space-y-3">
    <h4 className="font-semibold">مغایرت‌ها</h4>
    {cases.isLoading && <p role="status">در حال بررسی مانده‌ها…</p>}
    {cases.isError && <p role="alert">دریافت مغایرت‌ها انجام نشد.</p>}
    {cases.data && !cases.data.cases.length && <p>مغایرتی در مانده‌های ثبت‌شده پیدا نشد.</p>}
    {cases.data?.cases.map((item) => <div className="rounded-lg border border-border p-3" key={item.toSnapshotId}>
      <p>{formatJalaliDateTime(item.from)} تا {formatJalaliDateTime(item.to)}</p>
      <p>اختلاف {money(item.deltaRial)} · {item.transactionIds.length.toLocaleString("fa-IR")} تراکنش {item.confidence === "uncertain" && "· نیازمند بررسی"}</p>
      <ReviewForm accountId={account.id} item={item} key={item.caseVersion} />
    </div>)}
    <form className="grid gap-2" onSubmit={record}>
      <h4 className="font-semibold">ثبت مانده یا اصلاح مستند</h4>
      <label>مانده (ریال) <Input name="balanceRial" required step={1} type="number" /></label>
      <label>تاریخ و زمان مشاهده <Input name="observedAt" required type="datetime-local" /></label>
      <label>دلیل ثبت <Input maxLength={300} name="note" required /></label>
      {snapshot.isError && <p role="alert">{snapshot.error.message}</p>}
      {snapshot.isSuccess && <p role="status">مانده ثبت شد.</p>}
      <Button disabled={snapshot.isPending} type="submit" variant="outline">ثبت مانده</Button>
    </form>
  </div>;
}

const reviewLabels = { open: "در انتظار بررسی", deferred: "موکول‌شده", resolved: "رسیدگی‌شده" };

function ReviewForm({ accountId, item }: { accountId: string; item: ReviewedReconciliationCase }) {
  const cache = useQueryClient();
  const mutation = useMutation({
    mutationFn: (entry: Pick<ReconciliationReview, "status" | "note">) => api(`/api/accounts/${accountId}/reconciliation`, {
      method: "PATCH", body: JSON.stringify({
        ...entry, fromSnapshotId: item.fromSnapshotId, toSnapshotId: item.toSnapshotId, caseVersion: item.caseVersion,
      }),
    }),
    onSuccess: () => cache.invalidateQueries({ queryKey: ["accounts", accountId, "reconciliation"] }),
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    mutation.mutate({ status: form.get("status") as ReconciliationReview["status"], note: String(form.get("note")) });
  }
  return <form className="mt-2 grid gap-2" onSubmit={submit}>
    <p>وضعیت فعلی · {reviewLabels[item.review?.status ?? "open"]}</p>
    <label>وضعیت رسیدگی <select className={controlClass} defaultValue={item.review?.status ?? "open"} name="status">
      {Object.entries(reviewLabels).map(([status, title]) => <option key={status} value={status}>{title}</option>)}
    </select></label>
    <label>یادداشت رسیدگی <Input defaultValue={item.review?.note} maxLength={300} name="note" required /></label>
    {mutation.isError && <p role="alert">{mutation.error.message}</p>}
    <Button disabled={mutation.isPending} size="sm" type="submit" variant="outline">ذخیرهٔ وضعیت</Button>
  </form>;
}

export function AccountsView() {
  const { data, isLoading, isError } = useQuery(accountsQuery);
  const cache = useQueryClient();
  const [editing, setEditing] = useState<AccountBalance | "new" | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const archive = useMutation({
    mutationFn: (account: AccountBalance) => api(`/api/accounts/${account.id}`, {
      method: "PATCH", body: JSON.stringify({ status: account.status === "active" ? "archived" : "active" }),
    }),
    onSuccess: () => cache.invalidateQueries({ queryKey: accountsQuery.queryKey }),
  });
  return <section className="space-y-4 rounded-xl border border-border bg-surface p-5">
    <div className="flex items-center justify-between gap-3">
      <h2 className="font-semibold">حساب‌ها</h2>
      <Button onClick={() => setEditing("new")} variant="outline">افزودن حساب</Button>
    </div>
    {editing && <AccountForm account={editing === "new" ? undefined : editing} key={editing === "new" ? editing : editing.id} onDone={() => setEditing(null)} />}
    {isLoading && <p role="status">در حال دریافت حساب‌ها…</p>}
    {isError && <p role="alert">دریافت حساب‌ها انجام نشد.</p>}
    {archive.isError && <p role="alert">{archive.error.message}</p>}
    {data && <div className="space-y-3">
      <p><strong>مجموع ماندهٔ قطعی</strong> {money(data.totalRial)}</p>
      <TransferForm accounts={data.accounts} />
      {data.accounts.length > 1 && <TransferManagement accounts={data.accounts} />}
      <AccountMapping accounts={data.accounts} />
      {data.unassignedTransactionCount > 0 && <p>نیازمند تعیین حساب · {data.unassignedTransactionCount.toLocaleString("fa-IR")} تراکنش</p>}
      {data.accounts.map((account) => <article className="rounded-lg border border-border p-3" key={account.id}>
        <h3 className="font-semibold">{account.name} · {typeLabels[account.type]} {account.status === "archived" && "· بایگانی‌شده"}</h3>
        <p>{[account.bankId, account.maskedIdentifier].filter(Boolean).join(" · ")}</p>
        <p>ماندهٔ محاسبه‌شده {money(account.balanceRial)} · {confidenceLabels[account.confidence]}</p>
        <p>آخرین ماندهٔ گزارش‌شده {money(account.reportedBalanceRial)} {account.asOf && `· ${formatJalaliDateTime(account.asOf)}`}</p>
        {account.computedThrough && <p>محاسبه تا {formatJalaliDateTime(account.computedThrough)}</p>}
        <div className="mt-2 flex flex-wrap gap-2">
          <Button onClick={() => setEditing(account)} size="sm" variant="outline">ویرایش</Button>
          {!account.mergedIntoAccountRef && <Button disabled={archive.isPending} onClick={() => archive.mutate(account)} size="sm" variant="outline">{account.status === "active" ? "بایگانی" : "فعال‌کردن"}</Button>}
          <Button aria-expanded={account.id === expanded} onClick={() => setExpanded(account.id === expanded ? null : account.id)} size="sm" variant="outline">بررسی مانده</Button>
        </div>
        {expanded === account.id && <AccountDetails account={account} />}
        <AccountMergeForm accounts={data.accounts} source={account} />
      </article>)}
    </div>}
  </section>;
}
