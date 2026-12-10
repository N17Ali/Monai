// @vitest-environment node
import type { LanguageModelV4StreamPart } from "@ai-sdk/provider";
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";
import { expect, it } from "vitest";
import { FINANCIAL_WIDGET_PART, FINANCIAL_WIDGET_TOOL } from "../shared/contracts/ai-widget";
import { createApp } from "../src/app";
import { createMemoryDeviceStorage } from "../src/features/imports/ios-device.memory";
import { createMemoryStorage } from "../src/infrastructure/storage.memory";

it("carries a scoped iPhone capture through a categorized ledger and into the forecast widget", async () => {
  const origin = "https://monai.test";
  const storage = createMemoryStorage("test-owner");
  const usage = {
    inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
    outputTokens: { total: 1, text: 1, reasoning: undefined },
  };
  const chunks: LanguageModelV4StreamPart[][] = [
    [
      { type: "tool-call", toolCallId: "forecast", toolName: FINANCIAL_WIDGET_TOOL, input: JSON.stringify({ mode: "forecast" }) },
      { type: "finish", finishReason: { unified: "tool-calls", raw: undefined }, usage },
    ],
    [{ type: "finish", finishReason: { unified: "stop", raw: undefined }, usage }],
  ];
  const model = new MockLanguageModelV4({ doStream: chunks.map((parts) => ({ stream: simulateReadableStream({ chunks: parts }) })) });
  const app = createApp({
    storage, categoriesEnabled: true, cashflowForecast: true,
    forecastClock: () => new Date("2026-12-10T12:00:00Z"),
    iosShortcutCapture: {
      devices: createMemoryDeviceStorage(),
      authenticateSession: async (request) => request.headers.get("x-test-owner") === "yes" ? "test-owner" : null,
      transactionsForOwner: () => storage.transactions,
    },
    config: { aiApiKey: "test", chatGenui: true, chatHistoryLimit: 50, createChatModel: () => model },
  });
  const call = (path: string, method = "GET", data?: object, extra: Record<string, string> = {}) =>
    app(new Request(origin + "/api" + path, {
      method, headers: { "content-type": "application/json", ...extra }, body: data && JSON.stringify(data),
    }));

  const accountResponse = await call("/accounts", "POST", {
    name: "Bank", type: "bank", bankId: "tejarat", maskedIdentifier: "**6789", includeInLiquidity: true,
    opening: { observedAt: "2026-12-09T10:00:00Z", balanceRial: 540_000 },
  });
  expect(accountResponse.status).toBe(201);
  const { account } = await accountResponse.json();
  const categoryResponse = await call("/categories", "POST", { name: "آزمایشی", type: "expense" });
  expect(categoryResponse.status).toBe(201);
  const { category } = await categoryResponse.json();
  const deviceResponse = await call("/imports/ios-devices", "POST", { name: "iPhone" }, { origin, "x-test-owner": "yes" });
  expect(deviceResponse.status).toBe(201);
  expect(deviceResponse.headers.get("cache-control")).toBe("private, no-store");
  const { token } = await deviceResponse.json();
  const bearer = { authorization: `Bearer ${token}` };
  expect((await call("/accounts", "GET", undefined, bearer)).status).toBe(403);
  const captured = await call("/imports/ios-shortcut", "POST", {
    text: "بانک تجارت پرداخت ۴۵۰٬۰۰۰ ریال، حساب 123456789، ۱۴۰۵/۰۹/۱۹-۱۴:۳۰، مانده ۹۰٬۰۰۰ ریال",
  }, bearer);
  expect(captured.status).toBe(201);
  const { id: draftId } = await captured.json();
  expect((await call(`/enrichment/${draftId}`, "POST", {
    kind: "expense", amountToman: 45_000, note: "پرداخت", accountRef: account.id, categoryId: category.id,
  })).status).toBe(200);
  const listed = await (await call("/transactions")).json();
  expect(listed.transactions).toEqual([expect.objectContaining({ categoryId: category.id, accountRef: account.id, amountRial: 450_000 })]);
  expect(listed.transactions[0]).not.toHaveProperty("originalMessage");

  expect((await call("/forecast/preferences", "PUT", {
    accountIds: [account.id], reserveRial: 10_000, payday: { type: "horizon", days: 7 }, timezone: "Asia/Tehran",
  })).status).toBe(200);
  const forecast = await (await call("/forecast")).json();
  expect(forecast.startingBalanceRial).toBe(90_000);
  expect(forecast.safeToSpendRial).toBeGreaterThan(0);

  const stream = await call("/chat", "POST", { conversationId: "conversation-1", text: "نمودار پیش‌بینی", idempotencyKey: crypto.randomUUID() });
  expect(stream.status).toBe(200);
  expect(await stream.text()).toContain("tool-output-available");
  const { messages } = await (await call("/chat/messages")).json();
  expect(messages.at(-1)?.parts).toEqual(expect.arrayContaining([expect.objectContaining({
    type: FINANCIAL_WIDGET_PART,
    output: expect.objectContaining({ widget: expect.objectContaining({ type: "forecast", safeToSpendRial: forecast.safeToSpendRial }) }),
  })]));
});
