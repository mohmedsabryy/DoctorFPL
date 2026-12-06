import type { Locale } from "@/i18n/config";

/**
 * Date/time formatting for the data pages.
 *
 * Everything renders in the site's football timezone (Europe/London) by
 * default, because a fixture's meaning is its UK slot and ISR caching cannot
 * know the viewer's zone. Viewer-zone helpers run on client hydration upgrade.
 *
 * Western digits everywhere (`numberingSystem: "latn"`).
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

/** Clean editorial calendar date without clock clutter (e.g. "3 ديسمبر" / "3 Dec"). */
export function formatEditorialDate(iso: string, locale: Locale): string {
  return formatter(
    locale,
    {
      day: "numeric",
      month: locale === "ar" ? "long" : "short",
    },
    SITE_TIME_ZONE
  ).format(new Date(iso));
}

export function formatEditorialDateInViewerZone(
  iso: string,
  locale: Locale
): string {
  return formatter(locale, {
    day: "numeric",
    month: locale === "ar" ? "long" : "short",
  }).format(new Date(iso));
}

/** Clean editorial calendar date + clock time (e.g. "5 ديسمبر · 6:35 م" / "5 Dec · 18:35"). */
export function formatEditorialDateTime(iso: string, locale: Locale): string {
  const d = new Date(iso);
  const datePart = formatter(
    locale,
    {
      day: "numeric",
      month: locale === "ar" ? "long" : "short",
    },
    SITE_TIME_ZONE
  ).format(d);
  const timePart = formatter(
    locale,
    {
      hour: "numeric",
      minute: "2-digit",
    },
    SITE_TIME_ZONE
  ).format(d);
  return `${datePart} · ${timePart}`;
}

export function formatEditorialDateTimeInViewerZone(
  iso: string,
  locale: Locale
): string {
  const d = new Date(iso);
  const datePart = formatter(locale, {
    day: "numeric",
    month: locale === "ar" ? "long" : "short",
  }).format(d);
  const timePart = formatter(locale, {
    hour: "numeric",
    minute: "2-digit",
  }).format(d);
  return `${datePart} · ${timePart}`;
}
/** Explicit weekday + day + month + clock time for FPL deadlines. */
export function formatWeekdayDateTime(iso: string, locale: Locale): string {
  return formatter(
    locale,
    {
      weekday: "long",
      day: "numeric",
      month: "long",
      hour: "numeric",
      minute: "2-digit",
    },
    SITE_TIME_ZONE
  ).format(new Date(iso));
}

export function formatWeekdayDateTimeInViewerZone(
  iso: string,
  locale: Locale
): string {
  return formatter(locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}

/** Compact weekday + day + short month + kickoff time for fixture lists. */
export function formatFixtureKickoff(iso: string, locale: Locale): string {
  return formatter(
    locale,
    {
      weekday: "short",
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    },
    SITE_TIME_ZONE
  ).format(new Date(iso));
}

export function formatFixtureKickoffInViewerZone(
  iso: string,
  locale: Locale
): string {
  return formatter(locale, {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

export function formatDayHeading(iso: string, locale: Locale): string {
  return formatter(
    locale,
    { weekday: "long", day: "numeric", month: "long" },
    SITE_TIME_ZONE
  ).format(new Date(iso));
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

/** Stable grouping key for calendar days in the site timezone. */
export function dayKeyInSiteZone(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: SITE_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(iso));
}
