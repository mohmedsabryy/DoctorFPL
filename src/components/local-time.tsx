"use client";

import { useEffect, useState } from "react";
import type { Locale } from "@/i18n/config";
import { formatTimeInSiteZone, formatTimeInViewerZone } from "@/lib/datetime";

/**
 * A kickoff time that upgrades itself to the viewer's timezone.
 *
 * The first render — server HTML and the hydration pass — shows the site
 * timezone (Europe/London), so there is no mismatch. An effect then replaces
 * it with the viewer's local time, which is what the PRD asks for and what a
 * cached page cannot know at render time. With JavaScript disabled the UK
 * time stands, which is still correct, just not local.
 */
export function LocalTime({
  iso,
  locale,
  className,
}: {
  iso: string;
  locale: Locale;
  className?: string;
}) {
  const [label, setLabel] = useState(() => formatTimeInSiteZone(iso, locale));

  useEffect(() => {
    setLabel(formatTimeInViewerZone(iso, locale));
  }, [iso, locale]);

  return (
    <time dateTime={iso} className={className}>
      {label}
    </time>
  );
}
