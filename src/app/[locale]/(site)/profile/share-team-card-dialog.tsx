"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Download, Share2 } from "lucide-react";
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
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type { Dictionary } from "@/i18n/dictionaries/en";
import type { FplManagerSummary } from "@/lib/fpl-api";
import {
  getChipImageSrc,
  getSquadValueTenths,
  type FavouriteClubInfo,
  type FplChipCode,
  type FplManagerHistory,
} from "@/lib/profile";
import { getTeamBadge } from "@/lib/team-badge";
import { toastError, toastSuccess } from "@/lib/toast";

const CARD_W = 1080;
const CARD_H = 1350;
const UNIT = ["p", "x"].join("");

const numberFormat = new Intl.NumberFormat("en-US");
const compactFormat = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});

function canvasFont(weight: number, size: number, family: string): string {
  return `${weight} ${size}${UNIT} ${family}`;
}

function cleanText(text: string): string {
  return text.replace(/[\u2066-\u2069]/g, "").replace(/\u00A0/g, " ");
}

function formatTenths(tenths: number): string {
  return (tenths / 10).toFixed(1);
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
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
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

async function loadSafeCanvasImage(
  url: string | null | undefined,
  remote = false
): Promise<HTMLImageElement | null> {
  if (!url) return null;
  if (!remote) {
    return loadSingleImage(url, false);
  }
  const proxied = `/_next/image?url=${encodeURIComponent(url)}&w=128&q=95`;
  const viaProxy = await loadSingleImage(proxied, false);
  if (viaProxy) return viaProxy;
  return loadSingleImage(url, true);
}

function chipNameForCode(
  code: FplChipCode,
  chipsCopy: Dictionary["settings"]["fplId"]["chips"]
): string {
  switch (code) {
    case "wildcard":
      return chipsCopy.wildcard.name;
    case "freehit":
      return chipsCopy.freehit.name;
    case "bboost":
      return chipsCopy.bboost.name;
    case "3xc":
      return chipsCopy.tripleCaptain.name;
  }
}

type ThemeTokens = {
  navyDeep: string;
  navy: string;
  navyLight: string;
  navySurface: string;
  fplViolet: string;
  pitch: string;
  pitchStrong: string;
  skyBright: string;
  action: string;
  gold: string;
  goldStrong: string;
  goldSoft: string;
  danger: string;
  white: string;
  canvas: string;
  slate50: string;
  slate100: string;
  slate200: string;
  slate300: string;
  slate500: string;
  headingFamily: string;
  sansFamily: string;
};

function readThemeTokens(isRtl: boolean): ThemeTokens {
  const root = getComputedStyle(document.documentElement);
  const body = getComputedStyle(document.body);
  const token = (name: string) => root.getPropertyValue(name).trim();

  const arabicHeading = body.getPropertyValue("--font-arabic-heading").trim();
  const arabicSans = body.getPropertyValue("--font-arabic-sans").trim();
  const latinHeading = body.getPropertyValue("--font-barlow-condensed").trim();
  const latinSans = body.getPropertyValue("--font-inter").trim();

  return {
    navyDeep: token("--color-navy-deep"),
    navy: token("--color-navy"),
    navyLight: token("--color-navy-light"),
    navySurface: token("--color-navy-surface"),
    fplViolet: token("--color-fpl-violet"),
    pitch: token("--color-pitch"),
    pitchStrong: token("--color-pitch-strong"),
    skyBright: token("--color-sky-bright"),
    action: token("--color-action"),
    gold: token("--color-gold"),
    goldStrong: token("--color-gold-strong"),
    goldSoft: token("--color-gold-soft"),
    danger: token("--color-danger"),
    white: token("--color-white"),
    canvas: token("--color-canvas"),
    slate50: token("--color-slate-50"),
    slate100: token("--color-slate-100"),
    slate200: token("--color-slate-200"),
    slate300: token("--color-slate-300"),
    slate500: token("--color-slate-500"),
    headingFamily: isRtl
      ? `${arabicHeading || "sans-serif"}, sans-serif`
      : `${latinHeading || "sans-serif"}, sans-serif`,
    sansFamily: isRtl
      ? `${arabicSans || "sans-serif"}, sans-serif`
      : `${latinSans || "sans-serif"}, sans-serif`,
  };
}

function drawDoctorFplCrest(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  tokens: ThemeTokens
) {
  ctx.save();
  ctx.translate(x, y);
  const scale = size / 32;
  ctx.scale(scale, scale);

  const outerShield = new Path2D(
    "M16 1.5L28.5 6.8V16.6C28.5 23.4 23.2 28.4 16 30.5C8.8 28.4 3.5 23.4 3.5 16.6V6.8L16 1.5Z"
  );
  ctx.fillStyle = tokens.navyLight;
  ctx.fill(outerShield);

  const innerShield = new Path2D(
    "M16 3L27 7.7V16.5C27 22.4 22.3 26.8 16 28.7C9.7 26.8 5 22.4 5 16.5V7.7L16 3Z"
  );
  ctx.save();
  ctx.globalAlpha = 0.65;
  ctx.strokeStyle = tokens.skyBright;
  ctx.lineWidth = 1.3;
  ctx.stroke(innerShield);
  ctx.restore();

  const dGlyph = new Path2D(
    "M9 10H14.6C18.5 10 21 12.4 21 16.6C21 20.8 18.5 23.2 14.6 23.2H9V10ZM12.2 12.9V20.3H14.4C16.8 20.3 18.1 18.9 18.1 16.6C18.1 14.3 16.8 12.9 14.4 12.9H12.2Z"
  );
  ctx.fillStyle = tokens.white;
  ctx.fill(dGlyph, "evenodd");

  const arrow = new Path2D(
    "M18.2 9.4L24.6 8.8L24 15.2L21.9 13.1L15.6 19.4L13.9 17.7L20.2 11.4L18.2 9.4Z"
  );
  ctx.fillStyle = tokens.skyBright;
  ctx.fill(arrow);
  ctx.strokeStyle = tokens.navyDeep;
  ctx.lineWidth = 1;
  ctx.lineJoin = "round";
  ctx.stroke(arrow);

  ctx.restore();
}

async function renderSeasonCardBlob({
  locale,
  managerId,
  summary,
  club,
  clubDisplayName,
  history,
  dictionary,
}: {
  locale: Locale;
  managerId: number;
  summary: FplManagerSummary;
  club: FavouriteClubInfo | null;
  clubDisplayName: string | null;
  history: FplManagerHistory | null;
  dictionary: Dictionary;
}): Promise<Blob | null> {
  if (document.fonts?.ready) {
    await document.fonts.ready;
  }

  const isRtl = locale === "ar";
  const tokens = readThemeTokens(isRtl);
  const fplCopy = dictionary.settings.fplId;
  const journeyCopy = dictionary.settings.journey;
  const shareCopy = dictionary.settings.shareCard;

  const chipCodes: FplChipCode[] = ["wildcard", "freehit", "bboost", "3xc"];
  const clubBadgeUrl = club ? getTeamBadge(club.code) : null;
  const flagUrl = summary.countryIso
    ? `https://flagcdn.com/w80/${summary.countryIso}.png`
    : null;

  const [clubImg, flagImg, ...chipImgs] = await Promise.all([
    loadSafeCanvasImage(clubBadgeUrl, true),
    loadSafeCanvasImage(flagUrl, true),
    ...chipCodes.map((code) =>
      loadSafeCanvasImage(getChipImageSrc(code), false)
    ),
  ]);
  const chipImageMap = new Map<FplChipCode, HTMLImageElement | null>();
  chipCodes.forEach((code, idx) => {
    chipImageMap.set(code, chipImgs[idx] ?? null);
  });

  const canvas = document.createElement("canvas");
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  // 1. Clean Daylight Studio Pedestal Backdrop
  const stageGrad = ctx.createLinearGradient(0, 0, 0, CARD_H);
  stageGrad.addColorStop(0, tokens.canvas);
  stageGrad.addColorStop(1, tokens.slate100);
  ctx.fillStyle = stageGrad;
  ctx.fillRect(0, 0, CARD_W, CARD_H);

  // Card Outer Geometry
  const cardX = 36;
  const cardY = 36;
  const cardW = CARD_W - cardX * 2; // 1008
  const cardH = CARD_H - cardY * 2; // 1278
  const cardRadius = 38;
  const headerBottomY = 426;
  const headerH = headerBottomY - cardY; // 390

  // Soft studio elevation shadow behind the white Passport Card
  ctx.save();
  ctx.globalAlpha = 0.08;
  ctx.fillStyle = tokens.navy;
  drawRoundRect(ctx, cardX + 2, cardY + 12, cardW - 4, cardH, cardRadius);
  ctx.fill();
  ctx.globalAlpha = 0.04;
  drawRoundRect(ctx, cardX, cardY + 4, cardW, cardH, cardRadius);
  ctx.fill();
  ctx.restore();

  // Clip everything cleanly inside the rounded Passport Card
  ctx.save();
  drawRoundRect(ctx, cardX, cardY, cardW, cardH, cardRadius);
  ctx.clip();

  // Base Pure White Card Body
  ctx.fillStyle = tokens.white;
  ctx.fillRect(cardX, cardY, cardW, cardH);

  // 2. Top Dark Stadium Navy Header ONLY (y = 36..426)
  ctx.save();
  ctx.beginPath();
  ctx.rect(cardX, cardY, cardW, headerH);
  ctx.clip();

  const headerGrad = ctx.createLinearGradient(
    cardX,
    cardY,
    cardX + cardW,
    headerBottomY
  );
  headerGrad.addColorStop(0, tokens.navyDeep);
  headerGrad.addColorStop(0.56, tokens.navy);
  headerGrad.addColorStop(1, tokens.navyLight);
  ctx.fillStyle = headerGrad;
  ctx.fillRect(cardX, cardY, cardW, headerH);

  // Subtle FPL-inspired violet + cyan ambient header glows
  const violetGlowX = isRtl ? cardX + 140 : cardX + cardW - 140;
  const violetGlow = ctx.createRadialGradient(
    violetGlowX,
    cardY + 20,
    10,
    violetGlowX,
    cardY + 20,
    440
  );
  violetGlow.addColorStop(0, tokens.fplViolet);
  violetGlow.addColorStop(1, "transparent");
  ctx.save();
  ctx.globalAlpha = 0.14;
  ctx.fillStyle = violetGlow;
  ctx.fillRect(cardX, cardY, cardW, headerH);
  ctx.restore();

  const cyanGlowX = isRtl ? cardX + cardW - 140 : cardX + 140;
  const cyanGlow = ctx.createRadialGradient(
    cyanGlowX,
    headerBottomY,
    10,
    cyanGlowX,
    headerBottomY,
    420
  );
  cyanGlow.addColorStop(0, tokens.skyBright);
  cyanGlow.addColorStop(1, "transparent");
  ctx.save();
  ctx.globalAlpha = 0.1;
  ctx.fillStyle = cyanGlow;
  ctx.fillRect(cardX, cardY, cardW, headerH);
  ctx.restore();

  // Gradient-faded stepped-zigzag ribbons strictly inside the dark header
  const bandGrad = ctx.createLinearGradient(cardX, cardY, cardX + 80, headerBottomY);
  bandGrad.addColorStop(0, tokens.skyBright);
  bandGrad.addColorStop(0.5, tokens.fplViolet);
  bandGrad.addColorStop(1, "transparent");

  const stepRatios = [0.46, 0.57, 0.43, 0.54, 0.45, 0.56];
  stepRatios.forEach((ratio, idx) => {
    const bx = cardX - 80 + idx * 215;
    const bandW = 98;
    const notch = 48;
    const slope = 0.58;
    const stepY = cardY + headerH * ratio;
    const dx1 = (stepY - cardY) * slope;
    const dxTotal = headerH * slope - notch;

    ctx.save();
    ctx.globalAlpha = idx % 2 === 0 ? 0.022 : 0.028;
    ctx.fillStyle = bandGrad;
    ctx.beginPath();
    ctx.moveTo(bx, cardY);
    ctx.lineTo(bx + bandW, cardY);
    ctx.lineTo(bx + bandW + dx1, stepY);
    ctx.lineTo(bx + bandW + dx1 - notch, stepY);
    ctx.lineTo(bx + bandW + dxTotal, headerBottomY);
    ctx.lineTo(bx + dxTotal, headerBottomY);
    ctx.lineTo(bx + dx1 - notch, stepY);
    ctx.lineTo(bx + dx1, stepY);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  });

  // Top 7px Electric Accent Light Strip (Pitch Mint -> Cyan -> FPL Violet)
  const stripGrad = ctx.createLinearGradient(cardX, 0, cardX + cardW, 0);
  stripGrad.addColorStop(0, tokens.pitch);
  stripGrad.addColorStop(0.52, tokens.skyBright);
  stripGrad.addColorStop(1, tokens.fplViolet);
  ctx.fillStyle = stripGrad;
  ctx.fillRect(cardX, cardY, cardW, 7);

  ctx.restore(); // end header clip

  const innerX = cardX + 48; // 84
  const innerW = cardW - 96; // 912
  const startEdge = isRtl ? innerX + innerW : innerX;

  // Header Brand Bar (DOCTOR FPL + Season & ID Pill)
  drawDoctorFplCrest(ctx, innerX, 76, 48, tokens);
  ctx.save();
  ctx.direction = "ltr";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.font = canvasFont(800, 32, tokens.headingFamily);
  ctx.fillStyle = tokens.white;
  // i18n-exempt: brand wordmark
  const brandWord = "DOCTOR";
  ctx.fillText(brandWord, innerX + 60, 101);
  const doctorW = ctx.measureText(brandWord).width;

  const fplPillX = innerX + 60 + doctorW + 10;
  drawRoundRect(ctx, fplPillX, 84, 58, 32, 7);
  ctx.fillStyle = tokens.skyBright;
  ctx.fill();
  ctx.font = canvasFont(800, 20, tokens.headingFamily);
  ctx.fillStyle = tokens.navyDeep;
  ctx.textAlign = "center";
  // i18n-exempt: brand acronym
  ctx.fillText("FPL", fplPillX + 29, 101);
  ctx.restore();

  const idBadgeText = `${cleanText(shareCopy.seasonTag)}  ·  #${managerId}`;
  ctx.save();
  ctx.font = canvasFont(700, 21, tokens.sansFamily);
  const idTextW = ctx.measureText(idBadgeText).width;
  const idPillW = idTextW + 34;
  const idPillX = innerX + innerW - idPillW;
  ctx.globalAlpha = 0.13;
  ctx.fillStyle = tokens.white;
  drawRoundRect(ctx, idPillX, 80, idPillW, 40, 20);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = tokens.skyBright;
  ctx.direction = isRtl ? "rtl" : "ltr";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(idBadgeText, idPillX + idPillW / 2, 100);
  ctx.restore();

  // Subtle header separator
  ctx.save();
  ctx.globalAlpha = 0.1;
  ctx.fillStyle = tokens.white;
  ctx.fillRect(innerX, 144, innerW, 1.5);
  ctx.restore();

  // Identity Pills (Top % + Favourite Club)
  const currentRows = history?.current ?? [];
  const latestGwRow =
    currentRows.length > 0 ? currentRows[currentRows.length - 1]! : null;
  const prevGwRow =
    currentRows.length >= 2 ? currentRows[currentRows.length - 2]! : null;
  const topPercent = latestGwRow?.overallRankPercent ?? null;
  const rankDelta =
    latestGwRow?.overallRank && prevGwRow?.overallRank
      ? prevGwRow.overallRank - latestGwRow.overallRank
      : null;

  let pillCursorX = startEdge;
  const pillY = 170;
  const pillH = 44;

  if (topPercent !== null) {
    const topLabel = cleanText(
      format(fplCopy.topPercentBadge, { percent: topPercent })
    );
    ctx.save();
    ctx.font = canvasFont(700, 21, tokens.sansFamily);
    const w = ctx.measureText(topLabel).width + 34;
    const x = isRtl ? pillCursorX - w : pillCursorX;

    ctx.globalAlpha = 0.16;
    ctx.fillStyle = tokens.gold;
    drawRoundRect(ctx, x, pillY, w, pillH, 22);
    ctx.fill();

    ctx.globalAlpha = 0.55;
    ctx.strokeStyle = tokens.gold;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.globalAlpha = 1;
    ctx.fillStyle = tokens.gold;
    ctx.direction = isRtl ? "rtl" : "ltr";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(topLabel, x + w / 2, pillY + pillH / 2 + 1);
    ctx.restore();

    pillCursorX = isRtl ? x - 12 : x + w + 12;
  }

  if (club && clubDisplayName) {
    const clubLabel = cleanText(clubDisplayName);
    ctx.save();
    ctx.font = canvasFont(700, 21, tokens.sansFamily);
    const labelW = ctx.measureText(clubLabel).width;
    const iconSpace = clubImg ? 36 : 0;
    const w = labelW + iconSpace + 34;
    const x = isRtl ? pillCursorX - w : pillCursorX;

    ctx.globalAlpha = 0.12;
    ctx.fillStyle = tokens.white;
    drawRoundRect(ctx, x, pillY, w, pillH, 22);
    ctx.fill();

    ctx.globalAlpha = 0.22;
    ctx.strokeStyle = tokens.white;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.globalAlpha = 1;

    if (clubImg) {
      const imgX = isRtl ? x + w - 16 - 28 : x + 15;
      ctx.drawImage(clubImg, imgX, pillY + 8, 28, 28);
    }

    ctx.fillStyle = tokens.white;
    ctx.direction = isRtl ? "rtl" : "ltr";
    ctx.textAlign = isRtl ? "right" : "left";
    ctx.textBaseline = "middle";
    const textX = isRtl
      ? x + w - 16 - (clubImg ? 36 : 0)
      : x + 17 + (clubImg ? 36 : 0);
    ctx.fillText(clubLabel, textX, pillY + pillH / 2 + 1);
    ctx.restore();
  }

  // Team Name
  const rawTeamName = summary.teamName || fplCopy.unnamedTeam;
  let teamFontSize = 68;
  ctx.font = canvasFont(800, teamFontSize, tokens.headingFamily);
  while (teamFontSize > 42 && ctx.measureText(rawTeamName).width > innerW) {
    teamFontSize -= 4;
    ctx.font = canvasFont(800, teamFontSize, tokens.headingFamily);
  }
  ctx.save();
  ctx.font = canvasFont(800, teamFontSize, tokens.headingFamily);
  ctx.fillStyle = tokens.white;
  ctx.direction = isRtl ? "rtl" : "ltr";
  ctx.textAlign = isRtl ? "right" : "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(fitText(ctx, rawTeamName, innerW), startEdge, 304);
  ctx.restore();

  // Manager Name + Flag + Country
  const managerName = summary.managerName || fplCopy.unknownManager;
  ctx.save();
  ctx.font = canvasFont(600, 26, tokens.sansFamily);
  ctx.textBaseline = "middle";
  const subY = 354;
  ctx.globalAlpha = 0.88;
  ctx.fillStyle = tokens.white;
  ctx.direction = isRtl ? "rtl" : "ltr";
  ctx.textAlign = isRtl ? "right" : "left";
  ctx.fillText(managerName, startEdge, subY);
  const managerW = ctx.measureText(managerName).width;

  if (summary.countryName) {
    let cursor = isRtl ? startEdge - managerW - 16 : startEdge + managerW + 16;
    ctx.globalAlpha = 0.45;
    ctx.textAlign = "center";
    ctx.fillText("·", cursor, subY);
    cursor = isRtl ? cursor - 16 : cursor + 16;

    ctx.globalAlpha = 1;
    if (flagImg) {
      const fx = isRtl ? cursor - 30 : cursor;
      ctx.drawImage(flagImg, fx, subY - 10, 30, 21);
      cursor = isRtl ? fx - 12 : fx + 42;
    }
    ctx.globalAlpha = 0.88;
    ctx.textAlign = isRtl ? "right" : "left";
    ctx.fillText(summary.countryName, cursor, subY);
  }
  ctx.restore();

  // 3. Crisp White 2x2 Hairline Scoreboard (y = 426..790, mirroring Passport Card)
  const scoreTop = headerBottomY; // 426
  const scoreRowH = 182;
  const scoreBottom = scoreTop + scoreRowH * 2; // 790
  const halfCardW = cardW / 2;

  // Architectural 1.5px hairline dividers
  ctx.save();
  ctx.fillStyle = tokens.slate200;
  ctx.fillRect(cardX + halfCardW - 0.75, scoreTop, 1.5, scoreRowH * 2);
  ctx.fillRect(cardX, scoreTop + scoreRowH - 0.75, cardW, 1.5);
  ctx.fillRect(cardX, scoreBottom - 0.75, cardW, 1.5);
  ctx.restore();

  const hasGwStats =
    summary.currentEvent !== null &&
    summary.currentEvent !== undefined &&
    summary.eventPoints !== null &&
    summary.eventPoints !== undefined;

  type StatTile = {
    label: string;
    value: string;
    accent: "navy" | "emerald";
    sublabel?: string;
    delta?: number | null;
  };

  const tiles: StatTile[] = [
    {
      label: cleanText(fplCopy.rank),
      value:
        summary.overallRank !== null
          ? `#${numberFormat.format(summary.overallRank)}`
          : dictionary.common.notRankedYet,
      accent: "navy",
      delta: rankDelta,
    },
    {
      label: cleanText(fplCopy.points),
      value:
        summary.overallPoints !== null
          ? numberFormat.format(summary.overallPoints)
          : dictionary.common.notAvailable,
      accent: "emerald",
    },
    {
      label: cleanText(
        hasGwStats
          ? format(fplCopy.eventPoints, { gw: summary.currentEvent ?? 1 })
          : fplCopy.eventPointsFallback
      ),
      value: hasGwStats
        ? numberFormat.format(summary.eventPoints ?? 0)
        : dictionary.common.notAvailable,
      accent: "navy",
      sublabel: summary.eventRank
        ? cleanText(
            format(fplCopy.eventRankSublabel, {
              rank: numberFormat.format(summary.eventRank),
            })
          )
        : undefined,
    },
    {
      label: cleanText(fplCopy.squadValue),
      value: (() => {
        const squadTenths = getSquadValueTenths(
          summary.teamValue,
          summary.bank
        );
        return squadTenths !== null
          ? cleanText(
              format(fplCopy.valueFormat, {
                value: formatTenths(squadTenths),
              })
            )
          : dictionary.common.notAvailable;
      })(),
      accent: "navy",
      sublabel:
        typeof summary.bank === "number"
          ? cleanText(
              format(fplCopy.bankSublabel, {
                value: formatTenths(summary.bank),
              })
            )
          : undefined,
    },
  ];

  tiles.forEach((tile, idx) => {
    const row = Math.floor(idx / 2);
    const col = idx % 2;
    const visualCol = isRtl ? 1 - col : col;
    const cellX = cardX + visualCol * halfCardW;
    const cellY = scoreTop + row * scoreRowH;
    const padX = 48;
    const anchorX = isRtl ? cellX + halfCardW - padX : cellX + padX;

    // Label
    ctx.save();
    ctx.fillStyle = tokens.slate500;
    ctx.font = canvasFont(600, 23, tokens.sansFamily);
    ctx.direction = isRtl ? "rtl" : "ltr";
    ctx.textAlign = isRtl ? "right" : "left";
    ctx.textBaseline = "top";
    ctx.fillText(tile.label, anchorX, cellY + 26);
    ctx.restore();

    // Big High-Contrast Metric Value
    ctx.save();
    ctx.fillStyle =
      tile.accent === "emerald" ? tokens.pitchStrong : tokens.navy;
    ctx.font = canvasFont(800, 58, tokens.headingFamily);
    ctx.direction = "ltr";
    ctx.textAlign = isRtl ? "right" : "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(
      fitText(ctx, tile.value, halfCardW - padX * 2),
      anchorX,
      cellY + 116
    );
    ctx.restore();

    // Rank delta pill or sublabel
    if (tile.delta !== undefined && tile.delta !== null && tile.delta !== 0) {
      const up = tile.delta > 0;
      const arrow = up ? "▲" : "▼";
      const deltaStr = `${arrow} ${compactFormat.format(Math.abs(tile.delta))}`;
      ctx.save();
      ctx.font = canvasFont(700, 20, tokens.sansFamily);
      const dw = ctx.measureText(deltaStr).width + 24;
      const dx = isRtl ? anchorX - dw : anchorX;
      const dy = cellY + 130;

      ctx.globalAlpha = up ? 0.16 : 0.11;
      ctx.fillStyle = up ? tokens.pitch : tokens.danger;
      drawRoundRect(ctx, dx, dy, dw, 32, 9);
      ctx.fill();

      ctx.globalAlpha = 1;
      ctx.fillStyle = up ? tokens.pitchStrong : tokens.danger;
      ctx.direction = "ltr";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(deltaStr, dx + dw / 2, dy + 16);
      ctx.restore();
    } else if (tile.sublabel) {
      ctx.save();
      ctx.fillStyle = tokens.slate500;
      ctx.font = canvasFont(500, 21, tokens.sansFamily);
      ctx.direction = isRtl ? "rtl" : "ltr";
      ctx.textAlign = isRtl ? "right" : "left";
      ctx.textBaseline = "top";
      ctx.fillText(
        fitText(ctx, tile.sublabel, halfCardW - padX * 2),
        anchorX,
        cellY + 132
      );
      ctx.restore();
    }
  });

  // 4. Recessed Light Slate Chips Section (y = 790..1068)
  const chipsBandTop = scoreBottom; // 790
  const chipsBandH = 278;
  const chipsBandBottom = chipsBandTop + chipsBandH; // 1068

  ctx.save();
  ctx.fillStyle = tokens.slate50;
  ctx.fillRect(cardX, chipsBandTop, cardW, chipsBandH);
  ctx.fillStyle = tokens.slate200;
  ctx.fillRect(cardX, chipsBandTop - 0.75, cardW, 1.5);
  ctx.fillRect(cardX, chipsBandBottom - 0.75, cardW, 1.5);
  ctx.restore();

  ctx.save();
  ctx.fillStyle = tokens.navy;
  ctx.font = canvasFont(700, 23, tokens.sansFamily);
  ctx.direction = isRtl ? "rtl" : "ltr";
  ctx.textAlign = isRtl ? "right" : "left";
  ctx.textBaseline = "top";
  ctx.fillText(cleanText(fplCopy.chipsHeading), startEdge, chipsBandTop + 22);
  ctx.restore();

  const chipCardsTop = chipsBandTop + 62;
  const chipGap = 16;
  const chipW = (innerW - chipGap * 3) / 4;
  const chipH = 192;

  const chipList =
    history?.chips && history.chips.length === 4
      ? history.chips
      : chipCodes.map((code) => ({ code, events: [] as number[] }));

  chipList.forEach((chip, idx) => {
    const visualIdx = isRtl ? 3 - idx : idx;
    const cx = innerX + visualIdx * (chipW + chipGap);
    const cy = chipCardsTop;
    const isPlayed = chip.events.length > 0;
    const lastGw = isPlayed ? chip.events[chip.events.length - 1]! : null;

    if (isPlayed) {
      // Dark Stadium Navy tile popping off the crisp light slate surface
      ctx.save();
      const playedGrad = ctx.createLinearGradient(
        cx,
        cy,
        cx + chipW,
        cy + chipH
      );
      playedGrad.addColorStop(0, tokens.navy);
      playedGrad.addColorStop(1, tokens.navySurface);
      ctx.fillStyle = playedGrad;
      drawRoundRect(ctx, cx, cy, chipW, chipH, 22);
      ctx.fill();

      ctx.globalAlpha = 0.35;
      ctx.strokeStyle = tokens.skyBright;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    } else {
      // Crisp Pure White available tile
      ctx.save();
      ctx.fillStyle = tokens.white;
      drawRoundRect(ctx, cx, cy, chipW, chipH, 22);
      ctx.fill();
      ctx.strokeStyle = tokens.slate200;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    }

    const icon = chipImageMap.get(chip.code) ?? null;
    if (icon) {
      ctx.drawImage(icon, cx + (chipW - 72) / 2, cy + 16, 72, 72);
    }

    // Chip Name
    const cName = cleanText(chipNameForCode(chip.code, fplCopy.chips));
    ctx.save();
    ctx.fillStyle = isPlayed ? tokens.white : tokens.navy;
    ctx.font = canvasFont(700, 22, tokens.sansFamily);
    ctx.direction = isRtl ? "rtl" : "ltr";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(fitText(ctx, cName, chipW - 18), cx + chipW / 2, cy + 114);
    ctx.restore();

    // Status Pill
    const statusLabel =
      isPlayed && lastGw !== null
        ? cleanText(format(fplCopy.chipUsedGw, { gw: lastGw }))
        : cleanText(fplCopy.chipAvailable);
    ctx.save();
    ctx.font = canvasFont(700, 19, tokens.sansFamily);
    const sw = Math.min(chipW - 24, ctx.measureText(statusLabel).width + 26);
    const sx = cx + (chipW - sw) / 2;
    const sy = cy + 142;

    if (isPlayed) {
      ctx.fillStyle = tokens.gold;
      drawRoundRect(ctx, sx, sy, sw, 34, 10);
      ctx.fill();
      ctx.fillStyle = tokens.navyDeep;
    } else {
      ctx.globalAlpha = 0.16;
      ctx.fillStyle = tokens.pitch;
      drawRoundRect(ctx, sx, sy, sw, 34, 10);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = tokens.pitchStrong;
    }

    ctx.direction = isRtl ? "rtl" : "ltr";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(statusLabel, cx + chipW / 2, sy + 17);
    ctx.restore();
  });

  // 5. Warm Daylight Trophy Banner + Crisp Attribution Footer (y = 1068..1314)
  const pastSeasons = history?.past ?? [];
  const bestPast =
    pastSeasons.length > 0
      ? pastSeasons.reduce(
          (best, s) => (s.rank < best.rank ? s : best),
          pastSeasons[0]!
        )
      : null;
  const bestCurrentGw =
    currentRows.length > 0
      ? currentRows.reduce(
          (best, r) => (r.points > best.points ? r : best),
          currentRows[0]!
        )
      : null;

  const highlightY = 1094;
  const highlightH = 112;

  if (bestPast || bestCurrentGw) {
    ctx.save();
    if (bestPast) {
      ctx.globalAlpha = 0.65;
      ctx.fillStyle = tokens.goldSoft;
      drawRoundRect(ctx, innerX, highlightY, innerW, highlightH, 22);
      ctx.fill();
      ctx.globalAlpha = 0.3;
      ctx.strokeStyle = tokens.goldStrong;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    } else {
      ctx.globalAlpha = 0.14;
      ctx.fillStyle = tokens.pitch;
      drawRoundRect(ctx, innerX, highlightY, innerW, highlightH, 22);
      ctx.fill();
      ctx.globalAlpha = 0.28;
      ctx.strokeStyle = tokens.pitchStrong;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.restore();

    const badgeTitle = bestPast
      ? cleanText(journeyCopy.bestFinishBadge)
      : cleanText(shareCopy.bestGwBannerLabel);
    const summaryLine = bestPast
      ? cleanText(
          format(journeyCopy.bestFinishSummary, {
            season: bestPast.seasonName,
            rank: numberFormat.format(bestPast.rank),
            points: numberFormat.format(bestPast.totalPoints),
          })
        )
      : bestCurrentGw
        ? cleanText(
            format(journeyCopy.bestGwValue, {
              gw: bestCurrentGw.event,
              pts: bestCurrentGw.points,
            })
          )
        : "";

    const hx = isRtl ? innerX + innerW - 28 : innerX + 28;
    ctx.save();
    ctx.fillStyle = bestPast ? tokens.goldStrong : tokens.pitchStrong;
    ctx.font = canvasFont(700, 21, tokens.sansFamily);
    ctx.direction = isRtl ? "rtl" : "ltr";
    ctx.textAlign = isRtl ? "right" : "left";
    ctx.textBaseline = "top";
    ctx.fillText(badgeTitle, hx, highlightY + 20);

    ctx.fillStyle = tokens.navy;
    ctx.font = canvasFont(800, 31, tokens.headingFamily);
    ctx.fillText(
      fitText(ctx, summaryLine, innerW - 56),
      hx,
      highlightY + 54
    );
    ctx.restore();
  }

  // Footer Attribution Bar on crisp white
  ctx.save();
  ctx.fillStyle = tokens.slate200;
  ctx.fillRect(innerX, 1230, innerW, 1.5);
  ctx.restore();

  ctx.save();
  ctx.fillStyle = tokens.slate500;
  ctx.font = canvasFont(600, 22, tokens.sansFamily);
  ctx.direction = isRtl ? "rtl" : "ltr";
  ctx.textAlign = isRtl ? "right" : "left";
  ctx.textBaseline = "middle";
  ctx.fillText(cleanText(shareCopy.footerTagline), startEdge, 1272);

  ctx.fillStyle = tokens.action;
  ctx.font = canvasFont(800, 24, tokens.sansFamily);
  ctx.direction = "ltr";
  ctx.textAlign = isRtl ? "left" : "right";
  const endEdge = isRtl ? innerX : innerX + innerW;
  // i18n-exempt: canonical platform domain
  ctx.fillText("doctorfpl.com", endEdge, 1272);
  ctx.restore();

  ctx.restore(); // end outer card clip

  // Outer 1.5px Card Border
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

export function ShareTeamCardDialog({
  locale,
  managerId,
  summary,
  club,
  clubDisplayName,
  history,
}: {
  locale: Locale;
  managerId: number;
  summary: FplManagerSummary;
  club: FavouriteClubInfo | null;
  clubDisplayName: string | null;
  history: FplManagerHistory | null;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.settings.shareCard;

  const [open, setOpen] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [cardBlob, setCardBlob] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const fileName = `doctorfpl-${managerId}.png`;

  const canNativeShare =
    typeof navigator !== "undefined" &&
    typeof navigator.share === "function" &&
    typeof navigator.canShare === "function" &&
    cardBlob !== null &&
    (() => {
      try {
        const testFile = new File([cardBlob], fileName, { type: "image/png" });
        return navigator.canShare({ files: [testFile] });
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
    let activeObjectUrl: string | null = null;

    async function buildCard() {
      setGenerating(true);
      setCopied(false);

      const blob = await renderSeasonCardBlob({
        locale,
        managerId,
        summary,
        club,
        clubDisplayName,
        history,
        dictionary,
      });

      if (cancelled) return;
      setGenerating(false);

      if (!blob) {
        toastError("share-card", copy.shareError);
        return;
      }

      activeObjectUrl = URL.createObjectURL(blob);
      setCardBlob(blob);
      setPreviewUrl(activeObjectUrl);
    }

    void buildCard();

    return () => {
      cancelled = true;
      if (activeObjectUrl) {
        URL.revokeObjectURL(activeObjectUrl);
      }
    };
  }, [
    open,
    locale,
    managerId,
    summary,
    club,
    clubDisplayName,
    history,
    dictionary,
    copy.shareError,
  ]);

  function handleDownload() {
    if (!previewUrl) return;
    const anchor = document.createElement("a");
    anchor.href = previewUrl;
    anchor.download = fileName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    toastSuccess("share-download", copy.downloadedToast);
  }

  async function handleNativeShare() {
    if (!cardBlob) return;
    try {
      const file = new File([cardBlob], fileName, { type: "image/png" });
      await navigator.share({
        files: [file],
        title: summary.teamName || dictionary.common.siteName,
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        return;
      }
      handleDownload();
    }
  }

  async function handleCopyImage() {
    if (!cardBlob || !canCopyClipboard) return;
    try {
      await navigator.clipboard.write([
        new ClipboardItem({ "image/png": cardBlob }),
      ]);
      setCopied(true);
      toastSuccess("share-copy", copy.copiedToast);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      handleDownload();
    }
  }

  return (
    <>
      <Button
        type="button"
        variant="default"
        size="sm"
        onClick={() => setOpen(true)}
        className="min-h-11 w-full sm:w-auto md:min-h-10"
      >
        <Share2 aria-hidden="true" className="size-3.5" />
        {copy.trigger}
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="rounded-2xl sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-sans text-lg font-bold text-navy">
              {copy.modalTitle}
            </DialogTitle>
            <DialogDescription>{copy.modalBody}</DialogDescription>
          </DialogHeader>

          <div className="flex items-center justify-center rounded-xl border border-border bg-slate-100/80 p-3">
            {generating || !previewUrl ? (
              <div className="flex aspect-[4/5] max-h-[54dvh] w-full flex-col items-center justify-center gap-3 rounded-xl bg-navy text-white">
                <Spinner className="size-6 text-sky-bright" />
                <p className="px-4 text-center text-xs font-medium text-white/80">
                  {copy.generating}
                </p>
              </div>
            ) : (
              // eslint-disable-next-line @next/next/no-img-element -- Blob object URL generated locally on canvas.
              <img
                src={previewUrl}
                alt={format(copy.previewAlt, {
                  team: summary.teamName || dictionary.common.siteName,
                })}
                className="aspect-[4/5] max-h-[54dvh] w-auto rounded-xl object-contain shadow-md"
              />
            )}
          </div>

          <DialogFooter className="gap-2 sm:justify-between">
            {canNativeShare ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  disabled={generating || !previewUrl}
                  onClick={handleDownload}
                  className="min-h-11 sm:flex-1 md:min-h-10"
                >
                  <Download aria-hidden="true" className="size-4" />
                  {copy.downloadPng}
                </Button>
                <Button
                  type="button"
                  variant="default"
                  disabled={generating || !cardBlob}
                  onClick={handleNativeShare}
                  className="min-h-11 sm:flex-1 md:min-h-10"
                >
                  <Share2 aria-hidden="true" className="size-4" />
                  {copy.shareNative}
                </Button>
              </>
            ) : (
              <>
                {canCopyClipboard ? (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={generating || !cardBlob}
                    onClick={handleCopyImage}
                    className="min-h-11 sm:flex-1 md:min-h-10"
                  >
                    {copied ? (
                      <Check
                        aria-hidden="true"
                        className="size-4 text-pitch-strong"
                      />
                    ) : (
                      <Copy aria-hidden="true" className="size-4" />
                    )}
                    {copy.copyImage}
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant="default"
                  disabled={generating || !previewUrl}
                  onClick={handleDownload}
                  className="min-h-11 sm:flex-1 md:min-h-10"
                >
                  <Download aria-hidden="true" className="size-4" />
                  {copy.downloadPng}
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
