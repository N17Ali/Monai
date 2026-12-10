import { CHAT_HISTORY_LIMIT } from "../shared/contracts/ai";
import { createApp } from "./app";
import { createD1AuthStorage } from "./features/auth/auth.d1";
import { createAuthenticatedApp } from "./features/auth/auth.routes";
import { createAuthService } from "./features/auth/auth.service";
import { createD1ChatAdmission } from "./features/chat/chat.admission";
import { createChatModel } from "./features/chat/model";
import { createD1IosCapture } from "./features/imports/ios-capture.d1";
import { createIosCaptureRoutes, isIosCaptureDeviceRequest } from "./features/imports/ios-capture.routes";
import { createD1AiPrivacy } from "./features/privacy/ai-privacy";
import { createDb } from "./infrastructure/db/client";
import { createD1Storage } from "./infrastructure/storage.d1";
import { apiError, hasSameOrigin, json, privateApiResponse } from "./shared/http";

// Worker adapter: build D1-backed storage, delegate to the shared application,
// and serve static assets for non-API paths. Every feature runs behind the same
// seam as the dev server; only the storage adapter differs.
export default {
  async fetch(request: Request, env: Env) {
    const path = new URL(request.url).pathname;
    if (!path.startsWith("/api/")) return env.ASSETS.fetch(request);
    if (path === "/api/health") return privateApiResponse(json({ ok: true }));
    if ((env.ACCESS_TOKEN_SECRET?.length ?? 0) < 32 || (env.REFRESH_TOKEN_SECRET?.length ?? 0) < 32) {
      return privateApiResponse(json({ error: "احراز هویت پیکربندی نشده است" }, { status: 503 }));
    }
    const db = createDb(env.DB);
    const auth = createAuthService(createD1AuthStorage(db), {
      accessTokenSecret: env.ACCESS_TOKEN_SECRET,
      refreshTokenSecret: env.REFRESH_TOKEN_SECRET,
      secureCookies: true,
    });
    const iosShortcutCapture = env.IOS_SHORTCUT_CAPTURE === "true"
      ? createD1IosCapture(env.DB, async (sessionRequest) => (await auth.authenticate(sessionRequest)).id)
      : undefined;
    if (iosShortcutCapture && isIosCaptureDeviceRequest(request)) {
      if (!hasSameOrigin(request)) return privateApiResponse(json({ error: "مبدأ درخواست مجاز نیست" }, { status: 403 }));
      try {
        const response = await createIosCaptureRoutes(iosShortcutCapture)(request, path);
        return privateApiResponse(response ?? json({ error: "مسیر پیدا نشد" }, { status: 404 }));
      } catch (error) {
        return privateApiResponse(apiError(error));
      }
    }

    const app = createAuthenticatedApp(auth, (userId) => createApp({
      cashflowForecast: env.CASHFLOW_FORECAST === "true",
      categoriesEnabled: env.FEATURE_CATEGORIES === "1",
      accountLedgerEnabled: env.ACCOUNT_LEDGER_ENABLED !== "false",
      iosShortcutCapture,
      storage: createD1Storage(db, userId),
      aiPrivacy: createD1AiPrivacy(env.DB, userId),
      config: {
        aiApiKey: env.GOOGLE_API_KEY,
        chatHistoryLimit: CHAT_HISTORY_LIMIT,
        createChatModel,
        chatGenui: env.CHAT_GENUI === "true",
        admitChat: createD1ChatAdmission(env.DB, userId),
      },
    }));
    return app(request);
  },
};
