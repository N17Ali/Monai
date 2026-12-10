import { describe, expect, it } from "vitest";
import { chatHistoryResponseSchema, chatRequestSchema, MAX_CHAT_TEXT_LENGTH } from "../shared/contracts/ai";

const request = {
  conversationId: "conversation-1",
  idempotencyKey: "4813a7d7-f59f-4efb-9f2b-dd023d72ae33",
  text: "این ماه چقدر خرج کردم؟",
};

describe("chat contracts", () => {
  it("accepts a user turn containing only text and its conversation and request IDs", () => {
    expect(chatRequestSchema.parse(request)).toEqual(request);
  });

  it("requires a bounded non-empty message and a valid request ID", () => {
    expect(chatRequestSchema.safeParse({ ...request, text: " " }).success).toBe(false);
    expect(chatRequestSchema.safeParse({ ...request, text: "الف".repeat(MAX_CHAT_TEXT_LENGTH + 1) }).success).toBe(false);
    expect(chatRequestSchema.safeParse({ ...request, idempotencyKey: "bad-id" }).success).toBe(false);
  });

  it("only accepts the keys in the user turn contract while reading stored history separately", () => {
    expect(chatRequestSchema.safeParse({ ...request, messages: [] }).success).toBe(false);
    expect(chatHistoryResponseSchema.parse({ messages: [] })).toEqual({ messages: [] });
  });
});
