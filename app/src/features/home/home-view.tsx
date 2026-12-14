import { useQuery } from "@tanstack/react-query";
import { lazy, Suspense } from "react";
import type { AccountProjection } from "@shared/contracts/accounts";
import calendar from "@/assets/figma/calendar.svg?no-inline";
import expense from "@/assets/figma/expense.svg?no-inline";
import income from "@/assets/figma/income.svg?no-inline";
import recentChevron from "@/assets/figma/recent-chevron.svg?no-inline";
import reviewChevron from "@/assets/figma/review-chevron.svg?no-inline";
import review from "@/assets/figma/review.svg?no-inline";
import wallet from "@/assets/figma/wallet.svg?no-inline";
import { Button } from "@/components/ui/button";
import { WaitingIndicator } from "@/components/ui/waiting-indicator";
import { accountHistoryQuery } from "@/features/accounts/api";
import { categoriesQuery } from "@/features/categories/api";
import { enrichmentQuery } from "@/features/enrichment/api";
import { transactionsQuery } from "@/features/transactions/api";
import { BalanceFlowChart } from "@/features/transactions/balance-flow-chart";
import { balanceFlowPoints, buildBalanceFlow, monthlyTotals } from "@/features/transactions/balance-flow";
import { TransactionRow } from "@/features/transactions/transaction-row";
import { formatToman, toPersianDigits } from "@/lib/utils";

type HomeProps = {
  onCapture: () => void;
  onManual?: () => void;
  onEnrichment: () => void;
  onTransactions: () => void;
  onAccounts: () => void;
};
const persianNumber = new Intl.NumberFormat("fa-IR");
const month = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { month: "long", timeZone: "Asia/Tehran" });
const year = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { year: "numeric", timeZone: "Asia/Tehran" });
const tomanNumber = (rial: number) => formatToman(rial).replace(" تومان", "");
const ForecastView = lazy(() => import("@/features/forecast/forecast-view").then(({ ForecastView }) => ({ default: ForecastView })));

export function Home({ onCapture, onManual, onEnrichment, onTransactions, onAccounts }: HomeProps) {
  const { data: drafts, isPending: draftsPending } = useQuery(enrichmentQuery);
  const { data: transactionData, isError, isPending, refetch } = useQuery(transactionsQuery);
  const { data: ledger, isPending: accountsPending } = useQuery(accountHistoryQuery);
  const { data: taxonomy } = useQuery(categoriesQuery);
  const transactions = transactionData?.transactions ?? [];
  const pendingCount = drafts?.count ?? 0;
  const configured = ledger?.ledgerEnabled !== false && !!ledger?.accounts?.length;
  const flow = configured ? balanceFlowPoints(ledger?.history ?? []) : buildBalanceFlow(transactions);
  const totals = monthlyTotals(transactions);
  const now = new Date();
  const currentMonth = `${month.format(now)} ${year.format(now)}`;
  const categories = new Map(taxonomy?.categories.map(({ id, name }) => [id, name]));

  if (isError && !transactionData) return <div role="alert" className="rounded-xl border border-expense/30 bg-expense/10 p-5"><h2 className="font-semibold">اطلاعات مالی بارگذاری نشد.</h2><Button className="mt-3" onClick={() => void refetch()} variant="outline">تلاش دوباره</Button></div>;
  if (isPending || draftsPending) return <WaitingIndicator label="در حال دریافت اطلاعات مالی" />;
  if (!transactions.length && !pendingCount && accountsPending) return <WaitingIndicator label="در حال دریافت مانده حساب‌ها" />;
  if (!transactions.length && !pendingCount && !configured) return <section className="grid min-h-[305px] max-w-xl content-start gap-3 rounded-[20px] border border-border bg-surface p-[17px]">
    <span className="grid size-12 place-items-center rounded-[15px] bg-surface-muted"><img alt="" className="monai-icon" src={wallet} /></span>
    <h2 className="text-[23px] leading-[35px] font-bold">اولین تراکنش را ثبت کن</h2>
    <p className="text-[13px] leading-5 text-muted-foreground">یک پیام بانکی وارد کن یا مبلغ و تاریخ را دستی ثبت کن. تراکنش‌های تأییدشده اینجا نمایش داده می‌شوند.</p>
    <Button className="rounded-[15px] font-bold" onClick={onCapture}>ورود پیام بانکی</Button>
    {onManual && <Button className="h-11 rounded-[15px] font-semibold text-primary" onClick={onManual} variant="ghost">ثبت دستی</Button>}
  </section>;

  const showTrend = (!configured || ledger.totalRial !== null) && flow.length >= 2;

  return <div className="grid gap-4 lg:grid-cols-[minmax(0,660fr)_minmax(0,448fr)] lg:items-start lg:gap-5">
    <div className="contents lg:col-start-1 lg:row-start-1 lg:grid lg:min-w-0 lg:gap-5">
      {transactions.length > 0 && <section className="grid gap-2 rounded-[20px] border border-border bg-surface p-[15px] lg:p-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[13px] font-medium text-muted-foreground">خالص این ماه</h2>
          <span className="flex items-center gap-1 rounded-lg bg-surface-muted p-[5px] text-[11px] text-secondary-foreground"><img alt="" className="monai-icon" src={calendar} />{currentMonth}</span>
        </div>
        <div className="flex items-center gap-1.5"><strong className="text-[34px] leading-[51px]" dir="ltr">{tomanNumber(totals.netRial)}</strong><span className="text-[13px] text-muted-foreground">تومان</span></div>
        <dl className="grid grid-cols-2 gap-2.5">
          {([[income, "درآمد", totals.incomeRial, "text-income"], [expense, "هزینه", totals.expenseRial, "text-expense"]] as const).map(([icon, label, value, color]) => <div className="grid min-h-[61px] gap-0.5 rounded-[11px] bg-surface-muted p-[9px]" key={label}>
            <dt className={`flex items-center gap-1 text-[11px] ${color}`}><img alt="" src={icon} />{label}</dt>
            <dd className="text-[15px] font-bold"><bdi>{tomanNumber(value)}</bdi></dd>
          </div>)}
        </dl>
      </section>}
      {showTrend && <div className="order-2 min-w-0"><BalanceFlowChart points={flow} /></div>}
      <div className="order-2 min-w-0">
        <Suspense fallback={<WaitingIndicator label="در حال دریافت پیش‌بینی" />}><ForecastView /></Suspense>
      </div>
    </div>
    {(pendingCount > 0 || transactions.length > 0) && <div className="order-1 grid min-w-0 gap-4 lg:col-start-2 lg:row-start-1">
      {pendingCount > 0 && <button aria-label="بررسی تراکنش‌ها" className="flex min-h-16 w-full items-center gap-2.5 rounded-2xl border border-border bg-surface px-3 text-start hover:bg-surface-muted focus-visible:outline-ring" onClick={onEnrichment} type="button">
        <span className="grid size-[34px] shrink-0 place-items-center rounded-[14px] bg-surface-muted"><img alt="" className="monai-icon" src={review} /></span>
        <span className="min-w-0 flex-1"><strong className="block text-sm">{persianNumber.format(pendingCount)} تراکنش در انتظار بررسی</strong><span className="block text-[11px] text-muted-foreground">پیش‌نویس‌ها را پیش از گزارش تأیید کن</span></span>
        <img alt="" className="monai-icon" src={reviewChevron} />
      </button>}
      {transactions.length > 0 && <section className="grid gap-3.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-bold">تراکنش‌های اخیر</h2>
          <button aria-label="مشاهده تراکنش‌ها" className="inline-flex items-center gap-1 text-xs font-medium text-primary" onClick={onTransactions} type="button">همه<img alt="" className="monai-icon" src={recentChevron} /></button>
        </div>
        <ul className="divide-y divide-border overflow-hidden rounded-[17px] border border-border bg-surface">
          {transactions.slice(0, 4).map((item, index) => <li className={index > 1 ? "hidden lg:block" : undefined} key={item.id}>
            <TransactionRow category={item.categoryId ? categories.get(item.categoryId) : undefined} item={item} />
          </li>)}
        </ul>
      </section>}
    </div>}
    {configured && <AccountSummary ledger={ledger} onAccounts={onAccounts} />}
  </div>;
}

function AccountSummary({ ledger, onAccounts }: { ledger: AccountProjection; onAccounts: () => void }) {
  const accounts = ledger.accounts.filter(({ status, includeInLiquidity }) => status === "active" && includeInLiquidity).slice(0, 2);
  const needsReview = ledger.incompleteAccountIds.length > 0 || ledger.unassignedTransactionCount > 0;
  return <section className="order-3 grid min-w-0 gap-3 rounded-[20px] border border-border bg-surface p-[15px] lg:col-span-2 lg:p-5">
    <div className="flex items-center justify-between gap-2">
      <h2 className="text-[17px] font-bold">مانده قطعی حساب‌ها</h2>
      <Button className="h-11 rounded-xl px-3 text-xs" onClick={onAccounts} variant="secondary">مشاهده حساب‌ها</Button>
    </div>
    <dl className="grid grid-cols-1 gap-3 sm:auto-cols-fr sm:grid-flow-col">
      <div className="grid gap-1 rounded-xl bg-primary-soft p-3">
        <dt className="text-[13px] text-muted-foreground">مانده کل</dt>
        <dd className="text-[19px] font-bold">{ledger.totalRial === null ? "نامشخص" : formatToman(ledger.totalRial)}</dd>
      </div>
      {accounts.map((account) => <div className="grid gap-1 rounded-lg bg-surface-muted p-3" key={account.id}>
        <dt className="text-[13px] text-muted-foreground">
          <bdi>{account.name}</bdi>{account.maskedIdentifier && <> · <bdi>{toPersianDigits(account.maskedIdentifier)}</bdi></>}
        </dt>
        <dd className="text-[19px] font-bold">
          {account.confidence === "uncertain" ? "نیازمند بررسی" : account.balanceRial === null ? "نامشخص" : formatToman(account.balanceRial)}
        </dd>
      </div>)}
    </dl>
    {needsReview && <p className="text-sm text-muted-foreground">برخی حساب‌ها یا تراکنش‌ها نیازمند بررسی‌اند.</p>}
  </section>;
}
