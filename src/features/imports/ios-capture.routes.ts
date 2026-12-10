import { iosDeviceNameSchema, iosDeviceSchema } from "../../../shared/contracts/api";
import { iosShortcutImportSchema } from "../../../shared/contracts/transaction";
import { json } from "../../shared/http";
import type { TransactionStorage } from "../transactions/transaction.storage";
import { importBankMessage, sha256 } from "./import.service";
import type { DeviceCredential, DeviceStorage } from "./ios-device.storage";

const capturePath = "/api/imports/ios-shortcut";
const captureTestPath = `${capturePath}/test`;
const devicesPath = "/api/imports/ios-devices";
const windowMs = 60_000;
const bodyLimit = 32 * 1024;
const credentialLifetimeMs = 90 * 86_400_000;

export function isIosCaptureDeviceRequest(request: Pick<Request, "method" | "url">) {
  if (request.method !== "POST") return false;
  const { pathname } = new URL(request.url);
  return pathname === capturePath || pathname === captureTestPath;
}

export type IosCaptureOptions = {
  devices: DeviceStorage;
  authenticateSession(request: Request): Promise<string | null>;
  transactionsForOwner(ownerId: string): TransactionStorage;
  now?: () => number;
};

async function newCredential(now: number) {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const token = "monai_ios_" + Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return {
    token,
    secret: { tokenHash: await sha256(token), prefix: token.slice(0, 18), expiresAt: new Date(now + credentialLifetimeMs).toISOString() },
  };
}

async function readBoundedJson(request: Request): Promise<unknown> {
  if (!request.body || Number(request.headers.get("content-length")) > bodyLimit ||
      request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") return null;
  const reader = request.body.getReader();
  const bytes = new Uint8Array(bodyLimit);
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (length + value.byteLength > bodyLimit) {
        await reader.cancel();
        return null;
      }
      bytes.set(value, length);
      length += value.byteLength;
    }
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, length)));
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

function privateResponse(data: unknown, status = 200, headers?: Record<string, string>) {
  return json(data, { status, headers: { "cache-control": "no-store", ...headers } });
}

export function createIosCaptureRoutes(options: IosCaptureOptions) {
  const nowMs = options.now ?? Date.now;
  const devices = options.devices;

  async function capture(request: Request, testOnly: boolean) {
    if (request.method !== "POST") return privateResponse({ error: "روش درخواست معتبر نیست" }, 405, { Allow: "POST" });
    const token = request.headers.get("authorization")?.match(/^Bearer (monai_ios_[a-f0-9]{64})$/i)?.[1];
    if (!token) return privateResponse({ error: "دسترسی دستگاه معتبر نیست" }, 401);
    const now = nowMs();
    const timestamp = new Date(now).toISOString();
    const tokenHash = await sha256(token);
    const device = await devices.findActive(tokenHash, timestamp);
    if (!device) return privateResponse({ error: "دسترسی دستگاه معتبر نیست" }, 401);

    const bucket = Math.floor(now / windowMs);
    if (!await devices.takeAttempt(`device:${device.id}`, bucket, 15) ||
        !await devices.takeAttempt(`owner:${device.userId}`, bucket, 45)) {
      return privateResponse({ error: "تعداد درخواست‌ها بیش از حد مجاز است" }, 429, {
        "retry-after": String(Math.ceil((windowMs - now % windowMs) / 1000)),
      });
    }
    if (testOnly) return privateResponse({ status: "connected" });

    const input = iosShortcutImportSchema.safeParse(await readBoundedJson(request));
    if (!input.success) return privateResponse({ status: "invalid_message" }, 400);
    const result = await importBankMessage(options.transactionsForOwner(device.userId), input.data, "ios_shortcut", {
      deviceId: device.id,
      now: timestamp,
    });
    if (result.status === "draft_created" || result.status === "duplicate") {
      await devices.touch(device.id, tokenHash, timestamp);
    }
    return privateResponse(result, result.status === "draft_created" ? 201 : result.status === "invalid_message" ? 400 : 200);
  }

  async function manage(request: Request, path: string) {
    const owner = await options.authenticateSession(request);
    if (!owner || request.headers.get("authorization")?.match(/^Bearer monai_ios_/i)) {
      return privateResponse({ error: "برای مدیریت دستگاه، وارد برنامه شوید" }, 401);
    }
    if (request.method !== "GET") {
      const origin = request.headers.get("origin");
      if (origin !== new URL(request.url).origin) return privateResponse({ error: "مبدأ درخواست معتبر نیست" }, 403);
    }

    if (path === devicesPath) {
      if (request.method === "GET") return privateResponse({ devices: (await devices.list(owner)).map((device) => iosDeviceSchema.parse(device)) });
      if (request.method === "POST") {
        const data = iosDeviceNameSchema.safeParse(await readBoundedJson(request));
        if (!data.success) return privateResponse({ error: "نام دستگاه معتبر نیست" }, 400);
        const now = nowMs();
        const { token, secret } = await newCredential(now);
        const device: DeviceCredential = {
          ...secret, id: crypto.randomUUID(), userId: owner, name: data.data.name, scope: "imports:create",
          createdAt: new Date(now).toISOString(), lastUsedAt: null, revokedAt: null,
        };
        await devices.create(device);
        return privateResponse({ device: iosDeviceSchema.parse(device), token }, 201);
      }
    }

    const match = path.slice(devicesPath.length).match(/^\/([a-f0-9-]{36})(\/rotate)?$/i);
    if (match) {
      const [, id, rotation] = match;
      if (request.method === "DELETE" && !rotation) {
        const revoked = await devices.revoke(owner, id, new Date(nowMs()).toISOString());
        return privateResponse(revoked ? { status: "revoked" } : { error: "دستگاه پیدا نشد" }, revoked ? 200 : 404);
      }
      if (request.method === "POST" && rotation) {
        const { token, secret } = await newCredential(nowMs());
        const device = await devices.rotate(owner, id, secret);
        return device
          ? privateResponse({ device: iosDeviceSchema.parse(device), token })
          : privateResponse({ error: "دستگاه پیدا نشد" }, 404);
      }
    }
    return privateResponse({ error: "مسیر پیدا نشد" }, 404);
  }

  return async function iosCaptureRoutes(request: Request, path: string) {
    if (path === capturePath || path === captureTestPath) return capture(request, path === captureTestPath);
    if (path === devicesPath || path.startsWith(`${devicesPath}/`)) return manage(request, path);
    return null;
  };
}
