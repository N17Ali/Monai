import { z } from "zod";
import { jalaliMonthLength, parseJalaliDay } from "../parsing/jalali";

export const forecastDaySchema = z.string().refine((value) => {
  const day = parseJalaliDay(value);
  return day !== null && day.jy >= 1300 && day.jy <= 1600 && day.jd <= jalaliMonthLength(day.jy, day.jm);
});
const amount = z.number().int().min(0).max(1_000_000_000_000);
const recurrence = z.discriminatedUnion("type", [
  z.object({ type: z.literal("once") }),
  z.object({ type: z.literal("interval"), everyDays: z.number().int().min(1).max(90) }),
  z.object({ type: z.literal("monthly"), day: z.number().int().min(1).max(31) }),
]);
export const forecastPreferencesSchema = z.object({
  accountIds: z.array(z.string().uuid()).min(1).max(50).refine((ids) => new Set(ids).size === ids.length),
  reserveRial: amount,
  timezone: z.literal("Asia/Tehran"),
  payday: z.discriminatedUnion("type", [
    z.object({ type: z.literal("horizon"), days: z.union([z.literal(7), z.literal(30)]) }),
    z.object({ type: z.literal("custom"), until: forecastDaySchema }),
    z.object({ type: z.literal("payday"), nextDueDay: forecastDaySchema, recurrence, override: forecastDaySchema.nullable() }),
  ]),
}).strict();
export const scheduledCashflowSchema = z.object({
  title: z.string().trim().min(1).max(100),
  amountRial: amount.positive(),
  direction: z.enum(["in", "out"]),
  nextDueDay: forecastDaySchema,
  recurrence,
  accountRef: z.string().uuid().nullable(),
  certainty: z.enum(["confirmed", "uncertain"]),
  status: z.enum(["expected", "skipped"]),
}).strict();
export const occurrenceUpdateSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("paid"), transactionId: z.string().min(1).max(100) }).strict(),
  z.object({ status: z.literal("skipped") }).strict(),
  z.object({ status: z.literal("expected") }).strict(),
]);
export type ForecastPreferences = z.infer<typeof forecastPreferencesSchema>;
export type ScheduledCashflow = z.infer<typeof scheduledCashflowSchema> & { id: string };
export type ScheduledOccurrence = z.infer<typeof occurrenceUpdateSchema> & {
  scheduleId: string;
  dueDay: string;
  amountRial: number;
};
export type ForecastDay = {
  day: string;
  scheduledInRial: number;
  scheduledOutRial: number;
  projectedBalanceRial: number | null;
};
export type ForecastActualDay = { date: string; totalRial: number | null };
export type ForecastResult = {
  version: 1;
  asOf: string;
  horizonEnd: string | null;
  startingBalanceRial: number | null;
  scheduledInRial: number;
  scheduledOutRial: number;
  reserveRial: number;
  headroomRial: number | null;
  safeDailyRial: number | null;
  safeToSpendRial: number | null;
  minProjectedBalanceRial: number | null;
  firstReserveBreachDay: string | null;
  firstNegativeDay: string | null;
  spendingDayCount: number;
  days: ForecastDay[];
  actualDays: ForecastActualDay[];
  assumptions: string[];
  dataQuality: "known" | "provisional" | "unavailable";
  coverage: { selectedAccountCount: number; knownAccountCount: number; oldestBalanceAt: string | null };
  historicalDailySpending: { sampleDays: number; lowRial: number; baseRial: number; highRial: number } | null;
  spendingTodayRial: number;
  warnings: string[];
};

export function projectSpendingScenario(projectedBalanceRial: number | null, dailyRial: number, days: number, spentTodayRial: number) {
  if (projectedBalanceRial === null) return null;
  const gross = BigInt(days) * BigInt(dailyRial);
  const todayCredit = BigInt(Math.min(dailyRial, spentTodayRial));
  const remaining = gross > todayCredit ? gross - todayCredit : 0n;
  const result = Number(BigInt(projectedBalanceRial) - remaining);
  return Number.isSafeInteger(result) ? result : null;
}
