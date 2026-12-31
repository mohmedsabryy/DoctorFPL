"use client";

import { useRef, useState, type FormEvent } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  Check,
  DownloadCloud,
  HelpCircle,
  LayoutGrid,
  Wand2,
  X,
} from "lucide-react";
import { importManagerForPlanner } from "@/lib/planner-client-api";
import { DoctorFplLogoMark } from "@/components/brand-icons";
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

/**
 * High-resolution 3D-angled Empty Squad Pitch showcase (`1200x740`).
 * Preserves 100% natural portrait pitch proportions (all 11 pitch slots + 4
 * bench slots visible from goal to dugout with zero vertical/horizontal stretch).
 */
function EmptyPitchAngledShowcase() {
  return (
    <div className="overflow-hidden rounded-2xl border border-navy/15 bg-navy-deep shadow-inner">
      <Image
        src="/images/planner-welcome-pitch.webp"
        alt=""
        width={1200}
        height={740}
        priority
        unoptimized
        className="block h-auto w-full select-none"
      />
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
    const result = await importManagerForPlanner(
      parsed.id,
      false,
      fplCopy.unavailable
    );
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
        className="max-h-[90dvh] grid-cols-1 gap-0 overflow-x-hidden overflow-y-auto rounded-2xl border-border bg-card p-3.5 text-navy shadow-2xl sm:max-w-[var(--planner-welcome-w)] sm:p-5"
      >
        {/* Compact Top Bar */}
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1 rounded-full border border-pitch-strong/20 bg-pitch-soft px-2 py-0.5 text-[length:var(--text-gw-sub)] font-extrabold text-pitch-strong">
            <DoctorFplLogoMark className="size-3 shrink-0" />
            <span>{copy.badge}</span>
          </div>

          <DialogClose
            disabled={loading}
            className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full border border-border bg-slate-50 text-muted-foreground transition-colors hover:bg-muted hover:text-navy"
          >
            <X aria-hidden="true" className="size-3.5" />
            <span className="sr-only">{dictionary.common.close}</span>
          </DialogClose>
        </div>

        {/* Calm, Scaled-Down Title & 1-Line Subtitle */}
        <div className="mt-2 text-center">
          <DialogTitle className="font-heading text-base font-extrabold leading-snug text-navy sm:text-lg">
            {copy.title}
          </DialogTitle>
          <DialogDescription className="mt-0.5 text-chip-name leading-snug text-muted-foreground">
            {copy.subtitle}
          </DialogDescription>
        </div>

        {/* 3D-Angled Full Empty Pitch Showcase (True Proportions, Zero Stretch) */}
        <div className="mt-3">
          <EmptyPitchAngledShowcase />
        </div>

        {/* Compact Action Zone: Primary `Load Your FPL Team` + 2 Non-Truncating Sub-Buttons */}
        <div className="mt-3 space-y-2">
          {showIdForm && linkedManagerId === null ? (
            <form
              onSubmit={submitFplImport}
              className="space-y-1.5 rounded-xl border border-border bg-slate-50 p-2"
            >
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="welcome-fpl-id-input"
                  className="text-chip-name font-extrabold text-navy"
                >
                  {fplCopy.managerId}
                </label>
                <button
                  type="button"
                  onClick={() => setShowHelp((v) => !v)}
                  className="inline-flex cursor-pointer items-center gap-0.5 text-chip-gw font-bold text-action hover:underline"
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
                  className="h-9 min-w-0 flex-1 bg-white text-start text-xs font-semibold"
                />

                <Button
                  type="submit"
                  variant="pitch"
                  disabled={loading}
                  className="h-9 shrink-0 rounded-lg px-3 text-xs font-extrabold"
                >
                  {loading ? (
                    <Spinner className="size-3.5 text-navy-deep" />
                  ) : (
                    <DownloadCloud aria-hidden="true" className="size-3.5" />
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
                <p className="text-chip-name font-bold text-danger">{error}</p>
              ) : null}

              {showHelp ? (
                <p className="rounded-lg border border-border bg-white px-2 py-1.5 text-chip-gw leading-relaxed text-muted-foreground">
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
              className="h-9 w-full rounded-xl text-xs font-extrabold sm:h-10"
            >
              <DownloadCloud aria-hidden="true" className="size-3.5 shrink-0" />
              <span>{copy.primaryLoadCta}</span>
            </Button>
          )}

          {/* 2 Compact, Full-Text Secondary Buttons (`Template XI` + `Empty Squad`) */}
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              disabled={loading}
              onClick={() => {
                onOpenChange(false);
                onStartTemplate?.();
              }}
              className="inline-flex h-8.5 cursor-pointer items-center justify-center gap-1 rounded-xl border border-border bg-slate-50 px-2 text-chip-name font-extrabold whitespace-nowrap text-navy transition-colors hover:border-navy/30 hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none disabled:opacity-50 sm:h-9"
            >
              <Wand2
                aria-hidden="true"
                className="size-3 shrink-0 text-pitch-strong"
              />
              <span>{copy.secondaryTemplateCta}</span>
            </button>

            <button
              type="button"
              disabled={loading}
              onClick={() => {
                onOpenChange(false);
                onStartEmpty();
              }}
              className="inline-flex h-8.5 cursor-pointer items-center justify-center gap-1 rounded-xl border border-border bg-slate-50 px-2 text-chip-name font-extrabold whitespace-nowrap text-navy transition-colors hover:border-navy/30 hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none disabled:opacity-50 sm:h-9"
            >
              <LayoutGrid
                aria-hidden="true"
                className="size-3 shrink-0 text-action"
              />
              <span>{copy.secondaryEmptyCta}</span>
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
