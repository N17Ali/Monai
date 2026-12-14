import { WaitingIndicator } from "@/components/ui/waiting-indicator";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import type { AccountBalance, ReviewedReconciliationCase, ReconciliationReview } from "@shared/contracts/accounts";
import { bankLabels } from "@shared/parsing/banks";
import { DatePicker } from "@jalali-js/react";
import { formatJalaliDateTime, jalaliToIso } from "@shared/parsing/jalali";
import { FlowActions, FlowButton } from "@/components/ui/flow-screen";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatJalaliShort, formatToman } from "@/lib/utils";
import { api } from "@/shared/api/client";
import { accountsQuery } from "./api";
import { TransferManagement } from "./transfer-management";
import { AccountMapping, AccountMergeForm } from "./account-mapping";

const typeLabels = { bank: "بانکی", cash: "وجه نقد", other: "سایر" };
const confidenceLabels = { known: "قابل محاسبه", uncertain: "نیازمند بررسی", unknown: "نامشخص" };
const money = (value: number | null) => value === null ? "نامشخص" : formatToman(value);
const controlClass = "h-12 w-full min-w-0 rounded-md border border-input bg-surface px-3";

function BalanceDateTime({ label, onChange }: { label: string; onChange: (value: string) => void }) {
  return <div className="min-w-0">
    <p>{label}</p>
    <DatePicker className="block w-full [&_input]:h-12 [&_input]:w-full [&_input]:min-w-0"
      defaultDate={null} placeholder={`انتخاب ${label}`} locale="fa" minuteStep={1} precision="datetime" system="jalali"
      onChange={(_, date) => {
        if (date.precision === "datetime") onChange(jalaliToIso(date.year, date.month, date.day, date.hour, date.minute));
      }} />
  </div>;
}

function AccountForm({ account, onDone }: { account?: AccountBalance; onDone: () => void }) {
  const cache = useQueryClient();
  const [type, setType] = useState(account?.type ?? "bank");
  const [openingDate, setOpeningDate] = useState("");
  const [openingError, setOpeningError] = useState(false);
  const initialDigits = account?.maskedIdentifier?.match(/[0-9۰-۹٠-٩]{4}$/u)?.[0] ?? "";
  const mutation = useMutation({
    mutationFn: (body: object) => api(account ? `/api/accounts/${account.id}` : "/api/accounts", {
      method: account ? "PATCH" : "POST", body: JSON.stringify(body),
    }),
    onSuccess: async () => { await cache.invalidateQueries({ queryKey: accountsQuery.queryKey }); onDone(); },
  });
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const amount = String(form.get("openingRial") ?? "");
    if (!account && Boolean(openingDate) !== Boolean(amount)) {
      setOpeningError(true);
      return;
    }
    setOpeningError(false);
    const digits = form.get("maskedIdentifier");
    mutation.mutate({
      name: form.get("name"), type, bankId: type === "bank" ? form.get("bankId") || null : null,
      maskedIdentifier: digits === initialDigits ? account?.maskedIdentifier ?? null : digits || null,
      includeInLiquidity: form.has("include"),
      ...(!account && openingDate && amount ? { opening: { observedAt: openingDate, balanceRial: Number(amount) } } : {}),
    });
  }
  return <form className="space-y-3 rounded-xl border border-border bg-surface p-4" onSubmit={save}>
    <h3 className="font-semibold">{account ? "ویرایش حساب" : "حساب جدید"}</h3>
    <label className="block">نام <Input defaultValue={account?.name} maxLength={80} name="name" required /></label>
    <label className="block">نوع <select className={controlClass} value={type} onChange={(event) => setType(event.target.value as AccountBalance["type"])} name="type">
      {Object.entries(typeLabels).map(([type, label]) => <option key={type} value={type}>{label}</option>)}
    </select></label>
    {type === "bank" && <label className="block">بانک
      <select className={controlClass} defaultValue={account?.bankId ?? ""} name="bankId">
        <option value="">انتخاب بانک (اختیاری)</option>
        {account?.bankId && !bankLabels.has(account.bankId) && <option value={account.bankId}>{account.bankId}</option>}
        {Array.from(bankLabels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select>
    </label>}
    <label className="block">۴ رقم پایانی حساب
      <Input defaultValue={initialDigits} dir="ltr" inputMode="numeric" maxLength={4} pattern="[0-9۰-۹٠-٩]{4}" name="maskedIdentifier" />
    </label>
    {!account && <div className="grid gap-3 sm:grid-cols-2">
      <label className="block">مانده آغازین (ریال) <Input name="openingRial" step={1} type="number" /></label>
      <BalanceDateTime label="تاریخ و زمان مانده آغازین" onChange={setOpeningDate} />
    </div>}
    {openingError && <p className="text-sm text-expense" role="alert">برای ثبت مانده آغازین، مبلغ و تاریخ و زمان را وارد کن.</p>}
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
  const [observedAt, setObservedAt] = useState("");
  function record(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (!observedAt) return;
    snapshot.mutate({
      source: "manual", balanceRial: Number(form.get("balanceRial")), note: form.get("note"),
      observedAt,
    });
  }
  return <div className="mt-4 space-y-3">
    <h4 className="font-semibold">مغایرت‌ها</h4>
    {cases.isLoading && <WaitingIndicator label="در حال بررسی مانده‌ها" />}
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
      <BalanceDateTime label="تاریخ و زمان مشاهده" onChange={setObservedAt} />
      <label>دلیل ثبت <Input maxLength={300} name="note" required /></label>
      {snapshot.isError && <p role="alert">{snapshot.error.message}</p>}
      {snapshot.isSuccess && <p role="status">مانده ثبت شد.</p>}
      <Button disabled={!observedAt || snapshot.isPending} type="submit" variant="outline">ثبت مانده</Button>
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
    <Button disabled={mutation.isPending} size="sm" type="submit" variant="outline">ذخیره وضعیت</Button>
  </form>;
}

export function AccountTools() {
  const [active, setActive] = useState<string>();
  const { data, isLoading, isError } = useQuery(accountsQuery);
  if (isLoading) return <WaitingIndicator label="در حال دریافت حساب‌ها" />;
  if (isError) return <p role="alert">دریافت حساب‌ها انجام نشد.</p>;
  const accounts = data?.accounts ?? [];
  const eligible = accounts.filter((account) => account.status === "active" || account.mergedIntoAccountRef);
  const tools = [
    { id: "match", title: "تطبیق شناسه بانکی", text: "شناسه‌های پیام بانکی را به حساب درست وصل کن.", content: () => <AccountMapping accounts={accounts} /> },
    { id: "merge", title: "ادغام حساب‌ها", text: "دو حساب تکراری را بررسی و در یک حساب ادغام کن.", content: () => <>
      {eligible.length < 2 && <p>برای ادغام، دو حساب لازم است.</p>}
      {eligible.map((account) => <article className="flow-card" key={account.id}>
        <h3 className="font-semibold">{account.name}{account.status === "archived" && " · بایگانی‌شده"}</h3>
        <AccountMergeForm accounts={accounts} source={account} />
      </article>)}
    </> },
    { id: "transfers", title: "مدیریت انتقال‌ها", text: "تراکنش‌های مرتبط را به انتقال بین حساب‌ها وصل کن.", content: () =>
      accounts.length > 1 ? <TransferManagement accounts={accounts} /> : <p>برای تطبیق انتقال، دو حساب لازم است.</p> },
  ];
  return <div className="space-y-3">
    {tools.map(({ id, title, text, content }) => <section className="flow-card space-y-2" key={id}>
      <h2 className="flow-card-title">{title}</h2>
      <p className="flow-hint">{text}</p>
      <FlowButton aria-expanded={active === id} aria-label={active === id ? `بستن ${title}` : `باز کردن ${title}`} className="w-full"
        onClick={() => setActive(active === id ? undefined : id)} variant="secondary">{active === id ? "بستن" : "باز کردن"}</FlowButton>
      <div hidden={active !== id} className={active === id ? "space-y-2 pt-2" : undefined}>{active === id && content()}</div>
    </section>)}
  </div>;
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
  return <section className="flex min-h-[calc(100dvh-100px)] flex-col gap-3 lg:min-h-0">
    {isLoading && <WaitingIndicator label="در حال دریافت حساب‌ها" />}
    {isError && <p role="alert">دریافت حساب‌ها انجام نشد.</p>}
    {archive.isError && <p role="alert">{archive.error.message}</p>}
    {data && <div className="space-y-3">
      <div className="flow-card text-right">
        <h2 className="flow-hint">مانده ثبت‌شده حساب‌ها</h2>
        <p className="mt-2 text-[26px] font-bold">{money(data.totalRial)}</p>
      </div>
      {data.unassignedTransactionCount > 0 && <p className="flow-hint">نیازمند تعیین حساب · {data.unassignedTransactionCount.toLocaleString("fa-IR")} تراکنش</p>}
      {editing === "new" && <AccountForm key="new" onDone={() => setEditing(null)} />}
      {data.accounts.map((account) => <article className="flow-card space-y-2" key={account.id}>
        <div className="flow-row">
          <h3 className="text-muted-foreground">{account.name}{account.maskedIdentifier && <> · <bdi>{account.maskedIdentifier}</bdi></>}{account.status === "archived" && " · بایگانی‌شده"}</h3>
          <strong>{money(account.balanceRial)}</strong>
        </div>
        <p className="flow-hint">{account.asOf ? `آخرین ثبت مانده: ${formatJalaliShort(account.asOf)}` : confidenceLabels[account.confidence]}</p>
        <FlowButton aria-expanded={account.id === expanded} className="w-full" onClick={() => setExpanded(account.id === expanded ? null : account.id)}
          variant="secondary">ثبت یا اصلاح مانده</FlowButton>
        {expanded === account.id && <>
          <AccountDetails account={account} />
          <details className="text-xs text-muted-foreground">
            <summary className="cursor-pointer">جزئیات حساب</summary>
            <div className="mt-2 space-y-2">
              <p>{typeLabels[account.type]}{account.bankId && ` · ${bankLabels.get(account.bankId) ?? account.bankId}`} · {confidenceLabels[account.confidence]}</p>
              <p>آخرین مانده گزارش‌شده {money(account.reportedBalanceRial)}</p>
              {account.computedThrough && <p>محاسبه تا {formatJalaliDateTime(account.computedThrough)}</p>}
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => setEditing(account)} size="sm" variant="outline">ویرایش</Button>
                {!account.mergedIntoAccountRef && <Button disabled={archive.isPending} onClick={() => archive.mutate(account)} size="sm" variant="outline">{account.status === "active" ? "بایگانی" : "فعال‌کردن"}</Button>}
              </div>
            </div>
          </details>
        </>}
        {editing && editing !== "new" && editing.id === account.id && <AccountForm account={editing} key={editing.id} onDone={() => setEditing(null)} />}
      </article>)}
    </div>}
    <FlowActions className="settings-actions mt-auto">
      <FlowButton disabled={!data} onClick={() => setEditing("new")}><span aria-hidden="true">＋</span> حساب جدید</FlowButton>
    </FlowActions>
  </section>;
}
