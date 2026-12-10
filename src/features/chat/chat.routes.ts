import { convertToModelMessages, generateId, stepCountIs, streamText, tool, type ToolSet, type UIMessage } from "ai";
import { z } from "zod";
import { forecastDaySchema, type ForecastResult } from "../../../shared/contracts/forecast";
import type { Category } from "../../../shared/contracts/category";
import type { TransferLink } from "../../../shared/contracts/accounts";
import { chatRequestSchema, AI_PUBLIC_ERROR } from "../../../shared/contracts/ai";
import { FINANCIAL_WIDGET_PART, FINANCIAL_WIDGET_TOOL } from "../../../shared/contracts/ai-widget";
import { ApiError } from "../../../shared/contracts/api";
import type { Transaction } from "../../../shared/contracts/transaction";
import { rialToToman, tomanToRial } from "../../../shared/money";
import { formatJalaliDateTime } from "../../../shared/parsing/jalali";
import { withLegacyBalances } from "../../../shared/parsing/balance";
import type { AccountStorage } from "../accounts/accounts.storage";
import { accountClosingSeries, projectAccounts } from "../accounts/ledger";
import { listTransferSuggestions } from "../accounts/transfers.routes";
import { parseJson } from "../../shared/http";
import { createMemoryChatAdmission, type ChatAdmission } from "./chat.admission";
import type { ChatStorage } from "./chat.storage";
import { createAccountBalancesTool, createTransactionItemsTool, minimizeFinancialNote } from "./financial-context";
import { buildSystemPrompt } from "./system-prompt";
import { createListCategoriesTool, createListNotesTool, createSummarizeTool } from "./summary";
import { createFinancialWidgetTool } from "./widgets/financial-widget";

export type ChatModelFactory = (apiKey: string) => Parameters<typeof streamText>[0]["model"];

export type ChatConfig = {
  aiApiKey?: string;
  chatHistoryLimit: number;
  createChatModel: ChatModelFactory;
  admitChat?: ChatAdmission;
  chatGenui?: boolean;
};

// Chat application module: request handling and the model boundary live behind
// this interface. The storage port is injected so D1 and in-memory share it.
export function createChatRoutes(options: {
  chat: ChatStorage;
  config: ChatConfig;
  loadVerifiedTransactions: () => Promise<Transaction[]>;
  isAiEnabled?: () => Promise<boolean>;
  accounts?: AccountStorage;
  loadCategories?: () => Promise<Category[]>;
  loadTransferLinks?: () => Promise<TransferLink[]>;
  getForecast?: (until?: string | null) => Promise<ForecastResult>;
}) {
  const { chat, config, loadVerifiedTransactions } = options;
  const admitChat = config.admitChat ?? createMemoryChatAdmission();
  return async function chatRoutes(request: Request, path: string): Promise<Response | null> {
    if (path === "/api/chat/conversations" && request.method === "GET") {
      return Response.json({ conversations: await chat.listConversations() });
    }
    if (path === "/api/chat/conversations" && request.method === "POST") {
      return Response.json({ conversation: await chat.createConversation() }, { status: 201 });
    }
    const conversationMatch = path.match(/^\/api\/chat\/conversations\/([^/]+)$/);
    if (conversationMatch && request.method === "DELETE") {
      const conversationId = decodeURIComponent(conversationMatch[1]);
      if (!(await chat.hasConversation(conversationId))) throw new ApiError(404, "گفت‌وگو پیدا نشد");
      await chat.removeConversation(conversationId);
      return Response.json({ status: "removed" });
    }
    if (path === "/api/chat/messages" && request.method === "GET") {
      const conversationId = new URL(request.url).searchParams.get("conversationId") ?? "conversation-1";
      if (!conversationId || !(await chat.hasConversation(conversationId))) {
        throw new ApiError(404, "گفت‌وگو پیدا نشد");
      }
      const history = await chat.listMessages(conversationId);
      const messages = config.chatGenui ? history : history.map((message) => ({
        ...message, parts: message.parts.filter((part) => part.type !== FINANCIAL_WIDGET_PART),
      }));
      return Response.json({ messages });
    }
    if (path !== "/api/chat" || request.method !== "POST") return null;
    if (options.isAiEnabled && !(await options.isAiEnabled())) throw new ApiError(403, "هوش مصنوعی در تنظیمات غیرفعال است");
    if (!config.aiApiKey) return Response.json({ error: "سرویس هوش مصنوعی پیکربندی نشده است" }, { status: 503 });
    const { conversationId, idempotencyKey, text } = await parseJson(request, chatRequestSchema, 16 * 1024);
    if (!(await chat.hasConversation(conversationId))) throw new ApiError(404, "گفت‌وگو پیدا نشد");
    const release = await admitChat(idempotencyKey);
    try {
      const history = await chat.listMessages(conversationId);
      if (history.length + 2 > config.chatHistoryLimit) {
        throw new ApiError(409, "ظرفیت گفت‌وگو تکمیل شده است");
      }
      const current: UIMessage = { id: crypto.randomUUID(), role: "user", parts: [{ type: "text", text }] };
      // Older versions accepted client-supplied histories. Only use text
      // context from those rows, never their system roles or tool results.
      const modelHistory = history
        .filter((message) => message.role === "user" || message.role === "assistant")
        .map((message) => ({
          ...message,
          parts: message.parts.filter((part) => part.type === "text" && typeof part.text === "string"),
        }))
        .filter((message) => message.parts.length > 0);
      const messages = [...history, current];
      const [verified, accounts, snapshots, links, categories] = await Promise.all([
        loadVerifiedTransactions(), options.accounts?.list(), options.accounts?.listSnapshots(), options.loadTransferLinks?.(), options.loadCategories?.(),
      ]);
      const observed = withLegacyBalances(verified);
      const projection = accounts?.length ? projectAccounts(accounts, snapshots ?? [], observed) : undefined;
      const linked = new Set(links?.flatMap((link) => [link.outTxId, link.inTxId]));
      const transactions = verified.map((item) => ({ ...item, userNote: minimizeFinancialNote(item.userNote), internalTransfer: linked.has(item.id) }));
      const result = streamText({
        model: config.createChatModel(config.aiApiKey),
        system: buildSystemPrompt(undefined, Boolean(categories)) + (config.chatGenui ? `\nPresentation. For an explicit chart, trend, comparison, metric, or largest-transactions table request, call ${FINANCIAL_WIDGET_TOOL} as the source for that presentation. It calculates the data and renders the widget. Add a brief Persian explanation based on its summary and relay any fallback message. On simple questions use the regular tools and answer in text.` : ""),
        messages: await convertToModelMessages([...modelHistory, current]),
        tools: {
          ...forecastTools(options.getForecast),
          summarize_transactions: createSummarizeTool(transactions, categories),
          ...(categories ? { list_categories: createListCategoriesTool(categories) } : {}),
          list_notes: createListNotesTool(transactions),
          list_transaction_items: createTransactionItemsTool(transactions),
          get_account_balances: createAccountBalancesTool(transactions, projection),
          ...(accounts?.length ? {
            list_transfer_candidates: tool({
              description: "Read possible unconfirmed internal transfer pairs to review in Settings. No writes.",
              inputSchema: z.strictObject({ amountToman: z.number().positive().max(Number.MAX_SAFE_INTEGER / 10).optional() }),
              execute: async ({ amountToman }) => {
                const masked = new Map(accounts.map((item) => [item.id, item.maskedIdentifier ? `••••${item.maskedIdentifier.slice(-4)}` : null]));
                return { candidates: listTransferSuggestions(
                  transactions, accounts, links ?? [], amountToman === undefined ? undefined : tomanToRial(amountToman), 10,
                ).map(({ out, incoming }) => ({
                  from: out.accountRef ? masked.get(out.accountRef) : null,
                  to: incoming.accountRef ? masked.get(incoming.accountRef) : null,
                  amountToman: rialToToman(out.amountRial),
                  sentAt: formatJalaliDateTime(out.occurredAt),
                  receivedAt: formatJalaliDateTime(incoming.occurredAt),
                })) };
              },
            }),
          } : {}),
          ...(config.chatGenui ? { [FINANCIAL_WIDGET_TOOL]: createFinancialWidgetTool(transactions, {
            categories,
            getForecast: options.getForecast,
            getBalanceHistory: accounts?.length ? () => accountClosingSeries(
              accounts.filter((account) => account.status === "active" && account.includeInLiquidity),
              snapshots ?? [], observed, true, accounts,
            ) : undefined,
          }) } : {}),
        },
        maxOutputTokens: 2_048,
        abortSignal: AbortSignal.any([request.signal, AbortSignal.timeout(120_000)]),
        stopWhen: stepCountIs(5),
      });
      return result.toUIMessageStreamResponse({
        generateMessageId: generateId,
        originalMessages: messages,
        onError: () => AI_PUBLIC_ERROR,
        onEnd: async ({ messages: finalMessages, isAborted }) => {
          try {
            if (!isAborted) await chat.saveMessages(conversationId, finalMessages, config.chatHistoryLimit);
          } finally {
            await release();
          }
        },
      });
    } catch (error) {
      await release();
      throw error;
    }
  };
}

function forecastTools(getForecast: ((until?: string | null) => Promise<ForecastResult>) | undefined): ToolSet {
  if (!getForecast) return {};
  const readForecast = tool({
    description: "Read a deterministic cash flow and safe-to-spend estimate in Toman. Dates use YYYY/MM/DD in the Jalali calendar. Respect stated assumptions and uncertainty.",
    inputSchema: z.object({ until: forecastDaySchema.optional() }),
    execute: async ({ until }) => {
      const result = await getForecast(until);
      const toman = (value: number | null) => value === null ? null : rialToToman(value);
      return {
        asOf: result.asOf, horizonEnd: result.horizonEnd, dataQuality: result.dataQuality,
        startingBalanceToman: toman(result.startingBalanceRial),
        safeToSpendToman: toman(result.safeToSpendRial), safeDailyToman: toman(result.safeDailyRial),
        reserveToman: toman(result.reserveRial), minimumBalanceToman: toman(result.minProjectedBalanceRial),
        firstReserveBreachDay: result.firstReserveBreachDay, firstNegativeDay: result.firstNegativeDay,
        warnings: result.warnings, assumptions: result.assumptions,
      };
    },
  });
  return { forecast_cashflow: readForecast, calculate_safe_to_spend: readForecast };
}
