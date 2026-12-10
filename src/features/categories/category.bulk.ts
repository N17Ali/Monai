import type { CategoryCue } from "../../../shared/contracts/category";
import { ApiError } from "../../../shared/contracts/api";
import type { Transaction } from "../../../shared/contracts/transaction";
import { eligibleNote } from "./category.domain";

export const bulkReviewWindow = 500;
export const bulkMaximum = 30;
export const bulkLifetimeMs = 10 * 60 * 1000;

type Candidate = Pick<Transaction, "id" | "kind" | "status" | "categoryId" | "userNote" | "amountRial"> & { revision: number };
export type BulkEntry = Pick<Candidate, "id" | "revision">;
export type BulkOperation = {
  token: string;
  categoryId: string;
  kind: CategoryCue["kind"];
  state: "previewed" | "applied" | "undone";
  expiresAt: number;
};
export type BulkPreview = {
  token: string | null;
  count: number;
  amountRial: number;
  truncated: boolean;
  expiresAt: string | null;
};
export type BulkAction = "apply" | "undo";

export function bulkCandidates(rows: Candidate[], cue: CategoryCue) {
  const match = eligibleNote(cue.note);
  const matching = match ? rows.filter((row) =>
    row.status === "verified" && row.categoryId === null && row.kind === cue.kind && eligibleNote(row.userNote ?? "") === match) : [];
  const selected = matching.slice(0, bulkMaximum);
  const amountRial = selected.reduce((sum, item) => sum + item.amountRial, 0);
  if (!Number.isSafeInteger(amountRial) || amountRial < 0) throw new ApiError(400, "جمع مبلغ این پیش‌نمایش قابل نمایش نیست");
  return {
    entries: selected.map(({ id, revision }) => ({ id, revision })),
    amountRial,
    truncated: matching.length > bulkMaximum || rows.length === bulkReviewWindow,
  };
}

export function previewResult(operation: BulkOperation | null, selection: ReturnType<typeof bulkCandidates>): BulkPreview {
  return {
    token: operation?.token ?? null,
    count: selection.entries.length,
    amountRial: selection.amountRial,
    truncated: selection.truncated,
    expiresAt: operation ? new Date(operation.expiresAt).toISOString() : null,
  };
}
