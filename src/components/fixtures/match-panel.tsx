"use client";

import { useEffect, useMemo, useState } from "react";
import { Award, ChartColumn, Goal, Hand, Shield, Star } from "lucide-react";
import { Tabs } from "radix-ui";
import { DataFreshness } from "@/components/data-freshness";
import { LocalTime } from "@/components/local-time";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import { Badge } from "@/components/ui/badge";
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
import { cn } from "@/lib/utils";
import { dirFor, type Locale } from "@/i18n/config";
import { format, getDictionary, type Dictionary } from "@/i18n/dictionaries";
import type { FplLiveStats } from "@/lib/fpl-types";
import type { FixtureListItem, TeamRef } from "@/server/services/fixtures";
import type { PlayerRef } from "@/server/services/players";
import type { LivePayload } from "./fixtures-board";

type PlayerEntry = { player: PlayerRef; stats: FplLiveStats | null };

type NumericStatKey =
  | "minutes"
  | "total_points"
  | "bps"
  | "bonus"
  | "goals_scored"
  | "assists"
  | "yellow_cards"
  | "red_cards"
  | "saves"
  | "defensive_contribution";

type SectionRow = { player: PlayerRef; value: number };

type TeamSection = {
  key: string;
  title: string;
  home: SectionRow[];
  away: SectionRow[];
};

function statValue(stats: FplLiveStats | null, key: NumericStatKey): number {
  const raw = stats?.[key];
  return typeof raw === "number" && Number.isFinite(raw) ? raw : 0;
}

function teamRowsFor(
  entries: PlayerEntry[],
  teamId: number,
  key: NumericStatKey
): SectionRow[] {
  return entries
    .filter((entry) => entry.player.teamId === teamId)
    .map((entry) => ({
      player: entry.player,
      value: statValue(entry.stats, key),
    }))
    .filter((row) => row.value > 0)
    .sort((a, b) => b.value - a.value);
}

function buildTeamSection(
  entries: PlayerEntry[],
  homeId: number,
  awayId: number,
  key: string,
  title: string,
  statKey: NumericStatKey
): TeamSection {
  return {
    key,
    title,
    home: teamRowsFor(entries, homeId, statKey),
    away: teamRowsFor(entries, awayId, statKey),
  };
}

function buildTopSection(
  entries: PlayerEntry[],
  homeId: number,
  awayId: number,
  key: string,
  title: string,
  statKey: NumericStatKey,
  limit: number
): TeamSection {
  const ranked = entries
    .map((entry) => ({
      player: entry.player,
      value: statValue(entry.stats, statKey),
    }))
    .filter((row) => row.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, limit);
  return {
    key,
    title,
    home: ranked.filter((row) => row.player.teamId === homeId),
    away: ranked.filter((row) => row.player.teamId === awayId),
  };
}

function hasRows(section: TeamSection): boolean {
  return section.home.length > 0 || section.away.length > 0;
}

export function MatchPanel({
  fixture,
  live,
  state,
  onRequest,
  locale,
}: {
  fixture: FixtureListItem;
  live: LivePayload | null;
  state: "idle" | "ready" | "error";
  onRequest: () => Promise<void>;
  locale: Locale;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.fixtures;

  const notStarted = !fixture.finished && !(fixture.started ?? false);
  useEffect(() => {
    if (!notStarted) void onRequest();
  }, [notStarted, onRequest]);

  const liveGame = live?.data.live ?? null;
  const players = live?.data.players ?? [];
  const statsById = useMemo(
    () =>
      new Map(
        (liveGame?.elements ?? []).map((element) => [element.id, element.stats])
      ),
    [liveGame]
  );

  const [teamFilter, setTeamFilter] = useState<"all" | "home" | "away">("all");

  const fixtureTeamIds = new Set([fixture.home.id, fixture.away.id]);
  const entries: PlayerEntry[] = players
    .filter((player) => fixtureTeamIds.has(player.teamId))
    .map((player) => ({
      player,
      stats: statsById.get(player.id) ?? null,
    }));
  const played = entries.filter(
    (entry) => statValue(entry.stats, "minutes") > 0
  );

  const homeId = fixture.home.id;
  const awayId = fixture.away.id;
  const matchDetailsSections = [
    buildTeamSection(
      played,
      homeId,
      awayId,
      "goals",
      copy.panel.sections.goals,
      "goals_scored"
    ),
    buildTeamSection(
      played,
      homeId,
      awayId,
      "assists",
      copy.panel.sections.assists,
      "assists"
    ),
    buildTeamSection(
      played,
      homeId,
      awayId,
      "yellowCards",
      copy.panel.sections.yellowCards,
      "yellow_cards"
    ),
    buildTeamSection(
      played,
      homeId,
      awayId,
      "redCards",
      copy.panel.sections.redCards,
      "red_cards"
    ),
  ].filter(hasRows);

  const defconSection = buildTeamSection(
    played,
    homeId,
    awayId,
    "defcon",
    copy.panel.tabs.defcon,
    "defensive_contribution"
  );
  const bonusSection = buildTeamSection(
    played,
    homeId,
    awayId,
    "bonus",
    copy.panel.tabs.bonus,
    "bonus"
  );
  const savesSection = buildTeamSection(
    played,
    homeId,
    awayId,
    "saves",
    copy.panel.tabs.saves,
    "saves"
  );
  const bpsSection = buildTopSection(
    played,
    homeId,
    awayId,
    "bps",
    copy.panel.sections.bps,
    "bps",
    5
  );
  const bonusSections = [bonusSection, bpsSection].filter(hasRows);

  const bonusWinners = played
    .map((entry) => ({
      player: entry.player,
      bonus: statValue(entry.stats, "bonus"),
      bps: statValue(entry.stats, "bps"),
    }))
    .filter((item) => item.bonus > 0)
    .sort((a, b) => b.bonus - a.bonus || b.bps - a.bps);

  const kickoffParts = copy.panel.kickoff.split("{time}");
  const fallbackMessage = !liveGame ? (
    notStarted ? (
      <div className="flex flex-col items-center gap-1 rounded-xl border border-border bg-card py-5 text-center">
        <p className="text-sm font-bold text-navy">{copy.panel.notStarted}</p>
        {fixture.kickoffTime ? (
          <p className="text-xs text-muted-foreground">
            {kickoffParts[0]}
            <LocalTime
              iso={fixture.kickoffTime}
              locale={locale}
              variant="datetime"
              className="font-semibold text-navy"
            />
            {kickoffParts[1] ?? ""}
          </p>
        ) : null}
      </div>
    ) : state === "error" ? (
      <p className="py-4 text-center text-sm text-muted-foreground">
        {copy.panel.unavailable}
      </p>
    ) : (
      <PanelSkeleton />
    )
  ) : null;

  const filterOptions = [
    { key: "all" as const, label: dictionary.common.all },
    { key: "home" as const, label: fixture.home.shortName },
    { key: "away" as const, label: fixture.away.shortName },
  ];
  const showHome = teamFilter === "all" || teamFilter === "home";
  const showAway = teamFilter === "all" || teamFilter === "away";

  const facetContent = (section: TeamSection) =>
    fallbackMessage ??
    (hasRows(section) ? (
      <TeamSectionCard
        section={section}
        homeTeam={fixture.home}
        awayTeam={fixture.away}
      />
    ) : (
      <p className="rounded-xl border border-border bg-card py-5 text-center text-sm text-muted-foreground">
        {copy.panel.empty}
      </p>
    ));

  return (
    <section className="border-t border-border bg-muted/45 px-3.5 pb-5 pt-3.5 md:px-6">
      {live ? (
        <DataFreshness
          meta={live.meta}
          locale={locale}
          className="mb-3 justify-center"
        />
      ) : null}

      <Tabs.Root defaultValue="details" dir={dirFor(locale)} className="min-w-0">
        <Tabs.List className="flex flex-nowrap items-center justify-start gap-1.5 overflow-x-auto rounded-xl border border-border bg-card p-1 sm:justify-center">
          <Tabs.Trigger value="details" className={TAB_TRIGGER}>
            <Goal aria-hidden="true" className="hidden size-4 sm:block" />
            {copy.details}
          </Tabs.Trigger>
          <Tabs.Trigger value="defcon" className={TAB_TRIGGER}>
            <Shield aria-hidden="true" className="hidden size-4 sm:block" />
            {copy.panel.tabs.defcon}
          </Tabs.Trigger>
          <Tabs.Trigger value="bonus" className={TAB_TRIGGER}>
            <Star aria-hidden="true" className="hidden size-4 sm:block" />
            {copy.panel.tabs.bonus}
          </Tabs.Trigger>
          <Tabs.Trigger value="saves" className={TAB_TRIGGER}>
            <Hand aria-hidden="true" className="hidden size-4 sm:block" />
            {copy.panel.tabs.saves}
          </Tabs.Trigger>
          <Tabs.Trigger value="stats" className={TAB_TRIGGER}>
            <ChartColumn aria-hidden="true" className="hidden size-4 sm:block" />
            {copy.panel.tabs.stats}
          </Tabs.Trigger>
        </Tabs.List>

        <Tabs.Content value="details" className="pt-4 outline-none">
          {fallbackMessage ??
            (matchDetailsSections.length === 0 ? (
              <p className="rounded-xl border border-border bg-card py-5 text-center text-sm text-muted-foreground">
                {copy.panel.noEvents}
              </p>
            ) : (
              <div className="flex flex-col gap-3">
                {matchDetailsSections.map((section) => (
                  <TeamSectionCard
                    key={section.key}
                    section={section}
                    homeTeam={fixture.home}
                    awayTeam={fixture.away}
                  />
                ))}
              </div>
            ))}
        </Tabs.Content>

        <Tabs.Content value="defcon" className="pt-4 outline-none">
          {facetContent(defconSection)}
        </Tabs.Content>

        <Tabs.Content value="bonus" className="pt-4 outline-none">
          {fallbackMessage ??
            (bonusSections.length === 0 ? (
              <p className="rounded-xl border border-border bg-card py-5 text-center text-sm text-muted-foreground">
                {copy.panel.empty}
              </p>
            ) : (
              <div className="flex flex-col gap-4">
                {/* Bonus Podium (3 / 2 / 1) */}
                {bonusWinners.length > 0 ? (
                  <div className="rounded-xl border border-border bg-card p-4">
                    <div className="mb-3 flex items-center justify-center gap-1.5 text-center">
                      <Award aria-hidden="true" className="size-4 text-gold-strong" />
                      <h3 className="font-heading text-sm font-extrabold tracking-wide text-navy">
                        {copy.panel.bonusPodium}
                      </h3>
                    </div>
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                      {bonusWinners.map((winner) => {
                        const team =
                          winner.player.teamId === homeId
                            ? fixture.home
                            : fixture.away;
                        const badgeVariant =
                          winner.bonus === 3
                            ? "gold"
                            : winner.bonus === 2
                              ? "accent"
                              : "pitch";
                        return (
                          <div
                            key={winner.player.id}
                            className="flex items-center justify-between gap-2.5 rounded-xl border border-border bg-muted/35 p-2.5"
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <PlayerImage
                                code={winner.player.code}
                                alt=""
                                size={40}
                                className="w-9 shrink-0 rounded-lg"
                              />
                              <div className="min-w-0">
                                <p
                                  dir="auto"
                                  className="truncate text-sm font-bold text-navy"
                                >
                                  {winner.player.webName}
                                </p>
                                <p
                                  dir="ltr"
                                  className="text-xs font-medium text-muted-foreground"
                                >
                                  {team.shortName} · {winner.bps} {copy.panel.sections.bps}
                                </p>
                              </div>
                            </div>
                            <Badge variant={badgeVariant} className="shrink-0 font-heading font-extrabold">
                              {format(copy.panel.bonusPts, { pts: winner.bonus })}
                            </Badge>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                {bonusSections.map((section) => (
                  <TeamSectionCard
                    key={section.key}
                    section={section}
                    homeTeam={fixture.home}
                    awayTeam={fixture.away}
                  />
                ))}
              </div>
            ))}
        </Tabs.Content>

        <Tabs.Content value="saves" className="pt-4 outline-none">
          {facetContent(savesSection)}
        </Tabs.Content>

        <Tabs.Content value="stats" className="pt-4 outline-none">
          {fallbackMessage ??
            (played.length === 0 ? (
              <p className="rounded-xl border border-border bg-card py-5 text-center text-sm text-muted-foreground">
                {copy.panel.empty}
              </p>
            ) : (
              <div className="flex flex-col gap-4">
                <div className="flex w-fit items-center gap-1 rounded-xl border border-border bg-card p-1">
                  {filterOptions.map((option) => (
                    <button
                      key={option.key}
                      type="button"
                      aria-pressed={teamFilter === option.key}
                      onClick={() => setTeamFilter(option.key)}
                      className={cn(
                        "min-h-8 cursor-pointer rounded-lg px-3.5 py-1 text-xs font-bold transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none",
                        teamFilter === option.key
                          ? "bg-navy text-white shadow-2xs"
                          : "text-muted-foreground hover:text-navy"
                      )}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-col gap-6">
                  {showHome ? (
                    <TeamTable
                      team={fixture.home}
                      rows={played.filter(
                        (entry) => entry.player.teamId === homeId
                      )}
                      copy={copy}
                      notAvailable={dictionary.common.notAvailable}
                    />
                  ) : null}
                  {showAway ? (
                    <TeamTable
                      team={fixture.away}
                      rows={played.filter(
                        (entry) => entry.player.teamId === awayId
                      )}
                      copy={copy}
                      notAvailable={dictionary.common.notAvailable}
                    />
                  ) : null}
                </div>
              </div>
            ))}
        </Tabs.Content>
      </Tabs.Root>
    </section>
  );
}

function PanelSkeleton() {
  return (
    <div className="flex flex-col gap-3" aria-hidden="true">
      <div className="rounded-xl border border-border bg-card p-4">
        <Skeleton className="mx-auto h-4 w-28" />
        <div className="mt-3 grid grid-cols-2 gap-4">
          <div className="flex flex-col gap-2">
            <Skeleton className="h-3 w-16" />
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
          </div>
          <div className="flex flex-col gap-2">
            <Skeleton className="h-3 w-16" />
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
          </div>
        </div>
      </div>
    </div>
  );
}

const TAB_TRIGGER =
  "flex min-h-10 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-bold text-muted-foreground transition-colors hover:text-navy focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none data-[state=active]:bg-navy data-[state=active]:text-white sm:px-3.5 sm:text-sm";

function TeamSectionCard({
  section,
  homeTeam,
  awayTeam,
}: {
  section: TeamSection;
  homeTeam: TeamRef;
  awayTeam: TeamRef;
}) {
  return (
    <section className="overflow-hidden rounded-xl border border-border bg-card">
      <h3 className="border-b border-border bg-muted/50 px-3 py-2 text-center font-heading text-sm font-extrabold tracking-wide text-navy">
        {section.title}
      </h3>
      <div className="grid grid-cols-2">
        <TeamColumn
          team={homeTeam}
          rows={section.home}
          className="border-e border-border"
        />
        <TeamColumn team={awayTeam} rows={section.away} />
      </div>
    </section>
  );
}

function TeamColumn({
  team,
  rows,
  className,
}: {
  team: TeamRef;
  rows: SectionRow[];
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-2 px-2.5 py-3 sm:px-4", className)}>
      <div className="flex items-center gap-1.5">
        <TeamBadge code={team.code} shortName={team.shortName} className="size-4" />
        <p className="truncate text-xs font-bold text-muted-foreground">
          {team.name}
        </p>
      </div>
      <ul className="flex flex-col gap-1.5">
        {rows.map((row) => (
          <li
            key={row.player.id}
            className="flex min-w-0 items-center gap-2 rounded-lg bg-muted/30 px-2 py-1"
          >
            <PlayerImage
              code={row.player.code}
              alt=""
              size={40}
              className="w-7 shrink-0 rounded-md"
            />
            <span
              dir="auto"
              className="min-w-0 flex-1 truncate text-sm font-semibold text-navy"
            >
              {row.player.webName}
            </span>
            <span
              dir="ltr"
              className="shrink-0 rounded-md bg-navy px-1.5 py-0.5 font-heading text-xs font-extrabold tabular-nums text-white"
            >
              {row.value}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function TeamTable({
  team,
  rows,
  copy,
  notAvailable,
}: {
  team: TeamRef;
  rows: PlayerEntry[];
  copy: Dictionary["fixtures"];
  notAvailable: string;
}) {
  if (rows.length === 0) return null;

  const sorted = [...rows].sort(
    (a, b) => statValue(b.stats, "total_points") - statValue(a.stats, "total_points")
  );

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card shadow-2xs">
      <div className="bg-pitch-card flex items-center gap-2.5 px-4 py-2.5 text-white">
        <TeamBadge code={team.code} shortName={team.shortName} className="size-6" />
        <h3 className="font-heading text-sm font-extrabold tracking-wide text-white">
          {team.name}
        </h3>
      </div>

      <TableContainer>
        <Table className="[&_td]:px-2 [&_th]:px-2 md:[&_td]:px-3.5 md:[&_th]:px-3.5">
          <TableHeader>
            <TableRow className="bg-muted/60 hover:bg-muted/60">
              <TableHead className="font-bold text-navy">
                {copy.panel.columns.player}
              </TableHead>
              <TableHead className="text-end font-bold text-navy">
                {copy.panel.columns.minutes}
              </TableHead>
              <TableHead className="text-end font-bold text-navy">
                {copy.panel.columns.points}
              </TableHead>
              <TableHead className="text-end font-bold text-navy">
                {copy.panel.columns.bps}
              </TableHead>
              <TableHead className="hidden text-end font-bold text-navy md:table-cell">
                {copy.panel.columns.defcon}
              </TableHead>
              <TableHead className="text-end font-bold text-navy">
                {copy.panel.columns.bonus}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sorted.map(({ player, stats }) => {
              const bonus = statValue(stats, "bonus");
              const pts = statValue(stats, "total_points");
              return (
                <TableRow key={player.id} className="hover:bg-muted/35">
                  <TableCell className="max-w-36 md:max-w-none">
                    <span className="flex min-w-0 items-center gap-2.5">
                      <PlayerImage
                        code={player.code}
                        alt=""
                        size={40}
                        className="w-8 shrink-0 rounded-md ring-1 ring-border"
                      />
                      <span className="min-w-0">
                        <span
                          dir="auto"
                          className="block truncate font-semibold text-navy"
                        >
                          {player.webName}
                        </span>
                        <span
                          dir="ltr"
                          className="block truncate text-xs text-muted-foreground"
                        >
                          {team.shortName} · {player.positionShort}
                        </span>
                      </span>
                    </span>
                  </TableCell>
                  <TableCell className="text-end text-muted-foreground">
                    <span dir="ltr">{statValue(stats, "minutes")}</span>
                  </TableCell>
                  <TableCell className="text-end">
                    <span
                      dir="ltr"
                      className={cn(
                        "inline-flex min-w-7 items-center justify-center rounded-md px-1.5 py-0.5 font-heading text-sm font-extrabold tabular-nums",
                        pts >= 6
                          ? "bg-pitch-soft text-pitch-strong"
                          : "text-navy"
                      )}
                    >
                      {pts}
                    </span>
                  </TableCell>
                  <TableCell className="text-end font-medium text-navy">
                    <span dir="ltr">{statValue(stats, "bps")}</span>
                  </TableCell>
                  <TableCell className="hidden text-end text-muted-foreground md:table-cell">
                    <span dir="ltr">
                      {stats?.defensive_contribution ?? notAvailable}
                    </span>
                  </TableCell>
                  <TableCell className="text-end">
                    {bonus > 0 ? (
                      <Badge
                        variant={bonus === 3 ? "gold" : "pitch"}
                        className="font-heading font-extrabold tabular-nums"
                      >
                        +{bonus}
                      </Badge>
                    ) : (
                      <span dir="ltr" className="text-muted-foreground">
                        {notAvailable}
                      </span>
                    )}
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
