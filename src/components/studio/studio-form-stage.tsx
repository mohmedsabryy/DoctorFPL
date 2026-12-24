"use client";

import {
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  ArrowLeftRight,
  ImagePlus,
  Maximize2,
  Minimize2,
  Move,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { LION_CROWN_D, LION_HEX_BODY_D } from "@/components/brand-icons";
import { StudioBackgroundSvg } from "@/components/studio/studio-background-svg";
import { Spinner } from "@/components/ui/spinner";
import { dirFor, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { getPlayerImage } from "@/lib/player-image";
import {
  computeFormLayout,
  type FormPanelMetrics,
} from "@/lib/studio-form-layout";
import {
  clampPhotoPan,
  computeFormBarRatio,
  computeFormScaleMax,
  formatFormEndMetric,
  resolveFormPositionLabel,
  type FormBarTheme,
  type FormGwColumn,
  type StudioFormSlotState,
  type StudioFormState,
} from "@/lib/studio-form-types";
import {
  formatFixtureGwLabel,
  resolveStudioPlayerName,
} from "@/lib/studio-layout";
import {
  getStudioClubCssVar,
  type StudioPlayerItem,
  type StudioVisualMode,
} from "@/lib/studio-types";
import { getTeamBadge } from "@/lib/team-badge";
import { getTeamKit, getTeamKitCdnFallback } from "@/lib/team-kit";
import { cn } from "@/lib/utils";

function LionMarkSvg({
  height,
  bodyColor,
  crownColor,
}: {
  height: number;
  bodyColor: string;
  crownColor: string;
}) {
  const width = Math.round(height * (224 / 248));
  return (
    <svg
      viewBox="16 4 224 248"
      width={width}
      height={height}
      aria-hidden="true"
      className="shrink-0"
    >
      <path d={LION_HEX_BODY_D} fill={bodyColor} fillRule="evenodd" />
      <path d={LION_CROWN_D} fill={crownColor} fillRule="evenodd" />
    </svg>
  );
}

function resolveDomBarBackground(
  col: FormGwColumn,
  barTheme: FormBarTheme,
  clubShortName: string
): string {
  if (col.isUpcoming || col.isBlank || col.points === null) {
    return "color-mix(in srgb, var(--color-white) 52%, transparent)";
  }
  if (col.points < 0) {
    return "var(--color-danger)";
  }
  if (col.points === 0) {
    return "color-mix(in srgb, var(--color-white) 36%, transparent)";
  }
  if (barTheme === "club_color") {
    return `var(${getStudioClubCssVar(clubShortName)})`;
  }
  if (barTheme === "tier_glow") {
    if (col.points >= 10) return "var(--color-gold)";
    if (col.points >= 6) return "var(--color-pitch)";
    return "var(--color-studio-pl-green)";
  }
  return "var(--color-studio-pl-green)";
}

const OfficialPlayerVisual = memo(function OfficialPlayerVisual({
  player,
  mode,
  panelWidth,
  panelHeight,
}: {
  player: StudioPlayerItem;
  mode: StudioVisualMode;
  panelWidth: number;
  panelHeight: number;
}) {
  const isGk = player.positionId === 1;
  const [photoFailed, setPhotoFailed] = useState(false);
  const [kitFallback, setKitFallback] = useState(false);

  useEffect(() => {
    setPhotoFailed(false);
    setKitFallback(false);
  }, [player.id, mode]);

  const useKit = mode === "kit" || photoFailed;
  if (useKit) {
    const kitSrc = kitFallback
      ? getTeamKitCdnFallback(player.team.code, isGk)
      : getTeamKit(player.team.code, isGk);
    if (!kitSrc) return null;
    const maxH = Math.round(Math.min(panelHeight * 0.56, panelWidth * 0.84));
    return (
      <div
        style={{ top: Math.round(panelHeight * 0.1) }}
        className="pointer-events-none absolute inset-x-0 flex justify-center"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={kitSrc}
          alt=""
          draggable={false}
          decoding="async"
          onError={() => {
            if (!kitFallback) setKitFallback(true);
          }}
          style={{
            height: maxH,
            maxWidth: Math.round(panelWidth * 0.84),
          }}
          className="select-none object-contain drop-shadow-2xl"
        />
      </div>
    );
  }

  const photoSrc = getPlayerImage(player.code, 500);
  if (!photoSrc) return null;
  const targetH = Math.round(panelHeight * 0.76);
  return (
    <div
      style={{ top: Math.round(panelHeight * 0.04) }}
      className="pointer-events-none absolute inset-x-0 flex justify-center"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={photoSrc}
        alt=""
        draggable={false}
        decoding="async"
        onError={() => setPhotoFailed(true)}
        style={{
          height: targetH,
          maxWidth: Math.round(panelWidth * 0.96),
        }}
        className="select-none object-contain drop-shadow-2xl"
      />
    </div>
  );
});

export type ActiveFormPanelEntry = {
  side: "a" | "b";
  slot: StudioFormSlotState;
  player: StudioPlayerItem;
  columns: FormGwColumn[];
  loadingHistory: boolean;
};

const FormPanelView = memo(function FormPanelView({
  entry,
  metrics,
  scaleMax,
  state,
  activeScale,
  isSelected,
  interactive,
  onSelectSide,
  onCommitPhotoPan,
  graphicDict,
}: {
  entry: ActiveFormPanelEntry;
  metrics: FormPanelMetrics;
  scaleMax: number;
  state: StudioFormState;
  activeScale: number;
  isSelected: boolean;
  interactive: boolean;
  onSelectSide: (side: "a" | "b") => void;
  onCommitPhotoPan: (side: "a" | "b", photoX: number, photoY: number) => void;
  graphicDict: ReturnType<typeof getDictionary>;
}) {
  const imgRef = useRef<HTMLImageElement | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    liveX: number;
    liveY: number;
    moved: boolean;
  } | null>(null);
  const rafRef = useRef<number | null>(null);
  const [dragging, setDragging] = useState(false);

  const { side, slot, player, columns, loadingHistory } = entry;
  const { panelRect: pr, nameplateRect: np } = metrics;
  const isRtl = state.graphicLocale === "ar";
  const hasCustomPhoto = Boolean(slot.customPhotoUrl);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const handlePointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (!interactive) return;
      onSelectSide(side);
      if (!hasCustomPhoto) return;
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      dragRef.current = {
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        origX: slot.photoX,
        origY: slot.photoY,
        liveX: slot.photoX,
        liveY: slot.photoY,
        moved: false,
      };
      setDragging(true);
    },
    [interactive, onSelectSide, side, hasCustomPhoto, slot.photoX, slot.photoY]
  );

  const handlePointerMove = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== e.pointerId) return;
      const safeScale = Math.max(0.15, activeScale);
      const dxPct =
        ((e.clientX - drag.startClientX) / (pr.width * safeScale)) * 100;
      const dyPct =
        ((e.clientY - drag.startClientY) / (pr.height * safeScale)) * 100;

      if (Math.abs(e.clientX - drag.startClientX) > 2 || Math.abs(e.clientY - drag.startClientY) > 2) {
        drag.moved = true;
      }

      const nextX = clampPhotoPan(drag.origX + dxPct);
      const nextY = clampPhotoPan(drag.origY + dyPct);
      drag.liveX = nextX;
      drag.liveY = nextY;

      if (rafRef.current === null) {
        rafRef.current = window.requestAnimationFrame(() => {
          rafRef.current = null;
          if (imgRef.current && dragRef.current) {
            imgRef.current.style.transform = `translate3d(${dragRef.current.liveX}%, ${dragRef.current.liveY}%, 0) scale(${slot.photoZoom})`;
          }
        });
      }
    },
    [activeScale, pr.width, pr.height, slot.photoZoom]
  );

  const finishDrag = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== e.pointerId) return;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      const { liveX, liveY, moved } = drag;
      dragRef.current = null;
      setDragging(false);
      if (moved) {
        onCommitPhotoPan(side, liveX, liveY);
      }
    },
    [onCommitPhotoPan, side]
  );

  const ptsUnitLabel = graphicDict.studio.formPtsUnit;
  const displayName =
    slot.customName && slot.customName.trim().length > 0
      ? slot.customName.trim()
      : resolveStudioPlayerName(player, state.graphicLocale);
  const posLabel = resolveFormPositionLabel(player, state.graphicLocale, {
    gkp: graphicDict.studio.formPosGkp,
    def: graphicDict.studio.formPosDef,
    mid: graphicDict.studio.formPosMid,
    fwd: graphicDict.studio.formPosFwd,
  });
  const endMetricLabel = formatFormEndMetric({
    player,
    columns,
    metric: state.endMetric,
    ptsShortLabel: ptsUnitLabel,
  });

  const colCount = Math.max(1, columns.length);
  const slotStep = metrics.chartWidth / colCount;
  const barWidth = Math.max(18, slotStep - metrics.barGap);
  const clubVar = getStudioClubCssVar(player.team.shortName);

  // Convert canvas-space coordinates into panel-local coordinates
  const localChartLeft = metrics.chartLeft - pr.x;
  const localBaselineY = metrics.baselineY - pr.y;
  const localBadgeCenterY = metrics.badgeCenterY - pr.y;
  const localGwLabelY = metrics.gwLabelY - pr.y;
  const localScrimTopY = metrics.scrimTopY - pr.y;
  const localNpX = np.x - pr.x;
  const localNpY = np.y - pr.y;

  return (
    <div
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      style={{
        left: pr.x,
        top: pr.y,
        width: pr.width,
        height: pr.height,
        touchAction: hasCustomPhoto && interactive ? "none" : "auto",
      }}
      className={cn(
        "absolute overflow-hidden select-none",
        interactive
          ? hasCustomPhoto
            ? dragging
              ? "cursor-grabbing"
              : "cursor-grab"
            : "cursor-pointer"
          : "pointer-events-none"
      )}
    >
      {/* 1. User Uploaded Full-Bleed Photo OR Doctor Studio Canvas Backdrop + Cutout */}
      {hasCustomPhoto && slot.customPhotoUrl ? (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img
          ref={imgRef}
          src={slot.customPhotoUrl}
          alt=""
          draggable={false}
          decoding="async"
          style={{
            transform: `translate3d(${slot.photoX}%, ${slot.photoY}%, 0) scale(${slot.photoZoom})`,
            transformOrigin: "center center",
            willChange: dragging ? "transform" : "auto",
          }}
          className="pointer-events-none absolute inset-0 size-full object-cover object-center"
        />
      ) : (
        <>
          <StudioBackgroundSvg
            backgroundId={state.backgroundId}
            customBgUrl={state.customBgUrl}
          />
          <div
            aria-hidden="true"
            style={{
              background: `radial-gradient(circle at 50% 36%, color-mix(in srgb, var(${clubVar}) 32%, transparent) 0%, transparent 68%)`,
            }}
            className="pointer-events-none absolute inset-0"
          />
          <OfficialPlayerVisual
            player={player}
            mode={state.visualMode}
            panelWidth={pr.width}
            panelHeight={pr.height}
          />
        </>
      )}

      {/* 2. Smooth Editorial Bottom Gradient Scrim */}
      <div
        aria-hidden="true"
        style={{
          top: localScrimTopY,
          height: pr.height - localScrimTopY,
          background:
            "linear-gradient(180deg, transparent 0%, color-mix(in srgb, var(--color-navy-deep) 44%, transparent) 28%, color-mix(in srgb, var(--color-navy-deep) 82%, transparent) 62%, color-mix(in srgb, var(--color-navy-deep) 95%, transparent) 100%)",
        }}
        className="pointer-events-none absolute inset-x-0"
      />

      {/* Subtle Loading Indicator when fetching GW history for the first time */}
      {loadingHistory ? (
        <div
          style={{ top: localBaselineY - Math.round(metrics.maxBarHeight * 0.6) }}
          className="pointer-events-none absolute inset-x-0 flex justify-center"
        >
          <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-navy-deep/80 px-3 py-1 text-xs font-bold text-white">
            <Spinner className="size-3.5 text-pitch" />
            <span>{graphicDict.studio.formLoadingHistory}</span>
          </span>
        </div>
      ) : null}

      {/* 3. Bar Chart Columns + Opponent Badges + GW Labels */}
      {columns.map((col, idx) => {
        const centerX = localChartLeft + slotStep * (idx + 0.5);
        const barX = centerX - barWidth / 2;
        const ratio = computeFormBarRatio(col, scaleMax);
        const barH = Math.max(8, Math.round(metrics.maxBarHeight * ratio));
        const barY = localBaselineY - barH;
        const barBg = resolveDomBarBackground(
          col,
          state.barTheme,
          player.team.shortName
        );
        const ptsText = col.isUpcoming
          ? "??" // i18n-exempt: upcoming points placeholder
          : col.isBlank || col.points === null
            ? "—" // i18n-exempt: blank gameweek dash
            : String(col.points);
        const gwLabel = formatFixtureGwLabel(
          col.gameweekId,
          state.graphicLocale,
          graphicDict
        );

        const badgeR = metrics.badgeDiameter / 2;

        return (
          <div key={`${side}-gw-${col.gameweekId}-${idx}`} className="pointer-events-none">
            {/* Stacked Points Value + PTS label above bar */}
            <div
              style={{
                left: centerX - slotStep / 2,
                top: barY - Math.round(metrics.ptsNumFontSize + metrics.ptsUnitFontSize + 10),
                width: slotStep,
              }}
              className="absolute flex flex-col items-center justify-end text-center text-white drop-shadow-md"
            >
              <span
                dir="ltr"
                style={{
                  fontSize: metrics.ptsNumFontSize,
                  lineHeight: 1.02,
                }}
                className="font-black tabular-nums tracking-tight"
              >
                {ptsText}
              </span>
              <span
                style={{
                  fontSize: metrics.ptsUnitFontSize,
                  lineHeight: 1.1,
                  marginTop: 2,
                }}
                className="font-extrabold tracking-wide text-white/92"
              >
                {ptsUnitLabel}
              </span>
            </div>

            {/* Proportional Points Bar */}
            <div
              style={{
                left: barX,
                top: barY,
                width: barWidth,
                height: barH,
                backgroundColor: barBg,
                borderTopLeftRadius: metrics.barRadius,
                borderTopRightRadius: metrics.barRadius,
                borderBottomLeftRadius: 2,
                borderBottomRightRadius: 2,
              }}
              className="absolute transition-all duration-200"
            />

            {/* Circular White Opponent Crest(s) */}
            {col.opponents.length === 0 ? (
              <div
                style={{
                  left: centerX - badgeR,
                  top: localBadgeCenterY - badgeR,
                  width: metrics.badgeDiameter,
                  height: metrics.badgeDiameter,
                  fontSize: Math.round(badgeR * 0.72),
                }}
                className="absolute flex items-center justify-center rounded-full border-2 border-white/40 bg-white/15 font-extrabold text-white/75"
              >
                {"—" /* i18n-exempt: blank gameweek dash */}
              </div>
            ) : col.opponents.length === 1 ? (
              <div
                style={{
                  left: centerX - badgeR,
                  top: localBadgeCenterY - badgeR,
                  width: metrics.badgeDiameter,
                  height: metrics.badgeDiameter,
                }}
                className="absolute flex items-center justify-center rounded-full bg-white shadow-md"
              >
                {(() => {
                  const badgeSrc =
                    col.opponents[0].code > 0
                      ? getTeamBadge(col.opponents[0].code)
                      : null;
                  return badgeSrc ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={badgeSrc}
                      alt=""
                      draggable={false}
                      decoding="async"
                      style={{
                        width: Math.round(metrics.badgeDiameter * 0.72),
                        height: Math.round(metrics.badgeDiameter * 0.72),
                      }}
                      className="object-contain"
                    />
                  ) : (
                    <span
                      style={{ fontSize: Math.round(badgeR * 0.54) }}
                      className="font-black text-navy-deep"
                    >
                      {col.opponents[0].shortName}
                    </span>
                  );
                })()}
              </div>
            ) : (
              /* DGW: two neatly overlapping white circular badges */
              col.opponents.slice(0, 2).map((opp, oppIdx) => {
                const miniR = Math.round(badgeR * 0.76);
                const offset = Math.round(miniR * 0.58);
                const cx = oppIdx === 0 ? centerX - offset : centerX + offset;
                return (
                  <div
                    key={`${col.gameweekId}-opp-${oppIdx}`}
                    style={{
                      left: cx - miniR,
                      top: localBadgeCenterY - miniR,
                      width: miniR * 2,
                      height: miniR * 2,
                    }}
                    className="absolute flex items-center justify-center rounded-full border-2 border-navy-deep bg-white shadow-md"
                  >
                    {(() => {
                      const badgeSrc =
                        opp.code > 0 ? getTeamBadge(opp.code) : null;
                      return badgeSrc ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={badgeSrc}
                          alt=""
                          draggable={false}
                          decoding="async"
                          style={{
                            width: Math.round(miniR * 1.42),
                            height: Math.round(miniR * 1.42),
                          }}
                          className="object-contain"
                        />
                      ) : (
                        <span
                          style={{ fontSize: Math.round(miniR * 0.58) }}
                          className="font-black text-navy-deep"
                        >
                          {opp.shortName}
                        </span>
                      );
                    })()}
                  </div>
                );
              })
            )}

            {/* Optional Home/Away Tag */}
            {state.showHomeAway && col.opponents.length > 0 ? (
              <div
                dir="ltr"
                style={{
                  left: centerX - slotStep / 2,
                  top:
                    localBadgeCenterY +
                    badgeR +
                    Math.round(
                      (localGwLabelY - (localBadgeCenterY + badgeR)) * 0.16
                    ),
                  width: slotStep,
                  fontSize: Math.max(10, Math.round(metrics.gwFontSize * 0.62)),
                }}
                className="absolute text-center font-extrabold leading-none text-pitch"
              >
                {col.opponents
                  .map((o) => (o.isHome ? "H" : "A")) // i18n-exempt: standard H/A code
                  .join("/")}
              </div>
            ) : null}

            {/* GW Label */}
            <div
              style={{
                left: centerX - slotStep / 2,
                top: localGwLabelY - Math.round(metrics.gwFontSize * 0.6),
                width: slotStep,
                fontSize: metrics.gwFontSize,
              }}
              className="absolute text-center font-extrabold leading-none text-white drop-shadow-sm"
            >
              {gwLabel}
            </div>
          </div>
        );
      })}

      {/* 4. Crisp Horizontal Baseline Hairline */}
      <div
        aria-hidden="true"
        style={{
          left: localChartLeft - 8,
          top: localBaselineY,
          width: metrics.chartWidth + 16,
          height: 2.5,
        }}
        className="pointer-events-none absolute bg-white/85"
      />

      {/* 5. 3-Segment Bottom Nameplate Bar (`[POS] [PLAYER NAME] [£6.9m]`) */}
      <div
        dir={isRtl ? "rtl" : "ltr"}
        style={{
          left: localNpX,
          top: localNpY,
          width: np.width,
          height: np.height,
          borderRadius: metrics.nameplateRadius,
        }}
        className="pointer-events-none absolute flex overflow-hidden bg-white shadow-xl"
      >
        {/* Leading Position Pill */}
        <div
          style={{
            width: metrics.posWidth,
            background:
              "linear-gradient(135deg, var(--color-pitch) 0%, var(--color-studio-pl-cyan) 100%)",
            fontSize: Math.round(np.height * 0.41),
          }}
          className="flex shrink-0 items-center justify-center px-1.5 font-black text-navy-deep"
        >
          <span className="truncate">{posLabel}</span>
        </div>

        {/* Center Player Name */}
        <div
          style={{
            fontSize: Math.round(np.height * 0.42),
          }}
          className="flex min-w-0 flex-1 items-center justify-center bg-white px-2.5 font-black text-navy-deep"
        >
          <span className="truncate">
            {isRtl ? displayName : displayName.toUpperCase()}
          </span>
        </div>

        {/* Trailing Metric (`£6.9m` / `18 PTS` / `4.2%`) */}
        <div
          dir="ltr"
          style={{
            width: metrics.endWidth,
            backgroundColor: "var(--color-studio-pl-plum-dark)",
            fontSize: Math.round(np.height * 0.4),
          }}
          className="flex shrink-0 items-center justify-center px-1.5 font-black tabular-nums text-white"
        >
          <span className="truncate">{endMetricLabel}</span>
        </div>
      </div>

      {/* Subtle Selection Outline (Stage Only — Never Exported) */}
      {interactive && isSelected ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 border-4 border-pitch/80"
        />
      ) : null}
    </div>
  );
});

export const StudioFormStage = memo(function StudioFormStage({
  uiLocale,
  state,
  activeSlots,
  selectedSide,
  onSelectSide,
  onCommitPhotoPan,
  onUploadSlotPhoto,
  onClearSlotPhoto,
  onResetSlotPhotoTransform,
  onRequestPickSlot,
  onFlipPlayers,
  onClearSlot,
  onLoadSampleDuel,
  compact = false,
}: {
  uiLocale: Locale;
  state: StudioFormState;
  activeSlots: ActiveFormPanelEntry[];
  selectedSide: "a" | "b" | null;
  onSelectSide: (side: "a" | "b" | null) => void;
  onCommitPhotoPan: (side: "a" | "b", photoX: number, photoY: number) => void;
  onUploadSlotPhoto: (side: "a" | "b", file: File) => void;
  onClearSlotPhoto: (side: "a" | "b") => void;
  onResetSlotPhotoTransform: (side: "a" | "b") => void;
  onRequestPickSlot: (side: "a" | "b") => void;
  onFlipPlayers: () => void;
  onClearSlot: (side: "a" | "b") => void;
  onLoadSampleDuel: () => void;
  compact?: boolean;
}) {
  const uiDict = getDictionary(uiLocale);
  const uiCopy = uiDict.studio;
  const graphicDict = getDictionary(state.graphicLocale);
  const isGraphicRtl = state.graphicLocale === "ar";

  const wellRef = useRef<HTMLDivElement | null>(null);
  const quickPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const [wellSize, setWellSize] = useState({ w: 680, h: 600 });
  const [zoomMode, setZoomMode] = useState<"fit" | "manual">("fit");
  const [manualZoom, setManualZoom] = useState(0.6);
  const [cinemaOpen, setCinemaOpen] = useState(false);

  const maxCols = Math.max(
    ...activeSlots.map((entry) => entry.columns.length),
    state.pastGwCount + (state.showNextGw ? 1 : 0)
  );
  const layout = computeFormLayout({
    format: state.format,
    playerCount: activeSlots.length >= 2 ? 2 : 1,
    columnCount: maxCols,
    showTitle: state.showTitle && state.titleText.trim().length > 0,
    showHomeAway: state.showHomeAway,
  });

  const scaleMax = computeFormScaleMax(activeSlots.map((e) => e.columns));

  useEffect(() => {
    const el = wellRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect;
      if (!box) return;
      setWellSize({
        w: Math.max(240, Math.floor(box.width)),
        h: Math.max(240, Math.floor(box.height)),
      });
    });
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

  const pad = compact ? 12 : 24;
  const availW = Math.max(200, wellSize.w - pad);
  const availH = compact
    ? Math.min(480, Math.max(260, availW * 1.15))
    : Math.max(280, wellSize.h - pad);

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
    const next = Math.max(0.2, Math.min(1.3, Math.round((base + delta) * 20) / 20));
    setZoomMode("manual");
    setManualZoom(next);
  };

  const selectedEntry = selectedSide
    ? activeSlots.find((e) => e.side === selectedSide) ?? null
    : null;

  const renderCanvasContent = (scale: number, mode: "stage" | "cinema") => {
    const interactive = mode === "stage";
    const bl = layout.brandLockup;
    const isEmpty = activeSlots.length === 0;

    return (
      <div
        dir="ltr"
        style={{
          width: Math.round(layout.canvasWidth * scale),
          height: Math.round(layout.canvasHeight * scale),
        }}
        className="relative shrink-0"
      >
        <div
          dir={dirFor(state.graphicLocale)}
          style={{
            left: 0,
            top: 0,
            width: layout.canvasWidth,
            height: layout.canvasHeight,
            transform: `scale(${scale})`,
            transformOrigin: "0 0",
          }}
          className="studio-canvas-frame absolute overflow-hidden rounded-xl bg-navy-deep"
        >
          {isEmpty ? (
            <>
              <StudioBackgroundSvg
                backgroundId={state.backgroundId}
                customBgUrl={state.customBgUrl}
              />
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-5 bg-navy-deep/45 p-10 text-center text-white">
                <div className="max-w-lg space-y-2">
                  <p
                    style={{ fontSize: 38 }}
                    className="font-heading font-black leading-tight"
                  >
                    {uiCopy.formEmptyTitle}
                  </p>
                  <p
                    style={{ fontSize: 22 }}
                    className="font-medium text-white/80"
                  >
                    {uiCopy.formEmptyHint}
                  </p>
                </div>
                {interactive ? (
                  <div className="flex flex-wrap items-center justify-center gap-4">
                    <button
                      type="button"
                      onClick={() => onRequestPickSlot("a")}
                      style={{ fontSize: 22, paddingInline: 28, paddingBlock: 16 }}
                      className="btn-tactile-pitch inline-flex cursor-pointer items-center gap-2.5 rounded-2xl font-extrabold text-navy-deep"
                    >
                      <Plus className="size-6 stroke-[2.5]" />
                      <span>{uiCopy.formPickPlayer1}</span>
                    </button>
                    <button
                      type="button"
                      onClick={onLoadSampleDuel}
                      style={{ fontSize: 22, paddingInline: 26, paddingBlock: 16 }}
                      className="inline-flex cursor-pointer items-center gap-2.5 rounded-2xl border-2 border-white/30 bg-navy-deep/75 font-extrabold text-white transition-colors hover:bg-navy-deep/90"
                    >
                      <Sparkles className="size-6 text-pitch" />
                      <span>{uiCopy.formSampleSplit}</span>
                    </button>
                  </div>
                ) : null}
              </div>
            </>
          ) : (
            <>
              {/* 1 or 2 Player Panels */}
              {activeSlots.map((entry, idx) => {
                const metrics = layout.panels[idx];
                if (!metrics) return null;
                return (
                  <FormPanelView
                    key={`${entry.side}-${entry.player.id}`}
                    entry={entry}
                    metrics={metrics}
                    scaleMax={scaleMax}
                    state={state}
                    activeScale={scale}
                    isSelected={selectedSide === entry.side}
                    interactive={interactive}
                    onSelectSide={(s) => onSelectSide(s)}
                    onCommitPhotoPan={onCommitPhotoPan}
                    graphicDict={graphicDict}
                  />
                );
              })}

              {/* Crisp Dashed Split Divider */}
              {layout.dividerLine ? (
                <svg
                  width={layout.canvasWidth}
                  height={layout.canvasHeight}
                  viewBox={`0 0 ${layout.canvasWidth} ${layout.canvasHeight}`}
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0"
                >
                  <line
                    x1={layout.dividerLine.x1}
                    y1={layout.dividerLine.y1}
                    x2={layout.dividerLine.x2}
                    y2={layout.dividerLine.y2}
                    stroke="var(--color-white)"
                    strokeOpacity={0.92}
                    strokeWidth={3}
                    strokeDasharray="8 8"
                  />
                </svg>
              ) : null}

              {/* Optional Title Pill */}
              {layout.titleRect && state.titleText.trim().length > 0 ? (
                <div
                  dir={isGraphicRtl ? "rtl" : "ltr"}
                  style={{
                    left: layout.titleRect.x,
                    top: layout.titleRect.y,
                    width: layout.titleRect.width,
                    height: layout.titleRect.height,
                    borderRadius: Math.round(layout.titleRect.height / 2),
                    fontSize: Math.round(layout.titleRect.height * 0.46),
                  }}
                  className="pointer-events-none absolute flex items-center justify-center border-2 border-white/25 bg-navy-deep/80 px-5 font-black text-white shadow-xl"
                >
                  <span className="truncate">{state.titleText.trim()}</span>
                </div>
              ) : null}
            </>
          )}

          {/* Always-on Corner Brand Lockup (DoctorFPL Lion + DOCTOR FPL + doctorfpl.com — No Disable Toggle) */}
          <div
            dir="ltr"
            style={{
              left: bl.x,
              top: bl.y,
              height: bl.height,
              borderRadius: Math.round(bl.height / 2),
              paddingInline: bl.padX,
              gap: bl.gap,
            }}
            className="pointer-events-none absolute flex items-center border border-white/25 bg-navy-deep/80 shadow-lg"
          >
            <LionMarkSvg
              height={bl.iconHeight}
              bodyColor="var(--color-white)"
              crownColor="var(--color-pitch)"
            />
            <div className="flex flex-col justify-center leading-none">
              <span
                style={{ fontSize: bl.brandFontSize }}
                className="font-black tracking-wide text-white"
              >
                {"DOCTOR FPL" /* i18n-exempt: brand wordmark */}
              </span>
              <span
                style={{ fontSize: bl.domainFontSize, marginTop: 2 }}
                className="font-bold tracking-tight text-pitch"
              >
                {"doctorfpl.com" /* i18n-exempt: brand domain */}
              </span>
            </div>
          </div>
        </div>
      </div>
    );
  };

  const activeQuickBar = selectedEntry ? (
    <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-navy/15 bg-navy-deep px-3 py-1.5 text-white shadow-md">
      <div className="flex min-w-0 items-center gap-2">
        <span className="size-2 shrink-0 rounded-full bg-pitch" />
        <span className="truncate text-xs font-extrabold">
          <bdi dir="ltr">
            {resolveStudioPlayerName(selectedEntry.player, uiLocale)}
          </bdi>
        </span>
        {selectedEntry.slot.customPhotoUrl ? (
          <span className="hidden items-center gap-1 rounded-full bg-white/10 px-2 py-0.5 text-micro font-semibold text-pitch sm:inline-flex">
            <Move className="size-3" />
            <span>{uiCopy.formDragHintShort}</span>
          </span>
        ) : null}
      </div>

      <div className="flex items-center gap-1">
        <input
          ref={quickPhotoInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file && selectedSide) {
              onUploadSlotPhoto(selectedSide, file);
            }
            e.target.value = "";
          }}
        />
        <button
          type="button"
          onClick={() => quickPhotoInputRef.current?.click()}
          title={uiCopy.formUploadPhoto}
          className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full bg-pitch px-2.5 text-micro font-extrabold text-navy-deep transition-opacity hover:opacity-90"
        >
          <ImagePlus className="size-3.5" />
          <span>
            {selectedEntry.slot.customPhotoUrl
              ? uiCopy.formChangePhotoShort
              : uiCopy.formUploadPhotoShort}
          </span>
        </button>

        {selectedEntry.slot.customPhotoUrl ? (
          <>
            <button
              type="button"
              onClick={() => onResetSlotPhotoTransform(selectedEntry.side)}
              title={uiCopy.formResetFraming}
              className="flex size-7 cursor-pointer items-center justify-center rounded-full text-white/80 transition-colors hover:bg-white/15 hover:text-white"
            >
              <RotateCcw className="size-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onClearSlotPhoto(selectedEntry.side)}
              title={uiCopy.formRemovePhoto}
              className="flex size-7 cursor-pointer items-center justify-center rounded-full text-gold transition-colors hover:bg-white/15"
            >
              <X className="size-3.5" />
            </button>
          </>
        ) : null}

        <button
          type="button"
          onClick={() => onRequestPickSlot(selectedEntry.side)}
          title={uiCopy.swapPlayer}
          className="flex size-7 cursor-pointer items-center justify-center rounded-full text-white/80 transition-colors hover:bg-white/15 hover:text-white"
        >
          <RefreshCw className="size-3.5" />
        </button>

        {activeSlots.length === 2 ? (
          <button
            type="button"
            onClick={onFlipPlayers}
            title={uiCopy.cmpFlipSides}
            className="flex size-7 cursor-pointer items-center justify-center rounded-full text-white/80 transition-colors hover:bg-white/15 hover:text-white"
          >
            <ArrowLeftRight className="size-3.5" />
          </button>
        ) : null}

        <button
          type="button"
          onClick={() => {
            onClearSlot(selectedEntry.side);
            onSelectSide(null);
          }}
          title={uiCopy.removePlayer}
          className="flex size-7 cursor-pointer items-center justify-center rounded-full text-danger transition-colors hover:bg-danger/20"
        >
          <Trash2 className="size-3.5" />
        </button>

        <button
          type="button"
          onClick={() => onSelectSide(null)}
          aria-label={uiCopy.closeQuickBar}
          className="flex size-7 cursor-pointer items-center justify-center rounded-full text-white/65 transition-colors hover:bg-white/15 hover:text-white"
        >
          <X className="size-3.5" />
        </button>
      </div>
    </div>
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
        onClick={() => setZoomMode("fit")}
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
        onClick={() => {
          setZoomMode("manual");
          setManualZoom(1);
        }}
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

      <div
        ref={wellRef}
        onClick={() => onSelectSide(null)}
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
          onClick={(e) => e.stopPropagation()}
          style={{
            minWidth: Math.max(displayW, 1),
            minHeight: Math.max(displayH, 1),
          }}
          className="flex items-center justify-center"
        >
          {renderCanvasContent(activeScale, "stage")}
        </div>
      </div>

      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
        <span
          dir="ltr"
          className="rounded-lg bg-slate-200/75 px-2.5 py-1 text-micro font-bold tabular-nums text-slate-600"
        >
          {layout.canvasWidth} × {layout.canvasHeight}
        </span>
        {zoomControls}
      </div>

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
              ),
              "cinema"
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
});
