"use client";

import { useEffect, useState } from "react";
import type { Locale } from "@/i18n/config";
import {
  formatDateTime,
  formatDateTimeInViewerZone,
  formatTimeInSiteZone,
  formatTimeInViewerZone,
} from "@/lib/datetime";

/**
 * A time that upgrades itself to the viewer's timezone.
 *
 * The first render — server HTML and the hydration pass — shows the site
 * timezone (Europe/London), so there is no mismatch. An effect then replaces
 * it with the viewer's local time, which is what the PRD asks for and what a
 * cached page cannot know at render time. With JavaScript disabled the UK
 * time stands, which is still correct, just not local.
 *
 * `variant="datetime"` extends the same treatment to the deadline line
 * ("18 Sept 2026, 18:30"). The raw FPL payload carries UTC instants
 * ("...T17:30:00Z", verified against a snapshot), so both variants are pure
 * formatting on the client — no server-side per-user conversion, and the
 * page stays static.
 */
export function LocalTime({
  iso,
  locale,
  variant = "time",
  className,
}: {
  iso: string;
  locale: Locale;
  variant?: "time" | "datetime";
  className?: string;
}) {
  const [label, setLabel] = useState(() =>
    variant === "datetime"
      ? formatDateTime(iso, locale)
      : formatTimeInSiteZone(iso, locale)
  );

  useEffect(() => {
    setLabel(
      variant === "datetime"
        ? formatDateTimeInViewerZone(iso, locale)
        : formatTimeInViewerZone(iso, locale)
    );
  }, [iso, locale, variant]);

  return (
    <time dateTime={iso} className={className}>
      {label}
    </time>
  );
}
