import { expect, test } from "@playwright/test";

const output = {
  summary: { totalRial: 10_000, count: 2 },
  widget: {
    version: 1, type: "line", title: "روند ماندهٔ ثبت‌شده", unit: "IRR", asOf: "2026-04-04T12:00:00.000Z",
    source: { queryId: "189328f7-788d-4c0a-9c20-d82681967bde", verifiedOnly: true }, warnings: [],
    series: [{ key: "balance", label: "مانده" }],
    points: [{ label: "1405/01/02", values: [9_000] }, { label: "1405/01/03", values: [null] }, { label: "1405/01/04", values: [10_000] }],
  },
};

test("shows a selected donut category below the chart on a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 742 });
  const label = "خریدهای روزمره و هزینه‌های ضروری خانه";
  await page.route(/\/api\/chat\/messages(?:\?.*)?$/, (route) => route.fulfill({ json: { messages: [
    { id: "a1", role: "assistant", parts: [{ type: "tool-present_financial_data", toolCallId: "t1", state: "output-available", output: {
      summary: output.summary,
      widget: { ...output.widget, type: "donut", title: "دسته‌های هزینه", points: [{ label, values: [7_000] }, { label: "رفت‌وآمد", values: [3_000] }] },
    } }] },
  ] } }));
  await page.goto("/?view=chat");
  const widget = page.getByTestId("financial-widget");
  const chart = widget.getByRole("img", { name: /جمع دسته‌ها/ });
  await chart.locator(".recharts-pie-sector").first().dispatchEvent("click");
  const selected = widget.getByRole("status");
  await expect(selected).toContainText(label);
  await expect(selected).toContainText("۷۰۰ تومان");
  expect((await selected.boundingBox())!.y).toBeGreaterThanOrEqual((await chart.boundingBox())!.y + (await chart.boundingBox())!.height);
  await widget.getByRole("button", { name: /رفت‌وآمد/ }).click();
  await expect(selected).toContainText("رفت‌وآمد");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("renders a widget-only snapshot after reload with an accessible table at 320px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 742 });
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "dark" });
  await page.route(/\/api\/chat\/messages(?:\?.*)?$/, (route) => route.fulfill({ json: { messages: [
    { id: "u1", role: "user", parts: [{ type: "text", text: "نمودار مانده را نشان بده" }] },
    { id: "a1", role: "assistant", parts: [{ type: "tool-present_financial_data", toolCallId: "t1", state: "output-available", output }] },
  ] } }));
  await page.goto("/?view=chat");
  await page.reload();
  const widget = page.getByTestId("financial-widget");
  await expect(widget).toBeVisible();
  await expect(widget).toHaveAttribute("dir", "rtl");
  await widget.getByText("جدول داده‌ها").click();
  const table = widget.getByRole("table", { name: "روند ماندهٔ ثبت‌شده" });
  await expect(table.getByText("داده در دسترس نیست")).toBeVisible();
  await expect(table.getByText("۱٬۰۰۰ تومان")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("previews a Persian-digit purchase without sending a mutation", async ({ page }) => {
  const mutations: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/") && request.method() !== "GET") mutations.push(request.url());
  });
  await page.route(/\/api\/chat\/messages(?:\?.*)?$/, (route) => route.fulfill({ json: { messages: [
    { id: "a1", role: "assistant", parts: [{ type: "tool-present_financial_data", toolCallId: "t1", state: "output-available", output: {
      summary: output.summary,
      widget: {
        ...output.widget, type: "forecast", title: "پیش‌بینی جریان نقدی", quality: "provisional",
        safeDailyRial: 300, safeToSpendRial: 900, reserveRial: 200,
        series: [...output.widget.series, { key: "reserve", label: "ذخیره" }],
        points: output.widget.points.map(({ label, values }) => ({ label, values: [...values, 200] })),
      },
    } }] },
  ] } }));
  await page.goto("/?view=chat");
  const widget = page.getByTestId("financial-widget");
  await widget.getByLabel("مبلغ خرید فرضی امروز (تومان)").fill("۱۰۰");
  await widget.getByText("جدول داده‌ها").click();
  const table = widget.getByRole("table");
  await expect(table.getByRole("columnheader", { name: "مانده پس از خرید فرضی" })).toBeVisible();
  await expect(table.getByText("۸۰۰ تومان")).toBeVisible();
  expect(mutations).toEqual([]);
});
