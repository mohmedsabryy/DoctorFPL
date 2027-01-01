"use client";

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ArrowLeftRight,
  Download,
  Layers,
  Palette,
  Shirt,
  SlidersHorizontal,
  Sparkles,
  UserRound,
  Users,
} from "lucide-react";
import {
  StudioCompareInspector,
  type StudioCompareInspectorTab,
} from "@/components/studio/studio-compare-inspector";
import { StudioCompareStage } from "@/components/studio/studio-compare-stage";
import { StudioPlayerPicker } from "@/components/studio/studio-player-picker";
import { trackEvent } from "@/lib/analytics";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import type { Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { exportPlayerCompareGraphic } from "@/lib/studio-compare-exporter";
import {
  COMPARE_DEFAULT_OUTFIELD_STATS,
  COMPARE_MAX_STATS,
  resolveEffectiveCompareStats,
  type CompareStatId,
  type StudioCompareState,
} from "@/lib/studio-compare-types";
import type {
  StudioBoardData,
  StudioEntityKind,
  StudioPlayerItem,
  StudioVisualMode,
} from "@/lib/studio-types";
import { toastError, toastSuccess } from "@/lib/toast";
import { cn } from "@/lib/utils";

type MobileCompareSheetKind = "picker" | "data" | "style" | "canvas" | null;

export type StudioCompareWorkspaceHandle = {
  downloadPng: () => Promise<void>;
  copyImage: () => Promise<void>;
  nativeShare: () => Promise<void>;
  isReady: boolean;
};

function buildInitialCompareState(params: {
  locale: Locale;
  initialPlayerAId?: number | null;
  initialPlayerBId?: number | null;
}): StudioCompareState {
  return {
    playerAId: params.initialPlayerAId ?? null,
    playerBId: params.initialPlayerBId ?? null,
    format: "portrait",
    surfaceStyle: "split_broadcast",
    backgroundId: "doctor_navy",
    customBgUrl: null,
    visualMode: "photo",
    fixturesCount: 5,
    showSetPieces: true,
    showAvailabilityFlags: true,
    showTitle: true,
    titleText: "",
    selectedStats: [...COMPARE_DEFAULT_OUTFIELD_STATS],
    customStatsActive: false,
    graphicLocale: params.locale,
  };
}

export const StudioCompareWorkspace = forwardRef<
  StudioCompareWorkspaceHandle,
  {
    locale: Locale;
    board: StudioBoardData;
    playerMap: Map<number, StudioPlayerItem>;
    initialPlayerAId?: number | null;
    initialPlayerBId?: number | null;
    exporting: boolean;
    onExportingChange: (val: boolean) => void;
    onCopiedJustNow: () => void;
    onReadyChange: (ready: boolean) => void;
  }
>(function StudioCompareWorkspace(
  {
    locale,
    board,
    playerMap,
    initialPlayerAId = null,
    initialPlayerBId = null,
    exporting,
    onExportingChange,
    onCopiedJustNow,
    onReadyChange,
  },
  ref
) {
  const copy = getDictionary(locale).studio;

  const [state, setState] = useState<StudioCompareState>(() =>
    buildInitialCompareState({
      locale,
      initialPlayerAId,
      initialPlayerBId,
    })
  );
  const [inspectorTab, setInspectorTab] =
    useState<StudioCompareInspectorTab>("data");
  const [activeSlot, setActiveSlot] = useState<"a" | "b" | null>(null);
  const [targetPickSlot, setTargetPickSlot] = useState<"a" | "b" | null>(null);
  const [mobileSheet, setMobileSheet] = useState<MobileCompareSheetKind>(null);

  const desktopSearchRef = useRef<HTMLInputElement | null>(null);
  const customBgUrlRef = useRef<string | null>(null);

  // Sync deep-link query params if provided after initial hydration
  useEffect(() => {
    if (initialPlayerAId && playerMap.has(initialPlayerAId)) {
      setState((prev) =>
        prev.playerAId === null ? { ...prev, playerAId: initialPlayerAId } : prev
      );
    }
    if (initialPlayerBId && playerMap.has(initialPlayerBId)) {
      setState((prev) =>
        prev.playerBId === null && initialPlayerBId !== prev.playerAId
          ? { ...prev, playerBId: initialPlayerBId }
          : prev
      );
    }
  }, [initialPlayerAId, initialPlayerBId, playerMap]);

  useEffect(() => {
    return () => {
      if (customBgUrlRef.current) URL.revokeObjectURL(customBgUrlRef.current);
    };
  }, []);

  const playerA = useMemo(
    () => (state.playerAId !== null ? playerMap.get(state.playerAId) ?? null : null),
    [state.playerAId, playerMap]
  );
  const playerB = useMemo(
    () => (state.playerBId !== null ? playerMap.get(state.playerBId) ?? null : null),
    [state.playerBId, playerMap]
  );

  const isReady = playerA !== null && playerB !== null;

  useEffect(() => {
    onReadyChange(isReady);
  }, [isReady, onReadyChange]);

  const selectedCount = (playerA ? 1 : 0) + (playerB ? 1 : 0);

  const selectedEntityKeys = useMemo(() => {
    const keys = new Set<string>();
    if (state.playerAId !== null) keys.add(`player:${state.playerAId}`);
    if (state.playerBId !== null) keys.add(`player:${state.playerBId}`);
    return keys;
  }, [state.playerAId, state.playerBId]);

  const handleUpdateState = useCallback(
    (patch: Partial<StudioCompareState>) => {
      setState((prev) => ({ ...prev, ...patch }));
    },
    []
  );

  const handleSelectEntity = useCallback(
    (entityKind: StudioEntityKind, entityId: number) => {
      if (entityKind !== "player") return;
      setState((prev) => {
        if (targetPickSlot === "a") {
          if (prev.playerBId === entityId) {
            return { ...prev, playerAId: entityId, playerBId: prev.playerAId };
          }
          return { ...prev, playerAId: entityId };
        }
        if (targetPickSlot === "b") {
          if (prev.playerAId === entityId) {
            return { ...prev, playerBId: entityId, playerAId: prev.playerBId };
          }
          return { ...prev, playerBId: entityId };
        }

        // Toggle off if already selected
        if (prev.playerAId === entityId) {
          return { ...prev, playerAId: null };
        }
        if (prev.playerBId === entityId) {
          return { ...prev, playerBId: null };
        }

        // Auto-place into first open slot
        if (prev.playerAId === null) {
          return { ...prev, playerAId: entityId };
        }
        if (prev.playerBId === null) {
          return { ...prev, playerBId: entityId };
        }
        return prev;
      });

      if (targetPickSlot) {
        setTargetPickSlot(null);
        setActiveSlot(null);
        setMobileSheet(null);
      }
    },
    [targetPickSlot]
  );

  const handleRequestPickSlot = useCallback((slot: "a" | "b") => {
    setTargetPickSlot(slot);
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      setMobileSheet("picker");
    } else {
      desktopSearchRef.current?.focus();
    }
  }, []);

  const handleClearSlot = useCallback((slot: "a" | "b") => {
    setState((prev) =>
      slot === "a" ? { ...prev, playerAId: null } : { ...prev, playerBId: null }
    );
  }, []);

  const handleFlipPlayers = useCallback(() => {
    setState((prev) => ({
      ...prev,
      playerAId: prev.playerBId,
      playerBId: prev.playerAId,
    }));
  }, []);

  const handleLoadSampleDuel = useCallback(() => {
    const sorted = [...board.players].sort(
      (a, b) => b.totalPoints - a.totalPoints
    );
    const first = sorted[0];
    const second = sorted.find(
      (p) => first && p.id !== first.id && p.team.id !== first.team.id
    );
    if (!first || !second) return;
    setState((prev) => ({
      ...prev,
      playerAId: first.id,
      playerBId: second.id,
    }));
    setActiveSlot(null);
    setTargetPickSlot(null);
  }, [board.players]);

  const handleToggleStat = useCallback(
    (statId: CompareStatId) => {
      setState((prev) => {
        const pA = prev.playerAId !== null ? playerMap.get(prev.playerAId) : null;
        const pB = prev.playerBId !== null ? playerMap.get(prev.playerBId) : null;
        const current = resolveEffectiveCompareStats(prev, pA, pB);
        const exists = current.includes(statId);

        if (exists) {
          if (current.length <= 1) return prev;
          return {
            ...prev,
            customStatsActive: true,
            selectedStats: current.filter((s) => s !== statId),
          };
        }

        if (current.length >= COMPARE_MAX_STATS) return prev;
        return {
          ...prev,
          customStatsActive: true,
          selectedStats: [...current, statId],
        };
      });
    },
    [playerMap]
  );

  const handleResetStats = useCallback(() => {
    setState((prev) => ({
      ...prev,
      customStatsActive: false,
      selectedStats: [...COMPARE_DEFAULT_OUTFIELD_STATS],
    }));
  }, []);

  const handleUploadBackground = useCallback((file: File) => {
    const nextUrl = URL.createObjectURL(file);
    if (customBgUrlRef.current) URL.revokeObjectURL(customBgUrlRef.current);
    customBgUrlRef.current = nextUrl;
    setState((prev) => ({
      ...prev,
      customBgUrl: nextUrl,
      backgroundId: "custom",
    }));
  }, []);

  const handleClearCustomBackground = useCallback(() => {
    if (customBgUrlRef.current) {
      URL.revokeObjectURL(customBgUrlRef.current);
      customBgUrlRef.current = null;
    }
    setState((prev) => ({
      ...prev,
      customBgUrl: null,
      backgroundId:
        prev.backgroundId === "custom" ? "doctor_navy" : prev.backgroundId,
    }));
  }, []);

  const runExport = useCallback(
    async (mode: "download" | "copy" | "share") => {
      if (!playerA || !playerB) {
        toastError("studio-cmp-empty", copy.cmpPickBothBeforeExport);
        return;
      }

      onExportingChange(true);
      try {
        const result = await exportPlayerCompareGraphic({
          state,
          playerA,
          playerB,
          currentGwId: board.currentGwId,
        });

        if (mode === "download") {
          const link = document.createElement("a");
          link.href = result.dataUrl;
          link.download = result.filename;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          trackEvent("studio_export_png", {
            workspace: "player_compare",
            action: "download",
          });
          toastSuccess("studio-cmp-download", copy.downloadReady);
          return;
        }

        if (mode === "copy") {
          if (
            typeof navigator !== "undefined" &&
            navigator.clipboard &&
            typeof window.ClipboardItem !== "undefined"
          ) {
            await navigator.clipboard.write([
              new window.ClipboardItem({ "image/png": result.blob }),
            ]);
            trackEvent("studio_export_png", {
              workspace: "player_compare",
              action: "copy",
            });
            onCopiedJustNow();
            toastSuccess("studio-cmp-copy", copy.copiedImage);
          } else {
            const link = document.createElement("a");
            link.href = result.dataUrl;
            link.download = result.filename;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            toastSuccess("studio-cmp-download", copy.downloadReady);
          }
          return;
        }

        const file = new File([result.blob], result.filename, {
          type: "image/png",
        });
        if (
          typeof navigator !== "undefined" &&
          navigator.share &&
          navigator.canShare?.({ files: [file] })
        ) {
          await navigator.share({
            files: [file],
            title: copy.toolCompare,
          });
          trackEvent("studio_export_png", {
            workspace: "player_compare",
            action: "share",
          });
        } else {
          const link = document.createElement("a");
          link.href = result.dataUrl;
          link.download = result.filename;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          trackEvent("studio_export_png", {
            workspace: "player_compare",
            action: "download",
          });
          toastSuccess("studio-cmp-download", copy.downloadReady);
        }
      } catch (err) {
        if ((err as Error)?.name !== "AbortError") {
          toastError("studio-cmp-err", copy.exportFailed);
        }
      } finally {
        onExportingChange(false);
      }
    },
    [
      playerA,
      playerB,
      state,
      board.currentGwId,
      copy,
      onExportingChange,
      onCopiedJustNow,
    ]
  );

  useImperativeHandle(
    ref,
    () => ({
      downloadPng: () => runExport("download"),
      copyImage: () => runExport("copy"),
      nativeShare: () => runExport("share"),
      isReady,
    }),
    [runExport, isReady]
  );

  const visualModeQuickSwitcher = (
    <div className="inline-flex items-center rounded-xl border border-slate-200/90 bg-white p-0.5 shadow-xs">
      {(["photo", "kit"] as StudioVisualMode[]).map((mode) => {
        const active = state.visualMode === mode;
        return (
          <button
            key={mode}
            type="button"
            onClick={() => handleUpdateState({ visualMode: mode })}
            className={cn(
              "inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1 text-micro font-bold transition-colors",
              active
                ? "bg-navy text-white shadow-xs"
                : "text-slate-600 hover:text-navy"
            )}
          >
            {mode === "photo" ? (
              <UserRound className="size-3.5" />
            ) : (
              <Shirt className="size-3.5" />
            )}
            <span>
              {mode === "photo" ? copy.visualPhoto : copy.visualKit3d}
            </span>
          </button>
        );
      })}
    </div>
  );

  const targetPrompt =
    targetPickSlot === "a"
      ? copy.cmpPickPlayerA
      : targetPickSlot === "b"
        ? copy.cmpPickPlayerB
        : null;

  return (
    <div>
      {/* =====================================================================
          DESKTOP WORKSPACE (lg+): Clean 3-Zone Studio Grid
          ===================================================================== */}
      <div className="hidden lg:grid lg:grid-cols-[var(--studio-sidebar-w)_minmax(0,1fr)_var(--studio-inspector-w)] lg:items-start lg:gap-4">
        {/* Zone 1 (Start): Fast Player Picker */}
        <aside className="studio-panel-surface flex h-[var(--studio-panel-max-h)] flex-col rounded-2xl p-3">
          <div className="mb-2.5 flex items-center justify-between">
            <h2 className="text-sm font-extrabold text-navy-deep">
              {copy.cmpPlayersHeading}
            </h2>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-micro font-bold text-slate-600 tabular-nums">
              {selectedCount}/2
            </span>
          </div>
          <StudioPlayerPicker
            locale={locale}
            players={board.players}
            managers={board.managers}
            teams={board.teams}
            selectedEntityKeys={selectedEntityKeys}
            totalSelectedCount={selectedCount}
            visualMode={state.visualMode}
            isSwapping={targetPickSlot !== null}
            hideManagers
            maxSelection={2}
            targetPrompt={targetPrompt}
            onClearTarget={() => setTargetPickSlot(null)}
            onSelectEntity={handleSelectEntity}
            onCancelSwap={() => setTargetPickSlot(null)}
            searchInputRef={desktopSearchRef}
            className="min-h-0 flex-1"
          />
        </aside>

        {/* Zone 2 (Center): Live Comparison Stage + Quick Actions */}
        <main className="flex min-w-0 flex-col">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            {visualModeQuickSwitcher}

            <div className="flex items-center gap-2">
              {isReady ? (
                <button
                  type="button"
                  onClick={handleFlipPlayers}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-navy/15 bg-white px-3 py-1.5 text-micro font-bold text-navy shadow-xs transition-colors hover:bg-slate-50"
                >
                  <ArrowLeftRight className="size-3.5 text-pitch-strong" />
                  <span>{copy.cmpFlipSides}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleLoadSampleDuel}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-navy/15 bg-white px-3 py-1.5 text-micro font-bold text-navy shadow-xs transition-colors hover:bg-slate-50"
                >
                  <Sparkles className="size-3.5 text-pitch-strong" />
                  <span>{copy.cmpSampleDuel}</span>
                </button>
              )}
            </div>
          </div>

          <StudioCompareStage
            uiLocale={locale}
            state={state}
            playerA={playerA}
            playerB={playerB}
            currentGwId={board.currentGwId}
            activeSlot={activeSlot}
            onSelectSlot={setActiveSlot}
            onRequestPickSlot={handleRequestPickSlot}
            onFlipPlayers={handleFlipPlayers}
            onClearSlot={handleClearSlot}
          />
        </main>

        {/* Zone 3 (End): Focused 3-Tab Inspector */}
        <aside className="studio-panel-surface flex h-[var(--studio-panel-max-h)] flex-col rounded-2xl p-3">
          <StudioCompareInspector
            locale={locale}
            activeTab={inspectorTab}
            onTabChange={setInspectorTab}
            state={state}
            playerA={playerA}
            playerB={playerB}
            currentGwId={board.currentGwId}
            onUpdateState={handleUpdateState}
            onToggleStat={handleToggleStat}
            onResetStats={handleResetStats}
            onRequestPickSlot={handleRequestPickSlot}
            onClearSlot={handleClearSlot}
            onFlipPlayers={handleFlipPlayers}
            onLoadSampleDuel={handleLoadSampleDuel}
            onUploadBackground={handleUploadBackground}
            onClearCustomBackground={handleClearCustomBackground}
          />
        </aside>
      </div>

      {/* =====================================================================
          MOBILE & TABLET WORKSPACE (< lg): Compact Stage + Bottom Dock Sheets
          ===================================================================== */}
      <div className="flex flex-col gap-3 lg:hidden">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {visualModeQuickSwitcher}

          {isReady ? (
            <button
              type="button"
              onClick={handleFlipPlayers}
              className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-navy/15 bg-white px-2.5 py-1.5 text-micro font-bold text-navy shadow-xs"
            >
              <ArrowLeftRight className="size-3.5 text-pitch-strong" />
              <span>{copy.cmpFlipShort}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleLoadSampleDuel}
              className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-navy/15 bg-white px-2.5 py-1.5 text-micro font-bold text-navy shadow-xs"
            >
              <Sparkles className="size-3.5 text-pitch-strong" />
              <span>{copy.cmpSampleDuel}</span>
            </button>
          )}
        </div>

        <StudioCompareStage
          uiLocale={locale}
          state={state}
          playerA={playerA}
          playerB={playerB}
          currentGwId={board.currentGwId}
          activeSlot={activeSlot}
          onSelectSlot={setActiveSlot}
          onRequestPickSlot={handleRequestPickSlot}
          onFlipPlayers={handleFlipPlayers}
          onClearSlot={handleClearSlot}
          compact
        />

        {/* Mobile 4-Button Tool Dock */}
        <div className="studio-mobile-action-dock grid grid-cols-4 gap-1.5 rounded-2xl p-1.5">
          <button
            type="button"
            onClick={() => setMobileSheet("picker")}
            className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl py-2 text-micro font-extrabold text-navy transition-colors hover:bg-slate-100 active:scale-95"
          >
            <Users className="size-4 text-pitch-strong" />
            <span>
              {copy.tabPlayers} ({selectedCount}/2)
            </span>
          </button>

          <button
            type="button"
            onClick={() => setMobileSheet("data")}
            className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl py-2 text-micro font-extrabold text-navy transition-colors hover:bg-slate-100 active:scale-95"
          >
            <SlidersHorizontal className="size-4 text-navy" />
            <span>{copy.cmpTabData}</span>
          </button>

          <button
            type="button"
            onClick={() => setMobileSheet("style")}
            className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl py-2 text-micro font-extrabold text-navy transition-colors hover:bg-slate-100 active:scale-95"
          >
            <Layers className="size-4 text-navy" />
            <span>{copy.cmpTabStyle}</span>
          </button>

          <button
            type="button"
            onClick={() => setMobileSheet("canvas")}
            className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl py-2 text-micro font-extrabold text-navy transition-colors hover:bg-slate-100 active:scale-95"
          >
            <Palette className="size-4 text-navy" />
            <span>{copy.tabCanvas}</span>
          </button>
        </div>

        {/* Full-Width Primary Mobile Download CTA */}
        <button
          type="button"
          disabled={exporting || !isReady}
          onClick={() => void runExport("download")}
          className="btn-tactile-pitch inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl px-4 text-sm font-extrabold text-navy-deep disabled:cursor-not-allowed disabled:opacity-45"
        >
          {exporting ? (
            <Spinner className="size-4 text-navy-deep" />
          ) : (
            <Download className="size-4 stroke-[2.5]" />
          )}
          <span>{copy.downloadGraphic}</span>
        </button>
      </div>

      {/* =====================================================================
          MOBILE BOTTOM SHEETS
          ===================================================================== */}
      <Dialog
        open={mobileSheet !== null}
        onOpenChange={(open) => {
          if (!open) {
            setMobileSheet(null);
            setTargetPickSlot(null);
          }
        }}
      >
        <DialogContent className="flex max-h-[var(--studio-sheet-max-h)] flex-col gap-3 overflow-hidden rounded-3xl p-4 sm:max-w-lg">
          <DialogHeader className="shrink-0">
            <DialogTitle className="text-base font-extrabold text-navy-deep">
              {mobileSheet === "picker"
                ? targetPrompt ?? copy.cmpPlayersHeading
                : mobileSheet === "data"
                  ? copy.cmpTabData
                  : mobileSheet === "style"
                    ? copy.cmpTabStyle
                    : copy.tabCanvas}
            </DialogTitle>
            <DialogDescription className="sr-only">
              {copy.toolCompare}
            </DialogDescription>
          </DialogHeader>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {mobileSheet === "picker" ? (
              <StudioPlayerPicker
                locale={locale}
                players={board.players}
                managers={board.managers}
                teams={board.teams}
                selectedEntityKeys={selectedEntityKeys}
                totalSelectedCount={selectedCount}
                visualMode={state.visualMode}
                isSwapping={targetPickSlot !== null}
                hideManagers
                maxSelection={2}
                targetPrompt={targetPrompt}
                onClearTarget={() => setTargetPickSlot(null)}
                onSelectEntity={handleSelectEntity}
                onCancelSwap={() => setTargetPickSlot(null)}
                className="h-[62dvh]"
              />
            ) : mobileSheet ? (
              <StudioCompareInspector
                locale={locale}
                activeTab={mobileSheet}
                onTabChange={(next) => setMobileSheet(next)}
                state={state}
                playerA={playerA}
                playerB={playerB}
                currentGwId={board.currentGwId}
                onUpdateState={handleUpdateState}
                onToggleStat={handleToggleStat}
                onResetStats={handleResetStats}
                onRequestPickSlot={handleRequestPickSlot}
                onClearSlot={handleClearSlot}
                onFlipPlayers={handleFlipPlayers}
                onLoadSampleDuel={handleLoadSampleDuel}
                onUploadBackground={handleUploadBackground}
                onClearCustomBackground={handleClearCustomBackground}
                hideTabs
              />
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
});
