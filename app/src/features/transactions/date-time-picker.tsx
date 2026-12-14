import { Calendar, TimePicker } from "@jalali-js/react";
import { useState } from "react";
import { formatJalaliDay, jalaliMonthName, nowJalaliTehran, parseJalaliDay } from "@shared/parsing/jalali";
import fieldChevron from "@/assets/figma/field-chevron.svg?no-inline";
import { FlowActions, FlowButton, FlowDrawer } from "@/components/ui/flow-screen";

const persianNumber = new Intl.NumberFormat("fa-IR", { useGrouping: false });
const dateTrigger = "flex min-h-[46px] w-full items-center justify-between gap-1 rounded-[14px] border border-border bg-surface px-3 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring";

export type PickedDateTime = { year: number; month: number; day: number; hour: number; minute: number };
type PickedDate = Pick<PickedDateTime, "year" | "month" | "day">;

function JalaliCalendar({ value, onSelect }: { value: PickedDate; onSelect: (date: PickedDate) => void }) {
  return <div className="flow-card">
    <Calendar locale="fa" onSelect={onSelect} system="jalali" value={{ ...value, precision: "date", system: "jalali" }} />
  </div>;
}

export function JalaliDatePicker({ label, value, onChange, optional = false }: {
  label: string; value: string; onChange: (value: string) => void; optional?: boolean;
}) {
  const [selection, setSelection] = useState<PickedDate | null>(null);
  const date = parseJalaliDay(value.replaceAll("-", "/"));
  const display = date ? `${persianNumber.format(date.jd)} ${jalaliMonthName(date.jm)} ${persianNumber.format(date.jy)}` : "انتخاب تاریخ";
  const close = () => setSelection(null);
  return <div className="grid gap-1.5">
    <span className="text-sm font-medium">{label}</span>
    <div className="flex items-center gap-2">
      <button aria-expanded={selection !== null} aria-haspopup="dialog" aria-label={`${label}، ${display}`} className={dateTrigger}
        onClick={() => {
          const { jy, jm, jd } = date ?? nowJalaliTehran();
          setSelection({ year: jy, month: jm, day: jd });
        }} type="button">
        <span>{display}</span><img alt="" className="monai-icon" src={fieldChevron} />
      </button>
      {optional && value && <FlowButton onClick={() => onChange("")} type="button" variant="ghost">پاک کردن تاریخ</FlowButton>}
    </div>
    <FlowDrawer open={selection !== null} onBack={close} title="انتخاب تاریخ" subtitle={label}>
      {selection && <>
        <div className="flow-body jalali-flow"><JalaliCalendar value={selection} onSelect={setSelection} /></div>
        <FlowActions>
          <FlowButton onClick={() => { onChange(formatJalaliDay({ jy: selection.year, jm: selection.month, jd: selection.day })); close(); }} type="button">تأیید تاریخ</FlowButton>
          <FlowButton onClick={close} type="button" variant="secondary">انصراف</FlowButton>
        </FlowActions>
      </>}
    </FlowDrawer>
  </div>;
}

export function DateTimePicker({ value, onChange, compact = false, subtitle = "ثبت دستی" }: {
  value: PickedDateTime; onChange: (value: PickedDateTime) => void; compact?: boolean; subtitle?: string;
}) {
  const [selection, setSelection] = useState<PickedDateTime | null>(null);
  const time = `${persianNumber.format(value.hour).padStart(2, "۰")}:${persianNumber.format(value.minute).padStart(2, "۰")}`;
  const display = `${persianNumber.format(value.year)}/${persianNumber.format(value.month)}/${persianNumber.format(value.day)} ${time}`;
  const close = () => setSelection(null);
  return <>
    <button aria-expanded={selection !== null} aria-haspopup="dialog" aria-label={display}
      className={dateTrigger}
      onClick={() => setSelection(value)} type="button">
      {compact ? <span>{persianNumber.format(value.day)} {jalaliMonthName(value.month)} · <bdi>{time}</bdi></span> : display}
      {compact && <img alt="" className="monai-icon" src={fieldChevron} />}
    </button>
    <FlowDrawer open={selection !== null} onBack={close} title="انتخاب تاریخ و ساعت" subtitle={subtitle}>
      {selection && <>
        <div className="flow-body jalali-flow">
          <JalaliCalendar value={selection} onSelect={({ year, month, day }) => setSelection({ ...selection, year, month, day })} />
          <div aria-hidden="true" className="grid grid-cols-2 gap-3.5 text-sm font-medium"><span>ساعت</span><span>دقیقه</span></div>
          <TimePicker locale="fa" minuteStep={1} onChange={(time) => setSelection({ ...selection, hour: time.hour, minute: time.minute })}
            value={{ hour: selection.hour, minute: selection.minute }} />
        </div>
        <FlowActions>
          <FlowButton onClick={() => { onChange(selection); close(); }} type="button">تأیید تاریخ و ساعت</FlowButton>
          <FlowButton onClick={close} type="button" variant="secondary">انصراف</FlowButton>
        </FlowActions>
      </>}
    </FlowDrawer>
  </>;
}

