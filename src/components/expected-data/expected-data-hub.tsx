"use client";

import { useCallback, useMemo, useState } from "react";
import { BarChart3, History, Shield, Target } from "lucide-react";
import { Container } from "@/components/container";
import { ExpectedGwRecapView } from "@/components/expected-data/expected-gw-recap";
import { ExpectedMatchesGrid } from "@/components/expected-data/expected-matches-grid";
import { ExpectedPlayersTable } from "@/components/expected-data/expected-players-table";
import { ExpectedTeamsChart } from "@/components/expected-data/expected-teams-chart";
import {
  SaveExpectedDataImageDialog,
  SaveExpectedDataTriggerButton,
} from "@/components/expected-data/save-expected-data-image-dialog";
import { useActiveLocale } from "@/components/locale-provider";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { clubDisplayName } from "@/lib/club-name";
import { fdrChipClass, sortExpectedClubRows } from "@/lib/expected-data-engine";
import type {
  ExpectedDataDataset,
  ExpectedDataTab,
  ExpectedPlayerRow,
  ExpectedPlayerSort,
  ExpectedTeamMetric,
} from "@/lib/expected-data-types";
import { cn } from "@/lib/utils";

const CLEAN_SHEET_METRIC: ExpectedTeamMetric = "cleanSheet";
const EXPECTED_GOALS_METRIC: ExpectedTeamMetric = "expectedGoals";
const DEFAULT_PLAYER_SORT: ExpectedPlayerSort = "goalProb";

export function ExpectedDataHub({
  dataset,
  initialGwId,
  initialTab,
  initialShowRecap = false,
  locale: initialLocale,
}: {
  dataset: ExpectedDataDataset;
  initialGwId: number;
  initialTab: ExpectedDataTab;
  initialShowRecap?: boolean;
  locale: Locale;
}) {
  const locale = useActiveLocale(initialLocale);
  const dictionary = getDictionary(locale);
  const copy = dictionary.expectedData;
  const teamCopy = copy.teams;

  const [selectedGwId, setSelectedGwId] = useState<number>(initialGwId);
  const [showRecap, setShowRecap] = useState<boolean>(
    Boolean(initialShowRecap && dataset.latestRecap)
  );
  const [activeTab, setActiveTab] = useState<ExpectedDataTab>(initialTab);
  const [teamMetric, setTeamMetric] =
    useState<ExpectedTeamMetric>(CLEAN_SHEET_METRIC);
  const [forceDiffFilter, setForceDiffFilter] = useState(false);
  const [recapClubMetric, setRecapClubMetric] = useState<"attack" | "defence">(
    "attack"
  );
  const [exportDialogOpen, setExportDialogOpen] = useState(false);
  const [playersExportCtx, setPlayersExportCtx] = useState<{
    rows: ReadonlyArray<ExpectedPlayerRow>;
    sort: ExpectedPlayerSort;
    differentialsOnly: boolean;
  } | null>(null);

  const handlePlayersExportCtx = useCallback(
    (ctx: {
      rows: ReadonlyArray<ExpectedPlayerRow>;
      sort: ExpectedPlayerSort;
      differentialsOnly: boolean;
    }) => {
      setPlayersExportCtx(ctx);
    },
    []
  );

  const clubs = useMemo(
    () => dataset.clubsByGw[selectedGwId] ?? [],
    [dataset.clubsByGw, selectedGwId]
  );
  const matches = useMemo(
    () => dataset.matchesByGw[selectedGwId] ?? [],
    [dataset.matchesByGw, selectedGwId]
  );
  const players = useMemo(
    () => dataset.playersByGw[selectedGwId] ?? [],
    [dataset.playersByGw, selectedGwId]
  );
  const differentials = useMemo(
    () => dataset.differentialsByGw[selectedGwId] ?? [],
    [dataset.differentialsByGw, selectedGwId]
  );

  const topCleanSheetClub = useMemo(
    () => sortExpectedClubRows(clubs, CLEAN_SHEET_METRIC)[0] ?? null,
    [clubs]
  );
  const topXgClub = useMemo(
    () => sortExpectedClubRows(clubs, EXPECTED_GOALS_METRIC)[0] ?? null,
    [clubs]
  );
  const topScorer = useMemo(() => {
    const active = players.find((p) => p.isLikelyStarter);
    if (active) return active;
    const fallbackList =
      dataset.playerPropsGameweekId !== null
        ? dataset.playersByGw[dataset.playerPropsGameweekId] ?? []
        : [];
    return (
      fallbackList.find((p) => p.isLikelyStarter) ?? fallbackList[0] ?? null
    );
  }, [players, dataset.playerPropsGameweekId, dataset.playersByGw]);

  const topDifferential = useMemo(() => {
    if (differentials[0]) return differentials[0];
    if (dataset.playerPropsGameweekId !== null) {
      return dataset.differentialsByGw[dataset.playerPropsGameweekId]?.[0] ?? null;
    }
    return null;
  }, [differentials, dataset.playerPropsGameweekId, dataset.differentialsByGw]);

  const handleOpenTopCleanSheet = () => {
    setTeamMetric(CLEAN_SHEET_METRIC);
    setActiveTab("teams");
  };

  const handleOpenTopXg = () => {
    setTeamMetric(EXPECTED_GOALS_METRIC);
    setActiveTab("teams");
  };

  const handleOpenTopScorer = () => {
    if (players.length === 0 && dataset.playerPropsGameweekId !== null) {
      setSelectedGwId(dataset.playerPropsGameweekId);
    }
    setForceDiffFilter(false);
    setActiveTab("players");
  };

  const handleOpenTopDifferential = () => {
    if (players.length === 0 && dataset.playerPropsGameweekId !== null) {
      setSelectedGwId(dataset.playerPropsGameweekId);
    }
    setForceDiffFilter(true);
    setActiveTab("players");
  };

  const tabs: Array<{
    id: ExpectedDataTab;
    label: string;
    icon: typeof Shield;
  }> = [
    { id: "teams", label: copy.tabs.teams, icon: Shield },
    { id: "matches", label: copy.tabs.matches, icon: BarChart3 },
    { id: "players", label: copy.tabs.players, icon: Target },
  ];

  const hasExportableData = showRecap
    ? Boolean(dataset.latestRecap)
    : activeTab === "teams"
      ? clubs.length > 0
      : activeTab === "matches"
        ? matches.length > 0
        : players.length > 0 || differentials.length > 0;

  return (
    <div className="min-h-screen bg-canvas pb-12">
      {/* Clean DoctorFPL Broadcast Stadium Header */}
      <section className="bg-hero-arena border-b border-white/10 text-white">
        <Container className="py-4 md:py-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h1 className="font-heading text-2xl font-extrabold tracking-tight text-white sm:text-3xl md:text-display">
                  {copy.title}
                </h1>
                <p className="mt-0.5 text-xs text-white/70 sm:text-sm">
                  {copy.subtitle}
                </p>
              </div>

              <div className="shrink-0 sm:hidden">
                <SaveExpectedDataTriggerButton
                  locale={locale}
                  disabled={!hasExportableData}
                  onClick={() => setExportDialogOpen(true)}
                />
              </div>
            </div>

            {/* Single-Row Gameweek Switcher + Full GW Recap Pill + Save Image CTA */}
            <div className="ask-no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5 sm:gap-2 sm:pb-0">
              {dataset.latestRecap ? (
                <button
                  type="button"
                  onClick={() => setShowRecap(true)}
                  aria-pressed={showRecap}
                  className={cn(
                    "inline-flex min-h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl px-3 py-1.5 font-sans text-xs font-extrabold whitespace-nowrap transition-all sm:min-h-10 sm:px-3.5",
                    showRecap ? "exp-recap-pill-active" : "exp-recap-pill"
                  )}
                >
                  <History
                    aria-hidden="true"
                    className="hidden size-3.5 shrink-0 sm:block"
                  />
                  <span>
                    {format(copy.gwRecapOption, {
                      gw: dataset.latestRecap.gameweekId,
                    })}
                  </span>
                </button>
              ) : null}

              <div className="inline-flex shrink-0 items-center gap-0.5 rounded-xl border border-white/15 bg-navy-deep/75 p-1 sm:gap-1">
                {dataset.gameweeks.map((gw) => {
                  const active = !showRecap && gw.id === selectedGwId;
                  return (
                    <button
                      key={gw.id}
                      type="button"
                      onClick={() => {
                        setShowRecap(false);
                        setSelectedGwId(gw.id);
                      }}
                      className={cn(
                        "min-h-7.5 cursor-pointer rounded-lg px-2.5 py-1 font-sans text-xs font-bold whitespace-nowrap transition-all sm:min-h-8 sm:px-3",
                        active
                          ? "bg-pitch font-extrabold text-navy-deep shadow-xs"
                          : "text-white/85 hover:bg-white/10 hover:text-white"
                      )}
                    >
                      {format(copy.gwOption, { gw: gw.id })}
                    </button>
                  );
                })}
              </div>

              <div className="hidden shrink-0 sm:block">
                <SaveExpectedDataTriggerButton
                  locale={locale}
                  disabled={!hasExportableData}
                  onClick={() => setExportDialogOpen(true)}
                />
              </div>
            </div>
          </div>

          {/* 4 Broadcast Hero KPI Cards — 2-Row Split: Zero Clipping, Zero Wrapped Chips, Larger Portraits/Crests */}
          {!showRecap ? (
          <div className="mt-4 grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-3">
            {topCleanSheetClub ? (
              <button
                type="button"
                onClick={handleOpenTopCleanSheet}
                className="exp-kpi-tile flex cursor-pointer flex-col justify-between gap-2.5 rounded-2xl p-3 text-start sm:p-3.5"
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="font-sans text-chip-gw font-bold text-white/75 sm:text-xs">
                    {copy.summary.topCleanSheet}
                  </span>
                  <span className="shrink-0 font-sans text-lg font-black leading-none tabular-nums text-pitch sm:text-2xl">
                    {Math.round(topCleanSheetClub.cleanSheetProb * 100)}%
                  </span>
                </div>
                <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
                  <TeamBadge
                    code={topCleanSheetClub.team.code}
                    shortName={topCleanSheetClub.team.shortName}
                    className="size-9 shrink-0 sm:size-11"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="font-sans text-xs font-extrabold leading-tight text-white sm:text-sm">
                      {clubDisplayName(topCleanSheetClub.team, locale, dictionary)}
                    </div>
                    {topCleanSheetClub.fixtures[0] ? (
                      <span
                        dir="ltr"
                        className={cn(
                          "mt-1 inline-flex shrink-0 items-center whitespace-nowrap rounded px-1.5 py-0.5 font-sans text-chip-gw font-extrabold leading-none",
                          fdrChipClass(topCleanSheetClub.fixtures[0].difficulty)
                        )}
                      >
                        {topCleanSheetClub.fixtures[0].opponent.shortName} (
                        {topCleanSheetClub.fixtures[0].isHome
                          ? teamCopy.homeShort
                          : teamCopy.awayShort}
                        )
                      </span>
                    ) : null}
                  </div>
                </div>
              </button>
            ) : null}

            {topXgClub ? (
              <button
                type="button"
                onClick={handleOpenTopXg}
                className="exp-kpi-tile flex cursor-pointer flex-col justify-between gap-2.5 rounded-2xl p-3 text-start sm:p-3.5"
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="font-sans text-chip-gw font-bold text-white/75 sm:text-xs">
                    {copy.summary.topExpectedGoals}
                  </span>
                  <span className="shrink-0 font-sans text-lg font-black leading-none tabular-nums text-sky-bright sm:text-2xl">
                    {topXgClub.expectedGoals.toFixed(2)}
                  </span>
                </div>
                <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
                  <TeamBadge
                    code={topXgClub.team.code}
                    shortName={topXgClub.team.shortName}
                    className="size-9 shrink-0 sm:size-11"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="font-sans text-xs font-extrabold leading-tight text-white sm:text-sm">
                      {clubDisplayName(topXgClub.team, locale, dictionary)}
                    </div>
                    {topXgClub.fixtures[0] ? (
                      <span
                        dir="ltr"
                        className={cn(
                          "mt-1 inline-flex shrink-0 items-center whitespace-nowrap rounded px-1.5 py-0.5 font-sans text-chip-gw font-extrabold leading-none",
                          fdrChipClass(topXgClub.fixtures[0].difficulty)
                        )}
                      >
                        {topXgClub.fixtures[0].opponent.shortName} (
                        {topXgClub.fixtures[0].isHome
                          ? teamCopy.homeShort
                          : teamCopy.awayShort}
                        )
                      </span>
                    ) : null}
                  </div>
                </div>
              </button>
            ) : null}

            {topScorer ? (
              <button
                type="button"
                onClick={handleOpenTopScorer}
                className="exp-kpi-tile flex cursor-pointer flex-col justify-between gap-2.5 rounded-2xl p-3 text-start sm:p-3.5"
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="font-sans text-chip-gw font-bold text-white/75 sm:text-xs">
                    {copy.summary.topGoalscorer}
                  </span>
                  <span className="shrink-0 font-sans text-lg font-black leading-none tabular-nums text-gold sm:text-2xl">
                    {Math.round(topScorer.anytimeGoalProb * 100)}%
                  </span>
                </div>
                <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
                  <PlayerImage
                    code={topScorer.code}
                    alt=""
                    size={40}
                    className="size-10 shrink-0 rounded-full ring-2 ring-white/25 sm:size-12"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="font-sans text-xs font-extrabold leading-tight text-white sm:text-sm">
                      {locale === "ar"
                        ? topScorer.webNameAr || topScorer.webName
                        : topScorer.webName}
                    </div>
                    {topScorer.fixtures[0] ? (
                      <span
                        dir="ltr"
                        className={cn(
                          "mt-1 inline-flex shrink-0 items-center whitespace-nowrap rounded px-1.5 py-0.5 font-sans text-chip-gw font-extrabold leading-none",
                          fdrChipClass(topScorer.fixtures[0].difficulty)
                        )}
                      >
                        {topScorer.fixtures[0].opponent.shortName} (
                        {topScorer.fixtures[0].isHome
                          ? teamCopy.homeShort
                          : teamCopy.awayShort}
                        )
                      </span>
                    ) : null}
                  </div>
                </div>
              </button>
            ) : null}

            {topDifferential ? (
              <button
                type="button"
                onClick={handleOpenTopDifferential}
                className="exp-kpi-tile flex cursor-pointer flex-col justify-between gap-2.5 rounded-2xl p-3 text-start sm:p-3.5"
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="font-sans text-chip-gw font-bold text-white/75 sm:text-xs">
                    {copy.summary.topDifferential}
                  </span>
                  <span className="shrink-0 font-sans text-lg font-black leading-none tabular-nums text-pitch sm:text-2xl">
                    {Math.round(topDifferential.anytimeGoalProb * 100)}%
                  </span>
                </div>
                <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
                  <PlayerImage
                    code={topDifferential.code}
                    alt=""
                    size={40}
                    className="size-10 shrink-0 rounded-full ring-2 ring-pitch/55 sm:size-12"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="font-sans text-xs font-extrabold leading-tight text-white sm:text-sm">
                      {locale === "ar"
                        ? topDifferential.webNameAr || topDifferential.webName
                        : topDifferential.webName}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      {topDifferential.fixtures[0] ? (
                        <span
                          dir="ltr"
                          className={cn(
                            "inline-flex shrink-0 items-center whitespace-nowrap rounded px-1.5 py-0.5 font-sans text-chip-gw font-extrabold leading-none",
                            fdrChipClass(
                              topDifferential.fixtures[0].difficulty
                            )
                          )}
                        >
                          {topDifferential.fixtures[0].opponent.shortName} (
                          {topDifferential.fixtures[0].isHome
                            ? teamCopy.homeShort
                            : teamCopy.awayShort}
                          )
                        </span>
                      ) : null}
                      <span
                        dir="ltr"
                        className="hidden shrink-0 whitespace-nowrap font-sans text-chip-gw font-bold tabular-nums text-white/75 sm:inline"
                      >
                        {topDifferential.selectedByPercent.toFixed(1)}%
                      </span>
                    </div>
                  </div>
                </div>
              </button>
            ) : null}
          </div>
          ) : null}
        </Container>
      </section>

      {/* Main Content Container */}
      <Container className="mt-4 space-y-4 sm:mt-5 sm:space-y-5">
        {showRecap && dataset.latestRecap ? (
          <ExpectedGwRecapView
            recap={dataset.latestRecap}
            locale={locale}
            onClubMetricChange={setRecapClubMetric}
          />
        ) : (
          <>
            {/* Crisp 3-Tab Switcher (Zero Truncation on Any Screen) */}
            <div className="fdr-toolbar-card rounded-2xl p-1.5 sm:inline-block">
              <div
                role="tablist"
                aria-label={copy.title}
                className="fdr-segmented-track grid grid-cols-3 gap-1 rounded-xl p-1 sm:inline-flex"
              >
                {tabs.map((tab) => {
                  const Icon = tab.icon;
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => {
                        if (tab.id !== "players") setForceDiffFilter(false);
                        setActiveTab(tab.id);
                      }}
                      className={cn(
                        "inline-flex min-h-10 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-extrabold whitespace-nowrap transition-all sm:px-5 sm:text-sm",
                        active
                          ? "bg-navy text-white shadow-xs"
                          : "text-navy/75 hover:bg-white/80 hover:text-navy"
                      )}
                    >
                      <Icon
                        aria-hidden="true"
                        className="size-3.5 shrink-0 sm:size-4"
                      />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Active View */}
            {activeTab === "teams" ? (
              <ExpectedTeamsChart
                clubs={clubs}
                metric={teamMetric}
                onMetricChange={setTeamMetric}
                locale={locale}
              />
            ) : activeTab === "matches" ? (
              <ExpectedMatchesGrid matches={matches} locale={locale} />
            ) : (
              <ExpectedPlayersTable
                players={players}
                differentials={differentials}
                activeGwId={selectedGwId}
                playerPropsGameweekId={dataset.playerPropsGameweekId}
                initialDifferentialsOnly={forceDiffFilter}
                onSelectGameweek={(gwId) => {
                  setShowRecap(false);
                  setSelectedGwId(gwId);
                }}
                onExportContextChange={handlePlayersExportCtx}
                locale={locale}
              />
            )}
          </>
        )}
      </Container>

      <SaveExpectedDataImageDialog
        open={exportDialogOpen}
        onOpenChange={setExportDialogOpen}
        locale={locale}
        gameweekId={selectedGwId}
        showRecap={showRecap}
        activeTab={activeTab}
        teamMetric={teamMetric}
        clubs={clubs}
        matches={matches}
        players={
          activeTab === "players" && playersExportCtx
            ? playersExportCtx.rows
            : players
        }
        differentials={differentials}
        differentialsOnly={
          activeTab === "players" && playersExportCtx
            ? playersExportCtx.differentialsOnly
            : forceDiffFilter
        }
        playerSort={playersExportCtx?.sort ?? DEFAULT_PLAYER_SORT}
        recap={dataset.latestRecap}
        recapClubMetric={recapClubMetric}
      />
    </div>
  );
}
