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
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { dirFor, type Locale } from "@/i18n/config";
import { format, getDictionary, type Dictionary } from "@/i18n/dictionaries";
import { clubDisplayName } from "@/lib/club-name";
import type {
  FdrClubRow,
  FdrGameweekDto,
  FdrMode,
  FdrSort,
} from "@/lib/fdr-model";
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

async function loadClubCrestImage(
  code: number
): Promise<HTMLImageElement | null> {
  const url = getTeamBadge(code);
  if (!url) return null;
  const proxied = `/_next/image?url=${encodeURIComponent(url)}&w=128&q=95`;
  const viaProxy = await loadSingleImage(proxied, false);
  if (viaProxy) return viaProxy;
  return loadSingleImage(url, true);
}

function drawContainedImage(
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
  const dx = boxX + (boxSize - drawW) / 2;
  const dy = boxY + (boxSize - drawH) / 2;
  ctx.drawImage(img, dx, dy, drawW, drawH);
}

type FdrCanvasTokens = {
  navyDeep: string;
  navy: string;
  navyLight: string;
  fplViolet: string;
  pitch: string;
  pitchStrong: string;
  pitchSoft: string;
  skyBright: string;
  white: string;
  canvas: string;
  slate50: string;
  slate100: string;
  slate200: string;
  slate300: string;
  slate500: string;
  fdrBg: Record<FixtureDifficulty, string>;
  fdrInk: Record<FixtureDifficulty, string>;
  headingFamily: string;
  wordmarkFamily: string;
  sansFamily: string;
  latinSansFamily: string;
};

function readFdrCanvasTokens(isRtl: boolean): FdrCanvasTokens {
  const root = getComputedStyle(document.documentElement);
  const body = getComputedStyle(document.body);
  const token = (name: string) => root.getPropertyValue(name).trim();

  const arabicHeading = body.getPropertyValue("--font-arabic-heading").trim();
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
    pitchStrong: token("--color-pitch-strong"),
    pitchSoft: token("--color-pitch-soft"),
    skyBright: token("--color-sky-bright"),
    white,
    canvas: token("--color-canvas"),
    slate50: token("--color-slate-50"),
    slate100: token("--color-slate-100"),
    slate200: token("--color-slate-200"),
    slate300: token("--color-slate-300"),
    slate500: token("--color-slate-500"),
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
    headingFamily: isRtl
      ? `${arabicHeading || "sans-serif"}, sans-serif`
      : `${latinHeading || "sans-serif"}, sans-serif`,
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
  tokens: FdrCanvasTokens,
  tone: "light" | "dark"
): number {
  const bodyColor = tone === "light" ? tokens.white : tokens.navy;
  const markW = drawLionMark(
    ctx,
    leftX,
    centerY - markHeight / 2,
    markHeight,
    tokens.pitch,
    bodyColor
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
  ctx.fillStyle = bodyColor;
  ctx.fillText(wordDoctor, textX, centerY + 1);
  const doctorW = ctx.measureText(wordDoctor).width;

  ctx.fillStyle = tone === "light" ? tokens.pitch : tokens.pitchStrong;
  ctx.fillText(wordFpl, textX + doctorW + Math.round(fontSize * 0.22), centerY + 1);
  const fplW = ctx.measureText(wordFpl).width;
  ctx.restore();

  return (
    markW +
    Math.round(markHeight * 0.25) +
    doctorW +
    Math.round(fontSize * 0.22) +
    fplW
  );
}

async function renderFdrMatrixBlob({
  rows,
  windowGameweeks,
  defaultOpenGwId,
  mode,
  sort,
  isFilteredClubs,
  locale,
  dictionary,
}: {
  rows: readonly FdrClubRow[];
  windowGameweeks: readonly FdrGameweekDto[];
  defaultOpenGwId: number;
  mode: FdrMode;
  sort: FdrSort;
  isFilteredClubs: boolean;
  locale: Locale;
  dictionary: Dictionary;
}): Promise<Blob | null> {
  if (rows.length === 0 || windowGameweeks.length === 0) return null;

  if (document.fonts?.ready) {
    await document.fonts.ready;
  }

  const isRtl = locale === "ar";
  const tokens = readFdrCanvasTokens(isRtl);
  const copy = dictionary.fdr;

  // Load all visible club crests in parallel
  const crestEntries = await Promise.all(
    rows.map(async (r) => [r.team.id, await loadClubCrestImage(r.team.code)] as const)
  );
  const crestMap = new Map<number, HTMLImageElement | null>(crestEntries);

  // Dynamic Canvas Layout Math
  const outerPad = 32;
  const clubColW = 286;
  const gwCount = windowGameweeks.length;
  const minMatrixBodyW = 940;
  const baseGwColW = gwCount <= 8 ? 136 : gwCount <= 12 ? 116 : 104;
  const gwColW = Math.max(
    baseGwColW,
    Math.floor(minMatrixBodyW / Math.max(1, gwCount))
  );

  const tableW = clubColW + gwCount * gwColW;
  const cardW = tableW;
  const canvasW = cardW + outerPad * 2;

  const headerH = 188;
  const tableHeadH = 50;
  const footerH = 82;

  const rowHeights = rows.map((row) => {
    const maxFixtures = row.cells.reduce(
      (max, c) => Math.max(max, c.fixtures.length),
      1
    );
    if (maxFixtures <= 1) return 56;
    return maxFixtures * 36 + (maxFixtures - 1) * 6 + 14;
  });
  const totalRowsH = rowHeights.reduce((sum, h) => sum + h, 0);

  const cardH = headerH + tableHeadH + totalRowsH + footerH;
  const canvasH = cardH + outerPad * 2;

  const dpr = 2;
  const canvas = document.createElement("canvas");
  canvas.width = canvasW * dpr;
  canvas.height = canvasH * dpr;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.scale(dpr, dpr);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  // 1. Studio Canvas Backdrop
  const bgGrad = ctx.createLinearGradient(0, 0, 0, canvasH);
  bgGrad.addColorStop(0, tokens.canvas);
  bgGrad.addColorStop(1, tokens.slate100);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, canvasW, canvasH);

  const cardX = outerPad;
  const cardY = outerPad;
  const cardRadius = 28;

  // Card Elevation Shadow
  ctx.save();
  ctx.globalAlpha = 0.09;
  ctx.fillStyle = tokens.navyDeep;
  drawRoundRect(ctx, cardX, cardY + 10, cardW, cardH, cardRadius);
  ctx.fill();
  ctx.restore();

  // Clip Rounded Card
  ctx.save();
  drawRoundRect(ctx, cardX, cardY, cardW, cardH, cardRadius);
  ctx.clip();

  ctx.fillStyle = tokens.white;
  ctx.fillRect(cardX, cardY, cardW, cardH);

  // 2. Top Royal Broadcast Navy Header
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

  // Ambient Broadcast Glows
  const glowX = isRtl ? cardX + 160 : cardX + cardW - 160;
  const violetGlow = ctx.createRadialGradient(
    glowX,
    cardY + 20,
    12,
    glowX,
    cardY + 20,
    420
  );
  violetGlow.addColorStop(0, tokens.fplViolet);
  violetGlow.addColorStop(1, "transparent");
  ctx.save();
  ctx.globalAlpha = 0.16;
  ctx.fillStyle = violetGlow;
  ctx.fillRect(cardX, cardY, cardW, headerH);
  ctx.restore();

  // Stepped Zigzag Ribbons
  const ribbonGrad = ctx.createLinearGradient(
    cardX,
    cardY,
    cardX + 60,
    cardY + headerH
  );
  ribbonGrad.addColorStop(0, tokens.skyBright);
  ribbonGrad.addColorStop(0.55, tokens.fplViolet);
  ribbonGrad.addColorStop(1, "transparent");

  const ribbonCount = Math.ceil(cardW / 210) + 1;
  for (let i = 0; i < ribbonCount; i += 1) {
    const bx = cardX - 60 + i * 210;
    const bandW = 90;
    const notch = 38;
    const slope = 0.55;
    const ratio = i % 2 === 0 ? 0.46 : 0.56;
    const stepY = cardY + headerH * ratio;
    const dx1 = (stepY - cardY) * slope;
    const dxTotal = headerH * slope - notch;

    ctx.save();
    ctx.globalAlpha = 0.026;
    ctx.fillStyle = ribbonGrad;
    ctx.beginPath();
    ctx.moveTo(bx, cardY);
    ctx.lineTo(bx + bandW, cardY);
    ctx.lineTo(bx + bandW + dx1, stepY);
    ctx.lineTo(bx + bandW + dx1 - notch, stepY);
    ctx.lineTo(bx + bandW + dxTotal, cardY + headerH);
    ctx.lineTo(bx + dxTotal, cardY + headerH);
    ctx.lineTo(bx + dx1 - notch, stepY);
    ctx.lineTo(bx + dx1, stepY);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Top 6px Electric Accent Strip
  const stripGrad = ctx.createLinearGradient(cardX, 0, cardX + cardW, 0);
  stripGrad.addColorStop(0, tokens.pitch);
  stripGrad.addColorStop(0.52, tokens.skyBright);
  stripGrad.addColorStop(1, tokens.fplViolet);
  ctx.fillStyle = stripGrad;
  ctx.fillRect(cardX, cardY, cardW, 6);
  ctx.restore();

  const headerPadX = 38;
  const headerInnerX = cardX + headerPadX;
  const headerInnerW = cardW - headerPadX * 2;

  // Brand Row (y = cardY + 52)
  const brandCenterY = cardY + 52;
  ctx.save();
  ctx.font = canvasFont(800, 34, tokens.wordmarkFamily);
  // Measure brand width cleanly
  const approxLockupW = 248;
  const lockupLeftX = isRtl
    ? headerInnerX + headerInnerW - approxLockupW
    : headerInnerX;
  ctx.restore();
  drawBrandLockup(ctx, lockupLeftX, brandCenterY, 48, 34, tokens, "light");

  // Opposite Corner Domain Pill (`doctorfpl.com`)
  // i18n-exempt: canonical platform domain
  const domainLabel = "doctorfpl.com";
  ctx.save();
  ctx.font = canvasFont(800, 20, tokens.latinSansFamily);
  const domainTextW = ctx.measureText(domainLabel).width;
  const domainPillW = domainTextW + 36;
  const domainPillH = 38;
  const domainPillX = isRtl
    ? headerInnerX
    : headerInnerX + headerInnerW - domainPillW;
  const domainPillY = brandCenterY - domainPillH / 2;

  ctx.globalAlpha = 0.14;
  ctx.fillStyle = tokens.pitch;
  drawRoundRect(ctx, domainPillX, domainPillY, domainPillW, domainPillH, 19);
  ctx.fill();
  ctx.globalAlpha = 0.45;
  ctx.strokeStyle = tokens.pitch;
  ctx.lineWidth = 1.25;
  ctx.stroke();

  ctx.globalAlpha = 1;
  ctx.fillStyle = tokens.pitch;
  ctx.direction = "ltr";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(domainLabel, domainPillX + domainPillW / 2, brandCenterY + 1);
  ctx.restore();

  // Hairline Divider inside Header
  ctx.save();
  ctx.globalAlpha = 0.12;
  ctx.fillStyle = tokens.white;
  ctx.fillRect(headerInnerX, cardY + 94, headerInnerW, 1.25);
  ctx.restore();

  // Title + Context Pills Row (y = cardY + 142)
  const titleCenterY = cardY + 142;
  const firstGw = windowGameweeks[0]?.id ?? defaultOpenGwId;
  const lastGw = windowGameweeks[windowGameweeks.length - 1]?.id ?? firstGw;
  const windowText =
    firstGw === lastGw
      ? format(copy.windowSingleBadge, { gw: firstGw })
      : format(copy.windowBadge, { from: firstGw, to: lastGw });

  const modeLabel =
    mode === "attack"
      ? copy.modes.attack
      : mode === "defence"
        ? copy.modes.defence
        : copy.modes.overall;
  const sortLabel =
    sort === "hardest"
      ? copy.sort.hardest
      : sort === "alpha"
        ? copy.sort.alpha
        : copy.sort.easiest;

  ctx.save();
  ctx.font = canvasFont(800, 36, tokens.headingFamily);
  ctx.fillStyle = tokens.white;
  ctx.direction = isRtl ? "rtl" : "ltr";
  ctx.textAlign = isRtl ? "right" : "left";
  ctx.textBaseline = "middle";
  const titleX = isRtl ? headerInnerX + headerInnerW : headerInnerX;
  ctx.fillText(copy.title, titleX, titleCenterY);
  ctx.restore();

  // Context Chips on opposite side of Title
  const chipLabels: Array<{ text: string; accent: boolean }> = [
    { text: windowText, accent: true },
    { text: `${modeLabel} · ${sortLabel}`, accent: false },
  ];
  if (isFilteredClubs) {
    chipLabels.push({
      text: format(copy.exportImage.clubsFilteredBadge, { count: rows.length }),
      accent: false,
    });
  }

  ctx.save();
  ctx.font = canvasFont(700, 18, tokens.sansFamily);
  let cursorChipX = isRtl ? headerInnerX : headerInnerX + headerInnerW;

  const orderedChips = isRtl ? chipLabels : [...chipLabels].reverse();
  for (const chip of orderedChips) {
    const textW = ctx.measureText(chip.text).width;
    const pillW = textW + 28;
    const pillH = 36;
    const pillX = isRtl ? cursorChipX : cursorChipX - pillW;
    const pillY = titleCenterY - pillH / 2;

    if (chip.accent) {
      ctx.fillStyle = tokens.pitch;
      drawRoundRect(ctx, pillX, pillY, pillW, pillH, 18);
      ctx.fill();
      ctx.fillStyle = tokens.navyDeep;
    } else {
      ctx.save();
      ctx.globalAlpha = 0.14;
      ctx.fillStyle = tokens.white;
      drawRoundRect(ctx, pillX, pillY, pillW, pillH, 18);
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = tokens.white;
    }

    ctx.direction = isRtl ? "rtl" : "ltr";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(chip.text, pillX + pillW / 2, titleCenterY + 1);

    cursorChipX = isRtl ? cursorChipX + pillW + 10 : cursorChipX - pillW - 10;
  }
  ctx.restore();

  // 3. Table Column Header Bar
  const tableTopY = cardY + headerH;
  ctx.fillStyle = tokens.navy;
  ctx.fillRect(cardX, tableTopY, cardW, tableHeadH);

  // Bottom border on thead
  ctx.save();
  ctx.globalAlpha = 0.16;
  ctx.fillStyle = tokens.white;
  ctx.fillRect(cardX, tableTopY + tableHeadH - 1, cardW, 1);
  ctx.restore();

  const clubColX = isRtl ? cardX + cardW - clubColW : cardX;

  const gwColX = (colIndex: number): number => {
    if (isRtl) {
      return clubColX - (colIndex + 1) * gwColW;
    }
    return cardX + clubColW + colIndex * gwColW;
  };

  // Club Column Header Label
  ctx.save();
  ctx.font = canvasFont(800, 18, tokens.sansFamily);
  ctx.fillStyle = tokens.white;
  ctx.direction = isRtl ? "rtl" : "ltr";
  ctx.textAlign = isRtl ? "right" : "left";
  ctx.textBaseline = "middle";
  const clubHeaderTextX = isRtl
    ? clubColX + clubColW - 24
    : clubColX + 24;
  ctx.fillText(copy.table.clubColumn, clubHeaderTextX, tableTopY + tableHeadH / 2);
  ctx.restore();

  // Club column separator in header
  ctx.save();
  ctx.globalAlpha = 0.14;
  ctx.fillStyle = tokens.white;
  const clubDividerX = isRtl ? clubColX : clubColX + clubColW;
  ctx.fillRect(clubDividerX, tableTopY, 1, tableHeadH);
  ctx.restore();

  // Gameweek Column Headers
  windowGameweeks.forEach((gw, idx) => {
    const colX = gwColX(idx);
    const isOpenGw = gw.id === defaultOpenGwId;

    if (isOpenGw) {
      ctx.fillStyle = tokens.navyLight;
      ctx.fillRect(colX, tableTopY, gwColW, tableHeadH);
    }

    ctx.save();
    ctx.font = canvasFont(800, 17, tokens.sansFamily);
    ctx.fillStyle = isOpenGw ? tokens.pitch : tokens.white;
    ctx.direction = isRtl ? "rtl" : "ltr";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const gwLabel = format(copy.gwColumn, { gw: gw.id });
    ctx.fillText(
      fitText(ctx, gwLabel, gwColW - 10),
      colX + gwColW / 2,
      tableTopY + tableHeadH / 2
    );
    ctx.restore();
  });

  // 4. Matrix Club & Fixture Rows
  let currentRowY = tableTopY + tableHeadH;

  rows.forEach((row, rowIndex) => {
    const rowH = rowHeights[rowIndex] ?? 56;
    const isEven = rowIndex % 2 === 1;

    ctx.fillStyle = isEven ? tokens.slate50 : tokens.white;
    ctx.fillRect(cardX, currentRowY, cardW, rowH);

    // Row bottom divider
    ctx.fillStyle = tokens.slate200;
    ctx.fillRect(cardX, currentRowY + rowH - 1, cardW, 1);

    // Club divider
    ctx.fillStyle = tokens.slate200;
    ctx.fillRect(clubDividerX, currentRowY, 1, rowH);

    // Club Cell Contents: [Ease Rank] + [Crest] + [Club Name]
    const rowMidY = currentRowY + rowH / 2;
    const rankBoxSize = 28;
    const crestSize = 34;
    const padInline = 20;

    const isTopThree = row.scheduleRank <= 3;
    const rankX = isRtl
      ? clubColX + clubColW - padInline - rankBoxSize
      : clubColX + padInline;
    const rankY = rowMidY - rankBoxSize / 2;

    ctx.fillStyle = isTopThree ? tokens.pitchSoft : tokens.slate100;
    drawRoundRect(ctx, rankX, rankY, rankBoxSize, rankBoxSize, 8);
    ctx.fill();

    ctx.save();
    ctx.font = canvasFont(800, 15, tokens.latinSansFamily);
    ctx.fillStyle = isTopThree ? tokens.pitchStrong : tokens.slate500;
    ctx.direction = "ltr";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(
      String(row.scheduleRank),
      rankX + rankBoxSize / 2,
      rowMidY + 1
    );
    ctx.restore();

    const crestX = isRtl
      ? rankX - 12 - crestSize
      : rankX + rankBoxSize + 12;
    const crestY = rowMidY - crestSize / 2;
    const crestImg = crestMap.get(row.team.id) ?? null;

    if (crestImg) {
      drawContainedImage(ctx, crestImg, crestX, crestY, crestSize);
    } else {
      ctx.fillStyle = tokens.slate200;
      drawRoundRect(ctx, crestX, crestY, crestSize, crestSize, 17);
      ctx.fill();
    }

    const clubName = clubDisplayName(row.team, locale, dictionary);
    const nameX = isRtl ? crestX - 12 : crestX + crestSize + 12;
    const maxNameW = isRtl
      ? nameX - (clubColX + 14)
      : clubColX + clubColW - 14 - nameX;

    ctx.save();
    ctx.font = canvasFont(700, 18, tokens.sansFamily);
    ctx.fillStyle = tokens.navy;
    ctx.direction = isRtl ? "rtl" : "ltr";
    ctx.textAlign = isRtl ? "right" : "left";
    ctx.textBaseline = "middle";
    ctx.fillText(fitText(ctx, clubName, Math.max(40, maxNameW)), nameX, rowMidY);
    ctx.restore();

    // Fixture Cells
    row.cells.forEach((cell, colIdx) => {
      const cellX = gwColX(colIdx);
      const padX = 6;
      const tileW = gwColW - padX * 2;
      const tileX = cellX + padX;

      if (cell.kind === "blank" || cell.fixtures.length === 0) {
        const tileH = 38;
        const tileY = rowMidY - tileH / 2;
        ctx.save();
        ctx.fillStyle = tokens.slate100;
        drawRoundRect(ctx, tileX, tileY, tileW, tileH, 8);
        ctx.fill();
        ctx.setLineDash([4, 3]);
        ctx.strokeStyle = tokens.slate300;
        ctx.lineWidth = 1.25;
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.font = canvasFont(700, 17, tokens.latinSansFamily);
        ctx.fillStyle = tokens.slate500;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(copy.table.blankCell, tileX + tileW / 2, rowMidY);
        ctx.restore();
        return;
      }

      const count = cell.fixtures.length;
      const singleTileH = count === 1 ? 38 : 34;
      const gapY = 6;
      const stackH = count * singleTileH + (count - 1) * gapY;
      let startTileY = rowMidY - stackH / 2;

      cell.fixtures.forEach((fx) => {
        const bg = tokens.fdrBg[fx.difficulty];
        const ink = tokens.fdrInk[fx.difficulty];
        const suffix = fx.isHome
          ? copy.table.homeSuffix
          : copy.table.awaySuffix;

        ctx.save();
        ctx.fillStyle = bg;
        drawRoundRect(ctx, tileX, startTileY, tileW, singleTileH, 8);
        ctx.fill();

        if (fx.difficulty === 3) {
          ctx.strokeStyle = tokens.slate300;
          ctx.lineWidth = 1.25;
          ctx.stroke();
        }

        ctx.direction = "ltr";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.font = canvasFont(800, count === 1 ? 16 : 14, tokens.latinSansFamily);
        ctx.fillStyle = ink;
        ctx.fillText(
          `${fx.opponent.shortName} (${suffix})`,
          tileX + tileW / 2,
          startTileY + singleTileH / 2 + 1
        );
        ctx.restore();

        startTileY += singleTileH + gapY;
      });
    });

    currentRowY += rowH;
  });

  // 5. Signature Branded Footer Bar (`DoctorFPL` + Mini 1..5 Key + `doctorfpl.com`)
  const footerTopY = currentRowY;
  ctx.fillStyle = tokens.slate50;
  ctx.fillRect(cardX, footerTopY, cardW, footerH);

  ctx.fillStyle = tokens.slate200;
  ctx.fillRect(cardX, footerTopY, cardW, 1.5);

  const footerMidY = footerTopY + footerH / 2;
  const footerStartX = isRtl
    ? headerInnerX + headerInnerW - 210
    : headerInnerX;
  drawBrandLockup(ctx, footerStartX, footerMidY, 34, 25, tokens, "dark");

  // Center Mini 1..5 FDR Scale Key so social viewers immediately grasp colours
  const levels: readonly FixtureDifficulty[] = isRtl
    ? [5, 4, 3, 2, 1]
    : [1, 2, 3, 4, 5];
  const swatchSize = 26;
  const swatchGap = 5;
  const swatchesTotalW = levels.length * swatchSize + (levels.length - 1) * swatchGap;
  const centerX = cardX + cardW / 2;
  const swatchesStartX = centerX - swatchesTotalW / 2;

  ctx.save();
  ctx.font = canvasFont(700, 15, tokens.sansFamily);
  ctx.fillStyle = tokens.slate500;
  ctx.textBaseline = "middle";
  ctx.direction = isRtl ? "rtl" : "ltr";

  // Left of swatches: `Easy` in LTR, `Hard` in RTL
  ctx.textAlign = "right";
  ctx.fillText(
    isRtl ? copy.exportImage.scaleHard : copy.exportImage.scaleEasy,
    swatchesStartX - 10,
    footerMidY + 1
  );

  // Right of swatches: `Hard` in LTR, `Easy` in RTL
  ctx.textAlign = "left";
  ctx.fillText(
    isRtl ? copy.exportImage.scaleEasy : copy.exportImage.scaleHard,
    swatchesStartX + swatchesTotalW + 10,
    footerMidY + 1
  );
  ctx.restore();

  levels.forEach((lvl, idx) => {
    const sx = swatchesStartX + idx * (swatchSize + swatchGap);
    const sy = footerMidY - swatchSize / 2;
    ctx.save();
    ctx.fillStyle = tokens.fdrBg[lvl];
    drawRoundRect(ctx, sx, sy, swatchSize, swatchSize, 6);
    ctx.fill();
    if (lvl === 3) {
      ctx.strokeStyle = tokens.slate300;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.font = canvasFont(800, 14, tokens.latinSansFamily);
    ctx.fillStyle = tokens.fdrInk[lvl];
    ctx.direction = "ltr";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(lvl), sx + swatchSize / 2, footerMidY + 1);
    ctx.restore();
  });

  // Footer Domain Pill (`doctorfpl.com`)
  ctx.save();
  ctx.font = canvasFont(800, 19, tokens.latinSansFamily);
  const fDomainW = ctx.measureText(domainLabel).width + 34;
  const fDomainH = 38;
  const fDomainX = isRtl
    ? headerInnerX
    : headerInnerX + headerInnerW - fDomainW;
  const fDomainY = footerMidY - fDomainH / 2;

  ctx.fillStyle = tokens.navy;
  drawRoundRect(ctx, fDomainX, fDomainY, fDomainW, fDomainH, 19);
  ctx.fill();

  ctx.fillStyle = tokens.pitch;
  ctx.direction = "ltr";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(domainLabel, fDomainX + fDomainW / 2, footerMidY + 1);
  ctx.restore();

  ctx.restore(); // end rounded card clip

  // Outer Card Border
  ctx.save();
  ctx.strokeStyle = tokens.slate300;
  ctx.lineWidth = 1.5;
  drawRoundRect(ctx, cardX, cardY, cardW, cardH, cardRadius);
  ctx.stroke();
  ctx.restore();

  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), "image/png", 1);
  });
}

export function SaveFdrImageDialog({
  rows,
  windowGameweeks,
  defaultOpenGwId,
  mode,
  sort,
  isFilteredClubs,
  locale,
}: {
  rows: readonly FdrClubRow[];
  windowGameweeks: readonly FdrGameweekDto[];
  defaultOpenGwId: number;
  mode: FdrMode;
  sort: FdrSort;
  isFilteredClubs: boolean;
  locale: Locale;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.fdr.exportImage;

  const [open, setOpen] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [imageBlob, setImageBlob] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const firstGw = windowGameweeks[0]?.id ?? defaultOpenGwId;
  const lastGw = windowGameweeks[windowGameweeks.length - 1]?.id ?? firstGw;
  const fileName = `doctorfpl-fdr-gw${firstGw}-${lastGw}-${mode}.png`;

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

    async function generate() {
      setGenerating(true);
      setCopied(false);

      const blob = await renderFdrMatrixBlob({
        rows,
        windowGameweeks,
        defaultOpenGwId,
        mode,
        sort,
        isFilteredClubs,
        locale,
        dictionary,
      });

      if (cancelled) return;
      setGenerating(false);

      if (!blob) {
        toastError("fdr-export", copy.exportError);
        return;
      }

      activeUrl = URL.createObjectURL(blob);
      setImageBlob(blob);
      setPreviewUrl(activeUrl);
    }

    void generate();

    return () => {
      cancelled = true;
      if (activeUrl) {
        URL.revokeObjectURL(activeUrl);
      }
    };
  }, [
    open,
    rows,
    windowGameweeks,
    defaultOpenGwId,
    mode,
    sort,
    isFilteredClubs,
    locale,
    dictionary,
    copy.exportError,
  ]);

  const handleDownload = () => {
    if (!previewUrl) return;
    const link = document.createElement("a");
    link.href = previewUrl;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    toastSuccess("fdr-export-download", copy.downloadedToast);
  };

  const handleCopy = async () => {
    if (!imageBlob || !canCopyClipboard) return;
    try {
      await navigator.clipboard.write([
        new ClipboardItem({ "image/png": imageBlob }),
      ]);
      setCopied(true);
      toastSuccess("fdr-export-copy", copy.copiedToast);
    } catch {
      toastError("fdr-export-copy-err", copy.exportError);
    }
  };

  const handleNativeShare = async () => {
    if (!imageBlob || !canNativeShare) return;
    try {
      const file = new File([imageBlob], fileName, { type: "image/png" });
      await navigator.share({
        files: [file],
        title: dictionary.fdr.title,
      });
    } catch {
      // User dismissed native share sheet.
    }
  };

  return (
    <>
      <Button
        type="button"
        variant="pitch"
        onClick={() => setOpen(true)}
        className="h-10 shrink-0 gap-1.5 rounded-xl px-3.5 text-xs font-extrabold whitespace-nowrap focus-visible:ring-white/80 focus-visible:ring-offset-navy sm:h-11 sm:px-4 sm:text-sm"
      >
        <ImageDown aria-hidden="true" className="size-4 shrink-0" />
        <span className="sm:hidden">{copy.triggerShort}</span>
        <span className="hidden sm:inline">{copy.trigger}</span>
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          dir={dirFor(locale)}
          className="grid grid-cols-1 gap-4 overflow-x-hidden rounded-2xl border-border bg-card p-4 text-navy sm:max-w-3xl sm:p-6"
        >
          <DialogHeader className="text-start">
            <DialogTitle className="font-heading text-xl font-extrabold text-navy sm:text-2xl">
              {copy.modalTitle}
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground sm:text-sm">
              {copy.modalBody}
            </DialogDescription>
          </DialogHeader>

          <div className="flex min-h-64 items-center justify-center overflow-hidden rounded-xl border border-border/80 bg-slate-100/80 p-2 sm:p-3">
            {generating || !previewUrl ? (
              <div className="flex flex-col items-center gap-2.5 py-12 text-center">
                <Spinner className="size-6 text-action" />
                <p className="text-xs font-semibold text-muted-foreground">
                  {copy.generating}
                </p>
              </div>
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={previewUrl}
                alt={copy.previewAlt}
                className="max-h-96 w-full rounded-lg object-contain shadow-sm sm:max-h-120"
              />
            )}
          </div>

          <DialogFooter className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            {canNativeShare ? (
              <Button
                type="button"
                variant="outline"
                disabled={generating || !imageBlob}
                onClick={handleNativeShare}
                className="min-h-11 gap-1.5 rounded-xl font-bold"
              >
                <Share2 aria-hidden="true" className="size-4 shrink-0" />
                <span>{copy.shareNative}</span>
              </Button>
            ) : null}

            {canCopyClipboard ? (
              <Button
                type="button"
                variant="outline"
                disabled={generating || !imageBlob}
                onClick={handleCopy}
                className="min-h-11 gap-1.5 rounded-xl font-bold"
              >
                {copied ? (
                  <Check
                    aria-hidden="true"
                    className="size-4 shrink-0 text-pitch-strong"
                  />
                ) : (
                  <Copy aria-hidden="true" className="size-4 shrink-0" />
                )}
                <span>{copy.copyImage}</span>
              </Button>
            ) : null}

            <Button
              type="button"
              variant="pitch"
              disabled={generating || !previewUrl}
              onClick={handleDownload}
              className="min-h-11 gap-1.5 rounded-xl px-5 font-extrabold"
            >
              <Download aria-hidden="true" className="size-4 shrink-0" />
              <span>{copy.downloadPng}</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
