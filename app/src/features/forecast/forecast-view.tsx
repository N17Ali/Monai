import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type FormEvent } from "react";
import { CartesianGrid, Line, LineChart, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { AccountBalance } from "@shared/contracts/accounts";
import { rialToToman, tomanToRial } from "@shared/money";
import {
  forecastPreferencesSchema,
  projectSpendingScenario,
  scheduledCashflowSchema,
  type ForecastPreferences,
  type ForecastResult,
  type ScheduledCashflow,
  type ScheduledOccurrence,
} from "@shared/contracts/forecast";
import { accountsQuery } from "@/features/accounts/api";
import { jalaliMonthName, jalaliToIso, nowJalaliTehran, parseJalaliDay } from "@shared/parsing/jalali";
import { FlowActions, FlowButton, FlowDrawer } from "@/components/ui/flow-screen";
import { Button } from "@/components/ui/button";
import { WaitingIndicator } from "@/components/ui/waiting-indicator";
import { JalaliDatePicker } from "@/features/transactions/date-time-picker";
import { formatToman, toPersianDigits } from "@/lib/utils";
import { api } from "@/shared/api/client";

const forecastKey = ["accounts", "forecast"] as const;
const preferencesKey = ["forecast-preferences"] as const;
const schedulesKey = ["forecast-schedules"] as const;
const fieldClass = "min-h-11 w-full min-w-0 rounded-xl border border-border bg-surface px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm";
const selectFieldClass = `h-[50px] ${fieldClass}`;
const text = (form: FormData, name: string) => String(form.get(name) ?? "").trim();
const asciiDigits = (value: string) => value.replace(/[۰-۹٠-٩]/gu, (digit) => String(digit.charCodeAt(0) % 16));
const amount = (value: number | null) => value === null ? "نامشخص" : formatToman(value);
const budget = (value: number | null) => amount(value === null ? null : tomanToRial(Math.floor(rialToToman(value))));
const tomanInput = (rial: number) => new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 1 }).format(rialToToman(rial));

function groupTomanInput(value: string) {
  const [whole, fraction] = asciiDigits(value).replace(/[,٬]/g, "").replace("٫", ".").split(".");
  const grouped = whole.replace(/[^0-9]/g, "").replace(/\B(?=(\d{3})+(?!\d))/g, "٬");
  return toPersianDigits(fraction === undefined ? grouped : `${grouped || "0"}٫${fraction.replace(/[^0-9]/g, "").slice(0, 1)}`);
}

function parseToman(value: string) {
  const normalized = asciiDigits(value.trim()).replace(/[,٬]/g, "").replace("٫", ".");
  if (!/^\d+(?:\.\d)?$/.test(normalized)) return NaN;
  const rial = tomanToRial(Number(normalized));
  return Number.isSafeInteger(rial) && rial <= 1_000_000_000_000 ? rial : NaN;
}

type ForecastSection = "overview" | "setup" | "schedules";
const sectionLabels = { overview: "برآورد", setup: "تنظیم پیش‌بینی", schedules: "برنامه‌های مالی" } as const;
const jqDate = new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
  dateStyle: "medium", timeZone: "Asia/Tehran",
});

function forecastDate(value: string) {
  const date = parseJalaliDay(value.replaceAll("-", "/"));
  return date ? `${date.jd.toLocaleString("fa-IR")} ${jalaliMonthName(date.jm)} ${date.jy.toLocaleString("fa-IR", { useGrouping: false })}` : value;
}

function isInForecastWindow(value: string) {
  const date = parseJalaliDay(value);
  if (!date) return false;
  const today = nowJalaliTehran();
  const elapsed = Date.parse(jalaliToIso(date.jy, date.jm, date.jd)) - Date.parse(jalaliToIso(today.jy, today.jm, today.jd));
  return elapsed >= 0 && elapsed < 90 * 86_400_000;
}

export function ForecastView() {
  const [expanded, setExpanded] = useState(false);
  const [section, setSection] = useState<ForecastSection>("overview");
  const body = useRef<HTMLDivElement>(null);
  const forecast = useQuery({ queryKey: forecastKey, queryFn: () => api<ForecastResult>("/api/forecast"), retry: false });
  const preferences = useQuery({
    queryKey: preferencesKey,
    queryFn: () => api<{ preferences: ForecastPreferences | null }>("/api/forecast/preferences"),
    enabled: expanded && section === "setup",
  });
  const schedules = useQuery({
    queryKey: schedulesKey,
    queryFn: () => api<{ schedules: ScheduledCashflow[] }>("/api/scheduled-cashflows"),
    enabled: expanded && section === "schedules",
  });
  const accounts = useQuery({ ...accountsQuery, enabled: expanded && section !== "overview" });
  const result = forecast.data;
  function show(next: ForecastSection) {
    setSection(next);
    body.current?.scrollTo({ top: 0 });
  }
  function open(next: ForecastSection) {
    show(next);
    setExpanded(true);
  }
  if (!result) return forecast.isPending ? <WaitingIndicator label="در حال دریافت پیش‌بینی" /> : (
    <div role="alert" className="flow-card space-y-3">
      <p>پیش‌بینی بارگیری نشد.</p>
      <Button onClick={() => void forecast.refetch()} variant="outline">تلاش دوباره</Button>
    </div>
  );
  const current = preferences.data?.preferences;
  const active = accounts.data?.accounts?.filter((account) => account.status === "active") ?? [];
  const due = result.days.filter((day) => day.scheduledOutRial > 0);
  const setupNeeded = result.coverage.selectedAccountCount === 0;
  return <>
    <section className="grid min-w-0 gap-3 rounded-[20px] border border-border bg-surface p-[15px] lg:p-5" aria-label="پیش‌بینی جریان نقدی">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-bold">پیش‌بینی جریان نقدی</h2>
        {result.horizonEnd && <p className="rounded-lg bg-surface-muted px-2 py-1 text-xs text-muted-foreground">تا {forecastDate(result.horizonEnd)}</p>}
      </header>
      {setupNeeded ? <p className="rounded-xl bg-primary-soft p-3 text-sm">برای برآورد بودجه، حساب‌های مبنا، پایان بازه و مبلغ ذخیره را مشخص کن.</p> : <dl className="grid gap-2 rounded-xl bg-primary-soft p-3 min-[360px]:grid-cols-2">
        <div><dt className="text-xs text-muted-foreground">بودجه قابل مصرف</dt><dd className="mt-1 text-lg font-bold"><bdi>{budget(result.safeToSpendRial)}</bdi></dd></div>
        <div><dt className="text-xs text-muted-foreground">بودجه روزانه</dt><dd className="mt-1 text-lg font-bold"><bdi>{budget(result.safeDailyRial)}</bdi></dd></div>
      </dl>}
      <Button aria-haspopup="dialog" type="button" variant="secondary" className="h-11 rounded-xl text-primary sm:justify-self-start" onClick={() => open(setupNeeded ? "setup" : "overview")}>{setupNeeded ? "شروع تنظیم پیش‌بینی" : "جزئیات پیش‌بینی"}</Button>
    </section>
    <FlowDrawer open={expanded} onBack={() => setExpanded(false)} title="پیش‌بینی جریان نقدی">
      <nav aria-label="بخش‌های پیش‌بینی" className="grid shrink-0 grid-cols-3 gap-1 border-b border-border px-4 pb-2">
        {(Object.keys(sectionLabels) as ForecastSection[]).map((item) => <Button key={item} aria-current={item === section ? "true" : undefined}
          className="h-11 px-1 text-xs sm:text-sm" onClick={() => show(item)} type="button" variant={section === item ? "secondary" : "ghost"}>{sectionLabels[item]}</Button>)}
      </nav>
      <div className="flow-body" ref={body}>
        {section === "setup" && (preferences.isError || accounts.isError
          ? <div className="flow-card space-y-2" role="alert">
            <p>تنظیمات یا حساب‌ها بارگیری نشد.</p>
            <Button onClick={() => void Promise.all([preferences.refetch(), accounts.refetch()])} variant="outline">تلاش دوباره</Button>
          </div>
          : preferences.isSuccess && accounts.isSuccess
            ? <ForecastSettings current={current ?? null} accounts={active} onSave={() => show("overview")} />
            : <WaitingIndicator label="در حال دریافت تنظیمات" />)}
        {section === "schedules" && (schedules.isError || accounts.isError
          ? <div className="flow-card space-y-2" role="alert">
            <p>برنامه‌ها یا حساب‌ها بارگیری نشد.</p>
            <Button onClick={() => void Promise.all([schedules.refetch(), accounts.refetch()])} variant="outline">تلاش دوباره</Button>
          </div>
          : schedules.isSuccess && accounts.isSuccess
            ? <ScheduleSettings schedules={schedules.data.schedules} accounts={active} />
            : <WaitingIndicator label="در حال دریافت برنامه‌ها" />)}
        {section === "overview" && <>
          <section className="flow-card !bg-primary-soft">
            <h2 className="font-semibold text-primary">بودجه قابل مصرف</h2>
            <p className="mt-1 text-[28px] font-bold"><bdi>{budget(result.safeToSpendRial)}</bdi></p>
            {result.horizonEnd && <p className="flow-hint">از امروز تا {forecastDate(result.horizonEnd)} · {result.spendingDayCount.toLocaleString("fa-IR")} روز برای خرج</p>}
            <p className="mt-3 font-semibold">بودجه روزانه <bdi className="ms-2">{budget(result.safeDailyRial)}</bdi></p>
            <p className="flow-hint mt-1">برآورد مبلغی که هر روز می‌توانی خرج کنی و مبلغ ذخیره را نگه داری.</p>
            {result.dataQuality === "provisional" && <p className="mt-2 text-xs font-semibold text-warning">برآورد موقت · اطلاعات حساب‌ها نیازمند بررسی است.</p>}
            {result.dataQuality === "unavailable" && result.warnings[0] && <p className="mt-2 text-xs font-semibold text-expense">{result.warnings[0]}</p>}
          </section>
          <div className="grid gap-3 sm:grid-cols-2">
          <section className="flow-card space-y-2">
            <h2 className="font-bold">بودجه چطور حساب می‌شود؟</h2>
            <p className="flow-hint">مانده حساب‌های انتخاب‌شده نقطه شروع است. مانای سررسیدها را به ترتیب تاریخ حساب می‌کند و مبلغی را که می‌خواهی ذخیره بماند کنار می‌گذارد.</p>
            <dl className="space-y-2">
              <div className="flow-row"><dt>مانده شروع</dt><dd>{amount(result.startingBalanceRial)}</dd></div>
              <div className="flow-row"><dt>دریافت قطعی</dt><dd>{amount(result.scheduledInRial)}</dd></div>
              <div className="flow-row"><dt>پرداخت برنامه‌ریزی‌شده</dt><dd>{amount(result.scheduledOutRial)}</dd></div>
              <div className="flow-row"><dt>مبلغ ذخیره</dt><dd>{amount(result.reserveRial)}</dd></div>
            </dl>
          </section>
          <section className="flow-card space-y-2">
            <h2 className="font-bold">پرداخت‌های پیش رو</h2>
            {due.length ? <dl className="max-h-44 space-y-2 overflow-auto">
              {due.map((day) => <div className="flow-row" key={day.day}><dt className="text-muted-foreground">{forecastDate(day.day)}</dt><dd className="font-semibold">{amount(day.scheduledOutRial)}</dd></div>)}
            </dl> : <p className="flow-hint">پرداختی در این بازه ثبت نشده است.</p>}
            <Button className="min-h-11 whitespace-normal" onClick={() => show("schedules")} type="button" variant="secondary">مدیریت پرداخت‌ها و دریافت‌ها</Button>
          </section>
          </div>
          <section className="flow-card space-y-2">
            <h2 className="font-bold">روند مانده و جزئیات محاسبه</h2>
            {(result.dataQuality === "unavailable" ? result.warnings.slice(1) : result.warnings).map((warning) => <p key={warning} className="flow-hint">{warning}</p>)}
            {result.horizonEnd !== null && <details className="text-sm">
              <summary className="min-h-11 cursor-pointer content-center font-semibold text-primary">نمودار، آزمایش خرج و جدول‌ها</summary>
              <div className="mt-3 space-y-3">
                <p>کمترین مانده پیش‌بینی‌شده <bdi className="font-semibold">{amount(result.minProjectedBalanceRial)}</bdi></p>
                {result.firstReserveBreachDay && <p>اولین افت زیر ذخیره: {forecastDate(result.firstReserveBreachDay)}</p>}
                {result.firstNegativeDay && <p>اولین کسری نقدینگی: {forecastDate(result.firstNegativeDay)}</p>}
                {result.coverage.oldestBalanceAt && <p className="flow-hint">تاریخ قدیمی‌ترین مانده مبنا: {jqDate.format(new Date(result.coverage.oldestBalanceAt))}</p>}
                <ForecastChart result={result} />
                <details>
                  <summary>فرض‌های محاسبه</summary>
                  <ul className="list-inside list-disc">{result.assumptions.map((item) => <li key={item}>{item}</li>)}</ul>
                </details>
              </div>
            </details>}
          </section>
        </>}
      </div>
      {section === "overview" && <FlowActions><FlowButton onClick={() => show("setup")} type="button">تغییر حساب‌ها، بازه و ذخیره</FlowButton></FlowActions>}
    </FlowDrawer>
  </>;
}

function ForecastChart({ result }: { result: ForecastResult }) {
  const [dailySpend, setDailySpend] = useState("");
  const spendingRial = parseToman(dailySpend);
  const preview = Number.isFinite(spendingRial);
  const baseline = result.historicalDailySpending;
  const points = result.days.map((item, index) => {
    const elapsed = Math.min(index + 1, result.spendingDayCount);
    const project = (daily: number | undefined) => daily === undefined ? null
      : projectSpendingScenario(item.projectedBalanceRial, daily, elapsed, result.spendingTodayRial);
    return {
      ...item,
      scenario: project(preview ? spendingRial : undefined),
      low: project(baseline?.lowRial),
      base: project(baseline?.baseRial),
      high: project(baseline?.highRial),
    };
  });
  const startingDay = points[0]?.day;
  const chartPoints = [
    ...result.actualDays.map(({ date, totalRial }) => ({ day: date, actual: totalRial })),
    ...(startingDay && result.startingBalanceRial !== null ? [{
      day: `${startingDay} اکنون`,
      actual: result.startingBalanceRial,
      projectedBalanceRial: result.startingBalanceRial,
      low: result.startingBalanceRial,
      base: result.startingBalanceRial,
      high: result.startingBalanceRial,
      scenario: result.startingBalanceRial,
    }] : []),
    ...points,
  ];
  return <>
    {(result.startingBalanceRial !== null || result.actualDays.some((day) => day.totalRial !== null)) && (
      <>
        <label className="grid gap-1.5 text-sm font-medium">اگر روزانه این مبلغ را خرج کنم (تومان)
          <input className={fieldClass} inputMode="decimal" placeholder="مثلا ۲۰۰٬۰۰۰" value={dailySpend} aria-invalid={!!dailySpend && !preview} onChange={(event) => setDailySpend(event.target.value)} />
        </label>
        <p className="flow-hint">{dailySpend && !preview ? "مبلغ را به تومان وارد کن." : "خط آزمایشی در نمودار نشان می‌دهد مانده چطور تغییر می‌کند. این مبلغ ذخیره نمی‌شود."}</p>
        {baseline && <p className="text-sm text-muted-foreground">
          مخارج روزانه در {baseline.sampleDays.toLocaleString("fa-IR")} روز تطبیق‌یافته:
          {" "}{amount(baseline.lowRial)} کم، {amount(baseline.baseRial)} پایه، {amount(baseline.highRial)} زیاد
        </p>}
        <div className="h-52 min-w-0" aria-hidden="true" dir="ltr">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartPoints}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="day" tickFormatter={(value: string) => toPersianDigits(value.slice(5))} minTickGap={20} />
              <YAxis width={72} tickFormatter={(value: number) => new Intl.NumberFormat("fa-IR", { notation: "compact" }).format(rialToToman(value))} />
              <Tooltip formatter={(value) => amount(typeof value === "number" ? value : null)} />
              <ReferenceLine y={result.reserveRial} stroke="var(--color-muted-foreground)" label="ذخیره" />
              <Line dataKey="actual" name="مانده واقعی" stroke="var(--color-primary)" dot={false} isAnimationActive={false} />
              <Line dataKey="projectedBalanceRial" name="مانده پیش‌بینی‌شده" stroke="var(--color-primary)" strokeDasharray="5 4" dot={false} isAnimationActive={false} />
              {points.filter((point) => point.scheduledOutRial > 0 && point.projectedBalanceRial !== null).map((point) => (
                <ReferenceDot key={point.day} x={point.day} y={point.projectedBalanceRial ?? undefined} r={4}
                  fill="var(--color-expense)" stroke="var(--color-surface)" />
              ))}
              {baseline && <>
                <Line dataKey="low" name="خرج کم" stroke="var(--color-muted-foreground)" strokeDasharray="3 5" dot={false} isAnimationActive={false} />
                <Line dataKey="base" name="خرج پایه" stroke="var(--color-foreground)" strokeDasharray="3 5" dot={false} isAnimationActive={false} />
                <Line dataKey="high" name="خرج زیاد" stroke="var(--color-expense)" strokeDasharray="3 5" dot={false} isAnimationActive={false} />
              </>}
              {preview && <Line dataKey="scenario" name="با خرج روزانه" stroke="var(--color-expense)" dot={false} isAnimationActive={false} />}
            </LineChart>
          </ResponsiveContainer>
        </div>
        <p className="text-xs text-muted-foreground">خط پیوسته مانده واقعی، خط‌چین مسیر پیش‌بینی و نقطه روز پرداخت برنامه‌ریزی‌شده را نشان می‌دهد.</p>
      </>
    )}
    <details className="text-sm">
      <summary>جدول روزانه پیش‌بینی</summary>
      <div className="overflow-x-auto">
        <table aria-label="جدول روزانه پیش‌بینی" className="w-full text-start">
          <thead><tr>
            <th>روز</th><th>دریافتی</th><th>پرداختی</th><th>مانده</th>
            {baseline && <><th>خرج کم</th><th>خرج پایه</th><th>خرج زیاد</th></>}
            {preview && <th>با خرج روزانه</th>}
          </tr></thead>
          <tbody>{points.map((item) => <tr key={item.day}>
            <th scope="row">{forecastDate(item.day)}</th>
            <td>{amount(item.scheduledInRial)}</td><td>{amount(item.scheduledOutRial)}</td><td>{amount(item.projectedBalanceRial)}</td>
            {baseline && <><td>{amount(item.low)}</td><td>{amount(item.base)}</td><td>{amount(item.high)}</td></>}
            {preview && <td>{amount(item.scenario)}</td>}
          </tr>)}</tbody>
        </table>
      </div>
    </details>
    {result.actualDays.length > 0 && <details className="text-sm">
      <summary>جدول مانده‌های واقعی</summary>
      <table aria-label="جدول مانده‌های واقعی" className="w-full text-start">
        <thead><tr><th>روز</th><th>مانده پایان روز</th></tr></thead>
        <tbody>{result.actualDays.map(({ date, totalRial }) => <tr key={date}>
          <th scope="row">{forecastDate(date)}</th><td>{amount(totalRial)}</td>
        </tr>)}</tbody>
      </table>
    </details>}
  </>;
}

function ForecastSettings({ current, accounts, onSave }: {
  current: ForecastPreferences | null;
  accounts: AccountBalance[];
  onSave: () => void;
}) {
  const cache = useQueryClient();
  const initialPayday = current?.payday.type === "payday" ? current.payday : undefined;
  const initialCustom = current?.payday.type === "custom" ? current.payday.until : undefined;
  const oneTimePayday = initialPayday?.recurrence.type === "once";
  const initialMode = initialCustom ? "custom" : initialPayday ? "payday" : String(current?.payday.type === "horizon" ? current.payday.days : 7);
  const [mode, setMode] = useState(initialMode);
  const [customDate, setCustomDate] = useState(initialCustom ?? "");
  const [paydayDate, setPaydayDate] = useState(initialPayday?.nextDueDay ?? "");
  const [repeatPayday, setRepeatPayday] = useState(!!initialPayday && !oneTimePayday);
  const [reserve, setReserve] = useState(() => tomanInput(current?.reserveRial ?? 0));
  const mutation = useMutation({
    mutationFn: async (form: FormData) => {
      const monthlyPayday = mode === "payday" && repeatPayday;
      const salaryDay = parseJalaliDay(paydayDate)?.jd;
      const payday = mode === "7" || mode === "30"
        ? { type: "horizon", days: Number(mode) }
        : mode === "custom" ? { type: "custom", until: customDate }
          : { type: "payday", nextDueDay: paydayDate, override: null, recurrence: monthlyPayday ? { type: "monthly", day: salaryDay } : { type: "once" } };
      const accountIds = form.getAll("account");
      const reserveRial = parseToman(text(form, "reserve"));
      if (!accountIds.length) throw new Error("دست‌کم یک حساب مبنا انتخاب کن.");
      if (!Number.isFinite(reserveRial)) throw new Error("مبلغ ذخیره را به تومان وارد کن. برای بدون ذخیره، صفر وارد کن.");
      if (mode === "custom" && !isInForecastWindow(customDate)) throw new Error("تاریخ پایان را از میان ۹۰ روز پیش رو انتخاب کن.");
      if (mode === "payday" && (!salaryDay || (!monthlyPayday && !isInForecastWindow(paydayDate)))) throw new Error("تاریخ دریافت حقوق را انتخاب کن. برای حقوق یک‌باره، یکی از ۹۰ روز پیش رو را انتخاب کن.");
      const data = forecastPreferencesSchema.safeParse({
        accountIds,
        reserveRial,
        timezone: "Asia/Tehran",
        payday,
      });
      if (!data.success) throw new Error("حساب‌ها، تاریخ و مبلغ ذخیره را بررسی کن.");
      return api("/api/forecast/preferences", { method: "PUT", body: JSON.stringify(data.data) });
    },
    onSuccess: async () => {
      await Promise.all([cache.invalidateQueries({ queryKey: preferencesKey }), cache.invalidateQueries({ queryKey: forecastKey })]);
      onSave();
    },
  });
  return <form className="space-y-3" onSubmit={(event) => submit(event, mutation.mutate)}>
    <section className="flow-card">
      <fieldset className="min-w-0 space-y-2" aria-describedby="forecast-accounts-help">
        <legend className="font-bold">حساب‌های مبنا</legend>
        <p className="flow-hint" id="forecast-accounts-help">مانده این حساب‌ها در بودجه لحاظ می‌شود.</p>
        {accounts.map((account) => <label key={account.id} className="flex min-h-11 items-center gap-2 rounded-lg bg-surface-muted px-3 py-1.5 text-sm">
          <input type="checkbox" className="size-4 shrink-0 accent-primary" name="account" value={account.id}
            defaultChecked={current?.accountIds.includes(account.id) ?? account.includeInLiquidity} />
          <span className="min-w-0 grow break-words">{account.name}</span>
          <span className="text-xs text-muted-foreground">{account.confidence === "known" ? amount(account.balanceRial) : "مانده نامطمئن"}</span>
        </label>)}
        {accounts.length === 0 && <p className="text-sm">ابتدا یک حساب در بخش حساب‌ها ثبت کن.</p>}
      </fieldset>
    </section>
    <section className="flow-card space-y-3">
      <h2 className="font-bold">بازه پیش‌بینی</h2>
      <p className="flow-hint" id="forecast-period-help">این بازه مشخص می‌کند مانای بودجه و سررسیدها را از امروز تا چه زمانی حساب کند.</p>
      <label className="grid gap-1.5 text-sm font-medium">پایان بازه پیش‌بینی
        <select className={selectFieldClass} aria-describedby="forecast-period-help" value={mode} onChange={(event) => setMode(event.target.value)}>
          <option value="7">۷ روز، با احتساب امروز</option><option value="30">۳۰ روز، با احتساب امروز</option>
          <option value="custom">تا تاریخ دلخواه</option><option value="payday">تا حقوق بعدی</option>
        </select>
      </label>
      {mode === "custom" && <>
        <JalaliDatePicker label="تاریخ پایان" value={customDate} onChange={setCustomDate} />
        <p className="flow-hint">از امروز تا حداکثر ۹۰ روز را انتخاب کن.</p>
      </>}
      {mode === "payday" && <>
        <p className="flow-hint">بودجه روزانه تا روز قبل از حقوق حساب می‌شود. پرداخت‌هایی که روز حقوق سررسید دارند هم در محاسبه لحاظ می‌شوند.</p>
        <JalaliDatePicker label="تاریخ دریافت حقوق" value={paydayDate} onChange={setPaydayDate} />
        <label className="flex min-h-11 items-center gap-2 font-medium">
          <input type="checkbox" className="size-4 accent-primary" checked={repeatPayday} onChange={(event) => setRepeatPayday(event.target.checked)} aria-describedby="monthly-payday-help" />
          تکرار حقوق در ماه‌های بعد
        </label>
        <p className="flow-hint" id="monthly-payday-help">همان روز در ماه‌های شمسی بعد. اگر ماه کوتاه‌تر باشد، آخرین روز آن ماه حساب می‌شود.</p>
      </>}
    </section>
    <section className="flow-card space-y-2">
      <h2 className="font-bold">مبلغ ذخیره</h2>
      <p className="flow-hint" id="forecast-reserve-help">مبلغی که می‌خواهی در حساب‌ها بماند. برای برآورد بدون ذخیره، صفر وارد کن.</p>
      <label className="grid gap-1.5 text-sm font-medium">مبلغ ذخیره (تومان)
        <input className={fieldClass} aria-describedby="forecast-reserve-help" name="reserve" inputMode="decimal" dir="ltr" value={reserve}
          onChange={(event) => setReserve(groupTomanInput(event.target.value))} required />
      </label>
    </section>
    {mutation.error && <p role="alert" className="text-sm text-expense">{mutation.error.message}</p>}
    <FlowButton className="w-full" type="submit" disabled={!accounts.length || mutation.isPending}>{mutation.isPending ? "در حال ذخیره" : "ذخیره تنظیمات"}</FlowButton>
  </form>;
}

function recurrenceValue(mode: string, form: FormData, dueDate: string) {
  if (mode === "monthly") return { type: mode, day: parseJalaliDay(dueDate.replaceAll("-", "/"))?.jd };
  if (mode === "interval") return { type: mode, everyDays: Number(asciiDigits(text(form, "everyDays"))) };
  return { type: "once" };
}

function RecurrenceFields({ mode, current }: { mode: string; current?: ScheduledCashflow["recurrence"] }) {
  if (mode === "monthly") return <p className="flow-hint">در ماه‌های بعد، همان روز تاریخ سررسید تکرار می‌شود.</p>;
  if (mode === "interval") return <label className="grid gap-1.5 text-sm">هر چند روز یک بار؟
    <input className={fieldClass} name="everyDays" inputMode="numeric" defaultValue={current?.type === "interval" ? toPersianDigits(String(current.everyDays)) : undefined} required />
  </label>;
  return null;
}

function submit(event: FormEvent<HTMLFormElement>, mutate: (form: FormData) => void) {
  event.preventDefault();
  mutate(new FormData(event.currentTarget));
}

function ScheduleSettings({ schedules, accounts }: { schedules: ScheduledCashflow[]; accounts: AccountBalance[] }) {
  const [selected, setSelected] = useState<string | "new" | null>(null);
  const item = schedules.find((schedule) => schedule.id === selected);
  if (item || selected === "new") return <>
    <section className="flow-card space-y-3">
      <h2 className="font-bold">{item ? `ویرایش ${item.title}` : "برنامه جدید"}</h2>
      <ScheduleForm key={selected} item={item} accounts={accounts} onDone={() => setSelected(null)} />
    </section>
    {item && <details className="flow-card space-y-3">
      <summary className="min-h-11 cursor-pointer content-center font-semibold">مدیریت یک سررسید</summary>
      <OccurrenceForm key={item.id} schedule={item} />
    </details>}
  </>;
  return <section className="flow-card space-y-3">
    <h2 className="font-bold">پرداخت‌ها و دریافت‌ها</h2>
    <p className="flow-hint">اقساط، قبض‌ها یا دریافت‌های آینده را ثبت کن تا در برآورد بودجه لحاظ شوند. برای ثبت پول جابه‌جاشده، از بخش تراکنش‌ها استفاده کن.</p>
    {schedules.length ? <ul className="divide-y divide-border">
      {schedules.map((schedule) => <li key={schedule.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
        <div className="min-w-0">
          <h3 className="break-words font-semibold">{schedule.title}</h3>
          <p>{schedule.direction === "out" ? "پرداخت" : "دریافت"} · <bdi>{amount(schedule.amountRial)}</bdi></p>
          <p className="flow-hint">{forecastDate(schedule.nextDueDay)} · {schedule.recurrence.type === "monthly" ? "ماهانه" : schedule.recurrence.type === "interval" ? `هر ${schedule.recurrence.everyDays.toLocaleString("fa-IR")} روز` : "یک‌بار"}</p>
          {schedule.status === "skipped" && <p className="text-xs text-warning">خارج از پیش‌بینی</p>}
          {schedule.direction === "in" && schedule.certainty === "uncertain" && <p className="flow-hint">دریافت نامطمئن · خارج از بودجه</p>}
        </div>
        <Button className="min-h-11" aria-label={`ویرایش ${schedule.title}`} type="button" variant="outline" onClick={() => setSelected(schedule.id)}>ویرایش</Button>
      </li>)}
    </ul> : <p className="rounded-xl bg-surface-muted p-3 text-sm">هنوز برنامه‌ای ثبت نشده است.</p>}
    <FlowButton className="w-full" onClick={() => setSelected("new")} type="button">افزودن برنامه</FlowButton>
  </section>;
}

function OccurrenceForm({ schedule }: { schedule: ScheduledCashflow }) {
  const [day, setDay] = useState(schedule.nextDueDay);
  const [choice, setChoice] = useState<{ day: string; status: ScheduledOccurrence["status"] } | null>(null);
  const [updatedDay, setUpdatedDay] = useState("");
  const normalized = asciiDigits(day.trim()).replaceAll("/", "-");
  const path = `/api/scheduled-occurrences/${schedule.id}:${normalized}/match`;
  const cache = useQueryClient();
  const matches = useQuery({
    queryKey: ["scheduled-matches", schedule.id, normalized],
    queryFn: () => api<{
      candidates: { id: string; occurredAt: string; amountRial: number }[];
      occurrence: ScheduledOccurrence | null;
    }>(path),
    enabled: /^\d{4}-\d{2}-\d{2}$/.test(normalized),
    retry: false,
  });
  const mutation = useMutation({
    mutationFn: (form: FormData) => {
      const transactionId = text(form, "transaction");
      const status = text(form, "occurrenceStatus");
      return api(path, { method: "POST", body: JSON.stringify(status === "paid" ? { status, transactionId } : { status }) });
    },
    onSuccess: async () => {
      await Promise.all([matches.refetch(), cache.invalidateQueries({ queryKey: forecastKey })]);
      setChoice(null);
      setUpdatedDay(normalized);
    },
  });
  const status = choice?.day === normalized ? choice.status : matches.data?.occurrence?.status ?? "expected";
  return <form className="space-y-3 border-t border-border pt-3" onSubmit={(event) => submit(event, mutation.mutate)}>
    <p className="flow-hint">این تغییر فقط روی نوبت انتخاب‌شده اثر دارد. اگر پرداخت یا دریافت انجام شده، تراکنش مربوط را وصل کن تا دوباره در پیش‌بینی شمرده نشود.</p>
    <JalaliDatePicker label="تاریخ این سررسید" value={day} onChange={(next) => { setDay(next); setChoice(null); setUpdatedDay(""); mutation.reset(); }} />
    {matches.isLoading && <WaitingIndicator label="در حال دریافت وضعیت سررسید" />}
    {matches.data && <>
      <label className="grid gap-1.5 text-sm">وضعیت این سررسید
        <select className={fieldClass} name="occurrenceStatus" value={status}
          onChange={(event) => { setChoice({ day: normalized, status: event.target.value as ScheduledOccurrence["status"] }); setUpdatedDay(""); }}>
          <option value="expected">در پیش‌بینی بماند</option>
          <option value="skipped">فقط این نوبت از پیش‌بینی خارج شود</option>
          <option value="paid" disabled={!matches.data.candidates.length}>انجام شده، اتصال به تراکنش</option>
        </select>
      </label>
      {status === "paid" && <label className="grid gap-1.5 text-sm">تراکنش مربوط
        <select key={matches.data.occurrence?.status === "paid" ? matches.data.occurrence.transactionId : ""}
          className={fieldClass} name="transaction" required
          defaultValue={matches.data.occurrence?.status === "paid" ? matches.data.occurrence.transactionId : ""}>
          <option value="">انتخاب تراکنش</option>
          {matches.data.candidates.map((candidate) => <option key={candidate.id} value={candidate.id}>
            {jqDate.format(new Date(candidate.occurredAt))} · {amount(candidate.amountRial)}
          </option>)}
        </select>
      </label>}
      <Button type="submit" disabled={mutation.isPending}>ثبت وضعیت سررسید</Button>
    </>}
    {updatedDay === normalized && <p className="text-sm text-income" role="status">وضعیت این سررسید ذخیره شد.</p>}
    {(mutation.error || matches.error) && <p role="alert" className="text-sm text-expense">{(mutation.error || matches.error)?.message}</p>}
  </form>;
}

function ScheduleForm({ item, accounts, onDone }: { item?: ScheduledCashflow; accounts: AccountBalance[]; onDone: () => void }) {
  const cache = useQueryClient();
  const [mode, setMode] = useState(item?.recurrence.type ?? "once");
  const [direction, setDirection] = useState(item?.direction ?? "out");
  const [dueDate, setDueDate] = useState(item?.nextDueDay ?? "");
  const [scheduledAmount, setScheduledAmount] = useState(() => item ? tomanInput(item.amountRial) : "");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const path = item ? `/api/scheduled-cashflows/${item.id}` : "/api/scheduled-cashflows";
  const mutation = useMutation({
    mutationFn: async (form: FormData | null) => {
      if (form === null) return api(path, { method: "DELETE" });
      const amountRial = parseToman(text(form, "amount"));
      if (!Number.isFinite(amountRial) || amountRial <= 0) throw new Error("مبلغ برنامه را به تومان وارد کن.");
      if (!dueDate) throw new Error("تاریخ سررسید را از تقویم انتخاب کن.");
      const value = scheduledCashflowSchema.safeParse({
        title: text(form, "title"), amountRial,
        nextDueDay: dueDate, accountRef: text(form, "account") || null,
        direction, certainty: direction === "in" ? text(form, "certainty") : item?.certainty ?? "uncertain",
        status: form.has("skip") ? "skipped" : "expected", recurrence: recurrenceValue(mode, form, dueDate),
      });
      if (!value.success) throw new Error("عنوان، مبلغ و تاریخ سررسید را بررسی کن.");
      return api(path, { method: item ? "PUT" : "POST", body: JSON.stringify(value.data) });
    },
    onSuccess: async () => {
      await Promise.all([cache.invalidateQueries({ queryKey: schedulesKey }), cache.invalidateQueries({ queryKey: forecastKey })]);
      onDone();
    },
  });
  return <form className="grid gap-3 sm:grid-cols-2" onSubmit={(event) => submit(event, mutation.mutate)}>
    <label className="grid gap-1.5 text-sm">عنوان<input className={fieldClass} name="title" placeholder="مثلا قسط خانه" defaultValue={item?.title} maxLength={100} required /></label>
    <label className="grid gap-1.5 text-sm">مبلغ (تومان)<input className={fieldClass} name="amount" inputMode="decimal" dir="ltr" value={scheduledAmount}
      onChange={(event) => setScheduledAmount(groupTomanInput(event.target.value))} required /></label>
    <JalaliDatePicker label="تاریخ سررسید" value={dueDate} onChange={setDueDate} />
    <label className="grid gap-1.5 text-sm">نوع برنامه<select className={selectFieldClass} name="direction" value={direction} onChange={(event) => setDirection(event.target.value as typeof direction)}>
      <option value="out">پرداخت</option><option value="in">دریافت</option>
    </select></label>
    <label className="grid gap-1.5 text-sm">تکرار<select className={selectFieldClass} value={mode} onChange={(event) => setMode(event.target.value as typeof mode)}>
      <option value="once">یک‌بار</option><option value="monthly">ماهانه</option><option value="interval">فاصله ثابت</option>
    </select></label>
    <RecurrenceFields mode={mode} current={item?.recurrence} />
    <label className="grid gap-1.5 text-sm">حساب مرتبط<select className={selectFieldClass} name="account" defaultValue={item?.accountRef ?? ""}>
      <option value="">بدون حساب مشخص</option>
      {item?.accountRef && !accounts.some((account) => account.id === item.accountRef) && <option value={item.accountRef}>حساب فعلی (غیرفعال)</option>}
      {accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
    </select></label>
    {direction === "in" && <div className="space-y-1.5">
      <label className="grid gap-1.5 text-sm">قطعیت دریافت<select className={fieldClass} aria-describedby="forecast-certainty-help" name="certainty" defaultValue={item?.certainty ?? "uncertain"}>
        <option value="uncertain">نامطمئن</option><option value="confirmed">قطعی</option>
      </select></label>
      <p className="flow-hint" id="forecast-certainty-help">فقط دریافت‌های قطعی در بودجه قابل مصرف حساب می‌شوند.</p>
    </div>}
    <div className="rounded-xl bg-surface-muted p-3 sm:col-span-2">
      <label className="flex min-h-11 items-center gap-2 font-semibold"><input type="checkbox" className="size-4 shrink-0 accent-primary" name="skip" aria-describedby="forecast-skip-help" defaultChecked={item?.status === "skipped"} />خارج کردن برنامه از پیش‌بینی</label>
      <p className="flow-hint" id="forecast-skip-help">همه سررسیدهای این برنامه از محاسبه کنار می‌روند. برنامه ذخیره می‌ماند و هر زمان می‌توانی دوباره آن را وارد پیش‌بینی کنی.</p>
    </div>
    {mutation.error && <p role="alert" className="text-sm text-expense sm:col-span-2">{mutation.error.message}</p>}
    <div className="flex flex-wrap gap-2 sm:col-span-2">
      <FlowButton type="submit" disabled={mutation.isPending || confirmDelete}>{mutation.isPending ? "در حال انجام" : "ذخیره برنامه"}</FlowButton>
      <FlowButton type="button" variant="secondary" disabled={mutation.isPending} onClick={onDone}>بازگشت به برنامه‌ها</FlowButton>
      {item && !confirmDelete && <Button className="h-11 text-expense" type="button" variant="ghost" disabled={mutation.isPending} onClick={() => setConfirmDelete(true)}>حذف برنامه</Button>}
    </div>
    {item && confirmDelete && <div className="space-y-2 rounded-xl border border-border p-3 sm:col-span-2" role="group" aria-label="تأیید حذف برنامه">
      <p>با حذف برنامه، همه سررسیدهای آن از پیش‌بینی حذف می‌شوند.</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="destructive" disabled={mutation.isPending} onClick={() => mutation.mutate(null)}>تأیید حذف برنامه</Button>
        <Button type="button" variant="outline" disabled={mutation.isPending} onClick={() => setConfirmDelete(false)}>انصراف از حذف</Button>
      </div>
    </div>}
  </form>;
}
