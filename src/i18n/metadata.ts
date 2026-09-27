import type { Metadata } from "next";
import { DEFAULT_LOCALE, LOCALES, localePath, type Locale } from "@/i18n/config";

/**
 * Canonical + hreflang for a page, given the page's locale-free path.
 *
 *   alternatesFor("/fixtures", "ar")
 *
 * Deliberately NOT set in the layout. A layout's metadata applies to everything
 * beneath it, so a canonical declared there would tell search engines that every
 * page under /ar canonicalises to /ar itself — which would deindex the site one
 * page at a time, silently. Each page declares its own, and Phase 2 pages call
 * this with their own path.
 *
 * `x-default` points at Arabic, because that is the fallback the middleware
 * uses and the audience the site launches to.
 */
export function alternatesFor(path: string, locale: Locale): Metadata["alternates"] {
  return {
    canonical: localePath(locale, path),
    languages: {
      ...Object.fromEntries(
        LOCALES.map((candidate) => [candidate, localePath(candidate, path)])
      ),
      "x-default": localePath(DEFAULT_LOCALE, path),
    },
  };
}
