import { ApiError } from "../../../shared/contracts/api";
import {
  forecastDaySchema, forecastPreferencesSchema, occurrenceUpdateSchema, scheduledCashflowSchema,
  type ScheduledCashflow,
} from "../../../shared/contracts/forecast";
import { withLegacyBalances } from "../../../shared/parsing/balance";
import { json, parseJson } from "../../shared/http";
import { requireActiveAccount, type AccountStorage } from "../accounts/accounts.storage";
import { accountClosingSeries, projectAccounts, reconcileAccount } from "../accounts/ledger";
import type { TransactionStorage } from "../transactions/transaction.storage";
import { estimateDailySpending } from "./history";
import { calculateForecast, calendarDay, dayNumber, matchesOccurrence, MAX_FORECAST_DAYS, occursOn, tehranDay } from "./service";
import type { ForecastStorage } from "./storage";

export function createForecastModule(
  storage: ForecastStorage,
  accounts: AccountStorage,
  transactions: TransactionStorage,
  clock = () => new Date(),
) {
  const headers = { "cache-control": "private, no-store" };
  async function getForecast(until: string | null = null) {
    const now = clock();
    const today = tehranDay(now);
    if (until !== null && (!forecastDaySchema.safeParse(until).success
      || until < today || dayNumber(until) - dayNumber(today) >= MAX_FORECAST_DAYS)) {
      throw new ApiError(400, "تاریخ پایان پیش‌بینی معتبر نیست");
    }
    const [preferences, accountList, snapshots, ledger, schedules, occurrences, transferLinks] = await Promise.all([
      storage.getPreferences(), accounts.list(), accounts.listSnapshots(), transactions.listVerified(),
      storage.listSchedules(), storage.listOccurrences(), transactions.listTransferLinks?.(),
    ]);
    const currentLedger = withLegacyBalances(ledger.filter((tx) => new Date(tx.occurredAt) <= now));
    const validSnapshots = snapshots.filter((snapshot) => new Date(snapshot.observedAt) <= now);
    const projection = projectAccounts(accountList, validSnapshots, currentLedger);
    const linkedTransactionIds = new Set(transferLinks?.flatMap((link) => [link.outTxId, link.inTxId]));
    const historicalDailySpending = estimateDailySpending({
      today, accountIds: preferences?.accountIds ?? [], accounts: accountList, snapshots: validSnapshots,
      transactions: currentLedger, occurrences, linkedTransactionIds,
    });
    const selectedIds = new Set(preferences?.accountIds ?? []);
    const selected = accountList.filter((account) => selectedIds.has(account.id) && account.status === "active");
    const firstActualDay = calendarDay(dayNumber(today) - 28);
    const hasRecentDiscrepancy = selected.some((account) =>
      reconcileAccount(account.id, validSnapshots, currentLedger, accountList).some((item) =>
        tehranDay(new Date(item.to)) >= firstActualDay));
    const actualDays = selected.length === selectedIds.size
      ? accountClosingSeries(selected, validSnapshots, currentLedger, true, accountList)
        .filter(({ date }) => date >= firstActualDay && date < today)
      : [];
    return calculateForecast({
      now, until, preferences, accounts: projection, schedules, occurrences, transactions: currentLedger,
      historicalDailySpending, actualDays, linkedTransactionIds, hasRecentDiscrepancy,
    });
  }

  async function handle(request: Request, path: string): Promise<Response | null> {
    if (path === "/api/forecast" && request.method === "GET") {
      return json(await getForecast(new URL(request.url).searchParams.get("until")), { headers });
    }
    if (path === "/api/forecast/preferences") {
      if (request.method === "GET") return json({ preferences: await storage.getPreferences() }, { headers });
      if (request.method === "PUT") {
        const preferences = await parseJson(request, forecastPreferencesSchema);
        const active = new Set((await accounts.list()).filter((account) => account.status === "active").map((account) => account.id));
        if (preferences.accountIds.some((id) => !active.has(id))) throw new ApiError(400, "حساب انتخاب‌شده در دسترس نیست");
        await storage.putPreferences(preferences, clock().toISOString());
        return json({ preferences }, { headers });
      }
    }
    if (path === "/api/scheduled-cashflows") {
      if (request.method === "GET") return json({ schedules: await storage.listSchedules() }, { headers });
      if (request.method === "POST") {
        const input = await parseJson(request, scheduledCashflowSchema);
        await requireActiveAccount(accounts, input.accountRef);
        const schedule: ScheduledCashflow = { ...input, id: crypto.randomUUID() };
        if (!await storage.createSchedule(schedule)) throw new ApiError(409, "حداکثر ۱۰۰ جریان برنامه‌ریزی‌شده مجاز است");
        return json({ schedule }, { status: 201, headers });
      }
    }
    const schedulePath = /^\/api\/scheduled-cashflows\/([\w-]+)$/.exec(path);
    if (schedulePath && request.method === "PUT") {
      const input = await parseJson(request, scheduledCashflowSchema);
      await requireActiveAccount(accounts, input.accountRef);
      const schedule = { ...input, id: schedulePath[1] };
      if (!await storage.updateSchedule(schedule)) throw new ApiError(404, "جریان پیدا نشد");
      return json({ schedule }, { headers });
    }
    if (schedulePath && request.method === "DELETE") {
      if (!await storage.deleteSchedule(schedulePath[1])) throw new ApiError(404, "جریان پیدا نشد");
      return new Response(null, { status: 204, headers });
    }
    const occurrencePath = /^\/api\/scheduled-occurrences\/([\w-]+):(\d{4}-\d{2}-\d{2})\/match$/.exec(path);
    if (occurrencePath && (request.method === "GET" || request.method === "POST")) {
      const dueDay = forecastDaySchema.parse(occurrencePath[2].replaceAll("-", "/"));
      const schedule = (await storage.listSchedules()).find((item) => item.id === occurrencePath[1]);
      if (!schedule || !occursOn(schedule.nextDueDay, schedule.recurrence, dueDay)) {
        throw new ApiError(404, "سررسید پیدا نشد");
      }
      if (request.method === "GET") {
        const now = clock();
        const [ledger, outcomes] = await Promise.all([transactions.listVerified(), storage.listOccurrences()]);
        const candidates = ledger.filter((item) => matchesOccurrence(schedule, item, dueDay, now)).slice(0, 20)
          .map(({ id, occurredAt, amountRial }) => ({ id, occurredAt, amountRial }));
        const occurrence = outcomes.find((item) => item.scheduleId === schedule.id && item.dueDay === dueDay) ?? null;
        return json({ candidates, occurrence }, { headers });
      }
      const input = await parseJson(request, occurrenceUpdateSchema);
      if (input.status === "paid") {
        const transactionId = input.transactionId;
        const matched = (await transactions.listVerified()).find((item) => item.id === transactionId);
        if (!matched || !matchesOccurrence(schedule, matched, dueDay, clock())) {
          throw new ApiError(400, "تراکنش تأییدشده با این سررسید تطابق ندارد");
        }
      }
      const occurrence = { ...input, scheduleId: schedule.id, dueDay, amountRial: schedule.amountRial };
      if (!await storage.putOccurrence(occurrence)) throw new ApiError(409, "این تراکنش قبلاً به سررسید دیگری نسبت داده شده است");
      return json({ occurrence }, { headers });
    }
    return null;
  }
  return { getForecast, handle };
}
