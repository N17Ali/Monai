export type DeviceCredential = {
  id: string;
  userId: string;
  name: string;
  tokenHash: string;
  prefix: string;
  scope: "imports:create";
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
};

export type DeviceSecret = Pick<DeviceCredential, "tokenHash" | "prefix" | "expiresAt">;

export type DeviceStorage = {
  create(device: DeviceCredential): Promise<void>;
  list(userId: string): Promise<DeviceCredential[]>;
  findActive(tokenHash: string, now: string): Promise<DeviceCredential | null>;
  rotate(userId: string, id: string, secret: DeviceSecret): Promise<DeviceCredential | null>;
  revoke(userId: string, id: string, now: string): Promise<boolean>;
  touch(id: string, tokenHash: string, now: string): Promise<void>;
  takeAttempt(actor: string, bucket: number, limit: number): Promise<boolean>;
};
