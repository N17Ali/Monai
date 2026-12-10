import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { Account } from "../shared/contracts/accounts";
import { forecastDaySchema, type ForecastResult, type ScheduledCashflow } from "../shared/contracts/forecast";
import { createApp } from "../src/app";
import { occursOn, tehranDay } from "../src/features/forecast/service";
import { createD1ForecastStorage } from "../src/features/forecast/storage";
import { createMemoryStorage } from "../src/infrastructure/storage.memory";

const now = new Date("2026-12-10T12:00:00.000Z");
const today = tehranDay(now);
const opening = { observedAt: "2026-12-09T10:00:00.000Z", balanceRial: 10_000_000 };
const accountInput = { name: "Bank", type: "bank", bankId: "blu", maskedIdentifier: "**1234", includeInLiquidity: true };
const scheduleInput = {
  title: "Rent", amountRial: 2_000_000, direction: "out", nextDueDay: today,
  recurrence: { type: "once" }, accountRef: null, certainty: "confirmed", status: "expected",
};

function sqliteD1(sqlite: DatabaseSync) {
  const migrationDirectory = resolve("migrations");
  for (const migration of readdirSync(migrationDirectory).filter((file) => file.endsWith(".sql")).sort()) {
    sqlite.exec(readFileSync(resolve(migrationDirectory, migration), "utf8"));
  }
  function prepare(sql: string, params: SQLInputValue[] = []) {
    const statement = sqlite.prepare(sql);
    return {
      bind: (...values: SQLInputValue[]) => prepare(sql, values),
      first: async () => statement.get(...params) ?? null,
      all: async () => ({ results: statement.all(...params) }),
      run: async () => ({ meta: statement.run(...params) }),
    };
  }
  return { prepare } as unknown as D1Database;
}

function setup(userId: string, backend?: D1Database, enabled = true) {
  const storage = createMemoryStorage(userId);
  if (backend) storage.forecast = createD1ForecastStorage(backend, userId);
  const app = createApp({
    storage, cashflowForecast: enabled, forecastClock: () => now,
    config: { chatHistoryLimit: 20, createChatModel: () => { throw new Error("Forecast is computed without a model"); } },
  });
  const send = (path: string, method = "GET", data?: object) => app(new Request(`https://test.local/api${path}`, {
    method, headers: { "content-type": "application/json" }, body: data && JSON.stringify(data),
  }));
  async function createAccount(withOpening = true, initialBalance = opening) {
    const response = await send("/accounts", "POST", { ...accountInput, ...(withOpening ? { opening: initialBalance } : {}) });
    expect(response.status).toBe(201);
    return ((await response.json()) as { account: Account }).account.id;
  }
  const configure = (accountId: string, reserveRial = 1_000_000) => send("/forecast/preferences", "PUT", {
    accountIds: [accountId], reserveRial, payday: { type: "horizon", days: 7 }, timezone: "Asia/Tehran",
  });
  const forecast = async () => {
    const response = await send("/forecast");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    return (await response.json()) as ForecastResult;
  };
  return { send, createAccount, configure, forecast, storage };
}

describe.each(["memory", "d1"] as const)("forecast HTTP with %s schedules", (adapter) => {
  it("recalculates changes, avoids double counting paid occurrences, and isolates owners", async () => {
    const sqlite = adapter === "d1" ? new DatabaseSync(":memory:") : undefined;
    try {
      const db = sqlite && sqliteD1(sqlite);
      const alice = setup("alice", db);
      const bob = setup("bob", db);
      expect(await alice.forecast()).toMatchObject({ horizonEnd: null, safeToSpendRial: null });
      const accountId = await alice.createAccount();
      expect((await alice.configure(accountId)).status).toBe(200);
      expect(await alice.forecast()).toMatchObject({
        actualDays: [{ date: tehranDay(new Date(opening.observedAt)), totalRial: opening.balanceRial }],
      });
      expect((await bob.configure(accountId)).status).toBe(400);

      const response = await alice.send("/scheduled-cashflows", "POST", { ...scheduleInput, accountRef: accountId });
      expect(response.status).toBe(201);
      const { schedule } = await response.json() as { schedule: ScheduledCashflow };
      expect(await alice.forecast()).toMatchObject({ startingBalanceRial: 10_000_000, scheduledOutRial: 2_000_000, headroomRial: 7_000_000 });
      expect(await (await bob.send("/scheduled-cashflows")).json()).toEqual({ schedules: [] });
      expect((await bob.send(`/scheduled-cashflows/${schedule.id}`, "DELETE")).status).toBe(404);
      const payment = await alice.send("/transactions/manual", "POST", {
        accountRef: accountId, kind: "expense", occurredAt: "2026-12-10T05:30:00.000Z", amountToman: 200_000, note: "",
      });
      expect(payment.status).toBe(201);
      const [transaction] = await alice.storage.transactions.listVerified();
      const path = `/scheduled-occurrences/${schedule.id}:${today.replaceAll("/", "-")}/match`;
      expect(await (await alice.send(path)).json()).toMatchObject({ candidates: [{ id: transaction.id }], occurrence: null });
      expect((await bob.send(path, "POST", { status: "paid", transactionId: transaction.id })).status).toBe(404);
      expect((await alice.send(path, "POST", { status: "paid", transactionId: transaction.id })).status).toBe(200);
      expect(await alice.forecast()).toMatchObject({ startingBalanceRial: 8_000_000, scheduledOutRial: 0, headroomRial: 7_000_000 });
      expect((await alice.send(`/transactions/${transaction.id}`, "DELETE")).status).toBe(200);
      expect(await alice.forecast()).toMatchObject({ startingBalanceRial: 10_000_000, scheduledOutRial: 2_000_000, headroomRial: 7_000_000 });
      expect((await alice.send(`/scheduled-cashflows/${schedule.id}`, "DELETE")).status).toBe(204);
      expect(await alice.forecast()).toMatchObject({ scheduledOutRial: 0, headroomRial: 9_000_000 });
    } finally {
      sqlite?.close();
    }
  });
});

it("keeps unavailable balances unknown and honors the feature flag", async () => {
  const app = setup("alice");
  expect((await app.configure(await app.createAccount(false))).status).toBe(200);
  expect(await app.forecast()).toMatchObject({ dataQuality: "unavailable", startingBalanceRial: null, safeDailyRial: null });
  expect((await app.send("/forecast?until=1402/12/30")).status).toBe(400);
  expect((await setup("alice", undefined, false).send("/forecast")).status).toBe(404);
});

it("uses Tehran midnight and correctly clamps the original monthly anchor across Esfand", () => {
  expect(tehranDay(new Date("2026-12-10T20:30:00.000Z"))).not.toBe(tehranDay(new Date("2026-12-10T20:29:59.999Z")));
  expect(forecastDaySchema.safeParse("1403/12/30").success).toBe(true);
  expect(forecastDaySchema.safeParse("1402/12/30").success).toBe(false);
  const monthly = { type: "monthly", day: 31 } as const;
  expect(occursOn("1403/06/31", monthly, "1403/07/30")).toBe(true);
  expect(occursOn("1403/06/31", monthly, "1403/12/30")).toBe(true);
  expect(occursOn("1403/06/31", monthly, "1404/01/31")).toBe(true);
  expect(occursOn("1403/06/31", monthly, "1404/01/30")).toBe(false);
});

it("includes today's spending for a custom horizon and excludes it when payday is today", async () => {
  const app = setup("alice");
  const accountIds = [await app.createAccount()];
  const common = { accountIds, reserveRial: 0, timezone: "Asia/Tehran" };
  expect((await app.send("/forecast/preferences", "PUT", { ...common, payday: { type: "custom", until: today } })).status).toBe(200);
  expect(await app.forecast()).toMatchObject({ horizonEnd: today, spendingDayCount: 1, safeDailyRial: opening.balanceRial });
  expect((await app.send("/forecast/preferences", "PUT", {
    ...common, payday: { type: "payday", nextDueDay: today, recurrence: { type: "once" }, override: null },
  })).status).toBe(200);
  expect(await app.forecast()).toMatchObject({ horizonEnd: today, spendingDayCount: 0, safeDailyRial: 0 });
});

it("labels old balances and recent account discrepancies as provisional", async () => {
  const app = setup("alice");
  const staleAccount = await app.createAccount(true, { ...opening, observedAt: "2026-11-20T10:00:00.000Z" });
  expect((await app.configure(staleAccount)).status).toBe(200);
  expect(await app.forecast()).toMatchObject({
    dataQuality: "provisional", warnings: expect.arrayContaining([expect.stringContaining("قدیمی")]),
  });
  const updated = await app.send(`/accounts/${staleAccount}/snapshots`, "POST", {
    observedAt: opening.observedAt, balanceRial: opening.balanceRial - 1_000_000, source: "manual", note: "Current balance",
  });
  expect(updated.status).toBe(201);
  expect(await app.forecast()).toMatchObject({
    dataQuality: "provisional", warnings: expect.arrayContaining([expect.stringContaining("مغایرت")]),
  });
});
