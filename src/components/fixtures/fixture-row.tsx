"use client";

import { ChevronDown } from "lucide-react";
import { fdrColour, fdrInk, isDifficulty } from "@/components/fdr/palette";
import { LocalTime } from "@/components/local-time";
import { TeamBadge } from "@/components/team-badge";
import { DataBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type { FixtureListItem } from "@/server/services/fixtures";

export type FixtureStatus = {
  state: "scheduled" | "live" | "finished";
  label: string | null;
  homeScore: number | null;
  awayScore: number | null;
};

function DifficultyPip({
  difficulty,
  label,
}: {
  difficulty: number | null;
  label: string;
}) {
  if (!isDifficulty(difficulty)) return null;
  const colour = fdrColour(difficulty);
  if (!colour) return null;

  return (
    <DataBadge
      colour={colour}
      ink={fdrInk(difficulty)}
      aria-label={label}
      title={label}
      className="hidden min-w-6 px-1.5 py-0.5 text-xs sm:inline-flex"
    >
      {difficulty}
    </DataBadge>
  );
}

/**
 * Broadcast Matchday Row.
 *
 * Preserves bare 36x36 TeamBadge crests and scheduled-only <LocalTime> tags
 * required by `scripts/fixtures-check.ts`, while elevating the scoreboard,
 * club typography, and official Home/Away FDR indicators.
 */
export function FixtureRow({
  fixture,
  status,
  locale,
  expanded,
  onToggle,
}: {
  fixture: FixtureListItem;
  status: FixtureStatus;
  locale: Locale;
  expanded: boolean;
  onToggle: (fixtureId: number) => void;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.fixtures;
  const hasResult = status.state === "live" || status.state === "finished";

  return (
    <div
      onClick={() => onToggle(fixture.id)}
      className={cn(
        "flex cursor-pointer items-center gap-2 px-3.5 py-4 transition-colors sm:gap-4 md:px-6",
        expanded ? "bg-muted/55" : "hover:bg-muted/35"
      )}
    >
      <div className="min-w-0 flex-1">
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 sm:gap-5">
          {/* Home Side */}
          <div className="flex min-w-0 items-center justify-end gap-2.5 sm:gap-3">
            <DifficultyPip
              difficulty={fixture.homeDifficulty}
              label={format(copy.difficulty, {
                level: fixture.homeDifficulty ?? 0,
              })}
            />
            <span className="truncate text-end font-heading text-base font-extrabold text-navy sm:hidden">
              {fixture.home.shortName}
            </span>
            <span
              dir="auto"
              className="hidden truncate text-end text-sm font-bold text-navy sm:inline md:text-base"
            >
              {fixture.home.name}
            </span>
            <TeamBadge
              code={fixture.home.code}
              shortName={fixture.home.shortName}
              className="size-8 sm:size-9"
            />
          </div>

          {/* Broadcast Center Scoreboard / Kickoff */}
          <div className="flex shrink-0 flex-col items-center gap-1">
            {hasResult ? (
              <span
                dir="ltr"
                className={cn(
                  "inline-flex items-center gap-2 rounded-xl px-3.5 py-1.5 font-heading text-xl font-extrabold tabular-nums shadow-xs",
                  status.state === "live"
                    ? "border border-danger/35 bg-danger/12 text-danger"
                    : "bg-navy text-white"
                )}
              >
                <span className="min-w-4 text-center">
                  {status.homeScore ?? dictionary.common.notAvailable}
                </span>
                <span
                  aria-hidden="true"
                  className={cn(
                    "h-4 w-px",
                    status.state === "live" ? "bg-danger/35" : "bg-white/25"
                  )}
                />
                <span className="min-w-4 text-center">
                  {status.awayScore ?? dictionary.common.notAvailable}
                </span>
              </span>
            ) : fixture.kickoffTime ? (
              <LocalTime
                iso={fixture.kickoffTime}
                locale={locale}
                className="rounded-xl border border-border bg-muted/70 px-3.5 py-1.5 font-heading text-base font-extrabold tabular-nums text-navy shadow-2xs"
              />
            ) : (
              <span className="rounded-xl border border-border bg-muted/60 px-3.5 py-1.5 font-heading text-sm font-bold text-muted-foreground">
                {copy.tbc}
              </span>
            )}

            {status.state === "live" ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-danger/10 px-2 py-0.5 text-xs font-extrabold text-danger">
                <span className="relative flex size-1.5">
                  <span
                    aria-hidden="true"
                    className="absolute inline-flex size-full animate-live-pulse rounded-full bg-danger motion-reduce:hidden"
                  />
                  <span
                    aria-hidden="true"
                    className="relative inline-flex size-1.5 rounded-full bg-danger"
                  />
                </span>
                {status.label}
              </span>
            ) : status.state === "finished" ? (
              <span className="text-xs font-bold tracking-wide text-muted-foreground uppercase">
                {status.label}
              </span>
            ) : null}
          </div>

          {/* Away Side */}
          <div className="flex min-w-0 items-center justify-start gap-2.5 sm:gap-3">
            <TeamBadge
              code={fixture.away.code}
              shortName={fixture.away.shortName}
              className="size-8 sm:size-9"
            />
            <span className="truncate text-start font-heading text-base font-extrabold text-navy sm:hidden">
              {fixture.away.shortName}
            </span>
            <span
              dir="auto"
              className="hidden truncate text-start text-sm font-bold text-navy sm:inline md:text-base"
            >
              {fixture.away.name}
            </span>
            <DifficultyPip
              difficulty={fixture.awayDifficulty}
              label={format(copy.difficulty, {
                level: fixture.awayDifficulty ?? 0,
              })}
            />
          </div>
        </div>
      </div>

      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={copy.details}
        aria-expanded={expanded}
        onClick={(event) => {
          event.stopPropagation();
          onToggle(fixture.id);
        }}
        className={cn(
          "size-11 shrink-0 rounded-xl border transition-colors",
          expanded
            ? "border-navy bg-navy text-white hover:bg-navy-light hover:text-white"
            : "border-transparent text-muted-foreground hover:border-border hover:bg-card hover:text-navy"
        )}
      >
        <ChevronDown
          aria-hidden="true"
          className={cn(
            "size-4 transition-transform duration-200 motion-reduce:transition-none",
            expanded && "rotate-180"
          )}
        />
      </Button>
    </div>
  );
}
