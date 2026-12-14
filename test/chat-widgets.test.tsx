import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { UIMessage } from "ai";
import { afterEach, describe, expect, it } from "vitest";
import { ChatMessageParts, visibleAssistantParts } from "@/features/chat/widgets/message-parts";
import { aiWidgetSchema, FINANCIAL_WIDGET_PART } from "@shared/contracts/ai-widget";

const base = {
  version: 1, unit: "IRR", asOf: "2026-04-04T12:00:00.000Z", title: "هزینه‌های ثبت‌شده",
  source: { queryId: "189328f7-788d-4c0a-9c20-d82681967bde", verifiedOnly: true }, warnings: [],
};
const series = [{ key: "amount", label: "مبلغ" }];
const metric = { ...base, type: "metric", value: 12_345 };
const chart = { ...base, type: "line", series, points: [{ label: "1405/01/15", values: [null] }] };
const outputPart = (widget: unknown) => ({
  type: FINANCIAL_WIDGET_PART, state: "output-available", summary: {},
  output: { widget, summary: { totalRial: 12_345, count: 1 } },
});
const assistant = (...parts: unknown[]) => ({ id: "assistant-1", role: "assistant", parts } as UIMessage);

afterEach(cleanup);

describe("bounded financial widgets", () => {
  it("rejects unsupported, unsafe, oversized and inconsistent data", () => {
    expect(aiWidgetSchema.safeParse(chart).success).toBe(true);
    for (const widget of [
      { ...metric, version: 2 }, { ...metric, value: Infinity }, { ...metric, value: NaN },
      { ...metric, value: Number.MAX_SAFE_INTEGER + 1 }, { ...metric, externalUrl: "https://example.test/" },
      { ...chart, series: [...series, ...series] }, { ...chart, series: [{ key: "label", label: "نام" }] },
      { ...chart, points: [...chart.points, ...chart.points] }, { ...chart, points: [{ label: "A", values: [1, 2] }] },
      { ...chart, points: Array.from({ length: 60 }, (_, index) => ({ label: `${"界".repeat(74)}${index}`, values: [null] })), warnings: Array.from({ length: 8 }, () => "界".repeat(200)) },
      { ...chart, type: "donut", points: [{ label: "A", values: [-1] }] },
      { ...chart, type: "donut", points: [{ label: "A", values: [0] }] },
      { ...chart, type: "forecast", quality: "known", safeDailyRial: 10, safeToSpendRial: 50, reserveRial: 20 },
    ]) expect(aiWidgetSchema.safeParse(widget).success).toBe(false);
  });

  it("renders text and widgets in order, caps widgets and preserves older text-only messages", () => {
    const parts = visibleAssistantParts(assistant(
      { type: "text", text: "توضیح اول" },
      ...Array.from({ length: 5 }, () => outputPart(metric)),
      { type: "text", text: "توضیح آخر" },
    ));
    expect(parts.map((part) => part.kind)).toEqual(["text", "widget", "widget", "widget", "widget", "text"]);
    expect(visibleAssistantParts(assistant({ type: "text", text: "پیام قدیمی" }))).toHaveLength(1);
    render(<ChatMessageParts parts={parts} />);
    expect(screen.getAllByText("۱٬۲۳۴٫۵ تومان")).toHaveLength(4);
  });

  it("shows a widget-only message, pending status and safe fallback", () => {
    const pending = { type: FINANCIAL_WIDGET_PART, state: "input-streaming" };
    const failure = { type: FINANCIAL_WIDGET_PART, state: "output-error" };
    expect(visibleAssistantParts(assistant(pending))).toEqual([]);
    expect(visibleAssistantParts(assistant(failure, pending), true).map((part) => part.kind)).toEqual(["pending"]);
    expect(visibleAssistantParts(assistant(failure, failure)).map((part) => part.kind)).toEqual(["fallback"]);
    const recovered = assistant(failure, pending, outputPart({ ...metric, version: 0 }), outputPart(metric));
    expect(visibleAssistantParts(recovered).map((part) => part.kind)).toEqual(["widget"]);
    const parts = visibleAssistantParts(recovered, true);
    render(<ChatMessageParts parts={parts} />);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.getByTestId("financial-widget")).toHaveAttribute("dir", "rtl");
  });
});
