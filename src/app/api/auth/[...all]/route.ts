import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/lib/auth";

const handlers = toNextJsHandler(auth);

/**
 * Endpoints whose response bodies carry `session.token` and must be scrubbed
 * before the payload reaches the browser.
 */
const TOKEN_BEARING_PATHS = ["/get-session", "/list-sessions"];

type Json = Record<string, unknown>;

function withoutToken(value: unknown): unknown {
  if (!value || typeof value !== "object") return value;
  const copy: Json = { ...(value as Json) };
  delete copy.token;
  return copy;
}

function scrubPayload(payload: unknown): unknown {
  if (Array.isArray(payload)) return payload.map(withoutToken);
  if (payload && typeof payload === "object") {
    const obj = payload as Json;
    if ("session" in obj) return { ...obj, session: withoutToken(obj.session) };
  }
  return payload;
}

/**
 * The browser must never receive the raw session token.
 *
 * Better Auth's `/get-session` response includes `session.token` - the same
 * value held in the httpOnly cookie. HttpOnly blocks `document.cookie`, but any
 * script already running on the page (an XSS, or a third-party ad script on
 * this ad-funded site) can call this same-origin endpoint with credentials and
 * read the token straight out of the JSON, turning a browser-bound cookie into
 * a durable 7-day credential that can be replayed elsewhere.
 *
 * The token is only ever needed server-side, so it is stripped here while the
 * endpoint's own headers (including any refreshed session cookie) are kept.
 */
export async function GET(request: Request) {
  const response = await handlers.GET(request);

  const { pathname } = new URL(request.url);
  if (!TOKEN_BEARING_PATHS.some((path) => pathname.endsWith(path))) {
    return response;
  }
  if (!response.ok) return response;

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    return response;
  }

  const headers = new Headers();
  for (const cookie of response.headers.getSetCookie()) {
    headers.append("set-cookie", cookie);
  }
  const cacheControl = response.headers.get("cache-control");
  if (cacheControl) headers.set("cache-control", cacheControl);

  return Response.json(scrubPayload(payload), {
    status: response.status,
    headers,
  });
}

export async function POST(request: Request) {
  return handlers.POST(request);
}
