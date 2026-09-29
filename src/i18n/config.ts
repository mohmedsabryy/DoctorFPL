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
 * What `/` resolves to when there is no cookie and no usable Accept-Language.
 * Arabic, because the launch audience is Arabic-first — the existing Facebook
 * page is the day-one traffic source. This is also what `x-default` points at.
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
 * else — including the query string, so a reset link keeps its token.
 *
 *   switchLocaleInPath("/en/reset-password?token=x", "ar")
 *     -> "/ar/reset-password?token=x"
 */
export function switchLocaleInPath(pathname: string, next: Locale): string {
  const [path, query] = pathname.split("?");
  const parts = (path ?? "/").split("/");

  if (parts.length > 1 && isLocale(parts[1])) {
    parts[1] = next;
  } else {
    // No locale present: treat the whole thing as a site path.
    return localePath(next, path || "/") + (query ? `?${query}` : "");
  }

  const rebuilt = parts.join("/") || `/${next}`;
  return query ? `${rebuilt}?${query}` : rebuilt;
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
