import { and, eq, gt, isNull } from "drizzle-orm";
import type { Database } from "../../infrastructure/db/client";
import { authSessions, users } from "../../infrastructure/db/schema";
import type { AuthStorage } from "./auth.storage";

export function createD1AuthStorage(db: Database): AuthStorage {
  const sessionScope = (id: string, userId: string) => and(eq(authSessions.id, id), eq(authSessions.userId, userId));

  return {
    findUserByUsername: async (username) => (await db.select().from(users).where(eq(users.username, username)).limit(1))[0] ?? null,
    findUserById: async (id) => (await db.select().from(users).where(eq(users.id, id)).limit(1))[0] ?? null,
    register: async (user, session) => {
      try {
        await db.batch([db.insert(users).values(user), db.insert(authSessions).values(session)]);
        return true;
      } catch (error) {
        if (error instanceof Error && /UNIQUE constraint failed: users\.username/i.test(String(error) + String(error.cause ?? ""))) return false;
        throw error;
      }
    },
    createSession: async (session) => { await db.insert(authSessions).values(session); },
    isSessionActive: async (id, userId, now) => (await db.select({ id: authSessions.id }).from(authSessions).where(and(
      sessionScope(id, userId), isNull(authSessions.revokedAt), gt(authSessions.expiresAt, now),
    ))).length === 1,
    rotateSession: async ({ id, userId, currentHash, nextHash, expiresAt, updatedAt }) => {
      const rows = await db.update(authSessions).set({ refreshTokenHash: nextHash, expiresAt, updatedAt }).where(and(
        sessionScope(id, userId), eq(authSessions.refreshTokenHash, currentHash),
        isNull(authSessions.revokedAt), gt(authSessions.expiresAt, updatedAt),
      )).returning({ id: authSessions.id });
      return rows.length === 1;
    },
    revokeSession: async (id, userId, now, refreshTokenHash) => {
      await db.update(authSessions).set({ revokedAt: now, updatedAt: now }).where(and(
        sessionScope(id, userId), isNull(authSessions.revokedAt),
        refreshTokenHash === undefined ? undefined : eq(authSessions.refreshTokenHash, refreshTokenHash),
      ));
    },
  };
}
