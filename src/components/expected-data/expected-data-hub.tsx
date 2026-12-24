"use client";

import { useMemo, useState } from "react";
import { BarChart3, Shield, Target } from "lucide-react";
import { Container } from "@/components/container";
import { ExpectedMatchesGrid } from "@/components/expected-data/expected-matches-grid";
import { ExpectedPlayersTable } from "@/components/expected-data/expected-players-table";
import { ExpectedTeamsChart } from "@/components/expected-data/expected-teams-chart";
import { useActiveLocale } from "@/components/locale-provider";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { clubDisplayName } from "@/lib/club-name";
import { sortExpectedClubRows } from "@/lib/expected-data-engine";
import type {
  ExpectedDataDataset,
  ExpectedDataTab,
  ExpectedTeamMetric,
} from "@/lib/expected-data-types";
import { cn } from "@/lib/utils";

const CLEAN_SHEET_METRIC: ExpectedTeamMetric = "cleanSheet";
const EXPECTED_GOALS_METRIC: ExpectedTeamMetric = "expectedGoals";

export function ExpectedDataHub({
  dataset,
  initialGwId,
  initialTab,
  locale: initialLocale,
}: {
  dataset: ExpectedDataDataset;
  initialGwId: number;
  initialTab: ExpectedDataTab;
  locale: Locale;
}) {
  const locale = useActiveLocale(initialLocale);
  const dictionary = getDictionary(locale);
  const copy = dictionary.expectedData;

  const [selectedGwId, setSelectedGwId] = useState<number>(initialGwId);
  const [activeTab, setActiveTab] = useState<ExpectedDataTab>(initialTab);
  const [teamMetric, setTeamMetric] =
    useState<ExpectedTeamMetric>(CLEAN_SHEET_METRIC);
  const [forceDiffFilter, setForceDiffFilter] = useState(false);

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

  return (
    <div className="min-h-screen bg-canvas pb-12">
      {/* Clean DoctorFPL Broadcast Stadium Header */}
      <section className="bg-hero-arena border-b border-white/10 text-white">
        <Container className="py-4 md:py-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <h1 className="font-heading text-2xl font-extrabold tracking-tight text-white sm:text-3xl md:text-display">
                {copy.title}
              </h1>
              <p className="mt-0.5 text-xs text-white/70 sm:text-sm">
                {copy.subtitle}
              </p>
            </div>

            {/* Compact Gameweek Switcher */}
            <div className="inline-flex w-fit shrink-0 items-center gap-1 rounded-xl border border-white/15 bg-navy-deep/75 p-1">
              {dataset.gameweeks.map((gw) => {
                const active = gw.id === selectedGwId;
                return (
                  <button
                    key={gw.id}
                    type="button"
                    onClick={() => setSelectedGwId(gw.id)}
                    className={cn(
                      "min-h-8 cursor-pointer rounded-lg px-3 py-1 font-heading text-xs font-extrabold whitespace-nowrap transition-all",
                      active
                        ? "bg-pitch text-navy-deep shadow-xs"
                        : "text-white/80 hover:bg-white/10 hover:text-white"
                    )}
                  >
                    {format(copy.gwOption, { gw: gw.id })}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 4 Compact Side-by-Side KPI Cards — 2-Row Interior for Zero Text Clipping */}
          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-2.5">
            {topCleanSheetClub ? (
              <button
                type="button"
                onClick={handleOpenTopCleanSheet}
                className="exp-kpi-tile flex cursor-pointer flex-col gap-1.5 rounded-xl px-3 py-2.5 text-start"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-chip-gw font-semibold text-white/70">
                    {copy.summary.topCleanSheet}
                  </span>
                  <span className="shrink-0 font-heading text-base font-black tabular-nums text-pitch sm:text-lg">
                    {Math.round(topCleanSheetClub.cleanSheetProb * 100)}%
                  </span>
                </div>
                <div className="flex min-w-0 items-center gap-2">
                  <TeamBadge
                    code={topCleanSheetClub.team.code}
                    shortName={topCleanSheetClub.team.shortName}
                    className="size-6 shrink-0 sm:size-7"
                  />
                  <span className="font-sans text-xs font-bold leading-tight text-white sm:text-sm">
                    {clubDisplayName(topCleanSheetClub.team, locale, dictionary)}
                  </span>
                </div>
              </button>
            ) : null}

            {topXgClub ? (
              <button
                type="button"
                onClick={handleOpenTopXg}
                className="exp-kpi-tile flex cursor-pointer flex-col gap-1.5 rounded-xl px-3 py-2.5 text-start"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-chip-gw font-semibold text-white/70">
                    {copy.summary.topExpectedGoals}
                  </span>
                  <span className="shrink-0 font-heading text-base font-black tabular-nums text-sky-bright sm:text-lg">
                    {topXgClub.expectedGoals.toFixed(2)}
                  </span>
                </div>
                <div className="flex min-w-0 items-center gap-2">
                  <TeamBadge
                    code={topXgClub.team.code}
                    shortName={topXgClub.team.shortName}
                    className="size-6 shrink-0 sm:size-7"
                  />
                  <span className="font-sans text-xs font-bold leading-tight text-white sm:text-sm">
                    {clubDisplayName(topXgClub.team, locale, dictionary)}
                  </span>
                </div>
              </button>
            ) : null}

            {topScorer ? (
              <button
                type="button"
                onClick={handleOpenTopScorer}
                className="exp-kpi-tile flex cursor-pointer flex-col gap-1.5 rounded-xl px-3 py-2.5 text-start"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-chip-gw font-semibold text-white/70">
                    {copy.summary.topGoalscorer}
                  </span>
                  <span className="shrink-0 font-heading text-base font-black tabular-nums text-gold sm:text-lg">
                    {Math.round(topScorer.anytimeGoalProb * 100)}%
                  </span>
                </div>
                <div className="flex min-w-0 items-center gap-2">
                  <PlayerImage
                    code={topScorer.code}
                    alt=""
                    size={40}
                    className="size-6 rounded-full ring-1 ring-white/25 sm:size-7"
                  />
                  <span className="font-sans text-xs font-bold leading-tight text-white sm:text-sm">
                    {locale === "ar"
                      ? topScorer.webNameAr || topScorer.webName
                      : topScorer.webName}
                  </span>
                </div>
              </button>
            ) : null}

            {topDifferential ? (
              <button
                type="button"
                onClick={handleOpenTopDifferential}
                className="exp-kpi-tile flex cursor-pointer flex-col gap-1.5 rounded-xl px-3 py-2.5 text-start"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-chip-gw font-semibold text-white/70">
                    {copy.summary.topDifferential}
                  </span>
                  <span className="shrink-0 font-heading text-base font-black tabular-nums text-pitch sm:text-lg">
                    {Math.round(topDifferential.anytimeGoalProb * 100)}%
                  </span>
                </div>
                <div className="flex min-w-0 items-center gap-2">
                  <PlayerImage
                    code={topDifferential.code}
                    alt=""
                    size={40}
                    className="size-6 rounded-full ring-1 ring-pitch/50 sm:size-7"
                  />
                  <span className="font-sans text-xs font-bold leading-tight text-white sm:text-sm">
                    {locale === "ar"
                      ? topDifferential.webNameAr || topDifferential.webName
                      : topDifferential.webName}
                  </span>
                </div>
              </button>
            ) : null}
          </div>
        </Container>
      </section>

      {/* Main Content Container */}
      <Container className="mt-4 space-y-4 sm:mt-5 sm:space-y-5">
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
                  <Icon aria-hidden="true" className="size-3.5 shrink-0 sm:size-4" />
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
            onSelectGameweek={(gwId) => setSelectedGwId(gwId)}
            locale={locale}
          />
        )}
      </Container>
    </div>
  );
}
