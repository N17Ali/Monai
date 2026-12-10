import { aiPrivacySchema } from "../../../shared/contracts/privacy";
import { json, parseJson } from "../../shared/http";

export type AiPrivacy = { isEnabled(): Promise<boolean>; setEnabled(enabled: boolean): Promise<void> };

export function createD1AiPrivacy(db: D1Database, userId: string): AiPrivacy {
  return {
    isEnabled: async () => {
      const row = await db.prepare("SELECT enabled FROM ai_privacy_settings WHERE user_id = ?").bind(userId).first<{ enabled: number }>();
      return row === null || row.enabled === 1;
    },
    setEnabled: async (enabled) => {
      await db.prepare(`INSERT INTO ai_privacy_settings (user_id, enabled) VALUES (?, ?)
        ON CONFLICT (user_id) DO UPDATE SET enabled = excluded.enabled`).bind(userId, enabled ? 1 : 0).run();
    },
  };
}

export async function aiPrivacyResponse(request: Request, privacy: AiPrivacy) {
  if (request.method === "GET") return json({ enabled: await privacy.isEnabled() });
  if (request.method !== "PUT") return null;
  const { enabled } = await parseJson(request, aiPrivacySchema, 1024);
  await privacy.setEnabled(enabled);
  return json({ enabled });
}
