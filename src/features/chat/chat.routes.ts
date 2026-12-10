import { convertToModelMessages, generateId, stepCountIs, streamText, tool, type ToolSet, type UIMessage } from "ai";
import { z } from "zod";
import { forecastDaySchema, type ForecastResult } from "../../../shared/contracts/forecast";
import type { TransferLink } from "../../../shared/contracts/accounts";
import { chatRequestSchema, AI_PUBLIC_ERROR } from "../../../shared/contracts/ai";
import type { Transaction } from "../../../shared/contracts/transaction";
import { summarizeBalances, withLegacyBalances } from "../../../shared/parsing/balance";
import type { AccountStorage } from "../accounts/accounts.storage";
import { projectAccounts } from "../accounts/ledger";
import type { ChatStorage } from "./chat.storage";
import { accountBalancesForChat, buildSystemPrompt } from "./system-prompt";
import { createListNotesTool, createSummarizeTool } from "./summary";

export type ChatModelFactory = (apiKey: string) => Parameters<typeof streamText>[0]["model"];

export type ChatConfig = {
  aiApiKey?: string;
  chatHistoryLimit: number;
  createChatModel: ChatModelFactory;
};

// Chat application module: request handling and the model boundary live behind
// this interface. The storage port is injected so D1 and in-memory share it.
export function createChatRoutes(options: {
  chat: ChatStorage;
  config: ChatConfig;
  loadVerifiedTransactions: () => Promise<Transaction[]>;
  accounts?: AccountStorage;
  loadTransferLinks?: () => Promise<TransferLink[]>;
  getForecast?: (until?: string | null) => Promise<ForecastResult>;
}) {
  const { chat, config, loadVerifiedTransactions } = options;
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
    const transactions = await loadVerifiedTransactions();
    const observed = withLegacyBalances(transactions);
    const [accounts, snapshots, links] = await Promise.all([options.accounts?.list(), options.accounts?.listSnapshots(), options.loadTransferLinks?.()]);
    const projection = accounts?.length ? projectAccounts(accounts, snapshots ?? [], observed) : undefined;
    const balances = summarizeBalances(observed);
    const linked = new Set(links?.flatMap((link) => [link.outTxId, link.inTxId]));
    const economicTransactions = transactions.map((item) => ({ ...item, internalTransfer: linked.has(item.id) }));
    const result = streamText({
      model: config.createChatModel(config.aiApiKey),
      system: buildSystemPrompt(economicTransactions, balances, undefined, projection),
      messages: await convertToModelMessages(messages as UIMessage[]),
      // The tools close over the full verified list, so every sum the model
      // reports is computed in code over all transactions — the 100-item
      // context sample is for itemization only. Discovery → summarize → answer
      // fits well inside five steps, with room for one retry on unknown notes.
      tools: {
        ...forecastTools(options.getForecast),
        summarize_transactions: createSummarizeTool(economicTransactions),
        list_notes: createListNotesTool(economicTransactions),
        ...(projection ? {
          get_account_balances: tool({
            description: "Read calculated account balances, reported balances, freshness, and uncertainty. All amounts are in Toman.",
            inputSchema: z.object({}),
            execute: async () => accountBalancesForChat(projection),
          }),
        } : {}),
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

function forecastTools(getForecast: ((until?: string | null) => Promise<ForecastResult>) | undefined): ToolSet {
  if (!getForecast) return {};
  const readForecast = tool({
    description: "Read a deterministic cash flow and safe-to-spend estimate in Iranian rial. Dates use YYYY/MM/DD in the Jalali calendar. Respect stated assumptions and uncertainty.",
    inputSchema: z.object({ until: forecastDaySchema.optional() }),
    execute: ({ until }) => getForecast(until),
  });
  return { forecast_cashflow: readForecast, calculate_safe_to_spend: readForecast };
}
