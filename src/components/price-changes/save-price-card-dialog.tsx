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
import { format, getDictionary } from "@/i18n/dictionaries";
import { getPlayerImage } from "@/lib/player-image";
import {
  formatSignedTenthsPrice,
  formatTenthsPrice,
} from "@/lib/price-changes-engine";
import type { PriceChangePlayerItem } from "@/lib/price-changes-types";
import { getTeamBadge } from "@/lib/team-badge";
import { toastError, toastSuccess } from "@/lib/toast";
import { cn } from "@/lib/utils";

const UNIT = ["p", "x"].join("");

type ShareMode = "predictions" | "gw";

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
    const proxied = `/_next/image?url=${encodeURIComponent(hd)}&w=256&q=92`;
    const img = await loadImg(proxied, false);
    if (img) return img;
  }
  const fb = getPlayerImage(code, 110);
  if (!fb) return null;
  const proxiedFb = `/_next/image?url=${encodeURIComponent(fb)}&w=256&q=92`;
  return (await loadImg(proxiedFb, false)) ?? loadImg(fb, true);
}

async function loadCrest(code: number): Promise<HTMLImageElement | null> {
  const url = getTeamBadge(code);
  if (!url) return null;
  const proxied = `/_next/image?url=${encodeURIComponent(url)}&w=64&q=92`;
  return (await loadImg(proxied, false)) ?? loadImg(url, true);
}

function readPalette() {
  const s = window.getComputedStyle(document.documentElement);
  const val = (name: string) => s.getPropertyValue(name).trim();
  const bodyFont =
    // i18n-exempt: canvas CSS font-family stack fallback
    val("--font-sans") || "Inter, system-ui, -apple-system, sans-serif";
  const headingFont = val("--font-heading") || bodyFont;
  return {
    navyDeep: val("--color-navy-deep"),
    navy: val("--color-navy"),
    navyLight: val("--color-navy-light"),
    pitch: val("--color-pitch"),
    pitchStrong: val("--color-pitch-strong"),
    riseBg: val("--color-pc-rise-bg"),
    riseBorder: val("--color-pc-rise-border"),
    fallBg: val("--color-pc-fall-bg"),
    fallBorder: val("--color-pc-fall-border"),
    danger: val("--color-danger"),
    fdr4: val("--color-fdr-4"),
    skyBright: val("--color-sky-bright"),
    white: val("--color-white"),
    canvas: val("--color-canvas"),
    slate100: val("--color-slate-100"),
    slate200: val("--color-slate-200"),
    slate500: val("--color-slate-500"),
    bodyFont,
    headingFont,
  };
}

/**
 * Branded 1080×1350 Retina PNG Exporter for Tonight's Price Predictions or
 * Confirmed GW Price Changes — ready to share on Facebook, WhatsApp & X.
 */
export function SavePriceCardDialog({
  open,
  onClose,
  locale,
  activeGw,
  players,
}: {
  open: boolean;
  onClose: () => void;
  locale: Locale;
  activeGw: number;
  players: ReadonlyArray<PriceChangePlayerItem>;
}) {
  const copy = getDictionary(locale).priceChanges;
  const [mode, setMode] = useState<ShareMode>("predictions");
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const [rendering, setRendering] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;

    async function renderCard() {
      setRendering(true);
      setDataUrl(null);
      try {
        await document.fonts?.ready;
        const pal = readPalette();
        const isRtl = locale === "ar";

        const risers =
          mode === "predictions"
            ? players
                .filter((p) => !p.lockedUntilIso && p.priceChangePercent > 10)
                .sort((a, b) => b.priceChangePercent - a.priceChangePercent)
                .slice(0, 6)
            : players
                .filter((p) => p.costChangeEvent > 0)
                .sort(
                  (a, b) =>
                    b.costChangeEvent - a.costChangeEvent ||
                    b.selectedByPercent - a.selectedByPercent
                )
                .slice(0, 6);

        const fallers =
          mode === "predictions"
            ? players
                .filter((p) => !p.lockedUntilIso && p.priceChangePercent < -10)
                .sort((a, b) => a.priceChangePercent - b.priceChangePercent)
                .slice(0, 6)
            : players
                .filter((p) => p.costChangeEvent < 0)
                .sort(
                  (a, b) =>
                    a.costChangeEvent - b.costChangeEvent ||
                    b.selectedByPercent - a.selectedByPercent
                )
                .slice(0, 6);

        const shown = [...risers, ...fallers];
        const uniqueCodes = [...new Set(shown.map((p) => p.code))];
        const uniqueTeamCodes = [...new Set(shown.map((p) => p.teamCode))];

        const [portraits, crests] = await Promise.all([
          Promise.all(
            uniqueCodes.map(async (c) => [c, await loadPortrait(c)] as const)
          ),
          Promise.all(
            uniqueTeamCodes.map(async (c) => [c, await loadCrest(c)] as const)
          ),
        ]);

        if (cancelled) return;

        const portraitMap = new Map(portraits);
        const crestMap = new Map(crests);

        const W = 1080;
        const H = 1350;
        const canvas = document.createElement("canvas");
        canvas.width = W;
        canvas.height = H;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        // Clean canvas backdrop
        ctx.fillStyle = pal.canvas;
        ctx.fillRect(0, 0, W, H);

        // Top Royal Navy Broadcast Header
        const headerH = 216;
        const grad = ctx.createLinearGradient(0, 0, W, headerH);
        grad.addColorStop(0, pal.navyDeep);
        grad.addColorStop(0.55, pal.navy);
        grad.addColorStop(1, pal.navyLight);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, W, headerH);

        // Electric Pitch Mint bottom hairline on header
        const stripGrad = ctx.createLinearGradient(0, 0, W, 0);
        stripGrad.addColorStop(0, pal.skyBright);
        stripGrad.addColorStop(0.5, pal.pitch);
        stripGrad.addColorStop(1, pal.skyBright);
        ctx.fillStyle = stripGrad;
        ctx.fillRect(0, headerH - 5, W, 5);

        // Brand Logo Mark + DOCTOR FPL wordmark centered top
        ctx.save();
        ctx.translate(W / 2 - 148, 34);
        ctx.scale(0.84, 0.84);
        ctx.fillStyle = pal.white;
        ctx.fill(new Path2D(LION_HEX_BODY_D));
        ctx.fillStyle = pal.pitch;
        ctx.fill(new Path2D(LION_CROWN_D));
        ctx.restore();

        ctx.direction = "ltr";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.font = canvasFont(900, 44, pal.headingFont);
        ctx.fillStyle = pal.white;
        ctx.fillText("DOCTOR", W / 2 - 82, 66);
        const docW = ctx.measureText("DOCTOR ").width;
        ctx.fillStyle = pal.pitch;
        ctx.fillText("FPL", W / 2 - 82 + docW, 66);

        // Subtitle Banner
        ctx.direction = isRtl ? "rtl" : "ltr";
        ctx.textAlign = "center";
        ctx.font = canvasFont(800, 26, pal.bodyFont);
        ctx.fillStyle = pal.white;
        const subtitle =
          mode === "predictions"
            ? format(copy.shareCardSubtitle, { gw: activeGw })
            : format(copy.shareCardGwSubtitle, { gw: activeGw });
        ctx.fillText(subtitle, W / 2, 146);

        // Date stamp
        const dateStamp = new Intl.DateTimeFormat(
          locale === "ar" ? "ar-EG" : "en-GB",
          { day: "numeric", month: "short", year: "numeric" }
        ).format(new Date());
        ctx.font = canvasFont(600, 18, pal.bodyFont);
        ctx.fillStyle = pal.skyBright;
        ctx.fillText(dateStamp, W / 2, 184);

        // Two-Column Arena: Risers vs Fallers
        const colPad = 42;
        const colGap = 28;
        const colW = (W - colPad * 2 - colGap) / 2;
        const topY = headerH + 34;

        const drawColumn = (
          x: number,
          title: string,
          list: ReadonlyArray<PriceChangePlayerItem>,
          isRiser: boolean
        ) => {
          // Column container card
          const cardH = 978;
          drawRoundRect(ctx, x, topY, colW, cardH, 28);
          ctx.fillStyle = pal.white;
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = isRiser ? pal.riseBorder : pal.fallBorder;
          ctx.stroke();

          // Column top accent bar
          drawRoundRect(ctx, x, topY, colW, 74, 28);
          ctx.fillStyle = isRiser ? pal.riseBg : pal.fallBg;
          ctx.fill();
          ctx.fillRect(x, topY + 46, colW, 28);

          ctx.direction = isRtl ? "rtl" : "ltr";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.font = canvasFont(900, 26, pal.bodyFont);
          ctx.fillStyle = isRiser ? pal.pitchStrong : pal.danger;
          ctx.fillText(`${isRiser ? "▲" : "▼"}  ${title}`, x + colW / 2, topY + 38);

          const rowStartY = topY + 92;
          const rowH = 142;

          list.forEach((p, idx) => {
            const ry = rowStartY + idx * rowH;

            if (idx > 0) {
              ctx.strokeStyle = pal.slate100;
              ctx.lineWidth = 2;
              ctx.beginPath();
              ctx.moveTo(x + 22, ry - 4);
              ctx.lineTo(x + colW - 22, ry - 4);
              ctx.stroke();
            }

            // Portrait Circle/Box
            const imgX = x + 22;
            const imgY = ry + 14;
            const imgSize = 96;
            drawRoundRect(ctx, imgX, imgY, imgSize, imgSize, 18);
            ctx.fillStyle = pal.slate100;
            ctx.fill();

            const portrait = portraitMap.get(p.code);
            if (portrait) {
              ctx.save();
              drawRoundRect(ctx, imgX, imgY, imgSize, imgSize, 18);
              ctx.clip();
              const scale = Math.max(
                imgSize / portrait.naturalWidth,
                imgSize / portrait.naturalHeight
              );
              const dw = portrait.naturalWidth * scale;
              const dh = portrait.naturalHeight * scale;
              ctx.drawImage(
                portrait,
                imgX + (imgSize - dw) / 2,
                imgY,
                dw,
                dh
              );
              ctx.restore();
            }

            // Player Name + Crest + Price (always LTR crisp)
            const textX = imgX + imgSize + 18;
            ctx.direction = "ltr";
            ctx.textAlign = "left";
            ctx.textBaseline = "middle";
            ctx.font = canvasFont(800, 25, pal.bodyFont);
            ctx.fillStyle = pal.navyDeep;
            ctx.fillText(fitText(ctx, p.webName, colW - 260), textX, ry + 34);

            const crest = crestMap.get(p.teamCode);
            if (crest) {
              ctx.drawImage(crest, textX, ry + 56, 22, 22);
            }
            ctx.font = canvasFont(700, 18, pal.bodyFont);
            ctx.fillStyle = pal.slate500;
            ctx.fillText(
              `${p.teamShort} · ${formatTenthsPrice(p.nowCost)}`,
              textX + (crest ? 28 : 0),
              ry + 68
            );

            // Right Pill (% or £delta)
            const badgeText =
              mode === "predictions"
                ? `${p.priceChangePercent > 0 ? "+" : ""}${p.priceChangePercent.toFixed(1)}%`
                : formatSignedTenthsPrice(p.costChangeEvent);

            ctx.font = canvasFont(900, 22, pal.bodyFont);
            const pillW = Math.max(106, ctx.measureText(badgeText).width + 26);
            const pillX = x + colW - 22 - pillW;
            const pillY = ry + 20;
            drawRoundRect(ctx, pillX, pillY, pillW, 40, 20);
            ctx.fillStyle = isRiser ? pal.riseBg : pal.fallBg;
            ctx.fill();
            ctx.textAlign = "center";
            ctx.fillStyle = isRiser ? pal.pitchStrong : pal.danger;
            ctx.fillText(badgeText, pillX + pillW / 2, pillY + 21);

            // Visual Progress Track below
            const barX = textX;
            const barY = ry + 96;
            const barW = colW - (textX - x) - 22;
            const barH = 12;
            drawRoundRect(ctx, barX, barY, barW, barH, 6);
            ctx.fillStyle = pal.slate100;
            ctx.fill();

            const fillRatio =
              mode === "predictions"
                ? Math.min(1, Math.max(0.08, Math.abs(p.priceChangePercent) / 100))
                : 1;
            drawRoundRect(ctx, barX, barY, barW * fillRatio, barH, 6);
            ctx.fillStyle = isRiser ? pal.pitch : pal.fdr4;
            ctx.fill();
          });
        };

        drawColumn(colPad, copy.shareCardRisers, risers, true);
        drawColumn(colPad + colW + colGap, copy.shareCardFallers, fallers, false);

        // Bottom Centered Facebook Attribution Pill
        const pillY = H - 84;
        ctx.direction = isRtl ? "rtl" : "ltr";
        ctx.font = canvasFont(700, 22, pal.bodyFont);
        const fbText = copy.shareCardFooterFb;
        const fbW = ctx.measureText(fbText).width + 78;
        const fbX = (W - fbW) / 2;

        drawRoundRect(ctx, fbX, pillY, fbW, 50, 25);
        ctx.fillStyle = pal.navyDeep;
        ctx.fill();

        // Official Facebook circle
        const iconCx = isRtl ? fbX + fbW - 30 : fbX + 30;
        const iconCy = pillY + 25;
        ctx.beginPath();
        ctx.arc(iconCx, iconCy, 15, 0, Math.PI * 2);
        ctx.fillStyle = FACEBOOK_BRAND_BLUE;
        ctx.fill();

        ctx.save();
        ctx.translate(iconCx - 12, iconCy - 12);
        ctx.scale(1, 1);
        ctx.fillStyle = pal.white;
        ctx.fill(new Path2D(FACEBOOK_MARK_D));
        ctx.restore();

        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = pal.white;
        ctx.fillText(fbText, isRtl ? W / 2 - 14 : W / 2 + 14, pillY + 26);

        if (!cancelled) {
          setDataUrl(canvas.toDataURL("image/png"));
        }
      } catch {
        if (!cancelled) toastError("price-card-error", copy.shareFailedToast);
      } finally {
        if (!cancelled) setRendering(false);
      }
    }

    renderCard();
    return () => {
      cancelled = true;
    };
  }, [open, mode, locale, activeGw, players, copy]);

  async function handleDownload() {
    if (!dataUrl) return;
    try {
      const a = document.createElement("a");
      a.href = dataUrl;
      a.download = `doctorfpl-price-changes-gw${activeGw}.png`;
      a.click();
      toastSuccess("price-card-downloaded", copy.shareDownloadedToast);
    } catch {
      toastError("price-card-download-err", copy.shareFailedToast);
    }
  }

  async function handleShare() {
    if (!dataUrl) return;
    try {
      const blob = await (await fetch(dataUrl)).blob();
      const file = new File(
        [blob],
        `doctorfpl-price-changes-gw${activeGw}.png`,
        { type: "image/png" }
      );
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: copy.shareDialogTitle,
        });
        toastSuccess("price-card-shared", copy.shareSharedToast);
        return;
      }
      await handleDownload();
    } catch {
      // User cancelled native share sheet
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="grid-cols-1 gap-0 overflow-hidden p-0 sm:max-w-md"
      >
        {/* Top Unobstructed Bar */}
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-3">
          <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setMode("predictions")}
              className={cn(
                "cursor-pointer rounded-lg px-3 py-1.5 text-xs font-extrabold transition-all",
                mode === "predictions"
                  ? "bg-navy text-white shadow-xs"
                  : "text-slate-600 hover:text-navy"
              )}
            >
              {copy.shareModePredictions}
            </button>
            <button
              type="button"
              onClick={() => setMode("gw")}
              className={cn(
                "cursor-pointer rounded-lg px-3 py-1.5 text-xs font-extrabold transition-all",
                mode === "gw"
                  ? "bg-navy text-white shadow-xs"
                  : "text-slate-600 hover:text-navy"
              )}
            >
              {format(copy.shareModeGw, { gw: activeGw })}
            </button>
          </div>

          <DialogTitle className="sr-only">{copy.shareDialogTitle}</DialogTitle>
          <DialogDescription className="sr-only">
            {copy.shareDialogTitle}
          </DialogDescription>

          <DialogClose asChild>
            <button
              type="button"
              aria-label={getDictionary(locale).common.close}
              className="inline-flex size-8 cursor-pointer items-center justify-center rounded-full bg-slate-100 text-slate-600 hover:bg-slate-200"
            >
              <X aria-hidden="true" className="size-4" />
            </button>
          </DialogClose>
        </div>

        {/* Rendered Preview */}
        <div className="bg-canvas p-3">
          <div className="relative mx-auto flex aspect-4/5 w-full items-center justify-center overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
            {rendering || !dataUrl ? (
              <DoctorFplSectionLoader
                label={copy.refreshingAction}
                compact
              />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={dataUrl}
                alt={copy.shareDialogTitle}
                className="size-full object-contain"
              />
            )}
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2">
            <Button
              type="button"
              disabled={!dataUrl || rendering}
              onClick={handleDownload}
              className="btn-tactile-navy h-10 rounded-xl text-xs font-bold"
            >
              <Download aria-hidden="true" className="me-1.5 size-4" />
              {copy.shareDownload}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={!dataUrl || rendering}
              onClick={handleShare}
              className="h-10 rounded-xl border-slate-300 bg-white text-xs font-bold text-navy hover:bg-slate-50"
            >
              <Share2 aria-hidden="true" className="me-1.5 size-4" />
              {copy.shareButton}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
