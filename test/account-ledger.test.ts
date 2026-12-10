import { describe, expect, it } from "vitest";
import type { Account, AccountSnapshot } from "../shared/contracts/accounts";
import type { Transaction } from "../shared/contracts/transaction";
import { accountDelta, economicFlow, projectAccountHistory, projectAccounts, reconcileAccount } from "../src/features/accounts/ledger";

const date = (day: number) => `2026-01-${String(day).padStart(2, "0")}T00:00:00.000Z`;
const account = (id: string, bankId = "blu"): Account => ({
  id, name: id, bankId, maskedIdentifier: "**1234", type: "bank", currency: "IRR",
  includeInLiquidity: true, status: "active", createdAt: date(1),
});
const snapshot = (accountRef: string, day: number, balanceRial: number): AccountSnapshot => ({
  id: `${accountRef}-${day}`, accountRef, source: "manual", quality: "verified", note: null,
  sourceTransactionId: null, observedAt: date(day), balanceRial,
});
const transaction = (id: string, day: number, amountRial: number, options: Partial<Transaction> = {}): Transaction => ({
  id, amountRial, occurredAt: date(day), kind: "expense", status: "verified", source: "manual", accountRef: "a",
  sourceDateText: null, dateWasInferred: false, bankId: null, accountId: null, balanceAfterRial: null,
  bankDescription: null, userNote: null, categoryId: null, originalMessage: null, ...options,
});

describe("account ledger", () => {
  it("uses explicit account references and leaves ambiguous bank observations unassigned", () => {
    const projection = projectAccounts([account("a"), account("b", "mellat"), account("c")], [
      snapshot("a", 1, 200), snapshot("b", 1, -50),
    ], [
      transaction("first", 2, 10, { accountRef: null, bankId: "blu", accountId: null, balanceAfterRial: 500 }),
      transaction("second", 2, 10, { accountRef: null, bankId: "blu", accountId: null, balanceAfterRial: 300 }),
    ]);
    expect(projection.accounts.map(({ balanceRial }) => balanceRial)).toEqual([200, -50, null]);
    expect(projection).toMatchObject({ totalRial: 150, incompleteAccountIds: ["c"], unassignedTransactionCount: 2 });
  });

  it("computes signed movements separately from economic spending", () => {
    const projection = projectAccounts([account("a"), account("b")], [snapshot("a", 1, 10_000_000), snapshot("b", 1, 5_000_000)], [
      transaction("out", 2, 5_000_000, { kind: "transfer_out" }),
      transaction("in", 2, 5_000_000, { kind: "transfer_in", accountRef: "b" }),
      transaction("fee", 2, 10_000, { kind: "fee" }),
    ]);
    expect(projection.totalRial).toBe(14_990_000);
    expect(economicFlow("transfer_in")).toBe("unclassified");
    expect(economicFlow("transfer_out", true)).toBe("internal");
    expect(economicFlow("cash_withdrawal", true)).toBe("internal");
    expect(economicFlow("fee")).toBe("expense");
    expect(economicFlow("refund")).toBe("refund");
    expect(accountDelta("unknown", 10)).toBeNull();
  });

  it("reconciles from the previous observation and counts a bank snapshot transaction once", () => {
    const snapshots = [snapshot("a", 1, 10_000_000)];
    const bank = transaction("bank", 3, 500_000, { balanceAfterRial: 8_000_000 });
    expect(reconcileAccount("a", snapshots, [bank])).toMatchObject([
      { expectedRial: 9_500_000, deltaRial: -1_500_000, transactionIds: ["bank"], confidence: "known" },
    ]);
    const missing = transaction("missing", 2, 1_500_000);
    expect(reconcileAccount("a", snapshots, [bank, missing])).toEqual([]);
    expect(projectAccounts([account("a")], snapshots, [bank, missing, transaction("later", 4, 500_000)]).accounts[0])
      .toMatchObject({ balanceRial: 7_500_000, reportedBalanceRial: 8_000_000, asOf: date(3), computedThrough: date(4) });
  });

  it("marks tied or inferred movements as uncertain and excludes them from the known total", () => {
    const projection = projectAccounts([account("a"), { ...account("b"), status: "archived" }], [
      snapshot("a", 2, 100), snapshot("b", 1, 999),
    ], [
      transaction("same-time", 2, 10),
      transaction("inferred", 3, 20, { dateWasInferred: true }),
    ]);
    expect(projection.totalRial).toBeNull();
    expect(projection.incompleteAccountIds).toEqual(["a"]);
    expect(projection.accounts[0]).toMatchObject({ balanceRial: 100, confidence: "uncertain" });
    expect(projection.accounts[1]).toMatchObject({ balanceRial: 999, status: "archived" });
  });

  it("uses the same balance for the last chart date and current projection", () => {
    const accounts = [account("a"), account("b")];
    const snapshots = [snapshot("a", 1, 150), snapshot("b", 1, 30)];
    const ledger = [transaction("known-delta", 2, 20), transaction("bank", 3, 5, { balanceAfterRial: 115 })];
    const history = projectAccountHistory(accounts, snapshots, ledger);
    expect(history.map((point) => point.totalRial)).toEqual([180, 160, 145]);
    expect(history.at(-1)?.totalRial).toBe(projectAccounts(accounts, snapshots, ledger).totalRial);
  });
});
