import type { Locale } from "@/i18n/config";
import { format, type Dictionary } from "@/i18n/dictionaries";
import {
  COMPARE_DEFAULT_OUTFIELD_STATS,
  type CompareFixturesCount,
  type CompareFormat,
  type CompareStatId,
} from "@/lib/studio-compare-types";
import { formatStudioPrice } from "@/lib/studio-layout";
import { STUDIO_CANVAS_FORMATS, type StudioPlayerItem } from "@/lib/studio-types";

export type CompareRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type CompareLayoutResult = {
  canvasWidth: number;
  canvasHeight: number;
  isWide: boolean;
  padX: number;
  headerRect: CompareRect;
  /** Bottom Y coordinate of the dark hero arena band in split_broadcast layouts. */
  heroBackdropBottom: number;
  heroRect: CompareRect;
  /** Physical left/right hero cards inside `heroRect` (RTL maps Player A to End, Player B to Start). */
  heroSideStart: CompareRect;
  heroSideEnd: CompareRect;
  vsCenter: { x: number; y: number; radius: number };
  setPiecesRect: CompareRect | null;
  /** Center Statistics Scoreboard (flanked by fixtures columns when fixturesCount > 0). */
  statsRect: CompareRect;
  statsHeaderHeight: number;
  statsRowHeight: number;
  statsPaddingY: number;
  /** Physical left flanking vertical fixtures column (directly underneath `heroSideStart`). */
  fixturesRectStart: CompareRect | null;
  /** Physical right flanking vertical fixtures column (directly underneath `heroSideEnd`). */
  fixturesRectEnd: CompareRect | null;
  footerRect: CompareRect;
};

export type ComputedCompareStatRow = {
  id: CompareStatId;
  label: string;
  displayA: string;
  displayB: string;
  numA: number;
  numB: number;
  aWins: boolean;
  bWins: boolean;
  pctA: number;
  pctB: number;
};

export function getCompareSetPieceLabels(
  player: StudioPlayerItem | null | undefined,
  dictionary: Dictionary
): string[] {
  if (!player) return [];
  const tags = dictionary.players.tags;
  const roles: string[] = [];
  if (player.penaltiesOrder === 1) roles.push(tags.penaltiesFirst);
  else if (player.penaltiesOrder === 2) roles.push(tags.penaltiesSecond);
  if (player.cornersOrder === 1) roles.push(tags.corners);
  if (player.freekicksOrder === 1) roles.push(tags.freekicks);
  return roles;
}

export function resolveCompareStatLabel(
  statId: CompareStatId,
  dictionary: Dictionary,
  gwId: number | null
): string {
  const cmpMetrics = dictionary.players.compare.metrics;
  const studio = dictionary.studio;

  switch (statId) {
    case "price":
      return cmpMetrics.price;
    case "xpts":
      return gwId
        ? format(studio.cmpStatXptsGw, { gw: gwId })
        : studio.cmpStatXpts;
    case "total_points":
      return cmpMetrics.totalPoints;
    case "form":
      return cmpMetrics.form;
    case "goal_involvements":
      return cmpMetrics.goalInvolvements;
    case "xgi_per_90":
      return cmpMetrics.xgiPer90;
    case "defcon_per_90":
      return cmpMetrics.defconPer90;
    case "minutes":
      return cmpMetrics.minutes;
    case "bonus":
      return cmpMetrics.bonus;
    case "value_season":
      return cmpMetrics.valueSeason;
    case "clean_sheets":
      return cmpMetrics.cleanSheets;
    case "saves_per_90":
      return cmpMetrics.savesPer90;
    case "xgc_per_90":
      return studio.cmpStatXgcPer90;
  }
}

export function computeCompareStatRows(params: {
  statIds: readonly CompareStatId[];
  playerA: StudioPlayerItem | null | undefined;
  playerB: StudioPlayerItem | null | undefined;
  dictionary: Dictionary;
  currentGwId: number | null;
}): ComputedCompareStatRow[] {
  const { statIds, playerA, playerB, dictionary, currentGwId } = params;
  const resolvedGw =
    playerA?.xPtsGwId ?? playerB?.xPtsGwId ?? currentGwId ?? null;
  const list = statIds.length > 0 ? statIds : COMPARE_DEFAULT_OUTFIELD_STATS;
  const dash = dictionary.common.notAvailable;

  return list.map((id) => {
    const label = resolveCompareStatLabel(id, dictionary, resolvedGw);

    if (!playerA || !playerB) {
      return {
        id,
        label,
        displayA: dash,
        displayB: dash,
        numA: 0,
        numB: 0,
        aWins: false,
        bWins: false,
        pctA: 50,
        pctB: 50,
      };
    }

    let numA = 0;
    let numB = 0;
    let displayA = dash;
    let displayB = dash;
    let lowerIsBetter = false;

    switch (id) {
      case "price":
        numA = playerA.nowCost;
        numB = playerB.nowCost;
        displayA = formatStudioPrice(playerA.nowCost);
        displayB = formatStudioPrice(playerB.nowCost);
        lowerIsBetter = true;
        break;
      case "xpts": {
        const aVal = playerA.xPtsNext ?? 0;
        const bVal = playerB.xPtsNext ?? 0;
        numA = aVal;
        numB = bVal;
        displayA =
          playerA.xPtsNext !== null ? playerA.xPtsNext.toFixed(1) : dash;
        displayB =
          playerB.xPtsNext !== null ? playerB.xPtsNext.toFixed(1) : dash;
        break;
      }
      case "total_points":
        numA = playerA.totalPoints;
        numB = playerB.totalPoints;
        displayA = String(playerA.totalPoints);
        displayB = String(playerB.totalPoints);
        break;
      case "form":
        numA = playerA.form ?? 0;
        numB = playerB.form ?? 0;
        displayA = numA.toFixed(1);
        displayB = numB.toFixed(1);
        break;
      case "goal_involvements": {
        const giA = playerA.goalsScored + playerA.assists;
        const giB = playerB.goalsScored + playerB.assists;
        numA = giA;
        numB = giB;
        displayA = `${giA} (${playerA.goalsScored}+${playerA.assists})`;
        displayB = `${giB} (${playerB.goalsScored}+${playerB.assists})`;
        break;
      }
      case "xgi_per_90":
        numA = playerA.xgiPer90;
        numB = playerB.xgiPer90;
        displayA = playerA.xgiPer90.toFixed(2);
        displayB = playerB.xgiPer90.toFixed(2);
        break;
      case "defcon_per_90":
        numA = playerA.defconPer90;
        numB = playerB.defconPer90;
        displayA = playerA.defconPer90.toFixed(1);
        displayB = playerB.defconPer90.toFixed(1);
        break;
      case "minutes":
        numA = playerA.minutes;
        numB = playerB.minutes;
        displayA = playerA.minutes.toLocaleString("en-US");
        displayB = playerB.minutes.toLocaleString("en-US");
        break;
      case "bonus":
        numA = playerA.bonus;
        numB = playerB.bonus;
        displayA = String(playerA.bonus);
        displayB = String(playerB.bonus);
        break;
      case "value_season":
        numA = playerA.valueSeason;
        numB = playerB.valueSeason;
        displayA = playerA.valueSeason.toFixed(1);
        displayB = playerB.valueSeason.toFixed(1);
        break;
      case "clean_sheets":
        numA = playerA.cleanSheets;
        numB = playerB.cleanSheets;
        displayA = String(playerA.cleanSheets);
        displayB = String(playerB.cleanSheets);
        break;
      case "saves_per_90":
        numA = playerA.savesPer90;
        numB = playerB.savesPer90;
        displayA = playerA.savesPer90.toFixed(1);
        displayB = playerB.savesPer90.toFixed(1);
        break;
      case "xgc_per_90":
        numA = playerA.xgcPer90;
        numB = playerB.xgcPer90;
        displayA = playerA.xgcPer90.toFixed(2);
        displayB = playerB.xgcPer90.toFixed(2);
        lowerIsBetter = true;
        break;
    }

    const aWins = lowerIsBetter
      ? numA > 0 && (numB <= 0 || numA < numB)
      : numA > numB;
    const bWins = lowerIsBetter
      ? numB > 0 && (numA <= 0 || numB < numA)
      : numB > numA;

    const total = numA + numB;
    let pctA = 50;
    if (total > 0) {
      // For lower-is-better (e.g., Price, xGC/90), visually reward the lower number with the longer share
      const rawRatio = lowerIsBetter ? numB / total : numA / total;
      pctA = Math.min(88, Math.max(12, Math.round(rawRatio * 100)));
    }
    const pctB = 100 - pctA;

    return {
      id,
      label,
      displayA,
      displayB,
      numA,
      numB,
      aWins,
      bWins,
      pctA,
      pctB,
    };
  });
}

export function resolveCompareDefaultTitle(
  _locale: Locale,
  dictionary: Dictionary,
  gwId: number | null
): string {
  const studio = dictionary.studio;
  if (gwId) {
    return format(studio.cmpDefaultTitleGw, { gw: gwId });
  }
  return studio.cmpDefaultTitle;
}

/**
 * Pure deterministic layout engine shared 1:1 between Doctor Studio's live GPU
 * preview stage and the 2x Retina Canvas2D PNG exporter across all 4 formats:
 * - Top Broadcast Arena: Header + Symmetrical Bilateral Hero VS + Optional Set Pieces
 * - Bottom 3-Column Body: `[Fixtures Start] | [Center Statistics] | [Fixtures End]`
 *   so each player's vertical fixture column sits directly underneath that player!
 */
export function computeCompareLayout(params: {
  format: CompareFormat;
  statCount: number;
  hasSetPieces: boolean;
  fixturesCount: CompareFixturesCount;
}): CompareLayoutResult {
  const { format: fmt, hasSetPieces, fixturesCount } = params;
  const statCount = Math.max(1, Math.min(8, params.statCount));
  const dims = STUDIO_CANVAS_FORMATS[fmt];
  const w = dims.width;
  const h = dims.height;
  const hasFixtures = fixturesCount > 0;

  const isWide = fmt === "landscape";
  const isSquare = fmt === "square";
  const isStory = fmt === "story";

  const padX = isWide ? 48 : isStory ? 38 : 34;
  const contentW = w - padX * 2;

  const headerTop = isStory ? 82 : isSquare ? 18 : isWide ? 20 : 24;
  const headerH = isStory ? 58 : isSquare ? 46 : isWide ? 52 : 52;
  const headerRect: CompareRect = {
    x: padX,
    y: headerTop,
    width: contentW,
    height: headerH,
  };

  const heroGapTop = isStory ? 18 : isSquare ? 10 : isWide ? 10 : 12;
  const heroH = isWide
    ? hasSetPieces
      ? 234
      : 256
    : isStory
      ? hasSetPieces
        ? 334
        : 368
      : isSquare
        ? hasSetPieces
          ? 192
          : 214
        : hasSetPieces
          ? 248
          : 274;

  const heroRect: CompareRect = {
    x: padX,
    y: headerRect.y + headerRect.height + heroGapTop,
    width: contentW,
    height: heroH,
  };

  const setPiecesGap = isStory ? 16 : isSquare ? 8 : isWide ? 10 : 12;
  const setPiecesH = isStory ? 56 : isSquare ? 42 : isWide ? 44 : 48;
  const setPiecesRect: CompareRect | null = hasSetPieces
    ? {
        x: padX,
        y: heroRect.y + heroRect.height + setPiecesGap,
        width: contentW,
        height: setPiecesH,
      }
    : null;

  const heroBottomPad = isStory ? 22 : isSquare ? 12 : isWide ? 14 : 16;
  const heroBackdropBottom =
    (setPiecesRect
      ? setPiecesRect.y + setPiecesRect.height
      : heroRect.y + heroRect.height) + heroBottomPad;

  const footerBottomPad = isStory ? 74 : isSquare ? 10 : isWide ? 10 : 12;
  const footerH = isStory ? 50 : isSquare ? 38 : isWide ? 40 : 42;
  const footerRect: CompareRect = {
    x: padX,
    y: h - footerBottomPad - footerH,
    width: contentW,
    height: footerH,
  };

  const bodyGapTop = isStory ? 24 : isSquare ? 14 : isWide ? 16 : 18;
  const bodyGapBottom = isStory ? 22 : isSquare ? 12 : isWide ? 14 : 14;
  const bodyTop = heroBackdropBottom + bodyGapTop;
  const bodyBottom = footerRect.y - bodyGapBottom;
  const bodyH = bodyBottom - bodyTop;

  // Flanking Vertical Fixtures Columns on Both Sides of Statistics!
  const colGap = isWide ? 22 : 14;
  const fixturesColW = hasFixtures ? (isWide ? 364 : isSquare ? 212 : 216) : 0;
  const statsW = hasFixtures
    ? contentW - fixturesColW * 2 - colGap * 2
    : contentW;
  const statsX = hasFixtures ? padX + fixturesColW + colGap : padX;

  const statsPaddingY = isStory ? 26 : isSquare ? 16 : isWide ? 18 : 22;
  const statsHeaderHeight = isStory ? 46 : isSquare ? 34 : isWide ? 38 : 42;
  const maxPerRow = isStory ? 116 : isSquare ? 78 : isWide ? 72 : 94;
  const rawRowH = Math.floor(
    (bodyH - statsPaddingY * 2 - statsHeaderHeight) / statCount
  );
  const statsRowHeight = Math.min(maxPerRow, Math.max(42, rawRowH));

  const idealStatsH =
    statsPaddingY * 2 + statsHeaderHeight + statsRowHeight * statCount;
  const finalPanelH = hasFixtures
    ? bodyH
    : Math.min(bodyH, Math.max(idealStatsH, Math.round(bodyH * 0.72)));
  const panelY =
    bodyTop + Math.max(0, Math.floor((bodyH - finalPanelH) / 2));

  const statsRect: CompareRect = {
    x: statsX,
    y: panelY,
    width: statsW,
    height: finalPanelH,
  };

  const fixturesRectStart: CompareRect | null = hasFixtures
    ? {
        x: padX,
        y: panelY,
        width: fixturesColW,
        height: finalPanelH,
      }
    : null;

  const fixturesRectEnd: CompareRect | null = hasFixtures
    ? {
        x: padX + contentW - fixturesColW,
        y: panelY,
        width: fixturesColW,
        height: finalPanelH,
      }
    : null;

  const sideGap = isWide ? 22 : isSquare ? 14 : 18;
  const sideW = Math.floor((heroRect.width - sideGap) / 2);

  return {
    canvasWidth: w,
    canvasHeight: h,
    isWide,
    padX,
    headerRect,
    heroBackdropBottom,
    heroRect,
    heroSideStart: {
      x: heroRect.x,
      y: heroRect.y,
      width: sideW,
      height: heroRect.height,
    },
    heroSideEnd: {
      x: heroRect.x + heroRect.width - sideW,
      y: heroRect.y,
      width: sideW,
      height: heroRect.height,
    },
    vsCenter: {
      x: heroRect.x + Math.round(heroRect.width / 2),
      y: heroRect.y + Math.round(heroRect.height * 0.5),
      radius: isSquare ? 28 : isStory ? 38 : isWide ? 36 : 33,
    },
    setPiecesRect,
    statsRect,
    statsHeaderHeight,
    statsRowHeight,
    statsPaddingY,
    fixturesRectStart,
    fixturesRectEnd,
    footerRect,
  };
}
