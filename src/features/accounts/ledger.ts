import type { Account, AccountBalance, AccountProjection, AccountSnapshot, ReconciliationCase } from "../../../shared/contracts/accounts";
import type { Transaction, TransactionKind } from "../../../shared/contracts/transaction";
import { formatJalaliDay } from "../../../shared/parsing/jalali";
import { tehranJalaliDay } from "../../../shared/parsing/tehran-day";

const sign: Record<TransactionKind, -1 | 0 | 1> = {
  income: 1, refund: 1, transfer_in: 1,
  expense: -1, fee: -1, transfer_out: -1, cash_withdrawal: -1, unknown: 0,
};

function movementTime(transaction: Transaction) {
  return transaction.smsObservedAt ?? transaction.occurredAt;
}

export function accountDelta(kind: TransactionKind, amountRial: number) {
  return sign[kind] && Number.isSafeInteger(amountRial) ? amountRial * sign[kind] : null;
}

export function economicFlow(kind: TransactionKind, linked = false) {
  if (kind === "income") return "income";
  if (kind === "refund") return "refund";
  if (kind === "expense" || kind === "fee") return "expense";
  if (kind === "cash_withdrawal") return linked ? "internal" : "expense";
  if (kind === "transfer_in" || kind === "transfer_out") {
    return linked ? "internal" : "unclassified";
  }
  return "unclassified";
}

export function safeNumber(value: bigint) {
  const amount = Number(value);
  return Number.isSafeInteger(amount) ? amount : null;
}

function snapshotSequence(snapshots: AccountSnapshot[], transactions: Transaction[]) {
  const explicitBankTransactions = new Set(snapshots.map((snapshot) => snapshot.sourceTransactionId));
  const parsedSnapshots = transactions.flatMap((item): AccountSnapshot[] =>
    item.accountRef && item.balanceAfterRial !== null && Number.isSafeInteger(item.balanceAfterRial) && !explicitBankTransactions.has(item.id)
      ? [{
          id: item.id,
          accountRef: item.accountRef,
          observedAt: movementTime(item),
          balanceRial: item.balanceAfterRial,
          source: "bank",
          sourceTransactionId: item.id,
          quality: item.dateWasInferred ? "inferred" : "verified",
          note: null,
        }]
      : []);
  return [...snapshots, ...parsedSnapshots].sort((a, b) => a.observedAt.localeCompare(b.observedAt) || a.id.localeCompare(b.id));
}

function movement(
  from: AccountSnapshot,
  to: AccountSnapshot | undefined,
  transactions: Transaction[],
) {
  let total = BigInt(from.balanceRial);
  const transactionIds: string[] = [];
  let through = from.observedAt;
  let uncertain = false;
  for (const transaction of transactions) {
    const time = movementTime(transaction);
    if (time < from.observedAt || (to && time > to.observedAt) || transaction.id === from.sourceTransactionId) continue;
    transactionIds.push(transaction.id);
    if (time > through) through = time;
    const delta = accountDelta(transaction.kind, transaction.amountRial);
    if (time === from.observedAt || (to && time === to.observedAt && transaction.id !== to.sourceTransactionId) || transaction.dateWasInferred || delta === null) {
      uncertain = true;
      continue;
    }
    total += BigInt(delta);
  }
  const amount = safeNumber(total);
  return { amount, through, transactionIds, uncertain: uncertain || amount === null };
}

function ledgerInputs(accountRefs: Set<string>, snapshots: AccountSnapshot[], transactions: Transaction[]) {
  const applicable = transactions.filter((item) => item.status === "verified" && item.accountRef && accountRefs.has(item.accountRef));
  const sequence = snapshotSequence(snapshots.filter((snapshot) => accountRefs.has(snapshot.accountRef)), applicable);
  return { applicable, sequence, verified: sequence.filter((snapshot) => snapshot.quality === "verified") };
}

export function projectAccounts(accounts: Account[], snapshots: AccountSnapshot[], transactions: Transaction[]): AccountProjection {
  const knownIds = new Set(accounts.map((account) => account.id));
  const unassignedTransactionCount = transactions.filter((item) => item.status === "verified" && (!item.accountRef || !knownIds.has(item.accountRef))).length;
  const balances = accounts.map((account): AccountBalance => {
    const { applicable, sequence, verified } = ledgerInputs(accountFamily(accounts, account.id), snapshots, transactions);
    const baseline = verified.at(-1);
    const reported = sequence.at(-1);
    const result = baseline ? movement(baseline, undefined, applicable) : null;
    const tied = baseline && verified.at(-2)?.observedAt === baseline.observedAt;
    return {
      ...account,
      balanceRial: result?.amount ?? null,
      reportedBalanceRial: reported?.balanceRial ?? null,
      asOf: baseline?.observedAt ?? null,
      computedThrough: result?.through ?? null,
      confidence: !result || result.amount === null ? "unknown"
        : result.uncertain || tied || reported?.quality === "inferred" ? "uncertain" : "known",
    };
  });
  const included = balances.filter((item) => item.includeInLiquidity && item.status === "active");
  const known = included.filter((item) => item.confidence === "known");
  return {
    accounts: balances,
    totalRial: known.length ? safeNumber(known.reduce((sum, item) => sum + BigInt(item.balanceRial!), 0n)) : null,
    incompleteAccountIds: included.filter((item) => item.confidence !== "known").map((item) => item.id),
    unassignedTransactionCount,
  };
}

export function reconcileAccount(accountRef: string, snapshots: AccountSnapshot[], transactions: Transaction[], accounts: Account[] = []): ReconciliationCase[] {
  const { applicable, verified } = ledgerInputs(accountFamily(accounts, accountRef), snapshots, transactions);
  return verified.slice(1).flatMap((to, i) => {
    const from = verified[i];
    const result = movement(from, to, applicable);
    const delta = result.amount === null ? null : safeNumber(BigInt(to.balanceRial) - BigInt(result.amount));
    const uncertain = result.uncertain || delta === null || from.observedAt === to.observedAt || transactions.some((item) =>
      item.status === "verified" && !item.accountRef && item.occurredAt >= from.observedAt && item.occurredAt <= to.observedAt);
    if (delta === 0 && !uncertain) return [];
    return [{
      fromSnapshotId: from.id,
      toSnapshotId: to.id,
      from: from.observedAt,
      to: to.observedAt,
      expectedRial: result.amount,
      observedRial: to.balanceRial,
      deltaRial: delta,
      transactionIds: result.transactionIds.sort(),
      confidence: uncertain ? "uncertain" : "known",
    }];
  });
}

export function projectAccountHistory(accounts: Account[], snapshots: AccountSnapshot[], transactions: Transaction[]) {
  const included = accounts.filter((account) => account.includeInLiquidity && account.status === "active");
  return accountClosingSeries(included, snapshots, transactions, false, accounts).flatMap(({ date, totalRial }) =>
    totalRial === null ? [] : [{ date, totalRial }]);
}

export function accountClosingSeries(
  included: Account[],
  snapshots: AccountSnapshot[],
  transactions: Transaction[],
  requireAll = false,
  allAccounts = included,
) {
  if (!included.length) return [];
  const day = (time: string) => formatJalaliDay(tehranJalaliDay(time));
  const days = new Set<string>();
  const changes = included.map((account) => {
    const { applicable, sequence } = ledgerInputs(accountFamily(allAccounts, account.id), snapshots, transactions);
    const events = new Map<string, { transactions: Transaction[]; snapshots: AccountSnapshot[] }>();
    function at(when: string) {
      const current = events.get(when) ?? { transactions: [], snapshots: [] };
      events.set(when, current);
      return current;
    }
    for (const item of applicable) at(movementTime(item)).transactions.push(item);
    for (const item of sequence) at(item.observedAt).snapshots.push(item);
    const series = new Map<string, number | null>();
    let balance: bigint | null = null;
    let uncertain = false;
    let latestReportInferred = false;
    let mostRecentSourceTransactionId: string | null = null;
    for (const [time, event] of [...events].sort(([a], [b]) => a.localeCompare(b))) {
      const verified = event.snapshots.filter((snapshot) => snapshot.quality === "verified");
      const baseline = verified.at(-1);
      if (event.snapshots.length) latestReportInferred = event.snapshots.at(-1)?.quality === "inferred";
      if (baseline) {
        balance = BigInt(baseline.balanceRial);
        mostRecentSourceTransactionId = baseline.sourceTransactionId;
        uncertain = verified.length > 1 || event.transactions.some((item) => item.id !== baseline.sourceTransactionId);
      } else if (balance !== null) {
        for (const item of event.transactions) {
          if (item.id === mostRecentSourceTransactionId) continue;
          const delta = accountDelta(item.kind, item.amountRial);
          if (item.dateWasInferred || delta === null) uncertain = true;
          else balance += BigInt(delta);
        }
      }
      const date = day(time);
      days.add(date);
      series.set(date, balance === null || uncertain || latestReportInferred ? null : safeNumber(balance));
    }
    return series;
  });
  const closing = new Map<number, number>();
  return [...days].sort().map((date) => {
    changes.forEach((series, index) => {
      const amount = series.get(date);
      if (amount === null) closing.delete(index);
      if (amount !== undefined && amount !== null) closing.set(index, amount);
    });
    const complete = closing.size > 0 && (!requireAll || closing.size === included.length);
    const totalRial = complete ? safeNumber([...closing.values()].reduce((sum, amount) => sum + BigInt(amount), 0n)) : null;
    return { date, totalRial };
  });
}

export function accountFamily(accounts: Account[], root: string): Set<string> {
  const children = new Map<string, string[]>();
  for (const item of accounts) {
    if (!item.mergedIntoAccountRef) continue;
    const ids = children.get(item.mergedIntoAccountRef) ?? [];
    ids.push(item.id);
    children.set(item.mergedIntoAccountRef, ids);
  }
  const family = new Set([root]);
  for (const id of family) {
    for (const child of children.get(id) ?? []) family.add(child);
  }
  return family;
}
