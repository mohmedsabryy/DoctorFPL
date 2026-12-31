"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Armchair,
  ArrowDown,
  ArrowDownRight,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  ImageDown,
  Lock,
} from "lucide-react";
import { Popover as PopoverPrimitive } from "radix-ui";
import { Container } from "@/components/container";
import { ExclusiveStarPitch } from "@/components/exclusive/exclusive-star-pitch";
import { SaveGwQuirksDialog } from "@/components/gw-quirks/save-gw-quirks-dialog";
import { useActiveLocale } from "@/components/locale-provider";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { dirFor, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import {
  formatExclusiveCompactDelta,
  type ExclusiveChipCode,
  type ExclusivePitchPlayer,
} from "@/lib/exclusive-teams-types";
import {
  getWinnerForCategory,
  type GwQuirkCategoryKey,
  type GwQuirkWinner,
  type GwQuirksPagePayload,
} from "@/lib/gw-quirks-types";
import { cn } from "@/lib/utils";

function formatInt(n: number): string {
  return n.toLocaleString("en-US");
}

function chipFullLabel(
  chip: ExclusiveChipCode,
  exCopy: ReturnType<typeof getDictionary>["exclusiveTeams"]
): string {
  switch (chip) {
    case "WC":
      return exCopy.chips.wc;
    case "FH":
      return exCopy.chips.fh;
    case "BB":
      return exCopy.chips.bb;
    case "TC":
      return exCopy.chips.tc;
  }
}

function positionLabel(
  posId: number,
  dict: ReturnType<typeof getDictionary>
): string {
  switch (posId) {
    case 1:
      return dict.players.positions[1];
    case 2:
      return dict.players.positions[2];
    case 3:
      return dict.players.positions[3];
    case 4:
      return dict.players.positions[4];
    default:
      return "";
  }
}

function syncUrlState(gwId: number | null, tab: GwQuirkCategoryKey) {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  if (gwId) url.searchParams.set("gw", String(gwId));
  url.searchParams.set("tab", tab);
  window.history.replaceState(
    window.history.state,
    "",
    `${url.pathname}${url.search}${url.hash}`
  );
}

/**
 * Interactive GW Quirks Hub (`/[locale]/gw-quirks` — طرائف الجولة):
 * - Desktop (`lg+`): Split 2-column above-the-fold layout — Start column holds
 *   `طرائف الجولة {gw}`, single-line 3-tab switcher, and the vertical Manager
 *   Dossier Card; End column holds Save Image / View on FPL actions directly
 *   above the full 15-player 3D Stadium Pitch.
 * - Mobile (`< lg`): Clean vertical stack with single-line equal tabs,
 *   full-width manager identity row, side-by-side full-label actions, 4 crisp
 *   KPIs, and the 3D Stadium Pitch.
 */
export function GwQuirksHub({
  initialLocale,
  initialPayload,
  initialTab,
}: {
  initialLocale: Locale;
  initialPayload: GwQuirksPagePayload;
  initialTab: GwQuirkCategoryKey;
}) {
  const locale = useActiveLocale(initialLocale);
  const dict = getDictionary(locale);
  const copy = dict.gwQuirks;
  const exCopy = dict.exclusiveTeams;

  const [payload, setPayload] = useState<GwQuirksPagePayload>(initialPayload);
  const [activeTab, setActiveTab] = useState<GwQuirkCategoryKey>(initialTab);
  const [loadingGw, setLoadingGw] = useState(false);
  const [gwPickerOpen, setGwPickerOpen] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [selectedPlayer, setSelectedPlayer] =
    useState<ExclusivePitchPlayer | null>(null);

  const cacheRef = useRef<Map<number, GwQuirksPagePayload>>(new Map());
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (initialPayload.snapshot) {
      cacheRef.current.set(initialPayload.snapshot.gameweekId, initialPayload);
    }
  }, [initialPayload]);

  const snapshot = payload.snapshot;
  const activeGwId = snapshot?.gameweekId ?? payload.activeGameweekId;
  const availableGws = payload.availableGameweeks;
  const winner: GwQuirkWinner | null = getWinnerForCategory(snapshot, activeTab);
  const cohortSize = snapshot?.cohortSize ?? 10_000;

  const handleTabChange = useCallback(
    (nextTab: GwQuirkCategoryKey) => {
      setActiveTab(nextTab);
      syncUrlState(activeGwId, nextTab);
    },
    [activeGwId]
  );

  const loadGameweek = useCallback(
    async (gwId: number) => {
      if (activeGwId === gwId) return;
      const cached = cacheRef.current.get(gwId);
      if (cached) {
        setPayload(cached);
        syncUrlState(gwId, activeTab);
        return;
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setLoadingGw(true);
      try {
        const res = await fetch(`/api/gw-quirks?gw=${gwId}`, {
          signal: controller.signal,
        });
        if (!res.ok) return;
        const nextPayload = (await res.json()) as GwQuirksPagePayload;
        if (nextPayload.snapshot) {
          cacheRef.current.set(nextPayload.snapshot.gameweekId, nextPayload);
        }
        setPayload(nextPayload);
        syncUrlState(gwId, activeTab);
      } catch (err) {
        if ((err as Error)?.name !== "AbortError") {
          // Keep current state cleanly on transient error
        }
      } finally {
        setLoadingGw(false);
      }
    },
    [activeGwId, activeTab]
  );

  const gwIndex = activeGwId ? availableGws.indexOf(activeGwId) : -1;
  const newerGw = gwIndex > 0 ? availableGws[gwIndex - 1] ?? null : null;
  const olderGw =
    gwIndex !== -1 && gwIndex < availableGws.length - 1
      ? availableGws[gwIndex + 1] ?? null
      : null;

  const tabs: Array<{
    key: GwQuirkCategoryKey;
    label: string;
    icon: typeof ArrowDownRight;
    accentClass: string;
  }> = [
    {
      key: "worst_team",
      label: copy.tabs.worstTeam,
      icon: ArrowDownRight,
      accentClass: "text-danger",
    },
    {
      key: "highest_bench",
      label: copy.tabs.highestBench,
      icon: Armchair,
      accentClass: "text-gold",
    },
    {
      key: "no_transfers",
      label: copy.tabs.noTransfers,
      icon: Lock,
      accentClass: "text-pitch",
    },
  ];

  const pageHeading = activeGwId
    ? format(copy.titleWithGw, { gw: activeGwId })
    : copy.title;

  const headerAndTabsBlock = (
    <header className="quirks-hero-banner relative overflow-hidden rounded-3xl px-3.5 py-3.5 text-white shadow-md sm:px-4 sm:py-4">
      <svg
        aria-hidden="true"
        viewBox="0 0 320 120"
        fill="none"
        className="pointer-events-none absolute inset-y-0 end-0 h-full w-56 opacity-10"
      >
        <circle
          cx="230"
          cy="60"
          r="46"
          stroke="currentColor"
          strokeWidth="1.5"
          className="text-pitch"
        />
        <line
          x1="230"
          y1="0"
          x2="230"
          y2="120"
          stroke="currentColor"
          strokeWidth="1.5"
          className="text-white"
        />
      </svg>

      <div className="relative z-10 space-y-3">
        {/* Title + Optional Multi-GW Switcher */}
        <div className="flex items-center justify-between gap-2">
          <h1 className="font-heading text-xl font-black tracking-tight text-white sm:text-2xl">
            {pageHeading}
          </h1>

          {activeGwId && availableGws.length > 1 ? (
            <div className="inline-flex items-center gap-0.5 rounded-xl border border-white/15 bg-navy-deep/75 p-0.5">
              <button
                type="button"
                disabled={!olderGw || loadingGw}
                onClick={() => olderGw && loadGameweek(olderGw)}
                aria-label={copy.selectGwAria}
                className="inline-flex size-7.5 cursor-pointer items-center justify-center rounded-lg text-white/80 transition-colors hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
              >
                <ChevronLeft
                  aria-hidden="true"
                  className="size-4 rtl:rotate-180"
                />
              </button>

              <PopoverPrimitive.Root
                open={gwPickerOpen}
                onOpenChange={setGwPickerOpen}
              >
                <PopoverPrimitive.Trigger asChild>
                  <button
                    type="button"
                    className="inline-flex h-7.5 cursor-pointer items-center gap-1 rounded-lg bg-pitch px-2.5 text-xs font-black text-navy-deep transition-transform active:scale-95"
                  >
                    {loadingGw ? (
                      <Spinner className="size-3 text-navy-deep" />
                    ) : (
                      <span>
                        {format(copy.gameweekLabel, { gw: activeGwId })}
                      </span>
                    )}
                    <ChevronDown aria-hidden="true" className="size-3" />
                  </button>
                </PopoverPrimitive.Trigger>
                <PopoverPrimitive.Portal>
                  <PopoverPrimitive.Content
                    align="end"
                    sideOffset={8}
                    dir={dirFor(locale)}
                    className="z-50 w-44 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl"
                  >
                    <div className="max-h-60 space-y-0.5 overflow-y-auto">
                      {availableGws.map((gwNum) => {
                        const selected = gwNum === activeGwId;
                        return (
                          <button
                            key={gwNum}
                            type="button"
                            onClick={() => {
                              setGwPickerOpen(false);
                              void loadGameweek(gwNum);
                            }}
                            className={cn(
                              "flex w-full cursor-pointer items-center justify-between rounded-xl px-3 py-2 text-xs font-bold transition-colors",
                              selected
                                ? "bg-navy text-white"
                                : "text-navy hover:bg-slate-100"
                            )}
                          >
                            <span>
                              {format(copy.gameweekFull, { gw: gwNum })}
                            </span>
                            {selected ? (
                              <span className="size-2 rounded-full bg-pitch" />
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  </PopoverPrimitive.Content>
                </PopoverPrimitive.Portal>
              </PopoverPrimitive.Root>

              <button
                type="button"
                disabled={!newerGw || loadingGw}
                onClick={() => newerGw && loadGameweek(newerGw)}
                aria-label={copy.selectGwAria}
                className="inline-flex size-7.5 cursor-pointer items-center justify-center rounded-lg text-white/80 transition-colors hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
              >
                <ChevronRight
                  aria-hidden="true"
                  className="size-4 rtl:rotate-180"
                />
              </button>
            </div>
          ) : null}
        </div>

        {/* Single-Line Equal 3-Tab Switcher (Zero Wrapping on Mobile & Desktop) */}
        <div
          role="tablist"
          aria-label={copy.title}
          className="grid grid-cols-3 gap-1 rounded-2xl border border-white/15 bg-navy-deep/75 p-1"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleTabChange(tab.key)}
                className={cn(
                  "flex min-h-10 cursor-pointer items-center justify-center gap-1 rounded-xl px-1.5 py-2 text-micro font-extrabold whitespace-nowrap transition-all duration-180 focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none active:scale-[0.985] sm:gap-1.5 sm:px-2.5 sm:text-xs",
                  active
                    ? "bg-pitch text-navy-deep shadow-xs"
                    : "text-white/80 hover:bg-white/10 hover:text-white"
                )}
              >
                <Icon
                  aria-hidden="true"
                  className={cn(
                    "size-3.5 shrink-0",
                    active ? "text-navy-deep" : tab.accentClass
                  )}
                />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </header>
  );

  return (
    <div dir={dirFor(locale)} className="pb-10 pt-4 sm:pt-5">
      <Container className="max-w-6xl">
        {!snapshot ? (
          <div className="mx-auto max-w-2xl space-y-4">
            {headerAndTabsBlock}
            <div className="rounded-3xl border border-slate-200/90 bg-white px-6 py-14 text-center shadow-xs">
              <h2 className="font-heading text-lg font-extrabold text-navy-deep">
                {copy.emptyTitle}
              </h2>
              <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">
                {copy.emptyBody}
              </p>
            </div>
          </div>
        ) : !winner ? (
          <div className="mx-auto max-w-2xl space-y-4">
            {headerAndTabsBlock}
            <div className="rounded-3xl border border-slate-200/90 bg-white px-6 py-14 text-center shadow-xs">
              <p className="text-sm font-semibold text-slate-600">
                {format(copy.missingCategory, { gw: snapshot.gameweekId })}
              </p>
            </div>
          </div>
        ) : (
          <div className="quirks-desktop-split">
            {/* COLUMN 1 (Start Side — Right in AR, Left in EN): Title + 3 Tabs + Manager Dossier Card */}
            <div className="space-y-4">
              {headerAndTabsBlock}

              <section className="quirks-manager-card overflow-hidden rounded-3xl text-white shadow-lg">
                {/* Top Color Accent Strip */}
                <div
                  aria-hidden="true"
                  className={cn(
                    "h-1 w-full",
                    activeTab === "worst_team"
                      ? "bg-danger"
                      : activeTab === "highest_bench"
                        ? "bg-gold"
                        : "bg-pitch"
                  )}
                />

                <div className="space-y-4 p-4 sm:p-5">
                  {/* Manager Identity Row — Identical Top Alignment Across All 3 Tabs */}
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      <h2 className="font-heading text-lg font-black leading-tight tracking-tight text-white sm:text-2xl">
                        {winner.managerName}
                      </h2>

                      {winner.countryIso ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/8 px-2 py-0.5 text-micro font-bold text-white/90 sm:text-xs">
                          {/* eslint-disable-next-line @next/next/no-img-element -- Official country flag from flagcdn */}
                          <img
                            src={`https://flagcdn.com/w40/${winner.countryIso.toLowerCase()}.png`}
                            alt={winner.countryName ?? ""}
                            width={18}
                            height={12}
                            className="h-3 w-4.5 rounded-xs object-cover"
                          />
                          {winner.countryName ? (
                            <span>{winner.countryName}</span>
                          ) : null}
                        </span>
                      ) : winner.countryName ? (
                        <span className="rounded-full border border-white/15 bg-white/8 px-2 py-0.5 text-micro font-bold text-white/90 sm:text-xs">
                          {winner.countryName}
                        </span>
                      ) : null}

                      {winner.activeChip ? (
                        <span className="inline-flex items-center rounded-full border border-gold/55 bg-gold/20 px-2 py-0.5 text-micro font-extrabold text-gold">
                          {chipFullLabel(winner.activeChip, exCopy)}
                        </span>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="truncate text-xs font-semibold text-white/75 sm:text-sm">
                        {winner.teamName}
                      </p>

                      {activeTab === "no_transfers" ? (
                        <span className="inline-flex shrink-0 items-center rounded-full border border-pitch/60 bg-pitch/15 px-2.5 py-0.5 text-chip-gw font-extrabold text-pitch">
                          {copy.awardBadges.noTransfers}
                        </span>
                      ) : null}
                    </div>
                  </div>

                  {/* Mobile-Only Side-by-Side Action Buttons (On Desktop they live above the Pitch in Column 2) */}
                  <div className="grid grid-cols-2 gap-2 lg:hidden">
                    <button
                      type="button"
                      onClick={() => setSaveOpen(true)}
                      className="btn-tactile-pitch inline-flex h-9.5 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-black whitespace-nowrap text-navy-deep"
                    >
                      <ImageDown
                        aria-hidden="true"
                        className="size-3.5 shrink-0"
                      />
                      <span>{copy.saveImage}</span>
                    </button>

                    <a
                      href={`https://fantasy.premierleague.com/entry/${winner.managerId}/event/${winner.gameweekId}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-9.5 items-center justify-center gap-1.5 rounded-xl border border-white/20 bg-white/8 px-3 text-xs font-bold whitespace-nowrap text-white/90 transition-colors hover:border-white/35 hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
                    >
                      <ExternalLink
                        aria-hidden="true"
                        className="size-3.5 shrink-0"
                      />
                      <span>{copy.viewOnFpl}</span>
                    </a>
                  </div>

                  {/* Scoreboard Tiles: 2x2 on Mobile | Clean Vertical Stack on Desktop Sidebar */}
                  <div className="grid grid-cols-2 gap-2 lg:grid-cols-1 lg:gap-2.5">
                    {/* Tile 1: Primary Award Metric */}
                    {activeTab === "worst_team" ? (
                      <div className="quirks-kpi-worst flex flex-col justify-center rounded-2xl px-3.5 py-2.5 text-center lg:flex-row lg:items-center lg:justify-between lg:px-4 lg:py-3 lg:text-start">
                        <span className="order-2 mt-1 text-micro font-bold text-white/90 lg:order-1 lg:mt-0 lg:text-sm">
                          {copy.kpis.gwNetPoints}
                        </span>
                        <div className="order-1 flex flex-col items-center lg:order-2 lg:items-end">
                          <span className="font-heading text-2xl font-black leading-none tabular-nums text-white sm:text-3xl">
                            {winner.netGwPoints}
                          </span>
                          {winner.transferCost > 0 ? (
                            <span className="mt-0.5 text-chip-gw font-bold tabular-nums text-white/85">
                              {format(copy.kpis.gwGrossSub, {
                                gross: winner.gwPoints,
                                hit: winner.transferCost,
                              })}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    ) : activeTab === "highest_bench" ? (
                      <div className="quirks-kpi-bench flex flex-col justify-center rounded-2xl px-3.5 py-2.5 text-center lg:flex-row lg:items-center lg:justify-between lg:px-4 lg:py-3 lg:text-start">
                        <div className="order-2 mt-1 lg:order-1 lg:mt-0">
                          <span className="block text-micro font-extrabold text-navy-deep/85 lg:text-sm">
                            {copy.kpis.benchPoints}
                          </span>
                          <span className="mt-0.5 block text-chip-gw font-bold tabular-nums text-navy-deep/80">
                            {copy.kpis.gwPoints}: {winner.gwPoints}
                          </span>
                        </div>
                        <span className="order-1 font-heading text-2xl font-black leading-none tabular-nums text-navy-deep sm:text-3xl lg:order-2">
                          {winner.pointsOnBench}
                        </span>
                      </div>
                    ) : (
                      <div className="quirks-kpi-notransfers flex flex-col justify-center rounded-2xl px-3.5 py-2.5 text-center lg:flex-row lg:items-center lg:justify-between lg:px-4 lg:py-3 lg:text-start">
                        <div className="order-2 mt-1 lg:order-1 lg:mt-0">
                          <span className="block text-micro font-extrabold text-navy-deep/85 lg:text-sm">
                            {copy.kpis.overallRank}
                          </span>
                          <span className="mt-0.5 block text-chip-gw font-bold text-navy-deep/80">
                            {copy.kpis.zeroTransfersSub}
                          </span>
                        </div>
                        <span
                          dir="ltr"
                          className="order-1 font-heading text-xl font-black leading-none tabular-nums text-navy-deep sm:text-2xl lg:order-2"
                        >
                          {winner.overallRank !== null
                            ? `#${formatInt(winner.overallRank)}`
                            : dict.common.notAvailable}
                        </span>
                      </div>
                    )}

                    {/* Tile 2: Overall Rank (Mobile: Vertical Green -> Down Arrow -> Bold Red | Desktop: Inline Old -> New + Delta) */}
                    {activeTab === "no_transfers" ? (
                      <div className="flex flex-col justify-center rounded-2xl border border-white/15 bg-white/8 px-3.5 py-2.5 text-center lg:flex-row lg:items-center lg:justify-between lg:px-4 lg:py-3 lg:text-start">
                        <div className="order-2 mt-1 lg:order-1 lg:mt-0">
                          <span className="block text-micro font-bold text-white/75 lg:text-sm">
                            {copy.kpis.gwPoints}
                          </span>
                          {winner.pointsOnBench > 0 ? (
                            <span className="mt-0.5 block text-chip-gw font-semibold tabular-nums text-white/65">
                              {copy.kpis.benchPoints}: {winner.pointsOnBench}
                            </span>
                          ) : null}
                        </div>
                        <span className="order-1 font-heading text-2xl font-black leading-none tabular-nums text-white sm:text-3xl lg:order-2">
                          {winner.gwPoints}
                        </span>
                      </div>
                    ) : (
                      <div className="flex flex-col justify-center rounded-2xl border border-white/15 bg-white/8 px-3 py-2.5 text-center lg:px-4 lg:py-3">
                        <div className="flex flex-col items-center gap-1 lg:flex-row lg:items-center lg:justify-between">
                          <span className="order-2 text-micro font-bold text-white/75 lg:order-1 lg:text-sm">
                            {copy.kpis.overallRank}
                          </span>

                          {/* Mobile Vertical Stack: Old Rank (Green) -> Down/Up Arrow + Delta -> New Rank (Bold Red/Green) */}
                          <div className="order-1 flex flex-col items-center lg:hidden">
                            {winner.preGwRank !== null &&
                            winner.overallRank !== null ? (
                              <>
                                <span
                                  dir="ltr"
                                  className={cn(
                                    "font-heading text-sm font-extrabold leading-tight tabular-nums",
                                    winner.rankDelta !== null &&
                                      winner.rankDelta < 0
                                      ? "text-pitch"
                                      : "text-white/75"
                                  )}
                                >
                                  #{formatInt(winner.preGwRank)}
                                </span>

                                <span
                                  dir="ltr"
                                  className={cn(
                                    "my-0.5 inline-flex items-center gap-0.5 text-chip-gw font-extrabold leading-none tabular-nums",
                                    winner.rankDelta !== null &&
                                      winner.rankDelta < 0
                                      ? "text-danger"
                                      : "text-pitch"
                                  )}
                                >
                                  {winner.rankDelta !== null &&
                                  winner.rankDelta > 0 ? (
                                    <ArrowUp
                                      aria-hidden="true"
                                      className="size-3.5 shrink-0"
                                    />
                                  ) : (
                                    <ArrowDown
                                      aria-hidden="true"
                                      className="size-3.5 shrink-0"
                                    />
                                  )}
                                  {winner.rankDelta !== null &&
                                  winner.rankDelta !== 0 ? (
                                    <span>
                                      {formatExclusiveCompactDelta(
                                        winner.rankDelta
                                      )}
                                    </span>
                                  ) : null}
                                </span>

                                <span
                                  dir="ltr"
                                  className={cn(
                                    "font-heading text-lg font-black leading-tight tabular-nums",
                                    winner.rankDelta !== null &&
                                      winner.rankDelta < 0
                                      ? "text-danger"
                                      : "text-pitch"
                                  )}
                                >
                                  #{formatInt(winner.overallRank)}
                                </span>
                              </>
                            ) : (
                              <span
                                dir="ltr"
                                className="font-heading text-xl font-black leading-none tabular-nums text-white"
                              >
                                {winner.overallRank !== null
                                  ? `#${formatInt(winner.overallRank)}`
                                  : dict.common.notAvailable}
                              </span>
                            )}
                          </div>

                          {/* Desktop Horizontal Progression: Old (Green) -> New (Bold Red/Green) + Delta Below */}
                          <div className="order-2 hidden flex-col items-end lg:flex">
                            {winner.preGwRank !== null &&
                            winner.overallRank !== null ? (
                              <div
                                dir="ltr"
                                className="inline-flex items-center gap-1.5 font-heading font-black leading-tight tabular-nums"
                              >
                                <span
                                  className={cn(
                                    "text-sm font-extrabold",
                                    winner.rankDelta !== null &&
                                      winner.rankDelta < 0
                                      ? "text-pitch"
                                      : "text-white/75"
                                  )}
                                >
                                  #{formatInt(winner.preGwRank)}
                                </span>
                                <ArrowRight
                                  aria-hidden="true"
                                  className="size-3.5 shrink-0 text-white/50"
                                />
                                <span
                                  className={cn(
                                    "text-xl",
                                    winner.rankDelta !== null &&
                                      winner.rankDelta < 0
                                      ? "text-danger"
                                      : "text-pitch"
                                  )}
                                >
                                  #{formatInt(winner.overallRank)}
                                </span>
                              </div>
                            ) : (
                              <span
                                dir="ltr"
                                className="font-heading text-xl font-black leading-none tabular-nums text-white"
                              >
                                {winner.overallRank !== null
                                  ? `#${formatInt(winner.overallRank)}`
                                  : dict.common.notAvailable}
                              </span>
                            )}

                            {winner.rankDelta !== null &&
                            winner.rankDelta !== 0 ? (
                              <span
                                dir="ltr"
                                className={cn(
                                  "mt-0.5 inline-flex items-center gap-0.5 text-chip-gw font-extrabold tabular-nums",
                                  winner.rankDelta > 0
                                    ? "text-pitch"
                                    : "text-danger"
                                )}
                              >
                                {winner.rankDelta > 0 ? (
                                  <ArrowUp
                                    aria-hidden="true"
                                    className="size-3 shrink-0"
                                  />
                                ) : (
                                  <ArrowDown
                                    aria-hidden="true"
                                    className="size-3 shrink-0"
                                  />
                                )}
                                <span>
                                  {formatExclusiveCompactDelta(winner.rankDelta)}
                                </span>
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Tile 3: Gameweek Rank (Clean — No `Was #...`) */}
                    <div className="flex flex-col justify-center rounded-2xl border border-white/15 bg-white/8 px-3.5 py-2.5 text-center lg:flex-row lg:items-center lg:justify-between lg:px-4 lg:py-3 lg:text-start">
                      <span className="order-2 mt-1 text-micro font-bold text-white/75 lg:order-1 lg:mt-0 lg:text-sm">
                        {copy.kpis.gwRank}
                      </span>
                      <span
                        dir="ltr"
                        className="order-1 font-heading text-lg font-black leading-none tabular-nums text-white sm:text-xl lg:order-2"
                      >
                        {winner.gwRank !== null
                          ? `#${formatInt(winner.gwRank)}`
                          : dict.common.notAvailable}
                      </span>
                    </div>

                    {/* Tile 4: Total Points (Clean — No Team Value) */}
                    <div className="flex flex-col justify-center rounded-2xl border border-white/15 bg-white/8 px-3.5 py-2.5 text-center lg:flex-row lg:items-center lg:justify-between lg:px-4 lg:py-3 lg:text-start">
                      <span className="order-2 mt-1 text-micro font-bold text-white/75 lg:order-1 lg:mt-0 lg:text-sm">
                        {copy.kpis.totalPoints}
                      </span>
                      <span className="order-1 font-heading text-xl font-black leading-none tabular-nums text-white sm:text-2xl lg:order-2">
                        {formatInt(winner.totalPoints)}
                      </span>
                    </div>
                  </div>

                  {/* Keep Explanatory Rule Line Strictly for Tab 3 (`no_transfers`) Only */}
                  {activeTab === "no_transfers" ? (
                    <p className="text-micro font-medium text-white/70">
                      {copy.ruleCaptions.noTransfers}
                    </p>
                  ) : null}

                  {/* Desktop-Only Action Buttons Inside Sidebar (Fills Space Under Card & Pulls Pitch Flush to Top!) */}
                  <div className="hidden grid-cols-2 gap-2.5 pt-1 lg:grid">
                    <button
                      type="button"
                      onClick={() => setSaveOpen(true)}
                      className="btn-tactile-pitch inline-flex h-10.5 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3.5 text-xs font-black whitespace-nowrap text-navy-deep"
                    >
                      <ImageDown
                        aria-hidden="true"
                        className="size-4 shrink-0"
                      />
                      <span>{copy.saveImage}</span>
                    </button>

                    <a
                      href={`https://fantasy.premierleague.com/entry/${winner.managerId}/event/${winner.gameweekId}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-10.5 items-center justify-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3.5 text-xs font-extrabold whitespace-nowrap text-white transition-colors hover:border-white/35 hover:bg-white/18 focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
                    >
                      <ExternalLink
                        aria-hidden="true"
                        className="size-3.5 shrink-0 text-pitch"
                      />
                      <span>{copy.viewOnFpl}</span>
                    </a>
                  </div>
                </div>
              </section>
            </div>

            {/* COLUMN 2 (End Side — Left in AR, Right in EN): Full 15-Player 3D Stadium Pitch Flush with Top! */}
            <div className="space-y-2.5">
              {/* Mobile Bench Spotlight Pill */}
              {activeTab === "highest_bench" ? (
                <div className="flex justify-center lg:hidden">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-gold/55 bg-navy-deep px-3.5 py-1 text-xs font-black text-gold shadow-sm">
                    <Armchair aria-hidden="true" className="size-3.5" />
                    <span>
                      {format(copy.benchTrayBadge, {
                        pts: winner.pointsOnBench,
                      })}
                    </span>
                  </span>
                </div>
              ) : null}

              {/* Full 15-Player 3D Broadcast Stadium Pitch */}
              <div className="mx-auto w-full max-w-2xl lg:max-w-none">
                <ExclusiveStarPitch
                  locale={locale}
                  formation={winner.formation}
                  activeChip={winner.activeChip}
                  starters={winner.starters}
                  bench={winner.bench}
                  onSelectPlayer={setSelectedPlayer}
                />
              </div>
            </div>

            {/* Save 2x Retina Broadcast PNG Modal */}
            <SaveGwQuirksDialog
              open={saveOpen}
              onOpenChange={setSaveOpen}
              winner={winner}
              cohortSize={cohortSize}
              locale={locale}
            />
          </div>
        )}
      </Container>

      {/* Player Mini-Dossier Dialog when tapping any player card on the pitch */}
      <Dialog
        open={Boolean(selectedPlayer)}
        onOpenChange={(open) => {
          if (!open) setSelectedPlayer(null);
        }}
      >
        <DialogContent
          dir={dirFor(locale)}
          className="max-w-sm rounded-3xl p-5"
        >
          {selectedPlayer ? (
            <>
              <DialogHeader>
                <div className="flex items-center gap-3">
                  <div className="relative size-14 shrink-0 overflow-hidden rounded-2xl border border-slate-200 bg-slate-100">
                    <PlayerImage
                      code={selectedPlayer.code}
                      alt={selectedPlayer.webName}
                      size={110}
                      className="size-full object-cover object-top"
                    />
                  </div>
                  <div className="min-w-0 text-start">
                    <DialogTitle className="truncate font-heading text-lg font-black text-navy-deep">
                      {selectedPlayer.webName}
                    </DialogTitle>
                    <DialogDescription className="mt-0.5 flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                      {selectedPlayer.teamCode ? (
                        <TeamBadge
                          code={selectedPlayer.teamCode}
                          shortName={selectedPlayer.teamShortName}
                          className="size-4"
                        />
                      ) : null}
                      <span>{selectedPlayer.teamShortName}</span>
                      <span>·</span>
                      <span>
                        {positionLabel(selectedPlayer.positionId, dict)}
                      </span>
                    </DialogDescription>
                  </div>
                </div>
              </DialogHeader>

              <div className="mt-3 grid grid-cols-3 gap-2">
                <div className="rounded-2xl bg-slate-100 p-3 text-center">
                  <div className="font-heading text-xl font-black tabular-nums text-navy-deep">
                    {selectedPlayer.displayPoints}
                  </div>
                  <div className="mt-0.5 text-micro font-bold text-slate-600">
                    {copy.playerModal.gwPoints}
                  </div>
                </div>

                <div className="rounded-2xl bg-slate-100 p-3 text-center">
                  <div className="font-heading text-xl font-black tabular-nums text-navy-deep">
                    {selectedPlayer.rawPoints}
                  </div>
                  <div className="mt-0.5 text-micro font-bold text-slate-600">
                    {copy.playerModal.rawPoints}
                  </div>
                </div>

                <div className="rounded-2xl bg-slate-100 p-3 text-center">
                  <div
                    dir="ltr"
                    className="font-heading text-xl font-black tabular-nums text-navy-deep"
                  >
                    {`${selectedPlayer.multiplier}x` /* i18n-exempt: universal multiplier */}
                  </div>
                  <div className="mt-0.5 text-micro font-bold text-slate-600">
                    {copy.playerModal.multiplier}
                  </div>
                </div>
              </div>

              <div className="mt-2 flex flex-wrap gap-1.5">
                {selectedPlayer.isCaptain ? (
                  <span className="rounded-full bg-pitch px-2.5 py-1 text-micro font-extrabold text-navy-deep">
                    {copy.playerModal.captainTag}
                  </span>
                ) : null}
                {selectedPlayer.isVice ? (
                  <span className="rounded-full bg-navy px-2.5 py-1 text-micro font-extrabold text-white">
                    {copy.playerModal.viceTag}
                  </span>
                ) : null}
                {selectedPlayer.slotPosition > 11 ? (
                  <span className="rounded-full bg-slate-200 px-2.5 py-1 text-micro font-extrabold text-slate-700">
                    {copy.playerModal.benchTag}
                  </span>
                ) : null}
                {selectedPlayer.autoSubState === "in" ? (
                  <span className="rounded-full bg-pitch-soft px-2.5 py-1 text-micro font-extrabold text-pitch-strong">
                    {copy.playerModal.autoSubIn}
                  </span>
                ) : null}
                {selectedPlayer.autoSubState === "out" ? (
                  <span className="rounded-full bg-danger/15 px-2.5 py-1 text-micro font-extrabold text-danger">
                    {copy.playerModal.autoSubOut}
                  </span>
                ) : null}
              </div>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
