import { expect, test, type Locator } from "@playwright/test";

const transactionsUrl = /\/api\/transactions(\?.*)?$/;

function verifiedFixture(overrides: Record<string, unknown>) {
  return {
    id: crypto.randomUUID(),
    source: "clipboard",
    status: "verified",
    kind: "expense",
    amountRial: 500000,
    occurredAt: "2026-08-25T20:00:00.000Z",
    sourceDateText: null,
    dateWasInferred: false,
    bankId: "tejarat",
    accountId: "1234567890",
    balanceAfterRial: 200000000,
    bankDescription: null,
    userNote: null,
    categoryId: null,
    originalMessage: null,
    ...overrides,
  };
}

async function routeChartData(page: import("@playwright/test").Page) {
  await page.route(transactionsUrl, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        nextCursor: null,
        transactions: [
          verifiedFixture({ occurredAt: "2026-08-29T20:00:00.000Z", balanceAfterRial: 280000000 }),
          verifiedFixture({ occurredAt: "2026-08-27T20:00:00.000Z", balanceAfterRial: 350000000, accountId: "9876543210" }),
          verifiedFixture({ occurredAt: "2026-08-25T20:00:00.000Z", balanceAfterRial: 200000000 }),
        ],
      }),
    }),
  );
  await page.route("**/api/enrichment", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ drafts: [], count: 0 }) }),
  );
  await page.route("**/api/accounts?history", (route) =>
    route.fulfill({ json: { accounts: [], totalRial: null, incompleteAccountIds: [], unassignedTransactionCount: 0, history: [] } }),
  );
}

async function visibleChart(page: import("@playwright/test").Page) {
  const chart = page.locator(".balance-flow-chart");
  await expect(chart).toBeVisible();
  await expect(chart.getByRole("heading", { name: "روند مانده حساب‌ها" })).toBeVisible();
  return chart;
}

test.describe("home balance chart", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("uses the combined account projection and flags transactions without an account", async ({ page }) => {
    await routeChartData(page);
    await page.route("**/api/accounts?history", (route) => route.fulfill({ json: {
      accounts: [{ id: "bank", name: "بانک آزمایشی", maskedIdentifier: "1234", status: "active", includeInLiquidity: true, balanceRial: 11_000_000, confidence: "known" }],
      totalRial: 11_000_000,
      incompleteAccountIds: [],
      unassignedTransactionCount: 1,
      history: [
        { date: "1405/06/05", totalRial: 10_000_000 },
        { date: "1405/06/06", totalRial: 11_000_000 },
      ],
    } }));
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "مانده قطعی حساب‌ها" })).toBeVisible();
    await expect(page.getByText("بانک آزمایشی")).toBeVisible();
    await expect(page.getByText("۱۲۳۴", { exact: true })).toBeVisible();
    await expect(page.getByText("برخی حساب‌ها یا تراکنش‌ها نیازمند بررسی‌اند.")).toBeVisible();
    await expect(page.getByRole("img", { name: /روند مانده حساب‌ها.*۱٬۱۰۰٬۰۰۰/ })).toBeVisible();
    await page.getByRole("button", { name: "مشاهده حساب‌ها" }).click();
    await expect(page).toHaveURL(/[?&]section=accounts(?:&|$)/);
    await expect(page.getByRole("heading", { name: "حساب‌ها و مانده‌ها" })).toBeVisible();
  });

  test("shows the balance line and date ticks in the overview chart", async ({ page }) => {
    await routeChartData(page);
    await page.goto("/");
    const chart = await visibleChart(page);
    await expect(chart.locator(".recharts-line-curve")).toBeVisible();
    await expect(chart.locator(".recharts-cartesian-axis-tick-value").first()).toBeVisible();
    await expect(chart.locator(".recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-value")).toHaveCount(0);
  });

  test("shows the day's closing balance and daily change in the hover tooltip", async ({ page }) => {
    await routeChartData(page);
    await page.goto("/");
    await visibleChart(page);

    const surface = page.locator(".recharts-surface");
    // Fixture: day 1405/06/03 closes at 20M, 1405/06/05 adds a second account
    // at 350M (total 55M), 1405/06/07 moves account A to 280M (total 63M,
    // daily change +8M). Hover near the last point.
    await surface.scrollIntoViewIfNeeded();
    const plotBox = (await surface.boundingBox())!;
    await page.mouse.move(plotBox.x + plotBox.width * 0.92, plotBox.y + plotBox.height / 2);
    const tooltip = page.locator(".recharts-tooltip-wrapper");
    await expect(tooltip).toContainText("1405/06/07");
    await expect(tooltip).toContainText("تغییر روزانه: ۸ میلیون تومان");
    await expect(tooltip).toContainText("مانده کل: ۶۳٬۰۰۰٬۰۰۰ تومان");

    // And near the first data point: opening day has no daily change.
    await page.mouse.move(plotBox.x + plotBox.width * 0.1, plotBox.y + plotBox.height / 2);
    await expect(tooltip).toContainText("1405/06/03");
    await expect(tooltip).toContainText("تغییر روزانه: ۰ تومان");
    await expect(tooltip).toContainText("مانده کل: ۲۰٬۰۰۰٬۰۰۰ تومان");
  });

  test("shows the current cumulative balance in full, not a rounded compact figure", async ({ page }) => {
    await routeChartData(page);
    await page.goto("/");
    await visibleChart(page);

    await expect(page.getByRole("img", { name: /مانده کل ۶۳٬۰۰۰٬۰۰۰ تومان/ })).toBeVisible();
  });
});

test.describe("home balance chart on mobile", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("fits the date ticks and chart within the mobile overview", async ({ page }) => {
    await routeChartData(page);
    await page.goto("/");
    const chart = await visibleChart(page);
    const surface = (await chart.locator(".recharts-surface").boundingBox())!;
    const ticks = chart.locator(".recharts-cartesian-axis-tick-value");
    await expect(ticks.nth(1)).toBeVisible();
    for (const tick of await ticks.all()) {
      const box = (await tick.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(surface.x);
      expect(box.x + box.width).toBeLessThanOrEqual(surface.x + surface.width);
    }
  });
});
