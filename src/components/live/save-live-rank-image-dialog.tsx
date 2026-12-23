"use client";

import { useEffect, useState } from "react";
import { Download, Share2, X } from "lucide-react";
import {
  FACEBOOK_BRAND_BLUE,
  FACEBOOK_MARK_D,
  LION_CROWN_D,
  LION_HEX_BODY_D,
} from "@/components/brand-icons";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { DoctorFplSectionLoader } from "@/components/ui/doctor-fpl-loader";
import type { Locale } from "@/i18n/config";
import { format, getDictionary, type Dictionary } from "@/i18n/dictionaries";
import { proxyRemoteImageUrl } from "@/lib/image-proxy";
import { getPlayerImage } from "@/lib/player-image";
import { getTeamBadge } from "@/lib/team-badge";
import { toastError, toastSuccess } from "@/lib/toast";
import type { LiveManagerDashboardData } from "@/server/services/live-rank";
import { pointUnitForCount } from "./live-format";

const UNIT = ["p", "x"].join("");
const numberFormat = new Intl.NumberFormat("en-US");

function canvasFont(weight: number, size: number, family: string): string {
  return `${weight} ${size}${UNIT} ${family}`;
}

function drawRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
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

function drawCenteredRuns(
  ctx: CanvasRenderingContext2D,
  cx: number,
  y: number,
  runs: ReadonlyArray<{ text: string; dir: "ltr" | "rtl" }>,
  isRtl: boolean,
  gap = 7
): number {
  const widths = runs.map((r) => {
    ctx.direction = r.dir;
    return ctx.measureText(r.text).width;
  });
  const totalW =
    widths.reduce((sum, w) => sum + w, 0) +
    Math.max(0, runs.length - 1) * gap;

  ctx.textAlign = "left";
  ctx.textBaseline = "middle";

  if (isRtl) {
    // Reading order right-to-left: runs[0] sits on the far right, runs[1] to its left
    let cursorRight = cx + totalW / 2;
    runs.forEach((run, i) => {
      const w = widths[i] ?? 0;
      const drawX = cursorRight - w;
      ctx.direction = run.dir;
      ctx.fillText(run.text, drawX, y);
      cursorRight = drawX - gap;
    });
  } else {
    let cursorLeft = cx - totalW / 2;
    runs.forEach((run, i) => {
      const w = widths[i] ?? 0;
      ctx.direction = run.dir;
      ctx.fillText(run.text, cursorLeft, y);
      cursorLeft += w + gap;
    });
  }

  return totalW;
}

function loadImg(src: string, anon = false): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new window.Image();
    if (anon) img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

async function loadPortrait(code: number): Promise<HTMLImageElement | null> {
  const hd = getPlayerImage(code, 500);
  if (hd) {
    const viaProxy = await loadImg(proxyRemoteImageUrl(hd), false);
    if (viaProxy) return viaProxy;
  }
  const fallback = getPlayerImage(code, 110);
  if (!fallback) return null;
  return (await loadImg(proxyRemoteImageUrl(fallback), false)) ?? loadImg(fallback, true);
}

async function loadCrest(code: number): Promise<HTMLImageElement | null> {
  const url = getTeamBadge(code);
  if (!url) return null;
  return (await loadImg(proxyRemoteImageUrl(url), false)) ?? loadImg(url, true);
}

type CardTokens = {
  navyDeep: string;
  navy: string;
  navyLight: string;
  pitch: string;
  pitchStrong: string;
  pitchSoft: string;
  danger: string;
  arrowUp: string;
  arrowDown: string;
  white: string;
  canvas: string;
  slate100: string;
  slate200: string;
  slate500: string;
  slate700: string;
  skyBright: string;
  skyStrong: string;
  bodyFont: string;
};

function readTokens(): CardTokens {
  const s = window.getComputedStyle(document.documentElement);
  const val = (name: string) => s.getPropertyValue(name).trim();
  const bodyFont =
    window.getComputedStyle(document.body).fontFamily || "sans-serif";
  return {
    navyDeep: val("--color-navy-deep"),
    navy: val("--color-navy"),
    navyLight: val("--color-navy-light"),
    pitch: val("--color-pitch"),
    pitchStrong: val("--color-pitch-strong"),
    pitchSoft: val("--color-pitch-soft"),
    danger: val("--color-danger"),
    arrowUp: val("--color-fpl-arrow-up") || val("--color-pitch-strong"),
    arrowDown: val("--color-fpl-arrow-down") || val("--color-danger"),
    white: val("--color-white"),
    canvas: val("--color-canvas"),
    slate100: val("--color-slate-100"),
    slate200: val("--color-slate-200"),
    slate500: val("--color-slate-500"),
    slate700: val("--color-slate-700"),
    skyBright: val("--color-sky-bright"),
    skyStrong: val("--color-sky-strong") || val("--color-sky-bright"),
    bodyFont,
  };
}

type ShareCardPlayerItem = {
  code: number;
  teamCode: number;
  webName: string;
  points: number;
  multiplier: number;
  variant: "top" | "killer" | "lowest";
  badgeText?: string;
};

async function renderLiveRankCanvas(
  data: LiveManagerDashboardData,
  copy: Dictionary["live"],
  locale: Locale
): Promise<string> {
  const W = 1080;
  const H = 1350;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";

  const t = readTokens();
  const isRtl = locale === "ar";
  ctx.direction = isRtl ? "rtl" : "ltr";

  // 1. Clean Studio Canvas Backdrop
  ctx.fillStyle = t.canvas;
  ctx.fillRect(0, 0, W, H);

  // 2. Royal Broadcast Navy Top Arena
  const headerH = 500;
  const grad = ctx.createLinearGradient(0, 0, W, headerH);
  grad.addColorStop(0, t.navyDeep);
  grad.addColorStop(0.6, t.navy);
  grad.addColorStop(1, t.navyLight);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, headerH);

  // Subtle Premier stepped-chevron geometric accent
  ctx.save();
  ctx.globalAlpha = 0.08;
  ctx.strokeStyle = t.pitch;
  ctx.lineWidth = 3;
  for (let i = 0; i < 6; i += 1) {
    const offset = i * 44;
    ctx.beginPath();
    ctx.moveTo(W - 260 + offset, 0);
    ctx.lineTo(W - 120 + offset, headerH * 0.5);
    ctx.lineTo(W - 260 + offset, headerH);
    ctx.stroke();
  }
  ctx.restore();

  // 3. Brand Lockup (Hex-Shield Lion + DOCTOR FPL) + GW Live Pill
  ctx.save();
  ctx.translate(64, 48);
  ctx.scale(0.22, 0.22);
  const crownPath = new Path2D(LION_CROWN_D);
  const bodyPath = new Path2D(LION_HEX_BODY_D);
  ctx.fillStyle = t.pitch;
  ctx.fill(crownPath, "evenodd");
  ctx.fillStyle = t.white;
  ctx.fill(bodyPath);
  ctx.restore();

  ctx.save();
  ctx.direction = "ltr";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.font = canvasFont(900, 34, t.bodyFont);
  ctx.fillStyle = t.white;
  ctx.fillText("DOCTOR", 132, 78);
  const docW = ctx.measureText("DOCTOR ").width;
  ctx.fillStyle = t.pitch;
  ctx.fillText("FPL", 132 + docW, 78);

  // GW Pill on Top-Right
  const gwBadgeText = data.allMatchesFinished
    ? format(copy.shareCanvasFinalGw, { gw: data.gameweekId })
    : format(copy.shareCanvasLiveGw, { gw: data.gameweekId });
  ctx.direction = isRtl ? "rtl" : "ltr";
  ctx.font = canvasFont(800, 22, t.bodyFont);
  const badgeW = ctx.measureText(gwBadgeText).width + 44;
  drawRoundRect(ctx, W - 64 - badgeW, 54, badgeW, 48, 24);
  ctx.fillStyle = t.pitch;
  ctx.fill();
  ctx.fillStyle = t.navyDeep;
  ctx.textAlign = "center";
  ctx.fillText(gwBadgeText, W - 64 - badgeW / 2, 79);
  ctx.restore();

  // 4. Team Name & Manager Name
  ctx.save();
  ctx.textAlign = "center";
  ctx.fillStyle = t.white;
  ctx.font = canvasFont(900, 44, t.bodyFont);
  ctx.fillText(
    fitText(ctx, data.manager.teamName || data.manager.managerName, W - 140),
    W / 2,
    164
  );
  ctx.fillStyle = t.skyBright;
  ctx.font = canvasFont(600, 25, t.bodyFont);
  ctx.fillText(
    fitText(ctx, `${data.manager.managerName} · #${data.manager.id}`, W - 160),
    W / 2,
    208
  );

  // 5. Centerpiece: LIVE OVERALL RANK + ARROW + %
  ctx.fillStyle = t.slate200;
  ctx.font = canvasFont(700, 21, t.bodyFont);
  ctx.fillText(copy.shareCanvasLiveRank, W / 2, 266);

  ctx.direction = "ltr";
  const shownRank = data.rank.postSubsRank;
  const rankStr = `#${numberFormat.format(shownRank)}`;
  ctx.font = canvasFont(900, 92, t.bodyFont);
  ctx.fillStyle = t.white;
  ctx.fillText(rankStr, W / 2, 348);

  // Rank Delta Arrow Pill (with % change)
  const delta = data.rank.rankDelta ?? 0;
  let pctSuffix = "";
  if (data.rank.preGwRank && data.rank.preGwRank > 0 && delta !== 0) {
    const rawPct = (delta / data.rank.preGwRank) * 100;
    const absPct = Math.abs(rawPct);
    const fmtPct = absPct < 1 ? absPct.toFixed(2) : absPct.toFixed(1);
    pctSuffix = ` (${rawPct > 0 ? `+${fmtPct}%` : `-${fmtPct}%`})`;
  }
  const arrowSymbol = delta > 0 ? "▲" : delta < 0 ? "▼" : "—";
  const deltaFormatted =
    delta > 0
      ? `${arrowSymbol} +${numberFormat.format(delta)}${pctSuffix}`
      : delta < 0
        ? `${arrowSymbol} -${numberFormat.format(Math.abs(delta))}${pctSuffix}`
        : copy.kpiRankHold;

  ctx.font = canvasFont(800, 26, t.bodyFont);
  const pillW = Math.max(240, ctx.measureText(deltaFormatted).width + 52);
  drawRoundRect(ctx, (W - pillW) / 2, 398, pillW, 52, 26);
  ctx.fillStyle = delta >= 0 ? t.pitch : t.arrowDown;
  ctx.fill();
  ctx.fillStyle = delta >= 0 ? t.navyDeep : t.white;
  ctx.textBaseline = "middle";
  ctx.fillText(deltaFormatted, W / 2, 425);
  ctx.restore();

  // 6. Floating 4-Column KPI Scoreboard Card (GW Pts | Safety + Gap | GW Average | Total Pts)
  const kpiY = 478;
  const kpiH = 212;
  const kpiX = 56;
  const kpiW = W - 112;
  drawRoundRect(ctx, kpiX, kpiY, kpiW, kpiH, 28);
  ctx.fillStyle = t.white;
  ctx.fill();
  ctx.strokeStyle = t.slate200;
  ctx.lineWidth = 2;
  ctx.stroke();

  const safetyDelta = data.rank.safetyDelta;
  const absSafetyDelta = Math.abs(safetyDelta);
  const gwAvgRaw =
    data.rank.displayOverallAverage ??
    data.rank.overallAverageGross ??
    data.rank.overallAverageNet;
  const gwAvg = data.rank.isOverallAverageOfficialFinal
    ? Math.round(gwAvgRaw)
    : Math.round(gwAvgRaw * 10) / 10;
  const avgDelta = Math.round((data.squad.netGwPoints - gwAvg) * 10) / 10;
  const absAvgDelta = Math.abs(avgDelta);

  type RunItem = { text: string; dir: "ltr" | "rtl" };
  type KpiColumn = {
    label: string;
    value: string;
    accent: string;
    subRuns: RunItem[];
    subStyle: "pill-up" | "pill-down" | "pill-neutral" | "muted" | "none";
  };

  const safetySubRuns: RunItem[] =
    safetyDelta > 0
      ? [
          { text: `+${safetyDelta}`, dir: "ltr" },
          { text: pointUnitForCount(absSafetyDelta, copy), dir: isRtl ? "rtl" : "ltr" },
        ]
      : safetyDelta < 0
        ? [
            { text: `-${absSafetyDelta}`, dir: "ltr" },
            { text: pointUnitForCount(absSafetyDelta, copy), dir: isRtl ? "rtl" : "ltr" },
          ]
        : [{ text: copy.shareCanvasSafetyOnLine, dir: isRtl ? "rtl" : "ltr" }];

  const avgSubRuns: RunItem[] =
    avgDelta > 0
      ? [
          { text: `+${avgDelta}`, dir: "ltr" },
          { text: pointUnitForCount(absAvgDelta, copy), dir: isRtl ? "rtl" : "ltr" },
        ]
      : avgDelta < 0
        ? [
            { text: `-${absAvgDelta}`, dir: "ltr" },
            { text: pointUnitForCount(absAvgDelta, copy), dir: isRtl ? "rtl" : "ltr" },
          ]
        : [];

  const gwRankSubRuns: RunItem[] = data.rank.gwRank
    ? [
        { text: copy.shareCanvasGwRankLabel, dir: isRtl ? "rtl" : "ltr" },
        { text: `#${numberFormat.format(data.rank.gwRank)}`, dir: "ltr" },
      ]
    : [];

  const baseCols: KpiColumn[] = [
    {
      label: copy.shareCanvasGwPts,
      value: `${data.squad.netGwPoints}`,
      accent: t.navy,
      subRuns: gwRankSubRuns,
      subStyle: "muted",
    },
    {
      label: copy.shareCanvasSafety,
      value: `${data.rank.safetyScore}`,
      accent: t.navy,
      subRuns: safetySubRuns,
      subStyle:
        safetyDelta > 0
          ? "pill-up"
          : safetyDelta < 0
            ? "pill-down"
            : "pill-neutral",
    },
    {
      label: copy.shareCanvasGwAvg,
      value: `${gwAvg}`,
      accent: t.skyStrong,
      subRuns: avgSubRuns,
      subStyle: "muted",
    },
    {
      label: copy.shareCanvasTotalPts,
      value: numberFormat.format(data.squad.liveTotalPoints),
      accent: t.navy,
      subRuns: [],
      subStyle: "none",
    },
  ];
  const cols = isRtl ? [...baseCols].reverse() : baseCols;

  const colW = kpiW / cols.length;
  cols.forEach((col, idx) => {
    const cx = kpiX + colW * idx + colW / 2;
    if (idx > 0) {
      ctx.beginPath();
      ctx.moveTo(kpiX + colW * idx, kpiY + 30);
      ctx.lineTo(kpiX + colW * idx, kpiY + kpiH - 30);
      ctx.strokeStyle = t.slate200;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.direction = isRtl ? "rtl" : "ltr";
    ctx.fillStyle = col.accent === t.skyStrong ? t.skyStrong : t.slate500;
    ctx.font = canvasFont(800, 19, t.bodyFont);
    ctx.fillText(fitText(ctx, col.label, colW - 20), cx, kpiY + 42);

    ctx.direction = "ltr";
    ctx.fillStyle = col.accent;
    ctx.font = canvasFont(900, 52, t.bodyFont);
    ctx.fillText(col.value, cx, col.subRuns.length > 0 ? kpiY + 106 : kpiY + 122);

    if (col.subRuns.length > 0) {
      ctx.font = canvasFont(800, 19, t.bodyFont);
      if (
        col.subStyle === "pill-up" ||
        col.subStyle === "pill-down" ||
        col.subStyle === "pill-neutral"
      ) {
        const textW =
          col.subRuns.reduce((sum, r) => {
            ctx.direction = r.dir;
            return sum + ctx.measureText(r.text).width;
          }, 0) +
          Math.max(0, col.subRuns.length - 1) * 7;
        const subW = Math.min(colW - 22, Math.max(106, textW + 28));
        drawRoundRect(ctx, cx - subW / 2, kpiY + 150, subW, 38, 19);
        ctx.fillStyle =
          col.subStyle === "pill-up"
            ? t.arrowUp
            : col.subStyle === "pill-down"
              ? t.arrowDown
              : t.slate200;
        ctx.fill();
        ctx.fillStyle = col.subStyle === "pill-neutral" ? t.navy : t.white;
        drawCenteredRuns(ctx, cx, kpiY + 170, col.subRuns, isRtl, 7);
      } else {
        ctx.fillStyle = t.slate500;
        drawCenteredRuns(ctx, cx, kpiY + 168, col.subRuns, isRtl, 6);
      }
    }
    ctx.restore();
  });

  // 7. Split 4-Player Showcase: Top 2 Performers (Right) | GW Killer + Lowest XI (Left)
  const activeStarters = [...data.squad.pitchStarters, ...data.squad.benchSlots]
    .filter((s) => s.isActiveScoring && s.player !== null);

  const netImpactForSlot = (s: (typeof activeStarters)[number]): number => {
    const eoPct =
      data.rank.playerEoMap[s.element]?.nearEo ??
      s.player?.selectedByPercent ??
      0;
    return (s.effectiveMultiplier - eoPct / 100) * s.rawPoints;
  };

  // Top 2 Performers: highest multiplied GW points, tie-broken by raw pts then highest positive rank boost
  const sortedTop = [...activeStarters].sort(
    (a, b) =>
      b.multipliedPoints - a.multipliedPoints ||
      b.rawPoints - a.rawPoints ||
      netImpactForSlot(b) - netImpactForSlot(a)
  );
  const topTwoSlots = sortedTop.slice(0, 2);
  const topTwoIds = new Set(topTwoSlots.map((s) => s.element));

  const topTwoCards: ShareCardPlayerItem[] = topTwoSlots.map((slot) => ({
    code: slot.player!.code,
    teamCode: slot.player!.teamCode,
    webName: slot.player!.webName,
    points: slot.multipliedPoints,
    multiplier: slot.effectiveMultiplier,
    variant: "top",
  }));

  // Gameweek Killer: true #1 rank killer (calibrated rank.killerPlayer or top scored rival threat)
  let killerCard: ShareCardPlayerItem | null = null;
  if (data.rank.killerPlayer) {
    killerCard = {
      code: data.rank.killerPlayer.player.code,
      teamCode: data.rank.killerPlayer.player.teamCode,
      webName: data.rank.killerPlayer.player.webName,
      points: data.rank.killerPlayer.rawPoints,
      multiplier: 0,
      variant: "killer",
      badgeText: copy.shareCanvasBadgeKiller,
    };
  } else if (data.rank.eoNearRank.threatsScored.length > 0) {
    const th = data.rank.eoNearRank.threatsScored[0]!;
    killerCard = {
      code: th.player.code,
      teamCode: th.player.teamCode,
      webName: th.player.webName,
      points: th.livePoints,
      multiplier: 0,
      variant: "killer",
      badgeText: copy.shareCanvasBadgeKiller,
    };
  }

  // Lowest Scorer in Team: strictly the active starter with the FEWEST GW points (preferring played/started)
  const lowestPool = activeStarters.filter((s) => !topTwoIds.has(s.element));
  const startedLowestPool = lowestPool.filter(
    (s) => s.minutes > 0 || s.allFixturesFinished || s.fixtures.some((f) => f.started)
  );
  const effectiveLowestPool =
    startedLowestPool.length > 0 ? startedLowestPool : lowestPool;

  const lowestSlot = [...effectiveLowestPool].sort(
    (a, b) =>
      a.multipliedPoints - b.multipliedPoints ||
      a.rawPoints - b.rawPoints ||
      (b.player?.nowCost ?? 0) - (a.player?.nowCost ?? 0) ||
      netImpactForSlot(a) - netImpactForSlot(b)
  )[0];

  const lowestCard: ShareCardPlayerItem | null = lowestSlot?.player
    ? {
        code: lowestSlot.player.code,
        teamCode: lowestSlot.player.teamCode,
        webName: lowestSlot.player.webName,
        points: lowestSlot.multipliedPoints,
        multiplier: lowestSlot.effectiveMultiplier,
        variant: "lowest",
        badgeText: copy.shareCanvasBadgeLowest,
      }
    : null;

  const hurtTwoCards: ShareCardPlayerItem[] = [killerCard, lowestCard].filter(
    (c): c is ShareCardPlayerItem => c !== null
  );

  // Place Top Performers on Right (#1 on far right in RTL for natural reading) & Killer + Lowest on Left
  const rightPair = isRtl ? [...topTwoCards].reverse() : topTwoCards;
  const leftPair = hurtTwoCards;

  const allCards = [...leftPair, ...rightPair];
  const [portraits, crests] = await Promise.all([
    Promise.all(allCards.map((c) => loadPortrait(c.code))),
    Promise.all(allCards.map((c) => loadCrest(c.teamCode))),
  ]);

  const portraitByIdx = new Map<ShareCardPlayerItem, HTMLImageElement | null>();
  const crestByIdx = new Map<ShareCardPlayerItem, HTMLImageElement | null>();
  allCards.forEach((card, i) => {
    portraitByIdx.set(card, portraits[i] ?? null);
    crestByIdx.set(card, crests[i] ?? null);
  });

  const centerGap = 36;
  const innerGap = 16;
  const halfW = (kpiW - centerGap) / 2;
  const cardW = (halfW - innerGap) / 2;
  const cardH = 398;
  const headerY = 744;
  const cardY = 778;
  const leftHalfX = kpiX;
  const rightHalfX = kpiX + halfW + centerGap;

  // Vertical Center Divider between the two halves
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(W / 2, headerY - 12);
  ctx.lineTo(W / 2, cardY + cardH);
  ctx.strokeStyle = t.slate200;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();

  // Half Headers
  const drawHalfHeader = (
    cx: number,
    title: string,
    dotColor: string,
    textColor: string
  ) => {
    ctx.save();
    ctx.direction = isRtl ? "rtl" : "ltr";
    ctx.font = canvasFont(800, 23, t.bodyFont);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const textW = ctx.measureText(title).width;
    ctx.fillStyle = textColor;
    ctx.fillText(title, cx, headerY);

    ctx.beginPath();
    const dotX = isRtl ? cx + textW / 2 + 16 : cx - textW / 2 - 16;
    ctx.arc(dotX, headerY, 6, 0, Math.PI * 2);
    ctx.fillStyle = dotColor;
    ctx.fill();
    ctx.restore();
  };

  drawHalfHeader(
    leftHalfX + halfW / 2,
    copy.shareCanvasHurtsHeading,
    t.arrowDown,
    t.arrowDown
  );
  drawHalfHeader(
    rightHalfX + halfW / 2,
    copy.shareCanvasTopTwoHeading,
    t.arrowUp,
    t.navy
  );

  const drawPlayerCard = (card: ShareCardPlayerItem, x: number) => {
    const isKiller = card.variant === "killer";
    const isLowest = card.variant === "lowest";
    const isHurt = isKiller || isLowest;

    drawRoundRect(ctx, x, cardY, cardW, cardH, 24);
    ctx.fillStyle = t.white;
    ctx.fill();
    ctx.strokeStyle = isKiller ? t.arrowDown : t.slate200;
    ctx.lineWidth = isKiller ? 2.5 : 2;
    ctx.stroke();

    // Top dark portrait stage (same broadcast style!)
    ctx.save();
    drawRoundRect(ctx, x + 8, cardY + 8, cardW - 16, 222, 18);
    ctx.fillStyle = t.navyDeep;
    ctx.fill();
    ctx.clip();

    const portrait = portraitByIdx.get(card);
    if (portrait) {
      const targetH = 212;
      const aspect = portrait.width / Math.max(1, portrait.height);
      const targetW = targetH * aspect;
      ctx.drawImage(
        portrait,
        x + (cardW - targetW) / 2,
        cardY + 18,
        targetW,
        targetH
      );
    }
    ctx.restore();

    // Club crest top-left
    const crest = crestByIdx.get(card);
    if (crest) {
      ctx.drawImage(crest, x + 18, cardY + 18, 36, 36);
    }

    // Top-right badge: Captain pill (C / 3×C) OR Role badge (KILLER / LOWEST)
    if (card.badgeText) {
      ctx.save();
      ctx.direction = isRtl ? "rtl" : "ltr";
      ctx.font = canvasFont(900, 15, t.bodyFont);
      const bW = Math.max(64, ctx.measureText(card.badgeText).width + 20);
      drawRoundRect(ctx, x + cardW - 16 - bW, cardY + 18, bW, 30, 15);
      ctx.fillStyle = isKiller ? t.arrowDown : t.slate700;
      ctx.fill();
      ctx.fillStyle = t.white;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(card.badgeText, x + cardW - 16 - bW / 2, cardY + 34);
      ctx.restore();
    } else if (card.multiplier >= 2) {
      ctx.save();
      ctx.direction = "ltr";
      drawRoundRect(ctx, x + cardW - 60, cardY + 18, 44, 30, 15);
      ctx.fillStyle = t.pitch;
      ctx.fill();
      ctx.fillStyle = t.navyDeep;
      ctx.font = canvasFont(900, 17, t.bodyFont);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(
        card.multiplier === 3 ? "3×C" : "C",
        x + cardW - 38,
        cardY + 33
      );
      ctx.restore();
    }

    // Player Name
    ctx.save();
    ctx.direction = "ltr";
    ctx.textAlign = "center";
    ctx.fillStyle = t.navy;
    ctx.font = canvasFont(800, 23, t.bodyFont);
    ctx.fillText(
      fitText(ctx, card.webName, cardW - 22),
      x + cardW / 2,
      cardY + 272
    );

    // Points Capsule
    drawRoundRect(ctx, x + 20, cardY + 306, cardW - 40, 62, 16);
    if (isKiller) {
      ctx.fillStyle = t.arrowDown;
    } else if (isLowest) {
      ctx.fillStyle = t.slate700;
    } else {
      ctx.fillStyle = card.points >= 10 ? t.pitch : t.navyDeep;
    }
    ctx.fill();

    ctx.fillStyle = !isHurt && card.points >= 10 ? t.navyDeep : t.white;
    ctx.font = canvasFont(900, 32, t.bodyFont);
    ctx.textBaseline = "middle";
    ctx.fillText(`${card.points}`, x + cardW / 2, cardY + 338);
    ctx.restore();
  };

  leftPair.forEach((card, idx) => {
    const x = leftHalfX + idx * (cardW + innerGap);
    drawPlayerCard(card, x);
  });

  rightPair.forEach((card, idx) => {
    const x = rightHalfX + idx * (cardW + innerGap);
    drawPlayerCard(card, x);
  });

  // 8. Bottom Facebook Attribution Pill
  const fbText = copy.shareCanvasFollowFb;
  ctx.save();
  ctx.font = canvasFont(700, 22, t.bodyFont);
  const fbTextW = ctx.measureText(fbText).width;
  const pillTotalW = fbTextW + 84;
  const pillX = (W - pillTotalW) / 2;
  const pillY = 1236;

  drawRoundRect(ctx, pillX, pillY, pillTotalW, 56, 28);
  ctx.fillStyle = t.white;
  ctx.fill();
  ctx.strokeStyle = t.slate200;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.save();
  ctx.translate(pillX + 20, pillY + 12);
  ctx.scale(0.88, 0.88);
  ctx.fillStyle = FACEBOOK_BRAND_BLUE;
  ctx.fill(new Path2D(FACEBOOK_MARK_D));
  ctx.restore();

  ctx.fillStyle = t.navy;
  ctx.direction = isRtl ? "rtl" : "ltr";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(fbText, pillX + 64, pillY + 29);
  ctx.restore();

  return canvas.toDataURL("image/png");
}

export function SaveLiveRankImageDialog({
  open,
  onOpenChange,
  data,
  locale,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  data: LiveManagerDashboardData;
  locale: Locale;
}) {
  const copy = getDictionary(locale).live;
  const commonCopy = getDictionary(locale).common;

  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const [rendering, setRendering] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setRendering(true);
    setDataUrl(null);

    renderLiveRankCanvas(data, copy, locale)
      .then((url) => {
        if (!cancelled) setDataUrl(url);
      })
      .catch(() => {
        if (!cancelled)
          toastError("live-share-error", commonCopy.unavailableHeading);
      })
      .finally(() => {
        if (!cancelled) setRendering(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, data, copy, locale, commonCopy.unavailableHeading]);

  const fileName = `doctorfpl-gw${data.gameweekId}-rank-${data.manager.id}.png`;

  const handleDownload = () => {
    if (!dataUrl) return;
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = fileName;
    a.click();
    toastSuccess("live-share-download", copy.shareDownloadedToast);
  };

  const handleNativeShare = async () => {
    if (!dataUrl) return;
    try {
      const blob = await (await fetch(dataUrl)).blob();
      const file = new File([blob], fileName, { type: "image/png" });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: copy.shareDialogTitle,
        });
        return;
      }
      handleDownload();
    } catch {
      // User dismissed native share sheet.
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="max-w-[var(--live-share-dialog-w)] overflow-x-hidden p-3.5 sm:p-4"
      >
        <DialogDescription className="sr-only">
          {copy.shareDialogDesc}
        </DialogDescription>

        {/* Clean Top Header Bar with Unobstructed Close (X) Button Above the Image */}
        <div className="flex items-center justify-between gap-2">
          <DialogTitle className="font-sans text-sm font-extrabold text-navy">
            {copy.shareDialogTitle}
          </DialogTitle>
          <DialogClose
            aria-label={commonCopy.close}
            className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-slate-600 transition-colors hover:bg-slate-100 hover:text-navy"
          >
            <X aria-hidden="true" className="size-4" />
          </DialogClose>
        </div>

        {/* High-Resolution Broadcast Card Preview */}
        <div className="flex min-h-72 items-center justify-center overflow-hidden rounded-2xl border border-slate-200 bg-slate-100">
          {rendering || !dataUrl ? (
            <DoctorFplSectionLoader locale={locale} scene="section" compact />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={dataUrl}
              alt={copy.shareDialogTitle}
              className="max-h-[66vh] w-auto object-contain"
            />
          )}
        </div>

        {/* Clean Compact 2-Button Action Row: Download & Share Only */}
        <div className="grid grid-cols-2 gap-2.5">
          <Button
            type="button"
            size="sm"
            onClick={handleDownload}
            disabled={!dataUrl}
            className="btn-tactile-pitch h-9 gap-1.5 rounded-xl text-xs font-extrabold"
          >
            <Download aria-hidden="true" className="size-3.5" />
            <span>{copy.shareDownloadBtn}</span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={handleNativeShare}
            disabled={!dataUrl}
            className="h-9 gap-1.5 rounded-xl text-xs font-extrabold text-navy"
          >
            <Share2 aria-hidden="true" className="size-3.5" />
            <span>{copy.shareNativeBtn}</span>
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
