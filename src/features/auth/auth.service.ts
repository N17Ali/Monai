import { compare, hash } from "bcryptjs";
import { jwtVerify, SignJWT } from "jose";
import { ApiError } from "../../../shared/contracts/api";
import type { AuthCredentials, PublicUser } from "../../../shared/contracts/auth";
import { json } from "../../shared/http";
import type { AuthSession, AuthStorage } from "./auth.storage";

const ACCESS_TTL = 15 * 60;
const REFRESH_TTL = 7 * 24 * 60 * 60;
const ACCESS_COOKIE = { name: "access_token", path: "/api", age: ACCESS_TTL };
const REFRESH_COOKIE = { name: "refresh_token", path: "/api/auth", age: REFRESH_TTL };
const ISSUER = "monai";
const audience = { access: "monai-api", refresh: "monai-refresh" };
const encoder = new TextEncoder();
const loginRequired = () => new ApiError(401, "برای ادامه وارد حساب شوید");
const invalidSession = () => new ApiError(401, "نشست معتبر نیست");
const duplicateUsername = () => new ApiError(409, "این نام کاربری قبلاً ثبت شده است");

type TokenType = "access" | "refresh";
type TokenClaims = { userId: string; username: string; sessionId?: string };
type Config = { accessTokenSecret: string; refreshTokenSecret: string; secureCookies: boolean };
type Tokens = { access: string; refresh: string; refreshHash: string; expiresAt: string };
type CookieSpec = typeof ACCESS_COOKIE;

export type AuthService = {
  register(input: AuthCredentials): Promise<Response>;
  login(input: AuthCredentials): Promise<Response>;
  refresh(request: Request): Promise<Response>;
  logout(request: Request): Promise<Response>;
  authenticate(request: Request): Promise<PublicUser>;
};

function readCookie(request: Request, name: string) {
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const equals = part.indexOf("=");
    if (equals > 0 && part.slice(0, equals).trim() === name) return part.slice(equals + 1).trim();
  }
}

async function hashToken(token: string) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(token));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function publicUser({ id, username }: PublicUser): PublicUser {
  return { id, username };
}

export function createAuthService(storage: AuthStorage, config: Config): AuthService {
  if (config.accessTokenSecret.length < 32 || config.refreshTokenSecret.length < 32) {
    throw new Error("Authentication signing keys are missing or invalid");
  }
  const keys = {
    access: encoder.encode(config.accessTokenSecret),
    refresh: encoder.encode(config.refreshTokenSecret),
  };

  async function verify(token: string | undefined, type: TokenType): Promise<TokenClaims | undefined> {
    if (!token || token.length > 2048) return;
    try {
      const { payload } = await jwtVerify(token, keys[type], {
        algorithms: ["HS256"], issuer: ISSUER, audience: audience[type], requiredClaims: ["exp"],
      });
      if (payload.tokenType !== type || typeof payload.userId !== "string" || typeof payload.username !== "string") return;
      const sessionId = typeof payload.sessionId === "string" ? payload.sessionId : undefined;
      if (type === "refresh" && !sessionId) return;
      return { userId: payload.userId, username: payload.username, sessionId };
    } catch {
      return undefined;
    }
  }

  function sign(type: TokenType, user: PublicUser, sessionId: string, now: number) {
    const token = new SignJWT({ userId: user.id, username: user.username, tokenType: type, sessionId })
      .setProtectedHeader({ alg: "HS256", typ: "JWT" }).setIssuedAt(now)
      .setIssuer(ISSUER).setAudience(audience[type]).setExpirationTime(now + (type === "access" ? ACCESS_TTL : REFRESH_TTL));
    if (type === "refresh") token.setJti(crypto.randomUUID());
    return token.sign(keys[type]);
  }

  async function issue(user: PublicUser, sessionId: string): Promise<Tokens> {
    const now = Math.floor(Date.now() / 1000);
    const [access, refresh] = await Promise.all([sign("access", user, sessionId, now), sign("refresh", user, sessionId, now)]);
    return { access, refresh, refreshHash: await hashToken(refresh), expiresAt: new Date((now + REFRESH_TTL) * 1000).toISOString() };
  }

  function setCookie(response: Response, spec: CookieSpec, value?: string) {
    response.headers.append("set-cookie", `${spec.name}=${value ?? ""}; Max-Age=${value ? spec.age : 0}; Path=${spec.path}; HttpOnly; SameSite=Strict${config.secureCookies ? "; Secure" : ""}`);
  }

  function withSessionCookies(response: Response, tokens?: Tokens) {
    setCookie(response, ACCESS_COOKIE, tokens?.access);
    setCookie(response, REFRESH_COOKIE, tokens?.refresh);
    return response;
  }

  async function newSession(user: PublicUser) {
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    const tokens = await issue(user, id);
    const session: AuthSession = {
      id, userId: user.id, refreshTokenHash: tokens.refreshHash, expiresAt: tokens.expiresAt,
      revokedAt: null, createdAt, updatedAt: createdAt,
    };
    return { tokens, session };
  }

  return {
    register: async (input) => {
      if (await storage.findUserByUsername(input.username)) throw duplicateUsername();
      const user = { id: crypto.randomUUID(), username: input.username, passwordHash: await hash(input.password, 12), createdAt: new Date().toISOString() };
      const { session, tokens } = await newSession(user);
      if (!(await storage.register(user, session))) throw duplicateUsername();
      return withSessionCookies(json({ user: publicUser(user) }, { status: 201 }), tokens);
    },
    login: async (input) => {
      const user = await storage.findUserByUsername(input.username);
      if (!user || !(await compare(input.password, user.passwordHash))) throw new ApiError(401, "نام کاربری یا رمز عبور نادرست است");
      const { session, tokens } = await newSession(user);
      await storage.createSession(session);
      return withSessionCookies(json({ user: publicUser(user) }), tokens);
    },
    refresh: async (request) => {
      const refresh = readCookie(request, REFRESH_COOKIE.name);
      const payload = await verify(refresh, "refresh");
      if (!refresh || !payload?.sessionId) throw invalidSession();
      const user = await storage.findUserById(payload.userId);
      if (!user) throw invalidSession();
      const tokens = await issue(user, payload.sessionId);
      const updatedAt = new Date().toISOString();
      const rotated = await storage.rotateSession({
        id: payload.sessionId, userId: user.id, currentHash: await hashToken(refresh),
        nextHash: tokens.refreshHash, expiresAt: tokens.expiresAt, updatedAt,
      });
      if (!rotated) throw invalidSession();
      return withSessionCookies(new Response(null, { status: 204 }), tokens);
    },
    logout: async (request) => {
      const now = new Date().toISOString();
      const access = await verify(readCookie(request, ACCESS_COOKIE.name), "access");
      if (access?.sessionId) {
        await storage.revokeSession(access.sessionId, access.userId, now);
      } else {
        const refresh = readCookie(request, REFRESH_COOKIE.name);
        const payload = await verify(refresh, "refresh");
        if (refresh && payload?.sessionId) await storage.revokeSession(payload.sessionId, payload.userId, now, await hashToken(refresh));
      }
      return withSessionCookies(new Response(null, { status: 204 }));
    },
    authenticate: async (request) => {
      const payload = await verify(readCookie(request, ACCESS_COOKIE.name), "access");
      if (!payload) throw loginRequired();
      // Older access tokens have no session ID. They retain their original
      // expiry, and their next refresh issues a revocable access token.
      if (payload.sessionId && !(await storage.isSessionActive(payload.sessionId, payload.userId, new Date().toISOString()))) throw loginRequired();
      const user = await storage.findUserById(payload.userId);
      if (!user) throw loginRequired();
      return publicUser(user);
    },
  };
}
