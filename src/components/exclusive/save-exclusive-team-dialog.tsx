"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Copy, Download, Share2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DoctorFplSectionLoader } from "@/components/ui/doctor-fpl-loader";
import { dirFor, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { trackEvent } from "@/lib/analytics";
import { exportExclusiveTeamGraphic } from "@/lib/exclusive-team-exporter";
import type {
  ExclusiveStarGwView,
  ExclusiveStarPublicProfile,
} from "@/lib/exclusive-teams-types";
import type { StudioExportResult } from "@/lib/studio-exporter";
import { toastError, toastSuccess } from "@/lib/toast";
import { cn } from "@/lib/utils";

/**
 * 1-Tap 2x Retina Exclusive Star Team PNG Save & Share Modal.
 */
export function SaveExclusiveTeamDialog({
  open,
  onOpenChange,
  star,
  gw,
  locale,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  star: ExclusiveStarPublicProfile;
  gw: ExclusiveStarGwView;
  locale: Locale;
}) {
  const copy = getDictionary(locale).exclusiveTeams;
  const dreamCopy = getDictionary(locale).dreamTeam;
  const [graphicLocale, setGraphicLocale] = useState<Locale>(locale);
  const [rendering, setRendering] = useState(false);
  const [result, setResult] = useState<StudioExportResult | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (open) {
      setGraphicLocale(locale);
    }
  }, [open, locale]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setRendering(true);

    exportExclusiveTeamGraphic({
      star,
      gw,
      graphicLocale,
    })
      .then((res) => {
        if (!active) return;
        setResult(res);
      })
      .catch(() => {
        if (!active) return;
        setResult(null);
        toastError("exclusive-export", dreamCopy.exportFailed);
      })
      .finally(() => {
        if (active) setRendering(false);
      });

    return () => {
      active = false;
    };
  }, [open, star, gw, graphicLocale, dreamCopy.exportFailed]);

  const handleDownload = useCallback(() => {
    if (!result) return;
    const link = document.createElement("a");
    link.href = result.dataUrl;
    link.download = result.filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    trackEvent("exclusive_export_png", {
      action: "download",
      lang: graphicLocale,
    });
    toastSuccess("exclusive-download", copy.downloadReady);
  }, [result, copy.downloadReady, graphicLocale]);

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
        trackEvent("exclusive_export_png", {
          action: "copy",
          lang: graphicLocale,
        });
        setCopied(true);
        toastSuccess("exclusive-copy", dreamCopy.copiedImage);
        window.setTimeout(() => setCopied(false), 1800);
      } else {
        handleDownload();
      }
    } catch {
      toastError("exclusive-copy-err", dreamCopy.exportFailed);
    }
  }, [result, dreamCopy.copiedImage, dreamCopy.exportFailed, handleDownload, graphicLocale]);

  const handleShare = useCallback(async () => {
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
          title: locale === "ar" ? star.nameAr : star.nameEn,
        });
        trackEvent("exclusive_export_png", {
          action: "share",
          lang: graphicLocale,
        });
      } else {
        handleDownload();
      }
    } catch (err) {
      if ((err as Error)?.name !== "AbortError") {
        toastError("exclusive-share-err", dreamCopy.exportFailed);
      }
    }
  }, [result, locale, star.nameAr, star.nameEn, dreamCopy.exportFailed, handleDownload, graphicLocale]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        dir={dirFor(locale)}
        className="dream-team-modal-max-w grid-cols-1 gap-3 overflow-hidden overflow-x-hidden p-4"
      >
        <DialogHeader>
          <DialogTitle className="text-base font-extrabold text-navy-deep">
            {copy.saveImageTitle}
          </DialogTitle>
          <DialogDescription className="sr-only">
            {copy.saveImageTitle}
          </DialogDescription>
        </DialogHeader>

        {/* Graphic Language Switcher */}
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold text-slate-600">
            {dreamCopy.graphicLangLabel}
          </span>

          <div className="inline-flex items-center rounded-xl bg-slate-100 p-0.5">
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

        {/* Rendered 2x Retina Preview */}
        <div className="dream-team-preview-well relative flex items-center justify-center overflow-hidden rounded-2xl border border-slate-200/90 bg-navy-deep">
          {rendering ? (
            <div className="flex flex-col items-center justify-center py-16">
              <DoctorFplSectionLoader compact />
            </div>
          ) : result ? (
            /* eslint-disable-next-line @next/next/no-img-element -- Canvas2D data URL preview */
            <img
              src={result.dataUrl}
              alt={copy.saveImageTitle}
              className="dream-team-preview-img block h-auto w-full object-contain"
            />
          ) : (
            <div className="py-12 text-center text-xs font-semibold text-white/75">
              {dreamCopy.exportFailed}
            </div>
          )}
        </div>

        {/* Action Row */}
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            disabled={rendering || !result}
            onClick={handleDownload}
            className="btn-tactile-pitch inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-extrabold text-navy-deep disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Download aria-hidden="true" className="size-3.5 shrink-0" />
            <span>{dreamCopy.downloadPng}</span>
          </button>

          <button
            type="button"
            disabled={rendering || !result}
            onClick={handleShare}
            className="btn-tactile-navy inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-extrabold text-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Share2 aria-hidden="true" className="size-3.5 shrink-0" />
            <span>{dreamCopy.shareImage}</span>
          </button>

          <button
            type="button"
            disabled={rendering || !result}
            onClick={handleCopy}
            className="inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-navy transition-colors hover:border-navy/30 hover:bg-slate-50 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {copied ? (
              <Check aria-hidden="true" className="size-3.5 shrink-0 text-pitch-strong" />
            ) : (
              <Copy aria-hidden="true" className="size-3.5 shrink-0" />
            )}
            <span>{dreamCopy.copyImage}</span>
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
