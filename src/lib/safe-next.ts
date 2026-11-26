const AUTH_PREFIXES = [
  "/signin",
  "/signup",
  "/forgot-password",
  "/reset-password",
  "/auth-error",
];

/**
 * Validates an internal post-login redirect path (`?next=`).
 *
 * Accepts only single-slash app-relative paths (e.g. `/profile`, `/fixtures?gw=12`),
 * rejecting protocol-relative URLs (`//evil.com`), full origins, backslashes,
 * and self-referencing auth loops.
 */
export function sanitizeNextPath(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return null;
  }

  let normalized = trimmed;
  if (normalized === "/ar" || normalized === "/en") {
    normalized = "/";
  } else if (normalized.startsWith("/ar/") || normalized.startsWith("/en/")) {
    normalized = normalized.slice(3);
  }

  const pathname = normalized.split("?")[0]?.split("#")[0] ?? "/";
  if (AUTH_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))) {
    return null;
  }

  return normalized;
}
