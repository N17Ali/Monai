import { describe, expect, test } from "vitest";
import { projectCashflow } from "../src/features/forecast/engine";

describe("cashflow projection", () => {
  const spendingDays = ["2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13", "2026-12-14"];
  const payday = "2026-12-15";

  test("limits daily spending before a late inflow arrives", () => {
    const result = projectCashflow({
      startingBalanceRial: 100,
      reserveRial: 20,
      spendingDays,
      payday,
      events: [
        { day: spendingDays[1], direction: "out", amountRial: 70, status: "expected", certainty: "confirmed" },
        { day: spendingDays[4], direction: "in", amountRial: 100, status: "expected", certainty: "confirmed" },
      ],
    });
    expect(result.headroomRial).toBe(110);
    expect(result.safeDailyRial).toBe(2);
    expect(result.safeToSpendRial).toBe(10);
  });

  test("counts payday bills before payday income and skips paid or uncertain income", () => {
    const result = projectCashflow({
      startingBalanceRial: 100,
      reserveRial: 30,
      spendingDays,
      payday,
      events: [
        { day: payday, direction: "out", amountRial: 75, status: "expected", certainty: "confirmed" },
        { day: payday, direction: "in", amountRial: 500, status: "expected", certainty: "confirmed" },
        { day: spendingDays[0], direction: "out", amountRial: 100, status: "paid", certainty: "confirmed" },
        { day: spendingDays[0], direction: "in", amountRial: 100, status: "expected", certainty: "uncertain" },
      ],
    });
    expect(result.scheduledOutRial).toBe(75);
    expect(result.scheduledInRial).toBe(0);
    expect(result.headroomRial).toBe(-5);
    expect(result.safeDailyRial).toBe(0);
    expect(result.firstReserveBreachDay).toBe(payday);
    expect(result.firstNegativeDay).toBeNull();
  });

  test("keeps unknown balances and budgets unknown", () => {
    const result = projectCashflow({ startingBalanceRial: null, reserveRial: 20, spendingDays, payday, events: [] });
    expect(result.headroomRial).toBeNull();
    expect(result.safeDailyRial).toBeNull();
    expect(result.safeToSpendRial).toBeNull();
    expect(result.days.every((day) => day.projectedBalanceRial === null)).toBe(true);
  });

  test("has no spending days when payday is today", () => {
    const result = projectCashflow({ startingBalanceRial: -5, reserveRial: 2, spendingDays: [], payday, events: [] });
    expect(result.safeToSpendRial).toBe(0);
    expect(result.headroomRial).toBe(-7);
    expect(result.firstNegativeDay).toBe(payday);
  });
});

