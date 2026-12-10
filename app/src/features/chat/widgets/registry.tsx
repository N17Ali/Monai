import { Component, type ReactNode } from "react";
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { type AiWidget } from "@shared/contracts/ai-widget";
import { rialToToman } from "@shared/money";
import { formatJalaliDateTime } from "@shared/parsing/jalali";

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
  const chart = widget.type === "line" ? (
    <LineChart data={rows}>{grid}{x}{y}{hover}{widget.series.map(({ key, label }, index) => (
      <Line connectNulls={false} dataKey={key} isAnimationActive={false} key={key} name={label} stroke={colors[index]} strokeWidth={2} />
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
  return (
    <figure className="m-0 min-w-0 space-y-3 rounded-lg border border-border bg-background p-3" data-testid="financial-widget" dir="rtl">
      <figcaption className="font-semibold">{widget.title}</figcaption>
      {widget.type === "metric" ? <p className="text-xl font-semibold tabular-nums">{amount(widget.value)}</p> : widget.type === "table" ? (
        <WidgetTable widget={widget} />
      ) : <>
        <WidgetErrorBoundary><WidgetChart widget={widget} /></WidgetErrorBoundary>
        <details><summary className="cursor-pointer text-sm">جدول داده‌ها</summary><WidgetTable widget={widget} /></details>
      </>}
      {widget.warnings.map((warning) => <p className="text-xs text-muted-foreground" key={warning}>{persian(warning)}</p>)}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>تصویر وضعیت در {persian(formatJalaliDateTime(widget.asOf))}</span>
        {onRefresh && <button className="min-h-8 rounded px-2 underline" onClick={onRefresh} type="button">به‌روزرسانی</button>}
      </div>
    </figure>
  );
}
