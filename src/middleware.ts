import { NextResponse, type NextRequest } from "next/server";
import {
  DEFAULT_LOCALE,
  LOCALE_COOKIE,
  isLocale,
  type Locale,
} from "@/i18n/config";

/**
 * Locale routing, and the future home of the API rate limiter.
 *
 * Every site path is locale-prefixed, so this middleware does exactly two
 * things: let an already-prefixed path through, and send everything else to the
 * right locale — cookie first, then Accept-Language, then the default.
 *
 * It also localises paths that our own code produces without a locale, which is
 * the safety net for anything we cannot reach: Better Auth's `errorURL` is a
 * static string in its config, so `/auth-error` arrives here unprefixed and
 * leaves with a prefix. That path costs one extra hop, which is why redirects we
 * control are built with the locale already in them.
 *
 * The rate limiter for public API routes belongs here too (60 req/min/IP, per
 * the API contract). It is deliberately absent until the first public API route
 * exists — limiting routes that do not exist yet is guessing at the config.
 */
export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const first = pathname.split("/")[1] ?? "";

  // Already localised — nothing to do.
  if (isLocale(first)) {
    return NextResponse.next();
  }

  // Short social share-card redirect links (`/go/[slug]`) are locale-agnostic
  // so X/Twitter, Facebook, and WhatsApp render custom OG image cards directly
  // without a redirect hop.
  if (first === "go") {
    return NextResponse.next();
  }

  /**
   * A path that LOOKS like a locale but is not a supported one is a 404, not
   * something to prefix. Without this, /xx/design would be redirected to
   * /ar/xx/design — which 404s anyway, but only after a redirect, so every
   * stray two-letter path pollutes the redirect graph instead of failing fast.
   *
   * The cost is that no future top-level route may be two letters long.
   */
  if (LOOKS_LIKE_LOCALE.test(first)) {
    return NextResponse.next();
  }

  const locale = detectLocale(request);
  const targetPath = pathname === "/" ? `/${locale}` : `/${locale}${pathname}`;
  const targetUrl = new URL(
    `${targetPath}${request.nextUrl.search}`,
    resolvePublicOrigin(request)
  );

  return NextResponse.redirect(targetUrl);
}

/**
 * Resolves the public origin behind reverse proxies (Caddy / Cloudflare).
 * Next.js `request.nextUrl` can resolve to `localhost:3000` when the server
 * binds to `127.0.0.1:3000`, so we honour `x-forwarded-host` / `host` first.
 */
function resolvePublicOrigin(request: NextRequest): string {
  const forwardedHost = request.headers
    .get("x-forwarded-host")
    ?.split(",")[0]
    ?.trim();
  const host = forwardedHost || request.headers.get("host")?.trim();
  if (host && !/^(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?$/i.test(host)) {
    const proto =
      request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
      (request.nextUrl.protocol === "http:" ? "http" : "https");
    return `${proto}://${host}`;
  }
  const envUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (envUrl && process.env.NODE_ENV === "production") {
    return envUrl.replace(/\/+$/, "");
  }
  return request.nextUrl.origin;
}

/** `xx` or `xx-YY`. Deliberately narrow so ordinary words are never mistaken. */
const LOOKS_LIKE_LOCALE = /^[a-zA-Z]{2}(-[a-zA-Z]{2,})?$/;

/**
 * Cookie, then Accept-Language, then the default.
 *
 * The Accept-Language parse respects q-values and matches on the base language
 * tag, so "ar-EG,ar;q=0.9,en;q=0.8" resolves to Arabic and a bare "en-GB"
 * resolves to English. Anything unrecognised falls through to Arabic, which is
 * also what crawlers get — they send no Accept-Language at all.
 */
function detectLocale(request: NextRequest): Locale {
  const remembered = request.cookies.get(LOCALE_COOKIE)?.value;
  if (isLocale(remembered)) return remembered;

  const header = request.headers.get("accept-language");
  const preferred = header ? bestMatch(header) : null;

  return preferred ?? DEFAULT_LOCALE;
}

function bestMatch(header: string): Locale | null {
  const candidates = header
    .split(",")
    .map((part) => {
      const [tag, ...params] = part.trim().split(";");
      const qualityParam = params
        .map((param) => param.trim())
        .find((param) => param.startsWith("q="));
      const quality = qualityParam
        ? Number.parseFloat(qualityParam.slice(2))
        : 1;

      return {
        base: (tag ?? "").trim().toLowerCase().split("-")[0] ?? "",
        quality: Number.isFinite(quality) ? quality : 0,
      };
    })
    .filter((candidate) => candidate.base && candidate.quality > 0)
    .sort((a, b) => b.quality - a.quality);

  for (const candidate of candidates) {
    if (candidate.base === "ar") return "ar";
    if (candidate.base === "en") return "en";
  }

  return null;
}

export const config = {
  /**
   * Everything except API routes, Next internals, and anything with a file
   * extension (so /images/player-placeholder.svg is served, not redirected).
   */
  matcher: [
    "/((?!api|_next/static|_next/image|favicon.ico|.*\\.[a-zA-Z0-9]+$).*)",
  ],
};
