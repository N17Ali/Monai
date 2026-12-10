import { describe, expect, it } from "vitest";
import type { Account, AccountMappingCandidate, AccountMergePreview, AccountProjection, ReviewedReconciliationCase, TransferLink } from "../shared/contracts/accounts";
import type { Transaction } from "../shared/contracts/transaction";
import { createApp } from "../src/app";
import { listTransferSuggestions } from "../src/features/accounts/transfers.routes";
import { createMemoryStorage } from "../src/infrastructure/storage.memory";

function setup(userId: string, seed: Transaction[] = [], accountLedgerEnabled = true) {
  const storage = createMemoryStorage(userId, seed);
  const app = createApp({ storage, accountLedgerEnabled, config: {
    chatHistoryLimit: 20,
    createChatModel: () => { throw new Error("Chat model is outside the account tests"); },
  } });
  const send = (path: string, method = "GET", data?: object) => app(new Request(`https://test.local/api${path}`, {
    method, headers: { "content-type": "application/json" }, body: data && JSON.stringify(data),
  }));
  return { send, storage };
}

const opening = { observedAt: "2026-01-01T10:00:00.000Z", balanceRial: 10_000_000 };
const occurredAt = "2026-01-02T10:00:00.000Z";
const accountInput = { name: "Bank", type: "bank", bankId: "blu", maskedIdentifier: "**1234", includeInLiquidity: true, opening };

describe("accounts and transfers HTTP", () => {
  it("creates an opening balance, posts verified deltas and archives without erasing history", async () => {
    const { send } = setup("account-one");
    const created = await send("/accounts", "POST", accountInput);
    expect(created.status).toBe(201);
    const { account } = await created.json() as { account: Account };
    const expense = await send("/transactions/manual", "POST", { accountRef: account.id, kind: "expense", occurredAt, amountToman: 50_000, note: "" });
    expect(expense.status).toBe(201);
    const list = await (await send("/accounts")).json() as AccountProjection;
    expect(list.accounts[0]).toMatchObject({ balanceRial: 9_500_000, reportedBalanceRial: 10_000_000, computedThrough: occurredAt });
    expect((await send(`/accounts/${account.id}`, "PATCH", { status: "archived" })).status).toBe(200);
    expect((await send("/transactions/manual", "POST", { accountRef: account.id, kind: "expense", occurredAt, amountToman: 1, note: "" })).status).toBe(400);
    const archived = await (await send("/accounts")).json() as AccountProjection;
    expect(archived.totalRial).toBeNull();
    expect(archived.accounts[0]).toMatchObject({ balanceRial: 9_500_000 });
    expect((await send(`/accounts/${account.id}`, "DELETE")).status).toBe(404);
  });

  it("scopes writes and account details to the current user", async () => {
    const owner = setup("owner");
    const stranger = setup("stranger");
    const { account } = await (await owner.send("/accounts", "POST", accountInput)).json() as { account: Account };
    expect((await stranger.send(`/accounts/${account.id}`, "PATCH", { name: "Wrong account" })).status).toBe(404);
    expect((await stranger.send(`/accounts/${account.id}/reconciliation`)).status).toBe(404);
    expect((await stranger.send("/transactions/manual", "POST", { accountRef: account.id, kind: "expense", occurredAt, amountToman: 1, note: "" })).status).toBe(400);
  });

  it("writes both transfer legs and a separate fee, detaches on edit, and allows one concurrent match", async () => {
    const { send, storage } = setup("transfer");
    async function createAccount(name: string) {
      return (await (await send("/accounts", "POST", { ...accountInput, name })).json() as { account: Account }).account.id;
    }
    const from = await createAccount("From");
    const to = await createAccount("To");
    const transfer = await send("/transfers", "POST", { fromAccountRef: from, toAccountRef: to, occurredAt, amountRial: 5_000_000, feeRial: 10_000 });
    expect(transfer.status).toBe(201);
    const { link } = await transfer.json() as { link: TransferLink };
    expect((await storage.transactions.listVerified()).map((item) => item.kind).sort()).toEqual(["fee", "transfer_in", "transfer_out"]);
    expect(await (await send("/accounts")).json()).toMatchObject({ totalRial: 19_990_000 });
    expect((await send(`/transfers/${link.id}/link`, "DELETE")).status).toBe(200);
    const ledger = await storage.transactions.listVerified();
    const accounts = await storage.accounts!.list();
    expect(listTransferSuggestions(ledger, accounts, [link], 5_000_000, 10)).toEqual([]);
    expect(listTransferSuggestions(ledger, accounts, [], 5_000_000, 10)).toMatchObject([
      { out: { id: link.outTxId }, incoming: { id: link.inTxId } },
    ]);
    const query = await send(`/transfers/match?outTxId=${link.outTxId}`);
    expect(await query.json()).toMatchObject({ candidates: [{ inTxId: link.inTxId }] });
    const match = { inTxId: link.inTxId, outTxId: link.outTxId };
    const responses = await Promise.all([send("/transfers/match", "POST", match), send("/transfers/match", "POST", match)]);
    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
    expect((await send(`/transactions/${link.outTxId}`, "PATCH", {
      accountRef: from, kind: "transfer_out", occurredAt, amountToman: 100_000, note: "",
    })).status).toBe(200);
    expect(await storage.transactions.listTransferLinks?.()).toEqual([]);
  });

  it("uses a matched SMS as balance evidence without recording a second ledger movement", async () => {
    const { send, storage } = setup("transfer-evidence");
    const from = (await (await send("/accounts", "POST", accountInput)).json() as { account: Account }).account.id;
    const to = (await (await send("/accounts", "POST", { ...accountInput, name: "Savings" })).json() as { account: Account }).account.id;
    const transfer = await send("/transfers", "POST", { fromAccountRef: from, toAccountRef: to, occurredAt, amountRial: 500_000 });
    const { link } = await transfer.json() as { link: TransferLink };
    const observed = "2026-01-02T09:59:30.000Z";
    const draft = {
      id: "bank-sms", source: "clipboard", kind: "expense", amountRial: 500_000,
      occurredAt: observed, sourceDateText: "1404/10/12", dateWasInferred: false,
      bankId: "blu", accountId: "1234", balanceAfterRial: 9_700_000,
      originalMessage: "bank message", fingerprint: "bank-sms-unique", extractionMeta: "{}",
    } as const;
    await storage.transactions.createDraft(draft);
    await storage.transactions.createDraft({ ...draft, id: "another-sms", fingerprint: "other-sms" });
    const path = `/enrichment/${draft.id}/transfer-match`;
    const candidates = await send(`${path}?accountRef=${from}`);
    expect(await candidates.json()).toMatchObject({ candidates: [{ id: link.outTxId }] });
    const wrongAccount = await send(path, "POST", { accountRef: to, legId: link.outTxId });
    expect(wrongAccount.status).toBe(409);
    const attachments = await Promise.all([
      send(path, "POST", { accountRef: from, legId: link.outTxId }),
      send("/enrichment/another-sms/transfer-match", "POST", { accountRef: from, legId: link.outTxId }),
    ]);
    expect(attachments.map((response) => response.status).sort()).toEqual([200, 409]);
    expect((await storage.transactions.listVerified()).map((item) => item.id).sort()).toEqual([link.inTxId, link.outTxId].sort());
    const projection = await (await send("/accounts?history")).json() as AccountProjection;
    expect(projection.accounts.find((account) => account.id === from)).toMatchObject({
      balanceRial: 9_700_000, reportedBalanceRial: 9_700_000, asOf: observed, confidence: "known",
    });
    expect(projection.totalRial).toBe(20_200_000);
    expect(projection.history?.at(-1)?.totalRial).toBe(projection.totalRial);
    expect(await (await send(`/accounts/${from}/reconciliation`)).json()).toMatchObject({
      cases: [{ expectedRial: 9_500_000, deltaRial: 200_000, confidence: "known" }],
    });
    expect(await storage.transactions.createDraft({ ...draft, id: "duplicate" })).toEqual({ status: "duplicate" });
    await send(`/transactions/${link.outTxId}`, "PATCH", { accountRef: from, kind: "transfer_out", occurredAt, amountToman: 10, note: "" });
    expect(await storage.transactions.listDrafts()).toHaveLength(2);
    expect((await storage.transactions.listVerified()).find((item) => item.id === link.outTxId)?.balanceAfterRial).toBeNull();
  });

  it("persists reconciliation review and requires a fresh version after ledger changes", async () => {
    const { send } = setup("reconciliation-review");
    const { account } = await (await send("/accounts", "POST", accountInput)).json() as { account: Account };
    const path = `/accounts/${account.id}/reconciliation`;
    await send(`/accounts/${account.id}/snapshots`, "POST", { observedAt: occurredAt, balanceRial: 8_000_000, source: "manual", note: "Bank statement" });
    const list = async () => (await (await send(path)).json() as { cases: ReviewedReconciliationCase[] }).cases;
    const [item] = await list();
    const review = { fromSnapshotId: item.fromSnapshotId, toSnapshotId: item.toSnapshotId, caseVersion: item.caseVersion, status: "deferred", note: "Waiting for statement" };
    expect((await send(path, "PATCH", review)).status).toBe(200);
    expect((await list())[0].review).toMatchObject({ status: "deferred", note: "Waiting for statement" });
    await send("/transactions/manual", "POST", { accountRef: account.id, kind: "expense", amountToman: 100_000, occurredAt: "2026-01-02T09:00:00.000Z", note: "" });
    expect((await list())[0]).toMatchObject({ deltaRial: -1_000_000, review: null });
    expect((await send(path, "PATCH", { ...review, status: "resolved" })).status).toBe(409);
  });

  it("archives a confirmed merge atomically, records its audit, and keeps both ledgers for history", async () => {
    const { send, storage } = setup("account-merge");
    const from = (await (await send("/accounts", "POST", { ...accountInput, opening: undefined })).json() as { account: Account }).account.id;
    const to = (await (await send("/accounts", "POST", { ...accountInput, name: "Original" })).json() as { account: Account }).account.id;
    const path = `/accounts/${from}/merge`;
    const preview = async () => ((await (await send(`${path}/preview`, "POST", { targetAccountRef: to })).json()).preview as AccountMergePreview);
    const first = await preview();
    expect(first).toMatchObject({ projectedBalanceRial: 10_000_000, conflicts: [] });
    expect((await send(path, "POST", { targetAccountRef: to, version: first.version })).status).toBe(400);
    await send("/transactions/manual", "POST", { accountRef: from, kind: "expense", occurredAt, amountToman: 50_000, note: "" });
    expect((await send(path, "POST", { targetAccountRef: to, version: first.version, confirmed: true })).status).toBe(409);
    const latest = await preview();
    expect(latest).toMatchObject({ sourceTransactionCount: 1, projectedBalanceRial: 9_500_000 });
    const results = await Promise.all([1, 2].map(() => send(path, "POST", { targetAccountRef: to, version: latest.version, confirmed: true })));
    expect(results.map((result) => result.status).sort()).toEqual([201, 409]);
    const data = await (await send("/accounts?history")).json() as AccountProjection;
    expect(data.accounts.find((account) => account.id === from)).toMatchObject({ status: "archived", mergedIntoAccountRef: to });
    expect(data.totalRial).toBe(9_500_000);
    expect(data.history?.at(-1)?.totalRial).toBe(9_500_000);
    expect((await storage.transactions.listVerified())[0].accountRef).toBe(from);
    expect((await send(`/accounts/${from}`, "PATCH", { status: "active" })).status).toBe(404);
    expect(await (await send("/accounts/merges")).json()).toMatchObject({ merges: [
      { sourceAccountRef: from, targetAccountRef: to, previewVersion: latest.version, sourceTransactionCount: 1 },
    ] });
  });

  it("rejects a merge that would fold an active transfer into one account", async () => {
    const { send } = setup("linked-account-merge");
    const from = (await (await send("/accounts", "POST", accountInput)).json() as { account: Account }).account.id;
    const to = (await (await send("/accounts", "POST", { ...accountInput, name: "Destination" })).json() as { account: Account }).account.id;
    expect((await send("/transfers", "POST", { fromAccountRef: from, toAccountRef: to, occurredAt, amountRial: 500_000 })).status).toBe(201);
    const path = `/accounts/${from}/merge`;
    const { preview } = await (await send(`${path}/preview`, "POST", { targetAccountRef: to })).json() as { preview: AccountMergePreview };
    expect(preview.conflicts).toContain("linked_transfer");
    expect((await send(path, "POST", { targetAccountRef: to, version: preview.version, confirmed: true })).status).toBe(409);
  });

  it("backfills only the confirmed exact bank alias and preserves bindings with the rollback flag off", async () => {
    const identifier = "495501112345";
    const transaction = (id: string, bankId: string | null, accountId: string | null): Transaction => ({
      id, source: "clipboard", status: "verified", kind: "expense", amountRial: 500_000, occurredAt,
      sourceDateText: null, dateWasInferred: false, bankId, accountId, balanceAfterRial: null,
      bankDescription: null, userNote: null, categoryId: null, originalMessage: null,
    });
    const { send, storage } = setup("legacy-aliases", [
      transaction("blu-1", "blu", identifier), transaction("blu-2", "blu", identifier),
      transaction("other", "mellat", identifier), transaction("unknown", "blu", null), transaction("short", "blu", "2345"),
    ], false);
    const { account } = await (await send("/accounts", "POST", accountInput)).json() as { account: Account };
    const mappings = await (await send("/accounts/mappings")).json() as { candidates: AccountMappingCandidate[]; unresolvedTransactionCount: number };
    expect(mappings.unresolvedTransactionCount).toBe(2);
    expect(mappings.candidates).toHaveLength(2);
    expect(JSON.stringify(mappings)).not.toContain(identifier);
    const alias = mappings.candidates.find((item) => item.bankId === "blu")!;
    const body = { accountRef: account.id, identifierKey: alias.identifierKey };
    expect(await (await send("/accounts/mappings", "POST", body)).json()).toMatchObject({ assignedCount: 2 });
    expect(await (await send("/accounts/mappings", "POST", body)).json()).toMatchObject({ assignedCount: 0 });
    expect((await storage.transactions.listVerified()).filter((item) => item.accountRef).map((item) => item.id).sort()).toEqual(["blu-1", "blu-2"]);
    await storage.transactions.createDraft({
      id: "legacy-assignment", source: "clipboard", kind: "expense", amountRial: 500_000,
      occurredAt, sourceDateText: null, dateWasInferred: false, bankId: "blu", accountId: identifier,
      balanceAfterRial: null, originalMessage: "bank message", fingerprint: "alias-fingerprint", extractionMeta: "{}",
    });
    expect(await (await send("/enrichment/legacy-assignment/account-suggestion")).json()).toEqual({ accountRef: account.id });
    expect(await (await send("/accounts?comparison")).json()).toMatchObject({
      ledgerEnabled: false, totalRial: 9_000_000, unassignedTransactionCount: 3, comparison: { ledgerTotalRial: 9_000_000 },
    });
  });
});
