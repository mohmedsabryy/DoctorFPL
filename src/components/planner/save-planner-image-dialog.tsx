"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy, Download, ImageDown, Share2 } from "lucide-react";
import {
  FACEBOOK_BRAND_BLUE,
  FACEBOOK_MARK_D,
  LION_CROWN_D,
  LION_HEX_BODY_D,
} from "@/components/brand-icons";
import type { FixtureDifficulty } from "@/components/fdr/palette";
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
import { format, getDictionary, type Dictionary } from "@/i18n/dictionaries";
import type {
  ResolvedPlannerGwState,
  ResolvedSquadPlayer,
} from "@/lib/planner-types";
import { getPlayerImage } from "@/lib/player-image";
import { getTeamBadge } from "@/lib/team-badge";
import { toastError, toastSuccess } from "@/lib/toast";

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

type PlannerCanvasTokens = {
  navyDeep: string;
  navy: string;
  navyLight: string;
  fplViolet: string;
  pitch: string;
  skyBright: string;
  gold: string;
  danger: string;
  white: string;
  canvas: string;
  slate100: string;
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

function readPlannerCanvasTokens(isRtl: boolean): PlannerCanvasTokens {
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
    fplViolet: token("--color-fpl-violet"),
    pitch: token("--color-pitch"),
    skyBright: token("--color-sky-bright"),
    gold: token("--color-gold"),
    danger: token("--color-danger"),
    white,
    canvas: token("--color-canvas"),
    slate100: token("--color-slate-100"),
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

function drawBrandLockup(
  ctx: CanvasRenderingContext2D,
  leftX: number,
  centerY: number,
  markHeight: number,
  fontSize: number,
  tokens: PlannerCanvasTokens
): void {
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
  const textX = leftX + markW + Math.round(markHeight * 0.25);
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

function drawStudioWhiteBrandBackdrop(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  tokens: PlannerCanvasTokens
): void {
  const bgGrad = ctx.createLinearGradient(x, y, x, y + h);
  bgGrad.addColorStop(0, tokens.white);
  bgGrad.addColorStop(0.65, tokens.white);
  bgGrad.addColorStop(1, tokens.canvas);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(x, y, w, h);

  ctx.save();
  drawRoundRect(ctx, x, y, w, h, 0);
  ctx.clip();

  // Subtle architectural blueprint grid
  ctx.strokeStyle = tokens.navy;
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

  // Signature DoctorFPL stepped-zigzag Premier League ribbons across the studio floor
  const ribbonGrad = ctx.createLinearGradient(x, y, x + w * 0.4, y + h);
  ribbonGrad.addColorStop(0, tokens.navy);
  ribbonGrad.addColorStop(0.5, tokens.skyBright);
  ribbonGrad.addColorStop(1, tokens.pitch);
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
  tokens,
}: {
  ctx: CanvasRenderingContext2D;
  leftX: number;
  rightX: number;
  bottomY: number;
  adBannerText: string;
  tokens: PlannerCanvasTokens;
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
    ledGrad.addColorStop(0, tokens.pitch);
    ledGrad.addColorStop(1, tokens.skyBright);
    ctx.fillStyle = ledGrad;
    ctx.fillRect(wingX, adTop, wingW, adH);

    ctx.globalAlpha = 0.28;
    ctx.fillStyle = tokens.white;
    ctx.fillRect(wingX, adTop, wingW, 4);
    ctx.globalAlpha = 1;

    const markH = 22;
    const fontSize = 19;
    ctx.font = canvasFont(800, fontSize, tokens.wordmarkFamily);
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
      tokens.navyDeep,
      tokens.navy
    );

    ctx.direction = "ltr";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.font = canvasFont(800, fontSize, tokens.wordmarkFamily);
    ctx.fillStyle = tokens.navyDeep;
    ctx.fillText(adBannerText, contentStartX + drawnMarkW + gap, midY + 1);
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = tokens.navy;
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

  ctx.fillStyle = tokens.navyDeep;
  ctx.globalAlpha = 0.9;
  ctx.fill();
  ctx.clip();

  ctx.strokeStyle = tokens.white;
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
  ctx.strokeStyle = tokens.navyDeep;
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
  ctx.strokeStyle = tokens.white;
  ctx.lineWidth = 3.2;
  ctx.stroke();
  ctx.restore();
}

function drawFacebookIcon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  tokens: PlannerCanvasTokens
): void {
  const half = size / 2;
  ctx.save();
  ctx.beginPath();
  ctx.arc(x + half, y + half, half - 0.5, 0, Math.PI * 2);
  ctx.fillStyle = tokens.white;
  ctx.fill();

  ctx.translate(x, y);
  ctx.scale(size / 36, size / 36);
  ctx.fillStyle = FACEBOOK_BRAND_BLUE;
  ctx.fill(new Path2D(FACEBOOK_MARK_D));
  ctx.restore();
}

function drawFacebookFooter({
  ctx,
  centerX,
  centerY,
  isRtl,
  followLabel,
  pageName,
  tokens,
}: {
  ctx: CanvasRenderingContext2D;
  centerX: number;
  centerY: number;
  isRtl: boolean;
  followLabel: string;
  pageName: string;
  tokens: PlannerCanvasTokens;
}): void {
  const iconSize = 18;
  const gap = 7;

  ctx.save();
  ctx.font = canvasFont(600, 13.5, tokens.sansFamily);
  const followW = ctx.measureText(followLabel).width;
  ctx.font = canvasFont(800, 14.5, tokens.latinSansFamily);
  const pageW = ctx.measureText(pageName).width;

  const totalContentW = iconSize + gap + followW + gap + pageW;
  const pillPadX = 14;
  const pillW = totalContentW + pillPadX * 2;
  const pillH = 28;
  const pillX = Math.round(centerX - pillW / 2);
  const pillY = Math.round(centerY - pillH / 2);

  // Subtle frosted studio pill for clean legibility over blueprint grid
  ctx.save();
  ctx.globalAlpha = 0.88;
  ctx.fillStyle = tokens.white;
  drawRoundRect(ctx, pillX, pillY, pillW, pillH, 14);
  ctx.fill();
  ctx.globalAlpha = 0.85;
  ctx.strokeStyle = tokens.slate300;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();

  ctx.textBaseline = "middle";
  const textY = centerY + 0.5;

  if (isRtl) {
    const rightEdge = centerX + totalContentW / 2;
    drawFacebookIcon(
      ctx,
      rightEdge - iconSize,
      centerY - iconSize / 2,
      iconSize,
      tokens
    );

    ctx.direction = "rtl";
    ctx.textAlign = "right";
    ctx.font = canvasFont(600, 13.5, tokens.sansFamily);
    ctx.fillStyle = tokens.slate700;
    ctx.fillText(followLabel, rightEdge - iconSize - gap, textY);

    ctx.direction = "ltr";
    ctx.textAlign = "left";
    ctx.font = canvasFont(800, 14.5, tokens.latinSansFamily);
    ctx.fillStyle = tokens.navy;
    ctx.fillText(pageName, centerX - totalContentW / 2, textY);
  } else {
    const leftEdge = centerX - totalContentW / 2;
    drawFacebookIcon(ctx, leftEdge, centerY - iconSize / 2, iconSize, tokens);

    ctx.direction = "ltr";
    ctx.textAlign = "left";
    ctx.font = canvasFont(600, 13.5, tokens.sansFamily);
    ctx.fillStyle = tokens.slate700;
    ctx.fillText(followLabel, leftEdge + iconSize + gap, textY);

    ctx.font = canvasFont(800, 14.5, tokens.latinSansFamily);
    ctx.fillStyle = tokens.navy;
    ctx.fillText(
      pageName,
      leftEdge + iconSize + gap + followW + gap,
      textY
    );
  }

  ctx.restore();
}

function drawPlayerCanvasCard({
  ctx,
  node,
  centerX,
  topY,
  cardW,
  photoH,
  isCaptain,
  isVice,
  capMult,
  cutout,
  crest,
  tokens,
  dictionary,
  onBench = false,
}: {
  ctx: CanvasRenderingContext2D;
  node: ResolvedSquadPlayer;
  centerX: number;
  topY: number;
  cardW: number;
  photoH: number;
  isCaptain: boolean;
  isVice: boolean;
  capMult: 1 | 2 | 3;
  cutout: HTMLImageElement | null;
  crest: HTMLImageElement | null;
  tokens: PlannerCanvasTokens;
  dictionary: Dictionary;
  onBench?: boolean;
}) {
  const nameH = 28;
  const oppH = 24;
  const xptsH = 26;
  const totalH = photoH + nameH + oppH + xptsH;
  const x = Math.round(centerX - cardW / 2);
  const cornerRadius = 14;

  // Outer-only elevation shadow clipped via evenodd so transparent glass stays crystal clear
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, 1080, 1350);
  ctx.roundRect(x, topY, cardW, totalH, cornerRadius);
  ctx.clip("evenodd");
  ctx.globalAlpha = 0.22;
  ctx.fillStyle = tokens.navyDeep;
  drawRoundRect(ctx, x, topY + 4, cardW, totalH, cornerRadius);
  ctx.fill();
  ctx.restore();

  ctx.save();
  drawRoundRect(ctx, x, topY, cardW, totalH, cornerRadius);
  ctx.clip();

  // Translucent Frosted-Glass upper portrait stage matching `.pitch-card-frame`
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, topY, cardW, photoH);
  ctx.clip();

  // 1. Subtle emerald/glass tint letting grass stripes & pitch lines show through
  ctx.save();
  ctx.globalAlpha = onBench ? 0.1 : 0.22;
  ctx.fillStyle = onBench ? tokens.white : tokens.dugout;
  ctx.fillRect(x, topY, cardW, photoH);
  ctx.restore();

  // 2. Vertical frosted-glass white reflection sheen
  const glassSheen = ctx.createLinearGradient(x, topY, x, topY + photoH);
  glassSheen.addColorStop(0, tokens.white);
  glassSheen.addColorStop(0.65, "transparent");
  ctx.save();
  ctx.globalAlpha = onBench ? 0.16 : 0.2;
  ctx.fillStyle = glassSheen;
  ctx.fillRect(x, topY, cardW, photoH);
  ctx.restore();

  // 3. Subtle diagonal specular glass glint across upper-start corner
  ctx.save();
  ctx.globalAlpha = 0.08;
  ctx.fillStyle = tokens.white;
  ctx.beginPath();
  ctx.moveTo(x, topY);
  ctx.lineTo(x + cardW * 0.62, topY);
  ctx.lineTo(x + cardW * 0.26, topY + photoH);
  ctx.lineTo(x, topY + photoH);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // 4. Crisp top inner specular highlight
  ctx.save();
  ctx.globalAlpha = 0.45;
  ctx.fillStyle = tokens.white;
  ctx.fillRect(x + 2, topY + 0.5, cardW - 4, 1.2);
  ctx.restore();

  // Heroic Chest & Face Zoom on Official Studio Cutout
  if (cutout) {
    const nw = cutout.naturalWidth || 110;
    const nh = cutout.naturalHeight || 140;
    const zoomScale = (photoH * 1.48) / nh;
    const dw = nw * zoomScale;
    const dh = nh * zoomScale;
    ctx.save();
    ctx.shadowColor = tokens.navyDeep;
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 2;
    ctx.drawImage(cutout, centerX - dw / 2, topY + 3, dw, dh);
    ctx.restore();
  }
  ctx.restore();

  // Club Crest in bottom-end of portrait
  if (crest) {
    const cSize = 26;
    const cx = x + cardW - cSize - 6;
    const cy = topY + photoH - cSize - 6;
    ctx.fillStyle = tokens.white;
    drawRoundRect(ctx, cx - 2.5, cy - 2.5, cSize + 5, cSize + 5, 16);
    ctx.fill();
    ctx.drawImage(crest, cx, cy, cSize, cSize);
  }

  // Captain / Vice Armband Badge
  if (isCaptain || isVice) {
    const badgeText = isCaptain
      ? capMult === 3
        ? // i18n-exempt: universal 3xC badge
          "3×C"
        : // i18n-exempt: universal Captain badge
          "C"
      : // i18n-exempt: universal Vice badge
        "V";
    const bw = badgeText.length > 1 ? 38 : 26;
    const bh = 24;
    ctx.fillStyle = isCaptain
      ? capMult === 3
        ? tokens.pitch
        : tokens.gold
      : tokens.navy;
    drawRoundRect(ctx, x + 7, topY + 7, bw, bh, 12);
    ctx.fill();

    ctx.font = canvasFont(800, 14, tokens.latinSansFamily);
    ctx.fillStyle = isCaptain ? tokens.navyDeep : tokens.white;
    ctx.direction = "ltr";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(badgeText, x + 7 + bw / 2, topY + 7 + bh / 2 + 1);
  }

  // Row 1: Nameplate + crisp top glass divider
  const nameY = topY + photoH;
  ctx.fillStyle = node.isFlaggedOut ? tokens.danger : tokens.white;
  ctx.fillRect(x, nameY, cardW, nameH);

  ctx.save();
  ctx.globalAlpha = 0.18;
  ctx.fillStyle = tokens.navy;
  ctx.fillRect(x, nameY, cardW, 1);
  ctx.restore();

  ctx.font = canvasFont(800, 17, tokens.latinSansFamily);
  ctx.fillStyle = node.isFlaggedOut ? tokens.white : tokens.navy;
  ctx.direction = "ltr";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(
    fitText(ctx, node.player.webName, cardW - 12),
    centerX,
    nameY + nameH / 2 + 1
  );

  // Row 2: Opponent FDR Bar
  const oppY = nameY + nameH;
  const primaryFx = node.gwFixtures[0] ?? null;
  const homeBadge = dictionary.players.fixtures.homeBadge;
  const awayBadge = dictionary.players.fixtures.awayBadge;

  if (!primaryFx) {
    ctx.fillStyle = tokens.slate200;
    ctx.fillRect(x, oppY, cardW, oppH);
    ctx.font = canvasFont(800, 14, tokens.latinSansFamily);
    ctx.fillStyle = tokens.slate700;
    ctx.fillText(
      dictionary.planner.pitch.blankTag.toUpperCase(),
      centerX,
      oppY + oppH / 2 + 1
    );
  } else {
    const fdr = primaryFx.difficulty;
    ctx.fillStyle = tokens.fdrBg[fdr];
    ctx.fillRect(x, oppY, cardW, oppH);
    const label =
      node.gwFixtures.length > 1
        ? node.gwFixtures
            .slice(0, 2)
            .map((f) => f.opponentShort.toUpperCase())
            .join(" · ")
        : `${primaryFx.opponentShort.toUpperCase()} (${primaryFx.isHome ? homeBadge : awayBadge})`;
    ctx.font = canvasFont(800, 14, tokens.latinSansFamily);
    ctx.fillStyle = tokens.fdrInk[fdr];
    ctx.fillText(fitText(ctx, label, cardW - 10), centerX, oppY + oppH / 2 + 1);
  }

  // Row 3: Expected Points Bar
  const xptsY = oppY + oppH;
  ctx.fillStyle = tokens.navy;
  ctx.fillRect(x, xptsY, cardW, xptsH);
  const mult = isCaptain ? capMult : 1;
  const effectivePts = Math.round(node.gwXpts * mult * 10) / 10;
  ctx.font = canvasFont(800, 16, tokens.wordmarkFamily);
  ctx.fillStyle = effectivePts >= 8 ? tokens.pitch : tokens.white;
  ctx.fillText(
    `${effectivePts.toFixed(1)} xP`,
    centerX,
    xptsY + xptsH / 2 + 1
  );

  ctx.restore();

  ctx.save();
  ctx.strokeStyle = isCaptain ? tokens.gold : tokens.white;
  ctx.globalAlpha = isCaptain ? 0.95 : 0.46;
  ctx.lineWidth = isCaptain ? 2.4 : 1.4;
  drawRoundRect(ctx, x, topY, cardW, totalH, cornerRadius);
  ctx.stroke();
  ctx.restore();
}

type PreloadedPitchAssets = {
  key: string;
  cutoutMap: Map<number, HTMLImageElement | null>;
  crestMap: Map<number, HTMLImageElement | null>;
};

function buildSquadAssetsKey(gwState: ResolvedPlannerGwState): string {
  return [...gwState.starters, ...gwState.bench]
    .map((n) => `${n.player.id}:${n.player.code}:${n.player.team.code}`)
    .join(",");
}

async function preloadPitchAssets(
  gwState: ResolvedPlannerGwState
): Promise<PreloadedPitchAssets> {
  const key = buildSquadAssetsKey(gwState);
  const allNodes = [...gwState.starters, ...gwState.bench];
  const [cutouts, crests] = await Promise.all([
    Promise.all(
      allNodes.map(
        async (n) =>
          [n.player.id, await loadPlayerCutout(n.player.code)] as const
      )
    ),
    Promise.all(
      allNodes.map(
        async (n) =>
          [n.player.team.id, await loadClubCrest(n.player.team.code)] as const
      )
    ),
  ]);

  return {
    key,
    cutoutMap: new Map<number, HTMLImageElement | null>(cutouts),
    crestMap: new Map<number, HTMLImageElement | null>(crests),
  };
}

async function renderPlannerPitchBlob({
  gwState,
  imageTitle,
  locale,
  dictionary,
  assets,
}: {
  gwState: ResolvedPlannerGwState;
  imageTitle: string;
  locale: Locale;
  dictionary: Dictionary;
  assets: PreloadedPitchAssets;
}): Promise<Blob | null> {
  if (document.fonts?.ready) {
    await document.fonts.ready;
  }

  const isRtl = locale === "ar";
  const tokens = readPlannerCanvasTokens(isRtl);
  const copy = dictionary.planner.exportImage;
  const { cutoutMap, crestMap } = assets;

  const canvasW = 1080;
  const canvasH = 1350;
  const outerPad = 24;
  const cardX = outerPad;
  const cardY = outerPad;
  const cardW = canvasW - outerPad * 2;
  const cardH = canvasH - outerPad * 2;

  const dpr = 2;
  const canvas = document.createElement("canvas");
  canvas.width = canvasW * dpr;
  canvas.height = canvasH * dpr;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.scale(dpr, dpr);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  // Studio Backdrop
  ctx.fillStyle = tokens.canvas;
  ctx.fillRect(0, 0, canvasW, canvasH);

  ctx.save();
  drawRoundRect(ctx, cardX, cardY, cardW, cardH, 28);
  ctx.clip();

  // 1. Top Royal Navy Brand Bar
  const headerH = 92;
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

  const stripGrad = ctx.createLinearGradient(cardX, 0, cardX + cardW, 0);
  stripGrad.addColorStop(0, tokens.pitch);
  stripGrad.addColorStop(0.5, tokens.skyBright);
  stripGrad.addColorStop(1, tokens.fplViolet);
  ctx.fillStyle = stripGrad;
  ctx.fillRect(cardX, cardY, cardW, 6);

  const brandCenterY = cardY + 3 + (headerH - 3) / 2;
  drawBrandLockup(ctx, cardX + 34, brandCenterY, 44, 34, tokens);

  // Center GW + Editable Squad Title
  ctx.save();
  ctx.font = canvasFont(800, 25, tokens.sansFamily);
  ctx.fillStyle = tokens.white;
  ctx.direction = isRtl ? "rtl" : "ltr";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const gwText = format(copy.gwBadge, { gw: gwState.gameweekId });
  const cleanTitle = imageTitle.trim();
  const centerTitle = cleanTitle ? `${gwText} · ${cleanTitle}` : gwText;
  ctx.fillText(
    fitText(ctx, centerTitle, 460),
    cardX + cardW / 2,
    brandCenterY + 1
  );
  ctx.restore();

  // End Domain Pill (`doctorfpl.com`)
  // i18n-exempt: canonical platform domain
  const domainLabel = "doctorfpl.com";
  ctx.save();
  ctx.font = canvasFont(800, 18, tokens.latinSansFamily);
  const domW = ctx.measureText(domainLabel).width + 32;
  const domH = 38;
  const domX = cardX + cardW - 34 - domW;
  const domY = brandCenterY - domH / 2;
  ctx.globalAlpha = 0.15;
  ctx.fillStyle = tokens.pitch;
  drawRoundRect(ctx, domX, domY, domW, domH, 19);
  ctx.fill();
  ctx.globalAlpha = 0.5;
  ctx.strokeStyle = tokens.pitch;
  ctx.lineWidth = 1.25;
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.fillStyle = tokens.pitch;
  ctx.direction = "ltr";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(domainLabel, domX + domW / 2, brandCenterY + 1);
  ctx.restore();

  // 2. 4-Column Summary Scoreboard Bar (Formation · Expert Rating · Expected Pts · Bank)
  const subBarY = cardY + headerH;
  const subBarH = 56;
  ctx.fillStyle = tokens.navyDeep;
  ctx.fillRect(cardX, subBarY, cardW, subBarH);

  const absBankStr = (Math.abs(gwState.bankTenths) / 10).toFixed(1);
  const bankValStr =
    gwState.bankTenths < 0 ? `-£${absBankStr}m` : `£${absBankStr}m`;

  const summaryItems = [
    { label: copy.formationLabel, val: gwState.formationLabel, accent: false },
    {
      label: copy.expertRatingLabel,
      val: `${gwState.expertRating.toFixed(1)}%`,
      accent: true,
    },
    {
      label: copy.projectedLabel,
      val: `${gwState.netGwXpts.toFixed(1)} xP`,
      accent: true,
    },
    {
      label: copy.bankLabel,
      val: bankValStr,
      accent: false,
    },
  ];

  const colW = cardW / summaryItems.length;
  summaryItems.forEach((item, idx) => {
    const colStart = cardX + colW * idx;
    const cx = colStart + colW / 2;
    const cy = subBarY + subBarH / 2 + 1;

    if (idx > 0) {
      ctx.save();
      ctx.strokeStyle = tokens.white;
      ctx.globalAlpha = 0.12;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(colStart, subBarY + 12);
      ctx.lineTo(colStart, subBarY + subBarH - 12);
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    const labelStr = `${item.label}:`;
    ctx.font = canvasFont(700, 14, tokens.sansFamily);
    const labelW = ctx.measureText(labelStr).width;
    ctx.font = canvasFont(800, 20, tokens.wordmarkFamily);
    const valW = ctx.measureText(item.val).width;
    const gap = 8;
    const pairW = labelW + gap + valW;

    ctx.textBaseline = "middle";
    if (isRtl) {
      const rightEdge = cx + pairW / 2;
      ctx.direction = "rtl";
      ctx.textAlign = "right";
      ctx.font = canvasFont(700, 14, tokens.sansFamily);
      ctx.fillStyle = tokens.slate300;
      ctx.fillText(labelStr, rightEdge, cy);

      ctx.direction = "ltr";
      ctx.textAlign = "left";
      ctx.font = canvasFont(800, 20, tokens.wordmarkFamily);
      ctx.fillStyle = item.accent ? tokens.pitch : tokens.white;
      ctx.fillText(item.val, rightEdge - pairW, cy);
    } else {
      const leftEdge = cx - pairW / 2;
      ctx.direction = "ltr";
      ctx.textAlign = "left";
      ctx.font = canvasFont(700, 14, tokens.sansFamily);
      ctx.fillStyle = tokens.slate300;
      ctx.fillText(labelStr, leftEdge, cy);

      ctx.font = canvasFont(800, 20, tokens.wordmarkFamily);
      ctx.fillStyle = item.accent ? tokens.pitch : tokens.white;
      ctx.fillText(item.val, leftEdge + labelW + gap, cy);
    }
    ctx.restore();
  });

  // 3. White Studio Backdrop with DoctorFPL Stepped-Zigzag Pattern + 3D Stadium Pitch
  const pitchStageY = subBarY + subBarH;
  const pitchStageH = cardH - headerH - subBarH;
  drawStudioWhiteBrandBackdrop(
    ctx,
    cardX,
    pitchStageY,
    cardW,
    pitchStageH,
    tokens
  );

  const turfTopInset = 114;
  const turfSideInset = 20;
  const turfTopY = pitchStageY + 52;
  const turfBotY = pitchStageY + pitchStageH - 250;
  const turfH = turfBotY - turfTopY;

  drawPitchTopGoalAndAdBoards({
    ctx,
    leftX: cardX + turfTopInset,
    rightX: cardX + cardW - turfTopInset,
    bottomY: turfTopY,
    adBannerText: copy.adBannerTitle,
    tokens,
  });

  const defineTurfPolygon = (yOffset = 0) => {
    ctx.beginPath();
    ctx.moveTo(cardX + turfTopInset, turfTopY + yOffset);
    ctx.lineTo(cardX + cardW - turfTopInset, turfTopY + yOffset);
    ctx.lineTo(cardX + cardW - turfSideInset, turfTopY + turfH * 0.52 + yOffset);
    ctx.lineTo(cardX + cardW - turfSideInset, turfBotY + yOffset);
    ctx.lineTo(cardX + turfSideInset, turfBotY + yOffset);
    ctx.lineTo(cardX + turfSideInset, turfTopY + turfH * 0.52 + yOffset);
    ctx.closePath();
  };

  ctx.save();
  ctx.globalAlpha = 0.14;
  ctx.fillStyle = tokens.navyDeep;
  defineTurfPolygon(8);
  ctx.fill();
  ctx.restore();

  ctx.save();
  defineTurfPolygon(0);
  ctx.clip();

  ctx.fillStyle = tokens.turfB;
  ctx.fillRect(cardX, turfTopY, cardW, turfH);
  for (let i = 0; i < 8; i += 2) {
    ctx.fillStyle = tokens.turfA;
    ctx.fillRect(cardX, turfTopY + (turfH / 8) * i, cardW, turfH / 8);
  }
  ctx.restore();

  // Crisp White Pitch Markings
  ctx.save();
  ctx.strokeStyle = tokens.white;
  ctx.globalAlpha = 0.78;
  ctx.lineWidth = 2.4;
  defineTurfPolygon(0);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(cardX + 278, turfTopY);
  ctx.lineTo(cardX + 240, turfTopY + 150);
  ctx.lineTo(cardX + cardW - 240, turfTopY + 150);
  ctx.lineTo(cardX + cardW - 278, turfTopY);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(cardX + 382, turfTopY);
  ctx.lineTo(cardX + 368, turfTopY + 62);
  ctx.lineTo(cardX + cardW - 368, turfTopY + 62);
  ctx.lineTo(cardX + cardW - 382, turfTopY);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cardX + cardW / 2, turfTopY + 104, 4, 0, Math.PI * 2);
  ctx.fillStyle = tokens.white;
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(cardX + cardW / 2 - 84, turfTopY + 150);
  ctx.quadraticCurveTo(
    cardX + cardW / 2,
    turfTopY + 194,
    cardX + cardW / 2 + 84,
    turfTopY + 150
  );
  ctx.stroke();

  const midY = turfTopY + turfH * 0.66;
  ctx.beginPath();
  ctx.moveTo(cardX + turfSideInset + 2, midY);
  ctx.lineTo(cardX + cardW - turfSideInset - 2, midY);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(cardX + cardW / 2, midY, 118, 56, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cardX + cardW / 2, midY, 4.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 4. Enlarged Starting XI Rows (`1..4`) with Heroic Zoomed Portraits
  const rows: Record<number, ResolvedSquadPlayer[]> = {
    1: [],
    2: [],
    3: [],
    4: [],
  };
  for (const s of gwState.starters) {
    rows[s.player.position.id]?.push(s);
  }

  const pPhotoH = 110;
  const rowTopOffsets = [
    turfTopY + 10,
    turfTopY + 212,
    turfTopY + 414,
    turfTopY + 616,
  ];
  const capMult: 1 | 2 | 3 = gwState.activeChip === "3xc" ? 3 : 2;

  [1, 2, 3, 4].forEach((posId, rIdx) => {
    const list = rows[posId] ?? [];
    if (list.length === 0) return;
    const rowCardW = list.length >= 5 ? 166 : 178;
    const gap = list.length >= 5 ? 16 : 26;
    const totalRowW = list.length * rowCardW + (list.length - 1) * gap;
    const startCenterX = cardX + (cardW - totalRowW) / 2 + rowCardW / 2;

    list.forEach((node, cIdx) => {
      drawPlayerCanvasCard({
        ctx,
        node,
        centerX: startCenterX + cIdx * (rowCardW + gap),
        topY: rowTopOffsets[rIdx]!,
        cardW: rowCardW,
        photoH: pPhotoH,
        isCaptain: gwState.captainId === node.player.id,
        isVice: gwState.viceCaptainId === node.player.id,
        capMult,
        cutout: cutoutMap.get(node.player.id) ?? null,
        crest: crestMap.get(node.player.team.id) ?? null,
        tokens,
        dictionary,
      });
    });
  });

  // 5. Elevated Royal Navy Bench Tray
  const benchTrayX = cardX + 36;
  const benchTrayW = cardW - 72;
  const benchTrayY = turfBotY - 12;
  const benchTrayH = 220;

  ctx.save();
  ctx.globalAlpha = 0.2;
  ctx.fillStyle = tokens.navyDeep;
  drawRoundRect(ctx, benchTrayX, benchTrayY + 6, benchTrayW, benchTrayH, 24);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.globalAlpha = 0.95;
  ctx.fillStyle = tokens.navyDeep;
  drawRoundRect(ctx, benchTrayX, benchTrayY, benchTrayW, benchTrayH, 24);
  ctx.fill();
  ctx.globalAlpha = 0.5;
  ctx.strokeStyle =
    gwState.activeChip === "bboost" ? tokens.pitch : tokens.slate300;
  ctx.lineWidth = gwState.activeChip === "bboost" ? 2.5 : 1.4;
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.font = canvasFont(800, 15, tokens.sansFamily);
  ctx.fillStyle =
    gwState.activeChip === "bboost" ? tokens.pitch : tokens.slate200;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(copy.benchHeading, cardX + cardW / 2, benchTrayY + 21);
  ctx.restore();

  const bCardW = 168;
  const bPhotoH = 92;
  const bGap = 28;
  const bCount = gwState.bench.length;
  if (bCount > 0) {
    const bTotalW = bCount * bCardW + (bCount - 1) * bGap;
    const bStartCenter = cardX + (cardW - bTotalW) / 2 + bCardW / 2;

    gwState.bench.forEach((node, idx) => {
      drawPlayerCanvasCard({
        ctx,
        node,
        centerX: bStartCenter + idx * (bCardW + bGap),
        topY: benchTrayY + 36,
        cardW: bCardW,
        photoH: bPhotoH,
        isCaptain: false,
        isVice: false,
        capMult: 1,
        cutout: cutoutMap.get(node.player.id) ?? null,
        crest: crestMap.get(node.player.team.id) ?? null,
        tokens,
        dictionary,
        onBench: true,
      });
    });
  }

  // 6. Centered Subtle Facebook Page Attribution Footer
  const benchTrayBottom = benchTrayY + benchTrayH;
  const footerCenterY =
    benchTrayBottom + (cardY + cardH - benchTrayBottom) / 2;
  drawFacebookFooter({
    ctx,
    centerX: cardX + cardW / 2,
    centerY: footerCenterY,
    isRtl,
    followLabel: copy.facebookFollowLabel,
    pageName: copy.facebookPageName,
    tokens,
  });

  ctx.restore();

  // Outer card border
  ctx.save();
  ctx.strokeStyle = tokens.slate300;
  ctx.lineWidth = 1.5;
  drawRoundRect(ctx, cardX, cardY, cardW, cardH, 28);
  ctx.stroke();
  ctx.restore();

  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), "image/png", 1);
  });
}

export function SavePlannerImageDialog({
  gwState,
  draftName,
  locale,
}: {
  gwState: ResolvedPlannerGwState;
  draftName: string;
  locale: Locale;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.planner.exportImage;
  const shareLabels = dictionary.fdr.exportImage;

  const [open, setOpen] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [customTitle, setCustomTitle] = useState(draftName);
  const [debouncedTitle, setDebouncedTitle] = useState(draftName);
  const [imageBlob, setImageBlob] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const assetsCacheRef = useRef<PreloadedPitchAssets | null>(null);
  const previewUrlRef = useRef<string | null>(null);
  const renderedTitleRef = useRef<string>(draftName);

  const fileName = `doctorfpl-plan-gw${gwState.gameweekId}.png`;

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      setCustomTitle(draftName);
      setDebouncedTitle(draftName);
    }
    setOpen(nextOpen);
  };

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      setDebouncedTitle(customTitle);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [open, customTitle]);

  useEffect(() => {
    return () => {
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = null;
      }
    };
  }, []);

  const canNativeShare =
    typeof navigator !== "undefined" &&
    typeof navigator.share === "function" &&
    typeof navigator.canShare === "function" &&
    imageBlob !== null &&
    (() => {
      try {
        const file = new File([imageBlob], fileName, { type: "image/png" });
        return navigator.canShare({ files: [file] });
      } catch {
        return false;
      }
    })();

  const canCopyClipboard =
    typeof navigator !== "undefined" &&
    Boolean(navigator.clipboard?.write) &&
    typeof window !== "undefined" &&
    "ClipboardItem" in window;

  useEffect(() => {
    if (!open) return;

    let cancelled = false;

    async function run() {
      const squadKey = buildSquadAssetsKey(gwState);
      const needsPreload =
        !assetsCacheRef.current || assetsCacheRef.current.key !== squadKey;

      if (needsPreload || !previewUrlRef.current) {
        setGenerating(true);
      }
      setCopied(false);

      const assets = needsPreload
        ? await preloadPitchAssets(gwState)
        : assetsCacheRef.current!;

      if (cancelled) return;
      assetsCacheRef.current = assets;

      const blob = await renderPlannerPitchBlob({
        gwState,
        imageTitle: debouncedTitle,
        locale,
        dictionary,
        assets,
      });

      if (cancelled) return;
      setGenerating(false);

      if (!blob) {
        toastError("planner-export", copy.exportError);
        return;
      }

      const nextUrl = URL.createObjectURL(blob);
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
      }
      previewUrlRef.current = nextUrl;
      renderedTitleRef.current = debouncedTitle;
      setImageBlob(blob);
      setPreviewUrl(nextUrl);
    }

    void run();

    return () => {
      cancelled = true;
    };
  }, [open, gwState, debouncedTitle, locale, dictionary, copy.exportError]);

  const ensureLatestBlob = async (): Promise<{
    blob: Blob;
    url: string;
  } | null> => {
    if (
      renderedTitleRef.current === customTitle &&
      imageBlob &&
      previewUrlRef.current
    ) {
      return { blob: imageBlob, url: previewUrlRef.current };
    }

    const squadKey = buildSquadAssetsKey(gwState);
    const assets =
      assetsCacheRef.current && assetsCacheRef.current.key === squadKey
        ? assetsCacheRef.current
        : await preloadPitchAssets(gwState);
    assetsCacheRef.current = assets;

    const blob = await renderPlannerPitchBlob({
      gwState,
      imageTitle: customTitle,
      locale,
      dictionary,
      assets,
    });
    if (!blob) return null;

    const nextUrl = URL.createObjectURL(blob);
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
    }
    previewUrlRef.current = nextUrl;
    renderedTitleRef.current = customTitle;
    setImageBlob(blob);
    setPreviewUrl(nextUrl);
    return { blob, url: nextUrl };
  };

  const handleDownload = async () => {
    const latest = await ensureLatestBlob();
    if (!latest) return;
    const link = document.createElement("a");
    link.href = latest.url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    toastSuccess("planner-export-dl", copy.downloadedToast);
  };

  const handleShare = async () => {
    const latest = await ensureLatestBlob();
    if (!latest) return;
    try {
      const file = new File([latest.blob], fileName, { type: "image/png" });
      await navigator.share({ files: [file], title: copy.modalTitle });
    } catch {
      // User dismissed native share sheet
    }
  };

  const handleCopy = async () => {
    if (!canCopyClipboard) return;
    const latest = await ensureLatestBlob();
    if (!latest) return;
    try {
      await navigator.clipboard.write([
        new ClipboardItem({ "image/png": latest.blob }),
      ]);
      setCopied(true);
      toastSuccess("planner-export-copy", copy.copiedToast);
    } catch {
      toastError("planner-export-copy-err", copy.exportError);
    }
  };

  return (
    <>
      <button
        type="button"
        title={copy.trigger}
        aria-label={copy.trigger}
        onClick={() => handleOpenChange(true)}
        className="btn-save-image inline-flex size-9 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl text-xs font-extrabold whitespace-nowrap focus-visible:ring-2 focus-visible:ring-white/80 focus-visible:outline-none sm:w-auto sm:px-3"
      >
        <ImageDown aria-hidden="true" className="size-4 shrink-0 text-pitch" />
        <span className="hidden sm:inline">{copy.trigger}</span>
      </button>

      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent className="grid-cols-1 overflow-x-hidden rounded-3xl sm:max-w-lg">
          <DialogHeader className="sr-only">
            <DialogTitle>{copy.modalTitle}</DialogTitle>
            <DialogDescription>{copy.modalTitle}</DialogDescription>
          </DialogHeader>

          <div className="flex flex-col items-center gap-3 pt-1">
            <div className="w-full space-y-1">
              <label
                htmlFor="planner-export-title"
                className="block text-xs font-extrabold text-navy"
              >
                {copy.titleInputLabel}
              </label>
              <Input
                id="planner-export-title"
                type="text"
                maxLength={48}
                value={customTitle}
                onChange={(e) => setCustomTitle(e.target.value)}
                placeholder={copy.titleInputPlaceholder}
                className="h-9 rounded-xl font-bold text-navy"
              />
            </div>

            {generating || !previewUrl ? (
              <div className="flex min-h-72 w-full flex-col items-center justify-center gap-3 rounded-2xl border border-border bg-slate-50 p-8">
                <Spinner className="size-7 text-pitch-strong" />
                <p className="text-xs font-semibold text-muted-foreground">
                  {copy.generating}
                </p>
              </div>
            ) : (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={previewUrl}
                alt={format(copy.previewAlt, { gw: gwState.gameweekId })}
                className="max-h-[58dvh] w-auto rounded-2xl border border-border object-contain shadow-md"
              />
            )}

            <div className="flex w-full flex-wrap items-center justify-center gap-2">
              <Button
                type="button"
                variant="pitch"
                disabled={generating || !previewUrl}
                onClick={() => void handleDownload()}
                className="min-h-10 flex-1"
              >
                <Download aria-hidden="true" className="size-4" />
                <span>{shareLabels.downloadPng}</span>
              </Button>

              {canNativeShare ? (
                <Button
                  type="button"
                  variant="default"
                  disabled={generating || !imageBlob}
                  onClick={() => void handleShare()}
                  className="min-h-10 flex-1"
                >
                  <Share2 aria-hidden="true" className="size-4" />
                  <span>{shareLabels.shareNative}</span>
                </Button>
              ) : canCopyClipboard ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={generating || !imageBlob}
                  onClick={() => void handleCopy()}
                  className="min-h-10 flex-1"
                >
                  {copied ? (
                    <Check aria-hidden="true" className="size-4 text-pitch-strong" />
                  ) : (
                    <Copy aria-hidden="true" className="size-4" />
                  )}
                  <span>{shareLabels.copyImage}</span>
                </Button>
              ) : null}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
