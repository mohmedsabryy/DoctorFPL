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
 * right locale — remembered user cookie first, then Arabic (`DEFAULT_LOCALE`).
 *
 * We intentionally do NOT auto-switch to English from `Accept-Language`: most
 * Arab mobile/desktop users run iOS/Android/Chrome in English, and hijacking
 * them to `/en` caused them to land in English and bounce back to `/en` on
 * browser history navigation. English remains 1-tap away via the switcher (and
 * direct `/en/...` links still render in English cleanly for SEO & sharing).
 */
export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const first = pathname.split("/")[1] ?? "";

  // Already localised — nothing to do.
  if (isLocale(first)) {
    return NextResponse.next();
  }

  // Short social share-card redirect links (`/go/[slug]`), Caddy-proxied
  // R2 public assets (`/r2/*`), and first-party analytics proxy (`/m/*`)
  // are locale-agnostic.
  if (first === "go" || first === "r2" || first === "m") {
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
 * Remembered cookie first, otherwise always Arabic (`DEFAULT_LOCALE`).
 *
 * We intentionally ignore `Accept-Language` so Arab visitors on English OS /
 * browser UIs always start in Arabic and stay in Arabic unless they explicitly
 * choose English via the switcher.
 */
function detectLocale(request: NextRequest): Locale {
  const remembered = request.cookies.get(LOCALE_COOKIE)?.value;
  if (isLocale(remembered)) return remembered;

  return DEFAULT_LOCALE;
}

export const config = {
  /**
   * Everything except API routes, Next internals, and anything with a file
   * extension (so /images/player-placeholder.svg is served, not redirected).
   */
  matcher: [
    "/((?!api|r2|_next/static|_next/image|favicon.ico|.*\\.[a-zA-Z0-9]+$).*)",
  ],
};
