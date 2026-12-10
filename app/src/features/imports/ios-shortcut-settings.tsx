import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { z } from "zod";
import { iosDeviceSchema } from "@shared/contracts/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/shared/api/client";

const devicesPath = "/api/imports/ios-devices";
const capturePath = "/api/imports/ios-shortcut";
const issuedDeviceSchema = z.object({ device: iosDeviceSchema, token: z.string() });
type IssuedDevice = z.infer<typeof issuedDeviceSchema>;
type Device = z.infer<typeof iosDeviceSchema>;
const formatDate = Intl.DateTimeFormat("fa-IR", { dateStyle: "medium", timeStyle: "short" });

export const iosDevicesQuery = queryOptions({
  queryKey: ["ios-devices"] as const,
  queryFn: () => api<unknown>(devicesPath).then(z.object({ devices: z.array(iosDeviceSchema) }).parse),
  retry: false,
});

export function IosShortcutSettings({ devices }: { devices: Device[] }) {
  const [name, setName] = useState("");
  const [issued, setIssued] = useState<IssuedDevice | null>(null);
  const [automation, setAutomation] = useState(false);
  const queryClient = useQueryClient();
  const updateDevices = () => queryClient.invalidateQueries({ queryKey: iosDevicesQuery.queryKey });
  const issue = useMutation({
    mutationFn: async (id?: string) => {
      const result = await api<unknown>(id ? `${devicesPath}/${id}/rotate` : devicesPath, {
        method: "POST",
        body: id ? undefined : JSON.stringify({ name }),
      }).then(issuedDeviceSchema.parse);
      setIssued(result);
      setAutomation(false);
      test.reset();
    },
    onSuccess: updateDevices,
  });
  const revoke = useMutation({
    mutationFn: (id: string) => api(`${devicesPath}/${id}`, { method: "DELETE" }),
    onSuccess: async (_, id) => {
      if (issued?.device.id === id) closeSetup();
      await updateDevices();
    },
  });
  const test = useMutation({
    mutationFn: () => api<unknown>(`${capturePath}/test`, {
      method: "POST",
      headers: { authorization: `Bearer ${issued?.token}` },
    }).then(z.object({ status: z.literal("connected") }).parse),
  });
  function closeSetup() {
    setIssued(null);
    setName("");
    test.reset();
  }
  const busy = issue.isPending || revoke.isPending || test.isPending;

  return (
    <section className="rounded-xl border border-border bg-surface p-5" aria-labelledby="ios-capture-title">
      <h2 className="font-semibold" id="ios-capture-title">اتصال iPhone</h2>
      <p className="mt-1 text-sm text-muted-foreground">میانبر آیفون پیام بانکی را برای بررسی به مونای می‌فرستد.</p>
      {!issued && (
        <form className="mt-4 flex flex-wrap items-end gap-2" onSubmit={(event) => {
          event.preventDefault();
          if (name.trim()) issue.mutate(undefined);
        }}>
          <label className="flex-1 text-sm font-medium">
            نام دستگاه
            <Input className="mt-2" maxLength={60} onChange={(event) => setName(event.target.value)} required value={name} />
          </label>
          <Button disabled={busy || !name.trim()} type="submit">ایجاد کلید دستگاه</Button>
        </form>
      )}
      {issued && (
        <div className="mt-4 space-y-3 rounded-lg bg-surface-muted p-4 text-sm">
          {!automation ? (
            <>
              <h3 className="font-semibold">ساخت میانبر</h3>
              <p>کلید فقط در این راه‌اندازی نمایش داده می‌شود. کلید را در میانبر شخصی وارد کن و میانبر را به اشتراک نگذار. نگهداری این کلید در Keychain تضمین نمی‌شود.</p>
              <label className="block font-medium">
                کلید دستگاه
                <Input className="mt-2 font-mono" dir="ltr" readOnly value={issued.token} />
              </label>
              <ol className="list-decimal space-y-2 ps-5">
                <li>در Shortcuts میانبر «ثبت پیام بانکی مونای» را بساز. با If بررسی کن که Shortcut Input مقدار دارد. اگر خالی است، Stop This Shortcut را اجرا کن. متن را با Get Text from Input بگیر.</li>
                <li>در Get Contents of URL، نشانی <code className="break-all" dir="ltr">{location.origin + capturePath}</code> را با روش POST تنظیم کن.</li>
                <li>سربرگ Authorization را با مقدار «Bearer » و سپس کلید تنظیم کن. در Request Body گزینهٔ JSON را انتخاب کن. یک فیلد Text با کلید <code>text</code> بساز و مقدار را به خروجی Get Text from Input وصل کن.</li>
                <li>برای آزمایش روی آیفون، درخواست POST با همان سربرگ را به نشانی <code className="break-all" dir="ltr">{location.origin + capturePath + "/test"}</code> بفرست. بدنه را خالی بگذار. پاسخ موفق حاوی <code>connected</code> است.</li>
              </ol>
              <div className="flex flex-wrap gap-2">
                <Button disabled={busy} onClick={() => test.mutate()} type="button" variant="secondary">آزمایش کلید در مرورگر</Button>
                <Button disabled={busy} onClick={() => setAutomation(true)} type="button">ادامه به خودکارسازی</Button>
              </div>
              {test.isSuccess && <p role="status">کلید معتبر است. اتصال را روی آیفون هم آزمایش کن.</p>}
              {test.isError && <p role="alert">آزمایش اتصال موفق نبود. تنظیمات کلید و شبکه را بررسی کن.</p>}
            </>
          ) : (
            <>
              <h3 className="font-semibold">راه‌اندازی خودکارسازی شخصی</h3>
              <ol className="list-decimal space-y-2 ps-5">
                <li>در بخش Automation، محرک Message را انتخاب کن. فرستندهٔ بانک و در صورت امکان بخشی از متن را مشخص کن.</li>
                <li>در صورت وجود، Run Immediately را انتخاب کن. عمل Run Shortcut را روی «ثبت پیام بانکی مونای» تنظیم کن. اگر متغیر متن پیام در دسترس است، آن را به‌عنوان ورودی انتخاب کن.</li>
                <li>برای اجرای دستی، میانبری جدا بساز که Get Clipboard را اجرا کند و متن کپی‌شده را با Run Shortcut به «ثبت پیام بانکی مونای» بدهد.</li>
                <li>با پیام بانکی بدون رمز آزمایش کن و صندوق بررسی را ببین. اگر متن پیام در دسترس نیست یا اجرای خودکار هنگام قفل موفق نشد، میانبر دستی را اجرا کن. برای ارسال ناموفق آفلاین، پس از اتصال همان پیام را دوباره دستی بفرست.</li>
              </ol>
              <Button className="me-2" onClick={() => setAutomation(false)} type="button" variant="secondary">بازگشت به میانبر</Button>
              <Button onClick={closeSetup} type="button">پایان راه‌اندازی</Button>
            </>
          )}
        </div>
      )}
      <ul className="mt-4 space-y-2">
        {devices.map((device) => (
          <li className="rounded-lg border border-border p-3" key={device.id}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="font-medium">{device.name}</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {device.revokedAt ? "لغوشده" : Date.parse(device.expiresAt) <= Date.now() ? "منقضی" : "فعال"} · <code dir="ltr">{device.prefix}…</code>
                </p>
                <p className="mt-1 text-sm text-muted-foreground">{device.lastUsedAt
                  ? `آخرین ثبت موفق، ${formatDate.format(new Date(device.lastUsedAt))}`
                  : "هنوز پیامی ثبت نشده است"}</p>
              </div>
              {!device.revokedAt && (
                <div className="flex gap-2">
                  <Button disabled={busy || issued != null} onClick={() => issue.mutate(device.id)} type="button" variant="outline">تعویض کلید</Button>
                  <Button disabled={busy} onClick={() => revoke.mutate(device.id)} type="button" variant="outline">لغو دسترسی</Button>
                </div>
              )}
            </div>
          </li>
        ))}
      </ul>
      {(issue.isError || revoke.isError) && <p className="mt-3 text-sm text-expense" role="alert">تغییر دسترسی دستگاه انجام نشد.</p>}
    </section>
  );
}
