import type { Transaction, TransactionKind } from "../../../shared/contracts/transaction";
import type { TransferLink } from "../../../shared/contracts/accounts";
import type { CategoryBulkCue } from "../../../shared/contracts/category";
import type { BulkAction, BulkOperation, BulkPreview } from "../categories/category.bulk";

// A new imported draft, after deterministic parsing. The caller supplies the
// `fingerprint`; the adapter's contract is that a draft whose fingerprint is
// already stored for this user returns `duplicate` instead of a second row.
export type NewTransactionDraft = {
  id: string;
  source: Transaction["source"];
  kind: TransactionKind;
  amountRial: number;
  occurredAt: string;
  sourceDateText: string | null;
  dateWasInferred: boolean;
  bankId: string | null;
  accountId: string | null;
  balanceAfterRial: number | null;
  originalMessage: string;
  fingerprint: string;
  canonicalFingerprint?: string;
  captureRequestKey?: string;
  extractionMeta: string;
};

// A transaction the user entered directly (manual entry), already validated and
// therefore persisted straight as verified. Optional fields default to null.
export type NewVerifiedTransaction = {
  id: string;
  source: Transaction["source"];
  kind: TransactionKind;
  amountRial: number;
  occurredAt: string;
  userNote: string | null;
  createdAt: string;
  verifiedAt: string;
  sourceDateText?: string | null;
  dateWasInferred?: boolean;
  bankId?: string | null;
  accountId?: string | null;
  accountRef?: string | null;
  balanceAfterRial?: number | null;
  bankDescription?: string | null;
  categoryId?: string | null;
  originalMessage?: string | null;
};

// User corrections applied when a draft is verified. `occurredAt` is present
// only when the user corrected the extracted date.
export type TransactionCorrection = {
  accountRef?: string | null;
  kind: TransactionKind;
  amountRial: number;
  userNote: string | null;
  occurredAt?: string;
  categoryId?: string | null;
};

export type VerifiedTransactionUpdate = {
  accountRef?: string | null;
  kind: TransactionKind;
  amountRial: number;
  userNote: string | null;
  occurredAt: string;
  categoryId?: string | null;
};

export type VerifiedPage = { limit: number; after?: { occurredAt: string; id: string } };

export type DraftWriteResult = { status: "created"; id: string } | { status: "duplicate" };

export interface CategoryBulkStorage {
  get(token: string): Promise<BulkOperation | null>;
  preview(cue: CategoryBulkCue, categoryId: string, now: number): Promise<BulkPreview>;
  transition(operation: BulkOperation, action: BulkAction, now: number, ids?: string[]): Promise<boolean>;
}

// Transaction persistence seam. The D1 and in-memory adapters both uphold this
// contract: `createDraft` deduplicates by fingerprint, `verify` and `reject`
// act only on a `needs_review` draft and report whether they matched, and
// `listVerifiedPage` returns rows ordered `occurredAt DESC, id DESC` strictly
// after the keyset cursor. `toTransaction` mapping stays behind the adapter.
export interface TransactionStorage {
  createTransfer?(link: TransferLink, legs: [NewVerifiedTransaction, NewVerifiedTransaction, ...NewVerifiedTransaction[]]): Promise<void>;
  listTransferLinks?(): Promise<TransferLink[]>;
  matchTransfer?(link: TransferLink): Promise<boolean>;
  unlinkTransfer?(id: string): Promise<boolean>;
  attachTransferSms?(draftId: string, legId: string, accountRef: string): Promise<boolean>;
  categoryBulk: CategoryBulkStorage;
  assignLegacyAccount?(bankId: string, extractedAccountId: string, accountRef: string): number;
  createDraft(draft: NewTransactionDraft): Promise<DraftWriteResult>;
  createVerified(transaction: NewVerifiedTransaction): Promise<void>;
  listDrafts(): Promise<Transaction[]>;
  listVerified(): Promise<Transaction[]>;
  listRecentCategoryIds(categoryIds: string[], limit: number): Promise<string[]>;
  listVerifiedPage(page: VerifiedPage): Promise<Transaction[]>;
  verify(id: string, correction: TransactionCorrection): Promise<boolean>;
  reject(id: string): Promise<boolean>;
  updateVerified(id: string, correction: VerifiedTransactionUpdate): Promise<boolean>;
  getVerifiedKind(id: string): Promise<TransactionKind | null>;
  setVerifiedCategory(id: string, expectedKind: TransactionKind, categoryId: string | null): Promise<boolean>;
  deleteVerified(id: string): Promise<boolean>;
}
