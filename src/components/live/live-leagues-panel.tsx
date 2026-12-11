"use client";

import {
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
  type FormEvent,
} from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Search,
  Swords,
} from "lucide-react";
import { Popover as PopoverPrimitive } from "radix-ui";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DoctorFplSectionLoader } from "@/components/ui/doctor-fpl-loader";
import { useIsDesktop } from "@/hooks/use-media-query";
import { dirFor, type Locale } from "@/i18n/config";
import { format, getDictionary, type Dictionary } from "@/i18n/dictionaries";
import type { FplManagerClassicLeague } from "@/lib/fpl-api";
import {
  computeH2HComebackProjection,
  type EvaluatedSquadLive,
} from "@/lib/live-scoring";
import { recomputeMiniLeagueFromTick } from "@/lib/live-client-engine";
import type { LiveTickSnapshotV1 } from "@/lib/live-tick-types";
import type {
  GwTransfersReceipt,
  LiveMiniLeaguePayload,
  LiveMiniLeagueStandingItem,
  SeasonChipsSummary,
} from "@/server/services/live-rank";
import { cn } from "@/lib/utils";
import {
  fetchMiniLeagueCached,
  getCachedMiniLeague,
  getLatestLiveTick,
  getRememberedLeagueId,
  rememberLeagueId,
  updateCachedMiniLeague,
} from "./live-client-cache";
import { formatChipName, formatPointsText } from "./live-format";
import {
  RivalComparisonDialog,
  RivalDuelPanel,
} from "./rival-comparison-dialog";

const numberFormat = new Intl.NumberFormat("en-US");

type StandingsSortMode = "overall" | "gw";
type IntelTabMode = "pulse" | "ownership";
type OwnershipFilterMode = "all" | "threats" | "mine";

const LeagueStandingRow = memo(function LeagueStandingRow({
  item,
  displayRank,
  sortMode,
  isSelectedRival = false,
  copy,
  onSelect,
}: {
  item: LiveMiniLeagueStandingItem;
  displayRank: number;
  sortMode: StandingsSortMode;
  isSelectedRival?: boolean;
  copy: Dictionary["live"];
  onSelect: (item: LiveMiniLeagueStandingItem) => void;
}) {
  const chipLabel = formatChipName(item.activeChip, copy);
  const remCount = Math.max(
    0,
    item.totalScoringSlots - item.playedScoringSlots
  );
  const isLeader = displayRank === 1;

  return (
    <tr
      onClick={() => {
        if (item.squad && !item.isViewer) onSelect(item);
      }}
      className={cn(
        "live-row-cv transition-colors",
        !item.isViewer && item.squad && "cursor-pointer hover:bg-slate-50/90",
        item.isViewer && "live-viewer-row",
        isSelectedRival && !item.isViewer && "lg:bg-sky-soft/60"
      )}
    >
      {/* Rank + Live Movement */}
      <td className="w-11 px-2.5 py-2.5 sm:w-14 sm:px-3">
        <div className="flex items-center gap-1 tabular-nums">
          <span
            dir="ltr"
            className={cn(
              "font-heading text-xs font-black sm:text-sm",
              isLeader ? "text-pitch-strong" : "text-navy"
            )}
          >
            {numberFormat.format(displayRank)}
          </span>
          {sortMode === "overall" && item.leagueRankDelta > 0 ? (
            <span
              dir="ltr"
              className="live-arrow-up-light inline-flex items-center gap-0.5 rounded-full px-1 py-0.5 text-[length:var(--text-badge-micro)] font-extrabold"
            >
              <ArrowUp aria-hidden="true" className="size-2.5" />
              {item.leagueRankDelta}
            </span>
          ) : sortMode === "overall" && item.leagueRankDelta < 0 ? (
            <span
              dir="ltr"
              className="live-arrow-down-light inline-flex items-center gap-0.5 rounded-full px-1 py-0.5 text-[length:var(--text-badge-micro)] font-extrabold"
            >
              <ArrowDown aria-hidden="true" className="size-2.5" />
              {Math.abs(item.leagueRankDelta)}
            </span>
          ) : null}
        </div>
      </td>

      {/* Strictly 2-Line Balanced Team & Captain Cell */}
      <td className="min-w-0 px-1.5 py-2.5 sm:px-2.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              dir="auto"
              className="truncate text-[length:var(--text-live-body)] font-extrabold text-navy sm:text-xs"
            >
              {item.entryName || item.playerName}
            </span>
            {item.isViewer ? (
              <span className="rounded-full bg-navy px-1.5 py-0.5 text-[length:var(--text-badge-micro)] font-extrabold text-pitch">
                {copy.youBadge}
              </span>
            ) : null}
            {chipLabel ? (
              <span className="rounded-md bg-sky-soft px-1.5 py-0.5 text-[length:var(--text-badge-micro)] font-extrabold text-sky-strong">
                {chipLabel}
              </span>
            ) : null}
          </div>

          <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[length:var(--text-live-micro)] text-slate-500 tabular-nums">
            <span dir="auto" className="truncate">
              {item.playerName}
            </span>
            {item.captainName ? (
              <>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <span
                  dir="ltr"
                  className="inline-flex items-center gap-1 font-bold text-slate-700"
                >
                  <span className="inline-flex size-3.5 items-center justify-center rounded-sm bg-navy font-heading text-[length:var(--text-badge-micro)] font-black text-gold">
                    {copy.capShort}
                  </span>
                  <span className="truncate">{item.captainName}</span>
                  <span className="font-extrabold text-navy">
                    ({item.captainPoints})
                  </span>
                </span>
              </>
            ) : null}
            {remCount > 0 ? (
              <span className="rounded bg-sky-soft px-1.5 py-0.5 font-bold text-sky-strong">
                {format(copy.leagueRemainingBadge, { count: remCount })}
              </span>
            ) : null}
          </div>
        </div>
      </td>

      {/* Live GW Net Points */}
      <td className="w-12 px-1 py-2.5 text-center tabular-nums sm:w-14">
        <div className="inline-flex flex-col items-center">
          <span
            dir="ltr"
            className={cn(
              "font-heading text-xs font-extrabold sm:text-sm",
              sortMode === "gw" && isLeader
                ? "text-pitch-strong"
                : sortMode === "gw"
                  ? "font-black text-navy"
                  : "text-navy"
            )}
          >
            {item.liveNetGwPoints}
          </span>
          {item.transferHitCost > 0 ? (
            <span
              dir="ltr"
              className="text-[length:var(--text-badge-micro)] font-bold text-danger"
            >
              -{item.transferHitCost}
            </span>
          ) : null}
        </div>
      </td>

      {/* Live Total Points + Leader Gap */}
      <td className="w-15 px-1.5 py-2.5 text-end tabular-nums sm:w-20 sm:px-2.5">
        <div className="inline-flex flex-col items-end">
          <span
            dir="ltr"
            className={cn(
              "font-heading text-xs font-black sm:text-sm",
              sortMode === "overall" ? "text-navy" : "font-bold text-slate-600"
            )}
          >
            {numberFormat.format(item.liveTotalPoints)}
          </span>
          <span className="whitespace-nowrap text-[length:var(--text-live-micro)] font-semibold text-slate-400">
            {item.pointsGapToLeader === 0 ? (
              <span className="font-bold text-pitch-strong">
                {copy.gapLeader}
              </span>
            ) : (
              <span dir="ltr">{item.pointsGapToLeader}</span>
            )}
          </span>
        </div>
      </td>

      {/* Compact Duel Trigger */}
      <td className="w-10 px-2 py-2.5 text-end sm:w-12 sm:px-3">
        {!item.isViewer && item.squad ? (
          <button
            type="button"
            aria-label={format(copy.leagueDuelAria, {
              name: item.entryName || item.playerName,
            })}
            onClick={(e) => {
              e.stopPropagation();
              onSelect(item);
            }}
            className={cn(
              "inline-flex size-7.5 cursor-pointer items-center justify-center rounded-lg border transition-colors",
              isSelectedRival
                ? "border-navy bg-navy text-pitch"
                : "border-slate-200 bg-slate-50 text-navy hover:border-navy hover:bg-navy hover:text-pitch"
            )}
          >
            <Swords aria-hidden="true" className="size-3.5 shrink-0" />
          </button>
        ) : null}
      </td>
    </tr>
  );
});

export function LiveLeaguesPanel({
  leagues,
  gameweekId,
  viewerManagerId,
  viewerTeamName,
  viewerSquad,
  viewerTransfersReceipt,
  viewerSeasonChips,
  refreshVersion,
  latestTick = null,
  locale,
}: {
  leagues: readonly FplManagerClassicLeague[];
  gameweekId: number;
  viewerManagerId: number;
  viewerTeamName: string;
  viewerSquad: EvaluatedSquadLive;
  viewerTransfersReceipt: GwTransfersReceipt;
  viewerSeasonChips: SeasonChipsSummary;
  refreshVersion: number;
  latestTick?: LiveTickSnapshotV1 | null;
  locale: Locale;
}) {
  const copy = getDictionary(locale).live;
  const isDesktop = useIsDesktop();
  const [, startTransition] = useTransition();

  const defaultLeagueId =
    getRememberedLeagueId(viewerManagerId) ??
    leagues.find((l) => l.leagueType === "x")?.id ??
    leagues[0]?.id ??
    null;

  const [selectedLeagueId, setSelectedLeagueId] = useState<number | null>(
    defaultLeagueId
  );
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [leagueFilter, setLeagueFilter] = useState("");
  const deferredLeagueFilter = useDeferredValue(leagueFilter);
  const [page, setPage] = useState(1);
  const [customInput, setCustomInput] = useState("");
  const [payload, setPayload] = useState<LiveMiniLeaguePayload | null>(() => {
    if (defaultLeagueId === null) return null;
    return (
      getCachedMiniLeague({
        leagueId: defaultLeagueId,
        gameweekId,
        viewerManagerId,
        page: 1,
      })?.payload ?? null
    );
  });
  const payloadRef = useRef<LiveMiniLeaguePayload | null>(payload);
  payloadRef.current = payload;
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedRival, setSelectedRival] =
    useState<LiveMiniLeagueStandingItem | null>(null);
  const [mobileDialogOpen, setMobileDialogOpen] = useState(false);
  const [sortMode, setSortMode] = useState<StandingsSortMode>("overall");
  const [intelTab, setIntelTab] = useState<IntelTabMode>("pulse");
  const [ownFilter, setOwnFilter] = useState<OwnershipFilterMode>("all");

  const handleSelectRival = useCallback(
    (rival: LiveMiniLeagueStandingItem) => {
      setSelectedRival(rival);
      if (!isDesktop) {
        setMobileDialogOpen(true);
      }
    },
    [isDesktop]
  );

  const findRivalByEntry = useCallback(
    (entryId: number): LiveMiniLeagueStandingItem | null => {
      if (!payload) return null;
      const inStandings = payload.standings.find(
        (s) => s.entry === entryId && !s.isViewer && s.squad !== null
      );
      if (inStandings) return inStandings;
      const inHighlights = (payload.highlightRivals ?? []).find(
        (s) => s.entry === entryId && !s.isViewer && s.squad !== null
      );
      if (inHighlights) return inHighlights;
      if (
        payload.leagueLeader &&
        payload.leagueLeader.entry === entryId &&
        !payload.leagueLeader.isViewer &&
        payload.leagueLeader.squad !== null
      ) {
        return payload.leagueLeader;
      }
      if (
        payload.chaseAboveRow &&
        payload.chaseAboveRow.entry === entryId &&
        !payload.chaseAboveRow.isViewer &&
        payload.chaseAboveRow.squad !== null
      ) {
        return payload.chaseAboveRow;
      }
      return null;
    },
    [payload]
  );

  const handleSelectRivalById = useCallback(
    (entryId: number) => {
      const found = findRivalByEntry(entryId);
      if (found) handleSelectRival(found);
    },
    [findRivalByEntry, handleSelectRival]
  );

  useEffect(() => {
    const nextDefault =
      getRememberedLeagueId(viewerManagerId) ??
      leagues.find((l) => l.leagueType === "x")?.id ??
      leagues[0]?.id ??
      null;
    setSelectedLeagueId(nextDefault);
    setPage(1);
    setSortMode("overall");
  }, [viewerManagerId, leagues]);

  const fetchLeague = useCallback(
    async (
      leagueId: number,
      targetPage: number,
      targetSort: StandingsSortMode,
      options: { silent?: boolean; forceFresh?: boolean } = {}
    ) => {
      const cached = !options.forceFresh
        ? getCachedMiniLeague({
            leagueId,
            gameweekId,
            viewerManagerId,
            page: targetPage,
            sort: targetSort,
          })
        : null;

      if (cached) {
        setPayload(cached.payload);
        if (cached.isFresh) {
          setLoading(false);
          setError(null);
          return;
        }
      }

      if (!options.silent && !cached) setLoading(true);
      setError(null);

      const loaded = await fetchMiniLeagueCached({
        leagueId,
        gameweekId,
        viewerManagerId,
        page: targetPage,
        sort: targetSort,
        forceFresh: options.forceFresh,
      });

      if (loaded) {
        setPayload(loaded);
      } else if (!cached) {
        setError(copy.errorUnavailable);
      }
      if (!options.silent) setLoading(false);
    },
    [gameweekId, viewerManagerId, copy.errorUnavailable]
  );

  const isMultiPageCompleteLeague =
    payload !== null &&
    payload.league.id === selectedLeagueId &&
    payload.insights.scope === "full" &&
    (payload.league.totalPages ?? 1) > 1;
  const effectiveFetchSort: StandingsSortMode = isMultiPageCompleteLeague
    ? sortMode
    : "overall";

  useEffect(() => {
    if (selectedLeagueId === null) return;
    rememberLeagueId(viewerManagerId, selectedLeagueId);
    void fetchLeague(selectedLeagueId, page, effectiveFetchSort);
  }, [selectedLeagueId, page, effectiveFetchSort, viewerManagerId, fetchLeague]);

  useEffect(() => {
    if (refreshVersion === 0 || selectedLeagueId === null) return;

    // 1. Zero-server local recomputation (`< 5ms`) from the latest CDN `tick.json`!
    const activeTick = latestTick ?? getLatestLiveTick(gameweekId);
    const currentPayload = payloadRef.current;
    if (
      activeTick &&
      currentPayload &&
      currentPayload.league.id === selectedLeagueId
    ) {
      const recomputed = recomputeMiniLeagueFromTick({
        prev: currentPayload,
        tick: activeTick,
        viewerManagerId,
      });
      if (recomputed) {
        setPayload(recomputed);
        updateCachedMiniLeague(
          {
            leagueId: selectedLeagueId,
            gameweekId,
            viewerManagerId,
            page,
            sort: effectiveFetchSort,
          },
          recomputed
        );
        return;
      }
    }

    // 2. Polite fallback for multi-page complete leagues (`51..250` members):
    // NEVER send `forceFresh: true` on routine live ticks (keeps Redis/FPL safe!).
    void fetchLeague(selectedLeagueId, page, effectiveFetchSort, {
      silent: true,
      forceFresh: false,
    });
  }, [
    refreshVersion,
    latestTick,
    selectedLeagueId,
    gameweekId,
    viewerManagerId,
    page,
    effectiveFetchSort,
    fetchLeague,
  ]);

  const activeLeagueMeta = useMemo(
    () => leagues.find((l) => l.id === selectedLeagueId) ?? null,
    [leagues, selectedLeagueId]
  );

  const filteredLeagues = useMemo(() => {
    const q = deferredLeagueFilter.trim().toLowerCase();
    const list = q
      ? leagues.filter((l) => l.name.toLowerCase().includes(q))
      : leagues;
    return {
      privateLeagues: list.filter((l) => l.leagueType === "x"),
      globalLeagues: list.filter((l) => l.leagueType !== "x"),
    };
  }, [leagues, deferredLeagueFilter]);

  const chaseTarget = useMemo(() => {
    if (!payload || payload.standings.length === 0) return null;
    const viewerIdx = payload.standings.findIndex((s) => s.isViewer);
    const viewerRow =
      viewerIdx !== -1
        ? payload.standings[viewerIdx]!
        : payload.pinnedViewerRow;
    const leaderRow = payload.leagueLeader ?? payload.standings[0]!;
    if (!viewerRow) return null;

    const aboveRow =
      payload.chaseAboveRow ??
      (viewerIdx > 0 && payload.league.sortMode === "overall"
        ? payload.standings[viewerIdx - 1]!
        : null);
    const runnerUpRow =
      viewerRow.liveLeagueRank === 1 &&
      payload.league.sortMode === "overall" &&
      payload.league.page === 1 &&
      payload.standings.length > 1
        ? payload.standings[1]!
        : null;

    const focusRival =
      viewerRow.liveLeagueRank === 1 ? runnerUpRow : aboveRow;
    const liveProjection =
      focusRival?.squad
        ? computeH2HComebackProjection(
            viewerSquad,
            focusRival.squad,
            "league",
            viewerRow.liveTotalPoints - focusRival.liveTotalPoints
          )
        : null;

    return {
      viewerRow,
      leaderRow,
      aboveRow,
      runnerUpRow,
      liveProjection,
      isLeader: viewerRow.liveLeagueRank === 1,
    };
  }, [payload, viewerSquad]);

  // Auto-select closest rival ONLY on Desktop where the Docked Duel Panel is visible
  useEffect(() => {
    if (!isDesktop) return;
    if (!payload || payload.standings.length === 0) {
      setSelectedRival(null);
      return;
    }
    const preferred =
      (chaseTarget?.aboveRow?.squad ? chaseTarget.aboveRow : null) ??
      (chaseTarget?.runnerUpRow?.squad ? chaseTarget.runnerUpRow : null) ??
      payload.standings.find((s) => !s.isViewer && s.squad !== null) ??
      null;
    setSelectedRival(preferred);
  }, [isDesktop, payload, chaseTarget]);

  const canSortByGw = payload?.insights.scope === "full";
  const effectiveSortMode: StandingsSortMode = canSortByGw
    ? sortMode
    : "overall";

  const displayedStandings = useMemo(() => {
    if (!payload) return [];
    if (effectiveSortMode === "overall") {
      return payload.standings.map((item) => ({
        item,
        displayRank: item.liveLeagueRank,
      }));
    }
    if (payload.league.sortMode === "gw") {
      const pageOffset = (payload.league.page - 1) * 50;
      return payload.standings.map((item, idx) => ({
        item,
        displayRank: item.gwLeagueRank ?? pageOffset + idx + 1,
      }));
    }
    const byGw = [...payload.standings].sort(
      (a, b) =>
        b.liveNetGwPoints - a.liveNetGwPoints ||
        b.liveTotalPoints - a.liveTotalPoints
    );
    let prevPts: number | null = null;
    let rank = 1;
    return byGw.map((item, idx) => {
      if (prevPts === null || item.liveNetGwPoints < prevPts) {
        rank = idx + 1;
        prevPts = item.liveNetGwPoints;
      }
      return { item, displayRank: item.gwLeagueRank ?? rank };
    });
  }, [payload, effectiveSortMode]);

  const ownershipCounts = useMemo(() => {
    const list = payload?.insights.leagueOwnership ?? [];
    return {
      all: list.length,
      threats: list.filter((p) => p.isThreat).length,
      mine: list.filter((p) => p.viewerMultiplier > 0).length,
    };
  }, [payload]);

  const filteredOwnership = useMemo(() => {
    const list = payload?.insights.leagueOwnership ?? [];
    if (ownFilter === "threats") return list.filter((p) => p.isThreat);
    if (ownFilter === "mine") return list.filter((p) => p.viewerMultiplier > 0);
    return list;
  }, [payload, ownFilter]);

  const onSubmitCustomLeague = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = customInput.replace(/\D+/g, "");
    if (!cleaned) return;
    const parsed = Number(cleaned);
    if (Number.isInteger(parsed) && parsed > 0) {
      setSelectedLeagueId(parsed);
      setPage(1);
      setSortMode("overall");
      setCustomInput("");
      setDropdownOpen(false);
    }
  };

  const renderLeagueOption = (league: FplManagerClassicLeague) => {
    const isSelected = league.id === selectedLeagueId;
    const rankDelta =
      league.entryLastRank && league.entryRank
        ? league.entryLastRank - league.entryRank
        : 0;

    return (
      <button
        key={league.id}
        type="button"
        onClick={() => {
          setSelectedLeagueId(league.id);
          setPage(1);
          setSortMode("overall");
          setDropdownOpen(false);
        }}
        className={cn(
          "flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-xl px-3 py-2 text-start transition-colors",
          isSelected
            ? "bg-pitch-soft font-extrabold text-navy"
            : "text-navy hover:bg-slate-50"
        )}
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            {isSelected ? (
              <Check
                aria-hidden="true"
                className="size-3.5 shrink-0 text-pitch-strong"
              />
            ) : null}
            <span
              dir="auto"
              className="truncate text-[length:var(--text-live-body)] font-bold text-navy"
            >
              {league.name}
            </span>
          </div>
          {league.rankCount ? (
            <p className="mt-0.5 text-[length:var(--text-live-micro)] text-slate-500 tabular-nums">
              {format(copy.leagueMembersCount, {
                count: numberFormat.format(league.rankCount),
              })}
            </p>
          ) : null}
        </div>

        {league.entryRank ? (
          <div
            dir="ltr"
            className="flex shrink-0 items-center gap-1 text-[length:var(--text-live-micro)] font-extrabold tabular-nums"
          >
            <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-navy">
              #{numberFormat.format(league.entryRank)}
            </span>
            {rankDelta > 0 ? (
              <ArrowUp
                aria-hidden="true"
                className="size-3 text-pitch-strong"
              />
            ) : rankDelta < 0 ? (
              <ArrowDown aria-hidden="true" className="size-3 text-danger" />
            ) : null}
          </div>
        ) : null}
      </button>
    );
  };

  const liveViewerRank =
    chaseTarget?.viewerRow.liveLeagueRank ?? activeLeagueMeta?.entryRank ?? null;
  const insightsScope = payload?.insights.scope ?? "full";
  const showLeagueAvg =
    !loading &&
    payload !== null &&
    (insightsScope === "full" ||
      (insightsScope === "global_overall" &&
        payload.insights.officialOverall?.averageScore !== null));
  const leagueAvg = showLeagueAvg
    ? payload.insights.leagueAvgGwPoints
    : null;
  const leagueAvgLabel =
    insightsScope === "global_overall"
      ? copy.leagueAvgOverallLabel
      : copy.leagueAvgLabel;
  const formatCompactCount = (count: number) => {
    if (count >= 1_000_000) {
      return format(copy.leagueOfficialChipCountM, {
        val: (count / 1_000_000).toFixed(1).replace(/\.0$/, ""),
      });
    }
    if (count >= 1_000) {
      return format(copy.leagueOfficialChipCountK, {
        val: (count / 1_000).toFixed(1).replace(/\.0$/, ""),
      });
    }
    return numberFormat.format(count);
  };
  const viewerVsAvg =
    leagueAvg !== null && chaseTarget
      ? Math.round((chaseTarget.viewerRow.liveNetGwPoints - leagueAvg) * 10) / 10
      : null;

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start lg:gap-5">
      <div className="space-y-3.5 lg:col-span-6">
        {/* Compact Broadcast League Selector & Instant Avg Strip */}
        <section className="rounded-2xl border border-slate-200/90 bg-white px-3.5 py-2.5 shadow-xs">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <span
                aria-hidden="true"
                className="h-5 w-1 shrink-0 rounded-full bg-pitch-strong"
              />

              <PopoverPrimitive.Root
                open={dropdownOpen}
                onOpenChange={setDropdownOpen}
              >
                <PopoverPrimitive.Trigger asChild>
                  <button
                    type="button"
                    aria-expanded={dropdownOpen}
                    aria-label={copy.leagueDropdownLabel}
                    className="flex min-h-9 min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-1.5 text-start transition-colors hover:border-navy/35 hover:bg-white focus-visible:ring-2 focus-visible:ring-navy/30 focus-visible:outline-none sm:max-w-sm"
                  >
                    <span
                      dir="auto"
                      className="min-w-0 flex-1 truncate text-xs font-extrabold text-navy sm:text-sm"
                    >
                      {activeLeagueMeta?.name ??
                        payload?.league.name ??
                        copy.leaguesEmpty}
                    </span>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {liveViewerRank ? (
                        <span
                          dir="ltr"
                          className="rounded-lg bg-navy px-2 py-0.5 font-heading text-[length:var(--text-live-micro)] font-black text-pitch tabular-nums"
                        >
                          #{numberFormat.format(liveViewerRank)}
                        </span>
                      ) : null}
                      <ChevronDown
                        aria-hidden="true"
                        className={cn(
                          "size-4 text-slate-500 transition-transform",
                          dropdownOpen && "rotate-180"
                        )}
                      />
                    </div>
                  </button>
                </PopoverPrimitive.Trigger>

                <PopoverPrimitive.Portal>
                  <PopoverPrimitive.Content
                    dir={dirFor(locale)}
                    align="start"
                    sideOffset={6}
                    collisionPadding={12}
                    className="z-50 w-[var(--radix-popover-trigger-width)] min-w-72 overflow-hidden rounded-2xl border border-slate-200 bg-white p-2 shadow-xl"
                  >
                    {leagues.length > 5 ? (
                      <div className="relative mb-2">
                        <Search
                          aria-hidden="true"
                          className="pointer-events-none absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-slate-400"
                        />
                        <Input
                          value={leagueFilter}
                          onChange={(e) => setLeagueFilter(e.target.value)}
                          placeholder={copy.leagueSearchPlaceholder}
                          aria-label={copy.leagueSearchPlaceholder}
                          className="h-8 rounded-xl ps-8 text-xs"
                        />
                      </div>
                    ) : null}

                    <div className="max-h-[var(--live-dropdown-max-h)] space-y-2 overflow-y-auto pe-0.5">
                      {filteredLeagues.privateLeagues.length > 0 ? (
                        <div>
                          <p className="px-2.5 py-1 text-[length:var(--text-live-micro)] font-extrabold text-slate-400">
                            {copy.leaguesPrivateGroup}
                          </p>
                          <div className="space-y-0.5">
                            {filteredLeagues.privateLeagues.map(
                              renderLeagueOption
                            )}
                          </div>
                        </div>
                      ) : null}

                      {filteredLeagues.globalLeagues.length > 0 ? (
                        <div>
                          <p className="px-2.5 py-1 text-[length:var(--text-live-micro)] font-extrabold text-slate-400">
                            {copy.leaguesGlobalGroup}
                          </p>
                          <div className="space-y-0.5">
                            {filteredLeagues.globalLeagues.map(
                              renderLeagueOption
                            )}
                          </div>
                        </div>
                      ) : null}
                    </div>

                    <form
                      onSubmit={onSubmitCustomLeague}
                      className="mt-2 flex items-center gap-1.5 border-t border-slate-100 pt-2"
                    >
                      <Input
                        value={customInput}
                        onChange={(e) => setCustomInput(e.target.value)}
                        placeholder={copy.leaguesCustomPlaceholder}
                        aria-label={copy.leaguesCustomAria}
                        className="h-8 flex-1 rounded-lg text-xs"
                      />
                      <Button
                        type="submit"
                        size="sm"
                        variant="outline"
                        className="h-8 px-3 text-xs font-bold"
                      >
                        {copy.leaguesLoadBtn}
                      </Button>
                    </form>
                  </PopoverPrimitive.Content>
                </PopoverPrimitive.Portal>
              </PopoverPrimitive.Root>
            </div>

            {/* Instant League Average & Pagination */}
            <div className="flex flex-wrap items-center justify-between gap-2 ps-3 sm:justify-end sm:ps-0">
              {leagueAvg !== null ? (
                <div className="inline-flex items-center gap-1.5 rounded-xl bg-slate-50 px-2.5 py-1 text-[length:var(--text-live-micro)] font-bold text-slate-500 tabular-nums">
                  <span>{leagueAvgLabel}</span>
                  <span
                    dir="ltr"
                    className="font-heading text-xs font-black text-navy"
                  >
                    {Number.isInteger(leagueAvg)
                      ? leagueAvg
                      : leagueAvg.toFixed(1)}
                  </span>
                  {viewerVsAvg !== null && Math.abs(viewerVsAvg) >= 0.5 ? (
                    <span
                      dir="ltr"
                      className={cn(
                        "rounded-md px-1.5 py-0.5 font-heading text-[length:var(--text-badge-micro)] font-extrabold",
                        viewerVsAvg > 0
                          ? "live-arrow-up-light"
                          : "live-arrow-down-light"
                      )}
                    >
                      {viewerVsAvg > 0
                        ? `+${viewerVsAvg.toFixed(1)}`
                        : viewerVsAvg.toFixed(1)}
                    </span>
                  ) : null}
                </div>
              ) : null}

              {payload && (page > 1 || payload.league.hasNext) ? (
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="h-7 gap-0.5 px-2 text-[length:var(--text-live-micro)]"
                  >
                    <ChevronLeft
                      aria-hidden="true"
                      className="size-3 rtl:rotate-180"
                    />
                    <span>{copy.prevPage}</span>
                  </Button>
                  <span className="px-1 text-[length:var(--text-live-micro)] font-bold text-slate-600 tabular-nums">
                    {format(copy.pageIndicator, { page })}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!payload.league.hasNext}
                    onClick={() => setPage((p) => p + 1)}
                    className="h-7 gap-0.5 px-2 text-[length:var(--text-live-micro)]"
                  >
                    <span>{copy.nextPage}</span>
                    <ChevronRight
                      aria-hidden="true"
                      className="size-3 rtl:rotate-180"
                    />
                  </Button>
                </div>
              ) : null}
            </div>
          </div>
        </section>

        {/* PRIORITY #1 ABOVE THE FOLD: Live Standings Card + Integrated Target Chase */}
        <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
          {/* Standings Header + Overall / This GW Sort Toggle */}
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-3.5 py-2.5">
            <div className="flex items-center gap-2">
              <h2 className="font-sans text-sm font-extrabold tracking-tight text-navy sm:text-base">
                {copy.leagueStandingsTitle}
              </h2>
              {payload ? (
                <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[length:var(--text-live-micro)] font-bold text-slate-500 tabular-nums">
                  {format(copy.leagueMembersCount, {
                    count: numberFormat.format(
                      payload.league.totalMembers ??
                        activeLeagueMeta?.rankCount ??
                        payload.standings.length
                    ),
                  })}
                </span>
              ) : null}
            </div>

            {canSortByGw ? (
              <div className="inline-flex rounded-xl bg-slate-100 p-0.5">
                <button
                  type="button"
                  onClick={() =>
                    startTransition(() => {
                      setSortMode("overall");
                      if (isMultiPageCompleteLeague) setPage(1);
                    })
                  }
                  className={cn(
                    "h-7 cursor-pointer rounded-lg px-2.5 text-[length:var(--text-live-micro)] font-extrabold whitespace-nowrap transition-colors",
                    effectiveSortMode === "overall"
                      ? "bg-navy text-pitch shadow-2xs"
                      : "text-slate-600 hover:text-navy"
                  )}
                >
                  {copy.leagueSortOverall}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    startTransition(() => {
                      setSortMode("gw");
                      if (isMultiPageCompleteLeague) setPage(1);
                    })
                  }
                  className={cn(
                    "h-7 cursor-pointer rounded-lg px-2.5 text-[length:var(--text-live-micro)] font-extrabold whitespace-nowrap transition-colors",
                    effectiveSortMode === "gw"
                      ? "bg-navy text-pitch shadow-2xs"
                      : "text-slate-600 hover:text-navy"
                  )}
                >
                  {copy.leagueSortGw}
                </button>
              </div>
            ) : null}
          </div>

          {/* Integrated Single-Row Target Chase Banner */}
          {!loading && payload && chaseTarget ? (
            chaseTarget.isLeader ? (
              <div className="flex items-center justify-between gap-2 border-b border-pitch/25 bg-pitch-soft/65 px-3.5 py-2">
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-pitch-strong">
                    {copy.leagueChaseYouLead}
                  </p>
                  {chaseTarget.runnerUpRow ? (
                    <p className="mt-0.5 text-[length:var(--text-live-micro)] font-semibold text-navy/80 tabular-nums">
                      {format(copy.leagueChaseLeadBy, {
                        pts: formatPointsText(
                          Math.max(
                            0,
                            chaseTarget.viewerRow.liveTotalPoints -
                              chaseTarget.runnerUpRow.liveTotalPoints
                          ),
                          copy
                        ),
                        name:
                          chaseTarget.runnerUpRow.entryName ||
                          chaseTarget.runnerUpRow.playerName,
                      })}
                    </p>
                  ) : null}
                </div>
                {chaseTarget.runnerUpRow?.squad ? (
                  <button
                    type="button"
                    onClick={() => handleSelectRival(chaseTarget.runnerUpRow!)}
                    className="inline-flex h-7.5 shrink-0 cursor-pointer items-center gap-1 rounded-xl bg-navy px-2.5 text-[length:var(--text-live-micro)] font-extrabold text-pitch transition-opacity hover:opacity-90"
                  >
                    <Swords aria-hidden="true" className="size-3" />
                    <span>{copy.leagueChaseWatchSecond}</span>
                  </button>
                ) : null}
              </div>
            ) : chaseTarget.aboveRow ? (
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/85 px-3.5 py-2">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs tabular-nums">
                    <span className="font-extrabold text-pitch-strong">
                      {copy.leagueChaseNextTarget}
                    </span>
                    <span
                      dir="ltr"
                      className="inline-block font-heading font-black text-navy"
                    >
                      #{chaseTarget.aboveRow.liveLeagueRank}
                    </span>
                    <span
                      dir="auto"
                      className="truncate font-extrabold text-navy"
                    >
                      {chaseTarget.aboveRow.entryName ||
                        chaseTarget.aboveRow.playerName}
                    </span>
                    <span aria-hidden="true" className="text-slate-300">
                      ·
                    </span>
                    <span className="font-extrabold text-navy">
                      {format(copy.leagueChaseBehindBy, {
                        pts: formatPointsText(
                          Math.max(
                            0,
                            chaseTarget.aboveRow.liveTotalPoints -
                              chaseTarget.viewerRow.liveTotalPoints
                          ),
                          copy
                        ),
                      })}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[length:var(--text-live-micro)] font-semibold text-slate-500 tabular-nums">
                    {chaseTarget.leaderRow.entry !==
                    chaseTarget.aboveRow.entry ? (
                      <span>
                        {format(copy.leagueChaseOffTop, {
                          pts: formatPointsText(
                            Math.abs(chaseTarget.viewerRow.pointsGapToLeader),
                            copy
                          ),
                        })}
                      </span>
                    ) : null}
                    {chaseTarget.liveProjection &&
                    !chaseTarget.liveProjection.isSettled ? (
                      <span className="font-bold text-sky-strong">
                        {format(copy.leagueChaseLiveChance, {
                          pct: chaseTarget.liveProjection.winProbabilityPct,
                        })}
                      </span>
                    ) : null}
                  </div>
                </div>

                {chaseTarget.aboveRow.squad ? (
                  <button
                    type="button"
                    onClick={() => handleSelectRival(chaseTarget.aboveRow!)}
                    className="inline-flex h-7.5 shrink-0 cursor-pointer items-center gap-1 rounded-xl bg-navy px-2.5 text-[length:var(--text-live-micro)] font-extrabold text-pitch transition-opacity hover:opacity-90"
                  >
                    <Swords aria-hidden="true" className="size-3" />
                    <span>{copy.leaguePulseDuelCta}</span>
                  </button>
                ) : null}
              </div>
            ) : null
          ) : null}

          {/* Standings Table Body */}
          {loading ? (
            <DoctorFplSectionLoader locale={locale} scene="leagues" />
          ) : error ? (
            <div className="p-6 text-center text-xs font-medium text-danger">
              {error}
            </div>
          ) : payload ? (
            <div>
              {payload.pinnedViewerRow ? (
                <div className="border-b-2 border-pitch/35">
                  <div className="bg-pitch-soft/80 px-3.5 py-1 text-[length:var(--text-live-micro)] font-extrabold text-pitch-strong">
                    {copy.pinnedYourRankLabel}
                  </div>
                  <table className="w-full border-collapse">
                    <tbody>
                      <LeagueStandingRow
                        item={payload.pinnedViewerRow}
                        displayRank={payload.pinnedViewerRow.liveLeagueRank}
                        sortMode="overall"
                        copy={copy}
                        onSelect={handleSelectRival}
                      />
                    </tbody>
                  </table>
                </div>
              ) : null}

              <table className="w-full border-collapse">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/75 text-[length:var(--text-live-micro)] font-extrabold text-slate-500">
                    <th className="w-11 px-2.5 py-2 text-start sm:w-14 sm:px-3">
                      {copy.colRank}
                    </th>
                    <th className="px-1.5 py-2 text-start sm:px-2.5">
                      {copy.colManager}
                    </th>
                    <th className="w-12 px-1 py-2 text-center sm:w-14">
                      {copy.colGwNet}
                    </th>
                    <th className="w-15 px-1.5 py-2 text-end sm:w-20 sm:px-2.5">
                      {copy.colTotal}
                    </th>
                    <th className="w-10 px-2 py-2 sm:w-12 sm:px-3">
                      <span className="sr-only">{copy.leagueDuelBtn}</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {displayedStandings.map(({ item, displayRank }) => (
                    <LeagueStandingRow
                      key={item.entry}
                      item={item}
                      displayRank={displayRank}
                      sortMode={effectiveSortMode}
                      isSelectedRival={selectedRival?.entry === item.entry}
                      copy={copy}
                      onSelect={handleSelectRival}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </section>

        {/* PRIORITY #2 BELOW THE TABLE: 100%-Exact Official Overall Summary OR Complete Mini-League Insights */}
        {!loading &&
        payload &&
        insightsScope === "global_overall" &&
        payload.insights.officialOverall ? (
          <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
              <div className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="h-4.5 w-1 shrink-0 rounded-full bg-pitch-strong"
                />
                <h3 className="font-sans text-sm font-extrabold tracking-tight text-navy sm:text-base">
                  {copy.leagueOfficialSummaryTitle}
                </h3>
              </div>
              <span className="rounded-lg bg-navy/8 px-2 py-0.5 text-[length:var(--text-badge-micro)] font-extrabold text-navy">
                {copy.leagueOfficialBadge}
              </span>
            </div>

            <div className="divide-y divide-slate-100">
              {/* 2x2 Official FPL GW Highlights */}
              <div className="grid grid-cols-1 divide-y divide-slate-100 sm:grid-cols-2 sm:divide-y-0">
                {/* 1. Official GW Top Scorer */}
                {payload.insights.gwAwards.gwKing ? (
                  <div
                    onClick={() => {
                      const king = payload.insights.gwAwards.gwKing;
                      if (king && !king.isViewer) {
                        handleSelectRivalById(king.entry);
                      }
                    }}
                    className={cn(
                      "flex items-center justify-between gap-2.5 border-b border-slate-100 px-4 py-3 sm:border-e",
                      !payload.insights.gwAwards.gwKing.isViewer &&
                        findRivalByEntry(
                          payload.insights.gwAwards.gwKing.entry
                        ) !== null &&
                        "cursor-pointer transition-colors hover:bg-slate-50/70"
                    )}
                  >
                    <div className="min-w-0">
                      <p className="text-[length:var(--text-live-micro)] font-extrabold text-pitch-strong">
                        {copy.leagueAwardGwKing}
                      </p>
                      <p
                        dir="auto"
                        className="mt-0.5 truncate text-xs font-extrabold text-navy"
                      >
                        {payload.insights.gwAwards.gwKing.teamName}
                      </p>
                      <p
                        dir="auto"
                        className="truncate text-[length:var(--text-live-micro)] text-slate-500"
                      >
                        {payload.insights.gwAwards.gwKing.managerName}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-xl bg-pitch-soft px-2.5 py-1 font-heading text-xs font-black text-pitch-strong tabular-nums">
                      {formatPointsText(
                        payload.insights.gwAwards.gwKing.gwPoints,
                        copy
                      )}
                    </span>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2.5 border-b border-slate-100 px-4 py-3 sm:border-e">
                    <div className="min-w-0">
                      <p className="text-[length:var(--text-live-micro)] font-extrabold text-pitch-strong">
                        {copy.leagueAwardGwKing}
                      </p>
                      <p className="mt-0.5 text-xs font-semibold text-slate-500">
                        {copy.leagueAwardGwKingPending}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-xl bg-slate-100 px-2.5 py-1 font-heading text-xs font-black text-slate-400">
                      —
                    </span>
                  </div>
                )}

                {/* 2. Official Top GW Player */}
                {payload.insights.officialOverall.topPlayer ? (
                  <div className="flex items-center justify-between gap-2.5 border-b border-slate-100 px-4 py-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div className="live-trio-portrait-stage relative flex size-9 shrink-0 items-end justify-center overflow-hidden rounded-full">
                        <PlayerImage
                          code={
                            payload.insights.officialOverall.topPlayer.player
                              .code
                          }
                          alt={
                            payload.insights.officialOverall.topPlayer.player
                              .webName
                          }
                          size={110}
                          className="size-full object-cover object-top"
                        />
                      </div>
                      <div className="min-w-0">
                        <p className="text-[length:var(--text-live-micro)] font-extrabold text-gold-strong">
                          {copy.leagueOfficialTopPlayer}
                        </p>
                        <div className="mt-0.5 flex items-center gap-1.5">
                          <TeamBadge
                            code={
                              payload.insights.officialOverall.topPlayer.player
                                .teamCode
                            }
                            shortName={
                              payload.insights.officialOverall.topPlayer.player
                                .teamShort
                            }
                            className="size-3.5 shrink-0"
                          />
                          <p
                            dir="ltr"
                            className="truncate text-xs font-extrabold text-navy"
                          >
                            {
                              payload.insights.officialOverall.topPlayer.player
                                .webName
                            }
                          </p>
                        </div>
                      </div>
                    </div>
                    <span className="shrink-0 rounded-xl bg-gold-soft px-2.5 py-1 font-heading text-xs font-black text-gold-strong tabular-nums">
                      {formatPointsText(
                        payload.insights.officialOverall.topPlayer.points,
                        copy
                      )}
                    </span>
                  </div>
                ) : null}

                {/* 3. Official Most Captained */}
                {payload.insights.officialOverall.mostCaptained ? (
                  <div className="flex items-center justify-between gap-2.5 px-4 py-3 sm:border-e sm:border-slate-100">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div className="live-trio-portrait-stage relative flex size-9 shrink-0 items-end justify-center overflow-hidden rounded-full">
                        <PlayerImage
                          code={
                            payload.insights.officialOverall.mostCaptained
                              .player.code
                          }
                          alt={
                            payload.insights.officialOverall.mostCaptained
                              .player.webName
                          }
                          size={110}
                          className="size-full object-cover object-top"
                        />
                      </div>
                      <div className="min-w-0">
                        <p className="text-[length:var(--text-live-micro)] font-extrabold text-sky-strong">
                          {copy.leagueOfficialMostCap}
                        </p>
                        <div className="mt-0.5 flex items-center gap-1.5">
                          <TeamBadge
                            code={
                              payload.insights.officialOverall.mostCaptained
                                .player.teamCode
                            }
                            shortName={
                              payload.insights.officialOverall.mostCaptained
                                .player.teamShort
                            }
                            className="size-3.5 shrink-0"
                          />
                          <p
                            dir="ltr"
                            className="truncate text-xs font-extrabold text-navy"
                          >
                            {
                              payload.insights.officialOverall.mostCaptained
                                .player.webName
                            }
                          </p>
                          {payload.insights.officialOverall.mostCaptained
                            .isYourCaptain ? (
                            <span className="rounded bg-navy px-1.5 py-0.5 text-[length:var(--text-badge-micro)] font-extrabold text-pitch">
                              {copy.capPulseYourBadge}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </div>
                    <span className="shrink-0 rounded-xl bg-sky-soft px-2.5 py-1 font-heading text-xs font-black text-sky-strong tabular-nums">
                      {formatPointsText(
                        payload.insights.officialOverall.mostCaptained
                          .doubledPoints,
                        copy
                      )}
                    </span>
                  </div>
                ) : null}

                {/* 4. Official GW Transfers & Most Transferred In */}
                {payload.insights.officialOverall.transfersMade !== null ? (
                  <div className="flex items-center justify-between gap-2.5 px-4 py-3">
                    <div className="min-w-0">
                      <p className="text-[length:var(--text-live-micro)] font-extrabold text-slate-500">
                        {copy.leagueOfficialTransfers}
                      </p>
                      <p className="mt-0.5 font-heading text-sm font-black text-navy tabular-nums">
                        {formatCompactCount(
                          payload.insights.officialOverall.transfersMade
                        )}
                      </p>
                      {payload.insights.officialOverall.mostTransferredIn ? (
                        <p className="truncate text-[length:var(--text-live-micro)] font-semibold text-slate-500">
                          {format(copy.leagueOfficialMostBought, {
                            name: payload.insights.officialOverall
                              .mostTransferredIn.player.webName,
                          })}
                        </p>
                      ) : null}
                    </div>
                    {payload.insights.officialOverall.mostTransferredIn ? (
                      <div className="live-trio-portrait-stage relative flex size-9 shrink-0 items-end justify-center overflow-hidden rounded-full">
                        <PlayerImage
                          code={
                            payload.insights.officialOverall.mostTransferredIn
                              .player.code
                          }
                          alt={
                            payload.insights.officialOverall.mostTransferredIn
                              .player.webName
                          }
                          size={110}
                          className="size-full object-cover object-top"
                        />
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>

              {/* Official Chips Played (% + exact thousands count side-by-side) */}
              {payload.insights.officialOverall.chipsPlayed.length > 0 ? (
                <div className="px-4 py-3.5">
                  <p className="mb-2.5 text-[length:var(--text-live-micro)] font-extrabold text-slate-500">
                    {copy.leagueOfficialChipsTitle}
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {payload.insights.officialOverall.chipsPlayed.map((item) => (
                      <div
                        key={item.chip}
                        className="flex flex-col gap-1 rounded-xl border border-slate-200/90 bg-slate-50/75 px-3 py-2 tabular-nums"
                      >
                        <span className="truncate text-xs font-extrabold text-navy">
                          {formatChipName(item.chip, copy) ?? item.chip}
                        </span>
                        <div className="flex flex-wrap items-baseline gap-1.5">
                          <span
                            dir="ltr"
                            className="font-heading text-xs font-black text-pitch-strong"
                          >
                            {item.percent.toFixed(1)}%
                          </span>
                          <span
                            aria-hidden="true"
                            className="text-[length:var(--text-live-micro)] text-slate-300"
                          >
                            ·
                          </span>
                          <span className="text-[length:var(--text-live-micro)] font-bold text-slate-600">
                            {formatCompactCount(item.count)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          </section>
        ) : !loading &&
          payload &&
          insightsScope === "full" &&
          payload.insights.sampleSize > 0 ? (
          <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
            {/* Insights Header + 2-Tab Switcher */}
            <div className="flex flex-col gap-2.5 border-b border-slate-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="h-4.5 w-1 shrink-0 rounded-full bg-pitch-strong"
                />
                <h3 className="font-sans text-sm font-extrabold tracking-tight text-navy sm:text-base">
                  {copy.leagueIntelTitle}
                </h3>
              </div>

              <div className="grid grid-cols-2 rounded-xl bg-slate-100 p-0.5 sm:inline-flex sm:shrink-0">
                <button
                  type="button"
                  onClick={() => startTransition(() => setIntelTab("pulse"))}
                  className={cn(
                    "h-8 cursor-pointer rounded-lg px-3 text-[length:var(--text-live-sub)] font-extrabold whitespace-nowrap transition-colors",
                    intelTab === "pulse"
                      ? "bg-navy text-pitch shadow-2xs"
                      : "text-slate-600 hover:text-navy"
                  )}
                >
                  {copy.leagueTabPulse}
                </button>
                <button
                  type="button"
                  onClick={() => startTransition(() => setIntelTab("ownership"))}
                  className={cn(
                    "h-8 cursor-pointer rounded-lg px-3 text-[length:var(--text-live-sub)] font-extrabold whitespace-nowrap transition-colors",
                    intelTab === "ownership"
                      ? "bg-navy text-pitch shadow-2xs"
                      : "text-slate-600 hover:text-navy"
                  )}
                >
                  {copy.leagueTabOwnership}
                </button>
              </div>
            </div>

            {intelTab === "pulse" ? (
              <div className="divide-y divide-slate-100">
                {/* A. Exclusive League GW Highlights (2x2 Broadcast Grid) */}
                <div className="grid grid-cols-1 divide-y divide-slate-100 sm:grid-cols-2 sm:divide-y-0">
                  {/* Highlight 1: GW Top Scorer */}
                  {payload.insights.gwAwards.gwKing ? (
                    <div
                      onClick={() => {
                        const king = payload.insights.gwAwards.gwKing;
                        if (king && !king.isViewer) {
                          handleSelectRivalById(king.entry);
                        }
                      }}
                      className={cn(
                        "flex items-center justify-between gap-2.5 border-b border-slate-100 px-4 py-3 sm:border-e",
                        !payload.insights.gwAwards.gwKing.isViewer &&
                          findRivalByEntry(
                            payload.insights.gwAwards.gwKing.entry
                          ) !== null &&
                          "cursor-pointer transition-colors hover:bg-slate-50/70"
                      )}
                    >
                      <div className="min-w-0">
                        <p className="text-[length:var(--text-live-micro)] font-extrabold text-pitch-strong">
                          {copy.leagueAwardGwKing}
                        </p>
                        <p
                          dir="auto"
                          className="mt-0.5 truncate text-xs font-extrabold text-navy"
                        >
                          {payload.insights.gwAwards.gwKing.teamName}
                        </p>
                        <p
                          dir="auto"
                          className="truncate text-[length:var(--text-live-micro)] text-slate-500"
                        >
                          {payload.insights.gwAwards.gwKing.managerName}
                        </p>
                      </div>
                      <span className="shrink-0 rounded-xl bg-pitch-soft px-2.5 py-1 font-heading text-xs font-black text-pitch-strong tabular-nums">
                        {formatPointsText(
                          payload.insights.gwAwards.gwKing.gwPoints,
                          copy
                        )}
                      </span>
                    </div>
                  ) : null}

                  {/* Highlight 2: Your Secret Weapon (or League Threat fallback) */}
                  {payload.insights.uniqueViewerDifferential ? (
                    <div className="flex items-center justify-between gap-2.5 border-b border-slate-100 px-4 py-3">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <div className="live-trio-portrait-stage relative flex size-9 shrink-0 items-end justify-center overflow-hidden rounded-full">
                          <PlayerImage
                            code={
                              payload.insights.uniqueViewerDifferential.player
                                .code
                            }
                            alt={
                              payload.insights.uniqueViewerDifferential.player
                                .webName
                            }
                            size={110}
                            className="size-full object-cover object-top"
                          />
                        </div>
                        <div className="min-w-0">
                          <p className="text-[length:var(--text-live-micro)] font-extrabold text-pitch-strong">
                            {copy.leagueAwardSecretWeapon}
                          </p>
                          <p
                            dir="ltr"
                            className="mt-0.5 truncate text-xs font-extrabold text-navy"
                          >
                            {
                              payload.insights.uniqueViewerDifferential.player
                                .webName
                            }
                          </p>
                          <p className="text-[length:var(--text-live-micro)] font-semibold text-slate-500">
                            {payload.insights.uniqueViewerDifferential
                              .ownerCount === 1
                              ? copy.leagueAwardOnlyYou
                              : format(copy.leagueAwardOwnedInLeague, {
                                  pct: payload.insights.uniqueViewerDifferential
                                    .leagueOwnershipPct,
                                })}
                          </p>
                        </div>
                      </div>
                      <span className="shrink-0 rounded-xl bg-pitch-soft px-2.5 py-1 font-heading text-xs font-black text-pitch-strong tabular-nums">
                        {formatPointsText(
                          payload.insights.uniqueViewerDifferential.rawPoints,
                          copy
                        )}
                      </span>
                    </div>
                  ) : payload.insights.biggestLeagueThreat ? (
                    <div className="flex items-center justify-between gap-2.5 border-b border-slate-100 px-4 py-3">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <div className="live-trio-portrait-stage relative flex size-9 shrink-0 items-end justify-center overflow-hidden rounded-full">
                          <PlayerImage
                            code={
                              payload.insights.biggestLeagueThreat.player.code
                            }
                            alt={
                              payload.insights.biggestLeagueThreat.player
                                .webName
                            }
                            size={110}
                            className="size-full object-cover object-top"
                          />
                        </div>
                        <div className="min-w-0">
                          <p className="text-[length:var(--text-live-micro)] font-extrabold text-danger">
                            {copy.leagueAwardTopThreat}
                          </p>
                          <p
                            dir="ltr"
                            className="mt-0.5 truncate text-xs font-extrabold text-navy"
                          >
                            {payload.insights.biggestLeagueThreat.player.webName}
                          </p>
                          <p className="text-[length:var(--text-live-micro)] font-semibold text-slate-500">
                            {format(copy.leagueAwardOwnedInLeague, {
                              pct: payload.insights.biggestLeagueThreat
                                .ownerPercent,
                            })}
                          </p>
                        </div>
                      </div>
                      <span className="shrink-0 rounded-xl bg-danger/10 px-2.5 py-1 font-heading text-xs font-black text-danger tabular-nums">
                        {formatPointsText(
                          payload.insights.biggestLeagueThreat.livePoints,
                          copy
                        )}
                      </span>
                    </div>
                  ) : null}

                  {/* Highlight 3: Biggest Climber (or Best Captain when no climbs) */}
                  {payload.insights.gwAwards.biggestClimber ? (
                    <div
                      onClick={() => {
                        const cl = payload.insights.gwAwards.biggestClimber;
                        if (cl && !cl.isViewer) handleSelectRivalById(cl.entry);
                      }}
                      className={cn(
                        "flex items-center justify-between gap-2.5 px-4 py-3 sm:border-e sm:border-slate-100",
                        !payload.insights.gwAwards.biggestClimber.isViewer &&
                          findRivalByEntry(
                            payload.insights.gwAwards.biggestClimber.entry
                          ) !== null &&
                          "cursor-pointer transition-colors hover:bg-slate-50/70"
                      )}
                    >
                      <div className="min-w-0">
                        <p className="text-[length:var(--text-live-micro)] font-extrabold text-sky-strong">
                          {copy.leagueAwardClimber}
                        </p>
                        <p
                          dir="auto"
                          className="mt-0.5 truncate text-xs font-extrabold text-navy"
                        >
                          {payload.insights.gwAwards.biggestClimber.teamName}
                        </p>
                        <p className="text-[length:var(--text-live-micro)] text-slate-500 tabular-nums">
                          <span dir="ltr" className="inline-block font-bold">
                            #{payload.insights.gwAwards.biggestClimber.newRank}
                          </span>
                        </p>
                      </div>
                      <span
                        dir="ltr"
                        className="live-arrow-up-light shrink-0 rounded-xl px-2.5 py-1 font-heading text-xs font-black tabular-nums"
                      >
                        ▲ +{payload.insights.gwAwards.biggestClimber.rankDelta}
                      </span>
                    </div>
                  ) : payload.insights.gwAwards.bestCaptain ? (
                    <div className="flex items-center justify-between gap-2.5 px-4 py-3 sm:border-e sm:border-slate-100">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <div className="live-trio-portrait-stage relative flex size-9 shrink-0 items-end justify-center overflow-hidden rounded-full">
                          <PlayerImage
                            code={
                              payload.insights.gwAwards.bestCaptain.player.code
                            }
                            alt={
                              payload.insights.gwAwards.bestCaptain.player
                                .webName
                            }
                            size={110}
                            className="size-full object-cover object-top"
                          />
                        </div>
                        <div className="min-w-0">
                          <p className="text-[length:var(--text-live-micro)] font-extrabold text-gold-strong">
                            {copy.leagueAwardBestCap}
                          </p>
                          <p
                            dir="ltr"
                            className="mt-0.5 truncate text-xs font-extrabold text-navy"
                          >
                            {
                              payload.insights.gwAwards.bestCaptain.player
                                .webName
                            }
                          </p>
                          <p className="text-[length:var(--text-live-micro)] text-slate-500 tabular-nums">
                            {format(copy.leagueAwardOwnedInLeague, {
                              pct: payload.insights.gwAwards.bestCaptain
                                .percent,
                            })}
                          </p>
                        </div>
                      </div>
                      <span className="shrink-0 rounded-xl bg-gold-soft px-2.5 py-1 font-heading text-xs font-black text-gold-strong tabular-nums">
                        {formatPointsText(
                          payload.insights.gwAwards.bestCaptain
                            .multipliedPoints,
                          copy
                        )}
                      </span>
                    </div>
                  ) : null}

                  {/* Highlight 4: Bench Pain (or League Threat when Secret Weapon took Highlight 2) */}
                  {payload.insights.gwAwards.benchPain ? (
                    <div
                      onClick={() => {
                        const bp = payload.insights.gwAwards.benchPain;
                        if (bp && !bp.isViewer) handleSelectRivalById(bp.entry);
                      }}
                      className={cn(
                        "flex items-center justify-between gap-2.5 px-4 py-3",
                        !payload.insights.gwAwards.benchPain.isViewer &&
                          findRivalByEntry(
                            payload.insights.gwAwards.benchPain.entry
                          ) !== null &&
                          "cursor-pointer transition-colors hover:bg-slate-50/70"
                      )}
                    >
                      <div className="min-w-0">
                        <p className="text-[length:var(--text-live-micro)] font-extrabold text-danger">
                          {copy.leagueAwardBenchPain}
                        </p>
                        <p
                          dir="auto"
                          className="mt-0.5 truncate text-xs font-extrabold text-navy"
                        >
                          {payload.insights.gwAwards.benchPain.teamName}
                        </p>
                        <p className="text-[length:var(--text-live-micro)] text-slate-500">
                          {format(copy.leagueAwardBenchSub, {
                            pts: formatPointsText(
                              payload.insights.gwAwards.benchPain.benchPoints,
                              copy
                            ),
                          })}
                        </p>
                      </div>
                      <span className="shrink-0 rounded-xl bg-danger/10 px-2.5 py-1 font-heading text-xs font-black text-danger tabular-nums">
                        {formatPointsText(
                          payload.insights.gwAwards.benchPain.benchPoints,
                          copy
                        )}
                      </span>
                    </div>
                  ) : payload.insights.uniqueViewerDifferential &&
                    payload.insights.biggestLeagueThreat ? (
                    <div className="flex items-center justify-between gap-2.5 px-4 py-3">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <div className="live-trio-portrait-stage relative flex size-9 shrink-0 items-end justify-center overflow-hidden rounded-full">
                          <PlayerImage
                            code={
                              payload.insights.biggestLeagueThreat.player.code
                            }
                            alt={
                              payload.insights.biggestLeagueThreat.player
                                .webName
                            }
                            size={110}
                            className="size-full object-cover object-top"
                          />
                        </div>
                        <div className="min-w-0">
                          <p className="text-[length:var(--text-live-micro)] font-extrabold text-danger">
                            {copy.leagueAwardTopThreat}
                          </p>
                          <p
                            dir="ltr"
                            className="mt-0.5 truncate text-xs font-extrabold text-navy"
                          >
                            {payload.insights.biggestLeagueThreat.player.webName}
                          </p>
                          <p className="text-[length:var(--text-live-micro)] text-slate-500">
                            {format(copy.leagueAwardOwnedInLeague, {
                              pct: payload.insights.biggestLeagueThreat
                                .ownerPercent,
                            })}
                          </p>
                        </div>
                      </div>
                      <span className="shrink-0 rounded-xl bg-danger/10 px-2.5 py-1 font-heading text-xs font-black text-danger tabular-nums">
                        {formatPointsText(
                          payload.insights.biggestLeagueThreat.livePoints,
                          copy
                        )}
                      </span>
                    </div>
                  ) : null}
                </div>

                {/* B + C: League Captains & Active Chips (Stacked mobile, Balanced 2-col desktop) */}
                <div className="grid grid-cols-1 divide-y divide-slate-100 lg:grid-cols-12 lg:divide-y-0">
                  {payload.insights.topCaptains.length > 0 ? (
                    <div className="px-4 py-3 lg:col-span-7 lg:border-e lg:border-slate-100">
                      <p className="mb-2.5 text-[length:var(--text-live-micro)] font-extrabold text-slate-500">
                        {copy.leaguePulseCaptainsTitle}
                      </p>
                      <div className="space-y-2">
                        {payload.insights.topCaptains.map((cap) => (
                          <div key={cap.player.id} className="space-y-1">
                            <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                              <div className="flex min-w-0 items-center gap-1.5">
                                <TeamBadge
                                  code={cap.player.teamCode}
                                  shortName={cap.player.teamShort}
                                  className="size-4 shrink-0"
                                />
                                <span
                                  dir="ltr"
                                  className="truncate font-extrabold text-navy"
                                >
                                  {cap.player.webName}
                                </span>
                                {cap.isYourCaptain ? (
                                  <span className="rounded bg-navy px-1.5 py-0.5 text-[length:var(--text-badge-micro)] font-extrabold text-pitch">
                                    {copy.capPulseYourBadge}
                                  </span>
                                ) : null}
                              </div>

                              <div className="flex shrink-0 items-center gap-2">
                                <span className="text-[length:var(--text-live-micro)] font-bold text-slate-500">
                                  {formatPointsText(cap.doubledPoints, copy)}
                                </span>
                                <span
                                  dir="ltr"
                                  className="font-heading text-xs font-black text-navy"
                                >
                                  {cap.percent}%
                                </span>
                              </div>
                            </div>

                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                              <div
                                className={cn(
                                  "h-full rounded-full transition-all",
                                  cap.isYourCaptain
                                    ? "bg-pitch-strong"
                                    : "bg-navy/75"
                                )}
                                style={{
                                  width: `${Math.max(4, Math.min(100, cap.percent))}%`,
                                }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  <div
                    className={cn(
                      "px-4 py-3",
                      payload.insights.topCaptains.length > 0
                        ? "lg:col-span-5"
                        : "lg:col-span-12"
                    )}
                  >
                    <p className="mb-2 text-[length:var(--text-live-micro)] font-extrabold text-slate-500">
                      {copy.leagueChipsTitle}
                    </p>
                    {payload.insights.activeChipUsers.length === 0 ? (
                      <p className="text-xs text-slate-400">
                        {copy.leaguePulseNoChips}
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {payload.insights.activeChipUsers.map((u) => {
                          const canDuelChip =
                            !u.isViewer && findRivalByEntry(u.entry) !== null;
                          return (
                            <button
                              key={`${u.entry}-${u.chip}`}
                              type="button"
                              disabled={!canDuelChip}
                              onClick={() => {
                                if (canDuelChip) handleSelectRivalById(u.entry);
                              }}
                              className={cn(
                                "inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[length:var(--text-live-micro)] tabular-nums",
                                canDuelChip &&
                                  "cursor-pointer transition-colors hover:border-navy/35 hover:bg-white"
                              )}
                            >
                              <span className="rounded-md bg-sky-soft px-1.5 py-0.5 font-extrabold text-sky-strong">
                                {formatChipName(u.chip, copy) ?? u.chip}
                              </span>
                              <span dir="auto" className="font-bold text-navy">
                                {u.teamName}
                              </span>
                              <span className="font-extrabold text-slate-500">
                                ({formatPointsText(u.gwPoints, copy)})
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              /* Tab B: Exclusive Mini-League Ownership & Threat Matrix */
              <div>
                <div className="flex flex-col gap-2 border-b border-slate-100 bg-slate-50/50 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-[length:var(--text-live-micro)] font-semibold text-slate-500">
                    {copy.leagueOwnSubtitle}
                  </p>
                  <div className="flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      onClick={() => startTransition(() => setOwnFilter("all"))}
                      className={cn(
                        "h-7 cursor-pointer rounded-lg px-2.5 text-[length:var(--text-live-micro)] font-extrabold transition-colors",
                        ownFilter === "all"
                          ? "bg-navy text-white"
                          : "bg-white text-slate-600 hover:text-navy"
                      )}
                    >
                      {copy.leagueOwnFilterAll}
                    </button>
                    <button
                      type="button"
                      onClick={() => startTransition(() => setOwnFilter("threats"))}
                      className={cn(
                        "h-7 cursor-pointer rounded-lg px-2.5 text-[length:var(--text-live-micro)] font-extrabold transition-colors",
                        ownFilter === "threats"
                          ? "bg-danger text-white"
                          : "bg-white text-danger hover:bg-danger/8"
                      )}
                    >
                      {format(copy.leagueOwnFilterThreats, {
                        count: ownershipCounts.threats,
                      })}
                    </button>
                    <button
                      type="button"
                      onClick={() => startTransition(() => setOwnFilter("mine"))}
                      className={cn(
                        "h-7 cursor-pointer rounded-lg px-2.5 text-[length:var(--text-live-micro)] font-extrabold transition-colors",
                        ownFilter === "mine"
                          ? "bg-pitch-strong text-white"
                          : "bg-white text-pitch-strong hover:bg-pitch-soft/60"
                      )}
                    >
                      {format(copy.leagueOwnFilterMine, {
                        count: ownershipCounts.mine,
                      })}
                    </button>
                  </div>
                </div>

                {filteredOwnership.length === 0 ? (
                  <p className="px-4 py-8 text-center text-xs text-slate-500">
                    {copy.leagueOwnEmptyFilter}
                  </p>
                ) : (
                  <div>
                    <div className="grid grid-cols-12 items-center gap-2 border-b border-slate-100 bg-slate-50/75 px-4 py-2 text-[length:var(--text-live-micro)] font-extrabold text-slate-500">
                      <span className="col-span-6">
                        {copy.leagueOwnColPlayer}
                      </span>
                      <span className="col-span-4 text-center">
                        {copy.leagueOwnColLeagueEo}
                      </span>
                      <span className="col-span-2 text-end">
                        {copy.leagueOwnColPts}
                      </span>
                    </div>

                    <div className="divide-y divide-slate-100">
                      {filteredOwnership.map((item) => (
                        <div
                          key={item.player.id}
                          className="grid grid-cols-12 items-center gap-2 px-4 py-2.5"
                        >
                          <div className="col-span-6 flex min-w-0 items-center gap-2">
                            <div className="live-trio-portrait-stage relative flex size-8 shrink-0 items-end justify-center overflow-hidden rounded-full">
                              <PlayerImage
                                code={item.player.code}
                                alt={item.player.webName}
                                size={110}
                                className="size-full object-cover object-top"
                              />
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1">
                                <TeamBadge
                                  code={item.player.teamCode}
                                  shortName={item.player.teamShort}
                                  className="size-3.5 shrink-0"
                                />
                                <span
                                  dir="ltr"
                                  className="truncate text-xs font-extrabold text-navy"
                                >
                                  {item.player.webName}
                                </span>
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-1">
                                {item.viewerMultiplier >= 2 ? (
                                  <span className="rounded bg-navy px-1.5 py-0.5 text-[length:var(--text-badge-micro)] font-extrabold text-pitch">
                                    {copy.leagueOwnBadgeCap}
                                  </span>
                                ) : item.isUniqueYours ? (
                                  <span className="rounded bg-pitch-soft px-1.5 py-0.5 text-[length:var(--text-badge-micro)] font-extrabold text-pitch-strong">
                                    {copy.leagueOwnBadgeUnique}
                                  </span>
                                ) : item.viewerMultiplier > 0 ? (
                                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[length:var(--text-badge-micro)] font-bold text-slate-600">
                                    {copy.leagueOwnBadgeOwned}
                                  </span>
                                ) : item.isThreat ? (
                                  <span className="rounded bg-danger/12 px-1.5 py-0.5 text-[length:var(--text-badge-micro)] font-extrabold text-danger">
                                    {copy.leagueOwnBadgeThreat}
                                  </span>
                                ) : null}
                                {item.captainPercent > 0 ? (
                                  <span className="text-[length:var(--text-badge-micro)] font-semibold text-slate-400 tabular-nums">
                                    {format(copy.capPulseCaptainedBy, {
                                      pct: item.captainPercent,
                                    })}
                                  </span>
                                ) : null}
                              </div>
                            </div>
                          </div>

                          <div className="col-span-4 flex flex-col items-center gap-1 tabular-nums">
                            <div className="flex items-baseline gap-1">
                              <span
                                dir="ltr"
                                className="font-heading text-xs font-black text-navy"
                              >
                                {item.ownerPercent}%
                              </span>
                              <span
                                dir="ltr"
                                className="text-[length:var(--text-badge-micro)] font-semibold text-slate-400"
                              >
                                ({item.ownerCount}/
                                {payload.insights.sampleSize})
                              </span>
                            </div>
                            <div className="h-1.5 w-full max-w-20 overflow-hidden rounded-full bg-slate-100">
                              <div
                                className={cn(
                                  "h-full rounded-full",
                                  item.isThreat
                                    ? "bg-danger"
                                    : item.viewerMultiplier > 0
                                      ? "bg-pitch-strong"
                                      : "bg-slate-400"
                                )}
                                style={{
                                  width: `${Math.max(6, Math.min(100, item.ownerPercent))}%`,
                                }}
                              />
                            </div>
                          </div>

                          <div className="col-span-2 text-end tabular-nums">
                            <span
                              dir="ltr"
                              className={cn(
                                "inline-block rounded-lg px-2 py-0.5 font-heading text-xs font-black",
                                item.isThreat && item.livePoints >= 5
                                  ? "bg-danger/10 text-danger"
                                  : item.viewerMultiplier > 0 &&
                                      item.livePoints >= 5
                                    ? "bg-pitch-soft text-pitch-strong"
                                    : "bg-slate-100 text-navy"
                              )}
                            >
                              {item.livePoints}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>
        ) : !loading &&
          payload &&
          insightsScope === "large_standings_only" ? (
          <p className="rounded-xl border border-slate-200/80 bg-slate-50/75 px-3.5 py-2.5 text-center text-[length:var(--text-live-micro)] font-semibold text-slate-500">
            {copy.leagueLargeInsightsNote}
          </p>
        ) : null}
      </div>

      {/* Desktop Docked 2-Tab Rival Duel Rail (mounted ONLY on Desktop lg+) */}
      {isDesktop ? (
        <aside className="lg:sticky lg:top-[var(--live-sticky-rail-top)] lg:col-span-6 lg:block">
          <div className="live-thin-scroll rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs lg:max-h-[var(--live-sticky-rail-max-h)] lg:overflow-y-auto">
            <RivalDuelPanel
              active={selectedRival !== null}
              docked
              gameweekId={gameweekId}
              viewerSquad={viewerSquad}
              viewerTeamName={viewerTeamName}
              viewerTransfersReceipt={viewerTransfersReceipt}
              viewerSeasonChips={viewerSeasonChips}
              rival={selectedRival}
              locale={locale}
            />
          </div>
        </aside>
      ) : mobileDialogOpen && selectedRival !== null ? (
        /* Mobile Modal Rival Duel (mounted ONLY when opened on < lg) */
        <RivalComparisonDialog
          open={mobileDialogOpen}
          onOpenChange={(next) => {
            setMobileDialogOpen(next);
          }}
          gameweekId={gameweekId}
          viewerSquad={viewerSquad}
          viewerTeamName={viewerTeamName}
          viewerTransfersReceipt={viewerTransfersReceipt}
          viewerSeasonChips={viewerSeasonChips}
          rival={selectedRival}
          locale={locale}
        />
      ) : null}
    </div>
  );
}
