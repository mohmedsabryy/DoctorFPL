"use client";

import { useState, type FormEvent } from "react";
import { Check, ChevronDown, HelpCircle } from "lucide-react";
import { importManagerForPlanner } from "@/lib/planner-client-api";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type {
  PlannerDraftPayload,
  PlannerManagerSeed,
} from "@/lib/planner-types";
import { parseFplManagerInput } from "@/lib/profile";
import { toastSuccess } from "@/lib/toast";
import { cn } from "@/lib/utils";

/**
 * 1-Step FPL Squad Import Modal for `/planner`.
 * Works for both unlinked guests and signed-in managers wanting to preview or
 * reload any public FPL Team ID without leaving `/planner`.
 */
export function ImportPlannerTeamDialog({
  open,
  onOpenChange,
  locale,
  baseGw,
  onImported,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  locale: Locale;
  baseGw: number;
  onImported: (seed: PlannerManagerSeed, payload: PlannerDraftPayload) => void;
}) {
  const dictionary = getDictionary(locale);
  const fplCopy = dictionary.settings.fplId;
  const importCopy = dictionary.planner.importModal;

  const [rawInput, setRawInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [showHelp, setShowHelp] = useState(false);
  const [loading, setLoading] = useState(false);

  const parsed = parseFplManagerInput(rawInput);

  function reset() {
    setRawInput("");
    setError(null);
    setShowHelp(false);
    setLoading(false);
  }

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
    reset();
    toastSuccess(
      "planner-import",
      format(importCopy.importedToast, {
        team: result.seed.teamName || fplCopy.unnamedTeam,
        gw: baseGw,
      })
    );
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !loading) {
          onOpenChange(false);
          reset();
        }
      }}
    >
      <DialogContent
        showCloseButton={!loading}
        className="grid-cols-1 overflow-x-hidden rounded-2xl sm:max-w-md"
      >
        <DialogHeader>
          <DialogTitle className="font-sans text-base font-extrabold text-navy sm:text-lg">
            {importCopy.title}
          </DialogTitle>
          <DialogDescription className="text-xs leading-relaxed sm:text-sm">
            {importCopy.subtitle}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex min-w-0 flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Label
              htmlFor="planner-import-fpl-id"
              className="text-xs font-bold text-navy sm:text-sm"
            >
              {fplCopy.inputLabel}
            </Label>
            <button
              type="button"
              aria-expanded={showHelp}
              onClick={() => setShowHelp((prev) => !prev)}
              className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-sky-strong hover:text-navy"
            >
              <HelpCircle aria-hidden="true" className="size-3.5 shrink-0" />
              <span>{fplCopy.howToFind}</span>
              <ChevronDown
                aria-hidden="true"
                className={cn(
                  "size-3.5 shrink-0 transition-transform",
                  showHelp && "rotate-180"
                )}
              />
            </button>
          </div>

          <Input
            id="planner-import-fpl-id"
            dir="ltr"
            type="text"
            autoComplete="off"
            autoFocus
            value={rawInput}
            onChange={(e) => {
              setRawInput(e.target.value);
              setError(null);
            }}
            placeholder={fplCopy.placeholder}
            className="h-11 text-start"
          />

          {parsed.ok && parsed.extractedFromUrl ? (
            <p className="inline-flex w-fit items-center gap-1.5 rounded-md border border-pitch-strong/25 bg-pitch-soft px-2.5 py-1 text-xs font-semibold text-pitch-strong">
              <Check aria-hidden="true" className="size-3.5 shrink-0" />
              <span>{format(fplCopy.extractedHint, { id: parsed.id })}</span>
            </p>
          ) : null}

          {error ? (
            <p role="alert" className="text-xs font-semibold text-danger">
              {error}
            </p>
          ) : null}

          {showHelp ? (
            <div className="flex min-w-0 flex-col gap-1.5 rounded-xl border border-border bg-slate-50 p-2.5 text-xs">
              <div
                dir="ltr"
                className="text-chip-name flex flex-wrap items-center gap-0.5 rounded-lg border border-border bg-card px-2.5 py-1.5 font-mono leading-relaxed break-all text-muted-foreground"
              >
                <span>
                  {/* i18n-exempt: official FPL URL prefix */}
                  fantasy.premierleague.com/entry/
                </span>
                <span className="rounded-xs bg-pitch-soft px-1 font-bold text-pitch-strong">
                  {/* i18n-exempt: sample numeric FPL ID */}
                  1234567
                </span>
                <span>
                  {/* i18n-exempt: official FPL URL path suffix */}
                  /event/1
                </span>
              </div>
              <p className="leading-snug text-muted-foreground">
                {fplCopy.quickGuideBody} {fplCopy.pasteTip}
              </p>
            </div>
          ) : null}

          <DialogFooter className="mt-1">
            <Button
              type="button"
              variant="outline"
              disabled={loading}
              className="min-h-11 sm:min-h-10"
              onClick={() => {
                onOpenChange(false);
                reset();
              }}
            >
              {dictionary.common.cancel}
            </Button>
            <Button
              type="submit"
              loading={loading}
              className="min-h-11 sm:min-h-10"
            >
              {importCopy.loadAction}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
