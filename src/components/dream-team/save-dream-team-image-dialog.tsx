"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Copy, Download, Share2, Shirt, UserRound } from "lucide-react";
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
import { exportDreamTeamGraphic } from "@/lib/dream-team-exporter";
import type {
  DreamTeamBoardData,
  DreamTeamMetricLens,
  DreamTeamVisualMode,
} from "@/lib/dream-team-types";
import type { StudioExportResult } from "@/lib/studio-exporter";
import { toastError, toastSuccess } from "@/lib/toast";
import { cn } from "@/lib/utils";

/**
 * 1-Tap 2x Retina Dream Team Image Save & Share Modal.
 */
export function SaveDreamTeamImageDialog({
  open,
  onOpenChange,
  board,
  locale,
  initialVisualMode,
  metricLens,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  board: DreamTeamBoardData;
  locale: Locale;
  initialVisualMode: DreamTeamVisualMode;
  metricLens: DreamTeamMetricLens;
}) {
  const copy = getDictionary(locale).dreamTeam;
  const [graphicLocale, setGraphicLocale] = useState<Locale>(locale);
  const [visualMode, setVisualMode] =
    useState<DreamTeamVisualMode>(initialVisualMode);
  const [rendering, setRendering] = useState(false);
  const [result, setResult] = useState<StudioExportResult | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (open) {
      setGraphicLocale(locale);
      setVisualMode(initialVisualMode);
    }
  }, [open, locale, initialVisualMode]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setRendering(true);

    exportDreamTeamGraphic({
      board,
      visualMode,
      metricLens,
      graphicLocale,
    })
      .then((res) => {
        if (!active) return;
        setResult(res);
      })
      .catch(() => {
        if (!active) return;
        setResult(null);
        toastError("dream-team-export", copy.exportFailed);
      })
      .finally(() => {
        if (active) setRendering(false);
      });

    return () => {
      active = false;
    };
  }, [open, board, visualMode, metricLens, graphicLocale, copy.exportFailed]);

  const handleDownload = useCallback(() => {
    if (!result) return;
    const link = document.createElement("a");
    link.href = result.dataUrl;
    link.download = result.filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toastSuccess("dream-team-download", copy.downloadReady);
  }, [result, copy.downloadReady]);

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
        setCopied(true);
        toastSuccess("dream-team-copy", copy.copiedImage);
        window.setTimeout(() => setCopied(false), 1800);
      } else {
        handleDownload();
      }
    } catch {
      toastError("dream-team-copy-err", copy.exportFailed);
    }
  }, [result, copy.copiedImage, copy.exportFailed, handleDownload]);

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
          title: copy.title,
        });
      } else {
        handleDownload();
      }
    } catch (err) {
      if ((err as Error)?.name !== "AbortError") {
        toastError("dream-team-share-err", copy.exportFailed);
      }
    }
  }, [result, copy.title, copy.exportFailed, handleDownload]);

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

        {/* Compact Quick Toggles: Graphic Language + Kit/Photo */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center rounded-xl bg-slate-100 p-0.5">
            {(["kit", "photo"] as DreamTeamVisualMode[]).map((mode) => {
              const active = visualMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setVisualMode(mode)}
                  className={cn(
                    "inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1 text-micro font-bold transition-colors",
                    active
                      ? "bg-navy text-white shadow-xs"
                      : "text-slate-600 hover:text-navy"
                  )}
                >
                  {mode === "kit" ? (
                    <Shirt className="size-3" />
                  ) : (
                    <UserRound className="size-3" />
                  )}
                  <span>
                    {mode === "kit" ? copy.visualKits : copy.visualPhotos}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="inline-flex items-center rounded-xl bg-slate-100 p-0.5">
            {(["ar", "en"] as Locale[]).map((gl) => {
              const active = graphicLocale === gl;
              return (
                <button
                  key={gl}
                  type="button"
                  onClick={() => setGraphicLocale(gl)}
                  className={cn(
                    "cursor-pointer rounded-lg px-2.5 py-1 text-micro font-bold transition-colors",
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

        {/* Rendered 4:5 Retina Preview */}
        <div className="relative flex aspect-[4/5] w-full items-center justify-center overflow-hidden rounded-2xl border border-slate-200 bg-slate-100">
          {rendering ? (
            <DoctorFplSectionLoader compact />
          ) : result ? (
            /* eslint-disable-next-line @next/next/no-img-element -- Client-side HTML5 canvas PNG preview. */
            <img
              src={result.dataUrl}
              alt={copy.saveImageTitle}
              className="size-full object-contain"
            />
          ) : null}
        </div>

        {/* Tactile Export Actions */}
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            disabled={rendering || !result}
            onClick={handleDownload}
            className="btn-tactile-pitch flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-extrabold text-navy-deep disabled:opacity-45"
          >
            <Download className="size-3.5 stroke-[2.5]" />
            <span>{copy.downloadPng}</span>
          </button>

          <button
            type="button"
            disabled={rendering || !result}
            onClick={() => void handleCopy()}
            className="btn-tactile-navy flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-bold text-white disabled:opacity-45"
          >
            {copied ? (
              <Check className="size-3.5 text-pitch" />
            ) : (
              <Copy className="size-3.5" />
            )}
            <span>{copy.copyImage}</span>
          </button>

          <button
            type="button"
            disabled={rendering || !result}
            onClick={() => void handleShare()}
            className="flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-navy transition-colors hover:bg-slate-50 disabled:opacity-45"
          >
            <Share2 className="size-3.5" />
            <span>{copy.shareImage}</span>
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
