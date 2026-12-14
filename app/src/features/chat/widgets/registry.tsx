import { Component, useState, type ReactNode } from "react";
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { previewBalanceAfterPurchase, type AiWidget } from "@shared/contracts/ai-widget";
import { rialToToman, tomanToRial } from "@shared/money";
import { jalaliMonthName, parseJalaliDay } from "@shared/parsing/jalali";
import { normalizeDigits } from "@shared/parsing/sms";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatJalaliShort, toPersianDigits } from "@/lib/utils";

const violet = "var(--chat-chart-bar)";
const cyan = "var(--info)";
const muted = "var(--muted-foreground)";
const colors = [violet, cyan, "var(--income)", "var(--expense)", "var(--warning)", muted];
const numbers = new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 1 });
const compact = new Intl.NumberFormat("fa-IR", { notation: "compact", maximumFractionDigits: 2 });
const percent = new Intl.NumberFormat("fa-IR", { style: "percent", maximumFractionDigits: 1 });
const amount = (value: number | null) => value === null ? "داده در دسترس نیست" : `${numbers.format(rialToToman(value))} تومان`;
const tooltip = (value: unknown) => typeof value === "number" ? amount(value) : "داده در دسترس نیست";
const tooltipStyle = {
  backgroundColor: "var(--popover)",
  border: "1px solid var(--border)",
  borderRadius: 12,
  color: "var(--popover-foreground)",
  direction: "rtl",
  fontSize: 12,
} as const;

type SeriesWidget = Exclude<AiWidget, { type: "metric" }>;

function chartDate(label: string) {
  const date = parseJalaliDay(normalizeDigits(label).replaceAll("-", "/"));
  return date ? `${numbers.format(date.jd)} ${jalaliMonthName(date.jm)}` : toPersianDigits(label);
}

function chartRange(widget: AiWidget) {
  if (widget.type !== "line" && widget.type !== "forecast") return null;
  const first = widget.points[0]?.label;
  const last = widget.points.at(-1)?.label;
  if (!first || !last) return null;
  const start = parseJalaliDay(normalizeDigits(first).replaceAll("-", "/"));
  const end = parseJalaliDay(normalizeDigits(last).replaceAll("-", "/"));
  if (!start || !end) return null;
  const endYear = toPersianDigits(String(end.jy));
  if (first === last) return `${chartDate(last)} ${endYear}`;
  const from = start.jy === end.jy ? chartDate(first) : `${chartDate(first)} ${toPersianDigits(String(start.jy))}`;
  return `${from} تا ${chartDate(last)} ${endYear}`;
}

function WidgetTable({ widget }: { widget: SeriesWidget }) {
  return (
    <div className="max-w-full overflow-x-auto rounded-xl border border-border">
      <table className="w-full text-start text-xs">
        <caption className="sr-only">{widget.title}</caption>
        <thead className="bg-surface-muted text-muted-foreground">
          <tr>
            <th className="px-2.5 py-2 text-start font-semibold" scope="col">{widget.type === "table" ? "تراکنش" : "بازه"}</th>
            {widget.series.map(({ key, label }) => <th className="px-2.5 py-2 text-start font-semibold" key={key} scope="col">{label}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">{widget.points.map(({ label, values }) => (
          <tr key={label}>
            <th className="px-2.5 py-2 text-start font-medium" scope="row">{toPersianDigits(label)}</th>
            {values.map((value, index) => <td className="px-2.5 py-2 font-semibold tabular-nums" key={widget.series[index].key}>{amount(value)}</td>)}
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

function WidgetBars({ widget }: { widget: SeriesWidget }) {
  const comparison = widget.type === "comparison";
  const max = Math.max(1, ...widget.points.map(({ values }) => values[0] ?? 0));
  const previous = widget.points[0]?.values[0];
  const current = widget.points[1]?.values[0];
  const change = comparison && widget.points.length === 2 && previous && current !== null && current !== undefined ? (current - previous) / previous : 0;
  return <div className="grid gap-2.5">
    <ul aria-label={`${widget.title}، مبلغ به تومان`} className="space-y-2.5">
      {widget.points.map(({ label, values: [value] }, index) => <li className="grid gap-1" key={label}>
        <div className="flex items-center justify-between gap-2 text-[13px]">
          <span className="min-w-0 wrap-anywhere text-muted-foreground">{toPersianDigits(label)}</span>
          <strong className="shrink-0 tabular-nums">{numbers.format(rialToToman(value ?? 0))}</strong>
        </div>
        <div aria-hidden="true" className="h-2.5 overflow-hidden rounded-full bg-surface-muted">
          <div className="h-full rounded-full" style={{ backgroundColor: comparison && index === 0 ? cyan : violet, width: `${((value ?? 0) / max) * 100}%` }} />
        </div>
      </li>)}
    </ul>
    {change !== 0 && <p className="rounded-xl bg-surface-muted px-2.5 py-2 text-xs font-semibold text-primary">
      {percent.format(Math.abs(change))} {change < 0 ? "کاهش" : "افزایش"} نسبت به بازه قبل
    </p>}
  </div>;
}

function WidgetDonut({ widget }: { widget: SeriesWidget }) {
  const [selected, setSelected] = useState<string | null>(null);
  const rows = widget.points.map(({ label, values }, index) => ({
    label: toPersianDigits(label), value: values[0] ?? 0, color: colors[index % colors.length],
  }));
  const total = rows.reduce((sum, { value }) => sum + value, 0);
  const totalParts = compact.formatToParts(rialToToman(total));
  const totalValue = totalParts.filter(({ type }) => type !== "compact" && type !== "literal").map(({ value }) => value).join("");
  const totalScale = totalParts.find(({ type }) => type === "compact")?.value;
  const active = rows.find(({ label }) => label === selected);
  function toggle(label: string) {
    setSelected((current) => current === label ? null : label);
  }
  return <div className="grid grid-cols-[minmax(0,1fr)_clamp(96px,36%,136px)] items-center gap-2.5">
    <ul aria-label="مبلغ هر دسته به تومان" className="max-h-40 min-w-0 space-y-1 overflow-auto">
      {rows.map(({ label, value, color }) => <li key={label}>
        <button aria-pressed={label === selected} className="flex min-h-9 w-full items-baseline gap-1.5 rounded-md px-1 text-start text-[11px] hover:bg-surface-muted aria-pressed:bg-surface-muted" onClick={() => toggle(label)} type="button">
        <span aria-hidden="true" className="size-2 shrink-0 rounded-[3px] self-center" style={{ backgroundColor: color }} />
        <span className="min-w-0 flex-1 wrap-anywhere text-muted-foreground">{label}</span>
        <strong className="shrink-0 tabular-nums">{numbers.format(rialToToman(value))}</strong>
        </button>
      </li>)}
    </ul>
    <div aria-label={`جمع دسته‌ها ${amount(total)}`} className="relative aspect-square min-w-0" dir="ltr" role="img">
      <ResponsiveContainer height="100%" minWidth={0} width="100%">
        <PieChart>
          <Pie data={rows} dataKey="value" endAngle={-270} innerRadius="72%" isAnimationActive={false}
            nameKey="label" onClick={(_, index) => toggle(rows[index].label)} outerRadius="94%" startAngle={90} stroke="none">
            {rows.map(({ label, color }) => <Cell fill={color} fillOpacity={active && active.label !== label ? 0.45 : 1} key={label} />)}
          </Pie>
        </PieChart>
      </ResponsiveContainer>
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center" dir="rtl">
        <strong className="text-lg leading-5 tabular-nums">{totalValue}</strong>
        <span className="text-[10px] text-muted-foreground">{totalScale ? `${totalScale} تومان` : "تومان"}</span>
      </div>
    </div>
    {active && <p className="col-span-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 rounded-xl bg-surface-muted px-3 py-2 text-xs" role="status">
      <span className="min-w-0 wrap-anywhere">{active.label}</span>
      <strong className="tabular-nums"><bdi>{amount(active.value)}</bdi>{total > 0 && <> · {percent.format(active.value / total)}</>}</strong>
    </p>}
  </div>;
}

function WidgetChart({ widget }: { widget: SeriesWidget }) {
  if (widget.type === "donut") return <WidgetDonut widget={widget} />;
  if ((widget.type === "bar" || widget.type === "comparison") && widget.series.length === 1 &&
    widget.points.every(({ values: [value] }) => value !== null && value >= 0)) {
    return <WidgetBars widget={widget} />;
  }

  const forecast = widget.type === "forecast";
  const lineChart = forecast || widget.type === "line";
  const maxToman = Math.max(...widget.points.flatMap(({ values }) => values.map((value) => Math.abs(rialToToman(value ?? 0)))));
  const axisScale = maxToman >= 1_000_000 ? 1_000_000 : maxToman >= 1_000 ? 1_000 : 1;
  const axisUnit = axisScale === 1_000_000 ? "میلیون تومان" : axisScale === 1_000 ? "هزار تومان" : "مبلغ به تومان";
  const rows = widget.points.map(({ label, values }) => ({
    label: toPersianDigits(label),
    ...Object.fromEntries(widget.series.map(({ key }, index) => [key, values[index]])),
  }));
  const series = widget.series.map((item, index) => ({
    ...item,
    color: forecast ? [cyan, "var(--warning)", violet][index] : colors[index],
  }));
  const tick = { fill: muted, fontSize: 11 };
  const axes = <>
    <CartesianGrid stroke="var(--border)" vertical={false} />
    <XAxis axisLine={false} dataKey="label" interval="preserveStartEnd" minTickGap={20} tick={tick} tickFormatter={chartDate} tickLine={false} />
    <YAxis axisLine={false} orientation="right" tick={tick} tickCount={4} tickFormatter={(value: number) => numbers.format(rialToToman(value) / axisScale)} tickLine={false} width={46} />
    <Tooltip contentStyle={tooltipStyle} formatter={tooltip} labelFormatter={(label) => typeof label === "string" ? chartDate(label) : label} />
  </>;
  return <div className="grid gap-2">
    {series.length > 1 && <ul aria-label="راهنمای نمودار" className="flex flex-wrap gap-x-3 gap-y-1">
      {series.map(({ key, label, color }) => <li className="flex items-center gap-1.5 text-[11px] text-muted-foreground" key={key}>
        <span aria-hidden="true" className="size-2 rounded-[3px]" style={{ backgroundColor: color }} />{label}
      </li>)}
    </ul>}
    <div aria-label={`${widget.title}، مبلغ به تومان`} className="h-40 min-w-0 lg:h-44" dir="ltr" role="img">
      <ResponsiveContainer height="100%" minWidth={0} width="100%">
        {lineChart ? <LineChart data={rows} margin={{ top: 6, right: 4, bottom: 0, left: 12 }}>
          {axes}
          {series.map(({ key, label, color }, index) => <Line connectNulls={false} dataKey={key} isAnimationActive={false} key={key} name={label}
            dot={forecast ? false : { r: 2, fill: color }} stroke={color} strokeDasharray={forecast && index > 0 ? "5 4" : undefined}
            strokeLinecap="round" strokeWidth={2.5} />)}
        </LineChart> : <BarChart data={rows} margin={{ top: 6, right: 4, bottom: 0, left: 12 }}>
          {axes}
          {series.map(({ key, label, color }) => <Bar dataKey={key} fill={color} isAnimationActive={false} key={key} name={label} radius={3} />)}
        </BarChart>}
      </ResponsiveContainer>
    </div>
    <p className="text-[11px] text-muted-foreground">{axisUnit}</p>
  </div>;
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
  const range = chartRange(widget);
  const preview = widget.type === "forecast" && purchaseRial > 0 ? {
    ...widget,
    series: [...widget.series, { key: "after_purchase", label: "مانده پس از خرید فرضی" }],
    points: widget.points.map((point) => ({
      ...point, values: [...point.values, previewBalanceAfterPurchase(point.values[0], purchaseRial)],
    })),
  } : widget;
  return (
    <figure className="m-0 grid w-full min-w-0 max-w-[390px] gap-3 rounded-[18px] border border-border bg-surface p-[15px] leading-normal lg:p-[17px]" data-testid="financial-widget" dir="rtl">
      <figcaption className="grid gap-2 border-b border-border pb-3">
        <span className="wrap-anywhere text-[17px] font-bold lg:text-lg">{widget.title}</span>
        {range && <span className="text-xs text-muted-foreground">{range}</span>}
      </figcaption>
      {widget.type === "forecast" && <div className="grid gap-2.5">
        <dl className="grid grid-cols-2 gap-2.5">
          <div className="min-w-0 rounded-xl bg-surface-muted p-2.5">
            <dt className="text-[11px] text-muted-foreground">بودجه قابل مصرف</dt>
            <dd className="mt-1 wrap-anywhere text-sm font-bold text-income tabular-nums">{amount(widget.safeToSpendRial)}</dd>
          </div>
          <div className="min-w-0 rounded-xl bg-surface-muted p-2.5">
            <dt className="text-[11px] text-muted-foreground">سقف روزانه</dt>
            <dd className="mt-1 wrap-anywhere text-sm font-bold tabular-nums">{amount(widget.safeDailyRial)}</dd>
          </div>
        </dl>
        <p className="text-[11px] text-muted-foreground">{{ known: "داده کافی", provisional: "برآورد موقت", unavailable: "داده در دسترس نیست" }[widget.quality]}</p>
        {widget.quality !== "unavailable" && <label className="grid gap-1 text-xs font-semibold">
          مبلغ خرید فرضی امروز (تومان)
          <Input aria-invalid={Boolean(text && !purchaseRial && !/^0+(?:[.٫]0)?$/.test(text))} className="h-11 min-w-0 rounded-[10px] bg-surface-muted dark:bg-surface-muted"
            inputMode="decimal" maxLength={14} onChange={(event) => setPurchase(event.target.value)} type="text" value={purchase} />
        </label>}
      </div>}
      {preview.type === "metric" ? <p className="wrap-anywhere text-2xl font-bold tabular-nums">{amount(preview.value)}</p>
        : preview.type === "table" ? <WidgetTable widget={preview} /> : <>
          <WidgetErrorBoundary><WidgetChart widget={preview} /></WidgetErrorBoundary>
          <details className="group">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between rounded-lg text-xs font-semibold text-primary hover:bg-surface-muted focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
              جدول داده‌ها
              <span aria-hidden="true" className="text-base group-open:-rotate-90" dir="ltr">‹</span>
            </summary>
            <WidgetTable widget={preview} />
          </details>
        </>}
      {widget.warnings.length > 0 && <ul className="grid gap-1 rounded-xl bg-surface-muted p-2.5 text-xs leading-5 text-muted-foreground">
        {widget.warnings.map((warning, index) => <li key={index}>{toPersianDigits(warning)}</li>)}
      </ul>}
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-x-2 gap-y-0.5 border-t border-border pt-2 text-[11px] text-muted-foreground">
        <time dateTime={widget.asOf}>آخرین داده · {formatJalaliShort(widget.asOf, true)}</time>
        {onRefresh && <Button className="min-h-11 px-1 text-xs text-primary lg:min-h-9" onClick={onRefresh} size="sm" type="button" variant="ghost">به‌روزرسانی</Button>}
      </div>
    </figure>
  );
}
