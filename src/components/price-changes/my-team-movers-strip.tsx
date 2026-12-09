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
import { getDictionary } from "@/i18n/dictionaries";
import { formatTenthsPrice } from "@/lib/price-changes-engine";
import type {
  ManagerSquadPriceShield,
  PriceChangePlayerItem,
} from "@/lib/price-changes-types";
import { parseFplManagerInput } from "@/lib/profile";
import { cn } from "@/lib/utils";

/**
 * Sleek horizontal row of small elegant cards directly above the table.
 * ONLY rendered when the manager has entered or linked their FPL Team ID,
 * highlighting strictly their own squad players close to rising or dropping.
 */
export function MyTeamMoversStrip({
  locale,
  shield,
  playerById,
  onSelectPlayer,
  onOpenChangeTeam,
  onClearTeam,
}: {
  locale: Locale;
  shield: ManagerSquadPriceShield;
  playerById: ReadonlyMap<number, PriceChangePlayerItem>;
  onSelectPlayer: (player: PriceChangePlayerItem) => void;
  onOpenChangeTeam: () => void;
  onClearTeam: () => void;
}) {
  const copy = getDictionary(locale).priceChanges;

  const movingSquadPlayers = useMemo(() => {
    const items: Array<{
      player: PriceChangePlayerItem;
      shieldStatus: ManagerSquadPriceShield["players"][number]["shieldStatus"];
      sellingPrice: number;
    }> = [];

    for (const sp of shield.players) {
      const p = playerById.get(sp.playerId);
      if (!p || p.lockedUntilIso) continue;
      const isMoving =
        Math.abs(p.priceChangePercent) >= 55 || Math.abs(p.peakLikelihood) >= 4;
      if (!isMoving) continue;
      items.push({
        player: p,
        shieldStatus: sp.shieldStatus,
        sellingPrice: sp.sellingPrice,
      });
    }

    items.sort(
      (a, b) =>
        Math.abs(b.player.priceChangePercent) -
        Math.abs(a.player.priceChangePercent)
    );
    return items;
  }, [shield, playerById]);

  return (
    <section className="rounded-2xl border border-slate-200/85 bg-white p-3 shadow-xs sm:p-3.5">
      {/* Compact Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span
            aria-hidden="true"
            className="h-4 w-1 shrink-0 rounded-full bg-pitch-strong"
          />
          <h2 className="truncate font-sans text-xs font-extrabold text-navy sm:text-sm">
            {copy.myTeamMoversTitle}
          </h2>
          <span className="truncate rounded-md bg-slate-100 px-2 py-0.5 text-chip-gw font-bold text-slate-600">
            {shield.teamName || `#${shield.managerId}`}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2 text-chip-gw font-bold">
          <button
            type="button"
            onClick={onOpenChangeTeam}
            className="cursor-pointer text-sky-strong transition-colors hover:text-navy"
          >
            {copy.myTeamChangeBtn}
          </button>
          <span aria-hidden="true" className="text-slate-300">
            ·
          </span>
          <button
            type="button"
            onClick={onClearTeam}
            className="cursor-pointer text-slate-500 transition-colors hover:text-danger"
          >
            {copy.myTeamClearBtn}
          </button>
        </div>
      </div>

      {/* Small Elegant Cards Row for Rising / Dropping Owned Players */}
      {movingSquadPlayers.length === 0 ? (
        <div className="mt-2.5 flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-600">
          <CheckCircle2
            aria-hidden="true"
            className="size-4 shrink-0 text-pitch-strong"
          />
          <span>{copy.myTeamMoversCalm}</span>
        </div>
      ) : (
        <div className="mt-2.5 flex flex-nowrap gap-2 overflow-x-auto pb-1 sm:grid sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
          {movingSquadPlayers.map(({ player, shieldStatus }) => {
            const isRising = player.priceChangePercent >= 0;
            const impactText =
              shieldStatus === "danger_drop"
                ? copy.myTeamImpactLose
                : shieldStatus === "cushion_safe"
                  ? copy.myTeamImpactSafe
                  : shieldStatus === "profit_unlock"
                    ? copy.myTeamImpactGain
                    : shieldStatus === "rising_building"
                      ? copy.myTeamImpactBuilding
                      : null;

            return (
              <button
                key={player.id}
                type="button"
                onClick={() => onSelectPlayer(player)}
                className={cn(
                  "flex min-w-44 shrink-0 cursor-pointer items-center gap-2.5 rounded-xl border p-2 text-start transition-all hover:-translate-y-0.5 hover:shadow-xs sm:min-w-0",
                  isRising
                    ? "border-pc-rise-border bg-pc-rise-bg/45 hover:bg-pc-rise-bg/80"
                    : "border-pc-fall-border bg-pc-fall-bg/45 hover:bg-pc-fall-bg/80"
                )}
              >
                <div className="relative size-10 shrink-0 overflow-hidden rounded-lg border border-white bg-white shadow-xs">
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
                      dir="ltr"
                      className={cn(
                        "shrink-0 rounded-md px-1.5 py-0.5 text-chip-gw font-extrabold tabular-nums",
                        isRising
                          ? "pc-status-rise-solid"
                          : "pc-status-drop-solid"
                      )}
                    >
                      {isRising ? "+" : ""}
                      {player.priceChangePercent.toFixed(0)}%
                    </span>
                  </div>

                  <div className="mt-0.5 flex items-center gap-1 text-chip-gw font-semibold text-slate-600">
                    <TeamBadge
                      code={player.teamCode}
                      shortName={player.teamShort}
                      className="size-3"
                    />
                    <span dir="ltr">{formatTenthsPrice(player.nowCost)}</span>
                  </div>

                  {impactText ? (
                    <span
                      className={cn(
                        "mt-0.5 block truncate text-chip-gw font-bold",
                        shieldStatus === "danger_drop"
                          ? "text-danger"
                          : shieldStatus === "profit_unlock"
                            ? "text-gold-strong"
                            : "text-pitch-strong"
                      )}
                    >
                      {impactText}
                    </span>
                  ) : null}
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
 * Clean 1-Field Pop-up Dialog triggered ONLY when the user clicks "My Team"
 * without a linked/entered FPL ID yet (or clicks "Change Team").
 */
export function MyTeamIdDialog({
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
  const copy = getDictionary(locale).priceChanges;
  const [rawInput, setRawInput] = useState(
    initialId ? String(initialId) : ""
  );
  const [localError, setLocalError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const parsed = parseFplManagerInput(rawInput);
    if (!parsed.ok) {
      setLocalError(copy.myTeamInvalidIdError);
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
              aria-label={getDictionary(locale).common.close}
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
            placeholder={copy.myTeamIdPlaceholder}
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
              {getDictionary(locale).common.cancel}
            </Button>
            <Button
              type="submit"
              disabled={loading}
              className="btn-tactile-navy h-10 rounded-xl px-5 text-xs font-bold"
            >
              {loading ? (
                <>
                  <Spinner className="me-1.5 size-3.5" />
                  {copy.myTeamLoadingCta}
                </>
              ) : (
                copy.myTeamSubmitCta
              )}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
