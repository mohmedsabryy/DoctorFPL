import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { clubDisplayName } from "@/lib/club-name";
import { formatPlayerDisplayName } from "@/lib/player-names";
import {
  STUDIO_CANVAS_FORMATS,
  type StudioCanvasFormat,
  type StudioLine2Metric,
  type StudioManagerItem,
  type StudioNextFixture,
  type StudioPlayerItem,
} from "@/lib/studio-types";

export type StudioCardRect = {
  x: number;
  y: number;
  width: number;
  height: number;
  photoHeight: number;
  nameBarHeight: number;
  line2Height: number;
  fixturesHeight: number;
  radius: number;
};

export type StudioLayoutResult = {
  canvasWidth: number;
  canvasHeight: number;
  titleArea: { x: number; y: number; width: number; height: number } | null;
  watermarkHeight: number;
  cards: StudioCardRect[];
};

function resolveRows(format: StudioCanvasFormat, count: number): number[] {
  const n = Math.max(1, Math.min(5, count));
  if (n === 1) return [1];
  if (n === 2) {
    return format === "story" ? [1, 1] : [2];
  }
  if (n === 3) {
    if (format === "landscape") return [3];
    return [2, 1];
  }
  if (n === 4) {
    if (format === "landscape") return [4];
    return [2, 2];
  }
  if (format === "landscape") return [5];
  if (format === "story") return [2, 2, 1];
  return [3, 2];
}

/**
 * Deterministic layout engine shared 1:1 between the GPU Live Stage and the
 * Native HTML5 `<canvas>` exporter across all 4 formats, `1..5` cards,
 * optional title, optional Line 2, and optional 1-line or 2-line (GW-numbered)
 * upcoming fixtures strip.
 */
export function computePlayerCardLayout(params: {
  format: StudioCanvasFormat;
  cardCount: number;
  hasTitle: boolean;
  hasLine2: boolean;
  hasFixtures: boolean;
  showFixtureGw?: boolean;
  cardScale: number;
}): StudioLayoutResult {
  const { width: W, height: H } = STUDIO_CANVAS_FORMATS[params.format];
  const count = Math.max(1, Math.min(5, params.cardCount));
  const rows = resolveRows(params.format, count);
  const numRows = rows.length;
  const maxCols = Math.max(...rows);

  const clampedScale = Math.max(0.85, Math.min(1.15, params.cardScale || 1));

  const padX = Math.round(
    W * (params.format === "landscape" ? 0.055 : 0.07)
  );
  const watermarkHeight = Math.round(
    params.format === "story" ? 124 : params.format === "portrait" ? 104 : 92
  );
  const topPad = Math.round(
    params.format === "story" ? 110 : params.format === "portrait" ? 68 : 54
  );

  const titleHeight = params.hasTitle
    ? Math.round(params.format === "story" ? 124 : 96)
    : 0;
  const titleGap = params.hasTitle ? 26 : 0;

  const titleArea = params.hasTitle
    ? {
        x: padX,
        y: topPad,
        width: W - padX * 2,
        height: titleHeight,
      }
    : null;

  const contentTop = topPad + titleHeight + titleGap;
  const contentBottom = H - watermarkHeight - 24;
  const availW = W - padX * 2;
  const availH = Math.max(240, contentBottom - contentTop);

  const fixtureAspectBump = params.hasFixtures
    ? params.showFixtureGw
      ? 0.22
      : 0.17
    : 0;

  const baseAspect =
    1.16 + (params.hasLine2 ? 0.14 : 0) + fixtureAspectBump;

  const gapX = Math.round(
    maxCols >= 4 ? 26 : maxCols === 3 ? 34 : maxCols === 2 ? 44 : 0
  );
  const gapY = Math.round(numRows >= 3 ? 34 : numRows === 2 ? 40 : 0);

  const maxCardWByCols = (availW - gapX * (maxCols - 1)) / maxCols;
  const maxCardHByRows = (availH - gapY * (numRows - 1)) / numRows;
  const maxCardWByRows = maxCardHByRows / baseAspect;

  const heroCeilingRatio =
    count === 1
      ? params.format === "landscape"
        ? 0.27
        : params.format === "story"
          ? 0.56
          : 0.49
      : count === 2 && numRows === 1
        ? params.format === "landscape"
          ? 0.26
          : 0.42
        : 1;

  const rawCardW = Math.min(
    maxCardWByCols,
    maxCardWByRows,
    W * heroCeilingRatio
  );

  const hardMaxW = Math.min(maxCardWByCols, maxCardWByRows);
  const cardW = Math.round(Math.min(hardMaxW, rawCardW * clampedScale));
  const cardH = Math.round(cardW * baseAspect);

  const fixturesHeight = params.hasFixtures
    ? Math.max(
        params.showFixtureGw ? 48 : 36,
        Math.round(cardW * (params.showFixtureGw ? 0.215 : 0.165))
      )
    : 0;
  const fixturesGap = params.hasFixtures
    ? Math.max(8, Math.round(cardW * 0.032))
    : 0;
  const cardBodyH = cardH - fixturesHeight - fixturesGap;

  const nameBarHeight = Math.max(40, Math.round(cardW * 0.165));
  const line2Height = params.hasLine2
    ? Math.max(36, Math.round(cardW * 0.145))
    : 0;
  const photoHeight = Math.max(80, cardBodyH - nameBarHeight - line2Height);
  const radius = Math.max(14, Math.round(cardW * 0.058));

  const totalGridH = numRows * cardH + (numRows - 1) * gapY;
  const startY = Math.round(
    contentTop + Math.max(0, (availH - totalGridH) / 2)
  );

  const cards: StudioCardRect[] = [];
  for (let r = 0; r < numRows; r++) {
    const colsInRow = rows[r] ?? 1;
    const rowW = colsInRow * cardW + (colsInRow - 1) * gapX;
    const startX = Math.round((W - rowW) / 2);
    const y = startY + r * (cardH + gapY);

    for (let c = 0; c < colsInRow; c++) {
      cards.push({
        x: startX + c * (cardW + gapX),
        y,
        width: cardW,
        height: cardH,
        photoHeight,
        nameBarHeight,
        line2Height,
        fixturesHeight,
        radius,
      });
    }
  }

  return {
    canvasWidth: W,
    canvasHeight: H,
    titleArea,
    watermarkHeight,
    cards,
  };
}

export function resolveStudioPlayerName(
  player: StudioPlayerItem,
  graphicLocale: Locale
): string {
  if (graphicLocale === "ar") {
    return formatPlayerDisplayName(player, "ar");
  }
  return player.webName;
}

export function resolveStudioManagerName(
  manager: StudioManagerItem,
  graphicLocale: Locale
): string {
  if (graphicLocale === "ar") {
    return manager.nameAr;
  }
  return manager.displayName;
}

/**
 * Formats an upcoming fixture pill in STRICT ALL-UPPERCASE (`HUL (H)`, `IPS (A)`)
 * so club codes are always crisp, uniform capitals regardless of Home/Away.
 */
export function formatCompactFixturePill(fixture: StudioNextFixture): string {
  const code = fixture.opponentShortName.toUpperCase();
  const venue = fixture.isHome ? "H" : "A"; // i18n-exempt: universal H/A venue code
  return `${code} (${venue})`;
}

/**
 * Formats the short Gameweek tag displayed above each fixture pill (`GW16` / `ج16`).
 */
export function formatFixtureGwLabel(
  gameweekId: number | null | undefined,
  graphicLocale: Locale,
  dictionary: Dictionary
): string {
  if (!gameweekId || gameweekId <= 0) return "";
  return `${dictionary.studio.gwChipPrefix}${gameweekId}`;
}

export type FixturePillMetrics = {
  pillGap: number;
  pillWidth: number;
  displayLabel: string;
  gwFontSize: number;
  matchFontSize: number;
};

/**
 * Shared fixture pill layout & font-sizing helper used 1:1 by the Live Stage
 * and Canvas2D PNG Exporter so wide ALL-CAPS club codes (`MUN (H)`, `BOU (A)`,
 * `NEW (A)`) stay sharp and NEVER clip with `...` even across 5 Gameweeks.
 */
export function computeFixturePillMetrics(params: {
  cardWidth: number;
  fixturesHeight: number;
  fixturesCount: number;
  hasGwLabel: boolean;
  rawLabel: string;
}): FixturePillMetrics {
  const { cardWidth, fixturesHeight, fixturesCount, hasGwLabel, rawLabel } =
    params;
  const count = Math.max(1, fixturesCount);
  const pillGap =
    count >= 4
      ? Math.max(4, Math.round(cardWidth * 0.013))
      : Math.max(5, Math.round(cardWidth * 0.022));
  const pillWidth = (cardWidth - pillGap * (count - 1)) / count;

  const upper = rawLabel.trim().toUpperCase();
  // On ultra-tight multi-card 4–5 GW pills, drop the single internal space (`MUN(H)`)
  // so the 3-letter club code + venue stays bold and unclipped without ellipsis.
  const displayLabel =
    pillWidth < 76 ? upper.replace(/^([A-Z]{2,4})\s+\(([HA])\)$/, "$1($2)") : upper;

  const isFewFixtures = count <= 3;
  const usableW = Math.max(24, pillWidth - (isFewFixtures ? 22 : 4));
  const charUnits = Math.max(4.15, displayLabel.length * 0.58 + 0.14);

  const maxByHeight =
    fixturesHeight *
    (isFewFixtures ? (hasGwLabel ? 0.29 : 0.37) : hasGwLabel ? 0.38 : 0.48);
  const maxByWidth = usableW / charUnits;
  const matchFontSize = Math.max(9, Math.floor(Math.min(maxByHeight, maxByWidth)));

  const gwFontSize = Math.max(
    8,
    Math.floor(
      Math.min(
        fixturesHeight * (isFewFixtures ? 0.21 : 0.24),
        usableW / 3.4,
        matchFontSize * 0.85
      )
    )
  );

  return {
    pillGap,
    pillWidth,
    displayLabel,
    gwFontSize,
    matchFontSize,
  };
}

export function formatStudioLine2(
  player: StudioPlayerItem,
  metric: StudioLine2Metric,
  graphicLocale: Locale,
  dictionary: Dictionary
): string {
  if (metric === "none") return "";

  switch (metric) {
    case "next_fixture": {
      const next = player.nextFixtures[0];
      if (!next) return "—";
      return formatCompactFixturePill(next);
    }
    case "club_name":
      return clubDisplayName(player.team, graphicLocale, dictionary);
    case "price":
      return `£${(player.nowCost / 10).toFixed(1)}m`;
    case "ownership":
      return player.selectedByPercent !== null
        ? `${player.selectedByPercent.toFixed(1)}%`
        : "—";
    case "event_points":
      return `${player.eventPoints} ${dictionary.studio.ptsShort}`;
    case "total_points":
      return `${player.totalPoints} ${dictionary.studio.ptsShort}`;
    case "form":
      return player.form !== null
        ? `${dictionary.studio.formShort} ${player.form.toFixed(1)}`
        : "—";
    case "xpts":
      return player.xPtsNext !== null
        ? `${player.xPtsNext.toFixed(1)} ${dictionary.studio.xptsShort}`
        : "—";
    case "goals_assists":
      return `${player.goalsScored}G · ${player.assists}A`;
    default:
      return "";
  }
}

/**
 * Smart Line 2 formatter for Premier League Manager cards so mixed canvases
 * of Players + Managers always render meaningful, club-accurate facts.
 */
export function formatStudioManagerLine2(
  manager: StudioManagerItem,
  metric: StudioLine2Metric,
  graphicLocale: Locale,
  dictionary: Dictionary
): string {
  if (metric === "none") return "";

  switch (metric) {
    case "next_fixture": {
      const next = manager.nextFixtures[0];
      if (!next) return clubDisplayName(manager.team, graphicLocale, dictionary);
      return formatCompactFixturePill(next);
    }
    case "goals_assists":
      return `${manager.clubGoalsScored}G · ${manager.clubCleanSheets} CS`;
    case "club_name":
    default:
      return clubDisplayName(manager.team, graphicLocale, dictionary);
  }
}

export function formatStudioPrice(nowCost: number): string {
  return `£${(nowCost / 10).toFixed(1)}m`;
}
