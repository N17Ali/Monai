import { z } from "zod";

export const aiPrivacySchema = z.strictObject({ enabled: z.boolean() });
