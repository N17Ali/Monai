import { clipboardImportSchema } from "../../../shared/contracts/transaction";
import { containsSensitiveCode, normalizeDigits, parseSms } from "../../../shared/parsing/sms";
import type { TransactionStorage } from "../transactions/transaction.storage";

export async function sha256(text: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

// Clipboard import: block sensitive messages, parse the SMS deterministically,
// and persist a draft through the storage port. The port owns deduplication; the
// service owns the parser and the client-facing status vocabulary.
type BankMessage = { text: string; receivedAt?: string; requestId?: string };
type DeviceCapture = { deviceId: string; now: string };

function canonicalFingerprint(text: string, parsed: ReturnType<typeof parseSms>) {
  if (!parsed.bankId || !parsed.accountId || parsed.kind === "unknown" || !Number.isSafeInteger(parsed.amountRial) || parsed.amountRial <= 0) return;
  const identity = [parsed.bankId, parsed.accountId, parsed.kind, parsed.amountRial];
  const reference = normalizeDigits(text).match(/(?:شماره\s*)?(?:مرجع|پیگیری)\s*[:：]?\s*(\d{6,32})(?!\d)/)?.[1];
  if (reference) return sha256(JSON.stringify(["reference", ...identity, reference]));
  // A date without a full year and a minute is too ambiguous for deduplication.
  const date = normalizeDigits(parsed.sourceDateText ?? "");
  if (/^1[34]\d{2}[/.]\d{1,2}[/.]\d{1,2}[-_\s]\d{1,2}:\d{2}$/.test(date) &&
      parsed.occurredAt && Number.isSafeInteger(parsed.balanceAfterRial)) {
    return sha256(JSON.stringify(["balance", ...identity, parsed.occurredAt, parsed.balanceAfterRial]));
  }
}

export async function importBankMessage(
  storage: TransactionStorage,
  { text, receivedAt, requestId }: BankMessage,
  source: "clipboard" | "ios_shortcut",
  device?: DeviceCapture,
) {
  if (containsSensitiveCode(text)) return { status: "sensitive_blocked" as const };
  const parsed = parseSms(text);
  if (source === "ios_shortcut" && (!Number.isSafeInteger(parsed.amountRial) || parsed.amountRial <= 0 ||
      (parsed.balanceAfterRial !== null && !Number.isSafeInteger(parsed.balanceAfterRial)))) {
    return { status: "invalid_message" as const };
  }
  const [fingerprint, canonical, captureRequestKey] = await Promise.all([
    sha256(text),
    canonicalFingerprint(text, parsed),
    device && requestId ? sha256(`${device.deviceId}:${requestId.toLowerCase()}`) : undefined,
  ]);
  const result = await storage.createDraft({
    id: crypto.randomUUID(),
    source,
    kind: parsed.kind,
    amountRial: parsed.amountRial,
    occurredAt: parsed.occurredAt ?? (receivedAt ? new Date(receivedAt).toISOString() : device?.now ?? new Date().toISOString()),
    sourceDateText: parsed.sourceDateText,
    dateWasInferred: parsed.occurredAt == null,
    bankId: parsed.bankId,
    accountId: parsed.accountId,
    balanceAfterRial: parsed.balanceAfterRial,
    originalMessage: text,
    fingerprint,
    canonicalFingerprint: canonical,
    captureRequestKey,
    extractionMeta: JSON.stringify({ parser: "bank_rules_v2", source }),
  });
  return result.status === "duplicate" ? { status: "duplicate" as const } : { status: "draft_created" as const, id: result.id };
}

export async function importClipboard(storage: TransactionStorage, input: unknown) {
  return importBankMessage(storage, clipboardImportSchema.parse(input), "clipboard");
}
