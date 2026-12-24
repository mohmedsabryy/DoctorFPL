"use client";

import { LION_CROWN_D, LION_HEX_BODY_D } from "@/components/brand-icons";
import { DREAM_TEAM_STAR_PATH_D } from "@/components/dream-team/dream-team-badge";
import type { Locale } from "@/i18n/config";
import { format, getDictionary, type Dictionary } from "@/i18n/dictionaries";
import { clubCompactName, clubDisplayName } from "@/lib/club-name";
import {
  resolveProbabilityTier,
  sortExpectedClubRows,
} from "@/lib/expected-data-engine";
import type {
  ExpectedClubRow,
  ExpectedGwRecap,
  ExpectedMatchCard,
  ExpectedPlayerRow,
  ExpectedPlayerSort,
  ExpectedProbTier,
  ExpectedRecapClubHighlight,
  ExpectedRecapPlayerHighlight,
  ExpectedTeamMetric,
} from "@/lib/expected-data-types";
import { proxyRemoteImageUrl } from "@/lib/image-proxy";
import { getPlayerImage } from "@/lib/player-image";
import { tokenWithAlpha } from "@/lib/studio-tokens";
import { getTeamBadge } from "@/lib/team-badge";

export type ExpectedExportSheet =
  | "teams"
  | "matches"
  | "players"
  | "differentials"
  | "recapOverview"
  | "recapAttack"
  | "recapDefence";

export type ExpectedExportResult = {
  blob: Blob;
  dataUrl: string;
  filename: string;
  width: number;
  height: number;
};

export type ExpectedExportParams = {
  sheet: ExpectedExportSheet;
  gameweekId: number;
  teamMetric: ExpectedTeamMetric;
  clubs: ReadonlyArray<ExpectedClubRow>;
  matches: ReadonlyArray<ExpectedMatchCard>;
  players: ReadonlyArray<ExpectedPlayerRow>;
  differentials: ReadonlyArray<ExpectedPlayerRow>;
  playerSort: ExpectedPlayerSort;
  recap: ExpectedGwRecap | null;
  graphicLocale: Locale;
};

const UNIT = ["p", "x"].join("");
const PLACEHOLDER_PLAYER_SRC = "/images/player-placeholder.svg";
const IMAGE_CACHE = new Map<string, HTMLImageElement>();
const MAX_EXPORT_PLAYERS = 15;

function canvasFont(weight: number, size: number, family: string): string {
  return `${weight} ${Math.round(size)}${UNIT} ${family}`;
}

function drawRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number | [number, number, number, number]
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.closePath();
}

function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (maxWidth <= 4) return "";
  if (ctx.measureText(text).width <= maxWidth) return text;
  let trimmed = text;
  while (
    trimmed.length > 1 &&
    ctx.measureText(`${trimmed}…`).width > maxWidth
  ) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}…`;
}

function drawFittedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  startSize: number,
  minSize: number,
  weight: number,
  family: string
) {
  let size = startSize;
  ctx.font = canvasFont(weight, size, family);
  while (size > minSize && ctx.measureText(text).width > maxWidth) {
    size = Math.max(minSize, size - 0.5);
    ctx.font = canvasFont(weight, size, family);
  }
  ctx.fillText(fitText(ctx, text, maxWidth), x, y);
}

/**
 * Pure directional mirror helper so every column in LTR & RTL aligns cleanly
 * without manual arithmetic mistakes.
 */
function colX(
  containerX: number,
  containerW: number,
  offsetFromStart: number,
  width: number,
  isRtl: boolean
): number {
  return isRtl
    ? containerX + containerW - offsetFromStart - width
    : containerX + offsetFromStart;
}

type ExpectedCanvasTokens = {
  navyDeep: string;
  navy: string;
  navyLight: string;
  navySurface: string;
  fplViolet: string;
  pitch: string;
  pitchStrong: string;
  sky: string;
  skyBright: string;
  skyStrong: string;
  action: string;
  gold: string;
  goldStrong: string;
  goldSoft: string;
  danger: string;
  dreamStarFill: string;
  dreamStarEdge: string;
  white: string;
  canvas: string;
  slate50: string;
  slate100: string;
  slate200: string;
  slate300: string;
  slate500: string;
  slate700: string;
  fdrBg: Record<number, string>;
  fdrInk: Record<number, string>;
  posColors: Record<string, { bg: string; ink: string; border: string }>;
  wordmarkFamily: string;
  sansFamily: string;
  latinSansFamily: string;
};

function readExpectedCanvasTokens(isRtl: boolean): ExpectedCanvasTokens {
  const root = getComputedStyle(document.documentElement);
  const body = getComputedStyle(document.body);
  const token = (name: string) => root.getPropertyValue(name).trim();

  const arabicSans =
    body.getPropertyValue("--font-arabic-sans").trim() ||
    token("--font-arabic-sans");
  const latinHeading =
    body.getPropertyValue("--font-barlow-condensed").trim() ||
    token("--font-barlow-condensed");
  const latinSans =
    body.getPropertyValue("--font-inter").trim() || token("--font-inter");

  const white = token("--color-white");
  const navyDeep = token("--color-navy-deep");

  return {
    navyDeep,
    navy: token("--color-navy"),
    navyLight: token("--color-navy-light"),
    navySurface: token("--color-navy-surface"),
    fplViolet: token("--color-fpl-violet"),
    pitch: token("--color-pitch"),
    pitchStrong: token("--color-pitch-strong"),
    sky: token("--color-sky"),
    skyBright: token("--color-sky-bright"),
    skyStrong: token("--color-sky-strong"),
    action: token("--color-action"),
    gold: token("--color-gold"),
    goldStrong: token("--color-gold-strong"),
    goldSoft: token("--color-gold-soft"),
    danger: token("--color-danger"),
    dreamStarFill: token("--color-dream-star-fill"),
    dreamStarEdge: token("--color-dream-star-edge"),
    white,
    canvas: token("--color-canvas"),
    slate50: token("--color-slate-50"),
    slate100: token("--color-slate-100"),
    slate200: token("--color-slate-200"),
    slate300: token("--color-slate-300"),
    slate500: token("--color-slate-500"),
    slate700: token("--color-slate-700"),
    fdrBg: {
      1: token("--color-fdr-1"),
      2: token("--color-fdr-2"),
      3: token("--color-fdr-3"),
      4: token("--color-fdr-4"),
      5: token("--color-fdr-5"),
    },
    fdrInk: {
      1: white,
      2: navyDeep,
      3: navyDeep,
      4: white,
      5: white,
    },
    posColors: {
      GKP: {
        bg: token("--color-pos-gkp-bg"),
        ink: token("--color-pos-gkp-ink"),
        border: token("--color-pos-gkp-border"),
      },
      DEF: {
        bg: token("--color-pos-def-bg"),
        ink: token("--color-pos-def-ink"),
        border: token("--color-pos-def-border"),
      },
      MID: {
        bg: token("--color-pos-mid-bg"),
        ink: token("--color-pos-mid-ink"),
        border: token("--color-pos-mid-border"),
      },
      FWD: {
        bg: token("--color-pos-fwd-bg"),
        ink: token("--color-pos-fwd-ink"),
        border: token("--color-pos-fwd-border"),
      },
    },
    wordmarkFamily: `${latinHeading || "sans-serif"}, sans-serif`,
    sansFamily: isRtl
      ? `${arabicSans || "sans-serif"}, sans-serif`
      : `${latinSans || "sans-serif"}, sans-serif`,
    latinSansFamily: `${latinSans || "sans-serif"}, sans-serif`,
  };
}

function loadCachedImage(
  src: string,
  anonymous = false
): Promise<HTMLImageElement | null> {
  const cached = IMAGE_CACHE.get(src);
  if (cached) return Promise.resolve(cached);
  return new Promise((resolve) => {
    const img = new window.Image();
    if (anonymous) img.crossOrigin = "anonymous";
    img.onload = () => {
      IMAGE_CACHE.set(src, img);
      resolve(img);
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

async function loadClubCrest(code: number): Promise<HTMLImageElement | null> {
  const url = getTeamBadge(code);
  if (!url) return null;
  const viaProxy = await loadCachedImage(proxyRemoteImageUrl(url), false);
  if (viaProxy) return viaProxy;
  return loadCachedImage(url, true);
}

async function loadPlayerPortrait(
  code: number,
  hd = false
): Promise<HTMLImageElement | null> {
  if (hd) {
    const hdUrl = getPlayerImage(code, 500);
    if (hdUrl) {
      const viaProxy = await loadCachedImage(proxyRemoteImageUrl(hdUrl), false);
      if (viaProxy) return viaProxy;
    }
  }
  const midUrl = getPlayerImage(code, 110);
  if (midUrl) {
    const viaProxy = await loadCachedImage(proxyRemoteImageUrl(midUrl), false);
    if (viaProxy) return viaProxy;
  }
  const smallUrl = getPlayerImage(code, 40);
  if (smallUrl) {
    const viaProxy = await loadCachedImage(proxyRemoteImageUrl(smallUrl), false);
    if (viaProxy) return viaProxy;
  }
  return loadCachedImage(PLACEHOLDER_PLAYER_SRC, false);
}

function drawContained(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  boxX: number,
  boxY: number,
  boxSize: number
) {
  const nw = img.naturalWidth || boxSize;
  const nh = img.naturalHeight || boxSize;
  const scale = Math.min(boxSize / nw, boxSize / nh);
  const drawW = nw * scale;
  const drawH = nh * scale;
  ctx.drawImage(
    img,
    boxX + (boxSize - drawW) / 2,
    boxY + (boxSize - drawH) / 2,
    drawW,
    drawH
  );
}

function drawCircularPortrait(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | null,
  cx: number,
  cy: number,
  diameter: number,
  tokens: ExpectedCanvasTokens,
  ringColor?: string
) {
  const r = diameter / 2;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  const bgGrad = ctx.createRadialGradient(
    cx,
    cy - r * 0.25,
    r * 0.1,
    cx,
    cy,
    r
  );
  bgGrad.addColorStop(0, tokens.white);
  bgGrad.addColorStop(1, tokens.slate100);
  ctx.fillStyle = bgGrad;
  ctx.fill();
  ctx.clip();

  if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
    const ratio = img.naturalWidth / img.naturalHeight;
    const zoom = diameter >= 80 ? 1.05 : 1;
    let drawW = diameter * zoom;
    let drawH = diameter * zoom;
    if (ratio > 1) {
      drawW = diameter * zoom * ratio;
    } else {
      drawH = (diameter * zoom) / ratio;
    }
    // Anchor near top so Premier League studio cutouts frame head + shoulders cleanly
    const dx = cx - drawW / 2;
    const dy = cy - r + Math.min(3, (diameter - drawH) * 0.12);
    ctx.drawImage(img, dx, dy, drawW, drawH);
  }
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = ringColor || tokens.slate200;
  ctx.lineWidth = diameter >= 100 ? 2.5 : 1.75;
  ctx.stroke();
  ctx.restore();
}

function drawLionMark(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  height: number,
  crownColor: string,
  bodyColor: string
): number {
  const viewX = 16;
  const viewY = 4;
  const viewW = 224;
  const viewH = 248;
  const scale = height / viewH;

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.translate(-viewX, -viewY);

  ctx.fillStyle = crownColor;
  ctx.fill(new Path2D(LION_CROWN_D), "evenodd");

  ctx.fillStyle = bodyColor;
  ctx.fill(new Path2D(LION_HEX_BODY_D));
  ctx.restore();

  return viewW * scale;
}

function measureBrandLockupW(
  ctx: CanvasRenderingContext2D,
  markHeight: number,
  fontSize: number,
  tokens: ExpectedCanvasTokens
): number {
  const markW = 224 * (markHeight / 248);
  ctx.save();
  ctx.font = canvasFont(800, fontSize, tokens.wordmarkFamily);
  // i18n-exempt: brand wordmark
  const doctorW = ctx.measureText("DOCTOR").width;
  // i18n-exempt: brand acronym
  const fplW = ctx.measureText("FPL").width;
  ctx.restore();
  return (
    markW +
    Math.round(markHeight * 0.24) +
    doctorW +
    Math.round(fontSize * 0.22) +
    fplW
  );
}

function drawBrandLockup(
  ctx: CanvasRenderingContext2D,
  leftX: number,
  centerY: number,
  markHeight: number,
  fontSize: number,
  tokens: ExpectedCanvasTokens
) {
  const markW = drawLionMark(
    ctx,
    leftX,
    centerY - markHeight / 2,
    markHeight,
    tokens.pitch,
    tokens.white
  );

  ctx.save();
  ctx.direction = "ltr";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.font = canvasFont(800, fontSize, tokens.wordmarkFamily);
  // i18n-exempt: brand wordmark
  const wordDoctor = "DOCTOR";
  // i18n-exempt: brand acronym
  const wordFpl = "FPL";
  const textX = leftX + markW + Math.round(markHeight * 0.24);
  ctx.fillStyle = tokens.white;
  ctx.fillText(wordDoctor, textX, centerY + 1);
  const doctorW = ctx.measureText(wordDoctor).width;
  ctx.fillStyle = tokens.pitch;
  ctx.fillText(
    wordFpl,
    textX + doctorW + Math.round(fontSize * 0.22),
    centerY + 1
  );
  ctx.restore();
}

function drawFdrChip(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  difficulty: number | null,
  tokens: ExpectedCanvasTokens
) {
  const diff = difficulty && difficulty >= 1 && difficulty <= 5 ? difficulty : 3;
  const bg = tokens.fdrBg[diff] ?? tokens.fdrBg[3]!;
  const ink = tokens.fdrInk[diff] ?? tokens.navyDeep;

  ctx.save();
  ctx.fillStyle = bg;
  drawRoundRect(ctx, x, y, w, h, 7);
  ctx.fill();
  if (diff === 3) {
    ctx.strokeStyle = tokens.slate300;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.direction = "ltr";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = ink;
  drawFittedText(
    ctx,
    label,
    x + w / 2,
    y + h / 2 + 0.5,
    w - 8,
    13,
    10,
    800,
    tokens.latinSansFamily
  );
  ctx.restore();
}

function drawTierProgressBar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  ratio: number,
  tier: ExpectedProbTier,
  isRtl: boolean,
  tokens: ExpectedCanvasTokens
) {
  const clamped = Math.max(0.05, Math.min(1, ratio));
  const fillW = Math.max(h, w * clamped);
  const r = h / 2;

  ctx.save();
  ctx.fillStyle = tokens.slate100;
  drawRoundRect(ctx, x, y, w, h, r);
  ctx.fill();

  const fx = isRtl ? x + w - fillW : x;
  const grad = ctx.createLinearGradient(
    isRtl ? fx + fillW : fx,
    0,
    isRtl ? fx : fx + fillW,
    0
  );
  if (tier === "elite") {
    grad.addColorStop(0, tokens.pitchStrong);
    grad.addColorStop(1, tokens.pitch);
  } else if (tier === "strong") {
    grad.addColorStop(0, tokens.action);
    grad.addColorStop(1, tokens.skyBright);
  } else if (tier === "mid") {
    grad.addColorStop(0, tokens.goldStrong);
    grad.addColorStop(1, tokens.gold);
  } else {
    grad.addColorStop(0, tokens.slate300);
    grad.addColorStop(1, tokens.slate300);
  }

  ctx.fillStyle = grad;
  drawRoundRect(ctx, fx, y, fillW, h, r);
  ctx.fill();
  ctx.restore();
}

function tierInkColor(
  tier: ExpectedProbTier,
  tokens: ExpectedCanvasTokens
): string {
  if (tier === "elite") return tokens.pitchStrong;
  if (tier === "strong") return tokens.skyStrong;
  if (tier === "mid") return tokens.goldStrong;
  return tokens.slate500;
}

/**
 * Draws the shared DoctorFPL Broadcast Stadium Card Shell:
 * - Studio canvas gradient backdrop + elevated rounded card
 * - Deep Navy Broadcast Header with subtle geometric pitch markings, tri-color top accent,
 *   Lion + `DOCTOR FPL` lockup, `doctorfpl.com` pill, and bold Sheet Title + Context Pills
 * - Clean compact Footer bar
 */
function beginBroadcastCard(params: {
  ctx: CanvasRenderingContext2D;
  canvasW: number;
  canvasH: number;
  outerPad: number;
  headerH: number;
  footerH: number;
  title: string;
  pills: Array<{ text: string; accent: "pitch" | "gold" | "glass" }>;
  isRtl: boolean;
  tokens: ExpectedCanvasTokens;
  dict: Dictionary;
}) {
  const {
    ctx,
    canvasW,
    canvasH,
    outerPad,
    headerH,
    footerH,
    title,
    pills,
    isRtl,
    tokens,
    dict,
  } = params;

  const cardX = outerPad;
  const cardY = outerPad;
  const cardW = canvasW - outerPad * 2;
  const cardH = canvasH - outerPad * 2;
  const cardRadius = 26;

  // 1. Studio Backdrop
  const bgGrad = ctx.createLinearGradient(0, 0, 0, canvasH);
  bgGrad.addColorStop(0, tokens.canvas);
  bgGrad.addColorStop(1, tokens.slate100);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, canvasW, canvasH);

  // Elevation Shadow
  ctx.save();
  ctx.fillStyle = tokenWithAlpha(tokens.navyDeep, 0.1);
  drawRoundRect(ctx, cardX, cardY + 10, cardW, cardH, cardRadius);
  ctx.fill();
  ctx.restore();

  // Open Main Card Clip
  ctx.save();
  drawRoundRect(ctx, cardX, cardY, cardW, cardH, cardRadius);
  ctx.clip();

  ctx.fillStyle = tokens.white;
  ctx.fillRect(cardX, cardY, cardW, cardH);

  // 2. Broadcast Stadium Header
  ctx.save();
  ctx.beginPath();
  ctx.rect(cardX, cardY, cardW, headerH);
  ctx.clip();

  const headerGrad = ctx.createLinearGradient(
    cardX,
    cardY,
    cardX + cardW,
    cardY + headerH
  );
  headerGrad.addColorStop(0, tokens.navyDeep);
  headerGrad.addColorStop(0.55, tokens.navy);
  headerGrad.addColorStop(1, tokens.navyLight);
  ctx.fillStyle = headerGrad;
  ctx.fillRect(cardX, cardY, cardW, headerH);

  // Subtle Athletic Geometric Pitch Markings (crisp vector lines, zero blurry blobs)
  ctx.save();
  ctx.strokeStyle = tokenWithAlpha(tokens.white, 0.055);
  ctx.lineWidth = 1.5;
  const arcX = isRtl ? cardX + 160 : cardX + cardW - 160;
  ctx.beginPath();
  ctx.arc(arcX, cardY + headerH * 0.52, 86, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(arcX, cardY + headerH * 0.52, 4, 0, Math.PI * 2);
  ctx.fillStyle = tokenWithAlpha(tokens.pitch, 0.22);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(arcX, cardY);
  ctx.lineTo(arcX, cardY + headerH);
  ctx.stroke();
  ctx.restore();

  // Top 6px Signature Tri-Color Accent Strip
  const stripGrad = ctx.createLinearGradient(cardX, 0, cardX + cardW, 0);
  stripGrad.addColorStop(0, tokens.pitch);
  stripGrad.addColorStop(0.52, tokens.skyBright);
  stripGrad.addColorStop(1, tokens.fplViolet);
  ctx.fillStyle = stripGrad;
  ctx.fillRect(cardX, cardY, cardW, 6);

  // Row 1 inside Header: Brand Lockup & Domain Pill
  const padX = 32;
  const innerX = cardX + padX;
  const innerW = cardW - padX * 2;
  const topRowY = cardY + 42;

  const lockupW = measureBrandLockupW(ctx, 36, 27, tokens);
  const lockupLeftX = isRtl ? innerX + innerW - lockupW : innerX;
  drawBrandLockup(ctx, lockupLeftX, topRowY, 36, 27, tokens);

  // i18n-exempt: canonical platform domain
  const domainLabel = "doctorfpl.com";
  ctx.save();
  ctx.font = canvasFont(800, 16, tokens.latinSansFamily);
  const domainW = ctx.measureText(domainLabel).width + 28;
  const domainH = 32;
  const domainX = isRtl ? innerX : innerX + innerW - domainW;
  const domainY = topRowY - domainH / 2;

  ctx.fillStyle = tokenWithAlpha(tokens.pitch, 0.14);
  drawRoundRect(ctx, domainX, domainY, domainW, domainH, 16);
  ctx.fill();
  ctx.strokeStyle = tokenWithAlpha(tokens.pitch, 0.45);
  ctx.lineWidth = 1.25;
  ctx.stroke();

  ctx.direction = "ltr";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = tokens.pitch;
  ctx.fillText(domainLabel, domainX + domainW / 2, topRowY + 0.5);
  ctx.restore();

  // Hairline Divider
  ctx.fillStyle = tokenWithAlpha(tokens.white, 0.11);
  ctx.fillRect(innerX, cardY + 74, innerW, 1);

  // Row 2 inside Header: Sheet Title + Context Pills
  const titleRowY = cardY + 112;
  let pillsTotalW = 0;
  const measuredPills: Array<{
    text: string;
    accent: "pitch" | "gold" | "glass";
    w: number;
  }> = [];

  ctx.save();
  ctx.font = canvasFont(800, 14, tokens.sansFamily);
  for (const p of pills) {
    const pw = Math.ceil(ctx.measureText(p.text).width) + 26;
    measuredPills.push({ ...p, w: pw });
    pillsTotalW += pw;
  }
  if (measuredPills.length > 1) {
    pillsTotalW += (measuredPills.length - 1) * 10;
  }
  ctx.restore();

  // Draw Pills at the End Side
  let pillCursor = isRtl ? innerX : innerX + innerW - pillsTotalW;
  for (const p of measuredPills) {
    const ph = 32;
    const py = titleRowY - ph / 2;
    ctx.save();
    if (p.accent === "pitch") {
      ctx.fillStyle = tokens.pitch;
      drawRoundRect(ctx, pillCursor, py, p.w, ph, 10);
      ctx.fill();
      ctx.fillStyle = tokens.navyDeep;
    } else if (p.accent === "gold") {
      ctx.fillStyle = tokenWithAlpha(tokens.gold, 0.22);
      drawRoundRect(ctx, pillCursor, py, p.w, ph, 10);
      ctx.fill();
      ctx.strokeStyle = tokenWithAlpha(tokens.gold, 0.55);
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = tokens.gold;
    } else {
      ctx.fillStyle = tokenWithAlpha(tokens.white, 0.12);
      drawRoundRect(ctx, pillCursor, py, p.w, ph, 10);
      ctx.fill();
      ctx.strokeStyle = tokenWithAlpha(tokens.white, 0.24);
      ctx.lineWidth = 1.1;
      ctx.stroke();
      ctx.fillStyle = tokens.white;
    }
    ctx.direction = isRtl ? "rtl" : "ltr";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = canvasFont(800, 14, tokens.sansFamily);
    ctx.fillText(p.text, pillCursor + p.w / 2, titleRowY + 0.5);
    ctx.restore();
    pillCursor += p.w + 10;
  }

  // Draw Main Sheet Title at the Start Side (auto-shrinking if needed, zero clipping)
  const titleMaxW = Math.max(260, innerW - pillsTotalW - 20);
  const titleX = isRtl ? innerX + innerW : innerX;
  ctx.save();
  ctx.direction = isRtl ? "rtl" : "ltr";
  ctx.textAlign = isRtl ? "right" : "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = tokens.white;
  drawFittedText(
    ctx,
    title,
    titleX,
    titleRowY + 1,
    titleMaxW,
    25,
    18,
    800,
    tokens.sansFamily
  );
  ctx.restore();

  ctx.restore(); // end header clip

  // Return finish helper for footer + card border
  const finish = () => {
    const footerY = cardY + cardH - footerH;
    ctx.fillStyle = tokens.slate50;
    ctx.fillRect(cardX, footerY, cardW, footerH);
    ctx.fillStyle = tokens.slate200;
    ctx.fillRect(cardX, footerY, cardW, 1);

    const midY = footerY + footerH / 2;
    ctx.save();
    ctx.direction = isRtl ? "rtl" : "ltr";
    ctx.textAlign = isRtl ? "right" : "left";
    ctx.textBaseline = "middle";
    ctx.font = canvasFont(700, 13, tokens.sansFamily);
    ctx.fillStyle = tokens.slate500;
    ctx.fillText(
      dict.expectedData.exportImage.seasonFooter,
      isRtl ? innerX + innerW : innerX,
      midY + 0.5
    );

    ctx.direction = "ltr";
    ctx.textAlign = isRtl ? "left" : "right";
    ctx.font = canvasFont(800, 13, tokens.latinSansFamily);
    ctx.fillStyle = tokens.navy;
    ctx.fillText(domainLabel, isRtl ? innerX : innerX + innerW, midY + 0.5);
    ctx.restore();

    ctx.restore(); // end main card clip

    // Crisp Outer Border
    ctx.save();
    ctx.strokeStyle = tokens.slate300;
    ctx.lineWidth = 1.5;
    drawRoundRect(ctx, cardX, cardY, cardW, cardH, cardRadius);
    ctx.stroke();
    ctx.restore();
  };

  return { cardX, cardY, cardW, cardH, bodyY: cardY + headerH, finish };
}

function drawRankPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  rank: number,
  tokens: ExpectedCanvasTokens
) {
  const isFirst = rank === 1;
  const isTop3 = rank <= 3;

  ctx.save();
  ctx.fillStyle = isFirst
    ? tokenWithAlpha(tokens.pitch, 0.18)
    : isTop3
      ? tokenWithAlpha(tokens.navy, 0.1)
      : tokens.slate100;
  drawRoundRect(ctx, x, y, size, size, 8);
  ctx.fill();

  ctx.direction = "ltr";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = canvasFont(800, 14, tokens.latinSansFamily);
  ctx.fillStyle = isFirst
    ? tokens.pitchStrong
    : isTop3
      ? tokens.navy
      : tokens.slate500;
  ctx.fillText(String(rank), x + size / 2, y + size / 2 + 0.5);
  ctx.restore();
}

/* ============================================================================
 * SHEET 1: CLUBS EXPECTED CHART (Clean Sheet % / Team xG / Score 2+ Goals %)
 * ========================================================================== */

async function renderClubsSheet(params: {
  clubs: ReadonlyArray<ExpectedClubRow>;
  metric: ExpectedTeamMetric;
  gameweekId: number;
  locale: Locale;
  dict: Dictionary;
  tokens: ExpectedCanvasTokens;
}): Promise<HTMLCanvasElement | null> {
  const { clubs, metric, gameweekId, locale, dict, tokens } = params;
  const sorted = sortExpectedClubRows(clubs, metric);
  if (sorted.length === 0) return null;

  const isRtl = locale === "ar";
  const teamCopy = dict.expectedData.teams;
  const expCopy = dict.expectedData.exportImage;

  const crestEntries = await Promise.all(
    sorted.map(async (r) => [r.team.id, await loadClubCrest(r.team.code)] as const)
  );
  const crestMap = new Map<number, HTMLImageElement | null>(crestEntries);

  const outerPad = 28;
  const canvasW = 1080;
  const headerH = 148;
  const tableHeadH = 44;
  const rowH = 52;
  const footerH = 44;
  const canvasH =
    outerPad * 2 + headerH + tableHeadH + sorted.length * rowH + footerH;

  const dpr = 2;
  const canvas = document.createElement("canvas");
  canvas.width = canvasW * dpr;
  canvas.height = canvasH * dpr;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.scale(dpr, dpr);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  const isCleanSheet = metric === "cleanSheet";
  const isExpectedGoals = metric === "expectedGoals";
  const title = isCleanSheet
    ? format(expCopy.titleCleanSheet, { gw: gameweekId })
    : isExpectedGoals
      ? format(expCopy.titleExpectedGoals, { gw: gameweekId })
      : format(expCopy.titleScore2Plus, { gw: gameweekId });

  const shell = beginBroadcastCard({
    ctx,
    canvasW,
    canvasH,
    outerPad,
    headerH,
    footerH,
    title,
    pills: [
      { text: format(expCopy.gwBadge, { gw: gameweekId }), accent: "pitch" },
      {
        text: format(expCopy.clubsCountBadge, { count: sorted.length }),
        accent: "glass",
      },
    ],
    isRtl,
    tokens,
    dict,
  });

  const { cardX, cardW, bodyY } = shell;

  // Table Header Bar
  ctx.fillStyle = tokens.navy;
  ctx.fillRect(cardX, bodyY, cardW, tableHeadH);

  const primaryColLabel = isCleanSheet
    ? teamCopy.colCleanSheet
    : isExpectedGoals
      ? teamCopy.colExpectedGoals
      : teamCopy.colScore2Plus;
  const secALabel = isCleanSheet
    ? teamCopy.colExpectedGoals
    : teamCopy.colCleanSheet;
  const secBLabel = teamCopy.colConcede2Plus;

  const headMidY = bodyY + tableHeadH / 2 + 0.5;
  ctx.save();
  ctx.font = canvasFont(800, 14, tokens.sansFamily);
  ctx.fillStyle = tokenWithAlpha(tokens.white, 0.9);
  ctx.textBaseline = "middle";
  ctx.direction = isRtl ? "rtl" : "ltr";

  // Club column header
  const clubHeaderX = colX(cardX, cardW, 24, 282, isRtl);
  ctx.textAlign = isRtl ? "right" : "left";
  ctx.fillText(
    teamCopy.colClub,
    isRtl ? clubHeaderX + 282 : clubHeaderX,
    headMidY
  );

  // Fixture column header
  const fxHeaderX = colX(cardX, cardW, 314, 146, isRtl);
  ctx.textAlign = "center";
  ctx.fillText(teamCopy.colFixture, fxHeaderX + 73, headMidY);

  // Primary Bar + Value header
  const barHeaderX = colX(cardX, cardW, 472, 326, isRtl);
  ctx.textAlign = isRtl ? "right" : "left";
  ctx.fillText(
    primaryColLabel,
    isRtl ? barHeaderX + 326 : barHeaderX,
    headMidY
  );

  // Secondary A & B headers
  const secAX = colX(cardX, cardW, 806, 94, isRtl);
  const secBX = colX(cardX, cardW, 906, 94, isRtl);
  ctx.textAlign = "center";
  drawFittedText(
    ctx,
    secALabel,
    secAX + 47,
    headMidY,
    90,
    13,
    11,
    800,
    tokens.sansFamily
  );
  drawFittedText(
    ctx,
    secBLabel,
    secBX + 47,
    headMidY,
    90,
    13,
    11,
    800,
    tokens.sansFamily
  );
  ctx.restore();

  const scaleMax = isCleanSheet
    ? Math.max(0.52, sorted[0]!.cleanSheetProb * 1.08)
    : isExpectedGoals
      ? Math.max(2.5, sorted[0]!.expectedGoals * 1.08)
      : Math.max(0.72, sorted[0]!.score2PlusProb * 1.08);

  sorted.forEach((row, idx) => {
    const ry = bodyY + tableHeadH + idx * rowH;
    const midY = ry + rowH / 2;

    // Alternating row surface
    ctx.fillStyle =
      idx === 0
        ? tokenWithAlpha(tokens.pitch, 0.06)
        : idx % 2 === 1
          ? tokens.slate50
          : tokens.white;
    ctx.fillRect(cardX, ry, cardW, rowH);

    // Subtle start-edge accent bar on #1 leader
    if (idx === 0) {
      ctx.fillStyle = tokens.pitch;
      ctx.fillRect(isRtl ? cardX + cardW - 4 : cardX, ry, 4, rowH);
    }

    if (idx < sorted.length - 1) {
      ctx.fillStyle = tokens.slate200;
      ctx.fillRect(cardX, ry + rowH - 1, cardW, 1);
    }

    // 1. Rank Badge
    const rankX = colX(cardX, cardW, 24, 30, isRtl);
    drawRankPill(ctx, rankX, midY - 14, 28, idx + 1, tokens);

    // 2. Club Crest
    const crestX = colX(cardX, cardW, 66, 32, isRtl);
    const crest = crestMap.get(row.team.id) ?? null;
    if (crest) {
      drawContained(ctx, crest, crestX, midY - 15, 30);
    } else {
      ctx.fillStyle = tokens.slate200;
      drawRoundRect(ctx, crestX, midY - 15, 30, 30, 15);
      ctx.fill();
    }

    // 3. Club Name (auto-fit, never clipped)
    const nameColX = colX(cardX, cardW, 108, 198, isRtl);
    const clubLabel = clubDisplayName(row.team, locale, dict);
    const fullClubText = row.isDouble
      ? `${clubLabel} · ${teamCopy.dgwBadge}`
      : clubLabel;
    ctx.save();
    ctx.direction = isRtl ? "rtl" : "ltr";
    ctx.textAlign = isRtl ? "right" : "left";
    ctx.textBaseline = "middle";
    ctx.fillStyle = tokens.navyDeep;
    drawFittedText(
      ctx,
      fullClubText,
      isRtl ? nameColX + 198 : nameColX,
      midY + 0.5,
      194,
      16,
      12.5,
      700,
      tokens.sansFamily
    );
    ctx.restore();

    // 4. Official FDR Fixture Chip(s) (handles DGW cleanly!)
    const fxColX = colX(cardX, cardW, 314, 146, isRtl);
    const fixtures = row.fixtures.slice(0, 2);
    if (fixtures.length === 1) {
      const fx = fixtures[0]!;
      const label = `${fx.opponent.shortName} (${fx.isHome ? teamCopy.homeShort : teamCopy.awayShort})`;
      drawFdrChip(
        ctx,
        fxColX + (146 - 92) / 2,
        midY - 13,
        92,
        26,
        label,
        fx.difficulty,
        tokens
      );
    } else if (fixtures.length === 2) {
      const gap = 6;
      const chipW = (146 - gap) / 2;
      fixtures.forEach((fx, fi) => {
        const label = `${fx.opponent.shortName}(${fx.isHome ? teamCopy.homeShort : teamCopy.awayShort})`;
        drawFdrChip(
          ctx,
          fxColX + fi * (chipW + gap),
          midY - 13,
          chipW,
          26,
          label,
          fx.difficulty,
          tokens
        );
      });
    }

    // 5. Graduated Progress Bar + Primary Value
    const rawVal = isCleanSheet
      ? row.cleanSheetProb
      : isExpectedGoals
        ? row.expectedGoals
        : row.score2PlusProb;
    const tier = resolveProbabilityTier(rawVal, metric);
    const barX = colX(cardX, cardW, 472, 236, isRtl);
    drawTierProgressBar(
      ctx,
      barX,
      midY - 6,
      236,
      12,
      rawVal / scaleMax,
      tier,
      isRtl,
      tokens
    );

    const primaryDisplay = isExpectedGoals
      ? row.expectedGoals.toFixed(2)
      : `${Math.round(rawVal * 100)}%`;
    const valX = colX(cardX, cardW, 718, 80, isRtl);
    ctx.save();
    ctx.direction = "ltr";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = canvasFont(900, 18, tokens.latinSansFamily);
    ctx.fillStyle = tierInkColor(tier, tokens);
    ctx.fillText(primaryDisplay, valX + 40, midY + 0.5);
    ctx.restore();

    // 6. Secondary Reference Values
    const secAVal = isCleanSheet
      ? row.expectedGoals.toFixed(2)
      : `${Math.round(row.cleanSheetProb * 100)}%`;
    const secBVal = `${Math.round(row.concede2PlusProb * 100)}%`;

    ctx.save();
    ctx.direction = "ltr";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = canvasFont(700, 15, tokens.latinSansFamily);
    ctx.fillStyle = tokens.slate700;
    ctx.fillText(secAVal, secAX + 47, midY + 0.5);
    ctx.fillStyle = tokens.slate500;
    ctx.fillText(secBVal, secBX + 47, midY + 0.5);
    ctx.restore();
  });

  shell.finish();
  return canvas;
}

/* ============================================================================
 * SHEET 2: MATCHES ODDS 2-COLUMN BROADCAST GRID
 * ========================================================================== */

function formatMatchKickoff(iso: string | null, locale: Locale): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return "";
  try {
    return new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-GB", {
      weekday: "short",
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    }).format(date);
  } catch {
    return "";
  }
}

async function renderMatchesSheet(params: {
  matches: ReadonlyArray<ExpectedMatchCard>;
  gameweekId: number;
  locale: Locale;
  dict: Dictionary;
  tokens: ExpectedCanvasTokens;
}): Promise<HTMLCanvasElement | null> {
  const { matches, gameweekId, locale, dict, tokens } = params;
  if (matches.length === 0) return null;

  const isRtl = locale === "ar";
  const matchCopy = dict.expectedData.matches;
  const expCopy = dict.expectedData.exportImage;

  const uniqueTeams = new Map<number, number>();
  for (const m of matches) {
    uniqueTeams.set(m.homeTeam.id, m.homeTeam.code);
    uniqueTeams.set(m.awayTeam.id, m.awayTeam.code);
  }
  const crestEntries = await Promise.all(
    [...uniqueTeams.entries()].map(
      async ([id, code]) => [id, await loadClubCrest(code)] as const
    )
  );
  const crestMap = new Map<number, HTMLImageElement | null>(crestEntries);

  const outerPad = 28;
  const canvasW = 1160;
  const cardW = canvasW - outerPad * 2;
  const headerH = 148;
  const footerH = 44;

  const innerPadX = 24;
  const innerPadY = 24;
  const colGap = 20;
  const rowGap = 20;
  const cols = matches.length === 1 ? 1 : 2;
  const rowsCount = Math.ceil(matches.length / cols);
  const tileW =
    cols === 1
      ? cardW - innerPadX * 2
      : (cardW - innerPadX * 2 - colGap) / 2;
  const tileH = 236;
  const gridH =
    innerPadY * 2 + rowsCount * tileH + Math.max(0, rowsCount - 1) * rowGap;
  const canvasH = outerPad * 2 + headerH + gridH + footerH;

  const dpr = 2;
  const canvas = document.createElement("canvas");
  canvas.width = canvasW * dpr;
  canvas.height = canvasH * dpr;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.scale(dpr, dpr);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  const shell = beginBroadcastCard({
    ctx,
    canvasW,
    canvasH,
    outerPad,
    headerH,
    footerH,
    title: format(expCopy.titleMatches, { gw: gameweekId }),
    pills: [
      { text: format(expCopy.gwBadge, { gw: gameweekId }), accent: "pitch" },
      {
        text: format(expCopy.matchesCountBadge, { count: matches.length }),
        accent: "glass",
      },
    ],
    isRtl,
    tokens,
    dict,
  });

  // Distinct cool-slate tray background so every match card stands out cleanly
  ctx.fillStyle = tokens.slate100;
  ctx.fillRect(shell.cardX, shell.bodyY, shell.cardW, gridH);

  matches.forEach((m, index) => {
    const rowIdx = Math.floor(index / cols);
    const colIdx = index % cols;
    const isLastOdd =
      cols === 2 &&
      matches.length % 2 === 1 &&
      index === matches.length - 1;

    const tx = isLastOdd
      ? shell.cardX + (shell.cardW - tileW) / 2
      : colX(
          shell.cardX,
          shell.cardW,
          innerPadX + colIdx * (tileW + colGap),
          tileW,
          isRtl
        );
    const ty = shell.bodyY + innerPadY + rowIdx * (tileH + rowGap);

    // Subtle Card Drop Shadow
    ctx.save();
    ctx.fillStyle = tokenWithAlpha(tokens.navyDeep, 0.08);
    drawRoundRect(ctx, tx, ty + 4, tileW, tileH, 16);
    ctx.fill();
    ctx.restore();

    // Match Card Container with Dedicated Tinted Top Kickoff Band & Crisp Border
    ctx.save();
    drawRoundRect(ctx, tx, ty, tileW, tileH, 16);
    ctx.clip();

    ctx.fillStyle = tokens.white;
    ctx.fillRect(tx, ty, tileW, tileH);

    // Top Kickoff Header Band (separates each fixture cleanly)
    const topBandH = 30;
    ctx.fillStyle = tokens.slate50;
    ctx.fillRect(tx, ty, tileW, topBandH);
    ctx.fillStyle = tokens.slate200;
    ctx.fillRect(tx, ty + topBandH, tileW, 1);

    const kickoff = formatMatchKickoff(m.kickoffTime, locale);
    if (kickoff) {
      ctx.save();
      ctx.direction = isRtl ? "rtl" : "ltr";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = canvasFont(700, 12, tokens.sansFamily);
      ctx.fillStyle = tokens.slate700;
      ctx.fillText(kickoff, tx + tileW / 2, ty + topBandH / 2 + 0.5);
      ctx.restore();
    }
    ctx.restore();

    // Strong Crisp Match Card Border (zero visual merging between matches)
    ctx.save();
    ctx.strokeStyle = tokenWithAlpha(tokens.navy, 0.22);
    ctx.lineWidth = 2;
    drawRoundRect(ctx, tx, ty, tileW, tileH, 16);
    ctx.stroke();
    ctx.restore();

    // Teams Header: Home (start) VS Away (end)
    const homeName = clubDisplayName(m.homeTeam, locale, dict);
    const awayName = clubDisplayName(m.awayTeam, locale, dict);
    const homeCompact = clubCompactName(m.homeTeam, locale, dict);
    const awayCompact = clubCompactName(m.awayTeam, locale, dict);

    const teamsY = ty + 58;
    const crestSize = 34;
    const homeCrestX = colX(tx, tileW, 16, crestSize, isRtl);
    const awayCrestX = colX(tx, tileW, tileW - 16 - crestSize, crestSize, isRtl);

    const hImg = crestMap.get(m.homeTeam.id) ?? null;
    const aImg = crestMap.get(m.awayTeam.id) ?? null;
    if (hImg) drawContained(ctx, hImg, homeCrestX, teamsY - 17, crestSize);
    if (aImg) drawContained(ctx, aImg, awayCrestX, teamsY - 17, crestSize);

    // VS Pill
    const vsW = 34;
    const vsH = 22;
    ctx.save();
    ctx.fillStyle = tokens.slate100;
    drawRoundRect(ctx, tx + (tileW - vsW) / 2, teamsY - vsH / 2, vsW, vsH, 11);
    ctx.fill();
    ctx.direction = "ltr";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = canvasFont(800, 11, tokens.latinSansFamily);
    ctx.fillStyle = tokens.slate500;
    // i18n-exempt: universal fixture separator
    ctx.fillText("VS", tx + tileW / 2, teamsY + 0.5);
    ctx.restore();

    // Home & Away Names
    const sideNameW = tileW / 2 - 16 - crestSize - 10 - vsW / 2 - 8;
    const homeNameBoxX = colX(tx, tileW, 16 + crestSize + 10, sideNameW, isRtl);
    const awayNameBoxX = colX(
      tx,
      tileW,
      tileW - 16 - crestSize - 10 - sideNameW,
      sideNameW,
      isRtl
    );

    ctx.save();
    ctx.direction = isRtl ? "rtl" : "ltr";
    ctx.textBaseline = "middle";
    ctx.fillStyle = tokens.navyDeep;

    ctx.textAlign = isRtl ? "right" : "left";
    drawFittedText(
      ctx,
      homeName,
      isRtl ? homeNameBoxX + sideNameW : homeNameBoxX,
      teamsY + 0.5,
      sideNameW,
      16,
      12.5,
      800,
      tokens.sansFamily
    );

    ctx.textAlign = isRtl ? "left" : "right";
    drawFittedText(
      ctx,
      awayName,
      isRtl ? awayNameBoxX : awayNameBoxX + sideNameW,
      teamsY + 0.5,
      sideNameW,
      16,
      12.5,
      800,
      tokens.sansFamily
    );
    ctx.restore();

    // 1X2 Labels + 3-Way Segmented Bar
    const barPad = 16;
    const barW = tileW - barPad * 2;
    const barX = tx + barPad;
    const labelY = ty + 90;

    ctx.save();
    ctx.direction = isRtl ? "rtl" : "ltr";
    ctx.textBaseline = "middle";
    const thirdW = barW / 3 - 4;

    ctx.textAlign = isRtl ? "right" : "left";
    ctx.fillStyle = tokens.navy;
    drawFittedText(
      ctx,
      `${homeCompact} ${m.homeWinPct}%`,
      isRtl ? barX + barW : barX,
      labelY,
      thirdW,
      12.5,
      10,
      800,
      tokens.sansFamily
    );

    ctx.textAlign = "center";
    ctx.fillStyle = tokens.slate500;
    drawFittedText(
      ctx,
      `${matchCopy.draw} ${m.drawPct}%`,
      barX + barW / 2,
      labelY,
      thirdW,
      12.5,
      10,
      700,
      tokens.sansFamily
    );

    ctx.textAlign = isRtl ? "left" : "right";
    ctx.fillStyle = tokens.skyStrong;
    drawFittedText(
      ctx,
      `${awayCompact} ${m.awayWinPct}%`,
      isRtl ? barX : barX + barW,
      labelY,
      thirdW,
      12.5,
      10,
      800,
      tokens.sansFamily
    );
    ctx.restore();

    // 3-Way Bar Segments (direction-aware so home is always on start side)
    const segY = ty + 102;
    const segH = 9;
    const wHome = (barW * m.homeWinPct) / 100;
    const wDraw = (barW * m.drawPct) / 100;
    const wAway = Math.max(0, barW - wHome - wDraw);

    ctx.save();
    drawRoundRect(ctx, barX, segY, barW, segH, 5);
    ctx.clip();
    if (isRtl) {
      ctx.fillStyle = tokens.skyStrong;
      ctx.fillRect(barX, segY, wAway, segH);
      ctx.fillStyle = tokens.slate200;
      ctx.fillRect(barX + wAway, segY, wDraw, segH);
      ctx.fillStyle = tokens.navy;
      ctx.fillRect(barX + wAway + wDraw, segY, wHome, segH);
    } else {
      ctx.fillStyle = tokens.navy;
      ctx.fillRect(barX, segY, wHome, segH);
      ctx.fillStyle = tokens.slate200;
      ctx.fillRect(barX + wHome, segY, wDraw, segH);
      ctx.fillStyle = tokens.skyStrong;
      ctx.fillRect(barX + wHome + wDraw, segY, wAway, segH);
    }
    ctx.restore();

    // H2H Stat Tray (xG & Clean Sheet %)
    const trayY = ty + 121;
    const trayH = 60;
    ctx.save();
    ctx.fillStyle = tokens.slate50;
    drawRoundRect(ctx, barX, trayY, barW, trayH, 11);
    ctx.fill();
    ctx.strokeStyle = tokens.slate200;
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();

    const drawH2hStatRow = (opts: {
      rowCenterY: number;
      homeVal: string;
      awayVal: string;
      centerLabel: string;
      homeColor: string;
      awayColor: string;
      homeShare: number;
    }) => {
      const innerX = barX + 12;
      const innerW = barW - 24;
      const miniCrest = 16;

      const hcX = colX(innerX, innerW, 0, miniCrest, isRtl);
      const acX = colX(innerX, innerW, innerW - miniCrest, miniCrest, isRtl);
      if (hImg) drawContained(ctx, hImg, hcX, opts.rowCenterY - 8, miniCrest);
      if (aImg) drawContained(ctx, aImg, acX, opts.rowCenterY - 8, miniCrest);

      const hvX = colX(innerX, innerW, miniCrest + 6, 56, isRtl);
      const avX = colX(innerX, innerW, innerW - miniCrest - 6 - 56, 56, isRtl);

      ctx.save();
      ctx.direction = "ltr";
      ctx.textBaseline = "middle";
      ctx.font = canvasFont(900, 14, tokens.latinSansFamily);

      ctx.fillStyle = opts.homeColor;
      ctx.textAlign = isRtl ? "right" : "left";
      ctx.fillText(
        opts.homeVal,
        isRtl ? hvX + 56 : hvX,
        opts.rowCenterY + 0.5
      );

      ctx.fillStyle = opts.awayColor;
      ctx.textAlign = isRtl ? "left" : "right";
      ctx.fillText(
        opts.awayVal,
        isRtl ? avX : avX + 56,
        opts.rowCenterY + 0.5
      );

      ctx.direction = isRtl ? "rtl" : "ltr";
      ctx.textAlign = "center";
      ctx.font = canvasFont(700, 12, tokens.sansFamily);
      ctx.fillStyle = tokens.slate500;
      ctx.fillText(opts.centerLabel, innerX + innerW / 2, opts.rowCenterY);
      ctx.restore();

      // Micro dual comparison bar underneath
      const microY = opts.rowCenterY + 11;
      const hw = innerW * Math.max(0.05, Math.min(0.95, opts.homeShare));
      const aw = innerW - hw;
      ctx.save();
      drawRoundRect(ctx, innerX, microY, innerW, 4, 2);
      ctx.clip();
      if (isRtl) {
        ctx.fillStyle = opts.awayColor;
        ctx.fillRect(innerX, microY, aw, 4);
        ctx.fillStyle = opts.homeColor;
        ctx.fillRect(innerX + aw, microY, hw, 4);
      } else {
        ctx.fillStyle = opts.homeColor;
        ctx.fillRect(innerX, microY, hw, 4);
        ctx.fillStyle = opts.awayColor;
        ctx.fillRect(innerX + hw, microY, aw, 4);
      }
      ctx.restore();
    };

    const xgTot = Math.max(0.1, m.homeExpectedGoals + m.awayExpectedGoals);
    const homeCsPct = Math.round(m.homeCleanSheetProb * 100);
    const awayCsPct = Math.round(m.awayCleanSheetProb * 100);
    const csTot = Math.max(1, homeCsPct + awayCsPct);

    drawH2hStatRow({
      rowCenterY: trayY + 15,
      homeVal: m.homeExpectedGoals.toFixed(2),
      awayVal: m.awayExpectedGoals.toFixed(2),
      centerLabel: matchCopy.expectedGoals,
      homeColor: tokens.navy,
      awayColor: tokens.skyStrong,
      homeShare: m.homeExpectedGoals / xgTot,
    });

    drawH2hStatRow({
      rowCenterY: trayY + 44,
      homeVal: `${homeCsPct}%`,
      awayVal: `${awayCsPct}%`,
      centerLabel: matchCopy.cleanSheet,
      homeColor: tokens.pitchStrong,
      awayColor: tokens.skyStrong,
      homeShare: homeCsPct / csTot,
    });

    // Bottom 2-Pill Strip (Over 2.5 & BTTS) — Distinct Self-Contained Capsules
    const botY = ty + 191;
    const botH = 31;
    const botGap = 12;
    const botW = (barW - botGap) / 2;
    const over25Pct = Math.round(m.over25Prob * 100);
    const bttsPct = Math.round(m.bttsProb * 100);

    [
      {
        idx: 0,
        label: matchCopy.over25,
        value: `${over25Pct}%`,
        color: tokens.skyStrong,
      },
      {
        idx: 1,
        label: matchCopy.btts,
        value: `${bttsPct}%`,
        color: tokens.pitchStrong,
      },
    ].forEach((pill) => {
      const px = colX(barX, barW, pill.idx * (botW + botGap), botW, isRtl);
      ctx.save();
      ctx.fillStyle = tokens.slate50;
      drawRoundRect(ctx, px, botY, botW, botH, 9);
      ctx.fill();
      ctx.strokeStyle = tokens.slate300;
      ctx.lineWidth = 1.4;
      ctx.stroke();

      ctx.direction = isRtl ? "rtl" : "ltr";
      ctx.textAlign = isRtl ? "right" : "left";
      ctx.textBaseline = "middle";
      ctx.fillStyle = tokens.slate700;
      drawFittedText(
        ctx,
        pill.label,
        isRtl ? px + botW - 11 : px + 11,
        botY + botH / 2 + 0.5,
        botW - 64,
        12,
        10,
        700,
        tokens.sansFamily
      );

      ctx.direction = "ltr";
      ctx.textAlign = isRtl ? "left" : "right";
      ctx.font = canvasFont(900, 14, tokens.latinSansFamily);
      ctx.fillStyle = pill.color;
      ctx.fillText(
        pill.value,
        isRtl ? px + 11 : px + botW - 11,
        botY + botH / 2 + 0.5
      );
      ctx.restore();
    });
  });

  shell.finish();
  return canvas;
}

/* ============================================================================
 * SHEET 3A: DIFFERENTIALS BROADCAST CARDS (Large HD Portraits + Crisp Tiles)
 * ========================================================================== */

async function renderDifferentialsCardsSheet(params: {
  rows: ReadonlyArray<ExpectedPlayerRow>;
  gameweekId: number;
  locale: Locale;
  dict: Dictionary;
  tokens: ExpectedCanvasTokens;
}): Promise<HTMLCanvasElement | null> {
  const { rows, gameweekId, locale, dict, tokens } = params;
  const shown = rows.slice(0, 6);
  if (shown.length === 0) return null;

  const isRtl = locale === "ar";
  const playerCopy = dict.expectedData.players;
  const teamCopy = dict.expectedData.teams;
  const expCopy = dict.expectedData.exportImage;
  const posLabels = dict.players.filters;

  const posShortLabel = (short: string): string => {
    if (short === "GKP") return posLabels.gkp;
    if (short === "DEF") return posLabels.def;
    if (short === "MID") return posLabels.mid;
    if (short === "FWD") return posLabels.fwd;
    return short;
  };

  // Preload 500px HD Player Portraits + HQ Club Crests
  const [portraitEntries, crestEntries] = await Promise.all([
    Promise.all(
      shown.map(
        async (p) => [p.playerId, await loadPlayerPortrait(p.code, true)] as const
      )
    ),
    Promise.all(
      [...new Map(shown.map((p) => [p.team.id, p.team.code])).entries()].map(
        async ([id, code]) => [id, await loadClubCrest(code)] as const
      )
    ),
  ]);
  const portraitMap = new Map<number, HTMLImageElement | null>(portraitEntries);
  const crestMap = new Map<number, HTMLImageElement | null>(crestEntries);

  const outerPad = 28;
  const canvasW = 1140;
  const cardW = canvasW - outerPad * 2;
  const headerH = 148;
  const footerH = 44;

  const innerPadX = 24;
  const innerPadY = 24;
  const gap = 18;
  const usableW = cardW - innerPadX * 2;

  // Balanced symmetrical card arrangement for 1..6 differential picks:
  // - 5 picks (standard): 2 Large Hero Cards on Top + 3 Rich Feature Cards below
  // - 4 picks: 2x2 Hero Cards
  // - 6 picks: 3x2 Feature Cards
  // - 1..3 picks: single row
  type DiffSlot = {
    player: ExpectedPlayerRow;
    rank: number;
    x: number;
    y: number;
    w: number;
    h: number;
    variant: "hero" | "feature";
  };

  const slots: DiffSlot[] = [];
  const heroH = 336;
  const featureH = 374;
  let gridH = 0;

  if (shown.length === 5) {
    const heroW = (usableW - gap) / 2;
    const featW = (usableW - gap * 2) / 3;
    for (let i = 0; i < 2; i++) {
      slots.push({
        player: shown[i]!,
        rank: i + 1,
        x: colX(
          outerPad,
          cardW,
          innerPadX + i * (heroW + gap),
          heroW,
          isRtl
        ),
        y: outerPad + headerH + innerPadY,
        w: heroW,
        h: heroH,
        variant: "hero",
      });
    }
    for (let i = 0; i < 3; i++) {
      slots.push({
        player: shown[i + 2]!,
        rank: i + 3,
        x: colX(
          outerPad,
          cardW,
          innerPadX + i * (featW + gap),
          featW,
          isRtl
        ),
        y: outerPad + headerH + innerPadY + heroH + gap,
        w: featW,
        h: featureH,
        variant: "feature",
      });
    }
    gridH = innerPadY * 2 + heroH + gap + featureH;
  } else if (shown.length === 4 || shown.length === 2) {
    const heroW = (usableW - gap) / 2;
    const rowsN = Math.ceil(shown.length / 2);
    shown.forEach((p, idx) => {
      const r = Math.floor(idx / 2);
      const c = idx % 2;
      slots.push({
        player: p,
        rank: idx + 1,
        x: colX(
          outerPad,
          cardW,
          innerPadX + c * (heroW + gap),
          heroW,
          isRtl
        ),
        y: outerPad + headerH + innerPadY + r * (heroH + gap),
        w: heroW,
        h: heroH,
        variant: "hero",
      });
    });
    gridH = innerPadY * 2 + rowsN * heroH + Math.max(0, rowsN - 1) * gap;
  } else if (shown.length === 1) {
    const heroW = Math.min(640, usableW);
    slots.push({
      player: shown[0]!,
      rank: 1,
      x: outerPad + (cardW - heroW) / 2,
      y: outerPad + headerH + innerPadY,
      w: heroW,
      h: heroH,
      variant: "hero",
    });
    gridH = innerPadY * 2 + heroH;
  } else {
    const cols = 3;
    const featW = (usableW - gap * 2) / 3;
    const rowsN = Math.ceil(shown.length / cols);
    shown.forEach((p, idx) => {
      const r = Math.floor(idx / cols);
      const c = idx % cols;
      slots.push({
        player: p,
        rank: idx + 1,
        x: colX(
          outerPad,
          cardW,
          innerPadX + c * (featW + gap),
          featW,
          isRtl
        ),
        y: outerPad + headerH + innerPadY + r * (featureH + gap),
        w: featW,
        h: featureH,
        variant: "feature",
      });
    });
    gridH = innerPadY * 2 + rowsN * featureH + Math.max(0, rowsN - 1) * gap;
  }

  const canvasH = outerPad * 2 + headerH + gridH + footerH;
  const dpr = 2;
  const canvas = document.createElement("canvas");
  canvas.width = canvasW * dpr;
  canvas.height = canvasH * dpr;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.scale(dpr, dpr);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  const shell = beginBroadcastCard({
    ctx,
    canvasW,
    canvasH,
    outerPad,
    headerH,
    footerH,
    title: format(expCopy.titleDifferentials, { gw: gameweekId }),
    pills: [
      { text: format(expCopy.gwBadge, { gw: gameweekId }), accent: "pitch" },
      {
        text: format(expCopy.topPlayersBadge, { count: shown.length }),
        accent: "glass",
      },
    ],
    isRtl,
    tokens,
    dict,
  });

  // Cool slate tray backdrop so every player card pops cleanly
  ctx.fillStyle = tokens.slate100;
  ctx.fillRect(shell.cardX, shell.bodyY, shell.cardW, gridH);

  const maxGoal = Math.max(0.45, ...shown.map((p) => p.anytimeGoalProb));

  const drawStatTile = (opts: {
    x: number;
    y: number;
    w: number;
    h: number;
    label: string;
    value: string;
    bg: string;
    border?: string;
    valueColor: string;
    labelColor: string;
    valueSize: number;
    labelSize: number;
  }) => {
    ctx.save();
    ctx.fillStyle = opts.bg;
    drawRoundRect(ctx, opts.x, opts.y, opts.w, opts.h, 12);
    ctx.fill();
    if (opts.border) {
      ctx.strokeStyle = opts.border;
      ctx.lineWidth = 1.25;
      ctx.stroke();
    }
    ctx.direction = "ltr";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = canvasFont(900, opts.valueSize, tokens.latinSansFamily);
    ctx.fillStyle = opts.valueColor;
    ctx.fillText(opts.value, opts.x + opts.w / 2, opts.y + opts.h * 0.41);

    ctx.direction = isRtl ? "rtl" : "ltr";
    ctx.fillStyle = opts.labelColor;
    drawFittedText(
      ctx,
      opts.label,
      opts.x + opts.w / 2,
      opts.y + opts.h * 0.77,
      opts.w - 10,
      opts.labelSize,
      9.5,
      700,
      tokens.sansFamily
    );
    ctx.restore();
  };

  for (const slot of slots) {
    const { player: p, rank, x: tx, y: ty, w: tw, h: th, variant } = slot;
    const isLeader = rank === 1;
    const pName = locale === "ar" ? p.webNameAr || p.webName : p.webName;
    const clubName = clubDisplayName(p.team, locale, dict);
    const clubImg = crestMap.get(p.team.id) ?? null;
    const portrait = portraitMap.get(p.playerId) ?? null;
    const fx = p.fixtures[0];
    const goalPct = Math.round(p.anytimeGoalProb * 100);
    const retPct = Math.round(p.goalOrAssistProb * 100);
    const assistPct =
      p.anytimeAssistProb !== null
        ? `${Math.round(p.anytimeAssistProb * 100)}%`
        : dict.common.notAvailable;
    const xPtsText =
      p.xPts !== null ? p.xPts.toFixed(1) : dict.common.notAvailable;
    const ownText = `${p.selectedByPercent.toFixed(1)}%`;
    // i18n-exempt: universal FPL GBP price formatting
    const priceText = `£${(p.nowCost / 10).toFixed(1)}m`;
    const posStyle =
      tokens.posColors[p.positionShort] ?? tokens.posColors.MID!;
    const posText = posShortLabel(p.positionShort);
    const goalTier = resolveProbabilityTier(p.anytimeGoalProb, "goalProb");

    // Soft Card Elevation Shadow
    ctx.save();
    ctx.fillStyle = tokenWithAlpha(tokens.navyDeep, 0.085);
    drawRoundRect(ctx, tx, ty + 5, tw, th, 20);
    ctx.fill();
    ctx.restore();

    // Card Surface + Top Accent Bar
    ctx.save();
    drawRoundRect(ctx, tx, ty, tw, th, 20);
    ctx.clip();
    ctx.fillStyle = tokens.white;
    ctx.fillRect(tx, ty, tw, th);

    const accentGrad = ctx.createLinearGradient(tx, 0, tx + tw, 0);
    if (isLeader) {
      accentGrad.addColorStop(0, tokens.pitchStrong);
      accentGrad.addColorStop(1, tokens.pitch);
    } else {
      accentGrad.addColorStop(0, tokens.navy);
      accentGrad.addColorStop(1, tokens.skyBright);
    }
    ctx.fillStyle = accentGrad;
    ctx.fillRect(tx, ty, tw, 5);
    ctx.restore();

    // Crisp Defined Card Border
    ctx.save();
    ctx.strokeStyle = isLeader
      ? tokenWithAlpha(tokens.pitchStrong, 0.42)
      : tokenWithAlpha(tokens.navy, 0.18);
    ctx.lineWidth = isLeader ? 2 : 1.75;
    drawRoundRect(ctx, tx, ty, tw, th, 20);
    ctx.stroke();
    ctx.restore();

    if (variant === "hero") {
      // --- HERO CARD (Top Row: #1 & #2) ---
      // Top Strip: Rank + Club Crest + Club Name + Price | FDR Fixture Chip
      const topY = ty + 20;
      const rankSize = 32;
      const rankX = colX(tx, tw, 18, rankSize, isRtl);
      drawRankPill(ctx, rankX, topY, rankSize, rank, tokens);

      const crestX = colX(tx, tw, 18 + rankSize + 10, 28, isRtl);
      if (clubImg) drawContained(ctx, clubImg, crestX, topY + 2, 28);

      const clubLabelW = tw - 18 - rankSize - 10 - 28 - 10 - 118 - 18;
      const clubLabelX = colX(
        tx,
        tw,
        18 + rankSize + 10 + 28 + 8,
        clubLabelW,
        isRtl
      );
      ctx.save();
      ctx.direction = isRtl ? "rtl" : "ltr";
      ctx.textAlign = isRtl ? "right" : "left";
      ctx.textBaseline = "middle";
      ctx.fillStyle = tokens.slate700;
      drawFittedText(
        ctx,
        `${clubName} · ${priceText}`,
        isRtl ? clubLabelX + clubLabelW : clubLabelX,
        topY + rankSize / 2 + 0.5,
        clubLabelW,
        14.5,
        11.5,
        700,
        tokens.sansFamily
      );
      ctx.restore();

      if (fx) {
        const chipW = 98;
        const fxX = colX(tx, tw, tw - 18 - chipW, chipW, isRtl);
        drawFdrChip(
          ctx,
          fxX,
          topY + 2,
          chipW,
          28,
          `${fx.opponent.shortName} (${fx.isHome ? teamCopy.homeShort : teamCopy.awayShort})`,
          fx.difficulty,
          tokens
        );
      }

      // Center Band: HUGE 136px HD Portrait + Player Name + Position/Own + Primary Goal % Spotlight
      const portraitSize = 136;
      const portraitX = colX(tx, tw, 20, portraitSize, isRtl);
      const portraitCenterY = ty + 136;

      drawCircularPortrait(
        ctx,
        portrait,
        portraitX + portraitSize / 2,
        portraitCenterY,
        portraitSize,
        tokens,
        isLeader ? tokens.pitch : tokens.slate300
      );

      const rightColW = tw - 20 - portraitSize - 18 - 20;
      const rightColX = colX(
        tx,
        tw,
        20 + portraitSize + 18,
        rightColW,
        isRtl
      );

      // Player Name (Large 26px)
      ctx.save();
      ctx.direction = isRtl ? "rtl" : "ltr";
      ctx.textAlign = isRtl ? "right" : "left";
      ctx.textBaseline = "middle";
      ctx.fillStyle = tokens.navyDeep;
      drawFittedText(
        ctx,
        pName,
        isRtl ? rightColX + rightColW : rightColX,
        ty + 86,
        rightColW,
        26,
        17,
        900,
        tokens.sansFamily
      );
      ctx.restore();

      // Position Pill + Ownership Differential Badge
      const metaY = ty + 118;
      const posW = 66;
      const posX = colX(rightColX, rightColW, 0, posW, isRtl);
      ctx.save();
      ctx.fillStyle = posStyle.bg;
      drawRoundRect(ctx, posX, metaY - 12, posW, 24, 7);
      ctx.fill();
      ctx.strokeStyle = posStyle.border;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.direction = isRtl ? "rtl" : "ltr";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = posStyle.ink;
      drawFittedText(
        ctx,
        posText,
        posX + posW / 2,
        metaY + 0.5,
        posW - 8,
        12,
        10,
        800,
        tokens.sansFamily
      );
      ctx.restore();

      const ownPillW = Math.min(156, rightColW - posW - 8);
      const ownPillX = colX(rightColX, rightColW, posW + 8, ownPillW, isRtl);
      ctx.save();
      ctx.fillStyle = tokenWithAlpha(tokens.pitch, 0.16);
      drawRoundRect(ctx, ownPillX, metaY - 12, ownPillW, 24, 7);
      ctx.fill();
      ctx.direction = isRtl ? "rtl" : "ltr";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = tokens.pitchStrong;
      drawFittedText(
        ctx,
        `${playerCopy.colOwn}: ${ownText}`,
        ownPillX + ownPillW / 2,
        metaY + 0.5,
        ownPillW - 10,
        12,
        10,
        800,
        tokens.sansFamily
      );
      ctx.restore();

      // Primary Goal % Spotlight Tray with Progress Bar
      const spotY = ty + 144;
      const spotH = 66;
      ctx.save();
      ctx.fillStyle = isLeader
        ? tokenWithAlpha(tokens.pitch, 0.12)
        : tokenWithAlpha(tokens.sky, 0.1);
      drawRoundRect(ctx, rightColX, spotY, rightColW, spotH, 13);
      ctx.fill();
      ctx.strokeStyle = isLeader
        ? tokenWithAlpha(tokens.pitchStrong, 0.25)
        : tokenWithAlpha(tokens.skyStrong, 0.22);
      ctx.lineWidth = 1.25;
      ctx.stroke();

      ctx.direction = "ltr";
      ctx.textBaseline = "middle";
      ctx.textAlign = isRtl ? "right" : "left";
      ctx.font = canvasFont(900, 28, tokens.latinSansFamily);
      ctx.fillStyle = isLeader ? tokens.pitchStrong : tokens.skyStrong;
      ctx.fillText(
        `${goalPct}%`,
        isRtl ? rightColX + rightColW - 14 : rightColX + 14,
        spotY + 25
      );

      ctx.direction = isRtl ? "rtl" : "ltr";
      ctx.textAlign = isRtl ? "left" : "right";
      ctx.fillStyle = tokens.navyDeep;
      drawFittedText(
        ctx,
        playerCopy.sortGoalProb,
        isRtl ? rightColX + 14 : rightColX + rightColW - 14,
        spotY + 25,
        rightColW - 110,
        14,
        11,
        800,
        tokens.sansFamily
      );
      ctx.restore();

      drawTierProgressBar(
        ctx,
        rightColX + 14,
        spotY + 48,
        rightColW - 28,
        8,
        p.anytimeGoalProb / maxGoal,
        goalTier,
        isRtl,
        tokens
      );

      // Bottom 3 Crisp Stat Tiles (Return %, Assist %, xPts)
      const botY = ty + 230;
      const botH = 86;
      const tileGap = 10;
      const statW = (tw - 36 - tileGap * 2) / 3;

      drawStatTile({
        x: colX(tx, tw, 18, statW, isRtl),
        y: botY,
        w: statW,
        h: botH,
        label: playerCopy.colReturn,
        value: `${retPct}%`,
        bg: tokenWithAlpha(tokens.sky, 0.11),
        border: tokenWithAlpha(tokens.skyStrong, 0.2),
        valueColor: tokens.skyStrong,
        labelColor: tokens.slate700,
        valueSize: 25,
        labelSize: 13,
      });

      drawStatTile({
        x: colX(tx, tw, 18 + statW + tileGap, statW, isRtl),
        y: botY,
        w: statW,
        h: botH,
        label: playerCopy.colAssist,
        value: assistPct,
        bg: tokens.slate50,
        border: tokens.slate200,
        valueColor: tokens.navyDeep,
        labelColor: tokens.slate700,
        valueSize: 25,
        labelSize: 13,
      });

      drawStatTile({
        x: colX(tx, tw, 18 + (statW + tileGap) * 2, statW, isRtl),
        y: botY,
        w: statW,
        h: botH,
        label: playerCopy.colXpts,
        value: xPtsText,
        bg: tokens.navy,
        valueColor: tokens.pitch,
        labelColor: tokenWithAlpha(tokens.white, 0.88),
        valueSize: 25,
        labelSize: 13,
      });
    } else {
      // --- FEATURE CARD (Row 2: #3, #4, #5) ---
      const topY = ty + 18;
      const rankSize = 30;
      const rankX = colX(tx, tw, 16, rankSize, isRtl);
      drawRankPill(ctx, rankX, topY, rankSize, rank, tokens);

      if (fx) {
        const chipW = 90;
        const fxX = colX(tx, tw, tw - 16 - chipW, chipW, isRtl);
        drawFdrChip(
          ctx,
          fxX,
          topY + 1,
          chipW,
          28,
          `${fx.opponent.shortName} (${fx.isHome ? teamCopy.homeShort : teamCopy.awayShort})`,
          fx.difficulty,
          tokens
        );
      }

      // Centered Large 118px HD Portrait + Corner Club Crest Badge
      const pSize = 118;
      const cx = tx + tw / 2;
      const cy = ty + 108;
      drawCircularPortrait(ctx, portrait, cx, cy, pSize, tokens, tokens.slate300);

      if (clubImg) {
        const badgeD = 34;
        const bx = isRtl ? cx - pSize / 2 + 12 : cx + pSize / 2 - 12;
        const by = cy + pSize / 2 - 12;
        ctx.save();
        ctx.beginPath();
        ctx.arc(bx, by, badgeD / 2, 0, Math.PI * 2);
        ctx.fillStyle = tokens.white;
        ctx.fill();
        ctx.strokeStyle = tokens.slate200;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.restore();
        drawContained(ctx, clubImg, bx - 12, by - 12, 24);
      }

      // Player Name + Club/Position/Price Meta
      ctx.save();
      ctx.direction = isRtl ? "rtl" : "ltr";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = tokens.navyDeep;
      drawFittedText(
        ctx,
        pName,
        cx,
        ty + 188,
        tw - 28,
        22,
        15,
        900,
        tokens.sansFamily
      );

      ctx.fillStyle = tokens.slate500;
      drawFittedText(
        ctx,
        `${clubName} · ${posText} · ${priceText}`,
        cx,
        ty + 214,
        tw - 28,
        13.5,
        11,
        700,
        tokens.sansFamily
      );
      ctx.restore();

      // 2x2 Crisp Stat Grid (Goal %, Return %, xPts, Own %)
      const gridY = ty + 234;
      const sGap = 8;
      const sW = (tw - 32 - sGap) / 2;
      const sH = 56;

      drawStatTile({
        x: colX(tx, tw, 16, sW, isRtl),
        y: gridY,
        w: sW,
        h: sH,
        label: playerCopy.colGoal,
        value: `${goalPct}%`,
        bg: tokenWithAlpha(tokens.sky, 0.12),
        border: tokenWithAlpha(tokens.skyStrong, 0.22),
        valueColor: tokens.skyStrong,
        labelColor: tokens.slate700,
        valueSize: 21,
        labelSize: 12,
      });

      drawStatTile({
        x: colX(tx, tw, 16 + sW + sGap, sW, isRtl),
        y: gridY,
        w: sW,
        h: sH,
        label: playerCopy.colReturn,
        value: `${retPct}%`,
        bg: tokens.slate50,
        border: tokens.slate200,
        valueColor: tokens.navyDeep,
        labelColor: tokens.slate700,
        valueSize: 21,
        labelSize: 12,
      });

      drawStatTile({
        x: colX(tx, tw, 16, sW, isRtl),
        y: gridY + sH + sGap,
        w: sW,
        h: sH,
        label: playerCopy.colXpts,
        value: xPtsText,
        bg: tokens.navy,
        valueColor: tokens.pitch,
        labelColor: tokenWithAlpha(tokens.white, 0.88),
        valueSize: 21,
        labelSize: 12,
      });

      drawStatTile({
        x: colX(tx, tw, 16 + sW + sGap, sW, isRtl),
        y: gridY + sH + sGap,
        w: sW,
        h: sH,
        label: playerCopy.colOwn,
        value: ownText,
        bg: tokenWithAlpha(tokens.pitch, 0.14),
        border: tokenWithAlpha(tokens.pitchStrong, 0.25),
        valueColor: tokens.pitchStrong,
        labelColor: tokens.pitchStrong,
        valueSize: 20,
        labelSize: 12,
      });
    }
  }

  shell.finish();
  return canvas;
}

/* ============================================================================
 * SHEET 3: PLAYERS / DIFFERENTIALS TOP 15 TABLE
 * ========================================================================== */

async function renderPlayersSheet(params: {
  rows: ReadonlyArray<ExpectedPlayerRow>;
  isDifferentials: boolean;
  gameweekId: number;
  playerSort: ExpectedPlayerSort;
  locale: Locale;
  dict: Dictionary;
  tokens: ExpectedCanvasTokens;
}): Promise<HTMLCanvasElement | null> {
  const {
    rows,
    isDifferentials,
    gameweekId,
    playerSort,
    locale,
    dict,
    tokens,
  } = params;
  const shown = rows.slice(0, MAX_EXPORT_PLAYERS);
  if (shown.length === 0) return null;

  const isRtl = locale === "ar";
  const playerCopy = dict.expectedData.players;
  const teamCopy = dict.expectedData.teams;
  const expCopy = dict.expectedData.exportImage;
  const posLabels = dict.players.filters;

  const [portraitEntries, crestEntries] = await Promise.all([
    Promise.all(
      shown.map(
        async (p) => [p.playerId, await loadPlayerPortrait(p.code)] as const
      )
    ),
    Promise.all(
      [...new Map(shown.map((p) => [p.team.id, p.team.code])).entries()].map(
        async ([id, code]) => [id, await loadClubCrest(code)] as const
      )
    ),
  ]);
  const portraitMap = new Map<number, HTMLImageElement | null>(portraitEntries);
  const crestMap = new Map<number, HTMLImageElement | null>(crestEntries);

  const outerPad = 28;
  const canvasW = 1120;
  const headerH = 148;
  const tableHeadH = 44;
  const rowH = 60;
  const footerH = 44;
  const canvasH =
    outerPad * 2 + headerH + tableHeadH + shown.length * rowH + footerH;

  const dpr = 2;
  const canvas = document.createElement("canvas");
  canvas.width = canvasW * dpr;
  canvas.height = canvasH * dpr;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.scale(dpr, dpr);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  const title = isDifferentials
    ? format(expCopy.titleDifferentials, { gw: gameweekId })
    : format(expCopy.titlePlayers, { gw: gameweekId });

  const shell = beginBroadcastCard({
    ctx,
    canvasW,
    canvasH,
    outerPad,
    headerH,
    footerH,
    title,
    pills: [
      { text: format(expCopy.gwBadge, { gw: gameweekId }), accent: "pitch" },
      {
        text: format(expCopy.topPlayersBadge, { count: shown.length }),
        accent: "glass",
      },
    ],
    isRtl,
    tokens,
    dict,
  });

  const { cardX, cardW, bodyY } = shell;

  // Table Column Header Bar
  ctx.fillStyle = tokens.navy;
  ctx.fillRect(cardX, bodyY, cardW, tableHeadH);

  const headMidY = bodyY + tableHeadH / 2 + 0.5;
  const colGoalX = colX(cardX, cardW, 480, 158, isRtl);
  const colAssistX = colX(cardX, cardW, 648, 84, isRtl);
  const colReturnX = colX(cardX, cardW, 742, 112, isRtl);
  const colXptsX = colX(cardX, cardW, 862, 82, isRtl);
  const colOwnX = colX(cardX, cardW, 952, 90, isRtl);
  const colFxX = colX(cardX, cardW, 348, 122, isRtl);
  const colPlayerX = colX(cardX, cardW, 22, 318, isRtl);

  ctx.save();
  ctx.direction = isRtl ? "rtl" : "ltr";
  ctx.textBaseline = "middle";
  ctx.font = canvasFont(800, 13.5, tokens.sansFamily);
  ctx.fillStyle = tokenWithAlpha(tokens.white, 0.9);

  ctx.textAlign = isRtl ? "right" : "left";
  ctx.fillText(
    playerCopy.colPlayer,
    isRtl ? colPlayerX + 318 : colPlayerX,
    headMidY
  );

  ctx.textAlign = "center";
  ctx.fillText(playerCopy.colFixture, colFxX + 61, headMidY);
  ctx.fillStyle =
    playerSort === "goalProb"
      ? tokens.pitch
      : tokenWithAlpha(tokens.white, 0.9);
  ctx.fillText(playerCopy.colGoal, colGoalX + 79, headMidY);

  ctx.fillStyle =
    playerSort === "assistProb"
      ? tokens.pitch
      : tokenWithAlpha(tokens.white, 0.9);
  ctx.fillText(playerCopy.colAssist, colAssistX + 42, headMidY);

  ctx.fillStyle =
    playerSort === "returnProb"
      ? tokens.pitch
      : tokenWithAlpha(tokens.white, 0.9);
  ctx.fillText(playerCopy.colReturn, colReturnX + 56, headMidY);

  ctx.fillStyle =
    playerSort === "xPts" ? tokens.pitch : tokenWithAlpha(tokens.white, 0.9);
  ctx.fillText(playerCopy.colXpts, colXptsX + 41, headMidY);

  ctx.fillStyle =
    playerSort === "ownership"
      ? tokens.pitch
      : tokenWithAlpha(tokens.white, 0.9);
  ctx.fillText(playerCopy.colOwn, colOwnX + 45, headMidY);
  ctx.restore();

  const maxGoal = Math.max(
    0.52,
    ...shown.map((p) => p.anytimeGoalProb)
  );

  const posShortLabel = (short: string): string => {
    if (short === "GKP") return posLabels.gkp;
    if (short === "DEF") return posLabels.def;
    if (short === "MID") return posLabels.mid;
    if (short === "FWD") return posLabels.fwd;
    return short;
  };

  shown.forEach((p, idx) => {
    const ry = bodyY + tableHeadH + idx * rowH;
    const midY = ry + rowH / 2;

    ctx.fillStyle =
      idx === 0
        ? tokenWithAlpha(tokens.pitch, 0.06)
        : idx % 2 === 1
          ? tokens.slate50
          : tokens.white;
    ctx.fillRect(cardX, ry, cardW, rowH);

    if (idx === 0) {
      ctx.fillStyle = tokens.pitch;
      ctx.fillRect(isRtl ? cardX + cardW - 4 : cardX, ry, 4, rowH);
    }

    if (idx < shown.length - 1) {
      ctx.fillStyle = tokens.slate200;
      ctx.fillRect(cardX, ry + rowH - 1, cardW, 1);
    }

    // 1. Rank Pill
    const rankX = colX(cardX, cardW, 22, 28, isRtl);
    drawRankPill(ctx, rankX, midY - 14, 28, idx + 1, tokens);

    // 2. Circular Portrait
    const portraitX = colX(cardX, cardW, 60, 42, isRtl);
    drawCircularPortrait(
      ctx,
      portraitMap.get(p.playerId) ?? null,
      portraitX + 21,
      midY,
      40,
      tokens,
      p.isDifferential ? tokenWithAlpha(tokens.pitchStrong, 0.5) : tokens.slate200
    );

    // 3. Player Name + Sub-Meta (Club Crest + Short + Pos Badge + Price)
    const infoX = colX(cardX, cardW, 112, 226, isRtl);
    const displayName =
      locale === "ar" ? p.webNameAr || p.webName : p.webName;

    ctx.save();
    ctx.direction = isRtl ? "rtl" : "ltr";
    ctx.textAlign = isRtl ? "right" : "left";
    ctx.textBaseline = "middle";
    ctx.fillStyle = tokens.navyDeep;
    drawFittedText(
      ctx,
      displayName,
      isRtl ? infoX + 226 : infoX,
      midY - 10,
      222,
      16,
      12.5,
      800,
      tokens.sansFamily
    );
    ctx.restore();

    // Line 2 Meta Row
    const subY = midY + 12;
    const clubCrest = crestMap.get(p.team.id) ?? null;
    const miniCrestX = colX(infoX, 226, 0, 16, isRtl);
    if (clubCrest) {
      drawContained(ctx, clubCrest, miniCrestX, subY - 8, 16);
    }

    // Club short code
    const shortX = colX(infoX, 226, 20, 34, isRtl);
    ctx.save();
    ctx.direction = "ltr";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = canvasFont(800, 11.5, tokens.latinSansFamily);
    ctx.fillStyle = tokens.slate700;
    ctx.fillText(p.team.shortName, shortX + 17, subY + 0.5);
    ctx.restore();

    // Position Badge
    const posStyle =
      tokens.posColors[p.positionShort] ?? tokens.posColors.MID!;
    const posText = posShortLabel(p.positionShort);
    const posW = 46;
    const posX = colX(infoX, 226, 58, posW, isRtl);
    ctx.save();
    ctx.fillStyle = posStyle.bg;
    drawRoundRect(ctx, posX, subY - 9, posW, 18, 5);
    ctx.fill();
    ctx.strokeStyle = posStyle.border;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.direction = isRtl ? "rtl" : "ltr";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = posStyle.ink;
    drawFittedText(
      ctx,
      posText,
      posX + posW / 2,
      subY + 0.5,
      posW - 6,
      10.5,
      9,
      800,
      tokens.sansFamily
    );
    ctx.restore();

    // Price
    const priceX = colX(infoX, 226, 110, 62, isRtl);
    ctx.save();
    ctx.direction = "ltr";
    ctx.textAlign = isRtl ? "right" : "left";
    ctx.textBaseline = "middle";
    ctx.font = canvasFont(700, 12, tokens.latinSansFamily);
    ctx.fillStyle = tokens.slate500;
    // i18n-exempt: universal FPL GBP price formatting
    ctx.fillText(
      `£${(p.nowCost / 10).toFixed(1)}m`,
      isRtl ? priceX + 62 : priceX,
      subY + 0.5
    );
    ctx.restore();

    // 4. FDR Fixture Chip(s)
    const fixtures = p.fixtures.slice(0, 2);
    if (fixtures.length === 1) {
      const fx = fixtures[0]!;
      drawFdrChip(
        ctx,
        colFxX + (122 - 88) / 2,
        midY - 13,
        88,
        26,
        `${fx.opponent.shortName} (${fx.isHome ? teamCopy.homeShort : teamCopy.awayShort})`,
        fx.difficulty,
        tokens
      );
    } else if (fixtures.length === 2) {
      const gap = 4;
      const cw = (122 - gap) / 2;
      fixtures.forEach((fx, fi) => {
        drawFdrChip(
          ctx,
          colFxX + fi * (cw + gap),
          midY - 13,
          cw,
          26,
          `${fx.opponent.shortName}(${fx.isHome ? teamCopy.homeShort : teamCopy.awayShort})`,
          fx.difficulty,
          tokens
        );
      });
    }

    // 5. Goal % + Mini Progress Bar
    const goalPct = Math.round(p.anytimeGoalProb * 100);
    const goalTier = resolveProbabilityTier(p.anytimeGoalProb, "goalProb");
    const goalNumX = colX(colGoalX, 158, 0, 50, isRtl);
    const goalBarX = colX(colGoalX, 158, 54, 100, isRtl);

    ctx.save();
    ctx.direction = "ltr";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = canvasFont(900, 16, tokens.latinSansFamily);
    ctx.fillStyle = tierInkColor(goalTier, tokens);
    ctx.fillText(`${goalPct}%`, goalNumX + 25, midY + 0.5);
    ctx.restore();

    drawTierProgressBar(
      ctx,
      goalBarX,
      midY - 4.5,
      100,
      9,
      p.anytimeGoalProb / maxGoal,
      goalTier,
      isRtl,
      tokens
    );

    // 6. Assist %
    const assistPct =
      p.anytimeAssistProb !== null
        ? `${Math.round(p.anytimeAssistProb * 100)}%`
        : dict.common.notAvailable;
    ctx.save();
    ctx.direction = "ltr";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = canvasFont(700, 14.5, tokens.latinSansFamily);
    ctx.fillStyle = tokens.slate700;
    ctx.fillText(assistPct, colAssistX + 42, midY + 0.5);
    ctx.restore();

    // 7. Goal or Assist Return %
    const retPct = Math.round(p.goalOrAssistProb * 100);
    const retTier = resolveProbabilityTier(p.goalOrAssistProb, "returnProb");
    ctx.save();
    ctx.fillStyle =
      retTier === "elite"
        ? tokenWithAlpha(tokens.pitch, 0.14)
        : retTier === "strong"
          ? tokenWithAlpha(tokens.sky, 0.12)
          : tokens.slate100;
    drawRoundRect(ctx, colReturnX + 20, midY - 13, 72, 26, 8);
    ctx.fill();
    ctx.direction = "ltr";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = canvasFont(800, 14.5, tokens.latinSansFamily);
    ctx.fillStyle =
      retTier === "elite"
        ? tokens.pitchStrong
        : retTier === "strong"
          ? tokens.skyStrong
          : tokens.navyDeep;
    ctx.fillText(`${retPct}%`, colReturnX + 56, midY + 0.5);
    ctx.restore();

    // 8. xPts
    const xPtsText =
      p.xPts !== null ? p.xPts.toFixed(1) : dict.common.notAvailable;
    ctx.save();
    ctx.direction = "ltr";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = canvasFont(900, 16, tokens.latinSansFamily);
    ctx.fillStyle = tokens.skyStrong;
    ctx.fillText(xPtsText, colXptsX + 41, midY + 0.5);
    ctx.restore();

    // 9. Ownership % (highlighted emerald pill when <10% differential)
    const ownText = `${p.selectedByPercent.toFixed(1)}%`;
    ctx.save();
    if (p.isDifferential) {
      ctx.fillStyle = tokenWithAlpha(tokens.pitch, 0.15);
      drawRoundRect(ctx, colOwnX + 11, midY - 12, 68, 24, 12);
      ctx.fill();
    }
    ctx.direction = "ltr";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = canvasFont(800, 13.5, tokens.latinSansFamily);
    ctx.fillStyle = p.isDifferential ? tokens.pitchStrong : tokens.slate500;
    ctx.fillText(ownText, colOwnX + 45, midY + 0.5);
    ctx.restore();
  });

  shell.finish();
  return canvas;
}

/* ============================================================================
 * SHEET 4: GW RECAP OVERVIEW (3x3 Broadcast Highlights Grid)
 * ========================================================================== */

function formatCompactCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}K`;
  return String(n);
}

type RecapIconKind =
  | "star"
  | "captain"
  | "bought"
  | "xg"
  | "attack"
  | "over"
  | "xa"
  | "defence"
  | "under";

function drawRecapVectorIcon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  kind: RecapIconKind,
  tokens: ExpectedCanvasTokens
) {
  const cx = x + size / 2;
  const cy = y + size / 2;
  ctx.save();

  if (kind === "star") {
    ctx.beginPath();
    ctx.arc(cx, cy, size / 2, 0, Math.PI * 2);
    ctx.fillStyle = tokens.navy;
    ctx.fill();
    ctx.translate(x, y);
    ctx.scale(size / 64, size / 64);
    ctx.fillStyle = tokens.dreamStarFill;
    ctx.fill(new Path2D(DREAM_TEAM_STAR_PATH_D));
  } else if (kind === "captain") {
    ctx.beginPath();
    ctx.arc(cx, cy, size / 2, 0, Math.PI * 2);
    ctx.fillStyle = tokens.navyDeep;
    ctx.fill();
    ctx.strokeStyle = tokens.gold;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.direction = "ltr";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = canvasFont(900, 14, tokens.latinSansFamily);
    ctx.fillStyle = tokens.white;
    // i18n-exempt: universal FPL captain badge letter
    ctx.fillText("C", cx, cy + 0.5);
  } else if (kind === "bought") {
    ctx.fillStyle = tokens.pitchStrong;
    drawRoundRect(ctx, x, y, size, size, 8);
    ctx.fill();
    ctx.strokeStyle = tokens.white;
    ctx.lineWidth = 2.4;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(x + 8, y + size - 8);
    ctx.lineTo(x + size - 8, y + 8);
    ctx.moveTo(x + 11, y + 8);
    ctx.lineTo(x + size - 8, y + 8);
    ctx.lineTo(x + size - 8, y + size - 11);
    ctx.stroke();
  } else if (kind === "xa") {
    ctx.fillStyle = tokens.danger;
    drawRoundRect(ctx, x, y, size, size, 8);
    ctx.fill();
    ctx.direction = "ltr";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = canvasFont(900, 14, tokens.latinSansFamily);
    ctx.fillStyle = tokens.white;
    // i18n-exempt: universal football assist badge letter
    ctx.fillText("A", cx, cy + 0.5);
  } else if (kind === "xg") {
    ctx.beginPath();
    ctx.arc(cx, cy, size / 2, 0, Math.PI * 2);
    ctx.fillStyle = tokenWithAlpha(tokens.sky, 0.15);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.34, 0, Math.PI * 2);
    ctx.strokeStyle = tokens.sky;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.14, 0, Math.PI * 2);
    ctx.fillStyle = tokens.skyStrong;
    ctx.fill();
  } else if (kind === "attack") {
    ctx.fillStyle = tokenWithAlpha(tokens.pitch, 0.18);
    drawRoundRect(ctx, x, y, size, size, 8);
    ctx.fill();
    ctx.fillStyle = tokens.pitchStrong;
    ctx.beginPath();
    ctx.moveTo(cx, y + 5);
    ctx.lineTo(cx + 3, cy - 3);
    ctx.lineTo(x + size - 5, cy);
    ctx.lineTo(cx + 3, cy + 3);
    ctx.lineTo(cx, y + size - 5);
    ctx.lineTo(cx - 3, cy + 3);
    ctx.lineTo(x + 5, cy);
    ctx.lineTo(cx - 3, cy - 3);
    ctx.closePath();
    ctx.fill();
  } else if (kind === "defence") {
    ctx.fillStyle = tokens.navy;
    ctx.beginPath();
    ctx.moveTo(cx, y + 3);
    ctx.lineTo(x + size - 4, y + 7);
    ctx.lineTo(x + size - 4, cy + 1);
    ctx.quadraticCurveTo(x + size - 4, y + size - 4, cx, y + size - 2);
    ctx.quadraticCurveTo(x + 4, y + size - 4, x + 4, cy + 1);
    ctx.lineTo(x + 4, y + 7);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = tokens.pitch;
    ctx.lineWidth = 2.2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(cx - 4.5, cy + 0.5);
    ctx.lineTo(cx - 1, cy + 4);
    ctx.lineTo(cx + 5, cy - 3);
    ctx.stroke();
  } else if (kind === "over") {
    ctx.fillStyle = tokenWithAlpha(tokens.pitch, 0.16);
    drawRoundRect(ctx, x, y, size, size, 8);
    ctx.fill();
    ctx.strokeStyle = tokens.pitchStrong;
    ctx.lineWidth = 2.4;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(x + 6, y + size - 9);
    ctx.lineTo(cx - 1, cy);
    ctx.lineTo(cx + 2, cy + 3);
    ctx.lineTo(x + size - 6, y + 8);
    ctx.stroke();
  } else {
    ctx.fillStyle = tokenWithAlpha(tokens.danger, 0.14);
    drawRoundRect(ctx, x, y, size, size, 8);
    ctx.fill();
    ctx.strokeStyle = tokens.danger;
    ctx.lineWidth = 2.4;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(x + 6, y + 9);
    ctx.lineTo(cx - 1, cy);
    ctx.lineTo(cx + 2, cy - 3);
    ctx.lineTo(x + size - 6, y + size - 8);
    ctx.stroke();
  }

  ctx.restore();
}

async function renderRecapOverviewSheet(params: {
  recap: ExpectedGwRecap;
  locale: Locale;
  dict: Dictionary;
  tokens: ExpectedCanvasTokens;
}): Promise<HTMLCanvasElement | null> {
  const { recap, locale, dict, tokens } = params;
  const isRtl = locale === "ar";
  const copy = dict.expectedData.recap;
  const expCopy = dict.expectedData.exportImage;

  type CardItem = {
    kind: "player" | "club";
    icon: RecapIconKind;
    label: string;
    player?: ExpectedRecapPlayerHighlight;
    club?: ExpectedRecapClubHighlight;
    statValue: string;
    statUnit: string;
    boxBg: string;
    numColor: string;
    unitColor: string;
  };

  const items: CardItem[] = [];
  if (recap.mostPoints) {
    items.push({
      kind: "player",
      icon: "star",
      label: copy.mostPoints,
      player: recap.mostPoints,
      statValue:
        recap.mostPoints.value !== null ? String(recap.mostPoints.value) : "—",
      statUnit: copy.unitPts,
      boxBg: tokens.navy,
      numColor: tokens.pitch,
      unitColor: tokenWithAlpha(tokens.white, 0.85),
    });
  }
  if (recap.mostCaptained) {
    items.push({
      kind: "player",
      icon: "captain",
      label: copy.mostCaptained,
      player: recap.mostCaptained,
      statValue:
        recap.mostCaptained.value !== null
          ? formatCompactCount(recap.mostCaptained.value)
          : "—",
      statUnit:
        recap.mostCaptained.pct !== null &&
        recap.mostCaptained.pct !== undefined
          ? `${recap.mostCaptained.pct.toFixed(0)}% ${copy.unitCaptains}`
          : copy.unitCaptains,
      boxBg: tokens.slate100,
      numColor: tokens.navyDeep,
      unitColor: tokens.slate700,
    });
  }
  if (recap.mostBought) {
    items.push({
      kind: "player",
      icon: "bought",
      label: copy.mostBought,
      player: recap.mostBought,
      statValue:
        recap.mostBought.value !== null
          ? `+${formatCompactCount(recap.mostBought.value)}`
          : "—",
      statUnit: copy.unitBought,
      boxBg: tokenWithAlpha(tokens.pitch, 0.14),
      numColor: tokens.pitchStrong,
      unitColor: tokens.pitchStrong,
    });
  }
  if (recap.mostXg) {
    items.push({
      kind: "player",
      icon: "xg",
      label: copy.mostXg,
      player: recap.mostXg,
      statValue:
        recap.mostXg.value !== null ? recap.mostXg.value.toFixed(2) : "—",
      statUnit: copy.unitXg,
      boxBg: tokenWithAlpha(tokens.sky, 0.13),
      numColor: tokens.skyStrong,
      unitColor: tokens.skyStrong,
    });
  }
  if (recap.bestAttack) {
    items.push({
      kind: "club",
      icon: "attack",
      label: copy.bestAttack,
      club: recap.bestAttack,
      statValue: recap.bestAttack.value.toFixed(2),
      statUnit: copy.unitXg,
      boxBg: tokenWithAlpha(tokens.pitch, 0.14),
      numColor: tokens.pitchStrong,
      unitColor: tokens.pitchStrong,
    });
  }
  if (recap.xgOverperformer) {
    items.push({
      kind: "player",
      icon: "over",
      label: copy.xgOverperformer,
      player: recap.xgOverperformer,
      statValue:
        recap.xgOverperformer.value !== null
          ? `+${recap.xgOverperformer.value.toFixed(2)}`
          : "—",
      statUnit: copy.unitDelta,
      boxBg: tokenWithAlpha(tokens.pitch, 0.14),
      numColor: tokens.pitchStrong,
      unitColor: tokens.pitchStrong,
    });
  }
  if (recap.mostXa) {
    items.push({
      kind: "player",
      icon: "xa",
      label: copy.mostXa,
      player: recap.mostXa,
      statValue:
        recap.mostXa.value !== null ? recap.mostXa.value.toFixed(2) : "—",
      statUnit: copy.unitXa,
      boxBg: tokenWithAlpha(tokens.danger, 0.12),
      numColor: tokens.danger,
      unitColor: tokens.danger,
    });
  }
  if (recap.bestDefence) {
    items.push({
      kind: "club",
      icon: "defence",
      label: copy.bestDefence,
      club: recap.bestDefence,
      statValue: recap.bestDefence.value.toFixed(2),
      statUnit: copy.unitXgc,
      boxBg: tokenWithAlpha(tokens.sky, 0.13),
      numColor: tokens.skyStrong,
      unitColor: tokens.skyStrong,
    });
  }
  if (recap.xgUnderperformer) {
    items.push({
      kind: "player",
      icon: "under",
      label: copy.xgUnderperformer,
      player: recap.xgUnderperformer,
      statValue:
        recap.xgUnderperformer.value !== null
          ? recap.xgUnderperformer.value.toFixed(2)
          : "—",
      statUnit: copy.unitDelta,
      boxBg: tokenWithAlpha(tokens.danger, 0.12),
      numColor: tokens.danger,
      unitColor: tokens.danger,
    });
  }

  if (items.length === 0) return null;

  // Preload player portraits & club crests
  const playerCodes = new Map<number, number>();
  const teamCodes = new Map<number, number>();
  for (const item of items) {
    if (item.player) {
      playerCodes.set(item.player.playerId, item.player.code);
      teamCodes.set(item.player.team.id, item.player.team.code);
    }
    if (item.club) {
      teamCodes.set(item.club.team.id, item.club.team.code);
    }
  }

  const [portraitEntries, crestEntries] = await Promise.all([
    Promise.all(
      [...playerCodes.entries()].map(
        async ([id, code]) => [id, await loadPlayerPortrait(code, true)] as const
      )
    ),
    Promise.all(
      [...teamCodes.entries()].map(
        async ([id, code]) => [id, await loadClubCrest(code)] as const
      )
    ),
  ]);
  const portraitMap = new Map<number, HTMLImageElement | null>(portraitEntries);
  const crestMap = new Map<number, HTMLImageElement | null>(crestEntries);

  const outerPad = 28;
  const canvasW = 1160;
  const cardW = canvasW - outerPad * 2;
  const headerH = 148;
  const footerH = 44;

  const innerPadX = 24;
  const innerPadY = 24;
  const colGap = 18;
  const rowGap = 18;
  const cols = 3;
  const rowsCount = Math.ceil(items.length / cols);
  const tileW = (cardW - innerPadX * 2 - colGap * (cols - 1)) / cols;
  const tileH = 262;
  const gridH =
    innerPadY * 2 + rowsCount * tileH + Math.max(0, rowsCount - 1) * rowGap;
  const canvasH = outerPad * 2 + headerH + gridH + footerH;

  const dpr = 2;
  const canvas = document.createElement("canvas");
  canvas.width = canvasW * dpr;
  canvas.height = canvasH * dpr;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.scale(dpr, dpr);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  const pills: Array<{ text: string; accent: "pitch" | "gold" | "glass" }> = [];
  if (recap.averageScore !== null) {
    pills.push({
      text: format(copy.avgPoints, { pts: recap.averageScore }),
      accent: "glass",
    });
  }
  if (recap.highestScore !== null) {
    pills.push({
      text: format(copy.highPoints, { pts: recap.highestScore }),
      accent: "pitch",
    });
  }
  if (pills.length === 0) {
    pills.push({
      text: format(expCopy.gwBadge, { gw: recap.gameweekId }),
      accent: "gold",
    });
  }

  const shell = beginBroadcastCard({
    ctx,
    canvasW,
    canvasH,
    outerPad,
    headerH,
    footerH,
    title: format(expCopy.titleRecapOverview, { gw: recap.gameweekId }),
    pills,
    isRtl,
    tokens,
    dict,
  });

  ctx.fillStyle = tokens.slate100;
  ctx.fillRect(shell.cardX, shell.bodyY, shell.cardW, gridH);

  items.forEach((item, idx) => {
    const r = Math.floor(idx / cols);
    const c = idx % cols;
    const tx = colX(
      shell.cardX,
      shell.cardW,
      innerPadX + c * (tileW + colGap),
      tileW,
      isRtl
    );
    const ty = shell.bodyY + innerPadY + r * (tileH + rowGap);

    // Subtle Card Elevation Shadow
    ctx.save();
    ctx.fillStyle = tokenWithAlpha(tokens.navyDeep, 0.08);
    drawRoundRect(ctx, tx, ty + 4, tileW, tileH, 18);
    ctx.fill();
    ctx.restore();

    // Card Surface with Crisp Defined Border
    ctx.save();
    ctx.fillStyle = tokens.white;
    drawRoundRect(ctx, tx, ty, tileW, tileH, 18);
    ctx.fill();
    ctx.strokeStyle = tokenWithAlpha(tokens.navy, 0.18);
    ctx.lineWidth = 1.75;
    ctx.stroke();
    ctx.restore();

    // Row 1: Larger Vector Icon + Bold Prominent Card Title + Hairline Divider
    const iconSize = 32;
    const iconX = colX(tx, tileW, 16, iconSize, isRtl);
    drawRecapVectorIcon(ctx, iconX, ty + 14, iconSize, item.icon, tokens);

    const labelW = tileW - 32 - iconSize - 10;
    const labelX = colX(tx, tileW, 16 + iconSize + 10, labelW, isRtl);
    ctx.save();
    ctx.direction = isRtl ? "rtl" : "ltr";
    ctx.textAlign = isRtl ? "right" : "left";
    ctx.textBaseline = "middle";
    ctx.fillStyle = tokens.navyDeep;
    drawFittedText(
      ctx,
      item.label,
      isRtl ? labelX + labelW : labelX,
      ty + 30,
      labelW - 2,
      18,
      14,
      800,
      tokens.sansFamily
    );
    ctx.restore();

    ctx.fillStyle = tokens.slate200;
    ctx.fillRect(tx + 16, ty + 55, tileW - 32, 1);

    // Row 2: Enlarged HD Portrait / Club Crest + Larger Name & Club Subtitle
    const midY = ty + 118;
    const mediaSize = 84;
    const mediaX = colX(tx, tileW, 16, mediaSize, isRtl);
    const textW = tileW - 32 - mediaSize - 14;
    const textBoxX = colX(tx, tileW, 16 + mediaSize + 14, textW, isRtl);

    if (item.kind === "player" && item.player) {
      const p = item.player;
      drawCircularPortrait(
        ctx,
        portraitMap.get(p.playerId) ?? null,
        mediaX + mediaSize / 2,
        midY,
        mediaSize,
        tokens,
        tokens.slate300
      );

      const pName = locale === "ar" ? p.webNameAr || p.webName : p.webName;
      ctx.save();
      ctx.direction = isRtl ? "rtl" : "ltr";
      ctx.textAlign = isRtl ? "right" : "left";
      ctx.textBaseline = "middle";
      ctx.fillStyle = tokens.navyDeep;
      drawFittedText(
        ctx,
        pName,
        isRtl ? textBoxX + textW : textBoxX,
        midY - 13,
        textW,
        21,
        15,
        800,
        tokens.sansFamily
      );
      ctx.restore();

      const miniCrest = 19;
      const mcX = colX(textBoxX, textW, 0, miniCrest, isRtl);
      const clubImg = crestMap.get(p.team.id) ?? null;
      if (clubImg) {
        drawContained(ctx, clubImg, mcX, midY + 6, miniCrest);
      }

      const clubNameX = colX(
        textBoxX,
        textW,
        miniCrest + 6,
        textW - miniCrest - 6,
        isRtl
      );
      ctx.save();
      ctx.direction = isRtl ? "rtl" : "ltr";
      ctx.textAlign = isRtl ? "right" : "left";
      ctx.textBaseline = "middle";
      ctx.fillStyle = tokens.slate500;
      drawFittedText(
        ctx,
        clubDisplayName(p.team, locale, dict),
        isRtl ? clubNameX + (textW - miniCrest - 6) : clubNameX,
        midY + 15.5,
        textW - miniCrest - 8,
        14.5,
        11.5,
        600,
        tokens.sansFamily
      );
      ctx.restore();
    } else if (item.kind === "club" && item.club) {
      const cImg = crestMap.get(item.club.team.id) ?? null;
      if (cImg) {
        drawContained(ctx, cImg, mediaX + 5, midY - 37, 74);
      }
      ctx.save();
      ctx.direction = isRtl ? "rtl" : "ltr";
      ctx.textAlign = isRtl ? "right" : "left";
      ctx.textBaseline = "middle";
      ctx.fillStyle = tokens.navyDeep;
      drawFittedText(
        ctx,
        clubDisplayName(item.club.team, locale, dict),
        isRtl ? textBoxX + textW : textBoxX,
        midY + 1,
        textW,
        22,
        15.5,
        800,
        tokens.sansFamily
      );
      ctx.restore();
    }

    // Row 3: Full-Width Color-Coded Stat Readout Tile
    const statX = tx + 16;
    const statY = ty + 184;
    const statW = tileW - 32;
    const statH = 60;

    ctx.save();
    ctx.fillStyle = item.boxBg;
    drawRoundRect(ctx, statX, statY, statW, statH, 14);
    ctx.fill();

    // Big Stat Value on start side, Unit on end side
    ctx.direction = "ltr";
    ctx.textBaseline = "middle";
    ctx.textAlign = isRtl ? "right" : "left";
    ctx.font = canvasFont(900, 27, tokens.latinSansFamily);
    ctx.fillStyle = item.numColor;
    ctx.fillText(
      item.statValue,
      isRtl ? statX + statW - 16 : statX + 16,
      statY + statH / 2 + 1
    );

    ctx.direction = isRtl ? "rtl" : "ltr";
    ctx.textAlign = isRtl ? "left" : "right";
    ctx.fillStyle = item.unitColor;
    drawFittedText(
      ctx,
      item.statUnit,
      isRtl ? statX + 16 : statX + statW - 16,
      statY + statH / 2 + 1,
      statW - 130,
      15,
      12,
      800,
      tokens.sansFamily
    );
    ctx.restore();
  });

  shell.finish();
  return canvas;
}

/* ============================================================================
 * SHEET 5: GW RECAP ACTUAL CLUB xG / xGC TABLE
 * ========================================================================== */

async function renderRecapClubsSheet(params: {
  recap: ExpectedGwRecap;
  mode: "attack" | "defence";
  locale: Locale;
  dict: Dictionary;
  tokens: ExpectedCanvasTokens;
}): Promise<HTMLCanvasElement | null> {
  const { recap, mode, locale, dict, tokens } = params;
  const isAttack = mode === "attack";
  const sorted = [...recap.clubs].sort((a, b) => {
    if (isAttack) {
      if (b.xg !== a.xg) return b.xg - a.xg;
      return b.goalsFor - a.goalsFor;
    }
    if (a.xgc !== b.xgc) return a.xgc - b.xgc;
    return a.goalsAgainst - b.goalsAgainst;
  });
  if (sorted.length === 0) return null;

  const isRtl = locale === "ar";
  const copy = dict.expectedData.recap;
  const teamCopy = dict.expectedData.teams;
  const expCopy = dict.expectedData.exportImage;

  const crestEntries = await Promise.all(
    sorted.map(async (r) => [r.team.id, await loadClubCrest(r.team.code)] as const)
  );
  const crestMap = new Map<number, HTMLImageElement | null>(crestEntries);

  const outerPad = 28;
  const canvasW = 1080;
  const headerH = 148;
  const tableHeadH = 44;
  const rowH = 52;
  const footerH = 44;
  const canvasH =
    outerPad * 2 + headerH + tableHeadH + sorted.length * rowH + footerH;

  const dpr = 2;
  const canvas = document.createElement("canvas");
  canvas.width = canvasW * dpr;
  canvas.height = canvasH * dpr;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.scale(dpr, dpr);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  const shell = beginBroadcastCard({
    ctx,
    canvasW,
    canvasH,
    outerPad,
    headerH,
    footerH,
    title: isAttack
      ? format(expCopy.titleRecapAttack, { gw: recap.gameweekId })
      : format(expCopy.titleRecapDefence, { gw: recap.gameweekId }),
    pills: [
      { text: format(expCopy.gwBadge, { gw: recap.gameweekId }), accent: "gold" },
      {
        text: format(expCopy.clubsCountBadge, { count: sorted.length }),
        accent: "glass",
      },
    ],
    isRtl,
    tokens,
    dict,
  });

  const { cardX, cardW, bodyY } = shell;

  ctx.fillStyle = tokens.navy;
  ctx.fillRect(cardX, bodyY, cardW, tableHeadH);

  const headMidY = bodyY + tableHeadH / 2 + 0.5;
  const secAX = colX(cardX, cardW, 820, 86, isRtl);
  const secBX = colX(cardX, cardW, 914, 86, isRtl);

  ctx.save();
  ctx.font = canvasFont(800, 14, tokens.sansFamily);
  ctx.fillStyle = tokenWithAlpha(tokens.white, 0.9);
  ctx.textBaseline = "middle";
  ctx.direction = isRtl ? "rtl" : "ltr";

  const clubHeadX = colX(cardX, cardW, 24, 270, isRtl);
  ctx.textAlign = isRtl ? "right" : "left";
  ctx.fillText(copy.colClub, isRtl ? clubHeadX + 270 : clubHeadX, headMidY);

  const matchHeadX = colX(cardX, cardW, 302, 174, isRtl);
  ctx.textAlign = "center";
  ctx.fillText(copy.colMatch, matchHeadX + 87, headMidY);

  const barHeadX = colX(cardX, cardW, 488, 320, isRtl);
  ctx.textAlign = isRtl ? "right" : "left";
  ctx.fillText(
    isAttack ? copy.colXg : copy.colXgc,
    isRtl ? barHeadX + 320 : barHeadX,
    headMidY
  );

  ctx.textAlign = "center";
  ctx.fillText(isAttack ? copy.colGoals : copy.colConceded, secAX + 43, headMidY);
  ctx.fillText(isAttack ? copy.colXgc : copy.colXg, secBX + 43, headMidY);
  ctx.restore();

  const maxVal = isAttack
    ? Math.max(2.5, sorted[0]!.xg * 1.06)
    : Math.max(2.5, (sorted[sorted.length - 1]?.xgc ?? 2.5) * 1.06);

  sorted.forEach((row, idx) => {
    const ry = bodyY + tableHeadH + idx * rowH;
    const midY = ry + rowH / 2;

    ctx.fillStyle =
      idx === 0
        ? tokenWithAlpha(tokens.pitch, 0.06)
        : idx % 2 === 1
          ? tokens.slate50
          : tokens.white;
    ctx.fillRect(cardX, ry, cardW, rowH);

    if (idx === 0) {
      ctx.fillStyle = tokens.pitch;
      ctx.fillRect(isRtl ? cardX + cardW - 4 : cardX, ry, 4, rowH);
    }
    if (idx < sorted.length - 1) {
      ctx.fillStyle = tokens.slate200;
      ctx.fillRect(cardX, ry + rowH - 1, cardW, 1);
    }

    const rankX = colX(cardX, cardW, 24, 30, isRtl);
    drawRankPill(ctx, rankX, midY - 14, 28, idx + 1, tokens);

    const crestX = colX(cardX, cardW, 64, 32, isRtl);
    const crest = crestMap.get(row.team.id) ?? null;
    if (crest) drawContained(ctx, crest, crestX, midY - 15, 30);

    const nameX = colX(cardX, cardW, 106, 188, isRtl);
    ctx.save();
    ctx.direction = isRtl ? "rtl" : "ltr";
    ctx.textAlign = isRtl ? "right" : "left";
    ctx.textBaseline = "middle";
    ctx.fillStyle = tokens.navyDeep;
    drawFittedText(
      ctx,
      clubDisplayName(row.team, locale, dict),
      isRtl ? nameX + 188 : nameX,
      midY + 0.5,
      184,
      16,
      12.5,
      700,
      tokens.sansFamily
    );
    ctx.restore();

    // Match Opponent FDR Chip + Score Pill
    const fx = row.fixtures[0];
    if (fx) {
      const mColX = colX(cardX, cardW, 302, 174, isRtl);
      const chipW = 86;
      const scoreW = 48;
      const pairW = chipW + 6 + scoreW;
      const startX = mColX + (174 - pairW) / 2;
      drawFdrChip(
        ctx,
        startX,
        midY - 13,
        chipW,
        26,
        `${fx.opponent.shortName} (${fx.isHome ? teamCopy.homeShort : teamCopy.awayShort})`,
        fx.difficulty,
        tokens
      );

      ctx.save();
      ctx.fillStyle = tokens.slate100;
      drawRoundRect(ctx, startX + chipW + 6, midY - 13, scoreW, 26, 7);
      ctx.fill();
      ctx.direction = "ltr";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = canvasFont(800, 13, tokens.latinSansFamily);
      ctx.fillStyle = tokens.navyDeep;
      ctx.fillText(
        `${fx.goalsFor}–${fx.goalsAgainst}`,
        startX + chipW + 6 + scoreW / 2,
        midY + 0.5
      );
      ctx.restore();
    }

    // Bar + Primary Actual xG / xGC
    const val = isAttack ? row.xg : row.xgc;
    const tier: ExpectedProbTier = isAttack
      ? val >= 2.0
        ? "elite"
        : val >= 1.3
          ? "strong"
          : "low"
      : val <= 0.8
        ? "elite"
        : val <= 1.35
          ? "strong"
          : "mid";

    const barX = colX(cardX, cardW, 488, 236, isRtl);
    drawTierProgressBar(
      ctx,
      barX,
      midY - 6,
      236,
      12,
      val / maxVal,
      tier,
      isRtl,
      tokens
    );

    const valX = colX(cardX, cardW, 732, 76, isRtl);
    ctx.save();
    ctx.direction = "ltr";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = canvasFont(900, 18, tokens.latinSansFamily);
    ctx.fillStyle = tokens.navyDeep;
    ctx.fillText(val.toFixed(2), valX + 38, midY + 0.5);

    ctx.font = canvasFont(800, 15, tokens.latinSansFamily);
    ctx.fillStyle = tokens.slate700;
    ctx.fillText(
      String(isAttack ? row.goalsFor : row.goalsAgainst),
      secAX + 43,
      midY + 0.5
    );
    ctx.font = canvasFont(700, 14.5, tokens.latinSansFamily);
    ctx.fillStyle = tokens.slate500;
    ctx.fillText(
      (isAttack ? row.xgc : row.xg).toFixed(2),
      secBX + 43,
      midY + 0.5
    );
    ctx.restore();
  });

  shell.finish();
  return canvas;
}

/* ============================================================================
 * PUBLIC ENTRYPOINT
 * ========================================================================== */

export async function exportExpectedDataGraphic(
  params: ExpectedExportParams
): Promise<ExpectedExportResult | null> {
  if (typeof document !== "undefined" && document.fonts?.ready) {
    await document.fonts.ready;
  }

  const {
    sheet,
    gameweekId,
    teamMetric,
    clubs,
    matches,
    players,
    differentials,
    playerSort,
    recap,
    graphicLocale,
  } = params;

  const isRtl = graphicLocale === "ar";
  const dict = getDictionary(graphicLocale);
  const tokens = readExpectedCanvasTokens(isRtl);

  let canvas: HTMLCanvasElement | null = null;
  let filename = `doctorfpl-expected-gw${gameweekId}-${graphicLocale}.png`;

  if (sheet === "teams") {
    canvas = await renderClubsSheet({
      clubs,
      metric: teamMetric,
      gameweekId,
      locale: graphicLocale,
      dict,
      tokens,
    });
    filename = `doctorfpl-expected-clubs-${teamMetric}-gw${gameweekId}-${graphicLocale}.png`;
  } else if (sheet === "matches") {
    canvas = await renderMatchesSheet({
      matches,
      gameweekId,
      locale: graphicLocale,
      dict,
      tokens,
    });
    filename = `doctorfpl-expected-matches-gw${gameweekId}-${graphicLocale}.png`;
  } else if (sheet === "differentials") {
    const diffRows =
      differentials.length > 0
        ? differentials
        : players.filter((p) => p.isDifferential);
    canvas = await renderDifferentialsCardsSheet({
      rows: diffRows,
      gameweekId,
      locale: graphicLocale,
      dict,
      tokens,
    });
    filename = `doctorfpl-expected-differentials-gw${gameweekId}-${graphicLocale}.png`;
  } else if (sheet === "players") {
    canvas = await renderPlayersSheet({
      rows: players,
      isDifferentials: false,
      gameweekId,
      playerSort,
      locale: graphicLocale,
      dict,
      tokens,
    });
    filename = `doctorfpl-expected-players-gw${gameweekId}-${graphicLocale}.png`;
  } else if (sheet === "recapOverview" && recap) {
    canvas = await renderRecapOverviewSheet({
      recap,
      locale: graphicLocale,
      dict,
      tokens,
    });
    filename = `doctorfpl-gw${recap.gameweekId}-recap-${graphicLocale}.png`;
  } else if (
    (sheet === "recapAttack" || sheet === "recapDefence") &&
    recap
  ) {
    canvas = await renderRecapClubsSheet({
      recap,
      mode: sheet === "recapAttack" ? "attack" : "defence",
      locale: graphicLocale,
      dict,
      tokens,
    });
    filename = `doctorfpl-gw${recap.gameweekId}-recap-${sheet === "recapAttack" ? "xg" : "xgc"}-${graphicLocale}.png`;
  }

  if (!canvas) return null;

  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((b) => resolve(b), "image/png", 1);
  });
  if (!blob) return null;

  const dataUrl = URL.createObjectURL(blob);
  return {
    blob,
    dataUrl,
    filename,
    width: canvas.width,
    height: canvas.height,
  };
}
