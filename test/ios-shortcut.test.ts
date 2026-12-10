import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { iosShortcutImportResponseSchema } from "../shared/contracts/api";
import { createApp } from "../src/app";
import { createD1IosCapture } from "../src/features/imports/ios-capture.d1";
import { isIosCaptureDeviceRequest, type IosCaptureOptions } from "../src/features/imports/ios-capture.routes";
import { createMemoryDeviceStorage } from "../src/features/imports/ios-device.memory";
import { createMemoryStorage } from "../src/infrastructure/storage.memory";

const origin = "https://monai.test";
const devices = "/api/imports/ios-devices";
const capture = "/api/imports/ios-shortcut";
const message = "بانک تجارت پرداخت ۴۵۰٬۰۰۰ ریال، حساب 123456789، ۱۴۰۳/۰۵/۰۲-۱۴:۳۰، مانده ۹۰٬۰۰۰ ریال";
const authenticateSession = async (request: Request) => request.headers.get("x-test-session");

it.each([
  ["POST", capture, true],
  ["POST", `${capture}/test`, true],
  ["GET", capture, false],
  ["OPTIONS", `${capture}/test`, false],
  ["POST", `${capture}/`, false],
  ["POST", `${capture}/testing`, false],
  ["POST", `${capture}%2Ftest`, false],
  ["POST", `${devices}/test`, false],
  ["POST", "/api/chat", false],
])("restricts device ingress to exact capture POST paths (%s %s)", (method, path, allowed) => {
  expect(isIosCaptureDeviceRequest(new Request(`${origin}${path}`, { method }))).toBe(allowed);
});

// Exercise the real migrations, SQL statements and constraints with SQLite.
// The facade implements only D1 methods used by these adapters.
function fakeD1(sqlite: DatabaseSync) {
  const migrationDirectory = resolve("migrations");
  for (const migration of readdirSync(migrationDirectory).filter((file) => file.endsWith(".sql")).sort()) {
    sqlite.exec(readFileSync(resolve(migrationDirectory, migration), "utf8"));
  }
  function prepare(sql: string, params: SQLInputValue[] = []) {
    const statement = sqlite.prepare(sql);
    return {
      bind: (...values: SQLInputValue[]) => prepare(sql, values),
      first: async () => statement.get(...params) ?? null,
      all: async () => ({ results: statement.all(...params) }),
      raw: async () => statement.all(...params).map(Object.values),
      run: async () => ({ success: true, meta: statement.run(...params) }),
    };
  }
  return { prepare } as unknown as D1Database;
}

function setup(backend: "memory" | "d1" = "memory") {
  const alice = createMemoryStorage("alice");
  const bob = createMemoryStorage("bob");
  const sqlite = backend === "d1" ? new DatabaseSync(":memory:") : null;
  const stores = sqlite ? createD1IosCapture(fakeD1(sqlite), authenticateSession) : {
    devices: createMemoryDeviceStorage(),
    authenticateSession,
    transactionsForOwner: (id: string) => id === "alice" ? alice.transactions : bob.transactions,
  } satisfies IosCaptureOptions;
  let now = Date.parse("2026-12-10T12:05:45.000Z");
  const app = createApp({
    storage: alice,
    config: { chatHistoryLimit: 10, createChatModel: () => { throw new Error("AI called during capture"); } },
    iosShortcutCapture: { ...stores, now: () => now },
  });
  const request = (path: string, options: { method?: string; owner?: string; token?: string; body?: unknown; requestOrigin?: string } = {}) => {
    const headers = new Headers({ "content-type": "application/json" });
    if (options.owner) {
      headers.set("origin", options.requestOrigin ?? origin);
      headers.set("x-test-session", options.owner);
    }
    if (options.token) headers.set("authorization", `Bearer ${options.token}`);
    return app(new Request(`${origin}${path}`, { method: options.method, headers, body: JSON.stringify(options.body) }));
  };
  const issueDevice = async (owner = "alice") => {
    const response = await request(devices, { method: "POST", owner, body: { name: "iPhone" } });
    expect(response.status).toBe(201);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    return await response.json() as { token: string; device: { id: string; lastUsedAt: string | null } };
  };
  const post = (token: string, body: unknown) => request(capture, { method: "POST", token, body });
  const drafts = (owner = "alice") => stores.transactionsForOwner(owner).listDrafts();
  return { request, issueDevice, post, drafts, stores, sqlite, advance: (delta: number) => { now += delta; } };
}

describe.each(["memory", "d1"] as const)("iOS capture through %s", (backend) => {
  it("isolates device ownership, hides the credential and restricts device access", async () => {
    const { request, issueDevice, post, drafts, sqlite } = setup(backend);
    const { device, token } = await issueDevice();
    expect(token).toMatch(/^monai_ios_[a-f0-9]{64}$/);
    const stored = sqlite?.prepare("SELECT * FROM device_credentials").get();
    if (stored) {
      expect(stored.token_hash).toMatch(/^[a-f0-9]{64}$/);
      expect(JSON.stringify(stored)).not.toContain(token);
    }
    expect(await (await request(devices, { owner: "bob" })).json()).toEqual({ devices: [] });
    const ownDevice = await (await request(devices, { owner: "alice" })).json();
    expect(JSON.stringify(ownDevice)).not.toContain(token);
    expect(JSON.stringify(ownDevice)).not.toContain("tokenHash");
    expect((await request(`${devices}/${device.id}`, { method: "DELETE", owner: "bob" })).status).toBe(404);
    expect((await request(devices, { method: "POST", owner: "alice", requestOrigin: "https://other.test", body: { name: "another" } })).status).toBe(403);
    expect((await request("/api/transactions", { token })).status).toBe(403);
    expect((await request("/api/chat", { token })).status).toBe(403);
    expect((await request(devices, { token })).status).toBe(401);
    expect((await request(`${capture}/test`, { method: "POST", token })).status).toBe(200);
    expect(await drafts()).toHaveLength(0);

    const result = await post(token, { text: message, receivedAt: "2026-12-10T04:30:00+03:30", userId: "bob", source: "manual" });
    expect(result.status).toBe(201);
    const body = await result.json();
    expect(iosShortcutImportResponseSchema.parse(body)).toMatchObject({ status: "draft_created" });
    expect(JSON.stringify(body)).not.toContain(message);
    expect(await drafts("bob")).toHaveLength(0);
    expect(await drafts()).toEqual([expect.objectContaining({
      source: "ios_shortcut", status: "needs_review", amountRial: 450000, dateWasInferred: false, occurredAt: "2024-07-23T11:00:00.000Z",
    })]);
  });

  it("handles cutoff, retries and whitespace without collapsing separate purchases", async () => {
    const { issueDevice, post, drafts } = setup(backend);
    const { token } = await issueDevice();
    const requestId = crypto.randomUUID();
    const first = await Promise.all([post(token, { text: message, requestId }), post(token, { text: message, requestId })]);
    expect(first.map((response) => response.status).sort()).toEqual([200, 201]);
    expect((await post(token, { text: message.replace("تجارت پرداخت", "تجارت   پرداخت") })).status).toBe(200);
    const second = message.replace("۱۴:۳۰", "۱۴:۳۱");
    expect((await post(token, { text: second, requestId })).status).toBe(200);
    expect((await post(token, { text: second })).status).toBe(201);
    const fallback = await post(token, { text: "بلو ٤١٨٬٠٠٠ ریال از حساب شما پرید.", receivedAt: "2026-12-09T08:30:00+03:30" });
    expect(fallback.status).toBe(201);
    expect(await drafts()).toEqual(expect.arrayContaining([expect.objectContaining({
      amountRial: 418000, occurredAt: "2026-12-09T05:00:00.000Z", dateWasInferred: true,
    })]));
    expect(await drafts()).toHaveLength(3);
  });

  it("blocks OTP, rejects invalid and large messages, and expires, rotates and revokes devices", async () => {
    const { request, issueDevice, post, drafts, advance } = setup(backend);
    const { device, token } = await issueDevice();
    expect((await request(capture, { method: "POST", body: { text: message } })).status).toBe(401);
    expect(await (await post(token, { text: `${message} رمز پویا ۱۲۳۴۵۶` })).json()).toEqual({ status: "sensitive_blocked" });
    for (const body of [{ text: "پیام نامشخص" }, { text: message, receivedAt: "invalid" }, { text: "X".repeat(33_000) }]) {
      const response = await post(token, body);
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ status: "invalid_message" });
    }
    expect(await drafts()).toEqual([]);
    advance(91 * 86_400_000);
    expect((await post(token, { text: message })).status).toBe(401);
    const rotated = await request(`${devices}/${device.id}/rotate`, { method: "POST", owner: "alice" });
    const { token: newToken } = await rotated.json() as { token: string };
    expect(rotated.status).toBe(200);
    expect((await post(token, { text: message })).status).toBe(401);
    expect((await post(newToken, { text: message })).status).toBe(201);
    expect((await request(`${devices}/${device.id}`, { method: "DELETE", owner: "alice" })).status).toBe(200);
    expect((await post(newToken, { text: message })).status).toBe(401);
    expect(await drafts()).toHaveLength(1);
  });

  it("caps concurrent attempts per device and owner and recovers after the reset", async () => {
    const { request, issueDevice, advance } = setup(backend);
    const probe = (token: string) => request(`${capture}/test`, { method: "POST", token });
    const credentials = await Promise.all(Array.from({ length: 4 }, () => issueDevice()));
    const checks = await Promise.all(credentials.slice(0, 3).map(async ({ token }) =>
      Promise.all(Array.from({ length: 16 }, () => probe(token)))));
    for (const responses of checks) {
      expect(responses.filter((response) => response.status === 200)).toHaveLength(15);
      expect(responses.find((response) => response.status === 429)?.headers.get("retry-after")).toBe("15");
    }
    expect((await probe(credentials[3].token)).status).toBe(429);
    advance(15_000);
    expect((await probe(credentials[0].token)).status).toBe(200);
  });
});
