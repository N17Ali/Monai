import { expect, test } from "@playwright/test";

test("sets up a forecast, updates the reserve and shows the accessible ledger", async ({ page, request }) => {
  const opening = new Date(Date.now() - 86_400_000).toISOString();
  const name = `حساب پیش‌بینی ${crypto.randomUUID().slice(0, 6)}`;
  const response = await request.post("/api/accounts", {
    data: { name, bankId: null, maskedIdentifier: null, type: "cash", includeInLiquidity: false, opening: { observedAt: opening, balanceRial: 8_000_000 } },
  });
  expect(response.status()).toBe(201);
  await page.goto("/");
  const card = page.getByRole("region", { name: "پیش‌بینی جریان نقدی" });
  await card.getByRole("button", { name: "تنظیم پیش‌بینی" }).click();
  const settings = card.locator("form").first();
  for (const checkbox of await settings.getByRole("checkbox").all()) {
    if (await checkbox.isChecked()) await checkbox.uncheck();
  }
  await settings.getByRole("checkbox", { name }).check();
  await settings.getByRole("textbox", { name: /ذخیره/ }).fill("۱۰۰۰۰۰۰");
  await settings.getByRole("combobox", { name: "افق پیش‌بینی" }).selectOption("7");
  await settings.getByRole("button", { name: "ذخیرهٔ تنظیمات" }).click();
  await expect(card).toContainText("بودجهٔ روزانه");
  await expect(card.getByText("۱۰۰٬۰۰۰ تومان", { exact: true }).first()).toBeVisible();
  await card.getByText("جدول روزانهٔ پیش‌بینی").click();
  const forecastTable = card.locator("details").filter({ hasText: "جدول روزانهٔ پیش‌بینی" }).getByRole("table");
  await expect(forecastTable.getByRole("row")).toHaveCount(8);
  await card.getByText("جدول مانده‌های واقعی").click();
  const actualTable = card.locator("details").filter({ hasText: "جدول مانده‌های واقعی" }).getByRole("table");
  await expect(actualTable).toContainText("۸۰۰٬۰۰۰ تومان");
  await expect(card.evaluate((node) => node.scrollWidth <= node.clientWidth + 2)).resolves.toBe(true);
});
