"use client";

import { useCallback, useMemo, useState } from "react";
import { Container } from "@/components/container";
import { FdrMatrix } from "@/components/fdr/fdr-matrix";
import { FdrToolbar } from "@/components/fdr/fdr-toolbar";
import { SaveFdrImageDialog } from "@/components/fdr/save-fdr-image-dialog";
import { useActiveLocale } from "@/components/locale-provider";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import {
  buildFdrMatrixRows,
  clampCustomRange,
  computeClubVenueProfiles,
  fdrHref,
  resolveWindowGameweeks,
  type FdrDataset,
  type FdrHorizon,
  type FdrMode,
  type FdrQuery,
  type FdrSort,
} from "@/lib/fdr-model";

/**
 * Interactive Broadcast Workspace for `/fdr` (`Fixture Difficulty Matrix`).
 *
 * Keeps all 20 clubs, 38 gameweeks, and calibrated venue profiles in memory so
 * toggling `Overall / For Attack / For Defence`, multi-selecting clubs, picking
 * presets (`3 / 5 / 8 / 10 / All`) or a `Custom` (`from..to`) range, sorting,
 * and exporting a branded high-res PNG execute instantaneously.
 */
export function FdrHub({
  dataset,
  initialQuery,
  defaultOpenGwId,
  locale: propLocale,
}: {
  dataset: FdrDataset;
  initialQuery: FdrQuery;
  defaultOpenGwId: number;
  locale: Locale;
}) {
  const locale = useActiveLocale(propLocale);
  const dictionary = getDictionary(locale);
  const copy = dictionary.fdr;

  const [query, setQuery] = useState<FdrQuery>(initialQuery);

  const updateQuery = useCallback(
    (next: FdrQuery) => {
      setQuery(next);
      if (typeof window !== "undefined") {
        window.history.replaceState(
          null,
          "",
          fdrHref(locale, next, defaultOpenGwId)
        );
      }
    },
    [locale, defaultOpenGwId]
  );

  const handleModeChange = useCallback(
    (mode: FdrMode) => {
      updateQuery({ ...query, mode });
    },
    [query, updateQuery]
  );

  const handlePresetHorizonChange = useCallback(
    (horizon: Exclude<FdrHorizon, "custom">) => {
      updateQuery({
        ...query,
        horizon,
        from: defaultOpenGwId,
        to: null,
      });
    },
    [defaultOpenGwId, query, updateQuery]
  );

  const handleApplyCustomRange = useCallback(
    (fromRaw: number, toRaw: number) => {
      const clamped = clampCustomRange(
        fromRaw,
        toRaw,
        dataset.gameweeks,
        defaultOpenGwId
      );
      updateQuery({
        ...query,
        horizon: "custom",
        from: clamped.from,
        to: clamped.to,
      });
    },
    [dataset.gameweeks, defaultOpenGwId, query, updateQuery]
  );

  const handleToggleClub = useCallback(
    (teamId: number) => {
      const exists = query.teams.includes(teamId);
      const nextTeams = exists
        ? query.teams.filter((id) => id !== teamId)
        : [...query.teams, teamId].sort((a, b) => a - b);
      updateQuery({
        ...query,
        teams: nextTeams.length >= dataset.teams.length ? [] : nextTeams,
      });
    },
    [dataset.teams.length, query, updateQuery]
  );

  const handleClearClubs = useCallback(() => {
    if (query.teams.length === 0) return;
    updateQuery({ ...query, teams: [] });
  }, [query, updateQuery]);

  const handleSortChange = useCallback(
    (sort: FdrSort) => {
      updateQuery({ ...query, sort });
    },
    [query, updateQuery]
  );

  const selectedTeamSet = useMemo(() => new Set(query.teams), [query.teams]);

  const profiles = useMemo(
    () => computeClubVenueProfiles(dataset.teams, dataset.fixtures),
    [dataset.teams, dataset.fixtures]
  );

  const windowGameweeks = useMemo(
    () =>
      resolveWindowGameweeks(
        dataset.gameweeks,
        query.from,
        query.horizon,
        query.to
      ),
    [dataset.gameweeks, query.from, query.horizon, query.to]
  );

  const allRows = useMemo(
    () =>
      buildFdrMatrixRows({
        dataset,
        windowGameweeks,
        mode: query.mode,
        sort: query.sort,
        profiles,
        clubSortLabel: (team) => team.shortName,
      }),
    [dataset, windowGameweeks, query.mode, query.sort, profiles]
  );

  const visibleRows = useMemo(() => {
    if (selectedTeamSet.size === 0) return allRows;
    return allRows.filter((row) => selectedTeamSet.has(row.team.id));
  }, [allRows, selectedTeamSet]);

  const firstGw = windowGameweeks[0]?.id ?? query.from;
  const lastGw = windowGameweeks[windowGameweeks.length - 1]?.id ?? query.from;
  const windowLabel =
    firstGw === lastGw
      ? format(copy.windowSingleBadge, { gw: firstGw })
      : format(copy.windowBadge, { from: firstGw, to: lastGw });

  return (
    <div>
      {/* Clean Single-Row Broadcast Stadium Header — Title + Window Badge + Executive Save Image Button */}
      <section className="bg-hero-arena border-b border-white/10 text-white">
        <Container className="py-3.5 md:py-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 flex-wrap items-center gap-2 sm:gap-2.5">
              <h1 className="font-heading text-2xl font-extrabold tracking-tight text-white sm:text-3xl md:text-display">
                {copy.title}
              </h1>
              <span className="text-chip-name inline-flex items-center rounded-full border border-pitch/35 bg-pitch/15 px-2.5 py-0.5 font-extrabold whitespace-nowrap text-pitch tabular-nums">
                {windowLabel}
              </span>
            </div>

            <div className="flex shrink-0 items-center">
              <SaveFdrImageDialog
                rows={visibleRows}
                windowGameweeks={windowGameweeks}
                defaultOpenGwId={defaultOpenGwId}
                mode={query.mode}
                locale={locale}
              />
            </div>
          </div>
        </Container>
      </section>

      {/* Main Matrix Workspace */}
      <Container className="space-y-3.5 py-4 md:space-y-4 md:py-6">
        <FdrToolbar
          locale={locale}
          mode={query.mode}
          horizon={query.horizon}
          fromGw={query.from}
          toGw={query.to}
          defaultOpenGwId={defaultOpenGwId}
          gameweeks={dataset.gameweeks}
          teams={dataset.teams}
          selectedTeamIds={query.teams}
          sort={query.sort}
          onModeChange={handleModeChange}
          onPresetHorizonChange={handlePresetHorizonChange}
          onApplyCustomRange={handleApplyCustomRange}
          onToggleClub={handleToggleClub}
          onClearClubs={handleClearClubs}
          onSortChange={handleSortChange}
        />

        <FdrMatrix
          rows={visibleRows}
          windowGameweeks={windowGameweeks}
          defaultOpenGwId={defaultOpenGwId}
          mode={query.mode}
          sort={query.sort}
          locale={locale}
          onSortChange={handleSortChange}
        />
      </Container>
    </div>
  );
}
