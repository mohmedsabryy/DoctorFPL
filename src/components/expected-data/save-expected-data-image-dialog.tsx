"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Copy, Download, ImageDown, Share2 } from "lucide-react";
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
import {
  exportExpectedDataGraphic,
  type ExpectedExportResult,
  type ExpectedExportSheet,
} from "@/lib/expected-data-exporter";
import type {
  ExpectedClubRow,
  ExpectedDataTab,
  ExpectedGwRecap,
  ExpectedMatchCard,
  ExpectedPlayerRow,
  ExpectedPlayerSort,
  ExpectedTeamMetric,
} from "@/lib/expected-data-types";
import { toastError, toastSuccess } from "@/lib/toast";
import { cn } from "@/lib/utils";

const TEAM_METRIC_CLEAN_SHEET: ExpectedTeamMetric = "cleanSheet";
const TEAM_METRIC_XG: ExpectedTeamMetric = "expectedGoals";
const TEAM_METRIC_SCORE2: ExpectedTeamMetric = "score2Plus";
const SHEET_PLAYERS: ExpectedExportSheet = "players";
const SHEET_DIFFERENTIALS: ExpectedExportSheet = "differentials";
const SHEET_RECAP_OVERVIEW: ExpectedExportSheet = "recapOverview";
const SHEET_RECAP_ATTACK: ExpectedExportSheet = "recapAttack";
const SHEET_RECAP_DEFENCE: ExpectedExportSheet = "recapDefence";

function resolveInitialSheet(params: {
  showRecap: boolean;
  activeTab: ExpectedDataTab;
  differentialsOnly: boolean;
  recapClubMetric: "attack" | "defence";
  hasRecap: boolean;
}): ExpectedExportSheet {
  if (params.showRecap && params.hasRecap) {
    return "recapOverview";
  }
  if (params.activeTab === "matches") return "matches";
  if (params.activeTab === "players") {
    return params.differentialsOnly ? "differentials" : "players";
  }
  return "teams";
}

export function SaveExpectedDataTriggerButton({
  locale,
  disabled,
  onClick,
}: {
  locale: Locale;
  disabled?: boolean;
  onClick: () => void;
}) {
  const copy = getDictionary(locale).expectedData.exportImage;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="btn-save-image inline-flex h-9 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 font-sans text-xs font-extrabold whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-white/80 disabled:cursor-not-allowed disabled:opacity-45 sm:h-10 sm:px-3.5"
    >
      <ImageDown
        aria-hidden="true"
        className="size-3.5 shrink-0 text-pitch sm:size-4"
      />
      <span className="sm:hidden">{copy.triggerShort}</span>
      <span className="hidden sm:inline">{copy.trigger}</span>
    </button>
  );
}

export function SaveExpectedDataImageDialog({
  open,
  onOpenChange,
  locale,
  gameweekId,
  showRecap,
  activeTab,
  teamMetric,
  clubs,
  matches,
  players,
  differentials,
  differentialsOnly,
  playerSort,
  recap,
  recapClubMetric,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  locale: Locale;
  gameweekId: number;
  showRecap: boolean;
  activeTab: ExpectedDataTab;
  teamMetric: ExpectedTeamMetric;
  clubs: ReadonlyArray<ExpectedClubRow>;
  matches: ReadonlyArray<ExpectedMatchCard>;
  players: ReadonlyArray<ExpectedPlayerRow>;
  differentials: ReadonlyArray<ExpectedPlayerRow>;
  differentialsOnly: boolean;
  playerSort: ExpectedPlayerSort;
  recap: ExpectedGwRecap | null;
  recapClubMetric: "attack" | "defence";
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.expectedData.exportImage;
  const teamCopy = dictionary.expectedData.teams;

  const [graphicLocale, setGraphicLocale] = useState<Locale>(locale);
  const [sheet, setSheet] = useState<ExpectedExportSheet>(() =>
    resolveInitialSheet({
      showRecap,
      activeTab,
      differentialsOnly,
      recapClubMetric,
      hasRecap: Boolean(recap),
    })
  );
  const [exportTeamMetric, setExportTeamMetric] =
    useState<ExpectedTeamMetric>(teamMetric);
  const [rendering, setRendering] = useState(false);
  const [result, setResult] = useState<ExpectedExportResult | null>(null);
  const [copied, setCopied] = useState(false);

  // Sync defaults cleanly every time the dialog opens
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setGraphicLocale(locale);
      setExportTeamMetric(teamMetric);
      setSheet(
        resolveInitialSheet({
          showRecap,
          activeTab,
          differentialsOnly,
          recapClubMetric,
          hasRecap: Boolean(recap),
        })
      );
      setCopied(false);
    }
  }

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    let activeUrl: string | null = null;

    async function generate() {
      setRendering(true);
      setCopied(false);
      try {
        const res = await exportExpectedDataGraphic({
          sheet,
          gameweekId,
          teamMetric: exportTeamMetric,
          clubs,
          matches,
          players,
          differentials,
          playerSort,
          recap,
          graphicLocale,
        });
        if (cancelled) {
          if (res?.dataUrl) URL.revokeObjectURL(res.dataUrl);
          return;
        }
        activeUrl = res?.dataUrl ?? null;
        setResult(res);
      } catch {
        if (!cancelled) {
          setResult(null);
          toastError("expected-data-export", copy.exportError);
        }
      } finally {
        if (!cancelled) setRendering(false);
      }
    }

    void generate();

    return () => {
      cancelled = true;
      if (activeUrl) URL.revokeObjectURL(activeUrl);
    };
  }, [
    open,
    sheet,
    gameweekId,
    exportTeamMetric,
    clubs,
    matches,
    players,
    differentials,
    playerSort,
    recap,
    graphicLocale,
    copy.exportError,
  ]);

  const handleDownload = useCallback(() => {
    if (!result) return;
    const link = document.createElement("a");
    link.href = result.dataUrl;
    link.download = result.filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    toastSuccess("expected-data-download", copy.downloadedToast);
  }, [result, copy.downloadedToast]);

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
        toastSuccess("expected-data-copy", copy.copiedToast);
        window.setTimeout(() => setCopied(false), 1800);
      } else {
        handleDownload();
      }
    } catch {
      toastError("expected-data-copy-err", copy.exportError);
    }
  }, [result, copy.copiedToast, copy.exportError, handleDownload]);

  const handleShare = useCallback(async () => {
    if (!result) return;
    try {
      const file = new File([result.blob], result.filename, {
        type: "image/png",
      });
      if (
        typeof navigator !== "undefined" &&
        typeof navigator.share === "function" &&
        navigator.canShare?.({ files: [file] })
      ) {
        await navigator.share({
          files: [file],
          title: dictionary.expectedData.title,
        });
      } else {
        handleDownload();
      }
    } catch (err) {
      if ((err as Error)?.name !== "AbortError") {
        toastError("expected-data-share-err", copy.exportError);
      }
    }
  }, [result, dictionary.expectedData.title, copy.exportError, handleDownload]);

  const isRecapContext =
    sheet === "recapOverview" ||
    sheet === "recapAttack" ||
    sheet === "recapDefence";
  const isClubsContext = sheet === "teams";
  const isPlayersContext = sheet === "players" || sheet === "differentials";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          dir={dirFor(locale)}
          className="grid grid-cols-1 gap-3 overflow-x-hidden rounded-2xl border-border bg-card px-3.5 pt-5 pb-4 text-navy sm:max-w-2xl sm:gap-3.5 sm:px-5 sm:pt-5 sm:pb-5"
        >
          <DialogHeader className="pe-8 text-start">
            <DialogTitle className="font-sans text-base font-extrabold text-navy-deep">
              {copy.modalTitle}
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              {copy.modalDesc}
            </DialogDescription>
          </DialogHeader>

          {/* Compact Contextual Controls Row */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            {/* Contextual Sub-Sheet Switcher */}
            {isClubsContext ? (
              <div className="inline-flex items-center gap-0.5 rounded-xl bg-slate-100 p-1">
                {(
                  [
                    {
                      id: TEAM_METRIC_CLEAN_SHEET,
                      label: teamCopy.metricCleanSheet,
                    },
                    {
                      id: TEAM_METRIC_XG,
                      label: teamCopy.metricExpectedGoals,
                    },
                    {
                      id: TEAM_METRIC_SCORE2,
                      label: teamCopy.metricScore2Plus,
                    },
                  ] as Array<{ id: ExpectedTeamMetric; label: string }>
                ).map((opt) => {
                  const active = exportTeamMetric === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setExportTeamMetric(opt.id)}
                      className={cn(
                        "cursor-pointer rounded-lg px-2.5 py-1 font-sans text-xs font-bold whitespace-nowrap transition-colors",
                        active
                          ? "bg-navy text-white shadow-xs"
                          : "text-slate-600 hover:text-navy"
                      )}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            ) : isPlayersContext ? (
              <div className="inline-flex items-center gap-0.5 rounded-xl bg-slate-100 p-1">
                {(
                  [
                    { id: SHEET_PLAYERS, label: copy.sheetPlayersAll },
                    { id: SHEET_DIFFERENTIALS, label: copy.sheetPlayersDiff },
                  ] as Array<{ id: ExpectedExportSheet; label: string }>
                ).map((opt) => {
                  const active = sheet === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setSheet(opt.id)}
                      className={cn(
                        "cursor-pointer rounded-lg px-2.5 py-1 font-sans text-xs font-bold whitespace-nowrap transition-colors",
                        active
                          ? "bg-navy text-white shadow-xs"
                          : "text-slate-600 hover:text-navy"
                      )}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            ) : isRecapContext ? (
              <div className="inline-flex items-center gap-0.5 rounded-xl bg-slate-100 p-1">
                {(
                  [
                    { id: SHEET_RECAP_OVERVIEW, label: copy.sheetRecapOverview },
                    { id: SHEET_RECAP_ATTACK, label: copy.sheetRecapAttack },
                    { id: SHEET_RECAP_DEFENCE, label: copy.sheetRecapDefence },
                  ] as Array<{ id: ExpectedExportSheet; label: string }>
                ).map((opt) => {
                  const active = sheet === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setSheet(opt.id)}
                      className={cn(
                        "cursor-pointer rounded-lg px-2.5 py-1 font-sans text-xs font-bold whitespace-nowrap transition-colors",
                        active
                          ? "bg-navy text-white shadow-xs"
                          : "text-slate-600 hover:text-navy"
                      )}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            ) : (
              <span className="font-sans text-xs font-bold text-slate-600">
                {copy.graphicLangLabel}
              </span>
            )}

            {/* Graphic Language Switcher (AR / EN) */}
            <div className="inline-flex shrink-0 items-center rounded-xl bg-slate-100 p-1">
              {(["ar", "en"] as Locale[]).map((gl) => {
                const active = graphicLocale === gl;
                return (
                  <button
                    key={gl}
                    type="button"
                    onClick={() => setGraphicLocale(gl)}
                    className={cn(
                      "cursor-pointer rounded-lg px-2.5 py-1 font-sans text-xs font-bold transition-colors",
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

          {/* High-Res Preview Surface */}
          <div className="flex min-h-64 items-center justify-center overflow-hidden rounded-xl border border-border/80 bg-slate-100/85 p-2 sm:min-h-80 sm:p-3">
            {rendering ? (
              <DoctorFplSectionLoader locale={locale} scene="section" compact />
            ) : result ? (
              /* eslint-disable-next-line @next/next/no-img-element -- Client-side Canvas2D Retina PNG preview. */
              <img
                src={result.dataUrl}
                alt={copy.previewAlt}
                className="max-h-96 w-full rounded-lg object-contain shadow-sm sm:max-h-120"
              />
            ) : (
              <p className="px-4 text-center text-xs font-medium text-muted-foreground">
                {copy.emptySheet}
              </p>
            )}
          </div>

          {/* 3 Tactile Action Buttons */}
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              disabled={rendering || !result}
              onClick={handleDownload}
              className="btn-tactile-pitch flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 font-sans text-xs font-extrabold text-navy-deep disabled:cursor-not-allowed disabled:opacity-45 sm:text-sm"
            >
              <Download
                aria-hidden="true"
                className="size-4 shrink-0 stroke-[2.5]"
              />
              <span>{copy.downloadPng}</span>
            </button>

            <button
              type="button"
              disabled={rendering || !result}
              onClick={() => void handleCopy()}
              className="btn-tactile-navy flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 font-sans text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-45 sm:text-sm"
            >
              {copied ? (
                <Check aria-hidden="true" className="size-4 shrink-0 text-pitch" />
              ) : (
                <Copy aria-hidden="true" className="size-4 shrink-0" />
              )}
              <span>{copy.copyImage}</span>
            </button>

            <button
              type="button"
              disabled={rendering || !result}
              onClick={() => void handleShare()}
              className="flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 font-sans text-xs font-bold text-navy transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45 sm:text-sm"
            >
              <Share2 aria-hidden="true" className="size-4 shrink-0" />
              <span>{copy.shareImage}</span>
            </button>
          </div>
      </DialogContent>
    </Dialog>
  );
}
