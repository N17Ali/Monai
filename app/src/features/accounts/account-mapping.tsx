import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { AccountBalance, AccountMappingCandidate, AccountMerge, AccountMergePreview } from "@shared/contracts/accounts";
import { formatJalaliDateTime } from "@shared/parsing/jalali";
import { Button } from "@/components/ui/button";
import { transactionKeys } from "@/features/transactions/api";
import { formatToman } from "@/lib/utils";
import { api } from "@/shared/api/client";
import { accountsQuery } from "./api";

const selectClass = "w-full rounded-lg border border-border bg-surface px-3 py-2";
const rial = (value: number | null) => value === null ? "نامشخص" : formatToman(value);
const post = (body: object) => ({ method: "POST", body: JSON.stringify(body) });

export function AccountMergeForm({ source, accounts }: { source: AccountBalance; accounts: AccountBalance[] }) {
  const [target, setTarget] = useState("");
  const cache = useQueryClient();
  const options = accounts.filter((item) => item.id !== source.id && item.status === "active" && item.type === source.type &&
    (!source.bankId || !item.bankId || source.bankId === item.bankId));
  const path = `/api/accounts/${source.id}/merge`;
  const preview = useMutation({
    mutationFn: (targetAccountRef: string) => api<{ preview: AccountMergePreview }>(`${path}/preview`, post({ targetAccountRef })),
  });
  const confirm = useMutation({
    mutationFn: (item: AccountMergePreview) => api(path, post({ targetAccountRef: item.targetAccountRef, version: item.version, confirmed: true })),
    onSuccess: () => cache.invalidateQueries({ queryKey: accountsQuery.queryKey }),
  });
  if (!options.length || source.status !== "active") return null;
  const item = preview.data?.preview;
  const current = item?.targetAccountRef === target ? item : undefined;
  return <details className="mt-3">
    <summary className="cursor-pointer">ادغام حساب تکراری</summary>
    <div className="mt-2 grid gap-2">
      <label>حساب مقصد
        <select className={selectClass} value={target} onChange={(event) => {
          setTarget(event.target.value);
          preview.reset();
          confirm.reset();
        }}>
          <option value="">انتخاب حساب مقصد</option>
          {options.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
        </select>
      </label>
      <Button disabled={!target || preview.isPending || confirm.isPending} onClick={() => preview.mutate(target)} size="sm" type="button" variant="outline">پیش‌نمایش ادغام</Button>
      {current && <div className="grid gap-2">
        <p>{current.sourceTransactionCount.toLocaleString("fa-IR")} تراکنش در ماندهٔ حساب مقصد لحاظ می‌شود. حساب مبدأ بایگانی می‌شود و سابقهٔ ادغام ثبت می‌شود.</p>
        {current.conflicts.includes("linked_transfer") && <p role="alert">بین این دو حساب انتقال تطبیق‌یافته وجود دارد. پیش از ادغام، آن را بررسی کنید.</p>}
        {current.conflicts.includes("incompatible_accounts") && <p role="alert">حساب‌ها اکنون قابل ادغام نیستند.</p>}
        {!current.conflicts.length && <>
          <p>ماندهٔ پیش‌بینی‌شدهٔ مقصد {rial(current.projectedBalanceRial)} · مجموع قطعی {rial(current.projectedTotalRial)}</p>
          <Button disabled={confirm.isPending} onClick={() => confirm.mutate(current)} size="sm" type="button">تأیید ادغام این دو حساب</Button>
        </>}
      </div>}
      {(preview.error || confirm.error) && <p role="alert">{(confirm.error ?? preview.error)?.message}</p>}
    </div>
  </details>;
}

function LegacyMappingRow({ candidate, accounts }: { candidate: AccountMappingCandidate; accounts: AccountBalance[] }) {
  const [target, setTarget] = useState(candidate.accountRef ?? "");
  const cache = useQueryClient();
  const confirmation = useMutation({
    mutationFn: () => api<{ assignedCount: number }>("/api/accounts/mappings", post({ accountRef: target, identifierKey: candidate.identifierKey })),
    onSuccess: () => Promise.all([
      cache.invalidateQueries({ queryKey: accountsQuery.queryKey }),
      cache.invalidateQueries({ queryKey: transactionKeys.all }),
    ]),
  });
  const options = accounts.filter((item) => item.type === "bank" && item.status === "active" && (!item.bankId || item.bankId === candidate.bankId));
  return <div className="space-y-2 rounded-lg border border-border p-3">
    <p>{candidate.bankId} · <bdi>{candidate.maskedIdentifier}</bdi> · {candidate.transactionCount.toLocaleString("fa-IR")} تراکنش</p>
    <label>حساب مرتبط
      <select className={selectClass} onChange={(event) => setTarget(event.target.value)} value={target} disabled={!!candidate.accountRef}>
        <option value="">انتخاب حساب</option>
        {options.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
    </label>
    <Button disabled={!target || confirmation.isPending || !options.some((item) => item.id === target)} onClick={() => confirmation.mutate()} size="sm" type="button" variant="outline">تأیید شناسه و تعیین حساب تراکنش‌ها</Button>
    {confirmation.isError && <p role="alert">{confirmation.error.message}</p>}
  </div>;
}

export function AccountMapping({ accounts }: { accounts: AccountBalance[] }) {
  const [open, setOpen] = useState(false);
  const mappings = useQuery({
    queryKey: ["accounts", "mappings"],
    queryFn: () => api<{ candidates: AccountMappingCandidate[]; unresolvedTransactionCount: number }>("/api/accounts/mappings"),
    enabled: open,
  });
  const audit = useQuery({
    queryKey: ["accounts", "merges"],
    queryFn: () => api<{ merges: AccountMerge[] }>("/api/accounts/merges"),
    enabled: open,
  });
  const comparison = useQuery({
    queryKey: ["accounts", "comparison"],
    queryFn: () => api<{ comparison: { legacyTotalRial: number; ledgerTotalRial: number | null; incompleteAccountCount: number } }>("/api/accounts?comparison"),
    enabled: open,
  });
  const accountName = (id: string) => accounts.find((item) => item.id === id)?.name ?? "حساب";
  return <details onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary className="cursor-pointer font-semibold">تعیین حساب داده‌های قبلی و سوابق ادغام</summary>
    <div className="mt-3 grid gap-3">
      {comparison.data?.comparison && <p className="text-sm">
        ماندهٔ روش قبلی {rial(comparison.data.comparison.legacyTotalRial)} · مجموع حساب‌های قطعی {rial(comparison.data.comparison.ledgerTotalRial)}
        {comparison.data.comparison.incompleteAccountCount > 0 && " · بعضی حساب‌ها ماندهٔ قطعی ندارند."}
      </p>}
      {mappings.data?.candidates.map((item) => <LegacyMappingRow candidate={item} accounts={accounts} key={item.identifierKey} />)}
      {!!mappings.data?.unresolvedTransactionCount && <p>برای {mappings.data.unresolvedTransactionCount.toLocaleString("fa-IR")} تراکنش شناسهٔ کامل موجود نیست. حساب را از صفحهٔ تراکنش تعیین کنید.</p>}
      {!!audit.data?.merges.length && <section>
        <h3 className="font-semibold">سوابق ادغام</h3>
        {audit.data.merges.map((record) => <p key={record.id}>
          {accountName(record.sourceAccountRef)} در {accountName(record.targetAccountRef)} · {formatJalaliDateTime(record.createdAt)}
        </p>)}
      </section>}
      {(mappings.isError || audit.isError || comparison.isError) && <p role="alert">دریافت اطلاعات تعیین حساب یا سوابق ادغام انجام نشد.</p>}
    </div>
  </details>;
}
