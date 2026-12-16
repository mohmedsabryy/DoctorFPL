"use client";

import { memo, useEffect, useId, useRef, useState } from "react";
import {
  ArrowLeftRight,
  Maximize2,
  Minimize2,
  Plus,
  RefreshCw,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { LION_CROWN_D, LION_HEX_BODY_D } from "@/components/brand-icons";
import { StudioBackgroundSvg } from "@/components/studio/studio-background-svg";
import { dirFor, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { getPlayerImage } from "@/lib/player-image";
import {
  computeCompareLayout,
  computeCompareStatRows,
  getCompareSetPieceLabels,
  resolveCompareDefaultTitle,
  type CompareRect,
} from "@/lib/studio-compare-layout";
import {
  buildAlignedCompareFixtures,
  resolveCompareAvailability,
  resolveEffectiveCompareStats,
  type AlignedCompareGwColumn,
  type StudioCompareState,
} from "@/lib/studio-compare-types";
import {
  formatCompactFixturePill,
  formatFixtureGwLabel,
  formatStudioPrice,
  resolveStudioPlayerName,
} from "@/lib/studio-layout";
import {
  isLightStudioBackground,
  type StudioEffectiveAvailability,
  type StudioNextFixture,
  type StudioPlayerItem,
  type StudioVisualMode,
} from "@/lib/studio-types";
import { getTeamBadge } from "@/lib/team-badge";
import { getTeamKit, getTeamKitCdnFallback } from "@/lib/team-kit";
import { cn } from "@/lib/utils";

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

function posPillStyle(posId: number): { bg: string; color: string } {
  switch (posId) {
    case 1:
      return { bg: "var(--color-gold)", color: "var(--color-navy-deep)" };
    case 2:
      return { bg: "var(--color-pitch)", color: "var(--color-navy-deep)" };
    case 3:
      return { bg: "var(--color-sky-bright)", color: "var(--color-navy-deep)" };
    case 4:
    default:
      return { bg: "var(--color-studio-pl-rose)", color: "var(--color-white)" };
  }
}

/**
 * Exact viewBox (`16 4 224 248`) matching `DoctorFplLogoMark` so the Lion
 * always sits neatly aligned beside `DOCTOR FPL` without scaling bugs.
 */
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

function WarningTriangleSvg({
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
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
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

const CompareHeroPortrait = memo(function CompareHeroPortrait({
  player,
  mode,
  boxHeight,
  useHiRes,
}: {
  player: StudioPlayerItem;
  mode: StudioVisualMode;
  boxHeight: number;
  useHiRes: boolean;
}) {
  const isGk = player.positionId === 1;
  const [photoFailed, setPhotoFailed] = useState(false);
  const [kitFallback, setKitFallback] = useState(false);

  useEffect(() => {
    setPhotoFailed(false);
    setKitFallback(false);
  }, [player.id, mode, useHiRes]);

  const useKit = mode === "kit" || photoFailed;
  if (useKit) {
    const kitSrc = kitFallback
      ? getTeamKitCdnFallback(player.team.code, isGk)
      : getTeamKit(player.team.code, isGk);
    return kitSrc ? (
      /* eslint-disable-next-line @next/next/no-img-element */
      <img
        src={kitSrc}
        alt=""
        draggable={false}
        decoding="async"
        onError={() => {
          if (!kitFallback) setKitFallback(true);
        }}
        style={{ maxHeight: Math.round(boxHeight * 0.84) }}
        className="pointer-events-none max-w-[82%] select-none object-contain"
      />
    ) : null;
  }

  const photoSrc = getPlayerImage(player.code, useHiRes ? 500 : 110);
  return photoSrc ? (
    /* eslint-disable-next-line @next/next/no-img-element */
    <img
      src={photoSrc}
      alt=""
      draggable={false}
      decoding="async"
      onError={() => setPhotoFailed(true)}
      style={{
        height: Math.round(boxHeight * 1.14),
        marginTop: Math.round(boxHeight * 0.02),
      }}
      className="pointer-events-none max-w-none self-start select-none object-contain"
    />
  ) : null;
});

function StageFixtureCell({
  fixtures,
  cellHeight,
  isDarkCard,
}: {
  fixtures: StudioNextFixture[];
  cellHeight: number;
  isDarkCard: boolean;
}) {
  if (fixtures.length === 0) {
    return (
      <div
        style={{ height: cellHeight, borderRadius: 10 }}
        className={cn(
          "flex w-full items-center justify-center border border-dashed font-black",
          isDarkCard
            ? "border-white/25 bg-white/8 text-white/55"
            : "border-slate-300 bg-slate-200/70 text-slate-500"
        )}
      >
        <span style={{ fontSize: Math.round(cellHeight * 0.36) }}>
          {"—" /* i18n-exempt: blank fixture dash */}
        </span>
      </div>
    );
  }

  const visible = fixtures.slice(0, 2);
  const subGap = visible.length > 1 ? 4 : 0;
  const subH = (cellHeight - subGap * (visible.length - 1)) / visible.length;

  return (
    <div
      style={{ height: cellHeight, gap: subGap }}
      className="flex w-full flex-col"
    >
      {visible.map((fx, idx) => (
        <div
          key={`${fx.gameweekId}-${fx.opponentShortName}-${idx}`}
          dir="ltr"
          style={{
            height: subH,
            borderRadius: visible.length > 1 ? 7 : 10,
            fontSize:
              visible.length > 1
                ? Math.min(16, Math.round(subH * 0.58))
                : Math.min(21, Math.round(subH * 0.42)),
          }}
          className={cn(
            "flex w-full items-center justify-center overflow-hidden px-1 font-black whitespace-nowrap leading-none tracking-tight",
            fdrPillClass(fx.difficulty)
          )}
        >
          {formatCompactFixturePill(fx)}
        </div>
      ))}
    </div>
  );
}

export type StudioCompareStageProps = {
  uiLocale: Locale;
  state: StudioCompareState;
  playerA: StudioPlayerItem | null;
  playerB: StudioPlayerItem | null;
  currentGwId: number | null;
  activeSlot: "a" | "b" | null;
  onSelectSlot: (slot: "a" | "b" | null) => void;
  onRequestPickSlot: (slot: "a" | "b") => void;
  onFlipPlayers: () => void;
  onClearSlot: (slot: "a" | "b") => void;
  compact?: boolean;
};

export const StudioCompareStage = memo(function StudioCompareStage({
  uiLocale,
  state,
  playerA,
  playerB,
  currentGwId,
  activeSlot,
  onSelectSlot,
  onRequestPickSlot,
  onFlipPlayers,
  onClearSlot,
  compact = false,
}: StudioCompareStageProps) {
  const uiDict = getDictionary(uiLocale);
  const uiCopy = uiDict.studio;
  const graphicDict = getDictionary(state.graphicLocale);
  const isRtl = state.graphicLocale === "ar";

  const svgUid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const wellRef = useRef<HTMLDivElement | null>(null);
  const [fitScale, setFitScale] = useState(0.45);
  const [zoomMode, setZoomMode] = useState<"fit" | "manual">("fit");
  const [manualZoom, setManualZoom] = useState(1);
  const [cinemaOpen, setCinemaOpen] = useState(false);

  const statIds = resolveEffectiveCompareStats(state, playerA, playerB);
  const statRows = computeCompareStatRows({
    statIds,
    playerA,
    playerB,
    dictionary: graphicDict,
    currentGwId,
  });

  const rolesA = state.showSetPieces
    ? getCompareSetPieceLabels(playerA, graphicDict)
    : [];
  const rolesB = state.showSetPieces
    ? getCompareSetPieceLabels(playerB, graphicDict)
    : [];
  const hasSetPieces =
    state.showSetPieces && (rolesA.length > 0 || rolesB.length > 0);

  const alignedFixtures = buildAlignedCompareFixtures(
    playerA,
    playerB,
    state.fixturesCount
  );
  const effectiveFixturesCount = (
    alignedFixtures.length > 0 ? state.fixturesCount : 0
  ) as 0 | 3 | 4 | 5;

  const layout = computeCompareLayout({
    format: state.format,
    statCount: statRows.length,
    hasSetPieces,
    fixturesCount: effectiveFixturesCount,
  });

  useEffect(() => {
    const el = wellRef.current;
    if (!el) return;

    const recompute = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || (!compact && rect.height <= 0)) return;
      const pad = compact ? 12 : 24;
      const availW = Math.max(180, rect.width - pad);
      const availH = compact
        ? Math.max(
            300,
            Math.round(
              (typeof window !== "undefined" ? window.innerHeight : 760) * 0.56
            )
          )
        : Math.max(240, rect.height - pad);
      const scaleW = availW / layout.canvasWidth;
      const scaleH = availH / layout.canvasHeight;
      setFitScale(Math.max(0.14, Math.min(scaleW, scaleH, 1)));
    };

    recompute();
    const ro = new ResizeObserver(recompute);
    ro.observe(el);
    return () => ro.disconnect();
  }, [layout.canvasWidth, layout.canvasHeight, compact]);

  const activeScale = zoomMode === "fit" ? fitScale : manualZoom;
  const zoomPercent = Math.round(activeScale * 100);
  const displayW = Math.round(layout.canvasWidth * activeScale);
  const displayH = Math.round(layout.canvasHeight * activeScale);
  const useHiRes = activeScale > 0.62;

  const isSquare = state.format === "square";
  const isStory = state.format === "story";
  const isSplit = state.surfaceStyle === "split_broadcast";
  const isLightGlass = !isSplit && isLightStudioBackground(state.backgroundId);
  const isDarkDataCard = !isSplit && !isLightGlass;
  const headerIsLight = !isSplit && isLightGlass;
  const footerLightBg = isSplit || isLightGlass;
  const hasFlankingFixtures = Boolean(
    layout.fixturesRectStart && layout.fixturesRectEnd && alignedFixtures.length > 0
  );

  const handleZoomStep = (delta: number) => {
    const base = zoomMode === "fit" ? fitScale : manualZoom;
    const next = Math.max(0.2, Math.min(1.3, Math.round((base + delta) * 10) / 10));
    setZoomMode("manual");
    setManualZoom(next);
  };

  const renderHeroSlot = (side: "a" | "b", rect: CompareRect) => {
    const player = side === "a" ? playerA : playerB;
    const isSelected = activeSlot === side;
    const portraitOnLeft = side === "a" ? !isRtl : isRtl;
    const accentVar =
      side === "a" ? "var(--color-pitch)" : "var(--color-sky-bright)";
    const radius = isSquare ? 20 : 24;
    const innerPad = isSquare ? 12 : layout.isWide ? 18 : 16;

    if (!player) {
      return (
        <button
          key={`empty-${side}`}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onRequestPickSlot(side);
          }}
          style={{
            left: rect.x,
            top: rect.y,
            width: rect.width,
            height: rect.height,
            borderRadius: radius,
          }}
          className={cn(
            "absolute flex cursor-pointer flex-col items-center justify-center gap-3 border-2 border-dashed bg-navy-deep/55 text-white transition-colors hover:bg-navy-deep/75",
            side === "a"
              ? "border-pitch/55 hover:border-pitch"
              : "border-sky-bright/55 hover:border-sky-bright",
            isSelected && "ring-4 ring-white/50"
          )}
        >
          <span
            style={{ width: 56, height: 56 }}
            className={cn(
              "flex items-center justify-center rounded-2xl border",
              side === "a"
                ? "border-pitch/50 bg-pitch/15 text-pitch"
                : "border-sky-bright/50 bg-sky-bright/15 text-sky-bright"
            )}
          >
            <Plus className="size-8 stroke-[2.5]" />
          </span>
          <span
            style={{ fontSize: isSquare ? 20 : 24 }}
            className="font-extrabold text-white/95"
          >
            {side === "a"
              ? graphicDict.studio.cmpPickPlayerA
              : graphicDict.studio.cmpPickPlayerB}
          </span>
        </button>
      );
    }

    const availability = resolveCompareAvailability(
      player,
      state.showAvailabilityFlags
    );
    const badgeSrc = getTeamBadge(player.team.code);
    const posStyle = posPillStyle(player.positionId);
    const photoW = Math.round(
      rect.width * (layout.isWide ? 0.28 : isSquare ? 0.37 : isStory ? 0.42 : 0.4)
    );
    const photoH = rect.height - innerPad * 2 - 4;
    const centerClearance = isSquare ? 24 : isStory ? 34 : layout.isWide ? 42 : 30;
    const metaText =
      player.selectedByPercent !== null
        ? `${formatStudioPrice(player.nowCost)}  •  ${player.selectedByPercent.toFixed(1)}%`
        : formatStudioPrice(player.nowCost);

    return (
      <button
        key={`hero-${side}-${player.id}`}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onSelectSlot(isSelected ? null : side);
        }}
        style={{
          left: rect.x,
          top: rect.y,
          width: rect.width,
          height: rect.height,
          borderRadius: radius,
          borderColor: accentVar,
        }}
        className={cn(
          "absolute cursor-pointer overflow-hidden border-2 bg-navy-deep/65 text-white transition-transform",
          isSelected && "ring-4 ring-white/80"
        )}
      >
        <span
          aria-hidden="true"
          style={{ height: 5, backgroundColor: accentVar }}
          className="absolute inset-x-0 top-0"
        />

        {/* Physical LTR flex container so portrait ALWAYS sits on the outer edge in BOTH AR & EN */}
        <div
          dir="ltr"
          style={{
            padding: innerPad,
            paddingTop: innerPad + 4,
            flexDirection: portraitOnLeft ? "row" : "row-reverse",
            gap: isSquare ? 12 : layout.isWide ? 24 : 16,
          }}
          className="flex size-full items-stretch"
        >
          <div
            style={{
              width: photoW,
              height: photoH,
              borderRadius: isSquare ? 14 : 18,
            }}
            className="relative flex shrink-0 items-center justify-center overflow-hidden bg-white/8"
          >
            <CompareHeroPortrait
              player={player}
              mode={state.visualMode}
              boxHeight={photoH}
              useHiRes={useHiRes}
            />
            {availability !== "none" ? (
              <span
                style={{
                  top: 8,
                  left: portraitOnLeft ? 8 : undefined,
                  right: portraitOnLeft ? undefined : 8,
                }}
                className="absolute"
              >
                <WarningTriangleSvg
                  severity={availability}
                  size={isSquare ? 28 : 34}
                />
              </span>
            ) : null}
          </div>

          <div
            style={{
              paddingRight: portraitOnLeft ? centerClearance : 0,
              paddingLeft: portraitOnLeft ? 0 : centerClearance,
              alignItems: portraitOnLeft ? "flex-start" : "flex-end",
              textAlign: portraitOnLeft ? "left" : "right",
            }}
            className="flex min-w-0 flex-1 flex-col justify-between py-2"
          >
            <div
              dir="ltr"
              style={{
                flexDirection: portraitOnLeft ? "row" : "row-reverse",
              }}
              className="flex items-center gap-2"
            >
              {badgeSrc ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={badgeSrc}
                  alt=""
                  width={isSquare ? 22 : isStory ? 30 : 26}
                  height={isSquare ? 22 : isStory ? 30 : 26}
                  className="shrink-0 object-contain"
                />
              ) : null}
              <span
                style={{ fontSize: isSquare ? 17 : isStory ? 23 : 20 }}
                className="font-extrabold text-white/92"
              >
                {player.team.shortName.toUpperCase()}
              </span>
              <span
                style={{
                  backgroundColor: posStyle.bg,
                  color: posStyle.color,
                  fontSize: isSquare ? 12 : isStory ? 16 : 14,
                  borderRadius: 7,
                  paddingInline: 7,
                  paddingBlock: 2,
                }}
                className="font-black"
              >
                {player.positionShort.toUpperCase()}
              </span>
            </div>

            <p
              dir="ltr"
              style={{ fontSize: isSquare ? 26 : isStory ? 38 : layout.isWide ? 36 : 32 }}
              className="max-w-full truncate font-black leading-none text-white"
            >
              {resolveStudioPlayerName(player, state.graphicLocale)}
            </p>

            <span
              dir={dirFor(state.graphicLocale)}
              style={{
                backgroundColor: accentVar,
                fontSize: isSquare ? 17 : isStory ? 23 : 20,
                borderRadius: 9,
                paddingInline: 14,
                paddingBlock: isSquare ? 4 : 6,
              }}
              className="font-black leading-none text-navy-deep"
            >
              {player.totalPoints} {graphicDict.players.card.ptsLabel}
            </span>

            <span
              dir="ltr"
              style={{ fontSize: isSquare ? 16 : isStory ? 22 : 19 }}
              className="max-w-full truncate font-bold text-white/85 tabular-nums"
            >
              {metaText}
            </span>
          </div>
        </div>
      </button>
    );
  };

  const renderVerticalFixturesColumn = (
    side: "a" | "b",
    rect: CompareRect,
    player: StudioPlayerItem | null,
    columns: AlignedCompareGwColumn[]
  ) => {
    const cardRadius = isSquare ? 20 : 24;
    const padX = layout.isWide ? 18 : 14;
    const padY = isSquare ? 14 : layout.isWide ? 16 : 18;
    const headerH = isSquare ? 52 : layout.isWide ? 54 : 60;
    const accentColor =
      side === "a"
        ? isDarkDataCard
          ? "var(--color-pitch)"
          : "var(--color-pitch-strong)"
        : isDarkDataCard
          ? "var(--color-sky-bright)"
          : "var(--color-action)";
    const badgeSrc = player ? getTeamBadge(player.team.code) : null;

    const availH = rect.height - padY * 2 - headerH - 8;
    const rowGap = isSquare ? 8 : layout.isWide ? 10 : 12;
    const count = Math.max(1, columns.length);
    const rawRowH = Math.floor((availH - rowGap * (count - 1)) / count);
    const maxRowH = layout.isWide ? 96 : isSquare ? 114 : 136;
    const rowH = Math.min(maxRowH, Math.max(58, rawRowH));

    return (
      <div
        key={`fx-col-${side}`}
        style={{
          left: rect.x,
          top: rect.y,
          width: rect.width,
          height: rect.height,
          borderRadius: cardRadius,
          paddingInline: padX,
          paddingBlock: padY,
        }}
        className={cn(
          "absolute flex flex-col border-2",
          isDarkDataCard
            ? "border-white/16 bg-navy-deep/80 text-white"
            : isSplit
              ? "border-slate-200 bg-white text-navy-deep shadow-sm"
              : "border-slate-200 bg-white/92 text-navy-deep shadow-sm"
        )}
      >
        {/* Column Header */}
        <div
          style={{ height: headerH }}
          className={cn(
            "flex shrink-0 flex-col items-center justify-center gap-1 border-b pb-1.5",
            isDarkDataCard ? "border-white/12" : "border-slate-200"
          )}
        >
          <div
            dir="ltr"
            className="flex max-w-full items-center justify-center gap-1.5"
          >
            <span
              style={{ width: 10, height: 10, backgroundColor: accentColor }}
              className="shrink-0 rounded-full"
            />
            {badgeSrc ? (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={badgeSrc}
                alt=""
                width={isSquare ? 20 : 22}
                height={isSquare ? 20 : 22}
                className="shrink-0 object-contain"
              />
            ) : null}
            <span
              style={{ fontSize: layout.isWide ? 19 : 16 }}
              className="truncate font-extrabold"
            >
              {player
                ? resolveStudioPlayerName(player, state.graphicLocale)
                : "—"}
            </span>
          </div>

          <span
            style={{ fontSize: isSquare ? 12 : 13 }}
            className={cn(
              "truncate font-bold",
              isDarkDataCard ? "text-white/62" : "text-slate-500"
            )}
          >
            {graphicDict.players.compare.fixturesTitle}
          </span>
        </div>

        {/* Vertical GW Rows */}
        <div
          style={{ gap: rowGap, marginTop: 8 }}
          className="flex flex-1 flex-col justify-center"
        >
          {columns.map((col) => {
            const rowFixtures = side === "a" ? col.fixturesA : col.fixturesB;
            const gwText = formatFixtureGwLabel(
              col.gameweekId,
              state.graphicLocale,
              graphicDict
            );
            const labelH = Math.round(rowH * 0.3);
            const pillH = Math.max(36, rowH - labelH - 14);

            return (
              <div
                key={`${side}-gw-${col.gameweekId}`}
                style={{
                  height: rowH,
                  borderRadius: 14,
                  padding: 8,
                }}
                className={cn(
                  "flex border",
                  layout.isWide
                    ? "flex-row items-center justify-between gap-2.5"
                    : "flex-col items-center justify-between",
                  isDarkDataCard
                    ? "border-white/12 bg-white/6"
                    : "border-slate-200 bg-canvas"
                )}
              >
                <span
                  style={{
                    fontSize: layout.isWide ? 17 : isSquare ? 13 : 15,
                  }}
                  className={cn(
                    "shrink-0 font-extrabold whitespace-nowrap tabular-nums",
                    isDarkDataCard ? "text-white/78" : "text-slate-500"
                  )}
                >
                  {gwText}
                </span>

                <div
                  className={cn(layout.isWide ? "w-[62%]" : "w-full")}
                >
                  <StageFixtureCell
                    fixtures={rowFixtures}
                    cellHeight={layout.isWide ? rowH - 16 : pillH}
                    isDarkCard={isDarkDataCard}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const renderCanvasContent = (scale: number, instanceKey: string) => {
    const vsRingId = `cmp-vs-ring-${svgUid}-${instanceKey}`;
    const resolvedTitle =
      state.titleText.trim() ||
      resolveCompareDefaultTitle(
        state.graphicLocale,
        graphicDict,
        currentGwId
      );

    const sideRectA = isRtl ? layout.heroSideEnd : layout.heroSideStart;
    const sideRectB = isRtl ? layout.heroSideStart : layout.heroSideEnd;

    const cardRadius = isSquare ? 20 : 24;
    const isCompactStats = hasFlankingFixtures && !layout.isWide;
    const statsPadX = isCompactStats ? 20 : isSquare ? 24 : 30;
    const valFontSize = isCompactStats
      ? Math.min(23, Math.max(18, Math.round(layout.statsRowHeight * 0.3)))
      : Math.min(28, Math.max(19, Math.round(layout.statsRowHeight * 0.37)));
    const labelFontSize = isCompactStats
      ? Math.min(17, Math.max(14, Math.round(layout.statsRowHeight * 0.23)))
      : Math.min(21, Math.max(15, Math.round(layout.statsRowHeight * 0.28)));
    const barH = Math.min(
      11,
      Math.max(8, Math.round(layout.statsRowHeight * 0.13))
    );

    const winColorA = isDarkDataCard
      ? "var(--color-pitch)"
      : "var(--color-pitch-strong)";
    const winColorB = isDarkDataCard
      ? "var(--color-sky-bright)"
      : "var(--color-action)";

    const renderArenaBg = () => (
      <>
        {state.backgroundId === "custom" && state.customBgUrl ? (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src={state.customBgUrl}
            alt=""
            className="pointer-events-none absolute inset-0 size-full object-cover"
          />
        ) : (
          <StudioBackgroundSvg
            backgroundId={
              state.backgroundId === "custom"
                ? "doctor_navy"
                : state.backgroundId
            }
            className="pointer-events-none absolute inset-0 size-full"
          />
        )}
        {isSplit && isLightStudioBackground(state.backgroundId) ? (
          <div className="pointer-events-none absolute inset-0 bg-navy-deep/88" />
        ) : null}
        <div
          aria-hidden="true"
          style={{
            background: `radial-gradient(circle at ${isRtl ? "84%" : "16%"} 52%, color-mix(in srgb, var(--color-pitch) 22%, transparent), transparent 58%)`,
          }}
          className="pointer-events-none absolute inset-0"
        />
        <div
          aria-hidden="true"
          style={{
            background: `radial-gradient(circle at ${isRtl ? "16%" : "84%"} 52%, color-mix(in srgb, var(--color-sky-bright) 22%, transparent), transparent 58%)`,
          }}
          className="pointer-events-none absolute inset-0"
        />
      </>
    );

    return (
      <div
        dir="ltr"
        style={{
          width: Math.round(layout.canvasWidth * scale),
          height: Math.round(layout.canvasHeight * scale),
        }}
        className="relative shrink-0 overflow-hidden rounded-xl shadow-lg"
      >
        <div
          dir={dirFor(state.graphicLocale)}
          onClick={() => onSelectSlot(null)}
          style={{
            left: 0,
            top: 0,
            width: layout.canvasWidth,
            height: layout.canvasHeight,
            transform: `scale(${scale})`,
            transformOrigin: "0 0",
          }}
          className={cn(
            "absolute overflow-hidden font-sans select-none",
            isSplit ? "bg-canvas" : "bg-navy-deep"
          )}
        >
          {/* 1. Backdrop Layer */}
          {isSplit ? (
            <div
              style={{
                left: 0,
                top: 0,
                width: layout.canvasWidth,
                height: layout.heroBackdropBottom,
              }}
              className="absolute overflow-hidden"
            >
              {renderArenaBg()}
              <div
                style={{
                  height: 4,
                  background: isRtl
                    ? "linear-gradient(90deg, var(--color-sky-bright), var(--color-fpl-violet), var(--color-pitch))"
                    : "linear-gradient(90deg, var(--color-pitch), var(--color-fpl-violet), var(--color-sky-bright))",
                }}
                className="absolute inset-x-0 bottom-0"
              />
            </div>
          ) : state.backgroundId === "custom" && state.customBgUrl ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={state.customBgUrl}
              alt=""
              className="pointer-events-none absolute inset-0 size-full object-cover"
            />
          ) : (
            <StudioBackgroundSvg
              backgroundId={
                state.backgroundId === "custom"
                  ? "doctor_navy"
                  : state.backgroundId
              }
              className="pointer-events-none absolute inset-0 size-full"
            />
          )}

          {/* 2. Top Brand Header */}
          <div
            style={{
              left: layout.headerRect.x,
              top: layout.headerRect.y,
              width: layout.headerRect.width,
              height: layout.headerRect.height,
            }}
            className="absolute flex items-center justify-between gap-4"
          >
            <div dir="ltr" className="flex shrink-0 items-center gap-2.5">
              <LionMarkSvg
                height={isSquare ? 32 : 36}
                bodyColor={
                  headerIsLight
                    ? "var(--color-navy-deep)"
                    : "var(--color-white)"
                }
                crownColor="var(--color-pitch)"
              />
              <span
                style={{ fontSize: isSquare ? 21 : 24 }}
                className={cn(
                  "font-black tracking-tight",
                  headerIsLight ? "text-navy-deep" : "text-white"
                )}
              >
                {"DOCTOR " /* i18n-exempt: brand mark */}
                <span
                  className={
                    headerIsLight ? "text-pitch-strong" : "text-pitch"
                  }
                >
                  {"FPL" /* i18n-exempt: brand mark */}
                </span>
              </span>
            </div>

            {state.showTitle ? (
              <div
                style={{
                  fontSize: isSquare ? 17 : 20,
                  height: isSquare ? 34 : 38,
                  paddingInline: 16,
                }}
                className={cn(
                  "flex min-w-0 max-w-[46%] items-center justify-center rounded-full border font-extrabold",
                  headerIsLight
                    ? "border-navy-deep/15 bg-navy-deep/8 text-navy-deep"
                    : "border-white/20 bg-white/12 text-white"
                )}
              >
                <span className="truncate">{resolvedTitle}</span>
              </div>
            ) : (
              <span />
            )}

            <div
              dir="ltr"
              style={{
                fontSize: isSquare ? 15 : 17,
                height: isSquare ? 32 : 36,
                paddingInline: 14,
              }}
              className={cn(
                "flex shrink-0 items-center justify-center rounded-full border font-extrabold",
                headerIsLight
                  ? "border-navy-deep/15 bg-navy-deep/10 text-navy-deep"
                  : "border-white/20 bg-white/12 text-white"
              )}
            >
              {"doctorfpl.com" /* i18n-exempt: brand domain */}
            </div>
          </div>

          {/* 3. Hero VS Player Slots */}
          {renderHeroSlot("a", sideRectA)}
          {renderHeroSlot("b", sideRectB)}

          {/* Center Hexagonal VS Emblem */}
          <button
            type="button"
            title={uiCopy.cmpFlipSides}
            onClick={(e) => {
              e.stopPropagation();
              if (playerA || playerB) onFlipPlayers();
            }}
            style={{
              left: layout.vsCenter.x - layout.vsCenter.radius,
              top: layout.vsCenter.y - layout.vsCenter.radius,
              width: layout.vsCenter.radius * 2,
              height: layout.vsCenter.radius * 2,
            }}
            className="absolute flex cursor-pointer items-center justify-center transition-transform hover:scale-105"
          >
            <svg
              viewBox="0 0 100 100"
              className="size-full overflow-visible"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id={vsRingId} x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop
                    offset="0%"
                    stopColor={
                      isRtl
                        ? "var(--color-sky-bright)"
                        : "var(--color-pitch)"
                    }
                  />
                  <stop
                    offset="100%"
                    stopColor={
                      isRtl
                        ? "var(--color-pitch)"
                        : "var(--color-sky-bright)"
                    }
                  />
                </linearGradient>
              </defs>
              <polygon
                points="50,4 92,27 92,73 50,96 8,73 8,27"
                fill="var(--color-navy-deep)"
                stroke={`url(#${vsRingId})`}
                strokeWidth="5"
              />
            </svg>
            <span
              dir="ltr"
              style={{ fontSize: Math.round(layout.vsCenter.radius * 0.72) }}
              className="absolute font-black text-white"
            >
              {"VS" /* i18n-exempt: standard sports duel emblem */}
            </span>
          </button>

          {/* 4. Optional Set-Pieces Ribbon */}
          {layout.setPiecesRect ? (
            <div
              style={{
                left: layout.setPiecesRect.x,
                top: layout.setPiecesRect.y,
                width: layout.setPiecesRect.width,
                height: layout.setPiecesRect.height,
                borderRadius: 14,
                paddingInline: 16,
              }}
              className="absolute grid grid-cols-[1fr_auto_1fr] items-center gap-3 border border-white/15 bg-navy-deep/75 text-white"
            >
              <div className="flex items-center justify-start gap-2 overflow-hidden">
                {rolesA.length > 0 ? (
                  rolesA.map((role) => (
                    <span
                      key={`a-${role}`}
                      style={{
                        fontSize: isSquare ? 13 : 15,
                        borderRadius: 8,
                        paddingInline: 10,
                        paddingBlock: 4,
                      }}
                      className="shrink-0 border border-gold/50 bg-gold/18 font-extrabold text-gold"
                    >
                      {role}
                    </span>
                  ))
                ) : (
                  <span
                    style={{ fontSize: isSquare ? 14 : 16 }}
                    className="font-bold text-white/48"
                  >
                    {graphicDict.players.compare.noSetPieces}
                  </span>
                )}
              </div>

              <span
                style={{
                  fontSize: isSquare ? 14 : 16,
                  borderRadius: 9,
                  paddingInline: 12,
                  paddingBlock: 4,
                }}
                className="bg-white/10 font-extrabold whitespace-nowrap text-white/85"
              >
                {graphicDict.players.compare.setPiecesLabel}
              </span>

              <div className="flex items-center justify-end gap-2 overflow-hidden">
                {rolesB.length > 0 ? (
                  rolesB.map((role) => (
                    <span
                      key={`b-${role}`}
                      style={{
                        fontSize: isSquare ? 13 : 15,
                        borderRadius: 8,
                        paddingInline: 10,
                        paddingBlock: 4,
                      }}
                      className="shrink-0 border border-gold/50 bg-gold/18 font-extrabold text-gold"
                    >
                      {role}
                    </span>
                  ))
                ) : (
                  <span
                    style={{ fontSize: isSquare ? 14 : 16 }}
                    className="font-bold text-white/48"
                  >
                    {graphicDict.players.compare.noSetPieces}
                  </span>
                )}
              </div>
            </div>
          ) : null}

          {/* 5. Flanking Vertical Upcoming Fixtures Columns (Player A under A, Player B under B!) */}
          {hasFlankingFixtures &&
          layout.fixturesRectStart &&
          layout.fixturesRectEnd ? (
            <>
              {renderVerticalFixturesColumn(
                "a",
                isRtl ? layout.fixturesRectEnd : layout.fixturesRectStart,
                playerA,
                alignedFixtures
              )}
              {renderVerticalFixturesColumn(
                "b",
                isRtl ? layout.fixturesRectStart : layout.fixturesRectEnd,
                playerB,
                alignedFixtures
              )}
            </>
          ) : null}

          {/* 6. Center Statistics Scoreboard Card */}
          <div
            style={{
              left: layout.statsRect.x,
              top: layout.statsRect.y,
              width: layout.statsRect.width,
              height: layout.statsRect.height,
              borderRadius: cardRadius,
              paddingInline: statsPadX,
              paddingBlock: layout.statsPaddingY,
            }}
            className={cn(
              "absolute flex flex-col border-2",
              isDarkDataCard
                ? "border-white/16 bg-navy-deep/80 text-white"
                : isSplit
                  ? "border-slate-200 bg-white text-navy-deep shadow-sm"
                  : "border-slate-200 bg-white/92 text-navy-deep shadow-sm"
            )}
          >
            {/* Legend Header */}
            <div
              style={{ height: layout.statsHeaderHeight }}
              className={cn(
                "grid shrink-0 grid-cols-[1fr_auto_1fr] items-center border-b pb-1",
                isDarkDataCard ? "border-white/12" : "border-slate-200"
              )}
            >
              <div className="flex min-w-0 items-center justify-start gap-2">
                <span
                  style={{ width: 11, height: 11, backgroundColor: winColorA }}
                  className="shrink-0 rounded-full"
                />
                <span
                  style={{ fontSize: isCompactStats ? 16 : isSquare ? 15 : 18 }}
                  className="truncate font-extrabold"
                >
                  <bdi dir="ltr">
                    {playerA
                      ? resolveStudioPlayerName(playerA, state.graphicLocale)
                      : graphicDict.players.compare.slotATitle}
                  </bdi>
                </span>
              </div>

              <span
                style={{ fontSize: isCompactStats ? 15 : 17 }}
                className={cn(
                  "px-2 text-center font-extrabold",
                  isDarkDataCard ? "text-white/65" : "text-slate-500"
                )}
              >
                {graphicDict.players.compare.statsTitle}
              </span>

              <div className="flex min-w-0 items-center justify-end gap-2">
                <span
                  style={{ fontSize: isCompactStats ? 16 : isSquare ? 15 : 18 }}
                  className="truncate font-extrabold"
                >
                  <bdi dir="ltr">
                    {playerB
                      ? resolveStudioPlayerName(playerB, state.graphicLocale)
                      : graphicDict.players.compare.slotBTitle}
                  </bdi>
                </span>
                <span
                  style={{ width: 11, height: 11, backgroundColor: winColorB }}
                  className="shrink-0 rounded-full"
                />
              </div>
            </div>

            {/* Stat Rows — `<bdi dir="ltr">` preserves outer RTL/LTR anchoring without colliding into center! */}
            <div className="flex flex-1 flex-col justify-center">
              {statRows.map((row, idx) => (
                <div
                  key={row.id}
                  style={{ height: layout.statsRowHeight }}
                  className={cn(
                    "flex flex-col justify-center gap-2",
                    idx < statRows.length - 1 &&
                      (isDarkDataCard
                        ? "border-b border-white/8"
                        : "border-b border-slate-100")
                  )}
                >
                  <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-baseline gap-2.5">
                    <span
                      style={{
                        fontSize: valFontSize,
                        color: row.aWins ? winColorA : undefined,
                      }}
                      className={cn(
                        "text-start whitespace-nowrap tabular-nums leading-none",
                        row.aWins
                          ? "font-black"
                          : isDarkDataCard
                            ? "font-bold text-white/76"
                            : "font-bold text-slate-700"
                      )}
                    >
                      <bdi dir="ltr">{row.displayA}</bdi>
                    </span>

                    <span
                      style={{ fontSize: labelFontSize }}
                      className={cn(
                        "text-center font-bold leading-none whitespace-nowrap",
                        isDarkDataCard ? "text-white/78" : "text-slate-500"
                      )}
                    >
                      {row.label}
                    </span>

                    <span
                      style={{
                        fontSize: valFontSize,
                        color: row.bWins ? winColorB : undefined,
                      }}
                      className={cn(
                        "text-end whitespace-nowrap tabular-nums leading-none",
                        row.bWins
                          ? "font-black"
                          : isDarkDataCard
                            ? "font-bold text-white/76"
                            : "font-bold text-slate-700"
                      )}
                    >
                      <bdi dir="ltr">{row.displayB}</bdi>
                    </span>
                  </div>

                  {/* Tug-of-War Progress Bar */}
                  <div
                    style={{ height: barH }}
                    className={cn(
                      "flex w-full overflow-hidden rounded-full",
                      isDarkDataCard ? "bg-white/8" : "bg-slate-100"
                    )}
                  >
                    <div
                      style={{
                        width: `${row.pctA}%`,
                        backgroundColor: row.aWins
                          ? winColorA
                          : isDarkDataCard
                            ? "color-mix(in srgb, var(--color-white) 22%, transparent)"
                            : "var(--color-slate-300)",
                      }}
                      className="h-full"
                    />
                    <div
                      style={{ width: 4 }}
                      className={cn(
                        "shrink-0",
                        isDarkDataCard ? "bg-navy-deep" : "bg-white"
                      )}
                    />
                    <div
                      style={{
                        width: `${row.pctB}%`,
                        backgroundColor: row.bWins
                          ? winColorB
                          : isDarkDataCard
                            ? "color-mix(in srgb, var(--color-white) 22%, transparent)"
                            : "var(--color-slate-300)",
                      }}
                      className="h-full"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* 7. Clean Brand Footer */}
          <div
            dir="ltr"
            style={{
              left: layout.footerRect.x,
              top: layout.footerRect.y,
              width: layout.footerRect.width,
              height: layout.footerRect.height,
            }}
            className="absolute flex items-center justify-center gap-2"
          >
            <LionMarkSvg
              height={isSquare ? 22 : 25}
              bodyColor={
                footerLightBg
                  ? "var(--color-navy-deep)"
                  : "var(--color-white)"
              }
              crownColor={
                footerLightBg
                  ? "var(--color-pitch-strong)"
                  : "var(--color-pitch)"
              }
            />
            <span
              style={{ fontSize: isSquare ? 15 : 17 }}
              className={cn(
                "font-extrabold tracking-tight",
                footerLightBg ? "text-navy-deep" : "text-white"
              )}
            >
              {"DOCTOR FPL" /* i18n-exempt: brand mark */}
            </span>
            <span
              style={{ fontSize: isSquare ? 15 : 17 }}
              className={footerLightBg ? "text-slate-400" : "text-white/50"}
            >
              {"•" /* i18n-exempt: visual separator */}
            </span>
            <span
              style={{ fontSize: isSquare ? 15 : 17 }}
              className={cn(
                "font-extrabold",
                footerLightBg ? "text-pitch-strong" : "text-pitch"
              )}
            >
              {"doctorfpl.com" /* i18n-exempt: brand domain */}
            </span>
          </div>
        </div>
      </div>
    );
  };

  const selectedPlayer =
    activeSlot === "a" ? playerA : activeSlot === "b" ? playerB : null;
  const activeQuickBar =
    activeSlot && selectedPlayer ? (
      <div className="mb-2 flex justify-center">
        <div className="studio-floating-card-bar inline-flex max-w-full items-center gap-1 rounded-full px-2 py-1 text-white shadow-md">
          <span
            dir="ltr"
            className="max-w-28 truncate px-1.5 text-micro font-extrabold text-white"
          >
            {resolveStudioPlayerName(selectedPlayer, uiLocale)}
          </span>
          <span className="h-3.5 w-px shrink-0 bg-white/15" aria-hidden="true" />
          <button
            type="button"
            onClick={() => onRequestPickSlot(activeSlot)}
            className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-2 text-micro font-bold text-white/90 transition-colors hover:bg-white/15 hover:text-white"
          >
            <RefreshCw className="size-3" />
            <span>{uiCopy.swapPlayer}</span>
          </button>
          <button
            type="button"
            onClick={onFlipPlayers}
            className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-2 text-micro font-bold text-white/90 transition-colors hover:bg-white/15 hover:text-white"
          >
            <ArrowLeftRight className="size-3" />
            <span>{uiCopy.cmpFlipShort}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onClearSlot(activeSlot);
              onSelectSlot(null);
            }}
            aria-label={uiCopy.removePlayer}
            className="flex size-7 cursor-pointer items-center justify-center rounded-full text-danger transition-colors hover:bg-danger/20"
          >
            <Trash2 className="size-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onSelectSlot(null)}
            aria-label={uiCopy.closeQuickBar}
            className="flex size-7 cursor-pointer items-center justify-center rounded-full text-white/70 transition-colors hover:bg-white/15 hover:text-white"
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
