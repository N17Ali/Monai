import { convertToModelMessages, generateId, stepCountIs, streamText, type UIMessage } from "ai";
import { chatRequestSchema, AI_PUBLIC_ERROR } from "../../../shared/contracts/ai";
import type { Transaction } from "../../../shared/contracts/transaction";
import type { Category } from "../../../shared/contracts/category";
import { summarizeBalances, withLegacyBalances } from "../../../shared/parsing/balance";
import type { ChatStorage } from "./chat.storage";
import { buildSystemPrompt } from "./system-prompt";
import { createListCategoriesTool, createListNotesTool, createSummarizeTool } from "./summary";

export type ChatModelFactory = (apiKey: string) => Parameters<typeof streamText>[0]["model"];

export type ChatConfig = {
  aiApiKey?: string;
  chatHistoryLimit: number;
  createChatModel: ChatModelFactory;
};

// Chat application module: request handling and the model boundary live behind
// this interface. The storage port is injected so D1 and in-memory share it.
export function createChatRoutes(options: { chat: ChatStorage; config: ChatConfig; loadVerifiedTransactions: () => Promise<Transaction[]>; loadCategories?: () => Promise<Category[]> }) {
  const { chat, config, loadVerifiedTransactions, loadCategories } = options;
  return async function chatRoutes(request: Request, path: string): Promise<Response | null> {
    if (path === "/api/chat/conversations" && request.method === "GET") {
      return Response.json({ conversations: await chat.listConversations() });
    }
    if (path === "/api/chat/conversations" && request.method === "POST") {
      return Response.json({ conversation: await chat.createConversation() }, { status: 201 });
    }
    const conversationMatch = path.match(/^\/api\/chat\/conversations\/([^/]+)$/);
    if (conversationMatch && request.method === "DELETE") {
      await chat.removeConversation(decodeURIComponent(conversationMatch[1]));
      return Response.json({ status: "removed" });
    }
    if (path === "/api/chat/messages" && request.method === "GET") {
      const conversationId = new URL(request.url).searchParams.get("conversationId") ?? "conversation-1";
      return Response.json({ messages: await chat.listMessages(conversationId) });
    }
    if (path !== "/api/chat" || request.method !== "POST") return null;
    if (!config.aiApiKey) return Response.json({ error: "سرویس هوش مصنوعی پیکربندی نشده است" }, { status: 503 });
    const { conversationId, messages } = chatRequestSchema.parse(await request.json());
    const [transactions, categories] = await Promise.all([loadVerifiedTransactions(), loadCategories?.() ?? []]);
    const balances = summarizeBalances(withLegacyBalances(transactions));
    const result = streamText({
      model: config.createChatModel(config.aiApiKey),
      system: buildSystemPrompt(transactions, balances, undefined, !!loadCategories),
      messages: await convertToModelMessages(messages as UIMessage[]),
      // The tools close over the full verified list, so every sum the model
      // reports is computed in code over all transactions — the 100-item
      // context sample is for itemization only. Discovery → summarize → answer
      // fits well inside five steps, with room for one retry on unknown notes.
      tools: {
        summarize_transactions: createSummarizeTool(transactions, loadCategories ? categories : undefined),
        ...(loadCategories ? { list_categories: createListCategoriesTool(categories) } : {}),
        list_notes: createListNotesTool(transactions),
      },
      stopWhen: stepCountIs(5),
    });
    return result.toUIMessageStreamResponse({
      generateMessageId: generateId,
      originalMessages: messages as UIMessage[],
      onError: () => AI_PUBLIC_ERROR,
      onEnd: async ({ messages: finalMessages }) => {
        await chat.saveMessages(conversationId, finalMessages, config.chatHistoryLimit);
      },
    });
  };
}
