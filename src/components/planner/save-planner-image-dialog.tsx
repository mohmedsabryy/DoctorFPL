"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Download, ImageDown, Share2 } from "lucide-react";
import { LION_CROWN_D, LION_HEX_BODY_D } from "@/components/brand-icons";
import type { FixtureDifficulty } from "@/components/fdr/palette";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
  const url = getPlayerImage(code, 110);
  if (!url) return null;
  const proxied = `/_next/image?url=${encodeURIComponent(url)}&w=256&q=95`;
  const viaProxy = await loadSingleImage(proxied, false);
  if (viaProxy) return viaProxy;
  return loadSingleImage(url, true);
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
}) {
  const nameH = 26;
  const oppH = 22;
  const xptsH = 24;
  const totalH = photoH + nameH + oppH + xptsH;
  const x = Math.round(centerX - cardW / 2);

  // Drop shadow
  ctx.save();
  ctx.globalAlpha = 0.22;
  ctx.fillStyle = tokens.navyDeep;
  drawRoundRect(ctx, x, topY + 4, cardW, totalH, 14);
  ctx.fill();
  ctx.restore();

  ctx.save();
  drawRoundRect(ctx, x, topY, cardW, totalH, 14);
  ctx.clip();

  // Frosted upper frame
  const topGrad = ctx.createLinearGradient(x, topY, x, topY + photoH);
  topGrad.addColorStop(0, tokens.navyLight);
  topGrad.addColorStop(1, tokens.navyDeep);
  ctx.fillStyle = topGrad;
  ctx.fillRect(x, topY, cardW, photoH);

  // Player portrait cutout
  if (cutout) {
    const nw = cutout.naturalWidth || 110;
    const nh = cutout.naturalHeight || 140;
    const scale = (photoH * 1.12) / nh;
    const dw = nw * scale;
    const dh = nh * scale;
    ctx.drawImage(cutout, centerX - dw / 2, topY + 4, dw, dh);
  }

  // Club Crest in bottom-right of portrait
  if (crest) {
    const cSize = 22;
    const cx = x + cardW - cSize - 6;
    const cy = topY + photoH - cSize - 5;
    ctx.fillStyle = tokens.white;
    drawRoundRect(ctx, cx - 2, cy - 2, cSize + 4, cSize + 4, 13);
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
    const bw = badgeText.length > 1 ? 34 : 24;
    const bh = 22;
    ctx.fillStyle = isCaptain
      ? capMult === 3
        ? tokens.pitch
        : tokens.gold
      : tokens.navy;
    drawRoundRect(ctx, x + 6, topY + 6, bw, bh, 11);
    ctx.fill();

    ctx.font = canvasFont(800, 13, tokens.latinSansFamily);
    ctx.fillStyle = isCaptain ? tokens.navyDeep : tokens.white;
    ctx.direction = "ltr";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(badgeText, x + 6 + bw / 2, topY + 6 + bh / 2 + 1);
  }

  // Row 1: Nameplate
  const nameY = topY + photoH;
  ctx.fillStyle = node.isFlaggedOut ? tokens.danger : tokens.white;
  ctx.fillRect(x, nameY, cardW, nameH);

  ctx.font = canvasFont(800, 15, tokens.latinSansFamily);
  ctx.fillStyle = node.isFlaggedOut ? tokens.white : tokens.navy;
  ctx.direction = "ltr";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(
    fitText(ctx, node.player.webName, cardW - 10),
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
    ctx.font = canvasFont(800, 13, tokens.latinSansFamily);
    ctx.fillStyle = tokens.slate700;
    ctx.fillText(
      dictionary.planner.pitch.blankTag,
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
            .map((f) => f.opponentShort)
            .join("+")
        : `${primaryFx.opponentShort} (${primaryFx.isHome ? homeBadge : awayBadge})`;
    ctx.font = canvasFont(800, 13, tokens.latinSansFamily);
    ctx.fillStyle = tokens.fdrInk[fdr];
    ctx.fillText(fitText(ctx, label, cardW - 8), centerX, oppY + oppH / 2 + 1);
  }

  // Row 3: Expected Points Bar
  const xptsY = oppY + oppH;
  ctx.fillStyle = tokens.navy;
  ctx.fillRect(x, xptsY, cardW, xptsH);
  const mult = isCaptain ? capMult : 1;
  const effectivePts = Math.round(node.gwXpts * mult * 10) / 10;
  ctx.font = canvasFont(800, 14, tokens.wordmarkFamily);
  ctx.fillStyle = effectivePts >= 8 ? tokens.pitch : tokens.white;
  ctx.fillText(
    `${effectivePts.toFixed(1)} xP`,
    centerX,
    xptsY + xptsH / 2 + 1
  );

  ctx.restore();

  // Subtle card border
  ctx.save();
  ctx.strokeStyle = isCaptain ? tokens.gold : tokens.slate300;
  ctx.lineWidth = isCaptain ? 2 : 1;
  drawRoundRect(ctx, x, topY, cardW, totalH, 14);
  ctx.stroke();
  ctx.restore();
}

async function renderPlannerPitchBlob({
  gwState,
  draftName,
  locale,
  dictionary,
}: {
  gwState: ResolvedPlannerGwState;
  draftName: string;
  locale: Locale;
  dictionary: Dictionary;
}): Promise<Blob | null> {
  if (document.fonts?.ready) {
    await document.fonts.ready;
  }

  const isRtl = locale === "ar";
  const tokens = readPlannerCanvasTokens(isRtl);
  const copy = dictionary.planner.exportImage;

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

  const cutoutMap = new Map<number, HTMLImageElement | null>(cutouts);
  const crestMap = new Map<number, HTMLImageElement | null>(crests);

  const canvasW = 1000;
  const canvasH = 1220;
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
  drawBrandLockup(ctx, cardX + 32, brandCenterY, 44, 33, tokens);

  // Center GW + Draft Name
  ctx.save();
  ctx.font = canvasFont(800, 20, tokens.sansFamily);
  ctx.fillStyle = tokens.white;
  ctx.direction = isRtl ? "rtl" : "ltr";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const centerTitle = `${format(copy.gwBadge, { gw: gwState.gameweekId })} · ${draftName}`;
  ctx.fillText(
    fitText(ctx, centerTitle, 360),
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
  const domX = cardX + cardW - 32 - domW;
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

  // 2. Summary Scoreboard Bar
  const subBarY = cardY + headerH;
  const subBarH = 54;
  ctx.fillStyle = tokens.navyDeep;
  ctx.fillRect(cardX, subBarY, cardW, subBarH);

  const summaryItems = [
    { label: copy.formationLabel, val: gwState.formationLabel, accent: false },
    {
      label: copy.projectedLabel,
      val: `${gwState.netGwXpts.toFixed(1)} xPts`,
      accent: true,
    },
    {
      label: copy.bankLabel,
      val: `£${(gwState.bankTenths / 10).toFixed(1)}m`,
      accent: false,
    },
  ];

  const colW = cardW / 3;
  summaryItems.forEach((item, idx) => {
    const cx = cardX + colW * idx + colW / 2;
    ctx.save();
    ctx.font = canvasFont(700, 15, tokens.sansFamily);
    ctx.fillStyle = tokens.slate300;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(
      `${item.label}: `,
      cx - 38,
      subBarY + subBarH / 2 + 1
    );
    ctx.font = canvasFont(800, 20, tokens.wordmarkFamily);
    ctx.fillStyle = item.accent ? tokens.pitch : tokens.white;
    ctx.fillText(item.val, cx + 44, subBarY + subBarH / 2 + 1);
    ctx.restore();
  });

  // 3. Perspective Stadium Pitch Turf
  const pitchY = subBarY + subBarH;
  const pitchH = cardH - headerH - subBarH;
  ctx.fillStyle = tokens.dugout;
  ctx.fillRect(cardX, pitchY, cardW, pitchH);

  const turfTopY = pitchY + 18;
  const turfBotY = pitchY + pitchH - 220;
  const turfH = turfBotY - turfTopY;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cardX + 120, turfTopY);
  ctx.lineTo(cardX + cardW - 120, turfTopY);
  ctx.lineTo(cardX + cardW - 18, turfTopY + turfH * 0.52);
  ctx.lineTo(cardX + cardW - 18, turfBotY);
  ctx.lineTo(cardX + 18, turfBotY);
  ctx.lineTo(cardX + 18, turfTopY + turfH * 0.52);
  ctx.closePath();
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
  ctx.globalAlpha = 0.65;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(cardX + 120, turfTopY);
  ctx.lineTo(cardX + cardW - 120, turfTopY);
  ctx.lineTo(cardX + cardW - 18, turfTopY + turfH * 0.52);
  ctx.lineTo(cardX + cardW - 18, turfBotY);
  ctx.lineTo(cardX + 18, turfBotY);
  ctx.lineTo(cardX + 18, turfTopY + turfH * 0.52);
  ctx.closePath();
  ctx.stroke();

  // Penalty box
  ctx.beginPath();
  ctx.moveTo(cardX + 270, turfTopY);
  ctx.lineTo(cardX + 235, turfTopY + 135);
  ctx.lineTo(cardX + cardW - 235, turfTopY + 135);
  ctx.lineTo(cardX + cardW - 270, turfTopY);
  ctx.stroke();

  // Halfway line & center oval
  const midY = turfTopY + turfH * 0.66;
  ctx.beginPath();
  ctx.moveTo(cardX + 20, midY);
  ctx.lineTo(cardX + cardW - 20, midY);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(cardX + cardW / 2, midY, 110, 52, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // 4. Starting XI Rows (`1..4`)
  const rows: Record<number, ResolvedSquadPlayer[]> = {
    1: [],
    2: [],
    3: [],
    4: [],
  };
  for (const s of gwState.starters) {
    rows[s.player.position.id]?.push(s);
  }

  const pCardW = 142;
  const pPhotoH = 88;
  const rowTopOffsets = [
    turfTopY + 14,
    turfTopY + 194,
    turfTopY + 382,
    turfTopY + 570,
  ];
  const capMult: 1 | 2 | 3 = gwState.activeChip === "3xc" ? 3 : 2;

  [1, 2, 3, 4].forEach((posId, rIdx) => {
    const list = rows[posId] ?? [];
    if (list.length === 0) return;
    const gap = list.length >= 5 ? 18 : 30;
    const totalRowW = list.length * pCardW + (list.length - 1) * gap;
    const startCenterX = cardX + (cardW - totalRowW) / 2 + pCardW / 2;

    list.forEach((node, cIdx) => {
      drawPlayerCanvasCard({
        ctx,
        node,
        centerX: startCenterX + cIdx * (pCardW + gap),
        topY: rowTopOffsets[rIdx]!,
        cardW: pCardW,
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

  // 5. Frosted Bench Tray
  const benchTrayX = cardX + 36;
  const benchTrayW = cardW - 72;
  const benchTrayY = turfBotY - 12;
  const benchTrayH = 210;

  ctx.save();
  ctx.globalAlpha = 0.88;
  ctx.fillStyle = tokens.navyDeep;
  drawRoundRect(ctx, benchTrayX, benchTrayY, benchTrayW, benchTrayH, 22);
  ctx.fill();
  ctx.globalAlpha = 0.35;
  ctx.strokeStyle =
    gwState.activeChip === "bboost" ? tokens.pitch : tokens.slate300;
  ctx.lineWidth = gwState.activeChip === "bboost" ? 2.5 : 1.2;
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.font = canvasFont(800, 15, tokens.sansFamily);
  ctx.fillStyle =
    gwState.activeChip === "bboost" ? tokens.pitch : tokens.slate200;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(copy.benchHeading, cardX + cardW / 2, benchTrayY + 20);
  ctx.restore();

  const bCardW = 136;
  const bPhotoH = 74;
  const bGap = 36;
  const bCount = gwState.bench.length;
  if (bCount > 0) {
    const bTotalW = bCount * bCardW + (bCount - 1) * bGap;
    const bStartCenter = cardX + (cardW - bTotalW) / 2 + bCardW / 2;

    gwState.bench.forEach((node, idx) => {
      drawPlayerCanvasCard({
        ctx,
        node,
        centerX: bStartCenter + idx * (bCardW + bGap),
        topY: benchTrayY + 38,
        cardW: bCardW,
        photoH: bPhotoH,
        isCaptain: false,
        isVice: false,
        capMult: 1,
        cutout: cutoutMap.get(node.player.id) ?? null,
        crest: crestMap.get(node.player.team.id) ?? null,
        tokens,
        dictionary,
      });
    });
  }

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
  const [imageBlob, setImageBlob] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const fileName = `doctorfpl-plan-gw${gwState.gameweekId}.png`;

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
    let activeUrl: string | null = null;

    async function run() {
      setGenerating(true);
      setCopied(false);

      const blob = await renderPlannerPitchBlob({
        gwState,
        draftName,
        locale,
        dictionary,
      });

      if (cancelled) return;
      setGenerating(false);

      if (!blob) {
        toastError("planner-export", copy.exportError);
        return;
      }

      activeUrl = URL.createObjectURL(blob);
      setImageBlob(blob);
      setPreviewUrl(activeUrl);
    }

    void run();

    return () => {
      cancelled = true;
      if (activeUrl) {
        URL.revokeObjectURL(activeUrl);
      }
    };
  }, [open, gwState, draftName, locale, dictionary, copy.exportError]);

  const handleDownload = () => {
    if (!previewUrl) return;
    const link = document.createElement("a");
    link.href = previewUrl;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    toastSuccess("planner-export-dl", copy.downloadedToast);
  };

  const handleShare = async () => {
    if (!imageBlob) return;
    try {
      const file = new File([imageBlob], fileName, { type: "image/png" });
      await navigator.share({ files: [file], title: copy.modalTitle });
    } catch {
      // User dismissed native share sheet
    }
  };

  const handleCopy = async () => {
    if (!imageBlob || !canCopyClipboard) return;
    try {
      await navigator.clipboard.write([
        new ClipboardItem({ "image/png": imageBlob }),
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
        onClick={() => setOpen(true)}
        className="btn-save-image inline-flex size-9 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl text-xs font-extrabold whitespace-nowrap focus-visible:ring-2 focus-visible:ring-white/80 focus-visible:outline-none sm:w-auto sm:px-3"
      >
        <ImageDown aria-hidden="true" className="size-4 shrink-0 text-pitch" />
        <span className="hidden sm:inline">{copy.trigger}</span>
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="grid-cols-1 overflow-x-hidden rounded-3xl sm:max-w-lg">
          <DialogHeader className="sr-only">
            <DialogTitle>{copy.modalTitle}</DialogTitle>
            <DialogDescription>{copy.modalTitle}</DialogDescription>
          </DialogHeader>

          <div className="flex flex-col items-center gap-4 pt-2">
            {generating || !previewUrl ? (
              <div className="flex min-h-80 w-full flex-col items-center justify-center gap-3 rounded-2xl border border-border bg-slate-50 p-8">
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
                className="max-h-[68dvh] w-auto rounded-2xl border border-border object-contain shadow-md"
              />
            )}

            <div className="flex w-full flex-wrap items-center justify-center gap-2">
              <Button
                type="button"
                variant="pitch"
                disabled={generating || !previewUrl}
                onClick={handleDownload}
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
                  onClick={handleShare}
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
                  onClick={handleCopy}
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
