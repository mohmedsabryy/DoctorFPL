"use client";

import { useMemo, useState, type FormEvent } from "react";
import { CheckCircle2, ShieldCheck, X } from "lucide-react";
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
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type {
  InjuryPlayerItem,
  ManagerSquadInjuryLink,
} from "@/lib/injuries-types";
import { formatTenthsPrice } from "@/lib/price-changes-engine";
import { parseFplManagerInput } from "@/lib/profile";
import { cn } from "@/lib/utils";
import { YellowCardIcon } from "./referee-card-icons";

type SquadRiskItem = {
  player: InjuryPlayerItem;
  severity: "out" | "doubt" | "tightrope";
};

/**
 * Conditional "Your Squad Risk Radar" horizontal strip shown ONLY once the
 * manager has a linked or entered FPL ID. Flags injured, suspended, doubtful,
 * and 1-yellow-away players across the user's 15-man squad in under 2 seconds.
 */
export function MySquadRiskStrip({
  locale,
  squad,
  playerById,
  onSelectPlayer,
  onOpenChangeTeam,
  onClearTeam,
}: {
  locale: Locale;
  squad: ManagerSquadInjuryLink;
  playerById: ReadonlyMap<number, InjuryPlayerItem>;
  onSelectPlayer: (player: InjuryPlayerItem) => void;
  onOpenChangeTeam: () => void;
  onClearTeam: () => void;
}) {
  const copy = getDictionary(locale).injuries;

  const { items, flaggedCount, tightropeCount } = useMemo(() => {
    const list: SquadRiskItem[] = [];
    let flagged = 0;
    let tightrope = 0;

    for (const id of squad.playerIds) {
      const p = playerById.get(id);
      if (!p) continue;
      if (p.category === "injured" || p.category === "suspended") {
        flagged += 1;
        list.push({ player: p, severity: "out" });
      } else if (p.category === "doubtful") {
        flagged += 1;
        list.push({ player: p, severity: "doubt" });
      } else if (p.riskTier === "one_away") {
        tightrope += 1;
        list.push({ player: p, severity: "tightrope" });
      }
    }

    const order: Record<SquadRiskItem["severity"], number> = {
      out: 0,
      doubt: 1,
      tightrope: 2,
    };
    list.sort((a, b) => {
      if (order[a.severity] !== order[b.severity]) {
        return order[a.severity] - order[b.severity];
      }
      return b.player.selectedByPercent - a.player.selectedByPercent;
    });

    return { items: list, flaggedCount: flagged, tightropeCount: tightrope };
  }, [squad.playerIds, playerById]);

  return (
    <section className="rounded-2xl border border-slate-200/85 bg-white p-3 shadow-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <span
            aria-hidden="true"
            className="h-3.5 w-1 shrink-0 rounded-full bg-pitch-strong"
          />
          <h2 className="truncate font-sans text-xs font-extrabold text-navy sm:text-sm">
            {copy.squadRadarTitle}
          </h2>
          {squad.teamName ? (
            <span className="hidden truncate rounded-md bg-slate-100 px-2 py-0.5 text-chip-gw font-bold text-slate-600 sm:inline-block">
              {squad.teamName}
            </span>
          ) : null}
          {items.length > 0 ? (
            <span className="hidden rounded-md bg-gold-soft px-2 py-0.5 text-chip-gw font-bold text-gold-strong md:inline-block">
              {format(copy.squadRadarSummary, {
                flagged: flaggedCount,
                tightrope: tightropeCount,
              })}
            </span>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-2 text-chip-gw font-bold">
          <button
            type="button"
            onClick={onOpenChangeTeam}
            className="cursor-pointer whitespace-nowrap text-sky-strong transition-colors hover:text-navy"
          >
            {copy.myTeamChangeBtn}
          </button>
          <button
            type="button"
            onClick={onClearTeam}
            aria-label={copy.myTeamClearAria}
            className="inline-flex size-6 cursor-pointer items-center justify-center rounded-full bg-slate-100 text-slate-500 transition-colors hover:bg-danger/10 hover:text-danger"
          >
            <X aria-hidden="true" className="size-3.5" />
          </button>
        </div>
      </div>

      {items.length === 0 ? (
        <div className="mt-2 flex items-center gap-2 rounded-xl bg-pitch-soft/60 px-3 py-2 text-xs font-semibold text-pitch-strong">
          <CheckCircle2 aria-hidden="true" className="size-4 shrink-0" />
          <span>{copy.squadRadarAllClear}</span>
        </div>
      ) : (
        <div className="inj-no-scrollbar mt-2.5 flex flex-nowrap gap-2 overflow-x-auto pb-0.5">
          {items.map(({ player, severity }) => {
            const badgeText =
              player.category === "suspended"
                ? copy.statusSuspended
                : player.category === "injured"
                  ? copy.statusInjured
                  : player.category === "doubtful"
                    ? player.chanceOfPlaying !== null
                      ? `${player.chanceOfPlaying}%`
                      : copy.statusDoubtful
                    : format(copy.cardsOfThreshold, {
                        count: player.yellowCards,
                        threshold: player.activeThreshold,
                      });

            return (
              <button
                key={player.id}
                type="button"
                onClick={() => onSelectPlayer(player)}
                className={cn(
                  "flex w-42 shrink-0 cursor-pointer items-center gap-2 rounded-xl border px-2 py-1.5 text-start transition-all hover:-translate-y-0.5 hover:shadow-xs",
                  severity === "out"
                    ? "inj-pill-injured"
                    : severity === "doubt"
                      ? "inj-pill-doubtful"
                      : "inj-pill-one-away"
                )}
              >
                <div className="relative size-9 shrink-0 overflow-hidden rounded-lg border border-white bg-white shadow-2xs">
                  <PlayerImage
                    code={player.code}
                    alt={player.webName}
                    size={110}
                    className="size-full object-cover object-top"
                  />
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1">
                    <span
                      dir="ltr"
                      className="truncate text-xs font-extrabold text-navy"
                    >
                      {player.webName}
                    </span>
                    <span
                      dir={severity === "tightrope" ? "ltr" : undefined}
                      className={cn(
                        "inline-flex shrink-0 items-center gap-0.5 rounded-md px-1.5 py-0.5 text-chip-gw font-extrabold whitespace-nowrap tabular-nums",
                        severity === "out"
                          ? "bg-danger text-white"
                          : severity === "doubt"
                            ? "bg-gold text-navy-deep"
                            : "bg-navy text-gold"
                      )}
                    >
                      {severity === "tightrope" ? (
                        <YellowCardIcon className="size-2.5" />
                      ) : null}
                      <span>{badgeText}</span>
                    </span>
                  </div>

                  <div className="mt-0.5 flex items-center justify-between gap-1 text-chip-gw font-semibold text-slate-600 tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <TeamBadge
                        code={player.teamCode}
                        shortName={player.teamShort}
                        className="size-3"
                      />
                      <span dir="ltr">{player.teamShort}</span>
                    </span>
                    <span dir="ltr" className="font-bold text-navy">
                      {formatTenthsPrice(player.nowCost)}
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}

/**
 * Clean 1-field pop-up modal for scanning any manager's 15-man FPL squad.
 */
export function InjuriesMyTeamDialog({
  open,
  onClose,
  locale,
  initialId,
  loading,
  error,
  onSubmitId,
}: {
  open: boolean;
  onClose: () => void;
  locale: Locale;
  initialId: number | null;
  loading: boolean;
  error: string | null;
  onSubmitId: (managerId: number) => Promise<boolean>;
}) {
  const copy = getDictionary(locale).injuries;
  const common = getDictionary(locale).common;
  const [rawInput, setRawInput] = useState(
    initialId ? String(initialId) : ""
  );
  const [localError, setLocalError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const parsed = parseFplManagerInput(rawInput);
    if (!parsed.ok) {
      setLocalError(copy.myTeamInvalidId);
      return;
    }
    setLocalError(null);
    const ok = await onSubmitId(parsed.id);
    if (ok) onClose();
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="grid-cols-1 gap-0 overflow-hidden p-0 sm:max-w-md"
      >
        <div className="bg-pitch-card flex items-center justify-between gap-3 px-4 py-3.5 text-white">
          <div className="flex items-center gap-2.5">
            <div className="flex size-8 items-center justify-center rounded-xl bg-white/12 text-pitch">
              <ShieldCheck aria-hidden="true" className="size-4.5" />
            </div>
            <DialogTitle className="font-sans text-sm font-extrabold text-white">
              {copy.myTeamDialogTitle}
            </DialogTitle>
          </div>
          <DialogClose asChild>
            <button
              type="button"
              aria-label={common.close}
              className="inline-flex size-7.5 cursor-pointer items-center justify-center rounded-full bg-white/12 text-white hover:bg-white/22"
            >
              <X aria-hidden="true" className="size-4" />
            </button>
          </DialogClose>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5 bg-white p-4">
          <DialogDescription className="text-xs leading-relaxed text-slate-600">
            {copy.myTeamDialogDesc}
          </DialogDescription>

          <Input
            type="text"
            inputMode="numeric"
            value={rawInput}
            onChange={(e) => {
              setRawInput(e.target.value);
              if (localError) setLocalError(null);
            }}
            placeholder={copy.myTeamPlaceholder}
            disabled={loading}
            className="h-11 rounded-xl text-sm"
            autoFocus
          />

          {localError || error ? (
            <p className="text-xs font-bold text-danger">
              {localError ?? error}
            </p>
          ) : null}

          <div className="flex items-center justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              className="h-10 rounded-xl px-4 text-xs font-bold"
            >
              {common.cancel}
            </Button>
            <Button
              type="submit"
              disabled={loading}
              className="btn-tactile-navy h-10 rounded-xl px-5 text-xs font-bold"
            >
              {loading ? (
                <>
                  <Spinner className="me-1.5 size-3.5" />
                  {copy.myTeamLoading}
                </>
              ) : (
                copy.myTeamSubmit
              )}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
