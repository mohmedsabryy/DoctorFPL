import {
  STUDIO_CANVAS_FORMATS,
  type StudioCanvasFormat,
} from "@/lib/studio-types";

export type FormRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type FormPanelMetrics = {
  panelRect: FormRect;
  /** Bottom nameplate bar (`[POS] [NAME] [£6.9m]`). */
  nameplateRect: FormRect;
  nameplateRadius: number;
  posWidth: number;
  endWidth: number;
  /** GW label row directly above nameplate. */
  gwLabelY: number;
  gwFontSize: number;
  /** Circular white opponent badge row directly above GW labels. */
  badgeCenterY: number;
  badgeDiameter: number;
  /** Horizontal axis hairline directly above badges. */
  baselineY: number;
  /** Bar chart zone rising upwards from baselineY. */
  chartLeft: number;
  chartWidth: number;
  maxBarHeight: number;
  barGap: number;
  barRadius: number;
  ptsNumFontSize: number;
  ptsUnitFontSize: number;
  /** Bottom gradient scrim start Y (relative to panel top). */
  scrimTopY: number;
};

export type FormLayoutResult = {
  canvasWidth: number;
  canvasHeight: number;
  isSplit: boolean;
  /** `"vertical"` = left/right halves (square/portrait/landscape); `"horizontal"` = top/bottom halves (story). */
  splitOrientation: "vertical" | "horizontal";
  dividerLine: { x1: number; y1: number; x2: number; y2: number } | null;
  panels: FormPanelMetrics[];
  /** Optional top title pill. */
  titleRect: FormRect | null;
  /** Always-on corner brand lockup (DoctorFPL Lion + Brand + doctorfpl.com). */
  brandLockup: {
    x: number;
    y: number;
    height: number;
    iconHeight: number;
    brandFontSize: number;
    domainFontSize: number;
    padX: number;
    gap: number;
  };
};

function buildPanelMetrics(params: {
  rect: FormRect;
  isSplit: boolean;
  splitOrientation: "vertical" | "horizontal";
  columnCount: number;
  showHomeAway: boolean;
}): FormPanelMetrics {
  const { rect, isSplit, splitOrientation, columnCount, showHomeAway } = params;
  const { x, y, width, height } = rect;
  const cols = Math.max(3, Math.min(7, columnCount));

  // Horizontal margins inside the panel
  const padX = Math.round(
    width * (isSplit && splitOrientation === "vertical" ? 0.044 : 0.065)
  );
  const bottomPad = Math.round(
    Math.min(height * 0.032, width * (isSplit ? 0.055 : 0.04))
  );

  // Bottom nameplate height scales cleanly with panel size
  const nameplateHeight = Math.round(
    Math.max(
      52,
      Math.min(
        86,
        isSplit && splitOrientation === "vertical"
          ? width * 0.125
          : height * 0.072
      )
    )
  );
  const nameplateW = width - padX * 2;
  const nameplateY = y + height - bottomPad - nameplateHeight;
  const nameplateRadius = Math.round(nameplateHeight * 0.22);

  const posWidth = Math.round(
    Math.max(76, Math.min(nameplateW * 0.24, nameplateHeight * 1.65))
  );
  const endWidth = Math.round(
    Math.max(96, Math.min(nameplateW * 0.28, nameplateHeight * 1.98))
  );

  // GW label row above nameplate
  const gwFontSize = Math.round(
    Math.max(
      14,
      Math.min(
        26,
        isSplit && splitOrientation === "vertical"
          ? width * 0.037
          : width * 0.025
      )
    )
  );
  const gwGapToPlate = Math.round(
    nameplateHeight * (showHomeAway ? 0.36 : 0.3)
  );
  const gwLabelY = nameplateY - gwGapToPlate - Math.round(gwFontSize * 0.55);

  // Circular opponent crests row above GW labels
  const chartPadX = Math.round(
    width * (isSplit && splitOrientation === "vertical" ? 0.04 : 0.075)
  );
  const chartLeft = x + chartPadX;
  const chartWidth = width - chartPadX * 2;
  const slotStep = chartWidth / cols;

  const badgeDiameter = Math.round(
    Math.max(
      38,
      Math.min(
        slotStep * 0.72,
        height * 0.088,
        isSplit && splitOrientation === "vertical" ? 68 : 88
      )
    )
  );
  const badgeGapToGw = Math.round(
    Math.max(10, badgeDiameter * (showHomeAway ? 0.44 : 0.26))
  );
  const badgeCenterY =
    gwLabelY - Math.round(gwFontSize * 0.65) - badgeGapToGw - badgeDiameter / 2;

  // Baseline hairline right above badges
  const baselineGap = Math.round(Math.max(12, badgeDiameter * 0.24));
  const baselineY = Math.round(badgeCenterY - badgeDiameter / 2 - baselineGap);

  // Bar chart dimensions rising upwards from baselineY
  const barGap = Math.round(
    Math.max(8, Math.min(18, slotStep * 0.16))
  );
  const maxBarHeight = Math.round(
    Math.max(
      72,
      Math.min(
        height * 0.165,
        isSplit && splitOrientation === "vertical" ? 132 : 168
      )
    )
  );
  const barRadius = Math.round(Math.max(5, Math.min(10, slotStep * 0.09)));

  const ptsNumFontSize = Math.round(
    Math.max(
      24,
      Math.min(
        48,
        slotStep * 0.46,
        isSplit && splitOrientation === "vertical" ? 38 : 48
      )
    )
  );
  const ptsUnitFontSize = Math.round(
    Math.max(11, Math.min(20, ptsNumFontSize * 0.42))
  );

  // Dark gradient scrim covers lower ~56% so points & bars pop on any photo
  const ptsCeilingY =
    baselineY - maxBarHeight - ptsNumFontSize - ptsUnitFontSize - 42;
  const scrimTopY = Math.max(
    y + Math.round(height * 0.34),
    Math.min(y + Math.round(height * 0.56), ptsCeilingY - Math.round(height * 0.14))
  );

  return {
    panelRect: rect,
    nameplateRect: {
      x: x + padX,
      y: nameplateY,
      width: nameplateW,
      height: nameplateHeight,
    },
    nameplateRadius,
    posWidth,
    endWidth,
    gwLabelY,
    gwFontSize,
    badgeCenterY,
    badgeDiameter,
    baselineY,
    chartLeft,
    chartWidth,
    maxBarHeight,
    barGap,
    barRadius,
    ptsNumFontSize,
    ptsUnitFontSize,
    scrimTopY,
  };
}

/**
 * Deterministic layout engine shared 1:1 between the DOM Live Stage and the
 * Native HTML5 `<canvas>` exporter across 1 or 2 players and all 4 formats.
 */
export function computeFormLayout(params: {
  format: StudioCanvasFormat;
  playerCount: 1 | 2;
  columnCount: number;
  showTitle: boolean;
  showHomeAway: boolean;
}): FormLayoutResult {
  const { width: W, height: H } = STUDIO_CANVAS_FORMATS[params.format];
  const isSplit = params.playerCount === 2;
  const splitOrientation: "vertical" | "horizontal" =
    isSplit && params.format === "story" ? "horizontal" : "vertical";

  const panelRects: FormRect[] = !isSplit
    ? [{ x: 0, y: 0, width: W, height: H }]
    : splitOrientation === "horizontal"
      ? [
          { x: 0, y: 0, width: W, height: Math.round(H / 2) },
          {
            x: 0,
            y: Math.round(H / 2),
            width: W,
            height: H - Math.round(H / 2),
          },
        ]
      : [
          { x: 0, y: 0, width: Math.round(W / 2), height: H },
          {
            x: Math.round(W / 2),
            y: 0,
            width: W - Math.round(W / 2),
            height: H,
          },
        ];

  const dividerLine = !isSplit
    ? null
    : splitOrientation === "horizontal"
      ? { x1: 0, y1: Math.round(H / 2), x2: W, y2: Math.round(H / 2) }
      : { x1: Math.round(W / 2), y1: 0, x2: Math.round(W / 2), y2: H };

  const panels = panelRects.map((rect) =>
    buildPanelMetrics({
      rect,
      isSplit,
      splitOrientation,
      columnCount: params.columnCount,
      showHomeAway: params.showHomeAway,
    })
  );

  // Always-on corner brand lockup (top-left corner — crisp frosted pill with Lion + DOCTOR FPL + doctorfpl.com)
  const lockupMargin = Math.round(Math.min(W, H) * 0.022);
  const lockupHeight = Math.round(
    params.format === "story" ? 56 : params.format === "landscape" ? 48 : 50
  );
  const brandLockup = {
    x: lockupMargin,
    y: lockupMargin,
    height: lockupHeight,
    iconHeight: Math.round(lockupHeight * 0.62),
    brandFontSize: Math.round(lockupHeight * 0.31),
    domainFontSize: Math.round(lockupHeight * 0.25),
    padX: Math.round(lockupHeight * 0.34),
    gap: Math.round(lockupHeight * 0.22),
  };

  // Optional title pill (positioned cleanly in top-center below/beside lockup)
  const titleRect: FormRect | null = params.showTitle
    ? {
        x: Math.round(W * 0.14),
        y: lockupMargin + lockupHeight + 14,
        width: Math.round(W * 0.72),
        height: Math.round(params.format === "story" ? 68 : 56),
      }
    : null;

  return {
    canvasWidth: W,
    canvasHeight: H,
    isSplit,
    splitOrientation,
    dividerLine,
    panels,
    titleRect,
    brandLockup,
  };
}
