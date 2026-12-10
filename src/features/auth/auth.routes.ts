import { ACCOUNT_CHANGED_HEADER, authCredentialsSchema, EXPECTED_ACCOUNT_HEADER } from "../../../shared/contracts/auth";
import { apiError, hasSameOrigin, json, parseJson, privateApiResponse } from "../../shared/http";
import type { AuthService } from "./auth.service";

export function createAuthenticatedApp(auth: AuthService, appForUser: (userId: string) => (request: Request) => Promise<Response>) {
  return async (request: Request) => {
    const path = new URL(request.url).pathname;
    if (path === "/api/health") return privateApiResponse(json({ ok: true }));
    if (!hasSameOrigin(request)) return privateApiResponse(json({ error: "مبدأ درخواست مجاز نیست" }, { status: 403 }));
    try {
      if (request.method === "POST") {
        if (path === "/api/auth/register") return privateApiResponse(await auth.register(await parseJson(request, authCredentialsSchema, 1024)));
        if (path === "/api/auth/login") return privateApiResponse(await auth.login(await parseJson(request, authCredentialsSchema, 1024)));
        if (path === "/api/auth/refresh") return privateApiResponse(await auth.refresh(request));
        if (path === "/api/auth/logout") return privateApiResponse(await auth.logout(request));
      }
      const user = await auth.authenticate(request);
      if (path === "/api/auth/me" && request.method === "GET") return privateApiResponse(json({ user }));
      const expectedAccount = request.headers.get(EXPECTED_ACCOUNT_HEADER);
      if (expectedAccount !== null && expectedAccount !== user.id) {
        return privateApiResponse(json({ error: "حساب فعال تغییر کرده است" }, { status: 409, headers: { [ACCOUNT_CHANGED_HEADER]: "1" } }));
      }
      return await appForUser(user.id)(request);
    } catch (error) {
      return privateApiResponse(apiError(error));
    }
  };
}
