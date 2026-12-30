"use client";

import { LION_CROWN_D, LION_HEX_BODY_D } from "@/components/brand-icons";
import { getDictionary } from "@/i18n/dictionaries";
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
  drawAvailabilityTriangleBadge,
  drawRoundedRect,
  drawShrinkToFitText,
  drawStudioBackground,
  fitCanvasText,
  fontSpec,
  loadImage,
  loadPlayerVisual,
  loadTeamBadgeImg,
} from "@/lib/studio-exporter";
import {
  formatCompactFixturePill,
  formatFixtureGwLabel,
  formatStudioPrice,
  resolveStudioPlayerName,
} from "@/lib/studio-layout";
import {
  readStudioTokens,
  resolveFdrColors,
  tokenWithAlpha,
  type ResolvedStudioTokens,
} from "@/lib/studio-tokens";
import {
  isLightStudioBackground,
  resolveStudioBackgroundImageUrl,
  type StudioNextFixture,
  type StudioPlayerItem,
} from "@/lib/studio-types";

export type CompareExportResult = {
  blob: Blob;
  dataUrl: string;
  filename: string;
};

// Matches `DoctorFplLogoMark` exact SVG viewBox (`16 4 224 248`) in `brand-icons.tsx`
const LION_VB_X = 16;
const LION_VB_Y = 4;
const LION_VB_W = 224;
const LION_VB_H = 248;

function lionWidthForHeight(height: number): number {
  return Math.round(height * (LION_VB_W / LION_VB_H));
}

function drawLionIcon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  height: number,
  bodyFill: string,
  crownFill: string
) {
  ctx.save();
  ctx.translate(x, y);
  const scale = height / LION_VB_H;
  ctx.scale(scale, scale);
  ctx.translate(-LION_VB_X, -LION_VB_Y);

  const hexBody = new Path2D(LION_HEX_BODY_D);
  ctx.fillStyle = bodyFill;
  ctx.fill(hexBody, "evenodd");

  const crown = new Path2D(LION_CROWN_D);
  ctx.fillStyle = crownFill;
  ctx.fill(crown, "evenodd");

  ctx.restore();
}

function drawHeroArenaBackdrop(params: {
  ctx: CanvasRenderingContext2D;
  rect: CompareRect;
  radius: number;
  state: StudioCompareState;
  tokens: ResolvedStudioTokens;
  customBgImg: HTMLImageElement | null;
  isRtl: boolean;
}) {
  const { ctx, rect, radius, state, tokens, customBgImg, isRtl } = params;

  ctx.save();
  if (radius > 0) {
    drawRoundedRect(ctx, rect.x, rect.y, rect.width, rect.height, radius);
    ctx.clip();
  } else {
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.width, rect.height);
    ctx.clip();
  }

  ctx.save();
  ctx.translate(rect.x, rect.y);
  drawStudioBackground(
    ctx,
    rect.width,
    rect.height,
    state.backgroundId,
    tokens,
    customBgImg
  );
  ctx.restore();

  if (isLightStudioBackground(state.backgroundId)) {
    const scrim = ctx.createLinearGradient(
      rect.x,
      rect.y,
      rect.x,
      rect.y + rect.height
    );
    scrim.addColorStop(0, tokenWithAlpha(tokens.navyDeep, 0.86));
    scrim.addColorStop(1, tokenWithAlpha(tokens.navy, 0.92));
    ctx.fillStyle = scrim;
    ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
  }

  const aCenterX = isRtl ? rect.x + rect.width * 0.84 : rect.x + rect.width * 0.16;
  const bCenterX = isRtl ? rect.x + rect.width * 0.16 : rect.x + rect.width * 0.84;
  const glowY = rect.y + rect.height * 0.52;
  const glowR = Math.max(rect.width * 0.34, rect.height * 0.72);

  const glowA = ctx.createRadialGradient(
    aCenterX,
    glowY,
    0,
    aCenterX,
    glowY,
    glowR
  );
  glowA.addColorStop(0, tokenWithAlpha(tokens.pitch, 0.22));
  glowA.addColorStop(1, tokenWithAlpha(tokens.pitch, 0));
  ctx.fillStyle = glowA;
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height);

  const glowB = ctx.createRadialGradient(
    bCenterX,
    glowY,
    0,
    bCenterX,
    glowY,
    glowR
  );
  glowB.addColorStop(0, tokenWithAlpha(tokens.skyBright, 0.22));
  glowB.addColorStop(1, tokenWithAlpha(tokens.skyBright, 0));
  ctx.fillStyle = glowB;
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height);

  ctx.restore();
}

function drawAccentSeam(params: {
  ctx: CanvasRenderingContext2D;
  x: number;
  y: number;
  width: number;
  height: number;
  tokens: ResolvedStudioTokens;
  isRtl: boolean;
}) {
  const { ctx, x, y, width, height, tokens, isRtl } = params;
  const grad = ctx.createLinearGradient(x, y, x + width, y);
  if (isRtl) {
    grad.addColorStop(0, tokens.skyBright);
    grad.addColorStop(0.5, tokens.fplViolet);
    grad.addColorStop(1, tokens.pitch);
  } else {
    grad.addColorStop(0, tokens.pitch);
    grad.addColorStop(0.5, tokens.fplViolet);
    grad.addColorStop(1, tokens.skyBright);
  }
  ctx.save();
  ctx.fillStyle = grad;
  ctx.fillRect(x, y, width, height);
  ctx.restore();
}

function drawPositionColor(
  posId: number,
  tokens: ResolvedStudioTokens
): { bg: string; ink: string } {
  switch (posId) {
    case 1:
      return { bg: tokens.gold, ink: tokens.navyDeep };
    case 2:
      return { bg: tokens.pitch, ink: tokens.navyDeep };
    case 3:
      return { bg: tokens.skyBright, ink: tokens.navyDeep };
    case 4:
    default:
      return { bg: tokens.plRose, ink: tokens.white };
  }
}

function drawHeroPlayerCard(params: {
  ctx: CanvasRenderingContext2D;
  rect: CompareRect;
  side: "a" | "b";
  portraitOnLeft: boolean;
  player: StudioPlayerItem;
  visualImg: HTMLImageElement | null;
  visualKind: "photo" | "kit" | "crest";
  badgeImg: HTMLImageElement | null;
  availability: "none" | "doubtful" | "injured";
  ptsLabel: string;
  isSquare: boolean;
  isWide: boolean;
  isStory: boolean;
  tokens: ResolvedStudioTokens;
  latinFont: string;
  uiFont: string;
  isRtl: boolean;
  graphicLocale: "ar" | "en";
}) {
  const {
    ctx,
    rect,
    side,
    portraitOnLeft,
    player,
    visualImg,
    visualKind,
    badgeImg,
    availability,
    ptsLabel,
    isSquare,
    isWide,
    isStory,
    tokens,
    latinFont,
    uiFont,
    isRtl,
    graphicLocale,
  } = params;

  const accent = side === "a" ? tokens.pitch : tokens.skyBright;
  const radius = isSquare ? 20 : 24;

  ctx.save();
  drawRoundedRect(ctx, rect.x, rect.y, rect.width, rect.height, radius);
  const cardBg = ctx.createLinearGradient(
    rect.x,
    rect.y,
    rect.x,
    rect.y + rect.height
  );
  cardBg.addColorStop(0, tokenWithAlpha(tokens.navyDeep, 0.62));
  cardBg.addColorStop(1, tokenWithAlpha(tokens.navy, 0.48));
  ctx.fillStyle = cardBg;
  ctx.fill();

  ctx.strokeStyle = tokenWithAlpha(accent, 0.56);
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.save();
  drawRoundedRect(ctx, rect.x, rect.y, rect.width, rect.height, radius);
  ctx.clip();
  ctx.fillStyle = accent;
  ctx.fillRect(rect.x, rect.y, rect.width, 5);
  ctx.restore();

  const innerPad = isSquare ? 12 : isWide ? 18 : 16;

  // Bilateral Horizontal Split inside Hero Card (Portrait on outer edge, Identity toward center VS)
  const photoW = Math.round(
    rect.width * (isWide ? 0.28 : isSquare ? 0.37 : isStory ? 0.42 : 0.4)
  );
  const photoH = rect.height - innerPad * 2 - 4;
  const photoX = portraitOnLeft
    ? rect.x + innerPad
    : rect.x + rect.width - innerPad - photoW;
  const photoY = rect.y + innerPad + 4;

  ctx.save();
  drawRoundedRect(ctx, photoX, photoY, photoW, photoH, isSquare ? 14 : 18);
  ctx.fillStyle = tokenWithAlpha(tokens.white, 0.08);
  ctx.fill();
  ctx.clip();

  if (visualImg) {
    if (visualKind === "photo") {
      const targetH = photoH * 1.14;
      const aspect =
        visualImg.naturalWidth / Math.max(1, visualImg.naturalHeight);
      const drawW = targetH * aspect;
      const dx = photoX + (photoW - drawW) / 2;
      const dy = photoY + photoH * 0.02;
      ctx.drawImage(visualImg, dx, dy, drawW, targetH);
    } else {
      const maxW = photoW * 0.82;
      const maxH = photoH * 0.84;
      const scale = Math.min(
        maxW / Math.max(1, visualImg.naturalWidth),
        maxH / Math.max(1, visualImg.naturalHeight)
      );
      const drawW = visualImg.naturalWidth * scale;
      const drawH = visualImg.naturalHeight * scale;
      ctx.drawImage(
        visualImg,
        photoX + (photoW - drawW) / 2,
        photoY + (photoH - drawH) / 2,
        drawW,
        drawH
      );
    }
  }
  ctx.restore();

  if (availability !== "none") {
    const triSize = isSquare ? 28 : 34;
    const tx = portraitOnLeft
      ? photoX + 8
      : photoX + photoW - triSize - 8;
    drawAvailabilityTriangleBadge(
      ctx,
      tx,
      photoY + 8,
      triSize,
      availability,
      tokens
    );
  }

  const centerClearance = isSquare ? 24 : isStory ? 34 : isWide ? 42 : 30;
  const textGap = isSquare ? 12 : isWide ? 24 : 16;
  const textBoxX = portraitOnLeft
    ? photoX + photoW + textGap
    : rect.x + innerPad + centerClearance;
  const textBoxRight = portraitOnLeft
    ? rect.x + rect.width - innerPad - centerClearance
    : photoX - textGap;
  const textBoxW = Math.max(96, textBoxRight - textBoxX);
  const alignLeft = portraitOnLeft;
  const anchorX = alignLeft ? textBoxX : textBoxRight;

  const row1Y = rect.y + Math.round(rect.height * 0.22);
  const row2Y = rect.y + Math.round(rect.height * 0.45);
  const row3Y = rect.y + Math.round(rect.height * 0.67);
  const row4Y = rect.y + Math.round(rect.height * 0.85);

  // Row 1: Club Crest + 3-letter Code + Position Pill
  const crestSize = isSquare ? 22 : isStory ? 30 : 26;
  const clubCode = player.team.shortName.toUpperCase();
  const posCode = player.positionShort.toUpperCase();
  const posColors = drawPositionColor(player.positionId, tokens);
  const posPillW = isSquare ? 44 : isStory ? 58 : 50;
  const posPillH = isSquare ? 22 : isStory ? 28 : 24;

  ctx.font = fontSpec(800, isSquare ? 17 : isStory ? 23 : 20, latinFont);
  const clubTextW = ctx.measureText(clubCode).width;
  const badgeGap = 7;

  if (alignLeft) {
    let cx = anchorX;
    if (badgeImg) {
      ctx.drawImage(badgeImg, cx, row1Y - crestSize / 2, crestSize, crestSize);
      cx += crestSize + badgeGap;
    }
    ctx.direction = "ltr";
    ctx.fillStyle = tokenWithAlpha(tokens.white, 0.92);
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(clubCode, cx, row1Y + 1);
    cx += clubTextW + 8;

    drawRoundedRect(ctx, cx, row1Y - posPillH / 2, posPillW, posPillH, 7);
    ctx.fillStyle = posColors.bg;
    ctx.fill();
    ctx.fillStyle = posColors.ink;
    ctx.font = fontSpec(900, isSquare ? 12 : isStory ? 16 : 14, latinFont);
    ctx.textAlign = "center";
    ctx.fillText(posCode, cx + posPillW / 2, row1Y + 1);
  } else {
    let cx = anchorX;
    if (badgeImg) {
      cx -= crestSize;
      ctx.drawImage(badgeImg, cx, row1Y - crestSize / 2, crestSize, crestSize);
      cx -= badgeGap;
    }
    ctx.direction = "ltr";
    ctx.fillStyle = tokenWithAlpha(tokens.white, 0.92);
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText(clubCode, cx, row1Y + 1);
    cx -= clubTextW + 8;

    cx -= posPillW;
    drawRoundedRect(ctx, cx, row1Y - posPillH / 2, posPillW, posPillH, 7);
    ctx.fillStyle = posColors.bg;
    ctx.fill();
    ctx.fillStyle = posColors.ink;
    ctx.font = fontSpec(900, isSquare ? 12 : isStory ? 16 : 14, latinFont);
    ctx.textAlign = "center";
    ctx.fillText(posCode, cx + posPillW / 2, row1Y + 1);
  }

  // Row 2: Player Display Name
  const nameText = resolveStudioPlayerName(player, graphicLocale);
  let nameSize = isSquare ? 28 : isStory ? 40 : isWide ? 38 : 34;
  const minNameSize = isSquare ? 17 : 20;
  ctx.direction = "ltr";
  ctx.font = fontSpec(900, nameSize, latinFont);
  while (nameSize > minNameSize && ctx.measureText(nameText).width > textBoxW) {
    nameSize -= 1;
    ctx.font = fontSpec(900, nameSize, latinFont);
  }
  ctx.fillStyle = tokens.white;
  ctx.textAlign = alignLeft ? "left" : "right";
  ctx.textBaseline = "middle";
  ctx.fillText(fitCanvasText(ctx, nameText, textBoxW), anchorX, row2Y);

  // Row 3: Accent Points Pill
  const ptsText = `${player.totalPoints} ${ptsLabel}`;
  const pillH = isSquare ? 30 : isStory ? 42 : 35;
  ctx.font = fontSpec(
    900,
    isSquare ? 17 : isStory ? 23 : 20,
    isRtl ? uiFont : latinFont
  );
  const measuredPts = ctx.measureText(ptsText).width;
  const pillW = Math.min(textBoxW, Math.max(92, Math.round(measuredPts + 26)));
  const pillX = alignLeft ? anchorX : anchorX - pillW;

  drawRoundedRect(ctx, pillX, row3Y - pillH / 2, pillW, pillH, 9);
  ctx.fillStyle = accent;
  ctx.fill();
  ctx.fillStyle = tokens.navyDeep;
  ctx.direction = isRtl ? "rtl" : "ltr";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(ptsText, pillX + pillW / 2, row3Y + 1);

  // Row 4: Price + Ownership
  const metaParts = [formatStudioPrice(player.nowCost)];
  if (player.selectedByPercent !== null) {
    metaParts.push(`${player.selectedByPercent.toFixed(1)}%`);
  }
  const metaText = metaParts.join("  •  ");
  ctx.direction = "ltr";
  ctx.fillStyle = tokenWithAlpha(tokens.white, 0.84);
  ctx.font = fontSpec(700, isSquare ? 16 : isStory ? 22 : 19, latinFont);
  ctx.textAlign = alignLeft ? "left" : "right";
  ctx.textBaseline = "middle";
  ctx.fillText(fitCanvasText(ctx, metaText, textBoxW), anchorX, row4Y);

  ctx.restore();
}

function drawHexVsBadge(params: {
  ctx: CanvasRenderingContext2D;
  cx: number;
  cy: number;
  radius: number;
  tokens: ResolvedStudioTokens;
  latinFont: string;
  isRtl: boolean;
}) {
  const { ctx, cx, cy, radius, tokens, latinFont, isRtl } = params;

  ctx.save();
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const angle = -Math.PI / 2 + (i * Math.PI) / 3;
    const vx = cx + Math.cos(angle) * radius;
    const vy = cy + Math.sin(angle) * radius;
    if (i === 0) ctx.moveTo(vx, vy);
    else ctx.lineTo(vx, vy);
  }
  ctx.closePath();

  ctx.shadowColor = tokenWithAlpha(tokens.navyDeep, 0.5);
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 6;
  ctx.fillStyle = tokens.navyDeep;
  ctx.fill();

  ctx.shadowColor = "transparent";
  const ringGrad = ctx.createLinearGradient(
    cx - radius,
    cy,
    cx + radius,
    cy
  );
  if (isRtl) {
    ringGrad.addColorStop(0, tokens.skyBright);
    ringGrad.addColorStop(1, tokens.pitch);
  } else {
    ringGrad.addColorStop(0, tokens.pitch);
    ringGrad.addColorStop(1, tokens.skyBright);
  }
  ctx.strokeStyle = ringGrad;
  ctx.lineWidth = 3.5;
  ctx.stroke();

  ctx.direction = "ltr";
  ctx.fillStyle = tokens.white;
  ctx.font = fontSpec(900, Math.round(radius * 0.72), latinFont);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("VS", cx, cy + 2); // i18n-exempt: standard sports duel emblem
  ctx.restore();
}

function drawSetPiecesRibbon(params: {
  ctx: CanvasRenderingContext2D;
  rect: CompareRect;
  rolesA: string[];
  rolesB: string[];
  centerLabel: string;
  emptyLabel: string;
  isRtl: boolean;
  tokens: ResolvedStudioTokens;
  uiFont: string;
  isSquare: boolean;
}) {
  const {
    ctx,
    rect,
    rolesA,
    rolesB,
    centerLabel,
    emptyLabel,
    isRtl,
    tokens,
    uiFont,
    isSquare,
  } = params;

  ctx.save();
  drawRoundedRect(ctx, rect.x, rect.y, rect.width, rect.height, 14);
  ctx.fillStyle = tokenWithAlpha(tokens.navyDeep, 0.76);
  ctx.fill();
  ctx.strokeStyle = tokenWithAlpha(tokens.white, 0.14);
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const cy = rect.y + rect.height / 2;
  const cx = rect.x + rect.width / 2;

  const labelFont = isSquare ? 14 : 16;
  ctx.font = fontSpec(800, labelFont, uiFont);
  ctx.direction = isRtl ? "rtl" : "ltr";
  const centerTextW = ctx.measureText(centerLabel).width;
  const centerPillW = Math.round(centerTextW + 26);
  const centerPillH = rect.height - 14;

  drawRoundedRect(
    ctx,
    cx - centerPillW / 2,
    cy - centerPillH / 2,
    centerPillW,
    centerPillH,
    9
  );
  ctx.fillStyle = tokenWithAlpha(tokens.white, 0.1);
  ctx.fill();
  ctx.fillStyle = tokenWithAlpha(tokens.white, 0.85);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(centerLabel, cx, cy + 1);

  const drawSideBadges = (roles: string[], alignLeft: boolean) => {
    const padX = 16;
    const edgeStart = alignLeft ? rect.x + padX : rect.x + rect.width - padX;
    const maxSpan = rect.width / 2 - centerPillW / 2 - padX - 14;

    if (roles.length === 0) {
      ctx.font = fontSpec(700, isSquare ? 14 : 16, uiFont);
      ctx.fillStyle = tokenWithAlpha(tokens.white, 0.48);
      ctx.textAlign = alignLeft ? "left" : "right";
      ctx.textBaseline = "middle";
      ctx.fillText(emptyLabel, edgeStart, cy + 1);
      return;
    }

    const badgeH = rect.height - 14;
    const badgeFont = isSquare ? 13 : 15;
    const gap = 8;
    ctx.font = fontSpec(800, badgeFont, uiFont);

    // Measure which roles fit inside maxSpan in natural reading order
    const items: Array<{ role: string; w: number }> = [];
    let totalW = 0;
    for (const role of roles) {
      const rw = Math.round(ctx.measureText(role).width + 20);
      const nextW = totalW + (items.length > 0 ? gap : 0) + rw;
      if (nextW > maxSpan && items.length > 0) break;
      items.push({ role, w: rw });
      totalW = nextW;
    }

    // Draw items left-to-right in LTR (or right-to-left in RTL), flush with their outer side
    let cursor = alignLeft
      ? rect.x + padX
      : rect.x + rect.width - padX - totalW;

    const ordered = isRtl ? [...items].reverse() : items;
    for (const item of ordered) {
      drawRoundedRect(ctx, cursor, cy - badgeH / 2, item.w, badgeH, 8);
      ctx.fillStyle = tokenWithAlpha(tokens.gold, 0.18);
      ctx.fill();
      ctx.strokeStyle = tokenWithAlpha(tokens.gold, 0.5);
      ctx.lineWidth = 1.4;
      ctx.stroke();

      ctx.direction = isRtl ? "rtl" : "ltr";
      ctx.fillStyle = tokens.gold;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(item.role, cursor + item.w / 2, cy + 1);

      cursor += item.w + gap;
    }
  };

  drawSideBadges(rolesA, !isRtl);
  drawSideBadges(rolesB, isRtl);

  ctx.restore();
}

function drawFixturePillsInBox(params: {
  ctx: CanvasRenderingContext2D;
  x: number;
  y: number;
  w: number;
  h: number;
  fixtures: StudioNextFixture[];
  tokens: ResolvedStudioTokens;
  latinFont: string;
  isDarkCard: boolean;
}) {
  const { ctx, x, y, w, h, fixtures, tokens, latinFont, isDarkCard } = params;

  if (fixtures.length === 0) {
    ctx.save();
    drawRoundedRect(ctx, x, y, w, h, 10);
    ctx.fillStyle = isDarkCard
      ? tokenWithAlpha(tokens.white, 0.08)
      : tokenWithAlpha(tokens.slate200, 0.72);
    ctx.fill();
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = isDarkCard
      ? tokenWithAlpha(tokens.white, 0.24)
      : tokens.slate300;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = isDarkCard
      ? tokenWithAlpha(tokens.white, 0.55)
      : tokens.slate500;
    ctx.font = fontSpec(800, Math.round(h * 0.38), latinFont);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("—", x + w / 2, y + h / 2 + 1); // i18n-exempt: blank fixture dash
    ctx.restore();
    return;
  }

  const visible = fixtures.slice(0, 2);
  const subGap = visible.length > 1 ? 4 : 0;
  const subH = (h - subGap * (visible.length - 1)) / visible.length;
  const radius = visible.length > 1 ? 7 : 10;

  for (let i = 0; i < visible.length; i++) {
    const fx = visible[i];
    const sy = y + i * (subH + subGap);
    const colors = resolveFdrColors(fx.difficulty, tokens);
    const label = formatCompactFixturePill(fx);

    ctx.save();
    drawRoundedRect(ctx, x, sy, w, subH, radius);
    ctx.fillStyle = colors.bg;
    ctx.fill();

    ctx.direction = "ltr";
    ctx.fillStyle = colors.ink;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    const startSize =
      visible.length > 1
        ? Math.min(17, subH * 0.62)
        : Math.min(22, subH * 0.44);
    drawShrinkToFitText(
      ctx,
      label,
      x + w / 2,
      sy + subH / 2 + 1,
      w - 10,
      startSize,
      10,
      900,
      latinFont
    );
    ctx.restore();
  }
}

function drawVerticalFixturesColumnCard(params: {
  ctx: CanvasRenderingContext2D;
  rect: CompareRect;
  side: "a" | "b";
  player: StudioPlayerItem;
  badgeImg: HTMLImageElement | null;
  alignedFixtures: AlignedCompareGwColumn[];
  headerTitle: string;
  isDarkCard: boolean;
  isSplit: boolean;
  isSquare: boolean;
  isWide: boolean;
  isRtl: boolean;
  graphicLocale: "ar" | "en";
  dictionary: ReturnType<typeof getDictionary>;
  tokens: ResolvedStudioTokens;
  latinFont: string;
  uiFont: string;
}) {
  const {
    ctx,
    rect,
    side,
    player,
    badgeImg,
    alignedFixtures,
    headerTitle,
    isDarkCard,
    isSplit,
    isSquare,
    isWide,
    isRtl,
    graphicLocale,
    dictionary,
    tokens,
    latinFont,
    uiFont,
  } = params;

  const cardRadius = isSquare ? 20 : 24;
  const accentColor =
    side === "a"
      ? isDarkCard
        ? tokens.pitch
        : tokens.pitchStrong
      : isDarkCard
        ? tokens.skyBright
        : tokens.action;

  // Elevated card shell matching Statistics Card
  ctx.save();
  drawRoundedRect(ctx, rect.x, rect.y, rect.width, rect.height, cardRadius);
  if (isDarkCard) {
    ctx.fillStyle = tokenWithAlpha(tokens.navyDeep, 0.78);
    ctx.fill();
    ctx.strokeStyle = tokenWithAlpha(tokens.white, 0.16);
    ctx.lineWidth = 2;
    ctx.stroke();
  } else {
    ctx.shadowColor = tokenWithAlpha(tokens.navyDeep, 0.08);
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 8;
    ctx.fillStyle = isSplit
      ? tokens.white
      : tokenWithAlpha(tokens.white, 0.92);
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.strokeStyle = tokens.slate200;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  ctx.restore();

  const padX = isWide ? 18 : 14;
  const padY = isSquare ? 14 : isWide ? 16 : 18;
  const innerW = rect.width - padX * 2;
  const headerH = isSquare ? 52 : isWide ? 54 : 60;

  // Column Header: Line 1 = `[Dot + Crest + Player Name]`, Line 2 = `Next 5 Fixtures`
  const nameLineY = rect.y + padY + Math.round(headerH * 0.3);
  const subLineY = rect.y + padY + Math.round(headerH * 0.74);

  const badgeSz = isSquare ? 20 : 22;
  const dotR = 5;
  const pName = resolveStudioPlayerName(player, graphicLocale);

  ctx.save();
  ctx.direction = "ltr";
  const nameFontSize = isWide ? 19 : 16;
  ctx.font = fontSpec(800, nameFontSize, latinFont);
  const maxNameW = Math.max(60, innerW - dotR * 2 - (badgeImg ? badgeSz + 12 : 6) - 8);
  const fittedName = fitCanvasText(ctx, pName, maxNameW);
  const measuredNameW = ctx.measureText(fittedName).width;
  const rowTotalW =
    dotR * 2 + 7 + (badgeImg ? badgeSz + 6 : 0) + measuredNameW;
  let cx = rect.x + (rect.width - rowTotalW) / 2;

  ctx.fillStyle = accentColor;
  ctx.beginPath();
  ctx.arc(cx + dotR, nameLineY, dotR, 0, Math.PI * 2);
  ctx.fill();
  cx += dotR * 2 + 7;

  if (badgeImg) {
    ctx.drawImage(badgeImg, cx, nameLineY - badgeSz / 2, badgeSz, badgeSz);
    cx += badgeSz + 6;
  }

  ctx.fillStyle = isDarkCard ? tokens.white : tokens.navyDeep;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(fittedName, cx, nameLineY + 1);

  // Subtle subtitle (`Next 5 Fixtures` / `أقرب 5 مباريات`)
  ctx.direction = isRtl ? "rtl" : "ltr";
  ctx.font = fontSpec(700, isSquare ? 12 : 13, uiFont);
  ctx.fillStyle = isDarkCard
    ? tokenWithAlpha(tokens.white, 0.62)
    : tokens.slate500;
  ctx.textAlign = "center";
  ctx.fillText(
    fitCanvasText(ctx, headerTitle, innerW),
    rect.x + rect.width / 2,
    subLineY
  );

  // Header bottom hairline
  const listTop = rect.y + padY + headerH + 8;
  ctx.fillStyle = isDarkCard
    ? tokenWithAlpha(tokens.white, 0.12)
    : tokens.slate200;
  ctx.fillRect(rect.x + padX, listTop - 6, innerW, 1.5);
  ctx.restore();

  // Vertical GW Match Cards
  const count = alignedFixtures.length;
  if (count === 0) return;

  const listBottom = rect.y + rect.height - padY;
  const availH = listBottom - listTop;
  const rowGap = isSquare ? 8 : isWide ? 10 : 12;
  const rawRowH = Math.floor((availH - rowGap * (count - 1)) / count);
  const maxRowH = isWide ? 96 : isSquare ? 114 : 136;
  const rowH = Math.min(maxRowH, Math.max(58, rawRowH));
  const totalListH = rowH * count + rowGap * (count - 1);
  const startY = listTop + Math.max(0, Math.floor((availH - totalListH) / 2));

  for (let i = 0; i < count; i++) {
    const col = alignedFixtures[i];
    const rowY = startY + i * (rowH + rowGap);
    const rowFixtures = side === "a" ? col.fixturesA : col.fixturesB;
    const gwLabel = formatFixtureGwLabel(
      col.gameweekId,
      graphicLocale,
      dictionary
    );

    // Subtle inset GW item card
    ctx.save();
    drawRoundedRect(ctx, rect.x + padX, rowY, innerW, rowH, 14);
    ctx.fillStyle = isDarkCard
      ? tokenWithAlpha(tokens.white, 0.06)
      : tokens.canvas;
    ctx.fill();
    ctx.strokeStyle = isDarkCard
      ? tokenWithAlpha(tokens.white, 0.12)
      : tokens.slate200;
    ctx.lineWidth = 1.4;
    ctx.stroke();

    if (isWide) {
      // Widescreen row: `[GW16]` on start + crisp solid FDR pill on end
      const gwZoneW = Math.round(innerW * 0.34);
      const pillW = innerW - gwZoneW - 20;
      const pillH = rowH - 16;
      const gwX = isRtl
        ? rect.x + padX + innerW - 12
        : rect.x + padX + 12;
      const pillX = isRtl
        ? rect.x + padX + 8
        : rect.x + padX + innerW - pillW - 8;

      ctx.direction = isRtl ? "rtl" : "ltr";
      ctx.font = fontSpec(800, 17, uiFont);
      ctx.fillStyle = isDarkCard
        ? tokenWithAlpha(tokens.white, 0.8)
        : tokens.slate700;
      ctx.textAlign = isRtl ? "right" : "left";
      ctx.textBaseline = "middle";
      ctx.fillText(gwLabel, gwX, rowY + rowH / 2 + 1);

      drawFixturePillsInBox({
        ctx,
        x: pillX,
        y: rowY + 8,
        w: pillW,
        h: pillH,
        fixtures: rowFixtures,
        tokens,
        latinFont,
        isDarkCard,
      });
    } else {
      // Vertical formats (4:5, 1:1, 9:16): Stacked crisp `[GW16]` above full-width `[HUL (H)]` solid FDR pill!
      const innerPad = 8;
      const labelH = Math.round(rowH * 0.3);
      const pillH = Math.max(36, rowH - labelH - innerPad - 6);

      ctx.direction = isRtl ? "rtl" : "ltr";
      ctx.font = fontSpec(800, isSquare ? 13 : 15, uiFont);
      ctx.fillStyle = isDarkCard
        ? tokenWithAlpha(tokens.white, 0.78)
        : tokens.slate500;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(
        gwLabel,
        rect.x + rect.width / 2,
        rowY + Math.round(labelH * 0.56)
      );

      drawFixturePillsInBox({
        ctx,
        x: rect.x + padX + innerPad,
        y: rowY + rowH - innerPad - pillH,
        w: innerW - innerPad * 2,
        h: pillH,
        fixtures: rowFixtures,
        tokens,
        latinFont,
        isDarkCard,
      });
    }
    ctx.restore();
  }
}

export async function exportPlayerCompareGraphic(params: {
  state: StudioCompareState;
  playerA: StudioPlayerItem;
  playerB: StudioPlayerItem;
  currentGwId: number | null;
}): Promise<CompareExportResult> {
  const { state, playerA, playerB, currentGwId } = params;
  const tokens = readStudioTokens();
  const dictionary = getDictionary(state.graphicLocale);
  const isRtl = state.graphicLocale === "ar";

  const statIds = resolveEffectiveCompareStats(state, playerA, playerB);
  const statRows = computeCompareStatRows({
    statIds,
    playerA,
    playerB,
    dictionary,
    currentGwId,
  });

  const rolesA = state.showSetPieces
    ? getCompareSetPieceLabels(playerA, dictionary)
    : [];
  const rolesB = state.showSetPieces
    ? getCompareSetPieceLabels(playerB, dictionary)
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

  const isSquare = state.format === "square";
  const isStory = state.format === "story";
  const isSplit = state.surfaceStyle === "split_broadcast";
  const isLightGlass =
    !isSplit && isLightStudioBackground(state.backgroundId);
  const isDarkDataCard = !isSplit && !isLightGlass;
  const hasFlankingFixtures = Boolean(
    layout.fixturesRectStart && layout.fixturesRectEnd && alignedFixtures.length > 0
  );

  // 2x Retina Offscreen Canvas
  const dpr = 2;
  const canvas = document.createElement("canvas");
  canvas.width = layout.canvasWidth * dpr;
  canvas.height = layout.canvasHeight * dpr;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas 2D unavailable"); // i18n-exempt: internal runtime guard
  }
  ctx.scale(dpr, dpr);

  const rootStyles = window.getComputedStyle(document.documentElement);
  const latinFont =
    rootStyles.getPropertyValue("--font-inter").trim() ||
    "Inter, system-ui, sans-serif"; // i18n-exempt: CSS font family fallback
  const arFont =
    rootStyles.getPropertyValue("--font-ibm-plex-arabic").trim() ||
    "IBM Plex Sans Arabic, system-ui, sans-serif"; // i18n-exempt: CSS font family fallback
  const uiFont = isRtl ? `${arFont}, ${latinFont}` : latinFont;

  const bgImgUrl = resolveStudioBackgroundImageUrl(
    state.backgroundId,
    state.customBgUrl
  );
  const [customBgImg, visualA, visualB, badgeA, badgeB] = await Promise.all([
    bgImgUrl ? loadImage(bgImgUrl, false) : Promise.resolve(null),
    loadPlayerVisual({ player: playerA, mode: state.visualMode }),
    loadPlayerVisual({ player: playerB, mode: state.visualMode }),
    loadTeamBadgeImg(playerA.team.code),
    loadTeamBadgeImg(playerB.team.code),
  ]);

  // =========================================================================
  // 1. CANVAS BACKDROP (Split Broadcast Navy+White vs Full Studio Glass)
  // =========================================================================
  if (isSplit) {
    ctx.fillStyle = tokens.canvas;
    ctx.fillRect(0, 0, layout.canvasWidth, layout.canvasHeight);

    drawHeroArenaBackdrop({
      ctx,
      rect: {
        x: 0,
        y: 0,
        width: layout.canvasWidth,
        height: layout.heroBackdropBottom,
      },
      radius: 0,
      state,
      tokens,
      customBgImg,
      isRtl,
    });
    drawAccentSeam({
      ctx,
      x: 0,
      y: layout.heroBackdropBottom - 4,
      width: layout.canvasWidth,
      height: 4,
      tokens,
      isRtl,
    });
  } else {
    drawStudioBackground(
      ctx,
      layout.canvasWidth,
      layout.canvasHeight,
      state.backgroundId,
      tokens,
      customBgImg
    );
  }

  // =========================================================================
  // 2. TOP BRAND HEADER (`[Lion] DOCTOR FPL` | Optional Title | `doctorfpl.com`)
  // =========================================================================
  const headerIsLight = !isSplit && isLightGlass;
  const hdr = layout.headerRect;
  const hdrCy = hdr.y + hdr.height / 2;

  const lionH = isSquare ? 32 : 36;
  const lionW = lionWidthForHeight(lionH);
  const wordmarkSize = isSquare ? 21 : 24;
  ctx.save();
  ctx.direction = "ltr";
  const brandStartX = isRtl ? hdr.x + hdr.width : hdr.x;
  ctx.font = fontSpec(900, wordmarkSize, latinFont);
  const doctorW = ctx.measureText("DOCTOR ").width; // i18n-exempt: brand mark
  const fplW = ctx.measureText("FPL").width; // i18n-exempt: brand mark
  const totalBrandW = lionW + 10 + doctorW + fplW;
  const brandLeftX = isRtl ? brandStartX - totalBrandW : brandStartX;

  drawLionIcon(
    ctx,
    brandLeftX,
    hdrCy - lionH / 2,
    lionH,
    headerIsLight ? tokens.navyDeep : tokens.white,
    tokens.pitch
  );
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = headerIsLight ? tokens.navyDeep : tokens.white;
  ctx.fillText("DOCTOR ", brandLeftX + lionW + 10, hdrCy + 1); // i18n-exempt: brand mark
  ctx.fillStyle = headerIsLight ? tokens.pitchStrong : tokens.pitch;
  ctx.fillText("FPL", brandLeftX + lionW + 10 + doctorW, hdrCy + 1); // i18n-exempt: brand mark
  ctx.restore();

  const domainText = "doctorfpl.com"; // i18n-exempt: brand domain
  ctx.save();
  ctx.direction = "ltr";
  ctx.font = fontSpec(800, isSquare ? 15 : 17, latinFont);
  const domW = Math.round(ctx.measureText(domainText).width + 26);
  const domH = isSquare ? 32 : 36;
  const domX = isRtl ? hdr.x : hdr.x + hdr.width - domW;
  drawRoundedRect(ctx, domX, hdrCy - domH / 2, domW, domH, domH / 2);
  ctx.fillStyle = headerIsLight
    ? tokenWithAlpha(tokens.navyDeep, 0.1)
    : tokenWithAlpha(tokens.white, 0.13);
  ctx.fill();
  ctx.strokeStyle = headerIsLight
    ? tokenWithAlpha(tokens.navyDeep, 0.16)
    : tokenWithAlpha(tokens.white, 0.22);
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.fillStyle = headerIsLight ? tokens.navyDeep : tokens.white;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(domainText, domX + domW / 2, hdrCy + 1);
  ctx.restore();

  if (state.showTitle) {
    const resolvedTitle =
      state.titleText.trim() ||
      resolveCompareDefaultTitle(state.graphicLocale, dictionary, currentGwId);
    const maxTitleW = Math.max(180, hdr.width - totalBrandW - domW - 44);
    ctx.save();
    ctx.direction = isRtl ? "rtl" : "ltr";
    let titleFontSize = isSquare ? 17 : 20;
    ctx.font = fontSpec(800, titleFontSize, uiFont);
    while (
      titleFontSize > 13 &&
      ctx.measureText(resolvedTitle).width + 32 > maxTitleW
    ) {
      titleFontSize -= 1;
      ctx.font = fontSpec(800, titleFontSize, uiFont);
    }
    const fittedTitle = fitCanvasText(ctx, resolvedTitle, maxTitleW - 30);
    const pillW = Math.min(
      maxTitleW,
      Math.round(ctx.measureText(fittedTitle).width + 30)
    );
    const pillH = isSquare ? 34 : 38;
    const pillCx = hdr.x + hdr.width / 2;

    drawRoundedRect(
      ctx,
      pillCx - pillW / 2,
      hdrCy - pillH / 2,
      pillW,
      pillH,
      pillH / 2
    );
    ctx.fillStyle = headerIsLight
      ? tokenWithAlpha(tokens.navyDeep, 0.08)
      : tokenWithAlpha(tokens.white, 0.12);
    ctx.fill();
    ctx.strokeStyle = headerIsLight
      ? tokenWithAlpha(tokens.navyDeep, 0.14)
      : tokenWithAlpha(tokens.white, 0.18);
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.fillStyle = headerIsLight ? tokens.navyDeep : tokens.white;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(fittedTitle, pillCx, hdrCy + 1);
    ctx.restore();
  }

  // =========================================================================
  // 3. HERO VS FACE-OFF STAGE + CENTER HEXAGONAL `VS` EMBLEM
  // =========================================================================
  const sideRectA = isRtl ? layout.heroSideEnd : layout.heroSideStart;
  const sideRectB = isRtl ? layout.heroSideStart : layout.heroSideEnd;

  drawHeroPlayerCard({
    ctx,
    rect: sideRectA,
    side: "a",
    portraitOnLeft: !isRtl,
    player: playerA,
    visualImg: visualA.img,
    visualKind: visualA.kind,
    badgeImg: badgeA,
    availability: resolveCompareAvailability(
      playerA,
      state.showAvailabilityFlags
    ),
    ptsLabel: dictionary.players.card.ptsLabel,
    isSquare,
    isWide: layout.isWide,
    isStory,
    tokens,
    latinFont,
    uiFont,
    isRtl,
    graphicLocale: state.graphicLocale,
  });

  drawHeroPlayerCard({
    ctx,
    rect: sideRectB,
    side: "b",
    portraitOnLeft: isRtl,
    player: playerB,
    visualImg: visualB.img,
    visualKind: visualB.kind,
    badgeImg: badgeB,
    availability: resolveCompareAvailability(
      playerB,
      state.showAvailabilityFlags
    ),
    ptsLabel: dictionary.players.card.ptsLabel,
    isSquare,
    isWide: layout.isWide,
    isStory,
    tokens,
    latinFont,
    uiFont,
    isRtl,
    graphicLocale: state.graphicLocale,
  });

  drawHexVsBadge({
    ctx,
    cx: layout.vsCenter.x,
    cy: layout.vsCenter.y,
    radius: layout.vsCenter.radius,
    tokens,
    latinFont,
    isRtl,
  });

  // =========================================================================
  // 4. OPTIONAL SET-PIECES RIBBON
  // =========================================================================
  if (layout.setPiecesRect) {
    drawSetPiecesRibbon({
      ctx,
      rect: layout.setPiecesRect,
      rolesA,
      rolesB,
      centerLabel: dictionary.players.compare.setPiecesLabel,
      emptyLabel: dictionary.players.compare.noSetPieces,
      isRtl,
      tokens,
      uiFont,
      isSquare,
    });
  }

  // =========================================================================
  // 5. FLANKING VERTICAL UPCOMING FIXTURES COLUMNS (A under A, B under B!)
  // =========================================================================
  if (hasFlankingFixtures && layout.fixturesRectStart && layout.fixturesRectEnd) {
    const fixturesRectA = isRtl
      ? layout.fixturesRectEnd
      : layout.fixturesRectStart;
    const fixturesRectB = isRtl
      ? layout.fixturesRectStart
      : layout.fixturesRectEnd;

    drawVerticalFixturesColumnCard({
      ctx,
      rect: fixturesRectA,
      side: "a",
      player: playerA,
      badgeImg: badgeA,
      alignedFixtures,
      headerTitle: dictionary.players.compare.fixturesTitle,
      isDarkCard: isDarkDataCard,
      isSplit,
      isSquare,
      isWide: layout.isWide,
      isRtl,
      graphicLocale: state.graphicLocale,
      dictionary,
      tokens,
      latinFont,
      uiFont,
    });

    drawVerticalFixturesColumnCard({
      ctx,
      rect: fixturesRectB,
      side: "b",
      player: playerB,
      badgeImg: badgeB,
      alignedFixtures,
      headerTitle: dictionary.players.compare.fixturesTitle,
      isDarkCard: isDarkDataCard,
      isSplit,
      isSquare,
      isWide: layout.isWide,
      isRtl,
      graphicLocale: state.graphicLocale,
      dictionary,
      tokens,
      latinFont,
      uiFont,
    });
  }

  // =========================================================================
  // 6. CENTER HEAD-TO-HEAD STATISTICS SCOREBOARD CARD
  // =========================================================================
  const st = layout.statsRect;
  const cardRadius = isSquare ? 20 : 24;

  ctx.save();
  drawRoundedRect(ctx, st.x, st.y, st.width, st.height, cardRadius);
  if (isDarkDataCard) {
    ctx.fillStyle = tokenWithAlpha(tokens.navyDeep, 0.78);
    ctx.fill();
    ctx.strokeStyle = tokenWithAlpha(tokens.white, 0.16);
    ctx.lineWidth = 2;
    ctx.stroke();
  } else {
    ctx.shadowColor = tokenWithAlpha(tokens.navyDeep, 0.08);
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 8;
    ctx.fillStyle = isSplit
      ? tokens.white
      : tokenWithAlpha(tokens.white, 0.92);
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.strokeStyle = tokens.slate200;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  ctx.restore();

  const isCompactStats = hasFlankingFixtures && !layout.isWide;
  const statsPadX = isCompactStats ? 20 : isSquare ? 24 : 30;
  const statsHeaderY =
    st.y + layout.statsPaddingY + layout.statsHeaderHeight / 2;

  const nameA = resolveStudioPlayerName(playerA, state.graphicLocale);
  const nameB = resolveStudioPlayerName(playerB, state.graphicLocale);
  const legendFontSize = isCompactStats ? 16 : isSquare ? 15 : 18;
  const dotR = 5.5;
  const maxLegendW = Math.round((st.width - statsPadX * 2) * 0.34);

  ctx.save();
  ctx.direction = "ltr";
  ctx.font = fontSpec(800, legendFontSize, latinFont);
  if (isRtl) {
    const dotX = st.x + st.width - statsPadX - dotR;
    ctx.fillStyle = isDarkDataCard ? tokens.pitch : tokens.pitchStrong;
    ctx.beginPath();
    ctx.arc(dotX, statsHeaderY, dotR, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = isDarkDataCard ? tokens.white : tokens.navyDeep;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText(fitCanvasText(ctx, nameA, maxLegendW), dotX - 11, statsHeaderY + 1);
  } else {
    const dotX = st.x + statsPadX + dotR;
    ctx.fillStyle = isDarkDataCard ? tokens.pitch : tokens.pitchStrong;
    ctx.beginPath();
    ctx.arc(dotX, statsHeaderY, dotR, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = isDarkDataCard ? tokens.white : tokens.navyDeep;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(fitCanvasText(ctx, nameA, maxLegendW), dotX + 11, statsHeaderY + 1);
  }

  if (isRtl) {
    const dotX = st.x + statsPadX + dotR;
    ctx.fillStyle = isDarkDataCard ? tokens.skyBright : tokens.action;
    ctx.beginPath();
    ctx.arc(dotX, statsHeaderY, dotR, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = isDarkDataCard ? tokens.white : tokens.navyDeep;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(fitCanvasText(ctx, nameB, maxLegendW), dotX + 11, statsHeaderY + 1);
  } else {
    const dotX = st.x + st.width - statsPadX - dotR;
    ctx.fillStyle = isDarkDataCard ? tokens.skyBright : tokens.action;
    ctx.beginPath();
    ctx.arc(dotX, statsHeaderY, dotR, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = isDarkDataCard ? tokens.white : tokens.navyDeep;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText(fitCanvasText(ctx, nameB, maxLegendW), dotX - 11, statsHeaderY + 1);
  }

  ctx.direction = isRtl ? "rtl" : "ltr";
  ctx.font = fontSpec(800, isCompactStats ? 15 : 17, uiFont);
  ctx.fillStyle = isDarkDataCard
    ? tokenWithAlpha(tokens.white, 0.65)
    : tokens.slate500;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(
    dictionary.players.compare.statsTitle,
    st.x + st.width / 2,
    statsHeaderY + 1
  );
  ctx.restore();

  const rowsAreaTop = st.y + layout.statsPaddingY + layout.statsHeaderHeight;
  const rowsAreaBottom = st.y + st.height - layout.statsPaddingY;
  const totalRowsH = layout.statsRowHeight * statRows.length;
  const firstRowTop =
    rowsAreaTop +
    Math.max(0, Math.floor((rowsAreaBottom - rowsAreaTop - totalRowsH) / 2));

  ctx.save();
  ctx.fillStyle = isDarkDataCard
    ? tokenWithAlpha(tokens.white, 0.12)
    : tokens.slate200;
  ctx.fillRect(st.x + statsPadX, rowsAreaTop - 4, st.width - statsPadX * 2, 1.5);
  ctx.restore();

  const winColorA = isDarkDataCard ? tokens.pitch : tokens.pitchStrong;
  const winColorB = isDarkDataCard ? tokens.skyBright : tokens.action;
  const neutralText = isDarkDataCard
    ? tokenWithAlpha(tokens.white, 0.76)
    : tokens.slate700;
  const neutralBar = isDarkDataCard
    ? tokenWithAlpha(tokens.white, 0.2)
    : tokens.slate300;
  const barTrackBg = isDarkDataCard
    ? tokenWithAlpha(tokens.white, 0.08)
    : tokens.slate100;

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
  const barInnerW = st.width - statsPadX * 2;
  const barLeftX = st.x + statsPadX;

  for (let i = 0; i < statRows.length; i++) {
    const row = statRows[i];
    const rowY = firstRowTop + i * layout.statsRowHeight;
    const textY = rowY + Math.round(layout.statsRowHeight * 0.38);
    const barY = rowY + Math.round(layout.statsRowHeight * 0.7);

    ctx.save();

    // Value A (Start side: Far Right in AR, Far Left in EN)
    ctx.direction = "ltr";
    ctx.font = fontSpec(row.aWins ? 900 : 700, valFontSize, latinFont);
    const valAW = ctx.measureText(row.displayA).width;
    ctx.fillStyle = row.aWins ? winColorA : neutralText;
    ctx.textAlign = isRtl ? "right" : "left";
    ctx.textBaseline = "middle";
    ctx.fillText(
      row.displayA,
      isRtl ? st.x + st.width - statsPadX : st.x + statsPadX,
      textY
    );

    // Value B (End side: Far Left in AR, Far Right in EN)
    ctx.font = fontSpec(row.bWins ? 900 : 700, valFontSize, latinFont);
    const valBW = ctx.measureText(row.displayB).width;
    ctx.fillStyle = row.bWins ? winColorB : neutralText;
    ctx.textAlign = isRtl ? "left" : "right";
    ctx.fillText(
      row.displayB,
      isRtl ? st.x + statsPadX : st.x + st.width - statsPadX,
      textY
    );

    // Center Stat Label with guaranteed collision-free shrink-to-fit clearance
    const symmetricSideClearance = Math.max(valAW, valBW) + 16;
    const maxLabelW = Math.max(96, barInnerW - symmetricSideClearance * 2);
    ctx.direction = isRtl ? "rtl" : "ltr";
    ctx.fillStyle = isDarkDataCard
      ? tokenWithAlpha(tokens.white, 0.78)
      : tokens.slate500;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    drawShrinkToFitText(
      ctx,
      row.label,
      st.x + st.width / 2,
      textY,
      maxLabelW,
      labelFontSize,
      12,
      700,
      uiFont
    );

    // Tug-of-War Progress Bar (RTL mirrors A -> right, B -> left!)
    drawRoundedRect(ctx, barLeftX, barY, barInnerW, barH, barH / 2);
    ctx.fillStyle = barTrackBg;
    ctx.fill();

    ctx.save();
    drawRoundedRect(ctx, barLeftX, barY, barInnerW, barH, barH / 2);
    ctx.clip();

    const dividerW = 4;
    const usableW = barInnerW - dividerW;
    const widthA = Math.round((usableW * row.pctA) / 100);
    const widthB = usableW - widthA;

    if (isRtl) {
      ctx.fillStyle = row.bWins ? winColorB : neutralBar;
      ctx.fillRect(barLeftX, barY, widthB, barH);
      ctx.fillStyle = row.aWins ? winColorA : neutralBar;
      ctx.fillRect(barLeftX + widthB + dividerW, barY, widthA, barH);
    } else {
      ctx.fillStyle = row.aWins ? winColorA : neutralBar;
      ctx.fillRect(barLeftX, barY, widthA, barH);
      ctx.fillStyle = row.bWins ? winColorB : neutralBar;
      ctx.fillRect(barLeftX + widthA + dividerW, barY, widthB, barH);
    }
    ctx.restore();

    if (i < statRows.length - 1) {
      ctx.fillStyle = isDarkDataCard
        ? tokenWithAlpha(tokens.white, 0.08)
        : tokens.slate100;
      ctx.fillRect(barLeftX, rowY + layout.statsRowHeight - 1, barInnerW, 1);
    }
    ctx.restore();
  }

  // =========================================================================
  // 7. CLEAN BRAND FOOTER BAR (Proportionally scaled Lion beside DOCTOR FPL)
  // =========================================================================
  const ft = layout.footerRect;
  const ftCy = ft.y + ft.height / 2;
  const footerLightBg = isSplit || isLightGlass;
  const ftLionH = isSquare ? 22 : 25;
  const ftLionW = lionWidthForHeight(ftLionH);
  const ftFontSize = isSquare ? 15 : 17;

  ctx.save();
  ctx.direction = "ltr";
  ctx.font = fontSpec(800, ftFontSize, latinFont);
  const brandLabel = "DOCTOR FPL"; // i18n-exempt: brand mark
  const sepText = "  •  "; // i18n-exempt: visual separator
  const domainLabel = "doctorfpl.com"; // i18n-exempt: brand domain
  const wBrand = ctx.measureText(brandLabel).width;
  const wSep = ctx.measureText(sepText).width;
  const wDom = ctx.measureText(domainLabel).width;
  const totalFtW = ftLionW + 8 + wBrand + wSep + wDom;
  let fx = ft.x + (ft.width - totalFtW) / 2;

  drawLionIcon(
    ctx,
    fx,
    ftCy - ftLionH / 2,
    ftLionH,
    footerLightBg ? tokens.navyDeep : tokens.white,
    footerLightBg ? tokens.pitchStrong : tokens.pitch
  );
  fx += ftLionW + 8;

  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = footerLightBg ? tokens.navyDeep : tokens.white;
  ctx.fillText(brandLabel, fx, ftCy + 1);
  fx += wBrand;

  ctx.fillStyle = footerLightBg
    ? tokens.slate500
    : tokenWithAlpha(tokens.white, 0.55);
  ctx.fillText(sepText, fx, ftCy + 1);
  fx += wSep;

  ctx.fillStyle = footerLightBg ? tokens.pitchStrong : tokens.pitch;
  ctx.fillText(domainLabel, fx, ftCy + 1);
  ctx.restore();

  // =========================================================================
  // 8. ENCODE PNG BLOB & RETURN
  // =========================================================================
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((out) => {
      if (out) resolve(out);
      else reject(new Error("PNG export failed")); // i18n-exempt: internal runtime guard
    }, "image/png");
  });

  const dataUrl = canvas.toDataURL("image/png");
  const slugify = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
  const filename = `doctorfpl-compare-${slugify(playerA.webName) || "a"}-vs-${slugify(playerB.webName) || "b"}-${state.format}.png`;

  return { blob, dataUrl, filename };
}
