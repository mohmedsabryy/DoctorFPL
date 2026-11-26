"use client";

import { ChevronDown } from "lucide-react";
import { LocalTime } from "@/components/local-time";
import { TeamBadge } from "@/components/team-badge";
import { clubCompactName, clubDisplayName } from "@/lib/club-name";
import { cn } from "@/lib/utils";
import type { Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import type { FixtureListItem } from "@/server/services/fixtures";

export type FixtureStatus = {
  state: "scheduled" | "live" | "finished";
  label: string | null;
  homeScore: number | null;
  awayScore: number | null;
};

/**
 * Pure Broadcast Matchday Row.
 *
 * Renders as a single full-width accessible `<button>` (`aria-expanded`) with
 * localized club names, bare intrinsic club crests, and scheduled-only
 * `<LocalTime>` tags.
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

  const homeFull = clubDisplayName(fixture.home, locale, dictionary);
  const awayFull = clubDisplayName(fixture.away, locale, dictionary);
  const homeShort = clubCompactName(fixture.home, locale, dictionary);
  const awayShort = clubCompactName(fixture.away, locale, dictionary);

  const homeWon =
    status.state === "finished" &&
    status.homeScore !== null &&
    status.awayScore !== null &&
    status.homeScore > status.awayScore;
  const awayWon =
    status.state === "finished" &&
    status.homeScore !== null &&
    status.awayScore !== null &&
    status.awayScore > status.homeScore;

  return (
    <button
      type="button"
      aria-expanded={expanded}
      onClick={() => onToggle(fixture.id)}
      className={cn(
        "group flex min-h-16 w-full cursor-pointer items-center gap-2.5 px-3 py-3.5 text-start transition-colors outline-none focus-visible:bg-muted/55 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:gap-4 sm:px-5 md:px-6",
        expanded ? "bg-muted/55" : "hover:bg-muted/35"
      )}
    >
      <span className="min-w-0 flex-1">
        <span className="grid grid-cols-[1fr_auto_1fr] items-center gap-2.5 sm:gap-5">
          {/* Home Club */}
          <span className="flex min-w-0 items-center justify-end gap-2 sm:gap-3">
            <span
              className={cn(
                "truncate text-end font-sans text-sm text-navy sm:hidden",
                homeWon ? "font-extrabold" : "font-bold"
              )}
            >
              {homeShort}
            </span>
            <span
              dir="auto"
              className={cn(
                "hidden truncate text-end font-sans text-sm text-navy sm:inline md:text-base",
                homeWon ? "font-extrabold" : "font-bold"
              )}
            >
              {homeFull}
            </span>
            <TeamBadge
              code={fixture.home.code}
              shortName={fixture.home.shortName}
              className="size-8 sm:size-9"
            />
          </span>

          {/* Broadcast Center Scoreboard / Kickoff */}
          <span className="flex shrink-0 flex-col items-center gap-1">
            {hasResult ? (
              <span
                dir="ltr"
                className={cn(
                  "inline-flex min-w-18 items-center justify-center gap-2 rounded-xl px-3 py-1.5 font-heading text-lg font-extrabold tabular-nums shadow-xs sm:min-w-20 sm:px-3.5 sm:text-xl",
                  status.state === "live"
                    ? "border border-danger/35 bg-danger/12 text-danger"
                    : "bg-navy text-white"
                )}
              >
                <span
                  className={cn(
                    "min-w-4 text-center",
                    homeWon && "text-pitch"
                  )}
                >
                  {status.homeScore ?? dictionary.common.notAvailable}
                </span>
                <span
                  aria-hidden="true"
                  className={cn(
                    "h-4 w-px",
                    status.state === "live" ? "bg-danger/35" : "bg-white/25"
                  )}
                />
                <span
                  className={cn(
                    "min-w-4 text-center",
                    awayWon && "text-pitch"
                  )}
                >
                  {status.awayScore ?? dictionary.common.notAvailable}
                </span>
              </span>
            ) : fixture.kickoffTime ? (
              <LocalTime
                iso={fixture.kickoffTime}
                locale={locale}
                className="inline-flex min-w-18 items-center justify-center rounded-xl border border-border bg-muted/70 px-3 py-1.5 font-heading text-base font-extrabold tabular-nums text-navy shadow-2xs sm:min-w-20 sm:px-3.5"
              />
            ) : (
              <span className="inline-flex min-w-18 items-center justify-center rounded-xl border border-border bg-muted/60 px-3 py-1.5 font-heading text-xs font-bold text-muted-foreground sm:min-w-20">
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
          </span>

          {/* Away Club */}
          <span className="flex min-w-0 items-center justify-start gap-2 sm:gap-3">
            <TeamBadge
              code={fixture.away.code}
              shortName={fixture.away.shortName}
              className="size-8 sm:size-9"
            />
            <span
              className={cn(
                "truncate text-start font-sans text-sm text-navy sm:hidden",
                awayWon ? "font-extrabold" : "font-bold"
              )}
            >
              {awayShort}
            </span>
            <span
              dir="auto"
              className={cn(
                "hidden truncate text-start font-sans text-sm text-navy sm:inline md:text-base",
                awayWon ? "font-extrabold" : "font-bold"
              )}
            >
              {awayFull}
            </span>
          </span>
        </span>
      </span>

      <span
        aria-hidden="true"
        className={cn(
          "flex size-9 shrink-0 items-center justify-center rounded-xl border transition-all sm:size-10",
          expanded
            ? "border-navy bg-navy text-white shadow-2xs"
            : "border-transparent text-muted-foreground group-hover:border-border group-hover:bg-card group-hover:text-navy"
        )}
      >
        <ChevronDown
          className={cn(
            "size-4 transition-transform duration-200 motion-reduce:transition-none",
            expanded && "rotate-180"
          )}
        />
      </span>
    </button>
  );
}
