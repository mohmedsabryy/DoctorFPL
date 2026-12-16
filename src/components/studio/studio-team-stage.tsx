"use client";

import { memo, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeftRight,
  Maximize2,
  Minimize2,
  Pencil,
  Plus,
  RefreshCw,
  Shirt,
  Trash2,
  UserRound,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  DoctorStadiumLedLabels,
  DoctorStadiumPitchSvg,
} from "@/components/pitch/doctor-stadium-pitch";
import { StudioBackgroundSvg } from "@/components/studio/studio-background-svg";
import { dirFor, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { getPlayerImage } from "@/lib/player-image";
import { formatStudioPrice, resolveStudioPlayerName } from "@/lib/studio-layout";
import {
  computeTeamRevealLayout,
  formatTeamCardSubline,
  positionBadgeShort,
} from "@/lib/studio-team-layout";
import {
  computeTeamRevealSummary,
  resolveTeamSlotAvailability,
  type StudioTeamRevealState,
  type TeamRevealSlot,
} from "@/lib/studio-team-types";
import {
  getStudioClubCssVar,
  isLightStudioBackground,
  type StudioAvailabilityFlag,
  type StudioCaptainBadge,
  type StudioEffectiveAvailability,
  type StudioPlayerItem,
  type StudioVisualMode,
} from "@/lib/studio-types";
import { getTeamBadge } from "@/lib/team-badge";
import { getTeamKit, getTeamKitCdnFallback } from "@/lib/team-kit";
import { cn } from "@/lib/utils";

const CAPTAIN_BADGES: readonly Exclude<StudioCaptainBadge, "none">[] = [
  // i18n-exempt: FPL captaincy enum values
  "C",
  // i18n-exempt: FPL captaincy enum values
  "V",
  // i18n-exempt: FPL captaincy enum values
  "TC",
];

function fdrStripClass(difficulty: number | null): string {
  switch (difficulty) {
    case 1:
      return "bg-fdr-1 text-white";
    case 2:
      return "bg-fdr-2 text-navy-deep";
    case 4:
      return "bg-fdr-4 text-white";
    case 5:
      return "bg-fdr-5 text-white";
    case 3:
    default:
      return "bg-fdr-3 text-navy-deep";
  }
}

function AvailabilityTriangleBadge({
  severity,
  size,
}: {
  severity: Exclude<StudioEffectiveAvailability, "none">;
  size: number;
}) {
  const fill =
    severity === "injured"
      ? "var(--color-danger)"
      : "var(--color-fpl-warn-yellow)";
  const ink =
    severity === "injured" ? "var(--color-white)" : "var(--color-navy-deep)";

  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      aria-hidden="true"
      className="drop-shadow-md"
    >
      <path
        // i18n-exempt: geometric SVG path
        d="M10.35 3.35 Q12 0.7 13.65 3.35 L22.3 18.5 Q23.8 21.1 20.8 21.1 L3.2 21.1 Q0.2 21.1 1.7 18.5 Z"
        fill={fill}
        stroke={ink}
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <rect x="10.75" y="7.6" width="2.5" height="6.8" rx="1.25" fill={ink} />
      <circle cx="12" cy="17.35" r="1.45" fill={ink} />
    </svg>
  );
}

/**
 * Renders Player 500x500 cutout, Custom uploaded photo, or Official 3D Club Kit
 * inside a Team Reveal pitch card with smooth fallback.
 */
const TeamCardVisualMedia = memo(function TeamCardVisualMedia({
  slot,
  player,
  mode,
  photoHeight,
  cardWidth,
  useHiRes,
}: {
  slot: TeamRevealSlot;
  player: StudioPlayerItem;
  mode: StudioVisualMode;
  photoHeight: number;
  cardWidth: number;
  useHiRes: boolean;
}) {
  const isGk = player.positionId === 1;
  const [photoFailed, setPhotoFailed] = useState(false);
  const [kitFallback, setKitFallback] = useState(false);

  useEffect(() => {
    setPhotoFailed(false);
    setKitFallback(false);
  }, [player.id, mode, slot.customPhotoUrl, useHiRes]);

  if (slot.customPhotoUrl) {
    return (
      /* eslint-disable-next-line @next/next/no-img-element */
      <img
        src={slot.customPhotoUrl}
        alt=""
        draggable={false}
        decoding="async"
        style={{
          height: Math.round(photoHeight * 1.16),
          marginTop: Math.round(photoHeight * 0.02),
        }}
        className="pointer-events-none max-w-none self-start select-none object-contain"
      />
    );
  }

  const useKit = mode === "kit" || photoFailed;
  if (useKit) {
    const kitSrc = kitFallback
      ? getTeamKitCdnFallback(player.team.code, isGk)
      : getTeamKit(player.team.code, isGk);
    if (!kitSrc) return null;
    return (
      /* eslint-disable-next-line @next/next/no-img-element */
      <img
        src={kitSrc}
        alt=""
        draggable={false}
        decoding="async"
        onError={() => {
          if (!kitFallback) setKitFallback(true);
        }}
        style={{
          height: Math.round(photoHeight * 0.84),
          maxWidth: Math.round(cardWidth * 0.84),
        }}
        className="pointer-events-none self-center select-none object-contain"
      />
    );
  }

  const photoSrc = useHiRes
    ? getPlayerImage(player.code, 500)
    : getPlayerImage(player.code, 110);

  if (!photoSrc) return null;

  return (
    /* eslint-disable-next-line @next/next/no-img-element */
    <img
      src={photoSrc}
      alt=""
      draggable={false}
      decoding="async"
      onError={() => setPhotoFailed(true)}
      style={{
        height: Math.round(photoHeight * 1.16),
        marginTop: Math.round(photoHeight * 0.02),
      }}
      className="pointer-events-none max-w-none self-start select-none object-contain"
    />
  );
});

export type StudioTeamStageProps = {
  uiLocale: Locale;
  state: StudioTeamRevealState;
  playerMap: Map<number, StudioPlayerItem>;
  selectedUid: string | null;
  targetPickUid: string | null;
  swapSourceUid: string | null;
  onSelectUid: (uid: string | null) => void;
  onPickForSlot: (uid: string) => void;
  onStartSwapPositions: (uid: string) => void;
  onCompleteSwapPositions: (sourceUid: string, targetUid: string) => void;
  onCancelSwapPositions: () => void;
  onSetCaptain: (uid: string, badge: StudioCaptainBadge) => void;
  onSetAvailability: (uid: string, flag: StudioAvailabilityFlag) => void;
  onToggleSlotVisual: (uid: string) => void;
  onEditSlotText: (uid: string) => void;
  onEditHeader: () => void;
  onClearSlot: (uid: string) => void;
  compact?: boolean;
};

/**
 * Hardware-accelerated 60fps GPU Live Stage for Doctor Studio Tool #2: Team Reveal.
 * Shares `computeTeamRevealLayout` 1:1 with the 2x Retina PNG exporter.
 */
export const StudioTeamStage = memo(function StudioTeamStage({
  uiLocale,
  state,
  playerMap,
  selectedUid,
  targetPickUid,
  swapSourceUid,
  onSelectUid,
  onPickForSlot,
  onStartSwapPositions,
  onCompleteSwapPositions,
  onCancelSwapPositions,
  onSetCaptain,
  onSetAvailability,
  onToggleSlotVisual,
  onEditSlotText,
  onEditHeader,
  onClearSlot,
  compact = false,
}: StudioTeamStageProps) {
  const uiCopy = getDictionary(uiLocale).studio;
  const graphicDict = getDictionary(state.graphicLocale);
  const graphicCopy = graphicDict.studio;
  const graphicDir = dirFor(state.graphicLocale);
  const isGraphicAr = state.graphicLocale === "ar";

  const wellRef = useRef<HTMLDivElement | null>(null);
  const [wellSize, setWellSize] = useState({ width: 520, height: 560 });
  const [zoomMode, setZoomMode] = useState<"fit" | "manual">("fit");
  const [manualZoom, setManualZoom] = useState(0.5);
  const [cinemaOpen, setCinemaOpen] = useState(false);

  const hasSubline =
    state.sublineMetric !== "none" ||
    state.slots.some(
      (s) => s.customSubtext && s.customSubtext.trim().length > 0
    );

  const trimmedTitle = state.titleText.trim();
  const hasVisibleHeaderItems =
    state.showGwBadge ||
    trimmedTitle.length > 0 ||
    state.activeChip !== "none" ||
    state.showTeamValue ||
    state.showBank;
  const effectiveShowHeader = state.showHeader && hasVisibleHeaderItems;

  const layout = computeTeamRevealLayout({
    format: state.format,
    formation: state.formation,
    showBench: state.showBench,
    hasHeader: effectiveShowHeader,
    hasSubline,
  });

  const summary = computeTeamRevealSummary(state, playerMap);
  const isLightBg = isLightStudioBackground(state.backgroundId);

  useEffect(() => {
    const el = wellRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setWellSize({ width: rect.width, height: rect.height });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!cinemaOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setCinemaOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cinemaOpen]);

  const pad = compact ? 10 : 24;
  const availW = Math.max(220, wellSize.width - pad);
  // On mobile FIT mode, fit cleanly to available width (capping ultra-tall 9:16 story)
  // so the dotted stage well wraps tightly around the canvas with ZERO dead top/bottom void.
  const mobileMaxH = Math.round(availW * 1.48);
  const availH = compact
    ? Math.max(260, mobileMaxH)
    : Math.max(260, wellSize.height - pad);
  const fitScale = Math.min(
    availW / layout.canvasWidth,
    availH / layout.canvasHeight,
    1
  );

  const activeScale = zoomMode === "fit" ? fitScale : manualZoom;
  const displayW = Math.round(layout.canvasWidth * activeScale);
  const displayH = Math.round(layout.canvasHeight * activeScale);
  const zoomPercent = Math.round(activeScale * 100);

  const handleZoomStep = (delta: number) => {
    const base = zoomMode === "fit" ? fitScale : manualZoom;
    const next = Math.max(0.2, Math.min(1.5, Number((base + delta).toFixed(2))));
    setZoomMode("manual");
    setManualZoom(next);
  };

  const handleZoomFit = () => setZoomMode("fit");
  const handleZoom100 = () => {
    setZoomMode("manual");
    setManualZoom(1);
  };

  const visibleSlots = state.showBench
    ? state.slots
    : state.slots.filter((s) => s.zone === "starter");

  const slotByUid = new Map(visibleSlots.map((s) => [s.uid, s]));
  const allRects = [...layout.starterCards, ...layout.benchCards];

  const handleCardClick = (slot: TeamRevealSlot) => {
    if (swapSourceUid) {
      if (swapSourceUid === slot.uid) {
        onCancelSwapPositions();
        return;
      }
      onCompleteSwapPositions(swapSourceUid, slot.uid);
      return;
    }

    if (slot.playerId === null) {
      onPickForSlot(slot.uid);
      return;
    }

    onSelectUid(selectedUid === slot.uid ? null : slot.uid);
  };

  const renderCanvasContent = (scale: number) => (
    <div
      dir="ltr"
      style={{
        width: Math.round(layout.canvasWidth * scale),
        height: Math.round(layout.canvasHeight * scale),
      }}
      className="relative shrink-0"
    >
      <div
        dir="ltr"
        onClick={() => {
          onSelectUid(null);
          if (swapSourceUid) onCancelSwapPositions();
        }}
        style={{
          left: 0,
          top: 0,
          width: layout.canvasWidth,
          height: layout.canvasHeight,
          transform: `scale(${scale})`,
          transformOrigin: "0 0",
        }}
        className="studio-canvas-frame absolute overflow-hidden rounded-2xl select-none"
      >
        {/* 1. Shared 30 Studio Canvas Backgrounds (or Custom Photo) */}
        <StudioBackgroundSvg
          backgroundId={state.backgroundId}
          customBgUrl={state.customBgUrl}
          className="pointer-events-none absolute inset-0 size-full"
        />

        {/* 2. Optional Sleek Unified Broadcast Header (Tap to edit title / GW) */}
        {layout.headerRect ? (
          <button
            type="button"
            dir={graphicDir}
            onClick={(e) => {
              e.stopPropagation();
              onEditHeader();
            }}
            title={uiCopy.trEditHeaderHint}
            style={{
              left: layout.headerRect.x,
              top: layout.headerRect.y,
              width: layout.headerRect.width,
              height: layout.headerRect.height,
              borderRadius: Math.round(layout.headerRect.height * 0.28),
              paddingInline: Math.round(layout.headerRect.height * 0.28),
            }}
            className={cn(
              "absolute flex cursor-pointer items-center gap-3 border-2 transition-colors hover:border-pitch/75",
              state.showTeamValue || state.showBank
                ? "justify-between"
                : "justify-center",
              isLightBg
                ? "border-navy-deep/20 bg-navy-deep/92 text-white"
                : "border-white/25 bg-navy-deep/72 text-white"
            )}
          >
            {state.showGwBadge ||
            state.activeChip !== "none" ||
            trimmedTitle.length > 0 ? (
              <div className="flex min-w-0 items-center gap-3">
                {state.showGwBadge ? (
                  <span
                    style={{
                      height: Math.round(layout.headerRect.height * 0.56),
                      fontSize: Math.round(layout.headerRect.height * 0.28),
                    }}
                    className="inline-flex shrink-0 items-center rounded-full bg-pitch px-3.5 font-black text-navy-deep"
                  >
                    {graphicCopy.gwBadge.replace(
                      "{gw}",
                      String(state.gameweekNumber)
                    )}
                  </span>
                ) : null}

                {state.activeChip !== "none" ? (
                  <span
                    dir="ltr"
                    style={{
                      height: Math.round(layout.headerRect.height * 0.56),
                      fontSize: Math.round(layout.headerRect.height * 0.27),
                    }}
                    className="inline-flex shrink-0 items-center rounded-full bg-gold px-3 font-black text-navy-deep"
                  >
                    {state.activeChip}
                  </span>
                ) : null}

                {trimmedTitle.length > 0 ? (
                  <span
                    style={{
                      fontSize: Math.round(
                        layout.headerRect.height *
                          (state.showTeamValue || state.showBank ? 0.41 : 0.44)
                      ),
                    }}
                    className="truncate font-heading font-extrabold tracking-tight text-white"
                  >
                    {trimmedTitle}
                  </span>
                ) : null}
              </div>
            ) : null}

            {state.showTeamValue || state.showBank ? (
              <div className="flex shrink-0 items-center gap-2.5">
                {state.showTeamValue ? (
                  <div
                    style={{
                      height: Math.round(layout.headerRect.height * 0.72),
                      borderRadius: Math.round(layout.headerRect.height * 0.17),
                    }}
                    className="flex min-w-24 flex-col items-center justify-center border border-white/20 bg-white/12 px-3"
                  >
                    <span
                      style={{
                        fontSize: Math.round(layout.headerRect.height * 0.17),
                      }}
                      className="font-bold leading-none text-white/75"
                    >
                      {graphicCopy.trTeamValueShort}
                    </span>
                    <span
                      dir="ltr"
                      style={{
                        fontSize: Math.round(layout.headerRect.height * 0.28),
                      }}
                      className="mt-1 font-black leading-none tabular-nums text-white"
                    >
                      {formatStudioPrice(summary.squadCostTenths)}
                    </span>
                  </div>
                ) : null}

                {state.showBank ? (
                  <div
                    style={{
                      height: Math.round(layout.headerRect.height * 0.72),
                      borderRadius: Math.round(layout.headerRect.height * 0.17),
                    }}
                    className="flex min-w-24 flex-col items-center justify-center border border-white/20 bg-white/12 px-3"
                  >
                    <span
                      style={{
                        fontSize: Math.round(layout.headerRect.height * 0.17),
                      }}
                      className="font-bold leading-none text-white/75"
                    >
                      {graphicCopy.trBankShort}
                    </span>
                    <span
                      dir="ltr"
                      style={{
                        fontSize: Math.round(layout.headerRect.height * 0.28),
                      }}
                      className="mt-1 font-black leading-none tabular-nums text-white"
                    >
                      {formatStudioPrice(summary.bankTenths)}
                    </span>
                  </div>
                ) : null}
              </div>
            ) : null}
          </button>
        ) : null}

        {/* 3. Shared DoctorFPL 3D Stadium Pitch + Broadcast 3D Box Goal + Fixed Angled LED Boards */}
        <DoctorStadiumPitchSvg
          canvasWidth={layout.canvasWidth}
          canvasHeight={layout.canvasHeight}
          pitch={layout.pitch}
        />

        <DoctorStadiumLedLabels pitch={layout.pitch} />

        {/* 4. Optional Stadium Bench Dugout Tray (Zero backdrop-blur for 60fps GPU) */}
        {layout.pitch.benchTray ? (
          <div
            style={{
              left: layout.pitch.benchTray.x,
              top: layout.pitch.benchTray.y,
              width: layout.pitch.benchTray.width,
              height: layout.pitch.benchTray.height,
              borderRadius: 20,
            }}
            className="pointer-events-none absolute border-2 border-white/28 bg-navy-deep/58"
          >
            <span
              dir={graphicDir}
              style={{
                top: -13,
                ...(isGraphicAr ? { right: 18 } : { left: 18 }),
              }}
              className="absolute inline-flex h-6.5 items-center rounded-full border border-navy-deep/30 bg-pitch px-3 text-xs font-black text-navy-deep shadow-sm"
            >
              {graphicCopy.trBenchLabel}
            </span>
          </div>
        ) : null}

        {/* 5. Starter & Bench Player Cards (Clean Zero-Icon Faces) */}
        {allRects.map((rect) => {
          const slot = slotByUid.get(rect.uid);
          if (!slot) return null;
          const player =
            slot.playerId !== null ? playerMap.get(slot.playerId) : undefined;
          const isSelected = selectedUid === slot.uid;
          const isTargetPick = targetPickUid === slot.uid;
          const isSwapOrigin = swapSourceUid === slot.uid;
          const isSwapTarget =
            swapSourceUid !== null && swapSourceUid !== slot.uid;

          const benchTag =
            slot.zone === "bench"
              ? slot.rowIndex === 0
                ? positionBadgeShort(1, state.graphicLocale, graphicDict)
                : String(slot.rowIndex)
              : null;

          if (!player) {
            const posText = positionBadgeShort(
              slot.expectedPos,
              state.graphicLocale,
              graphicDict
            );
            return (
              <div
                key={slot.uid}
                style={{
                  left: rect.x,
                  top: rect.y,
                  width: rect.width,
                  height: rect.height,
                }}
                className="absolute"
              >
                {benchTag ? (
                  <span
                    dir={graphicDir}
                    style={{ top: -18 }}
                    className="pointer-events-none absolute inset-x-0 text-center text-xs font-extrabold text-white/80"
                  >
                    {benchTag}
                  </span>
                ) : null}

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleCardClick(slot);
                  }}
                  style={{ borderRadius: rect.radius }}
                  className={cn(
                    "flex size-full cursor-pointer flex-col items-center justify-center gap-1.5 border-2 border-dashed bg-navy-deep/26 text-white/85 transition-all hover:border-pitch hover:bg-navy-deep/42",
                    isTargetPick || isSwapTarget
                      ? "border-pitch bg-pitch/20 ring-4 ring-pitch/45"
                      : "border-white/45"
                  )}
                >
                  <span className="flex size-8 items-center justify-center rounded-full bg-white/15">
                    <Plus className="size-4.5" />
                  </span>
                  <span
                    dir={graphicDir}
                    style={{ fontSize: Math.round(rect.width * 0.145) }}
                    className="font-extrabold tracking-wide"
                  >
                    {posText}
                  </span>
                </button>
              </div>
            );
          }

          const effectiveMode: StudioVisualMode =
            slot.visualModeOverride ?? state.visualMode;
          const availability = resolveTeamSlotAvailability(
            slot,
            player,
            state.showAvailabilityFlags
          );
          const badgeUrl = state.showClubBadge
            ? getTeamBadge(player.team.code)
            : null;
          const displayName =
            slot.customName && slot.customName.trim().length > 0
              ? slot.customName.trim()
              : resolveStudioPlayerName(player, state.graphicLocale);
          const subline = formatTeamCardSubline(
            slot,
            player,
            state.sublineMetric,
            state.graphicLocale,
            graphicDict
          );
          const showSub = rect.sublineHeight > 0 && subline.text.length > 0;

          const nameBarBg =
            availability === "injured"
              ? "var(--color-danger)"
              : availability === "doubtful"
                ? "var(--color-fpl-warn-yellow)"
                : state.cardTheme === "doctor_mint"
                  ? "var(--color-pitch)"
                  : state.cardTheme === "club_identity"
                    ? getStudioClubCssVar(player.team.shortName)
                    : "var(--color-navy-deep)";

          const nameBarTextClass =
            availability === "injured"
              ? "text-white"
              : availability === "doubtful"
                ? "text-navy-deep"
                : state.cardTheme === "doctor_mint"
                  ? "text-navy-deep"
                  : "text-white";

          const accentLineBg =
            availability === "injured"
              ? "var(--color-white)"
              : availability === "doubtful"
                ? "var(--color-navy-deep)"
                : state.cardTheme === "doctor_mint"
                  ? "var(--color-navy-deep)"
                  : state.cardTheme === "club_identity"
                    ? "var(--color-white)"
                    : "var(--color-pitch)";

          const cornerPad = Math.max(5, Math.round(rect.width * 0.045));
          const capSize = Math.max(22, Math.round(rect.width * 0.195));
          const triSize = Math.max(22, Math.round(rect.width * 0.2));

          return (
            <div
              key={slot.uid}
              style={{
                left: rect.x,
                top: rect.y,
                width: rect.width,
                height: rect.height,
              }}
              className="absolute"
            >
              {benchTag ? (
                <span
                  dir={graphicDir}
                  style={{ top: -18 }}
                  className="pointer-events-none absolute inset-x-0 text-center text-xs font-extrabold text-white/80"
                >
                  {benchTag}
                </span>
              ) : null}

              <div
                role="button"
                tabIndex={0}
                onClick={(e) => {
                  e.stopPropagation();
                  handleCardClick(slot);
                }}
                onKeyDown={(e) => {
                  // i18n-exempt: DOM keyboard key code
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    e.stopPropagation();
                    handleCardClick(slot);
                  }
                }}
                style={{ borderRadius: rect.radius }}
                className={cn(
                  "relative flex size-full cursor-pointer flex-col border border-white/36 bg-white/18 shadow-md transition-colors",
                  isSelected || isSwapOrigin
                    ? "ring-4 ring-pitch"
                    : isSwapTarget
                      ? "ring-2 ring-pitch/70 hover:ring-4 hover:ring-pitch"
                      : "hover:ring-2 hover:ring-white/75"
                )}
              >
                {/* Portrait / 3D Kit Area (top-anchored zoom so heads NEVER clip) */}
                <div
                  style={{
                    height: rect.photoHeight,
                    borderTopLeftRadius: rect.radius,
                    borderTopRightRadius: rect.radius,
                  }}
                  className="relative flex w-full justify-center overflow-hidden"
                >
                  <TeamCardVisualMedia
                    slot={slot}
                    player={player}
                    mode={effectiveMode}
                    photoHeight={rect.photoHeight}
                    cardWidth={rect.width}
                    useHiRes={scale > 0.65}
                  />

                  {/* Captaincy Armband (`C` | `V` | `TC`) */}
                  {slot.captainBadge !== "none" ? (
                    <span
                      style={{
                        left: cornerPad,
                        top: cornerPad,
                        width: capSize,
                        height: capSize,
                        fontSize: Math.round(
                          capSize *
                            (slot.captainBadge ===
                            // i18n-exempt: FPL captaincy enum
                            "TC"
                              ? 0.45
                              : 0.54)
                        ),
                      }}
                      className={cn(
                        "pointer-events-none absolute flex items-center justify-center rounded-full border-2 font-black shadow-md",
                        // i18n-exempt: FPL captaincy enum
                        slot.captainBadge === "TC"
                          ? "border-navy-deep/35 bg-gold text-navy-deep"
                          : // i18n-exempt: FPL captaincy enum
                            slot.captainBadge === "V"
                            ? "border-navy-deep bg-white text-navy-deep"
                            : "border-navy-deep/35 bg-pitch text-navy-deep"
                      )}
                    >
                      {slot.captainBadge}
                    </span>
                  ) : null}

                  {/* Optional Club Crest */}
                  {badgeUrl ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={badgeUrl}
                      alt=""
                      style={{
                        left: cornerPad,
                        top:
                          slot.captainBadge !== "none"
                            ? cornerPad + capSize + 4
                            : cornerPad,
                        width: Math.max(20, Math.round(rect.width * 0.175)),
                        height: Math.max(20, Math.round(rect.width * 0.175)),
                      }}
                      className="pointer-events-none absolute object-contain drop-shadow-md"
                    />
                  ) : null}

                  {/* Yellow / Red Availability Warning Triangle `!` */}
                  {availability !== "none" ? (
                    <span
                      style={{
                        right: cornerPad,
                        top: cornerPad,
                      }}
                      className="pointer-events-none absolute flex items-center justify-center"
                    >
                      <AvailabilityTriangleBadge
                        severity={availability}
                        size={triSize}
                      />
                    </span>
                  ) : null}
                </div>

                {/* Nameplate + Optional Sub-strip */}
                <div
                  dir={graphicDir}
                  style={{
                    borderBottomLeftRadius: rect.radius,
                    borderBottomRightRadius: rect.radius,
                  }}
                  className="relative z-10 overflow-hidden"
                >
                  <div
                    style={{
                      height: rect.nameBarHeight,
                      backgroundColor: nameBarBg,
                      borderTopWidth: 3,
                      borderTopStyle: "solid",
                      borderTopColor: accentLineBg,
                    }}
                    className="flex w-full items-center justify-center px-1.5"
                  >
                    <span
                      style={{
                        fontSize: Math.round(rect.nameBarHeight * 0.54),
                        lineHeight: 1.05,
                      }}
                      className={cn("truncate font-extrabold", nameBarTextClass)}
                    >
                      {displayName}
                    </span>
                  </div>

                  {showSub ? (
                    <div
                      dir="ltr"
                      style={{ height: rect.sublineHeight }}
                      className={cn(
                        "flex w-full items-center justify-center px-1",
                        subline.fdrDifficulty !== null
                          ? fdrStripClass(subline.fdrDifficulty)
                          : "bg-white text-navy-deep"
                      )}
                    >
                      <span
                        style={{
                          fontSize: Math.round(rect.sublineHeight * 0.54),
                          lineHeight: 1.05,
                        }}
                        className="truncate font-black tabular-nums"
                      >
                        {subline.text}
                      </span>
                    </div>
                  ) : null}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );

  // Selected card quick-action bar anchored cleanly above the stage well (never clipped!)
  const selectedSlot = selectedUid ? slotByUid.get(selectedUid) : undefined;
  const selectedPlayer =
    selectedSlot && selectedSlot.playerId !== null
      ? playerMap.get(selectedSlot.playerId)
      : undefined;

  const activeQuickBar =
    swapSourceUid !== null ? (
      <div className="mb-2 flex w-full justify-center">
        <div className="inline-flex items-center gap-2 rounded-full border border-pitch/45 bg-navy-deep px-3.5 py-1.5 text-xs font-bold text-white shadow-lg">
          <ArrowLeftRight className="size-3.5 text-pitch" />
          <span>{uiCopy.trSwapModeBanner}</span>
          <button
            type="button"
            onClick={onCancelSwapPositions}
            aria-label={uiCopy.cancelSwap}
            className="flex size-5.5 cursor-pointer items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
          >
            <X className="size-3.5" />
          </button>
        </div>
      </div>
    ) : selectedSlot && selectedPlayer ? (
      (() => {
        const effectiveMode: StudioVisualMode =
          selectedSlot.visualModeOverride ?? state.visualMode;
        const availability = resolveTeamSlotAvailability(
          selectedSlot,
          selectedPlayer,
          state.showAvailabilityFlags
        );

        const cycleAvailability = () => {
          const nextFlag: StudioAvailabilityFlag =
            availability === "none"
              ? "doubtful"
              : availability === "doubtful"
                ? "injured"
                : "none";
          onSetAvailability(selectedSlot.uid, nextFlag);
        };

        return (
          <div className="mb-2 flex w-full justify-center">
            <div
              dir="ltr"
              onClick={(e) => e.stopPropagation()}
              className="studio-floating-card-bar inline-flex items-center justify-center gap-0.5 rounded-full px-1.5 py-1 text-white shadow-lg sm:gap-1 sm:px-2.5"
            >
              {/* Swap Position with another pitch/bench slot */}
              <button
                type="button"
                onClick={() => onStartSwapPositions(selectedSlot.uid)}
                title={uiCopy.trSwapPosition}
                className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-pitch transition-colors hover:bg-white/15"
              >
                <ArrowLeftRight className="size-3.5" />
              </button>

              {/* Replace player from picker */}
              <button
                type="button"
                onClick={() => onPickForSlot(selectedSlot.uid)}
                title={uiCopy.swapPlayer}
                className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-white/85 transition-colors hover:bg-white/15 hover:text-white"
              >
                <RefreshCw className="size-3.5" />
              </button>

              {/* Toggle Photo vs 3D Kit */}
              <button
                type="button"
                onClick={() => onToggleSlotVisual(selectedSlot.uid)}
                title={uiCopy.cycleVisualMode}
                className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors hover:bg-white/15"
              >
                {effectiveMode === "kit" ? (
                  <Shirt className="size-3.5 text-sky-bright" />
                ) : (
                  <UserRound className="size-3.5 text-pitch" />
                )}
              </button>

              {selectedSlot.zone === "starter" ? (
                <>
                  <span className="mx-0.5 h-3.5 w-px shrink-0 bg-white/15" aria-hidden="true" />
                  {CAPTAIN_BADGES.map((badge) => {
                    const isActive = selectedSlot.captainBadge === badge;
                    const badgeTitle =
                      // i18n-exempt: FPL captaincy enum
                      badge === "C"
                        ? uiCopy.captainOption
                        : // i18n-exempt: FPL captaincy enum
                          badge === "V"
                          ? uiCopy.viceCaptainOption
                          : uiCopy.tripleCaptainOption;
                    return (
                      <button
                        key={badge}
                        type="button"
                        onClick={() =>
                          onSetCaptain(
                            selectedSlot.uid,
                            isActive ? "none" : badge
                          )
                        }
                        title={badgeTitle}
                        className={cn(
                          "flex h-7 min-w-6.5 shrink-0 cursor-pointer items-center justify-center rounded-full px-1 text-micro font-black transition-colors sm:min-w-7 sm:px-1.5",
                          isActive
                            ? // i18n-exempt: FPL captaincy enum
                              badge === "TC"
                              ? "bg-gold text-navy-deep"
                              : "bg-pitch text-navy-deep"
                            : "text-white/80 hover:bg-white/15 hover:text-white"
                        )}
                      >
                        {badge}
                      </button>
                    );
                  })}
                </>
              ) : null}

              <span className="mx-0.5 h-3.5 w-px shrink-0 bg-white/15" aria-hidden="true" />

              {/* Availability flag cycler */}
              <button
                type="button"
                onClick={cycleAvailability}
                title={uiCopy.availabilityCycleTitle}
                className={cn(
                  "flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors",
                  availability === "injured"
                    ? "bg-danger text-white"
                    : availability === "doubtful"
                      ? "bg-fpl-warn-yellow text-navy-deep"
                      : "text-white/80 hover:bg-white/15 hover:text-white"
                )}
              >
                <AlertTriangle className="size-3.5" />
              </button>

              {/* Inline Text & Custom Photo Edit */}
              <button
                type="button"
                onClick={() => onEditSlotText(selectedSlot.uid)}
                title={uiCopy.editCardText}
                className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-white/85 transition-colors hover:bg-white/15 hover:text-white"
              >
                <Pencil className="size-3.5" />
              </button>

              {/* Clear Slot */}
              <button
                type="button"
                onClick={() => onClearSlot(selectedSlot.uid)}
                title={uiCopy.removePlayer}
                className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-danger transition-colors hover:bg-danger/20"
              >
                <Trash2 className="size-3.5" />
              </button>

              {/* Close Quick Bar */}
              <button
                type="button"
                onClick={() => onSelectUid(null)}
                title={uiCopy.closeQuickBar}
                className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-white/70 transition-colors hover:bg-white/15 hover:text-white"
              >
                <X className="size-3.5" />
              </button>
            </div>
          </div>
        );
      })()
    ) : null;

  const zoomControls = (
    <div
      dir="ltr"
      className="studio-zoom-dock inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold text-white"
    >
      <button
        type="button"
        onClick={() => handleZoomStep(-0.1)}
        aria-label={uiCopy.zoomOut}
        className="flex size-7 cursor-pointer items-center justify-center rounded-full text-white/80 transition-colors hover:bg-white/15 hover:text-white"
      >
        <ZoomOut className="size-3.5" />
      </button>
      <span className="min-w-10 text-center text-xs font-bold tabular-nums text-white">
        {zoomPercent}%
      </span>
      <button
        type="button"
        onClick={() => handleZoomStep(0.1)}
        aria-label={uiCopy.zoomIn}
        className="flex size-7 cursor-pointer items-center justify-center rounded-full text-white/80 transition-colors hover:bg-white/15 hover:text-white"
      >
        <ZoomIn className="size-3.5" />
      </button>

      <span className="mx-0.5 h-3.5 w-px bg-white/15" aria-hidden="true" />

      <button
        type="button"
        onClick={handleZoomFit}
        className={cn(
          "cursor-pointer rounded-full px-2.5 py-1 text-micro font-bold transition-colors",
          zoomMode === "fit"
            ? "bg-pitch text-navy-deep"
            : "text-white/80 hover:bg-white/10 hover:text-white"
        )}
      >
        {uiCopy.zoomFit}
      </button>
      <button
        type="button"
        onClick={handleZoom100}
        className={cn(
          "cursor-pointer rounded-full px-2 py-1 text-micro font-bold tabular-nums transition-colors",
          zoomMode === "manual" && Math.abs(manualZoom - 1) < 0.02
            ? "bg-white text-navy-deep"
            : "text-white/80 hover:bg-white/10 hover:text-white"
        )}
      >
        {"100%" /* i18n-exempt: numeric zoom preset */}
      </button>
      <button
        type="button"
        onClick={() => setCinemaOpen((prev) => !prev)}
        aria-label={cinemaOpen ? uiCopy.exitFullscreen : uiCopy.fullscreen}
        className="flex size-7 cursor-pointer items-center justify-center rounded-full text-white/80 transition-colors hover:bg-white/15 hover:text-white"
      >
        {cinemaOpen ? (
          <Minimize2 className="size-3.5" />
        ) : (
          <Maximize2 className="size-3.5" />
        )}
      </button>
    </div>
  );

  return (
    <div className="flex min-w-0 flex-col">
      {activeQuickBar}

      {/* Main GPU Stage Well (hugs canvas tightly on mobile FIT with ZERO top/bottom dead void) */}
      <div
        ref={wellRef}
        className={cn(
          "studio-stage-well relative flex w-full items-center justify-center rounded-2xl border border-slate-200/80",
          zoomMode === "fit" ? "overflow-hidden" : "overflow-auto",
          compact
            ? zoomMode === "fit"
              ? "p-1.5"
              : "h-[var(--studio-team-mobile-stage-h)] p-1.5"
            : "h-[var(--studio-panel-max-h)] min-h-[var(--studio-stage-min-h)] p-3"
        )}
      >
        <div
          style={{
            minWidth: Math.max(displayW, 1),
            minHeight: Math.max(displayH, 1),
          }}
          className="flex items-center justify-center"
        >
          {renderCanvasContent(activeScale)}
        </div>
      </div>

      {/* Bottom Zoom & Format Meta Dock */}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
        <span
          dir="ltr"
          className="rounded-lg bg-slate-200/75 px-2.5 py-1 text-micro font-bold tabular-nums text-slate-600"
        >
          {layout.canvasWidth} × {layout.canvasHeight}
        </span>
        {zoomControls}
      </div>

      {/* Fullscreen Cinema Preview Overlay */}
      {cinemaOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setCinemaOpen(false)}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-navy-deep/92 p-4 backdrop-blur-md"
        >
          <div className="flex w-full max-w-5xl items-center justify-between gap-3">
            <span
              dir="ltr"
              className="rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-bold tabular-nums text-white"
            >
              {layout.canvasWidth} × {layout.canvasHeight}
            </span>
            <button
              type="button"
              onClick={() => setCinemaOpen(false)}
              className="flex size-9 cursor-pointer items-center justify-center rounded-full border border-white/20 bg-white/10 text-white hover:bg-white/20"
              aria-label={uiCopy.exitFullscreen}
            >
              <X className="size-4.5" />
            </button>
          </div>
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[84dvh] max-w-[94vw] items-center justify-center overflow-auto"
          >
            {renderCanvasContent(
              Math.min(
                (typeof window !== "undefined" ? window.innerWidth * 0.88 : 900) /
                  layout.canvasWidth,
                (typeof window !== "undefined" ? window.innerHeight * 0.78 : 700) /
                  layout.canvasHeight,
                1
              )
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
});
