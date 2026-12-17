/**
 * Same-Origin & Content-Type CSRF / Cross-Site Quota-Drain Guard.
 *
 * Defends browser-facing state-changing and AI-spend POST/DELETE endpoints against:
 * 1) Cross-site `fetch(..., { mode: "no-cors" })` botnet quota-drain attacks from
 *    third-party malicious websites abusing innocent visitors' residential IPs.
 * 2) Cross-site CSRF mutations even if a browser or proxy behaves non-standardly.
 */

function normalizeOrigin(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.origin.toLowerCase();
  } catch {
    return null;
  }
}

function collectAllowedOrigins(request: Request): Set<string> {
  const allowed = new Set<string>();

  const reqOrigin = normalizeOrigin(request.url);
  if (reqOrigin) allowed.add(reqOrigin);

  const host =
    request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ||
    request.headers.get("host")?.trim();
  const proto =
    request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
    (reqOrigin?.startsWith("https://") ? "https" : "http");
  if (host) {
    const derived = normalizeOrigin(`${proto}://${host}`);
    if (derived) allowed.add(derived);
  }

  for (const envUrl of [
    process.env.NEXT_PUBLIC_APP_URL,
    process.env.BETTER_AUTH_URL,
  ]) {
    const norm = normalizeOrigin(envUrl);
    if (norm) allowed.add(norm);
  }

  const extra = process.env.TRUSTED_ORIGINS?.split(",") ?? [];
  for (const item of extra) {
    const norm = normalizeOrigin(item);
    if (norm) allowed.add(norm);
  }

  return allowed;
}

/**
 * Verifies that a browser-originated request comes from DoctorFPL itself.
 * - Blocks `Sec-Fetch-Site: cross-site` unconditionally.
 * - When an `Origin` header is present, requires an exact origin match with the
 *   deployment host or trusted env origins.
 * - Non-browser server/CLI callers without `Origin` or `Sec-Fetch-Site` pass cleanly.
 */
export function isAllowedSameOriginRequest(request: Request): boolean {
  const secFetchSite = request.headers
    .get("sec-fetch-site")
    ?.trim()
    .toLowerCase();
  if (secFetchSite === "cross-site") {
    return false;
  }

  const rawOrigin = request.headers.get("origin");
  if (rawOrigin !== null) {
    if (rawOrigin.trim().toLowerCase() === "null") {
      return false;
    }
    const origin = normalizeOrigin(rawOrigin);
    if (!origin) return false;
    const allowed = collectAllowedOrigins(request);
    return allowed.has(origin);
  }

  return true;
}

/**
 * Requires an explicit JSON `Content-Type` header (`application/json`).
 * Forces CORS preflight in browsers so third-party pages cannot fire credential-less
 * `mode: "no-cors"` text/plain POSTs to burn Gemini quota via victims' browsers.
 */
export function hasJsonContentType(request: Request): boolean {
  const ct = request.headers.get("content-type")?.trim().toLowerCase() ?? "";
  return ct === "application/json" || ct.startsWith("application/json;");
}
