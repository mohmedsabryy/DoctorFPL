"use client";

import { useMemo, useState } from "react";
import {
  ArrowLeftRight,
  ArrowRight,
  Check,
  ChevronDown,
  Minus,
  Plus,
  Search,
  SearchX,
  Sparkles,
  X,
} from "lucide-react";
import { Popover as PopoverPrimitive } from "radix-ui";
import { PlayerImage } from "@/components/player-image";
import { PlayerBadges } from "@/components/players/player-badges";
import { PositionBadge } from "@/components/players/position-badge";
import { TeamBadge } from "@/components/team-badge";
import { dirFor, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import {
  FPL_FINAL_GW,
  getPlayerGwXpts,
  getPlayerHorizonXpts,
} from "@/lib/planner-engine";
import type {
  PlannerDataset,
  PlannerPlayer,
  ResolvedPlannerGwState,
  SmartTransferSuggestion,
} from "@/lib/planner-types";
import { FPL_MAX_PER_CLUB, type FplPositionId } from "@/lib/fpl-rules";
import {
  normalizeSearchToken,
  playerArabicFallback,
} from "@/lib/player-names";
import { cn } from "@/lib/utils";

export type MarketTab = "players" | "smart";
type MarketSort =
  | "gwXpts"
  | "next5Xpts"
  | "totalPts"
  | "form"
  | "own"
  | "transfersIn"
  | "transfersOut"
  | "price";

function formatCompactCount(count: number): string {
  const abs = Math.abs(count);
  if (abs >= 1_000_000) return `${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${Math.round(abs / 1_000)}k`;
  return String(abs);
}

type MarketStatLabels = {
  colLabelXpts: string;
  colLabel5Gw: string;
  colLabelPts: string;
  colLabelForm: string;
  colLabelOwn: string;
  colLabelBought: string;
  colLabelSold: string;
};

function resolveRowSortColumn(
  sortBy: MarketSort,
  row: PlannerPlayer,
  rowGwXpts: number,
  row5Xpts: number,
  labels: MarketStatLabels
): { statVal: string; statLabel: string; statColor: string } {
  if (sortBy === "next5Xpts") {
    return {
      statVal: row5Xpts.toFixed(1),
      statLabel: labels.colLabel5Gw,
      statColor: "text-pitch-strong",
    };
  }
  if (sortBy === "totalPts") {
    return {
      statVal: String(row.totalPoints),
      statLabel: labels.colLabelPts,
      statColor: "text-navy",
    };
  }
  if (sortBy === "form") {
    return {
      statVal: (row.form ?? 0).toFixed(1),
      statLabel: labels.colLabelForm,
      statColor: "text-navy",
    };
  }
  if (sortBy === "own") {
    return {
      statVal: `${(row.selectedByPercent ?? 0).toFixed(1)}%`,
      statLabel: labels.colLabelOwn,
      statColor: "text-navy",
    };
  }
  if (sortBy === "transfersIn") {
    return {
      statVal: `+${formatCompactCount(row.transfersInEvent ?? 0)}`,
      statLabel: labels.colLabelBought,
      statColor: "text-pitch-strong",
    };
  }
  if (sortBy === "transfersOut") {
    return {
      statVal: `-${formatCompactCount(row.transfersOutEvent ?? 0)}`,
      statLabel: labels.colLabelSold,
      statColor: "text-danger",
    };
  }
  return {
    statVal: rowGwXpts.toFixed(1),
    statLabel: labels.colLabelXpts,
    statColor: "text-pitch-strong",
  };
}

function isOwnSubLabelSort(sortBy: MarketSort): boolean {
  return sortBy === "gwXpts" || sortBy === "price";
}

const QUICK_PRICE_STEPS = [45, 55, 65, 80] as const;

const FDR_PILL_CLASSES: Record<number, string> = {
  1: "bg-fdr-1 text-white",
  2: "bg-fdr-2 text-navy",
  3: "bg-fdr-3 text-navy",
  4: "bg-fdr-4 text-white",
  5: "bg-fdr-5 text-white",
};

export function PlannerMarketDock({
  locale,
  dataset,
  gwState,
  smartSuggestions,
  activeTab,
  onTabChange,
  replacingPlayerId,
  addingPosId,
  onCancelContext,
  onExecuteSwap,
  onExecuteAddEmpty,
  onOpenPlayerDossier,
  inModal = false,
}: {
  locale: Locale;
  dataset: PlannerDataset;
  gwState: ResolvedPlannerGwState;
  smartSuggestions: ReadonlyArray<SmartTransferSuggestion>;
  activeTab: MarketTab;
  onTabChange: (tab: MarketTab) => void;
  replacingPlayerId: number | null;
  addingPosId: FplPositionId | null;
  onCancelContext: () => void;
  onExecuteSwap: (outId: number, inId: number) => void;
  onExecuteAddEmpty: (inId: number) => void;
  onOpenPlayerDossier: (playerId: number) => void;
  inModal?: boolean;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.planner.market;
  const playersCopy = dictionary.players;
  const homeCode = dictionary.fdr.table.homeSuffix;
  const awayCode = dictionary.fdr.table.awaySuffix;

  const [search, setSearch] = useState("");
  const [posFilter, setPosFilter] = useState<number | null>(null);
  const [teamFilter, setTeamFilter] = useState<number | null>(null);
  const [maxCostTenths, setMaxCostTenths] = useState<number | null>(null);
  const [affordableOnly, setAffordableOnly] = useState(false);
  const [sortBy, setSortBy] = useState<MarketSort>("gwXpts");
  const [pendingBuyCandidate, setPendingBuyCandidate] =
    useState<PlannerPlayer | null>(null);

  const [clubPopoverOpen, setClubPopoverOpen] = useState(false);
  const [pricePopoverOpen, setPricePopoverOpen] = useState(false);
  const [sortPopoverOpen, setSortPopoverOpen] = useState(false);

  const gw = gwState.gameweekId;

  const { minBoardCost, maxBoardCost } = useMemo(() => {
    let min = 38;
    let max = 155;
    for (const p of dataset.players) {
      if (p.nowCost > 0 && p.nowCost < min) min = p.nowCost;
      if (p.nowCost > max) max = p.nowCost;
    }
    return { minBoardCost: min, maxBoardCost: max };
  }, [dataset.players]);

  const sliderValue =
    maxCostTenths !== null && maxCostTenths < maxBoardCost
      ? Math.max(minBoardCost, maxCostTenths)
      : maxBoardCost;
  const isPriceFiltered =
    maxCostTenths !== null && maxCostTenths < maxBoardCost;

  const applySliderTenths = (nextTenths: number) => {
    const clamped = Math.min(maxBoardCost, Math.max(minBoardCost, nextTenths));
    setMaxCostTenths(clamped >= maxBoardCost ? null : clamped);
  };

  const selectedTeam = useMemo(
    () =>
      teamFilter !== null
        ? (dataset.teams.find((t) => t.id === teamFilter) ?? null)
        : null,
    [teamFilter, dataset.teams]
  );

  const replacingNode = useMemo(
    () =>
      replacingPlayerId
        ? (gwState.squad.find((s) => s.player.id === replacingPlayerId) ?? null)
        : null,
    [replacingPlayerId, gwState.squad]
  );

  const effectivePosFilter =
    replacingNode?.player.position.id ?? addingPosId ?? posFilter;

  const effectiveMaxBudgetTenths = useMemo(() => {
    if (replacingNode) {
      return replacingNode.sellingPrice + Math.max(0, gwState.bankTenths);
    }
    if (addingPosId !== null) {
      return Math.max(0, gwState.bankTenths);
    }
    return null;
  }, [replacingNode, addingPosId, gwState.bankTenths]);

  const squadIdsSet = useMemo(
    () => new Set(gwState.squad.map((s) => s.player.id)),
    [gwState.squad]
  );

  const clubCounts = useMemo(() => {
    const map = new Map<number, number>();
    for (const s of gwState.squad) {
      map.set(s.player.team.id, (map.get(s.player.team.id) ?? 0) + 1);
    }
    return map;
  }, [gwState.squad]);

  const maxSellByPos = useMemo(() => {
    const map: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
    for (const s of gwState.squad) {
      const pId = s.player.position.id;
      if (s.sellingPrice > (map[pId] ?? 0)) {
        map[pId] = s.sellingPrice;
      }
    }
    return map;
  }, [gwState.squad]);

  const filteredPlayers = useMemo(() => {
    const token = normalizeSearchToken(search);
    const arClubs = dictionary.settings.clubs as Record<string, string>;

    const matched = dataset.players.filter((row) => {
      if (effectivePosFilter !== null && row.position.id !== effectivePosFilter) {
        return false;
      }
      if (teamFilter !== null && row.team.id !== teamFilter) {
        return false;
      }
      if (isPriceFiltered && maxCostTenths !== null && row.nowCost > maxCostTenths) {
        return false;
      }
      if (affordableOnly) {
        const cap =
          effectiveMaxBudgetTenths !== null
            ? effectiveMaxBudgetTenths
            : (maxSellByPos[row.position.id] ?? 0) +
              Math.max(0, gwState.bankTenths);
        if (row.nowCost > cap) return false;
      }
      if (token) {
        const hay = [
          row.webName,
          row.firstName,
          row.secondName,
          row.webNameAr,
          playerArabicFallback(row.webName, row.webNameAr),
          row.team.name,
          row.team.shortName,
          arClubs[row.team.shortName],
        ]
          .filter((v): v is string => typeof v === "string" && v.length > 0)
          .map(normalizeSearchToken)
          .join(" ");
        if (!hay.includes(token)) return false;
      }
      return true;
    });

    matched.sort((a, b) => {
      if (sortBy === "gwXpts") {
        return (
          getPlayerGwXpts(b, gw) - getPlayerGwXpts(a, gw) ||
          getPlayerHorizonXpts(b, gw, 5) - getPlayerHorizonXpts(a, gw, 5)
        );
      }
      if (sortBy === "next5Xpts") {
        return (
          getPlayerHorizonXpts(b, gw, 5) - getPlayerHorizonXpts(a, gw, 5) ||
          b.totalPoints - a.totalPoints
        );
      }
      if (sortBy === "totalPts") {
        return (
          b.totalPoints - a.totalPoints ||
          getPlayerGwXpts(b, gw) - getPlayerGwXpts(a, gw)
        );
      }
      if (sortBy === "form") {
        return (b.form ?? 0) - (a.form ?? 0) || b.totalPoints - a.totalPoints;
      }
      if (sortBy === "own") {
        return (
          (b.selectedByPercent ?? 0) - (a.selectedByPercent ?? 0) ||
          b.totalPoints - a.totalPoints
        );
      }
      if (sortBy === "transfersIn") {
        return (
          (b.transfersInEvent ?? 0) - (a.transfersInEvent ?? 0) ||
          b.totalPoints - a.totalPoints
        );
      }
      if (sortBy === "transfersOut") {
        return (
          (b.transfersOutEvent ?? 0) - (a.transfersOutEvent ?? 0) ||
          b.totalPoints - a.totalPoints
        );
      }
      return b.nowCost - a.nowCost || b.totalPoints - a.totalPoints;
    });

    return matched.slice(0, 60);
  }, [
    dataset.players,
    effectivePosFilter,
    teamFilter,
    isPriceFiltered,
    maxCostTenths,
    affordableOnly,
    effectiveMaxBudgetTenths,
    maxSellByPos,
    gwState.bankTenths,
    search,
    dictionary.settings.clubs,
    sortBy,
    gw,
  ]);

  const handleSelectCandidate = (candidate: PlannerPlayer) => {
    if (replacingNode) {
      onExecuteSwap(replacingNode.player.id, candidate.id);
      return;
    }

    const pos = candidate.position.id as FplPositionId;
    if ((gwState.emptySlotsByPos[pos] ?? 0) > 0) {
      onExecuteAddEmpty(candidate.id);
      return;
    }

    setPendingBuyCandidate(candidate);
  };

  const posLabelMap = playersCopy.positions.full as Record<number, string>;

  const sortOptions: Array<{ id: MarketSort; label: string }> = [
    { id: "gwXpts", label: format(copy.sortGwXpts, { gw }) },
    { id: "next5Xpts", label: copy.sortNext5Xpts },
    { id: "totalPts", label: copy.sortTotalPts },
    { id: "form", label: copy.sortForm },
    { id: "own", label: copy.sortOwn },
    { id: "transfersIn", label: copy.sortTransfersIn },
    { id: "transfersOut", label: copy.sortTransfersOut },
    { id: "price", label: copy.sortPrice },
  ];
  const activeSortLabel =
    sortOptions.find((opt) => opt.id === sortBy)?.label ??
    format(copy.sortGwXpts, { gw });

  const hasContextBanner =
    activeTab === "players" &&
    (replacingNode !== null ||
      addingPosId !== null ||
      pendingBuyCandidate !== null);

  return (
    <div
      className={cn(
        "flex flex-col overflow-hidden bg-card",
        inModal
          ? "min-h-0 flex-1"
          : "planner-hud-shell rounded-2xl lg:max-h-[var(--planner-market-h)]"
      )}
    >
      {/* Desktop 2-Mode Header (`Players` | `Smart Transfers`); Hidden in Mobile Dedicated Sheets */}
      {!inModal || hasContextBanner ? (
        <div className="shrink-0 border-b border-border bg-slate-50/90 p-2.5">
          {!inModal ? (
            <div className="fdr-segmented-track grid grid-cols-2 gap-1 rounded-xl p-1">
              {(
                [
                  { id: "players", label: copy.tabPlayers },
                  { id: "smart", label: copy.tabSmart },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={activeTab === tab.id}
                  onClick={() => {
                    setPendingBuyCandidate(null);
                    onTabChange(tab.id);
                  }}
                  className={cn(
                    "min-h-9 cursor-pointer rounded-lg px-2 py-1 text-center text-xs font-extrabold transition-all",
                    activeTab === tab.id
                      ? "fdr-pill-active"
                      : "text-navy/75 hover:text-navy"
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          ) : null}

          {/* Active Context Banner (Replacing Player or Filling Empty Slot) */}
          {activeTab === "players" && (replacingNode || addingPosId !== null) ? (
            <div
              className={cn(
                "bg-replacement-banner flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs text-white",
                !inModal && "mt-2"
              )}
            >
              <span className="min-w-0 truncate font-bold">
                {replacingNode
                  ? format(copy.replacingBanner, {
                      name: replacingNode.player.webName,
                      budget: ((effectiveMaxBudgetTenths ?? 0) / 10).toFixed(1),
                    })
                  : format(copy.addingPosBanner, {
                      pos: posLabelMap[addingPosId!] ?? playersCopy.filters.mid,
                      budget: ((effectiveMaxBudgetTenths ?? 0) / 10).toFixed(1),
                    })}
              </span>
              <button
                type="button"
                onClick={onCancelContext}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md bg-white/15 px-2 py-0.5 text-chip-gw font-bold text-white hover:bg-white/25"
              >
                <X aria-hidden="true" className="size-3" />
                <span>{copy.cancelReplace}</span>
              </button>
            </div>
          ) : null}

          {/* Inline "Who leaves for Candidate?" Quick Selector */}
          {activeTab === "players" && pendingBuyCandidate ? (
            <div
              className={cn(
                "rounded-xl border border-sky-strong/35 bg-sky-soft p-2.5 text-xs",
                (!inModal || replacingNode || addingPosId !== null) && "mt-2"
              )}
            >
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span dir="ltr" className="font-extrabold text-navy">
                  + {pendingBuyCandidate.webName} (
                  {format(dictionary.planner.hud.bankValue, {
                    value: (pendingBuyCandidate.nowCost / 10).toFixed(1),
                  })}
                  )
                </span>
                <button
                  type="button"
                  aria-label={dictionary.common.close}
                  onClick={() => setPendingBuyCandidate(null)}
                  className="inline-flex size-6 cursor-pointer items-center justify-center rounded-md text-navy/70 hover:bg-white"
                >
                  <X aria-hidden="true" className="size-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-1 gap-1">
                {gwState.squad
                  .filter(
                    (s) =>
                      s.player.position.id === pendingBuyCandidate.position.id
                  )
                  .map((s) => {
                    const clubAfter =
                      (clubCounts.get(pendingBuyCandidate.team.id) ?? 0) -
                      (s.player.team.id === pendingBuyCandidate.team.id ? 1 : 0);
                    const clubBlocked = clubAfter >= FPL_MAX_PER_CLUB;
                    const bankAfter =
                      gwState.bankTenths +
                      s.sellingPrice -
                      pendingBuyCandidate.nowCost;

                    return (
                      <button
                        key={s.player.id}
                        type="button"
                        disabled={clubBlocked}
                        onClick={() => {
                          onExecuteSwap(s.player.id, pendingBuyCandidate.id);
                          setPendingBuyCandidate(null);
                        }}
                        className="flex cursor-pointer items-center justify-between rounded-lg border border-border bg-card px-2.5 py-1.5 text-start transition-colors hover:border-pitch-strong disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        <span className="flex items-center gap-1.5 font-bold text-navy">
                          <TeamBadge
                            code={s.player.team.code}
                            shortName={s.player.team.shortName}
                            className="size-3.5 shrink-0"
                          />
                          <span dir="ltr">{s.player.webName}</span>
                        </span>
                        <span
                          dir="ltr"
                          className={cn(
                            "font-heading font-extrabold tabular-nums",
                            bankAfter < 0 ? "text-danger" : "text-pitch-strong"
                          )}
                        >
                          {format(dictionary.planner.hud.bankValue, {
                            value: (s.sellingPrice / 10).toFixed(1),
                          })}{" "}
                          →{" "}
                          {format(dictionary.planner.hud.bankValue, {
                            value: (bankAfter / 10).toFixed(1),
                          })}
                        </span>
                      </button>
                    );
                  })}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* VIEW 1: PLAYERS SCOUT & TRANSFER MARKET */}
      {activeTab === "players" ? (
        <>
          <div className="shrink-0 space-y-2 border-b border-border p-2.5">
            {/* Search Input */}
            <div className="relative">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={copy.searchPlaceholder}
                autoComplete="off"
                className="h-9 w-full rounded-xl border border-input bg-slate-50 ps-9 pe-8 text-xs font-medium text-navy placeholder:text-muted-foreground focus-visible:border-sky-strong focus-visible:bg-white focus-visible:outline-none"
              />
              {search ? (
                <button
                  type="button"
                  aria-label={playersCopy.search.clear}
                  onClick={() => setSearch("")}
                  className="absolute inset-y-0 end-0 inline-flex w-8 cursor-pointer items-center justify-center text-muted-foreground hover:text-navy"
                >
                  <X aria-hidden="true" className="size-3.5" />
                </button>
              ) : null}
            </div>

            {/* Position Segmented Bar */}
            {!replacingNode && addingPosId === null ? (
              <div className="grid grid-cols-5 gap-1">
                {(
                  [
                    { id: null, label: playersCopy.filters.allPositions },
                    { id: 1, label: playersCopy.filters.gkp },
                    { id: 2, label: playersCopy.filters.def },
                    { id: 3, label: playersCopy.filters.mid },
                    { id: 4, label: playersCopy.filters.fwd },
                  ] as const
                ).map((item) => {
                  const active = posFilter === item.id;
                  return (
                    <button
                      key={String(item.id)}
                      type="button"
                      onClick={() => setPosFilter(item.id)}
                      className={cn(
                        "h-8 cursor-pointer rounded-lg border text-chip-name font-bold transition-colors",
                        active
                          ? "border-navy bg-navy text-white"
                          : "border-border bg-card text-navy/80 hover:bg-muted"
                      )}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            ) : null}

            {/* Single-Line 4-Control Filter Bar (Zero Wrapping at Any Price) */}
            <div className="flex flex-nowrap items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {/* 1. Official 20-Club Crest Grid Popover (No Native Select) */}
              <PopoverPrimitive.Root
                open={clubPopoverOpen}
                onOpenChange={setClubPopoverOpen}
              >
                <PopoverPrimitive.Trigger asChild>
                  <button
                    type="button"
                    aria-label={playersCopy.filters.teamLabel}
                    className={cn(
                      "inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-lg border px-2 text-chip-gw font-bold whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50 sm:text-chip-name",
                      selectedTeam
                        ? "border-navy bg-navy/8 text-navy"
                        : "border-border bg-card text-navy/85 hover:bg-muted"
                    )}
                  >
                    {selectedTeam ? (
                      <>
                        <TeamBadge
                          code={selectedTeam.code}
                          shortName={selectedTeam.shortName}
                          className="size-4 shrink-0"
                        />
                        <span dir="ltr" className="font-extrabold">
                          {selectedTeam.shortName}
                        </span>
                      </>
                    ) : (
                      <span>{playersCopy.filters.allTeams}</span>
                    )}
                    <ChevronDown
                      aria-hidden="true"
                      className={cn(
                        "size-3 shrink-0 text-muted-foreground transition-transform",
                        clubPopoverOpen && "rotate-180"
                      )}
                    />
                  </button>
                </PopoverPrimitive.Trigger>

                <PopoverPrimitive.Portal>
                  <PopoverPrimitive.Content
                    dir={dirFor(locale)}
                    align="start"
                    sideOffset={6}
                    collisionPadding={12}
                    className="z-50 w-72 rounded-2xl border border-border bg-card p-2.5 text-navy shadow-xl outline-none"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setTeamFilter(null);
                        setClubPopoverOpen(false);
                      }}
                      className={cn(
                        "mb-2 flex h-8 w-full cursor-pointer items-center justify-between rounded-lg px-2.5 text-xs font-bold transition-colors",
                        selectedTeam === null
                          ? "bg-navy text-white"
                          : "bg-muted/50 text-navy hover:bg-muted"
                      )}
                    >
                      <span>{playersCopy.filters.allTeams}</span>
                      {selectedTeam === null ? (
                        <Check aria-hidden="true" className="size-3.5 text-pitch" />
                      ) : null}
                    </button>

                    <div className="grid grid-cols-4 gap-1">
                      {dataset.teams.map((team) => {
                        const active = teamFilter === team.id;
                        return (
                          <button
                            key={team.id}
                            type="button"
                            onClick={() => {
                              setTeamFilter(team.id);
                              setClubPopoverOpen(false);
                            }}
                            className={cn(
                              "flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border py-1.5 transition-all",
                              active
                                ? "border-navy bg-navy text-white shadow-2xs"
                                : "border-transparent bg-slate-50/70 text-navy hover:border-border hover:bg-muted/70"
                            )}
                          >
                            <TeamBadge
                              code={team.code}
                              shortName={team.shortName}
                              className="size-5 shrink-0"
                            />
                            <span
                              dir="ltr"
                              className="font-heading text-chip-gw font-extrabold leading-none"
                            >
                              {team.shortName}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </PopoverPrimitive.Content>
                </PopoverPrimitive.Portal>
              </PopoverPrimitive.Root>

              {/* 2. Interactive Price Slider Popover (`±£0.1m`) */}
              <PopoverPrimitive.Root
                open={pricePopoverOpen}
                onOpenChange={setPricePopoverOpen}
              >
                <PopoverPrimitive.Trigger asChild>
                  <button
                    type="button"
                    aria-label={playersCopy.budget.label}
                    className={cn(
                      "inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-lg border px-2 text-chip-gw font-bold whitespace-nowrap tabular-nums transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50 sm:text-chip-name",
                      isPriceFiltered
                        ? "border-navy bg-navy/8 text-navy"
                        : "border-border bg-card text-navy/85 hover:bg-muted"
                    )}
                  >
                    <span dir={isPriceFiltered ? "ltr" : "auto"}>
                      {isPriceFiltered
                        ? format(copy.priceButtonActive, {
                            value: (sliderValue / 10).toFixed(1),
                          })
                        : copy.priceButtonAll}
                    </span>
                    <ChevronDown
                      aria-hidden="true"
                      className={cn(
                        "size-3 shrink-0 text-muted-foreground transition-transform",
                        pricePopoverOpen && "rotate-180"
                      )}
                    />
                  </button>
                </PopoverPrimitive.Trigger>

                <PopoverPrimitive.Portal>
                  <PopoverPrimitive.Content
                    dir={dirFor(locale)}
                    align="start"
                    sideOffset={6}
                    collisionPadding={12}
                    className="z-50 w-72 rounded-2xl border border-border bg-card p-3.5 text-navy shadow-xl outline-none"
                  >
                    <div className="flex flex-col gap-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-muted-foreground">
                          {playersCopy.budget.sliderTitle}
                        </span>
                        <span
                          dir="ltr"
                          className="rounded-lg bg-navy px-2.5 py-0.5 font-heading text-sm font-extrabold text-white tabular-nums"
                        >
                          {isPriceFiltered
                            ? format(playersCopy.priceFormat, {
                                value: (sliderValue / 10).toFixed(1),
                              })
                            : playersCopy.budget.anyShort}
                        </span>
                      </div>

                      <div dir="ltr" className="flex items-center gap-2">
                        <button
                          type="button"
                          aria-label={playersCopy.budget.decreaseAria}
                          disabled={sliderValue <= minBoardCost}
                          onClick={() => applySliderTenths(sliderValue - 1)}
                          className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-border bg-muted/50 text-navy transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <Minus aria-hidden="true" className="size-3.5" />
                        </button>

                        <input
                          type="range"
                          aria-label={playersCopy.budget.label}
                          min={minBoardCost}
                          max={maxBoardCost}
                          step={1}
                          value={sliderValue}
                          onChange={(e) =>
                            applySliderTenths(Number(e.target.value))
                          }
                          className="players-price-slider h-2 flex-1 cursor-pointer rounded-lg bg-slate-200"
                        />

                        <button
                          type="button"
                          aria-label={playersCopy.budget.increaseAria}
                          disabled={!isPriceFiltered}
                          onClick={() => applySliderTenths(sliderValue + 1)}
                          className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-border bg-muted/50 text-navy transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <Plus aria-hidden="true" className="size-3.5" />
                        </button>
                      </div>

                      <div className="grid grid-cols-5 gap-1">
                        {QUICK_PRICE_STEPS.map((tenths) => {
                          const active = isPriceFiltered && sliderValue === tenths;
                          return (
                            <button
                              key={tenths}
                              type="button"
                              dir="ltr"
                              onClick={() => applySliderTenths(tenths)}
                              className={cn(
                                "h-7 cursor-pointer rounded-lg border font-heading text-xs font-extrabold tabular-nums transition-colors",
                                active
                                  ? "border-navy bg-navy text-white"
                                  : "border-border bg-slate-50 text-navy hover:bg-muted"
                              )}
                            >
                              {format(playersCopy.priceFormat, {
                                value: (tenths / 10).toFixed(1),
                              })}
                            </button>
                          );
                        })}

                        <button
                          type="button"
                          onClick={() => setMaxCostTenths(null)}
                          className={cn(
                            "h-7 cursor-pointer rounded-lg border text-xs font-extrabold transition-colors",
                            !isPriceFiltered
                              ? "border-navy bg-navy text-white"
                              : "border-border bg-slate-50 text-navy hover:bg-muted"
                          )}
                        >
                          {playersCopy.budget.anyShort}
                        </button>
                      </div>
                    </div>
                  </PopoverPrimitive.Content>
                </PopoverPrimitive.Portal>
              </PopoverPrimitive.Root>

              {/* 3. In-Budget Quick Filter */}
              <button
                type="button"
                aria-pressed={affordableOnly}
                onClick={() => setAffordableOnly((prev) => !prev)}
                className={cn(
                  "inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-lg border px-2 text-chip-gw font-bold whitespace-nowrap transition-colors sm:text-chip-name",
                  affordableOnly
                    ? "border-pitch-strong bg-pitch-soft text-pitch-strong"
                    : "border-border bg-card text-navy/85 hover:bg-muted"
                )}
              >
                {affordableOnly ? (
                  <Check aria-hidden="true" className="size-3 shrink-0" />
                ) : null}
                <span>{copy.affordableOnly}</span>
              </button>

              {/* 4. Clean Sort Popover */}
              <PopoverPrimitive.Root
                open={sortPopoverOpen}
                onOpenChange={setSortPopoverOpen}
              >
                <PopoverPrimitive.Trigger asChild>
                  <button
                    type="button"
                    aria-label={dictionary.fdr.sort.label}
                    className="ms-auto inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-border bg-card px-2 text-chip-gw font-bold whitespace-nowrap text-navy transition-colors hover:bg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring/50 sm:text-chip-name"
                  >
                    <span>{activeSortLabel}</span>
                    <ChevronDown
                      aria-hidden="true"
                      className={cn(
                        "size-3 text-muted-foreground transition-transform",
                        sortPopoverOpen && "rotate-180"
                      )}
                    />
                  </button>
                </PopoverPrimitive.Trigger>

                <PopoverPrimitive.Portal>
                  <PopoverPrimitive.Content
                    dir={dirFor(locale)}
                    align="end"
                    sideOffset={6}
                    collisionPadding={12}
                    className="z-50 w-44 rounded-2xl border border-border bg-card p-1.5 text-navy shadow-xl outline-none"
                  >
                    {sortOptions.map((opt) => {
                      const active = sortBy === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            setSortBy(opt.id);
                            setSortPopoverOpen(false);
                          }}
                          className={cn(
                            "flex h-8 w-full cursor-pointer items-center justify-between rounded-lg px-2.5 text-xs font-bold transition-colors",
                            active
                              ? "bg-navy text-white"
                              : "text-navy hover:bg-muted"
                          )}
                        >
                          <span>{opt.label}</span>
                          {active ? (
                            <Check aria-hidden="true" className="size-3.5 text-pitch" />
                          ) : null}
                        </button>
                      );
                    })}
                  </PopoverPrimitive.Content>
                </PopoverPrimitive.Portal>
              </PopoverPrimitive.Root>
            </div>
          </div>

          {/* Scrollable Market Rows with Mobile & Desktop `Next 3 (H/A)` FDR Strip */}
          <div className="min-h-0 flex-1 divide-y divide-border/70 overflow-y-auto">
            {filteredPlayers.length === 0 ? (
              <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
                <SearchX
                  aria-hidden="true"
                  className="size-6 text-muted-foreground/50"
                />
                <p className="text-xs font-semibold text-muted-foreground">
                  {format(playersCopy.search.noResultsBody, {
                    query: search || "—",
                  })}
                </p>
              </div>
            ) : (
              filteredPlayers.map((row) => {
                const inSquad = squadIdsSet.has(row.id);
                const clubCount = clubCounts.get(row.team.id) ?? 0;
                const clubCapBlocked =
                  !inSquad &&
                  clubCount >= FPL_MAX_PER_CLUB &&
                  replacingNode?.player.team.id !== row.team.id;

                const rowGwXpts = getPlayerGwXpts(row, gw);
                const row5Xpts = getPlayerHorizonXpts(row, gw, 5);

                const next3ClubTiles = [gw, gw + 1, gw + 2]
                  .filter((g) => g <= FPL_FINAL_GW)
                  .map((g) => dataset.teamFixtures[row.team.id]?.[g] ?? []);

                const overContextBudget =
                  effectiveMaxBudgetTenths !== null &&
                  row.nowCost > effectiveMaxBudgetTenths;

                const activeStat = resolveRowSortColumn(
                  sortBy,
                  row,
                  rowGwXpts,
                  row5Xpts,
                  copy
                );
                const showOwnSubLabel = isOwnSubLabelSort(sortBy);

                return (
                  <div
                    key={row.id}
                    className={cn(
                      "flex items-center justify-between gap-2 px-2.5 py-2 transition-colors hover:bg-slate-50 sm:px-3",
                      inSquad && "bg-slate-50/70 opacity-65"
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => onOpenPlayerDossier(row.id)}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-start focus-visible:outline-none"
                    >
                      <span className="size-9 shrink-0 overflow-hidden rounded-lg border border-border bg-slate-100">
                        <PlayerImage
                          code={row.code}
                          alt=""
                          size={110}
                          className="player-avatar-face-zoom size-full object-cover object-top"
                        />
                      </span>

                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1">
                          <span
                            dir="ltr"
                            className="truncate font-sans text-xs font-extrabold text-navy"
                          >
                            {row.webName}
                          </span>
                          <PlayerBadges
                            availability={row.availability}
                            chanceOfPlaying={row.chanceOfPlaying}
                            locale={locale}
                          />
                        </span>

                        <span className="mt-0.5 flex flex-wrap items-center gap-1 text-chip-gw text-muted-foreground">
                          <TeamBadge
                            code={row.team.code}
                            shortName={row.team.shortName}
                            className="size-3.5 shrink-0"
                          />
                          <PositionBadge
                            positionId={row.position.id}
                            label={row.position.shortName}
                            locale={locale}
                            className="px-1 py-0 text-[length:var(--text-gw-sub)]"
                          />

                          {/* Next 3 GWs FDR Strip with CAPITAL Club + H/A on Mobile & Desktop */}
                          <span dir="ltr" className="inline-flex items-center gap-0.5">
                            {next3ClubTiles.map((fxList, idx) => {
                              const first = fxList[0];
                              if (!first) {
                                return (
                                  <span
                                    key={idx}
                                    className="rounded-xs bg-slate-200 px-1 py-0.5 font-heading text-[length:var(--text-gw-sub)] leading-none font-bold text-slate-600"
                                  >
                                    —
                                  </span>
                                );
                              }
                              const venueLetter = first.isHome
                                ? homeCode
                                : awayCode;
                              const tileLabel =
                                fxList.length > 1
                                  ? `${first.opponentShort.toUpperCase()}+`
                                  : `${first.opponentShort.toUpperCase()} ${venueLetter}`;
                              return (
                                <span
                                  key={first.fixtureId}
                                  className={cn(
                                    "rounded-xs px-1 py-0.5 font-heading text-[length:var(--text-gw-sub)] leading-none font-extrabold whitespace-nowrap uppercase",
                                    FDR_PILL_CLASSES[first.difficulty] ??
                                      "bg-fdr-3 text-navy"
                                  )}
                                >
                                  {tileLabel}
                                </span>
                              );
                            })}
                          </span>
                        </span>
                      </span>
                    </button>

                    <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">
                      {/* Dedicated Active Filter / Sort Stat Column */}
                      <div className="flex min-w-10 shrink-0 flex-col items-end gap-0.5 whitespace-nowrap tabular-nums">
                        <span
                          dir="ltr"
                          className={cn(
                            "font-heading text-xs font-extrabold leading-none",
                            activeStat.statColor
                          )}
                        >
                          {activeStat.statVal}
                        </span>
                        <span className="text-[length:var(--text-gw-sub)] font-bold leading-none text-muted-foreground">
                          {activeStat.statLabel}
                        </span>
                      </div>

                      {/* Price + Secondary xP / Points Reference Column */}
                      <div className="flex min-w-10 shrink-0 flex-col items-end gap-0.5 whitespace-nowrap tabular-nums">
                        <span
                          dir="ltr"
                          className={cn(
                            "font-heading text-xs font-extrabold leading-none whitespace-nowrap",
                            overContextBudget ? "text-danger" : "text-navy"
                          )}
                        >
                          {format(dictionary.planner.hud.bankValue, {
                            value: (row.nowCost / 10).toFixed(1),
                          })}
                        </span>
                        <span
                          dir="ltr"
                          className="font-heading text-[length:var(--text-gw-sub)] font-bold leading-none whitespace-nowrap text-muted-foreground"
                        >
                          {showOwnSubLabel
                            ? `${(row.selectedByPercent ?? 0).toFixed(0)}%`
                            : format(dictionary.planner.pitch.xptsUnit, {
                                pts: rowGwXpts.toFixed(1),
                              })}
                        </span>
                      </div>

                      {/* Compact Icon-Only `+` / `⇄` / `✓` Action Button */}
                      {inSquad ? (
                        <span
                          title={copy.inSquadTag}
                          aria-label={copy.inSquadTag}
                          className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-slate-100 text-pitch-strong"
                        >
                          <Check aria-hidden="true" className="size-3.5 stroke-3" />
                        </span>
                      ) : clubCapBlocked ? (
                        <span
                          dir="ltr"
                          className="inline-flex h-8 shrink-0 items-center justify-center rounded-lg border border-danger/25 bg-danger/10 px-1.5 text-[length:var(--text-gw-sub)] font-extrabold text-danger"
                        >
                          {format(copy.clubCapReached, {
                            club: row.team.shortName,
                          })}
                        </span>
                      ) : (
                        <button
                          type="button"
                          title={
                            replacingNode
                              ? format(copy.swapPlayerAria, {
                                  name: row.webName,
                                })
                              : format(copy.addPlayerAria, {
                                  name: row.webName,
                                })
                          }
                          aria-label={
                            replacingNode
                              ? format(copy.swapPlayerAria, {
                                  name: row.webName,
                                })
                              : format(copy.addPlayerAria, {
                                  name: row.webName,
                                })
                          }
                          onClick={() => handleSelectCandidate(row)}
                          className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg bg-navy text-pitch transition-colors hover:bg-navy-light focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
                        >
                          {replacingNode ? (
                            <ArrowLeftRight
                              aria-hidden="true"
                              className="size-3.5 shrink-0"
                            />
                          ) : (
                            <Plus
                              aria-hidden="true"
                              className="size-4 shrink-0"
                            />
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </>
      ) : null}

      {/* VIEW 2: UPGRADES (Clear Visual Reason: +xP Gain + Tactical Reason + In-Player Next 3 FDR + Remaining Bank) */}
      {activeTab === "smart" ? (
        <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-3">
          {smartSuggestions.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-slate-50 p-6 text-center text-xs font-semibold leading-relaxed text-muted-foreground">
              {!gwState.isCompleteSquad
                ? copy.smartEmptyIncomplete
                : copy.smartEmpty}
            </div>
          ) : (
            smartSuggestions.map((item) => {
              const sign = item.net3GwGainAfterHit >= 0 ? "+" : "";
              const reasonLabel =
                item.reasonKind === "fix_injury"
                  ? copy.reasons.fixInjury
                  : item.reasonKind === "fix_non_playing"
                    ? copy.reasons.fixNonPlaying
                    : item.reasonKind === "fix_blank"
                      ? copy.reasons.fixBlank
                      : item.reasonKind === "fixture_swing"
                        ? copy.reasons.fixtureSwing
                        : copy.reasons.starterUpgrade;

              return (
                <div
                  key={`${item.outPlayer.player.id}-${item.inPlayer.id}`}
                  className="rounded-xl border border-border bg-slate-50/75 p-2.5 transition-colors hover:border-pitch-strong/40 sm:p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
                      <span className="size-8 shrink-0 overflow-hidden rounded-lg border border-border bg-white opacity-80 sm:size-9">
                        <PlayerImage
                          code={item.outPlayer.player.code}
                          alt=""
                          size={110}
                          className="player-avatar-face-zoom size-full object-cover object-top"
                        />
                      </span>
                      <div className="min-w-0 flex-1 overflow-hidden">
                        <span
                          dir="ltr"
                          className="block truncate font-sans text-xs font-bold text-muted-foreground line-through"
                        >
                          {item.outPlayer.player.webName}
                        </span>
                        <span
                          dir="ltr"
                          className="block truncate text-chip-gw font-semibold text-muted-foreground tabular-nums"
                        >
                          {format(dictionary.planner.hud.bankValue, {
                            value: (item.outSellingPrice / 10).toFixed(1),
                          })}
                        </span>
                      </div>

                      <ArrowRight
                        aria-hidden="true"
                        className="size-3.5 shrink-0 text-pitch-strong rtl:rotate-180"
                      />

                      <span className="size-8 shrink-0 overflow-hidden rounded-lg border border-pitch-strong/40 bg-white sm:size-9">
                        <PlayerImage
                          code={item.inPlayer.code}
                          alt=""
                          size={110}
                          className="player-avatar-face-zoom size-full object-cover object-top"
                        />
                      </span>
                      <div className="min-w-0 flex-1 overflow-hidden">
                        <span
                          dir="ltr"
                          className="block truncate font-sans text-xs font-extrabold text-navy"
                        >
                          {item.inPlayer.webName}
                        </span>
                        <span
                          dir="ltr"
                          className="flex items-center gap-1 text-chip-gw font-bold text-navy/80 tabular-nums"
                        >
                          <TeamBadge
                            code={item.inPlayer.team.code}
                            shortName={item.inPlayer.team.shortName}
                            className="size-3 shrink-0"
                          />
                          {format(dictionary.planner.hud.bankValue, {
                            value: (item.inCost / 10).toFixed(1),
                          })}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        onExecuteSwap(
                          item.outPlayer.player.id,
                          item.inPlayer.id
                        )
                      }
                      className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-lg bg-pitch px-2.5 text-xs font-extrabold text-navy-deep transition-colors hover:bg-pitch-hover"
                    >
                      <Sparkles aria-hidden="true" className="size-3" />
                      <span>{copy.applyUpgrade}</span>
                    </button>
                  </div>

                  {/* Visual "Why This Transfer?" Breakdown Row */}
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5 border-t border-border/60 pt-2 text-chip-gw font-bold tabular-nums">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={cn(
                          "rounded-md px-1.5 py-0.5 font-extrabold",
                          item.net3GwGainAfterHit >= 0
                            ? "bg-pitch-soft text-pitch-strong"
                            : "bg-gold-soft text-gold-strong"
                        )}
                      >
                        {format(copy.net3GwBadge, {
                          sign,
                          pts: item.net3GwGainAfterHit.toFixed(1),
                        })}
                      </span>

                      <span className="rounded-md bg-slate-200/75 px-1.5 py-0.5 text-[length:var(--text-gw-sub)] font-bold text-navy">
                        {reasonLabel}
                      </span>

                      <span className="text-[length:var(--text-gw-sub)] font-semibold text-muted-foreground">
                        {format(copy.smartVsBadge, {
                          inPts: item.inNext3Xpts.toFixed(1),
                          outPts: item.outNext3Xpts.toFixed(1),
                        })}
                      </span>

                      {/* Incoming Player's Next 3 FDR Run (Instant Visual Proof!) */}
                      <span dir="ltr" className="inline-flex items-center gap-0.5">
                        {item.inNext3Fixtures.slice(0, 3).map((fx) => {
                          const venueLetter = fx.isHome ? homeCode : awayCode;
                          return (
                            <span
                              key={fx.fixtureId}
                              className={cn(
                                "rounded-xs px-1 py-0.5 font-heading text-[length:var(--text-gw-sub)] leading-none font-extrabold whitespace-nowrap uppercase",
                                FDR_PILL_CLASSES[fx.difficulty] ??
                                  "bg-fdr-3 text-navy"
                              )}
                            >
                              {fx.opponentShort.toUpperCase()} {venueLetter}
                            </span>
                          );
                        })}
                      </span>
                    </div>

                    <span className="ms-auto whitespace-nowrap text-muted-foreground">
                      {format(copy.bankLeftShort, {
                        value: (item.bankAfterTenths / 10).toFixed(1),
                      })}
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      ) : null}
    </div>
  );
}
