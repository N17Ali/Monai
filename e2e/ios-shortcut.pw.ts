import { expect, test } from "@playwright/test";

test("sets up an iPhone, reviews its draft, and revokes the key", async ({ page }) => {
  const amount = Math.floor(Date.now() % 1_000_000) + 10;
  const deviceName = `آیفون آزمایشی ${amount}`;
  await page.goto("/?view=settings&section=ios");
  const settings = page.getByRole("region", { name: "اتصال iPhone" });
  await settings.getByRole("textbox", { name: "نام دستگاه" }).fill(deviceName);
  await settings.getByRole("button", { name: "ایجاد کلید دستگاه" }).click();
  const token = await settings.getByRole("textbox", { name: "کلید دستگاه" }).inputValue();
  await settings.getByRole("button", { name: "آزمایش کلید در مرورگر" }).click();
  await expect(settings.getByRole("status")).toContainText("کلید معتبر است");
  await settings.getByRole("button", { name: "ادامه به خودکارسازی" }).click();
  await expect(settings.getByRole("heading", { name: "راه‌اندازی خودکارسازی شخصی" })).toBeVisible();
  await settings.getByRole("button", { name: "پایان راه‌اندازی" }).click();
  await expect(settings.getByRole("textbox", { name: "کلید دستگاه" })).toHaveCount(0);

  const capture = (text = `بانک ملت برداشت ${amount} ریال از حساب شما`) => page.request.post("/api/imports/ios-shortcut", {
    headers: { authorization: `Bearer ${token}` },
    data: { text },
  });
  const incomplete = await capture();
  expect(incomplete.status()).toBe(201);
  const complete = await capture(`بانک ملت برداشت ${amount} ریال از حساب شما ۱۴۰۳/۰۵/۰۲-۱۴:۳۰`);
  expect(complete.status()).toBe(201);
  await page.goto("/?view=enrichment", { waitUntil: "domcontentloaded" });
  await expect(page.getByText("میانبر iOS", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /پیش‌نویس‌های iOS/ }).click();
  const group = page.getByRole("region", { name: "بررسی گروهی پیش‌نویس‌های iOS" });
  const formattedAmount = new Intl.NumberFormat("fa-IR").format(amount / 10);
  const completedDraft = group.getByRole("checkbox", { name: `mellat، هزینه، ${formattedAmount} تومان، 1403/05/02 14:30`, exact: true });
  await expect(group.getByRole("checkbox", { name: /نیازمند بررسی تکی/ }).first()).toBeDisabled();
  await completedDraft.check();
  await group.getByRole("button", { name: /تأیید موارد انتخاب‌شده/ }).click();
  await expect(completedDraft).toHaveCount(0);
  const pending = await (await page.request.get("/api/enrichment")).json() as { drafts: { id: string }[] };
  expect(pending.drafts.map((draft) => draft.id)).toContain((await incomplete.json()).id);
  expect(pending.drafts.map((draft) => draft.id)).not.toContain((await complete.json()).id);
  const back = page.getByRole("button", { name: "بازگشت", exact: true });
  if (await back.isVisible()) await back.click();
  await page.getByRole("button", { name: "تنظیمات", exact: true }).click();
  await page.getByRole("button", { name: /اتصال iPhone/u }).click();
  const device = settings.getByRole("listitem").filter({ hasText: deviceName });
  await device.getByRole("button", { name: "لغو دسترسی" }).click();
  await expect(device.getByText("لغوشده")).toBeVisible();
  expect((await capture()).status()).toBe(401);
});
