import { describe, expect, it } from "vitest";
import type { Account, AccountProjection, TransferLink } from "../shared/contracts/accounts";
import { createApp } from "../src/app";
import { createMemoryStorage } from "../src/infrastructure/storage.memory";

function setup(userId: string) {
  const storage = createMemoryStorage(userId);
  const app = createApp({ storage, config: {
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
});
