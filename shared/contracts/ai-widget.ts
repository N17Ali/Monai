import type { UIMessage } from "ai";
import { z } from "zod";

const MAX_WIDGET_BYTES = 16 * 1024;
export const MAX_CHAT_WIDGETS = 4;
export const FINANCIAL_WIDGET_TOOL = "present_financial_data";
export const FINANCIAL_WIDGET_PART = `tool-${FINANCIAL_WIDGET_TOOL}` as const;

const money = z.int().nullable();
const label = z.string().trim().min(1).max(80);
const base = {
  version: z.literal(1),
  title: z.string().trim().min(1).max(120),
  unit: z.literal("IRR"),
  asOf: z.iso.datetime(),
  source: z.strictObject({ queryId: z.uuid(), verifiedOnly: z.literal(true) }),
  warnings: z.array(z.string().max(200)).max(8),
};
const series = z.array(z.strictObject({
  key: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/).refine((value) => value !== "label"), label,
})).min(1).max(4);
const points = z.array(z.strictObject({ label, values: z.array(money).min(1).max(4) }));

export const aiWidgetSchema = z.discriminatedUnion("type", [
  z.strictObject({ ...base, type: z.enum(["bar", "line", "comparison", "donut"]), series, points: points.min(1).max(60) }),
  z.strictObject({ ...base, type: z.literal("metric"), value: money }),
  z.strictObject({ ...base, type: z.literal("table"), series, points: points.min(1).max(30) }),
  z.strictObject({
    ...base, type: z.literal("forecast"), series, points: points.min(1).max(60),
    quality: z.enum(["known", "provisional", "unavailable"]), safeToSpendRial: money,
    safeDailyRial: money, reserveRial: z.int().nonnegative(),
  }),
]).superRefine((widget, context) => {
  const fail = (message: string) => context.addIssue({ code: "custom", message });
  if (new TextEncoder().encode(JSON.stringify(widget)).length > MAX_WIDGET_BYTES) fail("Widget is too large");
  if (widget.type === "metric") return;
  if (new Set(widget.series.map(({ key }) => key)).size !== widget.series.length) fail("Duplicate series keys");
  if (new Set(widget.points.map(({ label }) => label)).size !== widget.points.length) fail("Duplicate point labels");
  if (widget.points.some(({ values }) => values.length !== widget.series.length)) fail("Point and series lengths differ");
  if (widget.type === "forecast" && (widget.series.length !== 2 || widget.series[0]?.key !== "balance"
    || widget.series[1]?.key !== "reserve" || widget.points.some(({ values }) => values[1] !== widget.reserveRial))) {
    fail("Invalid forecast series");
  }
  if (widget.type === "donut") {
    const values = widget.points.map((point) => point.values[0]);
    if (widget.series.length !== 1 || values.some((value) => value === null || value < 0) || !values.some((value) => (value ?? 0) > 0)) {
      fail("Invalid donut proportions");
    }
  }
});

export const widgetToolOutputSchema = z.strictObject({
  summary: z.strictObject({
    totalRial: money,
    count: z.int().nonnegative(),
    comparisonTotalRial: money.optional(),
    deltaRial: money.optional(),
    safeDailyRial: money.optional(),
    reserveRial: z.int().nonnegative().optional(),
    quality: z.enum(["known", "provisional", "unavailable"]).optional(),
    message: z.string().max(240).optional(),
  }),
  widget: aiWidgetSchema.nullable(),
});

export type AiWidget = z.infer<typeof aiWidgetSchema>;
export type WidgetToolOutput = z.infer<typeof widgetToolOutputSchema>;

export function previewBalanceAfterPurchase(balance: number | null, purchaseRial: number) {
  if (balance === null || !Number.isSafeInteger(purchaseRial) || purchaseRial < 0) return null;
  const next = balance - purchaseRial;
  return Number.isSafeInteger(next) ? next : null;
}
export type MonaiUIMessage = UIMessage<unknown, Record<string, unknown>, {
  [FINANCIAL_WIDGET_TOOL]: { input: unknown; output: WidgetToolOutput };
} & Record<string, { input: unknown; output: unknown }>>;
