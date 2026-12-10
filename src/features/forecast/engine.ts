export interface ForecastEvent {
  day: string;
  direction: "in" | "out";
  amountRial: number;
  status: "expected" | "paid" | "skipped";
  certainty: "confirmed" | "uncertain";
}

export interface ForecastDay {
  day: string;
  scheduledInRial: number;
  scheduledOutRial: number;
  projectedBalanceRial: number | null;
}

export function projectCashflow(input: {
  startingBalanceRial: number | null;
  reserveRial: number;
  spendingDays: readonly string[];
  payday: string | null;
  events: readonly ForecastEvent[];
}) {
  const { startingBalanceRial, reserveRial, spendingDays, payday, events } = input;
  const schedule = new Map<string, { inflow: number; outflow: number }>();
  for (const event of events) {
    if (event.status !== "expected") continue;
    const totals = schedule.get(event.day) ?? { inflow: 0, outflow: 0 };
    if (event.direction === "out") totals.outflow += event.amountRial;
    if (event.direction === "in" && event.certainty === "confirmed") {
      totals.inflow += event.amountRial;
    }
    schedule.set(event.day, totals);
  }

  const days: ForecastDay[] = [];
  let scheduledInRial = 0;
  let scheduledOutRial = 0;
  let balance = startingBalanceRial;
  let minProjectedBalanceRial = startingBalanceRial;
  let firstReserveBreachDay: string | null = null;
  let firstNegativeDay: string | null = null;
  let safeDailyRial: number | null = balance === null ? null : 0;

  const horizon = payday === null ? spendingDays : [...spendingDays, payday];
  for (const [index, day] of horizon.entries()) {
    const totals = schedule.get(day) ?? { inflow: 0, outflow: 0 };
    const inflow = day === payday ? 0 : totals.inflow;
    scheduledInRial += inflow;
    scheduledOutRial += totals.outflow;
    if (balance !== null) {
      balance += inflow - totals.outflow;
      minProjectedBalanceRial = Math.min(minProjectedBalanceRial ?? balance, balance);
      if (balance < reserveRial) firstReserveBreachDay ??= day;
      if (balance < 0) firstNegativeDay ??= day;
      const elapsedSpendingDays = Math.min(index + 1, spendingDays.length);
      if (elapsedSpendingDays > 0) {
        const capacity = Math.max(0, Math.floor((balance - reserveRial) / elapsedSpendingDays));
        safeDailyRial = index === 0 ? capacity : Math.min(safeDailyRial ?? capacity, capacity);
      }
    }
    days.push({
      day,
      scheduledInRial: inflow,
      scheduledOutRial: totals.outflow,
      projectedBalanceRial: balance,
    });
  }

  return {
    startingBalanceRial,
    reserveRial,
    scheduledInRial,
    scheduledOutRial,
    headroomRial: balance === null ? null : balance - reserveRial,
    safeDailyRial,
    safeToSpendRial: safeDailyRial === null ? null : safeDailyRial * spendingDays.length,
    minProjectedBalanceRial,
    firstReserveBreachDay,
    firstNegativeDay,
    days,
  };
}
