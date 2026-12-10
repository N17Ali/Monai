import { Component, useState, type ReactNode } from "react";
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { previewBalanceAfterPurchase, type AiWidget } from "@shared/contracts/ai-widget";
import { rialToToman, tomanToRial } from "@shared/money";
import { formatJalaliDateTime } from "@shared/parsing/jalali";
import { normalizeDigits } from "@shared/parsing/sms";

const colors = ["var(--color-primary)", "var(--color-income)", "var(--color-expense)", "var(--color-muted-foreground)"];
const numbers = new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 1 });
const persian = (text: string) => text.replace(/\d/g, (digit) => "۰۱۲۳۴۵۶۷۸۹"[Number(digit)]);
const amount = (value: number | null) => value === null ? "داده در دسترس نیست" : `${numbers.format(rialToToman(value))} تومان`;
const tooltip = (value: unknown) => typeof value === "number" ? amount(value) : "داده در دسترس نیست";

type SeriesWidget = Exclude<AiWidget, { type: "metric" }>;

function WidgetTable({ widget }: { widget: SeriesWidget }) {
  return (
    <div className="max-w-full overflow-x-auto">
      <table className="w-full text-start text-sm">
        <caption className="sr-only">{widget.title}</caption>
        <thead><tr className="border-b border-border"><th className="p-2 text-start" scope="col">بازه یا تراکنش</th>{widget.series.map(({ key, label }) => <th className="p-2 text-start" key={key} scope="col">{label}</th>)}</tr></thead>
        <tbody>{widget.points.map(({ label, values }) => (
          <tr className="border-b border-border/50" key={label}>
            <th className="p-2 text-start font-normal" scope="row">{persian(label)}</th>
            {values.map((value, index) => <td className="p-2 tabular-nums" key={widget.series[index].key}>{amount(value)}</td>)}
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

function WidgetChart({ widget }: { widget: SeriesWidget }) {
  const rows = widget.points.map((point) => ({
    label: persian(point.label),
    ...Object.fromEntries(widget.series.map(({ key }, index) => [key, point.values[index]])),
  }));
  const x = <XAxis dataKey="label" minTickGap={20} tick={{ fontSize: 11 }} />;
  const y = <YAxis tick={{ fontSize: 11 }} tickFormatter={(value: number) => numbers.format(rialToToman(value))} width={62} />;
  const grid = <CartesianGrid opacity={0.2} vertical={false} />;
  const hover = <Tooltip formatter={tooltip} />;
  const chart = widget.type === "line" || widget.type === "forecast" ? (
    <LineChart data={rows}>{grid}{x}{y}{hover}{widget.series.map(({ key, label }, index) => (
      <Line connectNulls={false} dataKey={key} isAnimationActive={false} key={key} name={label} stroke={colors[index]} strokeDasharray={widget.type === "forecast" && index ? "4 4" : undefined} strokeWidth={2} />
    ))}</LineChart>
  ) : widget.type === "donut" ? (
    <PieChart>{hover}<Pie data={rows} dataKey={widget.series[0].key} innerRadius="45%" isAnimationActive={false} nameKey="label" outerRadius="80%">
      {rows.map(({ label }, index) => <Cell fill={colors[index % colors.length]} key={label} />)}
    </Pie></PieChart>
  ) : (
    <BarChart data={rows}>{grid}{x}{y}{hover}{widget.series.map(({ key, label }, index) => (
      <Bar dataKey={key} fill={colors[index]} isAnimationActive={false} key={key} name={label} />
    ))}</BarChart>
  );
  return <div aria-label={`${widget.title}، مبلغ به تومان`} className="h-56 w-full min-w-0" dir="ltr" role="img"><ResponsiveContainer height="100%" minWidth={0} width="100%">{chart}</ResponsiveContainer></div>;
}

class WidgetErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    return this.state.failed ? <p role="status">نمایش نمودار ممکن نبود. جدول داده‌ها در دسترس است.</p> : this.props.children;
  }
}

export function FinancialWidget({ widget, onRefresh }: { widget: AiWidget; onRefresh?: () => void }) {
  const [purchase, setPurchase] = useState("");
  const text = normalizeDigits(purchase).trim();
  const purchaseRial = /^(?:\d{1,12})(?:[.٫]\d)?$/.test(text) ? tomanToRial(Number(text.replace("٫", "."))) : 0;
  const preview = widget.type === "forecast" && purchaseRial > 0 ? {
    ...widget,
    series: [...widget.series, { key: "after_purchase", label: "مانده پس از خرید فرضی" }],
    points: widget.points.map((point) => ({
      ...point, values: [...point.values, previewBalanceAfterPurchase(point.values[0], purchaseRial)],
    })),
  } : widget;
  return (
    <figure className="m-0 min-w-0 space-y-3 rounded-lg border border-border bg-background p-3" data-testid="financial-widget" dir="rtl">
      <figcaption className="font-semibold">{widget.title}</figcaption>
      {preview.type === "metric" ? <p className="text-xl font-semibold tabular-nums">{amount(preview.value)}</p> : preview.type === "table" ? (
        <WidgetTable widget={preview} />
      ) : <>
        {widget.type === "forecast" && <div className="space-y-2">
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <dt>قابل‌مصرف در این افق</dt><dd>{amount(widget.safeToSpendRial)}</dd>
            <dt>سقف روزانه</dt><dd>{amount(widget.safeDailyRial)}</dd>
            <dt>کیفیت داده</dt><dd>{{ known: "دادهٔ کافی", provisional: "موقت", unavailable: "در دسترس نیست" }[widget.quality]}</dd>
          </dl>
          {widget.quality !== "unavailable" && <label className="flex flex-wrap items-center gap-2 text-sm">
            مبلغ خرید فرضی امروز (تومان)
            <input aria-invalid={Boolean(text && !purchaseRial && !/^0+(?:[.٫]0)?$/.test(text))} className="min-w-0 max-w-full rounded border border-border bg-background px-2 py-1" inputMode="decimal" maxLength={14} onChange={(event) => setPurchase(event.target.value)} type="text" value={purchase} />
          </label>}
        </div>}
        <WidgetErrorBoundary><WidgetChart widget={preview} /></WidgetErrorBoundary>
        <details><summary className="cursor-pointer text-sm">جدول داده‌ها</summary><WidgetTable widget={preview} /></details>
      </>}
      {widget.warnings.map((warning) => <p className="text-xs text-muted-foreground" key={warning}>{persian(warning)}</p>)}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>تصویر وضعیت در {persian(formatJalaliDateTime(widget.asOf))}</span>
        {onRefresh && <button className="min-h-8 rounded px-2 underline" onClick={onRefresh} type="button">به‌روزرسانی</button>}
      </div>
    </figure>
  );
}
