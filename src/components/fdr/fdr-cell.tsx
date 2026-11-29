"use client";

import Link from "next/link";
import { ArrowUpRight, CalendarClock, Users } from "lucide-react";
import { Popover as PopoverPrimitive } from "radix-ui";
import {
  fdrColour,
  fdrInk,
  type FixtureDifficulty,
} from "@/components/fdr/palette";
import { LocalTime } from "@/components/local-time";
import { TeamBadge } from "@/components/team-badge";
import { dirFor, localePath, type Locale } from "@/i18n/config";
import { format, type Dictionary } from "@/i18n/dictionaries";
import { clubCompactName, clubDisplayName } from "@/lib/club-name";
import type {
  FdrCellFixture,
  FdrGwCell,
  FdrMode,
  FdrTeamDto,
} from "@/lib/fdr-model";
import { cn } from "@/lib/utils";

function RatingMiniBadge({
  level,
  label,
  active,
}: {
  level: FixtureDifficulty;
  label: string;
  active: boolean;
}) {
  const bg = fdrColour(level);
  const ink = fdrInk(level);

  return (
    <div
      className={cn(
        "flex flex-col items-center gap-1 rounded-xl border p-2 transition-colors",
        active
          ? "border-navy bg-navy/5 shadow-2xs"
          : "border-border/70 bg-muted/35"
      )}
    >
      <span
        className={cn(
          "text-chip-gw font-bold",
          active ? "text-navy" : "text-muted-foreground"
        )}
      >
        {label}
      </span>
      <span
        dir="ltr"
        style={{
          backgroundColor: bg ? `var(${bg})` : undefined,
          color: `var(${ink})`,
        }}
        className={cn(
          "inline-flex h-6 min-w-9 items-center justify-center rounded-md border px-2 font-sans text-xs font-extrabold tabular-nums",
          level === 3 ? "border-slate-300" : "border-black/10"
        )}
      >
        {level}
      </span>
    </div>
  );
}

function FixtureTileButton({
  team,
  fixture,
  mode,
  compact,
  locale,
  dictionary,
}: {
  team: FdrTeamDto;
  fixture: FdrCellFixture;
  mode: FdrMode;
  compact: boolean;
  locale: Locale;
  dictionary: Dictionary;
}) {
  const copy = dictionary.fdr;
  const bg = fdrColour(fixture.difficulty);
  const ink = fdrInk(fixture.difficulty);
  const suffix = fixture.isHome
    ? copy.table.homeSuffix
    : copy.table.awaySuffix;

  const clubFull = clubDisplayName(team, locale, dictionary);
  const oppFull = clubDisplayName(fixture.opponent, locale, dictionary);
  const oppCompact = clubCompactName(fixture.opponent, locale, dictionary);

  const homeTeam = fixture.isHome ? team : fixture.opponent;
  const awayTeam = fixture.isHome ? fixture.opponent : team;
  const homeName = clubCompactName(homeTeam, locale, dictionary);
  const awayName = clubCompactName(awayTeam, locale, dictionary);

  const homeScore = fixture.isHome ? fixture.teamScore : fixture.opponentScore;
  const awayScore = fixture.isHome ? fixture.opponentScore : fixture.teamScore;
  const hasScore =
    (fixture.finished || fixture.started === true) &&
    typeof homeScore === "number" &&
    typeof awayScore === "number";

  const ariaLabel = format(copy.table.cellAria, {
    club: clubFull,
    opponent: oppFull,
    venue: fixture.isHome ? copy.popover.homeVenue : copy.popover.awayVenue,
    gw: fixture.gameweekId,
    difficulty: fixture.difficulty,
  });

  return (
    <PopoverPrimitive.Root>
      <PopoverPrimitive.Trigger asChild>
        <button
          type="button"
          dir="ltr"
          aria-label={ariaLabel}
          style={{
            backgroundColor: bg ? `var(${bg})` : undefined,
            color: `var(${ink})`,
          }}
          className={cn(
            "fdr-tile-interactive relative flex w-full cursor-pointer items-center justify-center rounded-sm border px-1 font-sans whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-navy focus-visible:ring-offset-1",
            compact
              ? "text-chip-gw h-[var(--fdr-tile-double-h)] font-extrabold"
              : "text-chip-gw sm:text-chip-name h-[var(--fdr-tile-single-h)] font-extrabold",
            fixture.difficulty === 3
              ? "border-slate-300/95"
              : "border-black/10"
          )}
        >
          <span className="leading-none">
            {fixture.opponent.shortName}{" "}
            <span className="font-bold opacity-85">({suffix})</span>
          </span>
        </button>
      </PopoverPrimitive.Trigger>

      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          dir={dirFor(locale)}
          sideOffset={6}
          collisionPadding={12}
          className="z-50 w-72 rounded-2xl border border-border bg-card p-3.5 text-navy shadow-xl outline-none sm:w-80"
        >
          {/* Header: GW + Kickoff / Status */}
          <div className="flex items-center justify-between gap-2 border-b border-border/70 pb-2.5">
            <span className="text-chip-gw rounded-md bg-navy px-2 py-0.5 font-extrabold text-pitch tabular-nums">
              {format(copy.popover.gwBadge, { gw: fixture.gameweekId })}
            </span>

            {fixture.finished ? (
              <span className="text-chip-gw rounded-md bg-muted px-2 py-0.5 font-bold text-muted-foreground">
                {copy.popover.finishedBadge}
              </span>
            ) : fixture.started ? (
              <span className="text-chip-gw inline-flex items-center gap-1 rounded-md bg-pitch-soft px-2 py-0.5 font-extrabold text-pitch-strong">
                <span className="size-1.5 rounded-full bg-pitch-strong" />
                {copy.popover.liveBadge}
              </span>
            ) : fixture.kickoffTime ? (
              <span className="text-chip-gw inline-flex items-center gap-1 font-semibold text-muted-foreground">
                <CalendarClock aria-hidden="true" className="size-3 shrink-0" />
                <LocalTime
                  iso={fixture.kickoffTime}
                  locale={locale}
                  variant="datetime"
                />
              </span>
            ) : (
              <span className="text-chip-gw font-semibold text-muted-foreground">
                {copy.popover.tbcKickoff}
              </span>
            )}
          </div>

          {/* Matchup Teams Strip */}
          <div className="my-3 flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2.5">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <TeamBadge
                code={homeTeam.code}
                shortName={homeTeam.shortName}
                className="size-6 shrink-0"
              />
              <span className="truncate text-xs font-extrabold text-navy">
                {homeName}
              </span>
            </div>

            <div
              dir="ltr"
              className="shrink-0 rounded-lg bg-navy px-2.5 py-1 font-sans text-xs font-extrabold text-white uppercase tabular-nums"
            >
              {hasScore ? `${homeScore} - ${awayScore}` : dictionary.fixtures.versus}
            </div>

            <div className="flex min-w-0 flex-1 items-center justify-end gap-2">
              <span className="truncate text-end text-xs font-extrabold text-navy">
                {awayName}
              </span>
              <TeamBadge
                code={awayTeam.code}
                shortName={awayTeam.shortName}
                className="size-6 shrink-0"
              />
            </div>
          </div>

          {/* 3-Mode Difficulty Breakdown */}
          <div>
            <p className="text-chip-gw mb-1.5 font-bold text-muted-foreground">
              {copy.popover.ratingsHeading}
            </p>
            <div className="grid grid-cols-3 gap-1.5">
              <RatingMiniBadge
                level={fixture.ratings.overall}
                label={copy.modes.overall}
                active={mode === "overall"}
              />
              <RatingMiniBadge
                level={fixture.ratings.attack}
                label={copy.modes.attack}
                active={mode === "attack"}
              />
              <RatingMiniBadge
                level={fixture.ratings.defence}
                label={copy.modes.defence}
                active={mode === "defence"}
              />
            </div>
          </div>

          {/* Quick Actions: Match Center + Scout Opponent */}
          <div className="mt-3 grid grid-cols-2 gap-2 border-t border-border/70 pt-2.5">
            <Link
              href={localePath(
                locale,
                `/fixtures?gw=${fixture.gameweekId}&match=${fixture.fixtureId}`
              )}
              className="btn-social text-chip-name inline-flex min-h-9 items-center justify-center gap-1 rounded-xl px-2.5 font-bold whitespace-nowrap text-navy transition-colors focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none"
            >
              <span>{copy.popover.openMatchCenter}</span>
              <ArrowUpRight
                aria-hidden="true"
                className="size-3.5 shrink-0 opacity-70"
              />
            </Link>

            <Link
              href={localePath(locale, `/players?team=${fixture.opponent.id}`)}
              className="btn-tactile-navy text-chip-name inline-flex min-h-9 items-center justify-center gap-1 rounded-xl px-2.5 font-bold whitespace-nowrap text-white transition-all focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none"
            >
              <Users aria-hidden="true" className="size-3.5 shrink-0 text-pitch" />
              <span className="truncate">
                {format(copy.popover.scoutClub, { club: oppCompact })}
              </span>
            </Link>
          </div>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}

/**
 * Renders a single Gameweek cell inside the 20-club FDR Matrix:
 * - `blank`: Muted dashed cell (`—`) with screen-reader Blank GW label.
 * - `single`: Full-height official FDR rectangular tile (`ARS (H)`).
 * - `double`: Stacked twin/triple FDR tiles for Double/Triple Gameweeks.
 */
export function FdrMatrixCell({
  team,
  cell,
  mode,
  locale,
  dictionary,
}: {
  team: FdrTeamDto;
  cell: FdrGwCell;
  mode: FdrMode;
  locale: Locale;
  dictionary: Dictionary;
}) {
  const copy = dictionary.fdr;

  if (cell.kind === "blank") {
    return (
      <div className="relative flex h-[var(--fdr-tile-single-h)] w-full items-center justify-center rounded-sm border border-dashed border-slate-300/85 bg-slate-100/80 text-xs font-bold text-muted-foreground select-none">
        <span aria-hidden="true">{copy.table.blankCell}</span>
        <span className="sr-only">
          {format(copy.table.blankCellAria, { gw: cell.gameweekId })}
        </span>
      </div>
    );
  }

  if (cell.kind === "single" && cell.fixtures[0]) {
    return (
      <FixtureTileButton
        team={team}
        fixture={cell.fixtures[0]}
        mode={mode}
        compact={false}
        locale={locale}
        dictionary={dictionary}
      />
    );
  }

  return (
    <div className="flex w-full flex-col gap-1">
      {cell.fixtures.map((fixture) => (
        <FixtureTileButton
          key={fixture.fixtureId}
          team={team}
          fixture={fixture}
          mode={mode}
          compact={true}
          locale={locale}
          dictionary={dictionary}
        />
      ))}
    </div>
  );
}
