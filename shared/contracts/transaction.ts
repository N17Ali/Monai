import { z } from "zod";
import { categoryIdSchema } from "./category";

export const transactionKindSchema = z.enum([
  "expense",
  "income",
  "transfer_out",
  "transfer_in",
  "refund",
  "fee",
  "cash_withdrawal",
  "unknown",
]);

export const transactionStatusSchema = z.enum(["needs_review", "verified", "rejected"]);
export const transactionSourceSchema = z.enum(["clipboard", "ios_shortcut", "manual"]);

// Keep every user-editable transaction kind in one place so API validation and
// all transaction forms accept the same set of values.
export const editableTransactionKinds = ["expense", "income", "transfer_out", "transfer_in", "refund", "fee", "cash_withdrawal"] as const;
export type EditableTransactionKind = (typeof editableTransactionKinds)[number];

export const transactionSchema = z.object({
  id: z.string(),
  source: transactionSourceSchema,
  status: transactionStatusSchema,
  kind: transactionKindSchema,
  amountRial: z.number().int().nonnegative(),
  occurredAt: z.iso.datetime(),
  sourceDateText: z.string().nullable(),
  dateWasInferred: z.boolean(),
  bankId: z.string().nullable(),
  accountId: z.string().nullable(),
  accountRef: z.string().uuid().nullable().optional(),
  balanceAfterRial: z.number().int().nullable(),
  smsObservedAt: z.iso.datetime().optional(),
  bankDescription: z.string().nullable(),
  userNote: z.string().nullable(),
  categoryId: z.string().nullable(),
  categorySource: z.literal("manual").nullable().optional(),
  categoryAssignedAt: z.iso.datetime().nullable().optional(),
  originalMessage: z.string().nullable(),
});

export const clipboardImportSchema = z.object({
  text: z.string().trim().min(1, "متن پیام را وارد کنید").max(5000),
});

export const iosShortcutImportSchema = z.object({
  text: z.string().max(5000).trim().min(1),
  sender: z.string().trim().min(1).max(128).optional(),
  receivedAt: z.iso.datetime({ offset: true }).optional(),
  requestId: z.uuid().optional(),
});

export const manualTransactionSchema = z.object({
  accountRef: z.string().uuid().nullable().optional(),
  kind: z.enum(editableTransactionKinds),
  amountToman: z.number().positive("مبلغ باید بیشتر از صفر باشد"),
  occurredAt: z.string().min(1, "تاریخ را وارد کنید"),
  note: z.string().trim().max(300),
  categoryId: categoryIdSchema.nullable().optional(),
});

export const enrichmentUpdateSchema = z.object({
  accountRef: z.string().uuid().nullable().optional(),
  kind: z.enum(editableTransactionKinds),
  amountToman: z.number().positive("مبلغ را مشخص کنید"),
  note: z.string().trim().max(300),
  occurredAt: z.iso.datetime().optional(),
  categoryId: categoryIdSchema.nullable().optional(),
});

export const verifiedTransactionUpdateSchema = z.object({
  accountRef: z.string().uuid().nullable().optional(),
  kind: z.enum(editableTransactionKinds),
  amountToman: z.number().positive("مبلغ را مشخص کنید"),
  occurredAt: z.iso.datetime(),
  note: z.string().trim().max(300),
  categoryId: categoryIdSchema.nullable().optional(),
});

export type Transaction = z.infer<typeof transactionSchema>;
export type TransactionKind = z.infer<typeof transactionKindSchema>;
export type ManualTransactionInput = z.infer<typeof manualTransactionSchema>;
export type EnrichmentUpdateInput = z.infer<typeof enrichmentUpdateSchema>;
export type VerifiedTransactionUpdateInput = z.infer<typeof verifiedTransactionUpdateSchema>;

const incomingKinds: readonly TransactionKind[] = ["income", "refund", "transfer_in"];
const outgoingKinds: readonly TransactionKind[] = ["expense", "fee", "cash_withdrawal"];

export type TransactionDirection = "in" | "out" | "neutral";

// The single sign rule for a financial kind: transfers and unknown kinds are
// neutral and never count as income or spending. Both the transactions list and
// the monthly totals read this, so they cannot classify a kind differently.
export function transactionDirection(kind: TransactionKind): TransactionDirection {
  if (incomingKinds.includes(kind)) return "in";
  if (outgoingKinds.includes(kind)) return "out";
  return "neutral";
}

export function editableKindOf(kind: TransactionKind): EditableTransactionKind {
  return (editableTransactionKinds as readonly string[]).includes(kind) ? (kind as EditableTransactionKind) : "expense";
}

export const kindLabels: Record<TransactionKind, string> = {
  expense: "هزینه",
  income: "درآمد",
  transfer_out: "انتقال خروجی",
  transfer_in: "انتقال ورودی",
  refund: "بازگشت وجه",
  fee: "کارمزد",
  cash_withdrawal: "برداشت نقدی",
  unknown: "نامشخص",
};
