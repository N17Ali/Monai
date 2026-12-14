import { tool } from "ai";
import { z } from "zod";
import { MAX_CHAT_WIDGETS, widgetToolOutputSchema, type WidgetToolOutput } from "../../../../shared/contracts/ai-widget";
import { kindLabels, type Transaction } from "../../../../shared/contracts/transaction";
import { rialToToman, tomanToRial } from "../../../../shared/money";
import { balanceTimeline } from "../../../../shared/parsing/balance";
import { formatJalaliDay, jalaliMonthLength, jalaliToIso, parseJalaliDay } from "../../../../shared/parsing/jalali";
import { tehranJalaliDay } from "../../../../shared/parsing/tehran-day";
import { summarizeTransactions, type SummaryQuery } from "../summary";

const DAY_MS = 86_400_000;
const day = z.string().refine((value) => {
  const date = parseJalaliDay(value);
  return date !== null && date.jy >= 1300 && date.jy <= 1499 && date.jd <= jalaliMonthLength(date.jy, date.jm);
}, "Expected a valid Jalali day (YYYY/MM/DD)");
const dates = { fromJalali: day, toJalali: day };
const direction = z.enum(["in", "out"]).optional();
const widgetQuery = z.discriminatedUnion("mode", [
  z.strictObject({ ...dates, mode: z.literal("spending"), groupBy: z.enum(["day", "week", "month", "kind", "category"]), chartType: z.enum(["bar", "donut"]) }),
  z.strictObject({ ...dates, mode: z.literal("balance") }),
  z.strictObject({ ...dates, mode: z.literal("metric"), direction }),
  z.strictObject({ ...dates, mode: z.literal("transactions"), direction, limit: z.int().min(1).max(30) }),
  z.strictObject({ ...dates, mode: z.literal("compare"), direction, previousFromJalali: day, previousToJalali: day }),
  z.strictObject({ mode: z.literal("forecast"), until: day.optional() }),
]);

export type FinancialWidgetSources = {
  categories?: readonly { id: string; name: string }[];
  getBalanceHistory?: () => ReadonlyArray<{ date: string; totalRial: number | null }>;
  getForecast?: (until?: string) => Promise<{
    asOf: string;
    dataQuality: "known" | "provisional" | "unavailable";
    safeToSpendRial: number | null;
    safeDailyRial: number | null;
    reserveRial: number;
    days: ReadonlyArray<{ day: string; projectedBalanceRial: number | null }>;
    assumptions: string[];
    warnings: string[];
  }>;
};

function dayInstant(value: string) {
  const [year, month, date] = value.split("/").map(Number);
  return Date.parse(jalaliToIso(year, month, date));
}

const noWidget = (message: string): WidgetToolOutput => ({ summary: { totalRial: null, count: 0, message }, widget: null });
const amountSeries = [{ key: "amount", label: "مبلغ" }];

export function buildFinancialWidget(transactions: Transaction[], input: unknown, now = new Date(), sources: FinancialWidgetSources = {}): WidgetToolOutput {
  const query = widgetQuery.safeParse(input);
  if (!query.success) return noWidget("درخواست نمایش داده معتبر نیست.");
  if (query.data.mode === "forecast") return noWidget("پیش‌بینی جریان نقدی در دسترس نیست.");
  const { fromJalali, toJalali } = query.data;
  const start = dayInstant(fromJalali);
  const end = dayInstant(toJalali);
  const span = (end - start) / DAY_MS + 1;
  const maxDays = query.data.mode === "balance" ? 60 : 366;
  if (span < 1 || span > maxDays) return noWidget(`بازه باید حداکثر ${maxDays} روز باشد.`);

  const scoped = transactions.filter((item) => item.status === "verified");
  const base = {
    version: 1 as const,
    unit: "IRR" as const,
    asOf: now.toISOString(),
    source: { queryId: crypto.randomUUID(), verifiedOnly: true as const },
    warnings: [] as string[],
  };
  const filters: SummaryQuery = { fromJalali, toJalali, direction: "direction" in query.data ? query.data.direction : "out" };

  let value: WidgetToolOutput;
  switch (query.data.mode) {
    case "spending": {
      const { groupBy, chartType } = query.data;
      const effectiveGrouping = groupBy === "day" && span > 60 ? "week" : groupBy;
      if (effectiveGrouping === "category" && !sources.categories) return noWidget("دسته‌بندی هزینه‌ها در دسترس نیست.");
      const result = effectiveGrouping === "category"
        ? summarizeCategories(scoped, filters, sources.categories ?? [])
        : summarizeTransactions(scoped, { ...filters, groupBy: effectiveGrouping });
      if (!result.count) return noWidget("هزینه تأییدشده‌ای در این بازه ثبت نشده است.");
      const warnings = effectiveGrouping === groupBy ? [] : ["برای حفظ همه مبالغ، هزینه‌ها به تفکیک هفته نمایش داده می‌شوند."];
      const type = chartType === "donut" && result.totalToman > 0 ? "donut" : "bar";
      value = {
        summary: { totalRial: tomanToRial(result.totalToman), count: result.count },
        widget: {
          ...base, type, title: effectiveGrouping === "category" ? "هزینه‌ها بر اساس دسته‌های ثبت‌شده" : "هزینه‌های تأییدشده", series: amountSeries, warnings,
          points: result.groups.map(({ label, totalToman }) => ({ label, values: [tomanToRial(totalToman)] })),
        },
      };
      break;
    }
    case "balance": {
      const history = new Map((sources.getBalanceHistory?.() ?? balanceTimeline(scoped)).map(({ date, totalRial }) => [date, totalRial]));
      const points = Array.from({ length: span }, (_, index) => {
        const label = formatJalaliDay(tehranJalaliDay(new Date(start + index * DAY_MS).toISOString()));
        return { label, values: [history.get(label) ?? null] };
      });
      const samples = points.flatMap(({ values }) => values[0] === null ? [] : [values[0]]);
      if (!samples.length) return noWidget("در این بازه مانده ثبت‌شده‌ای در دسترس نیست.");
      value = {
        summary: { totalRial: [...points].reverse().find(({ label }) => history.has(label))?.values[0] ?? null, count: samples.length },
        widget: {
          ...base, type: "line", title: "روند مانده ثبت‌شده", series: [{ key: "balance", label: "مانده" }], points,
          warnings: [sources.getBalanceHistory
            ? "مانده از گردش و شواهد حساب‌های انتخاب‌شده محاسبه شده است. روزهای نامطمئن یا بدون ثبت خالی‌اند."
            : "مانده بر اساس آخرین ثبت هر حساب است. روزهای بدون ثبت در نمودار خالی هستند."],
        },
      };
      break;
    }
    case "metric": {
      const result = summarizeTransactions(scoped, filters);
      const totalRial = tomanToRial(result.totalToman);
      value = {
        summary: { totalRial, count: result.count },
        widget: { ...base, type: "metric", title: "جمع تراکنش‌های تأییدشده", value: totalRial },
      };
      break;
    }
    case "transactions": {
      const summary = summarizeTransactions(scoped, filters);
      const matches = scoped.filter((item) => summarizeTransactions([item], filters).count > 0);
      const selected = matches.sort((a, b) => b.amountRial - a.amountRial || b.occurredAt.localeCompare(a.occurredAt) || a.id.localeCompare(b.id)).slice(0, query.data.limit);
      if (!selected.length) return noWidget("تراکنش تأییدشده‌ای در این بازه ثبت نشده است.");
      const ranking = new Intl.NumberFormat("fa-IR");
      value = {
        summary: { totalRial: tomanToRial(summary.totalToman), count: summary.count, message: `تعداد ردیف‌های نمایش‌داده‌شده: ${selected.length}` },
        widget: {
          ...base, type: "table", title: "بزرگ‌ترین تراکنش‌های بازه", series: amountSeries,
          points: selected.map((item, index) => ({
            label: `${ranking.format(index + 1)}. ${formatJalaliDay(tehranJalaliDay(item.occurredAt))} · ${kindLabels[item.kind]}`,
            values: [item.amountRial],
          })),
        },
      };
      break;
    }
    case "compare": {
      const { previousFromJalali, previousToJalali } = query.data;
      const previousStart = dayInstant(previousFromJalali);
      const previousEnd = dayInstant(previousToJalali);
      if (previousEnd >= start || previousEnd - previousStart !== end - start) return noWidget("برای مقایسه، دو بازه هم‌اندازه و بدون هم‌پوشانی انتخاب کنید.");
      const current = summarizeTransactions(scoped, filters);
      const previous = summarizeTransactions(scoped, { ...filters, fromJalali: previousFromJalali, toJalali: previousToJalali });
      const currentRial = tomanToRial(current.totalToman);
      const previousRial = tomanToRial(previous.totalToman);
      value = {
        summary: { totalRial: currentRial, count: current.count, comparisonTotalRial: previousRial, deltaRial: currentRial - previousRial },
        widget: {
          ...base, type: "comparison", title: "مقایسه تراکنش‌های دو بازه", series: amountSeries,
          points: [{ label: `${previousFromJalali} تا ${previousToJalali}`, values: [previousRial] }, { label: `${fromJalali} تا ${toJalali}`, values: [currentRial] }],
        },
      };
      break;
    }
  }
  const result = widgetToolOutputSchema.safeParse(value);
  return result.success ? result.data : noWidget("داده معتبر برای نمایش آماده نشد.");
}

function summarizeCategories(transactions: Transaction[], filters: SummaryQuery, categories: NonNullable<FinancialWidgetSources["categories"]>) {
  const unclassified = "دسته‌بندی‌نشده";
  const names = new Map(categories.map(({ id, name }) => {
    const clean = name.trim().slice(0, 60);
    return [id, clean === unclassified ? `${clean} (دسته)` : clean];
  }));
  const result = summarizeTransactions(transactions.map((item) => ({
    ...item, userNote: (item.categoryId && names.get(item.categoryId)) || unclassified,
  })), { ...filters, groupBy: "note" });
  if (result.groups.length <= 60) return result;
  const other = "سایر دسته‌ها";
  const top = result.groups.filter(({ label }) => label !== unclassified && label !== other).slice(0, 58);
  const topLabels = new Set(top.map(({ label }) => label));
  const ungrouped = result.groups.filter(({ label }) => label === unclassified);
  const remainder = result.groups.filter(({ label }) => label !== unclassified && !topLabels.has(label));
  return { ...result, groups: [...top, ...ungrouped, {
    label: other, count: remainder.reduce((sum, group) => sum + group.count, 0),
    totalToman: rialToToman(remainder.reduce((sum, group) => sum + tomanToRial(group.totalToman), 0)),
  }] };
}

async function buildForecastWidget(until: string | undefined, getForecast: FinancialWidgetSources["getForecast"]): Promise<WidgetToolOutput> {
  if (!getForecast) return noWidget("پیش‌بینی جریان نقدی در دسترس نیست.");
  const forecast = await getForecast(until);
  if (!forecast.days.length) return noWidget(forecast.warnings[0]?.slice(0, 240) ?? "پیش‌بینی جریان نقدی در دسترس نیست.");
  const days = forecast.days;
  const points = days.length <= 60 ? days : [days[0], ...Array.from({ length: 58 }, (_, index) => {
    const start = 1 + Math.floor(index * (days.length - 2) / 58);
    const stop = 1 + Math.floor((index + 1) * (days.length - 2) / 58);
    return days.slice(start, stop).reduce((lowest, point) =>
      (point.projectedBalanceRial ?? Infinity) < (lowest.projectedBalanceRial ?? Infinity) ? point : lowest);
  }), days[days.length - 1]];
  const graphWarnings = days.length > 60 ? ["برای بازه طولانی، روز کمترین مانده در هر بخش نمایش داده می‌شود."] : [];
  const warnings = [...graphWarnings, ...forecast.warnings, ...forecast.assumptions].slice(0, 8).map((text) => text.slice(0, 200));
  const result = widgetToolOutputSchema.safeParse({
    summary: {
      totalRial: forecast.safeToSpendRial, count: days.length, safeDailyRial: forecast.safeDailyRial,
      reserveRial: forecast.reserveRial, quality: forecast.dataQuality, message: warnings[0],
    },
    widget: {
      version: 1, type: "forecast", title: "پیش‌بینی جریان نقدی", unit: "IRR", asOf: forecast.asOf,
      source: { queryId: crypto.randomUUID(), verifiedOnly: true }, warnings,
      quality: forecast.dataQuality, safeToSpendRial: forecast.safeToSpendRial,
      safeDailyRial: forecast.safeDailyRial, reserveRial: forecast.reserveRial,
      series: [{ key: "balance", label: "مانده پیش‌بینی‌شده" }, { key: "reserve", label: "ذخیره" }],
      points: points.map(({ day, projectedBalanceRial }) => ({ label: day, values: [projectedBalanceRial, forecast.reserveRial] })),
    },
  });
  return result.success ? result.data : noWidget("داده معتبر برای نمایش آماده نشد.");
}

export function createFinancialWidgetTool(transactions: Transaction[], sources: FinancialWidgetSources = {}) {
  let remaining = MAX_CHAT_WIDGETS;
  return tool({
    description: `Use when a spending breakdown, balance trend, total, equal-length comparison, ranked transaction list, or forecast would help answer the user, even without an explicit request for a widget.${sources.categories ? " Use groupBy category for saved category breakdowns." : " Do not use category grouping."}${sources.getForecast ? " Use mode forecast for forecast charts and read-only purchase what-if previews; optional until is a Jalali date. In that mode totalToman is safe-to-spend." : " Forecast presentation is unavailable."} Use zero-padded Jalali dates in YYYY/MM/DD with ASCII digits, at most 60 days for balance and 366 for other date ranges. The server calculates all numbers. Use only the returned Toman summary in prose.`,
    inputSchema: widgetQuery,
    outputSchema: widgetToolOutputSchema,
    execute: async (input) => {
      if (remaining <= 0) return noWidget("سقف نمایش این پاسخ تکمیل شد.");
      const output = input.mode === "forecast" ? await buildForecastWidget(input.until, sources.getForecast) : buildFinancialWidget(transactions, input, undefined, sources);
      if (!output.widget) return output;
      if (remaining <= 0) return noWidget("سقف نمایش این پاسخ تکمیل شد.");
      remaining -= 1;
      return output;
    },
    toModelOutput: ({ output: { summary } }) => {
      const toman = (rial: number | null | undefined) => rial == null ? null : rialToToman(rial);
      return { type: "json", value: {
        totalToman: toman(summary.totalRial), count: summary.count,
        comparisonTotalToman: toman(summary.comparisonTotalRial), deltaToman: toman(summary.deltaRial),
        ...(summary.quality ? { quality: summary.quality, safeDailyToman: toman(summary.safeDailyRial), reserveToman: toman(summary.reserveRial) } : {}),
        ...(summary.message ? { message: summary.message } : {}),
      } };
    },
  });
}
