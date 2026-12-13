"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Award,
  ChevronDown,
  Goal,
  Hand,
  Shield,
  Sparkles,
  Square,
  UserCheck,
  Users,
} from "lucide-react";
import { Tabs } from "radix-ui";
import { DataFreshness } from "@/components/data-freshness";
import { MatchLineupsView } from "@/components/lineups/match-lineups-view";
import { LocalTime } from "@/components/local-time";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DoctorFplSectionLoader } from "@/components/ui/doctor-fpl-loader";
import {
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { clubCompactName, clubDisplayName } from "@/lib/club-name";
import type { FplSquadPick } from "@/lib/fpl-api";
import {
  computeProvisionalBonus,
  defconThresholdForPosition,
  type BonusTier,
} from "@/lib/fpl-bonus";
import { cn } from "@/lib/utils";
import { dirFor, localePath, type Locale } from "@/i18n/config";
import { format, getDictionary, type Dictionary } from "@/i18n/dictionaries";
import type { FplLiveElement, FplLiveStats } from "@/lib/fpl-types";
import type { PublicPredictedLineup } from "@/lib/lineups-types";
import type { FixtureListItem, TeamRef } from "@/server/services/fixtures";
import type { PlayerRef } from "@/server/services/players";
import type { FixtureStatus } from "./fixture-row";
import type { LivePayload } from "./fixtures-board";
import { LinkFplTeamDialog } from "./link-fpl-team-dialog";

type PlayerEntry = { player: PlayerRef; stats: Partial<FplLiveStats> | null };

type NumericStatKey =
  | "minutes"
  | "total_points"
  | "bps"
  | "bonus"
  | "goals_scored"
  | "assists"
  | "own_goals"
  | "penalties_saved"
  | "penalties_missed"
  | "yellow_cards"
  | "red_cards"
  | "saves"
  | "defensive_contribution";

type EventRowItem = {
  player: PlayerRef;
  value: number;
  cardTone?: "yellow" | "red";
};

type EventSection = {
  key: string;
  title: string;
  kind: "goal" | "assist" | "saves" | "cards" | "other";
  home: EventRowItem[];
  away: EventRowItem[];
};

type DefconRowItem = {
  player: PlayerRef;
  value: number;
  target: number;
  earned: boolean;
  near: boolean;
};

type SavesRowItem = {
  player: PlayerRef;
  saves: number;
  earnedPoints: number;
};

type OwnedMatchPlayer = {
  pick: FplSquadPick;
  player: PlayerRef;
  stats: Partial<FplLiveStats> | null;
};

function statValue(
  stats: Partial<FplLiveStats> | null,
  key: NumericStatKey
): number {
  const raw = stats?.[key];
  return typeof raw === "number" && Number.isFinite(raw) ? raw : 0;
}

function resolveElementStatsForFixture(
  element: FplLiveElement | undefined,
  fixtureId: number
): Partial<FplLiveStats> | null {
  if (!element) return null;
  if (element.fixtureMap !== undefined) {
    return element.fixtureMap[String(fixtureId)] ?? null;
  }
  return element.stats;
}

function eventRowsForTeam(
  entries: PlayerEntry[],
  teamId: number,
  key: NumericStatKey,
  cardTone?: "yellow" | "red"
): EventRowItem[] {
  return entries
    .filter((entry) => entry.player.teamId === teamId)
    .map((entry) => ({
      player: entry.player,
      value: statValue(entry.stats, key),
      cardTone,
    }))
    .filter((row) => row.value > 0)
    .sort((a, b) => b.value - a.value);
}

function buildEventSection(
  entries: PlayerEntry[],
  homeId: number,
  awayId: number,
  key: string,
  title: string,
  statKey: NumericStatKey,
  kind: EventSection["kind"]
): EventSection {
  return {
    key,
    title,
    kind,
    home: eventRowsForTeam(entries, homeId, statKey),
    away: eventRowsForTeam(entries, awayId, statKey),
  };
}

function buildCardsSection(
  entries: PlayerEntry[],
  homeId: number,
  awayId: number,
  title: string
): EventSection {
  const homeRed = eventRowsForTeam(entries, homeId, "red_cards", "red");
  const homeYellow = eventRowsForTeam(
    entries,
    homeId,
    "yellow_cards",
    "yellow"
  );
  const awayRed = eventRowsForTeam(entries, awayId, "red_cards", "red");
  const awayYellow = eventRowsForTeam(
    entries,
    awayId,
    "yellow_cards",
    "yellow"
  );

  return {
    key: "cards",
    title,
    kind: "cards",
    home: [...homeRed, ...homeYellow],
    away: [...awayRed, ...awayYellow],
  };
}

function defconRowsForTeam(
  entries: PlayerEntry[],
  teamId: number
): DefconRowItem[] {
  return entries
    .filter((entry) => entry.player.teamId === teamId)
    .flatMap((entry) => {
      const target = defconThresholdForPosition(entry.player.positionShort);
      const value = statValue(entry.stats, "defensive_contribution");
      if (target === null || value <= 0) return [];
      const earned = value >= target;
      const near = !earned && target - value <= 2;
      return [{ player: entry.player, value, target, earned, near }];
    })
    .sort((a, b) => Number(b.earned) - Number(a.earned) || b.value - a.value);
}

function savesRowsForTeam(
  entries: PlayerEntry[],
  teamId: number
): SavesRowItem[] {
  return entries
    .filter((entry) => entry.player.teamId === teamId)
    .flatMap((entry) => {
      const saves = statValue(entry.stats, "saves");
      if (saves <= 0) return [];
      return [
        {
          player: entry.player,
          saves,
          earnedPoints: Math.floor(saves / 3),
        },
      ];
    })
    .sort((a, b) => b.saves - a.saves);
}

function hasEventRows(section: EventSection): boolean {
  return section.home.length > 0 || section.away.length > 0;
}

function localizePosition(
  posShort: string,
  positionsCopy: Dictionary["fixtures"]["panel"]["positions"]
): string {
  const map = positionsCopy as Record<string, string>;
  return map[posShort] ?? posShort;
}

function positionPillClass(posShort: string): string {
  switch (posShort) {
    case "GKP":
      return "pos-pill-gkp";
    case "DEF":
      return "pos-pill-def";
    case "MID":
      return "pos-pill-mid";
    case "FWD":
      return "pos-pill-fwd";
    default:
      return "bg-muted text-muted-foreground";
  }
}

const CARD_SHELL =
  "overflow-hidden rounded-2xl border border-slate-300/80 bg-card shadow-xs";

/**
 * 2-Tab Broadcast Match Center:
 * - Tab 1 (`summary`): Ordered independent cards (Goals -> Assists -> Bonus
 *   with bottom BPS collapse -> DEFCON with bottom collapse -> GK Saves `+1`
 *   per 3 saves -> Cards) with player portraits visible on every row across
 *   both mobile and desktop.
 * - Tab 2 (`stats` — My Players): Personalized squad tracker with in-place
 *   pop-up FPL ID linking dialog so managers never leave `/fixtures`.
 */
export function MatchPanel({
  fixture,
  gameweekId,
  status,
  live,
  state,
  onRequest,
  homePredictedLineup = null,
  awayPredictedLineup = null,
  locale,
}: {
  fixture: FixtureListItem;
  gameweekId: number;
  status: FixtureStatus;
  live: LivePayload | null;
  state: "idle" | "ready" | "error";
  onRequest: () => Promise<void>;
  homePredictedLineup?: PublicPredictedLineup | null;
  awayPredictedLineup?: PublicPredictedLineup | null;
  locale: Locale;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.fixtures;

  const notStarted = status.state === "scheduled";
  const hasLiveElements = Boolean(live?.data.live);
  useEffect(() => {
    if (!notStarted && !hasLiveElements) void onRequest();
  }, [notStarted, hasLiveElements, onRequest]);

  const liveGame = live?.data.live ?? null;
  const elementsById = useMemo(
    () =>
      new Map(
        (liveGame?.elements ?? []).map((element) => [element.id, element])
      ),
    [liveGame]
  );

  const [mobileTeam, setMobileTeam] = useState<"home" | "away">("home");
  const [showBpsTable, setShowBpsTable] = useState(false);
  const [showAllDefcon, setShowAllDefcon] = useState(false);
  const [showAllClubPlayers, setShowAllClubPlayers] = useState(false);

  const homeId = fixture.home.id;
  const awayId = fixture.away.id;
  const homeFull = clubDisplayName(fixture.home, locale, dictionary);
  const awayFull = clubDisplayName(fixture.away, locale, dictionary);
  const homeCompact = clubCompactName(fixture.home, locale, dictionary);
  const awayCompact = clubCompactName(fixture.away, locale, dictionary);

  const rawPlayers = live?.data.players;
  const entries: PlayerEntry[] = useMemo(() => {
    const players = rawPlayers ?? [];
    const fixtureTeamIds = new Set([homeId, awayId]);
    return players
      .filter((player) => fixtureTeamIds.has(player.teamId))
      .map((player) => ({
        player,
        stats: resolveElementStatsForFixture(
          elementsById.get(player.id),
          fixture.id
        ),
      }));
  }, [rawPlayers, homeId, awayId, elementsById, fixture.id]);

  const entriesById = useMemo(
    () => new Map(entries.map((entry) => [entry.player.id, entry])),
    [entries]
  );

  const played = useMemo(
    () => entries.filter((entry) => statValue(entry.stats, "minutes") > 0),
    [entries]
  );

  const viewer = live?.data.viewer;
  const ownedMatchPlayers = useMemo<OwnedMatchPlayer[]>(() => {
    if (viewer?.state !== "linked" || !viewer.picks) return [];
    const matched: OwnedMatchPlayer[] = [];
    for (const pick of viewer.picks.picks) {
      const found = entriesById.get(pick.element);
      if (found) {
        matched.push({
          pick,
          player: found.player,
          stats: found.stats,
        });
      }
    }
    return matched.sort((a, b) => a.pick.position - b.pick.position);
  }, [viewer, entriesById]);

  const hasConfirmedBonus = useMemo(
    () => played.some((entry) => statValue(entry.stats, "bonus") > 0),
    [played]
  );

  const bonusByPlayerId = useMemo(() => {
    if (hasConfirmedBonus) {
      const confirmed = new Map<number, BonusTier>();
      for (const entry of played) {
        const b = statValue(entry.stats, "bonus");
        if (b === 1 || b === 2 || b === 3) {
          confirmed.set(entry.player.id, b);
        }
      }
      return confirmed;
    }

    return computeProvisionalBonus(
      played.map((entry) => ({
        playerId: entry.player.id,
        minutes: statValue(entry.stats, "minutes"),
        bps: statValue(entry.stats, "bps"),
      })),
      { matchFinished: fixture.finished }
    );
  }, [hasConfirmedBonus, played, fixture.finished]);

  const bonusWinners = useMemo(
    () =>
      played
        .map((entry) => ({
          player: entry.player,
          bonus: bonusByPlayerId.get(entry.player.id) ?? 0,
          bps: statValue(entry.stats, "bps"),
        }))
        .filter((item) => item.bonus > 0)
        .sort((a, b) => b.bonus - a.bonus || b.bps - a.bps),
    [played, bonusByPlayerId]
  );

  const homeTopBps = useMemo(
    () =>
      played
        .filter((entry) => entry.player.teamId === homeId)
        .map((entry) => ({
          player: entry.player,
          bps: statValue(entry.stats, "bps"),
        }))
        .filter((item) => item.bps > 0)
        .sort((a, b) => b.bps - a.bps)
        .slice(0, 5),
    [played, homeId]
  );

  const awayTopBps = useMemo(
    () =>
      played
        .filter((entry) => entry.player.teamId === awayId)
        .map((entry) => ({
          player: entry.player,
          bps: statValue(entry.stats, "bps"),
        }))
        .filter((item) => item.bps > 0)
        .sort((a, b) => b.bps - a.bps)
        .slice(0, 5),
    [played, awayId]
  );

  const attackingEventSections = [
    buildEventSection(
      played,
      homeId,
      awayId,
      "goals",
      copy.panel.sections.goals,
      "goals_scored",
      "goal"
    ),
    buildEventSection(
      played,
      homeId,
      awayId,
      "ownGoals",
      copy.panel.sections.ownGoals,
      "own_goals",
      "other"
    ),
    buildEventSection(
      played,
      homeId,
      awayId,
      "assists",
      copy.panel.sections.assists,
      "assists",
      "assist"
    ),
  ].filter(hasEventRows);

  const allHomeDefcon = useMemo(
    () => defconRowsForTeam(played, homeId),
    [played, homeId]
  );
  const allAwayDefcon = useMemo(
    () => defconRowsForTeam(played, awayId),
    [played, awayId]
  );

  const keyHomeDefcon = useMemo(
    () => allHomeDefcon.filter((item) => item.earned || item.near),
    [allHomeDefcon]
  );
  const keyAwayDefcon = useMemo(
    () => allAwayDefcon.filter((item) => item.earned || item.near),
    [allAwayDefcon]
  );

  const hasAnyKeyDefcon = keyHomeDefcon.length > 0 || keyAwayDefcon.length > 0;
  const baseHomeDefcon = hasAnyKeyDefcon
    ? keyHomeDefcon
    : allHomeDefcon.slice(0, 2);
  const baseAwayDefcon = hasAnyKeyDefcon
    ? keyAwayDefcon
    : allAwayDefcon.slice(0, 2);
  const extraHomeDefcon = useMemo(() => {
    const baseIds = new Set(baseHomeDefcon.map((item) => item.player.id));
    return allHomeDefcon.filter((item) => !baseIds.has(item.player.id));
  }, [allHomeDefcon, baseHomeDefcon]);
  const extraAwayDefcon = useMemo(() => {
    const baseIds = new Set(baseAwayDefcon.map((item) => item.player.id));
    return allAwayDefcon.filter((item) => !baseIds.has(item.player.id));
  }, [allAwayDefcon, baseAwayDefcon]);

  const totalDefconCount = allHomeDefcon.length + allAwayDefcon.length;
  const hasExtraDefcon =
    extraHomeDefcon.length > 0 || extraAwayDefcon.length > 0;
  const hasDefconSection = totalDefconCount > 0;

  const homeSaves = useMemo(
    () => savesRowsForTeam(played, homeId),
    [played, homeId]
  );
  const awaySaves = useMemo(
    () => savesRowsForTeam(played, awayId),
    [played, awayId]
  );
  const hasSavesSection = homeSaves.length > 0 || awaySaves.length > 0;

  const closingEventSections = [
    buildEventSection(
      played,
      homeId,
      awayId,
      "penaltiesSaved",
      copy.panel.sections.penaltiesSaved,
      "penalties_saved",
      "saves"
    ),
    buildEventSection(
      played,
      homeId,
      awayId,
      "penaltiesMissed",
      copy.panel.sections.penaltiesMissed,
      "penalties_missed",
      "other"
    ),
    buildCardsSection(played, homeId, awayId, copy.panel.sections.cards),
  ].filter(hasEventRows);

  const hasAnySummaryCard =
    attackingEventSections.length > 0 ||
    bonusWinners.length > 0 ||
    hasDefconSection ||
    hasSavesSection ||
    closingEventSections.length > 0;

  const hasPredictedLineup = Boolean(
    homePredictedLineup || awayPredictedLineup
  );
  const lineupsCopy = dictionary.lineups;

  const homeBadge = homePredictedLineup?.team ?? {
    id: fixture.home.id,
    code: fixture.home.code,
    shortName: fixture.home.shortName,
    nameEn: fixture.home.name,
    nameAr: clubDisplayName(fixture.home, "ar", getDictionary("ar")),
  };
  const awayBadge = awayPredictedLineup?.team ?? {
    id: fixture.away.id,
    code: fixture.away.code,
    shortName: fixture.away.shortName,
    nameEn: fixture.away.name,
    nameAr: clubDisplayName(fixture.away, "ar", getDictionary("ar")),
  };

  const kickoffParts = copy.panel.kickoff.split("{time}");
  const summaryFallback = notStarted ? (
    <div className="flex flex-col items-center gap-1 rounded-2xl border border-slate-300/80 bg-card py-4 text-center shadow-xs">
      <p className="text-xs font-bold text-navy sm:text-sm">
        {copy.panel.notStarted}
      </p>
      {fixture.kickoffTime ? (
        <p className="text-chip-name text-muted-foreground sm:text-xs">
          {kickoffParts[0]}
          <LocalTime
            iso={fixture.kickoffTime}
            locale={locale}
            variant="weekdayDateTime"
            className="font-semibold text-navy"
          />
          {kickoffParts[1] ?? ""}
        </p>
      ) : null}
    </div>
  ) : !liveGame ? (
    state === "error" ? (
      <p className="py-4 text-center text-xs text-muted-foreground sm:text-sm">
        {copy.panel.unavailable}
      </p>
    ) : (
      <PanelSkeleton />
    )
  ) : null;

  const homePlayed = useMemo(
    () => played.filter((entry) => entry.player.teamId === homeId),
    [played, homeId]
  );
  const awayPlayed = useMemo(
    () => played.filter((entry) => entry.player.teamId === awayId),
    [played, awayId]
  );

  const ownedActivePointsSum = useMemo(() => {
    if (notStarted) return 0;
    let sum = 0;
    for (const item of ownedMatchPlayers) {
      if (item.pick.multiplier <= 0) continue;
      const rawPts = statValue(item.stats, "total_points");
      const provisionalBonus = hasConfirmedBonus
        ? 0
        : (bonusByPlayerId.get(item.player.id) ?? 0);
      sum += (rawPts + provisionalBonus) * item.pick.multiplier;
    }
    return sum;
  }, [notStarted, ownedMatchPlayers, hasConfirmedBonus, bonusByPlayerId]);

  if (notStarted && hasPredictedLineup) {
    return (
      <section className="border-t border-border bg-canvas px-2.5 pb-4 pt-3.5 sm:px-5 sm:pb-5 sm:pt-4 md:px-6">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-300/80 bg-card px-3.5 py-2.5 shadow-2xs">
            <div className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className="h-4 w-1 rounded-full bg-pitch-strong"
              />
              <span className="font-heading text-xs font-extrabold text-navy sm:text-sm">
                {lineupsCopy.fixturesBannerTitle}
              </span>
            </div>

            <Link
              href={localePath(locale, "/lineups")}
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-navy/15 bg-navy px-2.5 text-micro font-extrabold text-white transition-colors hover:bg-navy-light"
            >
              <span>
                {format(lineupsCopy.fixturesViewAll, { gw: gameweekId })}
              </span>
              <ArrowUpRight
                aria-hidden="true"
                className="size-3 text-pitch"
              />
            </Link>
          </div>

          <MatchLineupsView
            homeTeam={homeBadge}
            awayTeam={awayBadge}
            homeLineup={homePredictedLineup}
            awayLineup={awayPredictedLineup}
            showMatchBar={false}
            compact
            locale={locale}
          />
        </div>
      </section>
    );
  }

  return (
    <section className="border-t border-border bg-canvas px-2.5 pb-4 pt-3.5 sm:px-5 sm:pb-5 sm:pt-4 md:px-6">
      {status.state === "live" && live?.meta.stale ? (
        <DataFreshness
          meta={live.meta}
          locale={locale}
          className="mb-3 justify-center"
        />
      ) : null}

      <Tabs.Root defaultValue="summary" dir={dirFor(locale)} className="min-w-0">
        <Tabs.List className="grid grid-cols-2 gap-1 rounded-xl border border-slate-300/80 bg-card p-1 shadow-2xs sm:gap-1.5">
          <Tabs.Trigger value="summary" className={TAB_TRIGGER}>
            <Goal aria-hidden="true" className="size-3.5 shrink-0 sm:size-4" />
            <span className="truncate">{copy.details}</span>
          </Tabs.Trigger>
          <Tabs.Trigger value="stats" className={TAB_TRIGGER}>
            <UserCheck
              aria-hidden="true"
              className="size-3.5 shrink-0 sm:size-4"
            />
            <span className="truncate">{copy.panel.tabs.stats}</span>
            {ownedMatchPlayers.length > 0 ? (
              <span
                dir="ltr"
                className="text-chart-axis inline-flex min-w-4 items-center justify-center rounded-full bg-pitch px-1.5 py-0.5 font-heading leading-none font-extrabold tabular-nums text-navy sm:min-w-5 sm:text-xs"
              >
                {ownedMatchPlayers.length}
              </span>
            ) : null}
          </Tabs.Trigger>
        </Tabs.List>

        {/* TAB 1: Ordered, Clearly Separated Match Summary Cards */}
        <Tabs.Content value="summary" className="pt-3.5 outline-none sm:pt-4">
          {summaryFallback ??
            (!hasAnySummaryCard ? (
              <p className="rounded-2xl border border-slate-300/80 bg-card py-5 text-center text-xs text-muted-foreground shadow-xs sm:text-sm">
                {copy.panel.noEvents}
              </p>
            ) : (
              <div className="flex flex-col gap-3.5 sm:gap-4">
                {/* 1 & 2. Goals Card -> Assists Card */}
                {attackingEventSections.map((section) => (
                  <StandaloneEventCard
                    key={section.key}
                    section={section}
                    homeTeam={fixture.home}
                    awayTeam={fixture.away}
                    homeCompact={homeCompact}
                    awayCompact={awayCompact}
                    homeFull={homeFull}
                    awayFull={awayFull}
                    emptyDash={dictionary.common.notAvailable}
                  />
                ))}

                {/* 3. Bonus Points Card + Bottom BPS Collapse Menu */}
                {bonusWinners.length > 0 ? (
                  <section className={CARD_SHELL}>
                    <div className="flex items-center justify-between gap-2 border-b border-gold-strong/15 bg-gold-soft/50 px-3 py-2 sm:px-3.5 sm:py-2.5">
                      <div className="flex items-center gap-1.5">
                        <Award
                          aria-hidden="true"
                          className="size-3.5 shrink-0 text-gold-strong sm:size-4"
                        />
                        <h3 className="font-sans text-xs font-bold text-navy sm:text-sm">
                          {copy.panel.bonusPodium}
                        </h3>
                      </div>
                      <Badge
                        variant={hasConfirmedBonus ? "pitch" : "gold"}
                        className="text-chart-axis px-2 py-0 font-bold sm:text-xs"
                      >
                        {hasConfirmedBonus
                          ? copy.panel.bonusConfirmedBadge
                          : copy.panel.bonusProvisionalBadge}
                      </Badge>
                    </div>

                    <div className="grid grid-cols-1 gap-2 p-2.5 sm:grid-cols-3 sm:p-3">
                      {bonusWinners.map((winner) => {
                        const isHome = winner.player.teamId === homeId;
                        const clubShort = isHome ? homeCompact : awayCompact;
                        const badgeVariant =
                          winner.bonus === 3
                            ? "gold"
                            : winner.bonus === 2
                              ? "accent"
                              : "pitch";

                        return (
                          <div
                            key={winner.player.id}
                            className="flex items-center justify-between gap-2 rounded-xl border border-border/80 bg-muted/25 px-2.5 py-2 sm:px-3"
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <PlayerImage
                                code={winner.player.code}
                                alt=""
                                size={40}
                                className="w-7 shrink-0 rounded-lg ring-1 ring-border/70 sm:w-8"
                              />
                              <div className="min-w-0 text-start">
                                <p className="line-clamp-1 text-xs font-bold text-navy sm:text-sm">
                                  <span dir="auto">{winner.player.webName}</span>
                                </p>
                                <p className="text-chart-axis truncate text-muted-foreground sm:text-xs">
                                  {format(copy.panel.winnerBpsMeta, {
                                    club: clubShort,
                                    bps: winner.bps,
                                  })}
                                </p>
                              </div>
                            </div>
                            <Badge
                              variant={badgeVariant}
                              className="text-chart-axis shrink-0 gap-1 px-2 py-0.5 font-sans font-bold tabular-nums sm:text-xs"
                            >
                              <span dir="ltr">+{winner.bonus}</span>
                              <span>{copy.panel.pointsWord}</span>
                            </Badge>
                          </div>
                        );
                      })}
                    </div>

                    {homeTopBps.length > 0 || awayTopBps.length > 0 ? (
                      <>
                        <div
                          className="fixture-accordion"
                          data-state={showBpsTable ? "open" : "closed"}
                          aria-hidden={!showBpsTable}
                        >
                          <div className="fixture-accordion-inner">
                            <div className="grid grid-cols-2 border-t border-border/70 bg-muted/20">
                              <BpsTeamList
                                team={fixture.home}
                                teamLabel={homeCompact}
                                rows={homeTopBps}
                                className="border-e border-border/70"
                              />
                              <BpsTeamList
                                team={fixture.away}
                                teamLabel={awayCompact}
                                rows={awayTopBps}
                              />
                            </div>
                          </div>
                        </div>

                        <CollapseFooterBar
                          open={showBpsTable}
                          onToggle={() => setShowBpsTable((prev) => !prev)}
                          label={
                            showBpsTable
                              ? copy.panel.hideBpsStandings
                              : copy.panel.showBpsStandings
                          }
                        />
                      </>
                    ) : null}
                  </section>
                ) : null}

                {/* 4. DEFCON Card + Bottom Collapse Menu */}
                {hasDefconSection ? (
                  <section className={CARD_SHELL}>
                    <div className="flex items-center gap-2 border-b border-pitch-strong/15 bg-pitch-soft/55 px-3 py-2 sm:px-3.5 sm:py-2.5">
                      <Shield
                        aria-hidden="true"
                        className="size-3.5 shrink-0 text-pitch-strong sm:size-4"
                      />
                      <h3 className="font-sans text-xs font-bold text-navy sm:text-sm">
                        {copy.panel.defconSectionTitle}
                      </h3>
                    </div>

                    <CardClubSubheader
                      homeTeam={fixture.home}
                      awayTeam={fixture.away}
                      homeCompact={homeCompact}
                      awayCompact={awayCompact}
                      homeFull={homeFull}
                      awayFull={awayFull}
                    />

                    <div className="grid grid-cols-2">
                      <DefconSideColumn
                        rows={baseHomeDefcon}
                        copy={copy}
                        emptyDash={dictionary.common.notAvailable}
                        className="border-e border-border/70"
                      />
                      <DefconSideColumn
                        rows={baseAwayDefcon}
                        copy={copy}
                        emptyDash={dictionary.common.notAvailable}
                      />
                    </div>

                    {hasExtraDefcon ? (
                      <>
                        <div
                          className="fixture-accordion"
                          data-state={showAllDefcon ? "open" : "closed"}
                          aria-hidden={!showAllDefcon}
                        >
                          <div className="fixture-accordion-inner">
                            <div className="grid grid-cols-2 border-t border-border/60 bg-muted/15">
                              <DefconSideColumn
                                rows={extraHomeDefcon}
                                copy={copy}
                                emptyDash={dictionary.common.notAvailable}
                                className="border-e border-border/70"
                              />
                              <DefconSideColumn
                                rows={extraAwayDefcon}
                                copy={copy}
                                emptyDash={dictionary.common.notAvailable}
                              />
                            </div>
                          </div>
                        </div>

                        <CollapseFooterBar
                          open={showAllDefcon}
                          onToggle={() => setShowAllDefcon((prev) => !prev)}
                          label={
                            showAllDefcon
                              ? copy.panel.hideAllDefcon
                              : format(copy.panel.showAllDefcon, {
                                  count: totalDefconCount,
                                })
                          }
                        />
                      </>
                    ) : null}
                  </section>
                ) : null}

                {/* 5. GK Saves Card (`+1 pt` per 3 saves — same system as DEFCON) */}
                {hasSavesSection ? (
                  <section className={CARD_SHELL}>
                    <div className="flex items-center gap-2 border-b border-border bg-muted/50 px-3 py-2 sm:px-3.5 sm:py-2.5">
                      <Hand
                        aria-hidden="true"
                        className="size-3.5 shrink-0 text-sky-strong sm:size-4"
                      />
                      <h3 className="font-sans text-xs font-bold text-navy sm:text-sm">
                        {copy.panel.tabs.saves}
                      </h3>
                    </div>

                    <CardClubSubheader
                      homeTeam={fixture.home}
                      awayTeam={fixture.away}
                      homeCompact={homeCompact}
                      awayCompact={awayCompact}
                      homeFull={homeFull}
                      awayFull={awayFull}
                    />

                    <div className="grid grid-cols-2">
                      <SavesSideColumn
                        rows={homeSaves}
                        copy={copy}
                        emptyDash={dictionary.common.notAvailable}
                        className="border-e border-border/70"
                      />
                      <SavesSideColumn
                        rows={awaySaves}
                        copy={copy}
                        emptyDash={dictionary.common.notAvailable}
                      />
                    </div>
                  </section>
                ) : null}

                {/* 6. Cards & Penalties at the bottom */}
                {closingEventSections.map((section) => (
                  <StandaloneEventCard
                    key={section.key}
                    section={section}
                    homeTeam={fixture.home}
                    awayTeam={fixture.away}
                    homeCompact={homeCompact}
                    awayCompact={awayCompact}
                    homeFull={homeFull}
                    awayFull={awayFull}
                    emptyDash={dictionary.common.notAvailable}
                  />
                ))}
              </div>
            ))}
        </Tabs.Content>

        {/* TAB 2: My Players (`نقاط لاعبيك`) + In-Place FPL Link Modal */}
        <Tabs.Content value="stats" className="pt-3.5 outline-none sm:pt-4">
          {!live && state === "idle" ? (
            <PanelSkeleton />
          ) : (
            <div className="flex flex-col gap-3.5">
              {!viewer || viewer.state === "guest" ? (
                <div className="flex flex-col items-center gap-3 rounded-2xl border border-slate-300/80 bg-card p-4 text-center shadow-xs sm:p-5">
                  <span className="flex size-10 items-center justify-center rounded-2xl bg-navy/8 text-navy">
                    <Users aria-hidden="true" className="size-4 sm:size-5" />
                  </span>
                  <div className="max-w-md space-y-1">
                    <h3 className="font-sans text-sm font-bold text-navy sm:text-base">
                      {copy.panel.myPlayers.guestHeading}
                    </h3>
                    <p className="text-chip-name leading-relaxed text-muted-foreground sm:text-xs">
                      {copy.panel.myPlayers.guestBody}
                    </p>
                  </div>
                  <Button asChild size="sm">
                    <Link
                      href={localePath(
                        locale,
                        `/signin?next=${encodeURIComponent(`/fixtures?gw=${gameweekId}&match=${fixture.id}`)}`
                      )}
                    >
                      {copy.panel.myPlayers.guestAction}
                    </Link>
                  </Button>
                </div>
              ) : viewer.state === "unlinked" ? (
                <div className="flex flex-col items-center gap-3 rounded-2xl border border-slate-300/80 bg-card p-4 text-center shadow-xs sm:p-5">
                  <span className="flex size-10 items-center justify-center rounded-2xl bg-pitch-soft text-pitch-strong">
                    <UserCheck aria-hidden="true" className="size-4 sm:size-5" />
                  </span>
                  <div className="max-w-md space-y-1">
                    <h3 className="font-sans text-sm font-bold text-navy sm:text-base">
                      {copy.panel.myPlayers.unlinkedHeading}
                    </h3>
                    <p className="text-chip-name leading-relaxed text-muted-foreground sm:text-xs">
                      {copy.panel.myPlayers.unlinkedBody}
                    </p>
                  </div>
                  <LinkFplTeamDialog
                    locale={locale}
                    triggerLabel={copy.panel.myPlayers.unlinkedAction}
                    onLinked={onRequest}
                  />
                </div>
              ) : viewer.picks === null ? (
                <p className="rounded-2xl border border-slate-300/80 bg-card p-4 text-center text-xs text-muted-foreground shadow-xs sm:p-5 sm:text-sm">
                  {format(copy.panel.myPlayers.unavailableBody, {
                    gw: gameweekId,
                  })}
                </p>
              ) : ownedMatchPlayers.length === 0 ? (
                <div className="flex flex-col items-center gap-1 rounded-2xl border border-slate-300/80 bg-card p-4 text-center shadow-xs sm:p-5">
                  <h3 className="font-sans text-xs font-bold text-navy sm:text-sm">
                    {copy.panel.myPlayers.noneHeading}
                  </h3>
                  <p className="text-chip-name max-w-md leading-relaxed text-muted-foreground sm:text-xs">
                    {format(copy.panel.myPlayers.noneBody, {
                      gw: gameweekId,
                      home: homeFull,
                      away: awayFull,
                    })}
                  </p>
                </div>
              ) : (
                <section className={CARD_SHELL}>
                  <div className="bg-pitch-card flex items-center justify-between gap-2 px-3.5 py-2.5 text-white sm:px-4">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <h3 className="font-sans text-xs font-bold text-white sm:text-sm">
                        {format(copy.panel.myPlayers.headerTitle, {
                          count: ownedMatchPlayers.length,
                        })}
                      </h3>
                      {viewer.isProjected ? (
                        <span className="text-chart-axis rounded-full border border-white/25 bg-white/12 px-2 py-0.5 font-semibold text-white/90">
                          {copy.panel.myPlayers.projectedBadge}
                        </span>
                      ) : null}
                    </div>

                    {!notStarted ? (
                      <span className="text-chip-name shrink-0 rounded-lg bg-pitch px-2 py-0.5 font-sans font-extrabold tabular-nums text-navy sm:text-xs">
                        {format(copy.panel.myPlayers.totalPtsBadge, {
                          pts: ownedActivePointsSum,
                        })}
                      </span>
                    ) : null}
                  </div>

                  <ul className="divide-y divide-border">
                    {ownedMatchPlayers.map(({ pick, player, stats }) => {
                      const isHome = player.teamId === homeId;
                      const club = isHome ? fixture.home : fixture.away;
                      const clubShort = isHome ? homeCompact : awayCompact;
                      const posLabel = localizePosition(
                        player.positionShort,
                        copy.panel.positions
                      );
                      const isBench = pick.multiplier === 0;
                      const minutes = statValue(stats, "minutes");
                      const goals = statValue(stats, "goals_scored");
                      const assists = statValue(stats, "assists");
                      const saves = statValue(stats, "saves");
                      const defcon = statValue(stats, "defensive_contribution");
                      const defconTarget = defconThresholdForPosition(
                        player.positionShort
                      );
                      const hitDefcon =
                        defconTarget !== null && defcon >= defconTarget;
                      const bonus = bonusByPlayerId.get(player.id) ?? 0;
                      const rawPts =
                        statValue(stats, "total_points") +
                        (hasConfirmedBonus ? 0 : bonus);
                      const effectivePts = isBench
                        ? rawPts
                        : rawPts * pick.multiplier;

                      return (
                        <li
                          key={player.id}
                          className={cn(
                            "flex items-center justify-between gap-2.5 px-3 py-2.5 sm:px-4 sm:py-3",
                            isBench && "bg-muted/30 opacity-85"
                          )}
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <PlayerImage
                              code={player.code}
                              alt=""
                              size={40}
                              className="w-8 shrink-0 rounded-xl ring-1 ring-border sm:w-9"
                            />
                            <div className="min-w-0 space-y-1 text-start">
                              {/* Line 1: Crisp Player Name + Compact Role Badge */}
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-xs font-bold text-navy sm:text-sm">
                                  <span dir="auto">{player.webName}</span>
                                </span>

                                {pick.isCaptain ? (
                                  <Badge
                                    variant="gold"
                                    className="text-chart-axis px-1.5 py-0 font-extrabold"
                                  >
                                    {pick.multiplier === 3
                                      ? copy.panel.myPlayers.tripleCaptainBadge
                                      : copy.panel.myPlayers.captainBadge}
                                  </Badge>
                                ) : pick.isViceCaptain ? (
                                  <Badge
                                    variant="outline"
                                    className="text-chart-axis px-1.5 py-0 font-bold"
                                  >
                                    {copy.panel.myPlayers.viceBadge}
                                  </Badge>
                                ) : null}

                                {isBench ? (
                                  <Badge
                                    variant="neutral"
                                    className="text-chart-axis px-1.5 py-0 font-bold"
                                  >
                                    {copy.panel.myPlayers.benchBadge}
                                  </Badge>
                                ) : null}
                              </div>

                              {/* Line 2: Compact Subordinate Metadata */}
                              <div className="text-chart-axis flex flex-wrap items-center gap-1.5 text-muted-foreground sm:text-xs">
                                <span className="inline-flex items-center gap-1 font-semibold text-navy/80">
                                  <TeamBadge
                                    code={club.code}
                                    shortName={club.shortName}
                                    className="size-3.5"
                                  />
                                  {clubShort}
                                </span>
                                <span
                                  className={cn(
                                    "text-chart-axis rounded-sm px-1.5 py-px leading-tight font-bold",
                                    positionPillClass(player.positionShort)
                                  )}
                                >
                                  {posLabel}
                                </span>

                                {!notStarted ? (
                                  <>
                                    <span>
                                      {format(
                                        copy.panel.myPlayers.minutesMeta,
                                        { min: minutes }
                                      )}
                                    </span>
                                    {goals > 0 ? (
                                      <span className="rounded-sm bg-pitch-soft px-1.5 py-px font-bold text-pitch-strong">
                                        {format(
                                          copy.panel.myPlayers.goalsMeta,
                                          { count: goals }
                                        )}
                                      </span>
                                    ) : null}
                                    {assists > 0 ? (
                                      <span className="rounded-sm bg-pitch-soft px-1.5 py-px font-bold text-pitch-strong">
                                        {format(
                                          copy.panel.myPlayers.assistsMeta,
                                          { count: assists }
                                        )}
                                      </span>
                                    ) : null}
                                    {saves >= 3 ? (
                                      <span className="rounded-sm bg-pitch-soft px-1.5 py-px font-bold text-pitch-strong">
                                        {format(
                                          copy.panel.myPlayers.savesMeta,
                                          { count: saves }
                                        )}
                                      </span>
                                    ) : null}
                                    {hitDefcon ? (
                                      <span className="rounded-sm bg-pitch-soft px-1.5 py-px font-bold text-pitch-strong">
                                        {format(
                                          copy.panel.myPlayers.defconMeta,
                                          { count: defcon }
                                        )}
                                      </span>
                                    ) : null}
                                  </>
                                ) : null}
                              </div>
                            </div>
                          </div>

                          <div className="flex shrink-0 flex-col items-center gap-0.5">
                            {notStarted ? (
                              <span className="text-chart-axis rounded-lg border border-border bg-muted/60 px-2 py-1 font-semibold text-muted-foreground">
                                {copy.panel.myPlayers.upcomingBadge}
                              </span>
                            ) : (
                              <>
                                <span
                                  dir="ltr"
                                  className={cn(
                                    "inline-flex min-w-9 items-center justify-center rounded-xl px-2 py-1 font-heading text-sm font-extrabold tabular-nums sm:min-w-10 sm:text-base",
                                    isBench
                                      ? "border border-border bg-muted text-muted-foreground"
                                      : effectivePts >= 6
                                        ? "bg-pitch text-navy shadow-2xs"
                                        : "bg-navy text-white"
                                  )}
                                >
                                  {effectivePts}
                                </span>
                                {pick.multiplier > 1 ? (
                                  <span
                                    dir="ltr"
                                    className="text-chart-axis font-semibold tabular-nums text-muted-foreground"
                                  >
                                    {format(copy.panel.myPlayers.rawMultHint, {
                                      raw: rawPts,
                                      mult: pick.multiplier,
                                    })}
                                  </span>
                                ) : bonus > 0 ? (
                                  <span className="text-chart-axis inline-flex items-center gap-0.5 font-bold text-gold-strong">
                                    <span dir="ltr">+{bonus}</span>
                                    <span>{copy.panel.columns.bonus}</span>
                                  </span>
                                ) : null}
                              </>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}

              {/* Optional Expandable All Club Players Table */}
              {!notStarted && played.length > 0 ? (
                <div className="flex flex-col gap-3">
                  <button
                    type="button"
                    aria-expanded={showAllClubPlayers}
                    onClick={() => setShowAllClubPlayers((prev) => !prev)}
                    className="text-chip-name mx-auto inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-300/80 bg-card px-3.5 py-2 font-bold text-navy shadow-2xs transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none sm:text-xs"
                  >
                    <span>
                      {showAllClubPlayers
                        ? copy.panel.myPlayers.hideAllClubPlayers
                        : copy.panel.myPlayers.showAllClubPlayers}
                    </span>
                    <ChevronDown
                      aria-hidden="true"
                      className={cn(
                        "size-3.5 transition-transform duration-150",
                        showAllClubPlayers && "rotate-180"
                      )}
                    />
                  </button>

                  {showAllClubPlayers ? (
                    <div className="flex flex-col gap-3.5">
                      <div className="grid grid-cols-2 gap-1 rounded-xl border border-slate-300/80 bg-card p-1 lg:hidden">
                        <button
                          type="button"
                          aria-pressed={mobileTeam === "home"}
                          onClick={() => setMobileTeam("home")}
                          className={cn(
                            "text-chip-name flex min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 font-bold transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none sm:text-xs",
                            mobileTeam === "home"
                              ? "bg-navy text-white shadow-2xs"
                              : "text-muted-foreground hover:text-navy"
                          )}
                        >
                          <TeamBadge
                            code={fixture.home.code}
                            shortName={fixture.home.shortName}
                            className="size-4 sm:size-5"
                          />
                          <span className="truncate">{homeFull}</span>
                        </button>

                        <button
                          type="button"
                          aria-pressed={mobileTeam === "away"}
                          onClick={() => setMobileTeam("away")}
                          className={cn(
                            "text-chip-name flex min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 font-bold transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none sm:text-xs",
                            mobileTeam === "away"
                              ? "bg-navy text-white shadow-2xs"
                              : "text-muted-foreground hover:text-navy"
                          )}
                        >
                          <TeamBadge
                            code={fixture.away.code}
                            shortName={fixture.away.shortName}
                            className="size-4 sm:size-5"
                          />
                          <span className="truncate">{awayFull}</span>
                        </button>
                      </div>

                      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:items-start">
                        <div
                          className={cn(
                            mobileTeam !== "home" && "hidden lg:block"
                          )}
                        >
                          <TeamTable
                            team={fixture.home}
                            teamFullName={homeFull}
                            rows={homePlayed}
                            bonusByPlayerId={bonusByPlayerId}
                            hasConfirmedBonus={hasConfirmedBonus}
                            copy={copy}
                            notAvailable={dictionary.common.notAvailable}
                          />
                        </div>

                        <div
                          className={cn(
                            mobileTeam !== "away" && "hidden lg:block"
                          )}
                        >
                          <TeamTable
                            team={fixture.away}
                            teamFullName={awayFull}
                            rows={awayPlayed}
                            bonusByPlayerId={bonusByPlayerId}
                            hasConfirmedBonus={hasConfirmedBonus}
                            copy={copy}
                            notAvailable={dictionary.common.notAvailable}
                          />
                        </div>
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          )}
        </Tabs.Content>
      </Tabs.Root>
    </section>
  );
}

function PanelSkeleton() {
  return (
    <div className="rounded-2xl border border-slate-300/80 bg-card shadow-xs">
      <DoctorFplSectionLoader scene="match" compact />
    </div>
  );
}

const TAB_TRIGGER =
  "text-chip-name flex min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 font-bold text-muted-foreground transition-colors hover:text-navy focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none data-[state=active]:bg-navy data-[state=active]:text-white sm:min-h-10 sm:gap-2 sm:px-3 sm:text-xs";

function CollapseFooterBar({
  open,
  onToggle,
  label,
}: {
  open: boolean;
  onToggle: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={onToggle}
      className="text-chip-name flex min-h-9 w-full cursor-pointer items-center justify-center gap-1.5 border-t border-border/70 bg-muted/30 px-3 py-1.5 font-bold text-navy transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/50 focus-visible:outline-none sm:text-xs"
    >
      <span>{label}</span>
      <ChevronDown
        aria-hidden="true"
        className={cn(
          "size-3.5 text-muted-foreground transition-transform duration-200 motion-reduce:transition-none",
          open && "rotate-180"
        )}
      />
    </button>
  );
}

function CardClubSubheader({
  homeTeam,
  awayTeam,
  homeCompact,
  awayCompact,
  homeFull,
  awayFull,
}: {
  homeTeam: TeamRef;
  awayTeam: TeamRef;
  homeCompact: string;
  awayCompact: string;
  homeFull: string;
  awayFull: string;
}) {
  return (
    <div className="grid grid-cols-2 border-b border-border/70 bg-muted/25">
      <div className="flex min-w-0 items-center gap-1.5 border-e border-border/70 px-2.5 py-1.5 sm:px-4 sm:py-2">
        <TeamBadge
          code={homeTeam.code}
          shortName={homeTeam.shortName}
          className="size-4"
        />
        <span className="text-chip-name font-sans font-bold text-muted-foreground">
          <span className="sm:hidden">{homeCompact}</span>
          <span className="hidden sm:inline">{homeFull}</span>
        </span>
      </div>

      <div className="flex min-w-0 items-center gap-1.5 px-2.5 py-1.5 sm:px-4 sm:py-2">
        <TeamBadge
          code={awayTeam.code}
          shortName={awayTeam.shortName}
          className="size-4"
        />
        <span className="text-chip-name font-sans font-bold text-muted-foreground">
          <span className="sm:hidden">{awayCompact}</span>
          <span className="hidden sm:inline">{awayFull}</span>
        </span>
      </div>
    </div>
  );
}

function EventKindIcon({ kind }: { kind: EventSection["kind"] }) {
  switch (kind) {
    case "goal":
      return (
        <Goal
          aria-hidden="true"
          className="size-3.5 shrink-0 text-navy sm:size-4"
        />
      );
    case "assist":
      return (
        <Sparkles
          aria-hidden="true"
          className="size-3.5 shrink-0 text-sky-strong sm:size-4"
        />
      );
    case "saves":
      return (
        <Hand
          aria-hidden="true"
          className="size-3.5 shrink-0 text-sky-strong sm:size-4"
        />
      );
    case "cards":
      return (
        <Square
          aria-hidden="true"
          className="size-3 shrink-0 fill-gold text-gold-strong sm:size-3.5"
        />
      );
    default:
      return (
        <Goal
          aria-hidden="true"
          className="size-3.5 shrink-0 text-navy sm:size-4"
        />
      );
  }
}

function StandaloneEventCard({
  section,
  homeTeam,
  awayTeam,
  homeCompact,
  awayCompact,
  homeFull,
  awayFull,
  emptyDash,
}: {
  section: EventSection;
  homeTeam: TeamRef;
  awayTeam: TeamRef;
  homeCompact: string;
  awayCompact: string;
  homeFull: string;
  awayFull: string;
  emptyDash: string;
}) {
  return (
    <section className={CARD_SHELL}>
      <div className="flex items-center gap-2 border-b border-border bg-muted/50 px-3 py-2 sm:px-3.5 sm:py-2.5">
        <EventKindIcon kind={section.kind} />
        <h3 className="font-sans text-xs font-bold text-navy sm:text-sm">
          {section.title}
        </h3>
      </div>

      <CardClubSubheader
        homeTeam={homeTeam}
        awayTeam={awayTeam}
        homeCompact={homeCompact}
        awayCompact={awayCompact}
        homeFull={homeFull}
        awayFull={awayFull}
      />

      <div className="grid grid-cols-2">
        <EventSideColumn
          rows={section.home}
          emptyDash={emptyDash}
          className="border-e border-border/70"
        />
        <EventSideColumn rows={section.away} emptyDash={emptyDash} />
      </div>
    </section>
  );
}

function BpsTeamList({
  team,
  teamLabel,
  rows,
  className,
}: {
  team: TeamRef;
  teamLabel: string;
  rows: Array<{ player: PlayerRef; bps: number }>;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-1.5 p-2 sm:p-3.5", className)}>
      <div className="flex items-center gap-1.5 pb-0.5">
        <TeamBadge code={team.code} shortName={team.shortName} className="size-3.5" />
        <span className="text-chart-axis font-bold text-muted-foreground sm:text-xs">
          {teamLabel}
        </span>
      </div>
      <ul className="flex flex-col gap-1">
        {rows.map((item) => (
          <li
            key={item.player.id}
            className="flex min-w-0 items-center justify-between gap-1.5 rounded-lg bg-card px-2 py-1"
          >
            <div className="flex min-w-0 items-center gap-1.5">
              <PlayerImage
                code={item.player.code}
                alt=""
                size={40}
                className="w-5 shrink-0 rounded-full ring-1 ring-border/70 sm:w-6"
              />
              <span className="text-chip-name line-clamp-1 min-w-0 flex-1 text-start font-semibold text-navy sm:text-xs">
                <span dir="auto">{item.player.webName}</span>
              </span>
            </div>
            <span
              dir="ltr"
              className="text-chart-axis shrink-0 font-heading font-extrabold tabular-nums text-navy sm:text-xs"
            >
              {item.bps}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function EventSideColumn({
  rows,
  emptyDash,
  className,
}: {
  rows: EventRowItem[];
  emptyDash: string;
  className?: string;
}) {
  if (rows.length === 0) {
    return (
      <div
        className={cn(
          "flex items-center px-2.5 py-2 text-xs text-muted-foreground sm:px-4 sm:py-2.5",
          className
        )}
      >
        {emptyDash}
      </div>
    );
  }

  return (
    <ul className={cn("flex flex-col gap-1.5 p-2 sm:p-3.5", className)}>
      {rows.map((row) => (
        <li
          key={`${row.player.id}-${row.cardTone ?? "stat"}`}
          className="flex min-w-0 items-center justify-between gap-1.5"
        >
          <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
            <PlayerImage
              code={row.player.code}
              alt=""
              size={40}
              className="w-6 shrink-0 rounded-full ring-1 ring-border/70 sm:w-7"
            />
            <span className="text-chip-name line-clamp-2 min-w-0 text-start leading-tight font-semibold text-navy sm:text-xs">
              <span dir="auto">{row.player.webName}</span>
            </span>
          </div>

          {row.cardTone ? (
            <span className="inline-flex shrink-0 items-center gap-1">
              <span
                aria-hidden="true"
                className={cn(
                  "inline-block h-3.5 w-2.5 rounded-xs",
                  row.cardTone === "red" ? "card-pip-red" : "card-pip-yellow"
                )}
              />
              {row.value > 1 ? (
                <span
                  dir="ltr"
                  className="text-chart-axis font-heading font-extrabold tabular-nums text-navy sm:text-xs"
                >
                  ×{row.value}
                </span>
              ) : null}
            </span>
          ) : (
            <span
              dir="ltr"
              className="text-chart-axis inline-flex min-w-5 shrink-0 items-center justify-center rounded-md bg-muted px-1.5 py-0.5 font-heading font-extrabold tabular-nums text-navy sm:text-xs"
            >
              {row.value}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

function DefconSideColumn({
  rows,
  copy,
  emptyDash,
  className,
}: {
  rows: DefconRowItem[];
  copy: Dictionary["fixtures"];
  emptyDash: string;
  className?: string;
}) {
  if (rows.length === 0) {
    return (
      <div
        className={cn(
          "flex items-center px-2.5 py-2 text-xs text-muted-foreground sm:px-4 sm:py-2.5",
          className
        )}
      >
        {emptyDash}
      </div>
    );
  }

  return (
    <ul className={cn("flex flex-col gap-1.5 p-2 sm:p-3.5", className)}>
      {rows.map((row) => (
        <li
          key={row.player.id}
          className={cn(
            "flex min-w-0 flex-wrap items-center justify-between gap-1.5 rounded-lg px-2 py-1.5",
            row.earned ? "bg-pitch-soft/65" : "bg-muted/30"
          )}
        >
          <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
            <PlayerImage
              code={row.player.code}
              alt=""
              size={40}
              className="w-6 shrink-0 rounded-full ring-1 ring-border/70 sm:w-7"
            />
            <div className="min-w-0 text-start">
              <p className="text-chip-name line-clamp-1 font-bold text-navy sm:text-xs">
                <span dir="auto">{row.player.webName}</span>
              </p>
              {row.earned ? (
                <p className="text-chart-axis text-muted-foreground">
                  {format(copy.panel.defconCountLabel, { value: row.value })}
                </p>
              ) : null}
            </div>
          </div>

          {row.earned ? (
            <Badge
              variant="pitch"
              className="text-chart-axis shrink-0 gap-0.5 px-1.5 py-0.5 font-sans font-bold tabular-nums sm:text-xs"
            >
              <span dir="ltr">+2</span>
              <span>{copy.panel.pointsWord}</span>
            </Badge>
          ) : (
            <span
              dir="ltr"
              className={cn(
                "text-chart-axis shrink-0 rounded-md px-1.5 py-0.5 font-heading font-extrabold tabular-nums sm:text-xs",
                row.near
                  ? "bg-gold-soft text-gold-strong"
                  : "bg-muted text-muted-foreground"
              )}
            >
              {format(copy.panel.defconTargetMeta, {
                value: row.value,
                target: row.target,
              })}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

function SavesSideColumn({
  rows,
  copy,
  emptyDash,
  className,
}: {
  rows: SavesRowItem[];
  copy: Dictionary["fixtures"];
  emptyDash: string;
  className?: string;
}) {
  if (rows.length === 0) {
    return (
      <div
        className={cn(
          "flex items-center px-2.5 py-2 text-xs text-muted-foreground sm:px-4 sm:py-2.5",
          className
        )}
      >
        {emptyDash}
      </div>
    );
  }

  return (
    <ul className={cn("flex flex-col gap-1.5 p-2 sm:p-3.5", className)}>
      {rows.map((row) => {
        const earned = row.earnedPoints > 0;
        const near = !earned && row.saves === 2;

        return (
          <li
            key={row.player.id}
            className={cn(
              "flex min-w-0 flex-wrap items-center justify-between gap-1.5 rounded-lg px-2 py-1.5",
              earned ? "bg-pitch-soft/65" : "bg-muted/30"
            )}
          >
            <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
              <PlayerImage
                code={row.player.code}
                alt=""
                size={40}
                className="w-6 shrink-0 rounded-full ring-1 ring-border/70 sm:w-7"
              />
              <div className="min-w-0 text-start">
                <p className="text-chip-name line-clamp-1 font-bold text-navy sm:text-xs">
                  <span dir="auto">{row.player.webName}</span>
                </p>
                {earned ? (
                  <p className="text-chart-axis text-muted-foreground">
                    {format(copy.panel.savesCountLabel, { value: row.saves })}
                  </p>
                ) : null}
              </div>
            </div>

            {earned ? (
              <Badge
                variant="pitch"
                className="text-chart-axis shrink-0 gap-0.5 px-1.5 py-0.5 font-sans font-bold tabular-nums sm:text-xs"
              >
                <span dir="ltr">+{row.earnedPoints}</span>
                <span>{copy.panel.pointsWord}</span>
              </Badge>
            ) : (
              <span
                dir="ltr"
                className={cn(
                  "text-chart-axis shrink-0 rounded-md px-1.5 py-0.5 font-heading font-extrabold tabular-nums sm:text-xs",
                  near
                    ? "bg-gold-soft text-gold-strong"
                    : "bg-muted text-muted-foreground"
                )}
              >
                {format(copy.panel.savesTargetMeta, { value: row.saves })}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function TeamTable({
  team,
  teamFullName,
  rows,
  bonusByPlayerId,
  hasConfirmedBonus,
  copy,
  notAvailable,
}: {
  team: TeamRef;
  teamFullName: string;
  rows: PlayerEntry[];
  bonusByPlayerId: Map<number, BonusTier>;
  hasConfirmedBonus: boolean;
  copy: Dictionary["fixtures"];
  notAvailable: string;
}) {
  if (rows.length === 0) return null;

  const sorted = [...rows].sort(
    (a, b) =>
      statValue(b.stats, "total_points") - statValue(a.stats, "total_points") ||
      statValue(b.stats, "bps") - statValue(a.stats, "bps")
  );

  return (
    <div className={CARD_SHELL}>
      <div className="bg-pitch-card flex items-center gap-2 px-3 py-2 text-white sm:px-3.5 sm:py-2.5">
        <TeamBadge
          code={team.code}
          shortName={team.shortName}
          className="size-4 sm:size-5"
        />
        <h3 className="font-sans text-xs font-bold text-white sm:text-sm">
          {teamFullName}
        </h3>
      </div>

      <TableContainer className="rounded-none border-0">
        <Table className="text-chip-name sm:text-xs [&_td]:px-1.5 [&_th]:px-1.5 sm:[&_td]:px-2.5 sm:[&_th]:px-2.5">
          <TableHeader>
            <TableRow className="bg-muted/55 hover:bg-muted/55">
              <TableHead className="text-chart-axis font-bold text-navy sm:text-xs">
                {copy.panel.columns.player}
              </TableHead>
              <TableHead className="text-chart-axis text-end font-bold text-navy sm:text-xs">
                <span className="sm:hidden">
                  {copy.panel.columns.minutesShort}
                </span>
                <span className="hidden sm:inline">
                  {copy.panel.columns.minutes}
                </span>
              </TableHead>
              <TableHead className="text-chart-axis text-end font-bold text-navy sm:text-xs">
                {copy.panel.columns.bps}
              </TableHead>
              <TableHead className="text-chart-axis text-end font-bold text-navy sm:text-xs">
                <span className="sm:hidden">
                  {copy.panel.columns.defconShort}
                </span>
                <span className="hidden sm:inline">
                  {copy.panel.columns.defcon}
                </span>
              </TableHead>
              <TableHead className="text-chart-axis text-end font-bold text-navy sm:text-xs">
                {copy.panel.columns.bonus}
              </TableHead>
              <TableHead className="text-chart-axis text-end font-bold text-navy sm:text-xs">
                {copy.panel.columns.points}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sorted.map(({ player, stats }) => {
              const bonus = bonusByPlayerId.get(player.id) ?? 0;
              const pts = statValue(stats, "total_points");
              const bps = statValue(stats, "bps");
              const defcon = stats?.defensive_contribution;
              const defconTarget = defconThresholdForPosition(
                player.positionShort
              );
              const hitDefcon =
                typeof defcon === "number" &&
                defconTarget !== null &&
                defcon >= defconTarget;
              const posLabel = localizePosition(
                player.positionShort,
                copy.panel.positions
              );

              return (
                <TableRow key={player.id} className="h-9.5 hover:bg-muted/35 sm:h-10">
                  <TableCell className="max-w-36 sm:max-w-44">
                    <span className="flex min-w-0 items-center gap-1.5 sm:gap-2">
                      <PlayerImage
                        code={player.code}
                        alt=""
                        size={40}
                        className="w-6 shrink-0 rounded-full ring-1 ring-border/70 sm:w-7"
                      />
                      <span className="min-w-0 flex-1 truncate text-start font-semibold text-navy">
                        <span dir="auto">{player.webName}</span>
                      </span>
                      <span
                        className={cn(
                          "text-chart-axis shrink-0 rounded-sm px-1 py-0.5 leading-none font-bold",
                          positionPillClass(player.positionShort)
                        )}
                      >
                        {posLabel}
                      </span>
                    </span>
                  </TableCell>
                  <TableCell className="text-end text-muted-foreground">
                    <span dir="ltr">{statValue(stats, "minutes")}</span>
                  </TableCell>
                  <TableCell className="text-end font-medium text-navy">
                    <span dir="ltr">{bps}</span>
                  </TableCell>
                  <TableCell className="text-end">
                    {typeof defcon === "number" ? (
                      <span
                        dir="ltr"
                        className={cn(
                          "text-chart-axis inline-flex min-w-5 items-center justify-center rounded-md px-1 py-0.5 font-heading font-bold tabular-nums sm:text-xs",
                          hitDefcon
                            ? "bg-pitch-soft font-extrabold text-pitch-strong"
                            : "text-muted-foreground"
                        )}
                      >
                        {defcon}
                      </span>
                    ) : (
                      <span dir="ltr" className="text-muted-foreground">
                        {notAvailable}
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="text-end">
                    {bonus > 0 ? (
                      <Badge
                        variant={
                          bonus === 3
                            ? "gold"
                            : hasConfirmedBonus
                              ? "pitch"
                              : "outline"
                        }
                        className="text-chart-axis px-1.5 py-0 font-sans font-bold tabular-nums"
                      >
                        <span dir="ltr">+{bonus}</span>
                      </Badge>
                    ) : (
                      <span dir="ltr" className="text-muted-foreground">
                        {notAvailable}
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="text-end">
                    <span
                      dir="ltr"
                      className={cn(
                        "text-chip-name inline-flex min-w-6 items-center justify-center rounded-md px-1.5 py-0.5 font-heading font-extrabold tabular-nums sm:text-xs",
                        pts >= 6
                          ? "bg-pitch-soft text-pitch-strong"
                          : "text-navy"
                      )}
                    >
                      {pts}
                    </span>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </TableContainer>
    </div>
  );
}
