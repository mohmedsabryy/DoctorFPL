"use client";

import { useState, type FormEvent } from "react";
import {
  AlertTriangle,
  ArrowRightLeft,
  Calculator,
  CheckCircle2,
  Lock,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { PlayerImage } from "@/components/player-image";
import { PositionBadge } from "@/components/players/position-badge";
import { TeamBadge } from "@/components/team-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import {
  formatSignedTenthsPrice,
  formatTenthsPrice,
} from "@/lib/price-changes-engine";
import type {
  ManagerSquadPriceShield,
  PriceChangePlayerItem,
  SquadValueShieldStatus,
} from "@/lib/price-changes-types";
import { parseFplManagerInput } from "@/lib/profile";
import { cn } from "@/lib/utils";

function shieldStatusPill(
  status: SquadValueShieldStatus,
  copy: ReturnType<typeof getDictionary>["priceChanges"]
): { label: string; className: string } {
  switch (status) {
    case "danger_drop":
      return { label: copy.shieldStatusDanger, className: "pc-pill-fall" };
    case "cushion_safe":
      return { label: copy.shieldStatusCushion, className: "pc-pill-rise" };
    case "profit_unlock":
      return { label: copy.shieldStatusProfit, className: "pc-pill-gold" };
    case "rising_building":
      return { label: copy.shieldStatusBuilding, className: "pc-pill-rise" };
    case "locked":
      return { label: copy.shieldStatusLocked, className: "pc-pill-lock" };
    default:
      return {
        label: copy.shieldStatusStable,
        className: "border border-slate-200 bg-slate-100 text-slate-600",
      };
  }
}

/**
 * Compact Smart Banner right below the hero showing actionable 50%-profit
 * selling-price alerts for the manager's squad (or a clean 1-tap FPL ID box).
 */
export function SquadValueShieldStrip({
  locale,
  shield,
  loading,
  error,
  onLookupManagerId,
  onClearManager,
  onOpenMySquadTab,
}: {
  locale: Locale;
  shield: ManagerSquadPriceShield | null;
  loading: boolean;
  error: string | null;
  onLookupManagerId: (managerId: number) => void;
  onClearManager: () => void;
  onOpenMySquadTab: () => void;
}) {
  const copy = getDictionary(locale).priceChanges;
  const [editing, setEditing] = useState(false);
  const [rawInput, setRawInput] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const parsed = parseFplManagerInput(rawInput);
    if (!parsed.ok) {
      setLocalError(copy.shieldInvalidIdError);
      return;
    }
    setLocalError(null);
    setEditing(false);
    onLookupManagerId(parsed.id);
  }

  const displayError = localError ?? error;

  if (!shield || editing) {
    return (
      <div className="rounded-2xl border border-slate-200/85 bg-white p-3.5 shadow-xs sm:p-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="flex items-start gap-2.5">
            <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl bg-navy text-pitch">
              <ShieldCheck aria-hidden="true" className="size-4.5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-sans text-sm font-extrabold text-navy">
                {copy.shieldTitle}
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {copy.shieldGuestHint}
              </p>
            </div>
          </div>

          <form
            onSubmit={handleSubmit}
            className="flex w-full items-center gap-2 md:w-auto md:min-w-80"
          >
            <Input
              type="text"
              inputMode="numeric"
              value={rawInput}
              onChange={(e) => {
                setRawInput(e.target.value);
                if (localError) setLocalError(null);
              }}
              placeholder={copy.shieldEnterIdPlaceholder}
              className="h-10 flex-1 rounded-xl text-sm"
              disabled={loading}
            />
            <Button
              type="submit"
              disabled={loading}
              className="btn-tactile-navy h-10 shrink-0 rounded-xl px-4 text-xs font-bold"
            >
              {loading ? (
                <>
                  <Spinner className="me-1.5 size-3.5" />
                  {copy.shieldCheckingCta}
                </>
              ) : (
                copy.shieldCheckSquadCta
              )}
            </Button>
            {editing && shield ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditing(false)}
                className="h-10 shrink-0 rounded-xl px-3 text-xs font-semibold"
              >
                {getDictionary(locale).common.cancel}
              </Button>
            ) : null}
          </form>
        </div>

        {displayError ? (
          <p className="mt-2 text-xs font-semibold text-danger">
            {displayError}
          </p>
        ) : null}
      </div>
    );
  }

  const hasAlerts =
    shield.atRiskCount > 0 ||
    shield.cushionProtectedCount > 0 ||
    shield.profitUnlockCount > 0;

  return (
    <div
      className={cn(
        "rounded-2xl border bg-white p-3.5 shadow-xs sm:p-4",
        shield.atRiskCount > 0
          ? "border-danger/35"
          : "border-slate-200/85"
      )}
    >
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-center gap-2.5">
          <div
            className={cn(
              "flex size-9 shrink-0 items-center justify-center rounded-xl",
              shield.atRiskCount > 0
                ? "bg-danger/10 text-danger"
                : "bg-pitch-soft text-pitch-strong"
            )}
          >
            {shield.atRiskCount > 0 ? (
              <AlertTriangle aria-hidden="true" className="size-4.5" />
            ) : (
              <ShieldCheck aria-hidden="true" className="size-4.5" />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <h2 className="font-sans text-sm font-extrabold text-navy">
                {copy.shieldTitle}
              </h2>
              <span className="truncate text-xs font-semibold text-slate-500">
                {format(copy.shieldLinkedSubtitle, {
                  team: shield.teamName || `#${shield.managerId}`,
                  bank: formatTenthsPrice(shield.bankTenths),
                  ft: shield.freeTransfers,
                })}
              </span>
            </div>

            {/* Actionable 50% Profit Pills */}
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {shield.atRiskCount > 0 ? (
                <span className="pc-pill-fall inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-chip-gw font-extrabold">
                  <AlertTriangle aria-hidden="true" className="size-3" />
                  {format(copy.shieldSummaryDanger, {
                    count: shield.atRiskCount,
                  })}
                </span>
              ) : null}

              {shield.cushionProtectedCount > 0 ? (
                <span className="pc-pill-rise inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-chip-gw font-extrabold">
                  <CheckCircle2 aria-hidden="true" className="size-3" />
                  {format(copy.shieldSummarySafe, {
                    count: shield.cushionProtectedCount,
                  })}
                </span>
              ) : null}

              {shield.profitUnlockCount > 0 ? (
                <span className="pc-pill-gold inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-chip-gw font-extrabold">
                  <Sparkles aria-hidden="true" className="size-3" />
                  {format(copy.shieldSummaryProfit, {
                    count: shield.profitUnlockCount,
                  })}
                </span>
              ) : null}

              {!hasAlerts ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-chip-gw font-bold text-slate-600">
                  <CheckCircle2
                    aria-hidden="true"
                    className="size-3 text-pitch-strong"
                  />
                  {copy.shieldSummaryAllCalm}
                </span>
              ) : null}
            </div>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            onClick={onOpenMySquadTab}
            className="btn-tactile-navy h-9 rounded-xl px-3.5 text-xs font-bold"
          >
            {copy.shieldViewFullSquad}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              setRawInput(String(shield.managerId));
              setEditing(true);
            }}
            className="h-9 rounded-xl px-3 text-xs font-semibold"
          >
            {copy.shieldChangeTeamCta}
          </Button>
          <button
            type="button"
            onClick={onClearManager}
            className="cursor-pointer rounded-lg px-2 py-1 text-xs font-semibold text-slate-500 transition-colors hover:bg-slate-100 hover:text-navy"
          >
            {copy.shieldClearTeamCta}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Full 15-Player "My Squad" Tab Panel with exact Purchase, Current, 50% Selling
 * Price, Cushion Protection status, and 1-tap Replacement / Budget Check tools.
 */
export function SquadValueShieldTab({
  locale,
  shield,
  playerById,
  onSelectPlayer,
  onFindReplacement,
  onOpenBudgetCheck,
}: {
  locale: Locale;
  shield: ManagerSquadPriceShield | null;
  playerById: ReadonlyMap<number, PriceChangePlayerItem>;
  onSelectPlayer: (player: PriceChangePlayerItem) => void;
  onFindReplacement: (
    player: PriceChangePlayerItem,
    sellingPriceTenths: number
  ) => void;
  onOpenBudgetCheck: (sellPlayerId: number) => void;
}) {
  const copy = getDictionary(locale).priceChanges;

  if (!shield) {
    return (
      <div className="rounded-2xl border border-slate-200/80 bg-white p-8 text-center shadow-xs">
        <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-navy text-pitch">
          <ShieldCheck aria-hidden="true" className="size-6" />
        </div>
        <h3 className="mt-3 font-sans text-base font-extrabold text-navy">
          {copy.emptySquadPromptTitle}
        </h3>
        <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-muted-foreground sm:text-sm">
          {copy.emptySquadPromptBody}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* 4-Card Squad Value Summary */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-xs">
          <p className="text-chip-gw font-bold text-slate-500">
            {copy.shieldSquadValueLabel}
          </p>
          <p
            dir="ltr"
            className="mt-1 font-heading text-2xl font-extrabold text-navy tabular-nums"
          >
            {formatTenthsPrice(shield.squadValueTenths)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-xs">
          <p className="text-chip-gw font-bold text-slate-500">
            {copy.shieldSellingValueLabel}
          </p>
          <p
            dir="ltr"
            className="mt-1 font-heading text-2xl font-extrabold text-pitch-strong tabular-nums"
          >
            {formatTenthsPrice(shield.totalSellingValueTenths)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-xs">
          <p className="text-chip-gw font-bold text-slate-500">
            {copy.shieldProfitLabel}
          </p>
          <p
            dir="ltr"
            className="mt-1 font-heading text-2xl font-extrabold text-gold-strong tabular-nums"
          >
            {formatSignedTenthsPrice(shield.totalSellableProfitTenths)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-xs">
          <p className="text-chip-gw font-bold text-slate-500">
            {copy.shieldBankLabel}
          </p>
          <p
            dir="ltr"
            className="mt-1 font-heading text-2xl font-extrabold text-sky-strong tabular-nums"
          >
            {formatTenthsPrice(shield.bankTenths)}
          </p>
        </div>
      </div>

      {/* Crisp 50%-rule tip */}
      <p className="rounded-xl border border-sky/20 bg-sky-soft/60 px-3.5 py-2.5 text-xs font-medium text-navy">
        {copy.shieldCushionExplain}
      </p>

      {/* 15 Squad Players List */}
      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 lg:grid-cols-1">
        {shield.players.map((sp) => {
          const p = playerById.get(sp.playerId);
          if (!p) return null;
          const badge = shieldStatusPill(sp.shieldStatus, copy);
          const absPct = Math.min(100, Math.abs(p.priceChangePercent));
          const isRising = p.priceChangePercent >= 0;

          return (
            <div
              key={sp.playerId}
              className={cn(
                "pc-card-shell flex flex-col gap-3 rounded-2xl border bg-white p-3.5 shadow-xs lg:flex-row lg:items-center lg:justify-between lg:gap-4",
                sp.shieldStatus === "danger_drop"
                  ? "border-danger/35"
                  : sp.shieldStatus === "profit_unlock"
                    ? "border-gold/55"
                    : "border-slate-200/80"
              )}
            >
              {/* Identity */}
              <button
                type="button"
                onClick={() => onSelectPlayer(p)}
                className="flex min-w-0 cursor-pointer items-center gap-3 text-start lg:w-64 lg:shrink-0"
              >
                <div className="relative size-11 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
                  <PlayerImage
                    code={p.code}
                    alt={p.webName}
                    size={110}
                    className="size-full object-cover object-top"
                  />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span dir="ltr" className="truncate text-sm font-extrabold text-navy">
                      {p.webName}
                    </span>
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-chip-gw font-bold text-slate-600">
                      {sp.isStarter ? copy.shieldStarterTag : copy.shieldBenchTag}
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5">
                    <TeamBadge code={p.teamCode} shortName={p.teamShort} className="size-3.5" />
                    <span dir="ltr" className="text-xs font-semibold text-slate-500">
                      {p.teamShort}
                    </span>
                    <PositionBadge
                      positionId={p.positionId}
                      label={p.positionShort}
                    />
                  </div>
                </div>
              </button>

              {/* Purchase -> Now -> Selling Price Trio */}
              <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-50 px-3 py-2 text-center lg:w-60 lg:shrink-0">
                <div>
                  <span className="block text-chip-gw font-semibold text-slate-500">
                    {copy.shieldColPurchase}
                  </span>
                  <span dir="ltr" className="text-xs font-extrabold text-slate-700 tabular-nums">
                    {formatTenthsPrice(sp.purchasePrice)}
                  </span>
                </div>
                <div className="border-x border-slate-200/80 px-1">
                  <span className="block text-chip-gw font-semibold text-slate-500">
                    {copy.shieldColNow}
                  </span>
                  <span dir="ltr" className="text-xs font-extrabold text-navy tabular-nums">
                    {formatTenthsPrice(sp.nowCost)}
                  </span>
                </div>
                <div>
                  <span className="block text-chip-gw font-semibold text-slate-500">
                    {copy.shieldColSell}
                  </span>
                  <span dir="ltr" className="text-xs font-extrabold text-pitch-strong tabular-nums">
                    {formatTenthsPrice(sp.sellingPrice)}
                  </span>
                </div>
              </div>

              {/* Live Progress Bar */}
              <div className="min-w-0 flex-1">
                <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                  <span
                    className={cn(
                      "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-chip-gw font-extrabold",
                      badge.className
                    )}
                  >
                    {sp.shieldStatus === "locked" ? (
                      <Lock aria-hidden="true" className="size-3" />
                    ) : sp.shieldStatus === "profit_unlock" ? (
                      <TrendingUp aria-hidden="true" className="size-3" />
                    ) : null}
                    {badge.label}
                  </span>
                  <span
                    dir="ltr"
                    className={cn(
                      "font-extrabold tabular-nums",
                      p.lockedUntilIso
                        ? "text-sky-strong"
                        : isRising
                          ? "text-pitch-strong"
                          : "text-danger"
                    )}
                  >
                    {p.priceChangePercent > 0 ? "+" : ""}
                    {p.priceChangePercent.toFixed(1)}%
                  </span>
                </div>
                <div className="pc-progress-track">
                  <div
                    className={cn(
                      p.lockedUntilIso
                        ? "pc-progress-fill-lock"
                        : isRising
                          ? "pc-progress-fill-rise"
                          : "pc-progress-fill-fall",
                      absPct >= 85 && !p.lockedUntilIso && "pc-progress-shimmer"
                    )}
                    style={{ width: `${Math.max(4, absPct)}%` }}
                  />
                </div>
              </div>

              {/* Quick Actions */}
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onFindReplacement(p, sp.sellingPrice)}
                  className="inline-flex h-9 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-navy transition-colors hover:border-navy/30 hover:bg-slate-50 lg:flex-none"
                >
                  <ArrowRightLeft aria-hidden="true" className="size-3.5" />
                  <span>{copy.actionReplacement}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenBudgetCheck(p.id)}
                  className="inline-flex h-9 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-navy/15 bg-navy/5 px-3 text-xs font-bold text-navy transition-colors hover:bg-navy hover:text-white lg:flex-none"
                >
                  <Calculator aria-hidden="true" className="size-3.5" />
                  <span>{copy.actionBudgetCheck}</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
