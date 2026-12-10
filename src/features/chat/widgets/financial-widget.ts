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
  z.strictObject({ ...dates, mode: z.literal("spending"), groupBy: z.enum(["day", "week", "month", "kind"]), chartType: z.enum(["bar", "donut"]) }),
  z.strictObject({ ...dates, mode: z.literal("balance") }),
  z.strictObject({ ...dates, mode: z.literal("metric"), direction }),
  z.strictObject({ ...dates, mode: z.literal("transactions"), direction, limit: z.int().min(1).max(30) }),
  z.strictObject({ ...dates, mode: z.literal("compare"), direction, previousFromJalali: day, previousToJalali: day }),
]);

function dayInstant(value: string) {
  const [year, month, date] = value.split("/").map(Number);
  return Date.parse(jalaliToIso(year, month, date));
}

const noWidget = (message: string): WidgetToolOutput => ({ summary: { totalRial: null, count: 0, message }, widget: null });
const amountSeries = [{ key: "amount", label: "مبلغ" }];

export function buildFinancialWidget(transactions: Transaction[], input: unknown, now = new Date()): WidgetToolOutput {
  const query = widgetQuery.safeParse(input);
  if (!query.success) return noWidget("درخواست نمایش داده معتبر نیست.");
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
      const result = summarizeTransactions(scoped, { ...filters, groupBy: effectiveGrouping });
      if (!result.count) return noWidget("هزینهٔ تأییدشده‌ای در این بازه ثبت نشده است.");
      const warnings = effectiveGrouping === groupBy ? [] : ["برای حفظ همهٔ مبالغ، هزینه‌ها به تفکیک هفته نمایش داده می‌شوند."];
      const type = chartType === "donut" && result.totalToman > 0 ? "donut" : "bar";
      value = {
        summary: { totalRial: tomanToRial(result.totalToman), count: result.count },
        widget: {
          ...base, type, title: "هزینه‌های تأییدشده", series: amountSeries, warnings,
          points: result.groups.map(({ label, totalToman }) => ({ label, values: [tomanToRial(totalToman)] })),
        },
      };
      break;
    }
    case "balance": {
      const history = new Map(balanceTimeline(scoped).map(({ date, totalRial }) => [date, totalRial]));
      const points = Array.from({ length: span }, (_, index) => {
        const label = formatJalaliDay(tehranJalaliDay(new Date(start + index * DAY_MS).toISOString()));
        return { label, values: [history.get(label) ?? null] };
      });
      const samples = points.flatMap(({ values }) => values[0] === null ? [] : [values[0]]);
      if (!samples.length) return noWidget("در این بازه ماندهٔ ثبت‌شده‌ای در دسترس نیست.");
      value = {
        summary: { totalRial: samples.at(-1) ?? null, count: samples.length },
        widget: {
          ...base, type: "line", title: "روند ماندهٔ ثبت‌شده", series: [{ key: "balance", label: "مانده" }], points,
          warnings: ["مانده بر اساس آخرین ثبت هر حساب است. روزهای بدون ثبت در نمودار خالی هستند."],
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
      if (previousEnd >= start || previousEnd - previousStart !== end - start) return noWidget("برای مقایسه، دو بازهٔ هم‌اندازه و بدون هم‌پوشانی انتخاب کنید.");
      const current = summarizeTransactions(scoped, filters);
      const previous = summarizeTransactions(scoped, { ...filters, fromJalali: previousFromJalali, toJalali: previousToJalali });
      const currentRial = tomanToRial(current.totalToman);
      const previousRial = tomanToRial(previous.totalToman);
      value = {
        summary: { totalRial: currentRial, count: current.count, comparisonTotalRial: previousRial, deltaRial: currentRial - previousRial },
        widget: {
          ...base, type: "comparison", title: "مقایسهٔ تراکنش‌های دو بازه", series: amountSeries,
          points: [{ label: `${previousFromJalali} تا ${previousToJalali}`, values: [previousRial] }, { label: `${fromJalali} تا ${toJalali}`, values: [currentRial] }],
        },
      };
      break;
    }
  }
  const result = widgetToolOutputSchema.safeParse(value);
  return result.success ? result.data : noWidget("دادهٔ معتبر برای نمایش آماده نشد.");
}

export function createFinancialWidgetTool(transactions: Transaction[]) {
  let remaining = MAX_CHAT_WIDGETS;
  return tool({
    description: "Use only for explicit presentation requests (spending chart, balance trend, metric, equal-length comparison, or biggest transactions table). Use valid Jalali date ranges, at most 60 days for balance and 366 for other modes. The server calculates the data and renders the widget. Use only its summary Toman amounts for accompanying text. Never restate a plot as raw data.",
    inputSchema: widgetQuery,
    outputSchema: widgetToolOutputSchema,
    execute: (input) => remaining-- > 0 ? buildFinancialWidget(transactions, input) : noWidget("سقف نمایش این پاسخ تکمیل شد."),
    toModelOutput: ({ output: { summary } }) => {
      const toman = (rial: number | null | undefined) => rial == null ? null : rialToToman(rial);
      return { type: "json", value: {
        totalToman: toman(summary.totalRial), count: summary.count,
        comparisonTotalToman: toman(summary.comparisonTotalRial), deltaToman: toman(summary.deltaRial),
        ...(summary.message ? { message: summary.message } : {}),
      } };
    },
  });
}
