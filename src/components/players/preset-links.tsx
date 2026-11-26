import Link from "next/link";
import {
  CalendarCheck,
  HeartPulse,
  Sparkles,
  Trophy,
  Users,
  type LucideIcon,
} from "lucide-react";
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

const PRESET_ICONS: Record<PlayersPreset, LucideIcon> = {
  all: Users,
  "top-scorers": Trophy,
  "best-fixtures": CalendarCheck,
  differentials: Sparkles,
  injured: HeartPulse,
};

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
      className={cn("overflow-x-auto", className)}
    >
      <ul className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card p-1 shadow-2xs">
        {PLAYERS_PRESETS.map((preset) => {
          const active = query.preset === preset;
          const Icon = PRESET_ICONS[preset];

          return (
            <li key={preset} className="shrink-0">
              <Link
                href={playersHref(locale, presetQuery(query, preset))}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "inline-flex min-h-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 text-sm font-bold transition-all focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none lg:min-h-9",
                  active
                    ? "bg-navy text-white shadow-xs"
                    : "text-muted-foreground hover:bg-muted hover:text-navy"
                )}
              >
                <Icon
                  aria-hidden="true"
                  className={cn(
                    "size-3.5 shrink-0",
                    active ? "text-pitch" : "text-muted-foreground"
                  )}
                />
                {labels[preset]}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
