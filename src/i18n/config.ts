/**
 * Locale configuration.
 *
 * Both locales are URL-prefixed (`/en/...`, `/ar/...`). That makes every page's
 * canonical URL unambiguous, hreflang symmetric, and a language switch a plain
 * path swap — at the cost of one redirect on a first visit, which the cookie
 * makes a one-time cost.
 *
 * Kept free of React and Next imports on purpose: the middleware runs on the
 * edge and imports this, so it must stay plain.
 */

export const LOCALES = ["en", "ar"] as const;

export type Locale = (typeof LOCALES)[number];

/**
 * What `/` resolves to when there is no remembered locale cookie.
 * Arabic, because the platform is Arabic-first — visitors always start in
 * Arabic regardless of browser/OS `Accept-Language` unless they explicitly
 * choose English via the switcher or open an `/en/...` link directly.
 * This is also what `x-default` points at.
 */
export const DEFAULT_LOCALE: Locale = "ar";

/** Remembers the visitor's choice so the redirect happens once, not every visit. */
export const LOCALE_COOKIE = "doctorfpl_locale";

/** A year — the choice should outlive the session. */
export const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}

export function dirFor(locale: Locale): "ltr" | "rtl" {
  return locale === "ar" ? "rtl" : "ltr";
}

export function isRtl(locale: Locale): boolean {
  return dirFor(locale) === "rtl";
}

/** The `lang` attribute. Arabic is not region-specific here. */
export function htmlLang(locale: Locale): string {
  return locale === "ar" ? "ar" : "en";
}

/** The other locale — there are two, so this needs no lookup table. */
export function otherLocale(locale: Locale): Locale {
  return locale === "ar" ? "en" : "ar";
}

/** Name of a locale, written IN that locale. Never translate these. */
export function localeName(locale: Locale): string {
  return locale === "ar" ? "العربية" : "English";
}

/**
 * The locale's two-letter code — the header trigger's compact form (EN / AR).
 * Derived from the id so a third locale cannot be forgotten here. The menu
 * rows keep the full name: a code is a label, a language names itself.
 */
export function localeShortName(locale: Locale): string {
  return locale.toUpperCase();
}

/**
 * Prefix a site path with a locale.
 *
 *   localePath("ar", "/fixtures") -> "/ar/fixtures"
 *   localePath("ar", "/")         -> "/ar"
 */
export function localePath(locale: Locale, path: string): string {
  const clean = path === "/" ? "" : path.startsWith("/") ? path : `/${path}`;
  return `/${locale}${clean}`;
}

/**
 * Swap the locale in a path that already carries one, preserving everything
 * else — including query parameters, hash fragments, and any localized `?next=`
 * return target so auth/reset/filter/gameweek context survives intact.
 *
 *   switchLocaleInPath("/en/reset-password?token=x", "ar")
 *     -> "/ar/reset-password?token=x"
 *   switchLocaleInPath("/ar/signin?next=%2Far%2Fprofile", "en")
 *     -> "/en/signin?next=%2Fen%2Fprofile"
 */
export function switchLocaleInPath(pathname: string, next: Locale): string {
  const hashIndex = pathname.indexOf("#");
  const hash = hashIndex >= 0 ? pathname.slice(hashIndex) : "";
  const withoutHash = hashIndex >= 0 ? pathname.slice(0, hashIndex) : pathname;

  const queryIndex = withoutHash.indexOf("?");
  const rawPath =
    queryIndex >= 0 ? withoutHash.slice(0, queryIndex) : withoutHash;
  const rawQuery = queryIndex >= 0 ? withoutHash.slice(queryIndex + 1) : "";

  const parts = (rawPath || "/").split("/");
  let rebuilt: string;

  if (parts.length > 1 && isLocale(parts[1])) {
    parts[1] = next;
    rebuilt = parts.join("/") || `/${next}`;
  } else {
    rebuilt = localePath(next, rawPath || "/");
  }

  if (!rawQuery) {
    return `${rebuilt}${hash}`;
  }

  const params = new URLSearchParams(rawQuery);
  const nextTarget = params.get("next");
  if (nextTarget && isSafeRedirectPath(nextTarget)) {
    const targetSegment = nextTarget.split("/")[1] ?? "";
    if (isLocale(targetSegment)) {
      params.set("next", switchLocaleInPath(nextTarget, next));
    }
  }

  const serializedQuery = params.toString();
  return `${rebuilt}${serializedQuery ? `?${serializedQuery}` : ""}${hash}`;
}

/**
 * Whether a path is safe to redirect to afterwards.
 *
 * Guards the locale switch against being turned into an open redirect: only a
 * same-site absolute path is allowed, so `//evil.com`, `https://evil.com` and
 * `javascript:` are all rejected. Same rule as every other server action.
 */
export function isSafeRedirectPath(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.startsWith("/") &&
    !value.startsWith("//") &&
    !value.includes(":") &&
    !value.includes("\\")
  );
}
