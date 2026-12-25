"use client";

import { useEffect, useState } from "react";
import type { Locale } from "@/i18n/config";
import {
  formatDateTime,
  formatDateTimeInViewerZone,
  formatEditorialDate,
  formatEditorialDateInViewerZone,
  formatEditorialDateTime,
  formatEditorialDateTimeInViewerZone,
  formatFixtureKickoff,
  formatFixtureKickoffInViewerZone,
  formatTimeInSiteZone,
  formatTimeInViewerZone,
  formatWeekdayDateTime,
  formatWeekdayDateTimeInViewerZone,
} from "@/lib/datetime";

export type LocalTimeVariant =
  | "time"
  | "datetime"
  | "editorialDate"
  | "editorialDateTime"
  | "weekdayDateTime"
  | "fixtureKickoff";

function formatServer(
  iso: string,
  locale: Locale,
  variant: LocalTimeVariant
): string {
  if (variant === "editorialDate") {
    return formatEditorialDate(iso, locale);
  }
  if (variant === "editorialDateTime") {
    return formatEditorialDateTime(iso, locale);
  }
  if (variant === "weekdayDateTime") {
    return formatWeekdayDateTime(iso, locale);
  }
  if (variant === "fixtureKickoff") {
    return formatFixtureKickoff(iso, locale);
  }
  if (variant === "datetime") {
    return formatDateTime(iso, locale);
  }
  return formatTimeInSiteZone(iso, locale);
}

function formatClient(
  iso: string,
  locale: Locale,
  variant: LocalTimeVariant
): string {
  if (variant === "editorialDate") {
    return formatEditorialDateInViewerZone(iso, locale);
  }
  if (variant === "editorialDateTime") {
    return formatEditorialDateTimeInViewerZone(iso, locale);
  }
  if (variant === "weekdayDateTime") {
    return formatWeekdayDateTimeInViewerZone(iso, locale);
  }
  if (variant === "fixtureKickoff") {
    return formatFixtureKickoffInViewerZone(iso, locale);
  }
  if (variant === "datetime") {
    return formatDateTimeInViewerZone(iso, locale);
  }
  return formatTimeInViewerZone(iso, locale);
}

/**
 * Renders Europe/London time on initial SSR/hydration pass, then upgrades in
 * place to the viewer's local timezone on mount.
 */
export function LocalTime({
  iso,
  locale,
  variant = "time",
  className,
}: {
  iso: string;
  locale: Locale;
  variant?: LocalTimeVariant;
  className?: string;
}) {
  const [label, setLabel] = useState(() => formatServer(iso, locale, variant));

  useEffect(() => {
    setLabel(formatClient(iso, locale, variant));
  }, [iso, locale, variant]);

  return (
    <time dateTime={iso} suppressHydrationWarning className={className}>
      {label}
    </time>
  );
}
