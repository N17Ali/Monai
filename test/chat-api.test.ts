// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { UIMessage } from "ai";
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";
import { CHAT_HISTORY_LIMIT } from "../shared/contracts/ai";
import type { Transaction } from "../shared/contracts/transaction";
import { createApp } from "../src/app";
import { createMemoryStorage } from "../src/infrastructure/storage.memory";

type ModelCall = { prompt: Array<{ role: string; content: unknown }> };
type MockModel = { doStreamCalls: ModelCall[] };

const state = { models: [] as MockModel[] };

function mockModel(): MockModel {
  const model = new MockLanguageModelV4({
    doStream: {
      stream: simulateReadableStream({
        chunks: [
          { type: "text-start", id: "p1" },
          { type: "text-delta", id: "p1", delta: "پاسخ" },
          { type: "text-end", id: "p1" },
          { type: "finish", usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } }, finishReason: "stop" },
        ],
      }),
    },
  }) as unknown as MockModel;
  state.models.push(model);
  return model;
}

function app(transactions: Transaction[] = [], aiApiKey: string | undefined = "test-key", chatHistoryLimit = CHAT_HISTORY_LIMIT) {
  return createApp({
    storage: createMemoryStorage("test-user", transactions),
    config: { aiApiKey, chatHistoryLimit, createChatModel: () => mockModel() },
  });
}

function turn(text: string, conversationId = "conversation-1") {
  return { text, conversationId, idempotencyKey: crypto.randomUUID() };
}

function post(body: unknown): RequestInit {
  return { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } };
}

function call(handler: (request: Request) => Promise<Response>, path: string, init?: RequestInit) {
  return handler(new Request(new URL(path, "http://localhost"), init));
}

// Reading the stream is what fires the chat route's `onEnd` persistence hook.
async function send(handler: (request: Request) => Promise<Response>, body: unknown) {
  const response = await call(handler, "/api/chat", post(body));
  return { response, text: await response.text() };
}

function transaction(occurredAt: string): Transaction {
  return { id: "t1", source: "manual", status: "verified", kind: "expense", amountRial: 1000, occurredAt, sourceDateText: null, dateWasInferred: false, bankId: null, accountId: null, balanceAfterRial: null, bankDescription: null, userNote: "خرید", categoryId: null, originalMessage: null };
}

describe("chat api", () => {
  it("saves streamed turns and serves them back on the history endpoint", async () => {
    const handler = app();
    expect(await (await call(handler, "/api/chat/messages?conversationId=conversation-1")).json()).toEqual({ messages: [] });

    const stream = await send(handler, turn("سلام"));
    expect(stream.response.status).toBe(200);
    expect(stream.response.headers.get("content-type")).toContain("text/event-stream");
    expect(stream.response.headers.get("cache-control")).toBe("private, no-store");
    expect(stream.text).toContain("text-delta");
    expect(stream.text).toContain("پاسخ");

    const saved = (await (await call(handler, "/api/chat/messages?conversationId=conversation-1")).json() as { messages: UIMessage[] }).messages;
    expect(saved.map((item) => item.role)).toEqual(["user", "assistant"]);
    expect(await (await call(handler, "/api/chat/messages")).json()).toEqual({ messages: saved });
    expect(saved[1]?.parts).toEqual([{ type: "step-start" }, { type: "text", text: "پاسخ", state: "done" }]);

    const second = await send(handler, turn("دوباره"));
    expect(second.response.status).toBe(200);
    const grown = (await (await call(handler, "/api/chat/messages?conversationId=conversation-1")).json() as { messages: UIMessage[] }).messages;
    expect(grown.map((item) => item.role)).toEqual(["user", "assistant", "user", "assistant"]);
    expect(grown[1]?.id).toBe(saved[1]?.id);
    expect(state.models.at(-1)?.doStreamCalls[0]?.prompt.map((item) => item.role)).toEqual(["system", "user", "assistant", "user"]);
  });

  it("stops model calls when the conversation reaches its server-side limit", async () => {
    const handler = app([], undefined, 4);
    for (let index = 0; index < 2; index += 1) {
      expect((await send(handler, turn(`سؤال ${index}`))).response.status).toBe(200);
    }
    const modelCalls = state.models.length;
    expect((await send(handler, turn("بعد از ظرفیت"))).response.status).toBe(409);
    expect(state.models).toHaveLength(modelCalls);
    const saved = (await (await call(handler, "/api/chat/messages?conversationId=conversation-1")).json() as { messages: UIMessage[] }).messages;
    expect(saved).toHaveLength(4);
    expect(saved.at(-1)?.role).toBe("assistant");
  });

  it("rejects the chat endpoint without an API key", async () => {
    const response = await call(app([], ""), "/api/chat", post(turn("سلام")));
    expect(response.status).toBe(503);
  });

  it("rejects an invalid chat body with 400", async () => {
    const response = await call(app(), "/api/chat", post({ messages: "not-an-array" }));
    expect(response.status).toBe(400);
  });

  it("leaves financial data out of the system prompt", async () => {
    const handler = app([transaction("2026-09-03T22:34:00.000Z")]);
    const { response } = await send(handler, turn("چه روزی بود؟"));
    expect(response.status).toBe(200);
    const systemMessage = state.models.at(-1)?.doStreamCalls.flatMap((entry) => entry.prompt).find((entry) => entry.role === "system");
    const content = String(systemMessage?.content ?? "");
    expect(content).not.toContain("1405/06/13 02:04");
    expect(content).not.toContain("2026-09-03T22:34:00.000Z");
    expect(content).not.toContain("خرید");
  });

  it("accepts each idempotency key once and limits concurrent streams", async () => {
    const handler = app();
    const first = turn("سلام");
    const response = await call(handler, "/api/chat", post(first));
    expect((await send(handler, first)).response.status).toBe(409);
    expect((await send(handler, turn("پیام همزمان"))).response.status).toBe(429);
    await response.text();
    expect((await send(handler, turn("پیام بعدی"))).response.status).toBe(200);
  });

  it("does not start a model call for a missing conversation", async () => {
    const modelCalls = state.models.length;
    expect((await send(app(), turn("سلام", crypto.randomUUID()))).response.status).toBe(404);
    expect(state.models).toHaveLength(modelCalls);
  });
});

describe("chat conversations", () => {
  it("lists, creates, and removes conversations with stable server numbering", async () => {
    const handler = app();
    expect(await (await call(handler, "/api/chat/conversations")).json()).toEqual({ conversations: [{ id: "conversation-1", number: 1 }] });

    const created = await call(handler, "/api/chat/conversations", { method: "POST" });
    expect(created.status).toBe(201);
    const second = (await created.json() as { conversation: { id: string; number: number } }).conversation;
    expect(second.number).toBe(2);

    const createdAgain = await call(handler, "/api/chat/conversations", { method: "POST" });
    expect((await createdAgain.json() as { conversation: { number: number } }).conversation.number).toBe(3);

    await call(handler, `/api/chat/conversations/${second.id}`, { method: "DELETE" });
    const listed = (await (await call(handler, "/api/chat/conversations")).json() as { conversations: Array<{ number: number }> }).conversations;
    expect(listed.map((item) => item.number)).toEqual([1, 3]);
  });

  it("drops the conversation history when its tab is closed and recreates a fresh default", async () => {
    const handler = app();
    await send(handler, turn("سلام"));
    const before = (await (await call(handler, "/api/chat/messages?conversationId=conversation-1")).json() as { messages: UIMessage[] }).messages;
    expect(before).toHaveLength(2);

    await call(handler, "/api/chat/conversations/conversation-1", { method: "DELETE" });
    expect((await call(handler, "/api/chat/messages?conversationId=conversation-1")).status).toBe(404);
    const { conversations: [replacement] } = await (await call(handler, "/api/chat/conversations")).json() as { conversations: [{ id: string; number: number }] };
    expect(replacement).toEqual({ id: expect.any(String), number: 1 });
    expect(replacement.id).not.toBe("conversation-1");
    expect(await (await call(handler, `/api/chat/messages?conversationId=${replacement.id}`)).json()).toEqual({ messages: [] });
  });
});
