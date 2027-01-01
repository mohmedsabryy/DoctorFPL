"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Copy, Download, Share2, X } from "lucide-react";
import {
  FACEBOOK_BRAND_BLUE,
  FACEBOOK_MARK_D,
  LION_CROWN_D,
  LION_HEX_BODY_D,
} from "@/components/brand-icons";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { DoctorFplSectionLoader } from "@/components/ui/doctor-fpl-loader";
import { dirFor, type Locale } from "@/i18n/config";
import { format, getDictionary, type Dictionary } from "@/i18n/dictionaries";
import { trackEvent } from "@/lib/analytics";
import { proxyRemoteImageUrl } from "@/lib/image-proxy";
import { exportLiveTeamGraphic } from "@/lib/live-team-exporter";
import { getPlayerImage } from "@/lib/player-image";
import type { StudioExportResult } from "@/lib/studio-exporter";
import { getTeamBadge } from "@/lib/team-badge";
import { toastError, toastSuccess } from "@/lib/toast";
import { cn } from "@/lib/utils";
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

export type LiveShareCardMode = "pitch" | "rank";

export function SaveLiveRankImageDialog({
  open,
  onOpenChange,
  data,
  locale,
  subsMode = "post",
  initialMode = "pitch",
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  data: LiveManagerDashboardData;
  locale: Locale;
  subsMode?: "post" | "pre";
  initialMode?: LiveShareCardMode;
}) {
  const copy = getDictionary(locale).live;
  const commonCopy = getDictionary(locale).common;

  const [mode, setMode] = useState<LiveShareCardMode>(initialMode);
  const [graphicLocale, setGraphicLocale] = useState<Locale>(locale);
  const [result, setResult] = useState<StudioExportResult | null>(null);
  const [rendering, setRendering] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (open) {
      setMode(initialMode);
      setGraphicLocale(locale);
      setCopied(false);
    }
  }, [open, initialMode, locale]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setRendering(true);

    const task: Promise<StudioExportResult> =
      mode === "pitch"
        ? exportLiveTeamGraphic({ data, subsMode, graphicLocale })
        : renderLiveRankCanvas(
            data,
            getDictionary(graphicLocale).live,
            graphicLocale
          ).then(async (url) => {
            if (!url) throw new Error("empty_rank_canvas");
            const blob = await (await fetch(url)).blob();
            return {
              blob,
              dataUrl: url,
              filename: `doctorfpl-gw${data.gameweekId}-rank-${data.manager.id}-${graphicLocale}.png`,
            };
          });

    task
      .then((res) => {
        if (!cancelled) setResult(res);
      })
      .catch(() => {
        if (!cancelled) {
          setResult(null);
          toastError("live-share-error", commonCopy.unavailableHeading);
        }
      })
      .finally(() => {
        if (!cancelled) setRendering(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, mode, data, subsMode, graphicLocale, commonCopy.unavailableHeading]);

  const handleDownload = useCallback(() => {
    if (!result) return;
    const a = document.createElement("a");
    a.href = result.dataUrl;
    a.download = result.filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    trackEvent("live_rank_export_png", {
      mode,
      action: "download",
      lang: graphicLocale,
    });
    toastSuccess(
      "live-share-download",
      mode === "pitch"
        ? copy.sharePitchDownloadedToast
        : copy.shareDownloadedToast
    );
  }, [
    result,
    mode,
    graphicLocale,
    copy.sharePitchDownloadedToast,
    copy.shareDownloadedToast,
  ]);

  const handleCopy = useCallback(async () => {
    if (!result) return;
    try {
      if (
        typeof navigator !== "undefined" &&
        navigator.clipboard &&
        typeof window.ClipboardItem !== "undefined"
      ) {
        await navigator.clipboard.write([
          new window.ClipboardItem({ "image/png": result.blob }),
        ]);
        trackEvent("live_rank_export_png", {
          mode,
          action: "copy",
          lang: graphicLocale,
        });
        setCopied(true);
        toastSuccess(
          "live-share-copy",
          mode === "pitch" ? copy.sharePitchCopiedToast : copy.shareCopiedToast
        );
        window.setTimeout(() => setCopied(false), 1800);
      } else {
        handleDownload();
      }
    } catch {
      toastError("live-share-copy-err", commonCopy.unavailableHeading);
    }
  }, [
    result,
    mode,
    graphicLocale,
    copy.sharePitchCopiedToast,
    copy.shareCopiedToast,
    commonCopy.unavailableHeading,
    handleDownload,
  ]);

  const handleNativeShare = useCallback(async () => {
    if (!result) return;
    try {
      const file = new File([result.blob], result.filename, {
        type: "image/png",
      });
      if (
        typeof navigator !== "undefined" &&
        navigator.share &&
        navigator.canShare?.({ files: [file] })
      ) {
        await navigator.share({
          files: [file],
          title:
            data.manager.teamName ||
            data.manager.managerName ||
            copy.shareDialogTitle,
        });
        trackEvent("live_rank_export_png", {
          mode,
          action: "share",
          lang: graphicLocale,
        });
        return;
      }
      handleDownload();
    } catch (err) {
      if ((err as Error)?.name !== "AbortError") {
        toastError("live-share-native-err", commonCopy.unavailableHeading);
      }
    }
  }, [
    result,
    mode,
    graphicLocale,
    data.manager.teamName,
    data.manager.managerName,
    copy.shareDialogTitle,
    commonCopy.unavailableHeading,
    handleDownload,
  ]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        dir={dirFor(locale)}
        showCloseButton={false}
        className="dream-team-modal-max-w grid-cols-1 gap-3 overflow-hidden overflow-x-hidden p-3.5 sm:p-4"
      >
        <DialogDescription className="sr-only">
          {copy.shareDialogDesc}
        </DialogDescription>

        {/* Clean Top Header Bar with Unobstructed Close (X) Button */}
        <div className="flex items-center justify-between gap-2">
          <DialogTitle className="font-sans text-sm font-extrabold text-navy-deep sm:text-base">
            {copy.shareDialogTitle}
          </DialogTitle>
          <DialogClose
            aria-label={commonCopy.close}
            className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-slate-600 transition-colors hover:bg-slate-100 hover:text-navy"
          >
            <X aria-hidden="true" className="size-4" />
          </DialogClose>
        </div>

        {/* Mode Switcher (`Squad Pitch` | `Rank Card`) + Compact Language Pill */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            role="tablist"
            className="inline-flex items-center rounded-xl bg-slate-100 p-0.5"
          >
            {(
              [
                { id: "pitch", label: copy.shareModePitch },
                { id: "rank", label: copy.shareModeRank },
              ] as const
            ).map((tab) => {
              const active = mode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setMode(tab.id)}
                  className={cn(
                    "cursor-pointer rounded-lg px-2.5 py-1 text-xs font-bold transition-colors",
                    active
                      ? "bg-navy text-white shadow-xs"
                      : "text-slate-600 hover:text-navy"
                  )}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div
            aria-label={copy.shareGraphicLangLabel}
            className="inline-flex items-center rounded-xl bg-slate-100 p-0.5"
          >
            {(["ar", "en"] as Locale[]).map((gl) => {
              const active = graphicLocale === gl;
              return (
                <button
                  key={gl}
                  type="button"
                  onClick={() => setGraphicLocale(gl)}
                  className={cn(
                    "cursor-pointer rounded-lg px-2.5 py-1 text-xs font-bold transition-colors",
                    active
                      ? "bg-navy text-white shadow-xs"
                      : "text-slate-600 hover:text-navy"
                  )}
                >
                  {gl === "ar"
                    ? ("عربي" /* i18n-exempt: language toggle label */)
                    : ("EN" /* i18n-exempt: language toggle label */)}
                </button>
              );
            })}
          </div>
        </div>

        {/* High-Resolution 2x Retina Preview */}
        <div
          className={cn(
            "dream-team-preview-well relative flex items-center justify-center overflow-hidden rounded-2xl border border-slate-200/90",
            mode === "pitch" ? "bg-navy-deep" : "bg-slate-100"
          )}
        >
          {rendering ? (
            <div className="flex flex-col items-center justify-center py-16">
              <DoctorFplSectionLoader locale={locale} scene="section" compact />
            </div>
          ) : result ? (
            /* eslint-disable-next-line @next/next/no-img-element -- Canvas2D data URL preview */
            <img
              src={result.dataUrl}
              alt={copy.shareDialogTitle}
              className="dream-team-preview-img block h-auto w-full object-contain"
            />
          ) : (
            <div className="py-12 text-center text-xs font-semibold text-white/75">
              {commonCopy.unavailableHeading}
            </div>
          )}
        </div>

        {/* Tactile 3-Button Action Row: Download · Share · Copy */}
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            disabled={rendering || !result}
            onClick={handleDownload}
            className="btn-tactile-pitch inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-extrabold text-navy-deep disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Download aria-hidden="true" className="size-3.5 shrink-0" />
            <span>{copy.shareDownloadBtn}</span>
          </button>

          <button
            type="button"
            disabled={rendering || !result}
            onClick={handleNativeShare}
            className="btn-tactile-navy inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-extrabold text-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Share2 aria-hidden="true" className="size-3.5 shrink-0" />
            <span>{copy.shareNativeBtn}</span>
          </button>

          <button
            type="button"
            disabled={rendering || !result}
            onClick={handleCopy}
            className="inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-navy transition-colors hover:border-navy/30 hover:bg-slate-50 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {copied ? (
              <Check
                aria-hidden="true"
                className="size-3.5 shrink-0 text-pitch-strong"
              />
            ) : (
              <Copy aria-hidden="true" className="size-3.5 shrink-0" />
            )}
            <span>{copied ? copy.shareCopiedBtn : copy.shareCopyBtn}</span>
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
