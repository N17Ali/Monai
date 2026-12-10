import type { PublicUser } from "../../../shared/contracts/auth";

export type AuthUser = PublicUser & { passwordHash: string; createdAt: string };
export type AuthSession = {
  id: string;
  userId: string;
  refreshTokenHash: string;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export interface AuthStorage {
  findUserByUsername(username: string): Promise<AuthUser | null>;
  findUserById(id: string): Promise<AuthUser | null>;
  register(user: AuthUser, session: AuthSession): Promise<boolean>;
  createSession(session: AuthSession): Promise<void>;
  isSessionActive(id: string, userId: string, now: string): Promise<boolean>;
  rotateSession(session: { id: string; userId: string; currentHash: string; nextHash: string; expiresAt: string; updatedAt: string }): Promise<boolean>;
  revokeSession(id: string, userId: string, now: string, refreshTokenHash?: string): Promise<void>;
}
