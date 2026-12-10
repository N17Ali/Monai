import { z } from "zod";
import { transactionSchema } from "./transaction";

export const transactionListResponseSchema = z.object({
  transactions: z.array(transactionSchema.omit({ originalMessage: true }).transform((item) => ({
    ...item, originalMessage: null,
  }))),
  nextCursor: z.string().nullable().default(null),
});
export const enrichmentListResponseSchema = z.object({ drafts: z.array(transactionSchema), count: z.number().int() });
export const importResponseSchema = z.object({
  status: z.enum(["draft_created", "duplicate", "sensitive_blocked", "database_error"]),
  id: z.string().optional(),
});

export const iosShortcutImportResponseSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("draft_created"), id: z.uuid() }),
  z.object({ status: z.enum(["duplicate", "sensitive_blocked", "invalid_message"]) }),
]);

export const iosDeviceNameSchema = z.object({ name: z.string().trim().min(1).max(60) });
export const iosDeviceSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  prefix: z.string(),
  createdAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  lastUsedAt: z.iso.datetime().nullable(),
  revokedAt: z.iso.datetime().nullable(),
});

export class ApiError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}
