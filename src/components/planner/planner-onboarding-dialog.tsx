"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  Check,
  DownloadCloud,
  HelpCircle,
  LayoutGrid,
  Wand2,
  X,
} from "lucide-react";
import { importManagerForPlannerAction } from "@/actions/planner";
import { DoctorFplLogoMark } from "@/components/brand-icons";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import { Button } from "@/components/ui/button";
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
import { parseFplManagerInput } from "@/lib/profile";
import { toastSuccess } from "@/lib/toast";
import { cn } from "@/lib/utils";

export type WelcomePreviewPlayer = {
  id: number;
  code: number;
  webName: string;
  teamCode: number;
  teamShort: string;
  posId: number;
  gwXpts: number;
};

function MiniPlannerShowcase({
  baseGw,
  previewPlayers,
  dictionary,
}: {
  baseGw: number;
  previewPlayers: ReadonlyArray<WelcomePreviewPlayer>;
  dictionary: ReturnType<typeof getDictionary>;
}) {
  const clipId = useId();
  const copy = dictionary.planner.onboarding;
  const pitchCopy = dictionary.planner.pitch;

  const mids = previewPlayers.filter((p) => p.posId === 3).slice(0, 3);
  const fwds = previewPlayers.filter((p) => p.posId === 4).slice(0, 3);
  const rowTop = mids.length > 0 ? mids : previewPlayers.slice(0, 3);
  const rowBottom = fwds.length > 0 ? fwds : previewPlayers.slice(3, 6);
  const captainId = rowBottom[0]?.id ?? rowTop[0]?.id ?? null;

  return (
    <div className="planner-onboarding-preview overflow-hidden rounded-2xl p-2 sm:p-2.5">
      {/* Mini Top Scoreboard Strip */}
      <div className="mb-2 flex items-center justify-between gap-1.5 rounded-xl border border-border bg-white px-2.5 py-1.5 shadow-2xs">
        <span className="inline-flex items-center rounded-md bg-navy px-2 py-0.5 font-heading text-chip-gw font-extrabold text-pitch">
          {format(copy.previewGwPill, { gw: baseGw })}
        </span>

        <div className="flex items-center gap-2 text-chip-gw">
          <span className="inline-flex items-center gap-1 rounded-md bg-pitch-soft px-1.5 py-0.5 font-bold text-pitch-strong">
            <span className="hidden sm:inline">{copy.previewRatingLabel}:</span>
            <strong dir="ltr" className="font-heading font-extrabold tabular-nums">
              92.4%
            </strong>
          </span>
          <span
            dir="ltr"
            className="rounded-md bg-slate-100 px-1.5 py-0.5 font-heading font-extrabold text-navy tabular-nums"
          >
            {format(pitchCopy.xptsUnit, { pts: "63.8" })}
          </span>
        </div>
      </div>

      {/* Signature 3D DoctorFPL Pitch Miniature */}
      <div className="bg-pitch-stage relative overflow-hidden rounded-xl px-2 pb-2.5 pt-2">
        {/* Mini Goal + LED Ad Boards */}
        <div className="relative z-10 mx-auto flex w-11/12 items-end gap-1">
          <div className="bg-doctorfpl-adboard flex h-4 min-w-0 flex-1 items-center justify-center rounded-ss-xs border border-white/35 px-1">
            <span dir="ltr" className="inline-flex items-center gap-0.5">
              <DoctorFplLogoMark className="size-2.5 shrink-0" />
              <span className="font-lang-wordmark truncate text-[length:var(--text-badge-micro)] font-extrabold text-navy">
                {pitchCopy.adBannerBrand}
              </span>
            </span>
          </div>

          <svg
            aria-hidden="true"
            viewBox="0 0 80 22"
            fill="none"
            className="h-4 w-12 shrink-0"
          >
            <polygon points="8,3 72,3 78,21 2,21" className="fill-navy-deep/80" />
            <path
              d="M 2 21 V 7 L 8 3 H 72 L 78 7 V 21"
              className="stroke-white"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>

          <div className="bg-doctorfpl-adboard flex h-4 min-w-0 flex-1 items-center justify-center rounded-se-xs border border-white/35 px-1">
            <span dir="ltr" className="inline-flex items-center gap-0.5">
              <DoctorFplLogoMark className="size-2.5 shrink-0" />
              <span className="font-lang-wordmark truncate text-[length:var(--text-badge-micro)] font-extrabold text-navy">
                {pitchCopy.adBannerBrand}
              </span>
            </span>
          </div>
        </div>

        {/* Perspective Turf + Two Live Zoomed Player Rows */}
        <div className="relative mt-1 px-1 py-1.5">
          <svg
            aria-hidden="true"
            viewBox="0 0 400 170"
            preserveAspectRatio="none"
            fill="none"
            className="pointer-events-none absolute inset-0 size-full"
          >
            <defs>
              <clipPath id={clipId}>
                <path d="M 24 0 L 376 0 L 398 96 L 398 168 L 2 168 L 2 96 Z" />
              </clipPath>
            </defs>
            <g clipPath={`url(#${clipId})`}>
              <rect
                x="0"
                y="0"
                width="400"
                height="170"
                style={{ fill: "var(--color-turf-stripe-b)" }}
              />
              {[0, 2, 4].map((band) => (
                <rect
                  key={band}
                  x="0"
                  y={band * 28}
                  width="400"
                  height="28"
                  style={{ fill: "var(--color-turf-stripe-a)" }}
                />
              ))}
            </g>
            <path
              d="M 24 1 L 376 1 L 397 96 L 397 167 L 3 167 L 3 96 Z"
              className="stroke-white/70"
              strokeWidth="1.5"
            />
            <line
              x1="5"
              y1="96"
              x2="395"
              y2="96"
              className="stroke-white/60"
              strokeWidth="1.3"
            />
            <ellipse
              cx="200"
              cy="96"
              rx="46"
              ry="20"
              className="stroke-white/60"
              strokeWidth="1.3"
            />
          </svg>

          <div className="relative z-10 flex flex-col gap-1.5">
            {[rowTop, rowBottom].map((row, rIdx) => (
              <div
                key={rIdx}
                className="flex items-center justify-center gap-2 sm:gap-3"
              >
                {row.map((p) => {
                  const isCap = p.id === captainId;
                  const pts = isCap
                    ? (p.gwXpts * 2).toFixed(1)
                    : p.gwXpts.toFixed(1);
                  return (
                    <div
                      key={p.id}
                      className={cn(
                        "pitch-card-frame relative flex w-16 flex-col overflow-hidden rounded-md shadow-sm sm:w-18",
                        isCap && "ring-1 ring-gold"
                      )}
                    >
                      {isCap ? (
                        <span className="absolute start-0.5 top-0.5 z-20 inline-flex size-3.5 items-center justify-center rounded-full bg-gold font-heading text-[length:var(--text-badge-micro)] font-extrabold text-navy-deep">
                          {dictionary.home.pitch.captainShort}
                        </span>
                      ) : null}

                      <div className="relative h-8 w-full overflow-hidden pt-0.5 sm:h-9">
                        <PlayerImage
                          code={p.code}
                          alt=""
                          size={110}
                          className="planner-portrait-zoom h-full w-full object-contain object-top"
                        />
                        <TeamBadge
                          code={p.teamCode}
                          shortName={p.teamShort}
                          className="absolute bottom-0.5 end-0.5 z-10 size-3 rounded-full bg-white p-0.5 shadow-2xs"
                        />
                      </div>

                      <div
                        dir="ltr"
                        className="truncate bg-white px-0.5 py-0.5 text-center font-sans text-[length:var(--text-badge-micro)] font-extrabold leading-tight text-navy"
                      >
                        {p.webName}
                      </div>
                      <div
                        dir="ltr"
                        className={cn(
                          "bg-navy py-0.5 text-center font-heading text-[length:var(--text-badge-micro)] font-extrabold leading-tight tabular-nums",
                          isCap ? "text-pitch" : "text-white"
                        )}
                      >
                        {format(pitchCopy.xptsUnit, { pts })}
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function PlannerOnboardingDialog({
  open,
  onOpenChange,
  locale,
  baseGw,
  isAuthenticated,
  linkedManagerId = null,
  previewPlayers = [],
  onImported,
  onSyncLinked,
  onStartTemplate,
  onStartEmpty,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  locale: Locale;
  baseGw: number;
  isAuthenticated: boolean;
  linkedManagerId?: number | null;
  previewPlayers?: ReadonlyArray<WelcomePreviewPlayer>;
  onImported: (seed: PlannerManagerSeed, payload: PlannerDraftPayload) => void;
  onSyncLinked?: () => void;
  onStartTemplate?: () => void;
  onStartEmpty: () => void;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.planner.onboarding;
  const fplCopy = dictionary.settings.fplId;
  const importCopy = dictionary.planner.importModal;

  const [showIdForm, setShowIdForm] = useState(false);
  const [rawInput, setRawInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [showHelp, setShowHelp] = useState(false);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const parsed = parseFplManagerInput(rawInput);
  const nextHref = `/${locale}/planner`;

  async function submitFplImport(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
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
    setShowIdForm(false);
    setError(null);
    toastSuccess(
      "planner-welcome-import",
      format(importCopy.importedToast, {
        team: result.seed.teamName || fplCopy.unnamedTeam,
        gw: baseGw,
      })
    );
  }

  function handlePrimaryLoadClick() {
    if (linkedManagerId !== null && onSyncLinked) {
      onSyncLinked();
      return;
    }
    if (!showIdForm) {
      setShowIdForm(true);
      setError(null);
      window.setTimeout(() => {
        inputRef.current?.focus();
      }, 40);
      return;
    }
    void submitFplImport();
  }

  const features = [copy.feature1, copy.feature2, copy.feature3] as const;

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
        className="max-h-[92dvh] grid-cols-1 gap-0 overflow-x-hidden overflow-y-auto rounded-3xl border-border bg-card p-4 text-navy shadow-2xl sm:max-w-[var(--planner-welcome-w)] sm:p-6"
      >
        {/* Top Brand Badge & Close Button */}
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-pitch-strong/25 bg-pitch-soft px-2.5 py-1 text-chip-gw font-extrabold text-pitch-strong">
            <DoctorFplLogoMark className="size-3.5 shrink-0" />
            <span>{copy.badge}</span>
          </div>

          <DialogClose
            disabled={loading}
            className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-border bg-slate-50 text-muted-foreground transition-colors hover:bg-muted hover:text-navy"
          >
            <X aria-hidden="true" className="size-4" />
            <span className="sr-only">{dictionary.common.close}</span>
          </DialogClose>
        </div>

        {/* Focused Headline & Subtitle */}
        <div className="mt-3 text-center">
          <DialogTitle className="font-heading text-lg font-extrabold leading-snug text-navy sm:text-xl">
            {copy.title}
          </DialogTitle>
          <DialogDescription className="mt-1 text-xs leading-relaxed text-muted-foreground">
            {copy.subtitle}
          </DialogDescription>
        </div>

        {/* Single Signature Planner Showcase Visual (Zero Carousel) */}
        <div className="mt-3.5">
          <MiniPlannerShowcase
            baseGw={baseGw}
            previewPlayers={previewPlayers}
            dictionary={dictionary}
          />
        </div>

        {/* 3 Crisp DoctorFPL Differentiators */}
        <ul className="mt-3.5 space-y-1.5">
          {features.map((feat) => (
            <li
              key={feat}
              className="flex items-start gap-2 text-xs font-semibold leading-snug text-navy"
            >
              <span className="mt-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-pitch-soft text-pitch-strong">
                <Check aria-hidden="true" className="size-2.5 stroke-3" />
              </span>
              <span>{feat}</span>
            </li>
          ))}
        </ul>

        {/* Action Zone: Primary `Load Your FPL Team` + 2 Compact Secondary Buttons */}
        <div className="mt-4 space-y-2.5">
          {showIdForm && linkedManagerId === null ? (
            <form onSubmit={submitFplImport} className="space-y-2 rounded-2xl border border-border bg-slate-50 p-2.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="welcome-fpl-id-input"
                  className="text-xs font-extrabold text-navy"
                >
                  {fplCopy.inputLabel}
                </label>
                <button
                  type="button"
                  onClick={() => setShowHelp((v) => !v)}
                  className="inline-flex cursor-pointer items-center gap-1 text-chip-gw font-bold text-action hover:underline"
                >
                  <HelpCircle aria-hidden="true" className="size-3" />
                  <span>{fplCopy.howToFind}</span>
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <Input
                  ref={inputRef}
                  id="welcome-fpl-id-input"
                  dir="ltr"
                  value={rawInput}
                  disabled={loading}
                  onChange={(e) => {
                    setRawInput(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder={copy.idPlaceholder}
                  className="h-10 min-w-0 flex-1 bg-white text-start text-xs font-semibold"
                />

                <Button
                  type="submit"
                  variant="pitch"
                  disabled={loading}
                  className="h-10 shrink-0 rounded-xl px-4 text-xs font-extrabold"
                >
                  {loading ? (
                    <Spinner className="size-4 text-navy-deep" />
                  ) : (
                    <DownloadCloud aria-hidden="true" className="size-4" />
                  )}
                  <span>{copy.confirmImportCta}</span>
                </Button>
              </div>

              {parsed.ok ? (
                <p className="inline-flex items-center gap-1 text-chip-gw font-bold text-pitch-strong">
                  <Check aria-hidden="true" className="size-3" />
                  <span>{format(fplCopy.extractedHint, { id: parsed.id })}</span>
                </p>
              ) : null}

              {error ? (
                <p className="text-xs font-bold text-danger">{error}</p>
              ) : null}

              {showHelp ? (
                <p className="rounded-xl border border-border bg-white px-2.5 py-2 text-chip-gw leading-relaxed text-muted-foreground">
                  {fplCopy.quickGuideBody}
                </p>
              ) : null}
            </form>
          ) : (
            <Button
              type="button"
              variant="pitch"
              disabled={loading}
              onClick={handlePrimaryLoadClick}
              className="h-11 w-full rounded-xl text-sm font-extrabold"
            >
              <DownloadCloud aria-hidden="true" className="size-4" />
              <span>{copy.primaryLoadCta}</span>
            </Button>
          )}

          {/* Two Compact Secondary Entry Buttons: Template Squad + Empty £100m Squad */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={() => {
                onOpenChange(false);
                onStartTemplate?.();
              }}
              className="inline-flex min-h-10 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-border bg-slate-50 px-2.5 py-2 text-xs font-extrabold text-navy transition-colors hover:border-navy/30 hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none disabled:opacity-50"
            >
              <Wand2
                aria-hidden="true"
                className="size-3.5 shrink-0 text-pitch-strong"
              />
              <span className="truncate">{copy.secondaryTemplateCta}</span>
            </button>

            <button
              type="button"
              disabled={loading}
              onClick={() => {
                onOpenChange(false);
                onStartEmpty();
              }}
              className="inline-flex min-h-10 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-border bg-slate-50 px-2.5 py-2 text-xs font-extrabold text-navy transition-colors hover:border-navy/30 hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none disabled:opacity-50"
            >
              <LayoutGrid
                aria-hidden="true"
                className="size-3.5 shrink-0 text-action"
              />
              <span className="truncate">{copy.secondaryEmptyCta}</span>
            </button>
          </div>

          {!isAuthenticated ? (
            <p className="pt-0.5 text-center text-chip-gw font-medium text-muted-foreground">
              <span>{copy.signInPrompt} </span>
              <Link
                href={`/${locale}/signin?next=${encodeURIComponent(nextHref)}`}
                onClick={() => onOpenChange(false)}
                className="font-extrabold text-navy underline decoration-pitch underline-offset-2 hover:text-pitch-strong"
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
