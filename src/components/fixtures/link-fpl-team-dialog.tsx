"use client";

import { useState, type FormEvent } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Check, ChevronDown, HelpCircle } from "lucide-react";
import {
  linkFplManagerAction,
  previewFplManagerAction,
} from "@/actions/fpl-manager";
import { TeamBadge } from "@/components/team-badge";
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
import { clubDisplayName } from "@/lib/club-name";
import type { FplManagerSummary } from "@/lib/fpl-api";
import {
  getSquadValueTenths,
  parseFplManagerInput,
  type FavouriteClubInfo,
} from "@/lib/profile";
import { toastSuccess } from "@/lib/toast";
import { cn } from "@/lib/utils";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";

type StepState =
  | { kind: "input" }
  | {
      kind: "confirm";
      manager: FplManagerSummary;
      favouriteClub: FavouriteClubInfo | null;
    };

const numberFormat = new Intl.NumberFormat("en-US");

function formatTenths(tenths: number): string {
  return (tenths / 10).toFixed(1);
}

function DetailRow({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-border/60 py-2.5 text-xs last:border-b-0 sm:text-sm">
      <dt className="shrink-0 font-medium text-muted-foreground">{label}</dt>
      <dd
        dir="auto"
        className="min-w-0 truncate text-end font-bold text-navy tabular-nums"
      >
        {children}
      </dd>
    </div>
  );
}

/**
 * In-place Official FPL Team ID Linking Modal (shared flow with `/profile`),
 * allowing unlinked managers inside `/fixtures` -> `My Players` to link their
 * FPL team immediately without navigating away from the open match.
 */
export function LinkFplTeamDialog({
  locale,
  triggerLabel,
  onLinked,
}: {
  locale: Locale;
  triggerLabel: string;
  onLinked: () => Promise<void> | void;
}) {
  const router = useRouter();
  const dictionary = getDictionary(locale);
  const copy = dictionary.settings.fplId;

  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<StepState>({ kind: "input" });
  const [rawInput, setRawInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [showHelp, setShowHelp] = useState(false);
  const [checking, setChecking] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const locked = checking || confirming;
  const parsed = parseFplManagerInput(rawInput);

  function resetDialog() {
    setStep({ kind: "input" });
    setRawInput("");
    setError(null);
    setShowHelp(false);
    setChecking(false);
    setConfirming(false);
  }

  function validateRawInput(
    raw: string
  ): { ok: true; id: number } | { ok: false; message: string } {
    const result = parseFplManagerInput(raw);
    if (!result.ok) {
      switch (result.reason) {
        case "empty":
          return { ok: false, message: copy.emptyError };
        case "my_team_url":
          return { ok: false, message: copy.myTeamUrlError };
        case "out_of_range":
          return { ok: false, message: copy.invalidId };
        default:
          return { ok: false, message: copy.invalidFormat };
      }
    }
    return { ok: true, id: result.id };
  }

  async function handlePreview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (checking) return;
    setError(null);

    const validated = validateRawInput(rawInput);
    if (!validated.ok) {
      setError(validated.message);
      return;
    }

    setChecking(true);
    const result = await previewFplManagerAction(validated.id);
    setChecking(false);

    if (!result.ok) {
      setError(result.error);
      return;
    }

    setStep({
      kind: "confirm",
      manager: result.manager,
      favouriteClub: result.favouriteClub,
    });
  }

  async function handleConfirm(managerId: number) {
    if (confirming) return;
    setConfirming(true);
    const result = await linkFplManagerAction(managerId);
    setConfirming(false);

    if (!result.ok) {
      setError(result.error);
      setStep({ kind: "input" });
      return;
    }

    setOpen(false);
    resetDialog();
    toastSuccess("fpl-link", copy.linkedToast);
    await onLinked();
    router.refresh();
  }

  return (
    <>
      <Button
        type="button"
        size="sm"
        onClick={() => {
          resetDialog();
          setOpen(true);
        }}
      >
        {triggerLabel}
      </Button>

      <Dialog
        open={open}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && !locked) {
            setOpen(false);
            resetDialog();
          }
        }}
      >
        <DialogContent
          showCloseButton={!locked}
          className="rounded-2xl sm:max-w-md"
          onEscapeKeyDown={(event) => {
            if (locked) event.preventDefault();
          }}
        >
          {step.kind === "input" ? (
            <>
              <DialogHeader>
                <DialogTitle className="font-sans text-base font-bold text-navy sm:text-lg">
                  {copy.unlinkedTitle}
                </DialogTitle>
                <DialogDescription className="text-xs sm:text-sm">
                  {copy.unlinkedBody}
                </DialogDescription>
              </DialogHeader>

              <form
                onSubmit={handlePreview}
                className="flex min-w-0 flex-col gap-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                  <Label
                    htmlFor="fixtures-fpl-id"
                    className="text-xs font-semibold text-navy sm:text-sm"
                  >
                    {copy.inputLabel}
                  </Label>
                  <button
                    type="button"
                    aria-expanded={showHelp}
                    onClick={() => setShowHelp((prev) => !prev)}
                    className="-mx-1.5 inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-md px-1.5 text-xs font-semibold text-sky-strong transition-colors hover:text-navy focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none md:mx-0 md:min-h-0 md:px-0"
                  >
                    <HelpCircle aria-hidden="true" className="size-3.5 shrink-0" />
                    <span>{copy.howToFind}</span>
                    <ChevronDown
                      aria-hidden="true"
                      className={cn(
                        "size-3.5 shrink-0 transition-transform duration-150",
                        showHelp && "rotate-180"
                      )}
                    />
                  </button>
                </div>

                <Input
                  id="fixtures-fpl-id"
                  name="fplManagerId"
                  dir="ltr"
                  type="text"
                  autoComplete="off"
                  autoFocus
                  value={rawInput}
                  onChange={(event) => {
                    setRawInput(event.target.value);
                    setError(null);
                  }}
                  placeholder={copy.placeholder}
                  className="h-11 text-start"
                />

                {parsed.ok && parsed.extractedFromUrl ? (
                  <p className="inline-flex w-fit items-center gap-1.5 rounded-md border border-pitch-strong/25 bg-pitch-soft px-2.5 py-1 text-xs font-semibold text-pitch-strong">
                    <Check aria-hidden="true" className="size-3.5 shrink-0" />
                    <span>{format(copy.extractedHint, { id: parsed.id })}</span>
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
                      {copy.quickGuideBody} {copy.pasteTip}
                    </p>
                  </div>
                ) : null}

                <DialogFooter className="mt-1">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={checking}
                    className="min-h-11 sm:min-h-10"
                    onClick={() => {
                      setOpen(false);
                      resetDialog();
                    }}
                  >
                    {copy.cancel}
                  </Button>
                  <Button
                    type="submit"
                    variant="default"
                    loading={checking}
                    className="min-h-11 sm:min-h-10"
                  >
                    {copy.check}
                  </Button>
                </DialogFooter>
              </form>
            </>
          ) : (
            <>
              <DialogHeader>
                <DialogTitle className="font-sans text-base font-bold text-navy sm:text-lg">
                  {copy.isThisYou}
                </DialogTitle>
                <DialogDescription className="text-xs sm:text-sm">
                  {copy.checkedBody}
                </DialogDescription>
              </DialogHeader>

              <dl className="flex flex-col rounded-xl border border-border bg-muted/40 px-4 py-1">
                <DetailRow label={copy.managerLabel}>
                  {step.manager.managerName || copy.unknownManager}
                </DetailRow>
                <DetailRow label={copy.teamLabel}>
                  {step.manager.teamName || copy.unnamedTeam}
                </DetailRow>
                {step.favouriteClub ? (
                  <DetailRow label={copy.favouriteClub}>
                    <span className="inline-flex items-center gap-2">
                      <TeamBadge
                        code={step.favouriteClub.code}
                        shortName={step.favouriteClub.shortName}
                        className="size-5 shrink-0"
                      />
                      <span>
                        {clubDisplayName(
                          step.favouriteClub,
                          locale,
                          dictionary
                        )}
                      </span>
                    </span>
                  </DetailRow>
                ) : null}
                {step.manager.countryName ? (
                  <DetailRow label={copy.countryLabel}>
                    <span className="inline-flex items-center gap-2">
                      {step.manager.countryIso ? (
                        <Image
                          src={`https://flagcdn.com/w40/${step.manager.countryIso}.png`}
                          alt=""
                          width={20}
                          height={15}
                          className="h-4 w-5 rounded-xs object-cover"
                          unoptimized
                        />
                      ) : null}
                      {step.manager.countryName}
                    </span>
                  </DetailRow>
                ) : null}
                <DetailRow label={copy.rank}>
                  {step.manager.overallRank !== null
                    ? `#${numberFormat.format(step.manager.overallRank)}`
                    : dictionary.common.notRankedYet}
                </DetailRow>
                <DetailRow label={copy.points}>
                  {step.manager.overallPoints !== null
                    ? numberFormat.format(step.manager.overallPoints)
                    : dictionary.common.notAvailable}
                </DetailRow>
                {typeof step.manager.teamValue === "number" ? (
                  <DetailRow label={copy.squadValue}>
                    {format(copy.valueFormat, {
                      value: formatTenths(
                        getSquadValueTenths(
                          step.manager.teamValue,
                          step.manager.bank
                        ) ?? step.manager.teamValue
                      ),
                    })}
                  </DetailRow>
                ) : null}
              </dl>

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={confirming}
                  className="min-h-11 sm:min-h-10"
                  onClick={() => setStep({ kind: "input" })}
                >
                  {copy.backToEdit}
                </Button>
                <Button
                  type="button"
                  variant="default"
                  loading={confirming}
                  className="min-h-11 sm:min-h-10"
                  onClick={() => handleConfirm(step.manager.id)}
                >
                  {copy.verify}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
