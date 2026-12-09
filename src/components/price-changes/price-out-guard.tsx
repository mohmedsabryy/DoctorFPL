"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  Clock,
  Search,
  Sparkles,
  Wallet,
} from "lucide-react";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import { Input } from "@/components/ui/input";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { normalizeSearchToken } from "@/lib/player-names";
import {
  formatTenthsPrice,
  simulatePriceOutGuard,
} from "@/lib/price-changes-engine";
import type {
  ManagerSquadPriceShield,
  PriceChangePlayerItem,
  PriceOutDecisionKind,
} from "@/lib/price-changes-types";
import { cn } from "@/lib/utils";
import { BudgetMarginChart } from "./price-charts";

function PlayerQuickPicker({
  label,
  selected,
  players,
  ownedMap,
  locale,
  tone,
  onSelect,
}: {
  label: string;
  selected: PriceChangePlayerItem | null;
  players: ReadonlyArray<PriceChangePlayerItem>;
  ownedMap: ReadonlyMap<number, { purchasePrice: number; sellingPrice: number }>;
  locale: Locale;
  tone: "sell" | "buy";
  onSelect: (player: PriceChangePlayerItem) => void;
}) {
  const copy = getDictionary(locale).priceChanges;
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);

  const suggestions = useMemo(() => {
    const q = normalizeSearchToken(query);
    if (!q) {
      if (tone === "sell" && ownedMap.size > 0) {
        return players
          .filter((p) => ownedMap.has(p.id))
          .sort((a, b) => a.priceChangePercent - b.priceChangePercent)
          .slice(0, 15);
      }
      return [...players]
        .sort((a, b) =>
          tone === "buy"
            ? b.priceChangePercent - a.priceChangePercent
            : a.priceChangePercent - b.priceChangePercent
        )
        .slice(0, 12);
    }

    return players
      .filter((p) => {
        const hay = normalizeSearchToken(
          `${p.webName} ${p.fullName} ${p.webNameAr ?? ""} ${p.teamShort} ${p.teamName} ${p.teamNameAr ?? ""}`
        );
        return hay.includes(q);
      })
      .slice(0, 14);
  }, [players, query, tone, ownedMap]);

  const ownedInfo = selected ? ownedMap.get(selected.id) : undefined;

  return (
    <div className="relative rounded-2xl border border-slate-200/85 bg-white p-3.5 shadow-xs">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span
          className={cn(
            "text-xs font-extrabold",
            tone === "sell" ? "text-danger" : "text-pitch-strong"
          )}
        >
          {label}
        </span>
        {ownedInfo ? (
          <span className="pc-pill-rise rounded-full px-2 py-0.5 text-chip-gw font-bold">
            {format(copy.guardOwnedTag, {
              price: formatTenthsPrice(ownedInfo.sellingPrice),
            })}
          </span>
        ) : null}
      </div>

      {selected ? (
        <div className="mb-2.5 flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-2.5 py-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="relative size-10 shrink-0 overflow-hidden rounded-lg border border-white bg-white shadow-xs">
              <PlayerImage
                code={selected.code}
                alt={selected.webName}
                size={110}
                className="size-full object-cover object-top"
              />
            </div>
            <div className="min-w-0">
              <p dir="ltr" className="truncate text-sm font-extrabold text-navy">
                {selected.webName}
              </p>
              <div className="flex items-center gap-1.5 text-chip-gw font-semibold text-slate-500">
                <TeamBadge
                  code={selected.teamCode}
                  shortName={selected.teamShort}
                  className="size-3.5"
                />
                <span dir="ltr">{selected.teamShort}</span>
                <span>·</span>
                <span dir="ltr" className="font-bold text-navy">
                  {formatTenthsPrice(selected.nowCost)}
                </span>
              </div>
            </div>
          </div>

          <span
            dir="ltr"
            className={cn(
              "shrink-0 rounded-full px-2 py-0.5 text-chip-gw font-extrabold tabular-nums",
              selected.priceChangePercent >= 0 ? "pc-pill-rise" : "pc-pill-fall"
            )}
          >
            {selected.priceChangePercent > 0 ? "+" : ""}
            {selected.priceChangePercent.toFixed(1)}%
          </span>
        </div>
      ) : null}

      <div className="relative">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 start-3 size-3.5 -translate-y-1/2 text-slate-400"
        />
        <Input
          type="text"
          value={query}
          onFocus={() => setOpen(true)}
          onBlur={() => window.setTimeout(() => setOpen(false), 160)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          placeholder={copy.guardPickPlaceholder}
          className="h-9 rounded-xl ps-8 text-xs"
        />
      </div>

      {open ? (
        <div className="absolute inset-x-3 top-full z-30 mt-1 max-h-56 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl">
          {suggestions.map((p) => {
            const isOwned = ownedMap.has(p.id);
            return (
              <button
                key={p.id}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  onSelect(p);
                  setQuery("");
                  setOpen(false);
                }}
                className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-start transition-colors hover:bg-slate-100"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <TeamBadge code={p.teamCode} shortName={p.teamShort} className="size-4" />
                  <span dir="ltr" className="truncate text-xs font-bold text-navy">
                    {p.webName}
                  </span>
                  {isOwned ? (
                    <span className="rounded bg-pitch-soft px-1.5 py-0.5 text-chip-gw font-bold text-pitch-strong">
                      {copy.filterMySquad}
                    </span>
                  ) : null}
                </div>
                <div className="flex shrink-0 items-center gap-2 text-xs tabular-nums">
                  <span dir="ltr" className="font-bold text-slate-600">
                    {formatTenthsPrice(p.nowCost)}
                  </span>
                  <span
                    dir="ltr"
                    className={cn(
                      "font-extrabold",
                      p.priceChangePercent >= 0 ? "text-pitch-strong" : "text-danger"
                    )}
                  >
                    {p.priceChangePercent > 0 ? "+" : ""}
                    {p.priceChangePercent.toFixed(0)}%
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Exclusive Interactive 3-Night "Price-Out Guard" Simulator:
 * Answers "Will I get priced out before press conferences if I wait?"
 */
export function PriceOutGuardPanel({
  locale,
  players,
  deadlinesIso,
  shield,
  sellPlayerId,
  buyPlayerId,
  onChangeSellPlayerId,
  onChangeBuyPlayerId,
}: {
  locale: Locale;
  players: ReadonlyArray<PriceChangePlayerItem>;
  deadlinesIso: ReadonlyArray<string>;
  shield: ManagerSquadPriceShield | null;
  sellPlayerId: number | null;
  buyPlayerId: number | null;
  onChangeSellPlayerId: (id: number) => void;
  onChangeBuyPlayerId: (id: number) => void;
}) {
  const copy = getDictionary(locale).priceChanges;

  const [bankInput, setBankInput] = useState<string>(() =>
    ((shield?.bankTenths ?? 5) / 10).toFixed(1)
  );
  const [bankEditedManually, setBankEditedManually] = useState(false);

  const effectiveBankTenths = useMemo(() => {
    if (!bankEditedManually && shield) {
      return shield.bankTenths;
    }
    const parsed = Number(bankInput);
    if (!Number.isFinite(parsed)) return 0;
    return Math.max(0, Math.min(300, Math.round(parsed * 10)));
  }, [bankInput, bankEditedManually, shield]);

  const playerById = useMemo(
    () => new Map(players.map((p) => [p.id, p])),
    [players]
  );

  const ownedMap = useMemo(() => {
    const map = new Map<number, { purchasePrice: number; sellingPrice: number }>();
    if (!shield) return map;
    for (const sp of shield.players) {
      map.set(sp.playerId, {
        purchasePrice: sp.purchasePrice,
        sellingPrice: sp.sellingPrice,
      });
    }
    return map;
  }, [shield]);

  // Smart default pair: top faller (or at-risk owned player) -> top riser
  const defaultSell = useMemo(() => {
    if (shield && shield.players.length > 0) {
      const firstSquad = playerById.get(shield.players[0]!.playerId);
      if (firstSquad) return firstSquad;
    }
    return (
      players.find((p) => !p.lockedUntilIso && p.priceChangePercent <= -50) ??
      players[0] ??
      null
    );
  }, [shield, players, playerById]);

  const defaultBuy = useMemo(() => {
    return (
      players.find(
        (p) =>
          !p.lockedUntilIso &&
          p.priceChangePercent >= 50 &&
          p.id !== defaultSell?.id
      ) ??
      players.find((p) => p.id !== defaultSell?.id) ??
      null
    );
  }, [players, defaultSell]);

  const sellPlayer =
    (sellPlayerId !== null ? playerById.get(sellPlayerId) : null) ?? defaultSell;
  const buyPlayer =
    (buyPlayerId !== null ? playerById.get(buyPlayerId) : null) ?? defaultBuy;

  const simulation = useMemo(() => {
    if (!sellPlayer || !buyPlayer) return null;
    const owned = ownedMap.get(sellPlayer.id);
    return simulatePriceOutGuard({
      sellPlayer,
      buyPlayer,
      bankTenths: effectiveBankTenths,
      ownedPurchasePrice: owned?.purchasePrice ?? null,
      deadlinesIso,
    });
  }, [sellPlayer, buyPlayer, ownedMap, effectiveBankTenths, deadlinesIso]);

  function decisionVisual(decision: PriceOutDecisionKind): {
    text: string;
    wrapper: string;
    icon: React.ReactNode;
  } {
    switch (decision) {
      case "act_tonight":
        return {
          text: copy.guardDecisionActTonight,
          wrapper: "border-danger/40 bg-pc-fall-bg text-pc-fall-ink",
          icon: <AlertTriangle aria-hidden="true" className="size-5 shrink-0 text-danger" />,
        };
      case "act_tomorrow":
        return {
          text: copy.guardDecisionActTomorrow,
          wrapper: "border-gold/55 bg-gold-soft text-gold-strong",
          icon: <Clock aria-hidden="true" className="size-5 shrink-0 text-gold-strong" />,
        };
      case "act_day2":
        return {
          text: copy.guardDecisionActDay2,
          wrapper: "border-gold/55 bg-gold-soft text-gold-strong",
          icon: <Clock aria-hidden="true" className="size-5 shrink-0 text-gold-strong" />,
        };
      case "wait_gets_cheaper":
        return {
          text: copy.guardDecisionWaitCheaper,
          wrapper: "border-pc-rise-border bg-pc-rise-bg text-pc-rise-ink",
          icon: <Sparkles aria-hidden="true" className="size-5 shrink-0 text-pitch-strong" />,
        };
      case "already_unaffordable":
        return {
          text: format(copy.guardDecisionAlreadyShort, {
            amount: formatTenthsPrice(Math.abs(simulation?.nowMarginTenths ?? 0)),
          }),
          wrapper: "border-danger/40 bg-pc-fall-bg text-pc-fall-ink",
          icon: <AlertTriangle aria-hidden="true" className="size-5 shrink-0 text-danger" />,
        };
      default:
        return {
          text: copy.guardDecisionSafeToWait,
          wrapper: "border-pc-rise-border bg-pc-rise-bg text-pc-rise-ink",
          icon: <CheckCircle2 aria-hidden="true" className="size-5 shrink-0 text-pitch-strong" />,
        };
    }
  }

  const displayedBankStr = bankEditedManually
    ? bankInput
    : (effectiveBankTenths / 10).toFixed(1);

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-200/85 bg-white p-4 shadow-xs sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className="h-4.5 w-1 rounded-full bg-pitch-strong"
              />
              <h2 className="font-sans text-base font-extrabold text-navy">
                {copy.guardTitle}
              </h2>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground sm:text-sm">
              {copy.guardSubtitle}
            </p>
          </div>

          {/* Bank Input */}
          <div className="flex shrink-0 items-center gap-2">
            <label
              htmlFor="pc-guard-bank"
              className="inline-flex items-center gap-1.5 text-xs font-bold text-navy"
            >
              <Wallet aria-hidden="true" className="size-3.5 text-sky-strong" />
              {copy.guardBankLabel}
            </label>
            <div className="flex items-center rounded-xl border border-slate-200 bg-slate-50 p-0.5">
              <button
                type="button"
                onClick={() => {
                  setBankEditedManually(true);
                  setBankInput(
                    (Math.max(0, effectiveBankTenths - 1) / 10).toFixed(1)
                  );
                }}
                className="flex size-8 cursor-pointer items-center justify-center rounded-lg text-sm font-extrabold text-navy hover:bg-white"
              >
                -
              </button>
              <input
                id="pc-guard-bank"
                type="number"
                step="0.1"
                min="0"
                max="30"
                dir="ltr"
                value={displayedBankStr}
                onChange={(e) => {
                  setBankEditedManually(true);
                  setBankInput(e.target.value);
                }}
                className="w-14 bg-transparent text-center text-sm font-extrabold text-navy tabular-nums focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  setBankEditedManually(true);
                  setBankInput(
                    (Math.min(300, effectiveBankTenths + 1) / 10).toFixed(1)
                  );
                }}
                className="flex size-8 cursor-pointer items-center justify-center rounded-lg text-sm font-extrabold text-navy hover:bg-white"
              >
                +
              </button>
            </div>
          </div>
        </div>

        {/* Sell <-> Buy Selectors */}
        <div className="mt-4 grid grid-cols-1 items-center gap-3 lg:grid-cols-[1fr_auto_1fr]">
          <PlayerQuickPicker
            label={copy.guardSellLabel}
            selected={sellPlayer}
            players={players}
            ownedMap={ownedMap}
            locale={locale}
            tone="sell"
            onSelect={(p) => onChangeSellPlayerId(p.id)}
          />

          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => {
                if (sellPlayer && buyPlayer) {
                  onChangeSellPlayerId(buyPlayer.id);
                  onChangeBuyPlayerId(sellPlayer.id);
                }
              }}
              aria-label={copy.guardSwapButton}
              className="inline-flex size-10 cursor-pointer items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-navy transition-all hover:border-navy hover:bg-navy hover:text-white active:scale-95"
            >
              <ArrowLeftRight aria-hidden="true" className="size-4" />
            </button>
          </div>

          <PlayerQuickPicker
            label={copy.guardBuyLabel}
            selected={buyPlayer}
            players={players}
            ownedMap={ownedMap}
            locale={locale}
            tone="buy"
            onSelect={(p) => onChangeBuyPlayerId(p.id)}
          />
        </div>

        {/* Simulation Decision + Lively Budget Margin Chart */}
        {simulation ? (
          <div className="mt-5 space-y-4">
            {(() => {
              const vis = decisionVisual(simulation.decision);
              return (
                <div
                  className={cn(
                    "flex items-center gap-3 rounded-2xl border px-4 py-3.5",
                    vis.wrapper
                  )}
                >
                  {vis.icon}
                  <p className="text-sm font-extrabold">{vis.text}</p>
                </div>
              );
            })()}

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <div className="lg:col-span-5">
                <BudgetMarginChart steps={simulation.steps} locale={locale} />
              </div>

              {/* Step-by-step details */}
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:col-span-7 lg:grid-cols-2">
                {simulation.steps.map((step) => {
                  const label =
                    step.stepKey === "now"
                      ? copy.guardStepNow
                      : step.stepKey === "tonight"
                        ? copy.guardStepTonight
                        : step.stepKey === "tomorrow"
                          ? copy.guardStepTomorrow
                          : copy.guardStepDay2;

                  return (
                    <div
                      key={step.stepKey}
                      className={cn(
                        "flex flex-col justify-between rounded-2xl border p-3.5",
                        step.affordable
                          ? "border-slate-200/80 bg-white"
                          : "border-danger/35 bg-pc-fall-bg/50"
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-navy">
                          {label}
                        </span>
                        <span
                          dir="ltr"
                          className={cn(
                            "rounded-full px-2 py-0.5 text-chip-gw font-extrabold tabular-nums",
                            step.affordable ? "pc-pill-rise" : "pc-pill-fall"
                          )}
                        >
                          {step.affordable
                            ? format(copy.guardMarginLeft, {
                                amount: formatTenthsPrice(step.marginTenths),
                              })
                            : format(copy.guardMarginShort, {
                                amount: formatTenthsPrice(
                                  Math.abs(step.marginTenths)
                                ),
                              })}
                        </span>
                      </div>

                      <div className="mt-2 space-y-1 text-chip-gw font-semibold text-slate-600">
                        <div className="flex items-center justify-between">
                          <span className="truncate">{sellPlayer?.webName}</span>
                          <span dir="ltr" className="font-bold text-navy tabular-nums">
                            {formatTenthsPrice(step.sellEffectivePrice)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="truncate">{buyPlayer?.webName}</span>
                          <span dir="ltr" className="font-bold text-navy tabular-nums">
                            {formatTenthsPrice(step.buyCost)}
                          </span>
                        </div>
                      </div>

                      {step.sellCushionSaved || step.sellDropped || step.buyRose ? (
                        <div className="mt-2 flex flex-wrap gap-1 border-t border-slate-100 pt-2">
                          {step.sellCushionSaved ? (
                            <span className="pc-pill-rise rounded px-1.5 py-0.5 text-chip-gw font-bold">
                              {copy.guardCushionSavedNote}
                            </span>
                          ) : step.sellDropped ? (
                            <span className="pc-pill-fall rounded px-1.5 py-0.5 text-chip-gw font-bold">
                              {copy.guardSellDroppedNote}
                            </span>
                          ) : null}
                          {step.buyRose ? (
                            <span className="pc-pill-gold rounded px-1.5 py-0.5 text-chip-gw font-bold">
                              {copy.guardBuyRoseNote}
                            </span>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
