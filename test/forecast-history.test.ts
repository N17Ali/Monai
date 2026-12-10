import { expect, it } from "vitest";
import type { AccountSnapshot } from "../shared/contracts/accounts";
import type { Transaction } from "../shared/contracts/transaction";
import { estimateDailySpending } from "../src/features/forecast/history";
import { tehranDay } from "../src/features/forecast/service";

const opening = new Date("2026-11-24T12:00:00.000Z");
const accountRef = "a";
const instant = (index: number) => new Date(opening.getTime() + index * 86_400_000);
const tx = (id: string, index: number, kind: Transaction["kind"], amountRial: number): Transaction => ({
  id, source: "manual", status: "verified", kind, amountRial, occurredAt: instant(index).toISOString(),
  sourceDateText: null, dateWasInferred: false, bankId: null, accountId: null, accountRef,
  balanceAfterRial: null, bankDescription: null, userNote: null, categoryId: null, originalMessage: null,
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
