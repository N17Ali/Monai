import { expect, test } from "@playwright/test";

test.describe("shell layout", () => {
  test("keeps desktop navigation flush with the RTL edge", async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto("/");
    const sidebar = page.locator("aside");
    const box = await sidebar.boundingBox();
    expect(box).not.toBeNull();
    expect(1920 - (box!.x + box!.width)).toBeLessThanOrEqual(1);
  });

  test("opens transaction capture from the desktop sidebar", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await page.locator("aside").getByRole("button", { name: "ثبت تراکنش" }).click();
    const dialog = page.getByRole("dialog", { name: "ثبت تراکنش" });
    await expect(dialog.getByRole("button", { name: "خواندن پیام بانکی" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "ثبت دستی" })).toBeVisible();
  });

  test("labels the desktop sidebar add action", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await expect(page.getByRole("navigation").getByRole("button", { name: "ثبت تراکنش", exact: true })).toHaveAttribute("title", "ثبت تراکنش");
  });
});

test.describe("mobile input and navigation", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("labels mobile navigation under every icon", async ({ page }) => {
    await page.goto("/");
    const navigation = page.getByRole("navigation", { name: "ناوبری اصلی" });
    for (const label of ["خانه", "تراکنش‌ها", "بررسی", "گفت‌وگو"]) {
      await expect(navigation.getByRole("button", { name: label, exact: true })).toContainText(label);
    }
    await expect(page.getByRole("button", { name: "تنظیمات", exact: true })).toBeVisible();
    await expect(page.locator("nav").getByRole("button", { name: "خانه" })).toHaveAttribute("aria-current", "page");
  });

  test("shows a visible label on the mobile navigation add action", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("monai-theme", "light"));
    await page.goto("/");
    const button = page.getByRole("navigation").getByRole("button", { name: "ثبت تراکنش", exact: true });
    await expect(button).toContainText("ثبت");
    await expect(button.locator("[style*='mask-image']")).toHaveCSS("background-color", "rgb(255, 255, 255)");
  });

  test("keeps form controls at 16px to prevent iOS focus zoom", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("navigation").getByRole("button", { name: "ثبت تراکنش", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "ثبت دستی", exact: true }).click();
    const input = page.getByRole("textbox", { name: "مبلغ به تومان" });
    await expect(input).toBeVisible();
    expect(Number.parseFloat(await input.evaluate((element) => getComputedStyle(element).fontSize))).toBeGreaterThanOrEqual(16);

    const trigger = page.getByRole("button", { name: /^[۰-۹]+\/[۰-۹]+\/[۰-۹]+ / });
    await trigger.click();
    const controls = page.getByRole("dialog", { name: "انتخاب تاریخ و ساعت" }).locator("[data-jalali-timepicker-field]");
    await expect(controls).toHaveCount(2);
    const count = await controls.count();
    for (let index = 0; index < count; index += 1) {
      expect(Number.parseFloat(await controls.nth(index).evaluate((element) => getComputedStyle(element).fontSize))).toBeGreaterThanOrEqual(16);
    }
  });

  test("disables all zoom on mobile", async ({ page }) => {
    await page.goto("/");
    const viewport = await page.locator('meta[name="viewport"]').getAttribute("content");
    expect(viewport).toContain("maximum-scale=1");
    expect(viewport).toContain("user-scalable=no");
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).touchAction)).toBe("pan-x pan-y");
  });
});

test.describe("clipboard capture", () => {
  test("prefills the clipboard once and supports a manual paste", async ({ page, browserName }) => {
    await page.addInitScript(() => {
      let calls = 0;
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { readText: async () => { calls += 1; return "بلو 418,000 ریال از حساب شما پرید."; } } });
      Object.defineProperty(window, "__clipboardCalls", { configurable: true, get: () => calls });
    });
    await page.goto("/");
    await page.getByRole("navigation").getByRole("button", { name: "ثبت تراکنش", exact: true }).click();
    await page.getByRole("button", { name: /خواندن پیام بانکی/ }).click();
    await expect(page.locator("textarea")).toHaveValue("بلو 418,000 ریال از حساب شما پرید.");
    const paste = page.getByRole("button", { name: "جای‌گذاری از کلیپ‌بورد" });
    await expect(paste).toBeVisible();
    expect(await page.evaluate(() => (window as Window & { __clipboardCalls: number }).__clipboardCalls)).toBe(1);
    // iOS WebKit ignores programmatic focus outside a user gesture, so the focus
    // handoff after reading is only asserted on engines that honor it.
    if (browserName !== "webkit") await expect(page.locator("textarea")).toBeFocused();
    await paste.click();
    expect(await page.evaluate(() => (window as Window & { __clipboardCalls: number }).__clipboardCalls)).toBe(2);
  });

  test("shows loading and failure feedback and preserves the entered message", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("monai-theme", "light"));
    await page.goto("/");
    await page.getByRole("navigation").getByRole("button", { name: "ثبت تراکنش", exact: true }).click();
    await page.getByRole("button", { name: /خواندن پیام بانکی/ }).click();
    const textarea = page.getByPlaceholder("پیام بانکی را اینجا جای‌گذاری کنید");
    await textarea.fill("بلو 418,000 ریال از حساب شما پرید.");
    await page.route("**/api/imports/clipboard", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 500));
      await route.abort();
    });
    const submit = page.getByRole("button", { name: "ذخیره پیش‌نویس" });
    await submit.click();
    await expect(submit).toBeDisabled();
    await expect(submit).toHaveAttribute("aria-busy", "true");
    const toast = page.locator("[data-sonner-toast]").filter({ hasText: "ثبت تراکنش انجام نشد" });
    await expect(toast).toBeVisible({ timeout: 5000 });
    await expect(toast).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    await expect(toast).toHaveCSS("background-color", "rgb(27, 25, 39)");
    await expect(toast.getByRole("button", { name: "بستن اعلان" })).toHaveCSS("width", "44px");
    await expect(textarea).toHaveValue("بلو 418,000 ریال از حساب شما پرید.");
  });

  test("shows the draft handoff when the Worker API accepts a new SMS", async ({ page }) => {
    const uniqueMessage = `بلو 418,000 ریال از حساب شما پرید. تست ${Date.now()}`;
    await page.goto("/");
    await page.getByRole("navigation").getByRole("button", { name: "ثبت تراکنش", exact: true }).click();
    await page.getByRole("button", { name: /خواندن پیام بانکی/ }).click();
    await page.getByPlaceholder("پیام بانکی را اینجا جای‌گذاری کنید").fill(uniqueMessage);
    await page.getByRole("button", { name: "ذخیره پیش‌نویس" }).click();
    await expect(page.getByText("پیش‌نویس آماده بررسی است")).toBeVisible({ timeout: 5000 });
    await expect(page.getByText("پس از تأیید، این تراکنش در گزارش‌ها نمایش داده می‌شود.")).toBeVisible();
  });

  test("takes a newly imported draft to enrichment from the handoff", async ({ page }) => {
    await page.route("**/api/imports/clipboard", async (route) => {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ status: "draft_created", id: "draft-1" }) });
    });
    await page.route("**/api/enrichment", async (route) => {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ drafts: [], count: 0 }) });
    });
    await page.route(/\/api\/transactions(\?.*)?$/, async (route) => {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ transactions: [] }) });
    });
    await page.goto("/");
    await page.getByRole("navigation").getByRole("button", { name: "ثبت تراکنش", exact: true }).click();
    await page.getByRole("button", { name: /خواندن پیام بانکی/ }).click();
    await page.getByPlaceholder("پیام بانکی را اینجا جای‌گذاری کنید").fill("بلو 418,000 ریال از حساب شما پرید.");
    await page.getByRole("button", { name: "ذخیره پیش‌نویس" }).click();
    await expect(page.getByText("پیش‌نویس آماده بررسی است")).toBeVisible();
    await page.getByRole("button", { name: "بررسی پیش‌نویس" }).click();
    await expect(page.getByRole("main").getByText("همه تراکنش‌ها بررسی شده‌اند")).toBeVisible();
  });
});
