import type { AccountProjection } from "../../../shared/contracts/accounts";
import type { ForecastPreferences, ForecastResult, ScheduledCashflow, ScheduledOccurrence } from "../../../shared/contracts/forecast";
import type { Transaction } from "../../../shared/contracts/transaction";
import { formatJalaliDay, gregorianToJalali, jalaliMonthLength, jalaliToGregorian, nowJalaliTehran, parseJalaliDay } from "../../../shared/parsing/jalali";
import { economicFlow, safeNumber } from "../accounts/ledger";
import { projectCashflow, type ForecastEvent } from "./engine";

const dayMs = 86_400_000;
const staleAfterDays = 7;
export const MAX_FORECAST_DAYS = 90;

export function dayNumber(text: string) {
  const date = parseJalaliDay(text)!;
  const { gy, gm, gd } = jalaliToGregorian(date.jy, date.jm, date.jd);
  return Date.UTC(gy, gm - 1, gd) / dayMs;
}

export function calendarDay(day: number) {
  const date = new Date(day * dayMs);
  return formatJalaliDay(gregorianToJalali(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate()));
}

export function tehranDay(now: Date) {
  return formatJalaliDay(nowJalaliTehran(now));
}

type ScheduleRule = ScheduledCashflow["recurrence"];

export function occursOn(due: string, rule: ScheduleRule, candidate: string) {
  if (candidate < due) return false;
  if (candidate === due) return true;
  if (rule.type === "once") return false;
  if (rule.type === "interval") return (dayNumber(candidate) - dayNumber(due)) % rule.everyDays === 0;
  const date = parseJalaliDay(candidate)!;
  const anchor = parseJalaliDay(due)!;
  return (date.jy > anchor.jy || date.jm > anchor.jm)
    && date.jd === Math.min(rule.day, jalaliMonthLength(date.jy, date.jm));
}

function resolveHorizon(preferences: ForecastPreferences, today: string, until: string | null) {
  if (until !== null) return { end: until, payday: null };
  const rule = preferences.payday;
  const start = dayNumber(today);
  if (rule.type === "horizon") return { end: calendarDay(start + rule.days - 1), payday: null };
  if (rule.type === "custom") {
    const offset = dayNumber(rule.until) - start;
    return { end: offset >= 0 && offset < MAX_FORECAST_DAYS ? rule.until : null, payday: null };
  }
  if (rule.override && rule.override >= today && dayNumber(rule.override) <= start + MAX_FORECAST_DAYS) {
    return { end: rule.override, payday: rule.override };
  }
  for (let offset = 0; offset <= MAX_FORECAST_DAYS; offset++) {
    const candidate = calendarDay(start + offset);
    if (occursOn(rule.nextDueDay, rule.recurrence, candidate)) return { end: candidate, payday: candidate };
  }
  return { end: null, payday: null };
}

const inflowKinds = new Set(["income", "refund"]);
const outflowKinds = new Set(["expense", "fee", "cash_withdrawal"]);

export function matchesOccurrence(schedule: ScheduledCashflow, transaction: Transaction, dueDay: string, now: Date) {
  const directionKinds = schedule.direction === "in" ? inflowKinds : outflowKinds;
  return transaction.amountRial === schedule.amountRial
    && !!transaction.accountRef
    && (schedule.accountRef === null || transaction.accountRef === schedule.accountRef)
    && directionKinds.has(transaction.kind)
    && new Date(transaction.occurredAt) <= now
    && Math.abs(dayNumber(tehranDay(new Date(transaction.occurredAt))) - dayNumber(dueDay)) <= 3;
}

export function calculateForecast(input: {
  now: Date;
  until: string | null;
  preferences: ForecastPreferences | null;
  accounts: AccountProjection;
  schedules: ScheduledCashflow[];
  occurrences: ScheduledOccurrence[];
  transactions: Transaction[];
  historicalDailySpending: ForecastResult["historicalDailySpending"];
  actualDays: ForecastResult["actualDays"];
  linkedTransactionIds: Set<string>;
  hasRecentDiscrepancy: boolean;
}) {
  const { now, preferences, accounts, schedules, occurrences, transactions, until, historicalDailySpending, linkedTransactionIds } = input;
  const today = tehranDay(now);
  const horizon = preferences === null ? { end: null, payday: null } : resolveHorizon(preferences, today, until);
  const spendingDays: string[] = [];
  if (horizon.end !== null) {
    for (let current = dayNumber(today); current <= dayNumber(horizon.end); current++) {
      const day = calendarDay(current);
      if (day !== horizon.payday) spendingDays.push(day);
    }
  }
  const selectedIds = new Set(preferences?.accountIds ?? []);
  const selected = accounts.accounts.filter((account) => selectedIds.has(account.id) && account.status === "active");
  const known = selected.filter((account) => account.confidence === "known" && account.balanceRial !== null);
  const allKnown = known.length > 0 && known.length === selectedIds.size;
  const total = known.reduce((sum, account) => sum + BigInt(account.balanceRial ?? 0), 0n);
  const startingBalanceRial = allKnown ? safeNumber(total) : null;
  const oldestBalanceAt = known.flatMap((account) => account.asOf ? [account.asOf] : []).sort()[0] ?? null;
  const ageDays = oldestBalanceAt === null ? Infinity : (now.getTime() - Date.parse(oldestBalanceAt)) / dayMs;
  const stale = ageDays > staleAfterDays;
  const reserveRial = preferences?.reserveRial ?? 0;
  const events: ForecastEvent[] = [];
  const statuses = new Map(occurrences.map((item) => [`${item.scheduleId}:${item.dueDay}`, item]));
  const ledger = new Map(transactions.map((transaction) => [transaction.id, transaction]));
  const visibleSchedules = schedules.filter((schedule) => schedule.accountRef === null || selectedIds.has(schedule.accountRef));
  for (const day of horizon.payday ? [...spendingDays, horizon.payday] : spendingDays) {
    for (const schedule of visibleSchedules) {
      if (schedule.status === "skipped" || !occursOn(schedule.nextDueDay, schedule.recurrence, day)) continue;
      const occurrence = statuses.get(`${schedule.id}:${day}`);
      const matched = occurrence?.status === "paid" ? ledger.get(occurrence.transactionId) : undefined;
      const status = matched && selectedIds.has(matched.accountRef ?? "") && matchesOccurrence(schedule, matched, day, now)
        ? "paid" : occurrence?.status === "skipped" ? "skipped" : "expected";
      events.push({ day, direction: schedule.direction, amountRial: schedule.amountRial, status, certainty: schedule.certainty });
    }
  }
  const result = projectCashflow({ startingBalanceRial, reserveRial, spendingDays, payday: horizon.payday, events });
  const dataQuality = startingBalanceRial === null || horizon.end === null || result.safeDailyRial === null
    ? "unavailable"
    : stale || accounts.unassignedTransactionCount > 0 || input.hasRecentDiscrepancy ? "provisional" : "known";
  const warnings: string[] = [];
  if (!preferences) warnings.push("برای شروع، حساب‌های مبنا و پایان بازه پیش‌بینی را مشخص کن.");
  if (preferences && !horizon.end) warnings.push(preferences.payday.type === "custom"
    ? "برای تاریخ پایان، یکی از ۹۰ روز پیش رو را انتخاب کن."
    : "تاریخ حقوق در بازه پیش‌بینی مشخص نیست.");
  if (preferences && startingBalanceRial === null) warnings.push("مانده معتبر بعضی حساب‌های انتخاب‌شده در دسترس نیست.");
  if (startingBalanceRial !== null && stale) warnings.push("مانده دست‌کم یک حساب قدیمی است.");
  if (input.hasRecentDiscrepancy) warnings.push("در تطبیق اخیر دست‌کم یک حساب مغایرت حل‌نشده وجود دارد.");
  if (startingBalanceRial !== null && result.safeDailyRial === null) warnings.push("برآورد عددی در محدوده مبالغ قابل نمایش نیست.");
  if (accounts.unassignedTransactionCount > 0) warnings.push("بعضی تراکنش‌ها هنوز به حسابی نسبت داده نشده‌اند.");
  if (horizon.end !== null && historicalDailySpending === null) warnings.push("برای برآورد خرج معمول، روزهای تطبیق‌یافته کافی در دسترس نیست.");
  const scheduledIds = new Set(occurrences.flatMap((item) => item.status === "paid" ? [item.transactionId] : []));
  const spentToday = transactions.reduce((sum, item) => {
    if (!selectedIds.has(item.accountRef ?? "") || item.dateWasInferred || scheduledIds.has(item.id)
      || economicFlow(item.kind, linkedTransactionIds.has(item.id)) !== "expense"
      || tehranDay(new Date(item.occurredAt)) !== today) return sum;
    return sum + BigInt(item.amountRial);
  }, 0n);
  return {
    ...result,
    version: 1,
    asOf: now.toISOString(),
    horizonEnd: horizon.end,
    safeDailyRial: horizon.end === null ? null : result.safeDailyRial,
    safeToSpendRial: horizon.end === null ? null : result.safeToSpendRial,
    spendingDayCount: spendingDays.length,
    dataQuality,
    coverage: { selectedAccountCount: selectedIds.size, knownAccountCount: known.length, oldestBalanceAt },
    historicalDailySpending,
    actualDays: input.actualDays,
    spendingTodayRial: safeNumber(spentToday) ?? Number.MAX_SAFE_INTEGER,
    warnings,
    assumptions: [
      "برای باقی‌مانده امروز یک روز خرج لحاظ می‌شود.",
      "تعهد روز حقوق پیش از واریز حقوق در نظر گرفته می‌شود.",
      "پیش‌بینی مانده بر پایه پرداخت‌های برنامه‌ریزی‌شده است.",
      ...(historicalDailySpending ? ["سناریوها از صدک‌های تجربی مخارج روزهای تطبیق‌یافته به دست آمده‌اند."] : []),
    ],
  } satisfies ForecastResult;
}
