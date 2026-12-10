// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SignJWT } from "jose";
import { ACCOUNT_CHANGED_HEADER, EXPECTED_ACCOUNT_HEADER } from "../shared/contracts/auth";
import { createApp } from "../src/app";
import { createAuthenticatedApp } from "../src/features/auth/auth.routes";
import { createAuthService } from "../src/features/auth/auth.service";
import type { AuthSession, AuthStorage, AuthUser } from "../src/features/auth/auth.storage";
import { createMemoryStorage } from "../src/infrastructure/storage.memory";
import type { Storage } from "../src/infrastructure/storage";

const accessTokenSecret = "synthetic-access-secret-for-tests-only";
const refreshTokenSecret = "synthetic-refresh-secret-for-tests-only";
const origin = "https://monai.example.test";

function testStorage(): AuthStorage {
  const users = new Map<string, AuthUser>();
  const sessions = new Map<string, AuthSession>();
  return {
    findUserByUsername: async (name) => [...users.values()].find((user) => user.username === name) ?? null,
    findUserById: async (id) => users.get(id) ?? null,
    register: async (user, session) => {
      if ([...users.values()].some((candidate) => candidate.username === user.username)) return false;
      users.set(user.id, user);
      sessions.set(session.id, session);
      return true;
    },
    createSession: async (session) => { sessions.set(session.id, session); },
    isSessionActive: async (id, userId, now) => {
      const session = sessions.get(id);
      return Boolean(session && session.userId === userId && !session.revokedAt && session.expiresAt > now);
    },
    rotateSession: async (rotation) => {
      const session = sessions.get(rotation.id);
      if (!session || session.userId !== rotation.userId || session.refreshTokenHash !== rotation.currentHash || session.revokedAt || session.expiresAt <= rotation.updatedAt) return false;
      session.refreshTokenHash = rotation.nextHash;
      session.expiresAt = rotation.expiresAt;
      return true;
    },
    revokeSession: async (id, userId, now, refreshHash) => {
      const session = sessions.get(id);
      if (session?.userId === userId && (!refreshHash || session.refreshTokenHash === refreshHash)) session.revokedAt = now;
    },
  };
}

function cookiePair(response: Response, prefix: string) {
  return response.headers.getSetCookie().find((cookie) => cookie.startsWith(prefix))?.split(";", 1)[0] ?? "";
}

describe("authenticated Worker application", () => {
  let app: ReturnType<typeof createAuthenticatedApp>;
  const createChatModel = vi.fn(() => { throw new Error("model not configured"); });
  beforeEach(() => {
    const storages = new Map<string, Storage>();
    const aiPreferences = new Map<string, boolean>();
    createChatModel.mockClear();
    app = createAuthenticatedApp(createAuthService(testStorage(), { accessTokenSecret, refreshTokenSecret, secureCookies: true }), (userId) => {
      if (!storages.has(userId)) storages.set(userId, createMemoryStorage(userId));
      return createApp({
        storage: storages.get(userId)!,
        config: { aiApiKey: "synthetic-provider-key", chatHistoryLimit: 50, createChatModel },
        aiPrivacy: {
          isEnabled: async () => aiPreferences.get(userId) ?? true,
          setEnabled: async (enabled) => { aiPreferences.set(userId, enabled); },
        },
      });
    });
  });

  function call(path: string, method = "GET", cookie?: string, body?: unknown, requestOrigin?: string) {
    const headers = new Headers();
    if (cookie) headers.set("cookie", cookie);
    if (requestOrigin) headers.set("origin", requestOrigin);
    if (body !== undefined) headers.set("content-type", "application/json");
    return app(new Request(new URL(path, origin), { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }));
  }

  function register(username: string) {
    return call("/api/auth/register", "POST", undefined, { username, password: "synthetic-password" }, origin);
  }

  it("allows health and requires a browser session before accessing private APIs", async () => {
    expect((await call("/api/health")).status).toBe(200);
    for (const path of ["/api/transactions", "/api/chat/messages", "/api/enrichment", "/api/accounts", "/api/auth/me"]) {
      const response = await call(path);
      expect(response.status).toBe(401);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
    }
    expect((await call("/api/auth/login", "POST", undefined, { username: "test", password: "testing-password" }, "https://other.example.test")).status).toBe(403);
  });

  it("issues the deployed cookies and isolates transactions between registered owners", async () => {
    const first = await register("first");
    const second = await register("second");
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(first.headers.getSetCookie()).toEqual([
      expect.stringMatching(/^access_token=.*; Max-Age=900; Path=\/api; HttpOnly; SameSite=Strict; Secure$/),
      expect.stringMatching(/^refresh_token=.*; Max-Age=604800; Path=\/api\/auth; HttpOnly; SameSite=Strict; Secure$/),
    ]);
    const firstCookie = cookiePair(first, "access_token=");
    const secondCookie = cookiePair(second, "access_token=");
    const created = await call("/api/transactions/manual", "POST", firstCookie, {
      kind: "expense", amountToman: 200, occurredAt: "2026-01-03T08:00:00.000Z", note: "synthetic owner A",
    }, origin);
    expect(created.status).toBe(201);
    const { id } = await created.json();
    expect(await (await call("/api/transactions", "GET", secondCookie)).json()).toEqual({ transactions: [], nextCursor: null });
    const { user: firstUser } = await first.json();
    const staleView = await app(new Request(`${origin}/api/transactions`, {
      headers: { cookie: secondCookie, [EXPECTED_ACCOUNT_HEADER]: firstUser.id },
    }));
    expect(staleView.status).toBe(409);
    expect(staleView.headers.get(ACCOUNT_CHANGED_HEADER)).toBe("1");
    expect((await call(`/api/transactions/${id}`, "DELETE", secondCookie, undefined, origin)).status).toBe(404);
    expect(await (await call("/api/transactions", "GET", firstCookie)).json()).toMatchObject({ transactions: [{ id }] });
  }, 15_000);

  it("rotates refresh cookies once, revokes the active session on logout and allows login again", async () => {
    const first = await register("person");
    const refresh = cookiePair(first, "refresh_token=");
    const [one, two] = await Promise.all([
      call("/api/auth/refresh", "POST", refresh, undefined, origin),
      call("/api/auth/refresh", "POST", refresh, undefined, origin),
    ]);
    expect([one.status, two.status].sort()).toEqual([204, 401]);
    const rotated = one.ok ? one : two;
    const access = cookiePair(rotated, "access_token=");
    const rotatedRefresh = cookiePair(rotated, "refresh_token=");
    expect(rotatedRefresh).not.toBe(refresh);
    expect((await call("/api/auth/me", "GET", access)).status).toBe(200);
    const logout = await call("/api/auth/logout", "POST", access, undefined, origin);
    expect(logout.status).toBe(204);
    expect(logout.headers.getSetCookie()).toHaveLength(2);
    expect(logout.headers.getSetCookie().every((cookie) => cookie.includes("Max-Age=0"))).toBe(true);
    expect((await call("/api/auth/me", "GET", access)).status).toBe(401);
    expect((await call("/api/auth/refresh", "POST", rotatedRefresh, undefined, origin)).status).toBe(401);
    expect((await call("/api/auth/login", "POST", undefined, { username: "person", password: "synthetic-password" }, origin)).status).toBe(200);
  }, 15_000);

  it("accepts an unexpired prior-version access cookie for a known owner and rejects invalid audiences and expiry", async () => {
    const registered = await register("legacy");
    const { user } = await registered.json();
    const legacy = (audience: string, expiresAt: number) => new SignJWT({ userId: user.id, username: user.username, tokenType: "access" })
      .setProtectedHeader({ alg: "HS256", typ: "JWT" }).setIssuedAt().setIssuer("monai")
      .setAudience(audience).setExpirationTime(expiresAt).sign(new TextEncoder().encode(accessTokenSecret));
    const now = Math.floor(Date.now() / 1000);
    expect((await call("/api/auth/me", "GET", `access_token=${await legacy("monai-api", now + 60)}`)).status).toBe(200);
    expect((await call("/api/auth/me", "GET", `access_token=${await legacy("monai-refresh", now + 60)}`)).status).toBe(401);
    expect((await call("/api/auth/me", "GET", `access_token=${await legacy("monai-api", now - 60)}`)).status).toBe(401);
  }, 15_000);

  it("applies the AI opt-out before opening a model and keeps the preference scoped to the owner", async () => {
    const first = cookiePair(await register("privacy-a"), "access_token=");
    const second = cookiePair(await register("privacy-b"), "access_token=");
    const path = "/api/settings/ai-privacy";
    expect(await (await call(path, "GET", first)).json()).toEqual({ enabled: true });
    expect(await (await call(path, "PUT", first, { enabled: false }, origin)).json()).toEqual({ enabled: false });
    expect(await (await call(path, "GET", first)).json()).toEqual({ enabled: false });
    expect(await (await call(path, "GET", second)).json()).toEqual({ enabled: true });
    const blocked = await call("/api/chat", "POST", first, { conversationId: "conversation-1", idempotencyKey: crypto.randomUUID(), text: "سلام" }, origin);
    expect(blocked.status).toBe(403);
    expect(createChatModel).not.toHaveBeenCalled();
    expect(await (await call(path, "PUT", first, { enabled: true }, origin)).json()).toEqual({ enabled: true });
  }, 15_000);
});
