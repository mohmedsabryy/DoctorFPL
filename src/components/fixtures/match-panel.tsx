"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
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
import { LocalTime } from "@/components/local-time";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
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
import type { FixtureListItem, TeamRef } from "@/server/services/fixtures";
import type { PlayerRef } from "@/server/services/players";
import type { FixtureStatus } from "./fixture-row";
import type { LivePayload } from "./fixtures-board";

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

/**
 * 2-Tab Broadcast Match Center:
 * - Tab 1 (`summary`): Independent spaced floating cards for Bonus, Goals,
 *   Assists, DEFCON, Saves, and Cards so sections never bleed into each other.
 * - Tab 2 (`stats` — My Players): Personalized squad tracker showing the
 *   manager's own FPL picks in this fixture (starters, captain multiplier,
 *   bench) plus an optional expandable view of all players from both clubs.
 */
export function MatchPanel({
  fixture,
  gameweekId,
  status,
  live,
  state,
  onRequest,
  locale,
}: {
  fixture: FixtureListItem;
  gameweekId: number;
  status: FixtureStatus;
  live: LivePayload | null;
  state: "idle" | "ready" | "error";
  onRequest: () => Promise<void>;
  locale: Locale;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.fixtures;

  const notStarted = status.state === "scheduled";
  useEffect(() => {
    if (!notStarted) void onRequest();
  }, [notStarted, onRequest]);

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
      }))
    );
  }, [hasConfirmedBonus, played]);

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

  const topEventSections = [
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
      "assists",
      copy.panel.sections.assists,
      "assists",
      "assist"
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
  ].filter(hasEventRows);

  const bottomEventSections = [
    buildEventSection(
      played,
      homeId,
      awayId,
      "saves",
      copy.panel.tabs.saves,
      "saves",
      "saves"
    ),
    buildCardsSection(played, homeId, awayId, copy.panel.sections.cards),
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
  const visibleHomeDefcon = showAllDefcon
    ? allHomeDefcon
    : hasAnyKeyDefcon
      ? keyHomeDefcon
      : allHomeDefcon.slice(0, 2);
  const visibleAwayDefcon = showAllDefcon
    ? allAwayDefcon
    : hasAnyKeyDefcon
      ? keyAwayDefcon
      : allAwayDefcon.slice(0, 2);
  const totalDefconCount = allHomeDefcon.length + allAwayDefcon.length;
  const hiddenDefconCount =
    totalDefconCount - (visibleHomeDefcon.length + visibleAwayDefcon.length);
  const hasDefconSection = totalDefconCount > 0;

  const hasAnySummaryCard =
    bonusWinners.length > 0 ||
    topEventSections.length > 0 ||
    hasDefconSection ||
    bottomEventSections.length > 0;

  const kickoffParts = copy.panel.kickoff.split("{time}");
  const summaryFallback = notStarted ? (
    <div className="flex flex-col items-center gap-1 rounded-2xl border border-border bg-card py-5 text-center shadow-2xs">
      <p className="text-sm font-bold text-navy">{copy.panel.notStarted}</p>
      {fixture.kickoffTime ? (
        <p className="text-xs text-muted-foreground">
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
      <p className="py-4 text-center text-sm text-muted-foreground">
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

  return (
    <section className="border-t border-border bg-muted/45 px-3 pb-5 pt-3.5 sm:px-5 md:px-6">
      {status.state === "live" && live?.meta.stale ? (
        <DataFreshness
          meta={live.meta}
          locale={locale}
          className="mb-3 justify-center"
        />
      ) : null}

      <Tabs.Root defaultValue="summary" dir={dirFor(locale)} className="min-w-0">
        <Tabs.List className="grid grid-cols-2 gap-1.5 rounded-xl border border-border bg-card p-1 shadow-2xs">
          <Tabs.Trigger value="summary" className={TAB_TRIGGER}>
            <Goal aria-hidden="true" className="size-4 shrink-0" />
            <span className="truncate">{copy.details}</span>
          </Tabs.Trigger>
          <Tabs.Trigger value="stats" className={TAB_TRIGGER}>
            <UserCheck aria-hidden="true" className="size-4 shrink-0" />
            <span className="truncate">{copy.panel.tabs.stats}</span>
            {ownedMatchPlayers.length > 0 ? (
              <span
                dir="ltr"
                className="inline-flex min-w-5 items-center justify-center rounded-full bg-pitch px-1.5 py-0.5 font-heading text-xs leading-none font-extrabold tabular-nums text-navy"
              >
                {ownedMatchPlayers.length}
              </span>
            ) : null}
          </Tabs.Trigger>
        </Tabs.List>

        {/* TAB 1: Spaced Independent Cards (Zero Bleeding Between Sections) */}
        <Tabs.Content value="summary" className="pt-4 outline-none">
          {summaryFallback ??
            (!hasAnySummaryCard ? (
              <p className="rounded-2xl border border-border bg-card py-5 text-center text-sm text-muted-foreground shadow-2xs">
                {copy.panel.noEvents}
              </p>
            ) : (
              <div className="flex flex-col gap-3.5">
                {/* Independent Card 1: Bonus Points */}
                {bonusWinners.length > 0 ? (
                  <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-2xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gold-strong/15 bg-gold-soft/45 px-3.5 py-2.5">
                      <div className="flex items-center gap-1.5">
                        <Award
                          aria-hidden="true"
                          className="size-4 shrink-0 text-gold-strong"
                        />
                        <h3 className="font-sans text-sm font-bold text-navy">
                          {copy.panel.bonusPodium}
                        </h3>
                        <Badge
                          variant={hasConfirmedBonus ? "pitch" : "gold"}
                          className="px-2 py-0 text-xs font-bold"
                        >
                          {hasConfirmedBonus
                            ? copy.panel.bonusConfirmedBadge
                            : copy.panel.bonusProvisionalBadge}
                        </Badge>
                      </div>

                      {homeTopBps.length > 0 || awayTopBps.length > 0 ? (
                        <button
                          type="button"
                          aria-expanded={showBpsTable}
                          onClick={() => setShowBpsTable((prev) => !prev)}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-card/80 px-2.5 py-1 text-xs font-bold text-navy transition-colors hover:bg-card focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
                        >
                          <span>
                            {showBpsTable
                              ? copy.panel.hideBpsStandings
                              : copy.panel.showBpsStandings}
                          </span>
                          <ChevronDown
                            aria-hidden="true"
                            className={cn(
                              "size-3.5 transition-transform duration-150",
                              showBpsTable && "rotate-180"
                            )}
                          />
                        </button>
                      ) : null}
                    </div>

                    <div className="grid grid-cols-1 gap-2 p-3 sm:grid-cols-3">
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
                            className="flex items-center justify-between gap-2 rounded-xl border border-border/80 bg-muted/25 px-3 py-2"
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <PlayerImage
                                code={winner.player.code}
                                alt=""
                                size={40}
                                className="w-8 shrink-0 rounded-lg"
                              />
                              <div className="min-w-0 text-start">
                                <p className="truncate text-sm font-bold text-navy">
                                  <span dir="auto">{winner.player.webName}</span>
                                </p>
                                <p className="truncate text-xs text-muted-foreground">
                                  {format(copy.panel.winnerBpsMeta, {
                                    club: clubShort,
                                    bps: winner.bps,
                                  })}
                                </p>
                              </div>
                            </div>
                            <Badge
                              variant={badgeVariant}
                              className="shrink-0 gap-1 font-sans text-xs font-bold tabular-nums"
                            >
                              <span dir="ltr">+{winner.bonus}</span>
                              <span>{copy.panel.pointsWord}</span>
                            </Badge>
                          </div>
                        );
                      })}
                    </div>

                    {showBpsTable ? (
                      <div className="border-t border-border bg-muted/20">
                        <div className="grid grid-cols-2">
                          <BpsTeamList
                            team={fixture.home}
                            teamLabel={homeCompact}
                            rows={homeTopBps}
                            className="border-e border-border"
                          />
                          <BpsTeamList
                            team={fixture.away}
                            teamLabel={awayCompact}
                            rows={awayTopBps}
                          />
                        </div>
                      </div>
                    ) : null}
                  </section>
                ) : null}

                {/* Independent Cards for Goals, Assists, Penalties */}
                {topEventSections.map((section) => (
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

                {/* Independent Card: DEFCON */}
                {hasDefconSection ? (
                  <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-2xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-pitch-strong/15 bg-pitch-soft/55 px-3.5 py-2.5">
                      <div className="flex items-center gap-1.5">
                        <Shield
                          aria-hidden="true"
                          className="size-4 shrink-0 text-pitch-strong"
                        />
                        <h3 className="font-sans text-sm font-bold text-navy">
                          {copy.panel.defconSectionTitle}
                        </h3>
                      </div>
                      <span className="text-xs font-medium text-muted-foreground">
                        {copy.panel.defconRuleHint}
                      </span>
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
                        rows={visibleHomeDefcon}
                        copy={copy}
                        emptyDash={dictionary.common.notAvailable}
                        className="border-e border-border/70"
                      />
                      <DefconSideColumn
                        rows={visibleAwayDefcon}
                        copy={copy}
                        emptyDash={dictionary.common.notAvailable}
                      />
                    </div>

                    {hiddenDefconCount > 0 || showAllDefcon ? (
                      <div className="border-t border-border/70 bg-muted/20 px-3 py-1.5 text-center">
                        <button
                          type="button"
                          aria-expanded={showAllDefcon}
                          onClick={() => setShowAllDefcon((prev) => !prev)}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold text-sky-strong transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
                        >
                          <span>
                            {showAllDefcon
                              ? copy.panel.hideAllDefcon
                              : format(copy.panel.showAllDefcon, {
                                  count: totalDefconCount,
                                })}
                          </span>
                          <ChevronDown
                            aria-hidden="true"
                            className={cn(
                              "size-3.5 transition-transform duration-150",
                              showAllDefcon && "rotate-180"
                            )}
                          />
                        </button>
                      </div>
                    ) : null}
                  </section>
                ) : null}

                {/* Independent Cards for GK Saves & Yellow/Red Cards */}
                {bottomEventSections.map((section) => (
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

        {/* TAB 2: My Players (`نقاط لاعبيك`) + Optional All-Players Disclosure */}
        <Tabs.Content value="stats" className="pt-4 outline-none">
          {!live && state === "idle" ? (
            <PanelSkeleton />
          ) : (
            <div className="flex flex-col gap-3.5">
              {!viewer || viewer.state === "guest" ? (
                <div className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-card p-5 text-center shadow-2xs">
                  <span className="flex size-11 items-center justify-center rounded-2xl bg-navy/8 text-navy">
                    <Users aria-hidden="true" className="size-5" />
                  </span>
                  <div className="max-w-md space-y-1">
                    <h3 className="font-sans text-base font-bold text-navy">
                      {copy.panel.myPlayers.guestHeading}
                    </h3>
                    <p className="text-xs leading-relaxed text-muted-foreground sm:text-sm">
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
                <div className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-card p-5 text-center shadow-2xs">
                  <span className="flex size-11 items-center justify-center rounded-2xl bg-pitch-soft text-pitch-strong">
                    <UserCheck aria-hidden="true" className="size-5" />
                  </span>
                  <div className="max-w-md space-y-1">
                    <h3 className="font-sans text-base font-bold text-navy">
                      {copy.panel.myPlayers.unlinkedHeading}
                    </h3>
                    <p className="text-xs leading-relaxed text-muted-foreground sm:text-sm">
                      {copy.panel.myPlayers.unlinkedBody}
                    </p>
                  </div>
                  <Button asChild size="sm">
                    <Link href={localePath(locale, "/profile")}>
                      {copy.panel.myPlayers.unlinkedAction}
                    </Link>
                  </Button>
                </div>
              ) : viewer.picks === null ? (
                <p className="rounded-2xl border border-border bg-card p-5 text-center text-sm text-muted-foreground shadow-2xs">
                  {format(copy.panel.myPlayers.unavailableBody, {
                    gw: gameweekId,
                  })}
                </p>
              ) : ownedMatchPlayers.length === 0 ? (
                <div className="flex flex-col items-center gap-1.5 rounded-2xl border border-border bg-card p-5 text-center shadow-2xs">
                  <h3 className="font-sans text-sm font-bold text-navy sm:text-base">
                    {copy.panel.myPlayers.noneHeading}
                  </h3>
                  <p className="max-w-md text-xs leading-relaxed text-muted-foreground sm:text-sm">
                    {format(copy.panel.myPlayers.noneBody, {
                      gw: gameweekId,
                      home: homeFull,
                      away: awayFull,
                    })}
                  </p>
                </div>
              ) : (
                <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-2xs">
                  <div className="bg-pitch-card flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-white">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-sans text-sm font-bold text-white">
                        {format(copy.panel.myPlayers.headerTitle, {
                          count: ownedMatchPlayers.length,
                        })}
                      </h3>
                      {viewer.isProjected ? (
                        <span className="rounded-full border border-white/25 bg-white/12 px-2 py-0.5 text-xs font-semibold text-white/90">
                          {copy.panel.myPlayers.projectedBadge}
                        </span>
                      ) : null}
                    </div>

                    {!notStarted ? (
                      <span className="rounded-xl bg-pitch px-2.5 py-1 font-sans text-xs font-extrabold tabular-nums text-navy">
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
                      const bps = statValue(stats, "bps");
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
                            "flex items-center justify-between gap-3 px-3.5 py-3 sm:px-4",
                            isBench && "bg-muted/30 opacity-85"
                          )}
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <PlayerImage
                              code={player.code}
                              alt=""
                              size={40}
                              className="w-9 shrink-0 rounded-xl ring-1 ring-border"
                            />
                            <div className="min-w-0 space-y-1 text-start">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="truncate text-sm font-bold text-navy">
                                  <span dir="auto">{player.webName}</span>
                                </span>

                                {pick.isCaptain ? (
                                  <Badge
                                    variant="gold"
                                    className="px-1.5 py-0 text-xs font-extrabold"
                                  >
                                    {pick.multiplier === 3
                                      ? copy.panel.myPlayers.tripleCaptainBadge
                                      : copy.panel.myPlayers.captainBadge}
                                  </Badge>
                                ) : pick.isViceCaptain ? (
                                  <Badge
                                    variant="outline"
                                    className="px-1.5 py-0 text-xs font-bold"
                                  >
                                    {copy.panel.myPlayers.viceBadge}
                                  </Badge>
                                ) : null}

                                {isBench ? (
                                  <Badge
                                    variant="neutral"
                                    className="px-1.5 py-0 text-xs font-bold"
                                  >
                                    {copy.panel.myPlayers.benchBadge}
                                  </Badge>
                                ) : null}
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                                <span className="inline-flex items-center gap-1 font-semibold text-navy/80">
                                  <TeamBadge
                                    code={club.code}
                                    shortName={club.shortName}
                                    className="size-3.5"
                                  />
                                  {clubShort}
                                </span>
                                <span>·</span>
                                <span
                                  className={cn(
                                    "rounded-md px-1.5 py-0.5 text-xs leading-none font-bold",
                                    positionPillClass(player.positionShort)
                                  )}
                                >
                                  {posLabel}
                                </span>

                                {!notStarted ? (
                                  <>
                                    <span>·</span>
                                    <span>
                                      {format(
                                        copy.panel.myPlayers.minutesMeta,
                                        { min: minutes }
                                      )}
                                    </span>
                                    {goals > 0 ? (
                                      <span className="rounded-md bg-pitch-soft px-1.5 py-0.5 font-bold text-pitch-strong">
                                        {format(
                                          copy.panel.myPlayers.goalsMeta,
                                          { count: goals }
                                        )}
                                      </span>
                                    ) : null}
                                    {assists > 0 ? (
                                      <span className="rounded-md bg-pitch-soft px-1.5 py-0.5 font-bold text-pitch-strong">
                                        {format(
                                          copy.panel.myPlayers.assistsMeta,
                                          { count: assists }
                                        )}
                                      </span>
                                    ) : null}
                                    {saves > 0 ? (
                                      <span className="rounded-md bg-muted px-1.5 py-0.5 font-semibold text-navy">
                                        {format(
                                          copy.panel.myPlayers.savesMeta,
                                          { count: saves }
                                        )}
                                      </span>
                                    ) : null}
                                    {defcon > 0 ? (
                                      <span
                                        className={cn(
                                          "rounded-md px-1.5 py-0.5 font-semibold",
                                          hitDefcon
                                            ? "bg-pitch-soft font-bold text-pitch-strong"
                                            : "bg-muted text-navy"
                                        )}
                                      >
                                        {format(
                                          copy.panel.myPlayers.defconMeta,
                                          { count: defcon }
                                        )}
                                      </span>
                                    ) : null}
                                    {bps > 0 ? (
                                      <span>
                                        {format(copy.panel.myPlayers.bpsMeta, {
                                          count: bps,
                                        })}
                                      </span>
                                    ) : null}
                                  </>
                                ) : null}
                              </div>
                            </div>
                          </div>

                          <div className="flex shrink-0 flex-col items-end gap-0.5">
                            {notStarted ? (
                              <span className="rounded-lg border border-border bg-muted/60 px-2.5 py-1 text-xs font-semibold text-muted-foreground">
                                {copy.panel.myPlayers.upcomingBadge}
                              </span>
                            ) : (
                              <>
                                <span
                                  dir="ltr"
                                  className={cn(
                                    "inline-flex min-w-10 items-center justify-center rounded-xl px-2.5 py-1 font-heading text-base font-extrabold tabular-nums",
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
                                    className="text-xs font-semibold tabular-nums text-muted-foreground"
                                  >
                                    {format(copy.panel.myPlayers.rawMultHint, {
                                      raw: rawPts,
                                      mult: pick.multiplier,
                                    })}
                                  </span>
                                ) : bonus > 0 ? (
                                  <span className="inline-flex items-center gap-0.5 text-xs font-bold text-gold-strong">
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
                    className="mx-auto inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 py-2 text-xs font-bold text-navy shadow-2xs transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
                  >
                    <span>
                      {showAllClubPlayers
                        ? copy.panel.myPlayers.hideAllClubPlayers
                        : copy.panel.myPlayers.showAllClubPlayers}
                    </span>
                    <ChevronDown
                      aria-hidden="true"
                      className={cn(
                        "size-4 transition-transform duration-150",
                        showAllClubPlayers && "rotate-180"
                      )}
                    />
                  </button>

                  {showAllClubPlayers ? (
                    <div className="flex flex-col gap-3.5">
                      <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-border bg-card p-1 lg:hidden">
                        <button
                          type="button"
                          aria-pressed={mobileTeam === "home"}
                          onClick={() => setMobileTeam("home")}
                          className={cn(
                            "flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none sm:text-sm",
                            mobileTeam === "home"
                              ? "bg-navy text-white shadow-2xs"
                              : "text-muted-foreground hover:text-navy"
                          )}
                        >
                          <TeamBadge
                            code={fixture.home.code}
                            shortName={fixture.home.shortName}
                            className="size-5"
                          />
                          <span className="truncate">{homeFull}</span>
                        </button>

                        <button
                          type="button"
                          aria-pressed={mobileTeam === "away"}
                          onClick={() => setMobileTeam("away")}
                          className={cn(
                            "flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none sm:text-sm",
                            mobileTeam === "away"
                              ? "bg-navy text-white shadow-2xs"
                              : "text-muted-foreground hover:text-navy"
                          )}
                        >
                          <TeamBadge
                            code={fixture.away.code}
                            shortName={fixture.away.shortName}
                            className="size-5"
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
    <div className="flex flex-col gap-3" aria-hidden="true">
      <div className="rounded-2xl border border-border bg-card p-4 shadow-2xs">
        <Skeleton className="mx-auto h-4 w-28" />
        <div className="mt-3 grid grid-cols-2 gap-4">
          <div className="flex flex-col gap-2">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
          </div>
          <div className="flex flex-col gap-2">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
          </div>
        </div>
      </div>
    </div>
  );
}

const TAB_TRIGGER =
  "flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-lg px-3 py-1.5 text-xs font-bold text-muted-foreground transition-colors hover:text-navy focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none data-[state=active]:bg-navy data-[state=active]:text-white sm:text-sm";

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
      <div className="flex min-w-0 items-center gap-1.5 border-e border-border/70 px-3 py-2 sm:px-4">
        <TeamBadge
          code={homeTeam.code}
          shortName={homeTeam.shortName}
          className="size-4"
        />
        <span className="truncate font-sans text-xs font-bold text-muted-foreground">
          <span className="sm:hidden">{homeCompact}</span>
          <span className="hidden sm:inline">{homeFull}</span>
        </span>
      </div>

      <div className="flex min-w-0 items-center gap-1.5 px-3 py-2 sm:px-4">
        <TeamBadge
          code={awayTeam.code}
          shortName={awayTeam.shortName}
          className="size-4"
        />
        <span className="truncate font-sans text-xs font-bold text-muted-foreground">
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
      return <Goal aria-hidden="true" className="size-4 shrink-0 text-navy" />;
    case "assist":
      return (
        <Sparkles
          aria-hidden="true"
          className="size-4 shrink-0 text-sky-strong"
        />
      );
    case "saves":
      return (
        <Hand aria-hidden="true" className="size-4 shrink-0 text-sky-strong" />
      );
    case "cards":
      return (
        <Square
          aria-hidden="true"
          className="size-3.5 shrink-0 fill-gold text-gold-strong"
        />
      );
    default:
      return <Goal aria-hidden="true" className="size-4 shrink-0 text-navy" />;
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
    <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-2xs">
      <div className="flex items-center gap-2 border-b border-border bg-muted/45 px-3.5 py-2.5">
        <EventKindIcon kind={section.kind} />
        <h3 className="font-sans text-sm font-bold text-navy">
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
    <div className={cn("flex flex-col gap-1.5 p-2.5 sm:p-3.5", className)}>
      <div className="flex items-center gap-1.5 pb-1">
        <TeamBadge code={team.code} shortName={team.shortName} className="size-4" />
        <span className="truncate text-xs font-bold text-muted-foreground">
          {teamLabel}
        </span>
      </div>
      <ul className="flex flex-col gap-1">
        {rows.map((item) => (
          <li
            key={item.player.id}
            className="flex min-w-0 items-center justify-between gap-2 rounded-lg bg-card px-2 py-1"
          >
            <span className="min-w-0 flex-1 truncate text-start text-xs font-semibold text-navy sm:text-sm">
              <span dir="auto">{item.player.webName}</span>
            </span>
            <span
              dir="ltr"
              className="shrink-0 font-heading text-xs font-extrabold tabular-nums text-navy"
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
          "flex items-center px-3 py-2.5 text-xs text-muted-foreground sm:px-4",
          className
        )}
      >
        {emptyDash}
      </div>
    );
  }

  return (
    <ul className={cn("flex flex-col gap-1.5 p-2.5 sm:p-3.5", className)}>
      {rows.map((row) => (
        <li
          key={`${row.player.id}-${row.cardTone ?? "stat"}`}
          className="flex min-w-0 items-center justify-between gap-1.5"
        >
          <div className="flex min-w-0 items-center gap-2">
            <PlayerImage
              code={row.player.code}
              alt=""
              size={40}
              className="hidden w-6 shrink-0 rounded-md sm:block"
            />
            <span className="min-w-0 truncate text-start text-xs font-semibold text-navy sm:text-sm">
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
                  className="font-heading text-xs font-extrabold tabular-nums text-navy"
                >
                  ×{row.value}
                </span>
              ) : null}
            </span>
          ) : (
            <span
              dir="ltr"
              className="inline-flex min-w-5 shrink-0 items-center justify-center rounded-md bg-muted px-1.5 py-0.5 font-heading text-xs font-extrabold tabular-nums text-navy"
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
          "flex items-center px-3 py-2.5 text-xs text-muted-foreground sm:px-4",
          className
        )}
      >
        {emptyDash}
      </div>
    );
  }

  return (
    <ul className={cn("flex flex-col gap-1.5 p-2.5 sm:p-3.5", className)}>
      {rows.map((row) => (
        <li
          key={row.player.id}
          className={cn(
            "flex min-w-0 flex-wrap items-center justify-between gap-1.5 rounded-lg px-2 py-1.5",
            row.earned ? "bg-pitch-soft/65" : "bg-muted/30"
          )}
        >
          <div className="flex min-w-0 items-center gap-2">
            <PlayerImage
              code={row.player.code}
              alt=""
              size={40}
              className="hidden w-6 shrink-0 rounded-md sm:block"
            />
            <div className="min-w-0 text-start">
              <p className="truncate text-xs font-bold text-navy sm:text-sm">
                <span dir="auto">{row.player.webName}</span>
              </p>
              {row.earned ? (
                <p className="text-xs text-muted-foreground">
                  {format(copy.panel.defconCountLabel, { value: row.value })}
                </p>
              ) : null}
            </div>
          </div>

          {row.earned ? (
            <Badge
              variant="pitch"
              className="shrink-0 gap-1 px-2 py-0.5 font-sans text-xs font-bold tabular-nums"
            >
              <span dir="ltr">+2</span>
              <span>{copy.panel.pointsWord}</span>
            </Badge>
          ) : (
            <span
              dir="ltr"
              className={cn(
                "shrink-0 rounded-md px-1.5 py-0.5 font-heading text-xs font-extrabold tabular-nums",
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
    <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-2xs">
      <div className="bg-pitch-card flex items-center gap-2.5 px-3.5 py-2.5 text-white">
        <TeamBadge code={team.code} shortName={team.shortName} className="size-5" />
        <h3 className="font-sans text-sm font-bold text-white">
          {teamFullName}
        </h3>
      </div>

      <TableContainer className="rounded-none border-0">
        <Table className="text-xs sm:text-sm [&_td]:px-1.5 [&_th]:px-1.5 sm:[&_td]:px-2.5 sm:[&_th]:px-2.5">
          <TableHeader>
            <TableRow className="bg-muted/55 hover:bg-muted/55">
              <TableHead className="font-bold text-navy">
                {copy.panel.columns.player}
              </TableHead>
              <TableHead className="text-end font-bold text-navy">
                <span className="sm:hidden">
                  {copy.panel.columns.minutesShort}
                </span>
                <span className="hidden sm:inline">
                  {copy.panel.columns.minutes}
                </span>
              </TableHead>
              <TableHead className="text-end font-bold text-navy">
                {copy.panel.columns.bps}
              </TableHead>
              <TableHead className="text-end font-bold text-navy">
                <span className="sm:hidden">
                  {copy.panel.columns.defconShort}
                </span>
                <span className="hidden sm:inline">
                  {copy.panel.columns.defcon}
                </span>
              </TableHead>
              <TableHead className="text-end font-bold text-navy">
                {copy.panel.columns.bonus}
              </TableHead>
              <TableHead className="text-end font-bold text-navy">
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
                <TableRow key={player.id} className="h-10 hover:bg-muted/35">
                  <TableCell className="max-w-36 sm:max-w-44">
                    <span className="flex min-w-0 items-center gap-2">
                      <PlayerImage
                        code={player.code}
                        alt=""
                        size={40}
                        className="w-6 shrink-0 rounded-md ring-1 ring-border sm:w-7"
                      />
                      <span className="min-w-0 flex-1 truncate text-start font-semibold text-navy">
                        <span dir="auto">{player.webName}</span>
                      </span>
                      <span
                        className={cn(
                          "shrink-0 rounded-md px-1.5 py-0.5 text-xs leading-none font-bold",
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
                          "inline-flex min-w-6 items-center justify-center rounded-md px-1.5 py-0.5 font-heading text-xs font-bold tabular-nums",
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
                        className="px-1.5 py-0 font-sans text-xs font-bold tabular-nums"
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
                        "inline-flex min-w-6 items-center justify-center rounded-md px-1.5 py-0.5 font-heading text-xs font-extrabold tabular-nums sm:min-w-7 sm:text-sm",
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
