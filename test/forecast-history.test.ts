import { expect, it } from "vitest";
import type { AccountSnapshot } from "../shared/contracts/accounts";
import { projectSpendingScenario } from "../shared/contracts/forecast";
import type { Transaction } from "../shared/contracts/transaction";
import { estimateDailySpending } from "../src/features/forecast/history";
import { projectCashflow } from "../src/features/forecast/engine";
import { tehranDay } from "../src/features/forecast/service";

const opening = new Date("2026-11-24T12:00:00.000Z");
const accountRef = "a";
const instant = (index: number) => new Date(opening.getTime() + index * 86_400_000);
const tx = (id: string, index: number, kind: Transaction["kind"], amountRial: number): Transaction => ({
  id, source: "manual", status: "verified", kind, amountRial, occurredAt: instant(index).toISOString(),
  sourceDateText: null, dateWasInferred: false, bankId: null, accountId: null, accountRef,
  balanceAfterRial: null, bankDescription: null, userNote: null, categoryId: null, originalMessage: null,
});

it("backtests at successive historical origins without using future transactions or observations", () => {
  const dailyRial = 1_000;
  const transactions = Array.from({ length: 60 }, (_, index) => tx(`expense-${index}`, index + 1, "expense", dailyRial));
  const startingRial = 62_000;
  const actual = (index: number) => startingRial - index * dailyRial;
  const snapshots = [
    snapshot("opening", 0, startingRial),
    ...[21, 28, 35, 42, 49, 56].map((index) => ({
      ...snapshot(`snapshot-${index}`, index, actual(index)),
      observedAt: new Date(instant(index).getTime() + 60_000).toISOString(),
    })),
  ];
  const reserveRial = 20_000;
  const errors: number[] = [];
  let observedBreaches = 0;
  let predictedBreaches = 0;
  let correctBreaches = 0;
  for (const origin of [21, 28, 35, 42, 49]) {
    const cutoff = new Date(instant(origin).getTime() + 60_000).toISOString();
    const estimate = estimateDailySpending({
      today: tehranDay(new Date(cutoff)), accountIds: [accountRef], occurrences: [],
      transactions: transactions.filter((item) => item.occurredAt <= cutoff),
      snapshots: snapshots.filter((item) => item.observedAt <= cutoff), linkedTransactionIds: new Set(),
    });
    expect(estimate?.baseRial).toBe(dailyRial);
    const dates = Array.from({ length: 7 }, (_, index) => tehranDay(instant(origin + index + 1)));
    const forecast = projectCashflow({
      startingBalanceRial: actual(origin), reserveRial, spendingDays: dates, payday: null, events: [],
    });
    for (const [index, day] of forecast.days.entries()) {
      const observed = actual(origin + index + 1);
      const predicted = projectSpendingScenario(day.projectedBalanceRial, estimate!.baseRial, index + 1, 0)!;
      errors.push(predicted - observed);
      if (observed < reserveRial) observedBreaches++;
      if (predicted < reserveRial) predictedBreaches++;
      if (observed < reserveRial && predicted < reserveRial) correctBreaches++;
    }
  }
  const mean = (data: number[]) => data.reduce((sum, value) => sum + value, 0) / data.length;
  expect(errors).toHaveLength(35);
  expect(mean(errors.map(Math.abs))).toBe(0);
  expect(mean(errors)).toBe(0);
  expect(correctBreaches).toBeGreaterThan(0);
  expect(correctBreaches / observedBreaches).toBe(1);
  expect(correctBreaches / predictedBreaches).toBe(1);
});
const snapshot = (id: string, index: number, balanceRial: number): AccountSnapshot => ({
  id, accountRef, source: "manual", observedAt: instant(index).toISOString(), balanceRial,
  quality: "verified", sourceTransactionId: null, note: null,
});

it("estimates only fully reconciled days and removes scheduled payments, transfers and refunds from variable expenses", () => {
  const normal = Array.from({ length: 15 }, (_, index) => tx(`expense-${index}`, index + 1, "expense", (index + 1) * 100));
  const transactions = [...normal, tx("rent", 7, "expense", 2000), tx("cash", 7, "cash_withdrawal", 1000), tx("refund", 7, "refund", 500)];
  const snapshots = [snapshot("opening", 0, 100000), snapshot("closing", 16, 85500)];
  const input = {
    today: tehranDay(instant(16)), accountIds: [accountRef], snapshots, transactions,
    linkedTransactionIds: new Set(["cash"]),
    occurrences: [{ status: "paid", transactionId: "rent", scheduleId: "rent", dueDay: tehranDay(instant(7)), amountRial: 2000 }] as const,
  };
  expect(estimateDailySpending({ ...input, occurrences: [...input.occurrences] })).toEqual({
    sampleDays: 15, lowRial: 400, baseRial: 800, highRial: 1100,
  });
  expect(estimateDailySpending({ ...input, occurrences: [], today: tehranDay(instant(15)) })).toBeNull();
  expect(estimateDailySpending({
    ...input, occurrences: [], snapshots: [snapshots[0], { ...snapshots[1], balanceRial: 85501 }],
  })).toBeNull();
});
