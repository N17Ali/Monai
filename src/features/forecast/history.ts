import type { Account, AccountSnapshot } from "../../../shared/contracts/accounts";
import type { ScheduledOccurrence } from "../../../shared/contracts/forecast";
import type { Transaction } from "../../../shared/contracts/transaction";
import { accountFamily, economicFlow, reconcileAccount, safeNumber } from "../accounts/ledger";
import { calendarDay, dayNumber, tehranDay } from "./service";

const trainingDays = 56;
const minimumSample = 14;

export function estimateDailySpending(input: {
  today: string;
  accountIds: string[];
  accounts?: Account[];
  snapshots: AccountSnapshot[];
  transactions: Transaction[];
  occurrences: ScheduledOccurrence[];
  linkedTransactionIds: Set<string>;
}) {
  const { today, accountIds, accounts = [], snapshots, transactions, occurrences, linkedTransactionIds } = input;
  if (!accountIds.length) return null;
  const last = dayNumber(today);
  const first = last - trainingDays;
  const coverage = accountIds.map((id) => {
    const family = accountFamily(accounts, id);
    const observations = snapshots.filter((item) => family.has(item.accountRef) && item.quality === "verified"
      && tehranDay(new Date(item.observedAt)) <= today)
      .sort((a, b) => a.observedAt.localeCompare(b.observedAt));
    const discrepancies = reconcileAccount(id, snapshots, transactions, accounts);
    const completeDays = new Set<string>();
    for (const [index, to] of observations.slice(1).entries()) {
      const from = observations[index];
      if (discrepancies.some((item) => item.to > from.observedAt && item.from < to.observedAt)) continue;
      const after = dayNumber(tehranDay(new Date(from.observedAt)));
      const before = dayNumber(tehranDay(new Date(to.observedAt)));
      for (let day = Math.max(first, after + 1); day < Math.min(before, last); day++) completeDays.add(calendarDay(day));
    }
    return completeDays;
  });
  const totals = new Map([...coverage[0]].filter((day) => coverage.every((range) => range.has(day))).map((day) => [day, 0n]));
  if (totals.size < minimumSample) return null;

  const selectedIds = new Set(accountIds.flatMap((id) => [...accountFamily(accounts, id)]));
  const scheduledIds = new Set(occurrences.flatMap((item) => item.status === "paid" ? [item.transactionId] : []));
  for (const transaction of transactions) {
    if (transaction.status !== "verified" || transaction.dateWasInferred
      || !selectedIds.has(transaction.accountRef ?? "") || scheduledIds.has(transaction.id)
      || economicFlow(transaction.kind, linkedTransactionIds.has(transaction.id)) !== "expense") continue;
    const day = tehranDay(new Date(transaction.occurredAt));
    const total = totals.get(day);
    if (total !== undefined) totals.set(day, total + BigInt(transaction.amountRial));
  }
  const values = [...totals.values()].sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
  const quantile = (p: number) => safeNumber(values[Math.floor(p * (values.length - 1))]);
  const lowRial = quantile(0.25);
  const baseRial = quantile(0.5);
  const highRial = quantile(0.75);
  if (lowRial === null || baseRial === null || highRial === null) return null;
  return { sampleDays: values.length, lowRial, baseRial, highRial };
}
