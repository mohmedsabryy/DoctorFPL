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
  Download,
  Layers,
  Palette,
  Shirt,
  Sparkles,
  Trash2,
  UserRound,
  Users,
} from "lucide-react";
import { StudioPlayerPicker } from "@/components/studio/studio-player-picker";
import {
  StudioTeamInspector,
  type StudioTeamInspectorTab,
} from "@/components/studio/studio-team-inspector";
import { StudioTeamStage } from "@/components/studio/studio-team-stage";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { exportTeamRevealGraphic } from "@/lib/studio-team-exporter";
import { positionBadgeShort } from "@/lib/studio-team-layout";
import {
  buildEmptyFormationSlots,
  buildTemplateTeamSlots,
  computeTeamRevealSummary,
  remapSlotsToFormation,
  type StudioTeamRevealState,
  type TeamRevealFormation,
  type TeamRevealSlot,
} from "@/lib/studio-team-types";
import type {
  StudioAvailabilityFlag,
  StudioBoardData,
  StudioCaptainBadge,
  StudioEntityKind,
  StudioPlayerItem,
  StudioVisualMode,
} from "@/lib/studio-types";
import { toastError, toastSuccess } from "@/lib/toast";
import { cn } from "@/lib/utils";

type MobileTeamSheetKind = "picker" | "squad" | "card" | "canvas" | null;

export type StudioTeamWorkspaceHandle = {
  downloadPng: () => Promise<void>;
  copyImage: () => Promise<void>;
  nativeShare: () => Promise<void>;
  hasAnyPlayer: boolean;
};

function buildInitialTeamState(
  locale: Locale,
  board: StudioBoardData
): StudioTeamRevealState {
  const defaultFormation: TeamRevealFormation = "3-4-3";
  return {
    formation: defaultFormation,
    slots: buildEmptyFormationSlots(defaultFormation),
    showBench: true,
    format: "portrait",
    backgroundId: "pl_blue_violet",
    customBgUrl: null,
    cardTheme: "doctor_broadcast",
    visualMode: "photo",
    sublineMetric: "next_fixture",
    showAvailabilityFlags: true,
    showClubBadge: false,
    showHeader: true,
    showGwBadge: true,
    titleText: getDictionary(locale).studio.trDefaultHeaderTitle,
    gameweekNumber: board.currentGwId ?? 16,
    activeChip: "none",
    showTeamValue: true,
    showBank: true,
    customBankTenths: null,
    graphicLocale: locale,
  };
}

export const StudioTeamWorkspace = forwardRef<
  StudioTeamWorkspaceHandle,
  {
    locale: Locale;
    board: StudioBoardData;
    playerMap: Map<number, StudioPlayerItem>;
    exporting: boolean;
    onExportingChange: (val: boolean) => void;
    onCopiedJustNow: () => void;
    onHasPlayersChange: (hasPlayers: boolean) => void;
  }
>(function StudioTeamWorkspace(
  {
    locale,
    board,
    playerMap,
    exporting,
    onExportingChange,
    onCopiedJustNow,
    onHasPlayersChange,
  },
  ref
) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.studio;

  const [state, setState] = useState<StudioTeamRevealState>(() =>
    buildInitialTeamState(locale, board)
  );
  const [inspectorTab, setInspectorTab] =
    useState<StudioTeamInspectorTab>("squad");
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [editingUid, setEditingUid] = useState<string | null>(null);
  const [targetPickUid, setTargetPickUid] = useState<string | null>(null);
  const [swapSourceUid, setSwapSourceUid] = useState<string | null>(null);
  const [mobileSheet, setMobileSheet] = useState<MobileTeamSheetKind>(null);
  const [headerFocusSignal, setHeaderFocusSignal] = useState(0);

  const desktopSearchRef = useRef<HTMLInputElement | null>(null);
  const customBgUrlRef = useRef<string | null>(null);
  const slotPhotoUrlsRef = useRef<Map<string, string>>(new Map());

  useEffect(() => {
    const slotUrls = slotPhotoUrlsRef.current;
    return () => {
      if (customBgUrlRef.current) URL.revokeObjectURL(customBgUrlRef.current);
      for (const url of slotUrls.values()) URL.revokeObjectURL(url);
      slotUrls.clear();
    };
  }, []);

  const summary = useMemo(
    () => computeTeamRevealSummary(state, playerMap),
    [state, playerMap]
  );

  useEffect(() => {
    onHasPlayersChange(summary.filledCount > 0);
  }, [summary.filledCount, onHasPlayersChange]);

  const selectedEntityKeys = useMemo(() => {
    const keys = new Set<string>();
    const visible = state.showBench
      ? state.slots
      : state.slots.filter((s) => s.zone === "starter");
    for (const s of visible) {
      if (s.playerId !== null) keys.add(`player:${s.playerId}`);
    }
    return keys;
  }, [state.slots, state.showBench]);

  const targetedSlot = useMemo(
    () =>
      targetPickUid
        ? state.slots.find((s) => s.uid === targetPickUid) ?? null
        : null,
    [state.slots, targetPickUid]
  );

  const targetPrompt = useMemo(() => {
    if (!targetedSlot) return null;
    const posLabel = positionBadgeShort(
      targetedSlot.expectedPos,
      locale,
      dictionary
    );
    return format(copy.trPickSlotPrompt, { pos: posLabel });
  }, [targetedSlot, locale, dictionary, copy.trPickSlotPrompt]);

  const handleUpdateState = useCallback(
    (patch: Partial<StudioTeamRevealState>) => {
      setState((prev) => ({ ...prev, ...patch }));
    },
    []
  );

  const handleChangeFormation = useCallback(
    (formation: TeamRevealFormation) => {
      setState((prev) => ({
        ...prev,
        formation,
        slots: remapSlotsToFormation(prev.slots, formation, playerMap),
      }));
      setSelectedUid(null);
      setEditingUid(null);
      setTargetPickUid(null);
      setSwapSourceUid(null);
    },
    [playerMap]
  );

  const handleLoadTemplateTeam = useCallback(() => {
    for (const url of slotPhotoUrlsRef.current.values()) {
      URL.revokeObjectURL(url);
    }
    slotPhotoUrlsRef.current.clear();
    setState((prev) => ({
      ...prev,
      slots: buildTemplateTeamSlots(prev.formation, board.players),
    }));
    setSelectedUid(null);
    setEditingUid(null);
    setTargetPickUid(null);
    setSwapSourceUid(null);
  }, [board.players]);

  const handleClearPitch = useCallback(() => {
    for (const url of slotPhotoUrlsRef.current.values()) {
      URL.revokeObjectURL(url);
    }
    slotPhotoUrlsRef.current.clear();
    setState((prev) => ({
      ...prev,
      slots: buildEmptyFormationSlots(prev.formation),
    }));
    setSelectedUid(null);
    setEditingUid(null);
    setTargetPickUid(null);
    setSwapSourceUid(null);
  }, []);

  const handleSelectEntity = useCallback(
    (_entityKind: StudioEntityKind, playerId: number) => {
      const player = playerMap.get(playerId);
      if (!player) return;

      setState((prev) => {
        const nextSlots = prev.slots.map((s) => ({ ...s }));
        const existingIdx = nextSlots.findIndex((s) => s.playerId === playerId);

        // Mode A: Filling or replacing a specifically targeted pitch slot
        if (targetPickUid) {
          const targetIdx = nextSlots.findIndex((s) => s.uid === targetPickUid);
          if (targetIdx < 0) return prev;
          const target = nextSlots[targetIdx];

          if (existingIdx >= 0 && existingIdx !== targetIdx) {
            // Seamlessly swap player out of their old slot into the target slot
            const other = nextSlots[existingIdx];
            const prevTargetPlayerId = target.playerId;
            target.playerId = other.playerId;
            target.customName = other.customName;
            target.customSubtext = other.customSubtext;
            target.customPhotoUrl = other.customPhotoUrl;
            target.availabilityFlag = other.availabilityFlag;
            target.visualModeOverride = other.visualModeOverride;

            other.playerId = prevTargetPlayerId;
            other.captainBadge = "none";
            other.customName = undefined;
            other.customSubtext = undefined;
            other.customPhotoUrl = null;
            other.availabilityFlag = "auto";
            other.visualModeOverride = undefined;
          } else if (existingIdx < 0) {
            target.playerId = playerId;
            target.customName = undefined;
            target.customSubtext = undefined;
            target.customPhotoUrl = null;
            target.availabilityFlag = "auto";
            target.visualModeOverride = undefined;
          }

          return { ...prev, slots: nextSlots };
        }

        // Mode B: Toggle off if already placed on pitch
        if (existingIdx >= 0) {
          const removed = nextSlots[existingIdx];
          const oldUrl = slotPhotoUrlsRef.current.get(removed.uid);
          if (oldUrl) {
            URL.revokeObjectURL(oldUrl);
            slotPhotoUrlsRef.current.delete(removed.uid);
          }
          nextSlots[existingIdx] = {
            ...removed,
            playerId: null,
            captainBadge: "none",
            availabilityFlag: "auto",
            visualModeOverride: undefined,
            customName: undefined,
            customSubtext: undefined,
            customPhotoUrl: null,
          };
          return { ...prev, slots: nextSlots };
        }

        // Mode C: Smart Auto-Place into matching empty starter -> matching empty bench -> any empty slot
        const eligible = prev.showBench
          ? nextSlots
          : nextSlots.filter((s) => s.zone === "starter");

        const dest =
          eligible.find(
            (s) =>
              s.zone === "starter" &&
              s.playerId === null &&
              s.expectedPos === player.positionId
          ) ??
          eligible.find(
            (s) =>
              s.zone === "bench" &&
              s.playerId === null &&
              s.expectedPos === player.positionId
          ) ??
          eligible.find((s) => s.zone === "bench" && s.playerId === null) ??
          eligible.find((s) => s.playerId === null);

        if (!dest) return prev;
        dest.playerId = playerId;
        dest.availabilityFlag = "auto";
        return { ...prev, slots: nextSlots };
      });

      if (targetPickUid) {
        setTargetPickUid(null);
        setMobileSheet(null);
      }
    },
    [playerMap, targetPickUid]
  );

  const handlePickForSlot = useCallback((uid: string) => {
    setTargetPickUid(uid);
    setSelectedUid(null);
    setSwapSourceUid(null);
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      setMobileSheet("picker");
    } else {
      desktopSearchRef.current?.focus();
    }
  }, []);

  const handleStartSwapPositions = useCallback((uid: string) => {
    setSwapSourceUid(uid);
    setSelectedUid(null);
    setTargetPickUid(null);
  }, []);

  const handleCompleteSwapPositions = useCallback(
    (sourceUid: string, targetUid: string) => {
      setState((prev) => {
        const next = prev.slots.map((s) => ({ ...s }));
        const a = next.find((s) => s.uid === sourceUid);
        const b = next.find((s) => s.uid === targetUid);
        if (!a || !b) return prev;

        const payloadA = {
          playerId: a.playerId,
          captainBadge: a.captainBadge,
          availabilityFlag: a.availabilityFlag,
          visualModeOverride: a.visualModeOverride,
          customName: a.customName,
          customSubtext: a.customSubtext,
          customPhotoUrl: a.customPhotoUrl,
        };
        const payloadB = {
          playerId: b.playerId,
          captainBadge: b.captainBadge,
          availabilityFlag: b.availabilityFlag,
          visualModeOverride: b.visualModeOverride,
          customName: b.customName,
          customSubtext: b.customSubtext,
          customPhotoUrl: b.customPhotoUrl,
        };

        Object.assign(a, payloadB);
        Object.assign(b, payloadA);
        // Never keep a captaincy badge on a bench slot
        if (a.zone === "bench") a.captainBadge = "none";
        if (b.zone === "bench") b.captainBadge = "none";
        return { ...prev, slots: next };
      });
      setSwapSourceUid(null);
      setSelectedUid(null);
    },
    []
  );

  const handleSetCaptain = useCallback(
    (uid: string, badge: StudioCaptainBadge) => {
      setState((prev) => ({
        ...prev,
        slots: prev.slots.map((s) => {
          if (s.uid === uid) return { ...s, captainBadge: badge };
          // Enforce unique Captain (C/TC) and unique Vice-Captain (V) across squad
          if (
            (badge === "C" || badge === "TC") &&
            (s.captainBadge === "C" || s.captainBadge === "TC")
          ) {
            return { ...s, captainBadge: "none" };
          }
          if (badge === "V" && s.captainBadge === "V") {
            return { ...s, captainBadge: "none" };
          }
          return s;
        }),
      }));
    },
    []
  );

  const handleSetAvailability = useCallback(
    (uid: string, flag: StudioAvailabilityFlag) => {
      setState((prev) => ({
        ...prev,
        slots: prev.slots.map((s) =>
          s.uid === uid ? { ...s, availabilityFlag: flag } : s
        ),
      }));
    },
    []
  );

  const handleToggleSlotVisual = useCallback((uid: string) => {
    setState((prev) => ({
      ...prev,
      slots: prev.slots.map((s) => {
        if (s.uid !== uid) return s;
        const curr = s.visualModeOverride ?? prev.visualMode;
        return { ...s, visualModeOverride: curr === "kit" ? "photo" : "kit" };
      }),
    }));
  }, []);

  const handleClearSlot = useCallback((uid: string) => {
    const oldUrl = slotPhotoUrlsRef.current.get(uid);
    if (oldUrl) {
      URL.revokeObjectURL(oldUrl);
      slotPhotoUrlsRef.current.delete(uid);
    }
    setState((prev) => ({
      ...prev,
      slots: prev.slots.map((s) =>
        s.uid === uid
          ? {
              ...s,
              playerId: null,
              captainBadge: "none",
              availabilityFlag: "auto",
              visualModeOverride: undefined,
              customName: undefined,
              customSubtext: undefined,
              customPhotoUrl: null,
            }
          : s
      ),
    }));
    setSelectedUid((curr) => (curr === uid ? null : curr));
    setEditingUid((curr) => (curr === uid ? null : curr));
  }, []);

  const handleUpdateSlot = useCallback(
    (uid: string, patch: Partial<TeamRevealSlot>) => {
      setState((prev) => ({
        ...prev,
        slots: prev.slots.map((s) => (s.uid === uid ? { ...s, ...patch } : s)),
      }));
    },
    []
  );

  const handleUploadSlotPhoto = useCallback((uid: string, file: File) => {
    const nextUrl = URL.createObjectURL(file);
    const oldUrl = slotPhotoUrlsRef.current.get(uid);
    if (oldUrl) URL.revokeObjectURL(oldUrl);
    slotPhotoUrlsRef.current.set(uid, nextUrl);

    setState((prev) => ({
      ...prev,
      slots: prev.slots.map((s) =>
        s.uid === uid ? { ...s, customPhotoUrl: nextUrl } : s
      ),
    }));
  }, []);

  const handleClearSlotPhoto = useCallback((uid: string) => {
    const oldUrl = slotPhotoUrlsRef.current.get(uid);
    if (oldUrl) {
      URL.revokeObjectURL(oldUrl);
      slotPhotoUrlsRef.current.delete(uid);
    }
    setState((prev) => ({
      ...prev,
      slots: prev.slots.map((s) =>
        s.uid === uid ? { ...s, customPhotoUrl: null } : s
      ),
    }));
  }, []);

  const handleResetSlotDefaults = useCallback((uid: string) => {
    const oldUrl = slotPhotoUrlsRef.current.get(uid);
    if (oldUrl) {
      URL.revokeObjectURL(oldUrl);
      slotPhotoUrlsRef.current.delete(uid);
    }
    setState((prev) => ({
      ...prev,
      slots: prev.slots.map((s) =>
        s.uid === uid
          ? {
              ...s,
              customName: undefined,
              customSubtext: undefined,
              customPhotoUrl: null,
              availabilityFlag: "auto",
              visualModeOverride: undefined,
            }
          : s
      ),
    }));
  }, []);

  const handleEditSlotText = useCallback((uid: string) => {
    setEditingUid(uid);
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      setMobileSheet("squad");
    } else {
      setInspectorTab("squad");
    }
  }, []);

  const handleEditHeader = useCallback(() => {
    setSelectedUid(null);
    setSwapSourceUid(null);
    setHeaderFocusSignal((n) => n + 1);
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      setMobileSheet("canvas");
    } else {
      setInspectorTab("canvas");
    }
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
        prev.backgroundId === "custom" ? "pl_blue_violet" : prev.backgroundId,
    }));
  }, []);

  const downloadPng = useCallback(async () => {
    if (summary.filledCount === 0) {
      toastError("studio-team-empty", copy.trAddPlayerBeforeExport);
      return;
    }
    onExportingChange(true);
    try {
      const result = await exportTeamRevealGraphic({ state, playerMap });
      const link = document.createElement("a");
      link.href = result.dataUrl;
      link.download = result.filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      toastSuccess("studio-team-download", copy.downloadReady);
    } catch {
      toastError("studio-team-export-err", copy.exportFailed);
    } finally {
      onExportingChange(false);
    }
  }, [summary.filledCount, state, playerMap, copy, onExportingChange]);

  const copyImage = useCallback(async () => {
    if (summary.filledCount === 0) {
      toastError("studio-team-empty", copy.trAddPlayerBeforeExport);
      return;
    }
    onExportingChange(true);
    try {
      const result = await exportTeamRevealGraphic({ state, playerMap });
      if (
        typeof navigator !== "undefined" &&
        navigator.clipboard &&
        typeof window.ClipboardItem !== "undefined"
      ) {
        await navigator.clipboard.write([
          new window.ClipboardItem({ "image/png": result.blob }),
        ]);
        onCopiedJustNow();
        toastSuccess("studio-team-copy", copy.copiedImage);
      } else {
        const link = document.createElement("a");
        link.href = result.dataUrl;
        link.download = result.filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        toastSuccess("studio-team-download", copy.downloadReady);
      }
    } catch {
      toastError("studio-team-copy-err", copy.exportFailed);
    } finally {
      onExportingChange(false);
    }
  }, [
    summary.filledCount,
    state,
    playerMap,
    copy,
    onExportingChange,
    onCopiedJustNow,
  ]);

  const nativeShare = useCallback(async () => {
    if (summary.filledCount === 0) {
      toastError("studio-team-empty", copy.trAddPlayerBeforeExport);
      return;
    }
    onExportingChange(true);
    try {
      const result = await exportTeamRevealGraphic({ state, playerMap });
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
          title: copy.toolTeamReveal,
        });
      } else {
        const link = document.createElement("a");
        link.href = result.dataUrl;
        link.download = result.filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        toastSuccess("studio-team-download", copy.downloadReady);
      }
    } catch (err) {
      if ((err as Error)?.name !== "AbortError") {
        toastError("studio-team-share-err", copy.exportFailed);
      }
    } finally {
      onExportingChange(false);
    }
  }, [summary.filledCount, state, playerMap, copy, onExportingChange]);

  useImperativeHandle(
    ref,
    () => ({
      downloadPng,
      copyImage,
      nativeShare,
      hasAnyPlayer: summary.filledCount > 0,
    }),
    [downloadPng, copyImage, nativeShare, summary.filledCount]
  );

  const visualModeQuickSwitcher = (
    <div className="inline-flex items-center rounded-xl border border-slate-200/90 bg-white p-0.5 shadow-xs">
      {(["photo", "kit"] as StudioVisualMode[]).map((mode) => {
        const active = state.visualMode === mode;
        return (
          <button
            key={mode}
            type="button"
            onClick={() =>
              handleUpdateState({
                visualMode: mode,
                slots: state.slots.map((s) => ({
                  ...s,
                  visualModeOverride: undefined,
                })),
              })
            }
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

  return (
    <>
      {/* =====================================================================
          DESKTOP WORKSPACE (lg+): 3-Zone Team Reveal Studio Grid
          ===================================================================== */}
      <div className="hidden lg:grid lg:grid-cols-[var(--studio-sidebar-w)_minmax(0,1fr)_var(--studio-inspector-w)] lg:items-start lg:gap-4">
        {/* Zone 1 (Start): Fast Players Picker */}
        <aside className="studio-panel-surface flex h-[var(--studio-panel-max-h)] flex-col rounded-2xl p-3">
          <div className="mb-2.5 flex items-center justify-between">
            <h2 className="text-sm font-extrabold text-navy-deep">
              {copy.tabPlayers}
            </h2>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-micro font-bold text-slate-600 tabular-nums">
              {summary.filledCount}/{summary.totalSlots}
            </span>
          </div>
          <StudioPlayerPicker
            locale={locale}
            players={board.players}
            managers={board.managers}
            teams={board.teams}
            selectedEntityKeys={selectedEntityKeys}
            totalSelectedCount={summary.filledCount}
            visualMode={state.visualMode}
            isSwapping={false}
            hideManagers
            maxSelection={summary.totalSlots}
            preferredPosition={targetedSlot?.expectedPos ?? null}
            targetPrompt={targetPrompt}
            onClearTarget={() => setTargetPickUid(null)}
            onSelectEntity={handleSelectEntity}
            searchInputRef={desktopSearchRef}
            className="min-h-0 flex-1"
          />
        </aside>

        {/* Zone 2 (Center): GPU Live 3D Pitch Stage + Quick Controls */}
        <main className="flex min-w-0 flex-col">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            {visualModeQuickSwitcher}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleLoadTemplateTeam}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-navy/15 bg-white px-2.5 py-1.5 text-micro font-bold text-navy shadow-xs transition-colors hover:bg-slate-50"
              >
                <Sparkles className="size-3.5 text-pitch-strong" />
                <span>{copy.trLoadTemplate}</span>
              </button>

              {summary.filledCount > 0 ? (
                <button
                  type="button"
                  onClick={handleClearPitch}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-danger/20 bg-danger/5 px-2.5 py-1.5 text-micro font-bold text-danger transition-colors hover:bg-danger/10"
                >
                  <Trash2 className="size-3" />
                  <span>{copy.trClearPitch}</span>
                </button>
              ) : null}
            </div>
          </div>

          <StudioTeamStage
            uiLocale={locale}
            state={state}
            playerMap={playerMap}
            selectedUid={selectedUid}
            targetPickUid={targetPickUid}
            swapSourceUid={swapSourceUid}
            onSelectUid={setSelectedUid}
            onPickForSlot={handlePickForSlot}
            onStartSwapPositions={handleStartSwapPositions}
            onCompleteSwapPositions={handleCompleteSwapPositions}
            onCancelSwapPositions={() => setSwapSourceUid(null)}
            onSetCaptain={handleSetCaptain}
            onSetAvailability={handleSetAvailability}
            onToggleSlotVisual={handleToggleSlotVisual}
            onEditSlotText={handleEditSlotText}
            onEditHeader={handleEditHeader}
            onClearSlot={handleClearSlot}
          />
        </main>

        {/* Zone 3 (End): Focused 3-Tab Team Inspector */}
        <aside className="studio-panel-surface flex h-[var(--studio-panel-max-h)] flex-col rounded-2xl p-3">
          <StudioTeamInspector
            locale={locale}
            activeTab={inspectorTab}
            onTabChange={setInspectorTab}
            state={state}
            playerMap={playerMap}
            editingUid={editingUid}
            onCloseEditing={() => setEditingUid(null)}
            onUpdateState={handleUpdateState}
            onChangeFormation={handleChangeFormation}
            onLoadTemplateTeam={handleLoadTemplateTeam}
            onClearPitch={handleClearPitch}
            onUpdateSlot={handleUpdateSlot}
            onUploadSlotPhoto={handleUploadSlotPhoto}
            onClearSlotPhoto={handleClearSlotPhoto}
            onResetSlotDefaults={handleResetSlotDefaults}
            onUploadBackground={handleUploadBackground}
            onClearCustomBackground={handleClearCustomBackground}
            headerFocusSignal={headerFocusSignal}
          />
        </aside>
      </div>

      {/* =====================================================================
          MOBILE-FIRST WORKSPACE (< lg): Live Pitch + Bottom Control Dock
          ===================================================================== */}
      <div className="space-y-3 lg:hidden">
        <div className="flex items-center justify-between gap-2">
          {visualModeQuickSwitcher}

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleLoadTemplateTeam}
              className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-navy/15 bg-white px-2.5 py-1.5 text-micro font-bold text-navy shadow-xs active:scale-95"
            >
              <Sparkles className="size-3 text-pitch-strong" />
              <span>{copy.trTemplateShort}</span>
            </button>
            {summary.filledCount > 0 ? (
              <button
                type="button"
                onClick={handleClearPitch}
                className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-danger/20 bg-danger/5 px-2 py-1.5 text-micro font-bold text-danger active:scale-95"
              >
                <Trash2 className="size-3" />
                <span>{copy.clearAll}</span>
              </button>
            ) : null}
          </div>
        </div>

        <StudioTeamStage
          uiLocale={locale}
          state={state}
          playerMap={playerMap}
          selectedUid={selectedUid}
          targetPickUid={targetPickUid}
          swapSourceUid={swapSourceUid}
          onSelectUid={setSelectedUid}
          onPickForSlot={handlePickForSlot}
          onStartSwapPositions={handleStartSwapPositions}
          onCompleteSwapPositions={handleCompleteSwapPositions}
          onCancelSwapPositions={() => setSwapSourceUid(null)}
          onSetCaptain={handleSetCaptain}
          onSetAvailability={handleSetAvailability}
          onToggleSlotVisual={handleToggleSlotVisual}
          onEditSlotText={handleEditSlotText}
          onEditHeader={handleEditHeader}
          onClearSlot={handleClearSlot}
          compact
        />

        {/* Clean 4-Action Mobile Team Studio Dock */}
        <div className="studio-mobile-action-dock grid grid-cols-4 gap-1.5 rounded-2xl p-1.5">
          <button
            type="button"
            onClick={() => setMobileSheet("squad")}
            className="flex min-h-12 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl bg-navy text-white transition-transform active:scale-95"
          >
            <Users className="size-4 text-pitch" />
            <span className="text-chip-gw font-bold leading-none">
              {copy.trTabSquad} ({summary.filledCount})
            </span>
          </button>

          <button
            type="button"
            onClick={() => setMobileSheet("card")}
            className="flex min-h-12 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl bg-slate-100 text-navy-deep transition-transform active:scale-95"
          >
            <Layers className="size-4 text-navy" />
            <span className="text-chip-gw font-bold leading-none">
              {copy.tabCard}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setMobileSheet("canvas")}
            className="flex min-h-12 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl bg-slate-100 text-navy-deep transition-transform active:scale-95"
          >
            <Palette className="size-4 text-navy" />
            <span className="text-chip-gw font-bold leading-none">
              {copy.tabCanvas}
            </span>
          </button>

          <button
            type="button"
            disabled={exporting || summary.filledCount === 0}
            onClick={() => void downloadPng()}
            className="btn-tactile-pitch flex min-h-12 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl text-navy-deep disabled:opacity-45"
          >
            {exporting ? (
              <Spinner className="size-4 text-navy-deep" />
            ) : (
              <Download className="size-4 stroke-[2.5]" />
            )}
            <span className="text-chip-gw font-extrabold leading-none">
              {copy.saveShort}
            </span>
          </button>
        </div>
      </div>

      {/* Mobile Bottom-Sheet Dialog (Picker / Squad / Card / Canvas) */}
      <Dialog
        open={mobileSheet !== null}
        onOpenChange={(open) => {
          if (!open) {
            setMobileSheet(null);
            setTargetPickUid(null);
          }
        }}
      >
        <DialogContent className="flex max-h-[var(--studio-sheet-max-h)] grid-cols-1 flex-col gap-3 overflow-hidden overflow-x-hidden p-4 sm:max-w-lg">
          <DialogHeader className="shrink-0">
            <DialogTitle className="text-base font-extrabold text-navy-deep">
              {mobileSheet === "picker"
                ? copy.tabPlayers
                : mobileSheet === "squad"
                  ? copy.trTabSquad
                  : mobileSheet === "card"
                    ? copy.tabCard
                    : copy.tabCanvas}
            </DialogTitle>
            <DialogDescription className="sr-only">
              {copy.toolTeamReveal}
            </DialogDescription>
          </DialogHeader>

          {mobileSheet === "picker" ? (
            <StudioPlayerPicker
              locale={locale}
              players={board.players}
              managers={board.managers}
              teams={board.teams}
              selectedEntityKeys={selectedEntityKeys}
              totalSelectedCount={summary.filledCount}
              visualMode={state.visualMode}
              isSwapping={false}
              hideManagers
              maxSelection={summary.totalSlots}
              preferredPosition={targetedSlot?.expectedPos ?? null}
              targetPrompt={targetPrompt}
              onClearTarget={() => setTargetPickUid(null)}
              onSelectEntity={handleSelectEntity}
              className="min-h-0 flex-1"
            />
          ) : null}

          {mobileSheet === "squad" ||
          mobileSheet === "card" ||
          mobileSheet === "canvas" ? (
            <div className="min-h-0 flex-1 overflow-y-auto">
              <StudioTeamInspector
                locale={locale}
                activeTab={mobileSheet}
                onTabChange={(tab) => setMobileSheet(tab)}
                state={state}
                playerMap={playerMap}
                editingUid={editingUid}
                onCloseEditing={() => setEditingUid(null)}
                onUpdateState={handleUpdateState}
                onChangeFormation={handleChangeFormation}
                onLoadTemplateTeam={handleLoadTemplateTeam}
                onClearPitch={handleClearPitch}
                onUpdateSlot={handleUpdateSlot}
                onUploadSlotPhoto={handleUploadSlotPhoto}
                onClearSlotPhoto={handleClearSlotPhoto}
                onResetSlotDefaults={handleResetSlotDefaults}
                onUploadBackground={handleUploadBackground}
                onClearCustomBackground={handleClearCustomBackground}
                headerFocusSignal={headerFocusSignal}
                hideTabs
              />
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
});
