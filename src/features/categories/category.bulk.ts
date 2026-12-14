import type { CategoryBulkCue } from "../../../shared/contracts/category";
import { ApiError } from "../../../shared/contracts/api";
import type { Transaction } from "../../../shared/contracts/transaction";
import { eligibleNote, normalizeCategoryText } from "./category.domain";

export const bulkReviewWindow = 500;
export const bulkLifetimeMs = 10 * 60 * 1000;

type Candidate = Pick<Transaction, "id" | "kind" | "status" | "categoryId" | "userNote" | "amountRial" | "occurredAt"> & { revision: number };
export type BulkEntry = Pick<Candidate, "id" | "revision">;
export type BulkOperation = {
  token: string;
  categoryId: string;
  kind: CategoryBulkCue["kind"];
  state: "previewed" | "applied" | "undone";
  expiresAt: number;
  entries: BulkEntry[];
};
export type BulkPreview = {
  token: string | null;
  count: number;
  amountRial: number;
  truncated: boolean;
  expiresAt: string | null;
  notes: string[];
  matches: { id: string; note: string; amountRial: number; occurredAt: string }[];
};
export type BulkAction = "apply" | "undo";

export function bulkCandidates(rows: Candidate[], cue: CategoryBulkCue) {
  const match = eligibleNote(cue.note.replace(/\u200c/g, ""));
  const excluded = cue.exclude && eligibleNote(cue.exclude.replace(/\u200c/g, ""));
  const tokens = (note: string) => normalizeCategoryText(note.replace(/\u200c/g, "")).match(/[\p{L}\p{M}\p{N}]+/gu)?.join(" ") ?? "";
  const matching = match ? rows.filter((row) => {
    if (row.status !== "verified" || row.categoryId !== null || row.kind !== cue.kind) return false;
    let note = ` ${tokens(row.userNote ?? "")} `;
    if (excluded && note.includes(` ${excluded} `)) return false;
    if (match === "بنزین") note = note.replace(/ پمپ بنزین(?= )/g, " ");
    return note.includes(` ${match} `);
  }) : [];
  const selected = matching;
  const amountRial = selected.reduce((sum, item) => sum + item.amountRial, 0);
  if (!Number.isSafeInteger(amountRial) || amountRial < 0) throw new ApiError(400, "جمع مبلغ این پیش‌نمایش قابل نمایش نیست");
  return {
    entries: selected.map(({ id, revision }) => ({ id, revision })),
    amountRial,
    notes: selected.map((row) => row.userNote ?? ""),
    matches: selected.map(({ id, userNote, amountRial, occurredAt }) => ({ id, note: userNote ?? "", amountRial, occurredAt })),
    truncated: rows.length === bulkReviewWindow,
  };
}

export function previewResult(operation: BulkOperation | null, selection: ReturnType<typeof bulkCandidates>): BulkPreview {
  return {
    token: operation?.token ?? null,
    count: selection.entries.length,
    amountRial: selection.amountRial,
    notes: selection.notes,
    matches: selection.matches,
    truncated: selection.truncated,
    expiresAt: operation ? new Date(operation.expiresAt).toISOString() : null,
  };
}

export function selectBulkEntries(entries: BulkEntry[], ids?: string[]) {
  if (!ids) return entries;
  const requested = new Set(ids);
  const selected = entries.filter(({ id }) => requested.has(id));
  return selected.length === ids.length ? selected : null;
}
