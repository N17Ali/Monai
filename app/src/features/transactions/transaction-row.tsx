import { kindLabels, transactionDirection, type Transaction } from "@shared/contracts/transaction";
import { jalaliToGregorian } from "@shared/parsing/jalali";
import { tehranJalaliDay } from "@shared/parsing/tehran-day";
import receipt from "@/assets/figma/receipt.svg?no-inline";
import { formatJalali, formatToman, toPersianDigits } from "@/lib/utils";

export function transactionDayLabel(date: string) {
  const day = tehranJalaliDay(date);
  const today = tehranJalaliDay(new Date().toISOString());
  const gregorian = jalaliToGregorian(day.jy, day.jm, day.jd);
  const todayGregorian = jalaliToGregorian(today.jy, today.jm, today.jd);
  const dayTime = Date.UTC(gregorian.gy, gregorian.gm - 1, gregorian.gd);
  const todayTime = Date.UTC(todayGregorian.gy, todayGregorian.gm - 1, todayGregorian.gd);
  const difference = (todayTime - dayTime) / 86_400_000;
  if (difference === 0) return "امروز";
  if (difference === 1) return "دیروز";
  return new Intl.DateTimeFormat("fa-IR-u-ca-persian", { dateStyle: "medium", timeZone: "UTC" }).format(dayTime);
}

export function TransactionRow({ item, category, detailsOpen }: { item: Transaction; category?: string; detailsOpen?: boolean }) {
  const direction = transactionDirection(item.kind);
  const sign = direction === "in" ? "+" : direction === "out" ? "−" : "";
  const color = direction === "in" ? "text-income" : direction === "out" || item.kind === "transfer_out" ? "text-expense" : "text-muted-foreground";
  return <div className="flex min-h-[58px] items-center gap-2.5 px-3 py-1.5">
    <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-surface-muted"><img alt="" className="monai-icon" src={receipt} /></span>
    <div className="min-w-0 flex-1">
      <h3 className="truncate text-sm leading-5 font-semibold">{item.userNote || item.bankDescription || kindLabels[item.kind]}</h3>
      <p className="truncate text-[11px] leading-[17px] text-muted-foreground" title={formatJalali(item.occurredAt)}>{category ?? kindLabels[item.kind]} · {transactionDayLabel(item.occurredAt)}</p>
      {detailsOpen !== undefined && <div className={detailsOpen ? "mt-1 text-xs text-muted-foreground [overflow-wrap:anywhere]" : "sr-only"} id={`transaction-details-${item.id}`}>
        <p>{formatJalali(item.occurredAt)} · {category ?? kindLabels[item.kind]}</p>
        {item.accountId && <p>شماره حساب: <bdi>{toPersianDigits(item.accountId)}</bdi></p>}
      </div>}
    </div>
    <strong className={`shrink-0 text-sm ${color}`} dir="ltr" aria-label={`${sign}${formatToman(item.amountRial)}`}>{formatToman(item.amountRial).replace(" تومان", "")}{sign}</strong>
  </div>;
}
