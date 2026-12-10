import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import { CHAT_HISTORY_LIMIT } from "../shared/contracts/ai";
import { createApp } from "../src/app";
import { createChatModel } from "../src/features/chat/model";
import { createMemoryDeviceStorage } from "../src/features/imports/ios-device.memory";
import { USER_ID } from "../src/infrastructure/identity";
import { createMemoryStorage } from "../src/infrastructure/storage.memory";

async function readText(request: IncomingMessage) {
  let value = "";
  for await (const chunk of request) value += chunk;
  return value;
}

async function toWebRequest(request: IncomingMessage): Promise<Request> {
  const method = request.method ?? "GET";
  const headers = new Headers();
  for (const [key, value] of Object.entries(request.headers ?? {})) {
    if (value) headers.set(key, Array.isArray(value) ? value.join(", ") : value);
  }
  const body = method === "GET" || method === "HEAD" ? undefined : await readText(request);
  const origin = `http://${headers.get("host") ?? "localhost"}`;
  return new Request(new URL(request.url ?? "/", origin), { method, headers, body });
}

async function pipeWebResponse(webResponse: Response, response: ServerResponse) {
  response.statusCode = webResponse.status;
  webResponse.headers.forEach((value, key) => response.setHeader(key, value));
  if (!webResponse.body) return response.end();
  const reader = webResponse.body.getReader();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    response.write(Buffer.from(value));
  }
  response.end();
}

// Vite dev bridge: the same application the Worker serves, over in-memory
// storage. There is no separate dev route implementation to keep in sync.
export function devApi(options: { aiApiKey?: string; chatGenui?: boolean; iosShortcutCapture?: boolean }): Plugin {
  return {
    name: "monai-dev-api",
    configureServer(server) {
      const storage = createMemoryStorage(USER_ID);
      const host = server.config?.server.host;
      const loopback = host === "127.0.0.1" || host === "localhost";
      const app = createApp({
        cashflowForecast: true,
        accountLedgerEnabled: process.env.ACCOUNT_LEDGER_ENABLED !== "false",
        storage,
        config: { aiApiKey: options.aiApiKey, chatGenui: options.chatGenui, chatHistoryLimit: CHAT_HISTORY_LIMIT, createChatModel },
        iosShortcutCapture: options.iosShortcutCapture && loopback ? {
          devices: createMemoryDeviceStorage(),
          transactionsForOwner: () => storage.transactions,
          authenticateSession: async (request) => {
            const host = new URL(request.url).hostname;
            return host === "localhost" || host === "127.0.0.1" ? USER_ID : null;
          },
        } : undefined,
      });
      server.middlewares.use(async (request, response, next) => {
        if (!request.url?.startsWith("/api/")) return next();
        try {
          return pipeWebResponse(await app(await toWebRequest(request)), response);
        } catch {
          response.statusCode = 500;
          response.setHeader("content-type", "application/json; charset=utf-8");
          response.end(JSON.stringify({ error: "خطای داخلی سرور" }));
        }
      });
    },
  };
}
