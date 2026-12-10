import { createAccountRoutes } from "./features/accounts/accounts.routes";
import { createAccountMappingRoutes } from "./features/accounts/account-mapping.routes";
import { createTransferRoutes } from "./features/accounts/transfers.routes";
import { createTransferEvidenceRoutes } from "./features/accounts/transfer-evidence.routes";
import { createChatRoutes, type ChatConfig } from "./features/chat/chat.routes";
import { createCategoryRoutes } from "./features/categories/category.routes";
import { createEnrichmentRoutes } from "./features/enrichment/enrichment.routes";
import { createForecastModule } from "./features/forecast/routes";
import { createImportRoutes } from "./features/imports/import.routes";
import { createIosCaptureRoutes, type IosCaptureOptions } from "./features/imports/ios-capture.routes";
import { aiPrivacyResponse, type AiPrivacy } from "./features/privacy/ai-privacy";
import { createTransactionRoutes } from "./features/transactions/transaction.routes";
import type { Storage } from "./infrastructure/storage";
import { apiError, hasSameOrigin, json, privateApiResponse } from "./shared/http";

export type AppOptions = {
  cashflowForecast?: boolean;
  forecastClock?: () => Date;
  storage: Storage;
  config: ChatConfig;
  categoriesEnabled?: boolean;
  iosShortcutCapture?: IosCaptureOptions;
  accountLedgerEnabled?: boolean;
  aiPrivacy?: AiPrivacy;
};

// The API's single seam. The Worker adapter and the Vite bridge both call the
// handler this returns, so tests cross exactly the interface that ships. Every
// feature route is a module over the injected Storage port — there is no
// second, dev-only implementation of the routes.
export function createApp(options: AppOptions) {
  const { storage } = options;
  const forecast = options.cashflowForecast && storage.forecast && storage.accounts
    ? createForecastModule(storage.forecast, storage.accounts, storage.transactions, options.forecastClock) : undefined;
  const accountRoutes = storage.accounts && createAccountRoutes(storage.accounts, storage.transactions, options.accountLedgerEnabled);
  const accountMappingRoutes = storage.accounts && createAccountMappingRoutes(storage.accounts, storage.transactions);
  const transferRoutes = storage.accounts && createTransferRoutes(storage.accounts, storage.transactions);
  const transferEvidenceRoutes = storage.accounts && createTransferEvidenceRoutes(storage.accounts, storage.transactions);
  const categories = options.categoriesEnabled === false ? undefined : storage.categories;
  const chatRoutes = createChatRoutes({
    chat: storage.chat,
    config: options.config,
    isAiEnabled: options.aiPrivacy?.isEnabled,
    loadVerifiedTransactions: () => storage.transactions.listVerified(),
    getForecast: forecast?.getForecast,
    loadCategories: categories ? () => categories.list() : undefined,
    accounts: options.accountLedgerEnabled === false ? undefined : storage.accounts,
    loadTransferLinks: storage.transactions.listTransferLinks,
  });
  const transactionRoutes = createTransactionRoutes(storage.transactions, storage.accounts, categories);
  const enrichmentRoutes = createEnrichmentRoutes(storage.transactions, storage.accounts, categories);
  const categoryRoutes = createCategoryRoutes(categories, storage.transactions);
  const importRoutes = createImportRoutes(storage.transactions);
  const iosCaptureRoutes = options.iosShortcutCapture && createIosCaptureRoutes(options.iosShortcutCapture);

  async function route(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (path === "/api/health") return json({ ok: true });
    if (!hasSameOrigin(request)) return json({ error: "مبدأ درخواست مجاز نیست" }, { status: 403 });
    try {
      const captureResponse = await iosCaptureRoutes?.(request, path);
      if (captureResponse) return captureResponse;
      if (request.headers.get("authorization")?.match(/^Bearer monai_ios_/i)) {
        return json({ error: "دسترسی دستگاه محدود به ثبت پیام بانکی است" }, { status: 403 });
      }
      if (path === "/api/settings/ai-privacy" && options.aiPrivacy) {
        return (await aiPrivacyResponse(request, options.aiPrivacy)) ?? json({ error: "روش درخواست مجاز نیست" }, { status: 405 });
      }
      return (
        (await chatRoutes(request, path)) ??
        (await forecast?.handle(request, path)) ??
        (await accountMappingRoutes?.(request, path)) ??
        (await accountRoutes?.(request, path)) ??
        (await transferRoutes?.(request, path)) ??
        (await transferEvidenceRoutes?.(request, path)) ??
        (await transactionRoutes(request, path)) ??
        (await enrichmentRoutes(request, path)) ??
        (await categoryRoutes(request, path)) ??
        (await importRoutes(request, path)) ??
        json({ error: "مسیر پیدا نشد" }, { status: 404 })
      );
    } catch (error) {
      return apiError(error);
    }
  }
  return async function app(request: Request): Promise<Response> {
    return privateApiResponse(await route(request));
  };
}
