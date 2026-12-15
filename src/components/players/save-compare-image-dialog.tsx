"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Check,
  Copy,
  Download,
  ImageDown,
  Share2,
  Sparkles,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { DoctorFplSectionLoader } from "@/components/ui/doctor-fpl-loader";
import { dirFor, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import type { NextFixture, PlayerBoardItem } from "@/lib/player-types";
import { exportPlayerCompareGraphic } from "@/lib/studio-compare-exporter";
import {
  buildDefaultQuickCompareState,
  playerBoardItemToStudioPlayer,
} from "@/lib/studio-compare-types";
import { toastError, toastSuccess } from "@/lib/toast";
import { cn } from "@/lib/utils";

export function SaveCompareImageDialog({
  playerA,
  playerB,
  fixturesA,
  fixturesB,
  locale,
  onNavigateStudio,
}: {
  playerA: PlayerBoardItem;
  playerB: PlayerBoardItem;
  fixturesA: NextFixture[];
  fixturesB: NextFixture[];
  locale: Locale;
  onNavigateStudio?: () => void;
}) {
  const dictionary = getDictionary(locale);
  const studioCopy = dictionary.studio;
  const fdrExportCopy = dictionary.fdr.exportImage;

  const [open, setOpen] = useState(false);
  const [graphicLocale, setGraphicLocale] = useState<Locale>(locale);
  const [generating, setGenerating] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [imageBlob, setImageBlob] = useState<Blob | null>(null);
  const [filename, setFilename] = useState("doctorfpl-compare.png");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setGraphicLocale(locale);
  }, [locale]);

  const studioPlayerA = useMemo(
    () => playerBoardItemToStudioPlayer(playerA, fixturesA),
    [playerA, fixturesA]
  );
  const studioPlayerB = useMemo(
    () => playerBoardItemToStudioPlayer(playerB, fixturesB),
    [playerB, fixturesB]
  );

  const currentGwId =
    studioPlayerA.xPtsGwId ??
    studioPlayerB.xPtsGwId ??
    studioPlayerA.nextFixtures[0]?.gameweekId ??
    studioPlayerB.nextFixtures[0]?.gameweekId ??
    null;

  useEffect(() => {
    if (!open) return;

    let cancelled = false;
    let objectUrl: string | null = null;

    async function renderPreview() {
      setGenerating(true);
      setCopied(false);

      try {
        const state = buildDefaultQuickCompareState({
          playerAId: studioPlayerA.id,
          playerBId: studioPlayerB.id,
          locale: graphicLocale,
        });

        const result = await exportPlayerCompareGraphic({
          state,
          playerA: studioPlayerA,
          playerB: studioPlayerB,
          currentGwId,
        });

        if (cancelled) return;
        objectUrl = URL.createObjectURL(result.blob);
        setImageBlob(result.blob);
        setFilename(result.filename);
        setPreviewUrl(objectUrl);
      } catch {
        if (!cancelled) {
          toastError("compare-export-err", studioCopy.exportFailed);
        }
      } finally {
        if (!cancelled) {
          setGenerating(false);
        }
      }
    }

    void renderPreview();

    return () => {
      cancelled = true;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [
    open,
    studioPlayerA,
    studioPlayerB,
    graphicLocale,
    currentGwId,
    studioCopy.exportFailed,
  ]);

  const handleDownload = () => {
    if (!previewUrl) return;
    const link = document.createElement("a");
    link.href = previewUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    toastSuccess("compare-export-download", studioCopy.downloadReady);
  };

  const handleShareOrCopy = async () => {
    if (!imageBlob) return;

    if (
      typeof navigator !== "undefined" &&
      typeof navigator.share === "function"
    ) {
      try {
        const file = new File([imageBlob], filename, { type: "image/png" });
        if (navigator.canShare?.({ files: [file] })) {
          await navigator.share({
            files: [file],
            title: dictionary.players.compare.modalTitle,
          });
          return;
        }
      } catch (err) {
        if ((err as Error)?.name === "AbortError") return;
      }
    }

    if (
      typeof navigator !== "undefined" &&
      navigator.clipboard &&
      typeof window.ClipboardItem !== "undefined"
    ) {
      try {
        await navigator.clipboard.write([
          new window.ClipboardItem({ "image/png": imageBlob }),
        ]);
        setCopied(true);
        toastSuccess("compare-export-copy", studioCopy.copiedImage);
        window.setTimeout(() => setCopied(false), 1800);
        return;
      } catch {
        toastError("compare-export-copy-err", studioCopy.exportFailed);
        return;
      }
    }

    handleDownload();
  };

  const handleCopyOnly = async () => {
    if (!imageBlob) return;
    if (
      typeof navigator !== "undefined" &&
      navigator.clipboard &&
      typeof window.ClipboardItem !== "undefined"
    ) {
      try {
        await navigator.clipboard.write([
          new window.ClipboardItem({ "image/png": imageBlob }),
        ]);
        setCopied(true);
        toastSuccess("compare-export-copy", studioCopy.copiedImage);
        window.setTimeout(() => setCopied(false), 1800);
        return;
      } catch {
        toastError("compare-export-copy-err", studioCopy.exportFailed);
        return;
      }
    }
    handleDownload();
  };

  const studioHref = `/${locale}/studio?tool=compare&a=${playerA.id}&b=${playerB.id}`;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="btn-save-image inline-flex h-9 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-2.5 text-xs font-bold whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-white/80 sm:px-3"
      >
        <ImageDown aria-hidden="true" className="size-3.5 shrink-0 text-pitch" />
        <span className="sm:hidden">{fdrExportCopy.triggerShort}</span>
        <span className="hidden sm:inline">{fdrExportCopy.trigger}</span>
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          dir={dirFor(locale)}
          showCloseButton={false}
          className="grid grid-cols-1 gap-3 overflow-x-hidden rounded-2xl border-border bg-card p-3.5 text-navy sm:max-w-lg sm:gap-3.5 sm:p-5"
        >
          <DialogTitle className="sr-only">
            {studioCopy.cmpQuickModalTitle}
          </DialogTitle>
          <DialogDescription className="sr-only">
            {studioCopy.cmpQuickModalTitle}
          </DialogDescription>

          {/* Compact Top Bar: Language Toggle + Close */}
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center rounded-xl border border-border bg-muted/50 p-0.5">
              {(["ar", "en"] as const).map((lang) => {
                const active = graphicLocale === lang;
                return (
                  <button
                    key={lang}
                    type="button"
                    onClick={() => setGraphicLocale(lang)}
                    className={cn(
                      "cursor-pointer rounded-lg px-2.5 py-1 text-xs font-extrabold transition-colors",
                      active
                        ? "bg-navy text-white shadow-2xs"
                        : "text-muted-foreground hover:text-navy"
                    )}
                  >
                    {lang === "ar"
                      ? studioCopy.langArabic
                      : studioCopy.langEnglish}
                  </button>
                );
              })}
            </div>

            <DialogClose className="inline-flex size-8 cursor-pointer items-center justify-center rounded-full border border-border bg-muted/40 text-muted-foreground transition-colors hover:bg-muted hover:text-navy outline-none focus-visible:ring-2 focus-visible:ring-ring/50">
              <X aria-hidden="true" className="size-4" />
              <span className="sr-only">{dictionary.common.close}</span>
            </DialogClose>
          </div>

          {/* Crisp 4:5 Rendered Preview */}
          <div className="flex min-h-64 items-center justify-center overflow-hidden rounded-xl border border-border/80 bg-slate-100/80 p-2 sm:p-2.5">
            {generating || !previewUrl ? (
              <DoctorFplSectionLoader locale={locale} scene="section" compact />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={previewUrl}
                alt={studioCopy.cmpPreviewAlt}
                className="max-h-96 w-full rounded-lg object-contain shadow-sm sm:max-h-120"
              />
            )}
          </div>

          {/* Primary Export Controls */}
          <div className="grid grid-cols-3 gap-2">
            <Button
              type="button"
              variant="pitch"
              disabled={generating || !previewUrl}
              onClick={handleDownload}
              className="col-span-2 min-h-10.5 w-full gap-1.5 rounded-xl px-4 font-extrabold"
            >
              <Download aria-hidden="true" className="size-4 shrink-0" />
              <span>{fdrExportCopy.downloadPng}</span>
            </Button>

            <div className="grid grid-cols-2 gap-1.5">
              <Button
                type="button"
                variant="outline"
                disabled={generating || !imageBlob}
                onClick={handleShareOrCopy}
                aria-label={fdrExportCopy.shareNative}
                title={fdrExportCopy.shareNative}
                className="min-h-10.5 w-full rounded-xl px-0 font-bold"
              >
                <Share2 aria-hidden="true" className="size-4 shrink-0" />
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={generating || !imageBlob}
                onClick={handleCopyOnly}
                aria-label={studioCopy.copyImage}
                title={studioCopy.copyImage}
                className="min-h-10.5 w-full rounded-xl px-0 font-bold"
              >
                {copied ? (
                  <Check
                    aria-hidden="true"
                    className="size-4 shrink-0 text-pitch-strong"
                  />
                ) : (
                  <Copy aria-hidden="true" className="size-4 shrink-0" />
                )}
              </Button>
            </div>
          </div>

          {/* Direct Funnel into Doctor Studio Tool #3 with Both Players Pre-Loaded */}
          <Link
            href={studioHref}
            onClick={() => {
              setOpen(false);
              onNavigateStudio?.();
            }}
            className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-xl border border-navy/15 bg-navy/5 px-3.5 py-2 text-xs font-extrabold text-navy transition-colors hover:bg-navy/10 outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <Sparkles
              aria-hidden="true"
              className="size-3.5 shrink-0 text-pitch-strong"
            />
            <span>{studioCopy.cmpCustomizeInStudio}</span>
          </Link>
        </DialogContent>
      </Dialog>
    </>
  );
}
