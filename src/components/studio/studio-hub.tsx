"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeftRight,
  BarChart3,
  Check,
  Copy,
  Download,
  IdCard,
  Layers,
  LayoutGrid,
  Palette,
  Pencil,
  Plus,
  Share2,
  Shirt,
  Sparkles,
  UserRound,
  Users,
  X,
} from "lucide-react";
import { Container } from "@/components/container";
import { trackEvent } from "@/lib/analytics";
import { useActiveLocale } from "@/components/locale-provider";
import {
  StudioCompareWorkspace,
  type StudioCompareWorkspaceHandle,
} from "@/components/studio/studio-compare-workspace";
import {
  StudioFormWorkspace,
  type StudioFormWorkspaceHandle,
} from "@/components/studio/studio-form-workspace";
import {
  StudioInspectorPanel,
  type StudioInspectorTab,
} from "@/components/studio/studio-inspector-panel";
import { StudioPlayerPicker } from "@/components/studio/studio-player-picker";
import { StudioStage } from "@/components/studio/studio-stage";
import {
  StudioTeamWorkspace,
  type StudioTeamWorkspaceHandle,
} from "@/components/studio/studio-team-workspace";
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
import { exportPlayerCardGraphic } from "@/lib/studio-exporter";
import {
  STUDIO_MAX_PLAYERS,
  type StudioAvailabilityFlag,
  type StudioBoardData,
  type StudioCaptainBadge,
  type StudioCardSlot,
  type StudioCustomFixture,
  type StudioEntityKind,
  type StudioManagerBadge,
  type StudioManagerItem,
  type StudioPlayerCardState,
  type StudioPlayerItem,
  type StudioSlotVisualMode,
  type StudioToolId,
  type StudioVisualMode,
} from "@/lib/studio-types";
import { toastError, toastSuccess } from "@/lib/toast";
import { cn } from "@/lib/utils";

type MobileSheetKind = "picker" | "players" | "card" | "canvas" | null;

let slotUidCounter = 1;
function nextSlotUid(): string {
  slotUidCounter += 1;
  return `slot_${slotUidCounter}`;
}

function buildInitialState(locale: Locale): StudioPlayerCardState {
  return {
    slots: [],
    format: "square",
    backgroundId: "pl_blue_violet",
    customBgUrl: null,
    cardTheme: "doctor_broadcast",
    visualMode: "photo",
    line2Metric: "next_fixture",
    fixturesCount: 0,
    showFixtureGw: false,
    showAvailabilityFlags: true,
    showClubBadge: false,
    showTitle: false,
    titleText: "",
    graphicLocale: locale,
    cardScale: 1,
  };
}

export function StudioHub({
  initialLocale,
  board,
}: {
  initialLocale: Locale;
  board: StudioBoardData;
}) {
  const locale = useActiveLocale(initialLocale);
  const copy = getDictionary(locale).studio;

  const [activeTool, setActiveTool] = useState<StudioToolId>("player_card");
  const [teamVisited, setTeamVisited] = useState(false);
  const [teamHasPlayers, setTeamHasPlayers] = useState(false);
  const teamRef = useRef<StudioTeamWorkspaceHandle | null>(null);
  const [compareVisited, setCompareVisited] = useState(false);
  const [compareReady, setCompareReady] = useState(false);
  const [deepLinkCompareIds, setDeepLinkCompareIds] = useState<{
    a: number | null;
    b: number | null;
  }>({ a: null, b: null });
  const compareRef = useRef<StudioCompareWorkspaceHandle | null>(null);
  const [formVisited, setFormVisited] = useState(false);
  const [formReady, setFormReady] = useState(false);
  const [deepLinkFormIds, setDeepLinkFormIds] = useState<{
    a: number | null;
    b: number | null;
  }>({ a: null, b: null });
  const formRef = useRef<StudioFormWorkspaceHandle | null>(null);

  const [state, setState] = useState<StudioPlayerCardState>(() =>
    buildInitialState(initialLocale)
  );
  const [inspectorTab, setInspectorTab] =
    useState<StudioInspectorTab>("players");
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [editingUid, setEditingUid] = useState<string | null>(null);
  const [swappingUid, setSwappingUid] = useState<string | null>(null);
  const [mobileSheet, setMobileSheet] = useState<MobileSheetKind>(null);
  const [exporting, setExporting] = useState(false);
  const [copiedJustNow, setCopiedJustNow] = useState(false);

  // Allow direct links like `/studio?tool=team` or `/studio?tool=compare&a=1&b=2`
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const t = params.get("tool");
    if (t === "team" || t === "team_reveal") {
      setActiveTool("team_reveal");
      setTeamVisited(true);
    } else if (t === "compare" || t === "player_compare") {
      const aNum = Number.parseInt(params.get("a") ?? "", 10);
      const bNum = Number.parseInt(params.get("b") ?? "", 10);
      setDeepLinkCompareIds({
        a: Number.isFinite(aNum) && aNum > 0 ? aNum : null,
        b: Number.isFinite(bNum) && bNum > 0 ? bNum : null,
      });
      setActiveTool("player_compare");
      setCompareVisited(true);
    } else if (t === "form" || t === "player_form") {
      const aNum = Number.parseInt(params.get("a") ?? "", 10);
      const bNum = Number.parseInt(params.get("b") ?? "", 10);
      setDeepLinkFormIds({
        a: Number.isFinite(aNum) && aNum > 0 ? aNum : null,
        b: Number.isFinite(bNum) && bNum > 0 ? bNum : null,
      });
      setActiveTool("player_form");
      setFormVisited(true);
    }
  }, []);

  const handleSwitchTool = useCallback((tool: StudioToolId) => {
    setActiveTool(tool);
    if (tool === "team_reveal") setTeamVisited(true);
    if (tool === "player_compare") setCompareVisited(true);
    if (tool === "player_form") setFormVisited(true);
    setMobileSheet(null);
  }, []);

  const handleCopiedPulse = useCallback(() => {
    setCopiedJustNow(true);
    window.setTimeout(() => setCopiedJustNow(false), 1800);
  }, []);

  const desktopSearchRef = useRef<HTMLInputElement | null>(null);
  const customBgUrlRef = useRef<string | null>(null);
  const slotPhotoUrlsRef = useRef<Map<string, string>>(new Map());

  // Clean up all client-side object URLs on unmount to prevent memory leaks
  useEffect(() => {
    const slotUrls = slotPhotoUrlsRef.current;
    return () => {
      if (customBgUrlRef.current) {
        URL.revokeObjectURL(customBgUrlRef.current);
      }
      for (const url of slotUrls.values()) {
        URL.revokeObjectURL(url);
      }
      slotUrls.clear();
    };
  }, []);

  const playerMap = useMemo(() => {
    const map = new Map<number, StudioPlayerItem>();
    for (const p of board.players) {
      map.set(p.id, p);
    }
    return map;
  }, [board.players]);

  const managerMap = useMemo(() => {
    const map = new Map<number, StudioManagerItem>();
    for (const m of board.managers) {
      map.set(m.id, m);
    }
    return map;
  }, [board.managers]);

  const selectedEntityKeys = useMemo(
    () => new Set(state.slots.map((s) => `${s.entityKind}:${s.entityId}`)),
    [state.slots]
  );

  const handleUpdateState = useCallback(
    (patch: Partial<StudioPlayerCardState>) => {
      setState((prev) => ({ ...prev, ...patch }));
    },
    []
  );

  const handleSelectEntity = useCallback(
    (entityKind: StudioEntityKind, entityId: number) => {
      setState((prev) => {
        if (swappingUid) {
          const alreadyInOther = prev.slots.some(
            (s) =>
              s.entityKind === entityKind &&
              s.entityId === entityId &&
              s.uid !== swappingUid
          );
          if (alreadyInOther) return prev;
          return {
            ...prev,
            slots: prev.slots.map((s) =>
              s.uid === swappingUid
                ? {
                    uid: s.uid,
                    entityKind,
                    entityId,
                    captainBadge: "none",
                    managerBadge: "none",
                  }
                : s
            ),
          };
        }

        const existing = prev.slots.find(
          (s) => s.entityKind === entityKind && s.entityId === entityId
        );
        if (existing) {
          if (selectedUid === existing.uid) setSelectedUid(null);
          const oldUrl = slotPhotoUrlsRef.current.get(existing.uid);
          if (oldUrl) {
            URL.revokeObjectURL(oldUrl);
            slotPhotoUrlsRef.current.delete(existing.uid);
          }
          return {
            ...prev,
            slots: prev.slots.filter((s) => s.uid !== existing.uid),
          };
        }

        if (prev.slots.length >= STUDIO_MAX_PLAYERS) return prev;
        return {
          ...prev,
          slots: [
            ...prev.slots,
            {
              uid: nextSlotUid(),
              entityKind,
              entityId,
              captainBadge: "none",
              managerBadge: "none",
            },
          ],
        };
      });

      if (swappingUid) {
        setSwappingUid(null);
        setMobileSheet(null);
      }
    },
    [swappingUid, selectedUid]
  );

  const handleRemoveSlot = useCallback((uid: string) => {
    const oldUrl = slotPhotoUrlsRef.current.get(uid);
    if (oldUrl) {
      URL.revokeObjectURL(oldUrl);
      slotPhotoUrlsRef.current.delete(uid);
    }
    setState((prev) => ({
      ...prev,
      slots: prev.slots.filter((s) => s.uid !== uid),
    }));
    setSelectedUid((curr) => (curr === uid ? null : curr));
    setEditingUid((curr) => (curr === uid ? null : curr));
    setSwappingUid((curr) => (curr === uid ? null : curr));
  }, []);

  const handleMoveSlot = useCallback((uid: string, delta: -1 | 1) => {
    setState((prev) => {
      const idx = prev.slots.findIndex((s) => s.uid === uid);
      if (idx < 0) return prev;
      const target = idx + delta;
      if (target < 0 || target >= prev.slots.length) return prev;
      const next = [...prev.slots];
      const [moved] = next.splice(idx, 1);
      if (moved) next.splice(target, 0, moved);
      return { ...prev, slots: next };
    });
  }, []);

  const handleSetCaptain = useCallback(
    (uid: string, badge: StudioCaptainBadge) => {
      setState((prev) => ({
        ...prev,
        slots: prev.slots.map((s) =>
          s.uid === uid ? { ...s, captainBadge: badge } : s
        ),
      }));
    },
    []
  );

  const handleSetManagerBadge = useCallback(
    (uid: string, badge: StudioManagerBadge) => {
      setState((prev) => ({
        ...prev,
        slots: prev.slots.map((s) =>
          s.uid === uid ? { ...s, managerBadge: badge } : s
        ),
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

  const handleCycleSlotVisual = useCallback((uid: string) => {
    setState((prev) => ({
      ...prev,
      slots: prev.slots.map((s) => {
        if (s.uid !== uid) return s;
        const current: StudioSlotVisualMode =
          s.visualModeOverride ?? prev.visualMode;
        if (s.entityKind === "manager") {
          const nextMode: StudioSlotVisualMode =
            current === "photo"
              ? "crest"
              : current === "crest"
                ? "kit"
                : "photo";
          return { ...s, visualModeOverride: nextMode };
        }
        return {
          ...s,
          visualModeOverride: current === "kit" ? "photo" : "kit",
        };
      }),
    }));
  }, []);

  const handleUpdateSlot = useCallback(
    (uid: string, patch: Partial<StudioCardSlot>) => {
      setState((prev) => ({
        ...prev,
        slots: prev.slots.map((s) =>
          s.uid === uid ? { ...s, ...patch } : s
        ),
      }));
    },
    []
  );

  const handleUpdateSlotFixture = useCallback(
    (uid: string, index: number, value: StudioCustomFixture) => {
      setState((prev) => ({
        ...prev,
        slots: prev.slots.map((s) => {
          if (s.uid !== uid) return s;
          return {
            ...s,
            customFixtures: {
              ...(s.customFixtures ?? {}),
              [index]: value,
            },
          };
        }),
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
              uid: s.uid,
              entityKind: s.entityKind,
              entityId: s.entityId,
              captainBadge: "none",
              managerBadge: "none",
            }
          : s
      ),
    }));
  }, []);

  const handleRestoreAllDefaults = useCallback(() => {
    for (const url of slotPhotoUrlsRef.current.values()) {
      URL.revokeObjectURL(url);
    }
    slotPhotoUrlsRef.current.clear();

    setState((prev) => ({
      ...buildInitialState(locale),
      slots: prev.slots.map((s) => ({
        uid: s.uid,
        entityKind: s.entityKind,
        entityId: s.entityId,
        captainBadge: "none",
        managerBadge: "none",
      })),
      format: prev.format,
      backgroundId: prev.backgroundId,
      customBgUrl: prev.customBgUrl,
    }));
    setEditingUid(null);
  }, [locale]);

  const handleEditSlotText = useCallback((uid: string) => {
    setEditingUid(uid);
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      setMobileSheet("players");
    } else {
      setInspectorTab("players");
    }
  }, []);

  const handleClearSlots = useCallback(() => {
    for (const url of slotPhotoUrlsRef.current.values()) {
      URL.revokeObjectURL(url);
    }
    slotPhotoUrlsRef.current.clear();
    setState((prev) => ({ ...prev, slots: [] }));
    setSelectedUid(null);
    setEditingUid(null);
    setSwappingUid(null);
  }, []);

  const handleLoadSampleTrio = useCallback(() => {
    const sorted = [...board.players].sort(
      (a, b) => b.totalPoints - a.totalPoints
    );
    const picked: StudioPlayerItem[] = [];
    const seenClubs = new Set<number>();
    for (const p of sorted) {
      if (seenClubs.has(p.team.id)) continue;
      seenClubs.add(p.team.id);
      picked.push(p);
      if (picked.length === 3) break;
    }
    if (picked.length === 0) return;

    setState((prev) => ({
      ...prev,
      slots: picked.map((p, idx) => ({
        uid: nextSlotUid(),
        entityKind: "player",
        entityId: p.id,
        captainBadge: idx === 0 ? "C" : "none",
        managerBadge: "none",
      })),
    }));
    setSelectedUid(null);
  }, [board.players]);

  const handleUploadBackground = useCallback((file: File) => {
    const nextUrl = URL.createObjectURL(file);
    if (customBgUrlRef.current) {
      URL.revokeObjectURL(customBgUrlRef.current);
    }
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

  const handleRequestAddPlayer = useCallback(() => {
    setSwappingUid(null);
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      setMobileSheet("picker");
    } else {
      desktopSearchRef.current?.focus();
    }
  }, []);

  const handleSwapSlot = useCallback((uid: string) => {
    setSwappingUid(uid);
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      setMobileSheet("picker");
    } else {
      desktopSearchRef.current?.focus();
    }
  }, []);

  const handleDownloadPng = useCallback(async () => {
    if (state.slots.length === 0) {
      toastError("studio-empty", copy.addPlayerBeforeExport);
      return;
    }
    setExporting(true);
    try {
      const result = await exportPlayerCardGraphic({
        state,
        playerMap,
        managerMap,
      });
      const link = document.createElement("a");
      link.href = result.dataUrl;
      link.download = result.filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      trackEvent("studio_export_png", {
        workspace: "player_card",
        action: "download",
      });
      toastSuccess("studio-download", copy.downloadReady);
    } catch {
      toastError("studio-export-err", copy.exportFailed);
    } finally {
      setExporting(false);
    }
  }, [state, playerMap, managerMap, copy]);

  const handleCopyImage = useCallback(async () => {
    if (state.slots.length === 0) {
      toastError("studio-empty", copy.addPlayerBeforeExport);
      return;
    }
    setExporting(true);
    try {
      const result = await exportPlayerCardGraphic({
        state,
        playerMap,
        managerMap,
      });
      if (
        typeof navigator !== "undefined" &&
        navigator.clipboard &&
        typeof window.ClipboardItem !== "undefined"
      ) {
        await navigator.clipboard.write([
          new window.ClipboardItem({ "image/png": result.blob }),
        ]);
        trackEvent("studio_export_png", {
          workspace: "player_card",
          action: "copy",
        });
        setCopiedJustNow(true);
        toastSuccess("studio-copy", copy.copiedImage);
        window.setTimeout(() => setCopiedJustNow(false), 1800);
      } else {
        const link = document.createElement("a");
        link.href = result.dataUrl;
        link.download = result.filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        toastSuccess("studio-download", copy.downloadReady);
      }
    } catch {
      toastError("studio-copy-err", copy.exportFailed);
    } finally {
      setExporting(false);
    }
  }, [state, playerMap, managerMap, copy]);

  const handleNativeShare = useCallback(async () => {
    if (state.slots.length === 0) {
      toastError("studio-empty", copy.addPlayerBeforeExport);
      return;
    }
    setExporting(true);
    try {
      const result = await exportPlayerCardGraphic({
        state,
        playerMap,
        managerMap,
      });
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
          title: copy.title,
        });
        trackEvent("studio_export_png", {
          workspace: "player_card",
          action: "share",
        });
      } else {
        const link = document.createElement("a");
        link.href = result.dataUrl;
        link.download = result.filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        toastSuccess("studio-download", copy.downloadReady);
      }
    } catch (err) {
      if ((err as Error)?.name !== "AbortError") {
        toastError("studio-share-err", copy.exportFailed);
      }
    } finally {
      setExporting(false);
    }
  }, [state, playerMap, managerMap, copy]);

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

  const canExportCurrentTool =
    activeTool === "team_reveal"
      ? teamHasPlayers
      : activeTool === "player_compare"
        ? compareReady
        : activeTool === "player_form"
          ? formReady
          : state.slots.length > 0;

  const handleHeaderDownload = useCallback(() => {
    if (activeTool === "team_reveal") {
      void teamRef.current?.downloadPng();
      return;
    }
    if (activeTool === "player_compare") {
      void compareRef.current?.downloadPng();
      return;
    }
    if (activeTool === "player_form") {
      void formRef.current?.downloadPng();
      return;
    }
    void handleDownloadPng();
  }, [activeTool, handleDownloadPng]);

  const handleHeaderCopy = useCallback(() => {
    if (activeTool === "team_reveal") {
      void teamRef.current?.copyImage();
      return;
    }
    if (activeTool === "player_compare") {
      void compareRef.current?.copyImage();
      return;
    }
    if (activeTool === "player_form") {
      void formRef.current?.copyImage();
      return;
    }
    void handleCopyImage();
  }, [activeTool, handleCopyImage]);

  const handleHeaderShare = useCallback(() => {
    if (activeTool === "team_reveal") {
      void teamRef.current?.nativeShare();
      return;
    }
    if (activeTool === "player_compare") {
      void compareRef.current?.nativeShare();
      return;
    }
    if (activeTool === "player_form") {
      void formRef.current?.nativeShare();
      return;
    }
    void handleNativeShare();
  }, [activeTool, handleNativeShare]);

  const toolSwitcherPills = (fullWidth = false) => (
    <div
      className={cn(
        "inline-flex items-center gap-1 rounded-xl border border-white/15 bg-white/10 p-1 backdrop-blur-xs",
        fullWidth && "grid w-full grid-cols-2 sm:grid-cols-4"
      )}
    >
      <button
        type="button"
        onClick={() => handleSwitchTool("player_card")}
        className={cn(
          "inline-flex cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-lg px-2 py-1.5 text-micro font-extrabold transition-all sm:gap-1.5 sm:px-3 sm:text-xs",
          activeTool === "player_card"
            ? "bg-pitch text-navy-deep shadow-xs"
            : "text-white/85 hover:bg-white/10 hover:text-white"
        )}
      >
        <IdCard className="size-3.5 shrink-0" />
        <span>{copy.toolPlayerCardShort}</span>
      </button>

      <button
        type="button"
        onClick={() => handleSwitchTool("team_reveal")}
        className={cn(
          "inline-flex cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-lg px-2 py-1.5 text-micro font-extrabold transition-all sm:gap-1.5 sm:px-3 sm:text-xs",
          activeTool === "team_reveal"
            ? "bg-pitch text-navy-deep shadow-xs"
            : "text-white/85 hover:bg-white/10 hover:text-white"
        )}
      >
        <LayoutGrid className="size-3.5 shrink-0" />
        <span>{copy.toolTeamReveal}</span>
      </button>

      <button
        type="button"
        onClick={() => handleSwitchTool("player_compare")}
        className={cn(
          "inline-flex cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-lg px-2 py-1.5 text-micro font-extrabold transition-all sm:gap-1.5 sm:px-3 sm:text-xs",
          activeTool === "player_compare"
            ? "bg-pitch text-navy-deep shadow-xs"
            : "text-white/85 hover:bg-white/10 hover:text-white"
        )}
      >
        <ArrowLeftRight className="size-3.5 shrink-0" />
        <span>{copy.toolCompareShort}</span>
      </button>

      <button
        type="button"
        onClick={() => handleSwitchTool("player_form")}
        className={cn(
          "inline-flex cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-lg px-2 py-1.5 text-micro font-extrabold transition-all sm:gap-1.5 sm:px-3 sm:text-xs",
          activeTool === "player_form"
            ? "bg-pitch text-navy-deep shadow-xs"
            : "text-white/85 hover:bg-white/10 hover:text-white"
        )}
      >
        <BarChart3 className="size-3.5 shrink-0" />
        <span>{copy.toolPlayerFormShort}</span>
      </button>
    </div>
  );

  return (
    <div className="pb-10 lg:pb-8">
      {/* Compact Broadcast Studio Header */}
      <section className="bg-hero-arena border-b border-white/10 text-white">
        <Container className="py-3.5 md:py-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <h1 className="font-heading text-xl font-extrabold tracking-tight text-white sm:text-2xl">
                {copy.title}
              </h1>

              {/* Desktop Inline 2-Tool Switcher */}
              <div className="hidden lg:block">{toolSwitcherPills(false)}</div>

              {board.currentGwId ? (
                <span className="hidden rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-micro font-semibold text-white/85 xl:inline-flex">
                  {copy.gwBadge.replace("{gw}", String(board.currentGwId))}
                </span>
              ) : null}
            </div>

            {/* Desktop Primary Export Bar */}
            <div className="hidden items-center gap-2 lg:flex">
              <button
                type="button"
                disabled={exporting || !canExportCurrentTool}
                onClick={handleHeaderCopy}
                className="inline-flex h-9.5 cursor-pointer items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 text-xs font-bold text-white transition-colors hover:bg-white/18 disabled:cursor-not-allowed disabled:opacity-45"
              >
                {copiedJustNow ? (
                  <Check className="size-4 text-pitch" />
                ) : (
                  <Copy className="size-4" />
                )}
                <span>{copiedJustNow ? copy.copiedShort : copy.copyImage}</span>
              </button>

              <button
                type="button"
                disabled={exporting || !canExportCurrentTool}
                onClick={handleHeaderDownload}
                className="btn-tactile-pitch inline-flex h-9.5 cursor-pointer items-center gap-2 rounded-xl px-4 text-xs font-extrabold text-navy-deep disabled:cursor-not-allowed disabled:opacity-45"
              >
                {exporting ? (
                  <Spinner className="size-4 text-navy-deep" />
                ) : (
                  <Download className="size-4 stroke-[2.5]" />
                )}
                <span>{copy.downloadGraphic}</span>
              </button>
            </div>

            {/* Mobile Header Quick Export Trigger */}
            <div className="flex items-center gap-1.5 lg:hidden">
              <button
                type="button"
                disabled={exporting || !canExportCurrentTool}
                onClick={handleHeaderShare}
                aria-label={copy.shareGraphic}
                className="flex size-9 cursor-pointer items-center justify-center rounded-xl border border-white/20 bg-white/10 text-white transition-colors active:scale-95 disabled:opacity-40"
              >
                <Share2 className="size-4" />
              </button>
              <button
                type="button"
                disabled={exporting || !canExportCurrentTool}
                onClick={handleHeaderDownload}
                className="btn-tactile-pitch inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl px-3 text-xs font-extrabold text-navy-deep disabled:opacity-40"
              >
                {exporting ? (
                  <Spinner className="size-3.5 text-navy-deep" />
                ) : (
                  <Download className="size-3.5 stroke-[2.5]" />
                )}
                <span>{copy.saveShort}</span>
              </button>
            </div>
          </div>

          {/* Mobile Clean Full-Width 2-Tool Switcher Row */}
          <div className="mt-2.5 lg:hidden">{toolSwitcherPills(true)}</div>
        </Container>
      </section>

      <Container className="pt-4 md:pt-5">
        {/* Tool #4: Player Form (Mounted on first visit or deep-link, preserves state across switches) */}
        {formVisited ? (
          <div className={activeTool === "player_form" ? "block" : "hidden"}>
            <StudioFormWorkspace
              ref={formRef}
              locale={locale}
              board={board}
              playerMap={playerMap}
              initialPlayerAId={deepLinkFormIds.a}
              initialPlayerBId={deepLinkFormIds.b}
              exporting={exporting}
              onExportingChange={setExporting}
              onCopiedJustNow={handleCopiedPulse}
              onReadyChange={setFormReady}
            />
          </div>
        ) : null}

        {/* Tool #3: Player Comparison (Mounted on first visit or deep-link, preserves state across switches) */}
        {compareVisited ? (
          <div className={activeTool === "player_compare" ? "block" : "hidden"}>
            <StudioCompareWorkspace
              ref={compareRef}
              locale={locale}
              board={board}
              playerMap={playerMap}
              initialPlayerAId={deepLinkCompareIds.a}
              initialPlayerBId={deepLinkCompareIds.b}
              exporting={exporting}
              onExportingChange={setExporting}
              onCopiedJustNow={handleCopiedPulse}
              onReadyChange={setCompareReady}
            />
          </div>
        ) : null}

        {/* Tool #2: Team Reveal (Mounted on first visit, preserves state across switches) */}
        {teamVisited ? (
          <div className={activeTool === "team_reveal" ? "block" : "hidden"}>
            <StudioTeamWorkspace
              ref={teamRef}
              locale={locale}
              board={board}
              playerMap={playerMap}
              exporting={exporting}
              onExportingChange={setExporting}
              onCopiedJustNow={handleCopiedPulse}
              onHasPlayersChange={setTeamHasPlayers}
            />
          </div>
        ) : null}

        {/* Tool #1: Player & Manager Card */}
        <div className={activeTool === "player_card" ? "block" : "hidden"}>
        {/* =====================================================================
            DESKTOP WORKSPACE (lg+): Clean 3-Zone Studio Grid
            ===================================================================== */}
        <div className="hidden lg:grid lg:grid-cols-[var(--studio-sidebar-w)_minmax(0,1fr)_var(--studio-inspector-w)] lg:items-start lg:gap-4">
          {/* Zone 1 (Start): Fast Players | Managers Picker */}
          <aside className="studio-panel-surface flex h-[var(--studio-panel-max-h)] flex-col rounded-2xl p-3">
            <div className="mb-2.5 flex items-center justify-between">
              <h2 className="text-sm font-extrabold text-navy-deep">
                {copy.pickerHeading}
              </h2>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-micro font-bold text-slate-600 tabular-nums">
                {state.slots.length}/{STUDIO_MAX_PLAYERS}
              </span>
            </div>
            <StudioPlayerPicker
              locale={locale}
              players={board.players}
              managers={board.managers}
              teams={board.teams}
              selectedEntityKeys={selectedEntityKeys}
              totalSelectedCount={state.slots.length}
              visualMode={state.visualMode}
              isSwapping={swappingUid !== null}
              onSelectEntity={handleSelectEntity}
              onCancelSwap={() => setSwappingUid(null)}
              searchInputRef={desktopSearchRef}
              className="min-h-0 flex-1"
            />
          </aside>

          {/* Zone 2 (Center): GPU Live Stage + Quick Photo/3D Kit Bar + Zoom Dock */}
          <main className="flex min-w-0 flex-col">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              {visualModeQuickSwitcher}

              <div className="flex items-center gap-2">
                {state.slots.length === 0 ? (
                  <button
                    type="button"
                    onClick={handleLoadSampleTrio}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-navy/15 bg-white px-3 py-1.5 text-micro font-bold text-navy shadow-xs transition-colors hover:bg-slate-50"
                  >
                    <Sparkles className="size-3.5 text-pitch-strong" />
                    <span>{copy.loadSampleTrio}</span>
                  </button>
                ) : (
                  <span className="text-micro font-medium text-slate-500">
                    {copy.tapCardHint}
                  </span>
                )}
              </div>
            </div>

            <StudioStage
              uiLocale={locale}
              state={state}
              playerMap={playerMap}
              managerMap={managerMap}
              selectedUid={selectedUid}
              onSelectUid={setSelectedUid}
              onRequestAddPlayer={handleRequestAddPlayer}
              onSwapSlot={handleSwapSlot}
              onRemoveSlot={handleRemoveSlot}
              onMoveSlot={handleMoveSlot}
              onSetCaptain={handleSetCaptain}
              onSetManagerBadge={handleSetManagerBadge}
              onSetAvailability={handleSetAvailability}
              onCycleSlotVisual={handleCycleSlotVisual}
              onEditSlotText={handleEditSlotText}
            />
          </main>

          {/* Zone 3 (End): Focused 3-Tab Inspector */}
          <aside className="studio-panel-surface flex h-[var(--studio-panel-max-h)] flex-col rounded-2xl p-3">
            <StudioInspectorPanel
              locale={locale}
              activeTab={inspectorTab}
              onTabChange={setInspectorTab}
              state={state}
              playerMap={playerMap}
              managerMap={managerMap}
              editingUid={editingUid}
              onToggleEditUid={setEditingUid}
              onUpdateState={handleUpdateState}
              onUpdateSlot={handleUpdateSlot}
              onUpdateSlotFixture={handleUpdateSlotFixture}
              onUploadSlotPhoto={handleUploadSlotPhoto}
              onClearSlotPhoto={handleClearSlotPhoto}
              onResetSlotDefaults={handleResetSlotDefaults}
              onRestoreAllDefaults={handleRestoreAllDefaults}
              onClearSlots={handleClearSlots}
              onRemoveSlot={handleRemoveSlot}
              onMoveSlot={handleMoveSlot}
              onSetCaptain={handleSetCaptain}
              onSetManagerBadge={handleSetManagerBadge}
              onSetAvailability={handleSetAvailability}
              onCycleSlotVisual={handleCycleSlotVisual}
              onLoadSampleTrio={handleLoadSampleTrio}
              onUploadBackground={handleUploadBackground}
              onClearCustomBackground={handleClearCustomBackground}
            />
          </aside>
        </div>

        {/* =====================================================================
            MOBILE-FIRST WORKSPACE (< lg): Live Stage + Quick Chips + Bottom Sheets
            ===================================================================== */}
        <div className="space-y-3 lg:hidden">
          <div className="flex items-center justify-between gap-2">
            {visualModeQuickSwitcher}

            {state.slots.length === 0 ? (
              <button
                type="button"
                onClick={handleLoadSampleTrio}
                className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-navy/15 bg-white px-2.5 py-1.5 text-micro font-bold text-navy shadow-xs active:scale-95"
              >
                <Sparkles className="size-3 text-pitch-strong" />
                <span>{copy.sampleShort}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleClearSlots}
                className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-danger/20 bg-danger/5 px-2.5 py-1.5 text-micro font-bold text-danger active:scale-95"
              >
                <X className="size-3" />
                <span>{copy.clearAll}</span>
              </button>
            )}
          </div>

          <StudioStage
            uiLocale={locale}
            state={state}
            playerMap={playerMap}
            managerMap={managerMap}
            selectedUid={selectedUid}
            onSelectUid={setSelectedUid}
            onRequestAddPlayer={handleRequestAddPlayer}
            onSwapSlot={handleSwapSlot}
            onRemoveSlot={handleRemoveSlot}
            onMoveSlot={handleMoveSlot}
            onSetCaptain={handleSetCaptain}
            onSetManagerBadge={handleSetManagerBadge}
            onSetAvailability={handleSetAvailability}
            onCycleSlotVisual={handleCycleSlotVisual}
            onEditSlotText={handleEditSlotText}
            compact
          />

          {/* Compact Selected Entities Quick-Chip Strip */}
          {state.slots.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {state.slots.map((slot) => {
                const label =
                  slot.customName?.trim() ||
                  (slot.entityKind === "manager"
                    ? (() => {
                        const m = managerMap.get(slot.entityId);
                        return m
                          ? locale === "ar"
                            ? m.nameAr
                            : m.displayName
                          : null;
                      })()
                    : playerMap.get(slot.entityId)?.webName ?? null);
                if (!label) return null;
                const active = selectedUid === slot.uid;
                const badgeText =
                  slot.entityKind === "manager"
                    ? slot.managerBadge !== "none"
                      ? // i18n-exempt: manager badge enum
                        slot.managerBadge === "STAR"
                        ? "★" // i18n-exempt: star glyph
                        : slot.managerBadge
                      : null
                    : slot.captainBadge !== "none"
                      ? slot.captainBadge
                      : null;

                return (
                  <span
                    key={slot.uid}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-full border py-1 ps-2.5 pe-1 text-micro font-bold transition-colors",
                      active
                        ? "border-navy bg-navy text-white"
                        : "border-slate-200 bg-white text-navy-deep"
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedUid(active ? null : slot.uid)}
                      className="cursor-pointer"
                    >
                      <span>{label}</span>
                      {badgeText ? (
                        <span className="ms-1 text-pitch">({badgeText})</span>
                      ) : null}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveSlot(slot.uid)}
                      aria-label={copy.removePlayer}
                      className={cn(
                        "flex size-5 cursor-pointer items-center justify-center rounded-full",
                        active
                          ? "bg-white/15 text-white"
                          : "bg-slate-100 text-slate-500"
                      )}
                    >
                      <X className="size-3" />
                    </button>
                  </span>
                );
              })}

              {state.slots.length < STUDIO_MAX_PLAYERS ? (
                <button
                  type="button"
                  onClick={() => {
                    setSwappingUid(null);
                    setMobileSheet("picker");
                  }}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-dashed border-navy/35 bg-white px-2.5 py-1 text-micro font-bold text-navy"
                >
                  <Plus className="size-3" />
                  <span>{copy.addPlayerShort}</span>
                </button>
              ) : null}

              <button
                type="button"
                onClick={() => {
                  setEditingUid(state.slots[0]?.uid ?? null);
                  setMobileSheet("players");
                }}
                className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-navy/20 bg-navy/5 px-2.5 py-1 text-micro font-bold text-navy"
              >
                <Pencil className="size-3" />
                <span>{copy.editCardText}</span>
              </button>
            </div>
          ) : null}

          {/* Clean 4-Action Mobile Studio Control Bar */}
          <div className="studio-mobile-action-dock grid grid-cols-4 gap-1.5 rounded-2xl p-1.5">
            <button
              type="button"
              onClick={() => {
                setSwappingUid(null);
                setMobileSheet("picker");
              }}
              className="flex min-h-12 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl bg-navy text-white transition-transform active:scale-95"
            >
              <Users className="size-4 text-pitch" />
              <span className="text-chip-gw font-bold leading-none">
                {copy.addShort} ({state.slots.length})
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
              disabled={exporting || state.slots.length === 0}
              onClick={handleDownloadPng}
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
        </div>
      </Container>

      {/* Mobile Bottom-Sheet Dialog (Picker / Selected / Card / Canvas) */}
      <Dialog
        open={mobileSheet !== null}
        onOpenChange={(open) => {
          if (!open) {
            setMobileSheet(null);
            setSwappingUid(null);
          }
        }}
      >
        <DialogContent className="flex max-h-[var(--studio-sheet-max-h)] grid-cols-1 flex-col gap-3 overflow-hidden overflow-x-hidden p-4 sm:max-w-lg">
          <DialogHeader className="shrink-0">
            <DialogTitle className="text-base font-extrabold text-navy-deep">
              {mobileSheet === "picker"
                ? copy.pickerHeading
                : mobileSheet === "players"
                  ? copy.selectedPlayersTitle
                  : mobileSheet === "card"
                    ? copy.tabCard
                    : copy.tabCanvas}
            </DialogTitle>
            <DialogDescription className="sr-only">
              {copy.title}
            </DialogDescription>
          </DialogHeader>

          {mobileSheet === "picker" ? (
            <StudioPlayerPicker
              locale={locale}
              players={board.players}
              managers={board.managers}
              teams={board.teams}
              selectedEntityKeys={selectedEntityKeys}
              totalSelectedCount={state.slots.length}
              visualMode={state.visualMode}
              isSwapping={swappingUid !== null}
              onSelectEntity={handleSelectEntity}
              onCancelSwap={() => setSwappingUid(null)}
              className="min-h-0 flex-1"
            />
          ) : null}

          {mobileSheet === "players" ||
          mobileSheet === "card" ||
          mobileSheet === "canvas" ? (
            <div className="min-h-0 flex-1 overflow-y-auto">
              <StudioInspectorPanel
                locale={locale}
                activeTab={mobileSheet}
                onTabChange={(tab) => setMobileSheet(tab)}
                state={state}
                playerMap={playerMap}
                managerMap={managerMap}
                editingUid={editingUid}
                onToggleEditUid={setEditingUid}
                onUpdateState={handleUpdateState}
                onUpdateSlot={handleUpdateSlot}
                onUpdateSlotFixture={handleUpdateSlotFixture}
                onUploadSlotPhoto={handleUploadSlotPhoto}
                onClearSlotPhoto={handleClearSlotPhoto}
                onResetSlotDefaults={handleResetSlotDefaults}
                onRestoreAllDefaults={handleRestoreAllDefaults}
                onClearSlots={handleClearSlots}
                onRemoveSlot={handleRemoveSlot}
                onMoveSlot={handleMoveSlot}
                onSetCaptain={handleSetCaptain}
                onSetManagerBadge={handleSetManagerBadge}
                onSetAvailability={handleSetAvailability}
                onCycleSlotVisual={handleCycleSlotVisual}
                onLoadSampleTrio={handleLoadSampleTrio}
                onUploadBackground={handleUploadBackground}
                onClearCustomBackground={handleClearCustomBackground}
                hideTabs
              />
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
