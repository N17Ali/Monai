import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { aiPrivacySchema } from "@shared/contracts/privacy";
import { api } from "@/shared/api/client";
import { Button } from "@/components/ui/button";

const endpoint = "/api/settings/ai-privacy";
const queryKey = ["ai-privacy"] as const;

export function AiPrivacySettings() {
  const cache = useQueryClient();
  const preference = useQuery({
    queryKey,
    queryFn: async () => aiPrivacySchema.parse(await api<unknown>(endpoint)),
  });
  const save = useMutation({
    mutationFn: async (enabled: boolean) => aiPrivacySchema.parse(await api<unknown>(endpoint, { method: "PUT", body: JSON.stringify({ enabled }) })),
    onSuccess: (saved) => cache.setQueryData(queryKey, saved),
  });

  return <section className="mt-4 rounded-xl border border-border bg-surface p-5" aria-labelledby="ai-privacy-title">
    <h2 className="font-semibold" id="ai-privacy-title">حریم خصوصی گفت‌وگو</h2>
    <p className="mt-1 text-sm text-muted-foreground" id="ai-privacy-disclosure">مانای برای پاسخ‌گویی، متن گفت‌وگو و اطلاعات مالی موردنیاز پاسخ را به Google AI می‌فرستد. با غیرفعال کردن این گزینه، درخواست‌های بعدی به Google AI ارسال نمی‌شوند.</p>
    {preference.isPending && <p className="mt-3 text-sm text-muted-foreground" role="status">در حال بارگیری تنظیمات…</p>}
    {preference.isError && <Button className="mt-3" variant="secondary" onClick={() => void preference.refetch()}>تلاش دوباره</Button>}
    {preference.data && <label className="mt-4 flex min-h-11 items-center gap-2 text-sm font-medium">
      <input type="checkbox" className="size-4 accent-primary" aria-describedby="ai-privacy-disclosure" checked={preference.data.enabled} disabled={save.isPending} onChange={(event) => save.mutate(event.currentTarget.checked)} />
      فعال‌سازی پاسخ‌های هوش مصنوعی
    </label>}
    {save.isError && <p className="mt-2 text-sm text-expense" role="alert">تنظیمات ذخیره نشد.</p>}
  </section>;
}
