import { z } from "zod";

export const AI_PUBLIC_ERROR = "پاسخ‌گویی موقتاً در دسترس نیست. کمی بعد دوباره تلاش کنید.";

// Per-conversation cap on stored chat messages. The composer disables with an
// explanatory notice once a conversation reaches this length; continuing
// requires opening a new conversation. Saves also trim to this window as a
// server-side backstop. All persistence paths are chunked, so this is a
// product decision (token cost per turn), not a D1 constraint.
export const CHAT_HISTORY_LIMIT = 50;

export const chatMessagePartSchema = z.object({ type: z.string() }).loose();

export const chatMessageSchema = z
  .object({
    id: z.string(),
    role: z.enum(["system", "user", "assistant"]),
    parts: z.array(chatMessagePartSchema),
  })
  .loose();

export const MAX_CHAT_TEXT_LENGTH = 2_000;

export const chatRequestSchema = z.strictObject({
  conversationId: z.string().min(1).max(64),
  idempotencyKey: z.uuid(),
  text: z.string().trim().min(1).max(MAX_CHAT_TEXT_LENGTH),
});

export const chatHistoryResponseSchema = z.object({ messages: z.array(chatMessageSchema) });
export const conversationSchema = z.object({ id: z.string(), number: z.number().int().positive() });
export const conversationListResponseSchema = z.object({ conversations: z.array(conversationSchema) });
export const conversationCreateResponseSchema = z.object({ conversation: conversationSchema });
