"use client";

import { useState, type FormEvent } from "react";
import Image from "next/image";
import { useRouter, usePathname } from "next/navigation";
import {
  Check,
  ChevronDown,
  HelpCircle,
  Minus,
  RefreshCw,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import {
  linkFplManagerAction,
  previewFplManagerAction,
  refreshFplManagerAction,
  unlinkFplManagerAction,
} from "@/actions/fpl-manager";
import { FplIdDialog } from "@/components/fpl-id-dialog";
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
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { DEFAULT_LOCALE, isLocale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type { Dictionary } from "@/i18n/dictionaries/en";
import type { FplManagerSummary } from "@/lib/fpl-api";
import {
  getChipImageSrc,
  getSquadValueTenths,
  parseFplManagerInput,
  type FavouriteClubInfo,
  type FplChipCode,
  type FplManagerHistory,
} from "@/lib/profile";
import { toastError, toastSuccess } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { ShareTeamCardDialog } from "./share-team-card-dialog";

type ModalState =
  | { kind: "closed" }
  | { kind: "edit_input" }
  | { kind: "loading"; fromEdit: boolean }
  | {
      kind: "confirm";
      manager: FplManagerSummary;
      favouriteClub: FavouriteClubInfo | null;
      fromEdit: boolean;
    }
  | { kind: "error"; message: string };

export type TeamStatePayload = {
  id: number | null;
  summary: FplManagerSummary | null;
  club: FavouriteClubInfo | null;
  history: FplManagerHistory | null;
};

const numberFormat = new Intl.NumberFormat("en-US");
const compactNumberFormat = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});

function formatTenths(tenths: number): string {
  return (tenths / 10).toFixed(1);
}

function resolveClubName(
  club: FavouriteClubInfo,
  locale: string,
  clubsMap: Record<string, string>
): string {
  if (locale === "ar") {
    return club.nameAr ?? clubsMap[club.shortName] ?? club.name;
  }
  return clubsMap[club.shortName] ?? club.name;
}

function chipLabel(
  code: FplChipCode,
  chipsCopy: Dictionary["settings"]["fplId"]["chips"]
) {
  switch (code) {
    case "wildcard":
      return chipsCopy.wildcard;
    case "freehit":
      return chipsCopy.freehit;
    case "bboost":
      return chipsCopy.bboost;
    case "3xc":
      return chipsCopy.tripleCaptain;
  }
}

function DetailRow({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-border py-2.5 last:border-b-0">
      <dt className="shrink-0 text-sm text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-end text-sm font-semibold break-words text-navy">
        {children}
      </dd>
    </div>
  );
}

export function FplIdField({
  initialValue,
  initialSummary = null,
  initialClub = null,
  history = null,
  focusedGw = null,
  onSelectGw,
  onTeamStateChange,
}: {
  initialValue: number | null;
  initialSummary?: FplManagerSummary | null;
  initialClub?: FavouriteClubInfo | null;
  history?: FplManagerHistory | null;
  focusedGw?: number | null;
  onSelectGw?: (gw: number) => void;
  onTeamStateChange?: (next: TeamStatePayload) => void;
}) {
  const router = useRouter();
  const [savedId, setSavedId] = useState<number | null>(initialValue);
  const [savedSummary, setSavedSummary] = useState<FplManagerSummary | null>(
    initialSummary
  );
  const [savedClub, setSavedClub] = useState<FavouriteClubInfo | null>(
    initialClub
  );
  const [unlinkedInput, setUnlinkedInput] = useState<string>("");
  const [dialogInput, setDialogInput] = useState<string>("");
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [checkingDialogPreview, setCheckingDialogPreview] = useState(false);
  const [confirmingLink, setConfirmingLink] = useState(false);
  const [showDialogHelp, setShowDialogHelp] = useState(false);
  const [modal, setModal] = useState<ModalState>({ kind: "closed" });
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [confirmingUnlink, setConfirmingUnlink] = useState(false);
  const [selectedChip, setSelectedChip] = useState<FplChipCode | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);

  const pathname = usePathname();
  const segment = pathname.split("/")[1] ?? "";
  const locale = isLocale(segment) ? segment : DEFAULT_LOCALE;
  const dictionary = getDictionary(locale);
  const copy = dictionary.settings.fplId;
  const clubsMap: Record<string, string> = dictionary.settings.clubs;

  const modalOpen = modal.kind !== "closed";
  const modalLocked =
    modal.kind === "loading" || checkingDialogPreview || confirmingLink;

  const unlinkedParsed = parseFplManagerInput(unlinkedInput);
  const dialogParsed = parseFplManagerInput(dialogInput);

  function validateRawInput(raw: string):
    | { ok: true; id: number }
    | { ok: false; message: string } {
    const parsed = parseFplManagerInput(raw);
    if (!parsed.ok) {
      switch (parsed.reason) {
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
    if (savedId !== null && parsed.id === savedId) {
      return { ok: false, message: copy.sameIdError };
    }
    return { ok: true, id: parsed.id };
  }

  function openEditDialog() {
    setInlineError(null);
    setDialogInput("");
    setDialogError(null);
    setShowDialogHelp(false);
    setCheckingDialogPreview(false);
    setModal({ kind: "edit_input" });
  }

  async function onCheckUnlinked(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setInlineError(null);

    const check = validateRawInput(unlinkedInput);
    if (!check.ok) {
      setInlineError(check.message);
      return;
    }

    setModal({ kind: "loading", fromEdit: false });
    const result = await previewFplManagerAction(check.id);
    setModal(
      result.ok
        ? {
            kind: "confirm",
            manager: result.manager,
            favouriteClub: result.favouriteClub,
            fromEdit: false,
          }
        : { kind: "error", message: result.error }
    );
  }

  async function onCheckDialog(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (checkingDialogPreview) return;
    setDialogError(null);

    const check = validateRawInput(dialogInput);
    if (!check.ok) {
      setDialogError(check.message);
      return;
    }

    setCheckingDialogPreview(true);
    const result = await previewFplManagerAction(check.id);
    setCheckingDialogPreview(false);

    if (!result.ok) {
      setDialogError(result.error);
      return;
    }

    setModal({
      kind: "confirm",
      manager: result.manager,
      favouriteClub: result.favouriteClub,
      fromEdit: true,
    });
  }

  async function onConfirm(managerId: number, fromEdit: boolean) {
    if (confirmingLink) return;
    setConfirmingLink(true);
    const result = await linkFplManagerAction(managerId);
    setConfirmingLink(false);

    if (!result.ok) {
      if (fromEdit) {
        setDialogError(result.error);
        setModal({ kind: "edit_input" });
      } else {
        setModal({ kind: "error", message: result.error });
      }
      return;
    }

    toastSuccess("fpl-link", copy.linkedToast);
    setSavedId(managerId);
    setSavedSummary(result.manager);
    setSavedClub(result.favouriteClub);
    setUnlinkedInput("");
    setDialogInput("");
    setDialogError(null);
    setConfirmingUnlink(false);
    setSelectedChip(null);
    setModal({ kind: "closed" });
    onTeamStateChange?.({
      id: managerId,
      summary: result.manager,
      club: result.favouriteClub,
      history: result.history,
    });
    router.refresh();
  }

  async function onRefresh() {
    if (refreshing || busy) return;
    setInlineError(null);
    setRefreshing(true);
    const result = await refreshFplManagerAction();
    setRefreshing(false);

    if (!result.ok) {
      toastError("fpl-refresh", result.error);
      setInlineError(result.error);
      return;
    }

    toastSuccess("fpl-refresh", copy.refreshedToast);
    setSavedSummary(result.manager);
    setSavedClub(result.favouriteClub);
    onTeamStateChange?.({
      id: savedId,
      summary: result.manager,
      club: result.favouriteClub,
      history: result.history,
    });
    router.refresh();
  }

  async function onUnlink() {
    setBusy(true);
    const result = await unlinkFplManagerAction();
    setBusy(false);

    if (!result.ok) {
      setInlineError(result.error);
      toastError("fpl-unlink", result.error);
      return;
    }

    toastSuccess("fpl-unlink", copy.removedToast);
    setSavedId(null);
    setSavedSummary(null);
    setSavedClub(null);
    setUnlinkedInput("");
    setDialogInput("");
    setConfirmingUnlink(false);
    setSelectedChip(null);
    onTeamStateChange?.({
      id: null,
      summary: null,
      club: null,
      history: null,
    });
    router.refresh();
  }

  const verificationDialog = (
    <Dialog
      open={modalOpen}
      onOpenChange={(open) => {
        if (!open && !modalLocked) {
          setModal({ kind: "closed" });
          setDialogError(null);
          setShowDialogHelp(false);
        }
      }}
    >
      <DialogContent
        showCloseButton={!modalLocked}
        className="rounded-2xl sm:max-w-md"
        onEscapeKeyDown={(event) => {
          if (modalLocked) event.preventDefault();
        }}
      >
        {modal.kind === "edit_input" ? (
          <>
            <DialogHeader>
              <DialogTitle className="font-sans text-lg font-bold text-navy">
                {copy.editHeading}
              </DialogTitle>
              <DialogDescription>{copy.editBody}</DialogDescription>
            </DialogHeader>

            {savedId !== null ? (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-slate-50 px-3.5 py-2.5 text-xs">
                <span className="shrink-0 font-medium text-muted-foreground">
                  {copy.currentTeamLabel}
                </span>
                <span className="min-w-0 truncate font-heading text-sm font-extrabold text-navy">
                  <span dir="auto">
                    {savedSummary?.teamName || copy.unnamedTeam}
                  </span>{" "}
                  <span
                    dir="ltr"
                    className="font-semibold tabular-nums text-sky-strong"
                  >
                    #{savedId}
                  </span>
                </span>
              </div>
            ) : null}

            <form onSubmit={onCheckDialog} className="flex min-w-0 flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                <Label
                  htmlFor="dialog-fpl-id"
                  className="font-semibold text-navy"
                >
                  {copy.newInputLabel}
                </Label>
                <button
                  type="button"
                  aria-expanded={showDialogHelp}
                  onClick={() => setShowDialogHelp((prev) => !prev)}
                  className="-mx-1.5 inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-md px-1.5 text-xs font-semibold text-sky-strong transition-colors hover:text-navy focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none md:mx-0 md:min-h-0 md:px-0"
                >
                  <HelpCircle aria-hidden="true" className="size-3.5 shrink-0" />
                  <span>{copy.howToFind}</span>
                  <ChevronDown
                    aria-hidden="true"
                    className={cn(
                      "size-3.5 shrink-0 transition-transform duration-150",
                      showDialogHelp && "rotate-180"
                    )}
                  />
                </button>
              </div>

              <Input
                id="dialog-fpl-id"
                name="fplManagerId"
                dir="ltr"
                type="text"
                autoComplete="off"
                autoFocus
                value={dialogInput}
                onChange={(event) => {
                  setDialogInput(event.target.value);
                  setDialogError(null);
                }}
                placeholder={copy.placeholder}
                className="h-11 text-start"
              />

              {dialogParsed.ok && dialogParsed.extractedFromUrl ? (
                <p className="inline-flex w-fit items-center gap-1.5 rounded-md border border-pitch-strong/25 bg-pitch-soft px-2.5 py-1 text-xs font-semibold text-pitch-strong">
                  <Check aria-hidden="true" className="size-3.5 shrink-0" />
                  <span>
                    {format(copy.extractedHint, { id: dialogParsed.id })}
                  </span>
                </p>
              ) : null}

              {dialogError ? (
                <p role="alert" className="text-xs font-semibold text-danger">
                  {dialogError}
                </p>
              ) : null}

              {showDialogHelp ? (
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
                  disabled={checkingDialogPreview}
                  className="min-h-11 sm:min-h-10"
                  onClick={() => setModal({ kind: "closed" })}
                >
                  {copy.cancel}
                </Button>
                <Button
                  type="submit"
                  variant="default"
                  loading={checkingDialogPreview}
                  className="min-h-11 sm:min-h-10"
                >
                  {copy.check}
                </Button>
              </DialogFooter>
            </form>
          </>
        ) : null}

        {modal.kind === "loading" ? (
          <DialogHeader>
            <DialogTitle>{copy.checking}</DialogTitle>
            <DialogDescription>{copy.lookingUp}</DialogDescription>
          </DialogHeader>
        ) : null}

        {modal.kind === "confirm" ? (
          <>
            <DialogHeader>
              <DialogTitle>{copy.isThisYou}</DialogTitle>
              <DialogDescription>{copy.checkedBody}</DialogDescription>
            </DialogHeader>

            <dl className="flex flex-col rounded-xl border border-border bg-muted/40 px-4 py-1">
              <DetailRow label={copy.managerLabel}>
                {modal.manager.managerName || copy.unknownManager}
              </DetailRow>
              <DetailRow label={copy.teamLabel}>
                {modal.manager.teamName || copy.unnamedTeam}
              </DetailRow>
              {modal.favouriteClub ? (
                <DetailRow label={copy.favouriteClub}>
                  <span className="inline-flex items-center gap-2">
                    <TeamBadge
                      code={modal.favouriteClub.code}
                      shortName={
                        locale === "ar"
                          ? modal.favouriteClub.shortNameAr ??
                            modal.favouriteClub.shortName
                          : modal.favouriteClub.shortName
                      }
                      className="size-5 shrink-0"
                    />
                    <span>
                      {resolveClubName(modal.favouriteClub, locale, clubsMap)}
                    </span>
                  </span>
                </DetailRow>
              ) : null}
              {modal.manager.countryName ? (
                <DetailRow label={copy.countryLabel}>
                  <span className="inline-flex items-center gap-2">
                    {modal.manager.countryIso ? (
                      <Image
                        src={`https://flagcdn.com/w40/${modal.manager.countryIso}.png`}
                        alt=""
                        width={20}
                        height={15}
                        className="h-4 w-5 rounded-xs object-cover"
                        unoptimized
                      />
                    ) : null}
                    {modal.manager.countryName}
                  </span>
                </DetailRow>
              ) : null}
              <DetailRow label={copy.rank}>
                {modal.manager.overallRank !== null
                  ? `#${numberFormat.format(modal.manager.overallRank)}`
                  : dictionary.common.notRankedYet}
              </DetailRow>
              <DetailRow label={copy.points}>
                {modal.manager.overallPoints !== null
                  ? numberFormat.format(modal.manager.overallPoints)
                  : dictionary.common.notAvailable}
              </DetailRow>
              {typeof modal.manager.teamValue === "number" ? (
                <DetailRow label={copy.squadValue}>
                  {format(copy.valueFormat, {
                    value: formatTenths(
                      getSquadValueTenths(
                        modal.manager.teamValue,
                        modal.manager.bank
                      ) ?? modal.manager.teamValue
                    ),
                  })}
                  {typeof modal.manager.bank === "number"
                    ? ` · ${format(copy.bankSublabel, {
                        value: formatTenths(modal.manager.bank),
                      })}`
                    : ""}
                </DetailRow>
              ) : null}
            </dl>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={confirmingLink}
                className="min-h-11 sm:min-h-10"
                onClick={() =>
                  modal.fromEdit
                    ? setModal({ kind: "edit_input" })
                    : setModal({ kind: "closed" })
                }
              >
                {modal.fromEdit ? copy.backToEdit : copy.notMe}
              </Button>
              <Button
                type="button"
                variant="default"
                loading={confirmingLink}
                className="min-h-11 sm:min-h-10"
                onClick={() => onConfirm(modal.manager.id, modal.fromEdit)}
              >
                {copy.verify}
              </Button>
            </DialogFooter>
          </>
        ) : null}

        {modal.kind === "error" ? (
          <>
            <DialogHeader>
              <DialogTitle>{copy.linkFailed}</DialogTitle>
              <DialogDescription>{modal.message}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button
                type="button"
                className="min-h-11 sm:min-h-10"
                onClick={() => setModal({ kind: "closed" })}
              >
                {dictionary.common.close}
              </Button>
            </DialogFooter>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );

  if (savedId !== null) {
    const hasEventStats =
      savedSummary?.currentEvent !== undefined &&
      savedSummary.currentEvent !== null &&
      savedSummary.eventPoints !== undefined &&
      savedSummary.eventPoints !== null;

    const clubDisplayName = savedClub
      ? resolveClubName(savedClub, locale, clubsMap)
      : null;

    const clubShortName = savedClub
      ? locale === "ar"
        ? savedClub.shortNameAr ?? savedClub.shortName
        : savedClub.shortName
      : "";

    const gwPointsList = history?.current ?? [];
    const latestGw =
      gwPointsList.length > 0 ? gwPointsList[gwPointsList.length - 1] : null;
    const prevGw =
      gwPointsList.length >= 2 ? gwPointsList[gwPointsList.length - 2] : null;

    const rankDelta =
      latestGw?.overallRank && prevGw?.overallRank
        ? prevGw.overallRank - latestGw.overallRank
        : null;

    const topPercent = latestGw?.overallRankPercent ?? null;

    const pointsByEvent = new Map<number, number>();
    for (const row of gwPointsList) {
      pointsByEvent.set(row.event, row.points);
    }

    const activeChipRecord = selectedChip
      ? (history?.chips.find((c) => c.code === selectedChip) ?? null)
      : null;
    const activeChipLabels = activeChipRecord
      ? chipLabel(activeChipRecord.code, copy.chips)
      : null;
    const activeChipLastGw =
      activeChipRecord && activeChipRecord.events.length > 0
        ? activeChipRecord.events[activeChipRecord.events.length - 1]!
        : null;
    const activeChipPts =
      activeChipLastGw !== null
        ? pointsByEvent.get(activeChipLastGw)
        : undefined;

    return (
      <div className="flex flex-col gap-3">
        {/* Stadium FPL Manager Passport */}
        <div className="overflow-hidden rounded-2xl border border-slate-300/80 bg-card shadow-xs">
          {/* Stadium Passport Header */}
          <div className="bg-passport-header relative overflow-hidden px-4 py-4 text-white md:px-6 md:py-6">
            <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-md bg-white/12 px-2.5 py-0.5 font-heading text-xs font-bold tracking-wide tabular-nums text-sky-bright">
                  {format(copy.idLabel, { id: savedId })}
                </span>
                {topPercent !== null ? (
                  <span className="inline-flex items-center rounded-full border border-gold/40 bg-gold/15 px-2.5 py-0.5 text-xs font-bold tabular-nums text-gold">
                    {format(copy.topPercentBadge, { percent: topPercent })}
                  </span>
                ) : null}
              </div>

              {savedClub && clubDisplayName ? (
                <span className="inline-flex max-w-full items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-semibold text-white/95">
                  <span className="shrink-0 text-white/65">
                    {copy.favouriteClubPrefix}
                  </span>
                  <TeamBadge
                    code={savedClub.code}
                    shortName={clubShortName}
                    className="size-5 shrink-0"
                  />
                  <span className="truncate font-bold text-white">
                    {clubDisplayName}
                  </span>
                </span>
              ) : null}
            </div>

            <div className="relative z-10 mt-3.5">
              <h2
                dir="auto"
                className="line-clamp-2 font-heading text-2xl leading-tight font-extrabold tracking-tight break-words text-white md:text-3xl"
              >
                {savedSummary?.teamName ||
                  (savedSummary
                    ? copy.unnamedTeam
                    : format(copy.idLabel, { id: savedId }))}
              </h2>

              {savedSummary ? (
                <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-white/80 md:text-sm">
                  <span dir="auto" className="font-medium text-white/90">
                    {savedSummary.managerName || copy.unknownManager}
                  </span>
                  {savedSummary.countryName ? (
                    <>
                      <span aria-hidden="true" className="text-white/40">
                        ·
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        {savedSummary.countryIso ? (
                          <Image
                            src={`https://flagcdn.com/w40/${savedSummary.countryIso}.png`}
                            alt=""
                            width={20}
                            height={15}
                            className="h-3.5 w-5 rounded-xs object-cover"
                            unoptimized
                          />
                        ) : null}
                        <span>{savedSummary.countryName}</span>
                      </span>
                    </>
                  ) : null}
                </div>
              ) : (
                <p className="mt-1.5 text-xs leading-relaxed text-white/75 md:text-sm">
                  {copy.statsUnavailable}
                </p>
              )}
            </div>
          </div>

          {/* 4-Column Season Metrics Strip */}
          {savedSummary ? (
            <dl className="grid grid-cols-2 gap-px bg-border md:grid-cols-4">
              <div className="bg-card p-3.5 md:p-4">
                <dt className="text-xs font-medium text-muted-foreground">
                  {copy.rank}
                </dt>
                <dd
                  dir="ltr"
                  className="mt-1 font-heading text-xl font-extrabold tabular-nums text-navy md:text-2xl"
                >
                  {savedSummary.overallRank !== null
                    ? `#${numberFormat.format(savedSummary.overallRank)}`
                    : dictionary.common.notRankedYet}
                </dd>
                {rankDelta !== null ? (
                  <span
                    title={
                      rankDelta > 0
                        ? format(copy.rankUpSublabel, {
                            delta: compactNumberFormat.format(rankDelta),
                          })
                        : rankDelta < 0
                          ? format(copy.rankDownSublabel, {
                              delta: compactNumberFormat.format(
                                Math.abs(rankDelta)
                              ),
                            })
                          : copy.rankSameSublabel
                    }
                    className={cn(
                      "mt-1 inline-flex max-w-full items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-bold tabular-nums",
                      rankDelta > 0
                        ? "bg-pitch-soft text-pitch-strong"
                        : rankDelta < 0
                          ? "bg-danger/10 text-danger"
                          : "bg-muted text-muted-foreground"
                    )}
                  >
                    {rankDelta > 0 ? (
                      <>
                        <TrendingUp
                          aria-hidden="true"
                          className="size-3.5 shrink-0"
                        />
                        <span dir="ltr">
                          {compactNumberFormat.format(rankDelta)}
                        </span>
                      </>
                    ) : rankDelta < 0 ? (
                      <>
                        <TrendingDown
                          aria-hidden="true"
                          className="size-3.5 shrink-0"
                        />
                        <span dir="ltr">
                          {compactNumberFormat.format(Math.abs(rankDelta))}
                        </span>
                      </>
                    ) : (
                      <>
                        <Minus
                          aria-hidden="true"
                          className="size-3.5 shrink-0"
                        />
                        <span className="truncate">{copy.rankSameSublabel}</span>
                      </>
                    )}
                  </span>
                ) : null}
              </div>

              <div className="bg-card p-3.5 md:p-4">
                <dt className="text-xs font-medium text-muted-foreground">
                  {copy.points}
                </dt>
                <dd
                  dir="ltr"
                  className="mt-1 font-heading text-xl font-extrabold tabular-nums text-pitch-strong md:text-2xl"
                >
                  {savedSummary.overallPoints !== null
                    ? numberFormat.format(savedSummary.overallPoints)
                    : dictionary.common.notAvailable}
                </dd>
              </div>

              <div className="bg-card p-3.5 md:p-4">
                <dt className="text-xs font-medium text-muted-foreground">
                  {hasEventStats
                    ? format(copy.eventPoints, {
                        gw: savedSummary.currentEvent ?? 1,
                      })
                    : copy.eventPointsFallback}
                </dt>
                <dd
                  dir="ltr"
                  className="mt-1 font-heading text-xl font-extrabold tabular-nums text-navy md:text-2xl"
                >
                  {hasEventStats &&
                  savedSummary.eventPoints !== null &&
                  savedSummary.eventPoints !== undefined
                    ? numberFormat.format(savedSummary.eventPoints)
                    : dictionary.common.notAvailable}
                </dd>
                {savedSummary.eventRank ? (
                  <span className="mt-0.5 block text-xs tabular-nums text-muted-foreground">
                    {format(copy.eventRankSublabel, {
                      rank: numberFormat.format(savedSummary.eventRank),
                    })}
                  </span>
                ) : null}
              </div>

              <div className="bg-card p-3.5 md:p-4">
                <dt className="text-xs font-medium text-muted-foreground">
                  {copy.squadValue}
                </dt>
                <dd
                  dir="ltr"
                  className="mt-1 font-heading text-xl font-extrabold tabular-nums text-navy md:text-2xl"
                >
                  {(() => {
                    const squadTenths = getSquadValueTenths(
                      savedSummary.teamValue,
                      savedSummary.bank
                    );
                    return squadTenths !== null
                      ? format(copy.valueFormat, {
                          value: formatTenths(squadTenths),
                        })
                      : dictionary.common.notAvailable;
                  })()}
                </dd>
                {typeof savedSummary.bank === "number" ? (
                  <span className="mt-0.5 block text-xs tabular-nums text-muted-foreground">
                    {format(copy.bankSublabel, {
                      value: formatTenths(savedSummary.bank),
                    })}
                  </span>
                ) : null}
              </div>
            </dl>
          ) : null}

          {/* Interactive 4-Chip Status Strip (Compact Horizontal on Mobile, Vertical Showcase on md+) */}
          {history?.chips && history.chips.length > 0 ? (
            <div className="border-t border-border bg-slate-50/75 px-3.5 py-3 md:px-5 md:py-3.5">
              <div className="mb-2 flex items-center justify-between gap-2 md:mb-2.5">
                <span className="text-xs font-bold tracking-wide text-navy">
                  {copy.chipsHeading}
                </span>
              </div>

              <TooltipProvider delayDuration={120}>
                <div className="grid grid-cols-2 gap-2 md:grid-cols-4 md:gap-2.5">
                  {history.chips.map((chip) => {
                    const labels = chipLabel(chip.code, copy.chips);
                    const isUsed = chip.events.length > 0;
                    const lastEvent = isUsed
                      ? chip.events[chip.events.length - 1]!
                      : null;
                    const gwPoints =
                      lastEvent !== null
                        ? pointsByEvent.get(lastEvent)
                        : undefined;
                    const isFocused =
                      (lastEvent !== null && focusedGw === lastEvent) ||
                      selectedChip === chip.code;

                    const tooltipText = isUsed
                      ? gwPoints !== undefined
                        ? format(copy.chipPlayedSummary, {
                            gw: lastEvent!,
                            points: gwPoints,
                          })
                        : format(copy.chipUsedSimple, { gw: lastEvent! })
                      : labels.hint;

                    return (
                      <Tooltip key={chip.code}>
                        <TooltipTrigger asChild>
                          {isUsed && lastEvent !== null ? (
                            <button
                              type="button"
                              aria-pressed={selectedChip === chip.code}
                              onClick={() => {
                                setSelectedChip((prev) =>
                                  prev === chip.code ? null : chip.code
                                );
                                onSelectGw?.(lastEvent);
                              }}
                              className={cn(
                                "flex min-h-11 cursor-pointer items-center gap-2 rounded-xl px-2 py-2 text-start transition-all duration-150 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none md:flex-col md:items-stretch md:justify-between md:gap-2.5 md:p-3",
                                isFocused
                                  ? "chip-tile-played-active shadow-xs"
                                  : "chip-tile-played"
                              )}
                            >
                              <Image
                                src={getChipImageSrc(chip.code)}
                                alt=""
                                width={80}
                                height={80}
                                unoptimized
                                className="size-6 shrink-0 object-contain sm:size-7 md:hidden"
                              />
                              <div className="hidden w-full items-center justify-between gap-1.5 md:flex">
                                <Image
                                  src={getChipImageSrc(chip.code)}
                                  alt=""
                                  width={80}
                                  height={80}
                                  unoptimized
                                  className="size-10 shrink-0 object-contain"
                                />
                                <span
                                  className={cn(
                                    "text-chart-axis shrink-0 rounded-sm px-1.5 py-0.5 font-bold whitespace-nowrap tabular-nums",
                                    isFocused
                                      ? "bg-gold text-navy"
                                      : "bg-white/15 text-sky-bright"
                                  )}
                                >
                                  {format(copy.chipUsedGw, { gw: lastEvent })}
                                </span>
                              </div>
                              <div className="min-w-0 flex-1 md:flex-none">
                                <span className="text-chip-name block truncate font-extrabold text-white md:text-sm md:leading-snug">
                                  {labels.name}
                                </span>
                                <span
                                  className={cn(
                                    "text-chip-gw mt-0.5 inline-flex rounded-xs px-1.5 py-px font-bold whitespace-nowrap tabular-nums md:hidden",
                                    isFocused
                                      ? "bg-gold text-navy"
                                      : "bg-white/15 text-sky-bright"
                                  )}
                                >
                                  {format(copy.chipUsedGw, { gw: lastEvent })}
                                </span>
                              </div>
                            </button>
                          ) : (
                            <button
                              type="button"
                              aria-pressed={selectedChip === chip.code}
                              onClick={() =>
                                setSelectedChip((prev) =>
                                  prev === chip.code ? null : chip.code
                                )
                              }
                              className={cn(
                                "flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border px-2 py-2 text-start shadow-2xs transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none md:flex-col md:items-stretch md:justify-between md:gap-2.5 md:p-3",
                                selectedChip === chip.code
                                  ? "border-navy/40 bg-slate-50 ring-2 ring-navy/10"
                                  : "border-border bg-card hover:border-slate-300"
                              )}
                            >
                              <Image
                                src={getChipImageSrc(chip.code)}
                                alt=""
                                width={80}
                                height={80}
                                unoptimized
                                className="size-6 shrink-0 object-contain sm:size-7 md:hidden"
                              />
                              <div className="hidden w-full items-center justify-between gap-1.5 md:flex">
                                <Image
                                  src={getChipImageSrc(chip.code)}
                                  alt=""
                                  width={80}
                                  height={80}
                                  unoptimized
                                  className="size-10 shrink-0 object-contain"
                                />
                                <span className="text-chart-axis shrink-0 rounded-sm bg-pitch-soft px-1.5 py-0.5 font-bold whitespace-nowrap text-pitch-strong">
                                  {copy.chipAvailable}
                                </span>
                              </div>
                              <div className="min-w-0 flex-1 md:flex-none">
                                <span className="text-chip-name block truncate font-extrabold text-navy md:text-sm md:leading-snug">
                                  {labels.name}
                                </span>
                                <span className="text-chip-gw mt-0.5 inline-flex rounded-xs bg-pitch-soft px-1.5 py-px font-bold whitespace-nowrap text-pitch-strong md:hidden">
                                  {copy.chipAvailable}
                                </span>
                              </div>
                            </button>
                          )}
                        </TooltipTrigger>
                        <TooltipContent className="max-md:hidden">
                          {tooltipText}
                        </TooltipContent>
                      </Tooltip>
                    );
                  })}
                </div>
              </TooltipProvider>

              {/* Single-line friendly chip detail bar (never orphans 'نقطة' / 'pts') */}
              {activeChipRecord && activeChipLabels ? (
                activeChipLastGw !== null ? (
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2 text-xs">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Image
                        src={getChipImageSrc(activeChipRecord.code)}
                        alt=""
                        width={40}
                        height={40}
                        unoptimized
                        className="size-5 shrink-0 object-contain"
                      />
                      <span className="font-extrabold whitespace-nowrap text-navy">
                        {activeChipLabels.name}
                      </span>
                      <span
                        aria-hidden="true"
                        className="text-muted-foreground/50"
                      >
                        ·
                      </span>
                      <span className="font-semibold whitespace-nowrap text-muted-foreground">
                        {format(copy.chipUsedGw, { gw: activeChipLastGw })}
                      </span>
                      {activeChipPts !== undefined ? (
                        <span className="rounded-md bg-pitch-soft px-2 py-0.5 font-heading font-extrabold whitespace-nowrap tabular-nums text-pitch-strong">
                          {format(dictionary.settings.journey.yourPoints, {
                            pts: activeChipPts,
                          })}
                        </span>
                      ) : null}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        onSelectGw?.(activeChipLastGw);
                        document
                          .getElementById("season-journey-card")
                          ?.scrollIntoView({
                            behavior: "smooth",
                            block: "start",
                          });
                      }}
                      className="-my-1 ms-auto inline-flex min-h-11 shrink-0 cursor-pointer items-center rounded-lg px-2 font-bold whitespace-nowrap text-sky-strong underline underline-offset-4 transition-colors hover:text-navy md:my-0 md:min-h-8"
                    >
                      {copy.viewChipInChart}
                    </button>
                  </div>
                ) : (
                  <div className="mt-2.5 flex items-center gap-2 rounded-xl border border-border bg-card px-3 py-2 text-xs">
                    <Image
                      src={getChipImageSrc(activeChipRecord.code)}
                      alt=""
                      width={40}
                      height={40}
                      unoptimized
                      className="size-5 shrink-0 object-contain"
                    />
                    <p className="min-w-0 leading-relaxed text-navy">
                      <span className="font-extrabold">
                        {activeChipLabels.name}:
                      </span>{" "}
                      <span className="text-muted-foreground">
                        {activeChipLabels.hint}
                      </span>
                    </p>
                  </div>
                )
              ) : null}
            </div>
          ) : null}

          {/* Footer Action Bar */}
          <div className="border-t border-border bg-slate-50/60 px-4 py-3 md:px-5">
            {confirmingUnlink ? (
              <div className="flex flex-col gap-2.5 rounded-xl bg-danger/5 p-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-xs font-semibold text-navy md:text-sm">
                  {copy.unlinkConfirm}
                </p>
                <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    loading={busy}
                    className="min-h-11 w-full sm:w-auto md:min-h-10"
                    onClick={onUnlink}
                  >
                    {copy.yesRemove}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    className="min-h-11 w-full sm:w-auto md:min-h-10"
                    onClick={() => setConfirmingUnlink(false)}
                  >
                    {copy.cancel}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                  {savedSummary ? (
                    <ShareTeamCardDialog
                      locale={locale}
                      managerId={savedId}
                      summary={savedSummary}
                      club={savedClub}
                      clubDisplayName={clubDisplayName}
                      history={history}
                    />
                  ) : null}

                  <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      loading={refreshing}
                      disabled={busy}
                      className="min-h-11 w-full sm:w-auto md:min-h-10"
                      onClick={onRefresh}
                    >
                      <RefreshCw aria-hidden="true" className="size-3.5" />
                      {copy.refresh}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={refreshing || busy}
                      className="min-h-11 w-full sm:w-auto md:min-h-10"
                      onClick={openEditDialog}
                    >
                      {copy.update}
                    </Button>
                  </div>
                </div>

                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={refreshing || busy}
                  className="min-h-11 w-full text-danger hover:bg-danger/10 hover:text-danger sm:w-auto md:min-h-10"
                  onClick={() => setConfirmingUnlink(true)}
                >
                  {copy.unlink}
                </Button>
              </div>
            )}
          </div>
        </div>

        {inlineError ? (
          <p role="alert" className="text-sm font-medium text-danger">
            {inlineError}
          </p>
        ) : null}

        {verificationDialog}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="overflow-hidden rounded-2xl border border-slate-300/80 bg-card shadow-xs">
        {/* Compact Stadium Onboarding Header (Initial Link State) */}
        <div className="bg-passport-header px-4 py-4 text-white md:px-6 md:py-5">
          <h2 className="font-sans text-lg font-bold tracking-tight text-white md:text-xl">
            {copy.unlinkedTitle}
          </h2>
          <p className="mt-1 max-w-xl text-sm leading-relaxed text-white/80">
            {copy.unlinkedBody}
          </p>
        </div>

        {/* Smart Link-or-ID Form */}
        <div className="p-4 md:p-6">
          <form onSubmit={onCheckUnlinked} className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label
                htmlFor="settings-fpl-id"
                className="font-semibold text-navy"
              >
                {copy.inputLabel}
              </Label>
              <FplIdDialog />
            </div>

            <div className="flex flex-col gap-2.5 sm:flex-row">
              <Input
                id="settings-fpl-id"
                name="fplManagerId"
                dir="ltr"
                type="text"
                autoComplete="off"
                value={unlinkedInput}
                onChange={(event) => {
                  setUnlinkedInput(event.target.value);
                  setInlineError(null);
                }}
                placeholder={copy.placeholder}
                className="h-11 text-start sm:flex-1"
              />

              <Button
                type="submit"
                variant="default"
                loading={modal.kind === "loading"}
                className="min-h-11 px-6"
              >
                {copy.check}
              </Button>
            </div>

            {unlinkedParsed.ok && unlinkedParsed.extractedFromUrl ? (
              <p className="inline-flex w-fit items-center gap-1.5 rounded-md border border-pitch-strong/25 bg-pitch-soft px-2.5 py-1 text-xs font-semibold text-pitch-strong">
                <Check aria-hidden="true" className="size-3.5 shrink-0" />
                <span>
                  {format(copy.extractedHint, { id: unlinkedParsed.id })}
                </span>
              </p>
            ) : null}

            {inlineError ? (
              <p role="alert" className="text-sm font-medium text-danger">
                {inlineError}
              </p>
            ) : null}
          </form>

          {/* Compact URL Example Hint Strip */}
          <div className="mt-4 flex flex-col gap-2 rounded-xl border border-border bg-slate-50 px-3.5 py-3">
            <p
              dir="ltr"
              className="overflow-x-auto font-mono text-xs text-muted-foreground"
            >
              {/* i18n-exempt: official FPL URL prefix */}
              fantasy.premierleague.com/entry/
              <span className="rounded-xs bg-pitch-soft px-1 font-bold text-pitch-strong">
                {/* i18n-exempt: sample numeric FPL ID */}
                1234567
              </span>
              {/* i18n-exempt: official FPL URL path suffix */}
              /event/1
            </p>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {copy.pasteTip}
            </p>
          </div>
        </div>
      </div>

      {verificationDialog}
    </div>
  );
}
