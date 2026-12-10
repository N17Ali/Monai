import type { Account, AccountAlias, AccountMappingCandidate, AccountMergePreview, AccountSnapshot, TransferLink } from "../../../shared/contracts/accounts";
import type { Transaction } from "../../../shared/contracts/transaction";
import { accountFamily, projectAccounts } from "./ledger";

async function digest(value: unknown) {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(value))));
  return Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function legacyAccountMappings(transactions: Transaction[], aliases: AccountAlias[]) {
  const groups = new Map<string, { bankId: string; accountId: string; count: number }>();
  for (const { status, bankId, accountId, accountRef } of transactions) {
    if (status !== "verified" || accountRef || !bankId || !accountId || !/^\d{7,24}$/.test(accountId)) continue;
    const key = JSON.stringify([bankId, accountId]);
    const group = groups.get(key) ?? { bankId, accountId, count: 0 };
    group.count += 1;
    groups.set(key, group);
  }
  const aliasByKey = new Map(aliases.map((entry) => [entry.identifierKey, entry]));
  return Promise.all([...groups.entries()].map(async ([key, group]) => {
    const identifierKey = await digest(key);
    const candidate: AccountMappingCandidate = {
      identifierKey,
      bankId: group.bankId,
      maskedIdentifier: `••••${group.accountId.slice(-4)}`,
      transactionCount: group.count,
      accountRef: aliasByKey.get(identifierKey)?.accountRef ?? null,
    };
    return { candidate, extractedAccountId: group.accountId };
  }));
}

export async function trustedAliasForTransaction(transaction: Transaction, aliases: AccountAlias[]) {
  const { bankId, accountId } = transaction;
  if (!bankId || !accountId || !/^\d{7,24}$/.test(accountId)) return undefined;
  const key = await digest(JSON.stringify([bankId, accountId]));
  return aliases.find((alias) => alias.bankId === bankId && alias.identifierKey === key);
}

export async function buildMergePreview(
  source: Account,
  target: Account,
  accounts: Account[],
  snapshots: AccountSnapshot[],
  transactions: Transaction[],
  links: TransferLink[],
): Promise<AccountMergePreview> {
  const sourceIds = accountFamily(accounts, source.id);
  const targetIds = accountFamily(accounts, target.id);
  const conflicts: AccountMergePreview["conflicts"] = [];
  if (source.id === target.id || source.status !== "active" || target.status !== "active" ||
      source.type !== target.type || (source.bankId && target.bankId && source.bankId !== target.bankId)) {
    conflicts.push("incompatible_accounts");
  }
  const related = transactions.filter((item) => item.accountRef && (sourceIds.has(item.accountRef) || targetIds.has(item.accountRef)));
  const refs = new Map(related.map((item) => [item.id, item.accountRef]));
  if (links.some((item) => {
    const from = refs.get(item.outTxId);
    const to = refs.get(item.inTxId);
    return from && to && ((sourceIds.has(from) && targetIds.has(to)) || (targetIds.has(from) && sourceIds.has(to)));
  })) conflicts.push("linked_transfer");
  const projection = conflicts.length ? null : projectAccounts(accounts.map((item) => item.id === source.id
    ? { ...item, status: "archived", mergedIntoAccountRef: target.id } : item), snapshots, transactions);
  const summary = {
    sourceAccountRef: source.id,
    targetAccountRef: target.id,
    sourceTransactionCount: related.filter((item) => item.accountRef && sourceIds.has(item.accountRef)).length,
    projectedBalanceRial: projection?.accounts.find((item) => item.id === target.id)?.balanceRial ?? null,
    projectedTotalRial: projection?.totalRial ?? null,
    conflicts,
  };
  const ledger = related.map(({ id, accountRef, kind, occurredAt, amountRial, balanceAfterRial, smsObservedAt, dateWasInferred }) =>
    [id, accountRef, kind, occurredAt, amountRial, balanceAfterRial, smsObservedAt, dateWasInferred]).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  const observations = snapshots.filter((item) => sourceIds.has(item.accountRef) || targetIds.has(item.accountRef))
    .map(({ id, accountRef, observedAt, balanceRial, source, quality }) => [id, accountRef, observedAt, balanceRial, source, quality])
    .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  return { ...summary, version: await digest([source, target, summary, ledger, observations]) };
}
