"use client";

import { useEffect, useMemo, useState } from "react";
import { ChartColumn, Goal, Hand, Shield, Star } from "lucide-react";
import { Tabs } from "radix-ui";
import { DataFreshness } from "@/components/data-freshness";
import { LocalTime } from "@/components/local-time";
import { PlayerImage } from "@/components/player-image";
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
import { getDictionary, type Dictionary } from "@/i18n/dictionaries";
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

/** One section: a centred title over home | away columns (30 Sep review). */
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

/** One team's ranked rows for a stat: positive values only, descending. */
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

/**
 * The top N players ACROSS the fixture for a stat, then split into the two
 * team columns (the Bonus tab's BPS section — 30 Sep review).
 */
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

/**
 * The match centre, expanding INLINE under its fixture row. Every section now
 * reads as one centred title over two team columns (home | away, mirroring in
 * RTL like the rest of the site): Goals, Assists, Yellow/Red cards and BPS in
 * the Match details tab; DEFCON, Bonus and GK saves own the other tabs; Player
 * stats keeps the full table with the All / home / away filter.
 *
 * Rows are photo + name + (value) — FPL's format — and Bonus is numeric like
 * every other section (the star glyphs were dropped 30 Sep). Values are the
 * only Latin islands that need pinning: name and team name use dir="auto",
 * numbers use dir="ltr" so a minus sign can never swap sides.
 */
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

  // A not-started fixture has no live data to fetch, so the panel skips the
  // request entirely — the point of the empty state is to say so, cheaply.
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

  // The route serves every player in the gameweek (any fixture may expand
  // from the same payload), so the panel narrows to THIS fixture's two teams
  // before building anything.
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
    buildTeamSection(played, homeId, awayId, "goals", copy.panel.sections.goals, "goals_scored"),
    buildTeamSection(played, homeId, awayId, "assists", copy.panel.sections.assists, "assists"),
    buildTeamSection(played, homeId, awayId, "yellowCards", copy.panel.sections.yellowCards, "yellow_cards"),
    buildTeamSection(played, homeId, awayId, "redCards", copy.panel.sections.redCards, "red_cards"),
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
  // BPS moved to the Bonus tab (30 Sep review): the top 5 across the fixture,
  // split into its two team columns.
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

  // 30 Sep review: an unplayed fixture gets its own honest empty state —
  // message plus the kickoff — instead of the generic loading/unavailable
  // line (or, worse, implied stale data).
  const kickoffParts = copy.panel.kickoff.split("{time}");
  const fallbackMessage = !liveGame ? (
    notStarted ? (
      <div className="flex flex-col items-center gap-1 py-2 text-center">
        <p className="text-sm font-medium text-navy">{copy.panel.notStarted}</p>
        {fixture.kickoffTime ? (
          <p className="text-xs text-muted-foreground">
            {kickoffParts[0]}
            <LocalTime
              iso={fixture.kickoffTime}
              locale={locale}
              variant="datetime"
            />
            {kickoffParts[1] ?? ""}
          </p>
        ) : null}
      </div>
    ) : state === "error" ? (
      <p className="py-2 text-center text-sm text-muted-foreground">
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
      <p className="py-2 text-center text-sm text-muted-foreground">
        {copy.panel.empty}
      </p>
    ));

  return (
    <section className="border-t border-border bg-muted/40 px-3 pb-4 pt-3 md:px-4">
      {live ? (
        <DataFreshness
          meta={live.meta}
          locale={locale}
          className="mb-2 justify-center"
        />
      ) : null}

      <Tabs.Root
        defaultValue="details"
        // Radix Tabs stamps its own dir (defaulting to "ltr") onto the DOM
        // node, which would flip the Arabic tabs and tables to LTR — pass
        // the locale direction explicitly, which is also what Radix uses to
        // mirror arrow-key navigation.
        dir={dirFor(locale)}
        className="min-w-0"
      >
        {/* One row, centred, at every width (30 Sep review): Player stats is
            md-only, so the four remaining labels fit 375px in both locales.
            Icons return from sm up; below that the labels carry the bar. */}
        <Tabs.List className="flex flex-nowrap justify-center gap-0.5 border-b border-border sm:gap-1">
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
          {/* md-only (30 Sep review): mobile keeps the four match tabs. */}
          <Tabs.Trigger
            value="stats"
            className={cn(TAB_TRIGGER, "hidden md:flex")}
          >
            <ChartColumn aria-hidden="true" className="hidden size-4 sm:block" />
            {copy.panel.tabs.stats}
          </Tabs.Trigger>
        </Tabs.List>

        <Tabs.Content value="details" className="pt-4 outline-none">
          {fallbackMessage ??
            (matchDetailsSections.length === 0 ? (
              <p className="py-2 text-center text-sm text-muted-foreground">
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
              <p className="py-2 text-center text-sm text-muted-foreground">
                {copy.panel.empty}
              </p>
            ) : (
              <div className="flex flex-col gap-3">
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
              <p className="py-2 text-center text-sm text-muted-foreground">
                {copy.panel.empty}
              </p>
            ) : (
              <div className="flex flex-col gap-4">
                {/* FPL's All / home / away filter, as a segmented control. */}
                <div className="flex w-fit items-center gap-0.5 rounded-lg border border-border bg-card p-0.5">
                  {filterOptions.map((option) => (
                    <button
                      key={option.key}
                      type="button"
                      aria-pressed={teamFilter === option.key}
                      onClick={() => setTeamFilter(option.key)}
                      className={cn(
                        "rounded-md px-3 py-1 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none",
                        teamFilter === option.key
                          ? "bg-navy text-white"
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

/** Skeleton rows while the first panel payload is in flight (30 Sep review). */
function PanelSkeleton() {
  return (
    <div className="flex flex-col gap-3" aria-hidden="true">
      <div className="rounded-lg border border-border bg-card p-3">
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
      <div className="rounded-lg border border-border bg-card p-3">
        <Skeleton className="mx-auto h-4 w-20" />
        <Skeleton className="mt-3 h-8 w-full" />
        <Skeleton className="mt-2 h-8 w-full" />
      </div>
    </div>
  );
}

const TAB_TRIGGER =
  "flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-1 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-navy focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none data-[state=active]:bg-navy data-[state=active]:font-semibold data-[state=active]:text-white sm:px-3 sm:text-sm";

/**
 * One section: a centred title, a vertical divider, and the home | away
 * columns. The grid follows the document direction, so Arabic mirrors the
 * columns — home on the right — with the divider on the correct side (it is
 * `border-e`, the inline end).
 */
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
    <section className="rounded-lg border border-border bg-card">
      <h3 className="border-b border-border px-3 py-2 text-center font-heading text-sm font-bold tracking-wide text-navy">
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

/** One team's column: the team name, then the ranked rows. */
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
    <div className={cn("flex flex-col gap-1 px-2 py-2 sm:px-3", className)}>
      <p className="truncate text-xs font-semibold text-muted-foreground">
        {team.name}
      </p>
      <ul className="flex flex-col gap-1">
        {rows.map((row) => (
          <li key={row.player.id} className="flex min-w-0 items-center gap-1.5">
            <PlayerImage
              code={row.player.code}
              alt=""
              size={40}
              className="w-8 shrink-0"
            />
            <span
              dir="auto"
              className="min-w-0 flex-1 truncate text-sm font-medium text-navy"
            >
              {row.player.webName}
            </span>
            <span
              dir="ltr"
              className="shrink-0 text-sm tabular-nums text-muted-foreground"
            >
              ({row.value})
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
    <div className="flex flex-col gap-2">
      <h3 className="font-heading text-sm font-bold tracking-wide text-navy">
        {team.name}
      </h3>
      <TableContainer>
        {/* Tight cells below md so the six columns fit a 375px dialog; the
            standard px-3 padding returns at md. */}
        <Table className="[&_td]:px-1 [&_th]:px-1 md:[&_td]:px-3 md:[&_th]:px-3">
          <TableHeader>
            <TableRow>
              <TableHead>{copy.panel.columns.player}</TableHead>
              <TableHead className="text-end">
                {copy.panel.columns.minutes}
              </TableHead>
              <TableHead className="text-end">
                {copy.panel.columns.points}
              </TableHead>
              <TableHead className="text-end">{copy.panel.columns.bps}</TableHead>
              {/* DEFCON hides below md: without it the six columns fit a
                  375px dialog exactly, and its own tab owns the full list.
                  It returns at md where the full table has room. */}
              <TableHead className="hidden text-end md:table-cell">
                {copy.panel.columns.defcon}
              </TableHead>
              <TableHead className="text-end">
                {copy.panel.columns.bonus}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sorted.map(({ player, stats }) => {
              const bonus = statValue(stats, "bonus");
              return (
                <TableRow key={player.id}>
                  <TableCell className="max-w-32 md:max-w-none">
                    <span className="flex min-w-0 items-center gap-2">
                      <PlayerImage
                        code={player.code}
                        alt=""
                        size={40}
                        className="w-8 shrink-0"
                      />
                      <span className="min-w-0">
                        <span dir="auto" className="block truncate font-medium">
                          {player.webName}
                        </span>
                        {/* FPL labels the cell "Team POS"; both are Latin, so
                            one ltr island keeps the middle dot stable. */}
                        <span
                          dir="ltr"
                          className="block truncate text-xs text-muted-foreground"
                        >
                          {team.shortName} · {player.positionShort}
                        </span>
                      </span>
                    </span>
                  </TableCell>
                  <TableCell className="text-end">
                    <span dir="ltr">{statValue(stats, "minutes")}</span>
                  </TableCell>
                  <TableCell className="text-end font-semibold">
                    <span dir="ltr">{statValue(stats, "total_points")}</span>
                  </TableCell>
                  <TableCell className="text-end">
                    <span dir="ltr">{statValue(stats, "bps")}</span>
                  </TableCell>
                  <TableCell className="hidden text-end md:table-cell">
                    <span dir="ltr">
                      {stats?.defensive_contribution ?? notAvailable}
                    </span>
                  </TableCell>
                  <TableCell>
                    <span
                      dir="ltr"
                      className={cn(
                        "block text-end tabular-nums",
                        bonus > 0
                          ? "font-semibold text-navy"
                          : "text-muted-foreground"
                      )}
                    >
                      {bonus > 0 ? bonus : notAvailable}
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
