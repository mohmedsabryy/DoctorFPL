"use client";

import { useMemo, useState } from "react";
import { ArrowLeftRight, ChevronDown, ChevronUp, ShieldCheck } from "lucide-react";
import { FixtureStrip } from "@/components/players/fixture-strip";
import { PlayerImage } from "@/components/player-image";
import { PositionBadge } from "@/components/players/position-badge";
import { TeamBadge } from "@/components/team-badge";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { sortTightropePlayers } from "@/lib/injuries-engine";
import type { InjuryPlayerItem } from "@/lib/injuries-types";
import { formatTenthsPrice } from "@/lib/price-changes-engine";
import { cn } from "@/lib/utils";
import { YellowCardIcon, YellowCardMeter } from "./referee-card-icons";

const DEFAULT_VISIBLE = 8;

/**
 * Spotlight Section: Players 1 Yellow Card Away From a Premier League Ban.
 *
 * Responsive craft:
 * - Mobile (`< md`): Horizontal Snap Carousel with clear next-card peek so the
 *   section stays compact above the main table; tapping "Show all" expands into
 *   a full vertical grid.
 * - Desktop (`md+` / `lg+`): Crisp 2-col -> 4-col broadcast grid showing Top 8
 *   by ownership (with user's own squad players pinned first), expandable to all.
 */
export function TightropeSpotlight({
  locale,
  players,
  ownedIds,
  hasSquad,
  leagueThreshold,
  leagueCutoffMatch,
  onSelectPlayer,
  onFindReplacement,
  onViewAllInTable,
}: {
  locale: Locale;
  players: ReadonlyArray<InjuryPlayerItem>;
  ownedIds: ReadonlySet<number>;
  hasSquad: boolean;
  leagueThreshold: 5 | 10 | 15;
  leagueCutoffMatch: 19 | 32 | 38;
  onSelectPlayer: (player: InjuryPlayerItem) => void;
  onFindReplacement: (player: InjuryPlayerItem) => void;
  onViewAllInTable: () => void;
}) {
  const copy = getDictionary(locale).injuries;
  const [expanded, setExpanded] = useState(false);
  const [onlyMyTeam, setOnlyMyTeam] = useState(false);

  const tightropeAll = useMemo(
    () => sortTightropePlayers(players, ownedIds),
    [players, ownedIds]
  );

  const filtered = useMemo(() => {
    if (!onlyMyTeam || !hasSquad) return tightropeAll;
    return tightropeAll.filter((p) => ownedIds.has(p.id));
  }, [tightropeAll, onlyMyTeam, hasSquad, ownedIds]);

  const visiblePlayers = expanded
    ? filtered
    : filtered.slice(0, DEFAULT_VISIBLE);
  const canExpand = filtered.length > DEFAULT_VISIBLE;

  const thresholdLabel = format(copy.tightropeThresholdPill, {
    cards: leagueThreshold - 1,
    threshold: leagueThreshold,
    cutoff: leagueCutoffMatch,
  });

  return (
    <section
      aria-labelledby="tightrope-heading"
      className="space-y-3"
    >
      {/* Clean Section Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span
            aria-hidden="true"
            className="h-4.5 w-1 shrink-0 rounded-full bg-gold"
          />
          <YellowCardIcon className="size-4.5" />
          <h2
            id="tightrope-heading"
            className="font-sans text-sm font-extrabold text-navy sm:text-base"
          >
            {copy.tightropeTitle}
          </h2>
          <span
            dir="ltr"
            className="inj-pill-one-away inline-flex items-center rounded-full px-2 py-0.5 text-chip-gw font-extrabold tabular-nums"
          >
            {thresholdLabel}
          </span>
          <span className="rounded-full bg-slate-200/80 px-2 py-0.5 text-chip-gw font-bold text-slate-700 tabular-nums">
            {format(copy.tightropeCountPill, { count: tightropeAll.length })}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {hasSquad ? (
            <button
              type="button"
              onClick={() => setOnlyMyTeam((v) => !v)}
              className={cn(
                "inline-flex h-8 cursor-pointer items-center gap-1 rounded-xl border px-2.5 text-chip-gw font-bold transition-colors",
                onlyMyTeam
                  ? "border-pitch-strong bg-pitch-strong text-white"
                  : "border-slate-200 bg-white text-navy hover:bg-slate-50"
              )}
            >
              <ShieldCheck aria-hidden="true" className="size-3.5" />
              <span>{copy.tightropeOnlyMyTeam}</span>
            </button>
          ) : null}

          {canExpand ? (
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 text-chip-gw font-bold text-navy transition-colors hover:border-navy/30 hover:bg-slate-50"
            >
              <span>
                {expanded
                  ? format(copy.tightropeShowLess, { count: DEFAULT_VISIBLE })
                  : format(copy.tightropeShowAll, { count: filtered.length })}
              </span>
              {expanded ? (
                <ChevronUp aria-hidden="true" className="size-3.5" />
              ) : (
                <ChevronDown aria-hidden="true" className="size-3.5" />
              )}
            </button>
          ) : null}

          <button
            type="button"
            onClick={onViewAllInTable}
            className="hidden h-8 cursor-pointer items-center rounded-xl border border-navy/15 bg-navy/5 px-2.5 text-chip-gw font-bold text-navy transition-colors hover:bg-navy hover:text-white sm:inline-flex"
          >
            {copy.tightropeOpenTable}
          </button>
        </div>
      </div>

      {/* Empty State */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white px-4 py-5 text-center text-xs font-semibold text-slate-600 shadow-2xs">
          {onlyMyTeam ? copy.tightropeEmptySquad : copy.tightropeEmpty}
        </div>
      ) : (
        <div
          className={cn(
            expanded
              ? "grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4 lg:gap-3"
              : "inj-tightrope-carousel -mx-4 flex flex-nowrap gap-2.5 overflow-x-auto px-4 pb-1 md:mx-0 md:grid md:grid-cols-2 md:overflow-visible md:px-0 md:pb-0 lg:grid-cols-4 lg:gap-3"
          )}
        >
          {visiblePlayers.map((player) => {
            const isOwned = ownedIds.has(player.id);
            const nextFx = player.next3Fixtures[0] ?? null;
            const banLabel =
              player.nextBanLength === 3
                ? copy.tightropeBan3Matches
                : player.nextBanLength === 2
                  ? copy.tightropeBan2Matches
                  : copy.tightropeBan1Match;

            const resetLabel =
              player.matchesUntilReset <= 1
                ? copy.tightropeResetNextMatch
                : format(copy.tightropeMatchesToResetShort, {
                    count: player.matchesUntilReset,
                  });

            return (
              <article
                key={player.id}
                className={cn(
                  "inj-card-enter flex flex-col justify-between rounded-2xl p-3",
                  !expanded && "inj-tightrope-slide shrink-0 md:w-auto",
                  isOwned ? "inj-tightrope-card-owned" : "inj-tightrope-card"
                )}
              >
                {/* Top Identity Zone (Zero Face Overlap) */}
                <button
                  type="button"
                  onClick={() => onSelectPlayer(player)}
                  className="group flex w-full cursor-pointer items-center gap-2.5 text-start focus-visible:ring-2 focus-visible:ring-navy/40 focus-visible:outline-none"
                >
                  <div className="live-trio-portrait-stage relative size-12 shrink-0 overflow-hidden rounded-xl">
                    <PlayerImage
                      code={player.code}
                      alt={player.webName}
                      size={110}
                      className="size-full object-cover object-top transition-transform duration-200 group-hover:scale-105"
                    />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1.5">
                      <span
                        dir="ltr"
                        className="truncate text-sm font-extrabold text-navy group-hover:text-action"
                      >
                        {player.webName}
                      </span>
                      <span
                        dir="ltr"
                        className="shrink-0 text-chip-gw font-extrabold text-slate-600 tabular-nums"
                      >
                        {player.selectedByPercent.toFixed(1)}%
                      </span>
                    </div>

                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 text-chip-gw font-bold text-slate-600">
                        <TeamBadge
                          code={player.teamCode}
                          shortName={player.teamShort}
                          className="size-3.5 shrink-0"
                        />
                        <span dir="ltr">{player.teamShort}</span>
                      </span>
                      <PositionBadge
                        positionId={player.positionId}
                        label={player.positionShort}
                      />
                      <span
                        dir="ltr"
                        className="text-chip-gw font-bold text-navy tabular-nums"
                      >
                        {formatTenthsPrice(player.nowCost)}
                      </span>
                      {isOwned ? (
                        <span className="inj-pill-owned rounded-md px-1.5 py-0.5 text-chip-gw font-extrabold">
                          {copy.squadRadarInSquadTag}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </button>

                {/* Centerpiece: Visual Yellow Card Accumulation Meter */}
                <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-slate-200/75 bg-slate-50/90 px-2.5 py-2">
                  <div className="flex items-center gap-2">
                    <YellowCardMeter
                      yellowCards={player.yellowCards}
                      activeThreshold={player.activeThreshold}
                      isOneAway
                    />
                    <span
                      dir="ltr"
                      className="font-heading text-sm font-black text-navy tabular-nums"
                    >
                      {format(copy.cardsOfThreshold, {
                        count: player.yellowCards,
                        threshold: player.activeThreshold,
                      })}
                    </span>
                  </div>

                  <span className="inj-pill-one-away rounded-full px-2 py-0.5 text-chip-gw font-extrabold whitespace-nowrap">
                    {copy.tightropeOneAwayBadge}
                  </span>
                </div>

                {/* Bottom Decision Row: Next FDR + Matches to Reset + Quick Replace */}
                <div className="mt-2.5 flex items-center justify-between gap-1.5">
                  <div className="flex min-w-0 items-center gap-1.5">
                    {nextFx ? (
                      <FixtureStrip
                        fixtures={[nextFx]}
                        locale={locale}
                        limit={1}
                      />
                    ) : null}
                    <div className="min-w-0">
                      <p className="truncate text-chip-gw font-bold text-slate-600">
                        {resetLabel}
                      </p>
                      <p className="truncate text-chip-gw text-slate-500">
                        {banLabel}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onFindReplacement(player)}
                    aria-label={copy.actionReplace}
                    className="inline-flex h-7.5 shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-chip-gw font-bold text-navy transition-colors hover:border-navy hover:bg-navy hover:text-white active:scale-95"
                  >
                    <ArrowLeftRight aria-hidden="true" className="size-3" />
                    <span>{copy.actionReplace}</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
