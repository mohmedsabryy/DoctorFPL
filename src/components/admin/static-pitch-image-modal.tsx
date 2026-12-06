"use client";

import { useEffect, useMemo, useState } from "react";
import { Plus, RotateCcw, Search, Sparkles, UploadCloud, X } from "lucide-react";
import { LION_CROWN_D, LION_HEX_BODY_D } from "@/components/brand-icons";
import type { FixtureDifficulty } from "@/components/fdr/palette";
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
  PitchSnapshotDisplayLens,
  StaticPitchSnapshotConfig,
} from "@/lib/content-types";
import { VALID_FPL_FORMATIONS } from "@/lib/fpl-rules";
import { getPlayerImage } from "@/lib/player-image";
import { getTeamBadge } from "@/lib/team-badge";
import { toastError } from "@/lib/toast";
import { cn } from "@/lib/utils";
import type { PitchBuilderPlayerOption } from "@/server/services/content";

type FormationString = (typeof VALID_FPL_FORMATIONS)[number];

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

async function loadPlayerCutout(code: number): Promise<HTMLImageElement | null> {
  const hdUrl = getPlayerImage(code, 500);
  if (hdUrl) {
    const proxiedHd = `/_next/image?url=${encodeURIComponent(hdUrl)}&w=384&q=95`;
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

async function loadClubCrest(code: number): Promise<HTMLImageElement | null> {
  const url = getTeamBadge(code);
  if (!url) return null;
  const proxied = `/_next/image?url=${encodeURIComponent(url)}&w=96&q=95`;
  const viaProxy = await loadSingleImage(proxied, false);
  if (viaProxy) return viaProxy;
  return loadSingleImage(url, true);
}

type PitchSlotSpec = {
  index: number;
  positionShort: "GKP" | "DEF" | "MID" | "FWD";
  isStarting: boolean;
  benchOrder: number | null;
};

function buildSlotSpecs(
  formation: FormationString,
  mode: "xi" | "squad"
): PitchSlotSpec[] {
  const [defCount, midCount, fwdCount] = formation
    .split("-")
    .map((n: string) => Number.parseInt(n, 10)) as [number, number, number];

  const slots: PitchSlotSpec[] = [
    { index: 0, positionShort: "GKP", isStarting: true, benchOrder: null },
  ];
  let cursor = 1;
  for (let i = 0; i < defCount; i += 1) {
    slots.push({
      index: cursor++,
      positionShort: "DEF",
      isStarting: true,
      benchOrder: null,
    });
  }
  for (let i = 0; i < midCount; i += 1) {
    slots.push({
      index: cursor++,
      positionShort: "MID",
      isStarting: true,
      benchOrder: null,
    });
  }
  for (let i = 0; i < fwdCount; i += 1) {
    slots.push({
      index: cursor++,
      positionShort: "FWD",
      isStarting: true,
      benchOrder: null,
    });
  }

  if (mode === "squad") {
    slots.push({
      index: cursor++,
      positionShort: "GKP",
      isStarting: false,
      benchOrder: 0,
    });
    const remDef = 5 - defCount;
    const remMid = 5 - midCount;
    const remFwd = 3 - fwdCount;
    let bOrder = 1;
    for (let i = 0; i < remDef; i += 1) {
      slots.push({
        index: cursor++,
        positionShort: "DEF",
        isStarting: false,
        benchOrder: bOrder++,
      });
    }
    for (let i = 0; i < remMid; i += 1) {
      slots.push({
        index: cursor++,
        positionShort: "MID",
        isStarting: false,
        benchOrder: bOrder++,
      });
    }
    for (let i = 0; i < remFwd; i += 1) {
      slots.push({
        index: cursor++,
        positionShort: "FWD",
        isStarting: false,
        benchOrder: bOrder++,
      });
    }
  }

  return slots;
}

type CanvasPalette = {
  navyDeep: string;
  navy: string;
  navyLight: string;
  pitch: string;
  skyBright: string;
  gold: string;
  white: string;
  canvas: string;
  slate200: string;
  slate300: string;
  slate700: string;
  turfA: string;
  turfB: string;
  dugout: string;
  fdrBg: Record<FixtureDifficulty, string>;
  fdrInk: Record<FixtureDifficulty, string>;
  wordmarkFamily: string;
  sansFamily: string;
  latinSansFamily: string;
};

function readCanvasPalette(isRtl: boolean): CanvasPalette {
  const root = getComputedStyle(document.documentElement);
  const body = getComputedStyle(document.body);
  const token = (name: string) => root.getPropertyValue(name).trim();

  const arabicSans = body.getPropertyValue("--font-arabic-sans").trim();
  const latinHeading = body.getPropertyValue("--font-barlow-condensed").trim();
  const latinSans = body.getPropertyValue("--font-inter").trim();

  const white = token("--color-white");
  const navy = token("--color-navy");

  return {
    navyDeep: token("--color-navy-deep"),
    navy,
    navyLight: token("--color-navy-light"),
    pitch: token("--color-pitch"),
    skyBright: token("--color-sky-bright"),
    gold: token("--color-gold"),
    white,
    canvas: token("--color-canvas"),
    slate200: token("--color-slate-200"),
    slate300: token("--color-slate-300"),
    slate700: token("--color-slate-700"),
    turfA: token("--color-turf-stripe-a"),
    turfB: token("--color-turf-stripe-b"),
    dugout: token("--color-dugout"),
    fdrBg: {
      1: token("--color-fdr-1"),
      2: token("--color-fdr-2"),
      3: token("--color-fdr-3"),
      4: token("--color-fdr-4"),
      5: token("--color-fdr-5"),
    },
    fdrInk: {
      1: white,
      2: navy,
      3: navy,
      4: white,
      5: white,
    },
    wordmarkFamily: `${latinHeading || "sans-serif"}, sans-serif`,
    sansFamily: isRtl
      ? `${arabicSans || "sans-serif"}, sans-serif`
      : `${latinSans || "sans-serif"}, sans-serif`,
    latinSansFamily: `${latinSans || "sans-serif"}, sans-serif`,
  };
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

  const crown = new Path2D(LION_CROWN_D);
  ctx.fillStyle = crownColor;
  ctx.fill(crown, "evenodd");

  const body = new Path2D(LION_HEX_BODY_D);
  ctx.fillStyle = bodyColor;
  ctx.fill(body);

  ctx.restore();
  return viewW * scale;
}

function drawStudioWhiteBrandBackdrop(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  pal: CanvasPalette
): void {
  const bgGrad = ctx.createLinearGradient(x, y, x, y + h);
  bgGrad.addColorStop(0, pal.white);
  bgGrad.addColorStop(0.65, pal.white);
  bgGrad.addColorStop(1, pal.canvas);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(x, y, w, h);

  ctx.save();
  drawRoundRect(ctx, x, y, w, h, 0);
  ctx.clip();

  ctx.strokeStyle = pal.navy;
  ctx.globalAlpha = 0.035;
  ctx.lineWidth = 1;
  const gridStep = 44;
  for (let gx = x; gx <= x + w; gx += gridStep) {
    ctx.beginPath();
    ctx.moveTo(gx, y);
    ctx.lineTo(gx, y + h);
    ctx.stroke();
  }
  for (let gy = y; gy <= y + h; gy += gridStep) {
    ctx.beginPath();
    ctx.moveTo(x, gy);
    ctx.lineTo(x + w, gy);
    ctx.stroke();
  }

  const ribbonGrad = ctx.createLinearGradient(x, y, x + w * 0.4, y + h);
  ribbonGrad.addColorStop(0, pal.navy);
  ribbonGrad.addColorStop(0.5, pal.skyBright);
  ribbonGrad.addColorStop(1, pal.pitch);
  ctx.fillStyle = ribbonGrad;
  ctx.globalAlpha = 0.052;

  const ribbonOffsets = [-80, 150, 380, 610, 840];
  for (const offset of ribbonOffsets) {
    const rx = x + offset;
    ctx.beginPath();
    ctx.moveTo(rx, y);
    ctx.lineTo(rx + 96, y);
    ctx.lineTo(rx + 216, y + h * 0.48);
    ctx.lineTo(rx + 162, y + h * 0.48);
    ctx.lineTo(rx + 296, y + h);
    ctx.lineTo(rx + 200, y + h);
    ctx.lineTo(rx + 66, y + h * 0.48);
    ctx.lineTo(rx + 120, y + h * 0.48);
    ctx.closePath();
    ctx.fill();
  }

  ctx.restore();
}

function drawPitchTopGoalAndAdBoards({
  ctx,
  leftX,
  rightX,
  bottomY,
  adBannerText,
  pal,
}: {
  ctx: CanvasRenderingContext2D;
  leftX: number;
  rightX: number;
  bottomY: number;
  adBannerText: string;
  pal: CanvasPalette;
}): void {
  const centerX = (leftX + rightX) / 2;
  const goalW = 148;
  const goalH = 44;
  const goalLeft = centerX - goalW / 2;
  const goalRight = centerX + goalW / 2;
  const goalTop = bottomY - goalH;

  const adGap = 8;
  const adH = 38;
  const adTop = bottomY - adH;

  const drawSingleAdWing = (
    wingX: number,
    wingW: number,
    side: "start" | "end"
  ) => {
    if (wingW <= 40) return;
    const radii: [number, number, number, number] =
      side === "start" ? [10, 4, 0, 0] : [4, 10, 0, 0];

    ctx.save();
    drawRoundRect(ctx, wingX, adTop, wingW, adH, radii);
    ctx.clip();

    const ledGrad = ctx.createLinearGradient(wingX, adTop, wingX + wingW, adTop);
    ledGrad.addColorStop(0, pal.pitch);
    ledGrad.addColorStop(1, pal.skyBright);
    ctx.fillStyle = ledGrad;
    ctx.fillRect(wingX, adTop, wingW, adH);

    ctx.globalAlpha = 0.28;
    ctx.fillStyle = pal.white;
    ctx.fillRect(wingX, adTop, wingW, 4);
    ctx.globalAlpha = 1;

    const markH = 22;
    const fontSize = 19;
    ctx.font = canvasFont(800, fontSize, pal.wordmarkFamily);
    const textW = ctx.measureText(adBannerText).width;
    const estMarkW = markH * (224 / 248);
    const gap = 8;
    const totalContentW = estMarkW + gap + textW;
    const contentStartX = wingX + (wingW - totalContentW) / 2;
    const midY = adTop + adH / 2;

    const drawnMarkW = drawLionMark(
      ctx,
      contentStartX,
      midY - markH / 2,
      markH,
      pal.navyDeep,
      pal.navy
    );

    ctx.direction = "ltr";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.font = canvasFont(800, fontSize, pal.wordmarkFamily);
    ctx.fillStyle = pal.navyDeep;
    ctx.fillText(adBannerText, contentStartX + drawnMarkW + gap, midY + 1);
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = pal.navy;
    ctx.globalAlpha = 0.28;
    ctx.lineWidth = 1.4;
    drawRoundRect(ctx, wingX, adTop, wingW, adH, radii);
    ctx.stroke();
    ctx.restore();
  };

  drawSingleAdWing(leftX, goalLeft - adGap - leftX, "start");
  drawSingleAdWing(goalRight + adGap, rightX - (goalRight + adGap), "end");

  // Center 3D Stadium Goal with Honeycomb Mesh Net
  const innerInset = 14;
  const backTopY = goalTop + 6;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(goalLeft + innerInset, backTopY);
  ctx.lineTo(goalRight - innerInset, backTopY);
  ctx.lineTo(goalRight - 2, bottomY);
  ctx.lineTo(goalLeft + 2, bottomY);
  ctx.closePath();

  ctx.fillStyle = pal.navyDeep;
  ctx.globalAlpha = 0.9;
  ctx.fill();
  ctx.clip();

  ctx.strokeStyle = pal.white;
  ctx.globalAlpha = 0.36;
  ctx.lineWidth = 1;
  const meshStep = 9;
  for (let d = -goalH * 2; d <= goalW + goalH * 2; d += meshStep) {
    ctx.beginPath();
    ctx.moveTo(goalLeft + d, goalTop);
    ctx.lineTo(goalLeft + d + goalH, bottomY);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(goalLeft + d, bottomY);
    ctx.lineTo(goalLeft + d + goalH, goalTop);
    ctx.stroke();
  }
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = pal.navyDeep;
  ctx.globalAlpha = 0.22;
  ctx.lineWidth = 5;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(goalLeft + 2, bottomY);
  ctx.lineTo(goalLeft + 2, goalTop + 12);
  ctx.lineTo(goalLeft + innerInset, backTopY);
  ctx.lineTo(goalRight - innerInset, backTopY);
  ctx.lineTo(goalRight - 2, goalTop + 12);
  ctx.lineTo(goalRight - 2, bottomY);
  ctx.stroke();

  ctx.globalAlpha = 1;
  ctx.strokeStyle = pal.white;
  ctx.lineWidth = 3.2;
  ctx.stroke();
  ctx.restore();
}

async function renderStaticPitchSnapshotBlob({
  locale,
  mode,
  lens,
  starters,
  bench,
  captainId,
  viceId,
  benchTitle,
  ledBrand,
}: {
  locale: Locale;
  mode: "xi" | "squad";
  lens: PitchSnapshotDisplayLens;
  starters: PitchBuilderPlayerOption[];
  bench: PitchBuilderPlayerOption[];
  captainId: number | null;
  viceId: number | null;
  benchTitle: string;
  ledBrand: string;
}): Promise<{ blob: Blob; width: number; height: number } | null> {
  if (document.fonts?.ready) {
    await document.fonts.ready;
  }

  const isRtl = locale === "ar";
  const pal = readCanvasPalette(isRtl);

  const logicalW = 1080;
  const logicalH = mode === "squad" ? 1104 : 896;
  const dpr = 2;

  const canvas = document.createElement("canvas");
  canvas.width = logicalW * dpr;
  canvas.height = logicalH * dpr;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.scale(dpr, dpr);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  // Preload player portraits & club crests in parallel
  const allPlayers = [...starters, ...bench];
  const uniquePlayerCodes = [...new Set(allPlayers.map((p) => p.code))];
  const uniqueTeamCodes = [...new Set(allPlayers.map((p) => p.teamCode))];

  const [cutoutEntries, crestEntries] = await Promise.all([
    Promise.all(
      uniquePlayerCodes.map(
        async (code) => [code, await loadPlayerCutout(code)] as const
      )
    ),
    Promise.all(
      uniqueTeamCodes.map(
        async (code) => [code, await loadClubCrest(code)] as const
      )
    ),
  ]);

  const cutouts = new Map(cutoutEntries);
  const crests = new Map(crestEntries);

  // 1. Frameless Studio White Backdrop with Subtle Stepped-Zigzag Ribbons
  drawStudioWhiteBrandBackdrop(ctx, 0, 0, logicalW, logicalH, pal);

  // 2. 3D Stadium Goal + Flanking DOCTOR FPL LED Ad Boards (Sole Branding)
  const turfTopInset = 108;
  const turfSideInset = 24;
  const turfTopY = 62;
  const turfH = 808;
  const turfBotY = turfTopY + turfH;

  drawPitchTopGoalAndAdBoards({
    ctx,
    leftX: turfTopInset,
    rightX: logicalW - turfTopInset,
    bottomY: turfTopY,
    adBannerText: ledBrand,
    pal,
  });

  const defineTurfPolygon = (yOffset = 0) => {
    ctx.beginPath();
    ctx.moveTo(turfTopInset, turfTopY + yOffset);
    ctx.lineTo(logicalW - turfTopInset, turfTopY + yOffset);
    ctx.lineTo(logicalW - turfSideInset, turfTopY + turfH * 0.52 + yOffset);
    ctx.lineTo(logicalW - turfSideInset, turfBotY + yOffset);
    ctx.lineTo(turfSideInset, turfBotY + yOffset);
    ctx.lineTo(turfSideInset, turfTopY + turfH * 0.52 + yOffset);
    ctx.closePath();
  };

  ctx.save();
  ctx.globalAlpha = 0.14;
  ctx.fillStyle = pal.navyDeep;
  defineTurfPolygon(8);
  ctx.fill();
  ctx.restore();

  ctx.save();
  defineTurfPolygon(0);
  ctx.clip();

  ctx.fillStyle = pal.turfB;
  ctx.fillRect(0, turfTopY, logicalW, turfH);
  for (let i = 0; i < 8; i += 2) {
    ctx.fillStyle = pal.turfA;
    ctx.fillRect(0, turfTopY + (turfH / 8) * i, logicalW, turfH / 8);
  }
  ctx.restore();

  // Crisp White Pitch Markings
  ctx.save();
  ctx.strokeStyle = pal.white;
  ctx.globalAlpha = 0.78;
  ctx.lineWidth = 2.4;
  defineTurfPolygon(0);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(298, turfTopY);
  ctx.lineTo(260, turfTopY + 148);
  ctx.lineTo(logicalW - 260, turfTopY + 148);
  ctx.lineTo(logicalW - 298, turfTopY);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(402, turfTopY);
  ctx.lineTo(388, turfTopY + 62);
  ctx.lineTo(logicalW - 388, turfTopY + 62);
  ctx.lineTo(logicalW - 402, turfTopY);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(logicalW / 2, turfTopY + 104, 4, 0, Math.PI * 2);
  ctx.fillStyle = pal.white;
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(logicalW / 2 - 84, turfTopY + 148);
  ctx.quadraticCurveTo(
    logicalW / 2,
    turfTopY + 192,
    logicalW / 2 + 84,
    turfTopY + 148
  );
  ctx.stroke();

  const midY = turfTopY + turfH * 0.65;
  ctx.beginPath();
  ctx.moveTo(turfSideInset + 2, midY);
  ctx.lineTo(logicalW - turfSideInset - 2, midY);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(logicalW / 2, midY, 118, 56, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(logicalW / 2, midY, 4.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 3. Frosted-Glass Player Card Renderer with Heroic 1.48x Portrait Zoom
  const drawPlayerCard = ({
    player,
    centerX,
    topY,
    cardW,
    photoH,
    onBench = false,
  }: {
    player: PitchBuilderPlayerOption;
    centerX: number;
    topY: number;
    cardW: number;
    photoH: number;
    onBench?: boolean;
  }) => {
    const isCap = !onBench && captainId === player.id;
    const isVice = !onBench && !isCap && viceId === player.id;
    const nameH = onBench ? 26 : 28;
    const subH = lens === "names" ? 0 : onBench ? 23 : 25;
    const totalH = photoH + nameH + subH;
    const x = Math.round(centerX - cardW / 2);
    const cornerRadius = 14;

    // Outer-only shadow clipped via evenodd so frosted glass stays translucent
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, logicalW, logicalH);
    ctx.roundRect(x, topY, cardW, totalH, cornerRadius);
    ctx.clip("evenodd");
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = pal.navyDeep;
    drawRoundRect(ctx, x, topY + 4, cardW, totalH, cornerRadius);
    ctx.fill();
    ctx.restore();

    ctx.save();
    drawRoundRect(ctx, x, topY, cardW, totalH, cornerRadius);
    ctx.clip();

    // Translucent Frosted-Glass upper portrait stage
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, topY, cardW, photoH);
    ctx.clip();

    ctx.save();
    ctx.globalAlpha = onBench ? 0.1 : 0.22;
    ctx.fillStyle = onBench ? pal.white : pal.dugout;
    ctx.fillRect(x, topY, cardW, photoH);
    ctx.restore();

    const glassSheen = ctx.createLinearGradient(x, topY, x, topY + photoH);
    glassSheen.addColorStop(0, pal.white);
    glassSheen.addColorStop(0.65, "transparent");
    ctx.save();
    ctx.globalAlpha = onBench ? 0.16 : 0.2;
    ctx.fillStyle = glassSheen;
    ctx.fillRect(x, topY, cardW, photoH);
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = 0.08;
    ctx.fillStyle = pal.white;
    ctx.beginPath();
    ctx.moveTo(x, topY);
    ctx.lineTo(x + cardW * 0.62, topY);
    ctx.lineTo(x + cardW * 0.26, topY + photoH);
    ctx.lineTo(x, topY + photoH);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = 0.45;
    ctx.fillStyle = pal.white;
    ctx.fillRect(x + 2, topY + 0.5, cardW - 4, 1.2);
    ctx.restore();

    // Heroic Chest & Face Zoom on Official Studio Cutout
    const cutout = cutouts.get(player.code);
    if (cutout) {
      const nw = cutout.naturalWidth || 110;
      const nh = cutout.naturalHeight || 140;
      const zoomScale = (photoH * 1.48) / nh;
      const dw = nw * zoomScale;
      const dh = nh * zoomScale;
      ctx.save();
      ctx.shadowColor = pal.navyDeep;
      ctx.shadowBlur = 8;
      ctx.shadowOffsetY = 2;
      ctx.drawImage(cutout, centerX - dw / 2, topY + 3, dw, dh);
      ctx.restore();
    }
    ctx.restore();

    // Club Crest in bottom-end of portrait
    const crest = crests.get(player.teamCode);
    if (crest) {
      const cSize = onBench ? 24 : 26;
      const crestX = x + cardW - cSize - 6;
      const crestY = topY + photoH - cSize - 6;
      ctx.fillStyle = pal.white;
      drawRoundRect(ctx, crestX - 2.5, crestY - 2.5, cSize + 5, cSize + 5, 16);
      ctx.fill();
      ctx.drawImage(crest, crestX, crestY, cSize, cSize);
    }

    // Captain / Vice Armband Pill
    if (isCap || isVice) {
      const badgeText = isCap
        ? // i18n-exempt: universal Captain badge
          "C"
        : // i18n-exempt: universal Vice badge
          "V";
      const bw = 26;
      const bh = 24;
      ctx.fillStyle = isCap ? pal.gold : pal.navy;
      drawRoundRect(ctx, x + 7, topY + 7, bw, bh, 12);
      ctx.fill();

      ctx.font = canvasFont(800, 14, pal.latinSansFamily);
      ctx.fillStyle = isCap ? pal.navyDeep : pal.white;
      ctx.direction = "ltr";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(badgeText, x + 7 + bw / 2, topY + 7 + bh / 2 + 1);
    }

    // Row 1: Crisp White Nameplate
    const nameY = topY + photoH;
    ctx.fillStyle = pal.white;
    ctx.fillRect(x, nameY, cardW, nameH);

    ctx.save();
    ctx.globalAlpha = 0.18;
    ctx.fillStyle = pal.navy;
    ctx.fillRect(x, nameY, cardW, 1);
    ctx.restore();

    ctx.font = canvasFont(800, onBench ? 15.5 : 17, pal.latinSansFamily);
    ctx.fillStyle = pal.navy;
    ctx.direction = "ltr";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(
      fitText(ctx, player.webName, cardW - 12),
      centerX,
      nameY + nameH / 2 + 1
    );

    // Row 2: Optional Metric Sub-Bar (`fixtures` / `prices` / `points`)
    if (subH > 0) {
      const subY = nameY + nameH;
      let subBg = pal.navy;
      let subInk = pal.pitch;
      let subText = "";

      if (lens === "fixtures") {
        subBg = pal.fdrBg[player.nextDifficulty];
        subInk = pal.fdrInk[player.nextDifficulty];
        subText = player.nextOpponentLabel || player.teamShort;
      } else if (lens === "prices") {
        subBg = pal.navy;
        subInk = pal.pitch;
        subText = `£${(player.nowCost / 10).toFixed(1)}m`;
      } else if (lens === "points") {
        subBg = pal.navy;
        subInk = pal.pitch;
        subText = `${player.totalPoints} pts`;
      }

      ctx.fillStyle = subBg;
      ctx.fillRect(x, subY, cardW, subH);

      ctx.font = canvasFont(800, onBench ? 13 : 14, pal.latinSansFamily);
      ctx.fillStyle = subInk;
      ctx.direction = "ltr";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(
        fitText(ctx, subText, cardW - 10),
        centerX,
        subY + subH / 2 + 1
      );
    }

    ctx.restore();

    // Crisp outer card stroke
    ctx.save();
    ctx.strokeStyle = isCap ? pal.gold : pal.white;
    ctx.globalAlpha = isCap ? 0.95 : 0.46;
    ctx.lineWidth = isCap ? 2.4 : 1.4;
    drawRoundRect(ctx, x, topY, cardW, totalH, cornerRadius);
    ctx.stroke();
    ctx.restore();
  };

  // 4. Starting XI Rows (`GKP · DEF · MID · FWD`)
  const rows = [
    starters.filter((p) => p.positionShort === "GKP"),
    starters.filter((p) => p.positionShort === "DEF"),
    starters.filter((p) => p.positionShort === "MID"),
    starters.filter((p) => p.positionShort === "FWD"),
  ];

  const pPhotoH = 112;
  const rowTopOffsets = [
    turfTopY + 12,
    turfTopY + 214,
    turfTopY + 416,
    turfTopY + 618,
  ];

  rows.forEach((list, rIdx) => {
    if (list.length === 0) return;
    const isFiveWide = list.length >= 5;
    const rowCardW = isFiveWide ? (rIdx === 1 ? 160 : 166) : 178;
    const gap = isFiveWide ? (rIdx === 1 ? 14 : 16) : 26;
    const totalRowW = list.length * rowCardW + (list.length - 1) * gap;
    const startCenterX = (logicalW - totalRowW) / 2 + rowCardW / 2;

    list.forEach((player, cIdx) => {
      drawPlayerCard({
        player,
        centerX: startCenterX + cIdx * (rowCardW + gap),
        topY: rowTopOffsets[rIdx]!,
        cardW: rowCardW,
        photoH: pPhotoH,
      });
    });
  });

  // 5. Optional Elevated Royal Navy Bench Tray (`mode === "squad"`)
  if (mode === "squad" && bench.length > 0) {
    const benchTrayX = 48;
    const benchTrayW = logicalW - 96;
    const benchTrayY = turfBotY + 14;
    const benchTrayH = 198;

    ctx.save();
    ctx.globalAlpha = 0.2;
    ctx.fillStyle = pal.navyDeep;
    drawRoundRect(ctx, benchTrayX, benchTrayY + 6, benchTrayW, benchTrayH, 24);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = 0.95;
    ctx.fillStyle = pal.navyDeep;
    drawRoundRect(ctx, benchTrayX, benchTrayY, benchTrayW, benchTrayH, 24);
    ctx.fill();
    ctx.globalAlpha = 0.5;
    ctx.strokeStyle = pal.slate300;
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.direction = isRtl ? "rtl" : "ltr";
    ctx.font = canvasFont(800, 15, pal.sansFamily);
    ctx.fillStyle = pal.slate200;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(benchTitle, logicalW / 2, benchTrayY + 20);
    ctx.restore();

    const bCardW = 168;
    const bPhotoH = 92;
    const bGap = 28;
    const bTotalW = bench.length * bCardW + (bench.length - 1) * bGap;
    const bStartCenter = (logicalW - bTotalW) / 2 + bCardW / 2;

    bench.forEach((bp, idx) => {
      drawPlayerCard({
        player: bp,
        centerX: bStartCenter + idx * (bCardW + bGap),
        topY: benchTrayY + 36,
        cardW: bCardW,
        photoH: bPhotoH,
        onBench: true,
      });
    });
  }

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), "image/webp", 0.92)
  );
  if (!blob) return null;

  return { blob, width: logicalW, height: logicalH };
}

export function StaticPitchImageModal({
  open,
  onOpenChange,
  locale,
  defaultGameweekId,
  players,
  initialConfig,
  pairStep = null,
  onInsert,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  locale: Locale;
  defaultGameweekId: number | null;
  players: PitchBuilderPlayerOption[];
  initialConfig: StaticPitchSnapshotConfig | null;
  pairStep?: 1 | 2 | null;
  onInsert: (payload: {
    url: string;
    width: number;
    height: number;
    alt: string;
    config: StaticPitchSnapshotConfig;
  }) => void;
}) {
  const dict = getDictionary(locale);
  const copy = dict.admin.pitchModal;

  const [mode, setMode] = useState<"xi" | "squad">("xi");
  const [formation, setFormation] = useState<FormationString>("3-4-3");
  const [lens, setLens] = useState<PitchSnapshotDisplayLens>("fixtures");
  const [headline, setHeadline] = useState("");
  const [slotPlayerIds, setSlotPlayerIds] = useState<Array<number | null>>([]);
  const [captainId, setCaptainId] = useState<number | null>(null);
  const [viceId, setViceId] = useState<number | null>(null);
  const [activeSlotIdx, setActiveSlotIdx] = useState<number>(0);
  const [search, setSearch] = useState("");
  const [posFilter, setPosFilter] = useState<"ALL" | "GKP" | "DEF" | "MID" | "FWD">(
    "GKP"
  );
  const [mobilePickerOpen, setMobilePickerOpen] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);

  const playerById = useMemo(
    () => new Map(players.map((p) => [p.id, p])),
    [players]
  );

  const slotSpecs = useMemo(
    () => buildSlotSpecs(formation, mode),
    [formation, mode]
  );

  // Sync slots whenever modal opens or initialConfig changes
  useEffect(() => {
    if (!open) return;

    if (initialConfig) {
      const validForm = VALID_FPL_FORMATIONS.includes(
        initialConfig.formation as FormationString
      )
        ? (initialConfig.formation as FormationString)
        : "3-4-3";
      setMode(initialConfig.mode);
      setFormation(validForm);
      setLens(initialConfig.lens);
      setHeadline(initialConfig.caption ?? "");

      const specs = buildSlotSpecs(validForm, initialConfig.mode);
      const nextSlots: Array<number | null> = specs.map(() => null);
      const usedEntryIndexes = new Set<number>();

      specs.forEach((spec, idx) => {
        const foundIdx = initialConfig.players.findIndex((ep, eIdx) => {
          if (usedEntryIndexes.has(eIdx)) return false;
          if (ep.isStarting !== spec.isStarting) return false;
          const p = playerById.get(ep.playerId);
          return p?.positionShort === spec.positionShort;
        });
        if (foundIdx !== -1) {
          usedEntryIndexes.add(foundIdx);
          nextSlots[idx] = initialConfig.players[foundIdx]!.playerId;
        }
      });

      setSlotPlayerIds(nextSlots);
      const cap = initialConfig.players.find((ep) => ep.isCaptain)?.playerId ?? null;
      const vice = initialConfig.players.find((ep) => ep.isVice)?.playerId ?? null;
      setCaptainId(cap);
      setViceId(vice);
      setActiveSlotIdx(0);
      setPosFilter("GKP");
      setSearch("");
      setMobilePickerOpen(false);
      return;
    }

    const specs = buildSlotSpecs("3-4-3", "xi");
    setMode("xi");
    setFormation("3-4-3");
    setLens("fixtures");
    setHeadline("");
    setSlotPlayerIds(specs.map(() => null));
    setCaptainId(null);
    setViceId(null);
    setActiveSlotIdx(0);
    setPosFilter("GKP");
    setSearch("");
    setMobilePickerOpen(false);
  }, [open, initialConfig, pairStep, playerById]);

  // Preserve matching players across formation / mode switches
  const applyStructureChange = (
    nextFormation: FormationString,
    nextMode: "xi" | "squad"
  ) => {
    const prevChosen = slotPlayerIds
      .map((pid) => (pid ? playerById.get(pid) ?? null : null))
      .filter((p): p is PitchBuilderPlayerOption => p !== null);

    const nextSpecs = buildSlotSpecs(nextFormation, nextMode);
    const usedIds = new Set<number>();
    const remapped = nextSpecs.map((spec) => {
      const match = prevChosen.find(
        (p) => !usedIds.has(p.id) && p.positionShort === spec.positionShort
      );
      if (!match) return null;
      usedIds.add(match.id);
      return match.id;
    });

    setFormation(nextFormation);
    setMode(nextMode);
    setSlotPlayerIds(remapped);
    const firstEmpty = remapped.findIndex((id) => id === null);
    const nextIdx = firstEmpty !== -1 ? firstEmpty : 0;
    setActiveSlotIdx(nextIdx);
    setPosFilter(nextSpecs[nextIdx]?.positionShort ?? "ALL");
  };

  const selectedIdsSet = useMemo(
    () => new Set(slotPlayerIds.filter((id): id is number => id !== null)),
    [slotPlayerIds]
  );

  const handleAutoFill = () => {
    const used = new Set<number>();
    const filled = slotSpecs.map((spec) => {
      const candidate = players.find(
        (p) => !used.has(p.id) && p.positionShort === spec.positionShort
      );
      if (!candidate) return null;
      used.add(candidate.id);
      return candidate.id;
    });
    setSlotPlayerIds(filled);
    const firstStarter = filled[filled.length - 1] ?? filled[0] ?? null;
    const secondStarter = filled[filled.length - 2] ?? null;
    setCaptainId(firstStarter);
    setViceId(secondStarter);
  };

  const handleSelectSlot = (idx: number) => {
    setActiveSlotIdx(idx);
    const spec = slotSpecs[idx];
    if (spec) setPosFilter(spec.positionShort);
    setMobilePickerOpen(true);
  };

  const handlePickPlayer = (player: PitchBuilderPlayerOption, closeMobileSheet = false) => {
    if (selectedIdsSet.has(player.id)) return;

    const currentSpec = slotSpecs[activeSlotIdx];
    let targetIdx = activeSlotIdx;

    if (!currentSpec || currentSpec.positionShort !== player.positionShort) {
      const emptySamePos = slotSpecs.findIndex(
        (spec, idx) =>
          spec.positionShort === player.positionShort &&
          slotPlayerIds[idx] === null
      );
      if (emptySamePos !== -1) {
        targetIdx = emptySamePos;
      } else {
        const anySamePos = slotSpecs.findIndex(
          (spec) => spec.positionShort === player.positionShort
        );
        if (anySamePos === -1) return;
        targetIdx = anySamePos;
      }
    }

    const next = [...slotPlayerIds];
    next[targetIdx] = player.id;
    setSlotPlayerIds(next);

    if (!captainId && slotSpecs[targetIdx]?.isStarting) {
      setCaptainId(player.id);
    }

    // Advance automatically to the next empty slot
    const nextEmpty = next.findIndex((val, i) => i > targetIdx && val === null);
    const fallbackEmpty = next.findIndex((val) => val === null);
    const jumpIdx = nextEmpty !== -1 ? nextEmpty : fallbackEmpty;
    if (jumpIdx !== -1) {
      setActiveSlotIdx(jumpIdx);
      setPosFilter(slotSpecs[jumpIdx]?.positionShort ?? "ALL");
    }

    if (closeMobileSheet) {
      setMobilePickerOpen(false);
    }
  };

  const handleClearSlot = (idx: number) => {
    const removed = slotPlayerIds[idx];
    const next = [...slotPlayerIds];
    next[idx] = null;
    setSlotPlayerIds(next);
    if (removed && captainId === removed) setCaptainId(null);
    if (removed && viceId === removed) setViceId(null);
    setActiveSlotIdx(idx);
    setPosFilter(slotSpecs[idx]?.positionShort ?? "ALL");
  };

  const filteredPool = useMemo(() => {
    const q = search.trim().toLowerCase();
    return players
      .filter((p) => {
        if (posFilter !== "ALL" && p.positionShort !== posFilter) return false;
        if (!q) return true;
        return (
          p.webName.toLowerCase().includes(q) ||
          (p.webNameAr ?? "").toLowerCase().includes(q) ||
          p.teamShort.toLowerCase().includes(q)
        );
      })
      .slice(0, 60);
  }, [players, posFilter, search]);

  const filledCount = slotPlayerIds.filter((id) => id !== null).length;
  const totalSlots = slotSpecs.length;
  const isComplete = filledCount === totalSlots && totalSlots > 0;

  const handleGenerateAndInsert = async () => {
    if (!isComplete) return;
    setIsGenerating(true);

    try {
      const starters: PitchBuilderPlayerOption[] = [];
      const bench: PitchBuilderPlayerOption[] = [];

      slotSpecs.forEach((spec, idx) => {
        const pid = slotPlayerIds[idx];
        const p = pid ? playerById.get(pid) : undefined;
        if (!p) return;
        if (spec.isStarting) starters.push(p);
        else bench.push(p);
      });

      const rendered = await renderStaticPitchSnapshotBlob({
        locale,
        mode,
        lens,
        starters,
        bench,
        captainId,
        viceId,
        benchTitle: copy.benchHeading,
        ledBrand: copy.ledBrand,
      });

      if (!rendered) {
        toastError("pitch-render-error", dict.admin.editor.uploadErrorGeneric);
        return;
      }

      const file = new File(
        [rendered.blob],
        `doctorfpl-pitch-${Date.now()}.webp`,
        { type: "image/webp" }
      );
      const formData = new FormData();
      formData.append("file", file);
      formData.append("folder", "pitches");
      formData.append("width", String(rendered.width));
      formData.append("height", String(rendered.height));
      const altText =
        headline.trim() || format(copy.defaultPitchAlt, { formation });
      formData.append("altAr", altText);
      formData.append("altEn", altText);

      const res = await fetch("/api/admin/upload", {
        method: "POST",
        body: formData,
      });
      const json = (await res.json()) as {
        ok?: boolean;
        media?: { url: string; width?: number | null; height?: number | null };
      };

      if (!res.ok || !json.ok || !json.media?.url) {
        toastError("pitch-upload-error", dict.admin.editor.uploadErrorGeneric);
        return;
      }

      const config: StaticPitchSnapshotConfig = {
        version: 1,
        mode,
        formation,
        lens,
        caption: headline.trim() || undefined,
        gameweekId: defaultGameweekId,
        players: slotSpecs.map((spec, idx) => {
          const pid = slotPlayerIds[idx]!;
          return {
            playerId: pid,
            isStarting: spec.isStarting,
            benchOrder: spec.benchOrder,
            isCaptain: captainId === pid,
            isVice: viceId === pid && captainId !== pid,
          };
        }),
      };

      onInsert({
        url: json.media.url,
        width: rendered.width,
        height: rendered.height,
        alt: altText,
        config,
      });
      if (pairStep !== 1) {
        onOpenChange(false);
      }
    } catch {
      toastError("pitch-upload-error", dict.admin.editor.uploadErrorGeneric);
    } finally {
      setIsGenerating(false);
    }
  };

  // Group starting slots by position for clean visual layout
  const startingRows = (["GKP", "DEF", "MID", "FWD"] as const).map((pos) =>
    slotSpecs
      .map((spec, idx) => ({ spec, idx }))
      .filter((entry) => entry.spec.isStarting && entry.spec.positionShort === pos)
  );
  const benchSlots = slotSpecs
    .map((spec, idx) => ({ spec, idx }))
    .filter((entry) => !entry.spec.isStarting);

  const posFilterItems: ReadonlyArray<{
    key: "ALL" | "GKP" | "DEF" | "MID" | "FWD";
    label: string;
  }> = [
    { key: "ALL", label: copy.allPositions },
    { key: "GKP", label: "GKP" },
    { key: "DEF", label: "DEF" },
    { key: "MID", label: "MID" },
    { key: "FWD", label: "FWD" },
  ];
  const lensItems: ReadonlyArray<{
    key: PitchSnapshotDisplayLens;
    label: string;
  }> = [
    { key: "fixtures", label: copy.lensFixtures },
    { key: "prices", label: copy.lensPrices },
    { key: "points", label: copy.lensPoints },
    { key: "names", label: copy.lensNames },
  ];
  const capShort = dict.home.pitch.captainShort;
  const viceShort = dict.home.pitch.viceShort;
  const isXiMode = mode === "xi";
  const isSquadMode = mode === "squad";
  const isArabicUi = locale === "ar";
  const pairBannerText =
    pairStep === 1
      ? copy.pairFirstStepHint
      : pairStep === 2
        ? copy.pairSecondStepHint
        : null;
  const activeSlotPos = slotSpecs[activeSlotIdx]?.positionShort ?? "ALL";
  const mobilePickerHeading = format(copy.pickForSlotHeading, {
    pos: activeSlotPos,
  });
  const incompleteHint = !isComplete
    ? format(copy.needFullLineup, {
        filled: filledCount,
        total: totalSlots,
      })
    : "";
  const submitButtonLabel = initialConfig
    ? copy.updateButton
    : pairStep === 1
      ? copy.pairNextButton
      : copy.insertButton;

  const renderPlayerPoolPanel = (isMobileOverlay: boolean) => (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="relative">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={copy.searchPlayerPlaceholder}
          className="h-9.5 ps-9 text-xs sm:text-sm"
        />
      </div>

      <div className="mt-2 grid grid-cols-5 gap-1">
        {posFilterItems.map((item) => {
          const isFilterActive = posFilter === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setPosFilter(item.key)}
              className={cn(
                "cursor-pointer rounded-lg py-1.5 text-chip-gw font-extrabold transition-colors",
                isFilterActive
                  ? "bg-navy text-pitch shadow-xs"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              )}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      <div
        className={cn(
          "mt-2.5 flex-1 space-y-1.5 overflow-y-auto pe-1",
          isMobileOverlay ? "max-h-none" : "max-h-96"
        )}
      >
        {filteredPool.map((p) => {
          const alreadyIn = selectedIdsSet.has(p.id);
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
              disabled={alreadyIn}
              onClick={() => handlePickPlayer(p, isMobileOverlay)}
              className={cn(
                "flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-start transition-colors",
                alreadyIn
                  ? "cursor-not-allowed border-slate-100 bg-slate-50 opacity-45"
                  : "border-slate-200/90 bg-white hover:border-action hover:bg-sky-soft/40 active:scale-99"
              )}
            >
              <div className="flex min-w-0 items-center gap-2">
                <PlayerImage
                  code={p.code}
                  alt=""
                  size={40}
                  className="size-8.5 shrink-0 rounded-lg bg-slate-100 object-cover"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <TeamBadge
                      code={p.teamCode}
                      shortName={p.teamShort}
                      className="size-4 shrink-0"
                    />
                    <p className="truncate text-xs font-extrabold text-navy">
                      {displayName}
                    </p>
                  </div>
                  <p
                    dir="ltr"
                    className="mt-0.5 text-micro font-semibold text-muted-foreground"
                  >
                    {priceMeta}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {p.nextOpponentLabel ? (
                  <span
                    dir="ltr"
                    className="rounded-md bg-slate-100 px-1.5 py-0.5 text-micro font-bold text-slate-700"
                  >
                    {p.nextOpponentLabel}
                  </span>
                ) : null}
                <span
                  dir="ltr"
                  className="rounded-md bg-navy/8 px-1.5 py-0.5 text-chip-gw font-extrabold tabular-nums text-navy"
                >
                  {p.totalPoints}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="grid-cols-1 max-h-[93dvh] gap-3 overflow-x-hidden overflow-y-auto p-3 sm:gap-4 sm:p-5 sm:max-w-[var(--pitch-modal-max-w)]">
        <DialogHeader className="pe-7 text-start">
          <DialogTitle className="font-heading text-base font-extrabold text-navy sm:text-xl">
            {copy.title}
          </DialogTitle>
          <DialogDescription className="text-xs leading-relaxed">
            {copy.subtitle}
          </DialogDescription>
          {pairBannerText ? (
            <div className="mt-1 rounded-xl border border-pitch-strong/30 bg-pitch-soft px-3 py-1.5 text-xs font-extrabold text-pitch-strong">
              {pairBannerText}
            </div>
          ) : null}
        </DialogHeader>

        {/* Clean 2-Row Responsive Controls Bar */}
        <div className="space-y-2 rounded-2xl border border-slate-200 bg-slate-50 p-2.5 sm:p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <div className="fdr-segmented-track inline-flex rounded-xl p-1">
                <button
                  type="button"
                  onClick={() => applyStructureChange(formation, "xi")}
                  className={cn(
                    "cursor-pointer rounded-lg px-2.5 py-1 text-chip-gw font-extrabold transition-all sm:text-xs",
                    isXiMode ? "fdr-pill-active" : "text-slate-700"
                  )}
                >
                  {copy.modeXi}
                </button>
                <button
                  type="button"
                  onClick={() => applyStructureChange(formation, "squad")}
                  className={cn(
                    "cursor-pointer rounded-lg px-2.5 py-1 text-chip-gw font-extrabold transition-all sm:text-xs",
                    isSquadMode ? "fdr-pill-active" : "text-slate-700"
                  )}
                >
                  {copy.modeSquad}
                </button>
              </div>

              <select
                aria-label={copy.formationLabel}
                value={formation}
                onChange={(e) =>
                  applyStructureChange(e.target.value as FormationString, mode)
                }
                dir="ltr"
                className="h-8.5 cursor-pointer rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-extrabold text-navy focus:border-action focus:outline-none"
              >
                {VALID_FPL_FORMATIONS.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleAutoFill}
                className="h-8 gap-1 rounded-xl px-2.5 text-chip-gw font-extrabold sm:text-xs"
              >
                <Sparkles aria-hidden="true" className="size-3.5 text-pitch-strong" />
                <span>{copy.autoFillTop}</span>
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSlotPlayerIds(slotSpecs.map(() => null));
                  setCaptainId(null);
                  setViceId(null);
                  setActiveSlotIdx(0);
                }}
                className="h-8 gap-1 rounded-xl px-2 text-chip-gw font-bold text-muted-foreground sm:text-xs"
              >
                <RotateCcw aria-hidden="true" className="size-3.5" />
                <span className="hidden sm:inline">{copy.clearPitch}</span>
              </Button>
            </div>
          </div>

          {/* 4-Column Single-Row Display Lens Switcher */}
          <div className="fdr-segmented-track grid grid-cols-4 gap-1 rounded-xl p-1">
            {lensItems.map((item) => {
              const isLensActive = lens === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setLens(item.key)}
                  className={cn(
                    "cursor-pointer truncate rounded-lg px-1.5 py-1 text-center text-chip-gw font-extrabold transition-all sm:text-xs",
                    isLensActive ? "fdr-pill-active-pitch" : "text-slate-700"
                  )}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Main 2-Column Layout: Realistic FPL Pitch (Single-Row Formations) + Desktop Player Pool */}
        <div className="relative grid grid-cols-1 gap-3 lg:grid-cols-12 lg:gap-4">
          {/* Realistic Green Stadium Pitch */}
          <div className="admin-pitch-turf relative overflow-hidden rounded-2xl p-2 text-white sm:p-4 lg:col-span-7">
            {/* Subtle Stadium Markings */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-1/4 top-0 h-12 rounded-b-xl border-x border-b border-white/20"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-white/20"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute start-1/2 top-1/2 size-20 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/20 rtl:translate-x-1/2"
            />

            {/* Strictly Single-Row FPL Formation Lines (e.g. 3-5-2 = 1 GK, 3 DEF, 5 MID, 2 FWD) */}
            <div className="relative z-10 space-y-2 sm:space-y-3">
              {startingRows.map((row, rIdx) => (
                <div
                  key={rIdx}
                  className="flex flex-nowrap items-stretch justify-center gap-1 sm:gap-2"
                >
                  {row.map(({ spec, idx }) => {
                    const pid = slotPlayerIds[idx];
                    const p = pid ? playerById.get(pid) : null;
                    const isSelectedSlot = activeSlotIdx === idx;
                    const isCap = Boolean(p && captainId === p.id);
                    const isVice = Boolean(p && !isCap && viceId === p.id);

                    return (
                      <div
                        key={idx}
                        onClick={() => handleSelectSlot(idx)}
                        className={cn(
                          "relative flex min-w-0 flex-1 max-w-18 cursor-pointer flex-col items-center justify-between rounded-xl border px-1 py-1.5 text-center transition-all sm:max-w-24 sm:p-1.5",
                          p
                            ? "border-white/30 bg-navy-deep/90 shadow-sm"
                            : "border-dashed border-white/45 bg-navy-deep/35 py-2.5 hover:bg-navy-deep/55 sm:py-3.5",
                          isSelectedSlot && "ring-2 ring-pitch"
                        )}
                      >
                        {p ? (
                          <>
                            <button
                              type="button"
                              aria-label={copy.removeSlot}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleClearSlot(idx);
                              }}
                              className="absolute -end-1 -top-1 z-10 flex size-4.5 cursor-pointer items-center justify-center rounded-full bg-danger text-white shadow-xs sm:size-5"
                            >
                              <X aria-hidden="true" className="size-2.5 sm:size-3" />
                            </button>

                            <PlayerImage
                              code={p.code}
                              alt=""
                              size={40}
                              className="size-8 rounded-md object-cover sm:size-10 sm:rounded-lg"
                            />
                            <p
                              dir="ltr"
                              className="mt-0.5 w-full truncate text-micro font-extrabold text-white sm:mt-1 sm:text-chip-gw"
                            >
                              {p.webName}
                            </p>
                            <div className="mt-1 flex items-center justify-center gap-0.5 sm:gap-1">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setCaptainId(isCap ? null : p.id);
                                  if (viceId === p.id) setViceId(null);
                                }}
                                className={cn(
                                  "cursor-pointer rounded px-1 py-0.5 text-micro leading-none font-black sm:px-1.5",
                                  isCap
                                    ? "bg-pitch text-navy-deep"
                                    : "bg-white/14 text-white/80 hover:bg-white/25"
                                )}
                              >
                                {capShort}
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setViceId(isVice ? null : p.id);
                                  if (captainId === p.id) setCaptainId(null);
                                }}
                                className={cn(
                                  "cursor-pointer rounded px-1 py-0.5 text-micro leading-none font-black sm:px-1.5",
                                  isVice
                                    ? "bg-sky-bright text-navy-deep"
                                    : "bg-white/14 text-white/80 hover:bg-white/25"
                                )}
                              >
                                {viceShort}
                              </button>
                            </div>
                          </>
                        ) : (
                          <div className="flex flex-col items-center justify-center gap-1 py-1">
                            <span className="flex size-5 items-center justify-center rounded-full bg-white/18 text-white sm:size-6">
                              <Plus aria-hidden="true" className="size-3 sm:size-3.5" />
                            </span>
                            <span
                              dir="ltr"
                              className="text-micro font-extrabold tracking-wide text-white/90 sm:text-chip-gw"
                            >
                              {spec.positionShort}
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>

            {benchSlots.length > 0 ? (
              <div className="relative z-10 mt-3 rounded-xl border border-white/20 bg-navy-deep/80 p-2 sm:mt-4 sm:p-3">
                <p className="mb-1.5 text-center text-micro font-extrabold text-pitch sm:mb-2 sm:text-chip-gw">
                  {copy.benchHeading}
                </p>
                <div className="grid grid-cols-4 gap-1.5 sm:gap-2">
                  {benchSlots.map(({ spec, idx }) => {
                    const pid = slotPlayerIds[idx];
                    const p = pid ? playerById.get(pid) : null;
                    const isSelectedSlot = activeSlotIdx === idx;
                    return (
                      <div
                        key={idx}
                        onClick={() => handleSelectSlot(idx)}
                        className={cn(
                          "relative flex min-w-0 cursor-pointer flex-col items-center justify-center rounded-xl border px-1 py-1.5 text-center transition-all",
                          p
                            ? "border-white/25 bg-navy/90"
                            : "border-dashed border-white/35 bg-white/8 py-2.5 hover:bg-white/14",
                          isSelectedSlot && "ring-2 ring-pitch"
                        )}
                      >
                        {p ? (
                          <>
                            <button
                              type="button"
                              aria-label={copy.removeSlot}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleClearSlot(idx);
                              }}
                              className="absolute -end-1 -top-1 z-10 flex size-4 cursor-pointer items-center justify-center rounded-full bg-danger text-white"
                            >
                              <X aria-hidden="true" className="size-2.5" />
                            </button>
                            <PlayerImage
                              code={p.code}
                              alt=""
                              size={40}
                              className="size-7.5 rounded-md object-cover sm:size-8.5"
                            />
                            <p
                              dir="ltr"
                              className="mt-0.5 w-full truncate text-micro font-bold text-white sm:text-chip-gw"
                            >
                              {p.webName}
                            </p>
                          </>
                        ) : (
                          <div className="flex flex-col items-center gap-0.5 py-0.5">
                            <Plus aria-hidden="true" className="size-3 text-white/80" />
                            <span
                              dir="ltr"
                              className="text-micro font-extrabold text-white/85 sm:text-chip-gw"
                            >
                              {spec.positionShort}
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>

          {/* Desktop Right-Hand Searchable Player Pool */}
          <div className="hidden flex-col rounded-2xl border border-slate-200 bg-white p-3 lg:col-span-5 lg:flex">
            {renderPlayerPoolPanel(false)}
          </div>

          {/* Mobile Slot-Tap Player Picker Drawer Overlay */}
          {mobilePickerOpen ? (
            <div className="fixed inset-x-2 bottom-2 top-14 z-50 flex flex-col rounded-2xl border border-slate-300 bg-white p-3 shadow-2xl lg:hidden">
              <div className="mb-2 flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                <p className="font-heading text-sm font-extrabold text-navy">
                  {mobilePickerHeading}
                </p>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setMobilePickerOpen(false)}
                  className="h-8 gap-1 rounded-lg px-2 text-xs font-bold text-slate-600"
                >
                  <X aria-hidden="true" className="size-4" />
                  <span>{copy.closePickerAction}</span>
                </Button>
              </div>
              {renderPlayerPoolPanel(true)}
            </div>
          ) : null}
        </div>

        {/* Footer Action */}
        <div className="flex flex-col items-center justify-between gap-2.5 border-t border-slate-200 pt-2.5 sm:flex-row sm:pt-3">
          <p className="text-center text-chip-gw font-semibold text-muted-foreground sm:text-start sm:text-xs">
            {incompleteHint}
          </p>

          <div className="flex w-full items-center justify-end gap-2 sm:w-auto">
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
              disabled={!isComplete || isGenerating}
              onClick={handleGenerateAndInsert}
              className="flex-1 gap-2 rounded-xl font-extrabold sm:flex-initial"
            >
              {isGenerating ? (
                <>
                  <Spinner className="size-4" />
                  <span>{copy.generatingImage}</span>
                </>
              ) : (
                <>
                  <UploadCloud aria-hidden="true" className="size-4" />
                  <span>{submitButtonLabel}</span>
                </>
              )}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
