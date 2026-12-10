import { z } from "zod";

export const safeRialSchema = z.number().int().safe();
const accountFields = z.object({
  name: z.string().trim().min(1).max(80),
  bankId: z.string().trim().min(1).max(40).nullable(),
  maskedIdentifier: z.string().trim().regex(/^[*•xX\-\s]*[0-9۰-۹٠-٩]{1,6}$/u).nullable(),
  type: z.enum(["bank", "cash", "other"]),
  includeInLiquidity: z.boolean(),
});
const snapshotFields = z.object({
  observedAt: z.iso.datetime(),
  balanceRial: safeRialSchema,
});
export const createAccountSchema = accountFields.extend({ opening: snapshotFields.optional() });
export const updateAccountSchema = accountFields.partial().extend({ status: z.enum(["active", "archived"]).optional() });
export const createSnapshotSchema = snapshotFields.extend({
  source: z.enum(["opening", "manual"]),
  note: z.string().trim().min(1).max(300),
});
export const createTransferSchema = z.object({
  fromAccountRef: z.string().uuid(),
  toAccountRef: z.string().uuid(),
  occurredAt: z.iso.datetime(),
  amountRial: safeRialSchema.positive(),
  feeRial: safeRialSchema.nonnegative().default(0),
  note: z.string().trim().max(300).default(""),
}).refine((value) => value.fromAccountRef !== value.toAccountRef);
export const matchTransferSchema = z.object({
  outTxId: z.string().min(1).max(100),
  inTxId: z.string().min(1).max(100),
});

export type TransferLink = z.infer<typeof matchTransferSchema> & { id: string; feeTxId: string | null; createdAt: string };

export type Account = z.infer<typeof accountFields> & {
  id: string;
  currency: "IRR";
  status: "active" | "archived";
  createdAt: string;
  mergedIntoAccountRef?: string;
};
export type AccountSnapshot = z.infer<typeof snapshotFields> & {
  id: string;
  accountRef: string;
  source: "opening" | "manual" | "bank";
  sourceTransactionId: string | null;
  quality: "verified" | "inferred";
  note: string | null;
};
export type AccountBalance = Account & {
  balanceRial: number | null;
  reportedBalanceRial: number | null;
  asOf: string | null;
  computedThrough: string | null;
  confidence: "known" | "uncertain" | "unknown";
};
export type AccountProjection = {
  accounts: AccountBalance[];
  totalRial: number | null;
  incompleteAccountIds: string[];
  unassignedTransactionCount: number;
  history?: Array<{ date: string; totalRial: number }>;
  ledgerEnabled?: boolean;
};

export const mergeTargetSchema = z.object({ targetAccountRef: z.string().uuid() });
export const mergeConfirmationSchema = mergeTargetSchema.extend({ version: z.string().regex(/^[0-9a-f]{64}$/), confirmed: z.literal(true) });
export type AccountMerge = {
  id: string;
  sourceAccountRef: string;
  targetAccountRef: string;
  previewVersion: string;
  sourceTransactionCount: number;
  createdAt: string;
};
export type AccountMergePreview = {
  sourceAccountRef: string;
  targetAccountRef: string;
  sourceTransactionCount: number;
  projectedBalanceRial: number | null;
  projectedTotalRial: number | null;
  conflicts: Array<"incompatible_accounts" | "linked_transfer">;
  version: string;
};
export type AccountAlias = {
  id: string;
  accountRef: string;
  bankId: string;
  aliasType: "exact_bank_identifier";
  identifierKey: string;
  maskedIdentifier: string;
  createdAt: string;
};
export const accountAliasConfirmationSchema = z.object({
  accountRef: z.string().uuid(),
  identifierKey: z.string().regex(/^[0-9a-f]{64}$/),
});
export type AccountMappingCandidate = {
  identifierKey: string;
  bankId: string;
  maskedIdentifier: string;
  transactionCount: number;
  accountRef: string | null;
};
export type ReconciliationCase = {
  fromSnapshotId: string;
  toSnapshotId: string;
  from: string;
  to: string;
  expectedRial: number | null;
  observedRial: number;
  deltaRial: number | null;
  transactionIds: string[];
  confidence: "known" | "uncertain";
};

export const reconciliationReviewSchema = z.object({
  fromSnapshotId: z.string().min(1).max(100),
  toSnapshotId: z.string().min(1).max(100),
  caseVersion: z.string().regex(/^[0-9a-f]{64}$/),
  status: z.enum(["open", "deferred", "resolved"]),
  note: z.string().trim().min(1).max(300),
});

export type ReconciliationReview = z.infer<typeof reconciliationReviewSchema> & { accountRef: string; updatedAt: string };
export type ReviewedReconciliationCase = ReconciliationCase & { caseVersion: string; review: ReconciliationReview | null };
