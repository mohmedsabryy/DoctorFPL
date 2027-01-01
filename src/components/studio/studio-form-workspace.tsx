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
  BarChart3,
  Download,
  Palette,
  Shirt,
  Sparkles,
  UserRound,
  Users,
} from "lucide-react";
import {
  StudioFormInspector,
  type StudioFormInspectorTab,
} from "@/components/studio/studio-form-inspector";
import {
  StudioFormStage,
  type ActiveFormPanelEntry,
} from "@/components/studio/studio-form-stage";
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
import type { PlayerHistoryItem } from "@/lib/player-types";
import { exportPlayerFormGraphic } from "@/lib/studio-form-exporter";
import {
  buildPlayerFormColumns,
  clampPhotoPan,
  clampPhotoZoom,
  createEmptyFormSlot,
  optimizeUploadedFormPhoto,
  resolveFormEndGw,
  type StudioFormSlotState,
  type StudioFormState,
} from "@/lib/studio-form-types";
import type {
  StudioBoardData,
  StudioEntityKind,
  StudioPlayerItem,
  StudioTeamRef,
  StudioVisualMode,
} from "@/lib/studio-types";
import { toastError, toastSuccess } from "@/lib/toast";
import { cn } from "@/lib/utils";

type MobileFormSheetKind = "picker" | "players" | "form" | "canvas" | null;

export type StudioFormWorkspaceHandle = {
  downloadPng: () => Promise<void>;
  copyImage: () => Promise<void>;
  nativeShare: () => Promise<void>;
  isReady: boolean;
};

// Session-scoped history cache & in-flight deduplicator (zero duplicate network hits)
const HISTORY_CACHE = new Map<number, PlayerHistoryItem[]>();
const INFLIGHT_HISTORY = new Map<number, Promise<PlayerHistoryItem[]>>();

async function fetchPlayerHistoryCached(
  playerId: number
): Promise<PlayerHistoryItem[]> {
  const cached = HISTORY_CACHE.get(playerId);
  if (cached) return cached;

  const inflight = INFLIGHT_HISTORY.get(playerId);
  if (inflight) return inflight;

  const promise = fetch(`/api/players/${playerId}/history`)
    .then(async (res) => {
      if (!res.ok) return [];
      const json = (await res.json()) as { data?: PlayerHistoryItem[] };
      return Array.isArray(json.data) ? json.data : [];
    })
    .catch(() => [])
    .then((rows) => {
      HISTORY_CACHE.set(playerId, rows);
      INFLIGHT_HISTORY.delete(playerId);
      return rows;
    });

  INFLIGHT_HISTORY.set(playerId, promise);
  return promise;
}

function buildInitialFormState(params: {
  locale: Locale;
  initialPlayerAId?: number | null;
  initialPlayerBId?: number | null;
}): StudioFormState {
  return {
    slotA: createEmptyFormSlot(params.initialPlayerAId ?? null),
    slotB: createEmptyFormSlot(params.initialPlayerBId ?? null),
    format: "square",
    backgroundId: "pl_blue_violet",
    customBgUrl: null,
    visualMode: "photo",
    pastGwCount: 4,
    showNextGw: true,
    showHomeAway: false,
    barTheme: "fpl_green",
    endMetric: "price",
    showTitle: false,
    titleText: "",
    graphicLocale: params.locale,
  };
}

export const StudioFormWorkspace = forwardRef<
  StudioFormWorkspaceHandle,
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
>(function StudioFormWorkspace(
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

  const [state, setState] = useState<StudioFormState>(() =>
    buildInitialFormState({
      locale,
      initialPlayerAId,
      initialPlayerBId,
    })
  );
  const [inspectorTab, setInspectorTab] =
    useState<StudioFormInspectorTab>("players");
  const [selectedSide, setSelectedSide] = useState<"a" | "b" | null>(null);
  const [targetPickSlot, setTargetPickSlot] = useState<"a" | "b" | null>(null);
  const [mobileSheet, setMobileSheet] = useState<MobileFormSheetKind>(null);
  const [historyVersion, setHistoryVersion] = useState(0);
  const [loadingIds, setLoadingIds] = useState<Set<number>>(() => new Set());

  const desktopSearchRef = useRef<HTMLInputElement | null>(null);
  const customBgUrlRef = useRef<string | null>(null);
  const slotAPhotoRef = useRef<string | null>(null);
  const slotBPhotoRef = useRef<string | null>(null);

  // Sync deep-link IDs if provided
  useEffect(() => {
    if (initialPlayerAId && playerMap.has(initialPlayerAId)) {
      setState((prev) =>
        prev.slotA.playerId === null
          ? { ...prev, slotA: { ...prev.slotA, playerId: initialPlayerAId } }
          : prev
      );
    }
    if (initialPlayerBId && playerMap.has(initialPlayerBId)) {
      setState((prev) =>
        prev.slotB.playerId === null &&
        initialPlayerBId !== prev.slotA.playerId
          ? { ...prev, slotB: { ...prev.slotB, playerId: initialPlayerBId } }
          : prev
      );
    }
  }, [initialPlayerAId, initialPlayerBId, playerMap]);

  // Revoke all client-side ObjectURLs on unmount
  useEffect(() => {
    return () => {
      if (customBgUrlRef.current) URL.revokeObjectURL(customBgUrlRef.current);
      if (slotAPhotoRef.current) URL.revokeObjectURL(slotAPhotoRef.current);
      if (slotBPhotoRef.current) URL.revokeObjectURL(slotBPhotoRef.current);
    };
  }, []);

  const teamByShortName = useMemo(() => {
    const map = new Map<string, StudioTeamRef>();
    for (const t of board.teams) {
      map.set(t.shortName.toUpperCase(), t);
    }
    return map;
  }, [board.teams]);

  const playerA = useMemo(
    () =>
      state.slotA.playerId !== null
        ? playerMap.get(state.slotA.playerId) ?? null
        : null,
    [state.slotA.playerId, playerMap]
  );
  const playerB = useMemo(
    () =>
      state.slotB.playerId !== null
        ? playerMap.get(state.slotB.playerId) ?? null
        : null,
    [state.slotB.playerId, playerMap]
  );

  // Fetch & cache GW match histories whenever selected players change
  useEffect(() => {
    const ids = [state.slotA.playerId, state.slotB.playerId].filter(
      (id): id is number => id !== null && !HISTORY_CACHE.has(id)
    );
    if (ids.length === 0) return;

    let cancelled = false;
    setLoadingIds((prev) => {
      const next = new Set(prev);
      for (const id of ids) next.add(id);
      return next;
    });

    for (const id of ids) {
      void fetchPlayerHistoryCached(id).then(() => {
        if (cancelled) return;
        setLoadingIds((prev) => {
          if (!prev.has(id)) return prev;
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
        setHistoryVersion((v) => v + 1);
      });
    }

    return () => {
      cancelled = true;
    };
  }, [state.slotA.playerId, state.slotB.playerId]);

  const activeSlots: ActiveFormPanelEntry[] = useMemo(() => {
    // Depend on historyVersion so columns recompute immediately once cached history arrives
    void historyVersion;
    const histA = playerA ? HISTORY_CACHE.get(playerA.id) ?? [] : [];
    const histB = playerB ? HISTORY_CACHE.get(playerB.id) ?? [] : [];
    const endGwId = resolveFormEndGw({
      historyA: histA,
      historyB: histB,
      currentGwId: board.currentGwId,
    });

    const out: ActiveFormPanelEntry[] = [];
    if (playerA) {
      out.push({
        side: "a",
        slot: state.slotA,
        player: playerA,
        columns: buildPlayerFormColumns({
          player: playerA,
          history: histA,
          teamByShortName,
          pastGwCount: state.pastGwCount,
          showNextGw: state.showNextGw,
          endGwId,
          nextGwId: board.currentGwId,
        }),
        loadingHistory: loadingIds.has(playerA.id),
      });
    }
    if (playerB) {
      out.push({
        side: "b",
        slot: state.slotB,
        player: playerB,
        columns: buildPlayerFormColumns({
          player: playerB,
          history: histB,
          teamByShortName,
          pastGwCount: state.pastGwCount,
          showNextGw: state.showNextGw,
          endGwId,
          nextGwId: board.currentGwId,
        }),
        loadingHistory: loadingIds.has(playerB.id),
      });
    }
    return out;
  }, [
    historyVersion,
    playerA,
    playerB,
    state.slotA,
    state.slotB,
    state.pastGwCount,
    state.showNextGw,
    teamByShortName,
    board.currentGwId,
    loadingIds,
  ]);

  const isReady = activeSlots.length >= 1;
  const selectedCount = activeSlots.length;

  useEffect(() => {
    onReadyChange(isReady);
  }, [isReady, onReadyChange]);

  const selectedEntityKeys = useMemo(() => {
    const keys = new Set<string>();
    if (state.slotA.playerId !== null) keys.add(`player:${state.slotA.playerId}`);
    if (state.slotB.playerId !== null) keys.add(`player:${state.slotB.playerId}`);
    return keys;
  }, [state.slotA.playerId, state.slotB.playerId]);

  const revokeSlotPhoto = useCallback((side: "a" | "b") => {
    const refObj = side === "a" ? slotAPhotoRef : slotBPhotoRef;
    if (refObj.current) {
      URL.revokeObjectURL(refObj.current);
      refObj.current = null;
    }
  }, []);

  const handleUpdateState = useCallback((patch: Partial<StudioFormState>) => {
    setState((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleUpdateSlot = useCallback(
    (side: "a" | "b", patch: Partial<StudioFormSlotState>) => {
      setState((prev) => {
        const key = side === "a" ? "slotA" : "slotB";
        const current = prev[key];
        const next: StudioFormSlotState = {
          ...current,
          ...patch,
          photoX:
            patch.photoX !== undefined
              ? clampPhotoPan(patch.photoX)
              : current.photoX,
          photoY:
            patch.photoY !== undefined
              ? clampPhotoPan(patch.photoY)
              : current.photoY,
          photoZoom:
            patch.photoZoom !== undefined
              ? clampPhotoZoom(patch.photoZoom)
              : current.photoZoom,
        };
        return { ...prev, [key]: next };
      });
    },
    []
  );

  const handleCommitPhotoPan = useCallback(
    (side: "a" | "b", photoX: number, photoY: number) => {
      handleUpdateSlot(side, { photoX, photoY });
    },
    [handleUpdateSlot]
  );

  const handleUploadSlotPhoto = useCallback(
    (side: "a" | "b", file: File) => {
      if (!file.type.startsWith("image/")) return;
      void optimizeUploadedFormPhoto(file, 1600).then((optimizedUrl) => {
        revokeSlotPhoto(side);
        if (side === "a") slotAPhotoRef.current = optimizedUrl;
        else slotBPhotoRef.current = optimizedUrl;

        setState((prev) => {
          const key = side === "a" ? "slotA" : "slotB";
          return {
            ...prev,
            [key]: {
              ...prev[key],
              customPhotoUrl: optimizedUrl,
              photoX: 0,
              photoY: 0,
              photoZoom: 1,
            },
          };
        });
        setSelectedSide(side);
      });
    },
    [revokeSlotPhoto]
  );

  const handleClearSlotPhoto = useCallback(
    (side: "a" | "b") => {
      revokeSlotPhoto(side);
      setState((prev) => {
        const key = side === "a" ? "slotA" : "slotB";
        return {
          ...prev,
          [key]: {
            ...prev[key],
            customPhotoUrl: null,
            photoX: 0,
            photoY: 0,
            photoZoom: 1,
          },
        };
      });
    },
    [revokeSlotPhoto]
  );

  const handleResetSlotPhotoTransform = useCallback(
    (side: "a" | "b") => {
      handleUpdateSlot(side, { photoX: 0, photoY: 0, photoZoom: 1 });
    },
    [handleUpdateSlot]
  );

  const handleSelectEntity = useCallback(
    (entityKind: StudioEntityKind, entityId: number) => {
      if (entityKind !== "player") return;
      setState((prev) => {
        if (targetPickSlot === "a") {
          if (prev.slotB.playerId === entityId) {
            // Swap slots cleanly including their custom photos
            const tmp = slotAPhotoRef.current;
            slotAPhotoRef.current = slotBPhotoRef.current;
            slotBPhotoRef.current = tmp;
            return { ...prev, slotA: prev.slotB, slotB: prev.slotA };
          }
          revokeSlotPhoto("a");
          return { ...prev, slotA: createEmptyFormSlot(entityId) };
        }
        if (targetPickSlot === "b") {
          if (prev.slotA.playerId === entityId) {
            const tmp = slotAPhotoRef.current;
            slotAPhotoRef.current = slotBPhotoRef.current;
            slotBPhotoRef.current = tmp;
            return { ...prev, slotA: prev.slotB, slotB: prev.slotA };
          }
          revokeSlotPhoto("b");
          return { ...prev, slotB: createEmptyFormSlot(entityId) };
        }

        // Toggle off if already selected
        if (prev.slotA.playerId === entityId) {
          revokeSlotPhoto("a");
          return { ...prev, slotA: createEmptyFormSlot(null) };
        }
        if (prev.slotB.playerId === entityId) {
          revokeSlotPhoto("b");
          return { ...prev, slotB: createEmptyFormSlot(null) };
        }

        // Auto-place into first open slot (1 or 2 players max)
        if (prev.slotA.playerId === null) {
          return { ...prev, slotA: createEmptyFormSlot(entityId) };
        }
        if (prev.slotB.playerId === null) {
          return { ...prev, slotB: createEmptyFormSlot(entityId) };
        }
        return prev;
      });

      if (targetPickSlot) {
        setSelectedSide(targetPickSlot);
        setTargetPickSlot(null);
        setMobileSheet(null);
      }
    },
    [targetPickSlot, revokeSlotPhoto]
  );

  const handleRequestPickSlot = useCallback((side: "a" | "b") => {
    setTargetPickSlot(side);
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      setMobileSheet("picker");
    } else {
      desktopSearchRef.current?.focus();
    }
  }, []);

  const handleClearSlot = useCallback(
    (side: "a" | "b") => {
      revokeSlotPhoto(side);
      setState((prev) =>
        side === "a"
          ? { ...prev, slotA: createEmptyFormSlot(null) }
          : { ...prev, slotB: createEmptyFormSlot(null) }
      );
      if (selectedSide === side) setSelectedSide(null);
    },
    [revokeSlotPhoto, selectedSide]
  );

  const handleFlipPlayers = useCallback(() => {
    const tmp = slotAPhotoRef.current;
    slotAPhotoRef.current = slotBPhotoRef.current;
    slotBPhotoRef.current = tmp;
    setState((prev) => ({
      ...prev,
      slotA: prev.slotB,
      slotB: prev.slotA,
    }));
  }, []);

  const handleLoadSampleDuel = useCallback(() => {
    const sorted = [...board.players]
      .filter((p) => p.positionId === 3 || p.positionId === 4)
      .sort((a, b) => (b.form ?? 0) - (a.form ?? 0) || b.totalPoints - a.totalPoints);
    const first = sorted[0] ?? board.players[0];
    const second =
      sorted.find((p) => p.id !== first?.id && p.team.id !== first?.team.id) ??
      sorted[1] ??
      board.players[1];
    if (!first) return;
    revokeSlotPhoto("a");
    revokeSlotPhoto("b");
    setState((prev) => ({
      ...prev,
      slotA: createEmptyFormSlot(first.id),
      slotB: createEmptyFormSlot(second?.id ?? null),
    }));
    setSelectedSide("a");
  }, [board.players, revokeSlotPhoto]);

  const handleUploadBackground = useCallback((file: File) => {
    if (!file.type.startsWith("image/")) return;
    void optimizeUploadedFormPhoto(file, 1600).then((nextUrl) => {
      if (customBgUrlRef.current) {
        URL.revokeObjectURL(customBgUrlRef.current);
      }
      customBgUrlRef.current = nextUrl;
      setState((prev) => ({
        ...prev,
        customBgUrl: nextUrl,
        backgroundId: "custom",
      }));
    });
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
        prev.backgroundId === "custom" ? "pl_blue_violet" : prev.backgroundId,
    }));
  }, []);

  const runExport = useCallback(
    async (action: "download" | "copy" | "share") => {
      if (activeSlots.length === 0) {
        toastError("studio-form-empty", copy.formSelectBeforeExport);
        return;
      }
      onExportingChange(true);
      try {
        const result = await exportPlayerFormGraphic({
          state,
          activeSlots: activeSlots.map(({ slot, player, columns }) => ({
            slot,
            player,
            columns,
          })),
        });

        const triggerDownload = () => {
          const link = document.createElement("a");
          link.href = result.dataUrl;
          link.download = result.filename;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          trackEvent("studio_export_png", {
            workspace: "player_form",
            action: "download",
          });
          toastSuccess("studio-form-download", copy.downloadReady);
        };

        if (action === "download") {
          triggerDownload();
        } else if (action === "copy") {
          if (
            typeof navigator !== "undefined" &&
            navigator.clipboard &&
            typeof window.ClipboardItem !== "undefined"
          ) {
            await navigator.clipboard.write([
              new window.ClipboardItem({ "image/png": result.blob }),
            ]);
            trackEvent("studio_export_png", {
              workspace: "player_form",
              action: "copy",
            });
            onCopiedJustNow();
            toastSuccess("studio-form-copy", copy.copiedImage);
          } else {
            triggerDownload();
          }
        } else {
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
              title: copy.toolPlayerForm,
            });
            trackEvent("studio_export_png", {
              workspace: "player_form",
              action: "share",
            });
          } else {
            triggerDownload();
          }
        }
      } catch (err) {
        if ((err as Error)?.name !== "AbortError") {
          toastError("studio-form-export-err", copy.exportFailed);
        }
      } finally {
        onExportingChange(false);
      }
    },
    [activeSlots, state, copy, onExportingChange, onCopiedJustNow]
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
      ? copy.formPickPlayer1
      : targetPickSlot === "b"
        ? copy.formPickPlayer2Optional
        : null;

  return (
    <div>
      {/* =====================================================================
          DESKTOP WORKSPACE (lg+): Clean 3-Zone Studio Grid
          ===================================================================== */}
      <div className="hidden lg:grid lg:grid-cols-[var(--studio-sidebar-w)_minmax(0,1fr)_var(--studio-inspector-w)] lg:items-start lg:gap-4">
        {/* Zone 1 (Start): Fast Player Picker (1 or 2 Players) */}
        <aside className="studio-panel-surface flex h-[var(--studio-panel-max-h)] flex-col rounded-2xl p-3">
          <div className="mb-2.5 flex items-center justify-between">
            <h2 className="text-sm font-extrabold text-navy-deep">
              {copy.formPlayersHeading}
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

        {/* Zone 2 (Center): Live Player Form Stage + Quick Bar */}
        <main className="flex min-w-0 flex-col">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            {visualModeQuickSwitcher}

            <div className="flex items-center gap-2">
              {selectedCount === 2 ? (
                <button
                  type="button"
                  onClick={handleFlipPlayers}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-navy/15 bg-white px-3 py-1.5 text-micro font-bold text-navy shadow-xs transition-colors hover:bg-slate-50"
                >
                  <ArrowLeftRight className="size-3.5 text-pitch-strong" />
                  <span>{copy.cmpFlipSides}</span>
                </button>
              ) : selectedCount === 0 ? (
                <button
                  type="button"
                  onClick={handleLoadSampleDuel}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-navy/15 bg-white px-3 py-1.5 text-micro font-bold text-navy shadow-xs transition-colors hover:bg-slate-50"
                >
                  <Sparkles className="size-3.5 text-pitch-strong" />
                  <span>{copy.formSampleSplit}</span>
                </button>
              ) : (
                <span className="text-micro font-medium text-slate-500">
                  {copy.formTapSlotHint}
                </span>
              )}
            </div>
          </div>

          <StudioFormStage
            uiLocale={locale}
            state={state}
            activeSlots={activeSlots}
            selectedSide={selectedSide}
            onSelectSide={setSelectedSide}
            onCommitPhotoPan={handleCommitPhotoPan}
            onUploadSlotPhoto={handleUploadSlotPhoto}
            onClearSlotPhoto={handleClearSlotPhoto}
            onResetSlotPhotoTransform={handleResetSlotPhotoTransform}
            onRequestPickSlot={handleRequestPickSlot}
            onFlipPlayers={handleFlipPlayers}
            onClearSlot={handleClearSlot}
            onLoadSampleDuel={handleLoadSampleDuel}
          />
        </main>

        {/* Zone 3 (End): Focused 3-Tab Inspector */}
        <aside className="studio-panel-surface flex h-[var(--studio-panel-max-h)] flex-col rounded-2xl p-3">
          <StudioFormInspector
            locale={locale}
            activeTab={inspectorTab}
            onTabChange={setInspectorTab}
            state={state}
            playerA={playerA}
            playerB={playerB}
            onUpdateState={handleUpdateState}
            onUpdateSlot={handleUpdateSlot}
            onUploadSlotPhoto={handleUploadSlotPhoto}
            onClearSlotPhoto={handleClearSlotPhoto}
            onResetSlotPhotoTransform={handleResetSlotPhotoTransform}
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

          {selectedCount === 2 ? (
            <button
              type="button"
              onClick={handleFlipPlayers}
              className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-navy/15 bg-white px-2.5 py-1.5 text-micro font-bold text-navy shadow-xs"
            >
              <ArrowLeftRight className="size-3.5 text-pitch-strong" />
              <span>{copy.cmpFlipShort}</span>
            </button>
          ) : selectedCount === 0 ? (
            <button
              type="button"
              onClick={handleLoadSampleDuel}
              className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-navy/15 bg-white px-2.5 py-1.5 text-micro font-bold text-navy shadow-xs"
            >
              <Sparkles className="size-3.5 text-pitch-strong" />
              <span>{copy.formSampleSplit}</span>
            </button>
          ) : null}
        </div>

        <StudioFormStage
          uiLocale={locale}
          state={state}
          activeSlots={activeSlots}
          selectedSide={selectedSide}
          onSelectSide={setSelectedSide}
          onCommitPhotoPan={handleCommitPhotoPan}
          onUploadSlotPhoto={handleUploadSlotPhoto}
          onClearSlotPhoto={handleClearSlotPhoto}
          onResetSlotPhotoTransform={handleResetSlotPhotoTransform}
          onRequestPickSlot={handleRequestPickSlot}
          onFlipPlayers={handleFlipPlayers}
          onClearSlot={handleClearSlot}
          onLoadSampleDuel={handleLoadSampleDuel}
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
            onClick={() => setMobileSheet("players")}
            className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl py-2 text-micro font-extrabold text-navy transition-colors hover:bg-slate-100 active:scale-95"
          >
            <UserRound className="size-4 text-navy" />
            <span>{copy.formTabPlayers}</span>
          </button>

          <button
            type="button"
            onClick={() => setMobileSheet("form")}
            className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl py-2 text-micro font-extrabold text-navy transition-colors hover:bg-slate-100 active:scale-95"
          >
            <BarChart3 className="size-4 text-navy" />
            <span>{copy.formTabChart}</span>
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
                ? targetPrompt ?? copy.formPlayersHeading
                : mobileSheet === "players"
                  ? copy.formTabPlayers
                  : mobileSheet === "form"
                    ? copy.formTabChart
                    : copy.tabCanvas}
            </DialogTitle>
            <DialogDescription className="sr-only">
              {copy.toolPlayerForm}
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
              <StudioFormInspector
                locale={locale}
                activeTab={mobileSheet}
                onTabChange={(next) => setMobileSheet(next)}
                state={state}
                playerA={playerA}
                playerB={playerB}
                onUpdateState={handleUpdateState}
                onUpdateSlot={handleUpdateSlot}
                onUploadSlotPhoto={handleUploadSlotPhoto}
                onClearSlotPhoto={handleClearSlotPhoto}
                onResetSlotPhotoTransform={handleResetSlotPhotoTransform}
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
