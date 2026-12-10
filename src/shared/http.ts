import { ZodError } from "zod";
import { ApiError } from "../../shared/contracts/api";

export function json(data: unknown, init?: ResponseInit) {
  const headers = new Headers(init?.headers);
  headers.set("content-type", "application/json; charset=utf-8");
  return Response.json(data, {
    ...init,
    headers,
  });
}

export async function readJson(request: Request, maxBytes = 256 * 1024): Promise<unknown> {
  if (request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() !== "application/json") {
    throw new ApiError(415, "نوع اطلاعات ارسالی باید JSON باشد");
  }
  const tooLarge = () => new ApiError(413, "حجم اطلاعات ارسالی بیش از حد مجاز است");
  if (Number(request.headers.get("content-length")) > maxBytes) throw tooLarge();
  const reader = request.body?.getReader();
  if (!reader) throw new ApiError(400, "اطلاعات ارسالی معتبر نیست");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let body = "";
  try {
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      bytes += chunk.value.byteLength;
      if (bytes > maxBytes) throw tooLarge();
      body += decoder.decode(chunk.value, { stream: true });
    }
    return JSON.parse(body + decoder.decode());
  } catch (error) {
    void reader.cancel().catch(() => undefined);
    if (error instanceof ApiError) throw error;
    throw new ApiError(400, "اطلاعات ارسالی معتبر نیست");
  }
}

export async function parseJson<T>(request: Request, schema: { parse: (value: unknown) => T }, maxBytes?: number) {
  return schema.parse(await readJson(request, maxBytes));
}

export function privateApiResponse(response: Response) {
  const headers = new Headers(response.headers);
  headers.set("cache-control", "private, no-store");
  headers.set("content-security-policy", "default-src 'none'; frame-ancestors 'none'");
  headers.set("x-content-type-options", "nosniff");
  headers.set("referrer-policy", "no-referrer");
  return new Response(response.body, {
    headers,
    status: response.status,
    statusText: response.statusText,
  });
}

export function hasSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const fetchSite = request.headers.get("sec-fetch-site");
  if (origin != null && origin !== new URL(request.url).origin) return false;
  return fetchSite !== "cross-site" && fetchSite !== "same-site";
}

export function apiError(error: unknown) {
  if (error instanceof ApiError) return json({ error: error.message }, { status: error.status });
  if (error instanceof ZodError) return json({ error: "اطلاعات ارسالی معتبر نیست" }, { status: 400 });
  return json({ error: "خطای داخلی سرور" }, { status: 500 });
}
