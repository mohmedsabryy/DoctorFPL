"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeftRight, SearchX } from "lucide-react";
import { Container } from "@/components/container";
import { DataFreshness } from "@/components/data-freshness";
import { useActiveLocale } from "@/components/locale-provider";
import { Pagination } from "@/components/players/pagination";
import {
  CompareDock,
  PlayerCompareDialog,
} from "@/components/players/player-compare-dialog";
import { PlayerDialog } from "@/components/players/player-dialog";
import { PlayerFilters } from "@/components/players/player-filters";
import { PlayerSearch } from "@/components/players/player-search";
import { PlayerTable } from "@/components/players/player-table";
import {
  ReplacementActiveBanner,
  ReplacementFinderDialog,
} from "@/components/players/replacement-finder-dialog";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type {
  NextFixture,
  PlayerBoardItem,
  PlayerHistoryItem,
  PlayerTeamRef,
  ViewerPlayersSquad,
} from "@/lib/player-types";
import {
  clearPlayerFilters,
  playersHref,
  selectPlayerBoard,
  toggleSort,
  withMaxCost,
  withPosition,
  withSearch,
  withSellPlayer,
  withTeam,
  type PlayersQuery,
} from "@/lib/players-query";
import type { FreshMeta } from "@/server/services/freshness";

/**
 * Unified Stats-Table Workspace for `/players` across both Mobile & Desktop,
 * with dual-tool Header CTAs (`Find Replacement` + `Compare Players`).
 */
export function PlayersHub({
  rows,
  teams,
  teamFixtures,
  initialQuery,
  initialHistory,
  meta,
  locale: propLocale,
}: {
  rows: PlayerBoardItem[];
  teams: PlayerTeamRef[];
  teamFixtures?: Record<number, NextFixture[]>;
  initialQuery: PlayersQuery;
  initialHistory: PlayerHistoryItem[] | null;
  meta: FreshMeta;
  locale: Locale;
}) {
  const locale = useActiveLocale(propLocale);
  const dictionary = getDictionary(locale);
  const copy = dictionary.players;

  const [query, setQuery] = useState<PlayersQuery>(() => ({
    ...initialQuery,
    preset: "all",
    view: "auto",
  }));
  const [viewer, setViewer] = useState<ViewerPlayersSquad>({
    state: "guest",
    managerId: null,
    teamName: null,
    bankTenths: 0,
    squadIds: [],
    captainId: null,
  });
  const [slotAId, setSlotAId] = useState<number | null>(null);
  const [slotBId, setSlotBId] = useState<number | null>(null);
  const [compareModalOpen, setCompareModalOpen] = useState(false);
  const [replacementModalOpen, setReplacementModalOpen] = useState(false);

  const loadViewer = useCallback(async () => {
    try {
      const res = await fetch("/api/players/viewer", { cache: "no-store" });
      if (!res.ok) return;
      const json = (await res.json()) as { data?: ViewerPlayersSquad };
      if (json.data) setViewer(json.data);
    } catch {
      // Quiet background load used solely inside the Sell/Buy modal.
    }
  }, []);

  useEffect(() => {
    void loadViewer();
  }, [loadViewer]);

  // Action Bridge from Ask Doctor: `/players?compare=idA,idB` opens Head-to-Head Compare immediately.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const compareParam = params.get("compare");
    if (!compareParam) return;
    const ids = compareParam
      .split(",")
      .map((part) => Number(part.trim()))
      .filter((n) => Number.isInteger(n) && n > 0 && rows.some((r) => r.id === n));
    if (ids.length >= 2 && ids[0] !== ids[1]) {
      setSlotAId(ids[0]!);
      setSlotBId(ids[1]!);
      setCompareModalOpen(true);
      params.delete("compare");
      const nextSearch = params.toString();
      const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}`;
      window.history.replaceState(null, "", nextUrl);
    }
  }, [rows]);

  const updateQuery = useCallback(
    (next: PlayersQuery) => {
      const normalized: PlayersQuery = {
        ...next,
        preset: "all",
        view: "auto",
      };
      setQuery(normalized);
      if (typeof window !== "undefined") {
        window.history.replaceState(null, "", playersHref(locale, normalized));
      }
    },
    [locale]
  );

  const squadSet = useMemo(
    () => new Set(viewer.squadIds),
    [viewer.squadIds]
  );

  const priceBounds = useMemo(() => {
    let min = 38;
    let max = 155;
    if (rows.length > 0) {
      min = rows.reduce(
        (acc, r) => (r.nowCost > 0 && r.nowCost < acc ? r.nowCost : acc),
        200
      );
      max = rows.reduce((acc, r) => (r.nowCost > acc ? r.nowCost : acc), 45);
    }
    return { min: Math.min(min, 40), max: Math.max(max, 140) };
  }, [rows]);

  const selection = useMemo(
    () =>
      selectPlayerBoard(rows, query, locale, {
        squadIds: squadSet,
        bankTenths: viewer.bankTenths,
      }),
    [rows, query, locale, squadSet, viewer.bankTenths]
  );

  const soldPlayer = useMemo(
    () =>
      query.sell !== null
        ? (rows.find((row) => row.id === query.sell) ?? null)
        : null,
    [rows, query.sell]
  );

  const activePlayer = useMemo(
    () =>
      query.player !== null
        ? (rows.find((row) => row.id === query.player) ?? null)
        : null,
    [rows, query.player]
  );

  const playerA = useMemo(
    () =>
      slotAId !== null ? (rows.find((r) => r.id === slotAId) ?? null) : null,
    [rows, slotAId]
  );

  const playerB = useMemo(
    () =>
      slotBId !== null ? (rows.find((r) => r.id === slotBId) ?? null) : null,
    [rows, slotBId]
  );

  const compareIds = useMemo(() => {
    const ids: number[] = [];
    if (slotAId !== null) ids.push(slotAId);
    if (slotBId !== null) ids.push(slotBId);
    return ids;
  }, [slotAId, slotBId]);

  const comparePlayers = useMemo(
    () => [playerA, playerB].filter((p): p is PlayerBoardItem => p !== null),
    [playerA, playerB]
  );

  const benchmarks = useMemo(() => {
    let maxPoints = 100;
    let maxMinutes = 900;
    let maxBonus = 15;
    let maxSaves = 45;
    let maxCleanSheets = 8;

    for (const row of rows) {
      if (row.totalPoints > maxPoints) maxPoints = row.totalPoints;
      if (row.minutes > maxMinutes) maxMinutes = row.minutes;
      if ((row.bonus ?? 0) > maxBonus) maxBonus = row.bonus ?? 0;
      if ((row.saves ?? 0) > maxSaves) maxSaves = row.saves ?? 0;
      if ((row.cleanSheets ?? 0) > maxCleanSheets) {
        maxCleanSheets = row.cleanSheets ?? 0;
      }
    }

    return { maxPoints, maxMinutes, maxBonus, maxSaves, maxCleanSheets };
  }, [rows]);

  const effectiveMaxCost =
    query.maxCost ??
    (soldPlayer
      ? soldPlayer.nowCost + Math.max(0, viewer.bankTenths)
      : null);

  const countLabel = query.q
    ? format(copy.search.results, {
        count: selection.total,
        query: query.q,
      })
    : format(copy.resultCount, { count: selection.total });

  function handleToggleCompare(playerId: number) {
    if (slotAId === playerId) {
      setSlotAId(slotBId);
      setSlotBId(null);
      return;
    }
    if (slotBId === playerId) {
      setSlotBId(null);
      return;
    }
    if (slotAId === null) {
      setSlotAId(playerId);
      return;
    }
    if (slotBId === null) {
      setSlotBId(playerId);
      setCompareModalOpen(true);
      return;
    }
    setSlotAId(slotBId);
    setSlotBId(playerId);
    setCompareModalOpen(true);
  }

  function handleRemoveCompare(playerId: number) {
    if (slotAId === playerId) {
      setSlotAId(slotBId);
      setSlotBId(null);
    } else if (slotBId === playerId) {
      setSlotBId(null);
    }
  }

  function handleCompareWithSold(candidateId: number) {
    if (!soldPlayer) return;
    setSlotAId(soldPlayer.id);
    setSlotBId(candidateId);
    setCompareModalOpen(true);
  }

  return (
    <div className="relative min-w-0 w-full max-w-full overflow-x-clip">
      {/* Clean Broadcast Stadium Banner */}
      <section className="bg-hero-arena border-b border-white/10 text-white">
        <Container className="py-4 md:py-6">
          <div className="flex flex-col gap-3.5 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-baseline gap-3">
              <h1 className="font-heading text-2xl font-extrabold tracking-tight text-white sm:text-3xl md:text-display">
                {copy.title}
              </h1>
              <span className="rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-xs font-bold tabular-nums text-white/85">
                {countLabel}
              </span>
            </div>

            <div className="flex flex-col gap-2.5 md:flex-row md:items-center">
              <PlayerSearch
                locale={locale}
                value={query.q}
                onChange={(nextQ) => updateQuery(withSearch(query, nextQ))}
                className="w-full md:w-60 lg:w-72"
              />

              <div className="grid grid-cols-2 gap-2 md:flex md:items-center">
                <button
                  type="button"
                  onClick={() => setReplacementModalOpen(true)}
                  className="btn-tactile-pitch inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-2.5 text-chip-name font-extrabold whitespace-nowrap transition-transform active:scale-98 outline-none focus-visible:ring-2 focus-visible:ring-white sm:h-11 sm:gap-2 sm:px-4 sm:text-sm"
                >
                  <ArrowLeftRight
                    aria-hidden="true"
                    className="size-3.5 shrink-0 sm:size-4"
                  />
                  <span>{copy.replacement.trigger}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setCompareModalOpen(true)}
                  className="btn-tactile-compare inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-2.5 text-chip-name font-extrabold whitespace-nowrap transition-transform active:scale-98 outline-none focus-visible:ring-2 focus-visible:ring-white sm:h-11 sm:gap-2 sm:px-4 sm:text-sm"
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    aria-hidden="true"
                    className="size-4 shrink-0 text-sky-bright"
                  >
                    <polygon
                      points="12,2.2 20.5,7.1 20.5,16.9 12,21.8 3.5,16.9 3.5,7.1"
                      stroke="currentColor"
                      strokeOpacity={0.45}
                      strokeWidth={1.6}
                      strokeLinejoin="round"
                    />
                    <polygon
                      points="12,4.8 18.4,8.6 16.8,15.9 12,18.4 6.2,15.3 7.3,8.3"
                      fill="currentColor"
                      fillOpacity={0.28}
                      stroke="currentColor"
                      strokeWidth={1.85}
                      strokeLinejoin="round"
                    />
                    <circle cx={12} cy={4.8} r={1.25} fill="currentColor" />
                    <circle cx={18.4} cy={8.6} r={1.25} fill="currentColor" />
                    <circle cx={6.2} cy={15.3} r={1.25} fill="currentColor" />
                  </svg>
                  <span>{copy.compare.headerTrigger}</span>
                </button>
              </div>
            </div>
          </div>
        </Container>
      </section>

      <Container className="py-5 md:py-7">
        {/* Single Clean Filter Deck (+ Active Replacement Strip when triggered) */}
        <div className="flex flex-col gap-2.5">
          {soldPlayer ? (
            <ReplacementActiveBanner
              soldPlayer={soldPlayer}
              effectiveMaxCost={effectiveMaxCost}
              bankTenths={viewer.bankTenths}
              locale={locale}
              onExit={() => updateQuery(withSellPlayer(query, null))}
            />
          ) : null}

          <PlayerFilters
            locale={locale}
            query={query}
            teams={teams}
            minBoardCost={priceBounds.min}
            maxBoardCost={priceBounds.max}
            onPositionChange={(pos) => updateQuery(withPosition(query, pos))}
            onTeamChange={(teamId) => updateQuery(withTeam(query, teamId))}
            onMaxCostChange={(maxCost) =>
              updateQuery(withMaxCost(query, maxCost))
            }
            onReset={() => updateQuery(clearPlayerFilters(query))}
          />
        </div>

        {/* Unified Stats Table Stage */}
        <div className="mt-4 min-w-0 w-full max-w-full">
          {selection.rows.length === 0 ? (
            <div className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-card px-4 py-14 text-center shadow-2xs">
              <SearchX
                aria-hidden="true"
                className="size-9 text-muted-foreground/50"
              />
              <h2 className="font-sans text-lg font-extrabold text-navy sm:text-xl">
                {query.q ? copy.search.noResultsHeading : copy.empty.heading}
              </h2>
              <p className="max-w-md text-xs leading-relaxed text-muted-foreground sm:text-sm">
                {query.q
                  ? format(copy.search.noResultsBody, { query: query.q })
                  : copy.empty.body}
              </p>
              <button
                type="button"
                onClick={() => updateQuery(clearPlayerFilters(query))}
                className="btn-tactile-navy mt-1 inline-flex min-h-10 cursor-pointer items-center justify-center rounded-xl px-4 py-2 text-xs font-bold text-white outline-none focus-visible:ring-2 focus-visible:ring-ring/50 sm:text-sm"
              >
                {query.q ? copy.search.clear : copy.empty.action}
              </button>
            </div>
          ) : (
            <>
              <PlayerTable
                rows={selection.rows}
                query={query}
                locale={locale}
                compareIds={compareIds}
                soldPlayer={soldPlayer}
                onSortChange={(sort) => updateQuery(toggleSort(query, sort))}
                onOpenPlayer={(id) => updateQuery({ ...query, player: id })}
                onToggleCompare={handleToggleCompare}
                onCompareWithSold={handleCompareWithSold}
              />

              <Pagination
                selection={selection}
                locale={locale}
                onPageChange={(nextPage) => {
                  updateQuery({ ...query, page: nextPage, player: null });
                  if (typeof window !== "undefined") {
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }
                }}
                className="mt-5"
              />

              <div className="mt-3 flex justify-end text-xs text-muted-foreground">
                <DataFreshness meta={meta} locale={locale} />
              </div>
            </>
          )}
        </div>
      </Container>

      {/* Floating Stadium Comparison Dock */}
      <CompareDock
        players={comparePlayers}
        locale={locale}
        onOpenModal={() => setCompareModalOpen(true)}
        onRemove={handleRemoveCompare}
        onClear={() => {
          setSlotAId(null);
          setSlotBId(null);
          setCompareModalOpen(false);
        }}
      />

      {/* Head-to-Head Dual-Slot Searchable Hexagon Comparison Modal */}
      <PlayerCompareDialog
        open={compareModalOpen}
        onOpenChange={setCompareModalOpen}
        rows={rows}
        playerA={playerA}
        playerB={playerB}
        teamFixtures={teamFixtures}
        benchmarks={benchmarks}
        locale={locale}
        onSelectSlotA={setSlotAId}
        onSelectSlotB={setSlotBId}
      />

      {/* "Sell Who -> Buy Who" Smart Replacement Picker Modal */}
      <ReplacementFinderDialog
        open={replacementModalOpen}
        onOpenChange={setReplacementModalOpen}
        rows={rows}
        squadIds={squadSet}
        bankTenths={viewer.bankTenths}
        locale={locale}
        onSelectSellPlayer={(sold) =>
          updateQuery(withSellPlayer(query, sold, viewer.bankTenths))
        }
      />

      {/* Complete Player Profile Modal */}
      <PlayerDialog
        open={activePlayer !== null}
        player={activePlayer}
        initialHistory={
          activePlayer && activePlayer.id === initialQuery.player
            ? initialHistory
            : null
        }
        teamFixtures={
          activePlayer
            ? (teamFixtures?.[activePlayer.team.id] ??
              activePlayer.nextFixtures)
            : []
        }
        inSquad={Boolean(activePlayer && squadSet.has(activePlayer.id))}
        locale={locale}
        onClose={() => updateQuery({ ...query, player: null })}
        onFindReplacements={(sold) =>
          updateQuery(withSellPlayer(query, sold, viewer.bankTenths))
        }
        onComparePlayer={handleToggleCompare}
      />
    </div>
  );
}
