import type { DeviceCredential, DeviceStorage } from "./ios-device.storage";

export function createMemoryDeviceStorage(): DeviceStorage {
  const devices = new Map<string, DeviceCredential>();
  const attempts = new Map<string, { bucket: number; count: number }>();
  return {
    async create(device) {
      devices.set(device.id, device);
    },
    async list(userId) {
      return [...devices.values()]
        .filter((device) => device.userId === userId)
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
    },
    async findActive(tokenHash, now) {
      return [...devices.values()].find((device) =>
        device.tokenHash === tokenHash && device.revokedAt === null && device.expiresAt > now) ?? null;
    },
    async rotate(userId, id, secret) {
      const device = devices.get(id);
      if (!device || device.userId !== userId || device.revokedAt !== null) return null;
      const rotated = { ...device, ...secret, lastUsedAt: null };
      devices.set(id, rotated);
      return rotated;
    },
    async revoke(userId, id, now) {
      const device = devices.get(id);
      if (!device || device.userId !== userId || device.revokedAt !== null) return false;
      devices.set(id, { ...device, revokedAt: now });
      return true;
    },
    async touch(id, tokenHash, now) {
      const device = devices.get(id);
      if (device && device.tokenHash === tokenHash && device.revokedAt === null &&
          (device.lastUsedAt === null || device.lastUsedAt < now)) {
        devices.set(id, { ...device, lastUsedAt: now });
      }
    },
    async takeAttempt(actor, bucket, limit) {
      const previous = attempts.get(actor);
      if (previous && (bucket < previous.bucket || (bucket === previous.bucket && previous.count >= limit))) return false;
      attempts.set(actor, { bucket, count: previous?.bucket === bucket ? previous.count + 1 : 1 });
      return true;
    },
  };
}
