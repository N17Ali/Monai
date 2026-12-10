import type { DeviceCredential, DeviceStorage } from "./ios-device.storage";

const fields = `id, user_id AS userId, name, token_hash AS tokenHash, prefix, scope,
  created_at AS createdAt, expires_at AS expiresAt, last_used_at AS lastUsedAt, revoked_at AS revokedAt`;

export function createD1DeviceStorage(db: D1Database): DeviceStorage {
  return {
    async create(device) {
      await db.prepare(`INSERT INTO device_credentials
        (id, user_id, name, token_hash, prefix, scope, created_at, expires_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(device.id, device.userId, device.name, device.tokenHash, device.prefix, device.scope,
          device.createdAt, device.expiresAt).run();
    },
    async list(userId) {
      const { results } = await db.prepare(`SELECT ${fields} FROM device_credentials
        WHERE user_id = ? ORDER BY created_at DESC`).bind(userId).all<DeviceCredential>();
      return results;
    },
    async findActive(tokenHash, now) {
      return db.prepare(`SELECT ${fields} FROM device_credentials
        WHERE token_hash = ? AND scope = 'imports:create' AND revoked_at IS NULL AND expires_at > ?`)
        .bind(tokenHash, now).first<DeviceCredential>();
    },
    async rotate(userId, id, secret) {
      return db.prepare(`UPDATE device_credentials
        SET token_hash = ?, prefix = ?, expires_at = ?, last_used_at = NULL
        WHERE id = ? AND user_id = ? AND revoked_at IS NULL RETURNING ${fields}`)
        .bind(secret.tokenHash, secret.prefix, secret.expiresAt, id, userId).first<DeviceCredential>();
    },
    async revoke(userId, id, now) {
      const result = await db.prepare(`UPDATE device_credentials SET revoked_at = ?
        WHERE id = ? AND user_id = ? AND revoked_at IS NULL RETURNING id`).bind(now, id, userId).first();
      return result !== null;
    },
    async touch(id, tokenHash, now) {
      await db.prepare(`UPDATE device_credentials SET last_used_at = ?
        WHERE id = ? AND token_hash = ? AND revoked_at IS NULL AND (last_used_at IS NULL OR last_used_at < ?)`)
        .bind(now, id, tokenHash, now).run();
    },
    async takeAttempt(actor, bucket, limit) {
      const result = await db.prepare(`INSERT INTO ios_capture_rate_limits (actor, bucket, attempts) VALUES (?, ?, 1)
        ON CONFLICT (actor) DO UPDATE SET bucket = excluded.bucket,
        attempts = CASE WHEN excluded.bucket > bucket THEN 1 ELSE attempts + 1 END
        WHERE excluded.bucket > bucket OR (excluded.bucket = bucket AND attempts < ?) RETURNING attempts`)
        .bind(actor, bucket, limit).first();
      return result !== null;
    },
  };
}
