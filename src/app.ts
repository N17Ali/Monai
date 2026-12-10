import { createAccountRoutes } from "./features/accounts/accounts.routes";
import { createAccountMappingRoutes } from "./features/accounts/account-mapping.routes";
import { createTransferRoutes } from "./features/accounts/transfers.routes";
import { createTransferEvidenceRoutes } from "./features/accounts/transfer-evidence.routes";
import { createChatRoutes, type ChatConfig } from "./features/chat/chat.routes";
import { createEnrichmentRoutes } from "./features/enrichment/enrichment.routes";
import { createImportRoutes } from "./features/imports/import.routes";
import { createTransactionRoutes } from "./features/transactions/transaction.routes";
import type { Storage } from "./infrastructure/storage";
import { apiError, json } from "./shared/http";

export type AppOptions = {
  storage: Storage;
  config: ChatConfig;
  accountLedgerEnabled?: boolean;
};

// The API's single seam. The Worker adapter and the Vite bridge both call the
// handler this returns, so tests cross exactly the interface that ships. Every
// feature route is a module over the injected Storage port — there is no
// second, dev-only implementation of the routes.
export function createApp(options: AppOptions) {
  const { storage } = options;
  const accountRoutes = storage.accounts && createAccountRoutes(storage.accounts, storage.transactions, options.accountLedgerEnabled);
  const accountMappingRoutes = storage.accounts && createAccountMappingRoutes(storage.accounts, storage.transactions);
  const transferRoutes = storage.accounts && createTransferRoutes(storage.accounts, storage.transactions);
  const transferEvidenceRoutes = storage.accounts && createTransferEvidenceRoutes(storage.accounts, storage.transactions);
  const chatRoutes = createChatRoutes({
    chat: storage.chat,
    config: options.config,
    loadVerifiedTransactions: () => storage.transactions.listVerified(),
    accounts: options.accountLedgerEnabled === false ? undefined : storage.accounts,
    loadTransferLinks: storage.transactions.listTransferLinks,
  });
  const transactionRoutes = createTransactionRoutes(storage.transactions, storage.accounts);
  const enrichmentRoutes = createEnrichmentRoutes(storage.transactions, storage.accounts);
  const importRoutes = createImportRoutes(storage.transactions);

  return async function app(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (path === "/api/health") return json({ ok: true });
    try {
      return (
        (await chatRoutes(request, path)) ??
        (await accountMappingRoutes?.(request, path)) ??
        (await accountRoutes?.(request, path)) ??
        (await transferRoutes?.(request, path)) ??
        (await transferEvidenceRoutes?.(request, path)) ??
        (await transactionRoutes(request, path)) ??
        (await enrichmentRoutes(request, path)) ??
        (await importRoutes(request, path)) ??
        json({ error: "مسیر پیدا نشد" }, { status: 404 })
      );
    } catch (error) {
      return apiError(error);
    }
  };
}
