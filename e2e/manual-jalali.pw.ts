import { expect, test } from "@playwright/test";

test.describe("manual transaction jalali entry", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("picks a Jalali date and time and stores the correct Tehran instant", async ({ page }) => {
    await page.clock.install({ time: new Date("2026-09-10T09:00:00Z") });
    await page.goto("/");
    await page.locator("header").getByRole("button", { name: "ثبت تراکنش" }).click();
    await page.getByRole("button", { name: "ثبت", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("textbox", { name: "مبلغ به تومان" }).fill("1400000");

    const trigger = dialog.getByRole("button", { name: /^۱۴۰۵\/۶\// });
    await trigger.click();
    const picker = page.getByRole("dialog", { name: "انتخاب تاریخ و ساعت" });
    await picker.locator('[data-jalali-calendar-day][aria-label="۱۳ شهریور ۱۴۰۵"]').click();
    await picker.locator('[data-jalali-timepicker-field="hour"]').selectOption("1");
    await picker.locator('[data-jalali-timepicker-field="minute"]').selectOption("52");
    await picker.getByRole("button", { name: "تأیید" }).click();
    await expect(trigger).toHaveText("۱۴۰۵/۶/۱۳ ۰۱:۵۲");

    await dialog.getByRole("button", { name: "ثبت تراکنش" }).click();

    const response = await page.request.get("/api/transactions");
    const { transactions } = (await response.json()) as { transactions: Array<{ source: string; occurredAt: string; amountRial: number; kind: string }> };
    const created = transactions.find((item) => item.source === "manual");
    expect(created?.occurredAt).toBe("2026-09-03T22:22:00.000Z");
    expect(created?.amountRial).toBe(14_000_000);
    expect(created?.kind).toBe("expense");
  });
});
