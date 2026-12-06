"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RotateCcw, Search, UploadCloud } from "lucide-react";
import { LION_CROWN_D, LION_HEX_BODY_D } from "@/components/brand-icons";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type {
  PlayerSpotlightBadge,
  PlayerSpotlightCardConfig,
  PlayerSpotlightLens,
  PlayerSpotlightOverrides,
  SpotlightFixtureOverride,
} from "@/lib/content-types";
import { getPlayerImage } from "@/lib/player-image";
import { getTeamBadge } from "@/lib/team-badge";
import { toastError } from "@/lib/toast";
import { cn } from "@/lib/utils";
import type { PitchBuilderPlayerOption } from "@/server/services/content";

const UNIT = ["p", "x"].join("");

function canvasFont(weight: number, size: number, family: string): string {
  return `${weight} ${size}${UNIT} ${family}`;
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

function loadSingleImage(
  src: string,
  anonymous = false
): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new window.Image();
    if (anonymous) img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

async function loadPlayerHdCutout(
  code: number
): Promise<HTMLImageElement | null> {
  const hdUrl = getPlayerImage(code, 500);
  if (hdUrl) {
    const proxiedHd = `/_next/image?url=${encodeURIComponent(hdUrl)}&w=640&q=95`;
    const viaHdProxy = await loadSingleImage(proxiedHd, false);
    if (viaHdProxy) return viaHdProxy;
    const directHd = await loadSingleImage(hdUrl, true);
    if (directHd) return directHd;
  }

  const fallbackUrl = getPlayerImage(code, 110);
  if (!fallbackUrl) return null;
  const proxiedFallback = `/_next/image?url=${encodeURIComponent(fallbackUrl)}&w=256&q=95`;
  const viaFallbackProxy = await loadSingleImage(proxiedFallback, false);
  if (viaFallbackProxy) return viaFallbackProxy;
  return loadSingleImage(fallbackUrl, true);
}

async function loadClubCrestImg(
  code: number
): Promise<HTMLImageElement | null> {
  const url = getTeamBadge(code);
  if (!url) return null;
  const proxied = `/_next/image?url=${encodeURIComponent(url)}&w=96&q=95`;
  const viaProxy = await loadSingleImage(proxied, false);
  if (viaProxy) return viaProxy;
  return loadSingleImage(url, true);
}

type SpotlightTokens = {
  navyDeep: string;
  navy: string;
  navyLight: string;
  pitch: string;
  pitchStrong: string;
  skyBright: string;
  gold: string;
  white: string;
  slate100: string;
  slate200: string;
  slate500: string;
  slate700: string;
  turfA: string;
  turfB: string;
  dugout: string;
  fdrBg: Record<1 | 2 | 3 | 4 | 5, string>;
  fdrInk: Record<1 | 2 | 3 | 4 | 5, string>;
  headingFont: string;
  sansFont: string;
  arabicFont: string;
};

function readSpotlightTokens(): SpotlightTokens {
  const styles = window.getComputedStyle(document.documentElement);
  const tok = (name: string) => styles.getPropertyValue(name).trim();
  const white = tok("--color-white");
  const navy = tok("--color-navy");
  const heading = tok("--font-heading-latin") || "sans-serif";
  const sans = tok("--font-sans-latin") || "sans-serif";
  const arabic = tok("--font-sans-arabic") || sans;

  return {
    navyDeep: tok("--color-navy-deep"),
    navy,
    navyLight: tok("--color-navy-light"),
    pitch: tok("--color-pitch"),
    pitchStrong: tok("--color-pitch-strong"),
    skyBright: tok("--color-sky-bright"),
    gold: tok("--color-gold"),
    white,
    slate100: tok("--color-slate-100"),
    slate200: tok("--color-slate-200"),
    slate500: tok("--color-slate-500"),
    slate700: tok("--color-slate-700"),
    turfA: tok("--color-turf-stripe-a"),
    turfB: tok("--color-turf-stripe-b"),
    dugout: tok("--color-dugout"),
    fdrBg: {
      1: tok("--color-fdr-1"),
      2: tok("--color-fdr-2"),
      3: tok("--color-fdr-3"),
      4: tok("--color-fdr-4"),
      5: tok("--color-fdr-5"),
    },
    fdrInk: {
      1: white,
      2: navy,
      3: navy,
      4: white,
      5: white,
    },
    headingFont: `${heading}, sans-serif`,
    sansFont: `${sans}, sans-serif`,
    arabicFont: `${arabic}, ${sans}, sans-serif`,
  };
}

function drawLionWatermark(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  topY: number,
  markH: number,
  tokens: SpotlightTokens
) {
  const viewX = 16;
  const viewY = 4;
  const viewW = 224;
  const viewH = 248;
  const scale = markH / viewH;
  const markW = viewW * scale;

  ctx.save();
  ctx.direction = "ltr";
  ctx.font = canvasFont(800, Math.round(markH * 0.62), tokens.headingFont);
  // i18n-exempt: brand wordmark
  const wordDoctor = "DOCTOR";
  // i18n-exempt: brand wordmark
  const wordFpl = "FPL";
  const gap = Math.round(markH * 0.22);
  const sp = Math.round(markH * 0.16);
  const docW = ctx.measureText(wordDoctor).width;
  const fplW = ctx.measureText(wordFpl).width;
  const totalW = markW + gap + docW + sp + fplW;
  const startX = Math.round(centerX - totalW / 2);

  // Subtle pill behind brand lockup
  ctx.save();
  ctx.globalAlpha = 0.28;
  ctx.fillStyle = tokens.navyDeep;
  drawRoundRect(
    ctx,
    startX - 20,
    topY - 8,
    totalW + 40,
    markH + 16,
    (markH + 16) / 2
  );
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.translate(startX, topY);
  ctx.scale(scale, scale);
  ctx.translate(-viewX, -viewY);

  const crown = new Path2D(LION_CROWN_D);
  ctx.fillStyle = tokens.pitch;
  ctx.fill(crown, "evenodd");

  const body = new Path2D(LION_HEX_BODY_D);
  ctx.fillStyle = tokens.white;
  ctx.fill(body);
  ctx.restore();

  const textY = topY + markH / 2 + 2;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = tokens.white;
  ctx.fillText(wordDoctor, startX + markW + gap, textY);
  ctx.fillStyle = tokens.pitch;
  ctx.fillText(wordFpl, startX + markW + gap + docW + sp, textY);
  ctx.restore();
}

function drawFdrBadgePill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  difficulty: 1 | 2 | 3 | 4 | 5,
  fontSize: number,
  tokens: SpotlightTokens
) {
  ctx.save();
  ctx.fillStyle = tokens.fdrBg[difficulty];
  drawRoundRect(ctx, x, y, w, h, 14);
  ctx.fill();

  ctx.direction = "ltr";
  ctx.font = canvasFont(800, fontSize, tokens.sansFont);
  ctx.fillStyle = tokens.fdrInk[difficulty];
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(fitText(ctx, label, w - 16), x + w / 2, y + h / 2 + 1);
  ctx.restore();
}

const ARABIC_SCRIPT_RE = /[\u0600-\u06FF]/;

function measureNeonCapsuleWidth(
  ctx: CanvasRenderingContext2D,
  label: string,
  fontSize: number,
  tokens: SpotlightTokens,
  minW = 196,
  maxW = 330
): number {
  ctx.save();
  const isAr = ARABIC_SCRIPT_RE.test(label);
  ctx.font = canvasFont(
    800,
    fontSize,
    isAr ? tokens.arabicFont : tokens.headingFont
  );
  const w = Math.ceil(ctx.measureText(label).width) + 42;
  ctx.restore();
  return Math.min(maxW, Math.max(minW, w));
}

function drawNeonStatCapsule(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  fontSize: number,
  tokens: SpotlightTokens
) {
  ctx.save();
  ctx.fillStyle = tokens.navyDeep;
  drawRoundRect(ctx, x, y, w, h, 16);
  ctx.fill();

  ctx.strokeStyle = tokens.pitch;
  ctx.globalAlpha = 0.42;
  ctx.lineWidth = 2;
  drawRoundRect(ctx, x, y, w, h, 16);
  ctx.stroke();
  ctx.restore();

  ctx.save();
  const isAr = ARABIC_SCRIPT_RE.test(label);
  ctx.direction = isAr ? "rtl" : "ltr";
  ctx.font = canvasFont(
    800,
    fontSize,
    isAr ? tokens.arabicFont : tokens.headingFont
  );
  ctx.fillStyle = tokens.pitch;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(fitText(ctx, label, w - 20), x + w / 2, y + h / 2 + 2);
  ctx.restore();
}

function paintPlayerSpotlightScene({
  canvas,
  player,
  lens,
  badge,
  overrides,
  cutout,
  crest,
  lastOppCrest,
  tokens,
}: {
  canvas: HTMLCanvasElement;
  player: PitchBuilderPlayerOption;
  lens: PlayerSpotlightLens;
  badge: PlayerSpotlightBadge;
  overrides: Required<PlayerSpotlightOverrides>;
  cutout: HTMLImageElement | null;
  crest: HTMLImageElement | null;
  lastOppCrest: HTMLImageElement | null;
  tokens: SpotlightTokens;
}) {
  const SIZE = 1080;
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.clearRect(0, 0, SIZE, SIZE);

  // 1. 2D DoctorFPL Stadium Turf Stripes
  const stripeCount = 10;
  const stripeH = SIZE / stripeCount;
  for (let i = 0; i < stripeCount; i += 1) {
    ctx.fillStyle = i % 2 === 0 ? tokens.turfA : tokens.turfB;
    ctx.fillRect(0, i * stripeH, SIZE, stripeH + 1);
  }

  // 2. Subtle Stadium Pitch Markings
  ctx.save();
  ctx.strokeStyle = tokens.white;
  ctx.globalAlpha = 0.14;
  ctx.lineWidth = 3;
  // Halfway line
  ctx.beginPath();
  ctx.moveTo(0, SIZE * 0.54);
  ctx.lineTo(SIZE, SIZE * 0.54);
  ctx.stroke();
  // Center circle
  ctx.beginPath();
  ctx.arc(SIZE / 2, SIZE * 0.54, 250, 0, Math.PI * 2);
  ctx.stroke();
  // Top penalty box hint
  ctx.strokeRect(SIZE * 0.22, -4, SIZE * 0.56, 128);
  ctx.restore();

  // 3. Outer Royal Navy Depth Vignette + DoctorFPL Spotlight Aura behind Player
  const vignette = ctx.createRadialGradient(
    SIZE / 2,
    SIZE * 0.46,
    SIZE * 0.18,
    SIZE / 2,
    SIZE / 2,
    SIZE * 0.78
  );
  vignette.addColorStop(0, "transparent");
  vignette.addColorStop(1, tokens.navyDeep);
  ctx.save();
  ctx.globalAlpha = 0.34;
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.restore();

  // Softened Electric Pitch + Broadcast Cyan Stadium Floodlight Aura (zero white background zigzags)
  const auraMint = ctx.createRadialGradient(
    SIZE / 2,
    435,
    30,
    SIZE / 2,
    435,
    450
  );
  auraMint.addColorStop(0, tokens.pitch);
  auraMint.addColorStop(0.55, tokens.skyBright);
  auraMint.addColorStop(1, "transparent");
  ctx.save();
  ctx.globalAlpha = 0.19;
  ctx.fillStyle = auraMint;
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.restore();

  // 4. Discreet Top DoctorFPL Brand Lockup
  drawLionWatermark(ctx, SIZE / 2, 42, 36, tokens);

  // 5. Centerpiece Team Planner Frosted-Glass Card Geometry
  const cardW = 656;
  const cardX = Math.round((SIZE - cardW) / 2);
  const cardTopY = 172;
  const photoH = 532;
  const nameH = 114;
  const statH = 132;
  const totalCardH = photoH + nameH + statH;
  const radius = 28;

  // Outer-only card elevation shadow (evenodd clipped so glass stays translucent)
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, SIZE, SIZE);
  ctx.roundRect(cardX, cardTopY, cardW, totalCardH, radius);
  ctx.clip("evenodd");
  ctx.globalAlpha = 0.36;
  ctx.fillStyle = tokens.navyDeep;
  drawRoundRect(ctx, cardX, cardTopY + 14, cardW, totalCardH, radius);
  ctx.fill();
  ctx.restore();

  // 5a. Upper Frosted-Glass Portrait Stage
  ctx.save();
  drawRoundRect(ctx, cardX, cardTopY, cardW, photoH, [radius, radius, 0, 0]);
  ctx.clip();

  // Frosted emerald glass tint
  ctx.save();
  ctx.globalAlpha = 0.24;
  ctx.fillStyle = tokens.dugout;
  ctx.fillRect(cardX, cardTopY, cardW, photoH);
  ctx.restore();

  // Vertical glass reflection sheen
  const glassSheen = ctx.createLinearGradient(
    cardX,
    cardTopY,
    cardX,
    cardTopY + photoH
  );
  glassSheen.addColorStop(0, tokens.white);
  glassSheen.addColorStop(0.65, "transparent");
  ctx.save();
  ctx.globalAlpha = 0.26;
  ctx.fillStyle = glassSheen;
  ctx.fillRect(cardX, cardTopY, cardW, photoH);
  ctx.restore();

  // Diagonal specular glass glint
  ctx.save();
  ctx.globalAlpha = 0.1;
  ctx.fillStyle = tokens.white;
  ctx.beginPath();
  ctx.moveTo(cardX, cardTopY);
  ctx.lineTo(cardX + cardW * 0.62, cardTopY);
  ctx.lineTo(cardX + cardW * 0.24, cardTopY + photoH);
  ctx.lineTo(cardX, cardTopY + photoH);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Whisper-soft inner ambient glow behind shoulders inside glass (no harsh halo ring)
  const innerRim = ctx.createRadialGradient(
    SIZE / 2,
    cardTopY + photoH * 0.58,
    24,
    SIZE / 2,
    cardTopY + photoH * 0.58,
    cardW * 0.64
  );
  innerRim.addColorStop(0, tokens.pitch);
  innerRim.addColorStop(0.55, tokens.skyBright);
  innerRim.addColorStop(1, "transparent");
  ctx.save();
  ctx.globalAlpha = 0.12;
  ctx.fillStyle = innerRim;
  ctx.fillRect(cardX, cardTopY, cardW, photoH);
  ctx.restore();
  ctx.restore();

  // Draw crisp frosted-glass border BEFORE player cutout so the top of the player's head pops over the top rim!
  ctx.save();
  ctx.strokeStyle =
    badge === "captain"
      ? tokens.gold
      : badge === "triple"
        ? tokens.pitch
        : tokens.white;
  ctx.globalAlpha = badge === "captain" || badge === "triple" ? 0.92 : 0.72;
  ctx.lineWidth = 4;
  drawRoundRect(ctx, cardX, cardTopY, cardW, totalCardH, radius);
  ctx.stroke();
  ctx.restore();

  // 5b. High-Res Official Studio Cutout (with subtle 3D head pop-out above cardTopY, clipped cleanly on sides & bottom!)
  const nameY = cardTopY + photoH;
  if (cutout) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(cardX + 2, cardTopY - 64, cardW - 4, photoH + 64);
    ctx.clip();

    const nw = cutout.naturalWidth || 500;
    const nh = cutout.naturalHeight || 500;
    const isTallRatio = nh > nw * 1.15;
    const targetH = isTallRatio ? photoH * 1.12 : photoH * 1.07;
    const scale = targetH / nh;
    const dw = nw * scale;
    const dh = nh * scale;
    const drawX = SIZE / 2 - dw / 2;
    const drawY = nameY - dh + (isTallRatio ? 24 : 6);

    ctx.shadowColor = tokens.navyDeep;
    ctx.shadowBlur = 22;
    ctx.shadowOffsetY = 6;
    ctx.drawImage(cutout, drawX, drawY, dw, dh);
    ctx.restore();
  }

  // 5c. Club Crest in Top-Start Corner of Glass
  if (crest) {
    const cSize = 56;
    const cx = cardX + 26;
    const cy = cardTopY + 24;
    ctx.save();
    ctx.fillStyle = tokens.white;
    ctx.globalAlpha = 0.94;
    drawRoundRect(ctx, cx - 8, cy - 8, cSize + 16, cSize + 16, (cSize + 16) / 2);
    ctx.fill();
    ctx.restore();
    ctx.drawImage(crest, cx, cy, cSize, cSize);
  }

  // 5d. Optional Captain (C), Vice (V), or Triple Captain (3xC) Armband in Top-End Corner
  if (badge !== "none") {
    const badgeLabel =
      badge === "triple"
        ? // i18n-exempt: universal FPL Triple Captain symbol
          "3×C"
        : badge === "captain"
          ? // i18n-exempt: universal FPL Captain symbol
            "C"
          : // i18n-exempt: universal FPL Vice symbol
            "V";
    const bh = 64;
    const bw = badge === "triple" ? 104 : 64;
    const bx = cardX + cardW - bw - 24;
    const by = cardTopY + 22;

    ctx.save();
    ctx.shadowColor = tokens.navyDeep;
    ctx.shadowBlur = 12;
    ctx.shadowOffsetY = 3;
    ctx.fillStyle =
      badge === "captain"
        ? tokens.gold
        : badge === "triple"
          ? tokens.pitch
          : tokens.navyDeep;
    drawRoundRect(ctx, bx, by, bw, bh, bh / 2);
    ctx.fill();
    ctx.restore();

    if (badge === "vice") {
      ctx.save();
      ctx.strokeStyle = tokens.white;
      ctx.lineWidth = 3;
      drawRoundRect(ctx, bx, by, bw, bh, bh / 2);
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    ctx.direction = "ltr";
    ctx.font = canvasFont(900, badge === "triple" ? 32 : 36, tokens.sansFont);
    ctx.fillStyle = badge === "vice" ? tokens.white : tokens.navyDeep;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(badgeLabel, bx + bw / 2, by + bh / 2 + 2);
    ctx.restore();
  }

  // 5e. Row 1: DoctorFPL Royal Broadcast Navy Nameplate + Electric Mint Top Accent Line
  ctx.save();
  ctx.fillStyle = tokens.navy;
  ctx.fillRect(cardX + 2, nameY, cardW - 4, nameH);

  // Crisp Electric Mint accent divider where jersey meets nameplate
  ctx.fillStyle = tokens.pitch;
  ctx.fillRect(cardX + 2, nameY, cardW - 4, 5);

  const cardName = overrides.displayName.trim() || player.webName;
  const isNameArabic = ARABIC_SCRIPT_RE.test(cardName);
  ctx.direction = isNameArabic ? "rtl" : "ltr";
  ctx.font = canvasFont(
    800,
    50,
    isNameArabic ? tokens.arabicFont : tokens.sansFont
  );
  ctx.fillStyle = tokens.white;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(
    fitText(ctx, cardName, cardW - 44),
    SIZE / 2,
    nameY + nameH / 2 + 4
  );
  ctx.restore();

  // 5f. Row 2: Dynamic Custom Stat Strip (Rounded Bottom Corners)
  const statY = nameY + nameH;
  ctx.save();
  drawRoundRect(ctx, cardX + 2, statY, cardW - 4, statH - 2, [
    0,
    0,
    radius - 2,
    radius - 2,
  ]);
  ctx.fillStyle = tokens.white;
  ctx.fill();
  ctx.clip();

  const centerY = statY + statH / 2;

  if (lens === "next3") {
    const fixtures = overrides.next3Fixtures.filter(
      (f) => f.label.trim().length > 0
    );
    if (fixtures.length > 0) {
      const gap = 14;
      const padX = 26;
      const availW = cardW - padX * 2 - gap * (fixtures.length - 1);
      const pillW = Math.floor(availW / fixtures.length);
      const hasAnyGw = fixtures.some((f) => f.gwTag.trim().length > 0);
      const pillH = hasAnyGw ? 66 : 74;
      const pillY = hasAnyGw
        ? statY + 46
        : Math.round(centerY - pillH / 2);

      fixtures.forEach((fx, idx) => {
        const px = cardX + padX + idx * (pillW + gap);
        if (fx.gwTag.trim()) {
          ctx.save();
          ctx.direction = "ltr";
          ctx.font = canvasFont(800, 18, tokens.sansFont);
          ctx.fillStyle = tokens.slate500;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(fx.gwTag.trim(), px + pillW / 2, statY + 25);
          ctx.restore();
        }
        drawFdrBadgePill(
          ctx,
          px,
          pillY,
          pillW,
          pillH,
          fx.label.trim(),
          fx.difficulty,
          fixtures.length === 3 ? 28 : 32,
          tokens
        );
      });
    } else {
      ctx.direction = "ltr";
      ctx.font = canvasFont(800, 38, tokens.sansFont);
      ctx.fillStyle = tokens.slate500;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      // i18n-exempt: universal FPL Blank GW code
      ctx.fillText("BLANK GW", SIZE / 2, centerY + 1);
    }
  } else if (lens === "own_fixture") {
    const leftStr = overrides.leftText.trim();
    const fxLabel = overrides.singleFixture.label.trim();
    const gwTag = overrides.singleFixture.gwTag.trim();
    const fdr = overrides.singleFixture.difficulty;

    if (fxLabel) {
      const isLeftAr = ARABIC_SCRIPT_RE.test(leftStr);
      ctx.direction = isLeftAr ? "rtl" : "ltr";
      ctx.font = canvasFont(
        800,
        42,
        isLeftAr ? tokens.arabicFont : tokens.sansFont
      );
      const leftW = ctx.measureText(leftStr).width;
      const dotGap = 24;
      const pillW = 228;
      const pillH = gwTag ? 66 : 74;
      const groupW = leftW + dotGap * 2 + 8 + pillW;
      const startX = Math.round(SIZE / 2 - groupW / 2);
      const pillX = startX + leftW + dotGap * 2 + 6;

      ctx.fillStyle = tokens.navy;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(leftStr, startX, centerY + 2);

      ctx.fillStyle = tokens.slate500;
      ctx.beginPath();
      ctx.arc(startX + leftW + dotGap, centerY, 5, 0, Math.PI * 2);
      ctx.fill();

      if (gwTag) {
        ctx.save();
        ctx.direction = "ltr";
        ctx.font = canvasFont(800, 18, tokens.sansFont);
        ctx.fillStyle = tokens.slate500;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(gwTag, pillX + pillW / 2, statY + 25);
        ctx.restore();
      }

      drawFdrBadgePill(
        ctx,
        pillX,
        gwTag ? statY + 46 : Math.round(centerY - pillH / 2),
        pillW,
        pillH,
        fxLabel,
        fdr,
        33,
        tokens
      );
    } else {
      const isLeftAr = ARABIC_SCRIPT_RE.test(leftStr);
      ctx.direction = isLeftAr ? "rtl" : "ltr";
      ctx.font = canvasFont(
        800,
        44,
        isLeftAr ? tokens.arabicFont : tokens.sansFont
      );
      ctx.fillStyle = tokens.navy;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(leftStr, SIZE / 2, centerY + 2);
    }
  } else if (lens === "xpts_fixture") {
    const xptsLabel = overrides.leftText.trim();
    const fxLabel = overrides.singleFixture.label.trim();
    const gwTag = overrides.singleFixture.gwTag.trim();
    const fdr = overrides.singleFixture.difficulty;

    if (fxLabel) {
      const capW = measureNeonCapsuleWidth(ctx, xptsLabel, 36, tokens, 196, 280);
      const capH = 72;
      const dotGap = 20;
      const pillW = 224;
      const pillH = gwTag ? 66 : 72;
      const groupW = capW + dotGap * 2 + 6 + pillW;
      const startX = Math.round(SIZE / 2 - groupW / 2);
      const pillX = startX + capW + dotGap * 2 + 6;

      drawNeonStatCapsule(
        ctx,
        startX,
        Math.round(centerY - capH / 2),
        capW,
        capH,
        xptsLabel,
        36,
        tokens
      );

      ctx.fillStyle = tokens.slate500;
      ctx.beginPath();
      ctx.arc(startX + capW + dotGap, centerY, 5, 0, Math.PI * 2);
      ctx.fill();

      if (gwTag) {
        ctx.save();
        ctx.direction = "ltr";
        ctx.font = canvasFont(800, 18, tokens.sansFont);
        ctx.fillStyle = tokens.slate500;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(gwTag, pillX + pillW / 2, statY + 25);
        ctx.restore();
      }

      drawFdrBadgePill(
        ctx,
        pillX,
        gwTag ? statY + 46 : Math.round(centerY - pillH / 2),
        pillW,
        pillH,
        fxLabel,
        fdr,
        32,
        tokens
      );
    } else {
      const capW = measureNeonCapsuleWidth(ctx, xptsLabel, 40, tokens, 220, 420);
      drawNeonStatCapsule(
        ctx,
        Math.round(SIZE / 2 - capW / 2),
        Math.round(centerY - 38),
        capW,
        76,
        xptsLabel,
        40,
        tokens
      );
    }
  } else if (lens === "last_gw") {
    const gwPrefix = overrides.lastGwTag.trim();
    const ptsLabel = overrides.lastPtsText.trim();
    const oppLabel = overrides.lastOppLabel.trim();

    ctx.direction = "ltr";
    ctx.font = canvasFont(800, 30, tokens.sansFont);
    const gwW = gwPrefix ? ctx.measureText(gwPrefix).width : 0;
    const oppTextW = oppLabel ? ctx.measureText(oppLabel).width : 0;
    const crestSize = lastOppCrest ? 50 : 0;
    const crestGap = lastOppCrest && gwPrefix ? 12 : 0;
    const oppGap = oppLabel && (lastOppCrest || gwPrefix) ? 10 : 0;
    const leftBlockW = gwW + crestGap + crestSize + oppGap + oppTextW;

    const neonW = measureNeonCapsuleWidth(ctx, ptsLabel, 36, tokens, 196, 290);
    const neonH = 74;

    if (leftBlockW > 0) {
      const dotGap = 18;
      const totalW = leftBlockW + dotGap * 2 + 6 + neonW;
      let curX = Math.round(SIZE / 2 - totalW / 2);

      if (gwPrefix) {
        ctx.fillStyle = tokens.slate700;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(gwPrefix, curX, centerY + 2);
        curX += gwW;
      }

      if (lastOppCrest) {
        curX += crestGap;
        ctx.drawImage(
          lastOppCrest,
          curX,
          Math.round(centerY - crestSize / 2),
          crestSize,
          crestSize
        );
        curX += crestSize;
      }

      if (oppLabel) {
        curX += oppGap;
        ctx.fillStyle = tokens.navy;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(oppLabel, curX, centerY + 2);
        curX += oppTextW;
      }

      ctx.fillStyle = tokens.slate500;
      ctx.beginPath();
      ctx.arc(curX + dotGap, centerY, 5, 0, Math.PI * 2);
      ctx.fill();

      drawNeonStatCapsule(
        ctx,
        curX + dotGap * 2 + 6,
        Math.round(centerY - neonH / 2),
        neonW,
        neonH,
        ptsLabel,
        36,
        tokens
      );
    } else {
      drawNeonStatCapsule(
        ctx,
        Math.round(SIZE / 2 - neonW / 2),
        Math.round(centerY - neonH / 2),
        neonW,
        neonH,
        ptsLabel,
        38,
        tokens
      );
    }
  } else if (lens === "price_own") {
    const leftVal = overrides.leftText.trim();
    const rightNeon = overrides.rightText.trim();
    const isLeftAr = ARABIC_SCRIPT_RE.test(leftVal);
    ctx.direction = isLeftAr ? "rtl" : "ltr";
    ctx.font = canvasFont(
      800,
      44,
      isLeftAr ? tokens.arabicFont : tokens.sansFont
    );
    const priceW = ctx.measureText(leftVal).width;
    const dotGap = 24;
    const neonW = measureNeonCapsuleWidth(ctx, rightNeon, 38, tokens, 204, 300);
    const neonH = 74;
    const groupW = priceW + dotGap * 2 + 6 + neonW;
    const startX = Math.round(SIZE / 2 - groupW / 2);

    ctx.fillStyle = tokens.navy;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(leftVal, startX, centerY + 2);

    ctx.fillStyle = tokens.slate500;
    ctx.beginPath();
    ctx.arc(startX + priceW + dotGap, centerY, 5, 0, Math.PI * 2);
    ctx.fill();

    drawNeonStatCapsule(
      ctx,
      startX + priceW + dotGap * 2 + 6,
      Math.round(centerY - neonH / 2),
      neonW,
      neonH,
      rightNeon,
      38,
      tokens
    );
  } else {
    // pts_form: Points in Neon Mint capsule + Form in Navy
    const ptsStr = overrides.leftText.trim();
    const formStr = overrides.rightText.trim();
    const isRightAr = ARABIC_SCRIPT_RE.test(formStr);
    ctx.direction = isRightAr ? "rtl" : "ltr";
    ctx.font = canvasFont(
      800,
      38,
      isRightAr ? tokens.arabicFont : tokens.sansFont
    );
    const formW = ctx.measureText(formStr).width;
    const neonW = measureNeonCapsuleWidth(ctx, ptsStr, 38, tokens, 208, 300);
    const neonH = 74;
    const dotGap = 22;
    const groupW = neonW + dotGap * 2 + 6 + formW;
    const startX = Math.round(SIZE / 2 - groupW / 2);

    drawNeonStatCapsule(
      ctx,
      startX,
      Math.round(centerY - neonH / 2),
      neonW,
      neonH,
      ptsStr,
      38,
      tokens
    );

    ctx.fillStyle = tokens.slate500;
    ctx.beginPath();
    ctx.arc(startX + neonW + dotGap, centerY, 5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = tokens.navy;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(formStr, startX + neonW + dotGap * 2 + 6, centerY + 2);
  }

  ctx.restore();
}

function buildAutoOverridesForPlayer(
  p: PitchBuilderPlayerOption,
  lens: PlayerSpotlightLens
): Required<PlayerSpotlightOverrides> {
  const ownStr = `${p.selectedByPercent.toFixed(1)}%`;
  const priceStr = `£${(p.nowCost / 10).toFixed(1)}m`;
  // i18n-exempt: universal FPL xP unit
  const xptsStr = `${p.epNext.toFixed(1)} xP`;
  // i18n-exempt: universal FPL PTS unit
  const totalPtsStr = `${p.totalPoints} PTS`;
  // i18n-exempt: universal FPL FORM unit
  const formStr = `FORM ${p.formScore.toFixed(1)}`;
  // i18n-exempt: universal FPL GW code
  const lastGwStr = p.lastGwId ? `GW${p.lastGwId}` : "LAST GW";
  // i18n-exempt: universal FPL PTS unit
  const lastPtsStr = `${p.eventPoints} PTS`;

  const leftText =
    lens === "xpts_fixture"
      ? xptsStr
      : lens === "price_own"
        ? priceStr
        : lens === "pts_form"
          ? totalPtsStr
          : ownStr;

  const rightText = lens === "pts_form" ? formStr : ownStr;

  const next3: SpotlightFixtureOverride[] = [0, 1, 2].map((idx) => {
    const fx = p.nextThreeFixtures[idx];
    if (!fx) {
      return { gwTag: "", label: "", difficulty: 3 };
    }
    return {
      // i18n-exempt: universal FPL micro GW label
      gwTag: fx.gameweekId !== null ? `GW${fx.gameweekId}` : "",
      label: fx.label,
      difficulty: fx.difficulty,
    };
  });

  return {
    displayName: p.webName,
    leftText,
    rightText,
    singleFixture: {
      // i18n-exempt: universal FPL micro GW label
      gwTag: p.nextGwId ? `GW${p.nextGwId}` : "",
      label: p.nextOpponentLabel ?? "",
      difficulty: p.nextDifficulty,
    },
    next3Fixtures: next3,
    lastGwTag: lastGwStr,
    lastOppTeamCode: p.lastGwOpponentCode,
    lastOppLabel: p.lastGwOpponentLabel ?? "",
    lastPtsText: lastPtsStr,
  };
}

export function PlayerSpotlightModal({
  open,
  onOpenChange,
  locale,
  players,
  initialConfig,
  pairStep,
  onInsert,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  locale: Locale;
  players: PitchBuilderPlayerOption[];
  initialConfig: PlayerSpotlightCardConfig | null;
  pairStep?: 1 | 2 | null;
  onInsert: (payload: {
    url: string;
    width: number;
    height: number;
    alt: string;
    config: PlayerSpotlightCardConfig;
  }) => void;
}) {
  const dict = getDictionary(locale);
  const copy = dict.admin.playerSpotModal;

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const assetCacheRef = useRef<{
    code: number;
    teamCode: number;
    lastOppCode: number | null;
    cutout: HTMLImageElement | null;
    crest: HTMLImageElement | null;
    lastOppCrest: HTMLImageElement | null;
  } | null>(null);

  const [selectedPlayerId, setSelectedPlayerId] = useState<number>(
    () => initialConfig?.playerId ?? players[0]?.id ?? 0
  );
  const [lens, setLens] = useState<PlayerSpotlightLens>(
    () => initialConfig?.lens ?? "own_fixture"
  );
  const [badge, setBadge] = useState<PlayerSpotlightBadge>(
    () => initialConfig?.badge ?? "none"
  );
  const [search, setSearch] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);

  const playerById = useMemo(
    () => new Map(players.map((p) => [p.id, p])),
    [players]
  );

  const clubLogos = useMemo(() => {
    const map = new Map<number, string>();
    for (const p of players) {
      if (!map.has(p.teamCode)) {
        map.set(p.teamCode, p.teamShort);
      }
    }
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [players]);

  const activePlayer = useMemo(
    () => playerById.get(selectedPlayerId) ?? players[0] ?? null,
    [playerById, players, selectedPlayerId]
  );

  const [overrides, setOverrides] = useState<Required<PlayerSpotlightOverrides>>(
    () =>
      activePlayer
        ? buildAutoOverridesForPlayer(
            activePlayer,
            initialConfig?.lens ?? "own_fixture"
          )
        : {
            displayName: "",
            leftText: "",
            rightText: "",
            singleFixture: { gwTag: "", label: "", difficulty: 3 },
            next3Fixtures: [
              { gwTag: "", label: "", difficulty: 3 },
              { gwTag: "", label: "", difficulty: 3 },
              { gwTag: "", label: "", difficulty: 3 },
            ],
            lastGwTag: "",
            lastOppTeamCode: null,
            lastOppLabel: "",
            lastPtsText: "",
          }
  );

  const syncOverridesForPlayerAndLens = useCallback(
    (
      targetPlayer: PitchBuilderPlayerOption,
      targetLens: PlayerSpotlightLens,
      savedOverrides?: PlayerSpotlightOverrides
    ) => {
      const auto = buildAutoOverridesForPlayer(targetPlayer, targetLens);
      if (!savedOverrides) {
        setOverrides(auto);
        return;
      }
      setOverrides({
        displayName: savedOverrides.displayName ?? auto.displayName,
        leftText: savedOverrides.leftText ?? auto.leftText,
        rightText: savedOverrides.rightText ?? auto.rightText,
        singleFixture: savedOverrides.singleFixture ?? auto.singleFixture,
        next3Fixtures:
          savedOverrides.next3Fixtures && savedOverrides.next3Fixtures.length > 0
            ? savedOverrides.next3Fixtures
            : auto.next3Fixtures,
        lastGwTag: savedOverrides.lastGwTag ?? auto.lastGwTag,
        lastOppTeamCode:
          savedOverrides.lastOppTeamCode !== undefined
            ? savedOverrides.lastOppTeamCode
            : auto.lastOppTeamCode,
        lastOppLabel: savedOverrides.lastOppLabel ?? auto.lastOppLabel,
        lastPtsText: savedOverrides.lastPtsText ?? auto.lastPtsText,
      });
    },
    []
  );

  useEffect(() => {
    if (!open) return;
    setSearch("");
    if (initialConfig && playerById.has(initialConfig.playerId)) {
      const target = playerById.get(initialConfig.playerId)!;
      setSelectedPlayerId(target.id);
      setLens(initialConfig.lens);
      setBadge(initialConfig.badge);
      syncOverridesForPlayerAndLens(
        target,
        initialConfig.lens,
        initialConfig.overrides
      );
      return;
    }
    const defaultPick =
      pairStep === 2 && players[1] ? players[1] : (players[0] ?? null);
    if (defaultPick) {
      setSelectedPlayerId(defaultPick.id);
      setLens("own_fixture");
      setBadge("none");
      syncOverridesForPlayerAndLens(defaultPick, "own_fixture");
    }
  }, [
    open,
    initialConfig,
    pairStep,
    playerById,
    players,
    syncOverridesForPlayerAndLens,
  ]);

  const handleSelectPlayer = (p: PitchBuilderPlayerOption) => {
    setSelectedPlayerId(p.id);
    syncOverridesForPlayerAndLens(p, lens);
  };

  const handleSelectLens = (nextLens: PlayerSpotlightLens) => {
    setLens(nextLens);
    if (activePlayer) {
      const auto = buildAutoOverridesForPlayer(activePlayer, nextLens);
      setOverrides((prev) => ({
        ...auto,
        displayName: prev.displayName,
      }));
    }
  };

  const handleResetOverrides = () => {
    if (!activePlayer) return;
    syncOverridesForPlayerAndLens(activePlayer, lens);
  };

  // Live Real-Time Canvas Preview inside Modal
  useEffect(() => {
    if (!open || !activePlayer) return;
    let cancelled = false;

    const runPreview = async () => {
      if (document.fonts?.ready) {
        await document.fonts.ready;
      }
      let cutout: HTMLImageElement | null = null;
      let crest: HTMLImageElement | null = null;
      let lastOppCrest: HTMLImageElement | null = null;
      const oppCode = overrides.lastOppTeamCode;

      if (
        assetCacheRef.current &&
        assetCacheRef.current.code === activePlayer.code &&
        assetCacheRef.current.teamCode === activePlayer.teamCode &&
        assetCacheRef.current.lastOppCode === oppCode
      ) {
        cutout = assetCacheRef.current.cutout;
        crest = assetCacheRef.current.crest;
        lastOppCrest = assetCacheRef.current.lastOppCrest;
      } else {
        const [loadedCutout, loadedCrest, loadedLastOppCrest] =
          await Promise.all([
            loadPlayerHdCutout(activePlayer.code),
            loadClubCrestImg(activePlayer.teamCode),
            oppCode ? loadClubCrestImg(oppCode) : Promise.resolve(null),
          ]);
        if (cancelled) return;
        assetCacheRef.current = {
          code: activePlayer.code,
          teamCode: activePlayer.teamCode,
          lastOppCode: oppCode,
          cutout: loadedCutout,
          crest: loadedCrest,
          lastOppCrest: loadedLastOppCrest,
        };
        cutout = loadedCutout;
        crest = loadedCrest;
        lastOppCrest = loadedLastOppCrest;
      }

      const canvas = previewCanvasRef.current;
      if (!canvas || cancelled) return;
      const tokens = readSpotlightTokens();
      paintPlayerSpotlightScene({
        canvas,
        player: activePlayer,
        lens,
        badge,
        overrides,
        cutout,
        crest,
        lastOppCrest,
        tokens,
      });
    };

    void runPreview();
    return () => {
      cancelled = true;
    };
  }, [open, activePlayer, lens, badge, overrides]);

  const filteredPlayers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return players.slice(0, 35);
    return players
      .filter(
        (p) =>
          p.webName.toLowerCase().includes(q) ||
          (p.webNameAr ?? "").toLowerCase().includes(q) ||
          p.teamShort.toLowerCase().includes(q)
      )
      .slice(0, 35);
  }, [players, search]);

  const handleGenerateAndInsert = async () => {
    if (!activePlayer) return;
    setIsGenerating(true);

    try {
      const offscreen = document.createElement("canvas");
      const oppCode = overrides.lastOppTeamCode;
      const [cutout, crest, lastOppCrest] = await Promise.all([
        loadPlayerHdCutout(activePlayer.code),
        loadClubCrestImg(activePlayer.teamCode),
        oppCode ? loadClubCrestImg(oppCode) : Promise.resolve(null),
      ]);
      const tokens = readSpotlightTokens();
      paintPlayerSpotlightScene({
        canvas: offscreen,
        player: activePlayer,
        lens,
        badge,
        overrides,
        cutout,
        crest,
        lastOppCrest,
        tokens,
      });

      const blob = await new Promise<Blob | null>((resolve) =>
        offscreen.toBlob((b) => resolve(b), "image/webp", 0.94)
      );
      if (!blob) {
        toastError("spot-render-err", dict.admin.editor.uploadErrorGeneric);
        return;
      }

      const file = new File(
        [blob],
        `doctorfpl-player-${activePlayer.id}-${Date.now()}.webp`,
        { type: "image/webp" }
      );
      const formData = new FormData();
      formData.append("file", file);
      formData.append("folder", "players");
      formData.append("width", "1080");
      formData.append("height", "1080");
      const altText = `${overrides.displayName.trim() || activePlayer.webName} — DoctorFPL`;
      formData.append("altAr", altText);
      formData.append("altEn", altText);

      const res = await fetch("/api/admin/upload", {
        method: "POST",
        body: formData,
      });
      const json = (await res.json()) as {
        ok?: boolean;
        media?: { url: string };
      };
      if (!res.ok || !json.ok || !json.media?.url) {
        toastError("spot-upload-err", dict.admin.editor.uploadErrorGeneric);
        return;
      }

      const config: PlayerSpotlightCardConfig = {
        version: 1,
        playerId: activePlayer.id,
        lens,
        badge,
        overrides,
      };

      onInsert({
        url: json.media.url,
        width: 1080,
        height: 1080,
        alt: altText,
        config,
      });

      if (pairStep !== 1) {
        onOpenChange(false);
      }
    } catch {
      toastError("spot-upload-err", dict.admin.editor.uploadErrorGeneric);
    } finally {
      setIsGenerating(false);
    }
  };

  const badgeOptions: ReadonlyArray<{
    key: PlayerSpotlightBadge;
    label: string;
  }> = [
    { key: "none", label: copy.badgeNone },
    { key: "captain", label: copy.badgeCaptain },
    { key: "vice", label: copy.badgeVice },
    { key: "triple", label: copy.badgeTriple },
  ];

  const lensOptions: ReadonlyArray<{
    key: PlayerSpotlightLens;
    label: string;
  }> = [
    { key: "own_fixture", label: copy.lensOwnFixture },
    { key: "next3", label: copy.lensNext3 },
    { key: "xpts_fixture", label: copy.lensXptsFixture },
    { key: "last_gw", label: copy.lensLastGw },
    { key: "price_own", label: copy.lensPriceOwn },
    { key: "pts_form", label: copy.lensPtsForm },
  ];

  const pairBannerText =
    pairStep === 1
      ? copy.pairFirstHint
      : pairStep === 2
        ? copy.pairSecondHint
        : null;

  const submitLabel = initialConfig
    ? copy.updateButton
    : pairStep === 1
      ? copy.pairNextButton
      : copy.insertButton;
  const isArabicUi = locale === "ar";

  const isSingleFixtureLens = lens === "own_fixture" || lens === "xpts_fixture";
  const isNext3Lens = lens === "next3";
  const isLastGwLens = lens === "last_gw";
  const isDualTextLens = lens === "price_own" || lens === "pts_form";
  const isNeonLeftDual = lens === "pts_form";

  const fdrLevels: ReadonlyArray<{
    level: 1 | 2 | 3 | 4 | 5;
    cls: string;
  }> = [
    { level: 1, cls: "bg-fdr-1 text-white" },
    { level: 2, cls: "bg-fdr-2 text-navy" },
    { level: 3, cls: "bg-fdr-3 text-navy" },
    { level: 4, cls: "bg-fdr-4 text-white" },
    { level: 5, cls: "bg-fdr-5 text-white" },
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="grid-cols-1 max-h-[93dvh] gap-3 overflow-x-hidden overflow-y-auto p-3.5 sm:gap-4 sm:p-5 sm:max-w-3xl">
        <DialogHeader className="pe-7 text-start">
          <DialogTitle className="font-heading text-base font-extrabold text-navy sm:text-lg">
            {copy.title}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {copy.subtitle}
          </DialogDescription>
          {pairBannerText ? (
            <div className="mt-1 rounded-xl border border-pitch-strong/30 bg-pitch-soft px-3 py-1.5 text-xs font-extrabold text-pitch-strong">
              {pairBannerText}
            </div>
          ) : null}
        </DialogHeader>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Live 1:1 Spotlight Card Preview + Stat & Armband Controls */}
          <div className="space-y-3 lg:col-span-6">
            <div className="mx-auto aspect-square w-full max-w-72 overflow-hidden rounded-2xl border border-slate-200 bg-navy-deep shadow-md sm:max-w-80">
              <canvas
                ref={previewCanvasRef}
                className="h-full w-full object-cover"
              />
            </div>

            {/* Armband Selector */}
            <div>
              <p className="mb-1.5 text-chip-gw font-extrabold text-navy sm:text-xs">
                {copy.badgeLabel}
              </p>
              <div className="grid grid-cols-4 gap-1.5">
                {badgeOptions.map((opt) => {
                  const active = badge === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setBadge(opt.key)}
                      className={cn(
                        "cursor-pointer rounded-xl border px-2 py-1.5 text-center text-micro font-extrabold transition-all sm:text-chip-gw",
                        active
                          ? "border-navy bg-navy text-pitch shadow-xs"
                          : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-white"
                      )}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 6 Bottom Stat Strip Options */}
            <div>
              <p className="mb-1.5 text-chip-gw font-extrabold text-navy sm:text-xs">
                {copy.lensLabel}
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                {lensOptions.map((opt) => {
                  const active = lens === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => handleSelectLens(opt.key)}
                      className={cn(
                        "cursor-pointer rounded-xl border px-2.5 py-2 text-start text-chip-gw font-extrabold transition-all sm:text-xs",
                        active
                          ? "border-pitch-strong bg-pitch-soft text-pitch-strong shadow-2xs"
                          : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                      )}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Live Manual Card Data Editor */}
            <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-slate-50/85 p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-chip-gw font-extrabold text-navy sm:text-xs">
                  {copy.editDataHeading}
                </p>
                <button
                  type="button"
                  onClick={handleResetOverrides}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-micro font-bold text-slate-600 transition-colors hover:text-navy"
                >
                  <RotateCcw aria-hidden="true" className="size-3" />
                  <span>{copy.resetDataAction}</span>
                </button>
              </div>

              {/* Player Name on Card */}
              <div>
                <span className="mb-1 block text-micro font-bold text-slate-600">
                  {copy.editNameLabel}
                </span>
                <Input
                  value={overrides.displayName}
                  onChange={(e) =>
                    setOverrides((prev) => ({
                      ...prev,
                      displayName: e.target.value,
                    }))
                  }
                  dir="auto"
                  className="h-8.5 bg-white text-xs font-extrabold"
                />
              </div>

              {/* Single Fixture Lenses: Own% + Fixture OR xPts + Fixture */}
              {isSingleFixtureLens ? (
                <div className="space-y-2">
                  <div className="grid grid-cols-3 gap-1.5">
                    <div>
                      <span className="mb-1 block text-micro font-bold text-slate-600">
                        {copy.editLeftValueLabel}
                      </span>
                      <Input
                        value={overrides.leftText}
                        onChange={(e) =>
                          setOverrides((prev) => ({
                            ...prev,
                            leftText: e.target.value,
                          }))
                        }
                        dir="auto"
                        className="h-8.5 bg-white text-xs font-bold"
                      />
                    </div>
                    <div>
                      <span className="mb-1 block text-micro font-bold text-slate-600">
                        {copy.editGwTagLabel}
                      </span>
                      <Input
                        value={overrides.singleFixture.gwTag}
                        onChange={(e) =>
                          setOverrides((prev) => ({
                            ...prev,
                            singleFixture: {
                              ...prev.singleFixture,
                              gwTag: e.target.value,
                            },
                          }))
                        }
                        dir="ltr"
                        className="h-8.5 bg-white text-xs font-bold"
                      />
                    </div>
                    <div>
                      <span className="mb-1 block text-micro font-bold text-slate-600">
                        {copy.editMatchLabel}
                      </span>
                      <Input
                        value={overrides.singleFixture.label}
                        onChange={(e) =>
                          setOverrides((prev) => ({
                            ...prev,
                            singleFixture: {
                              ...prev.singleFixture,
                              label: e.target.value,
                            },
                          }))
                        }
                        dir="ltr"
                        className="h-8.5 bg-white text-xs font-bold"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-micro font-bold text-slate-600">
                      {copy.editFdrColorLabel}
                    </span>
                    <div className="flex items-center gap-1">
                      {fdrLevels.map((f) => {
                        const isChosen =
                          overrides.singleFixture.difficulty === f.level;
                        return (
                          <button
                            key={f.level}
                            type="button"
                            onClick={() =>
                              setOverrides((prev) => ({
                                ...prev,
                                singleFixture: {
                                  ...prev.singleFixture,
                                  difficulty: f.level,
                                },
                              }))
                            }
                            className={cn(
                              "flex size-6.5 cursor-pointer items-center justify-center rounded-lg text-micro font-black transition-transform",
                              f.cls,
                              isChosen && "scale-110 ring-2 ring-navy"
                            )}
                          >
                            {f.level}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              ) : null}

              {/* Next 3 Fixtures Editor */}
              {isNext3Lens ? (
                <div className="space-y-1.5">
                  {overrides.next3Fixtures.map((fx, idx) => (
                    <div
                      key={idx}
                      className="flex items-center gap-1.5 rounded-xl border border-slate-200/80 bg-white p-1.5"
                    >
                      <Input
                        value={fx.gwTag}
                        aria-label={copy.editGwTagLabel}
                        onChange={(e) => {
                          const val = e.target.value;
                          setOverrides((prev) => ({
                            ...prev,
                            next3Fixtures: prev.next3Fixtures.map((it, i) =>
                              i === idx ? { ...it, gwTag: val } : it
                            ),
                          }));
                        }}
                        dir="ltr"
                        className="h-7.5 w-16 px-2 text-micro font-extrabold"
                      />
                      <Input
                        value={fx.label}
                        aria-label={copy.editMatchLabel}
                        onChange={(e) => {
                          const val = e.target.value;
                          setOverrides((prev) => ({
                            ...prev,
                            next3Fixtures: prev.next3Fixtures.map((it, i) =>
                              i === idx ? { ...it, label: val } : it
                            ),
                          }));
                        }}
                        dir="ltr"
                        className="h-7.5 min-w-0 flex-1 px-2 text-micro font-extrabold"
                      />
                      <div className="flex shrink-0 items-center gap-0.5">
                        {fdrLevels.map((f) => {
                          const isChosen = fx.difficulty === f.level;
                          return (
                            <button
                              key={f.level}
                              type="button"
                              onClick={() =>
                                setOverrides((prev) => ({
                                  ...prev,
                                  next3Fixtures: prev.next3Fixtures.map(
                                    (it, i) =>
                                      i === idx
                                        ? { ...it, difficulty: f.level }
                                        : it
                                  ),
                                }))
                              }
                              className={cn(
                                "flex size-5.5 cursor-pointer items-center justify-center rounded-md text-micro font-black",
                                f.cls,
                                isChosen && "ring-2 ring-navy"
                              )}
                            >
                              {f.level}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}

              {/* Last Gameweek Editor (GW + Opponent Club Crest + Opponent Text + Neon Points) */}
              {isLastGwLens ? (
                <div className="grid grid-cols-2 gap-1.5">
                  <div>
                    <span className="mb-1 block text-micro font-bold text-slate-600">
                      {copy.editGwTagLabel}
                    </span>
                    <Input
                      value={overrides.lastGwTag}
                      onChange={(e) =>
                        setOverrides((prev) => ({
                          ...prev,
                          lastGwTag: e.target.value,
                        }))
                      }
                      dir="ltr"
                      className="h-8.5 bg-white text-xs font-bold"
                    />
                  </div>
                  <div>
                    <span className="mb-1 block text-micro font-bold text-pitch-strong">
                      {copy.editNeonValueLabel}
                    </span>
                    <Input
                      value={overrides.lastPtsText}
                      onChange={(e) =>
                        setOverrides((prev) => ({
                          ...prev,
                          lastPtsText: e.target.value,
                        }))
                      }
                      dir="auto"
                      className="h-8.5 bg-white text-xs font-extrabold"
                    />
                  </div>
                  <div>
                    <span className="mb-1 block text-micro font-bold text-slate-600">
                      {copy.editOppClubLabel}
                    </span>
                    <select
                      aria-label={copy.editOppClubLabel}
                      value={overrides.lastOppTeamCode ?? ""}
                      onChange={(e) =>
                        setOverrides((prev) => ({
                          ...prev,
                          lastOppTeamCode: e.target.value
                            ? Number.parseInt(e.target.value, 10)
                            : null,
                        }))
                      }
                      dir="ltr"
                      className="h-8.5 w-full rounded-xl border border-slate-300 bg-white px-2 text-xs font-bold text-navy"
                    >
                      <option value="">{copy.editNoLogoOption}</option>
                      {clubLogos.map(([code, shortName]) => (
                        <option key={code} value={code}>
                          {shortName}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <span className="mb-1 block text-micro font-bold text-slate-600">
                      {copy.editMatchLabel}
                    </span>
                    <Input
                      value={overrides.lastOppLabel}
                      onChange={(e) =>
                        setOverrides((prev) => ({
                          ...prev,
                          lastOppLabel: e.target.value,
                        }))
                      }
                      dir="ltr"
                      className="h-8.5 bg-white text-xs font-bold"
                    />
                  </div>
                </div>
              ) : null}

              {/* Dual Text Lenses: Price + Own% OR Pts + Form */}
              {isDualTextLens ? (
                <div className="grid grid-cols-2 gap-1.5">
                  <div>
                    <span
                      className={cn(
                        "mb-1 block text-micro font-bold",
                        isNeonLeftDual ? "text-pitch-strong" : "text-slate-600"
                      )}
                    >
                      {isNeonLeftDual
                        ? copy.editNeonValueLabel
                        : copy.editLeftValueLabel}
                    </span>
                    <Input
                      value={overrides.leftText}
                      onChange={(e) =>
                        setOverrides((prev) => ({
                          ...prev,
                          leftText: e.target.value,
                        }))
                      }
                      dir="auto"
                      className="h-8.5 bg-white text-xs font-extrabold"
                    />
                  </div>
                  <div>
                    <span
                      className={cn(
                        "mb-1 block text-micro font-bold",
                        !isNeonLeftDual ? "text-pitch-strong" : "text-slate-600"
                      )}
                    >
                      {!isNeonLeftDual
                        ? copy.editNeonValueLabel
                        : copy.editRightValueLabel}
                    </span>
                    <Input
                      value={overrides.rightText}
                      onChange={(e) =>
                        setOverrides((prev) => ({
                          ...prev,
                          rightText: e.target.value,
                        }))
                      }
                      dir="auto"
                      className="h-8.5 bg-white text-xs font-extrabold"
                    />
                  </div>
                </div>
              ) : null}
            </div>
          </div>

          {/* Searchable Player Selector */}
          <div className="flex flex-col rounded-2xl border border-slate-200 bg-slate-50/70 p-3 lg:col-span-6">
            <div className="relative">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={copy.searchPlaceholder}
                className="bg-white ps-9"
              />
            </div>

            <div className="mt-2.5 max-h-64 flex-1 space-y-1.5 overflow-y-auto pe-1 lg:max-h-96">
              {filteredPlayers.map((p) => {
                const isSelected = activePlayer?.id === p.id;
                const displayName =
                  isArabicUi && p.webNameAr ? p.webNameAr : p.webName;
                const priceMeta = format(dict.news.playerPriceMeta, {
                  team: p.teamShort,
                  pos: p.positionShort,
                  price: (p.nowCost / 10).toFixed(1),
                });
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleSelectPlayer(p)}
                    className={cn(
                      "flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-start transition-all",
                      isSelected
                        ? "border-navy bg-navy text-white shadow-xs"
                        : "border-slate-200/90 bg-white text-navy hover:border-action hover:bg-sky-soft/35"
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <PlayerImage
                        code={p.code}
                        alt=""
                        size={110}
                        className="size-9 shrink-0 rounded-lg bg-slate-100 object-cover object-top"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <TeamBadge
                            code={p.teamCode}
                            shortName={p.teamShort}
                            className="size-4 shrink-0"
                          />
                          <span className="truncate text-xs font-extrabold">
                            {displayName}
                          </span>
                        </div>
                        <p
                          dir="ltr"
                          className={cn(
                            "mt-0.5 text-micro font-semibold",
                            isSelected ? "text-white/75" : "text-slate-500"
                          )}
                        >
                          {priceMeta}
                        </p>
                      </div>
                    </div>

                    <span
                      dir="ltr"
                      className={cn(
                        "shrink-0 rounded-md px-1.5 py-0.5 text-chip-gw font-extrabold tabular-nums",
                        isSelected
                          ? "bg-pitch text-navy-deep"
                          : "bg-slate-100 text-navy"
                      )}
                    >
                      {p.totalPoints}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
            disabled={isGenerating}
            className="rounded-xl"
          >
            {dict.common.cancel}
          </Button>
          <Button
            type="button"
            variant="pitch"
            size="sm"
            disabled={!activePlayer || isGenerating}
            onClick={() => void handleGenerateAndInsert()}
            className="gap-2 rounded-xl px-4 font-extrabold"
          >
            {isGenerating ? (
              <>
                <Spinner className="size-4" />
                <span>{copy.generatingImage}</span>
              </>
            ) : (
              <>
                <UploadCloud aria-hidden="true" className="size-4" />
                <span>{submitLabel}</span>
              </>
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
