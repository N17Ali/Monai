import { CHAT_HISTORY_LIMIT } from "../shared/contracts/ai";
import { createApp } from "./app";
import { createD1ChatAdmission } from "./features/chat/chat.admission";
import { createChatModel } from "./features/chat/model";
import { createDb } from "./infrastructure/db/client";
import { USER_ID } from "./infrastructure/identity";
import { createD1Storage } from "./infrastructure/storage.d1";

// Worker adapter: build D1-backed storage, delegate to the shared application,
// and serve static assets for non-API paths. Every feature runs behind the same
// seam as the dev server; only the storage adapter differs.
export default {
  async fetch(request: Request, env: Env) {
    const path = new URL(request.url).pathname;
    if (!path.startsWith("/api/")) return env.ASSETS.fetch(request);
    const db = createDb(env.DB);
    const app = createApp({
      cashflowForecast: env.CASHFLOW_FORECAST === "true",
      categoriesEnabled: env.FEATURE_CATEGORIES === "1",
      accountLedgerEnabled: env.ACCOUNT_LEDGER_ENABLED !== "false",
      storage: createD1Storage(db, USER_ID),
      config: {
        aiApiKey: env.GOOGLE_API_KEY,
        chatHistoryLimit: CHAT_HISTORY_LIMIT,
        createChatModel,
        chatGenui: env.CHAT_GENUI === "true",
        admitChat: createD1ChatAdmission(env.DB, USER_ID),
      },
    });
    return app(request);
  },
};
