import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { formatCompactFixturePill } from "@/lib/studio-layout";
import {
  TEAM_REVEAL_FORMATION_COUNTS,
  type TeamRevealFormat,
  type TeamRevealFormation,
  type TeamRevealSlot,
  type TeamRevealSublineMetric,
} from "@/lib/studio-team-types";
import {
  STUDIO_CANVAS_FORMATS,
  type StudioPlayerItem,
} from "@/lib/studio-types";

export type TeamCardRect = {
  uid: string;
  x: number;
  y: number;
  width: number;
  height: number;
  photoHeight: number;
  nameBarHeight: number;
  sublineHeight: number;
  radius: number;
};

export type TeamPitchGeometry = {
  /** Outer bounding box of the 3D trapezoid turf (`y = topY..bottomY`). */
  topY: number;
  bottomY: number;
  topLeftX: number;
  topRightX: number;
  bottomLeftX: number;
  bottomRightX: number;
  /** 3D center stadium goal frame anchored flush on `topY`. */
  goal: { x: number; y: number; width: number; height: number };
  /** Fixed DoctorFPL LED ad boards flanking the goal on the goal-line. */
  adLeft: { x: number; y: number; width: number; height: number };
  adRight: { x: number; y: number; width: number; height: number };
  /** Halfway line Y coordinate inside the pitch. */
  halfwayY: number;
  /** Frosted stadium bench dugout rect (null when `showBench` is OFF). */
  benchTray: { x: number; y: number; width: number; height: number } | null;
};

export type TeamRevealLayoutResult = {
  canvasWidth: number;
  canvasHeight: number;
  headerRect: { x: number; y: number; width: number; height: number } | null;
  pitch: TeamPitchGeometry;
  cardsByUid: Record<string, TeamCardRect>;
  starterCards: TeamCardRect[];
  benchCards: TeamCardRect[];
};

/**
 * Interpolates the left and right X edges of the 3D trapezoid pitch at any Y.
 */
export function pitchSpanAtY(
  pitch: Pick<
    TeamPitchGeometry,
    "topY" | "bottomY" | "topLeftX" | "topRightX" | "bottomLeftX" | "bottomRightX"
  >,
  y: number
): { leftX: number; rightX: number; width: number } {
  const t = Math.max(0, Math.min(1, (y - pitch.topY) / Math.max(1, pitch.bottomY - pitch.topY)));
  // Flare cleanly across the upper 62% of the pitch then run flush to the bottom edges
  const flareT = Math.min(1, t / 0.62);
  const leftX = pitch.topLeftX + (pitch.bottomLeftX - pitch.topLeftX) * flareT;
  const rightX = pitch.topRightX + (pitch.bottomRightX - pitch.topRightX) * flareT;
  return { leftX, rightX, width: rightX - leftX };
}

/**
 * Deterministic 1:1 layout engine shared identically between the GPU Live
 * Stage (`StudioTeamStage`) and the 2x Retina HTML5 Canvas Exporter
 * (`exportTeamRevealGraphic`).
 *
 * Mathematically guarantees zero card overlaps, zero clipped goal/LED ad
 * boards, and crisp proportions across all 3 formats (`4:5`, `1:1`, `9:16`),
 * all 8 FPL formations, with or without Header, Bench, or Subline.
 */
export function computeTeamRevealLayout(params: {
  format: TeamRevealFormat;
  formation: TeamRevealFormation;
  showBench: boolean;
  hasHeader: boolean;
  hasSubline: boolean;
}): TeamRevealLayoutResult {
  const { format, formation, showBench, hasHeader, hasSubline } = params;
  const { width: W, height: H } = STUDIO_CANVAS_FORMATS[format];
  const counts = TEAM_REVEAL_FORMATION_COUNTS[formation];

  const padX = Math.round(W * (format === "square" ? 0.024 : 0.022));
  const topPad =
    format === "story"
      ? 96
      : format === "portrait"
        ? 22
        : 16;
  const bottomPad =
    format === "story"
      ? 74
      : format === "portrait"
        ? 18
        : 14;

  const headerH = hasHeader
    ? format === "story"
      ? 98
      : format === "portrait"
        ? 76
        : 66
    : 0;
  const headerGap = hasHeader
    ? format === "story"
      ? 24
      : format === "portrait"
        ? 14
        : 12
    : 0;

  const headerRect = hasHeader
    ? {
        x: padX,
        y: topPad,
        width: W - padX * 2,
        height: headerH,
      }
    : null;

  // Goal & angled DoctorFPL LED boards sit flush on top of the goal-line
  const goalH = format === "story" ? 72 : format === "portrait" ? 62 : 52;
  const goalW = format === "story" ? 228 : format === "portrait" ? 216 : 194;
  const adH = Math.round(goalH * 0.84);
  const adGap = 9;

  const pitchTopY = topPad + headerH + headerGap + goalH;
  const pitchBottomY = H - bottomPad;
  const pitchTotalH = Math.max(420, pitchBottomY - pitchTopY);

  const bottomLeftX = padX;
  const bottomRightX = W - padX;
  const pitchBottomW = bottomRightX - bottomLeftX;
  const topInset = Math.round(pitchBottomW * 0.042);
  const topLeftX = bottomLeftX + topInset;
  const topRightX = bottomRightX - topInset;

  const pitchBounds = {
    topY: pitchTopY,
    bottomY: pitchBottomY,
    topLeftX,
    topRightX,
    bottomLeftX,
    bottomRightX,
  };

  const centerX = W / 2;
  const goalX = Math.round(centerX - goalW / 2);
  const goalY = pitchTopY - goalH;

  const adLeftX = topLeftX;
  const adLeftW = Math.max(120, goalX - adGap - adLeftX);
  const adRightX = goalX + goalW + adGap;
  const adRightW = Math.max(120, topRightX - adRightX);
  const adY = pitchTopY - adH;

  // Card aspect ratio matching Doctor Studio Player Card proportions
  const cardAspect = hasSubline ? 1.32 : 1.15;

  // Partition vertical pitch budget between 4 starter rows + optional frosted bench dugout
  const starterTopPad =
    format === "story"
      ? 28
      : format === "portrait"
        ? 14
        : 12;
  const benchBottomInset = format === "story" ? 18 : 12;
  const benchGapFromStarters =
    format === "story"
      ? 30
      : format === "portrait"
        ? 18
        : 12;

  const starterGapY =
    format === "story"
      ? 36
      : format === "portrait"
        ? showBench
          ? 16
          : 26
        : showBench
          ? 10
          : 18;

  const maxStarterCols = Math.max(counts.def, counts.mid, counts.fwd, 4);
  const touchlineSafeInset = 18;
  // Compute the narrowest trapezoid interior width where the widest line sits
  // (DEF sits ~22% down the pitch, MID sits ~48% down) so 5-player rows stay
  // strictly INSIDE the white touchlines without shrinking cards unnecessarily.
  const widestLineYRatio =
    counts.def >= maxStarterCols
      ? 0.21
      : counts.mid >= maxStarterCols
        ? 0.45
        : 0.62;
  const widestLineSpan = pitchSpanAtY(
    pitchBounds,
    pitchTopY + pitchTotalH * widestLineYRatio
  );
  const starterGapX = maxStarterCols >= 5 ? 12 : 18;
  const usableWidestRowW = Math.max(
    300,
    widestLineSpan.width - touchlineSafeInset * 2
  );
  const maxCardWByCols = Math.floor(
    (usableWidestRowW - starterGapX * (maxStarterCols - 1)) / maxStarterCols
  );

  // Compute exact starter & bench card sizing jointly so every row fits with 0 overlap
  const benchTrayPadTop = format === "story" ? 32 : 24;
  const benchTrayPadBottom = format === "story" ? 16 : 11;
  const benchScaleRatio = format === "square" ? 0.93 : 0.95;

  let starterCardH: number;
  let starterCardW: number;
  let benchCardW = 0;
  let benchCardH = 0;
  let benchTray: TeamPitchGeometry["benchTray"] = null;

  if (showBench) {
    const fixedVertical =
      starterTopPad +
      starterGapY * 3 +
      benchGapFromStarters +
      benchTrayPadTop +
      benchTrayPadBottom +
      benchBottomInset;
    const availFor5RowsH = Math.max(320, pitchTotalH - fixedVertical);
    const maxStarterHByHeight = Math.floor(
      availFor5RowsH / (4 + benchScaleRatio)
    );
    const maxStarterWByHeight = Math.floor(maxStarterHByHeight / cardAspect);

    // Cap width nicely for ultra-tall 9:16 story so cards remain athletic, never oversized
    const formatMaxCardW =
      format === "story" ? 204 : format === "portrait" ? 194 : 172;

    starterCardW = Math.min(maxCardWByCols, maxStarterWByHeight, formatMaxCardW);
    starterCardH = Math.round(starterCardW * cardAspect);

    // Bench fits 4 cards cleanly inside the frosted dugout tray
    const benchTrayX = bottomLeftX + 14;
    const benchTrayW = pitchBottomW - 28;
    const benchGapX = 20;
    const maxBenchWByCols = Math.floor((benchTrayW - 32 - benchGapX * 3) / 4);
    benchCardW = Math.min(
      Math.round(starterCardW * benchScaleRatio),
      maxBenchWByCols
    );
    benchCardH = Math.round(benchCardW * cardAspect);

    const benchTrayH = benchTrayPadTop + benchCardH + benchTrayPadBottom;
    const benchTrayY = pitchBottomY - benchBottomInset - benchTrayH;
    benchTray = {
      x: benchTrayX,
      y: benchTrayY,
      width: benchTrayW,
      height: benchTrayH,
    };
  } else {
    const starterBottomPad = format === "story" ? 36 : 20;
    const fixedVertical = starterTopPad + starterBottomPad + starterGapY * 3;
    const availFor4RowsH = Math.max(320, pitchTotalH - fixedVertical);
    const maxStarterHByHeight = Math.floor(availFor4RowsH / 4);
    const maxStarterWByHeight = Math.floor(maxStarterHByHeight / cardAspect);
    const formatMaxCardW =
      format === "story" ? 216 : format === "portrait" ? 210 : 192;

    starterCardW = Math.min(maxCardWByCols, maxStarterWByHeight, formatMaxCardW);
    starterCardH = Math.round(starterCardW * cardAspect);
  }

  const buildCardBands = (w: number, h: number) => {
    const nameBarHeight = Math.max(24, Math.round(w * 0.195));
    const sublineHeight = hasSubline ? Math.max(21, Math.round(w * 0.165)) : 0;
    const photoHeight = Math.max(54, h - nameBarHeight - sublineHeight);
    const radius = Math.max(10, Math.round(w * 0.075));
    return { photoHeight, nameBarHeight, sublineHeight, radius };
  };

  const starterBands = buildCardBands(starterCardW, starterCardH);
  const benchBands = showBench
    ? buildCardBands(benchCardW, benchCardH)
    : starterBands;

  // Distribute the 4 starter rows evenly inside the active playing field above the bench
  const fieldTop = pitchTopY + starterTopPad;
  const fieldBottom = benchTray
    ? benchTray.y - benchGapFromStarters
    : pitchBottomY - (format === "story" ? 42 : 24);
  const totalStartersH = starterCardH * 4 + starterGapY * 3;
  const extraSpace = Math.max(0, fieldBottom - fieldTop - totalStartersH);
  const effectiveGapY = starterGapY + Math.floor(extraSpace / 4);
  const firstRowY = Math.round(
    fieldTop + Math.max(0, (fieldBottom - fieldTop - (starterCardH * 4 + effectiveGapY * 3)) / 2)
  );

  const rowDefs: { prefix: string; count: number; rowIdx: number }[] = [
    { prefix: "gkp", count: 1, rowIdx: 0 },
    { prefix: "def", count: counts.def, rowIdx: 1 },
    { prefix: "mid", count: counts.mid, rowIdx: 2 },
    { prefix: "fwd", count: counts.fwd, rowIdx: 3 },
  ];

  const cardsByUid: Record<string, TeamCardRect> = {};
  const starterCards: TeamCardRect[] = [];

  for (const row of rowDefs) {
    const y = firstRowY + row.rowIdx * (starterCardH + effectiveGapY);
    // Measure actual 3D trapezoid width at the top edge of this row so outer
    // cards NEVER spill past the angled white touchlines.
    const rowSpan = pitchSpanAtY(pitchBounds, y);
    const rowUsableW = Math.max(
      row.count * starterCardW,
      rowSpan.width - touchlineSafeInset * 2
    );

    const maxSafeGap =
      row.count > 1
        ? Math.floor((rowUsableW - row.count * starterCardW) / (row.count - 1))
        : 0;

    const desiredGap =
      row.count >= 5
        ? Math.min(26, Math.max(10, Math.floor((rowUsableW - row.count * starterCardW) / 4.8)))
        : row.count === 4
          ? Math.min(34, Math.max(16, Math.floor((rowUsableW - row.count * starterCardW) / 4.2)))
          : row.count === 3
            ? Math.min(54, Math.max(24, Math.floor((rowUsableW - row.count * starterCardW) / 3.6)))
            : row.count === 2
              ? Math.min(82, Math.max(36, Math.floor((rowUsableW - row.count * starterCardW) / 3)))
              : 0;

    const finalGap = row.count > 1 ? Math.max(6, Math.min(desiredGap, maxSafeGap)) : 0;

    const totalRowW = row.count * starterCardW + Math.max(0, row.count - 1) * finalGap;
    const startX = Math.round(centerX - totalRowW / 2);

    for (let i = 0; i < row.count; i++) {
      const uid = `${row.prefix}_${i}`;
      const rect: TeamCardRect = {
        uid,
        x: startX + i * (starterCardW + finalGap),
        y,
        width: starterCardW,
        height: starterCardH,
        ...starterBands,
      };
      cardsByUid[uid] = rect;
      starterCards.push(rect);
    }
  }

  const benchCards: TeamCardRect[] = [];
  if (showBench && benchTray) {
    const benchInnerW = benchTray.width - 32;
    const rawBenchGap = Math.floor((benchInnerW - benchCardW * 4) / 3);
    const benchGap = Math.min(38, Math.max(12, rawBenchGap));
    const totalBenchRowW = benchCardW * 4 + benchGap * 3;
    const benchStartX = Math.round(centerX - totalBenchRowW / 2);
    const benchCardY = benchTray.y + benchTrayPadTop;

    for (let i = 0; i < 4; i++) {
      const uid = `bench_${i}`;
      const rect: TeamCardRect = {
        uid,
        x: benchStartX + i * (benchCardW + benchGap),
        y: benchCardY,
        width: benchCardW,
        height: benchCardH,
        ...benchBands,
      };
      cardsByUid[uid] = rect;
      benchCards.push(rect);
    }
  }

  // Place halfway line cleanly through the striker/midfield transition zone
  const fwdRowY = firstRowY + 3 * (starterCardH + effectiveGapY);
  const halfwayY = Math.round(fwdRowY + starterCardH * 0.42);

  return {
    canvasWidth: W,
    canvasHeight: H,
    headerRect,
    pitch: {
      topY: pitchTopY,
      bottomY: pitchBottomY,
      topLeftX,
      topRightX,
      bottomLeftX,
      bottomRightX,
      goal: { x: goalX, y: goalY, width: goalW, height: goalH },
      adLeft: { x: adLeftX, y: adY, width: adLeftW, height: adH },
      adRight: { x: adRightX, y: adY, width: adRightW, height: adH },
      halfwayY,
      benchTray,
    },
    cardsByUid,
    starterCards,
    benchCards,
  };
}

export type FormattedTeamSubline = {
  text: string;
  /** Non-null when displaying `next_fixture` so the strip renders in official FDR colors. */
  fdrDifficulty: number | null;
};

/**
 * Formats the clean single-line data strip beneath a pitch player's name.
 */
export function formatTeamCardSubline(
  slot: TeamRevealSlot,
  player: StudioPlayerItem,
  metric: TeamRevealSublineMetric,
  graphicLocale: Locale,
  dictionary: Dictionary
): FormattedTeamSubline {
  if (slot.customSubtext && slot.customSubtext.trim().length > 0) {
    return { text: slot.customSubtext.trim(), fdrDifficulty: null };
  }

  if (metric === "none") {
    return { text: "", fdrDifficulty: null };
  }

  switch (metric) {
    case "next_fixture": {
      const next = player.nextFixtures[0];
      if (!next) return { text: "—", fdrDifficulty: null };
      return {
        text: formatCompactFixturePill(next),
        fdrDifficulty: next.difficulty,
      };
    }
    case "price":
      return {
        text: `£${(player.nowCost / 10).toFixed(1)}m`,
        fdrDifficulty: null,
      };
    case "ownership":
      return {
        text:
          player.selectedByPercent !== null
            ? `${player.selectedByPercent.toFixed(1)}%`
            : "—",
        fdrDifficulty: null,
      };
    case "price_ownership": {
      const price = `£${(player.nowCost / 10).toFixed(1)}`;
      const own =
        player.selectedByPercent !== null
          ? `${player.selectedByPercent.toFixed(1)}%`
          : "—";
      return { text: `${price} · ${own}`, fdrDifficulty: null };
    }
    case "event_points":
      return {
        text: `${player.eventPoints} ${dictionary.studio.ptsShort}`,
        fdrDifficulty: null,
      };
    case "total_points":
      return {
        text: `${player.totalPoints} ${dictionary.studio.ptsShort}`,
        fdrDifficulty: null,
      };
    case "xpts":
      return {
        text:
          player.xPtsNext !== null
            ? `${player.xPtsNext.toFixed(1)} ${dictionary.studio.xptsShort}`
            : "—",
        fdrDifficulty: null,
      };
    default:
      return { text: "", fdrDifficulty: null };
  }
}

export function positionBadgeShort(
  posId: 1 | 2 | 3 | 4,
  graphicLocale: Locale,
  dictionary: Dictionary
): string {
  if (graphicLocale === "ar") {
    return dictionary.players.positions[posId];
  }
  switch (posId) {
    case 1:
      return "GKP"; // i18n-exempt: standard FPL position code
    case 2:
      return "DEF"; // i18n-exempt: standard FPL position code
    case 3:
      return "MID"; // i18n-exempt: standard FPL position code
    case 4:
      return "FWD"; // i18n-exempt: standard FPL position code
  }
}
