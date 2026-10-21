import Link from "next/link";
import type { Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import {
  PLAYERS_PRESETS,
  playersHref,
  presetQuery,
  type PlayersPreset,
  type PlayersQuery,
} from "@/lib/players-query";
import { cn } from "@/lib/utils";

/**
 * Text tabs, not pills: a pill competes with the FDR squares, while an
 * underlined text tab keeps the row quiet and editorial. The active tab is
 * navy with a 2px sky rule; the rest are muted until hover.
 */
export function PresetLinks({
  locale,
  query,
  className,
}: {
  locale: Locale;
  query: PlayersQuery;
  className?: string;
}) {
  const copy = getDictionary(locale).players;
  const labels: Record<PlayersPreset, string> = {
    all: copy.presets.all,
    "top-scorers": copy.presets.topScorers,
    "best-fixtures": copy.presets.bestFixtures,
    differentials: copy.presets.differentials,
    injured: copy.presets.injured,
  };

  return (
    <nav
      aria-label={copy.presets.label}
      className={cn("border-b border-border", className)}
    >
      <ul className="flex items-center gap-6 overflow-x-auto">
        {PLAYERS_PRESETS.map((preset) => {
          const active = query.preset === preset;

          return (
            <li key={preset} className="shrink-0">
              <Link
                href={playersHref(locale, presetQuery(query, preset))}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative inline-flex h-10 items-center whitespace-nowrap px-0.5 text-sm font-medium text-muted-foreground transition-colors hover:text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                  active &&
                    "font-semibold text-navy after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-sky after:content-['']"
                )}
              >
                {labels[preset]}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
