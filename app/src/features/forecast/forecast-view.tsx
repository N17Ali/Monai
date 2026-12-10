import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { CartesianGrid, Line, LineChart, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { AccountBalance } from "@shared/contracts/accounts";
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
import { Button } from "@/components/ui/button";
import { formatToman } from "@/lib/utils";
import { api } from "@/shared/api/client";

const forecastKey = ["accounts", "forecast"] as const;
const preferencesKey = ["forecast-preferences"] as const;
const schedulesKey = ["forecast-schedules"] as const;
const fieldClass = "rounded-md border border-border bg-background px-2 py-1 text-sm";
const text = (form: FormData, name: string) => String(form.get(name) ?? "").trim();
const asciiDigits = (value: string) => value.replace(/[۰-۹٠-٩]/gu, (digit) => String(digit.charCodeAt(0) % 16));
const amount = (value: number | null) => value === null ? "نامشخص" : formatToman(value);
const budget = (value: number | null) => amount(value === null ? value : Math.floor(value / 10) * 10);
const jqDate = new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
  dateStyle: "medium", timeZone: "Asia/Tehran",
});

export function ForecastView() {
  const forecast = useQuery({ queryKey: forecastKey, queryFn: () => api<ForecastResult>("/api/forecast"), retry: false });
  const preferences = useQuery({
    queryKey: preferencesKey,
    queryFn: () => api<{ preferences: ForecastPreferences | null }>("/api/forecast/preferences"),
    enabled: !!forecast.data,
  });
  const schedules = useQuery({
    queryKey: schedulesKey,
    queryFn: () => api<{ schedules: ScheduledCashflow[] }>("/api/scheduled-cashflows"),
    enabled: !!forecast.data,
  });
  const accounts = useQuery({ ...accountsQuery, enabled: !!forecast.data });
  const [settingsOpen, setSettingsOpen] = useState(false);
  if (!forecast.data) return null;
  const result = forecast.data;
  const current = preferences.data?.preferences;
  const active = accounts.data?.accounts.filter((account) => account.status === "active") ?? [];
  return (
    <section className="min-w-0 space-y-4 rounded-xl border border-border bg-surface p-4" aria-label="پیش‌بینی جریان نقدی">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">بودجهٔ قابل مصرف</h2>
        <Button type="button" variant="outline" aria-expanded={settingsOpen} onClick={() => setSettingsOpen(!settingsOpen)}>
          تنظیم پیش‌بینی
        </Button>
      </header>
      {result.warnings.map((warning) => <p key={warning} className="text-sm text-muted-foreground">{warning}</p>)}
      {result.horizonEnd !== null && <>
        <p className="text-sm">تا <bdi>{result.horizonEnd}</bdi> · {result.spendingDayCount.toLocaleString("fa-IR")} روز خرج</p>
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
          <div><dt>بودجهٔ کل</dt><dd className="font-bold">{budget(result.safeToSpendRial)}</dd></div>
          <div><dt>بودجهٔ روزانه</dt><dd className="font-bold">{budget(result.safeDailyRial)}</dd></div>
          <div><dt>ماندهٔ آغازین</dt><dd>{amount(result.startingBalanceRial)}</dd></div>
          <div><dt>تعهدات</dt><dd>{amount(result.scheduledOutRial)}</dd></div>
          <div><dt>ذخیرهٔ اضطراری</dt><dd>{amount(result.reserveRial)}</dd></div>
          <div><dt>کمترین ماندهٔ پیش‌بینی‌شده</dt><dd>{amount(result.minProjectedBalanceRial)}</dd></div>
        </dl>
        {result.firstReserveBreachDay && <p className="text-sm">اولین افت زیر ذخیره: <bdi>{result.firstReserveBreachDay}</bdi></p>}
        {result.firstNegativeDay && <p className="text-sm">اولین کسری نقدینگی: <bdi>{result.firstNegativeDay}</bdi></p>}
        {result.coverage.oldestBalanceAt && <p className="text-xs text-muted-foreground">
          تاریخ قدیمی‌ترین ماندهٔ مبنا: {jqDate.format(new Date(result.coverage.oldestBalanceAt))}
        </p>}
        <ForecastChart result={result} />
        <details className="text-sm">
          <summary>فرض‌های محاسبه</summary>
          <ul className="list-inside list-disc">{result.assumptions.map((item) => <li key={item}>{item}</li>)}</ul>
        </details>
      </>}
      {settingsOpen && preferences.isSuccess && (
        <ForecastSettings key={JSON.stringify(current)} current={current ?? null} accounts={active} onSave={() => setSettingsOpen(false)} />
      )}
      {settingsOpen && schedules.isSuccess && <ScheduleSettings schedules={schedules.data.schedules} accounts={active} />}
    </section>
  );
}

function ForecastChart({ result }: { result: ForecastResult }) {
  const [dailySpend, setDailySpend] = useState("");
  const spendingRial = Number(asciiDigits(dailySpend));
  const preview = Number.isSafeInteger(spendingRial) && spendingRial > 0 && spendingRial <= 1_000_000_000_000;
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
        <label className="block text-sm">برآورد با تغییر موقت خرج روزانه (ریال)
          <input className={`ms-2 w-32 ${fieldClass}`} inputMode="numeric" value={dailySpend} onChange={(event) => setDailySpend(event.target.value)} />
        </label>
        {baseline && <p className="text-sm text-muted-foreground">
          مخارج روزانه در {baseline.sampleDays.toLocaleString("fa-IR")} روز تطبیق‌یافته:
          {" "}{amount(baseline.lowRial)} کم، {amount(baseline.baseRial)} پایه، {amount(baseline.highRial)} زیاد
        </p>}
        <div className="h-52 min-w-0" aria-hidden="true" dir="ltr">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartPoints}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="day" tickFormatter={(value: string) => value.slice(5)} minTickGap={20} />
              <YAxis width={72} tickFormatter={(value: number) => new Intl.NumberFormat("fa-IR", { notation: "compact" }).format(value / 10)} />
              <Tooltip formatter={(value) => amount(typeof value === "number" ? value : null)} />
              <ReferenceLine y={result.reserveRial} stroke="var(--color-muted-foreground)" label="ذخیره" />
              <Line dataKey="actual" name="ماندهٔ واقعی" stroke="var(--color-primary)" dot={false} isAnimationActive={false} />
              <Line dataKey="projectedBalanceRial" name="ماندهٔ پیش‌بینی‌شده" stroke="var(--color-primary)" strokeDasharray="5 4" dot={false} isAnimationActive={false} />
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
        <p className="text-xs text-muted-foreground">خط پیوسته ماندهٔ واقعی، خط‌چین مسیر پیش‌بینی و نقطه روز پرداخت برنامه‌ریزی‌شده را نشان می‌دهد.</p>
      </>
    )}
    <details className="text-sm">
      <summary>جدول روزانهٔ پیش‌بینی</summary>
      <div className="overflow-x-auto">
        <table className="w-full text-start">
          <thead><tr>
            <th>روز</th><th>دریافتی</th><th>پرداختی</th><th>مانده</th>
            {baseline && <><th>خرج کم</th><th>خرج پایه</th><th>خرج زیاد</th></>}
            {preview && <th>با خرج روزانه</th>}
          </tr></thead>
          <tbody>{points.map((item) => <tr key={item.day}>
            <th scope="row"><bdi>{item.day}</bdi></th>
            <td>{amount(item.scheduledInRial)}</td><td>{amount(item.scheduledOutRial)}</td><td>{amount(item.projectedBalanceRial)}</td>
            {baseline && <><td>{amount(item.low)}</td><td>{amount(item.base)}</td><td>{amount(item.high)}</td></>}
            {preview && <td>{amount(item.scenario)}</td>}
          </tr>)}</tbody>
        </table>
      </div>
    </details>
    {result.actualDays.length > 0 && <details className="text-sm">
      <summary>جدول مانده‌های واقعی</summary>
      <table className="w-full text-start">
        <thead><tr><th>روز</th><th>ماندهٔ پایان روز</th></tr></thead>
        <tbody>{result.actualDays.map(({ date, totalRial }) => <tr key={date}>
          <th scope="row"><bdi>{date}</bdi></th><td>{amount(totalRial)}</td>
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
  const initialMode = initialPayday?.recurrence.type ?? (initialCustom ? "custom" : String(current?.payday.type === "horizon" ? current.payday.days : 7));
  const [mode, setMode] = useState(initialMode);
  const mutation = useMutation({
    mutationFn: async (form: FormData) => {
      const rule = recurrenceValue(mode, form);
      const date = asciiDigits(text(form, "due"));
      const payday = mode === "7" || mode === "30"
        ? { type: "horizon", days: Number(mode) }
        : mode === "custom" ? { type: "custom", until: date }
          : { type: "payday", nextDueDay: date, override: asciiDigits(text(form, "override")) || null, recurrence: rule };
      const data = forecastPreferencesSchema.safeParse({
        accountIds: form.getAll("account"),
        reserveRial: Number(asciiDigits(text(form, "reserve"))),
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
    <fieldset className="space-y-1">
      <legend>حساب‌های قابل خرج</legend>
      {accounts.map((account) => <label key={account.id} className="block text-sm">
        <input type="checkbox" className="me-2" name="account" value={account.id}
          defaultChecked={current?.accountIds.includes(account.id) ?? account.includeInLiquidity} />
        {account.name}
      </label>)}
      {accounts.length === 0 && <p className="text-sm">ابتدا یک حساب در بخش حساب‌ها ثبت کن.</p>}
    </fieldset>
    <label className="block text-sm">ذخیرهٔ اضطراری (ریال)
      <input className={`ms-2 w-36 ${fieldClass}`} name="reserve" inputMode="numeric" defaultValue={current?.reserveRial ?? 0} required />
    </label>
    <label className="block text-sm">افق پیش‌بینی
      <select className={`ms-2 ${fieldClass}`} value={mode} onChange={(event) => setMode(event.target.value)}>
        <option value="7">۷ روز</option><option value="30">۳۰ روز</option>
        <option value="custom">تاریخ پایان دلخواه</option><option value="once">یک تاریخ حقوق</option>
        <option value="monthly">حقوق ماهانه</option><option value="interval">حقوق با فاصلهٔ ثابت</option>
      </select>
    </label>
    {mode !== "7" && mode !== "30" && <>
      <label className="block text-sm">{mode === "custom" ? "تاریخ پایان (شمسی)" : "تاریخ حقوق بعدی (شمسی)"}
        <input key={mode === "custom" ? "custom" : "payday"} className={`ms-2 w-32 ${fieldClass}`} name="due" dir="ltr"
          placeholder="۱۴۰۵/۱۰/۰۱" defaultValue={mode === "custom" ? initialCustom : initialPayday?.nextDueDay} required />
      </label>
      {(mode === "interval" || mode === "monthly") && <label className="block text-sm">تاریخ جایگزین (شمسی)
        <input className={`ms-2 w-32 ${fieldClass}`} name="override" dir="ltr" placeholder="۱۴۰۵/۱۰/۰۱" defaultValue={initialPayday?.override ?? ""} />
      </label>}
      <RecurrenceFields mode={mode} current={initialPayday?.recurrence} />
    </>}
    {mutation.error && <p role="alert" className="text-sm text-expense">{mutation.error.message}</p>}
    <Button type="submit" disabled={!accounts.length || mutation.isPending}>ذخیرهٔ تنظیمات</Button>
  </form>;
}

function recurrenceValue(mode: string, form: FormData) {
  if (mode === "monthly") return { type: mode, day: Number(asciiDigits(text(form, "monthlyDay"))) };
  if (mode === "interval") return { type: mode, everyDays: Number(asciiDigits(text(form, "everyDays"))) };
  return { type: "once" };
}

function RecurrenceFields({ mode, current }: { mode: string; current?: ScheduledCashflow["recurrence"] }) {
  if (mode === "monthly") return <label className="block text-sm">روز ماه
    <input className={`ms-2 w-20 ${fieldClass}`} name="monthlyDay" inputMode="numeric" defaultValue={current?.type === "monthly" ? current.day : undefined} required />
  </label>;
  if (mode === "interval") return <label className="block text-sm">فاصله به روز
    <input className={`ms-2 w-20 ${fieldClass}`} name="everyDays" inputMode="numeric" defaultValue={current?.type === "interval" ? current.everyDays : undefined} required />
  </label>;
  return null;
}

function submit(event: FormEvent<HTMLFormElement>, mutate: (form: FormData) => void) {
  event.preventDefault();
  mutate(new FormData(event.currentTarget));
}

function ScheduleSettings({ schedules, accounts }: { schedules: ScheduledCashflow[]; accounts: AccountBalance[] }) {
  const [selected, setSelected] = useState<string | null>(null);
  const item = schedules.find((schedule) => schedule.id === selected);
  return <details className="space-y-3">
    <summary className="font-semibold">پرداخت‌ها و دریافتی‌های برنامه‌ریزی‌شده</summary>
    <ul className="divide-y divide-border">
      {schedules.map((schedule) => <li key={schedule.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
        <span>{schedule.title} · {amount(schedule.amountRial)} · <bdi>{schedule.nextDueDay}</bdi></span>
        <Button type="button" variant="outline" onClick={() => setSelected(schedule.id)}>ویرایش {schedule.title}</Button>
      </li>)}
    </ul>
    <ScheduleForm key={selected ?? "new"} item={item} accounts={accounts} onDone={() => setSelected(null)} />
    {item && <OccurrenceForm key={item.id} schedule={item} />}
  </details>;
}

function OccurrenceForm({ schedule }: { schedule: ScheduledCashflow }) {
  const [day, setDay] = useState(schedule.nextDueDay);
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
    },
  });
  return <form className="space-y-2 border-t border-border pt-3" onSubmit={(event) => submit(event, mutation.mutate)}>
    <h3 className="text-sm font-semibold">وضعیت یک سررسید</h3>
    <label className="block text-sm">تاریخ سررسید
      <input className={`ms-2 w-32 ${fieldClass}`} dir="ltr" value={day} onChange={(event) => setDay(event.target.value)} />
    </label>
    {matches.data && <>
      <label className="block text-sm">وضعیت
        <select key={matches.data.occurrence?.status ?? "expected"} className={`ms-2 ${fieldClass}`}
          name="occurrenceStatus" defaultValue={matches.data.occurrence?.status ?? "expected"}>
          <option value="expected">در انتظار</option>
          <option value="skipped">صرف‌نظر شده</option>
          <option value="paid" disabled={!matches.data.candidates.length}>پرداخت‌شده</option>
        </select>
      </label>
      {matches.data.candidates.length > 0 && <label className="block text-sm">تراکنش پیشنهادی
        <select key={matches.data.occurrence?.status === "paid" ? matches.data.occurrence.transactionId : ""}
          className={`ms-2 max-w-full ${fieldClass}`} name="transaction"
          defaultValue={matches.data.occurrence?.status === "paid" ? matches.data.occurrence.transactionId : ""}>
          <option value="">انتخاب تراکنش</option>
          {matches.data.candidates.map((candidate) => <option key={candidate.id} value={candidate.id}>
            {jqDate.format(new Date(candidate.occurredAt))} · {amount(candidate.amountRial)}
          </option>)}
        </select>
      </label>}
      <Button type="submit" disabled={mutation.isPending}>ثبت وضعیت سررسید</Button>
    </>}
    {(mutation.error || matches.error) && <p role="alert" className="text-sm text-expense">{(mutation.error || matches.error)?.message}</p>}
  </form>;
}

function ScheduleForm({ item, accounts, onDone }: { item?: ScheduledCashflow; accounts: AccountBalance[]; onDone: () => void }) {
  const cache = useQueryClient();
  const [mode, setMode] = useState(item?.recurrence.type ?? "once");
  const [formKey, setFormKey] = useState(0);
  const path = item ? `/api/scheduled-cashflows/${item.id}` : "/api/scheduled-cashflows";
  const mutation = useMutation({
    mutationFn: async (form: FormData | null) => {
      if (form === null) return api(path, { method: "DELETE" });
      const value = scheduledCashflowSchema.safeParse({
        title: text(form, "title"), amountRial: Number(asciiDigits(text(form, "amount"))),
        nextDueDay: asciiDigits(text(form, "due")), accountRef: text(form, "account") || null,
        direction: text(form, "direction"), certainty: text(form, "certainty"),
        status: form.has("skip") ? "skipped" : "expected", recurrence: recurrenceValue(mode, form),
      });
      if (!value.success) throw new Error("عنوان، مبلغ و تاریخ سررسید را بررسی کن.");
      return api(path, { method: item ? "PUT" : "POST", body: JSON.stringify(value.data) });
    },
    onSuccess: async () => {
      await Promise.all([cache.invalidateQueries({ queryKey: schedulesKey }), cache.invalidateQueries({ queryKey: forecastKey })]);
      setFormKey((key) => key + 1);
      setMode("once");
      onDone();
    },
  });
  return <form key={formKey} className="grid gap-2 sm:grid-cols-2" onSubmit={(event) => submit(event, mutation.mutate)}>
    <label className="grid text-sm">عنوان<input className={fieldClass} name="title" defaultValue={item?.title} maxLength={100} required /></label>
    <label className="grid text-sm">مبلغ (ریال)<input className={fieldClass} name="amount" inputMode="numeric" defaultValue={item?.amountRial} required /></label>
    <label className="grid text-sm">سررسید (شمسی)<input className={fieldClass} name="due" dir="ltr" placeholder="۱۴۰۵/۱۰/۰۱" defaultValue={item?.nextDueDay} required /></label>
    <label className="grid text-sm">نوع<select className={fieldClass} name="direction" defaultValue={item?.direction ?? "out"}>
      <option value="out">پرداخت</option><option value="in">دریافت</option>
    </select></label>
    <label className="grid text-sm">تکرار<select className={fieldClass} value={mode} onChange={(event) => setMode(event.target.value as typeof mode)}>
      <option value="once">یک‌بار</option><option value="monthly">ماهانه</option><option value="interval">فاصلهٔ ثابت</option>
    </select></label>
    <RecurrenceFields mode={mode} current={item?.recurrence} />
    <label className="grid text-sm">حساب<select className={fieldClass} name="account" defaultValue={item?.accountRef ?? ""}>
      <option value="">بدون حساب مشخص</option>
      {accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
    </select></label>
    <label className="grid text-sm">قطعیت دریافت<select className={fieldClass} name="certainty" defaultValue={item?.certainty ?? "uncertain"}>
      <option value="uncertain">نامطمئن</option><option value="confirmed">تأییدشده</option>
    </select></label>
    <label className="text-sm"><input type="checkbox" className="me-2" name="skip" defaultChecked={item?.status === "skipped"} />رد کردن این برنامه</label>
    {mutation.error && <p role="alert" className="text-sm text-expense">{mutation.error.message}</p>}
    <div className="flex gap-2">
      <Button type="submit" disabled={mutation.isPending}>{item ? "ذخیرهٔ تغییر" : "ثبت برنامه"}</Button>
      {item && <Button type="button" variant="outline" disabled={mutation.isPending} onClick={() => mutation.mutate(null)}>حذف برنامه</Button>}
    </div>
  </form>;
}
