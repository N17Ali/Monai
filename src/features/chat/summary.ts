import { tool } from "ai";
import { z } from "zod";
import type { Category } from "../../../shared/contracts/category";
import type { Transaction } from "../../../shared/contracts/transaction";
import { kindLabels } from "../../../shared/contracts/transaction";
import { economicFlow } from "../accounts/ledger";
import { formatJalaliDay, jalaliMonthName, jalaliWeekEnd, jalaliWeekStart } from "../../../shared/parsing/jalali";
import { tehranJalaliDay } from "../../../shared/parsing/tehran-day";
import { rialToToman } from "../../../shared/money";

export type SummaryTransaction = Pick<Transaction, "kind" | "amountRial" | "occurredAt" | "userNote"> & { internalTransfer?: boolean } & Partial<Pick<Transaction, "categoryId">>;

export type SummaryQuery = {
  fromJalali?: string;
  toJalali?: string;
  direction?: "in" | "out";
  noteContains?: string;
  groupBy?: "day" | "week" | "month" | "kind" | "note" | "category" | "none";
  categoryIds?: string[];
  groups?: Array<{ label: string; notes: string[] }>;
  breakdown?: "day" | "week" | "month" | "none";
};

export type SummaryPeriod = { period: string; totalToman: number };

export type SummaryGroup = {
  label: string;
  categoryId?: string | null;
  totalToman: number;
  count: number;
  byPeriod?: SummaryPeriod[];
};

export type SummaryResult = {
  totalToman: number;
  count: number;
  groups: SummaryGroup[];
  ungrouped?: { count: number; totalToman: number };
  unknownNotes?: string[];
};

export type NoteSummary = {
  note: string | null;
  count: number;
  totalToman: number;
  firstJalali: string;
  lastJalali: string;
};

const UNLABELED = "بدون یادداشت";

// Tehran-local day key "YYYY/MM/DD" — the same day rule the balance chart and
// the chat context use, so a transaction never changes day between surfaces.
// Zero-padded parts make the keys directly comparable as strings (and against
// the fromJalali/toJalali tool inputs).
function dayKey(item: SummaryTransaction) {
  return formatJalaliDay(tehranJalaliDay(item.occurredAt));
}

function monthKeys(day: string) {
  return { sortKey: day.slice(0, 7), label: `${jalaliMonthName(Number(day.split("/")[1]))} ${day.split("/")[0]}` };
}

function weekKeys(day: string) {
  const [jy, jm, jd] = day.split("/").map(Number);
  const start = jalaliWeekStart(jy, jm, jd);
  const end = jalaliWeekEnd(jy, jm, jd);
  return { sortKey: formatJalaliDay(start), label: `${formatJalaliDay(start)} تا ${formatJalaliDay(end)}` };
}

function periodKeys(day: string, breakdown: "day" | "week" | "month") {
  if (breakdown === "day") return { sortKey: day, label: day };
  if (breakdown === "week") return weekKeys(day);
  return monthKeys(day);
}

function groupKeys(item: SummaryTransaction, day: string, groupBy: NonNullable<SummaryQuery["groupBy"]>) {
  switch (groupBy) {
    case "day":
      return { sortKey: day, label: day };
    case "week":
      return weekKeys(day);
    case "month":
      return monthKeys(day);
    case "kind":
      return { sortKey: kindLabels[item.kind], label: kindLabels[item.kind] };
    case "note":
      return { sortKey: item.userNote ?? UNLABELED, label: item.userNote ?? UNLABELED };
    default:
      return { sortKey: "", label: "همه" };
  }
}

function matchesFilters(item: SummaryTransaction, query: SummaryQuery) {
  const flow = economicFlow(item.kind, item.internalTransfer);
  if (query.direction === "in" && flow !== "income" && flow !== "refund") return false;
  if (query.direction === "out" && flow !== "expense") return false;
  if (query.noteContains && !(item.userNote ?? "").includes(query.noteContains)) return false;
  const day = dayKey(item);
  if (query.fromJalali && day < query.fromJalali) return false;
  if (query.toJalali && day > query.toJalali) return false;
  return true;
}

const byTotalThenLabel = (a: { totalToman: number; label: string }, b: { totalToman: number; label: string }) =>
  b.totalToman - a.totalToman || a.label.localeCompare(b.label, "fa");

function accumulate(
  items: SummaryTransaction[],
  breakdown: "day" | "week" | "month" | "none" = "none",
): { totalToman: number; count: number; byPeriod?: SummaryPeriod[] } {
  const totalToman = rialToToman(items.reduce((sum, item) => sum + item.amountRial, 0));
  const base = { totalToman, count: items.length };
  if (breakdown === "none" || items.length === 0) return base;
  const periods = new Map<string, { label: string; totalRial: number }>();
  for (const item of items) {
    const { sortKey, label } = periodKeys(dayKey(item), breakdown);
    const period = periods.get(sortKey) ?? { label, totalRial: 0 };
    period.totalRial += item.amountRial;
    periods.set(sortKey, period);
  }
  const byPeriod = [...periods.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, { label, totalRial }]) => ({ period: label, totalToman: rialToToman(totalRial) }));
  return { ...base, byPeriod };
}

export function summarizeTransactions(transactions: SummaryTransaction[], query: SummaryQuery, categories: readonly Category[] = []): SummaryResult {
  const names = new Map(categories.map((category) => [category.id, category.name]));
  const categoryIds = query.categoryIds ? new Set(query.categoryIds.filter((id) => names.has(id))) : null;
  const filtered = transactions.filter((item) => matchesFilters(item, query) &&
    (!categoryIds || (item.categoryId != null && categoryIds.has(item.categoryId))));
  const total = accumulate(filtered);

  if (query.groupBy === "category") {
    const buckets = new Map<string | null, SummaryTransaction[]>();
    for (const item of filtered) {
      const id = item.categoryId && names.has(item.categoryId) ? item.categoryId : null;
      const bucket = buckets.get(id) ?? [];
      bucket.push(item);
      buckets.set(id, bucket);
    }
    const groups = [...buckets.entries()].map(([categoryId, items]) => ({
      categoryId,
      label: categoryId ? names.get(categoryId)! : "دسته‌بندی‌نشده",
      ...accumulate(items, query.breakdown),
    })).sort(byTotalThenLabel);
    return { ...total, groups };
  }

  // Model-supplied semantic classification: the model decides which notes belong
  // to which label; everything below is arithmetic done in code.
  if (query.groups && query.groups.length > 0) {
    const noteToGroup = new Map<string, string>();
    for (const group of query.groups) {
      for (const note of group.notes) {
        if (!noteToGroup.has(note)) noteToGroup.set(note, group.label);
      }
    }
    const matched = new Map<string, SummaryTransaction[]>();
    const ungrouped: SummaryTransaction[] = [];
    const matchedNotes = new Set<string>();
    for (const item of filtered) {
      const note = item.userNote;
      const label = note == null ? undefined : noteToGroup.get(note);
      if (note != null && label != null) {
        matchedNotes.add(note);
        const bucket = matched.get(label) ?? [];
        bucket.push(item);
        matched.set(label, bucket);
      } else {
        ungrouped.push(item);
      }
    }
    const unknownNotes = [...noteToGroup.keys()].filter((note) => !matchedNotes.has(note));
    const groups: SummaryGroup[] = [...matched.entries()]
      .map(([label, items]) => ({ label, ...accumulate(items, query.breakdown) }))
      .sort(byTotalThenLabel);
    const result: SummaryResult = { ...total, groups };
    if (ungrouped.length > 0) result.ungrouped = accumulate(ungrouped);
    if (unknownNotes.length > 0) result.unknownNotes = unknownNotes;
    return result;
  }

  const groupBy = query.groupBy ?? "none";
  if (groupBy === "none") return { ...total, groups: [] };

  const buckets = new Map<string, { label: string; items: SummaryTransaction[] }>();
  for (const item of filtered) {
    const { sortKey, label } = groupKeys(item, dayKey(item), groupBy);
    const bucket = buckets.get(sortKey) ?? { label, items: [] };
    bucket.items.push(item);
    buckets.set(sortKey, bucket);
  }
  // Time groups sort chronologically by their numeric sortKey (a month label
  // like «شهریور 1405» does not sort chronologically as Persian text); kind and
  // note groups sort by total descending.
  const timeGrouping = groupBy === "day" || groupBy === "week" || groupBy === "month";
  const rows = [...buckets.entries()].map(([sortKey, bucket]) => ({ sortKey, label: bucket.label, ...accumulate(bucket.items, query.breakdown) }));
  rows.sort(timeGrouping ? (a, b) => a.sortKey.localeCompare(b.sortKey) : byTotalThenLabel);
  const groups: SummaryGroup[] = rows.map(({ label, totalToman, count, byPeriod }) => ({ label, totalToman, count, byPeriod }));
  return { ...total, groups };
}

export function listNotes(
  transactions: SummaryTransaction[],
  query: Pick<SummaryQuery, "fromJalali" | "toJalali" | "direction">,
): { notes: NoteSummary[] } {
  const byNote = new Map<string | null, { items: SummaryTransaction[]; days: Set<string> }>();
  for (const item of transactions.filter((entry) => matchesFilters(entry, query))) {
    const bucket = byNote.get(item.userNote) ?? { items: [], days: new Set<string>() };
    bucket.items.push(item);
    bucket.days.add(dayKey(item));
    byNote.set(item.userNote, bucket);
  }
  const notes: NoteSummary[] = [...byNote.entries()].map(([note, { items, days }]) => {
    const sortedDays = [...days].sort();
    return {
      note,
      count: items.length,
      totalToman: rialToToman(items.reduce((sum, item) => sum + item.amountRial, 0)),
      firstJalali: sortedDays[0]!,
      lastJalali: sortedDays.at(-1)!,
    };
  });
  notes.sort((a, b) => b.totalToman - a.totalToman || (a.note ?? "").localeCompare(b.note ?? "", "fa"));
  return { notes };
}

const jalaliDaySchema = z
  .string()
  .regex(/^\d{4}\/\d{2}\/\d{2}$/, "Jalali day must be formatted YYYY/MM/DD, e.g. 1405/06/21");
const MAX_TOOL_GROUPS = 30;
const MAX_NOTE_LENGTH = 500;

export function createSummarizeTool(transactions: SummaryTransaction[], categories?: readonly Category[]) {
  return tool({
    description:
      `Sum, count, and group the user's verified transactions deterministically. ALWAYS call this tool for any total, count, grouped subtotal, or period comparison — never compute sums yourself. Filters: fromJalali/toJalali (inclusive Jalali days, YYYY/MM/DD), direction ('out' = spending: expense/fee and cash withdrawals without a confirmed internal link; 'in' = money in: income/refund; transfers and confirmed internal cash withdrawals are excluded from both), noteContains (substring of the user's note). Deterministic groupings via groupBy: 'day' | 'week' (Saturday to Friday) | 'month' | 'kind' | 'note' | 'none'.${categories ? " Use groupBy: category or filter saved categories by categoryIds from list_categories." : ""} For ad-hoc semantic categories (transport, food, health...), first call list_notes for the range, then pass groups: [{label, notes}] with the exact note strings you saw — sums are computed per label, anything unmatched is returned as 'ungrouped', and notes that matched nothing are returned as 'unknownNotes' so you can retry. breakdown: 'day' | 'week' | 'month' | 'none' adds a per-period split inside each group (e.g. month-over-month comparison of one category in a single call).`,
    inputSchema: z.object({
      fromJalali: jalaliDaySchema.optional(),
      toJalali: jalaliDaySchema.optional(),
      direction: z.enum(["in", "out"]).optional(),
      noteContains: z.string().min(1).max(MAX_NOTE_LENGTH).optional(),
      groupBy: (categories
        ? z.enum(["day", "week", "month", "kind", "note", "category", "none"])
        : z.enum(["day", "week", "month", "kind", "note", "none"])).optional(),
      ...(categories ? { categoryIds: z.array(z.string().min(1).max(100)).min(1).max(40).optional() } : {}),
      groups: z.array(z.object({
        label: z.string().min(1).max(100),
        notes: z.array(z.string().min(1).max(MAX_NOTE_LENGTH)).min(1).max(MAX_TOOL_GROUPS),
      })).min(1).max(MAX_TOOL_GROUPS).optional(),
      breakdown: z.enum(["day", "week", "month", "none"]).optional(),
    }),
    execute: async (query) => {
      const { groups, ...result } = summarizeTransactions(transactions, { ...query, categoryIds: Array.isArray(query.categoryIds) ? query.categoryIds : undefined }, categories);
      const limited = groups.slice(0, MAX_TOOL_GROUPS);
      const truncated = groups.length > limited.length || limited.some((group) => (group.byPeriod?.length ?? 0) > MAX_TOOL_GROUPS);
      return {
        ...result,
        ...(truncated ? { truncated } : {}),
        groups: limited.map((group) => group.byPeriod ? { ...group, byPeriod: group.byPeriod.slice(0, MAX_TOOL_GROUPS) } : group),
      };
    },
  });
}

export function createListCategoriesTool(categories: readonly Category[]) {
  return tool({
    description: "List saved category IDs and names for summarize_transactions category grouping and filters.",
    inputSchema: z.strictObject({}),
    execute: async () => ({
      categories: categories.slice(0, MAX_TOOL_GROUPS).map(({ id, name, type, archived }) => ({ id, name, type, archived })),
      truncated: categories.length > MAX_TOOL_GROUPS,
    }),
  });
}

export function createListNotesTool(transactions: SummaryTransaction[]) {
  return tool({
    description:
      "List up to 30 distinct notes for the requested Jalali date range with count, total in Toman, and first/last day. Use as data for semantic grouping. Sorted by total descending; transactions without a note appear as note: null.",
    inputSchema: z.object({
      fromJalali: jalaliDaySchema,
      toJalali: jalaliDaySchema,
      direction: z.enum(["in", "out"]).optional(),
    }),
    execute: async (query) => {
      const { notes } = listNotes(transactions, query);
      const limited = notes.filter((item) => (item.note?.length ?? 0) <= MAX_NOTE_LENGTH).slice(0, MAX_TOOL_GROUPS);
      return { notes: limited, truncated: notes.length > limited.length };
    },
  });
}
