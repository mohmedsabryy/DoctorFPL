"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Download, Share2 } from "lucide-react";
import {
  FACEBOOK_BRAND_BLUE,
  FACEBOOK_MARK_D,
  LION_CROWN_D,
  LION_HEX_BODY_D,
} from "@/components/brand-icons";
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
import { getPlayerImage } from "@/lib/player-image";
import { getTeamBadge } from "@/lib/team-badge";
import { toastError, toastSuccess } from "@/lib/toast";
import type { LiveManagerDashboardData } from "@/server/services/live-rank";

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
    const proxied = `/_next/image?url=${encodeURIComponent(hd)}&w=384&q=95`;
    const viaProxy = await loadImg(proxied, false);
    if (viaProxy) return viaProxy;
  }
  const fallback = getPlayerImage(code, 110);
  if (!fallback) return null;
  const proxiedFb = `/_next/image?url=${encodeURIComponent(fallback)}&w=256&q=95`;
  return (await loadImg(proxiedFb, false)) ?? loadImg(fallback, true);
}

async function loadCrest(code: number): Promise<HTMLImageElement | null> {
  const url = getTeamBadge(code);
  if (!url) return null;
  const proxied = `/_next/image?url=${encodeURIComponent(url)}&w=96&q=95`;
  return (await loadImg(proxied, false)) ?? loadImg(url, true);
}

type CardTokens = {
  navyDeep: string;
  navy: string;
  navyLight: string;
  pitch: string;
  pitchStrong: string;
  pitchSoft: string;
  danger: string;
  white: string;
  canvas: string;
  slate100: string;
  slate200: string;
  slate500: string;
  slate700: string;
  skyBright: string;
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
    white: val("--color-white"),
    canvas: val("--color-canvas"),
    slate100: val("--color-slate-100"),
    slate200: val("--color-slate-200"),
    slate500: val("--color-slate-500"),
    slate700: val("--color-slate-700"),
    skyBright: val("--color-sky-bright"),
    bodyFont,
  };
}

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
  const headerH = 520;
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
  ctx.translate(64, 52);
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
  ctx.fillText("DOCTOR", 132, 82);
  const docW = ctx.measureText("DOCTOR ").width;
  ctx.fillStyle = t.pitch;
  ctx.fillText("FPL", 132 + docW, 82);

  // GW Pill on Top-Right
  const gwBadgeText = data.allMatchesFinished
    ? format(copy.shareCanvasFinalGw, { gw: data.gameweekId })
    : format(copy.shareCanvasLiveGw, { gw: data.gameweekId });
  ctx.font = canvasFont(800, 22, t.bodyFont);
  const badgeW = ctx.measureText(gwBadgeText).width + 44;
  drawRoundRect(ctx, W - 64 - badgeW, 58, badgeW, 48, 24);
  ctx.fillStyle = t.pitch;
  ctx.fill();
  ctx.fillStyle = t.navyDeep;
  ctx.textAlign = "center";
  ctx.fillText(gwBadgeText, W - 64 - badgeW / 2, 83);
  ctx.restore();

  // 4. Team Name & Manager Name
  ctx.save();
  ctx.textAlign = "center";
  ctx.fillStyle = t.white;
  ctx.font = canvasFont(900, 46, t.bodyFont);
  ctx.fillText(
    fitText(ctx, data.manager.teamName || data.manager.managerName, W - 140),
    W / 2,
    176
  );
  ctx.fillStyle = t.skyBright;
  ctx.font = canvasFont(600, 26, t.bodyFont);
  ctx.fillText(
    fitText(ctx, `${data.manager.managerName} · #${data.manager.id}`, W - 160),
    W / 2,
    222
  );

  // 5. Centerpiece: LIVE OVERALL RANK + ARROW
  ctx.fillStyle = t.slate200;
  ctx.font = canvasFont(700, 22, t.bodyFont);
  ctx.fillText(copy.shareCanvasLiveRank, W / 2, 286);

  ctx.direction = "ltr";
  const rankStr = `#${numberFormat.format(data.rank.estimatedLiveRank)}`;
  ctx.font = canvasFont(900, 96, t.bodyFont);
  ctx.fillStyle = t.white;
  ctx.fillText(rankStr, W / 2, 368);

  // Rank Delta Arrow Pill
  const delta = data.rank.rankDelta ?? 0;
  const arrowSymbol = delta > 0 ? "▲" : delta < 0 ? "▼" : "—";
  const deltaFormatted =
    delta > 0
      ? `${arrowSymbol} +${numberFormat.format(delta)}`
      : delta < 0
        ? `${arrowSymbol} -${numberFormat.format(Math.abs(delta))}`
        : copy.kpiRankHold;

  ctx.font = canvasFont(800, 28, t.bodyFont);
  const pillW = Math.max(220, ctx.measureText(deltaFormatted).width + 56);
  drawRoundRect(ctx, (W - pillW) / 2, 420, pillW, 54, 27);
  ctx.fillStyle = delta >= 0 ? t.pitch : t.danger;
  ctx.fill();
  ctx.fillStyle = delta >= 0 ? t.navyDeep : t.white;
  ctx.fillText(deltaFormatted, W / 2, 448);
  ctx.restore();

  // 6. Floating 3-Column KPI Scoreboard Card
  const kpiY = 500;
  const kpiH = 190;
  const kpiX = 56;
  const kpiW = W - 112;
  drawRoundRect(ctx, kpiX, kpiY, kpiW, kpiH, 28);
  ctx.fillStyle = t.white;
  ctx.fill();
  ctx.strokeStyle = t.slate200;
  ctx.lineWidth = 2;
  ctx.stroke();

  const safetySign =
    data.rank.safetyDelta > 0
      ? `+${data.rank.safetyDelta}`
      : `${data.rank.safetyDelta}`;
  const cols = [
    {
      label: copy.shareCanvasGwPts,
      value: `${data.squad.netGwPoints}`,
      accent: t.navy,
    },
    {
      label: copy.shareCanvasSafety,
      value: safetySign,
      accent: data.rank.safetyDelta >= 0 ? t.pitchStrong : t.danger,
    },
    {
      label: copy.shareCanvasTotalPts,
      value: numberFormat.format(data.squad.liveTotalPoints),
      accent: t.navy,
    },
  ];

  const colW = kpiW / 3;
  cols.forEach((col, idx) => {
    const cx = kpiX + colW * idx + colW / 2;
    if (idx > 0) {
      ctx.beginPath();
      ctx.moveTo(kpiX + colW * idx, kpiY + 34);
      ctx.lineTo(kpiX + colW * idx, kpiY + kpiH - 34);
      ctx.strokeStyle = t.slate200;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.save();
    ctx.textAlign = "center";
    ctx.fillStyle = t.slate500;
    ctx.font = canvasFont(700, 21, t.bodyFont);
    ctx.fillText(col.label, cx, kpiY + 58);

    ctx.direction = "ltr";
    ctx.fillStyle = col.accent;
    ctx.font = canvasFont(900, 58, t.bodyFont);
    ctx.fillText(col.value, cx, kpiY + 132);
    ctx.restore();
  });

  // 7. Top 4 Performers Showcase
  const topPerformers = [...data.squad.pitchStarters, ...data.squad.benchSlots]
    .filter((s) => s.isActiveScoring && s.player !== null)
    .sort(
      (a, b) =>
        b.multipliedPoints - a.multipliedPoints || b.rawPoints - a.rawPoints
    )
    .slice(0, 4);

  const [portraits, crests] = await Promise.all([
    Promise.all(
      topPerformers.map((s) =>
        s.player ? loadPortrait(s.player.code) : Promise.resolve(null)
      )
    ),
    Promise.all(
      topPerformers.map((s) =>
        s.player ? loadCrest(s.player.teamCode) : Promise.resolve(null)
      )
    ),
  ]);

  ctx.save();
  ctx.textAlign = "center";
  ctx.fillStyle = t.navy;
  ctx.font = canvasFont(800, 26, t.bodyFont);
  ctx.fillText(copy.shareCanvasTopStars, W / 2, 756);
  ctx.restore();

  const cardGap = 20;
  const starCardW = (kpiW - cardGap * 3) / 4;
  const starCardH = 380;
  const starY = 790;

  topPerformers.forEach((slot, idx) => {
    const x = kpiX + idx * (starCardW + cardGap);
    drawRoundRect(ctx, x, starY, starCardW, starCardH, 24);
    ctx.fillStyle = t.white;
    ctx.fill();
    ctx.strokeStyle = t.slate200;
    ctx.lineWidth = 2;
    ctx.stroke();

    // Top dark portrait stage
    ctx.save();
    drawRoundRect(ctx, x + 8, starY + 8, starCardW - 16, 218, 18);
    ctx.fillStyle = t.navyDeep;
    ctx.fill();
    ctx.clip();

    const portrait = portraits[idx];
    if (portrait) {
      const targetH = 208;
      const aspect = portrait.width / Math.max(1, portrait.height);
      const targetW = targetH * aspect;
      ctx.drawImage(
        portrait,
        x + (starCardW - targetW) / 2,
        starY + 18,
        targetW,
        targetH
      );
    }
    ctx.restore();

    // Club crest
    const crest = crests[idx];
    if (crest) {
      ctx.drawImage(crest, x + 18, starY + 18, 36, 36);
    }

    // Captain Pill
    if (slot.effectiveMultiplier >= 2) {
      ctx.save();
      ctx.direction = "ltr";
      drawRoundRect(ctx, x + starCardW - 62, starY + 18, 44, 30, 15);
      ctx.fillStyle = t.pitch;
      ctx.fill();
      ctx.fillStyle = t.navyDeep;
      ctx.font = canvasFont(900, 17, t.bodyFont);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(
        slot.effectiveMultiplier === 3 ? "3×C" : "C",
        x + starCardW - 40,
        starY + 33
      );
      ctx.restore();
    }

    // Player Name
    ctx.save();
    ctx.direction = "ltr";
    ctx.textAlign = "center";
    ctx.fillStyle = t.navy;
    ctx.font = canvasFont(800, 24, t.bodyFont);
    ctx.fillText(
      fitText(ctx, slot.player?.webName ?? "---", starCardW - 24),
      x + starCardW / 2,
      starY + 266
    );

    // Points Capsule
    drawRoundRect(ctx, x + 22, starY + 296, starCardW - 44, 58, 16);
    ctx.fillStyle = slot.multipliedPoints >= 10 ? t.pitch : t.navyDeep;
    ctx.fill();
    ctx.fillStyle = slot.multipliedPoints >= 10 ? t.navyDeep : t.white;
    ctx.font = canvasFont(900, 32, t.bodyFont);
    ctx.textBaseline = "middle";
    ctx.fillText(`${slot.multipliedPoints}`, x + starCardW / 2, starY + 326);
    ctx.restore();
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
  const [copied, setCopied] = useState(false);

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
        if (!cancelled) toastError("live-share-error", commonCopy.unavailableHeading);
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

  const handleCopy = async () => {
    if (!dataUrl) return;
    try {
      const blob = await (await fetch(dataUrl)).blob();
      await navigator.clipboard.write([
        new ClipboardItem({ "image/png": blob }),
      ]);
      setCopied(true);
      toastSuccess("live-share-copy", copy.shareCopiedToast);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      handleDownload();
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[var(--live-share-dialog-w)] overflow-x-hidden">
        <DialogHeader className="sr-only">
          <DialogTitle>{copy.shareDialogTitle}</DialogTitle>
          <DialogDescription>{copy.shareDialogDesc}</DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="flex min-h-72 items-center justify-center overflow-hidden rounded-2xl border border-slate-200 bg-slate-100">
            {rendering || !dataUrl ? (
              <Spinner className="size-7 text-navy" />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={dataUrl}
                alt={copy.shareDialogTitle}
                className="max-h-[68vh] w-auto object-contain"
              />
            )}
          </div>

          <div className="grid grid-cols-3 gap-2">
            <Button
              type="button"
              onClick={handleDownload}
              disabled={!dataUrl}
              className="btn-tactile-pitch gap-1.5 font-bold"
            >
              <Download aria-hidden="true" className="size-4" />
              <span className="truncate">{copy.shareDownloadBtn}</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={handleNativeShare}
              disabled={!dataUrl}
              className="gap-1.5 font-bold"
            >
              <Share2 aria-hidden="true" className="size-4" />
              <span className="truncate">{copy.shareNativeBtn}</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={handleCopy}
              disabled={!dataUrl}
              className="gap-1.5 font-bold"
            >
              {copied ? (
                <Check aria-hidden="true" className="size-4 text-pitch-strong" />
              ) : (
                <Copy aria-hidden="true" className="size-4" />
              )}
              <span className="truncate">
                {copied ? copy.shareCopiedBtn : copy.shareCopyBtn}
              </span>
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
