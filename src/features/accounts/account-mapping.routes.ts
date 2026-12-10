import { accountAliasConfirmationSchema, mergeConfirmationSchema, mergeTargetSchema } from "../../../shared/contracts/accounts";
import type { AccountAlias, AccountMerge } from "../../../shared/contracts/accounts";
import { withLegacyBalances } from "../../../shared/parsing/balance";
import { json, parseJson } from "../../shared/http";
import type { TransactionStorage } from "../transactions/transaction.storage";
import { buildMergePreview, legacyAccountMappings, trustedAliasForTransaction } from "./account-mapping";
import type { AccountStorage } from "./accounts.storage";

export function createAccountMappingRoutes(accounts: AccountStorage, transactions: TransactionStorage) {
  const missing = () => json({ error: "حساب یا شناسه پیدا نشد" }, { status: 404 });
  const conflict = (message: string) => json({ error: message }, { status: 409 });
  return async function accountMappingRoutes(request: Request, path: string): Promise<Response | null> {
    if (path === "/api/accounts/merges" && request.method === "GET") return json({ merges: await accounts.listMerges() });
    if (path === "/api/accounts/mappings" && request.method === "GET") {
      const [verified, aliases] = await Promise.all([transactions.listVerified(), accounts.listAliases()]);
      const mappings = await legacyAccountMappings(verified, aliases);
      return json({
        candidates: mappings.map(({ candidate }) => candidate),
        unresolvedTransactionCount: verified.filter((item) => !item.accountRef).length -
          mappings.reduce((count, item) => count + item.candidate.transactionCount, 0),
      });
    }
    if (path === "/api/accounts/mappings" && request.method === "POST") {
      const input = await parseJson(request, accountAliasConfirmationSchema);
      const [verified, aliases, list] = await Promise.all([transactions.listVerified(), accounts.listAliases(), accounts.list()]);
      const target = list.find((account) => account.id === input.accountRef && account.type === "bank" && account.status === "active");
      if (!target) return missing();
      const existing = aliases.find((item) => item.identifierKey === input.identifierKey);
      if (existing && existing.accountRef !== target.id) return conflict("این شناسه قبلاً به حساب دیگری متصل شده است.");
      const mapping = (await legacyAccountMappings(verified, aliases)).find((item) => item.candidate.identifierKey === input.identifierKey);
      if (!mapping) return existing ? json({ assignedCount: 0, alias: existing }) : missing();
      const { bankId, maskedIdentifier } = mapping.candidate;
      if (target.bankId && target.bankId !== bankId) return conflict("بانک حساب و شناسه باید یکسان باشند.");
      const alias: AccountAlias = existing ?? {
        id: crypto.randomUUID(), accountRef: target.id, bankId, maskedIdentifier, aliasType: "exact_bank_identifier",
        identifierKey: input.identifierKey, createdAt: new Date().toISOString(),
      };
      const assignedCount = await accounts.confirmAlias(alias, mapping.extractedAccountId);
      return assignedCount === null ? conflict("حساب یا اتصال شناسه تغییر کرده است.") : json({ assignedCount, alias });
    }
    const aliasMatch = /^\/api\/enrichment\/([^/]+)\/account-suggestion$/.exec(path);
    if (aliasMatch && request.method === "GET") {
      const [drafts, aliases, list] = await Promise.all([transactions.listDrafts(), accounts.listAliases(), accounts.list()]);
      const draft = drafts.find((item) => item.id === aliasMatch[1]);
      if (!draft) return missing();
      const alias = await trustedAliasForTransaction(draft, aliases);
      return json({ accountRef: list.some((item) => item.id === alias?.accountRef && item.status === "active") ? alias?.accountRef : null });
    }
    const match = /^\/api\/accounts\/([^/]+)\/merge(\/preview)?$/.exec(path);
    if (!match || request.method !== "POST") return null;
    const [, sourceId, previewOnly] = match;
    const input = previewOnly ? await parseJson(request, mergeTargetSchema) : await parseJson(request, mergeConfirmationSchema);
    const [list, snapshots, ledger, links] = await Promise.all([
      accounts.list(), accounts.listSnapshots(), transactions.listVerified(), transactions.listTransferLinks?.(),
    ]);
    const source = list.find((item) => item.id === sourceId);
    const target = list.find((item) => item.id === input.targetAccountRef);
    if (!source || !target) return missing();
    const preview = await buildMergePreview(source, target, list, snapshots, withLegacyBalances(ledger), links ?? []);
    if (previewOnly) return json({ preview });
    if (preview.conflicts.length || !("version" in input) || input.version !== preview.version) {
      return conflict("شرایط یا داده‌های ادغام تغییر کرده است. پیش‌نمایش را دوباره بررسی کنید.");
    }
    const merge: AccountMerge = {
      id: crypto.randomUUID(), sourceAccountRef: source.id, targetAccountRef: target.id, previewVersion: preview.version,
      sourceTransactionCount: preview.sourceTransactionCount, createdAt: new Date().toISOString(),
    };
    return await accounts.merge(merge) ? json({ merge }, { status: 201 }) : conflict("ادغام به‌دلیل تغییر وضعیت حساب انجام نشد.");
  };
}
