import { WaitingIndicator } from "@/components/ui/waiting-indicator";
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

  return <section className="space-y-3" aria-labelledby="ai-privacy-title">
    <div className="flow-card p-[15px]">
      <h2 className="flow-card-title" id="ai-privacy-title">حریم خصوصی گفت‌وگو</h2>
      <p className="flow-hint mt-2" id="ai-privacy-disclosure">برای پاسخ‌گویی، متن گفت‌وگو و اطلاعات مالی موردنیاز به Google AI فرستاده می‌شود. با خاموش‌کردن این گزینه، درخواست‌های بعدی ارسال نمی‌شوند.</p>
    </div>
    {preference.isPending && <WaitingIndicator label="در حال بارگیری تنظیمات" />}
    {preference.isError && <Button className="mt-3" variant="secondary" onClick={() => void preference.refetch()}>تلاش دوباره</Button>}
    {preference.data && <label className="flow-card flex min-h-14 cursor-pointer items-center justify-between gap-2 font-semibold">
      فعال‌سازی پاسخ‌های هوش مصنوعی
      <span className="relative shrink-0" dir="ltr">
        <input type="checkbox" className="peer absolute inset-0 z-10 size-full cursor-pointer opacity-0" aria-describedby="ai-privacy-disclosure" checked={preference.data.enabled} disabled={save.isPending} onChange={(event) => save.mutate(event.currentTarget.checked)} />
        <span aria-hidden="true" className="block h-7 w-12 rounded-full border border-border bg-surface-muted peer-checked:bg-primary peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-disabled:opacity-60" />
        <span aria-hidden="true" className="pointer-events-none absolute end-1 top-1 size-5 rounded-full bg-muted-foreground transition-transform peer-checked:-translate-x-5 peer-checked:bg-primary-foreground" />
      </span>
    </label>}
    {save.isError && <p className="mt-2 text-sm text-expense" role="alert">تنظیمات ذخیره نشد.</p>}
  </section>;
}
