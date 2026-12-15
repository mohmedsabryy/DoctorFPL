"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ImageDown,
  LayoutGrid,
  List,
  RefreshCw,
  Shirt,
  SlidersHorizontal,
  UserRound,
} from "lucide-react";
import { Popover as PopoverPrimitive } from "radix-ui";
import { Container } from "@/components/container";
import { DreamTeamStarBadge } from "@/components/dream-team/dream-team-badge";
import { DreamTeamList } from "@/components/dream-team/dream-team-list";
import { DreamTeamPitch } from "@/components/dream-team/dream-team-pitch";
import { DreamTeamPlayerDialog } from "@/components/dream-team/dream-team-player-dialog";
import { SaveDreamTeamImageDialog } from "@/components/dream-team/save-dream-team-image-dialog";
import { useActiveLocale } from "@/components/locale-provider";
import { PlayerImage } from "@/components/player-image";
import { Spinner } from "@/components/ui/spinner";
import { dirFor, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type {
  DreamTeamBoardData,
  DreamTeamMetricLens,
  DreamTeamMode,
  DreamTeamPlayerItem,
  DreamTeamViewMode,
  DreamTeamVisualMode,
} from "@/lib/dream-team-types";
import { cn } from "@/lib/utils";

const METRIC_LENS_OPTIONS: readonly DreamTeamMetricLens[] = [
  "points",
  "price",
  "ownership",
  "bps",
  "dreamteam_count",
] as const;

function metricLensLabel(
  metric: DreamTeamMetricLens,
  copy: ReturnType<typeof getDictionary>["dreamTeam"]
): string {
  switch (metric) {
    case "price":
      return copy.metricPrice;
    case "ownership":
      return copy.metricOwnership;
    case "bps":
      return copy.metricBps;
    case "dreamteam_count":
      return copy.metricAppearances;
    case "points":
    default:
      return copy.metricPoints;
  }
}

function cacheKeyFor(mode: DreamTeamMode, gwId: number | null): string {
  return mode === "overall" ? "overall" : `gw:${gwId ?? 0}`;
}

function syncBrowserUrl(mode: DreamTeamMode, gwId: number | null) {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  if (mode === "overall") {
    url.searchParams.set("mode", "overall");
    url.searchParams.delete("gw");
  } else {
    url.searchParams.delete("mode");
    if (gwId !== null) {
      url.searchParams.set("gw", String(gwId));
    } else {
      url.searchParams.delete("gw");
    }
  }
  window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
}

/**
 * Interactive Official FPL Dream Team Hub (`/dream-team`):
 * - Mirrors the official FPL Team of the Week spotlight (GW Navigator, Total
 *   Points cyan scoreboard + Overall switch, Player of the Week cutout,
 *   Pitch vs List toggle, Metric lens, 3D Kits vs Photos, 1-tap Save Image).
 * - Zero DB load: fetches lazily from Redis-cached `/api/dream-team` with an
 *   in-memory client map so switching back to visited GWs is instant.
 */
export function DreamTeamHub({
  initialLocale,
  initialBoard,
}: {
  initialLocale: Locale;
  initialBoard: DreamTeamBoardData | null;
}) {
  const locale = useActiveLocale(initialLocale);
  const dict = getDictionary(locale);
  const copy = dict.dreamTeam;

  const [board, setBoard] = useState<DreamTeamBoardData | null>(initialBoard);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [viewMode, setViewMode] = useState<DreamTeamViewMode>("pitch");
  const [visualMode, setVisualMode] = useState<DreamTeamVisualMode>("kit");
  const [metricLens, setMetricLens] = useState<DreamTeamMetricLens>("points");
  const [gwPickerOpen, setGwPickerOpen] = useState(false);
  const [metricMenuOpen, setMetricMenuOpen] = useState(false);
  const [selectedPlayer, setSelectedPlayer] =
    useState<DreamTeamPlayerItem | null>(null);
  const [saveDialogOpen, setSaveDialogOpen] = useState(false);

  const clientCacheRef = useRef<Map<string, DreamTeamBoardData>>(new Map());
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (initialBoard) {
      clientCacheRef.current.set(
        cacheKeyFor(initialBoard.mode, initialBoard.gameweekId),
        initialBoard
      );
    }
  }, [initialBoard]);

  const loadSelection = useCallback(
    async (mode: DreamTeamMode, gwId: number | null) => {
      const key = cacheKeyFor(mode, gwId);
      const cached = clientCacheRef.current.get(key);
      if (cached) {
        setBoard(cached);
        setError(false);
        syncBrowserUrl(cached.mode, cached.gameweekId);
        return;
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setLoading(true);
      setError(false);

      try {
        const query =
          mode === "overall"
            ? "?mode=overall"
            : gwId !== null
              ? `?gw=${gwId}`
              : "";
        const res = await fetch(`/api/dream-team${query}`, {
          signal: controller.signal,
        });
        if (!res.ok) throw new Error("fetch_failed");
        const json = (await res.json()) as {
          ok: boolean;
          data?: DreamTeamBoardData;
        };
        if (!json.ok || !json.data) throw new Error("empty_payload");

        clientCacheRef.current.set(
          cacheKeyFor(json.data.mode, json.data.gameweekId),
          json.data
        );
        setBoard(json.data);
        syncBrowserUrl(json.data.mode, json.data.gameweekId);
      } catch (err) {
        if ((err as Error)?.name === "AbortError") return;
        setError(true);
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    },
    []
  );

  const gwIds = useMemo(
    () => (board ? board.availableGameweeks.map((g) => g.id) : []),
    [board]
  );

  const currentGwIdx = useMemo(() => {
    if (!board || board.mode !== "gw" || board.gameweekId === null) return -1;
    return gwIds.indexOf(board.gameweekId);
  }, [board, gwIds]);

  const prevGwId =
    board?.mode === "gw" && currentGwIdx > 0 ? gwIds[currentGwIdx - 1] : null;
  const nextGwId =
    board?.mode === "gw" &&
    currentGwIdx >= 0 &&
    currentGwIdx < gwIds.length - 1
      ? gwIds[currentGwIdx + 1]
      : null;

  if (!board) {
    return (
      <div className="flex flex-1 flex-col">
        <section className="bg-hero-arena text-white">
          <Container className="py-5 md:py-6">
            <div className="flex items-center gap-3">
              <DreamTeamStarBadge className="size-10 sm:size-11" />
              <h1 className="font-heading text-2xl font-extrabold tracking-tight sm:text-3xl">
                {copy.title}
              </h1>
            </div>
          </Container>
        </section>

        <Container className="py-12">
          <div className="mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-xs">
            <DreamTeamStarBadge className="mx-auto size-14" />
            <h2 className="mt-3 text-base font-extrabold text-navy-deep">
              {copy.unavailableTitle}
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              {copy.unavailableDesc}
            </p>
            <button
              type="button"
              onClick={() => void loadSelection("gw", null)}
              className="btn-tactile-navy mt-4 inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl px-4 text-xs font-extrabold text-white"
            >
              <RefreshCw className="size-3.5" />
              <span>{copy.retry}</span>
            </button>
          </div>
        </Container>
      </div>
    );
  }

  const activeScopeLabel =
    board.mode === "gw" && board.gameweekId !== null
      ? format(copy.gwLabel, { gw: board.gameweekId })
      : copy.overallLabel;

  const isOverall = board.mode === "overall";
  const topPlayer = board.topPlayer;

  return (
    <div className="flex flex-1 flex-col">
      {/* Zone 1: Clean Broadcast Hero Header */}
      <section className="bg-hero-arena text-white">
        <Container className="py-4 md:py-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <DreamTeamStarBadge className="size-9.5 shrink-0 sm:size-11" />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="truncate font-heading text-xl font-extrabold tracking-tight sm:text-2xl">
                    {copy.title}
                  </h1>
                  <span
                    dir="ltr"
                    className="inline-flex items-center rounded-full border border-white/18 bg-white/10 px-2.5 py-0.5 font-heading text-micro font-black text-pitch tabular-nums"
                  >
                    {board.formation}
                  </span>
                  {board.isProvisional ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-pitch/20 px-2 py-0.5 text-chip-gw font-extrabold text-pitch ring-1 ring-pitch/45">
                      <span className="size-1.5 animate-pulse rounded-full bg-pitch" />
                      <span>{copy.provisionalBadge}</span>
                    </span>
                  ) : null}
                </div>
                <p className="mt-0.5 truncate text-xs font-medium text-white/70">
                  {isOverall ? copy.subtitleOverall : copy.subtitleGw}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setSaveDialogOpen(true)}
              className="btn-save-image inline-flex h-9.5 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl px-3 text-xs font-extrabold text-white focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none sm:h-10 sm:px-3.5"
            >
              <ImageDown className="size-4 text-pitch" />
              <span>{copy.saveImage}</span>
            </button>
          </div>
        </Container>
      </section>

      {/* Zone 2: Official-Inspired Dream Team Spotlight & Pitch Workspace */}
      <Container className="py-4 sm:py-6">
        <div className="dream-team-stage-shell relative overflow-hidden rounded-3xl p-3 text-white sm:p-5">
          {/* Row A: Gameweek / Season Navigator */}
          <div className="flex items-center justify-between gap-2 pb-4 sm:mx-auto sm:max-w-md">
            <button
              type="button"
              disabled={loading || prevGwId === null}
              onClick={() => {
                if (prevGwId !== null) void loadSelection("gw", prevGwId);
              }}
              aria-label={copy.prevGwAria}
              className="flex size-9.5 shrink-0 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-white/10 text-white transition-colors hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-30 focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
            >
              <ChevronLeft className="size-5 rtl:rotate-180" />
            </button>

            <PopoverPrimitive.Root
              open={gwPickerOpen}
              onOpenChange={setGwPickerOpen}
            >
              <PopoverPrimitive.Trigger asChild>
                <button
                  type="button"
                  aria-label={copy.selectGwAria}
                  className="inline-flex h-9.5 cursor-pointer items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-4 font-heading text-sm font-black tracking-tight text-white transition-colors hover:border-pitch/55 hover:bg-white/16 focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none sm:text-base"
                >
                  <span>{activeScopeLabel}</span>
                  <ChevronDown
                    className={cn(
                      "size-4 text-studio-fpl-mint transition-transform duration-150",
                      gwPickerOpen && "rotate-180"
                    )}
                  />
                </button>
              </PopoverPrimitive.Trigger>

              <PopoverPrimitive.Portal>
                <PopoverPrimitive.Content
                  align="center"
                  side="bottom"
                  sideOffset={8}
                  collisionPadding={16}
                  dir={dirFor(locale)}
                  className="z-50 w-68 rounded-2xl border border-slate-200 bg-white p-3 text-navy-deep shadow-2xl focus:outline-none"
                >
                  <div className="mb-2 flex items-center justify-between px-1">
                    <span className="text-xs font-extrabold text-navy-deep">
                      {copy.pickerHeading}
                    </span>
                  </div>

                  {/* Season Overall Option */}
                  <button
                    type="button"
                    onClick={() => {
                      setGwPickerOpen(false);
                      void loadSelection("overall", null);
                    }}
                    className={cn(
                      "mb-2 flex w-full cursor-pointer items-center justify-between rounded-xl border px-3 py-2 text-xs font-extrabold transition-colors",
                      isOverall
                        ? "border-navy bg-navy text-white shadow-xs"
                        : "border-slate-200 bg-slate-50 text-navy-deep hover:border-navy/40"
                    )}
                  >
                    <span className="flex items-center gap-2">
                      <DreamTeamStarBadge
                        showOuterRing={false}
                        className="size-4.5"
                      />
                      <span>{copy.overallSwitchLabel}</span>
                    </span>
                    <ArrowRight className="size-3.5 rtl:rotate-180" />
                  </button>

                  {/* Played Gameweeks 2-Column Grid */}
                  <div className="grid max-h-60 grid-cols-2 gap-1.5 overflow-y-auto pe-0.5">
                    {[...board.availableGameweeks].reverse().map((gw) => {
                      const active = !isOverall && board.gameweekId === gw.id;
                      return (
                        <button
                          key={gw.id}
                          type="button"
                          onClick={() => {
                            setGwPickerOpen(false);
                            void loadSelection("gw", gw.id);
                          }}
                          className={cn(
                            "flex cursor-pointer items-center justify-center rounded-xl border py-2 text-xs font-bold tabular-nums transition-colors",
                            active
                              ? "border-navy bg-navy text-white shadow-xs"
                              : "border-slate-200 bg-white text-slate-700 hover:border-navy/40 hover:text-navy"
                          )}
                        >
                          {format(copy.gwLabel, { gw: gw.id })}
                        </button>
                      );
                    })}
                  </div>
                </PopoverPrimitive.Content>
              </PopoverPrimitive.Portal>
            </PopoverPrimitive.Root>

            <button
              type="button"
              disabled={loading || nextGwId === null}
              onClick={() => {
                if (nextGwId !== null) void loadSelection("gw", nextGwId);
              }}
              aria-label={copy.nextGwAria}
              className="flex size-9.5 shrink-0 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-white/10 text-white transition-colors hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-30 focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
            >
              <ChevronRight className="size-5 rtl:rotate-180" />
            </button>
          </div>

          {/* Row B: Dual Broadcast Spotlight (Total Points Tile + Overall Switch | Player of the Week) */}
          <div className="mx-auto grid max-w-xl grid-cols-[1fr_auto_1fr] items-center gap-3 pb-5 sm:gap-6">
            {/* Side 1: Total Points Scoreboard + Overall/GW Toggle */}
            <div className="flex flex-col items-center text-center">
              <span className="mb-2 text-xs font-bold text-white/80">
                {copy.totalPointsLabel}
              </span>

              <div className="dream-team-score-tile dream-team-score-box flex flex-col items-center justify-center rounded-2xl text-navy-deep">
                <span
                  dir="ltr"
                  className="font-heading text-3xl font-black leading-none tracking-tight tabular-nums sm:text-4xl"
                >
                  {board.totalPoints}
                </span>
              </div>

              <button
                type="button"
                disabled={loading}
                onClick={() => {
                  if (isOverall) {
                    void loadSelection("gw", board.latestAvailableGwId);
                  } else {
                    void loadSelection("overall", null);
                  }
                }}
                className="group mt-2.5 inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 text-xs font-extrabold text-white/90 transition-colors hover:bg-white/10 hover:text-studio-fpl-mint focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
              >
                <span>
                  {isOverall
                    ? format(copy.backToGwLabel, {
                        gw: board.latestAvailableGwId,
                      })
                    : copy.overallLink}
                </span>
                <ArrowRight className="size-3.5 text-studio-fpl-mint transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5" />
              </button>
            </div>

            {/* Subtle Center Hairline Divider */}
            <div
              aria-hidden="true"
              className="h-26 w-px bg-white/16 sm:h-30"
            />

            {/* Side 2: Official Player of the Week / Season */}
            <button
              type="button"
              onClick={() => setSelectedPlayer(topPlayer)}
              className="group flex cursor-pointer flex-col items-center text-center focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none rounded-2xl"
            >
              <span className="mb-2 text-xs font-bold text-white/80">
                {isOverall ? copy.playerOfSeasonLabel : copy.playerOfWeekLabel}
              </span>

              <div className="dream-team-star-pedestal dream-team-star-box relative overflow-hidden rounded-2xl transition-transform duration-200 group-hover:scale-105">
                <PlayerImage
                  code={topPlayer.code}
                  alt={topPlayer.webName}
                  size={500}
                  className="size-full object-cover object-top"
                />
              </div>

              <span
                dir="ltr"
                className="mt-2 max-w-full truncate font-heading text-sm font-black text-white group-hover:text-studio-fpl-mint sm:text-base"
              >
                {topPlayer.webName}
              </span>
              <span
                dir="ltr"
                className="mt-0.5 text-micro font-bold text-white/70 tabular-nums"
              >
                {`${topPlayer.team.shortName} · ${format(copy.ptsUnit, { pts: topPlayer.points })}`}
              </span>
            </button>
          </div>

          {/* Row C: Clean Single-Row Controls Strip (Pitch/List · 3D Kits/Photos · Metric Lens) */}
          <div className="dream-team-pitch-wrap mx-auto mb-4 flex flex-wrap items-center justify-between gap-2">
            {/* Start: Pitch vs List Segmented Switcher */}
            <div className="inline-flex items-center rounded-xl border border-white/14 bg-white/8 p-0.5">
              <button
                type="button"
                onClick={() => setViewMode("pitch")}
                className={cn(
                  "inline-flex h-8.5 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-xs font-extrabold transition-colors",
                  viewMode === "pitch"
                    ? "bg-white text-navy-deep shadow-xs"
                    : "text-white/75 hover:text-white"
                )}
              >
                <LayoutGrid className="size-3.5" />
                <span>{copy.viewPitch}</span>
              </button>

              <button
                type="button"
                onClick={() => setViewMode("list")}
                className={cn(
                  "inline-flex h-8.5 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-xs font-extrabold transition-colors",
                  viewMode === "list"
                    ? "bg-white text-navy-deep shadow-xs"
                    : "text-white/75 hover:text-white"
                )}
              >
                <List className="size-3.5" />
                <span>{copy.viewList}</span>
              </button>
            </div>

            {/* End: Pitch Controls (3D Kits / Photos + Metric Lens Dropdown) */}
            {viewMode === "pitch" ? (
              <div className="flex items-center gap-1.5">
                <div className="inline-flex items-center rounded-xl border border-white/14 bg-white/8 p-0.5">
                  <button
                    type="button"
                    onClick={() => setVisualMode("kit")}
                    className={cn(
                      "inline-flex h-8.5 cursor-pointer items-center gap-1 rounded-lg px-2.5 text-micro font-extrabold transition-colors",
                      visualMode === "kit"
                        ? "bg-pitch text-navy-deep shadow-xs"
                        : "text-white/75 hover:text-white"
                    )}
                  >
                    <Shirt className="size-3.5" />
                    <span>{copy.visualKits}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setVisualMode("photo")}
                    className={cn(
                      "inline-flex h-8.5 cursor-pointer items-center gap-1 rounded-lg px-2.5 text-micro font-extrabold transition-colors",
                      visualMode === "photo"
                        ? "bg-pitch text-navy-deep shadow-xs"
                        : "text-white/75 hover:text-white"
                    )}
                  >
                    <UserRound className="size-3.5" />
                    <span>{copy.visualPhotos}</span>
                  </button>
                </div>

                {/* Metric Lens Picker (Points · Price · Own % · BPS · TOTW ×) */}
                <PopoverPrimitive.Root
                  open={metricMenuOpen}
                  onOpenChange={setMetricMenuOpen}
                >
                  <PopoverPrimitive.Trigger asChild>
                    <button
                      type="button"
                      aria-label={copy.metricLensAria}
                      className="inline-flex h-9.5 cursor-pointer items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-2.5 text-micro font-extrabold text-white transition-colors hover:border-pitch/60 hover:bg-white/16 focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
                    >
                      <SlidersHorizontal className="size-3.5 text-studio-fpl-mint" />
                      <span>{metricLensLabel(metricLens, copy)}</span>
                      <ChevronDown
                        className={cn(
                          "size-3.5 opacity-80 transition-transform",
                          metricMenuOpen && "rotate-180"
                        )}
                      />
                    </button>
                  </PopoverPrimitive.Trigger>

                  <PopoverPrimitive.Portal>
                    <PopoverPrimitive.Content
                      align="end"
                      side="bottom"
                      sideOffset={6}
                      collisionPadding={12}
                      dir={dirFor(locale)}
                      className="z-50 w-40 rounded-xl border border-slate-200 bg-white p-1.5 text-navy-deep shadow-xl focus:outline-none"
                    >
                      {METRIC_LENS_OPTIONS.map((opt) => {
                        const active = metricLens === opt;
                        return (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => {
                              setMetricLens(opt);
                              setMetricMenuOpen(false);
                            }}
                            className={cn(
                              "flex w-full cursor-pointer items-center justify-between rounded-lg px-2.5 py-2 text-start text-xs font-bold transition-colors",
                              active
                                ? "bg-navy text-white"
                                : "text-slate-700 hover:bg-slate-100 hover:text-navy"
                            )}
                          >
                            <span>{metricLensLabel(opt, copy)}</span>
                          </button>
                        );
                      })}
                    </PopoverPrimitive.Content>
                  </PopoverPrimitive.Portal>
                </PopoverPrimitive.Root>
              </div>
            ) : null}
          </div>

          {/* Inline Error Banner if a GW Switch Fails */}
          {error ? (
            <div className="dream-team-pitch-wrap mx-auto mb-3 flex items-center justify-between gap-2 rounded-xl border border-danger/40 bg-danger/15 px-3.5 py-2 text-xs font-bold text-white">
              <span>{copy.unavailableTitle}</span>
              <button
                type="button"
                onClick={() => void loadSelection(board.mode, board.gameweekId)}
                className="cursor-pointer rounded-lg bg-white/15 px-2.5 py-1 text-micro font-extrabold hover:bg-white/25"
              >
                {copy.retry}
              </button>
            </div>
          ) : null}

          {/* Main Pitch or List View with Subtle Switch Loading Overlay */}
          <div className="relative">
            {loading ? (
              <div className="absolute inset-0 z-30 flex items-center justify-center rounded-2xl bg-navy-deep/55 backdrop-blur-xs">
                <Spinner className="size-8 text-pitch" />
              </div>
            ) : null}

            {viewMode === "pitch" ? (
              <DreamTeamPitch
                locale={locale}
                players={board.players}
                visualMode={visualMode}
                metricLens={metricLens}
                onSelectPlayer={setSelectedPlayer}
              />
            ) : (
              <DreamTeamList
                locale={locale}
                mode={board.mode}
                players={board.players}
                onSelectPlayer={setSelectedPlayer}
              />
            )}
          </div>
        </div>
      </Container>

      {/* Player GW/Season Breakdown Dialog */}
      <DreamTeamPlayerDialog
        open={selectedPlayer !== null}
        player={selectedPlayer}
        mode={board.mode}
        gameweekId={board.gameweekId}
        locale={locale}
        onClose={() => setSelectedPlayer(null)}
      />

      {/* 1-Tap 2x Retina Dream Team Image Save Dialog */}
      <SaveDreamTeamImageDialog
        open={saveDialogOpen}
        onOpenChange={setSaveDialogOpen}
        board={board}
        locale={locale}
        initialVisualMode={visualMode}
        metricLens={metricLens}
      />
    </div>
  );
}
