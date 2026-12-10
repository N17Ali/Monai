import { z } from "zod";

export const EXPECTED_ACCOUNT_HEADER = "x-monai-account";
export const ACCOUNT_CHANGED_HEADER = "x-monai-account-changed";

const username = z.string().trim().toLowerCase().regex(/^[a-z0-9_-]{3,32}$/, "نام کاربری معتبر نیست");
const password = z.string().min(8, "رمز عبور باید حداقل ۸ نویسه باشد")
  .refine((value) => new TextEncoder().encode(value).byteLength <= 72, "رمز عبور بیش از حد طولانی است");

export const authCredentialsSchema = z.strictObject({ username, password });
export const publicUserSchema = z.object({ id: z.string(), username });
export const authUserResponseSchema = z.object({ user: publicUserSchema });
export type AuthCredentials = z.infer<typeof authCredentialsSchema>;
export type PublicUser = z.infer<typeof publicUserSchema>;
