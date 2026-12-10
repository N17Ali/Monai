// @vitest-environment node
import type { LanguageModelV4StreamPart } from "@ai-sdk/provider";
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";
import { describe, expect, it } from "vitest";
import { FINANCIAL_WIDGET_PART, FINANCIAL_WIDGET_TOOL } from "../shared/contracts/ai-widget";
import type { Transaction } from "../shared/contracts/transaction";
import { jalaliToIso } from "../shared/parsing/jalali";
import { createApp } from "../src/app";
import { buildFinancialWidget } from "../src/features/chat/widgets/financial-widget";
import { createMemoryStorage } from "../src/infrastructure/storage.memory";

const range = { fromJalali: "1405/01/02", toJalali: "1405/01/04" };
const spending = { ...range, mode: "spending", groupBy: "kind", chartType: "bar" };
const transaction = (id: string, day: number, amountRial: number, details: Partial<Transaction> = {}): Transaction => ({
  id, source: "manual", status: "verified", kind: "expense", amountRial, occurredAt: jalaliToIso(1405, 1, day, 12),
  sourceDateText: null, dateWasInferred: false, bankId: null, accountId: null, balanceAfterRial: null,
  bankDescription: null, userNote: null, categoryId: null, originalMessage: null, ...details,
});

describe("server financial presentation", () => {
  it("reconciles chart groups with the same verified total and ignores drafts and transfers", () => {
    const result = buildFinancialWidget([
      transaction("expense", 2, 1001), transaction("fee", 3, 202, { kind: "fee" }),
      transaction("draft", 4, 5000, { status: "needs_review" }), transaction("transfer", 3, 2000, { kind: "transfer_out" }),
    ], spending);
    expect(result.summary).toEqual({ totalRial: 1203, count: 2 });
    expect(result.widget).toMatchObject({ type: "bar", points: [{ label: "هزینه", values: [1001] }, { label: "کارمزد", values: [202] }] });
  });

  it("keeps missing balance days null and validates comparison windows", () => {
    const balance = buildFinancialWidget([
      transaction("opening", 2, 100, { balanceAfterRial: 1000 }), transaction("closing", 4, 100, { balanceAfterRial: 900 }),
    ], { ...range, mode: "balance" });
    expect(balance.widget).toMatchObject({ points: [
      { label: "1405/01/02", values: [1000] }, { label: "1405/01/03", values: [null] }, { label: "1405/01/04", values: [900] },
    ] });
    const periods = { mode: "compare", fromJalali: "1405/01/03", toJalali: "1405/01/04", previousFromJalali: "1405/01/01", previousToJalali: "1405/01/02" };
    const transactions = [transaction("previous", 1, 200), transaction("current", 4, 700)];
    expect(buildFinancialWidget(transactions, periods).summary).toMatchObject({ totalRial: 700, comparisonTotalRial: 200, deltaRial: 500 });
    expect(buildFinancialWidget(transactions, { ...periods, previousToJalali: "1405/01/03" }).widget).toBeNull();
    expect(buildFinancialWidget(transactions, { ...spending, fromJalali: "1405/07/31" }).widget).toBeNull();
  });

  it("streams a model-requested widget, only sends its summary to the model, and reloads the snapshot", async () => {
    const usage = {
      inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
      outputTokens: { total: 1, text: 1, reasoning: undefined },
    };
    const first: LanguageModelV4StreamPart[] = [
      { type: "tool-call", toolCallId: "tool-1", toolName: FINANCIAL_WIDGET_TOOL, input: JSON.stringify(spending) },
      { type: "finish", finishReason: { unified: "tool-calls", raw: undefined }, usage },
    ];
    const second: LanguageModelV4StreamPart[] = [
      { type: "text-start", id: "text-1" }, { type: "text-delta", id: "text-1", delta: "نمودار هزینه‌ها" },
      { type: "text-end", id: "text-1" }, { type: "finish", finishReason: { unified: "stop", raw: undefined }, usage },
    ];
    const model = new MockLanguageModelV4({ doStream: [first, second].map((chunks) => ({ stream: simulateReadableStream({ chunks }) })) });
    const storage = createMemoryStorage("owner", [transaction("verified", 3, 500)]);
    const config = { aiApiKey: "fake", chatHistoryLimit: 50, createChatModel: () => model };
    const app = createApp({ storage, config: { ...config, chatGenui: true } });
    const turn = await app(new Request("https://monai.test/api/chat", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ conversationId: "conversation-1", text: "نمودار هزینه‌ها", idempotencyKey: crypto.randomUUID() }),
    }));
    expect(turn.status).toBe(200);
    expect(await turn.text()).toContain("tool-output-available");
    expect(model.doStreamCalls).toHaveLength(2);
    const followupPrompt = JSON.stringify(model.doStreamCalls[1].prompt);
    expect(followupPrompt).toContain('"totalToman":50');
    expect(followupPrompt).not.toContain('"queryId"');

    const request = new Request("https://monai.test/api/chat/messages?conversationId=conversation-1");
    const history = await (await app(request)).json();
    expect(history.messages[1].parts).toEqual(expect.arrayContaining([expect.objectContaining({
      type: FINANCIAL_WIDGET_PART, state: "output-available", output: expect.objectContaining({ widget: expect.objectContaining({ type: "bar" }) }),
    })]));
    expect(await (await app(new Request("https://monai.test/api/chat/messages"))).json()).toEqual(history);
    const disabled = createApp({ storage, config });
    expect(JSON.stringify(await (await disabled(request)).json())).not.toContain(FINANCIAL_WIDGET_PART);
    expect((await storage.chat.listMessages("conversation-1"))[1].parts.some((part) => part.type === FINANCIAL_WIDGET_PART)).toBe(true);
  });
});
