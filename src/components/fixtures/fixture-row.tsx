"use client";

import { useEffect, useRef, useState } from "react";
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
 * Engineered for zero club-name truncation on narrow mobile viewports while
 * preserving bare intrinsic club crests and scheduled-only `<LocalTime>` tags.
 */
export function FixtureRow({
  fixture,
  status,
  locale,
  expanded,
  homeHasDoctorNote = false,
  awayHasDoctorNote = false,
  onToggle,
}: {
  fixture: FixtureListItem;
  status: FixtureStatus;
  locale: Locale;
  expanded: boolean;
  homeHasDoctorNote?: boolean;
  awayHasDoctorNote?: boolean;
  onToggle: (fixtureId: number) => void;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.fixtures;
  const hasResult = status.state === "live" || status.state === "finished";
  const showHomeSiren = Boolean(!expanded && homeHasDoctorNote);
  const showAwaySiren = Boolean(!expanded && awayHasDoctorNote);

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

  // Goal / score-change athletic pop animation during live play
  const prevScoreKeyRef = useRef<string | null>(null);
  const [scorePop, setScorePop] = useState(false);

  useEffect(() => {
    const nextKey =
      status.homeScore !== null && status.awayScore !== null
        ? `${status.homeScore}-${status.awayScore}`
        : null;
    if (
      prevScoreKeyRef.current !== null &&
      nextKey !== null &&
      prevScoreKeyRef.current !== nextKey
    ) {
      setScorePop(true);
      const timer = window.setTimeout(() => setScorePop(false), 900);
      prevScoreKeyRef.current = nextKey;
      return () => window.clearTimeout(timer);
    }
    prevScoreKeyRef.current = nextKey;
  }, [status.homeScore, status.awayScore]);

  return (
    <button
      type="button"
      aria-expanded={expanded}
      onClick={() => onToggle(fixture.id)}
      className={cn(
        "group flex min-h-14 w-full cursor-pointer items-center gap-1.5 px-2.5 py-3 text-start transition-colors outline-none focus-visible:bg-muted/55 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:min-h-16 sm:gap-4 sm:px-5 sm:py-3.5 md:px-6",
        expanded ? "bg-muted/55" : "hover:bg-muted/35"
      )}
    >
      <span className="min-w-0 flex-1">
        <span className="grid grid-cols-[1fr_auto_1fr] items-center gap-1.5 sm:gap-5">
          {/* Home Club */}
          <span className="flex min-w-0 items-center justify-end gap-1 sm:gap-3">
            {showHomeSiren ? (
              <span
                aria-hidden="true"
                className="lineup-siren-icon shrink-0 text-micro sm:text-sm"
              >
                🚨
              </span>
            ) : null}
            <span
              className={cn(
                "text-end font-sans leading-tight text-navy sm:hidden",
                locale === "ar"
                  ? "text-chart-axis whitespace-nowrap"
                  : "line-clamp-2 text-xs",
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
              className="size-6 sm:size-9"
            />
          </span>

          {/* Broadcast Center Scoreboard / Kickoff */}
          <span className="flex shrink-0 flex-col items-center gap-0.5 sm:gap-1">
            {hasResult ? (
              <span
                className={cn(
                  "inline-flex min-w-14 items-center justify-center gap-1.5 rounded-xl px-2.5 py-1 font-heading text-base font-extrabold tabular-nums shadow-xs transition-colors sm:min-w-20 sm:gap-2 sm:px-3.5 sm:py-1.5 sm:text-xl",
                  status.state === "live"
                    ? "border border-danger/35 bg-danger/12 text-danger"
                    : "bg-navy text-white",
                  scorePop && "animate-score-pop ring-2 ring-pitch"
                )}
              >
                <span
                  className={cn(
                    "min-w-3 text-center sm:min-w-4",
                    homeWon && "text-pitch"
                  )}
                >
                  {status.homeScore ?? dictionary.common.notAvailable}
                </span>
                <span
                  aria-hidden="true"
                  className={cn(
                    "h-3.5 w-px sm:h-4",
                    status.state === "live" ? "bg-danger/35" : "bg-white/25"
                  )}
                />
                <span
                  className={cn(
                    "min-w-3 text-center sm:min-w-4",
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
                className="inline-flex min-w-14 items-center justify-center rounded-xl border border-border bg-muted/70 px-2.5 py-1 font-heading text-sm font-extrabold tabular-nums text-navy shadow-2xs sm:min-w-20 sm:px-3.5 sm:py-1.5 sm:text-base"
              />
            ) : (
              <span className="text-chip-name inline-flex min-w-14 items-center justify-center rounded-xl border border-border bg-muted/60 px-2 py-1 font-heading font-bold text-muted-foreground sm:min-w-20 sm:text-xs">
                {copy.tbc}
              </span>
            )}

            {status.state === "live" ? (
              <span className="text-chart-axis inline-flex items-center gap-1 rounded-full bg-danger/10 px-1.5 py-0.5 font-extrabold whitespace-nowrap text-danger sm:text-xs">
                <span className="relative flex size-1.5 shrink-0">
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
              <span className="text-chart-axis font-bold tracking-wide text-muted-foreground uppercase sm:text-xs">
                {status.label}
              </span>
            ) : null}
          </span>

          {/* Away Club */}
          <span className="flex min-w-0 items-center justify-start gap-1 sm:gap-3">
            <TeamBadge
              code={fixture.away.code}
              shortName={fixture.away.shortName}
              className="size-6 sm:size-9"
            />
            <span
              className={cn(
                "text-start font-sans leading-tight text-navy sm:hidden",
                locale === "ar"
                  ? "text-chart-axis whitespace-nowrap"
                  : "line-clamp-2 text-xs",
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
            {showAwaySiren ? (
              <span
                aria-hidden="true"
                className="lineup-siren-icon shrink-0 text-micro sm:text-sm"
              >
                🚨
              </span>
            ) : null}
          </span>
        </span>
      </span>

      <span
        aria-hidden="true"
        className={cn(
          "flex size-6 shrink-0 items-center justify-center rounded-lg transition-all sm:size-9 sm:rounded-xl sm:border",
          expanded
            ? "bg-navy text-white sm:border-navy sm:shadow-2xs"
            : "text-muted-foreground sm:border-transparent sm:group-hover:border-border sm:group-hover:bg-card sm:group-hover:text-navy"
        )}
      >
        <ChevronDown
          className={cn(
            "size-3.5 transition-transform duration-200 motion-reduce:transition-none sm:size-4",
            expanded && "rotate-180"
          )}
        />
      </span>
    </button>
  );
}
