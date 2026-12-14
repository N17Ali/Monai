import type { TransferLink } from "../../../shared/contracts/accounts";
import type { Transaction } from "../../../shared/contracts/transaction";
import { transferSmsMatches } from "../accounts/transfer-evidence";
import { categoryTypeFor } from "../../../shared/contracts/category";
import { bulkCandidates, bulkLifetimeMs, bulkReviewWindow, previewResult, selectBulkEntries, type BulkOperation } from "../categories/category.bulk";
import type { NewVerifiedTransaction, TransactionStorage } from "./transaction.storage";

type Record = { transaction: Transaction; fingerprints: string[]; createdAt: string; revision: number };

function toRecord(transaction: Transaction, createdAt: string): Record {
  return { transaction, fingerprints: [], createdAt, revision: 0 };
}

function updateRecord(record: Record, next: Transaction) {
  const { transaction: current } = record;
  if (current.kind !== next.kind || current.amountRial !== next.amountRial || current.occurredAt !== next.occurredAt ||
      current.userNote !== next.userNote || current.categoryId !== next.categoryId || current.categorySource !== next.categorySource ||
      current.categoryAssignedAt !== next.categoryAssignedAt || current.status !== next.status) record.revision++;
  record.transaction = next;
}

function compareVerified(a: Transaction, b: Transaction) {
  const byTime = b.occurredAt.localeCompare(a.occurredAt);
  if (byTime !== 0) return byTime;
  return b.id < a.id ? -1 : b.id > a.id ? 1 : 0;
}

function assignment(categoryId: string | null | undefined) {
  if (categoryId === undefined) return {};
  return { categoryId, categorySource: "manual" as const, categoryAssignedAt: new Date().toISOString() };
}

function correctedCategory(current: Transaction, kind: Transaction["kind"], categoryId: string | null | undefined) {
  if (categoryId !== undefined) return assignment(categoryId);
  if (current.categoryId && categoryTypeFor(current.kind) !== categoryTypeFor(kind)) {
    return assignment(null);
  }
  return {};
}

// In-memory adapter behind the transaction persistence seam, used by the Vite
// dev server and the dev route tests. It mirrors the D1 adapter's postconditions
// so the two adapters cannot disagree on duplicate detection, the needs_review
// gate on verify/reject, or the keyset page ordering.
export function createMemoryTransactionStorage(_userId: string, seed: Transaction[] = []): TransactionStorage {
  const records = new Map<string, Record>();
  const links = new Map<string, TransferLink>();
  const matches = new Map<string, string>();
  const fingerprintIndex = new Map<string, string>();
  const operations = new Map<string, BulkOperation>();

  for (const transaction of seed) records.set(transaction.id, toRecord(transaction, transaction.occurredAt));

  const verified = () => [...records.values()].filter((record) => record.transaction.status === "verified").map((record) => record.transaction).sort(compareVerified);

  const createVerified = (input: NewVerifiedTransaction) => {
      const transaction: Transaction = {
        id: input.id,
        source: input.source,
        status: "verified",
        kind: input.kind,
        amountRial: input.amountRial,
        occurredAt: input.occurredAt,
        sourceDateText: input.sourceDateText ?? null,
        dateWasInferred: input.dateWasInferred ?? false,
        bankId: input.bankId ?? null,
        accountId: input.accountId ?? null,
        ...(input.accountRef != null ? { accountRef: input.accountRef } : {}),
        balanceAfterRial: input.balanceAfterRial ?? null,
        bankDescription: input.bankDescription ?? null,
        userNote: input.userNote,
        categoryId: input.categoryId ?? null,
        ...assignment(input.categoryId),
        originalMessage: input.originalMessage ?? null,
      };
      records.set(input.id, toRecord(transaction, input.createdAt));
  };

  function unlinkForTransaction(id: string) {
    for (const [linkId, link] of links) {
      if ([link.inTxId, link.outTxId, link.feeTxId].includes(id)) links.delete(linkId);
    }
  }

  function returnTransferSms(id: string) {
    const draftId = matches.get(id);
    if (!draftId) return false;
    const draft = records.get(draftId);
    if (draft) draft.transaction = { ...draft.transaction, status: "needs_review" };
    matches.delete(id);
    return true;
  }

  return {
    assignLegacyAccount: (bankId, extractedAccountId, accountRef) => {
      let updated = 0;
      for (const { transaction } of records.values()) {
        if (transaction.status !== "verified" || transaction.accountRef || transaction.bankId !== bankId || transaction.accountId !== extractedAccountId) continue;
        const record = records.get(transaction.id)!;
        record.transaction = { ...transaction, accountRef };
        updated++;
      }
      return updated;
    },
    createTransfer: async (link, legs) => {
      if (legs.some((leg) => records.has(leg.id))) throw new Error("Duplicate transfer transaction id");
      for (const leg of legs) createVerified(leg);
      links.set(link.id, link);
    },
    listTransferLinks: async () => [...links.values()],
    matchTransfer: async (link) => {
      if ([...links.values()].some((item) => item.outTxId === link.outTxId || item.inTxId === link.inTxId)) return false;
      const out = records.get(link.outTxId)?.transaction;
      const incoming = records.get(link.inTxId)?.transaction;
      if (!out || !incoming || out.status !== "verified" || incoming.status !== "verified" ||
        (out.kind !== "transfer_out" && out.kind !== "cash_withdrawal") || incoming.kind !== "transfer_in" ||
        !out.accountRef || !incoming.accountRef || out.accountRef === incoming.accountRef ||
        out.amountRial <= 0 || out.amountRial !== incoming.amountRial) return false;
      links.set(link.id, link);
      return true;
    },
    unlinkTransfer: async (id) => links.delete(id),
    attachTransferSms: async (draftId, legId, accountRef) => {
      const draft = records.get(draftId);
      const leg = records.get(legId);
      const linked = [...links.values()].some((link) => link.inTxId === legId || link.outTxId === legId);
      if (!draft || !leg || !linked || !transferSmsMatches(draft.transaction, leg.transaction, accountRef)) return false;
      const { occurredAt, sourceDateText, bankId, accountId, balanceAfterRial, originalMessage } = draft.transaction;
      leg.transaction = { ...leg.transaction, smsObservedAt: occurredAt, sourceDateText, bankId, accountId, balanceAfterRial, originalMessage };
      draft.transaction = { ...draft.transaction, status: "rejected", accountRef };
      matches.set(legId, draftId);
      return true;
    },
    categoryBulk: {
      get: async (token) => operations.get(token) ?? null,
      preview: async (cue, categoryId, now) => {
        const selection = bulkCandidates(verified().slice(0, bulkReviewWindow).map((transaction) => ({
          ...transaction,
          revision: records.get(transaction.id)!.revision,
        })), cue);
        if (!selection.entries.length) return previewResult(null, selection);
        for (const [token, item] of operations) {
          if (item.expiresAt < now - 86_400_000) operations.delete(token);
        }
        const operation = { token: crypto.randomUUID(), categoryId, kind: cue.kind, state: "previewed" as const, expiresAt: now + bulkLifetimeMs, entries: selection.entries };
        operations.set(operation.token, operation);
        return previewResult(operation, selection);
      },
      transition: async ({ token }, action, now, ids) => {
        const operation = operations.get(token);
        if (!operation) return false;
        const takingEffect = action === "apply";
        const next = takingEffect ? "applied" : "undone";
        const entries = selectBulkEntries(operation.entries, ids);
        if (!entries) return false;
        if (operation.state === next) return !ids || entries.length === operation.entries.length;
        if (operation.expiresAt < now || operation.state !== (takingEffect ? "previewed" : "applied")) return false;
        const target = takingEffect ? operation.categoryId : null;
        const matched: Record[] = [];
        for (const entry of entries) {
          const record = records.get(entry.id);
          if (!record || record.revision !== entry.revision + (takingEffect ? 0 : 1) ||
            record.transaction.status !== "verified" || record.transaction.kind !== operation.kind ||
            record.transaction.categoryId !== (takingEffect ? null : operation.categoryId)) return false;
          matched.push(record);
        }
        const assignedAt = new Date(now).toISOString();
        for (const record of matched) {
          updateRecord(record, { ...record.transaction, categoryId: target, categorySource: "manual", categoryAssignedAt: assignedAt });
        }
        operations.set(token, { ...operation, entries, state: next, expiresAt: takingEffect ? now + bulkLifetimeMs : operation.expiresAt });
        return true;
      },
    },
    createDraft: async (draft) => {
      const fingerprints = [`raw:${draft.fingerprint}`];
      if (draft.canonicalFingerprint) fingerprints.push(`canonical:${draft.canonicalFingerprint}`);
      if (draft.captureRequestKey) fingerprints.push(`request:${draft.captureRequestKey}`);
      if (records.has(draft.id) || fingerprints.some((key) => fingerprintIndex.has(key))) return { status: "duplicate" };
      const transaction: Transaction = {
        id: draft.id,
        source: draft.source,
        status: "needs_review",
        kind: draft.kind,
        amountRial: draft.amountRial,
        occurredAt: draft.occurredAt,
        sourceDateText: draft.sourceDateText,
        dateWasInferred: draft.dateWasInferred,
        bankId: draft.bankId,
        accountId: draft.accountId,
        balanceAfterRial: draft.balanceAfterRial,
        bankDescription: null,
        userNote: null,
        categoryId: null,
        originalMessage: draft.originalMessage,
      };
      records.set(draft.id, { transaction, fingerprints, createdAt: new Date().toISOString(), revision: 0 });
      for (const key of fingerprints) fingerprintIndex.set(key, draft.id);
      return { status: "created", id: draft.id };
    },
    createVerified: async (input) => createVerified(input),
    listDrafts: async () =>
      [...records.values()]
        .filter((record) => record.transaction.status === "needs_review")
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((record) => record.transaction),
    listVerified: async () => verified(),
    listRecentCategoryIds: async (categoryIds, limit) => {
      const activeIds = new Set(categoryIds);
      const lastUsed = new Map<string, string>();
      for (const transaction of verified()) {
        const { categoryId, categoryAssignedAt, occurredAt } = transaction;
        if (!categoryId || !activeIds.has(categoryId)) continue;
        const appliedAt = categoryAssignedAt ?? occurredAt;
        if (appliedAt > (lastUsed.get(categoryId) ?? "")) lastUsed.set(categoryId, appliedAt);
      }
      return [...lastUsed.entries()]
        .sort(([idA, atA], [idB, atB]) => atB.localeCompare(atA) || idA.localeCompare(idB))
        .slice(0, limit).map(([id]) => id);
    },
    listVerifiedPage: async ({ limit, after }) => {
      const isAfter = (transaction: Transaction) =>
        !after || transaction.occurredAt < after.occurredAt || (transaction.occurredAt === after.occurredAt && transaction.id < after.id);
      return verified().filter(isAfter).slice(0, limit);
    },
    verify: async (id, correction) => {
      const record = records.get(id);
      if (!record || record.transaction.status !== "needs_review") return false;
      updateRecord(record, {
        ...record.transaction,
        kind: correction.kind,
        amountRial: correction.amountRial,
        userNote: correction.userNote,
        occurredAt: correction.occurredAt ?? record.transaction.occurredAt,
        ...(correction.accountRef !== undefined ? { accountRef: correction.accountRef } : {}),
        status: "verified",
        ...correctedCategory(record.transaction, correction.kind, correction.categoryId),
      });
      return true;
    },
    reject: async (id) => {
      const record = records.get(id);
      if (!record || record.transaction.status !== "needs_review") return false;
      updateRecord(record, { ...record.transaction, status: "rejected" });
      return true;
    },
    updateVerified: async (id, correction) => {
      const record = records.get(id);
      if (!record || record.transaction.status !== "verified") return false;
      const current = record.transaction;
      const { categoryId, ...fields } = correction;
      const updated = { ...current, ...fields, ...correctedCategory(current, fields.kind, categoryId) };
      if (current.kind !== updated.kind || current.amountRial !== updated.amountRial ||
          current.accountRef !== updated.accountRef || current.occurredAt !== updated.occurredAt) {
        unlinkForTransaction(id);
        if (returnTransferSms(id)) Object.assign(updated, {
          smsObservedAt: undefined, sourceDateText: null, bankId: null, accountId: null, balanceAfterRial: null, originalMessage: null,
        });
      }
      updateRecord(record, updated);
      return true;
    },
    getVerifiedKind: async (id) => {
      const current = records.get(id)?.transaction;
      return current?.status === "verified" ? current.kind : null;
    },
    setVerifiedCategory: async (id, expectedKind, categoryId) => {
      const record = records.get(id);
      if (!record || record.transaction.status !== "verified" || record.transaction.kind !== expectedKind) return false;
      if (record.transaction.categoryId !== categoryId || record.transaction.categorySource !== "manual") {
        updateRecord(record, { ...record.transaction, ...assignment(categoryId) });
      }
      return true;
    },
    deleteVerified: async (id) => {
      const record = records.get(id);
      if (!record || record.transaction.status !== "verified") return false;
      records.delete(id);
      unlinkForTransaction(id);
      returnTransferSms(id);
      for (const key of record.fingerprints) if (fingerprintIndex.get(key) === id) fingerprintIndex.delete(key);
      return true;
    },
  };
}
