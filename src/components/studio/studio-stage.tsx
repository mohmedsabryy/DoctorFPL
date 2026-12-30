"use client";

import { memo, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Maximize2,
  Minimize2,
  Pencil,
  Plus,
  RefreshCw,
  Shield,
  Shirt,
  Trash2,
  UserRound,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  DoctorFplLogoMark,
  LION_CROWN_D,
  LION_HEX_BODY_D,
} from "@/components/brand-icons";
import { StudioBackgroundSvg } from "@/components/studio/studio-background-svg";
import { dirFor, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { getPlayerImage } from "@/lib/player-image";
import {
  computeFixturePillMetrics,
  computePlayerCardLayout,
  formatCompactFixturePill,
  formatFixtureGwLabel,
  formatStudioLine2,
  formatStudioManagerLine2,
  resolveStudioManagerName,
  resolveStudioPlayerName,
} from "@/lib/studio-layout";
import {
  getStudioClubCssVar,
  isLightStudioBackground,
  resolveEffectiveAvailability,
  type StudioAvailabilityFlag,
  type StudioCaptainBadge,
  type StudioCardSlot,
  type StudioEffectiveAvailability,
  type StudioManagerBadge,
  type StudioManagerItem,
  type StudioNextFixture,
  type StudioPlayerCardState,
  type StudioPlayerItem,
  type StudioSlotVisualMode,
  type StudioTeamRef,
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

const MANAGER_BADGES: readonly Exclude<StudioManagerBadge, "none">[] = [
  // i18n-exempt: manager badge enum values
  "MGR",
  // i18n-exempt: manager badge enum values
  "AM",
  // i18n-exempt: manager badge enum values
  "STAR",
];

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

function fdrPillClass(difficulty: number | null): string {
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

/**
 * Renders Player cutout, Manager cutout, Custom uploaded photo, 3D Club Kit,
 * or Official Club Crest with automatic graceful fallbacks.
 */
const CardVisualMedia = memo(function CardVisualMedia({
  slot,
  player,
  manager,
  mode,
  photoHeight,
  cardWidth,
}: {
  slot: StudioCardSlot;
  player?: StudioPlayerItem;
  manager?: StudioManagerItem;
  mode: StudioSlotVisualMode;
  photoHeight: number;
  cardWidth: number;
}) {
  const team = player?.team ?? manager?.team;
  const isGk = player ? player.positionId === 1 : false;

  const [photoTier, setPhotoTier] = useState<"primary" | "mid" | "fallback">(
    "primary"
  );
  const [kitFallback, setKitFallback] = useState(false);

  useEffect(() => {
    setPhotoTier("primary");
    setKitFallback(false);
  }, [slot.entityKind, slot.entityId, mode, slot.customPhotoUrl]);

  if (!team) return null;

  // 1. Custom uploaded portrait on this card
  if (slot.customPhotoUrl) {
    return (
      /* eslint-disable-next-line @next/next/no-img-element */
      <img
        src={slot.customPhotoUrl}
        alt=""
        draggable={false}
        style={{
          height: Math.round(photoHeight * 1.04),
          // i18n-exempt: CSS transform expression
          transform: `translateY(${Math.round(photoHeight * 0.03)}px)`,
        }}
        className="pointer-events-none max-w-none select-none object-contain drop-shadow-lg"
      />
    );
  }

  // 2. Club Crest visual (managers or fallback when manager has no local portrait)
  const useCrest =
    mode === "crest" ||
    (manager && mode === "photo" && (!manager.imageSrc || photoTier === "fallback"));

  if (useCrest) {
    const crestUrl = getTeamBadge(team.code);
    if (!crestUrl) return null;
    return (
      /* eslint-disable-next-line @next/next/no-img-element */
      <img
        src={crestUrl}
        alt=""
        draggable={false}
        style={{
          height: Math.round(photoHeight * 0.66),
          maxWidth: Math.round(cardWidth * 0.66),
        }}
        className="pointer-events-none select-none object-contain drop-shadow-xl"
      />
    );
  }

  // 3. Official 3D Club Kit
  const useKit =
    mode === "kit" || (player && mode === "photo" && photoTier === "fallback");

  if (useKit) {
    const kitSrc = kitFallback
      ? getTeamKitCdnFallback(team.code, isGk)
      : getTeamKit(team.code, isGk);

    if (!kitSrc) return null;

    return (
      /* eslint-disable-next-line @next/next/no-img-element */
      <img
        src={kitSrc}
        alt=""
        draggable={false}
        onError={() => {
          if (!kitFallback) setKitFallback(true);
        }}
        style={{
          height: Math.round(photoHeight * 0.84),
          maxWidth: Math.round(cardWidth * 0.8),
        }}
        className="pointer-events-none select-none object-contain drop-shadow-xl"
      />
    );
  }

  // 4. Manager verified local WebP cutout
  if (manager && manager.imageSrc) {
    return (
      /* eslint-disable-next-line @next/next/no-img-element */
      <img
        src={manager.imageSrc}
        alt=""
        draggable={false}
        onError={() => setPhotoTier("fallback")}
        style={{
          height: Math.round(photoHeight * 1.04),
          // i18n-exempt: CSS transform expression
          transform: `translateY(${Math.round(photoHeight * 0.03)}px)`,
        }}
        className="pointer-events-none max-w-none select-none object-contain drop-shadow-lg"
      />
    );
  }

  // 5. Player 500x500 studio cutout
  if (player) {
    const photoSrc =
      photoTier === "primary"
        ? getPlayerImage(player.code, 500)
        : getPlayerImage(player.code, 110);

    if (!photoSrc) return null;

    return (
      /* eslint-disable-next-line @next/next/no-img-element */
      <img
        src={photoSrc}
        alt=""
        draggable={false}
        onError={() => {
          setPhotoTier((curr) => (curr === "primary" ? "mid" : "fallback"));
        }}
        style={{
          height: Math.round(photoHeight * 1.04),
          // i18n-exempt: CSS transform expression
          transform: `translateY(${Math.round(photoHeight * 0.03)}px)`,
        }}
        className="pointer-events-none max-w-none select-none object-contain drop-shadow-lg"
      />
    );
  }

  return null;
});

type ResolvedStageItem = {
  slot: StudioCardSlot;
  player?: StudioPlayerItem;
  manager?: StudioManagerItem;
  team: StudioTeamRef;
  defaultName: string;
  defaultLine2: string;
  nextFixtures: StudioNextFixture[];
};

export type StudioStageProps = {
  uiLocale: Locale;
  state: StudioPlayerCardState;
  playerMap: Map<number, StudioPlayerItem>;
  managerMap: Map<number, StudioManagerItem>;
  selectedUid: string | null;
  onSelectUid: (uid: string | null) => void;
  onRequestAddPlayer: () => void;
  onSwapSlot: (uid: string) => void;
  onRemoveSlot: (uid: string) => void;
  onMoveSlot: (uid: string, delta: -1 | 1) => void;
  onSetCaptain: (uid: string, badge: StudioCaptainBadge) => void;
  onSetManagerBadge: (uid: string, badge: StudioManagerBadge) => void;
  onSetAvailability: (uid: string, flag: StudioAvailabilityFlag) => void;
  onCycleSlotVisual: (uid: string) => void;
  onEditSlotText: (uid: string) => void;
  compact?: boolean;
};

/**
 * Hardware-accelerated GPU Live Stage (`transform: scale(...)`).
 * Renders mixed Player + Manager cards, 30 procedural backgrounds, ALL-CAPS
 * GW-numbered fixtures, and frosted DoctorFPL watermark pills at 60fps.
 */
export const StudioStage = memo(function StudioStage({
  uiLocale,
  state,
  playerMap,
  managerMap,
  selectedUid,
  onSelectUid,
  onRequestAddPlayer,
  onSwapSlot,
  onRemoveSlot,
  onMoveSlot,
  onSetCaptain,
  onSetManagerBadge,
  onSetAvailability,
  onCycleSlotVisual,
  onEditSlotText,
  compact = false,
}: StudioStageProps) {
  const uiCopy = getDictionary(uiLocale).studio;
  const graphicDict = getDictionary(state.graphicLocale);
  const graphicDir = dirFor(state.graphicLocale);

  const wellRef = useRef<HTMLDivElement | null>(null);
  const [wellSize, setWellSize] = useState({ width: 520, height: 520 });
  const [zoomMode, setZoomMode] = useState<"fit" | "manual">("fit");
  const [manualZoom, setManualZoom] = useState(0.5);
  const [cinemaOpen, setCinemaOpen] = useState(false);

  const activeItems: ResolvedStageItem[] = state.slots
    .map((slot): ResolvedStageItem | null => {
      if (slot.entityKind === "manager") {
        const manager = managerMap.get(slot.entityId);
        if (!manager) return null;
        return {
          slot,
          manager,
          team: manager.team,
          defaultName: resolveStudioManagerName(manager, state.graphicLocale),
          defaultLine2: formatStudioManagerLine2(
            manager,
            state.line2Metric,
            state.graphicLocale,
            graphicDict
          ),
          nextFixtures: manager.nextFixtures,
        };
      }
      const player = playerMap.get(slot.entityId);
      if (!player) return null;
      return {
        slot,
        player,
        team: player.team,
        defaultName: resolveStudioPlayerName(player, state.graphicLocale),
        defaultLine2: formatStudioLine2(
          player,
          state.line2Metric,
          state.graphicLocale,
          graphicDict
        ),
        nextFixtures: player.nextFixtures,
      };
    })
    .filter((item): item is ResolvedStageItem => item !== null);

  const hasTitle = state.showTitle && state.titleText.trim().length > 0;
  const hasAnyCustomLine2 = activeItems.some(
    ({ slot }) => slot.customLine2 && slot.customLine2.trim().length > 0
  );
  const hasLine2 = state.line2Metric !== "none" || hasAnyCustomLine2;
  const hasFixtures = state.fixturesCount > 0;

  const layout = computePlayerCardLayout({
    format: state.format,
    cardCount: Math.max(1, activeItems.length),
    hasTitle,
    hasLine2,
    hasFixtures,
    showFixtureGw: state.showFixtureGw,
    cardScale: state.cardScale,
  });

  useEffect(() => {
    const el = wellRef.current;
    if (!el) return;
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
  }, [cinemaOpen]);

  useEffect(() => {
    if (!cinemaOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setCinemaOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cinemaOpen]);

  const pad = compact ? 18 : 32;
  const fitScale = Math.min(
    Math.max(0.14, (wellSize.width - pad) / layout.canvasWidth),
    Math.max(0.14, (wellSize.height - pad) / layout.canvasHeight),
    1
  );

  const effectiveScale =
    zoomMode === "fit" ? fitScale : Math.max(0.2, Math.min(1.4, manualZoom));
  const zoomPercent = Math.round(effectiveScale * 100);
  const isLightBg = isLightStudioBackground(state.backgroundId);

  const handleZoomStep = (delta: number) => {
    const base = zoomMode === "fit" ? fitScale : manualZoom;
    const next = Math.max(
      0.2,
      Math.min(1.4, Math.round((base + delta) * 20) / 20)
    );
    setManualZoom(next);
    setZoomMode("manual");
  };

  const handleZoom100 = () => {
    setManualZoom(1);
    setZoomMode("manual");
  };

  const handleZoomFit = () => {
    setZoomMode("fit");
  };

  const scaledW = Math.round(layout.canvasWidth * effectiveScale);
  const scaledH = Math.round(layout.canvasHeight * effectiveScale);

  const stageCanvas = (
    <div
      dir="ltr"
      style={{ width: scaledW, height: scaledH }}
      className="relative shrink-0"
    >
      <div
        onClick={(e) => {
          if (e.target === e.currentTarget) onSelectUid(null);
        }}
        style={{
          width: layout.canvasWidth,
          height: layout.canvasHeight,
          transform: `scale(${effectiveScale})`,
          transformOrigin: "0 0",
        }}
        className="studio-canvas-frame absolute top-0 start-0 overflow-hidden rounded-3xl select-none"
      >
        {/* Procedural Vector Background */}
        <StudioBackgroundSvg
          backgroundId={state.backgroundId}
          customBgUrl={state.customBgUrl}
          className="pointer-events-none absolute inset-0 size-full"
        />

        {/* Optional Headline Title */}
        {hasTitle && layout.titleArea ? (
          <div
            dir={graphicDir}
            style={{
              left: layout.titleArea.x,
              top: layout.titleArea.y,
              width: layout.titleArea.width,
              height: layout.titleArea.height,
            }}
            className="pointer-events-none absolute flex items-center justify-center text-center"
          >
            <p
              style={{
                fontSize: Math.round(layout.titleArea.height * 0.54),
                lineHeight: 1.1,
              }}
              className={cn(
                "truncate font-heading font-extrabold tracking-tight",
                isLightBg ? "text-navy-deep" : "text-white drop-shadow-md"
              )}
            >
              {state.titleText.trim()}
            </p>
          </div>
        ) : null}

        {/* Empty Placeholder Card when 0 cards are selected */}
        {activeItems.length === 0 && layout.cards[0] ? (
          <button
            type="button"
            onClick={onRequestAddPlayer}
            style={{
              left: layout.cards[0].x,
              top: layout.cards[0].y,
              width: layout.cards[0].width,
              height:
                layout.cards[0].photoHeight +
                layout.cards[0].nameBarHeight +
                layout.cards[0].line2Height,
              borderRadius: layout.cards[0].radius,
            }}
            className={cn(
              "group absolute flex cursor-pointer flex-col overflow-hidden border-2 transition-opacity hover:opacity-95 focus-visible:outline-none",
              isLightBg
                ? "border-navy/20 bg-navy/5"
                : "border-white/55 bg-white/15 backdrop-blur-xs"
            )}
          >
            <div
              style={{ height: layout.cards[0].photoHeight }}
              className="relative flex w-full flex-col items-center justify-center gap-4"
            >
              <span
                style={{
                  width: Math.round(layout.cards[0].width * 0.24),
                  height: Math.round(layout.cards[0].width * 0.24),
                }}
                className={cn(
                  "flex items-center justify-center rounded-full border-2 transition-transform duration-200 group-hover:scale-105",
                  isLightBg
                    ? "border-navy/30 bg-white text-navy"
                    : "border-white/70 bg-white/20 text-white"
                )}
              >
                <Plus
                  style={{
                    width: Math.round(layout.cards[0].width * 0.12),
                    height: Math.round(layout.cards[0].width * 0.12),
                  }}
                />
              </span>
            </div>

            <div
              dir={graphicDir}
              style={{
                height: layout.cards[0].nameBarHeight,
                fontSize: Math.round(layout.cards[0].nameBarHeight * 0.45),
                backgroundColor:
                  state.cardTheme === "doctor_mint"
                    ? "var(--color-pitch)"
                    : "var(--color-navy)",
                color:
                  state.cardTheme === "doctor_mint"
                    ? "var(--color-navy-deep)"
                    : "var(--color-white)",
                borderTopWidth: 4,
                borderTopStyle: "solid",
                borderTopColor:
                  state.cardTheme === "doctor_mint"
                    ? "var(--color-navy-deep)"
                    : "var(--color-pitch)",
              }}
              className="flex w-full items-center justify-center font-extrabold"
            >
              {graphicDict.studio.selectPlayerCard}
            </div>

            {hasLine2 && layout.cards[0].line2Height > 0 ? (
              <div
                style={{
                  height: layout.cards[0].line2Height,
                  fontSize: Math.round(layout.cards[0].line2Height * 0.48),
                }}
                className="flex w-full items-center justify-center bg-white font-extrabold text-navy-deep"
              >
                {"—" /* i18n-exempt: placeholder dash */}
              </div>
            ) : null}
          </button>
        ) : null}

        {/* Active Player & Manager Cards (1..5) */}
        {activeItems.map((item, index) => {
          const { slot, player, manager, team } = item;
          const rect = layout.cards[index];
          if (!rect) return null;

          const bodyHeight =
            rect.photoHeight + rect.nameBarHeight + rect.line2Height;
          const isSelected = selectedUid === slot.uid;
          const effectiveMode: StudioSlotVisualMode =
            slot.visualModeOverride ?? state.visualMode;
          const badgeUrl = state.showClubBadge ? getTeamBadge(team.code) : null;

          const displayName =
            slot.customName && slot.customName.trim().length > 0
              ? slot.customName.trim()
              : item.defaultName;
          const line2Text =
            slot.customLine2 && slot.customLine2.trim().length > 0
              ? slot.customLine2.trim()
              : item.defaultLine2;
          const fxs = item.nextFixtures.slice(0, state.fixturesCount);
          const availability = resolveEffectiveAvailability(
            slot,
            player,
            state.showAvailabilityFlags
          );

          const nameBarBg =
            availability === "injured"
              ? "var(--color-danger)"
              : availability === "doubtful"
                ? "var(--color-fpl-warn-yellow)"
                : state.cardTheme === "doctor_mint"
                  ? "var(--color-pitch)"
                  : state.cardTheme === "club_identity"
                    ? getStudioClubCssVar(team.shortName)
                    : "var(--color-navy)";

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
              ? "color-mix(in srgb, var(--color-white) 65%, transparent)"
              : availability === "doubtful"
                ? "var(--color-navy-deep)"
                : state.cardTheme === "doctor_mint"
                  ? "var(--color-navy-deep)"
                  : state.cardTheme === "club_identity"
                    ? "color-mix(in srgb, var(--color-white) 55%, transparent)"
                    : "var(--color-pitch)";

          // Active top-right corner badge (Player Captaincy OR Manager Badge)
          const cornerBadgeLabel =
            slot.entityKind === "manager"
              ? slot.managerBadge === "none"
                ? null
                : // i18n-exempt: manager badge enum
                  slot.managerBadge === "STAR"
                  ? "★" // i18n-exempt: star glyph
                  : slot.managerBadge
              : slot.captainBadge === "none"
                ? null
                : slot.captainBadge;

          const isGoldBadge =
            // i18n-exempt: FPL captaincy enum value
            cornerBadgeLabel === "TC" || cornerBadgeLabel === "★";

          const isCenteredVisual =
            !slot.customPhotoUrl &&
            (effectiveMode === "kit" ||
              effectiveMode === "crest" ||
              (manager !== undefined && !manager.imageSrc));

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
              {/* Clickable Card Body */}
              <div
                role="button"
                tabIndex={0}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectUid(isSelected ? null : slot.uid);
                }}
                onKeyDown={(e) => {
                  // i18n-exempt: KeyboardEvent.key constant
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelectUid(isSelected ? null : slot.uid);
                  }
                }}
                style={{
                  height: bodyHeight,
                  borderRadius: rect.radius,
                }}
                className={cn(
                  "relative flex w-full cursor-pointer flex-col transition-shadow focus-visible:outline-none",
                  isSelected &&
                    "ring-4 ring-pitch ring-offset-4 ring-offset-transparent"
                )}
              >
                {/* Frosted Glass Shell */}
                <div
                  style={{ borderRadius: rect.radius }}
                  className={cn(
                    "pointer-events-none absolute inset-0 overflow-hidden border-2 shadow-2xl",
                    isLightBg
                      ? "border-navy/20 bg-navy/6"
                      : "border-white/55 bg-white/15 backdrop-blur-xs"
                  )}
                />

                {/* Visual Cutout / 3D Kit / Club Crest Area */}
                <div
                  style={{ height: rect.photoHeight }}
                  className="relative z-10 flex w-full items-end justify-center overflow-visible"
                >
                  <div
                    className={cn(
                      "flex size-full justify-center",
                      isCenteredVisual ? "items-center" : "items-end"
                    )}
                  >
                    <CardVisualMedia
                      slot={slot}
                      player={player}
                      manager={manager}
                      mode={effectiveMode}
                      photoHeight={rect.photoHeight}
                      cardWidth={rect.width}
                    />
                  </div>

                  {/* Subtle Top-Corner Micro Watermark (Uncroppable Brand Signature) */}
                  {(() => {
                    const hasTopLeftBadge = Boolean(badgeUrl);
                    const hasTopRightBadge =
                      Boolean(cornerBadgeLabel) || availability !== "none";
                    const placement = !hasTopLeftBadge
                      ? "left"
                      : !hasTopRightBadge
                        ? "right"
                        : "center";
                    const wmScale = placement === "center" ? 0.88 : 1;
                    const wmPadX = Math.round(rect.width * 0.048);
                    const wmPadY =
                      placement === "center"
                        ? Math.max(6, Math.round(rect.width * 0.028))
                        : Math.round(rect.width * 0.042);
                    const wmIconSize = Math.max(
                      10,
                      Math.round(rect.width * 0.04 * wmScale)
                    );
                    const wmFontSize = Math.max(
                      9,
                      Math.round(rect.width * 0.03 * wmScale)
                    );
                    const wmGap = Math.max(
                      3,
                      Math.round(rect.width * 0.013 * wmScale)
                    );

                    return (
                      <span
                        dir="ltr"
                        aria-hidden="true"
                        style={{
                          top: wmPadY,
                          gap: wmGap,
                          ...(placement === "left"
                            ? { left: wmPadX }
                            : placement === "right"
                              ? { right: wmPadX }
                              : { left: "50%" }),
                        }}
                        className={cn(
                          "pointer-events-none absolute z-20 inline-flex items-center whitespace-nowrap select-none leading-none",
                          placement === "center" && "-translate-x-1/2",
                          isLightBg
                            ? "text-navy-deep/40"
                            : "text-white/50 drop-shadow-xs"
                        )}
                      >
                        <svg
                          viewBox="0 0 256 256"
                          width={wmIconSize}
                          height={wmIconSize}
                          aria-hidden="true"
                          className="shrink-0"
                        >
                          <path
                            d={LION_HEX_BODY_D}
                            fill="currentColor"
                            fillRule="evenodd"
                          />
                          <path
                            d={LION_CROWN_D}
                            fill="currentColor"
                            fillRule="evenodd"
                          />
                        </svg>
                        <span
                          style={{ fontSize: wmFontSize }}
                          className="font-bold tracking-tight"
                        >
                          {"doctorfpl.com" /* i18n-exempt: domain watermark */}
                        </span>
                      </span>
                    );
                  })()}

                  {/* Optional Club Crest (Top-Left) */}
                  {badgeUrl ? (
                    <span
                      style={{
                        width: Math.round(rect.width * 0.22),
                        height: Math.round(rect.width * 0.22),
                        left: Math.round(rect.width * 0.045),
                        top: Math.round(rect.width * 0.045),
                        padding: Math.round(rect.width * 0.025),
                      }}
                      className="pointer-events-none absolute flex items-center justify-center rounded-full bg-white/90 shadow-md"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={badgeUrl}
                        alt=""
                        draggable={false}
                        className="size-full object-contain"
                      />
                    </span>
                  ) : null}

                  {/* Optional Corner Role Badge (Player Captaincy OR Manager Badge) */}
                  {cornerBadgeLabel ? (
                    <span
                      style={{
                        width: Math.round(rect.width * 0.165),
                        height: Math.round(rect.width * 0.165),
                        right: Math.round(rect.width * 0.045),
                        top: Math.round(rect.width * 0.045),
                        fontSize: Math.round(
                          rect.width *
                            (cornerBadgeLabel.length >= 3
                              ? 0.056
                              : cornerBadgeLabel.length === 2
                                ? 0.072
                                : 0.09)
                        ),
                      }}
                      className={cn(
                        "pointer-events-none absolute flex items-center justify-center rounded-full border-2 font-black shadow-lg",
                        isGoldBadge
                          ? "border-navy-deep bg-gold text-navy-deep"
                          : "border-pitch bg-navy-deep text-white"
                      )}
                    >
                      {cornerBadgeLabel}
                    </span>
                  ) : null}

                  {/* Optional Injury / Doubtful Warning Triangle Badge (Top-Right; stacks cleanly below role badge if both active) */}
                  {availability !== "none" ? (
                    <span
                      style={{
                        right: Math.round(rect.width * 0.048),
                        top:
                          Math.round(rect.width * 0.052) +
                          (cornerBadgeLabel
                            ? Math.round(rect.width * 0.165) +
                              Math.round(rect.width * 0.03)
                            : 0),
                      }}
                      className="pointer-events-none absolute flex items-center justify-center"
                    >
                      <AvailabilityTriangleBadge
                        severity={availability}
                        size={Math.round(rect.width * 0.175)}
                      />
                    </span>
                  ) : null}
                </div>

                {/* Bottom Bands (Nameplate + Optional Line 2) */}
                <div
                  dir={graphicDir}
                  style={{
                    borderBottomLeftRadius: rect.radius,
                    borderBottomRightRadius: rect.radius,
                  }}
                  className="relative z-20 overflow-hidden"
                >
                  <div
                    style={{
                      height: rect.nameBarHeight,
                      backgroundColor: nameBarBg,
                      borderTopWidth: 4,
                      borderTopStyle: "solid",
                      borderTopColor: accentLineBg,
                    }}
                    className="flex w-full items-center justify-center px-3"
                  >
                    <span
                      style={{
                        fontSize: Math.round(rect.nameBarHeight * 0.49),
                        lineHeight: 1.1,
                      }}
                      className={cn("truncate font-extrabold", nameBarTextClass)}
                    >
                      {displayName}
                    </span>
                  </div>

                  {hasLine2 && rect.line2Height > 0 ? (
                    <div
                      style={{
                        height: rect.line2Height,
                      }}
                      className="flex w-full items-center justify-center bg-white px-2.5"
                    >
                      <span
                        style={{
                          fontSize: Math.round(rect.line2Height * 0.5),
                          lineHeight: 1.1,
                        }}
                        className="truncate font-extrabold tabular-nums text-navy-deep"
                      >
                        {line2Text}
                      </span>
                    </div>
                  ) : null}
                </div>
              </div>

              {/* Optional Upcoming Fixtures FDR Strip (ALL-CAPS + optional GW number, zero truncation even at 5 GWs) */}
              {hasFixtures && rect.fixturesHeight > 0
                ? (() => {
                    const stripBase = computeFixturePillMetrics({
                      cardWidth: rect.width,
                      fixturesHeight: rect.fixturesHeight,
                      fixturesCount: state.fixturesCount,
                      hasGwLabel: state.showFixtureGw,
                      rawLabel: "MUN (H)", // i18n-exempt: calibration sample
                    });

                    return (
                      <div
                        dir="ltr"
                        style={{
                          marginTop: Math.max(8, Math.round(rect.width * 0.032)),
                          height: rect.fixturesHeight,
                          gap: stripBase.pillGap,
                        }}
                        className="flex w-full items-stretch"
                      >
                        {Array.from({ length: state.fixturesCount }).map(
                          (_, idx) => {
                            const customFx = slot.customFixtures?.[idx];
                            const liveFx = fxs[idx];
                            const diff = customFx
                              ? customFx.difficulty
                              : (liveFx?.difficulty ?? null);
                            const rawLabel = customFx
                              ? customFx.label || "—"
                              : liveFx
                                ? formatCompactFixturePill(liveFx)
                                : "—";
                            const gwLabel = state.showFixtureGw
                              ? customFx?.gwLabel !== undefined
                                ? customFx.gwLabel
                                : formatFixtureGwLabel(
                                    liveFx?.gameweekId,
                                    state.graphicLocale,
                                    graphicDict
                                  )
                              : "";

                            const metrics = computeFixturePillMetrics({
                              cardWidth: rect.width,
                              fixturesHeight: rect.fixturesHeight,
                              fixturesCount: state.fixturesCount,
                              hasGwLabel: Boolean(gwLabel),
                              rawLabel,
                            });

                            return (
                              <span
                                key={idx}
                                style={{
                                  borderRadius: Math.max(
                                    7,
                                    Math.round(rect.fixturesHeight * 0.2)
                                  ),
                                }}
                                className={cn(
                                  "flex min-w-0 flex-1 flex-col items-center justify-center overflow-hidden px-0.5 leading-none shadow-xs",
                                  customFx || liveFx
                                    ? fdrPillClass(diff)
                                    : "bg-slate-300/70 text-slate-700"
                                )}
                              >
                                {gwLabel ? (
                                  <span
                                    dir="ltr"
                                    style={{ fontSize: metrics.gwFontSize }}
                                    className="mb-0.5 max-w-full whitespace-nowrap font-bold opacity-80"
                                  >
                                    {gwLabel}
                                  </span>
                                ) : null}
                                <span
                                  style={{ fontSize: metrics.matchFontSize }}
                                  className="max-w-full whitespace-nowrap font-black tracking-tight"
                                >
                                  {metrics.displayLabel}
                                </span>
                              </span>
                            );
                          }
                        )}
                      </div>
                    );
                  })()
                : null}
            </div>
          );
        })}

        {/* Larger Translucent Frosted-Glass DoctorFPL Watermark Pills */}
        <div
          dir="ltr"
          style={{
            height: layout.watermarkHeight,
            paddingLeft: Math.round(layout.canvasWidth * 0.04),
            paddingRight: Math.round(layout.canvasWidth * 0.04),
            paddingBottom: Math.round(layout.watermarkHeight * 0.2),
          }}
          className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between"
        >
          <div
            style={{
              height: Math.round(layout.watermarkHeight * 0.58),
              paddingLeft: Math.round(layout.watermarkHeight * 0.2),
              paddingRight: Math.round(layout.watermarkHeight * 0.22),
              gap: Math.round(layout.watermarkHeight * 0.12),
            }}
            className={cn(
              "inline-flex items-center rounded-full border-2 backdrop-blur-md",
              isLightBg
                ? "border-navy-deep/15 bg-navy-deep/10 text-navy-deep"
                : "border-white/25 bg-navy-deep/35 text-white"
            )}
          >
            <span
              style={{
                width: Math.round(layout.watermarkHeight * 0.37),
                height: Math.round(layout.watermarkHeight * 0.37),
              }}
              className="inline-flex shrink-0 items-center justify-center"
            >
              <DoctorFplLogoMark
                tone={isLightBg ? "dark" : "light"}
                className="size-full"
              />
            </span>
            <span
              style={{ fontSize: Math.round(layout.watermarkHeight * 0.255) }}
              className="font-heading font-extrabold tracking-wide"
            >
              {"DOCTOR FPL" /* i18n-exempt: brand wordmark */}
            </span>
          </div>

          <div
            style={{
              height: Math.round(layout.watermarkHeight * 0.58),
              paddingLeft: Math.round(layout.watermarkHeight * 0.24),
              paddingRight: Math.round(layout.watermarkHeight * 0.24),
            }}
            className={cn(
              "inline-flex items-center rounded-full border-2 backdrop-blur-md",
              isLightBg
                ? "border-navy-deep/15 bg-navy-deep/10 text-navy-deep"
                : "border-white/25 bg-navy-deep/35 text-white"
            )}
          >
            <span
              style={{ fontSize: Math.round(layout.watermarkHeight * 0.245) }}
              className="font-bold tracking-tight"
            >
              {"doctorfpl.com" /* i18n-exempt: brand domain watermark */}
            </span>
          </div>
        </div>
      </div>
    </div>
  );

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

  const selectedIndex = activeItems.findIndex(
    (it) => it.slot.uid === selectedUid
  );
  const selectedItem =
    selectedIndex >= 0 ? activeItems[selectedIndex] : undefined;

  const activeCardQuickBar = selectedItem
    ? (() => {
        const { slot, player } = selectedItem;
        const effectiveMode: StudioSlotVisualMode =
          slot.visualModeOverride ?? state.visualMode;
        const availability = resolveEffectiveAvailability(
          slot,
          player,
          state.showAvailabilityFlags
        );
        const cardLabel =
          slot.customName && slot.customName.trim().length > 0
            ? slot.customName.trim()
            : selectedItem.defaultName;

        const cycleAvailability = () => {
          const nextFlag: StudioAvailabilityFlag =
            availability === "none"
              ? "doubtful"
              : availability === "doubtful"
                ? "injured"
                : "none";
          onSetAvailability(slot.uid, nextFlag);
        };

        return (
          <div className="mb-2 flex w-full max-w-full justify-center">
            <div
              dir="ltr"
              onClick={(e) => e.stopPropagation()}
              className="studio-floating-card-bar flex max-w-full items-center gap-1 overflow-x-auto rounded-full px-2.5 py-1 text-white shadow-lg"
            >
              <span
                dir={graphicDir}
                className="max-w-24 shrink-0 truncate rounded-full bg-white/12 px-2 py-0.5 text-micro font-bold text-white"
              >
                {cardLabel}
              </span>

              <span
                className="mx-0.5 h-4 w-px shrink-0 bg-white/15"
                aria-hidden="true"
              />

              <button
                type="button"
                onClick={() => onCycleSlotVisual(slot.uid)}
                title={uiCopy.cycleVisualMode}
                className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors hover:bg-white/15"
              >
                {effectiveMode === "crest" ? (
                  <Shield className="size-3.5 text-gold" />
                ) : effectiveMode === "kit" ? (
                  <Shirt className="size-3.5 text-sky-bright" />
                ) : (
                  <UserRound className="size-3.5 text-pitch" />
                )}
              </button>

              <span
                className="mx-0.5 h-4 w-px shrink-0 bg-white/15"
                aria-hidden="true"
              />

              {slot.entityKind === "manager"
                ? MANAGER_BADGES.map((badge) => {
                    const isActiveBadge = slot.managerBadge === badge;
                    const label =
                      // i18n-exempt: manager badge enum
                      badge === "STAR" ? "★" : badge;
                    const badgeTitle =
                      // i18n-exempt: manager badge enum
                      badge === "MGR"
                        ? uiCopy.mgrBadgeMgr
                        : // i18n-exempt: manager badge enum
                          badge === "AM"
                          ? uiCopy.mgrBadgeAm
                          : uiCopy.mgrBadgeStar;
                    return (
                      <button
                        key={badge}
                        type="button"
                        onClick={() =>
                          onSetManagerBadge(
                            slot.uid,
                            isActiveBadge ? "none" : badge
                          )
                        }
                        title={badgeTitle}
                        className={cn(
                          "flex h-7 min-w-7 shrink-0 cursor-pointer items-center justify-center rounded-full px-1.5 text-micro font-black transition-colors",
                          isActiveBadge
                            ? // i18n-exempt: manager badge enum
                              badge === "STAR"
                              ? "bg-gold text-navy-deep"
                              : "bg-pitch text-navy-deep"
                            : "text-white/80 hover:bg-white/15 hover:text-white"
                        )}
                      >
                        {label}
                      </button>
                    );
                  })
                : CAPTAIN_BADGES.map((badge) => {
                    const isActiveBadge = slot.captainBadge === badge;
                    const badgeTitle =
                      // i18n-exempt: FPL captaincy enum value
                      badge === "C"
                        ? uiCopy.captainOption
                        : // i18n-exempt: FPL captaincy enum value
                          badge === "V"
                          ? uiCopy.viceCaptainOption
                          : uiCopy.tripleCaptainOption;
                    return (
                      <button
                        key={badge}
                        type="button"
                        onClick={() =>
                          onSetCaptain(slot.uid, isActiveBadge ? "none" : badge)
                        }
                        title={badgeTitle}
                        className={cn(
                          "flex h-7 min-w-7 shrink-0 cursor-pointer items-center justify-center rounded-full px-1.5 text-micro font-black transition-colors",
                          isActiveBadge
                            ? // i18n-exempt: FPL captaincy enum value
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

              <span
                className="mx-0.5 h-4 w-px shrink-0 bg-white/15"
                aria-hidden="true"
              />

              {/* 1-Tap Availability / Injury Flag Cycler (Fit -> Yellow Doubtful -> Red Injured) */}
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

              {activeItems.length > 1 ? (
                <>
                  <button
                    type="button"
                    disabled={selectedIndex === 0}
                    onClick={() => onMoveSlot(slot.uid, -1)}
                    title={uiCopy.moveBack}
                    className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors hover:bg-white/15 disabled:opacity-35"
                  >
                    <ArrowLeft className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={selectedIndex === activeItems.length - 1}
                    onClick={() => onMoveSlot(slot.uid, 1)}
                    title={uiCopy.moveForward}
                    className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors hover:bg-white/15 disabled:opacity-35"
                  >
                    <ArrowRight className="size-3.5" />
                  </button>
                </>
              ) : null}

              <button
                type="button"
                onClick={() => onEditSlotText(slot.uid)}
                title={uiCopy.editCardText}
                className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-pitch transition-colors hover:bg-white/15"
              >
                <Pencil className="size-3.5" />
              </button>

              <button
                type="button"
                onClick={() => onSwapSlot(slot.uid)}
                title={uiCopy.swapPlayer}
                className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors hover:bg-white/15"
              >
                <RefreshCw className="size-3.5" />
              </button>

              <button
                type="button"
                onClick={() => onRemoveSlot(slot.uid)}
                title={uiCopy.removePlayer}
                className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-danger transition-colors hover:bg-danger/20"
              >
                <Trash2 className="size-3.5" />
              </button>

              <button
                type="button"
                onClick={() => onSelectUid(null)}
                aria-label={uiCopy.closeQuickBar}
                className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-white/65 transition-colors hover:bg-white/15 hover:text-white"
              >
                <X className="size-3.5" />
              </button>
            </div>
          </div>
        );
      })()
    : null;

  return (
    <div
      className={cn(
        "flex flex-col items-center",
        cinemaOpen &&
          "studio-cinema-backdrop fixed inset-0 z-50 justify-center p-4"
      )}
    >
      {/* Non-Clipped Active Card Quick-Action Bar (Always 100% Visible Above Canvas) */}
      {activeCardQuickBar}

      <div
        ref={wellRef}
        onClick={() => onSelectUid(null)}
        className={cn(
          "relative flex w-full items-center justify-center overflow-auto rounded-2xl transition-colors",
          cinemaOpen
            ? "h-[82dvh] max-w-6xl bg-transparent"
            : compact
              ? "studio-stage-well h-[var(--studio-mobile-stage-h)] border border-slate-200/90"
              : "studio-stage-well min-h-[var(--studio-stage-min-h)] flex-1 border border-slate-200/90"
        )}
      >
        <div className="flex min-h-full min-w-full items-center justify-center p-3">
          {stageCanvas}
        </div>
      </div>

      <div className="mt-2.5 flex items-center justify-center">
        {zoomControls}
      </div>
    </div>
  );
});
