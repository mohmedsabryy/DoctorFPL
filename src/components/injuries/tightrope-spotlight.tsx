"use client";

import { useMemo, useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { FixtureStrip } from "@/components/players/fixture-strip";
import { PlayerImage } from "@/components/player-image";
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
 * Compact, zero-truncation Spotlight for players 1 Yellow Card Away From Ban:
 * - Unclipped single-row header (`1 Card Away From Ban [23] | Show all`)
 * - One quiet rule summary line underneath
 * - Snug 2-row cards (`14rem` mobile width so the 2nd card clearly peeks)
 *   showing `YellowCardMeter` + `4/5` paired with `Next GW` + `EVE (H)`.
 */
export function TightropeSpotlight({
  locale,
  players,
  ownedIds,
  onlyMyTeam,
  leagueThreshold,
  leagueCutoffMatch,
  leagueMatchesUntilCutoff,
  onSelectPlayer,
}: {
  locale: Locale;
  players: ReadonlyArray<InjuryPlayerItem>;
  ownedIds: ReadonlySet<number>;
  onlyMyTeam: boolean;
  leagueThreshold: 5 | 10 | 15;
  leagueCutoffMatch: 19 | 32 | 38;
  leagueMatchesUntilCutoff: number;
  onSelectPlayer: (player: InjuryPlayerItem) => void;
}) {
  const copy = getDictionary(locale).injuries;
  const [expanded, setExpanded] = useState(false);

  const filtered = useMemo(() => {
    const all = sortTightropePlayers(players, ownedIds);
    return onlyMyTeam ? all.filter((p) => ownedIds.has(p.id)) : all;
  }, [players, ownedIds, onlyMyTeam]);

  const visiblePlayers = expanded
    ? filtered
    : filtered.slice(0, DEFAULT_VISIBLE);
  const canExpand = filtered.length > DEFAULT_VISIBLE;

  const ruleSubtitle =
    leagueMatchesUntilCutoff > 0
      ? format(copy.cutoffSummary, {
          threshold: leagueThreshold,
          cutoff: leagueCutoffMatch,
          matches: leagueMatchesUntilCutoff,
        })
      : format(copy.cutoffSummaryDone, {
          threshold: leagueThreshold,
          cutoff: leagueCutoffMatch,
        });

  return (
    <section aria-labelledby="tightrope-heading" className="space-y-2.5">
      {/* Unclipped Single-Row Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <YellowCardIcon className="size-4 shrink-0" />
            <h2
              id="tightrope-heading"
              className="font-sans text-sm font-extrabold leading-tight text-navy sm:text-base"
            >
              {copy.tightropeTitle}
            </h2>
            <span className="shrink-0 rounded-full bg-gold-soft px-2 py-0.5 text-chip-gw font-extrabold text-gold-strong tabular-nums">
              {filtered.length}
            </span>
          </div>
          <p className="mt-0.5 text-chip-gw font-medium text-slate-500">
            {ruleSubtitle}
          </p>
        </div>

        {canExpand ? (
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex h-7.5 shrink-0 cursor-pointer items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 text-chip-gw font-bold whitespace-nowrap text-navy transition-colors hover:border-navy/30 hover:bg-slate-50"
          >
            <span>
              {expanded ? copy.tightropeShowLess : copy.tightropeShowAll}
            </span>
            {expanded ? (
              <ChevronUp aria-hidden="true" className="size-3.5" />
            ) : (
              <ChevronDown aria-hidden="true" className="size-3.5" />
            )}
          </button>
        ) : null}
      </div>

      {/* Empty State */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white px-4 py-4 text-center text-xs font-semibold text-slate-500">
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

            return (
              <button
                key={player.id}
                type="button"
                onClick={() => onSelectPlayer(player)}
                className={cn(
                  "inj-card-enter group flex cursor-pointer flex-col gap-2 rounded-2xl p-2.5 text-start focus-visible:ring-2 focus-visible:ring-navy/40 focus-visible:outline-none sm:p-3",
                  !expanded && "inj-tightrope-slide shrink-0 md:w-auto",
                  isOwned ? "inj-tightrope-card-owned" : "inj-tightrope-card"
                )}
              >
                {/* Row 1: Portrait + Unclipped Name + Club/Price/Own% */}
                <div className="flex items-center gap-2">
                  <div className="live-trio-portrait-stage relative size-9.5 shrink-0 overflow-hidden rounded-xl sm:size-10.5">
                    <PlayerImage
                      code={player.code}
                      alt={player.webName}
                      size={110}
                      className="size-full object-cover object-top transition-transform duration-200 group-hover:scale-105"
                    />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <span
                        dir="ltr"
                        className="truncate text-xs font-extrabold text-navy group-hover:text-action sm:text-sm"
                      >
                        {player.webName}
                      </span>
                      {isOwned ? (
                        <span className="inj-pill-owned shrink-0 rounded-full px-1.5 py-0.5 text-chip-gw font-extrabold">
                          {copy.squadRadarInSquadTag}
                        </span>
                      ) : null}
                    </div>

                    <div className="mt-0.5 flex items-center gap-1 text-chip-gw font-semibold text-slate-500">
                      <TeamBadge
                        code={player.teamCode}
                        shortName={player.teamShort}
                        className="size-3 shrink-0"
                      />
                      <span dir="ltr">{player.teamShort}</span>
                      <span>·</span>
                      <span
                        dir="ltr"
                        className="font-bold text-navy tabular-nums"
                      >
                        {formatTenthsPrice(player.nowCost)}
                      </span>
                      <span>·</span>
                      <span dir="ltr" className="tabular-nums">
                        {player.selectedByPercent.toFixed(1)}%
                      </span>
                    </div>
                  </div>
                </div>

                {/* Row 2: Visual 4/5 Meter + Next GW Fixture Label & Chip */}
                <div className="flex items-center justify-between gap-1.5 rounded-xl bg-slate-50/90 px-2 py-1.5">
                  <div className="flex items-center gap-1">
                    <YellowCardMeter
                      yellowCards={player.yellowCards}
                      activeThreshold={player.activeThreshold}
                      isOneAway
                      compact
                    />
                    <span
                      dir="ltr"
                      className="font-heading text-xs font-black text-navy tabular-nums"
                    >
                      {format(copy.cardsOfThreshold, {
                        count: player.yellowCards,
                        threshold: player.activeThreshold,
                      })}
                    </span>
                  </div>

                  {nextFx ? (
                    <div className="flex shrink-0 items-center gap-1">
                      <span className="text-chip-gw font-semibold text-slate-500 whitespace-nowrap">
                        {copy.tightropeNextGwLabel}
                      </span>
                      <FixtureStrip
                        fixtures={[nextFx]}
                        locale={locale}
                        limit={1}
                      />
                    </div>
                  ) : null}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
