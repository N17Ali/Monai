import { ACCOUNT_CHANGED_HEADER, EXPECTED_ACCOUNT_HEADER } from "@shared/contracts/auth";

export const SESSION_EXPIRED = "monai:session-expired";
export const SESSION_CHANNEL = "monai:session";

let refreshInFlight: Promise<boolean> | undefined;
let expectedAccount: string | undefined;

export function setExpectedAccount(userId: string) {
  expectedAccount = userId;
}

function checkAccountChange(response: Response) {
  if (response.headers.get(ACCOUNT_CHANGED_HEADER) === "1") window.dispatchEvent(new Event(SESSION_EXPIRED));
  return response;
}

async function refreshSession() {
  const refresh = async () => {
    // A previous request or another tab may have refreshed while this
    // request was waiting to acquire the lock.
    const me = await fetch("/api/auth/me", { cache: "no-store" });
    if (me.ok) return true;
    return (await fetch("/api/auth/refresh", { method: "POST", cache: "no-store" })).ok;
  };
  if ("locks" in navigator && navigator.locks) return navigator.locks.request("monai-refresh", refresh);
  return refresh();
}

async function sessionFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const original = typeof input !== "string" && "url" in input ? input : undefined;
  const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url, location.href);
  if (url.origin !== location.origin || !url.pathname.startsWith("/api/")) return fetch(input, init);
  const authRoute = url.pathname.startsWith("/api/auth/");
  if (authRoute && url.pathname !== "/api/auth/me") return fetch(input, init);

  const headers = new Headers(init?.headers ?? original?.headers);
  if (expectedAccount && !authRoute) headers.set(EXPECTED_ACCOUNT_HEADER, expectedAccount);
  const retryInput: RequestInfo | URL = original ? original.clone() as RequestInfo : input;
  const request = { ...init, headers };
  const response = await fetch(input, request);
  if (response.status !== 401) return checkAccountChange(response);

  refreshInFlight ??= refreshSession().finally(() => { refreshInFlight = undefined; });
  if (await refreshInFlight) return checkAccountChange(await fetch(retryInput, request));
  window.dispatchEvent(new Event(SESSION_EXPIRED));
  return response;
}

export const apiFetch: typeof fetch = import.meta.env.PROD
  ? Object.assign(sessionFetch, { preconnect: (url: string | URL) => fetch.preconnect?.(url) })
  : fetch;
