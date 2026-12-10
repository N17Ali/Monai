// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Transaction } from "@shared/contracts/transaction";
import { EnrichmentView } from "@/features/enrichment/enrichment-view";
import { api } from "@/shared/api/client";

const state = vi.hoisted(() => ({
  draft: {
    id: "draft-1",
    source: "clipboard",
    status: "needs_review",
    kind: "unknown",
    amountRial: 450000,
    occurredAt: "2024-07-23T11:00:00.000Z",
    bankId: "tejarat",
    accountId: null,
    balanceAfterRial: null,
    bankDescription: null,
    userNote: null,
    categoryId: null,
    originalMessage: "بانک تجارت پرداخت ۴۵۰ ۰۰۰ ریال ۱۴۰۳/۰۵/۰۲-۱۴:۳۰ انجام شد.",
    sourceDateText: "۱۴۰۳/۰۵/۰۲-۱۴:۳۰",
    dateWasInferred: false,
  } satisfies Transaction,
  group: null as Transaction[] | null,
  failOnce: new Set<string>(),
}));

vi.mock("@/shared/api/client", () => ({
  api: vi.fn(async (path: string, init?: RequestInit) => {
    if (path === "/api/enrichment") {
      const drafts = state.group ?? [state.draft];
      return { drafts, count: drafts.length };
    }
    if (init?.method === "POST") {
      const id = path.split("/").at(-1)!;
      if (state.failOnce.delete(id)) throw new Error("temporary failure");
      if (state.group) state.group = state.group.filter((draft) => draft.id !== id);
    }
    return { status: "verified" };
  }),
}));

function renderEnrichmentView() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={queryClient}><EnrichmentView /></QueryClientProvider>);
}

beforeEach(() => {
  state.draft = { ...state.draft, dateWasInferred: false, occurredAt: "2024-07-23T11:00:00.000Z" };
  state.group = null;
  state.failOnce.clear();
  vi.mocked(api).mockClear();
});

describe("iOS group review", () => {
  function groupDrafts() {
    const first = { ...state.draft, source: "ios_shortcut", kind: "expense", id: "first" } satisfies Transaction;
    state.group = [
      first,
      { ...first, id: "second", amountRial: 660000 },
      { ...first, id: "inferred", amountRial: 770000, dateWasInferred: true },
      { ...first, id: "unknown", amountRial: 880000, kind: "unknown" },
      { ...first, id: "wrong-date", amountRial: 990000, sourceDateText: "۱۴۰۳/۰۵/۰۲-۲۹:۳۰" },
      state.draft,
    ];
  }

  async function openGroup() {
    renderEnrichmentView();
    fireEvent.click(await screen.findByRole("button", { name: /پیش‌نویس‌های iOS/ }));
    return within(screen.getByRole("region", { name: "بررسی گروهی پیش‌نویس‌های iOS" }));
  }

  function writes() {
    return vi.mocked(api).mock.calls.filter(([, options]) => options?.method === "POST");
  }

  it("only approves explicitly selected complete drafts and opens incomplete drafts individually", async () => {
    groupDrafts();
    const group = await openGroup();
    const [first, second, inferred, unknown, wrongDate] = group.getAllByRole("checkbox");
    const approve = group.getByRole("button", { name: /تأیید موارد انتخاب‌شده/ });
    expect(approve).toBeDisabled();
    expect(first).not.toBeChecked();
    expect(second).not.toBeChecked();
    expect(inferred).toBeDisabled();
    expect(unknown).toBeDisabled();
    expect(wrongDate).toBeDisabled();
    fireEvent.click(second);
    expect(writes()).toHaveLength(0);
    fireEvent.click(approve);
    await waitFor(() => expect(group.getAllByRole("checkbox")).toHaveLength(4));
    expect(writes()).toHaveLength(1);
    expect(writes()[0][0]).toBe("/api/enrichment/second");
    expect(JSON.parse(String(writes()[0][1]?.body))).toEqual({
      amountToman: 66000, kind: "expense", note: "", occurredAt: "2024-07-23T11:00:00.000Z",
    });

    fireEvent.click(group.getAllByRole("button", { name: /^بررسی تکی/ })[1]);
    expect(screen.getByRole("button", { name: "تأیید تراکنش" })).toBeVisible();
    expect(screen.getByText("این تاریخ از متن پیام حدس زده شده است. لطفاً بررسی کن.")).toBeVisible();
  });

  it("keeps a failed item selected and retries only the remaining draft", async () => {
    groupDrafts();
    state.failOnce.add("second");
    const group = await openGroup();
    const [first, second] = group.getAllByRole("checkbox");
    fireEvent.click(first);
    fireEvent.click(second);
    fireEvent.click(group.getByRole("button", { name: /تأیید موارد انتخاب‌شده/ }));
    await waitFor(() => expect(group.getAllByRole("checkbox")).toHaveLength(4));
    expect(group.getByRole("alert")).toHaveTextContent("۱ مورد تأیید شد");
    expect(group.getAllByRole("checkbox")[0]).toBeChecked();
    expect(writes().map(([path]) => path)).toEqual(["/api/enrichment/first", "/api/enrichment/second"]);

    fireEvent.click(group.getByRole("button", { name: /تأیید موارد انتخاب‌شده/ }));
    await waitFor(() => expect(group.getAllByRole("checkbox")).toHaveLength(3));
    expect(writes().map(([path]) => path)).toEqual(["/api/enrichment/first", "/api/enrichment/second", "/api/enrichment/second"]);
  });
});

afterEach(cleanup);

describe("enrichment view", () => {
  it("prefills the amount extracted from the SMS", async () => {
    renderEnrichmentView();
    await waitFor(() => expect(screen.getByRole("button", { name: "تأیید تراکنش" })).toBeInTheDocument());
    expect((screen.getByLabelText("مبلغ به تومان") as HTMLInputElement).value).toBe("45,000");
  });

  it("shows the extracted date so the user can verify it", async () => {
    renderEnrichmentView();
    await waitFor(() => expect(screen.getByRole("button", { name: "تأیید تراکنش" })).toBeInTheDocument());
    expect(screen.getByText("تاریخ استخراج‌شده")).toBeInTheDocument();
    expect(screen.getByText("۱۴۰۳/۰۵/۰۲-۱۴:۳۰")).toBeInTheDocument();
  });

  it("offers an editable Jalali datetime prefilled with the draft date", async () => {
    renderEnrichmentView();
    await waitFor(() => expect(screen.getByRole("button", { name: "تأیید تراکنش" })).toBeInTheDocument());
    const picker = screen.getByLabelText("تاریخ و ساعت");
    expect(picker.getAttribute("data-jalali-datepicker-input")).not.toBeNull();
    expect((picker as HTMLInputElement).value).not.toBe("");
  });

  it("warns when the date was inferred from the message", async () => {
    state.draft = { ...state.draft, dateWasInferred: true };
    renderEnrichmentView();
    await waitFor(() => expect(screen.getByText("این تاریخ از متن پیام حدس زده شده است. لطفاً بررسی کن.")).toBeInTheDocument());
  });

  it("submits the draft date as an editable occurredAt value", async () => {
    renderEnrichmentView();
    await waitFor(() => expect(screen.getByRole("button", { name: "تأیید تراکنش" })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "تأیید تراکنش" }));
    const { api } = await import("@/shared/api/client");
    await waitFor(() => expect(vi.mocked(api)).toHaveBeenCalled());
    const call = vi.mocked(api).mock.calls.find(([path]) => path === "/api/enrichment/draft-1");
    expect(call).toBeDefined();
    expect(JSON.parse(String(call?.[1]?.body))).toMatchObject({ occurredAt: "2024-07-23T11:00:00.000Z" });
  });
});
