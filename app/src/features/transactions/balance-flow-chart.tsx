import { useId, type ReactNode } from "react";
import { Area, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatCompactToman, formatExactToman } from "./balance-format";
import type { BalanceFlowPoint } from "./balance-flow";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";

function TooltipContent({ active, payload }: { active?: boolean; payload?: Array<{ payload: BalanceFlowPoint }> }) {
  if (!active || !payload?.[0]) return null;
  const point = payload[0].payload;
  return <div dir="rtl" className="rounded-lg border border-border bg-surface p-3 text-sm shadow-lg"><strong>{point.date}</strong><p className="mt-1">تغییر روزانه: {formatCompactToman(point.netRial)}</p><p>مانده کل: {formatExactToman(point.cumulativeRial)}</p></div>;
}

export function BalanceFlowChart({ points, action }: { points: BalanceFlowPoint[]; action?: ReactNode }) {
  const isMobile = useIsMobile();
  const gradient = useId();
  if (points.length < 2) return null;
  const first = points[0];
  const last = points[points.length - 1];
  const values = points.map((point) => point.cumulativeRial);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const padding = (max - min || Math.max(Math.abs(min) * 0.1, 1)) * 0.25;
  const crossesZero = points.some((point) => point.cumulativeRial === 0) || points.slice(1).some((point, index) => point.cumulativeRial * points[index].cumulativeRial < 0);
  return <section className="balance-flow-chart rounded-[20px] border border-border bg-surface p-[18px]">
    <div className={cn("relative flex items-center justify-between gap-2", action && "pe-[72px] lg:pe-0")}>
      <h2 className="font-bold">روند مانده حساب‌ها</h2>
      <span className={cn("text-[11px] text-muted-foreground", action && "hidden lg:inline")}>{first.label} تا {last.label}</span>
      {action && <div className="absolute end-0 lg:hidden">{action}</div>}
    </div>
    <div aria-label={`روند مانده حساب‌ها از ${first.date} تا ${last.date}، مانده کل ${formatExactToman(last.cumulativeRial)}`} className="mt-2.5 h-[148px]" dir="ltr" role="img">
      <ResponsiveContainer height="100%" width="100%">
        <ComposedChart data={points} margin={{ top: 8, right: 20, left: 20, bottom: 0 }}>
          <defs><linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="var(--primary)" stopOpacity={0.2} />
            <stop offset="100%" stopColor="var(--primary)" stopOpacity={0.14} />
          </linearGradient></defs>
          <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
          <XAxis axisLine={false} dataKey="label" interval="preserveStartEnd" tick={{ fill: "var(--muted-foreground)", fontFamily: "Vazirmatn, sans-serif", fontSize: isMobile ? 10 : 11 }} tickLine={false} />
          <YAxis domain={[min - padding, max + padding]} hide />
          <Tooltip content={<TooltipContent />} />
          <Area dataKey="cumulativeRial" fill={`url(#${gradient})`} isAnimationActive={false} stroke="none" type="linear" />
          <Line activeDot={{ r: 5 }} dataKey="cumulativeRial" dot={false} isAnimationActive={false} stroke="var(--primary)" strokeWidth={2.5} type="linear" />
          {crossesZero && <ReferenceLine y={0} stroke="var(--muted-foreground)" strokeDasharray="4 4" />}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
    <table className="sr-only" aria-label="مقادیر روزانه مانده حساب‌ها">
      <caption>مقادیر روزانه مانده حساب‌ها</caption>
      <thead><tr><th>روز</th><th>تغییر روز</th><th>مانده کل</th></tr></thead>
      <tbody>{points.map((point) => <tr key={point.date}><td>{point.date}</td><td>{formatCompactToman(point.netRial)}</td><td>{formatExactToman(point.cumulativeRial)}</td></tr>)}</tbody>
    </table>
  </section>;
}
