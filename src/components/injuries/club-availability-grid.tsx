"use client";

import { useMemo, useState } from "react";
import { ArrowLeftRight, CheckCircle2, ChevronDown } from "lucide-react";
import { FixtureStrip } from "@/components/players/fixture-strip";
import { PlayerImage } from "@/components/player-image";
import { PositionBadge } from "@/components/players/position-badge";
import { TeamBadge } from "@/components/team-badge";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { clubDisplayName } from "@/lib/club-name";
import type {
  InjuryPlayerItem,
  InjuryTeamSummary,
} from "@/lib/injuries-types";
import { formatTenthsPrice } from "@/lib/price-changes-engine";
import { cn } from "@/lib/utils";
import {
  formatMissedMatchesLabel,
  parseInjuryDetails,
  resolveStatusChip,
} from "./injury-helpers";
import { YellowCardMeter } from "./referee-card-icons";

/**
 * Tab 3: "By Club" (`حسب النادي`) — 20 Premier League club accordion cards
 * showing every club's injuries, doubts, suspensions, and 1–2 yellow-card
 * tightrope watch list in one scannable pre-deadline view.
 */
export function ClubAvailabilityGrid({
  locale,
  teams,
  players,
  ownedIds,
  onlyMyTeam,
  onSelectPlayer,
  onFindReplacement,
}: {
  locale: Locale;
  teams: ReadonlyArray<InjuryTeamSummary>;
  players: ReadonlyArray<InjuryPlayerItem>;
  ownedIds: ReadonlySet<number>;
  onlyMyTeam: boolean;
  onSelectPlayer: (player: InjuryPlayerItem) => void;
  onFindReplacement: (player: InjuryPlayerItem) => void;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.injuries;
  const [openTeamIds, setOpenTeamIds] = useState<Set<number>>(() => new Set());

  const playersByTeam = useMemo(() => {
    const map = new Map<
      number,
      { absences: InjuryPlayerItem[]; cardWatch: InjuryPlayerItem[] }
    >();
    for (const t of teams) {
      map.set(t.id, { absences: [], cardWatch: [] });
    }
    for (const p of players) {
      if (onlyMyTeam && !ownedIds.has(p.id)) continue;
      const bucket = map.get(p.teamId);
      if (!bucket) continue;

      if (
        p.category === "injured" ||
        p.category === "doubtful" ||
        p.category === "suspended" ||
        (p.category === "unavailable" && !p.isDepartedOrLoaned)
      ) {
        bucket.absences.push(p);
      }
      if (p.riskTier === "one_away" || p.riskTier === "two_away") {
        bucket.cardWatch.push(p);
      }
    }

    for (const bucket of map.values()) {
      bucket.absences.sort((a, b) => {
        const order = { suspended: 0, injured: 1, doubtful: 2, unavailable: 3, available: 4 };
        if (order[a.category] !== order[b.category]) {
          return order[a.category] - order[b.category];
        }
        return b.selectedByPercent - a.selectedByPercent;
      });
      bucket.cardWatch.sort((a, b) => {
        const aScore = a.riskTier === "one_away" ? 2 : 1;
        const bScore = b.riskTier === "one_away" ? 2 : 1;
        if (aScore !== bScore) return bScore - aScore;
        return b.selectedByPercent - a.selectedByPercent;
      });
    }
    return map;
  }, [teams, players, ownedIds, onlyMyTeam]);

  const toggleTeam = (teamId: number) => {
    setOpenTeamIds((prev) => {
      const next = new Set(prev);
      if (next.has(teamId)) next.delete(teamId);
      else next.add(teamId);
      return next;
    });
  };

  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 lg:gap-3.5">
      {teams.map((team) => {
        const bucket = playersByTeam.get(team.id) ?? {
          absences: [],
          cardWatch: [],
        };
        const isOpen = openTeamIds.has(team.id);
        const totalIssues = bucket.absences.length + bucket.cardWatch.length;
        const localizedClub = clubDisplayName(
          {
            shortName: team.shortName,
            name: team.name,
            nameAr: team.nameAr,
          },
          locale,
          dictionary
        );

        const activeCutoff = team.finishedFixtures < 19 ? 19 : 32;
        const activeMatchesLeft =
          team.finishedFixtures < 19
            ? team.matchesUntil5Reset
            : team.matchesUntil10Reset;

        const hasAbsences =
          team.injuredCount + team.doubtfulCount + team.suspendedCount > 0;

        return (
          <div
            key={team.id}
            className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs transition-colors hover:border-slate-300"
          >
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() => toggleTeam(team.id)}
              className="flex w-full cursor-pointer items-center justify-between gap-2.5 p-3 text-start transition-colors hover:bg-slate-50/80 focus-visible:ring-2 focus-visible:ring-navy/35 focus-visible:outline-none sm:p-3.5"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <TeamBadge
                  code={team.code}
                  shortName={team.shortName}
                  className="size-8 shrink-0 sm:size-9"
                />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate text-sm font-extrabold text-navy">
                      {localizedClub}
                    </span>
                    <span
                      dir="ltr"
                      className="rounded-md bg-slate-100 px-1.5 py-0.5 text-chip-gw font-bold text-slate-600"
                    >
                      {team.shortName}
                    </span>
                  </div>

                  {/* Compact Club Status Pills */}
                  <div className="mt-1 flex flex-wrap items-center gap-1">
                    {!hasAbsences && team.oneAwayCount === 0 ? (
                      <span className="inj-pill-owned inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-chip-gw font-bold">
                        <CheckCircle2 aria-hidden="true" className="size-3" />
                        <span>{copy.clubCardAllClear}</span>
                      </span>
                    ) : (
                      <>
                        {team.suspendedCount > 0 ? (
                          <span className="inj-pill-suspended rounded-full px-1.5 py-0.5 text-chip-gw font-extrabold tabular-nums">
                            {format(copy.clubCardSuspended, {
                              count: team.suspendedCount,
                            })}
                          </span>
                        ) : null}
                        {team.injuredCount > 0 ? (
                          <span className="inj-pill-injured rounded-full px-1.5 py-0.5 text-chip-gw font-extrabold tabular-nums">
                            {format(copy.clubCardInjured, {
                              count: team.injuredCount,
                            })}
                          </span>
                        ) : null}
                        {team.doubtfulCount > 0 ? (
                          <span className="inj-pill-doubtful rounded-full px-1.5 py-0.5 text-chip-gw font-extrabold tabular-nums">
                            {format(copy.clubCardDoubtful, {
                              count: team.doubtfulCount,
                            })}
                          </span>
                        ) : null}
                        {team.oneAwayCount > 0 ? (
                          <span className="inj-pill-one-away rounded-full px-1.5 py-0.5 text-chip-gw font-extrabold tabular-nums">
                            {format(copy.clubCardOneAway, {
                              count: team.oneAwayCount,
                            })}
                          </span>
                        ) : null}
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <div className="hidden flex-col items-end gap-0.5 sm:flex">
                  {team.nextFixture ? (
                    <FixtureStrip
                      fixtures={[team.nextFixture]}
                      locale={locale}
                      limit={1}
                    />
                  ) : null}
                  {activeMatchesLeft > 0 ? (
                    <span className="text-chip-gw font-semibold text-slate-500 tabular-nums">
                      {format(copy.clubCardResetMeta, {
                        matches: activeMatchesLeft,
                        cutoff: activeCutoff,
                      })}
                    </span>
                  ) : null}
                </div>

                <span className="inline-flex size-7 items-center justify-center rounded-full bg-slate-100 text-slate-600">
                  <ChevronDown
                    aria-hidden="true"
                    className={cn(
                      "size-4 transition-transform duration-200",
                      isOpen && "rotate-180"
                    )}
                  />
                </span>
              </div>
            </button>

            {/* Smooth CSS-Grid Inline Accordion Body */}
            <div
              className="fixture-accordion"
              data-open={isOpen ? "true" : "false"}
            >
              <div className="overflow-hidden">
                <div className="border-t border-slate-100 bg-slate-50/60 px-3 py-3 sm:px-3.5">
                  {totalIssues === 0 ? (
                    <p className="py-2 text-center text-xs font-semibold text-slate-500">
                      {copy.clubCardNoIssues}
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {bucket.absences.length > 0 ? (
                        <div className="space-y-1.5">
                          <p className="text-chip-gw font-extrabold text-slate-500 uppercase">
                            {copy.clubSectionAbsences}
                          </p>
                          <div className="space-y-1.5">
                            {bucket.absences.map((player) => {
                              const statusChip = resolveStatusChip(player, copy);
                              const parsed = parseInjuryDetails(
                                player,
                                locale,
                                dictionary
                              );
                              const missedTxt = formatMissedMatchesLabel(
                                player.missedMatchesEstimate,
                                copy
                              );

                              return (
                                <div
                                  key={player.id}
                                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white px-2.5 py-2"
                                >
                                  <button
                                    type="button"
                                    onClick={() => onSelectPlayer(player)}
                                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-start"
                                  >
                                    <div className="relative size-9 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
                                      <PlayerImage
                                        code={player.code}
                                        alt={player.webName}
                                        size={110}
                                        className="size-full object-cover object-top"
                                      />
                                    </div>
                                    <div className="min-w-0 flex-1">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <span
                                          dir="ltr"
                                          className="truncate text-xs font-extrabold text-navy"
                                        >
                                          {player.webName}
                                        </span>
                                        <PositionBadge
                                          positionId={player.positionId}
                                          label={player.positionShort}
                                        />
                                        <span
                                          className={cn(
                                            "rounded-full px-1.5 py-0.5 text-chip-gw font-extrabold",
                                            statusChip.className
                                          )}
                                        >
                                          {statusChip.label}
                                        </span>
                                      </div>
                                      <p className="mt-0.5 truncate text-chip-gw text-slate-600">
                                        {parsed?.reasonText ??
                                          copy.noOfficialDetails}
                                        {player.expectedReturnGw ? (
                                          <span className="ms-1.5 font-bold text-navy">
                                            ·{" "}
                                            {format(copy.returnGwPill, {
                                              gw: player.expectedReturnGw,
                                            })}
                                            {missedTxt ? ` (${missedTxt})` : ""}
                                          </span>
                                        ) : null}
                                      </p>
                                    </div>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => onFindReplacement(player)}
                                    aria-label={copy.actionReplace}
                                    className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 text-chip-gw font-bold text-navy hover:border-navy hover:bg-navy hover:text-white"
                                  >
                                    <ArrowLeftRight
                                      aria-hidden="true"
                                      className="size-3"
                                    />
                                    <span className="hidden sm:inline">
                                      {copy.actionReplace}
                                    </span>
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ) : null}

                      {bucket.cardWatch.length > 0 ? (
                        <div className="space-y-1.5">
                          <p className="text-chip-gw font-extrabold text-slate-500 uppercase">
                            {copy.clubSectionTightrope}
                          </p>
                          <div className="space-y-1.5">
                            {bucket.cardWatch.map((player) => {
                              const isOneAway = player.riskTier === "one_away";
                              return (
                                <button
                                  key={player.id}
                                  type="button"
                                  onClick={() => onSelectPlayer(player)}
                                  className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white px-2.5 py-2 text-start transition-colors hover:bg-slate-50"
                                >
                                  <div className="flex min-w-0 items-center gap-2">
                                    <div className="relative size-8.5 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
                                      <PlayerImage
                                        code={player.code}
                                        alt={player.webName}
                                        size={110}
                                        className="size-full object-cover object-top"
                                      />
                                    </div>
                                    <div className="min-w-0">
                                      <div className="flex items-center gap-1.5">
                                        <span
                                          dir="ltr"
                                          className="truncate text-xs font-extrabold text-navy"
                                        >
                                          {player.webName}
                                        </span>
                                        <span
                                          dir="ltr"
                                          className="text-chip-gw font-semibold text-slate-500 tabular-nums"
                                        >
                                          {formatTenthsPrice(player.nowCost)}
                                        </span>
                                      </div>
                                      <span
                                        dir="ltr"
                                        className="text-chip-gw font-semibold text-slate-500 tabular-nums"
                                      >
                                        {player.selectedByPercent.toFixed(1)}%
                                      </span>
                                    </div>
                                  </div>

                                  <div className="flex shrink-0 items-center gap-2">
                                    <YellowCardMeter
                                      yellowCards={player.yellowCards}
                                      activeThreshold={player.activeThreshold}
                                      isOneAway={isOneAway}
                                      compact
                                    />
                                    <span
                                      dir="ltr"
                                      className={cn(
                                        "rounded-full px-2 py-0.5 text-chip-gw font-extrabold tabular-nums",
                                        isOneAway
                                          ? "inj-pill-one-away"
                                          : "inj-pill-two-away"
                                      )}
                                    >
                                      {format(copy.cardsOfThreshold, {
                                        count: player.yellowCards,
                                        threshold: player.activeThreshold,
                                      })}
                                    </span>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ) : null}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
