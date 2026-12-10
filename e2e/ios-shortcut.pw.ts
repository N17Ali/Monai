import { expect, test } from "@playwright/test";

test("sets up an iPhone, reviews its draft, and revokes the key", async ({ page }) => {
  await page.goto("/?view=settings");
  const settings = page.getByRole("region", { name: "اتصال iPhone" });
  await settings.getByRole("textbox", { name: "نام دستگاه" }).fill("آیفون آزمایشی");
  await settings.getByRole("button", { name: "ایجاد کلید دستگاه" }).click();
  const token = await settings.getByRole("textbox", { name: "کلید دستگاه" }).inputValue();
  await settings.getByRole("button", { name: "آزمایش کلید در مرورگر" }).click();
  await expect(settings.getByRole("status")).toContainText("کلید معتبر است");
  await settings.getByRole("button", { name: "ادامه به خودکارسازی" }).click();
  await expect(settings.getByRole("heading", { name: "راه‌اندازی خودکارسازی شخصی" })).toBeVisible();
  await settings.getByRole("button", { name: "پایان راه‌اندازی" }).click();
  await expect(settings.getByRole("textbox", { name: "کلید دستگاه" })).toHaveCount(0);

  const capture = () => page.request.post("/api/imports/ios-shortcut", {
    headers: { authorization: `Bearer ${token}` },
    data: { text: `بانک ملت برداشت ${Math.floor(Date.now() % 1_000_000) + 10} ریال از حساب شما` },
  });
  expect((await capture()).status()).toBe(201);
  await page.goto("/?view=enrichment");
  await expect(page.getByText("میانبر iOS", { exact: true })).toBeVisible();
  await page.goto("/?view=settings");
  await settings.getByRole("listitem").filter({ hasText: "آیفون آزمایشی" }).getByRole("button", { name: "لغو دسترسی" }).click();
  await expect(settings.getByText("لغوشده")).toBeVisible();
  expect((await capture()).status()).toBe(401);
});
