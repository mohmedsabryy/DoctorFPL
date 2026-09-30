import type { Locale } from "@/i18n/config";

/**
 * Date/time formatting for the data pages.
 *
 * Everything renders in the site's football timezone (Europe/London) by
 * default, because a fixture's meaning is its UK slot and ISR caching cannot
 * know the viewer's zone. `formatTimeInViewerZone` exists for the client-side
 * upgrade — server HTML first, then the viewer's local time after hydration.
 *
 * Western digits everywhere (`numberingSystem: "latn"`): the string policy
 * (docs/03 §2) forbids mixing numeral systems inside one table, and FPL data
 * is Western-numeral.
 */

export const SITE_TIME_ZONE = "Europe/London";

const INTL_LOCALE: Record<Locale, string> = { en: "en-GB", ar: "ar" };

function formatter(
  locale: Locale,
  options: Intl.DateTimeFormatOptions,
  timeZone?: string
): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat(INTL_LOCALE[locale], {
    ...options,
    ...(timeZone ? { timeZone } : {}),
    numberingSystem: "latn",
  });
}

export function formatDateTime(iso: string, locale: Locale): string {
  return formatter(
    locale,
    { dateStyle: "medium", timeStyle: "short" },
    SITE_TIME_ZONE
  ).format(new Date(iso));
}

/** Same shape as formatDateTime, in the VIEWER's zone — the LocalTime upgrade. */
export function formatDateTimeInViewerZone(
  iso: string,
  locale: Locale
): string {
  return formatter(locale, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso));
}

export function formatDayHeading(iso: string, locale: Locale): string {
  return formatter(
    locale,
    { weekday: "long", day: "numeric", month: "long" },
    SITE_TIME_ZONE
  ).format(new Date(iso));
}

/**
 * The gameweek's date range for the page header: "18–20 September 2026" when
 * both kickoffs share a month, the full dates when they do not, and a single
 * date when the gameweek has one day. `toIso` may be null for a one-fixture
 * gameweek.
 */
export function formatGameweekRange(
  fromIso: string,
  toIso: string | null,
  locale: Locale
): string {
  const full = (iso: string) =>
    formatter(
      locale,
      { day: "numeric", month: "long", year: "numeric" },
      SITE_TIME_ZONE
    ).format(new Date(iso));
  if (toIso === null) return full(fromIso);

  const monthYear = (iso: string) =>
    formatter(
      locale,
      { month: "long", year: "numeric" },
      SITE_TIME_ZONE
    ).format(new Date(iso));
  const day = (iso: string) =>
    formatter(locale, { day: "numeric" }, SITE_TIME_ZONE).format(
      new Date(iso)
    );

  if (monthYear(fromIso) === monthYear(toIso)) {
    return day(fromIso) === day(toIso)
      ? full(fromIso)
      : `${day(fromIso)}–${day(toIso)} ${monthYear(fromIso)}`;
  }

  return `${full(fromIso)} – ${full(toIso)}`;
}

export function formatTimeInSiteZone(iso: string, locale: Locale): string {
  return formatter(
    locale,
    { hour: "2-digit", minute: "2-digit" },
    SITE_TIME_ZONE
  ).format(new Date(iso));
}

/** Used only after hydration, so the rendered string may differ from the SSR one. */
export function formatTimeInViewerZone(iso: string, locale: Locale): string {
  return formatter(locale, { hour: "2-digit", minute: "2-digit" }).format(
    new Date(iso)
  );
}

/** Stable grouping key for calendar days in the site timezone (e.g. 2026-09-27). */
export function dayKeyInSiteZone(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: SITE_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(iso));
}
