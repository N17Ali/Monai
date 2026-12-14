import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { summarizeTransactions } from "../src/features/chat/summary";
import { normalizeCategoryText } from "../src/features/categories/category.domain";
import { createDb } from "../src/infrastructure/db/client";
import { createD1Storage } from "../src/infrastructure/storage.d1";
import { createMemoryStorage } from "../src/infrastructure/storage.memory";

function database(sqlite: DatabaseSync) {
  for (const migration of readdirSync("migrations").filter((file) => file.endsWith(".sql")).sort()) {
    sqlite.exec(readFileSync(`migrations/${migration}`, "utf8"));
  }
  function prepare(sql: string, values: SQLInputValue[] = []) {
    const indices = [...sql.matchAll(/\?(\d+)/g)].map((match) => Number(match[1]) - 1);
    const statement = sqlite.prepare(sql.replace(/\?\d+/g, "?"));
    const params = indices.length ? indices.map((index) => values[index]) : values;
    return {
      bind: (...next: SQLInputValue[]) => prepare(sql, next),
      all: async () => ({ results: statement.all(...params) }),
      raw: async () => statement.all(...params).map(Object.values),
      run: async () => ({ success: true, meta: statement.run(...params) }),
    };
  }
  return createDb({
    prepare,
    batch: (statements: Array<ReturnType<typeof prepare>>) => Promise.all(statements.map((statement) => statement.run())),
  } as unknown as D1Database);
}

function fixture(backend: "memory" | "d1", categoriesEnabled = true) {
  const sqlite = backend === "d1" ? new DatabaseSync(":memory:") : null;
  const db = sqlite ? database(sqlite) : null;
  const owner = (id: string) => {
    const storage = db ? createD1Storage(db, id) : createMemoryStorage(id);
    const app = createApp({ storage, categoriesEnabled, config: { chatHistoryLimit: 50, createChatModel: () => { throw new Error("disabled"); } } });
    return {
      storage,
      call: (path: string, method = "GET", data?: object) => app(new Request(`https://test.invalid/api${path}`, {
        method, headers: { "content-type": "application/json" }, body: data ? JSON.stringify(data) : undefined,
      })),
    };
  };
  return { alice: owner("alice"), bob: owner("bob"), close: () => sqlite?.close(), sqlite };
}

const input = { kind: "expense", amountToman: 10, occurredAt: "2026-12-10T07:00:00.000Z", note: "اسنپ" };
const FOOD = "default-food";
const TRANSPORT = "default-transport";

describe.each(["memory", "d1"] as const)("adaptive category endpoints over %s storage", (backend) => {
  it("isolates favorite and recent categories by owner and excludes archived categories", async () => {
    const { alice, bob, close } = fixture(backend);
    try {
      expect((await alice.call(`/categories/${TRANSPORT}/favorite`, "PATCH", { favorite: true })).status).toBe(200);
      expect((await alice.call("/transactions/manual", "POST", { ...input, categoryId: FOOD })).status).toBe(201);
      expect(await (await alice.call("/categories/preferences")).json()).toEqual({ favorites: [TRANSPORT], recent: [FOOD] });
      expect(await (await bob.call("/categories/preferences")).json()).toEqual({ favorites: [], recent: [] });
      expect((await alice.call(`/categories/${FOOD}`, "PATCH", { archived: true })).status).toBe(200);
      expect((await alice.call(`/categories/${FOOD}/favorite`, "PATCH", { favorite: true })).status).toBe(404);
      expect((await alice.call(`/categories/${TRANSPORT}/favorite`, "PATCH", { favorite: false })).status).toBe(200);
      expect(await (await alice.call("/categories/preferences")).json()).toEqual({ favorites: [], recent: [] });
    } finally { close(); }
  });

  it("previews, confirms, and undoes uncategorized word matches with context and exceptions", async () => {
    const { alice, bob, close, sqlite } = fixture(backend);
    try {
      for (const data of [input, { ...input, amountToman: 22 }, { ...input, note: "اسنپ‌فود" }, { ...input, categoryId: FOOD }]) {
        expect((await alice.call("/transactions/manual", "POST", data)).status).toBe(201);
      }
      for (const note of ["بنزین پراید", "پرداخت بنزین سراتو", "خرید پمپ بنزین پراید", "بنزین ژنراتور"]) {
        expect((await alice.call("/transactions/manual", "POST", { ...input, note })).status).toBe(201);
      }
      const gasoline = { categoryId: TRANSPORT, kind: input.kind, note: "بنزین", exclude: "ژنراتور" };
      const gasolinePreview = await (await alice.call("/categories/bulk-preview", "POST", gasoline)).json();
      expect(gasolinePreview.count).toBe(2);
      expect(gasolinePreview.notes).toEqual(expect.arrayContaining(["بنزین پراید", "پرداخت بنزین سراتو"]));
      expect((await alice.call("/category-rules", "POST", { categoryId: TRANSPORT, kind: input.kind, note: "بنزین" })).status).toBe(201);
      expect(await (await alice.call("/category-rules")).json()).toMatchObject({ rules: [{ note: "بنزین", categoryId: TRANSPORT }] });
      const bulk = { categoryId: TRANSPORT, kind: input.kind, note: input.note };
      const response = await alice.call("/categories/bulk-preview", "POST", bulk);
      expect(response.status).toBe(200);
      const preview = await response.json();
      expect(preview).toMatchObject({ count: 2, amountRial: 320, truncated: false });
      expect((await alice.storage.transactions.listVerified()).filter((item) => item.categoryId === null)).toHaveLength(7);
      expect((await bob.call("/categories/bulk-apply", "POST", { token: preview.token })).status).toBe(404);
      for (let attempt = 0; attempt < 2; attempt++) {
        expect(await (await alice.call("/categories/bulk-apply", "POST", { token: preview.token })).json()).toEqual({ status: "applied" });
      }
      expect((await alice.storage.transactions.listVerified()).filter((item) => item.categoryId === TRANSPORT)).toHaveLength(2);
      for (let attempt = 0; attempt < 2; attempt++) {
        expect(await (await alice.call("/categories/bulk-undo", "POST", { token: preview.token })).json()).toEqual({ status: "undone" });
      }
      expect((await alice.storage.transactions.listVerified()).filter((item) => item.categoryId === null)).toHaveLength(7);
      if (sqlite) expect(sqlite.prepare("SELECT COUNT(*) AS count FROM category_feedback").get()).toMatchObject({ count: 5 });
      expect((await alice.call("/categories/bulk-apply", "POST", { token: preview.token })).status).toBe(409);
    } finally { close(); }
  });

  it("previews more than 30 matches and applies only selected IDs", async () => {
    const { alice, close } = fixture(backend);
    try {
      for (let index = 0; index < 35; index++) {
        expect((await alice.call("/transactions/manual", "POST", input)).status).toBe(201);
      }
      const result = await (await alice.call("/categories/bulk-preview", "POST", { kind: input.kind, note: input.note, categoryId: TRANSPORT })).json();
      expect(result.matches).toHaveLength(35);
      const [first, second] = result.matches;
      const apply = (ids: string[]) => alice.call("/categories/bulk-apply", "POST", { token: result.token, ids });
      expect((await apply([first.id, first.id])).status).toBe(409);
      expect((await apply([first.id, "outside-preview"])).status).toBe(409);
      expect((await apply([first.id])).status).toBe(200);
      expect((await apply([first.id])).status).toBe(200);
      expect((await apply([second.id])).status).toBe(409);
      expect((await alice.storage.transactions.listVerified()).filter((item) => item.categoryId === TRANSPORT).map(({ id }) => id)).toEqual([first.id]);
      expect((await alice.call("/categories/bulk-undo", "POST", { token: result.token })).status).toBe(200);
      expect((await alice.storage.transactions.listVerified()).every((item) => item.categoryId === null)).toBe(true);
    } finally { close(); }
  });

  it("rejects stale operations atomically and expires unapplied previews", async () => {
    const { alice, close } = fixture(backend);
    try {
      for (let index = 0; index < 2; index++) await alice.call("/transactions/manual", "POST", input);
      const [first, second] = await alice.storage.transactions.listVerified();
      const cue = { kind: "expense" as const, note: input.note };
      const bulk = { ...cue, categoryId: TRANSPORT };
      const stale = await (await alice.call("/categories/bulk-preview", "POST", bulk)).json();
      await alice.call(`/transactions/${first.id}`, "PATCH", { ...input, amountToman: 99 });
      expect((await alice.call("/categories/bulk-apply", "POST", { token: stale.token })).status).toBe(409);
      expect((await alice.storage.transactions.listVerified()).every((item) => item.categoryId === null)).toBe(true);

      const expired = await alice.storage.transactions.categoryBulk.preview(cue, TRANSPORT, Date.now() - 3_600_000);
      expect((await alice.call("/categories/bulk-apply", "POST", { token: expired.token })).status).toBe(409);

      const fresh = await (await alice.call("/categories/bulk-preview", "POST", bulk)).json();
      expect((await alice.call("/categories/bulk-apply", "POST", { token: fresh.token })).status).toBe(200);
      await alice.call(`/transactions/${first.id}/category`, "PATCH", { categoryId: FOOD });
      expect((await alice.call("/categories/bulk-undo", "POST", { token: fresh.token })).status).toBe(409);
      const after = await alice.storage.transactions.listVerified();
      expect(after.find((item) => item.id === first.id)).toMatchObject({ categoryId: FOOD, amountRial: 990 });
      expect(after.find((item) => item.id === second.id)).toMatchObject({ categoryId: TRANSPORT });
    } finally { close(); }
  });

  it("writes only the owner's verified category and records changes once", async () => {
    const { alice, bob, close, sqlite } = fixture(backend);
    try {
      const creation = await alice.call("/transactions/manual", "POST", {
        ...input, occurredAt: "2026-12-10T07:00:38.420Z", amountToman: 10.1, categoryId: FOOD,
      });
      expect(creation.status).toBe(201);
      const { id } = await creation.json();
      const [before] = await alice.storage.transactions.listVerified();
      const patch = `/transactions/${id}/category`;
      expect((await bob.call(patch, "PATCH", { categoryId: TRANSPORT })).status).toBe(404);
      expect((await alice.call(patch, "PATCH", { categoryId: TRANSPORT, amountToman: 100 })).status).toBe(400);
      expect((await alice.call(patch, "PATCH", { categoryId: "default-salary" })).status).toBe(400);
      expect((await alice.call(patch, "PATCH", { categoryId: TRANSPORT })).status).toBe(200);
      const [assigned] = await alice.storage.transactions.listVerified();
      expect(assigned).toEqual({ ...before, categoryId: TRANSPORT, categoryAssignedAt: assigned.categoryAssignedAt });
      expect((await alice.call(patch, "PATCH", { categoryId: TRANSPORT })).status).toBe(200);
      expect((await alice.storage.transactions.listVerified())[0]).toEqual(assigned);
      expect((await alice.call(patch, "PATCH", { categoryId: null })).status).toBe(200);
      const [cleared] = await alice.storage.transactions.listVerified();
      expect(cleared).toEqual({ ...assigned, categoryId: null, categoryAssignedAt: cleared.categoryAssignedAt });
      if (sqlite) expect(sqlite.prepare("SELECT old_category_id, new_category_id FROM category_feedback ORDER BY id").all()).toEqual([
        { old_category_id: null, new_category_id: FOOD },
        { old_category_id: FOOD, new_category_id: TRANSPORT },
        { old_category_id: TRANSPORT, new_category_id: null },
      ]);
    } finally { close(); }
  });

  it("verifies with a category and clears it when the kind becomes incompatible", async () => {
    const { alice, close } = fixture(backend);
    try {
      await alice.storage.transactions.createDraft({
        id: "draft", source: "clipboard", kind: "expense", amountRial: 100,
        occurredAt: input.occurredAt, sourceDateText: null, dateWasInferred: false,
        bankId: null, accountId: null, balanceAfterRial: null, originalMessage: "test draft",
        fingerprint: "draft-fingerprint", extractionMeta: "{}",
      });
      expect((await alice.call("/enrichment/draft", "POST", { ...input, categoryId: FOOD })).status).toBe(200);
      expect((await alice.storage.transactions.listVerified())[0].categoryId).toBe(FOOD);
      expect((await alice.call("/transactions/draft", "PATCH", { ...input, kind: "income" })).status).toBe(200);
      expect((await alice.storage.transactions.listVerified())[0]).toMatchObject({ kind: "income", categoryId: null });
    } finally { close(); }
  });

  it("persists assignments, retains omitted values, clears explicitly, and scopes taxonomy", async () => {
    const setup = fixture(backend);
    const { alice, bob } = setup;
    try {
      const created = await alice.call("/categories", "POST", { type: "expense", name: "فعالیت" });
      expect(created.status).toBe(201);
      const { category } = await created.json();
      expect((await bob.call("/transactions/manual", "POST", { ...input, categoryId: category.id })).status).toBe(400);
      expect((await alice.call("/transactions/manual", "POST", { ...input, categoryId: "default-salary" })).status).toBe(400);
      const manual = await alice.call("/transactions/manual", "POST", { ...input, categoryId: category.id });
      expect(manual.status).toBe(201);
      const { id } = await manual.json();
      expect((await alice.call(`/categories/${category.id}`, "PATCH", { archived: true })).status).toBe(200);
      expect((await alice.call(`/transactions/${id}`, "PATCH", { ...input, note: "یادداشت جدید" })).status).toBe(200);
      expect((await alice.storage.transactions.listVerified())[0]).toMatchObject({ categoryId: category.id, categorySource: "manual", userNote: "یادداشت جدید" });
      expect((await alice.call(`/transactions/${id}`, "PATCH", { ...input, categoryId: category.id })).status).toBe(400);
      expect((await alice.call(`/transactions/${id}`, "PATCH", { ...input, categoryId: null })).status).toBe(200);
      expect((await alice.storage.transactions.listVerified())[0].categoryId).toBeNull();
      if (setup.sqlite) expect(setup.sqlite.prepare("SELECT COUNT(*) AS count FROM category_feedback").get()).toMatchObject({ count: 2 });
    } finally { setup.close(); }
  });

  it("uses explicit rules and owner-scoped, conservative exact-note learning", async () => {
    const { alice, bob, close } = fixture(backend);
    try {
      const suggest = async (owner: typeof alice, note: string) => (await owner.call("/categories/suggest", "POST", { kind: "expense", note })).json();
      for (let index = 0; index < 3; index++) {
        expect((await alice.call("/transactions/manual", "POST", { ...input, categoryId: TRANSPORT })).status).toBe(201);
      }
      expect(await suggest(alice, input.note)).toEqual({ suggestions: [{ categoryId: TRANSPORT, reason: "previous_choices" }] });
      expect(await suggest(alice, "اسنپ‌فود")).toEqual({ suggestions: [] });
      expect(await suggest(alice, "رمز یکبار مصرف")).toEqual({ suggestions: [] });
      expect(await suggest(bob, input.note)).toEqual({ suggestions: [] });
      const rule = async (categoryId: string) => (await alice.call("/category-rules", "POST", { kind: "expense", note: input.note, categoryId })).json();
      const foodRule = await rule(FOOD);
      expect(await suggest(alice, input.note)).toEqual({ suggestions: [{ categoryId: FOOD, reason: "rule" }] });
      await rule(TRANSPORT);
      expect(await suggest(alice, input.note)).toEqual({ suggestions: [], conflict: true });
      expect((await alice.call(`/category-rules/${foodRule.rule.id}`, "PATCH", { enabled: false })).status).toBe(200);
      expect(await suggest(alice, input.note)).toEqual({ suggestions: [{ categoryId: TRANSPORT, reason: "rule" }] });
    } finally { close(); }
  });
});

it("disables category routes and assignment writes while preserving ordinary transactions", async () => {
  const { alice } = fixture("memory", false);
  expect(await (await alice.call("/categories")).json()).toEqual({ enabled: false, categories: [] });
  expect((await alice.call("/categories/suggest", "POST", { kind: "expense", note: input.note })).status).toBe(404);
  expect((await alice.call("/transactions/manual", "POST", { ...input, categoryId: null })).status).toBe(404);
  expect((await alice.call("/transactions/manual", "POST", input)).status).toBe(201);
});

it("normalizes Persian markers and reconciles category and legacy rows in the aggregate", () => {
  expect(normalizeCategoryText("  شركت‌  علی ١۲ ")).toBe("شرکت علی 12");
  const rows = [
    { ...input, userNote: null, kind: "expense" as const, amountRial: 105, categoryId: FOOD },
    { ...input, userNote: null, kind: "expense" as const, amountRial: 55, categoryId: "legacy" },
  ];
  const taxonomy = [{ id: FOOD, parentId: null, type: "expense" as const, archived: true, name: "خوراک" }];
  const summary = summarizeTransactions(rows, { groupBy: "category" }, taxonomy);
  expect(summary.totalToman).toBe(16);
  expect(summary.groups).toMatchObject([{ categoryId: FOOD, totalToman: 10.5 }, { categoryId: null, totalToman: 5.5 }]);
  expect(summarizeTransactions(rows, { groupBy: "category", categoryIds: [FOOD] }, taxonomy).totalToman).toBe(10.5);
});
