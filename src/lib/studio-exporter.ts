"use client";

import { LION_CROWN_D, LION_HEX_BODY_D } from "@/components/brand-icons";
import { getDictionary } from "@/i18n/dictionaries";
import { proxyRemoteImageUrl } from "@/lib/image-proxy";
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
  FPL_CORNER_WEDGES,
  PL_CURVED_SAWTOOTH_RIBBONS,
  PL_FRAMED_SIDE_RIBBONS,
  PL_FULL_SAWTOOTH_RIBBONS,
  type CurvedRibbonSegment,
  type Point2D,
} from "@/lib/studio-patterns";
import {
  readStudioTokens,
  resolveClubPrimaryColor,
  resolveFdrColors,
  tokenWithAlpha,
  type ResolvedStudioTokens,
} from "@/lib/studio-tokens";
import {
  STUDIO_IMAGE_BACKGROUND_URLS,
  isLightStudioBackground,
  resolveEffectiveAvailability,
  resolveStudioBackgroundImageUrl,
  type StudioBackgroundId,
  type StudioCardSlot,
  type StudioEffectiveAvailability,
  type StudioManagerItem,
  type StudioNextFixture,
  type StudioPlayerCardState,
  type StudioPlayerItem,
  type StudioTeamRef,
} from "@/lib/studio-types";
import { getTeamBadge } from "@/lib/team-badge";
import { getTeamKit, getTeamKitCdnFallback } from "@/lib/team-kit";

const UNIT = ["p", "x"].join("");
const IMAGE_CACHE = new Map<string, HTMLImageElement>();

function fillPolygon(
  ctx: CanvasRenderingContext2D,
  pts: readonly Point2D[],
  fillStyle: string | CanvasGradient,
  alpha = 1
) {
  if (pts.length === 0) return;
  ctx.save();
  if (alpha < 1) ctx.globalAlpha = alpha;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i][0], pts[i][1]);
  }
  ctx.closePath();
  ctx.fillStyle = fillStyle;
  ctx.fill();
  ctx.restore();
}

function fillCurvedRibbon(
  ctx: CanvasRenderingContext2D,
  segs: readonly CurvedRibbonSegment[],
  fillStyle: string | CanvasGradient,
  alpha = 1
) {
  ctx.save();
  if (alpha < 1) ctx.globalAlpha = alpha;
  ctx.beginPath();
  for (const s of segs) {
    if (s.kind === "M") ctx.moveTo(s.x, s.y);
    else if (s.kind === "L") ctx.lineTo(s.x, s.y);
    else if (s.kind === "Q") ctx.quadraticCurveTo(s.cx, s.cy, s.x, s.y);
    else ctx.closePath();
  }
  ctx.fillStyle = fillStyle;
  ctx.fill();
  ctx.restore();
}

export function fontSpec(weight: number, size: number, family: string): string {
  return `${weight} ${Math.round(size)}${UNIT} ${family}`;
}

export function drawRoundedRect(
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

export function fitCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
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

/**
 * Draws centered text inside a tight badge/pill by stepping font size down
 * cleanly so standard ALL-CAPS fixtures (`MUN (H)`, `BOU (A)`) NEVER truncate.
 */
export function drawShrinkToFitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  maxWidth: number,
  startSize: number,
  minSize: number,
  weight: number,
  family: string
) {
  let size = startSize;
  ctx.font = fontSpec(weight, size, family);
  while (size > minSize && ctx.measureText(text).width > maxWidth) {
    size = Math.max(minSize, size - 0.5);
    ctx.font = fontSpec(weight, size, family);
  }
  ctx.fillText(fitCanvasText(ctx, text, maxWidth), cx, cy);
}

/**
 * Draws a crisp broadcast Warning Triangle with `!` for Doubtful (Yellow) or
 * Injured / Unavailable (Red) cards, matching `StudioStage` 1:1.
 */
export function drawAvailabilityTriangleBadge(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  severity: Exclude<StudioEffectiveAvailability, "none">,
  tokens: ResolvedStudioTokens
) {
  const fill = severity === "injured" ? tokens.danger : tokens.fplWarnYellow;
  const ink = severity === "injured" ? tokens.white : tokens.navyDeep;

  ctx.save();
  ctx.translate(x, y);
  const s = size / 24;
  ctx.scale(s, s);

  ctx.shadowColor = tokenWithAlpha(tokens.navyDeep, 0.32);
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 3;

  // Rounded equilateral warning triangle (24x24 viewBox)
  ctx.beginPath();
  ctx.moveTo(10.35, 3.35);
  ctx.quadraticCurveTo(12, 0.7, 13.65, 3.35);
  ctx.lineTo(22.3, 18.5);
  ctx.quadraticCurveTo(23.8, 21.1, 20.8, 21.1);
  ctx.lineTo(3.2, 21.1);
  ctx.quadraticCurveTo(0.2, 21.1, 1.7, 18.5);
  ctx.closePath();

  ctx.fillStyle = fill;
  ctx.fill();

  ctx.shadowColor = "transparent";
  ctx.strokeStyle = ink;
  ctx.lineWidth = 1.6;
  ctx.lineJoin = "round";
  ctx.stroke();

  // Bold Exclamation Stem
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.roundRect(10.75, 7.6, 2.5, 6.8, 1.25);
  ctx.fill();

  // Exclamation Dot
  ctx.beginPath();
  ctx.arc(12, 17.35, 1.45, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

export function loadImage(
  src: string,
  anonymous = false
): Promise<HTMLImageElement | null> {
  const cached = IMAGE_CACHE.get(src);
  if (cached && cached.complete && cached.naturalWidth > 0) {
    return Promise.resolve(cached);
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(result);
    };
    const timer = window.setTimeout(() => finish(null), 8000);
    const img = new window.Image();
    if (anonymous) img.crossOrigin = "anonymous";
    img.onload = () => {
      if (IMAGE_CACHE.size > 180) {
        const firstKey = IMAGE_CACHE.keys().next().value;
        if (firstKey) IMAGE_CACHE.delete(firstKey);
      }
      IMAGE_CACHE.set(src, img);
      finish(img);
    };
    img.onerror = () => finish(null);
    img.src = src;
  });
}

export async function loadTeamBadgeImg(
  teamCode: number
): Promise<HTMLImageElement | null> {
  const url = getTeamBadge(teamCode);
  if (!url) return null;
  const viaProxy = await loadImage(proxyRemoteImageUrl(url), false);
  if (viaProxy) return viaProxy;
  return loadImage(url, true);
}

export async function loadKitVisual(
  teamCode: number,
  isGk: boolean
): Promise<HTMLImageElement | null> {
  const localKit = getTeamKit(teamCode, isGk);
  if (localKit) {
    const kitImg = await loadImage(localKit, false);
    if (kitImg) return kitImg;
  }
  const cdnKit = getTeamKitCdnFallback(teamCode, isGk);
  if (cdnKit) {
    const kitImg = await loadImage(cdnKit, true);
    if (kitImg) return kitImg;
  }
  return null;
}

export type LoadedSlotVisual = {
  img: HTMLImageElement | null;
  kind: "photo" | "kit" | "crest";
};

/**
 * Shared high-res player visual loader (`500x500 -> 110x140 -> local 3D kit`).
 */
export async function loadPlayerVisual(params: {
  player: StudioPlayerItem;
  mode: "photo" | "kit";
  customPhotoUrl?: string | null;
}): Promise<LoadedSlotVisual> {
  const { player, mode, customPhotoUrl } = params;

  if (customPhotoUrl) {
    const customImg = await loadImage(customPhotoUrl, false);
    if (customImg) return { img: customImg, kind: "photo" };
  }

  const isGk = player.positionId === 1;
  if (mode === "kit") {
    const kitImg = await loadKitVisual(player.team.code, isGk);
    return { img: kitImg, kind: "kit" };
  }

  const hdUrl = getPlayerImage(player.code, 500);
  if (hdUrl) {
    const viaHdProxy = await loadImage(proxyRemoteImageUrl(hdUrl), false);
    if (viaHdProxy) return { img: viaHdProxy, kind: "photo" };
  }

  const midUrl = getPlayerImage(player.code, 110);
  if (midUrl) {
    const viaMidProxy = await loadImage(proxyRemoteImageUrl(midUrl), false);
    if (viaMidProxy) return { img: viaMidProxy, kind: "photo" };
  }

  const fallbackKit = await loadKitVisual(player.team.code, isGk);
  return { img: fallbackKit, kind: "kit" };
}

async function loadSlotVisual(params: {
  slot: StudioCardSlot;
  player?: StudioPlayerItem;
  manager?: StudioManagerItem;
  globalVisualMode: "photo" | "kit";
}): Promise<LoadedSlotVisual> {
  const { slot, player, manager, globalVisualMode } = params;

  // 1. User-uploaded custom photo on this card always takes top priority
  if (slot.customPhotoUrl) {
    const customImg = await loadImage(slot.customPhotoUrl, false);
    if (customImg) return { img: customImg, kind: "photo" };
  }

  const team = player?.team ?? manager?.team;
  if (!team) return { img: null, kind: "photo" };

  const mode = slot.visualModeOverride ?? globalVisualMode;

  if (mode === "crest") {
    const crest = await loadTeamBadgeImg(team.code);
    return { img: crest, kind: "crest" };
  }

  if (mode === "kit") {
    const isGk = player ? player.positionId === 1 : false;
    const kitImg = await loadKitVisual(team.code, isGk);
    return { img: kitImg, kind: "kit" };
  }

  // Manager photo mode (local verified WebP -> fallback to club crest -> 3D kit)
  if (manager) {
    if (manager.imageSrc) {
      const mgrImg = await loadImage(manager.imageSrc, false);
      if (mgrImg) return { img: mgrImg, kind: "photo" };
    }
    const crest = await loadTeamBadgeImg(team.code);
    if (crest) return { img: crest, kind: "crest" };
    const kitImg = await loadKitVisual(team.code, false);
    return { img: kitImg, kind: "kit" };
  }

  // Player photo mode (500x500 -> 110x140 -> 3D kit)
  if (player) {
    const hdUrl = getPlayerImage(player.code, 500);
    if (hdUrl) {
      const viaHdProxy = await loadImage(proxyRemoteImageUrl(hdUrl), false);
      if (viaHdProxy) return { img: viaHdProxy, kind: "photo" };
    }

    const midUrl = getPlayerImage(player.code, 110);
    if (midUrl) {
      const viaMidProxy = await loadImage(proxyRemoteImageUrl(midUrl), false);
      if (viaMidProxy) return { img: viaMidProxy, kind: "photo" };
    }

    const fallbackKit = await loadKitVisual(
      player.team.code,
      player.positionId === 1
    );
    return { img: fallbackKit, kind: "kit" };
  }

  return { img: null, kind: "photo" };
}

export function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  w: number,
  h: number
) {
  const imgRatio = img.naturalWidth / img.naturalHeight;
  const targetRatio = w / h;
  let drawW = w;
  let drawH = h;
  let dx = 0;
  let dy = 0;

  if (imgRatio > targetRatio) {
    drawW = h * imgRatio;
    dx = (w - drawW) / 2;
  } else {
    drawH = w / imgRatio;
    dy = (h - drawH) / 2;
  }
  ctx.drawImage(img, dx, dy, drawW, drawH);
}

function createPolygonFadeGradient(
  ctx: CanvasRenderingContext2D,
  pts: readonly Point2D[],
  stops: readonly [number, string][]
): CanvasGradient {
  let minX = Infinity;
  let maxX = -Infinity;
  for (const [x] of pts) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
  }
  const grad = ctx.createLinearGradient(minX, 0, maxX, 0);
  for (const [offset, color] of stops) {
    grad.addColorStop(offset, color);
  }
  return grad;
}

function createCurvedFadeGradient(
  ctx: CanvasRenderingContext2D,
  segs: readonly CurvedRibbonSegment[],
  stops: readonly [number, string][]
): CanvasGradient {
  let minX = Infinity;
  let maxX = -Infinity;
  for (const s of segs) {
    if (s.kind === "M" || s.kind === "L" || s.kind === "Q") {
      if (s.x < minX) minX = s.x;
      if (s.x > maxX) maxX = s.x;
    }
  }
  const grad = ctx.createLinearGradient(minX, 0, maxX, 0);
  for (const [offset, color] of stops) {
    grad.addColorStop(offset, color);
  }
  return grad;
}

/**
 * Draws all 30 procedural backgrounds matching `StudioBackgroundSvg` 1:1 on Canvas2D.
 */
export function drawStudioBackground(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  bgId: StudioBackgroundId,
  tokens: ResolvedStudioTokens,
  customBgImg: HTMLImageElement | null
) {
  if (
    (bgId === "custom" || Boolean(STUDIO_IMAGE_BACKGROUND_URLS[bgId])) &&
    customBgImg
  ) {
    drawCoverImage(ctx, customBgImg, w, h);
    return;
  }

  const scale = Math.max(w / 1000, h / 1000);
  const ox = (w - 1000 * scale) / 2;
  const oy = (h - 1000 * scale) / 2;

  ctx.save();
  ctx.translate(ox, oy);
  ctx.scale(scale, scale);

  const whiteFadeStops: readonly [number, string][] = [
    [0, tokenWithAlpha(tokens.white, 0.28)],
    [0.55, tokenWithAlpha(tokens.white, 0.09)],
    [1, tokenWithAlpha(tokens.white, 0)],
  ];
  const pearlFadeStops: readonly [number, string][] = [
    [0, tokenWithAlpha(tokens.pearl, 0.88)],
    [0.6, tokenWithAlpha(tokens.slate100, 0.45)],
    [1, tokenWithAlpha(tokens.white, 0)],
  ];
  const plumFadeStops: readonly [number, string][] = [
    [0, tokenWithAlpha(tokens.plViolet, 0.92)],
    [0.58, tokenWithAlpha(tokens.plPlumMid, 0.45)],
    [1, tokenWithAlpha(tokens.plPlumDark, 0)],
  ];
  const goldFadeStops: readonly [number, string][] = [
    [0, tokenWithAlpha(tokens.gold, 0.52)],
    [0.6, tokenWithAlpha(tokens.gold, 0.16)],
    [1, tokenWithAlpha(tokens.gold, 0)],
  ];
  const docMintFadeStops: readonly [number, string][] = [
    [0, tokenWithAlpha(tokens.pitch, 0.46)],
    [0.55, tokenWithAlpha(tokens.skyBright, 0.18)],
    [1, tokenWithAlpha(tokens.navy, 0)],
  ];
  const docLightFadeStops: readonly [number, string][] = [
    [0, tokenWithAlpha(tokens.navy, 0.14)],
    [0.65, tokenWithAlpha(tokens.pitch, 0.1)],
    [1, tokenWithAlpha(tokens.white, 0)],
  ];

  const drawFullSawtooth = (
    stops: readonly [number, string][],
    alpha = 1
  ) => {
    for (const pts of PL_FULL_SAWTOOTH_RIBBONS) {
      fillPolygon(
        ctx,
        pts,
        createPolygonFadeGradient(ctx, pts, stops),
        alpha
      );
    }
  };

  const drawCurvedSawtooth = (
    stops: readonly [number, string][],
    alpha = 1
  ) => {
    for (const segs of PL_CURVED_SAWTOOTH_RIBBONS) {
      fillCurvedRibbon(
        ctx,
        segs,
        createCurvedFadeGradient(ctx, segs, stops),
        alpha
      );
    }
  };

  if (bgId === "pl_blue_violet") {
    const base = ctx.createLinearGradient(0, 0, 1000, 1000);
    base.addColorStop(0, tokens.plCyan);
    base.addColorStop(0.42, tokens.fplBlue);
    base.addColorStop(0.76, tokens.fplIndigo);
    base.addColorStop(1, tokens.plViolet);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 1000, 1000);
    drawFullSawtooth(whiteFadeStops);
  } else if (bgId === "pl_dark_plum") {
    ctx.fillStyle = tokens.plPlumDark;
    ctx.fillRect(0, 0, 1000, 1000);
    fillPolygon(
      ctx,
      PL_FRAMED_SIDE_RIBBONS.leftInner,
      createPolygonFadeGradient(ctx, PL_FRAMED_SIDE_RIBBONS.leftInner, plumFadeStops)
    );
    fillPolygon(
      ctx,
      PL_FRAMED_SIDE_RIBBONS.leftOuter,
      createPolygonFadeGradient(ctx, PL_FRAMED_SIDE_RIBBONS.leftOuter, plumFadeStops),
      0.72
    );
    fillPolygon(
      ctx,
      PL_FRAMED_SIDE_RIBBONS.rightInner,
      createPolygonFadeGradient(ctx, PL_FRAMED_SIDE_RIBBONS.rightInner, plumFadeStops)
    );
    fillPolygon(
      ctx,
      PL_FRAMED_SIDE_RIBBONS.rightOuter,
      createPolygonFadeGradient(ctx, PL_FRAMED_SIDE_RIBBONS.rightOuter, plumFadeStops),
      0.75
    );
  } else if (bgId === "pl_pink_plum_bold") {
    const base = ctx.createLinearGradient(0, 0, 1000, 1000);
    base.addColorStop(0, tokens.plRose);
    base.addColorStop(0.5, tokens.plPurple);
    base.addColorStop(1, tokens.plViolet);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 1000, 1000);
    for (const segs of PL_CURVED_SAWTOOTH_RIBBONS) {
      fillCurvedRibbon(ctx, segs, tokens.plPlum, 0.92);
    }
  } else if (bgId === "pl_violet_cyan_side") {
    const base = ctx.createLinearGradient(0, 1000, 1000, 0);
    base.addColorStop(0, tokens.plPlumDark);
    base.addColorStop(0.48, tokens.plPlumMid);
    base.addColorStop(1, tokens.plVioletBright);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 1000, 1000);

    const sideGrad = ctx.createLinearGradient(640, 0, 1000, 1000);
    sideGrad.addColorStop(0, tokenWithAlpha(tokens.plCyan, 0.95));
    sideGrad.addColorStop(0.55, tokenWithAlpha(tokens.fplBlue, 0.88));
    sideGrad.addColorStop(1, tokenWithAlpha(tokens.plViolet, 0.65));

    fillPolygon(ctx, PL_FRAMED_SIDE_RIBBONS.rightInner, sideGrad, 0.42);
    fillPolygon(ctx, PL_FRAMED_SIDE_RIBBONS.rightOuter, sideGrad, 1);
  } else if (bgId === "pl_mint_plum_bold") {
    const base = ctx.createLinearGradient(0, 1000, 1000, 0);
    base.addColorStop(0, tokens.plLime);
    base.addColorStop(0.45, tokens.plGreen);
    base.addColorStop(1, tokens.plCyan);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 1000, 1000);
    for (const segs of PL_CURVED_SAWTOOTH_RIBBONS) {
      fillCurvedRibbon(ctx, segs, tokens.plPlumDark, 0.9);
    }
  } else if (bgId === "pl_sunset_coral") {
    const base = ctx.createLinearGradient(0, 1000, 1000, 0);
    base.addColorStop(0, tokens.plOrange);
    base.addColorStop(0.48, tokens.plPink);
    base.addColorStop(1, tokens.plPurple);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 1000, 1000);
    drawFullSawtooth(whiteFadeStops);
  } else if (bgId === "pl_crimson_plum") {
    const base = ctx.createLinearGradient(0, 0, 1000, 1000);
    base.addColorStop(0, tokens.plPlumDark);
    base.addColorStop(0.48, tokens.plCrimson);
    base.addColorStop(1, tokens.plOrange);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 1000, 1000);
    drawFullSawtooth(whiteFadeStops);
  } else if (bgId === "pl_gold_plum_sweep") {
    const base = ctx.createLinearGradient(0, 1000, 1000, 0);
    base.addColorStop(0, tokens.plPlumDark);
    base.addColorStop(0.56, tokens.plPlumMid);
    base.addColorStop(1, tokens.gold);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 1000, 1000);
    drawCurvedSawtooth(goldFadeStops);
  } else if (bgId === "pl_lime_emerald") {
    const base = ctx.createLinearGradient(0, 0, 1000, 1000);
    base.addColorStop(0, tokens.plLime);
    base.addColorStop(0.52, tokens.plGreen);
    base.addColorStop(1, tokens.plTeal);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 1000, 1000);
    drawCurvedSawtooth(whiteFadeStops);
  } else if (bgId === "pl_mint_cyan") {
    const base = ctx.createLinearGradient(0, 1000, 1000, 0);
    base.addColorStop(0, tokens.plLime);
    base.addColorStop(0.45, tokens.plGreen);
    base.addColorStop(1, tokens.plCyan);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 1000, 1000);
    drawCurvedSawtooth(whiteFadeStops);
  } else if (bgId === "pl_teal_lime") {
    const base = ctx.createLinearGradient(0, 1000, 1000, 0);
    base.addColorStop(0, tokens.plTealDeep);
    base.addColorStop(0.56, tokens.plTeal);
    base.addColorStop(1, tokens.plLime);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 1000, 1000);
    drawFullSawtooth(whiteFadeStops);
  } else if (bgId === "pl_pearl_white") {
    ctx.fillStyle = tokens.white;
    ctx.fillRect(0, 0, 1000, 1000);
    drawFullSawtooth(pearlFadeStops);
  } else if (bgId === "pl_split_cyan") {
    ctx.fillStyle = tokens.white;
    ctx.fillRect(0, 0, 1000, 1000);
    drawFullSawtooth(pearlFadeStops);

    const panelGrad = ctx.createLinearGradient(-60, -40, 450, 1040);
    panelGrad.addColorStop(0, tokens.plCyan);
    panelGrad.addColorStop(0.42, tokens.fplBlue);
    panelGrad.addColorStop(0.76, tokens.fplIndigo);
    panelGrad.addColorStop(1, tokens.plViolet);
    drawRoundedRect(ctx, -60, -40, 510, 1080, 72);
    ctx.fillStyle = panelGrad;
    ctx.fill();

    fillPolygon(
      ctx,
      PL_FULL_SAWTOOTH_RIBBONS[0],
      createPolygonFadeGradient(ctx, PL_FULL_SAWTOOTH_RIBBONS[0], whiteFadeStops)
    );
    fillPolygon(
      ctx,
      PL_FULL_SAWTOOTH_RIBBONS[1],
      createPolygonFadeGradient(ctx, PL_FULL_SAWTOOTH_RIBBONS[1], whiteFadeStops),
      0.65
    );
  } else if (bgId === "pl_split_coral") {
    ctx.fillStyle = tokens.white;
    ctx.fillRect(0, 0, 1000, 1000);
    drawFullSawtooth(pearlFadeStops);

    const panelGrad = ctx.createLinearGradient(0, 1060, 1040, 530);
    panelGrad.addColorStop(0, tokens.plOrange);
    panelGrad.addColorStop(0.48, tokens.plPink);
    panelGrad.addColorStop(1, tokens.plPurple);
    drawRoundedRect(ctx, -40, 530, 1080, 530, 72);
    ctx.fillStyle = panelGrad;
    ctx.fill();

    fillPolygon(
      ctx,
      PL_FULL_SAWTOOTH_RIBBONS[1],
      createPolygonFadeGradient(ctx, PL_FULL_SAWTOOTH_RIBBONS[1], whiteFadeStops),
      0.45
    );
    fillPolygon(
      ctx,
      PL_FULL_SAWTOOTH_RIBBONS[2],
      createPolygonFadeGradient(ctx, PL_FULL_SAWTOOTH_RIBBONS[2], whiteFadeStops),
      0.45
    );
  } else if (bgId === "pl_split_lime") {
    ctx.fillStyle = tokens.white;
    ctx.fillRect(0, 0, 1000, 1000);
    drawFullSawtooth(pearlFadeStops);

    const panelGrad = ctx.createLinearGradient(560, -40, 1060, 1040);
    panelGrad.addColorStop(0, tokens.plLime);
    panelGrad.addColorStop(0.52, tokens.plGreen);
    panelGrad.addColorStop(1, tokens.plTeal);
    drawRoundedRect(ctx, 560, -40, 500, 1080, 72);
    ctx.fillStyle = panelGrad;
    ctx.fill();

    fillPolygon(
      ctx,
      PL_FULL_SAWTOOTH_RIBBONS[2],
      createPolygonFadeGradient(ctx, PL_FULL_SAWTOOTH_RIBBONS[2], whiteFadeStops),
      0.55
    );
    fillPolygon(
      ctx,
      PL_FULL_SAWTOOTH_RIBBONS[3],
      createPolygonFadeGradient(ctx, PL_FULL_SAWTOOTH_RIBBONS[3], whiteFadeStops)
    );
  } else if (bgId === "fpl_cyber_wave") {
    const base = ctx.createLinearGradient(0, 0, 1000, 1000);
    base.addColorStop(0, tokens.plCyan);
    base.addColorStop(0.42, tokens.fplBlue);
    base.addColorStop(0.78, tokens.fplIndigo);
    base.addColorStop(1, tokens.fplBannerViolet);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 1000, 1000);

    const wedgeGrad = ctx.createLinearGradient(0, 0, 1000, 1000);
    wedgeGrad.addColorStop(0, tokenWithAlpha(tokens.fplMint, 0.88));
    wedgeGrad.addColorStop(0.52, tokenWithAlpha(tokens.fplCyan, 0.55));
    wedgeGrad.addColorStop(1, tokenWithAlpha(tokens.plViolet, 0.72));
    fillPolygon(ctx, FPL_CORNER_WEDGES.topRight, wedgeGrad);
    fillPolygon(ctx, FPL_CORNER_WEDGES.bottomLeft, wedgeGrad);

    for (const off of [0, 14, 28, 42]) {
      ctx.strokeStyle = tokenWithAlpha(tokens.fplMint, 0.62 - off * 0.01);
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(690 + off, -20);
      ctx.bezierCurveTo(760 + off, 120, 865 + off, 200, 1040, 270 + off);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(-30, 610 + off);
      ctx.bezierCurveTo(
        110 + off,
        730 + off,
        185 + off,
        840 + off,
        310 + off,
        1040
      );
      ctx.stroke();
    }
  } else if (bgId === "fpl_aurora") {
    const base = ctx.createLinearGradient(0, 0, 1000, 1000);
    base.addColorStop(0, tokens.fplBannerViolet);
    base.addColorStop(0.38, tokens.fplIndigo);
    base.addColorStop(0.72, tokens.fplBlue);
    base.addColorStop(1, tokens.fplCyan);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 1000, 1000);

    const rib = ctx.createLinearGradient(0, 1000, 1000, 0);
    rib.addColorStop(0, tokenWithAlpha(tokens.fplMint, 0.6));
    rib.addColorStop(0.5, tokenWithAlpha(tokens.fplCyan, 0.32));
    rib.addColorStop(1, tokenWithAlpha(tokens.fplBannerViolet, 0.14));

    ctx.fillStyle = rib;
    ctx.beginPath();
    ctx.moveTo(520, -40);
    ctx.bezierCurveTo(660, 110, 740, 160, 1040, 190);
    ctx.lineTo(1040, -40);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = tokenWithAlpha(tokens.fplMint, 0.28);
    ctx.beginPath();
    ctx.moveTo(650, -20);
    ctx.bezierCurveTo(770, 150, 840, 280, 1040, 370);
    ctx.lineTo(1040, 130);
    ctx.bezierCurveTo(890, 120, 790, 60, 720, -20);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = rib;
    ctx.beginPath();
    ctx.moveTo(-40, 640);
    ctx.bezierCurveTo(160, 690, 270, 810, 380, 1040);
    ctx.lineTo(-40, 1040);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = tokenWithAlpha(tokens.fplMint, 0.34);
    ctx.beginPath();
    ctx.moveTo(-40, 760);
    ctx.bezierCurveTo(120, 790, 220, 880, 300, 1040);
    ctx.lineTo(140, 1040);
    ctx.bezierCurveTo(90, 920, 20, 860, -40, 840);
    ctx.closePath();
    ctx.fill();
  } else if (bgId === "fpl_magenta_pulse") {
    const base = ctx.createLinearGradient(0, 0, 1000, 1000);
    base.addColorStop(0, tokens.plPlum);
    base.addColorStop(0.52, tokens.plPink);
    base.addColorStop(1, tokens.fplIndigo);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 1000, 1000);
    drawFullSawtooth(whiteFadeStops);
  } else if (bgId === "fpl_midnight_neon") {
    const base = ctx.createLinearGradient(0, 0, 1000, 1000);
    base.addColorStop(0, tokens.fplIndigoDeep);
    base.addColorStop(0.55, tokens.navyDeep);
    base.addColorStop(1, tokens.plPlumDark);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 1000, 1000);

    const g1 = ctx.createRadialGradient(820, 180, 10, 820, 180, 600);
    g1.addColorStop(0, tokenWithAlpha(tokens.fplCyan, 0.45));
    g1.addColorStop(0.45, tokenWithAlpha(tokens.fplBannerViolet, 0.22));
    g1.addColorStop(1, tokenWithAlpha(tokens.fplIndigoDeep, 0));
    ctx.fillStyle = g1;
    ctx.fillRect(0, 0, 1000, 1000);

    const g2 = ctx.createRadialGradient(140, 880, 10, 140, 880, 550);
    g2.addColorStop(0, tokenWithAlpha(tokens.fplMint, 0.34));
    g2.addColorStop(1, tokenWithAlpha(tokens.navyDeep, 0));
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, 1000, 1000);

    drawFullSawtooth(whiteFadeStops, 0.35);
  } else if (bgId === "fpl_trophy_gold") {
    const base = ctx.createLinearGradient(0, 0, 1000, 1000);
    base.addColorStop(0, tokens.plPlumDark);
    base.addColorStop(0.52, tokens.navyDeep);
    base.addColorStop(1, tokens.carbon);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 1000, 1000);

    fillPolygon(
      ctx,
      PL_FRAMED_SIDE_RIBBONS.leftInner,
      createPolygonFadeGradient(ctx, PL_FRAMED_SIDE_RIBBONS.leftInner, goldFadeStops)
    );
    fillPolygon(
      ctx,
      PL_FRAMED_SIDE_RIBBONS.leftOuter,
      createPolygonFadeGradient(ctx, PL_FRAMED_SIDE_RIBBONS.leftOuter, goldFadeStops),
      0.6
    );
    fillPolygon(
      ctx,
      PL_FRAMED_SIDE_RIBBONS.rightInner,
      createPolygonFadeGradient(ctx, PL_FRAMED_SIDE_RIBBONS.rightInner, goldFadeStops)
    );
    fillPolygon(
      ctx,
      PL_FRAMED_SIDE_RIBBONS.rightOuter,
      createPolygonFadeGradient(ctx, PL_FRAMED_SIDE_RIBBONS.rightOuter, goldFadeStops),
      0.65
    );
  } else if (
    bgId === "pitch_stripes" ||
    bgId === "pitch_diagonal" ||
    bgId === "pitch_circle"
  ) {
    ctx.fillStyle = tokens.turfB;
    ctx.fillRect(0, 0, 1000, 1000);

    if (bgId === "pitch_diagonal") {
      ctx.save();
      ctx.translate(500, 500);
      ctx.rotate((-24 * Math.PI) / 180);
      ctx.translate(-500, -500);
      ctx.fillStyle = tokenWithAlpha(tokens.turfA, 0.88);
      for (const idx of [-4, -2, 0, 2, 4, 6, 8, 10, 12]) {
        ctx.fillRect(-350, idx * 110, 1700, 110);
      }
      ctx.restore();
    } else {
      ctx.fillStyle =
        bgId === "pitch_circle"
          ? tokenWithAlpha(tokens.turfA, 0.58)
          : tokens.turfA;
      for (let idx = 0; idx < 10; idx += 2) {
        ctx.fillRect(0, idx * 100, 1000, 100);
      }
    }

    const flood = ctx.createRadialGradient(500, 420, 20, 500, 420, 720);
    flood.addColorStop(0, tokenWithAlpha(tokens.fplMint, 0.16));
    flood.addColorStop(0.65, tokenWithAlpha(tokens.turfB, 0));
    flood.addColorStop(1, tokenWithAlpha(tokens.dugout, 0.42));
    ctx.fillStyle = flood;
    ctx.fillRect(0, 0, 1000, 1000);

    if (bgId === "pitch_circle") {
      ctx.strokeStyle = tokenWithAlpha(tokens.white, 0.18);
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(0, 500);
      ctx.lineTo(1000, 500);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(500, 500, 225, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = tokenWithAlpha(tokens.white, 0.22);
      ctx.beginPath();
      ctx.arc(500, 500, 12, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (bgId === "doctor_navy") {
    const base = ctx.createLinearGradient(0, 0, 1000, 1000);
    base.addColorStop(0, tokens.navyDeep);
    base.addColorStop(0.55, tokens.navy);
    base.addColorStop(1, tokens.navyLight);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 1000, 1000);
    drawFullSawtooth(docMintFadeStops);
  } else if (bgId === "doctor_navy_bold_curve") {
    const base = ctx.createLinearGradient(0, 0, 1000, 1000);
    base.addColorStop(0, tokens.navyDeep);
    base.addColorStop(0.55, tokens.navy);
    base.addColorStop(1, tokens.navyLight);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 1000, 1000);

    const boldCyanGrad = ctx.createLinearGradient(0, 0, 1000, 1000);
    boldCyanGrad.addColorStop(0, tokenWithAlpha(tokens.pitch, 0.82));
    boldCyanGrad.addColorStop(0.52, tokenWithAlpha(tokens.skyBright, 0.68));
    boldCyanGrad.addColorStop(1, tokenWithAlpha(tokens.action, 0.45));

    for (const segs of PL_CURVED_SAWTOOTH_RIBBONS) {
      fillCurvedRibbon(ctx, segs, boldCyanGrad);
    }
  } else if (bgId === "doctor_navy_plum") {
    const base = ctx.createLinearGradient(0, 0, 1000, 1000);
    base.addColorStop(0, tokens.navyDeep);
    base.addColorStop(0.55, tokens.fplIndigoDeep);
    base.addColorStop(1, tokens.plPlum);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 1000, 1000);

    fillPolygon(
      ctx,
      PL_FRAMED_SIDE_RIBBONS.leftInner,
      createPolygonFadeGradient(ctx, PL_FRAMED_SIDE_RIBBONS.leftInner, docMintFadeStops)
    );
    fillPolygon(
      ctx,
      PL_FRAMED_SIDE_RIBBONS.leftOuter,
      createPolygonFadeGradient(ctx, PL_FRAMED_SIDE_RIBBONS.leftOuter, docMintFadeStops),
      0.65
    );
    fillPolygon(
      ctx,
      PL_FRAMED_SIDE_RIBBONS.rightInner,
      createPolygonFadeGradient(ctx, PL_FRAMED_SIDE_RIBBONS.rightInner, docMintFadeStops)
    );
    fillPolygon(
      ctx,
      PL_FRAMED_SIDE_RIBBONS.rightOuter,
      createPolygonFadeGradient(ctx, PL_FRAMED_SIDE_RIBBONS.rightOuter, docMintFadeStops),
      0.65
    );
  } else if (bgId === "doctor_mint_wave") {
    const base = ctx.createLinearGradient(0, 0, 1000, 1000);
    base.addColorStop(0, tokens.navyDeep);
    base.addColorStop(0.48, tokens.navy);
    base.addColorStop(0.85, tokens.pitchStrong);
    base.addColorStop(1, tokens.pitch);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 1000, 1000);
    drawCurvedSawtooth(whiteFadeStops, 0.6);
  } else if (bgId === "doctor_royal_sky") {
    const base = ctx.createLinearGradient(0, 0, 1000, 1000);
    base.addColorStop(0, tokens.navyDeep);
    base.addColorStop(0.52, tokens.navySurface);
    base.addColorStop(1, tokens.action);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 1000, 1000);
    drawFullSawtooth(whiteFadeStops);
  } else if (bgId === "doctor_carbon_gold") {
    const base = ctx.createLinearGradient(0, 0, 1000, 1000);
    base.addColorStop(0, tokens.carbon);
    base.addColorStop(0.55, tokens.carbonMid);
    base.addColorStop(1, tokens.navyDeep);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 1000, 1000);

    fillPolygon(
      ctx,
      PL_FRAMED_SIDE_RIBBONS.leftInner,
      createPolygonFadeGradient(ctx, PL_FRAMED_SIDE_RIBBONS.leftInner, goldFadeStops)
    );
    fillPolygon(
      ctx,
      PL_FRAMED_SIDE_RIBBONS.rightInner,
      createPolygonFadeGradient(ctx, PL_FRAMED_SIDE_RIBBONS.rightInner, docMintFadeStops)
    );
    fillPolygon(
      ctx,
      PL_FRAMED_SIDE_RIBBONS.rightOuter,
      createPolygonFadeGradient(ctx, PL_FRAMED_SIDE_RIBBONS.rightOuter, goldFadeStops),
      0.55
    );
  } else {
    // doctor_light
    const base = ctx.createLinearGradient(0, 0, 1000, 1000);
    base.addColorStop(0, tokens.white);
    base.addColorStop(0.65, tokens.canvas);
    base.addColorStop(1, tokens.slate100);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 1000, 1000);
    drawFullSawtooth(docLightFadeStops);
  }

  ctx.restore();
}

function drawDoctorWatermark(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  watermarkHeight: number,
  isLight: boolean,
  tokens: ResolvedStudioTokens,
  latinFont: string
) {
  const padX = Math.round(w * 0.04);
  const pillH = Math.round(watermarkHeight * 0.58);
  const pillY = h - Math.round(watermarkHeight * 0.78);
  const pillCenterY = pillY + pillH / 2;
  const pillRadius = Math.round(pillH / 2);

  const pillFill = isLight
    ? tokenWithAlpha(tokens.navyDeep, 0.1)
    : tokenWithAlpha(tokens.navyDeep, 0.34);
  const pillBorder = isLight
    ? tokenWithAlpha(tokens.navyDeep, 0.16)
    : tokenWithAlpha(tokens.white, 0.26);
  const textInk = isLight ? tokens.navyDeep : tokens.white;

  const markSize = Math.round(pillH * 0.64);
  const brandFontSize = Math.round(pillH * 0.44);
  ctx.save();
  ctx.font = fontSpec(800, brandFontSize, latinFont);
  const brandText = "DOCTOR FPL"; // i18n-exempt: brand wordmark
  const brandTextW = ctx.measureText(brandText).width;
  const pillPadH = Math.round(pillH * 0.34);
  const iconGap = Math.round(pillH * 0.2);
  const leftPillW = Math.round(pillPadH * 2 + markSize + iconGap + brandTextW);

  drawRoundedRect(ctx, padX, pillY, leftPillW, pillH, pillRadius);
  ctx.fillStyle = pillFill;
  ctx.fill();
  ctx.strokeStyle = pillBorder;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.save();
  ctx.translate(padX + pillPadH, pillCenterY - markSize / 2);
  const s = markSize / 256;
  ctx.scale(s, s);
  const lionPath = new Path2D(LION_HEX_BODY_D);
  const crownPath = new Path2D(LION_CROWN_D);
  ctx.fillStyle = isLight ? tokens.navy : tokens.white;
  ctx.fill(lionPath);
  ctx.fillStyle = isLight ? tokens.pitchStrong : tokens.pitch;
  ctx.fill(crownPath);
  ctx.restore();

  ctx.font = fontSpec(800, brandFontSize, latinFont);
  ctx.fillStyle = textInk;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText(brandText, padX + pillPadH + markSize + iconGap, pillCenterY + 1);
  ctx.restore();

  const domainFontSize = Math.round(pillH * 0.42);
  const domainText = "doctorfpl.com"; // i18n-exempt: domain watermark
  ctx.save();
  ctx.font = fontSpec(700, domainFontSize, latinFont);
  const domainW = ctx.measureText(domainText).width;
  const rightPillW = Math.round(pillPadH * 2.2 + domainW);
  const rightPillX = w - padX - rightPillW;

  drawRoundedRect(ctx, rightPillX, pillY, rightPillW, pillH, pillRadius);
  ctx.fillStyle = pillFill;
  ctx.fill();
  ctx.strokeStyle = pillBorder;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = textInk;
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  ctx.fillText(domainText, rightPillX + rightPillW / 2, pillCenterY + 1);
  ctx.restore();
}

export type StudioExportResult = {
  blob: Blob;
  dataUrl: string;
  filename: string;
};

type ResolvedExportCard = {
  slot: StudioCardSlot;
  player?: StudioPlayerItem;
  team: StudioTeamRef;
  defaultName: string;
  defaultLine2: string;
  nextFixtures: StudioNextFixture[];
  slugName: string;
  visual: LoadedSlotVisual;
  badgeImg: HTMLImageElement | null;
};

/**
 * Pure zero-dependency Native HTML5 `<canvas>` exporter for Doctor Studio.
 * Renders mixed Player + Manager cards, custom uploaded portraits, ALL-CAPS
 * GW-numbered fixtures, 30 procedural backgrounds, and frosted-glass cards 1:1.
 */
export async function exportPlayerCardGraphic(params: {
  state: StudioPlayerCardState;
  playerMap: Map<number, StudioPlayerItem>;
  managerMap: Map<number, StudioManagerItem>;
}): Promise<StudioExportResult> {
  const { state, playerMap, managerMap } = params;

  if (typeof document !== "undefined" && document.fonts?.ready) {
    await document.fonts.ready;
  }

  const tokens = readStudioTokens();
  const dictionary = getDictionary(state.graphicLocale);
  const isAr = state.graphicLocale === "ar";
  const bodyFont = isAr
    ? "'IBM Plex Sans Arabic', system-ui, sans-serif"
    : "'Plus Jakarta Sans', system-ui, sans-serif";
  const headingFont = isAr
    ? "'IBM Plex Sans Arabic', system-ui, sans-serif"
    : "'Barlow Condensed', 'Plus Jakarta Sans', system-ui, sans-serif";
  const latinFont = "'Plus Jakarta Sans', system-ui, sans-serif";

  const resolvedInputs = state.slots
    .map((slot) => {
      if (slot.entityKind === "manager") {
        const manager = managerMap.get(slot.entityId);
        if (!manager) return null;
        return {
          slot,
          player: undefined as StudioPlayerItem | undefined,
          manager,
          team: manager.team,
          defaultName: resolveStudioManagerName(manager, state.graphicLocale),
          defaultLine2: formatStudioManagerLine2(
            manager,
            state.line2Metric,
            state.graphicLocale,
            dictionary
          ),
          nextFixtures: manager.nextFixtures,
          slugName: manager.displayName,
        };
      }
      const player = playerMap.get(slot.entityId);
      if (!player) return null;
      return {
        slot,
        player,
        manager: undefined as StudioManagerItem | undefined,
        team: player.team,
        defaultName: resolveStudioPlayerName(player, state.graphicLocale),
        defaultLine2: formatStudioLine2(
          player,
          state.line2Metric,
          state.graphicLocale,
          dictionary
        ),
        nextFixtures: player.nextFixtures,
        slugName: player.webName,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  const hasTitle = state.showTitle && state.titleText.trim().length > 0;
  const hasAnyCustomLine2 = resolvedInputs.some(
    ({ slot }) => slot.customLine2 && slot.customLine2.trim().length > 0
  );
  const hasLine2 = state.line2Metric !== "none" || hasAnyCustomLine2;
  const hasFixtures = state.fixturesCount > 0;

  const layout = computePlayerCardLayout({
    format: state.format,
    cardCount: Math.max(1, resolvedInputs.length),
    hasTitle,
    hasLine2,
    hasFixtures,
    showFixtureGw: state.showFixtureGw,
    cardScale: state.cardScale,
  });

  const bgImgUrl = resolveStudioBackgroundImageUrl(
    state.backgroundId,
    state.customBgUrl
  );
  const [customBgImg, loadedCards] = await Promise.all([
    bgImgUrl ? loadImage(bgImgUrl, false) : Promise.resolve(null),
    Promise.all(
      resolvedInputs.map(async (entry): Promise<ResolvedExportCard> => {
        const [visual, badgeImg] = await Promise.all([
          loadSlotVisual({
            slot: entry.slot,
            player: entry.player,
            manager: entry.manager,
            globalVisualMode: state.visualMode,
          }),
          state.showClubBadge
            ? loadTeamBadgeImg(entry.team.code)
            : Promise.resolve(null),
        ]);
        return {
          slot: entry.slot,
          player: entry.player,
          team: entry.team,
          defaultName: entry.defaultName,
          defaultLine2: entry.defaultLine2,
          nextFixtures: entry.nextFixtures,
          slugName: entry.slugName,
          visual,
          badgeImg,
        };
      })
    ),
  ]);

  const canvas = document.createElement("canvas");
  canvas.width = layout.canvasWidth;
  canvas.height = layout.canvasHeight;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas 2D context unavailable"); // i18n-exempt: internal runtime guard
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  const isLightBg = isLightStudioBackground(state.backgroundId);

  // 1. Background
  drawStudioBackground(
    ctx,
    layout.canvasWidth,
    layout.canvasHeight,
    state.backgroundId,
    tokens,
    customBgImg
  );

  // 2. Optional Header Title
  if (hasTitle && layout.titleArea) {
    const area = layout.titleArea;
    ctx.save();
    ctx.direction = isAr ? "rtl" : "ltr";
    const titleSize = Math.round(area.height * 0.54);
    ctx.font = fontSpec(800, titleSize, headingFont);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = isLightBg ? tokens.navyDeep : tokens.white;
    if (!isLightBg) {
      ctx.shadowColor = tokenWithAlpha(tokens.navyDeep, 0.35);
      ctx.shadowBlur = 16;
      ctx.shadowOffsetY = 4;
    }
    const fittedTitle = fitCanvasText(ctx, state.titleText.trim(), area.width);
    ctx.fillText(fittedTitle, area.x + area.width / 2, area.y + area.height / 2);
    ctx.restore();
  }

  // 3. Player & Manager Cards
  for (let i = 0; i < loadedCards.length; i++) {
    const item = loadedCards[i];
    const rect = layout.cards[i];
    if (!item || !rect) continue;

    const { slot, player, team, visual, badgeImg } = item;
    const bodyHeight = rect.photoHeight + rect.nameBarHeight + rect.line2Height;
    const availability = resolveEffectiveAvailability(
      slot,
      player,
      state.showAvailabilityFlags
    );

    const nameBarColor =
      availability === "injured"
        ? tokens.danger
        : availability === "doubtful"
          ? tokens.fplWarnYellow
          : state.cardTheme === "doctor_mint"
            ? tokens.pitch
            : state.cardTheme === "club_identity"
              ? resolveClubPrimaryColor(team.shortName, tokens)
              : tokens.navy;

    const nameBarInk =
      availability === "injured"
        ? tokens.white
        : availability === "doubtful"
          ? tokens.navyDeep
          : state.cardTheme === "doctor_mint"
            ? tokens.navyDeep
            : tokens.white;

    const accentHairlineColor =
      availability === "injured"
        ? tokenWithAlpha(tokens.white, 0.65)
        : availability === "doubtful"
          ? tokens.navyDeep
          : state.cardTheme === "doctor_mint"
            ? tokens.navyDeep
            : state.cardTheme === "club_identity"
              ? tokenWithAlpha(tokens.white, 0.55)
              : tokens.pitch;

    const glassTopFill = isLightBg
      ? tokenWithAlpha(tokens.navyDeep, 0.08)
      : tokenWithAlpha(tokens.white, 0.18);
    const glassBotFill = isLightBg
      ? tokenWithAlpha(tokens.navyDeep, 0.03)
      : tokenWithAlpha(tokens.white, 0.07);
    const frameBorder = isLightBg
      ? tokenWithAlpha(tokens.navyDeep, 0.22)
      : tokenWithAlpha(tokens.white, 0.52);

    // Outer-only evenodd drop shadow
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, layout.canvasWidth, layout.canvasHeight);
    ctx.roundRect(rect.x, rect.y, rect.width, bodyHeight, rect.radius);
    ctx.clip("evenodd");
    ctx.shadowColor = tokenWithAlpha(tokens.navyDeep, isLightBg ? 0.16 : 0.34);
    ctx.shadowBlur = 30;
    ctx.shadowOffsetY = 14;
    drawRoundedRect(ctx, rect.x, rect.y, rect.width, bodyHeight, rect.radius);
    ctx.fillStyle = tokens.navyDeep;
    ctx.fill();
    ctx.restore();

    // True translucent frosted-glass photo backdrop
    ctx.save();
    drawRoundedRect(ctx, rect.x, rect.y, rect.width, bodyHeight, rect.radius);
    ctx.clip();

    const glassGrad = ctx.createLinearGradient(
      rect.x,
      rect.y,
      rect.x,
      rect.y + rect.photoHeight
    );
    glassGrad.addColorStop(0, glassTopFill);
    glassGrad.addColorStop(1, glassBotFill);
    ctx.fillStyle = glassGrad;
    ctx.fillRect(rect.x, rect.y, rect.width, rect.photoHeight);

    ctx.fillStyle = tokenWithAlpha(tokens.white, isLightBg ? 0.22 : 0.09);
    ctx.beginPath();
    ctx.moveTo(rect.x, rect.y);
    ctx.lineTo(rect.x + rect.width * 0.54, rect.y);
    ctx.lineTo(rect.x + rect.width * 0.16, rect.y + rect.photoHeight);
    ctx.lineTo(rect.x, rect.y + rect.photoHeight);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Visual (Cutout Photo / 3D Kit / Club Crest)
    if (visual.img) {
      ctx.save();
      const clipTopY = rect.y - Math.round(rect.photoHeight * 0.12);
      ctx.beginPath();
      ctx.rect(
        rect.x - 16,
        clipTopY,
        rect.width + 32,
        rect.y + rect.photoHeight - clipTopY
      );
      ctx.clip();

      const natW = visual.img.naturalWidth;
      const natH = visual.img.naturalHeight;
      const aspect = natW / natH;

      if (visual.kind === "kit" || visual.kind === "crest") {
        const heightRatio = visual.kind === "crest" ? 0.66 : 0.84;
        const widthRatio = visual.kind === "crest" ? 0.66 : 0.8;
        const targetH = rect.photoHeight * heightRatio;
        const targetW = targetH * aspect;
        const drawW = Math.min(targetW, rect.width * widthRatio);
        const drawH = drawW / aspect;
        const dx = rect.x + (rect.width - drawW) / 2;
        const dy = rect.y + (rect.photoHeight - drawH) / 2 + 2;

        ctx.shadowColor = tokenWithAlpha(tokens.navyDeep, 0.32);
        ctx.shadowBlur = 18;
        ctx.shadowOffsetY = 10;
        ctx.drawImage(visual.img, dx, dy, drawW, drawH);
      } else {
        const targetH = rect.photoHeight * 1.04;
        const targetW = targetH * aspect;
        const dx = rect.x + (rect.width - targetW) / 2;
        const dy =
          rect.y +
          rect.photoHeight -
          targetH +
          Math.round(rect.photoHeight * 0.03);

        ctx.shadowColor = tokenWithAlpha(tokens.navyDeep, 0.24);
        ctx.shadowBlur = 14;
        ctx.shadowOffsetY = 6;
        ctx.drawImage(visual.img, dx, dy, targetW, targetH);
      }
      ctx.restore();
    }

    // Bottom Bands (Nameplate + Line 2)
    ctx.save();
    drawRoundedRect(ctx, rect.x, rect.y, rect.width, bodyHeight, rect.radius);
    ctx.clip();

    const nameY = rect.y + rect.photoHeight;
    ctx.fillStyle = nameBarColor;
    ctx.fillRect(rect.x, nameY, rect.width, rect.nameBarHeight);

    ctx.fillStyle = accentHairlineColor;
    ctx.fillRect(rect.x, nameY, rect.width, 4);

    const displayName =
      slot.customName && slot.customName.trim().length > 0
        ? slot.customName.trim()
        : item.defaultName;
    const nameFontSize = Math.round(rect.nameBarHeight * 0.49);
    ctx.save();
    ctx.direction = isAr ? "rtl" : "ltr";
    ctx.font = fontSpec(800, nameFontSize, bodyFont);
    ctx.fillStyle = nameBarInk;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const fittedName = fitCanvasText(ctx, displayName, rect.width - 24);
    ctx.fillText(
      fittedName,
      rect.x + rect.width / 2,
      nameY + rect.nameBarHeight / 2 + 1
    );
    ctx.restore();

    if (hasLine2 && rect.line2Height > 0) {
      const line2Y = nameY + rect.nameBarHeight;
      ctx.fillStyle = tokens.white;
      ctx.fillRect(rect.x, line2Y, rect.width, rect.line2Height);

      const line2Text =
        slot.customLine2 && slot.customLine2.trim().length > 0
          ? slot.customLine2.trim()
          : item.defaultLine2;
      const line2FontSize = Math.round(rect.line2Height * 0.5);
      ctx.save();
      ctx.direction = isAr ? "rtl" : "ltr";
      ctx.font = fontSpec(800, line2FontSize, bodyFont);
      ctx.fillStyle = tokens.navyDeep;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const fittedLine2 = fitCanvasText(ctx, line2Text, rect.width - 20);
      ctx.fillText(
        fittedLine2,
        rect.x + rect.width / 2,
        line2Y + rect.line2Height / 2 + 1
      );
      ctx.restore();
    }
    ctx.restore();

    // Crisp outer glass border
    ctx.save();
    drawRoundedRect(ctx, rect.x, rect.y, rect.width, bodyHeight, rect.radius);
    ctx.strokeStyle = frameBorder;
    ctx.lineWidth = Math.max(2, Math.round(rect.width * 0.009));
    ctx.stroke();
    ctx.restore();

    // Optional Club Badge (top-left inside frame)
    if (state.showClubBadge && badgeImg) {
      const badgeSize = Math.round(rect.width * 0.165);
      const bx = rect.x + Math.round(rect.width * 0.055);
      const by = rect.y + Math.round(rect.width * 0.055);
      const pillPad = Math.round(badgeSize * 0.18);

      ctx.save();
      ctx.fillStyle = tokenWithAlpha(tokens.white, 0.9);
      ctx.beginPath();
      ctx.arc(
        bx + badgeSize / 2,
        by + badgeSize / 2,
        badgeSize / 2 + pillPad,
        0,
        Math.PI * 2
      );
      ctx.fill();
      ctx.drawImage(badgeImg, bx, by, badgeSize, badgeSize);
      ctx.restore();
    }

    // Optional Top-Right Role Badge (Player Captaincy OR Manager Badge)
    const activeBadgeLabel =
      slot.entityKind === "manager"
        ? slot.managerBadge === "none"
          ? null
          : slot.managerBadge === "STAR"
            ? "★" // i18n-exempt: star glyph
            : slot.managerBadge
        : slot.captainBadge === "none"
          ? null
          : slot.captainBadge;

    if (activeBadgeLabel) {
      const capSize = Math.round(rect.width * 0.165);
      const cx =
        rect.x + rect.width - Math.round(rect.width * 0.055) - capSize / 2;
      const cy = rect.y + Math.round(rect.width * 0.055) + capSize / 2;
      const isGold =
        activeBadgeLabel === "TC" || activeBadgeLabel === "★";
      const isWideText = activeBadgeLabel.length >= 3;

      ctx.save();
      ctx.fillStyle = isGold ? tokens.gold : tokens.navyDeep;
      ctx.strokeStyle = isGold ? tokens.navyDeep : tokens.pitch;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx, cy, capSize / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.font = fontSpec(
        900,
        Math.round(
          capSize * (isWideText ? 0.34 : activeBadgeLabel.length === 2 ? 0.44 : 0.56)
        ),
        latinFont
      );
      ctx.fillStyle = isGold ? tokens.navyDeep : tokens.white;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(activeBadgeLabel, cx, cy + 1);
      ctx.restore();
    }

    // Optional Injury / Doubtful Warning Triangle Badge (Top-Right corner; stacks below role badge if both active)
    if (availability !== "none") {
      const triSize = Math.round(rect.width * 0.175);
      const tx = rect.x + rect.width - Math.round(rect.width * 0.048) - triSize;
      const topInset = Math.round(rect.width * 0.052);
      const roleOffset = activeBadgeLabel
        ? Math.round(rect.width * 0.165) + Math.round(rect.width * 0.03)
        : 0;
      const ty = rect.y + topInset + roleOffset;
      drawAvailabilityTriangleBadge(ctx, tx, ty, triSize, availability, tokens);
    }

    // Subtle Top-Corner Micro Watermark (Uncroppable Brand Signature — mirrors StudioStage 1:1)
    {
      const hasTopLeftBadge = Boolean(state.showClubBadge && badgeImg);
      const hasTopRightBadge =
        Boolean(activeBadgeLabel) || availability !== "none";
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
      const wmIconSize = Math.max(10, Math.round(rect.width * 0.04 * wmScale));
      const wmFontSize = Math.max(9, Math.round(rect.width * 0.03 * wmScale));
      const wmGap = Math.max(3, Math.round(rect.width * 0.013 * wmScale));
      const wmDomainText = "doctorfpl.com"; // i18n-exempt: domain watermark
      const wmInk = isLightBg
        ? tokenWithAlpha(tokens.navyDeep, 0.4)
        : tokenWithAlpha(tokens.white, 0.5);

      ctx.save();
      ctx.direction = "ltr";
      ctx.font = fontSpec(700, wmFontSize, latinFont);
      const textW = ctx.measureText(wmDomainText).width;
      const totalW = wmIconSize + wmGap + textW;
      const startX =
        placement === "left"
          ? rect.x + wmPadX
          : placement === "right"
            ? rect.x + rect.width - wmPadX - totalW
            : rect.x + (rect.width - totalW) / 2;
      const topY = rect.y + wmPadY;
      const centerY = topY + wmIconSize / 2;

      if (!isLightBg) {
        ctx.shadowColor = tokenWithAlpha(tokens.navyDeep, 0.25);
        ctx.shadowBlur = 3;
        ctx.shadowOffsetY = 1;
      }

      ctx.save();
      ctx.translate(startX, topY);
      const ls = wmIconSize / 256;
      ctx.scale(ls, ls);
      ctx.fillStyle = wmInk;
      ctx.fill(new Path2D(LION_HEX_BODY_D), "evenodd");
      ctx.fill(new Path2D(LION_CROWN_D), "evenodd");
      ctx.restore();

      ctx.fillStyle = wmInk;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(wmDomainText, startX + wmIconSize + wmGap, centerY + 0.5);
      ctx.restore();
    }

    // Optional Upcoming Fixtures FDR Strip (ALL-CAPS + optional GW number, zero truncation even at 5 GWs)
    if (hasFixtures && rect.fixturesHeight > 0) {
      const fxs = item.nextFixtures.slice(0, state.fixturesCount);
      const stripGap = Math.max(8, Math.round(rect.width * 0.032));
      const stripY = rect.y + bodyHeight + stripGap;
      const count = state.fixturesCount;
      const baseMetrics = computeFixturePillMetrics({
        cardWidth: rect.width,
        fixturesHeight: rect.fixturesHeight,
        fixturesCount: count,
        hasGwLabel: state.showFixtureGw,
        rawLabel: "MUN (H)", // i18n-exempt: calibration sample
      });
      const pillGap = baseMetrics.pillGap;
      const pillW = baseMetrics.pillWidth;
      const pillR = Math.max(7, Math.round(rect.fixturesHeight * 0.2));

      for (let f = 0; f < count; f++) {
        const customFx = slot.customFixtures?.[f];
        const liveFx = fxs[f];
        const px = rect.x + f * (pillW + pillGap);

        const diff = customFx ? customFx.difficulty : (liveFx?.difficulty ?? null);
        const rawLabel = customFx
          ? customFx.label || "—" // i18n-exempt: empty dash
          : liveFx
            ? formatCompactFixturePill(liveFx)
            : "—"; // i18n-exempt: empty dash
        const gwLabel = state.showFixtureGw
          ? customFx?.gwLabel !== undefined
            ? customFx.gwLabel
            : formatFixtureGwLabel(
                liveFx?.gameweekId,
                state.graphicLocale,
                dictionary
              )
          : "";

        const metrics = computeFixturePillMetrics({
          cardWidth: rect.width,
          fixturesHeight: rect.fixturesHeight,
          fixturesCount: count,
          hasGwLabel: Boolean(gwLabel),
          rawLabel,
        });

        const colors = resolveFdrColors(diff, tokens);

        ctx.save();
        drawRoundedRect(ctx, px, stripY, pillW, rect.fixturesHeight, pillR);
        ctx.fillStyle =
          customFx || liveFx
            ? colors.bg
            : tokenWithAlpha(tokens.slate300, 0.6);
        ctx.fill();

        const ink = customFx || liveFx ? colors.ink : tokens.slate700;
        const innerMaxW = Math.max(18, pillW - 5);

        if (gwLabel) {
          ctx.direction = "ltr";
          ctx.fillStyle = tokenWithAlpha(ink, 0.8);
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          drawShrinkToFitText(
            ctx,
            gwLabel,
            px + pillW / 2,
            stripY + rect.fixturesHeight * 0.28,
            innerMaxW,
            metrics.gwFontSize,
            7,
            700,
            latinFont
          );

          ctx.fillStyle = ink;
          drawShrinkToFitText(
            ctx,
            metrics.displayLabel,
            px + pillW / 2,
            stripY + rect.fixturesHeight * 0.68,
            innerMaxW,
            metrics.matchFontSize,
            7,
            900,
            latinFont
          );
        } else {
          ctx.fillStyle = ink;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          drawShrinkToFitText(
            ctx,
            metrics.displayLabel,
            px + pillW / 2,
            stripY + rect.fixturesHeight / 2 + 1,
            innerMaxW,
            metrics.matchFontSize,
            7,
            900,
            latinFont
          );
        }
        ctx.restore();
      }
    }
  }

  // 4. Frosted Translucent DoctorFPL Watermark Pills
  drawDoctorWatermark(
    ctx,
    layout.canvasWidth,
    layout.canvasHeight,
    layout.watermarkHeight,
    isLightBg,
    tokens,
    latinFont
  );

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((out) => {
      if (out) resolve(out);
      else reject(new Error("PNG export failed")); // i18n-exempt: internal runtime guard
    }, "image/png");
  });

  const dataUrl = canvas.toDataURL("image/png");
  const slug =
    loadedCards.length === 1
      ? loadedCards[0].slugName
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "")
      : `cards-${loadedCards.length}`;
  const filename = `doctorfpl-studio-${slug || "card"}-${state.format}.png`;

  return { blob, dataUrl, filename };
}
