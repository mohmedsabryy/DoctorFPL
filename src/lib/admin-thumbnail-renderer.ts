"use client";

import { LION_CROWN_D, LION_HEX_BODY_D } from "@/components/brand-icons";
import { getPlayerImage } from "@/lib/player-image";
import { proxyRemoteImageUrl } from "@/lib/image-proxy";
import {
  THUMBNAIL_BACKGROUND_PRESETS,
  THUMBNAIL_FORMATS,
  type ThumbnailCardThemeId,
  type ThumbnailHeadlineStyleId,
  type ThumbnailHeroSlot,
  type ThumbnailKickerStyleId,
  type ThumbnailMiniCardSlot,
  type ThumbnailStudioState,
} from "@/lib/admin-thumbnail-types";
import {
  drawRoundedRect,
  drawStudioBackground,
  fitCanvasText,
  fontSpec,
  loadImage,
} from "@/lib/studio-exporter";
import { resolveStudioPlayerName } from "@/lib/studio-layout";
import {
  readStudioTokens,
  tokenWithAlpha,
  type ResolvedStudioTokens,
} from "@/lib/studio-tokens";
import {
  resolveStudioBackgroundImageUrl,
  type StudioPlayerItem,
} from "@/lib/studio-types";

const PX_UNIT = ["p", "x"].join("");

type StickerCacheEntry = {
  canvas: HTMLCanvasElement;
  pad: number;
};

const STICKER_CACHE = new Map<string, StickerCacheEntry>();
const ALPHA_CHECK_CACHE = new WeakMap<HTMLImageElement, boolean>();

function hasImageTransparency(img: HTMLImageElement): boolean {
  const cached = ALPHA_CHECK_CACHE.get(img);
  if (cached !== undefined) return cached;
  try {
    const c = document.createElement("canvas");
    c.width = 24;
    c.height = 24;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (!ctx) return false;
    ctx.drawImage(img, 0, 0, 24, 24);
    const d = ctx.getImageData(0, 0, 24, 24).data;
    // Check corners and perimeter for transparency
    let transparentCount = 0;
    for (let i = 3; i < d.length; i += 4) {
      if (d[i] < 220) transparentCount += 1;
    }
    const result = transparentCount > 12;
    ALPHA_CHECK_CACHE.set(img, result);
    return result;
  } catch {
    return false;
  }
}

/**
 * Generates a crisp morphological sticker-outlined offscreen canvas for a
 * transparent player cutout (like official Premier League YouTube thumbnails).
 * Results are cached for instant 60fps interactive drags and text edits.
 */
function buildStickerCutout(params: {
  img: HTMLImageElement;
  drawW: number;
  drawH: number;
  outlinePx: number;
  strokeColor: string;
}): StickerCacheEntry {
  const { img, drawW, drawH, outlinePx, strokeColor } = params;
  const rw = Math.max(4, Math.round(drawW));
  const rh = Math.max(4, Math.round(drawH));
  const stroke = Math.max(0, Math.round(outlinePx));
  const key = `${img.src}|${rw}x${rh}|${stroke}|${strokeColor}`;
  const hit = STICKER_CACHE.get(key);
  if (hit) return hit;

  const pad = stroke + 4;
  const cw = rw + pad * 2;
  const ch = rh + pad * 2;

  const out = document.createElement("canvas");
  out.width = cw;
  out.height = ch;
  const ctx = out.getContext("2d");
  if (!ctx) {
    return { canvas: out, pad };
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  if (stroke > 0) {
    // 1. Stamp expanded silhouette on a temporary canvas
    const sil = document.createElement("canvas");
    sil.width = cw;
    sil.height = ch;
    const sctx = sil.getContext("2d");
    if (sctx) {
      sctx.imageSmoothingEnabled = true;
      sctx.imageSmoothingQuality = "high";
      const steps = stroke >= 10 ? 24 : 16;
      for (let i = 0; i < steps; i += 1) {
        const angle = (i / steps) * Math.PI * 2;
        const ox = Math.cos(angle) * stroke;
        const oy = Math.sin(angle) * stroke;
        sctx.drawImage(img, pad + ox, pad + oy, rw, rh);
      }
      // Mid-ring fill prevents pinholes on very thick strokes
      if (stroke >= 10) {
        const innerR = stroke * 0.55;
        for (let i = 0; i < 12; i += 1) {
          const angle = (i / 12) * Math.PI * 2;
          sctx.drawImage(
            img,
            pad + Math.cos(angle) * innerR,
            pad + Math.sin(angle) * innerR,
            rw,
            rh
          );
        }
      }
      sctx.globalCompositeOperation = "source-in";
      sctx.fillStyle = strokeColor;
      sctx.fillRect(0, 0, cw, ch);

      ctx.drawImage(sil, 0, 0);
    }
  }

  // 2. Draw crisp original cutout centered over the sticker outline
  ctx.drawImage(img, pad, pad, rw, rh);

  if (STICKER_CACHE.size > 32) {
    const firstKey = STICKER_CACHE.keys().next().value;
    if (firstKey) STICKER_CACHE.delete(firstKey);
  }
  const entry = { canvas: out, pad };
  STICKER_CACHE.set(key, entry);
  return entry;
}

export async function loadThumbnailPlayerCutout(
  player: StudioPlayerItem | undefined
): Promise<HTMLImageElement | null> {
  if (!player) return null;
  const hiRes = getPlayerImage(player.code, 500);
  if (hiRes) {
    const viaProxy = await loadImage(proxyRemoteImageUrl(hiRes), false);
    if (viaProxy) return viaProxy;
    const direct = await loadImage(hiRes, true);
    if (direct) return direct;
  }
  const fallback = getPlayerImage(player.code, 110);
  if (fallback) {
    const viaProxy = await loadImage(proxyRemoteImageUrl(fallback), false);
    if (viaProxy) return viaProxy;
  }
  return null;
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  w: number,
  h: number
) {
  const ir = img.naturalWidth / Math.max(1, img.naturalHeight);
  const cr = w / Math.max(1, h);
  let sw = img.naturalWidth;
  let sh = img.naturalHeight;
  let sx = 0;
  let sy = 0;
  if (ir > cr) {
    sw = img.naturalHeight * cr;
    sx = (img.naturalWidth - sw) / 2;
  } else {
    sh = img.naturalWidth / cr;
    sy = (img.naturalHeight - sh) / 2;
  }
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
}

/**
 * Energetic Premier League Podcast-style blurred backdrop:
 * Cyan -> Emerald -> Cobalt -> Violet energy ribbons with soft-focus floating
 * FPL card/kit accents in the background (100% vector + canvas blur).
 */
function drawFplPodcastBackdrop(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  tokens: ResolvedStudioTokens
) {
  ctx.save();
  // Base energetic sweep
  const baseGrad = ctx.createLinearGradient(0, h * 0.85, w, h * 0.1);
  baseGrad.addColorStop(0, tokens.plTeal);
  baseGrad.addColorStop(0.28, tokens.plCyan);
  baseGrad.addColorStop(0.62, tokens.fplBlue);
  baseGrad.addColorStop(1, tokens.plViolet);
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);

  // Diagonal emerald light wave across top-right & bottom-left
  ctx.save();
  ctx.filter = `blur(${Math.round(w * 0.032)}${PX_UNIT})`;
  const wave1 = ctx.createRadialGradient(
    w * 0.14,
    h * 0.35,
    w * 0.04,
    w * 0.14,
    h * 0.35,
    w * 0.48
  );
  wave1.addColorStop(0, tokenWithAlpha(tokens.plGreen, 0.85));
  wave1.addColorStop(0.55, tokenWithAlpha(tokens.plCyan, 0.35));
  wave1.addColorStop(1, tokenWithAlpha(tokens.plCyan, 0));
  ctx.fillStyle = wave1;
  ctx.fillRect(0, 0, w, h);

  const wave2 = ctx.createRadialGradient(
    w * 0.86,
    h * 0.22,
    w * 0.04,
    w * 0.86,
    h * 0.22,
    w * 0.44
  );
  wave2.addColorStop(0, tokenWithAlpha(tokens.plGreen, 0.55));
  wave2.addColorStop(0.45, tokenWithAlpha(tokens.plViolet, 0.5));
  wave2.addColorStop(1, tokenWithAlpha(tokens.plViolet, 0));
  ctx.fillStyle = wave2;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();

  // Soft-focus tilted background FPL cards & kit hints (matching reference depth)
  ctx.save();
  ctx.filter = `blur(${Math.max(4, Math.round(w * 0.0065))}${PX_UNIT})`;
  const ghostCards = [
    { x: w * -0.02, y: h * 0.58, cw: w * 0.12, ch: h * 0.28, rot: -0.24, c: tokens.white },
    { x: w * 0.54, y: h * 0.04, cw: w * 0.14, ch: h * 0.32, rot: -0.18, c: tokens.fplIndigo },
    { x: w * 0.89, y: h * 0.44, cw: w * 0.13, ch: h * 0.3, rot: 0.2, c: tokens.plPlumMid },
    { x: w * 0.43, y: h * 0.68, cw: w * 0.12, ch: h * 0.25, rot: 0.14, c: tokens.plTeal },
  ];
  for (const gc of ghostCards) {
    ctx.save();
    ctx.translate(gc.x + gc.cw / 2, gc.y + gc.ch / 2);
    ctx.rotate(gc.rot);
    drawRoundedRect(ctx, -gc.cw / 2, -gc.ch / 2, gc.cw, gc.ch, 16);
    ctx.fillStyle = tokenWithAlpha(gc.c, 0.24);
    ctx.fill();
    // Soft nameplate band
    ctx.fillStyle = tokenWithAlpha(tokens.white, 0.35);
    ctx.fillRect(-gc.cw / 2, gc.ch * 0.14, gc.cw, gc.ch * 0.18);
    ctx.fillStyle = tokenWithAlpha(tokens.plPlumDark, 0.48);
    ctx.fillRect(-gc.cw / 2, gc.ch * 0.32, gc.cw, gc.ch * 0.18);
    ctx.restore();
  }

  // Sweeping neon ribbon arcs
  ctx.lineWidth = Math.round(w * 0.018);
  ctx.strokeStyle = tokenWithAlpha(tokens.plGreen, 0.42);
  ctx.beginPath();
  ctx.moveTo(w * 0.68, -h * 0.08);
  ctx.quadraticCurveTo(w * 0.88, h * 0.26, w * 1.06, h * 0.2);
  ctx.stroke();

  ctx.lineWidth = Math.round(w * 0.012);
  ctx.strokeStyle = tokenWithAlpha(tokens.plViolet, 0.42);
  ctx.beginPath();
  ctx.moveTo(-w * 0.05, h * 0.12);
  ctx.quadraticCurveTo(w * 0.2, h * 0.04, w * 0.35, -h * 0.06);
  ctx.stroke();
  ctx.restore();

  // Gentle studio depth vignette so white sticker outlines pop cleanly
  const vig = ctx.createRadialGradient(
    w * 0.5,
    h * 0.48,
    w * 0.22,
    w * 0.5,
    h * 0.5,
    w * 0.78
  );
  vig.addColorStop(0, tokenWithAlpha(tokens.navyDeep, 0));
  vig.addColorStop(1, tokenWithAlpha(tokens.navyDeep, 0.34));
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);

  ctx.restore();
}

/**
 * DoctorFPL signature blurred broadcast arena backdrop with subtle Lion silhouette.
 */
function drawDoctorBroadcastBackdrop(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  tokens: ResolvedStudioTokens
) {
  ctx.save();
  const baseGrad = ctx.createLinearGradient(0, 0, w, h);
  baseGrad.addColorStop(0, tokens.navyDeep);
  baseGrad.addColorStop(0.55, tokens.navy);
  baseGrad.addColorStop(1, tokens.navyDeep);
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);

  // Ambient emerald & sky studio lights
  const glowA = ctx.createRadialGradient(
    w * 0.22,
    h * 0.34,
    0,
    w * 0.22,
    h * 0.34,
    w * 0.54
  );
  glowA.addColorStop(0, tokenWithAlpha(tokens.pitch, 0.36));
  glowA.addColorStop(0.55, tokenWithAlpha(tokens.pitch, 0.08));
  glowA.addColorStop(1, tokenWithAlpha(tokens.pitch, 0));
  ctx.fillStyle = glowA;
  ctx.fillRect(0, 0, w, h);

  const glowB = ctx.createRadialGradient(
    w * 0.82,
    h * 0.28,
    0,
    w * 0.82,
    h * 0.28,
    w * 0.5
  );
  glowB.addColorStop(0, tokenWithAlpha(tokens.skyBright, 0.32));
  glowB.addColorStop(1, tokenWithAlpha(tokens.skyBright, 0));
  ctx.fillStyle = glowB;
  ctx.fillRect(0, 0, w, h);

  // Oversized subtle DoctorFPL Lion crest watermark in ambient depth
  const markSize = Math.round(Math.min(w, h) * 0.82);
  ctx.save();
  ctx.translate((w - markSize) / 2, (h - markSize) / 2);
  const s = markSize / 256;
  ctx.scale(s, s);
  ctx.fillStyle = tokenWithAlpha(tokens.white, 0.045);
  ctx.fill(new Path2D(LION_HEX_BODY_D), "evenodd");
  ctx.fillStyle = tokenWithAlpha(tokens.pitch, 0.075);
  ctx.fill(new Path2D(LION_CROWN_D), "evenodd");
  ctx.restore();

  ctx.restore();
}

function drawThumbnailBackdrop(params: {
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
  state: ThumbnailStudioState;
  tokens: ResolvedStudioTokens;
  bgImg: HTMLImageElement | null;
}) {
  const { ctx, w, h, state, tokens, bgImg } = params;

  if (state.backgroundId === "custom" && bgImg) {
    ctx.save();
    if (state.customBgBlur > 0) {
      ctx.filter = `blur(${state.customBgBlur}${PX_UNIT})`;
      // Slight overscan so blurred edges never show transparent fringe
      const pad = state.customBgBlur * 2;
      ctx.translate(-pad, -pad);
      drawCoverImage(ctx, bgImg, w + pad * 2, h + pad * 2);
    } else {
      drawCoverImage(ctx, bgImg, w, h);
    }
    ctx.restore();
    // Subtle dark editorial vignette for headline contrast
    ctx.fillStyle = tokenWithAlpha(tokens.navyDeep, 0.24);
    ctx.fillRect(0, 0, w, h);
    return;
  }

  if (state.backgroundId === "fpl_podcast_blur") {
    drawFplPodcastBackdrop(ctx, w, h, tokens);
    return;
  }

  if (state.backgroundId === "doctor_broadcast_blur") {
    drawDoctorBroadcastBackdrop(ctx, w, h, tokens);
    return;
  }

  const preset = THUMBNAIL_BACKGROUND_PRESETS.find(
    (b) => b.id === state.backgroundId
  );
  if (preset?.studioBgId) {
    drawStudioBackground(ctx, w, h, preset.studioBgId, tokens, bgImg);
    return;
  }

  drawFplPodcastBackdrop(ctx, w, h, tokens);
}

/**
 * Draws a Hero cutout anchored to a target box with optional thick White
 * Sticker Outline, zoom, pan, and horizontal mirror flip.
 */
function drawHeroCutout(params: {
  ctx: CanvasRenderingContext2D;
  img: HTMLImageElement | null;
  slot: ThumbnailHeroSlot;
  canvasW: number;
  canvasH: number;
  anchorCenterX: number;
  bottomY: number;
  baseHeight: number;
  tokens: ResolvedStudioTokens;
}) {
  const {
    ctx,
    img,
    slot,
    canvasW,
    canvasH,
    anchorCenterX,
    bottomY,
    baseHeight,
    tokens,
  } = params;
  if (!img || img.naturalWidth === 0 || img.naturalHeight === 0) return;

  const aspect = img.naturalWidth / img.naturalHeight;
  const drawH = Math.round(baseHeight * slot.scale);
  const drawW = Math.round(drawH * aspect);
  const cx = anchorCenterX + (slot.offsetX / 100) * canvasW;
  const by = bottomY + (slot.offsetY / 100) * canvasH;

  const isTransparent = hasImageTransparency(img);
  const outlinePx = slot.stickerOutline
    ? Math.round(slot.outlineWidth * (canvasW / 1280))
    : 0;

  ctx.save();
  ctx.translate(cx, by);
  if (slot.flipX) ctx.scale(-1, 1);

  if (isTransparent) {
    const sticker = buildStickerCutout({
      img,
      drawW,
      drawH,
      outlinePx,
      strokeColor: tokens.white,
    });
    ctx.shadowColor = tokenWithAlpha(tokens.navyDeep, 0.42);
    ctx.shadowBlur = Math.round(canvasW * 0.022);
    ctx.shadowOffsetY = Math.round(canvasH * 0.01);
    ctx.drawImage(
      sticker.canvas,
      -drawW / 2 - sticker.pad,
      -drawH - sticker.pad
    );
  } else {
    // Opaque photo fallback: crisp rounded polaroid/sticker card frame until user clicks "Remove BG"
    const frameW = Math.min(drawW, Math.round(canvasW * 0.48));
    const frameH = Math.round(frameW / Math.max(0.65, aspect));
    const r = Math.round(canvasW * 0.024);
    const fx = -frameW / 2;
    const fy = -frameH - Math.round(canvasH * 0.04);

    ctx.save();
    ctx.shadowColor = tokenWithAlpha(tokens.navyDeep, 0.42);
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 8;
    drawRoundedRect(ctx, fx, fy, frameW, frameH, r);
    ctx.fillStyle = tokens.white;
    ctx.fill();
    ctx.restore();

    ctx.save();
    drawRoundedRect(ctx, fx, fy, frameW, frameH, r);
    ctx.clip();
    drawCoverImage(ctx, img, frameW, frameH);
    ctx.restore();

    if (outlinePx > 0) {
      drawRoundedRect(ctx, fx, fy, frameW, frameH, r);
      ctx.strokeStyle = tokens.white;
      ctx.lineWidth = Math.max(4, outlinePx);
      ctx.stroke();
    }
  }

  ctx.restore();
}

/**
 * Draws an Official Premier League Podcast-style glowing green FPL Player Card
 * with the portrait cleanly rising above the top rim, crisp white nameplate,
 * and deep PL plum bottom bar.
 */
function drawFplMiniCard(params: {
  ctx: CanvasRenderingContext2D;
  x: number;
  y: number;
  w: number;
  h: number;
  card: ThumbnailMiniCardSlot;
  player: StudioPlayerItem | undefined;
  img: HTMLImageElement | null;
  cardTheme: ThumbnailCardThemeId;
  isAr: boolean;
  bodyFont: string;
  latinFont: string;
  tokens: ResolvedStudioTokens;
}) {
  const {
    ctx,
    x,
    y,
    w,
    h,
    card,
    player,
    img,
    cardTheme,
    isAr,
    bodyFont,
    latinFont,
    tokens,
  } = params;

  const radius = Math.round(w * 0.085);
  const nameBarH = Math.round(h * 0.165);
  const bottomBarH = Math.round(h * 0.165);
  const photoAreaH = h - nameBarH - bottomBarH;
  const borderW = Math.max(3, Math.round(w * 0.018));
  const inset = Math.ceil(borderW * 0.5);
  const borderColor =
    cardTheme === "doctor_mint"
      ? tokenWithAlpha(tokens.pitch, 0.85)
      : cardTheme === "pl_violet"
        ? tokenWithAlpha(tokens.plPink, 0.85)
        : tokenWithAlpha(tokens.plGreen, 0.92);

  // 1. Card Outer Drop Shadow & Gradient Fill
  ctx.save();
  ctx.shadowColor = tokenWithAlpha(tokens.navyDeep, 0.45);
  ctx.shadowBlur = Math.round(w * 0.11);
  ctx.shadowOffsetY = Math.round(w * 0.04);
  drawRoundedRect(ctx, x, y, w, h, radius);

  const grad = ctx.createLinearGradient(x, y, x, y + photoAreaH);
  if (cardTheme === "doctor_mint") {
    grad.addColorStop(0, tokens.pitch);
    grad.addColorStop(1, tokens.navy);
  } else if (cardTheme === "pl_violet") {
    grad.addColorStop(0, tokens.plPink);
    grad.addColorStop(1, tokens.plViolet);
  } else {
    // Classic Premier League bright green card (matches Fernandes/Jackson cards!)
    grad.addColorStop(0, tokens.plGreen);
    grad.addColorStop(1, tokens.plTeal);
  }
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.restore();

  // Subtle top glass sheen inside photo box
  ctx.save();
  drawRoundedRect(ctx, x, y, w, photoAreaH + radius, radius);
  ctx.clip();
  const sheen = ctx.createRadialGradient(
    x + w * 0.5,
    y + photoAreaH * 0.2,
    w * 0.05,
    x + w * 0.5,
    y + photoAreaH * 0.35,
    w * 0.72
  );
  sheen.addColorStop(0, tokenWithAlpha(tokens.white, 0.32));
  sheen.addColorStop(1, tokenWithAlpha(tokens.white, 0));
  ctx.fillStyle = sheen;
  ctx.fillRect(x, y, w, photoAreaH);
  ctx.restore();

  // 2. Full Card Border drawn BEFORE the player portrait so the player's head
  // pops cleanly IN FRONT of the top border (never cutting across their face!)
  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, radius);
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = borderW;
  ctx.stroke();
  ctx.restore();

  // 3. Player Portrait: rises freely above the top rim while clipping strictly
  // inside the card's left & right inner borders (zero sleeve overflow!)
  if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
    const isTransparent = hasImageTransparency(img);
    ctx.save();
    const topOverflow = isTransparent ? Math.round(h * 0.26) : 0;
    ctx.beginPath();
    if (isTransparent) {
      ctx.rect(
        x + inset,
        y - topOverflow,
        w - inset * 2,
        photoAreaH + topOverflow
      );
    } else {
      drawRoundedRect(
        ctx,
        x + inset,
        y + inset,
        w - inset * 2,
        photoAreaH + 2,
        Math.max(4, radius - inset)
      );
    }
    ctx.clip();

    const aspect = img.naturalWidth / img.naturalHeight;
    const baseH = isTransparent ? photoAreaH * 1.14 : photoAreaH * 1.04;
    const drawH = Math.round(baseH * card.scale);
    const drawW = Math.round(drawH * aspect);
    const cx = x + w / 2;
    const by = y + photoAreaH + Math.round((card.offsetY / 100) * h);

    ctx.translate(cx, by);
    if (card.flipX) ctx.scale(-1, 1);
    ctx.drawImage(img, -drawW / 2, -drawH, drawW, drawH);
    ctx.restore();
  }

  // 4. Nameplate (Pure White) + Bottom Accent Strip clipped neatly inside inner border
  ctx.save();
  drawRoundedRect(
    ctx,
    x + inset,
    y + inset,
    w - inset * 2,
    h - inset * 2,
    Math.max(4, radius - inset)
  );
  ctx.clip();

  const nameY = y + photoAreaH;
  ctx.fillStyle = tokens.white;
  ctx.fillRect(x, nameY, w, nameBarH);

  const bottomY = nameY + nameBarH;
  ctx.fillStyle =
    cardTheme === "doctor_mint" ? tokens.navyDeep : tokens.plPlumDark;
  ctx.fillRect(x, bottomY, w, bottomBarH + 2);

  // Display Name
  const fallbackName = player
    ? resolveStudioPlayerName(player, isAr ? "ar" : "en")
    : "";
  const displayName = card.customName.trim() || fallbackName;
  if (displayName) {
    const nameFontSize = Math.round(nameBarH * 0.56);
    ctx.save();
    ctx.direction = isAr ? "rtl" : "ltr";
    ctx.font = fontSpec(800, nameFontSize, isAr ? bodyFont : latinFont);
    ctx.fillStyle =
      cardTheme === "doctor_mint" ? tokens.navyDeep : tokens.plPlumDark;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const fitted = fitCanvasText(ctx, displayName, w - Math.round(w * 0.14));
    ctx.fillText(fitted, x + w / 2, nameY + nameBarH / 2 + 1);
    ctx.restore();
  }

  // Optional Subtext in Bottom Bar (Price, Points, Fixture, etc.)
  const sub = card.subText.trim();
  if (sub) {
    const subFontSize = Math.round(bottomBarH * 0.48);
    ctx.save();
    ctx.direction = isAr ? "rtl" : "ltr";
    ctx.font = fontSpec(800, subFontSize, isAr ? bodyFont : latinFont);
    ctx.fillStyle = tokens.white;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const fittedSub = fitCanvasText(ctx, sub, w - Math.round(w * 0.14));
    ctx.fillText(fittedSub, x + w / 2, bottomY + bottomBarH / 2 + 1);
    ctx.restore();
  }
  ctx.restore();

  // 5. Re-stroke ONLY the side & bottom border edges (below the top corner arc)
  // so shoulders/sleeves stay crisply framed while the head stays above the top line!
  ctx.save();
  ctx.beginPath();
  ctx.rect(
    x - borderW,
    y + radius,
    w + borderW * 2,
    h - radius + borderW * 2
  );
  ctx.clip();
  drawRoundedRect(ctx, x, y, w, h, radius);
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = borderW;
  ctx.stroke();
  ctx.restore();
}

function resolveHeadlinePalette(
  style: ThumbnailHeadlineStyleId,
  tokens: ResolvedStudioTokens
): { fill: string; stroke: string; shadow: string } {
  switch (style) {
    case "doctor_navy_white":
      return {
        fill: tokens.navyDeep,
        stroke: tokens.white,
        shadow: tokenWithAlpha(tokens.navyDeep, 0.55),
      };
    case "pitch_mint_navy":
      return {
        fill: tokens.pitch,
        stroke: tokens.navyDeep,
        shadow: tokenWithAlpha(tokens.navyDeep, 0.65),
      };
    case "gold_navy":
      return {
        fill: tokens.gold,
        stroke: tokens.navyDeep,
        shadow: tokenWithAlpha(tokens.navyDeep, 0.65),
      };
    case "white_dark":
      return {
        fill: tokens.white,
        stroke: tokens.plPlumDark,
        shadow: tokenWithAlpha(tokens.navyDeep, 0.6),
      };
    case "pl_plum_white":
    default:
      return {
        fill: tokens.plPlumDark,
        stroke: tokens.white,
        shadow: tokenWithAlpha(tokens.navyDeep, 0.52),
      };
  }
}

/**
 * Draws punchy stacked YouTube/FPL Podcast Sticker Typography with:
 * - Outer grounded shadow
 * - Thick rounded white (or dark) sticker border (`lineJoin = "round"`)
 * - Rich crisp inner fill
 * - Auto-fit width across both Arabic RTL and English LTR
 */
function drawStickerHeadline(params: {
  ctx: CanvasRenderingContext2D;
  line1: string;
  line2: string;
  centerX: number;
  centerY: number;
  maxWidth: number;
  baseSize1: number;
  baseSize2: number;
  tiltDeg: number;
  style: ThumbnailHeadlineStyleId;
  isAr: boolean;
  headlineFont: string;
  tokens: ResolvedStudioTokens;
}) {
  const {
    ctx,
    line1,
    line2,
    centerX,
    centerY,
    maxWidth,
    baseSize1,
    baseSize2,
    tiltDeg,
    style,
    isAr,
    headlineFont,
    tokens,
  } = params;

  const l1 = line1.trim();
  const l2 = line2.trim();
  if (!l1 && !l2) return;

  const palette = resolveHeadlinePalette(style, tokens);

  const measureBestSize = (text: string, targetSize: number) => {
    let size = targetSize;
    while (size > 24) {
      ctx.font = fontSpec(900, size, headlineFont);
      const w = ctx.measureText(text).width;
      if (w <= maxWidth) break;
      size = Math.round(size * 0.92);
    }
    return size;
  };

  ctx.save();
  ctx.direction = isAr ? "rtl" : "ltr";
  ctx.translate(centerX, centerY);
  if (tiltDeg !== 0) {
    ctx.rotate((tiltDeg * Math.PI) / 180);
  }
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.miterLimit = 2;

  const lines: Array<{ text: string; size: number }> = [];
  if (l1 && l2) {
    lines.push({ text: isAr ? l1 : l1.toUpperCase(), size: measureBestSize(isAr ? l1 : l1.toUpperCase(), baseSize1) });
    lines.push({ text: isAr ? l2 : l2.toUpperCase(), size: measureBestSize(isAr ? l2 : l2.toUpperCase(), baseSize2) });
  } else {
    const single = l1 || l2;
    const text = isAr ? single : single.toUpperCase();
    lines.push({
      text,
      size: measureBestSize(text, Math.round(baseSize2 * 1.06)),
    });
  }

  const gap = lines.length === 2 ? Math.round(lines[1].size * (isAr ? 0.16 : 0.04)) : 0;
  const totalH =
    lines.length === 2
      ? lines[0].size * 0.96 + gap + lines[1].size * 0.96
      : lines[0].size;

  const yPositions =
    lines.length === 2
      ? [
          -totalH / 2 + lines[0].size * 0.48,
          totalH / 2 - lines[1].size * 0.48,
        ]
      : [0];

  // Pass 1: Draw thick sticker outline + drop shadow for ALL lines first so
  // overlapping strokes merge into one unified seamless white sticker backing!
  for (let i = 0; i < lines.length; i += 1) {
    const item = lines[i];
    const strokeW = Math.max(14, Math.round(item.size * (isAr ? 0.25 : 0.23)));
    ctx.save();
    ctx.font = fontSpec(900, item.size, headlineFont);
    ctx.shadowColor = palette.shadow;
    ctx.shadowBlur = Math.round(item.size * 0.22);
    ctx.shadowOffsetY = Math.round(item.size * 0.08);
    ctx.strokeStyle = palette.stroke;
    ctx.lineWidth = strokeW;
    ctx.strokeText(item.text, 0, yPositions[i]);
    ctx.restore();
  }

  // Pass 2: Clean secondary crisp stroke without shadow (prevents line-1 shadow smudging line-2 stroke)
  for (let i = 0; i < lines.length; i += 1) {
    const item = lines[i];
    const strokeW = Math.max(14, Math.round(item.size * (isAr ? 0.25 : 0.23)));
    ctx.font = fontSpec(900, item.size, headlineFont);
    ctx.strokeStyle = palette.stroke;
    ctx.lineWidth = strokeW;
    ctx.strokeText(item.text, 0, yPositions[i]);
  }

  // Pass 3: Crisp solid inner fill
  for (let i = 0; i < lines.length; i += 1) {
    const item = lines[i];
    ctx.font = fontSpec(900, item.size, headlineFont);
    ctx.fillStyle = palette.fill;
    ctx.fillText(item.text, 0, yPositions[i]);
  }

  ctx.restore();
}

function drawKickerPill(params: {
  ctx: CanvasRenderingContext2D;
  text: string;
  centerX: number;
  centerY: number;
  height: number;
  style: ThumbnailKickerStyleId;
  isAr: boolean;
  bodyFont: string;
  latinFont: string;
  tokens: ResolvedStudioTokens;
}) {
  const {
    ctx,
    text,
    centerX,
    centerY,
    height,
    style,
    isAr,
    bodyFont,
    latinFont,
    tokens,
  } = params;
  const label = text.trim();
  if (!label) return;

  const fontSize = Math.round(height * 0.5);
  const bg =
    style === "gold"
      ? tokens.gold
      : style === "danger"
        ? tokens.danger
        : style === "plum"
          ? tokens.plPlumDark
          : tokens.pitch;
  const ink =
    style === "danger" || style === "plum" ? tokens.white : tokens.navyDeep;

  ctx.save();
  ctx.direction = isAr ? "rtl" : "ltr";
  ctx.font = fontSpec(900, fontSize, isAr ? bodyFont : latinFont);
  const textW = ctx.measureText(label).width;
  const padX = Math.round(height * 0.55);
  const pillW = Math.round(textW + padX * 2);
  const x = centerX - pillW / 2;
  const y = centerY - height / 2;
  const r = Math.round(height / 2);

  ctx.save();
  ctx.shadowColor = tokenWithAlpha(tokens.navyDeep, 0.45);
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 4;
  drawRoundedRect(ctx, x, y, pillW, height, r);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.restore();

  drawRoundedRect(ctx, x, y, pillW, height, r);
  ctx.strokeStyle = tokens.white;
  ctx.lineWidth = 3.5;
  ctx.stroke();

  ctx.fillStyle = ink;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, centerX, centerY + 1);
  ctx.restore();
}

function drawVsMedallion(params: {
  ctx: CanvasRenderingContext2D;
  text: string;
  centerX: number;
  centerY: number;
  radius: number;
  isAr: boolean;
  bodyFont: string;
  latinFont: string;
  tokens: ResolvedStudioTokens;
}) {
  const {
    ctx,
    text,
    centerX,
    centerY,
    radius,
    isAr,
    bodyFont,
    latinFont,
    tokens,
  } = params;
  const label = text.trim() || "VS"; // i18n-exempt: default duel marker

  ctx.save();
  ctx.translate(centerX, centerY);
  ctx.rotate(-0.08);

  // Outer glow & shadow
  ctx.save();
  ctx.shadowColor = tokenWithAlpha(tokens.navyDeep, 0.55);
  ctx.shadowBlur = 22;
  ctx.shadowOffsetY = 6;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  const grad = ctx.createLinearGradient(-radius, -radius, radius, radius);
  grad.addColorStop(0, tokens.plPlumDark);
  grad.addColorStop(1, tokens.navyDeep);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.restore();

  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.strokeStyle = tokens.white;
  ctx.lineWidth = Math.max(6, Math.round(radius * 0.14));
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, radius - Math.max(5, Math.round(radius * 0.12)), 0, Math.PI * 2);
  ctx.strokeStyle = tokens.pitch;
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.direction = isAr ? "rtl" : "ltr";
  const fontSize = Math.round(radius * (label.length >= 3 ? 0.62 : 0.84));
  ctx.font = fontSpec(900, fontSize, isAr ? bodyFont : latinFont);
  ctx.fillStyle = tokens.white;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, 0, 2);

  ctx.restore();
}

function drawBrandCornerBadge(params: {
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
  corner: "top_left" | "top_right";
  tokens: ResolvedStudioTokens;
  latinFont: string;
}) {
  const { ctx, w, h, corner, tokens, latinFont } = params;
  const padX = Math.round(w * 0.032);
  const padY = Math.round(h * 0.038);
  const pillH = Math.max(36, Math.round(Math.min(w, h) * 0.062));
  const markSize = Math.round(pillH * 0.64);
  const fontSize = Math.round(pillH * 0.42);
  const innerPad = Math.round(pillH * 0.34);
  const gap = Math.round(pillH * 0.22);
  const text = "DOCTOR FPL"; // i18n-exempt: brand wordmark

  ctx.save();
  ctx.direction = "ltr";
  ctx.font = fontSpec(900, fontSize, latinFont);
  const textW = ctx.measureText(text).width;
  const pillW = Math.round(innerPad * 2 + markSize + gap + textW);
  const x = corner === "top_right" ? w - padX - pillW : padX;
  const y = padY;
  const r = Math.round(pillH / 2);

  ctx.save();
  ctx.shadowColor = tokenWithAlpha(tokens.navyDeep, 0.38);
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 4;
  drawRoundedRect(ctx, x, y, pillW, pillH, r);
  ctx.fillStyle = tokenWithAlpha(tokens.navyDeep, 0.72);
  ctx.fill();
  ctx.restore();

  drawRoundedRect(ctx, x, y, pillW, pillH, r);
  ctx.strokeStyle = tokenWithAlpha(tokens.white, 0.32);
  ctx.lineWidth = 2;
  ctx.stroke();

  // Lion mark
  ctx.save();
  ctx.translate(x + innerPad, y + (pillH - markSize) / 2);
  const s = markSize / 256;
  ctx.scale(s, s);
  ctx.fillStyle = tokens.white;
  ctx.fill(new Path2D(LION_HEX_BODY_D), "evenodd");
  ctx.fillStyle = tokens.pitch;
  ctx.fill(new Path2D(LION_CROWN_D), "evenodd");
  ctx.restore();

  ctx.fillStyle = tokens.white;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x + innerPad + markSize + gap, y + pillH / 2 + 1);
  ctx.restore();
}

export type ResolvedThumbnailAssets = {
  bgImg: HTMLImageElement | null;
  heroAImg: HTMLImageElement | null;
  heroBImg: HTMLImageElement | null;
  cardImgs: [
    HTMLImageElement | null,
    HTMLImageElement | null,
    HTMLImageElement | null,
  ];
};

export async function preloadThumbnailAssets(
  state: ThumbnailStudioState,
  playerMap: Map<number, StudioPlayerItem>
): Promise<ResolvedThumbnailAssets> {
  const preset = THUMBNAIL_BACKGROUND_PRESETS.find(
    (b) => b.id === state.backgroundId
  );
  const bgUrl =
    state.backgroundId === "custom"
      ? state.customBgUrl
      : preset?.studioBgId
        ? resolveStudioBackgroundImageUrl(preset.studioBgId, null)
        : null;

  const loadHero = (slot: ThumbnailHeroSlot) => {
    if (slot.customPhotoUrl) return loadImage(slot.customPhotoUrl, false);
    const p = slot.playerId !== null ? playerMap.get(slot.playerId) : undefined;
    return loadThumbnailPlayerCutout(p);
  };

  const loadCard = (slot: ThumbnailMiniCardSlot) => {
    if (slot.customPhotoUrl) return loadImage(slot.customPhotoUrl, false);
    const p = slot.playerId !== null ? playerMap.get(slot.playerId) : undefined;
    return loadThumbnailPlayerCutout(p);
  };

  const [bgImg, heroAImg, heroBImg, c0, c1, c2] = await Promise.all([
    bgUrl ? loadImage(bgUrl, false) : Promise.resolve(null),
    loadHero(state.heroA),
    state.template === "vs_duel" ? loadHero(state.heroB) : Promise.resolve(null),
    state.template === "podcast_cards"
      ? loadCard(state.cards[0])
      : Promise.resolve(null),
    state.template === "podcast_cards" && state.cardsCount >= 2
      ? loadCard(state.cards[1])
      : Promise.resolve(null),
    state.template === "podcast_cards" && state.cardsCount >= 3
      ? loadCard(state.cards[2])
      : Promise.resolve(null),
  ]);

  return { bgImg, heroAImg, heroBImg, cardImgs: [c0, c1, c2] };
}

/**
 * Pure WYSIWYG Canvas2D renderer for all 3 Admin Thumbnail Templates across
 * `16:9` (YouTube/Article), `1:1` (Facebook/Instagram), and `4:5` (Portrait).
 * Used 1:1 by both the live interactive preview `<canvas>` and 2x Retina export.
 */
export function renderThumbnailToCanvas(params: {
  ctx: CanvasRenderingContext2D;
  state: ThumbnailStudioState;
  playerMap: Map<number, StudioPlayerItem>;
  assets: ResolvedThumbnailAssets;
  tokens?: ResolvedStudioTokens;
}) {
  const { ctx, state, playerMap, assets } = params;
  const tokens = params.tokens ?? readStudioTokens();
  const fmt = THUMBNAIL_FORMATS[state.format];
  const w = fmt.width;
  const h = fmt.height;
  const isAr = state.graphicLocale === "ar";

  const bodyFont = isAr
    ? "'IBM Plex Sans Arabic', system-ui, sans-serif"
    : "'Plus Jakarta Sans', system-ui, sans-serif";
  const headlineFont = isAr
    ? "'IBM Plex Sans Arabic', system-ui, sans-serif"
    : "'Barlow Condensed', 'Plus Jakarta Sans', system-ui, sans-serif";
  const latinFont = "'Plus Jakarta Sans', system-ui, sans-serif";

  const isWide = state.format === "youtube_16_9";
  const isPortrait = state.format === "portrait_4_5";
  const heroOnRight = state.heroSide === "right";

  // 1. Background
  drawThumbnailBackdrop({ ctx, w, h, state, tokens, bgImg: assets.bgImg });

  // 2. Template Composition
  if (state.template === "podcast_cards") {
    // --- TEMPLATE 1: Hero Cutout + 1..3 FPL Cards + Stacked Sticker Headline ---
    if (isWide) {
      // Landscape 16:9 (1280x720) — Exact Premier League Podcast geometry!
      const heroCenterX = heroOnRight ? w * 0.775 : w * 0.225;
      const cardsAreaLeft = heroOnRight ? w * 0.055 : w * 0.445;
      const cardsAreaWidth = w * 0.50;

      // Draw FPL Cards first (behind hero if they ever touch)
      const count = state.cardsCount;
      const gap = count === 3 ? 14 : 18;
      const maxCardW = count === 1 ? 300 : count === 2 ? 275 : 196;
      const cardW = Math.min(
        maxCardW,
        Math.floor((cardsAreaWidth - gap * (count - 1)) / count)
      );
      const cardH = Math.round(cardW * 1.44);
      const totalCardsW = cardW * count + gap * (count - 1);
      const startX = cardsAreaLeft + (cardsAreaWidth - totalCardsW) / 2;
      const cardsY = Math.round(h * 0.172);

      for (let i = 0; i < count; i += 1) {
        const slot = state.cards[i];
        const player =
          slot.playerId !== null ? playerMap.get(slot.playerId) : undefined;
        drawFplMiniCard({
          ctx,
          x: startX + i * (cardW + gap),
          y: cardsY,
          w: cardW,
          h: cardH,
          card: slot,
          player,
          img: assets.cardImgs[i],
          cardTheme: state.cardTheme,
          isAr,
          bodyFont,
          latinFont,
          tokens,
        });
      }

      // Hero Cutout with White Sticker Outline
      drawHeroCutout({
        ctx,
        img: assets.heroAImg,
        slot: state.heroA,
        canvasW: w,
        canvasH: h,
        anchorCenterX: heroCenterX,
        bottomY: h + Math.round(h * 0.02),
        baseHeight: Math.round(h * 0.94),
        tokens,
      });

      // Optional Kicker Pill above cards
      if (state.showKicker && state.kickerText.trim()) {
        drawKickerPill({
          ctx,
          text: state.kickerText,
          centerX: cardsAreaLeft + cardsAreaWidth / 2,
          centerY: Math.round(h * 0.078),
          height: 44,
          style: state.kickerStyle,
          isAr,
          bodyFont,
          latinFont,
          tokens,
        });
      }

      // Massive Stacked Sticker Headline overlapping bottom of cards
      const headlineCenterX = cardsAreaLeft + cardsAreaWidth / 2;
      const headlineCenterY =
        Math.round(h * 0.775) + Math.round((state.headlineOffsetY / 100) * h);
      drawStickerHeadline({
        ctx,
        line1: state.headlineLine1,
        line2: state.headlineLine2,
        centerX: headlineCenterX,
        centerY: headlineCenterY,
        maxWidth: Math.round(cardsAreaWidth * 1.18),
        baseSize1: Math.round((isAr ? 88 : 104) * state.headlineScale),
        baseSize2: Math.round((isAr ? 124 : 156) * state.headlineScale),
        tiltDeg: state.headlineTilt,
        style: state.headlineStyle,
        isAr,
        headlineFont,
        tokens,
      });
    } else {
      // Square 1:1 (1080x1080) & Portrait 4:5 (1080x1350)
      const heroCenterX = heroOnRight ? w * 0.73 : w * 0.27;
      const cardsAreaLeft = heroOnRight ? w * 0.05 : w * 0.43;
      const cardsAreaWidth = w * 0.52;
      const count = state.cardsCount;
      const gap = count === 3 ? 12 : 16;
      const cardW = Math.min(
        count === 1 ? 310 : count === 2 ? 248 : 172,
        Math.floor((cardsAreaWidth - gap * (count - 1)) / count)
      );
      const cardH = Math.round(cardW * 1.44);
      const totalCardsW = cardW * count + gap * (count - 1);
      const startX = cardsAreaLeft + (cardsAreaWidth - totalCardsW) / 2;
      const cardsY = Math.round(h * (isPortrait ? 0.16 : 0.15));

      for (let i = 0; i < count; i += 1) {
        const slot = state.cards[i];
        const player =
          slot.playerId !== null ? playerMap.get(slot.playerId) : undefined;
        drawFplMiniCard({
          ctx,
          x: startX + i * (cardW + gap),
          y: cardsY,
          w: cardW,
          h: cardH,
          card: slot,
          player,
          img: assets.cardImgs[i],
          cardTheme: state.cardTheme,
          isAr,
          bodyFont,
          latinFont,
          tokens,
        });
      }

      drawHeroCutout({
        ctx,
        img: assets.heroAImg,
        slot: state.heroA,
        canvasW: w,
        canvasH: h,
        anchorCenterX: heroCenterX,
        bottomY: Math.round(h * 0.9),
        baseHeight: Math.round(h * (isPortrait ? 0.64 : 0.7)),
        tokens,
      });

      if (state.showKicker && state.kickerText.trim()) {
        drawKickerPill({
          ctx,
          text: state.kickerText,
          centerX: w / 2,
          centerY: Math.round(h * 0.085),
          height: 50,
          style: state.kickerStyle,
          isAr,
          bodyFont,
          latinFont,
          tokens,
        });
      }

      drawStickerHeadline({
        ctx,
        line1: state.headlineLine1,
        line2: state.headlineLine2,
        centerX: w / 2,
        centerY:
          Math.round(h * 0.8) + Math.round((state.headlineOffsetY / 100) * h),
        maxWidth: Math.round(w * 0.88),
        baseSize1: Math.round((isAr ? 92 : 110) * state.headlineScale),
        baseSize2: Math.round((isAr ? 132 : 164) * state.headlineScale),
        tiltDeg: state.headlineTilt,
        style: state.headlineStyle,
        isAr,
        headlineFont,
        tokens,
      });
    }
  } else if (state.template === "vs_duel") {
    // --- TEMPLATE 2: Head-to-Head VS Showdown ---
    const leftX = w * 0.255;
    const rightX = w * 0.745;
    const heroBaseH = Math.round(h * (isWide ? 0.86 : isPortrait ? 0.56 : 0.64));
    const heroBottomY = Math.round(h * (isWide ? 0.98 : 0.84));

    // Subtle opposing arena aura behind each contender
    ctx.save();
    const gL = ctx.createRadialGradient(leftX, h * 0.45, 0, leftX, h * 0.45, w * 0.34);
    gL.addColorStop(0, tokenWithAlpha(tokens.pitch, 0.32));
    gL.addColorStop(1, tokenWithAlpha(tokens.pitch, 0));
    ctx.fillStyle = gL;
    ctx.fillRect(0, 0, w, h);

    const gR = ctx.createRadialGradient(rightX, h * 0.45, 0, rightX, h * 0.45, w * 0.34);
    gR.addColorStop(0, tokenWithAlpha(tokens.plPink, 0.32));
    gR.addColorStop(1, tokenWithAlpha(tokens.plPink, 0));
    ctx.fillStyle = gR;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();

    drawHeroCutout({
      ctx,
      img: heroOnRight ? assets.heroBImg : assets.heroAImg,
      slot: heroOnRight ? state.heroB : state.heroA,
      canvasW: w,
      canvasH: h,
      anchorCenterX: leftX,
      bottomY: heroBottomY,
      baseHeight: heroBaseH,
      tokens,
    });

    drawHeroCutout({
      ctx,
      img: heroOnRight ? assets.heroAImg : assets.heroBImg,
      slot: heroOnRight ? state.heroA : state.heroB,
      canvasW: w,
      canvasH: h,
      anchorCenterX: rightX,
      bottomY: heroBottomY,
      baseHeight: heroBaseH,
      tokens,
    });

    // Center Electric VS Medallion
    drawVsMedallion({
      ctx,
      text: state.vsBadgeText,
      centerX: w / 2,
      centerY: Math.round(h * (isWide ? 0.39 : 0.42)),
      radius: Math.round(Math.min(w, h) * 0.088),
      isAr,
      bodyFont,
      latinFont,
      tokens,
    });

    if (state.showKicker && state.kickerText.trim()) {
      drawKickerPill({
        ctx,
        text: state.kickerText,
        centerX: w / 2,
        centerY: Math.round(h * 0.105),
        height: isWide ? 46 : 52,
        style: state.kickerStyle,
        isAr,
        bodyFont,
        latinFont,
        tokens,
      });
    }

    drawStickerHeadline({
      ctx,
      line1: state.headlineLine1,
      line2: state.headlineLine2,
      centerX: w / 2,
      centerY:
        Math.round(h * (isWide ? 0.785 : 0.81)) +
        Math.round((state.headlineOffsetY / 100) * h),
      maxWidth: Math.round(w * 0.88),
      baseSize1: Math.round((isAr ? 84 : 102) * state.headlineScale),
      baseSize2: Math.round((isAr ? 124 : 158) * state.headlineScale),
      tiltDeg: state.headlineTilt,
      style: state.headlineStyle,
      isAr,
      headlineFont,
      tokens,
    });
  } else {
    // --- TEMPLATE 3: Solo Spotlight / Breaking News ---
    if (isWide) {
      const heroCenterX = heroOnRight ? w * 0.74 : w * 0.26;
      const textCenterX = heroOnRight ? w * 0.30 : w * 0.70;

      drawHeroCutout({
        ctx,
        img: assets.heroAImg,
        slot: state.heroA,
        canvasW: w,
        canvasH: h,
        anchorCenterX: heroCenterX,
        bottomY: h + Math.round(h * 0.02),
        baseHeight: Math.round(h * 0.96),
        tokens,
      });

      if (state.showKicker && state.kickerText.trim()) {
        drawKickerPill({
          ctx,
          text: state.kickerText,
          centerX: textCenterX,
          centerY: Math.round(h * 0.23),
          height: 50,
          style: state.kickerStyle,
          isAr,
          bodyFont,
          latinFont,
          tokens,
        });
      }

      drawStickerHeadline({
        ctx,
        line1: state.headlineLine1,
        line2: state.headlineLine2,
        centerX: textCenterX,
        centerY:
          Math.round(h * (state.showKicker ? 0.56 : 0.5)) +
          Math.round((state.headlineOffsetY / 100) * h),
        maxWidth: Math.round(w * 0.52),
        baseSize1: Math.round((isAr ? 104 : 122) * state.headlineScale),
        baseSize2: Math.round((isAr ? 142 : 178) * state.headlineScale),
        tiltDeg: state.headlineTilt,
        style: state.headlineStyle,
        isAr,
        headlineFont,
        tokens,
      });
    } else {
      // Square / Portrait Solo Spotlight
      drawHeroCutout({
        ctx,
        img: assets.heroAImg,
        slot: state.heroA,
        canvasW: w,
        canvasH: h,
        anchorCenterX: w / 2,
        bottomY: Math.round(h * 0.86),
        baseHeight: Math.round(h * (isPortrait ? 0.68 : 0.76)),
        tokens,
      });

      if (state.showKicker && state.kickerText.trim()) {
        drawKickerPill({
          ctx,
          text: state.kickerText,
          centerX: w / 2,
          centerY: Math.round(h * 0.12),
          height: 54,
          style: state.kickerStyle,
          isAr,
          bodyFont,
          latinFont,
          tokens,
        });
      }

      drawStickerHeadline({
        ctx,
        line1: state.headlineLine1,
        line2: state.headlineLine2,
        centerX: w / 2,
        centerY:
          Math.round(h * 0.78) + Math.round((state.headlineOffsetY / 100) * h),
        maxWidth: Math.round(w * 0.88),
        baseSize1: Math.round((isAr ? 100 : 120) * state.headlineScale),
        baseSize2: Math.round((isAr ? 144 : 180) * state.headlineScale),
        tiltDeg: state.headlineTilt,
        style: state.headlineStyle,
        isAr,
        headlineFont,
        tokens,
      });
    }
  }

  // 3. Optional DoctorFPL Corner Brand Badge
  if (state.showBrandBadge) {
    drawBrandCornerBadge({
      ctx,
      w,
      h,
      corner: state.brandCorner,
      tokens,
      latinFont,
    });
  }
}

export async function exportAdminThumbnailPng(params: {
  state: ThumbnailStudioState;
  playerMap: Map<number, StudioPlayerItem>;
}): Promise<{ blob: Blob; dataUrl: string; filename: string }> {
  const { state, playerMap } = params;
  if (typeof document !== "undefined" && document.fonts?.ready) {
    await document.fonts.ready;
  }

  const fmt = THUMBNAIL_FORMATS[state.format];
  const dpr = 2; // 2x Retina export (2560x1440 for 16:9!)
  const canvas = document.createElement("canvas");
  canvas.width = fmt.width * dpr;
  canvas.height = fmt.height * dpr;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas 2D unavailable"); // i18n-exempt: internal runtime guard
  }
  ctx.scale(dpr, dpr);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  const assets = await preloadThumbnailAssets(state, playerMap);
  renderThumbnailToCanvas({ ctx, state, playerMap, assets });

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((out) => {
      if (out) resolve(out);
      else reject(new Error("PNG export failed")); // i18n-exempt: internal runtime guard
    }, "image/png");
  });

  const dataUrl = canvas.toDataURL("image/png");
  const cleanSlug = `${state.template}-${state.format}`.replace(/_/g, "-");
  return {
    blob,
    dataUrl,
    filename: `doctorfpl-thumb-${cleanSlug}.png`,
  };
}
