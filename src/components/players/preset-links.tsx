"use client";

import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import {
  type PlayersPreset,
  type PlayersQuery,
} from "@/lib/players-query";
import { cn } from "@/lib/utils";

const VISIBLE_PRESETS: readonly PlayersPreset[] = [
  "all",
  "my-squad",
  "differentials",
  "transfers-in",
  "set-pieces",
  "best-fixtures",
  "injured",
];

export function PresetLinks({
  locale,
  query,
  squadCount = 0,
  isSquadLinked = false,
  onSelectPreset,
  className,
}: {
  locale: Locale;
  query: PlayersQuery;
  squadCount?: number;
  isSquadLinked?: boolean;
  onSelectPreset: (preset: PlayersPreset) => void;
  className?: string;
}) {
  const copy = getDictionary(locale).players;

  const labels: Record<PlayersPreset, string> = {
    all: copy.presets.all,
    "my-squad":
      isSquadLinked && squadCount > 0
        ? format(copy.presets.mySquadCount, { count: squadCount })
        : copy.presets.mySquad,
    "top-scorers": copy.presets.topScorers,
    "best-fixtures": copy.presets.bestFixtures,
    differentials: copy.presets.differentials,
    "transfers-in": copy.presets.transfersIn,
    "set-pieces": copy.presets.setPieces,
    injured: copy.presets.injured,
  };

  return (
    <nav
      aria-label={copy.presets.label}
      className={cn("-mx-1 overflow-x-auto px-1 pb-0.5", className)}
    >
      <ul className="inline-flex min-w-max items-center gap-1 rounded-xl border border-border bg-card p-1 shadow-2xs">
        {VISIBLE_PRESETS.map((preset) => {
          const active = query.sell === null && query.preset === preset;

          return (
            <li key={preset} className="shrink-0">
              <button
                type="button"
                aria-pressed={active}
                onClick={() => onSelectPreset(preset)}
                className={cn(
                  "inline-flex min-h-10 cursor-pointer items-center justify-center whitespace-nowrap rounded-lg px-3.5 text-xs font-bold transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring/50 sm:text-sm lg:min-h-9",
                  active
                    ? "bg-navy text-white shadow-2xs"
                    : "text-muted-foreground hover:bg-muted/70 hover:text-navy"
                )}
              >
                {labels[preset]}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
