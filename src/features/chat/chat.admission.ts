import { ApiError } from "../../../shared/contracts/api";

const DAY_MS = 24 * 60 * 60 * 1000;
const ACTIVE_MS = 3 * 60 * 1000;
const MIN_INTERVAL_MS = 2_000;
const DAILY_LIMIT = 40;

export type ChatAdmission = (key: string) => Promise<() => Promise<void>>;

export function createD1ChatAdmission(db: D1Database, userId: string): ChatAdmission {
  return async (key) => {
    const now = Date.now();
    // D1 serializes writes. Admission and the checks that grant it compose a
    // single statement so concurrent Workers cannot both acquire a lease.
    const result = await db.prepare(`
      INSERT INTO chat_admissions (user_id, request_key, started_at, active)
      SELECT ?1, ?2, ?3, 1
      WHERE NOT EXISTS (
        SELECT 1 FROM chat_admissions WHERE user_id = ?1
          AND ((active = 1 AND started_at > ?4) OR started_at > ?5)
      )
      AND (
        SELECT count(*) FROM chat_admissions WHERE user_id = ?1 AND started_at > ?6
      ) < ?7
      ON CONFLICT (user_id, request_key) DO NOTHING
    `).bind(userId, key, now, now - ACTIVE_MS, now - MIN_INTERVAL_MS, now - DAY_MS, DAILY_LIMIT).run();
    if (result.meta.changes !== 1) {
      const duplicate = await db.prepare("SELECT 1 FROM chat_admissions WHERE user_id = ? AND request_key = ?")
        .bind(userId, key).first();
      if (duplicate) throw new ApiError(409, "این درخواست قبلاً ثبت شده است");
      throw new ApiError(429, "در حال حاضر امکان ارسال پیام دیگری نیست");
    }

    return async () => {
      await db.batch([
        db.prepare("UPDATE chat_admissions SET active = 0 WHERE user_id = ? AND request_key = ?")
          .bind(userId, key),
        db.prepare("DELETE FROM chat_admissions WHERE user_id = ? AND started_at <= ?")
          .bind(userId, now - DAY_MS),
      ]);
    };
  };
}

export function createMemoryChatAdmission(): ChatAdmission {
  const requests = new Map<string, number>();
  let active: string | undefined;
  return async (key) => {
    const now = Date.now();
    for (const [id, startedAt] of requests) {
      if (startedAt <= now - DAY_MS) requests.delete(id);
    }
    if (requests.has(key)) throw new ApiError(409, "این درخواست قبلاً ثبت شده است");
    if ((active && (requests.get(active) ?? 0) > now - ACTIVE_MS) || requests.size >= DAILY_LIMIT) {
      throw new ApiError(429, "در حال حاضر امکان ارسال پیام دیگری نیست");
    }
    active = key;
    requests.set(key, now);
    return async () => {
      if (active === key) active = undefined;
    };
  };
}
