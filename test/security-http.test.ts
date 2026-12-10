// @vitest-environment node
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { createMemoryStorage } from "../src/infrastructure/storage.memory";
import { readJson } from "../src/shared/http";

const app = createApp({
  storage: createMemoryStorage("test-user"),
  config: { chatHistoryLimit: 50, createChatModel: () => { throw new Error("unexpected model call"); } },
});

describe("API defensive controls", () => {
  it("uses security and no-store headers on JSON responses", async () => {
    const response = await app(new Request("https://example.test/api/transactions"));
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("maps invalid JSON and unsupported content types to client errors", async () => {
    const url = "https://example.test/api/imports/clipboard";
    const broken = new Request(url, { method: "POST", headers: { "content-type": "application/json" }, body: "{" });
    const unsupported = new Request(url, { method: "POST", headers: { "content-type": "text/plain" }, body: "{}" });
    expect((await app(broken)).status).toBe(400);
    expect((await app(unsupported)).status).toBe(415);
  });

  it("enforces the actual byte limit when no length is declared", async () => {
    const body = new TextEncoder().encode(JSON.stringify({ value: "زمان" }));
    const request = new Request("https://example.test/api/transactions/manual", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    });
    expect(request.headers.has("content-length")).toBe(false);
    await expect(readJson(request, body.byteLength - 1)).rejects.toMatchObject({ status: 413 });
  });

  it("rejects state-changing requests from another origin", async () => {
    const response = await app(new Request("https://example.test/api/chat/conversations", {
      method: "POST",
      headers: { origin: "https://another.example.test" },
    }));
    expect(response.status).toBe(403);
  });
});
