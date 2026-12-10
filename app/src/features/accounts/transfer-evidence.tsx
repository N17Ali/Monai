import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatJalaliDateTime } from "@shared/parsing/jalali";
import { Button } from "@/components/ui/button";
import { enrichmentKeys } from "@/features/enrichment/api";
import { transactionKeys } from "@/features/transactions/api";
import { formatToman } from "@/lib/utils";
import { api } from "@/shared/api/client";
import { accountsQuery } from "./api";

type Candidate = { id: string; occurredAt: string; amountRial: number; userNote: string | null };

export function TransferEvidence({ draftId, accountRef, onDone }: {
  draftId: string;
  accountRef?: string | null;
  onDone: () => void;
}) {
  const cache = useQueryClient();
  const path = `/api/enrichment/${encodeURIComponent(draftId)}/transfer-match`;
  const { data } = useQuery({
    queryKey: ["transfer-evidence", draftId, accountRef],
    queryFn: () => api<{ candidates: Candidate[] }>(`${path}?accountRef=${encodeURIComponent(accountRef ?? "")}`),
    enabled: !!accountRef,
  });
  const mutation = useMutation({
    mutationFn: (legId: string) => api(path, { method: "POST", body: JSON.stringify({ accountRef, legId }) }),
    onSuccess: async () => {
      await Promise.all([accountsQuery.queryKey, transactionKeys.all, enrichmentKeys.all].map((queryKey) => cache.invalidateQueries({ queryKey })));
      onDone();
    },
  });
  if (!data?.candidates?.length) return null;
  return <section className="mt-3 space-y-2 rounded-lg border border-border p-3">
    <h3 className="text-sm font-semibold">این پیام ممکن است مربوط به انتقال ثبت‌شده باشد.</h3>
    <p className="text-sm">اگر همین انتقال است، پیام را به آن وصل کن تا مبلغ دوباره ثبت نشود.</p>
    {data.candidates.map((item) => <div className="flex flex-wrap items-center justify-between gap-2" key={item.id}>
      <p className="text-sm">{formatJalaliDateTime(item.occurredAt)} · {formatToman(item.amountRial)} {item.userNote && `· ${item.userNote}`}</p>
      <Button disabled={mutation.isPending} onClick={() => mutation.mutate(item.id)} size="sm" type="button" variant="outline">اتصال به همین انتقال</Button>
    </div>)}
    {mutation.isError && <p role="alert">{mutation.error.message}</p>}
  </section>;
}
