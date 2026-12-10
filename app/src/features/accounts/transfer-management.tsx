import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { AccountBalance, TransferLink } from "@shared/contracts/accounts";
import type { Transaction } from "@shared/contracts/transaction";
import { formatJalaliDateTime } from "@shared/parsing/jalali";
import { Button } from "@/components/ui/button";
import { transactionsQuery } from "@/features/transactions/api";
import { formatToman } from "@/lib/utils";
import { api } from "@/shared/api/client";
import { accountsQuery } from "./api";

type Candidate = { outTxId: string; inTxId: string; accountRef: string; occurredAt: string };

export function TransferManagement({ accounts }: { accounts: AccountBalance[] }) {
  const [outTxId, setOutTxId] = useState("");
  const cache = useQueryClient();
  const ledger = useQuery(transactionsQuery);
  const links = useQuery({
    queryKey: ["accounts", "transfer-links"],
    queryFn: () => api<{ links: TransferLink[] }>("/api/transfers"),
  });
  const candidates = useQuery({
    queryKey: ["accounts", "transfer-candidates", outTxId],
    queryFn: () => api<{ candidates: Candidate[] }>(`/api/transfers/match?outTxId=${encodeURIComponent(outTxId)}`),
    enabled: !!outTxId,
  });
  const update = useMutation({
    mutationFn: (choice: Candidate | string) => typeof choice === "string"
      ? api(`/api/transfers/${encodeURIComponent(choice)}/link`, { method: "DELETE" })
      : api("/api/transfers/match", { method: "POST", body: JSON.stringify(choice) }),
    onSuccess: async () => {
      setOutTxId("");
      await cache.invalidateQueries({ queryKey: accountsQuery.queryKey });
    },
  });
  const transferLinks = links.data?.links ?? [];
  const linkedOut = new Set(transferLinks.map((item) => item.outTxId));
  const transactions = ledger.data?.transactions ?? [];
  const transactionsById = new Map(transactions.map((item) => [item.id, item]));
  const accountName = (id: string | null | undefined) => accounts.find((item) => item.id === id)?.name ?? "حساب نامشخص";
  const available = transactions.filter((item) => item.accountRef && !linkedOut.has(item.id) &&
    (item.kind === "transfer_out" || item.kind === "cash_withdrawal"));
  const description = (out: Transaction | undefined, incoming: Transaction | undefined) =>
    `${accountName(out?.accountRef)} ← ${accountName(incoming?.accountRef)}${out ? ` · ${formatToman(out.amountRial)}` : ""}`;

  return <details>
    <summary className="cursor-pointer font-semibold">تطبیق انتقال‌ها</summary>
    <div className="mt-3 space-y-3">
      {transferLinks.map((item) => <div className="flex flex-wrap items-center justify-between gap-2" key={item.id}>
        <p>{description(transactionsById.get(item.outTxId), transactionsById.get(item.inTxId))}</p>
        <Button disabled={update.isPending} onClick={() => update.mutate(item.id)} size="sm" type="button" variant="outline">برداشتن تطبیق</Button>
      </div>)}
      {available.length > 0 && <label className="block text-sm">انتقال خروجی یا برداشت
        <select className="mt-2 w-full rounded-lg border border-border bg-surface px-3 py-2" value={outTxId} onChange={(event) => setOutTxId(event.target.value)}>
          <option value="">انتخاب تراکنش</option>
          {available.map((item) => <option key={item.id} value={item.id}>
            {accountName(item.accountRef)} · {formatToman(item.amountRial)} · {formatJalaliDateTime(item.occurredAt)}
          </option>)}
        </select>
      </label>}
      {outTxId && candidates.isFetching && <p role="status">در حال بررسی انتقال‌ها…</p>}
      {outTxId && candidates.data?.candidates.length === 0 && <p>انتقال ورودی سازگاری برای این تراکنش پیدا نشد.</p>}
      {candidates.data?.candidates.map((item) => <div className="flex flex-wrap items-center justify-between gap-2" key={item.inTxId}>
        <p>{accountName(item.accountRef)} · {formatJalaliDateTime(item.occurredAt)}</p>
        <Button disabled={update.isPending} onClick={() => update.mutate(item)} size="sm" type="button" variant="outline">تأیید تطبیق</Button>
      </div>)}
      {update.isError && <p role="alert">{update.error.message}</p>}
    </div>
  </details>;
}
