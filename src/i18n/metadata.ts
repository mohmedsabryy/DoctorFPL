import type { Metadata } from "next";
import { LOCALES, localePath, type Locale } from "@/i18n/config";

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
 * `hreflang="ar"` targets Arabic speakers across MENA, while `hreflang="en"` and
 * `x-default` target English and global non-Arabic searchers so Google cleanly
 * separates Arabic and English Sitelinks & titles by searcher language/region.
 */
export function alternatesFor(path: string, locale: Locale): Metadata["alternates"] {
  return {
    canonical: localePath(locale, path),
    languages: {
      ...Object.fromEntries(
        LOCALES.map((candidate) => [candidate, localePath(candidate, path)])
      ),
      "x-default": localePath("en", path),
    },
  };
}
