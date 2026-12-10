import type { ForecastPreferences, ScheduledCashflow, ScheduledOccurrence } from "../../../shared/contracts/forecast";

export interface ForecastStorage {
  getPreferences(): Promise<ForecastPreferences | null>;
  putPreferences(value: ForecastPreferences, updatedAt: string): Promise<void>;
  listSchedules(): Promise<ScheduledCashflow[]>;
  createSchedule(value: ScheduledCashflow): Promise<boolean>;
  updateSchedule(value: ScheduledCashflow): Promise<boolean>;
  deleteSchedule(id: string): Promise<boolean>;
  listOccurrences(): Promise<ScheduledOccurrence[]>;
  putOccurrence(value: ScheduledOccurrence): Promise<boolean>;
}

const maxSchedules = 100;

export function createMemoryForecastStorage(): ForecastStorage {
  let preferences: ForecastPreferences | null = null;
  const schedules = new Map<string, ScheduledCashflow>();
  const occurrences = new Map<string, ScheduledOccurrence>();
  return {
    async getPreferences() { return preferences; },
    async putPreferences(value) { preferences = value; },
    async listSchedules() { return [...schedules.values()]; },
    async createSchedule(value) {
      if (schedules.size >= maxSchedules) return false;
      schedules.set(value.id, value);
      return true;
    },
    async updateSchedule(value) {
      if (!schedules.has(value.id)) return false;
      schedules.set(value.id, value);
      return true;
    },
    async deleteSchedule(id) {
      if (!schedules.delete(id)) return false;
      for (const [key, occurrence] of occurrences) {
        if (occurrence.scheduleId === id) occurrences.delete(key);
      }
      return true;
    },
    async listOccurrences() { return [...occurrences.values()]; },
    async putOccurrence(value) {
      const key = `${value.scheduleId}:${value.dueDay}`;
      if (!schedules.has(value.scheduleId)) return false;
      if (value.status === "paid" && [...occurrences.entries()].some(([otherKey, other]) =>
        key !== otherKey && other.status === "paid" && other.transactionId === value.transactionId
      )) return false;
      occurrences.set(key, value);
      return true;
    },
  };
}

export function createD1ForecastStorage(db: D1Database, userId: string): ForecastStorage {
  return {
    async getPreferences() {
      const row = await db.prepare("SELECT value FROM forecast_preferences WHERE user_id = ?").bind(userId).first<{ value: string }>();
      return row ? JSON.parse(row.value) as ForecastPreferences : null;
    },
    async putPreferences(value, updatedAt) {
      await db.prepare(`INSERT INTO forecast_preferences (user_id, value, updated_at) VALUES (?, ?, ?)
        ON CONFLICT (user_id) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`)
        .bind(userId, JSON.stringify(value), updatedAt).run();
    },
    async listSchedules() {
      const { results } = await db.prepare("SELECT value FROM scheduled_cashflows WHERE user_id = ? ORDER BY id")
        .bind(userId).all<{ value: string }>();
      return results.map(({ value }) => JSON.parse(value) as ScheduledCashflow);
    },
    async createSchedule(value) {
      const { meta } = await db.prepare(`INSERT INTO scheduled_cashflows (user_id, id, value)
        SELECT ?, ?, ? WHERE (SELECT COUNT(*) FROM scheduled_cashflows WHERE user_id = ?) < ?`)
        .bind(userId, value.id, JSON.stringify(value), userId, maxSchedules).run();
      return meta.changes > 0;
    },
    async updateSchedule(value) {
      const { meta } = await db.prepare("UPDATE scheduled_cashflows SET value = ? WHERE user_id = ? AND id = ?")
        .bind(JSON.stringify(value), userId, value.id).run();
      return meta.changes > 0;
    },
    async deleteSchedule(id) {
      const { meta } = await db.prepare("DELETE FROM scheduled_cashflows WHERE user_id = ? AND id = ?").bind(userId, id).run();
      return meta.changes > 0;
    },
    async listOccurrences() {
      const { results } = await db.prepare(`SELECT schedule_id AS scheduleId, due_day AS dueDay,
        amount_rial AS amountRial, status, matched_transaction_id AS transactionId
        FROM scheduled_occurrences WHERE user_id = ?`).bind(userId).all<ScheduledOccurrence>();
      return results;
    },
    async putOccurrence(value) {
      const { meta } = await db.prepare(`INSERT INTO scheduled_occurrences
        (user_id, schedule_id, due_day, amount_rial, status, matched_transaction_id)
        SELECT ?, ?, ?, ?, ?, ? WHERE EXISTS (
          SELECT 1 FROM scheduled_cashflows WHERE user_id = ? AND id = ?
        ) AND (? IS NULL OR NOT EXISTS (
          SELECT 1 FROM scheduled_occurrences WHERE user_id = ? AND matched_transaction_id = ?
            AND (schedule_id != ? OR due_day != ?)
        ))
        ON CONFLICT (user_id, schedule_id, due_day) DO UPDATE SET
          amount_rial = excluded.amount_rial, status = excluded.status, matched_transaction_id = excluded.matched_transaction_id`)
        .bind(userId, value.scheduleId, value.dueDay, value.amountRial, value.status,
          value.status === "paid" ? value.transactionId : null, userId, value.scheduleId,
          value.status === "paid" ? value.transactionId : null, userId,
          value.status === "paid" ? value.transactionId : null, value.scheduleId, value.dueDay).run();
      return meta.changes > 0;
    },
  };
}
