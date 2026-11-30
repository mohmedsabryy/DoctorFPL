"use client";

import { useEffect, useState, type FormEvent } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  DownloadCloud,
  GitCompareArrows,
  HelpCircle,
  LayoutGrid,
  Sparkles,
  X,
} from "lucide-react";
import { importManagerForPlannerAction } from "@/actions/planner";
import { DoctorFplLogoMark } from "@/components/brand-icons";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { dirFor, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type {
  PlannerDraftPayload,
  PlannerManagerSeed,
} from "@/lib/planner-types";
import { getChipImageSrc, parseFplManagerInput } from "@/lib/profile";
import { toastSuccess } from "@/lib/toast";
import { cn } from "@/lib/utils";

type SlideIndex = 0 | 1 | 2;

export function PlannerOnboardingDialog({
  open,
  onOpenChange,
  locale,
  baseGw,
  isAuthenticated,
  onImported,
  onStartEmpty,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  locale: Locale;
  baseGw: number;
  isAuthenticated: boolean;
  onImported: (seed: PlannerManagerSeed, payload: PlannerDraftPayload) => void;
  onStartEmpty: () => void;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.planner.onboarding;
  const fplCopy = dictionary.settings.fplId;
  const importCopy = dictionary.planner.importModal;
  const chipsCopy = dictionary.planner.chips;
  const timelineCopy = dictionary.planner.timeline;
  const draftsCopy = dictionary.planner.drafts;

  const [slide, setSlide] = useState<SlideIndex>(0);
  const [pausedAuto, setPausedAuto] = useState(false);
  const [rawInput, setRawInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [showHelp, setShowHelp] = useState(false);
  const [loading, setLoading] = useState(false);

  const parsed = parseFplManagerInput(rawInput);

  useEffect(() => {
    if (!open || pausedAuto || rawInput.trim().length > 0 || loading) return;
    const id = window.setInterval(() => {
      setSlide((prev) => ((prev + 1) % 3) as SlideIndex);
    }, 4600);
    return () => window.clearInterval(id);
  }, [open, pausedAuto, rawInput, loading]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading) return;
    setError(null);

    if (!parsed.ok) {
      switch (parsed.reason) {
        case "empty":
          setError(fplCopy.emptyError);
          return;
        case "my_team_url":
          setError(fplCopy.myTeamUrlError);
          return;
        case "out_of_range":
          setError(fplCopy.invalidId);
          return;
        default:
          setError(fplCopy.invalidFormat);
          return;
      }
    }

    setLoading(true);
    const result = await importManagerForPlannerAction(parsed.id, false);
    setLoading(false);

    if (!result.ok) {
      setError(result.error);
      return;
    }

    onImported(result.seed, result.payload);
    onOpenChange(false);
    setRawInput("");
    setError(null);
    toastSuccess(
      "planner-welcome-import",
      format(importCopy.importedToast, {
        team: result.seed.teamName || fplCopy.unnamedTeam,
        gw: baseGw,
      })
    );
  }

  const gw1 = baseGw;
  const gw2 = Math.min(38, baseGw + 1);
  const gw3 = Math.min(38, baseGw + 2);
  const gw4 = Math.min(38, baseGw + 3);

  const slides = [
    {
      tab: copy.slide1Tab,
      title: copy.slide1Title,
      desc: format(copy.slide1Desc, { gw: baseGw }),
    },
    {
      tab: copy.slide2Tab,
      title: copy.slide2Title,
      desc: copy.slide2Desc,
    },
    {
      tab: copy.slide3Tab,
      title: copy.slide3Title,
      desc: copy.slide3Desc,
    },
  ] as const;

  const activeSlide = slides[slide];
  const nextHref = `/${locale}/planner`;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!loading) {
          onOpenChange(next);
        }
      }}
    >
      <DialogContent
        dir={dirFor(locale)}
        showCloseButton={false}
        className="grid-cols-1 gap-0 overflow-x-hidden overflow-y-auto rounded-3xl border-white/15 p-0 sm:max-w-[var(--planner-welcome-w)]"
      >
        {/* Top Broadcast Hero & Interactive 3-Slide Visual Diagram */}
        <div className="planner-onboarding-stage p-4 text-white sm:p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-pitch/35 bg-pitch/12 px-2.5 py-1 text-chip-gw font-extrabold text-pitch">
              <DoctorFplLogoMark className="size-3.5 shrink-0" />
              <span>{copy.badge}</span>
            </div>

            <DialogClose
              disabled={loading}
              className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-white/10 text-white/80 transition-colors hover:bg-white/20 hover:text-white"
            >
              <X aria-hidden="true" className="size-4" />
              <span className="sr-only">{dictionary.common.close}</span>
            </DialogClose>
          </div>

          <DialogTitle className="mt-2.5 font-heading text-lg font-extrabold leading-snug text-white sm:text-xl">
            {copy.title}
          </DialogTitle>
          <DialogDescription className="mt-1 text-xs leading-relaxed text-white/75">
            {copy.subtitle}
          </DialogDescription>

          {/* 3-Slide Feature Tabs */}
          <div className="mt-3.5 grid grid-cols-3 gap-1 rounded-xl border border-white/12 bg-navy-deep/75 p-1">
            {slides.map((item, idx) => {
              const isCurrent = slide === idx;
              return (
                <button
                  key={item.tab}
                  type="button"
                  onClick={() => {
                    setPausedAuto(true);
                    setSlide(idx as SlideIndex);
                  }}
                  className={cn(
                    "min-h-8 cursor-pointer rounded-lg px-1.5 py-1 text-center text-chip-name font-extrabold transition-all",
                    isCurrent
                      ? "bg-pitch text-navy-deep shadow-xs"
                      : "text-white/75 hover:bg-white/8 hover:text-white"
                  )}
                >
                  {item.tab}
                </button>
              );
            })}
          </div>

          {/* Interactive Broadcast Diagram Stage */}
          <div className="mt-3 rounded-2xl border border-white/12 bg-navy-deep/75 p-3">
            {slide === 0 ? (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-chip-gw font-bold">
                  <span className="rounded-md border border-pitch/35 bg-pitch/15 px-2 py-0.5 text-pitch">
                    {copy.diagramFtRollover}
                  </span>
                  <span className="rounded-md border border-sky-bright/35 bg-sky-bright/15 px-2 py-0.5 text-sky-bright">
                    {copy.diagramSellRule}
                  </span>
                </div>

                {/* Chronological Multi-GW FT Rollover Visual Diagram */}
                <div className="grid grid-cols-3 items-center gap-1.5">
                  {[
                    {
                      gwLabel: format(timelineCopy.gwShort, { gw: gw1 }),
                      ftLabel: timelineCopy.ftSingle,
                      active: true,
                    },
                    {
                      gwLabel: format(timelineCopy.gwShort, { gw: gw2 }),
                      ftLabel: format(timelineCopy.ftPlural, { count: 2 }),
                      active: false,
                    },
                    {
                      gwLabel: format(timelineCopy.gwShort, { gw: gw3 }),
                      ftLabel: format(timelineCopy.ftPlural, { count: 3 }),
                      active: false,
                    },
                  ].map((node, i) => (
                    <div
                      key={node.gwLabel}
                      className={cn(
                        "flex flex-col items-center justify-center gap-1 rounded-xl border px-2 py-2 text-center",
                        node.active
                          ? "border-pitch bg-pitch/15 text-white"
                          : "border-white/12 bg-white/6 text-white/90"
                      )}
                    >
                      <span
                        className={cn(
                          "font-heading text-xs font-extrabold leading-none",
                          i === 0 ? "text-pitch" : "text-white"
                        )}
                      >
                        {node.gwLabel}
                      </span>
                      <span className="text-[length:var(--text-planner-pill-sub)] font-bold text-white/75">
                        {node.ftLabel}
                      </span>
                    </div>
                  ))}
                </div>

                {/* Mini Tactical Pitch Lines SVG */}
                <svg
                  viewBox="0 0 320 44"
                  fill="none"
                  aria-hidden="true"
                  className="h-10 w-full rounded-xl border border-white/10 bg-pitch/10"
                >
                  <line
                    x1="160"
                    y1="4"
                    x2="160"
                    y2="40"
                    className="stroke-white/25"
                    strokeWidth="1.2"
                  />
                  <circle
                    cx="160"
                    cy="22"
                    r="11"
                    className="stroke-white/25"
                    strokeWidth="1.2"
                  />
                  <path
                    d="M 48 26 Q 104 8 160 22 T 272 18"
                    className="animate-tactical-dash stroke-pitch"
                    strokeWidth="2"
                    strokeDasharray="5 4"
                    strokeLinecap="round"
                  />
                  <circle cx="48" cy="26" r="4.5" className="fill-pitch" />
                  <circle cx="160" cy="22" r="4.5" className="fill-sky-bright" />
                  <circle cx="272" cy="18" r="5" className="fill-gold" />
                </svg>
              </div>
            ) : null}

            {slide === 1 ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-chip-gw font-bold">
                  <span className="text-white/80">{chipsCopy.radarTitle}</span>
                  <span className="rounded-md bg-pitch/18 px-2 py-0.5 text-pitch">
                    {copy.diagramOptimalWindow}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      {
                        code: "wildcard",
                        name: chipsCopy.names.wildcard,
                        gw: gw1,
                        gain: "6.4",
                      },
                      {
                        code: "freehit",
                        name: chipsCopy.names.freehit,
                        gw: gw2,
                        gain: "4.2",
                      },
                      {
                        code: "3xc",
                        name: chipsCopy.names.tripleCaptain,
                        gw: gw3,
                        gain: "7.8",
                      },
                      {
                        code: "bboost",
                        name: chipsCopy.names.bboost,
                        gw: gw4,
                        gain: "16.5",
                      },
                    ] as const
                  ).map((chip) => (
                    <div
                      key={chip.code}
                      className="flex items-center justify-between gap-1.5 rounded-xl border border-white/12 bg-white/7 px-2.5 py-2"
                    >
                      <div className="flex min-w-0 items-center gap-1.5">
                        <Image
                          src={getChipImageSrc(chip.code)}
                          alt=""
                          width={20}
                          height={20}
                          className="size-5 shrink-0 rounded-full object-contain"
                        />
                        <span className="truncate text-chip-name font-extrabold text-white">
                          {chip.name}
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <span
                          dir="ltr"
                          className="font-heading text-chip-gw font-extrabold text-pitch"
                        >
                          {format(chipsCopy.tipGainBadge, { pts: chip.gain })}
                        </span>
                        <span className="rounded-md bg-pitch px-1.5 py-0.5 font-heading text-[length:var(--text-gw-sub)] font-extrabold text-navy-deep">
                          {format(chipsCopy.radarApplyBb, { gw: chip.gw })}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {slide === 2 ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 rounded-xl border border-pitch/35 bg-pitch/12 px-2.5 py-2">
                  <div className="flex items-center gap-2 text-xs font-extrabold text-white">
                    <Sparkles
                      aria-hidden="true"
                      className="size-4 shrink-0 text-pitch"
                    />
                    <span>{dictionary.planner.market.tabSmart}</span>
                  </div>
                  <span
                    dir="ltr"
                    className="rounded-md bg-pitch px-2 py-0.5 font-heading text-chip-gw font-extrabold text-navy-deep"
                  >
                    {format(chipsCopy.tipGainBadge, { pts: "3.8" })}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-xl border border-white/12 bg-white/6 p-2.5">
                    <div className="flex items-center justify-between text-chip-gw font-bold text-white/75">
                      <span>{draftsCopy.planALabel}</span>
                      <span dir="ltr" className="font-heading text-white">
                        {format(dictionary.planner.pitch.xptsUnit, {
                          pts: "284.2",
                        })}
                      </span>
                    </div>
                    <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-white/10">
                      <div className="h-full w-4/5 rounded-full bg-sky-bright" />
                    </div>
                  </div>

                  <div className="rounded-xl border border-pitch/45 bg-pitch/14 p-2.5">
                    <div className="flex items-center justify-between text-chip-gw font-extrabold text-pitch">
                      <span className="inline-flex items-center gap-1">
                        <GitCompareArrows
                          aria-hidden="true"
                          className="size-3"
                        />
                        {draftsCopy.planBLabel}
                      </span>
                      <span dir="ltr" className="font-heading">
                        {format(dictionary.planner.pitch.xptsUnit, {
                          pts: "288.8",
                        })}
                      </span>
                    </div>
                    <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-white/10">
                      <div className="h-full w-full rounded-full bg-pitch" />
                    </div>
                  </div>
                </div>
              </div>
            ) : null}

            {/* Slide Caption + Prev / Next Controls */}
            <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-white/10 pt-2">
              <div className="min-w-0 flex-1">
                <p className="truncate font-sans text-xs font-extrabold text-white">
                  {activeSlide.title}
                </p>
                <p className="mt-0.5 text-chip-gw leading-relaxed text-white/72">
                  {activeSlide.desc}
                </p>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  aria-label={copy.prevSlideAria}
                  onClick={() => {
                    setPausedAuto(true);
                    setSlide((prev) => ((prev + 2) % 3) as SlideIndex);
                  }}
                  className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg border border-white/15 bg-white/8 text-white/85 transition-colors hover:bg-white/16"
                >
                  <ChevronLeft
                    aria-hidden="true"
                    className="size-3.5 rtl:rotate-180"
                  />
                </button>
                <button
                  type="button"
                  aria-label={copy.nextSlideAria}
                  onClick={() => {
                    setPausedAuto(true);
                    setSlide((prev) => ((prev + 1) % 3) as SlideIndex);
                  }}
                  className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg border border-white/15 bg-white/8 text-white/85 transition-colors hover:bg-white/16"
                >
                  <ChevronRight
                    aria-hidden="true"
                    className="size-3.5 rtl:rotate-180"
                  />
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Action Launchpad: Enter FPL ID OR Start with Empty £100m Squad */}
        <div className="space-y-3 bg-card p-4 text-navy sm:p-5">
          <form onSubmit={handleSubmit} className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="planner-welcome-fpl-id"
                className="text-xs font-extrabold text-navy"
              >
                {copy.idLabel}
              </label>

              <button
                type="button"
                aria-expanded={showHelp}
                onClick={() => setShowHelp((prev) => !prev)}
                className="inline-flex cursor-pointer items-center gap-1 text-chip-gw font-bold text-sky-strong hover:text-navy"
              >
                <HelpCircle aria-hidden="true" className="size-3.5 shrink-0" />
                <span>{fplCopy.howToFind}</span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              <Input
                id="planner-welcome-fpl-id"
                dir="ltr"
                type="text"
                autoComplete="off"
                value={rawInput}
                onChange={(e) => {
                  setPausedAuto(true);
                  setRawInput(e.target.value);
                  setError(null);
                }}
                placeholder={copy.idPlaceholder}
                className="h-10 flex-1 text-start text-xs"
              />

              <button
                type="submit"
                disabled={loading}
                className="btn-tactile-pitch inline-flex h-10 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3.5 text-xs font-extrabold text-navy-deep disabled:cursor-not-allowed disabled:opacity-55"
              >
                {loading ? (
                  <Spinner className="size-4 text-navy-deep" />
                ) : (
                  <DownloadCloud aria-hidden="true" className="size-4" />
                )}
                <span>{copy.loadByIdCta}</span>
              </button>
            </div>

            {parsed.ok && parsed.extractedFromUrl ? (
              <p className="flex items-center gap-1.5 text-chip-gw font-bold text-pitch-strong">
                <Check aria-hidden="true" className="size-3.5 shrink-0" />
                <span>{format(fplCopy.extractedHint, { id: parsed.id })}</span>
              </p>
            ) : null}

            {error ? (
              <p
                role="alert"
                className="rounded-xl border border-danger/30 bg-danger/10 px-3 py-1.5 text-xs font-semibold text-danger"
              >
                {error}
              </p>
            ) : null}

            {showHelp ? (
              <div className="rounded-xl border border-border bg-muted/45 p-2.5 text-chip-gw leading-relaxed text-muted-foreground">
                <p>
                  {fplCopy.quickGuideBody} {fplCopy.pasteTip}
                </p>
              </div>
            ) : null}
          </form>

          {/* Clean Divider */}
          <div className="flex items-center gap-2.5">
            <span className="h-px flex-1 bg-border" />
            <span className="text-chip-gw font-extrabold text-muted-foreground">
              {copy.orDivider}
            </span>
            <span className="h-px flex-1 bg-border" />
          </div>

          {/* Start Without FPL ID — Empty 0/15 Squad */}
          <button
            type="button"
            disabled={loading}
            onClick={() => {
              onStartEmpty();
              onOpenChange(false);
            }}
            className="flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-navy/20 bg-slate-50 px-4 text-xs font-extrabold text-navy transition-colors hover:border-navy hover:bg-muted/70 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            <LayoutGrid aria-hidden="true" className="size-4 text-pitch-strong" />
            <span>{copy.startEmptyCta}</span>
            <ArrowRight
              aria-hidden="true"
              className="size-3.5 text-muted-foreground rtl:rotate-180"
            />
          </button>

          {/* Guest Sign-In Sync Prompt */}
          {!isAuthenticated ? (
            <p className="pt-0.5 text-center text-chip-gw font-semibold text-muted-foreground">
              <span>{copy.signInPrompt}</span>{" "}
              <Link
                href={`/${locale}/signin?next=${encodeURIComponent(nextHref)}`}
                className="font-extrabold text-sky-strong underline-offset-4 hover:text-navy hover:underline"
              >
                {copy.signInLink}
              </Link>
            </p>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
