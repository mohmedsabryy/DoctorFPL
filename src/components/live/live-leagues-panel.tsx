"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Minus,
  Search,
  Sparkles,
  Swords,
  Target,
  Users,
} from "lucide-react";
import { Popover as PopoverPrimitive } from "radix-ui";
import { TeamBadge } from "@/components/team-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { dirFor, type Locale } from "@/i18n/config";
import { format, getDictionary, type Dictionary } from "@/i18n/dictionaries";
import type { FplManagerClassicLeague } from "@/lib/fpl-api";
import type { EvaluatedSquadLive } from "@/lib/live-scoring";
import type {
  GwTransfersReceipt,
  LiveMiniLeaguePayload,
  LiveMiniLeagueStandingItem,
  SeasonChipsSummary,
} from "@/server/services/live-rank";
import { cn } from "@/lib/utils";
import { formatChipName, formatPointsText } from "./live-format";
import { RivalComparisonDialog, RivalDuelPanel } from "./rival-comparison-dialog";

const numberFormat = new Intl.NumberFormat("en-US");

function LeagueStandingRow({
  item,
  isSelectedRival = false,
  copy,
  onSelect,
}: {
  item: LiveMiniLeagueStandingItem;
  isSelectedRival?: boolean;
  copy: Dictionary["live"];
  onSelect: (item: LiveMiniLeagueStandingItem) => void;
}) {
  const chipLabel = formatChipName(item.activeChip, copy);
  const remCount = Math.max(
    0,
    item.totalScoringSlots - item.playedScoringSlots
  );

  return (
    <tr
      onClick={() => {
        if (item.squad && !item.isViewer) onSelect(item);
      }}
      className={cn(
        "transition-colors",
        !item.isViewer && item.squad && "cursor-pointer hover:bg-slate-50",
        item.isViewer && "live-viewer-row",
        isSelectedRival && !item.isViewer && "lg:bg-sky-soft/60"
      )}
    >
      {/* Rank + Live Movement Arrow */}
      <td className="w-13 px-2 py-2.5 sm:w-16 sm:px-3">
        <div className="flex items-center gap-1 tabular-nums">
          <span
            dir="ltr"
            className={cn(
              "text-[length:var(--text-live-body)] font-black",
              item.liveLeagueRank === 1 ? "text-pitch-strong" : "text-navy"
            )}
          >
            {numberFormat.format(item.liveLeagueRank)}
          </span>
          {item.leagueRankDelta > 0 ? (
            <span
              dir="ltr"
              className="live-arrow-up-light inline-flex items-center gap-0.5 rounded-full px-1 py-0.5 text-[length:var(--text-badge-micro)] font-extrabold"
            >
              <ArrowUp aria-hidden="true" className="size-2.5" />
              {item.leagueRankDelta}
            </span>
          ) : item.leagueRankDelta < 0 ? (
            <span
              dir="ltr"
              className="live-arrow-down-light inline-flex items-center gap-0.5 rounded-full px-1 py-0.5 text-[length:var(--text-badge-micro)] font-extrabold"
            >
              <ArrowDown aria-hidden="true" className="size-2.5" />
              {Math.abs(item.leagueRankDelta)}
            </span>
          ) : (
            <Minus aria-hidden="true" className="size-2.5 text-slate-300" />
          )}
        </div>
      </td>

      {/* Team, Manager, Clean Captain Tag & Remaining Status */}
      <td className="min-w-0 px-1.5 py-2.5 sm:px-2.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1">
            <span
              dir="auto"
              className="text-[length:var(--text-live-body)] font-extrabold text-navy"
            >
              {item.entryName || item.playerName}
            </span>
            {item.isViewer ? (
              <span className="rounded-full bg-navy px-1.5 py-0.5 text-[length:var(--text-badge-micro)] font-extrabold text-pitch">
                {copy.youBadge}
              </span>
            ) : null}
            {chipLabel ? (
              <span className="rounded-full bg-sky-soft px-1.5 py-0.5 text-[length:var(--text-badge-micro)] font-bold text-sky-strong">
                {chipLabel}
              </span>
            ) : null}
          </div>

          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[length:var(--text-live-micro)] text-muted-foreground tabular-nums">
            <span dir="auto">{item.playerName}</span>
            {item.captainName ? (
              <span className="font-semibold text-slate-700">
                {format(copy.leagueCapInline, {
                  name: item.captainName,
                  pts: item.captainPoints,
                })}
              </span>
            ) : null}
            <span
              className={cn(
                "rounded px-1 py-0.5 font-bold sm:hidden",
                remCount > 0
                  ? "bg-sky-soft text-sky-strong"
                  : "bg-slate-100 text-slate-500"
              )}
            >
              {remCount > 0
                ? format(copy.leagueRemainingBadge, { count: remCount })
                : `${item.playedScoringSlots}/${item.totalScoringSlots}`}
            </span>
          </div>
        </div>
      </td>

      {/* Desktop Played / Remaining */}
      <td className="hidden px-2 py-2.5 text-center tabular-nums sm:table-cell">
        <span
          className={cn(
            "inline-flex rounded-md px-1.5 py-0.5 text-[length:var(--text-live-micro)] font-bold",
            remCount > 0
              ? "bg-sky-soft text-sky-strong"
              : "bg-slate-100 text-slate-600"
          )}
        >
          {remCount > 0
            ? format(copy.leagueRemainingBadge, { count: remCount })
            : `${item.playedScoringSlots}/${item.totalScoringSlots}`}
        </span>
      </td>

      {/* Live GW Net Points */}
      <td className="w-11 px-1 py-2.5 text-center tabular-nums sm:w-14">
        <div className="inline-flex flex-col items-center">
          <span
            dir="ltr"
            className="text-[length:var(--text-live-body)] font-extrabold text-navy"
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
      <td className="w-14 px-1.5 py-2.5 text-end tabular-nums sm:w-20 sm:px-2.5">
        <div className="inline-flex flex-col items-end">
          <span
            dir="ltr"
            className="text-[length:var(--text-live-body)] font-black text-navy"
          >
            {numberFormat.format(item.liveTotalPoints)}
          </span>
          <span className="whitespace-nowrap text-[length:var(--text-live-micro)] font-semibold text-muted-foreground">
            {item.pointsGapToLeader === 0 ? (
              copy.gapLeader
            ) : (
              <span dir="ltr">{item.pointsGapToLeader}</span>
            )}
          </span>
        </div>
      </td>

      {/* Explicit Duel Action Button */}
      <td className="w-14 px-1.5 py-2.5 text-end sm:w-20 sm:px-3">
        {!item.isViewer && item.squad ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onSelect(item);
            }}
            className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border border-navy/15 bg-slate-50 px-2 text-[length:var(--text-live-micro)] font-extrabold text-navy transition-colors hover:border-navy hover:bg-navy hover:text-white"
          >
            <Swords aria-hidden="true" className="size-3 shrink-0" />
            <span className="hidden sm:inline">{copy.leagueDuelBtn}</span>
          </button>
        ) : null}
      </td>
    </tr>
  );
}

export function LiveLeaguesPanel({
  leagues,
  gameweekId,
  viewerManagerId,
  viewerTeamName,
  viewerSquad,
  viewerTransfersReceipt,
  viewerSeasonChips,
  refreshVersion,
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
  locale: Locale;
}) {
  const copy = getDictionary(locale).live;

  const defaultLeagueId =
    leagues.find((l) => l.leagueType === "x")?.id ?? leagues[0]?.id ?? null;

  const [selectedLeagueId, setSelectedLeagueId] = useState<number | null>(
    defaultLeagueId
  );
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [leagueFilter, setLeagueFilter] = useState("");
  const [page, setPage] = useState(1);
  const [customInput, setCustomInput] = useState("");
  const [payload, setPayload] = useState<LiveMiniLeaguePayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedRival, setSelectedRival] =
    useState<LiveMiniLeagueStandingItem | null>(null);
  const [mobileDialogOpen, setMobileDialogOpen] = useState(false);

  const handleSelectRival = useCallback((rival: LiveMiniLeagueStandingItem) => {
    setSelectedRival(rival);
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      setMobileDialogOpen(true);
    }
  }, []);

  useEffect(() => {
    const nextDefault =
      leagues.find((l) => l.leagueType === "x")?.id ?? leagues[0]?.id ?? null;
    setSelectedLeagueId(nextDefault);
    setPage(1);
  }, [viewerManagerId, leagues]);

  const fetchLeague = useCallback(
    async (leagueId: number, targetPage: number, silent = false) => {
      if (!silent) setLoading(true);
      setError(null);

      try {
        const res = await fetch(
          `/api/live/league?leagueId=${leagueId}&gw=${gameweekId}&viewerId=${viewerManagerId}&page=${targetPage}`,
          { cache: "no-store" }
        );
        if (!res.ok) {
          setError(copy.errorUnavailable);
          return;
        }
        const json = (await res.json()) as { data?: LiveMiniLeaguePayload };
        if (json.data) {
          setPayload(json.data);
        }
      } catch {
        setError(copy.errorUnavailable);
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [gameweekId, viewerManagerId, copy.errorUnavailable]
  );

  useEffect(() => {
    if (selectedLeagueId === null) return;
    void fetchLeague(selectedLeagueId, page, false);
  }, [selectedLeagueId, page, fetchLeague]);

  useEffect(() => {
    if (refreshVersion === 0 || selectedLeagueId === null) return;
    void fetchLeague(selectedLeagueId, page, true);
  }, [refreshVersion, selectedLeagueId, page, fetchLeague]);

  const activeLeagueMeta = useMemo(
    () => leagues.find((l) => l.id === selectedLeagueId) ?? null,
    [leagues, selectedLeagueId]
  );

  const filteredLeagues = useMemo(() => {
    const q = leagueFilter.trim().toLowerCase();
    const list = q
      ? leagues.filter((l) => l.name.toLowerCase().includes(q))
      : leagues;
    return {
      privateLeagues: list.filter((l) => l.leagueType === "x"),
      globalLeagues: list.filter((l) => l.leagueType !== "x"),
    };
  }, [leagues, leagueFilter]);

  const chaseTarget = useMemo(() => {
    if (!payload || payload.standings.length === 0) return null;
    const viewerIdx = payload.standings.findIndex((s) => s.isViewer);
    const viewerRow =
      viewerIdx !== -1
        ? payload.standings[viewerIdx]!
        : payload.pinnedViewerRow;
    const leaderRow = payload.standings[0]!;
    if (!viewerRow) return null;

    const aboveRow =
      viewerIdx > 0 ? payload.standings[viewerIdx - 1]! : null;
    return {
      viewerRow,
      leaderRow,
      aboveRow,
      isLeader: viewerRow.liveLeagueRank === 1,
    };
  }, [payload]);

  // Auto-select closest rival for the Desktop Docked Duel Panel whenever league changes
  useEffect(() => {
    if (!payload || payload.standings.length === 0) {
      setSelectedRival(null);
      return;
    }
    const preferred =
      (chaseTarget?.aboveRow?.squad ? chaseTarget.aboveRow : null) ??
      payload.standings.find((s) => !s.isViewer && s.squad !== null) ??
      null;
    setSelectedRival(preferred);
  }, [payload, chaseTarget]);

  const onSubmitCustomLeague = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = customInput.replace(/\D+/g, "");
    if (!cleaned) return;
    const parsed = Number(cleaned);
    if (Number.isInteger(parsed) && parsed > 0) {
      setSelectedLeagueId(parsed);
      setPage(1);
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
            <span dir="auto" className="text-[length:var(--text-live-body)] font-bold text-navy">
              {league.name}
            </span>
          </div>
          {league.rankCount ? (
            <p className="mt-0.5 text-[length:var(--text-live-micro)] text-muted-foreground tabular-nums">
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
              <ArrowUp aria-hidden="true" className="size-3 text-pitch-strong" />
            ) : rankDelta < 0 ? (
              <ArrowDown aria-hidden="true" className="size-3 text-danger" />
            ) : null}
          </div>
        ) : null}
      </button>
    );
  };

  const activeChipSummary = useMemo(() => {
    if (!payload) return [];
    const c = payload.insights.chipCounts;
    const list: Array<{ label: string; count: number }> = [];
    if (c.bboost > 0) list.push({ label: copy.chipBenchBoost, count: c.bboost });
    if (c.tripleCaptain > 0)
      list.push({ label: copy.chipTripleCaptain, count: c.tripleCaptain });
    if (c.freehit > 0) list.push({ label: copy.chipFreeHit, count: c.freehit });
    if (c.wildcard > 0) list.push({ label: copy.chipWildcard, count: c.wildcard });
    return list;
  }, [payload, copy]);

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start lg:gap-5">
      <div className="space-y-3 lg:col-span-7">
      {/* League Dropdown Selector Bar (Trophy-Free!) */}
      <div className="flex flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-2xs sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1">
          <span className="mb-1 block text-[length:var(--text-live-micro)] font-extrabold text-slate-500">
            {copy.leagueDropdownLabel}
          </span>

          <PopoverPrimitive.Root
            open={dropdownOpen}
            onOpenChange={setDropdownOpen}
          >
            <PopoverPrimitive.Trigger asChild>
              <button
                type="button"
                aria-expanded={dropdownOpen}
                className="flex min-h-9.5 w-full cursor-pointer items-center justify-between gap-2 rounded-xl border border-slate-300/90 bg-white px-3 py-1.5 text-start shadow-2xs transition-colors hover:border-navy/40 focus-visible:ring-2 focus-visible:ring-navy/30 focus-visible:outline-none sm:max-w-md"
              >
                <span
                  dir="auto"
                  className="min-w-0 flex-1 truncate text-[length:var(--text-live-body)] font-extrabold text-navy sm:text-sm"
                >
                  {activeLeagueMeta?.name ??
                    payload?.league.name ??
                    copy.leaguesEmpty}
                </span>

                <div className="flex shrink-0 items-center gap-2">
                  {activeLeagueMeta?.entryRank ? (
                    <span
                      dir="ltr"
                      className="rounded-lg bg-navy px-2 py-0.5 text-[length:var(--text-live-micro)] font-extrabold text-pitch tabular-nums"
                    >
                      #{numberFormat.format(activeLeagueMeta.entryRank)}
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
                        {filteredLeagues.privateLeagues.map(renderLeagueOption)}
                      </div>
                    </div>
                  ) : null}

                  {filteredLeagues.globalLeagues.length > 0 ? (
                    <div>
                      <p className="px-2.5 py-1 text-[length:var(--text-live-micro)] font-extrabold text-slate-400">
                        {copy.leaguesGlobalGroup}
                      </p>
                      <div className="space-y-0.5">
                        {filteredLeagues.globalLeagues.map(renderLeagueOption)}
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

        {payload && (page > 1 || payload.league.hasNext) ? (
          <div className="flex items-center gap-1 self-end sm:self-auto">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="h-7 gap-1 px-2 text-[length:var(--text-live-micro)]"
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
              className="h-7 gap-1 px-2 text-[length:var(--text-live-micro)]"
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

      {/* 3-Card League Pulse Intelligence Strip */}
      {!loading && payload ? (
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
          {/* Pulse 1: Rank Chase */}
          <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-2xs">
            <div className="flex items-center gap-1.5 text-[length:var(--text-live-micro)] font-extrabold text-pitch-strong">
              <Target aria-hidden="true" className="size-3.5" />
              <span>{copy.leaguePulseChaseTitle}</span>
            </div>
            {chaseTarget ? (
              chaseTarget.isLeader ? (
                <p className="mt-1.5 text-[length:var(--text-live-body)] font-extrabold text-navy">
                  {copy.leaguePulseLeaderYou}
                </p>
              ) : (
                <div className="mt-1.5 space-y-1.5">
                  {chaseTarget.aboveRow ? (
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[length:var(--text-live-sub)] font-bold text-navy tabular-nums">
                        {format(copy.leaguePulseGapAbove, {
                          pts: formatPointsText(
                            Math.max(
                              0,
                              chaseTarget.aboveRow.liveTotalPoints -
                                chaseTarget.viewerRow.liveTotalPoints
                            ),
                            copy
                          ),
                          rank: chaseTarget.aboveRow.liveLeagueRank,
                          name:
                            chaseTarget.aboveRow.entryName ||
                            chaseTarget.aboveRow.playerName,
                        })}
                      </p>
                      {chaseTarget.aboveRow.squad ? (
                        <button
                          type="button"
                          onClick={() => handleSelectRival(chaseTarget.aboveRow!)}
                          className="shrink-0 cursor-pointer rounded-lg bg-navy px-2 py-1 text-[length:var(--text-live-micro)] font-extrabold text-pitch"
                        >
                          {copy.leaguePulseDuelCta}
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                  {chaseTarget.leaderRow.entry !== chaseTarget.aboveRow?.entry ? (
                    <p className="text-[length:var(--text-live-micro)] font-semibold text-muted-foreground tabular-nums">
                      {format(copy.leaguePulseGapLeader, {
                        pts: formatPointsText(
                          Math.abs(chaseTarget.viewerRow.pointsGapToLeader),
                          copy
                        ),
                        name:
                          chaseTarget.leaderRow.entryName ||
                          chaseTarget.leaderRow.playerName,
                      })}
                    </p>
                  ) : null}
                </div>
              )
            ) : null}
          </div>

          {/* Pulse 2: League Captains */}
          <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-2xs">
            <div className="flex items-center gap-1.5 text-[length:var(--text-live-micro)] font-extrabold text-sky-strong">
              <Users aria-hidden="true" className="size-3.5" />
              <span>{copy.leaguePulseCaptainsTitle}</span>
            </div>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {payload.insights.topCaptains.slice(0, 3).map((cap) => (
                <span
                  key={cap.player.id}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[length:var(--text-live-micro)] font-bold text-navy tabular-nums"
                >
                  <TeamBadge
                    code={cap.player.teamCode}
                    shortName={cap.player.teamShort}
                    className="size-3 shrink-0"
                  />
                  <span dir="ltr">{cap.player.webName}</span>
                  <span dir="ltr" className="font-black text-sky-strong">
                    {cap.percent}%
                  </span>
                </span>
              ))}
            </div>
          </div>

          {/* Pulse 3: League Radar (Active Chips + Unique Differential) */}
          <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-2xs">
            <div className="flex items-center gap-1.5 text-[length:var(--text-live-micro)] font-extrabold text-navy">
              <Sparkles aria-hidden="true" className="size-3.5 text-gold-strong" />
              <span>{copy.leaguePulseRadarTitle}</span>
            </div>
            <div className="mt-1.5 space-y-1">
              {activeChipSummary.length > 0 ? (
                <div className="flex flex-wrap gap-1">
                  {activeChipSummary.map((ch) => (
                    <span
                      key={ch.label}
                      className="rounded-md bg-sky-soft px-1.5 py-0.5 text-[length:var(--text-live-micro)] font-extrabold text-sky-strong tabular-nums"
                    >
                      {ch.count} {ch.label}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-[length:var(--text-live-micro)] text-muted-foreground">
                  {copy.leaguePulseNoChips}
                </p>
              )}
              {payload.insights.uniqueViewerDifferential ? (
                <p className="text-[length:var(--text-live-micro)] font-bold text-pitch-strong">
                  {format(copy.leaguePulseYourDiff, {
                    name: payload.insights.uniqueViewerDifferential.player.webName,
                    pct: payload.insights.uniqueViewerDifferential.leagueOwnershipPct,
                  })}
                </p>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {/* Standings Table */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
        <div className="border-b border-slate-100 bg-slate-50/70 px-3 py-2">
          <p className="text-[length:var(--text-live-micro)] font-semibold text-muted-foreground">
            {copy.leaguesTapHint}
          </p>
        </div>

        {loading ? (
          <div className="space-y-2 p-3">
            {Array.from({ length: 6 }).map((_, idx) => (
              <Skeleton key={idx} className="h-11 w-full rounded-xl" />
            ))}
          </div>
        ) : error ? (
          <div className="p-6 text-center text-xs font-medium text-danger">
            {error}
          </div>
        ) : payload ? (
          <div>
            {payload.pinnedViewerRow ? (
              <div className="border-b-2 border-pitch/35">
                <div className="bg-pitch-soft/80 px-3 py-1 text-[length:var(--text-live-micro)] font-extrabold text-pitch-strong">
                  {copy.pinnedYourRankLabel}
                </div>
                <table className="w-full border-collapse">
                  <tbody>
                    <LeagueStandingRow
                      item={payload.pinnedViewerRow}
                      copy={copy}
                      onSelect={handleSelectRival}
                    />
                  </tbody>
                </table>
              </div>
            ) : null}

            <table className="w-full border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/90 text-[length:var(--text-live-micro)] font-extrabold text-slate-500">
                  <th className="w-13 px-2 py-2 text-start sm:w-16 sm:px-3">
                    {copy.colRank}
                  </th>
                  <th className="px-1.5 py-2 text-start sm:px-2.5">
                    {copy.colManager}
                  </th>
                  <th className="hidden px-2 py-2 text-center sm:table-cell">
                    {copy.leagueColPlayedShort}
                  </th>
                  <th className="w-11 px-1 py-2 text-center sm:w-14">
                    {copy.colGwNet}
                  </th>
                  <th className="w-14 px-1.5 py-2 text-end sm:w-20 sm:px-2.5">
                    {copy.colTotal}
                  </th>
                  <th className="w-14 px-1.5 py-2 text-end sm:w-20 sm:px-3">
                    {copy.leagueDuelBtn}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {payload.standings.map((item) => (
                  <LeagueStandingRow
                    key={item.entry}
                    item={item}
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
      </div>

      {/* Desktop Docked 3-Room Rival Duel Rail */}
      <aside className="hidden lg:sticky lg:top-28 lg:col-span-5 lg:block">
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs">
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

      {/* Mobile Modal Rival Duel (< lg) */}
      <RivalComparisonDialog
        open={mobileDialogOpen && selectedRival !== null}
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
    </div>
  );
}
