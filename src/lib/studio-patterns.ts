/**
 * Pure geometric generators for authentic Premier League diagonal lightning-
 * sawtooth ribbons and curved sweeping sawtooth arcs in normalized 1000x1000
 * coordinates.
 *
 * Shared 1:1 between `StudioBackgroundSvg` (60fps GPU preview) and
 * `studio-exporter.ts` (Native HTML5 `<canvas>` PNG export).
 */

export type Point2D = readonly [number, number];

/**
 * Generates a closed polygon for ONE authentic Premier League diagonal
 * lightning-sawtooth ribbon running steeply from top-left to bottom-right
 * with crisp horizontal inward notches along its serrated edges.
 */
export function buildDiagonalSawtoothPolygon(params: {
  /** Top-left X anchor at `y = -80`. */
  startX: number;
  /** Horizontal ribbon width. */
  width: number;
  /** Horizontal notch cut depth (`65..95`). */
  notch?: number;
  /** Vertical step height between lightning teeth (`290..360`). */
  stepY?: number;
  /** Diagonal slant (`dx / dy`, ~`0.58` matches official PL ~60-degree angle). */
  slope?: number;
}): Point2D[] {
  const { startX, width, notch = 78, stepY = 330, slope = 0.6 } = params;

  const leftEdge: Point2D[] = [];
  let y = -100;
  let x = startX;
  leftEdge.push([x, y]);

  for (let i = 0; i < 4; i++) {
    const nextY = y + stepY;
    const diagX = x + stepY * slope;
    leftEdge.push([Math.round(diagX), Math.round(nextY)]);
    if (nextY < 1050) {
      const notchedX = diagX - notch;
      leftEdge.push([Math.round(notchedX), Math.round(nextY)]);
      x = notchedX;
    } else {
      x = diagX;
    }
    y = nextY;
  }

  // Parallel trailing edge shifted by `+width` (walks back up cleanly)
  const rightEdge: Point2D[] = [];
  for (let i = leftEdge.length - 1; i >= 0; i--) {
    const [lx, ly] = leftEdge[i];
    rightEdge.push([Math.round(lx + width), ly]);
  }

  return [...leftEdge, ...rightEdge];
}

/**
 * Converts a Point2D list into an SVG `points="..."` attribute string.
 */
export function polygonToSvgPoints(pts: readonly Point2D[]): string {
  return pts.map(([x, y]) => `${x},${y}`).join(" ");
}

/**
 * Generates a curved sweeping Premier League sawtooth ribbon (as in the
 * lime-to-cyan curved arc pattern) using quadratic Bezier segments with
 * sharp horizontal teeth along the sweeping curve.
 */
export type CurvedRibbonSegment =
  | { kind: "M"; x: number; y: number }
  | { kind: "Q"; cx: number; cy: number; x: number; y: number }
  | { kind: "L"; x: number; y: number }
  | { kind: "Z" };

export function buildCurvedSawtoothSegments(params: {
  /** Base horizontal offset (`-120` .. `860`). */
  offsetX: number;
  /** Width of the curved ribbon (`150` .. `240`). */
  width: number;
  /** Horizontal notch inset (`58` .. `80`). */
  notch?: number;
}): CurvedRibbonSegment[] {
  const { offsetX, width, notch = 68 } = params;

  // Sweeping curve curving gently rightward as `y` descends
  const curveX = (y: number) =>
    offsetX + (y + 80) * 0.28 + Math.pow(Math.max(0, y + 80) / 1080, 1.85) * 340;

  const stops = [-80, 260, 610, 960, 1120];
  const segs: CurvedRibbonSegment[] = [];

  // Left serrated curved edge going top -> bottom
  let shift = 0;
  segs.push({ kind: "M", x: Math.round(curveX(stops[0])), y: stops[0] });

  for (let i = 0; i < stops.length - 1; i++) {
    const y0 = stops[i];
    const y1 = stops[i + 1];
    const ym = (y0 + y1) / 2;
    const cx = curveX(ym) - shift;
    const x1 = curveX(y1) - shift;
    segs.push({
      kind: "Q",
      cx: Math.round(cx),
      cy: Math.round(ym),
      x: Math.round(x1),
      y: y1,
    });
    if (i < stops.length - 2) {
      shift += notch;
      segs.push({
        kind: "L",
        x: Math.round(curveX(y1) - shift),
        y: y1,
      });
    }
  }

  // Bottom bridge to smooth trailing curved edge
  const lastY = stops[stops.length - 1];
  segs.push({
    kind: "L",
    x: Math.round(curveX(lastY) - shift + width),
    y: lastY,
  });

  // Smooth trailing curve back up bottom -> top
  const midBackY = 520;
  segs.push({
    kind: "Q",
    cx: Math.round(curveX(midBackY) - shift * 0.45 + width),
    cy: midBackY,
    x: Math.round(curveX(stops[0]) + width),
    y: stops[0],
  });

  segs.push({ kind: "Z" });
  return segs;
}

export function segmentsToSvgPath(segs: readonly CurvedRibbonSegment[]): string {
  return segs
    .map((s) => {
      // i18n-exempt: SVG path command
      if (s.kind === "M") return `M ${s.x} ${s.y}`;
      // i18n-exempt: SVG path command
      if (s.kind === "L") return `L ${s.x} ${s.y}`;
      // i18n-exempt: SVG path command
      if (s.kind === "Q") return `Q ${s.cx} ${s.cy} ${s.x} ${s.y}`;
      return "Z";
    })
    .join(" ");
}

/** Precomputed classic full-canvas 4-ribbon diagonal PL sawtooth set. */
export const PL_FULL_SAWTOOTH_RIBBONS: readonly Point2D[][] = [
  buildDiagonalSawtoothPolygon({ startX: -240, width: 220, notch: 82, stepY: 340, slope: 0.58 }),
  buildDiagonalSawtoothPolygon({ startX: 65, width: 215, notch: 82, stepY: 340, slope: 0.58 }),
  buildDiagonalSawtoothPolygon({ startX: 375, width: 220, notch: 82, stepY: 340, slope: 0.58 }),
  buildDiagonalSawtoothPolygon({ startX: 680, width: 230, notch: 82, stepY: 340, slope: 0.58 }),
];

/** Precomputed framed left/right side sawtooth ribbons (matches dark PL splash Image 4). */
export const PL_FRAMED_SIDE_RIBBONS = {
  leftOuter: buildDiagonalSawtoothPolygon({ startX: -140, width: 155, notch: 74, stepY: 330, slope: 0.58 }),
  leftInner: buildDiagonalSawtoothPolygon({ startX: -270, width: 145, notch: 74, stepY: 330, slope: 0.58 }),
  rightInner: buildDiagonalSawtoothPolygon({ startX: 645, width: 155, notch: 74, stepY: 330, slope: 0.58 }),
  rightOuter: buildDiagonalSawtoothPolygon({ startX: 790, width: 165, notch: 74, stepY: 330, slope: 0.58 }),
} as const;

/** Precomputed curved sweeping PL sawtooth arcs (matches lime/cyan Image 7). */
export const PL_CURVED_SAWTOOTH_RIBBONS: readonly CurvedRibbonSegment[][] = [
  buildCurvedSawtoothSegments({ offsetX: -110, width: 215, notch: 70 }),
  buildCurvedSawtoothSegments({ offsetX: 195, width: 215, notch: 70 }),
  buildCurvedSawtoothSegments({ offsetX: 500, width: 225, notch: 70 }),
  buildCurvedSawtoothSegments({ offsetX: 805, width: 235, notch: 70 }),
];

/** Precomputed sharp corner lightning wedges (matches FPL cyber wave Image 8). */
export const FPL_CORNER_WEDGES = {
  topRight: [
    [680, -30],
    [1040, -30],
    [1040, 390],
    [795, 165],
    [895, 165],
  ] as readonly Point2D[],
  bottomLeft: [
    [-40, 560],
    [225, 815],
    [115, 815],
    [350, 1040],
    [-40, 1040],
  ] as readonly Point2D[],
} as const;
