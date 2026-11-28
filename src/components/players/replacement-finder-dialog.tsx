"use client";

import { useMemo, useState } from "react";
import { Search, SearchX, X } from "lucide-react";
import { PlayerImage } from "@/components/player-image";
import { PlayerBadges } from "@/components/players/player-badges";
import { PositionBadge } from "@/components/players/position-badge";
import { TeamBadge } from "@/components/team-badge";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import {
  formatPlayerClubName,
  formatPlayerDisplayName,
  normalizeSearchToken,
  playerArabicFallback,
} from "@/lib/player-names";
import type { PlayerBoardItem } from "@/lib/player-types";

/**
 * Smart Player Replacement Picker Modal + Streamlined Active Transfer Banner.
 *
 * Keeps the main `/players` workspace uncluttered until invoked, then filters
 * fit replacements in the same position within the sold player's price + bank.
 */
export function ReplacementFinderDialog({
  open,
  onOpenChange,
  rows,
  squadIds,
  bankTenths,
  locale,
  onSelectSellPlayer,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  rows: PlayerBoardItem[];
  squadIds: ReadonlySet<number>;
  bankTenths: number;
  locale: Locale;
  onSelectSellPlayer: (player: PlayerBoardItem) => void;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.players;
  const [search, setSearch] = useState("");

  const squadPlayers = useMemo(
    () =>
      rows
        .filter((row) => squadIds.has(row.id))
        .sort((a, b) => a.position.id - b.position.id || b.nowCost - a.nowCost),
    [rows, squadIds]
  );

  const searchMatches = useMemo(() => {
    const token = normalizeSearchToken(search);
    const base = [...rows].sort(
      (a, b) =>
        (b.selectedByPercent ?? 0) - (a.selectedByPercent ?? 0) ||
        b.totalPoints - a.totalPoints
    );
    if (!token) return base.slice(0, 24);

    const arClubs = dictionary.settings.clubs as Record<string, string>;
    return base
      .filter((row) => {
        const hay = [
          row.webName,
          row.firstName,
          row.secondName,
          row.webNameAr,
          playerArabicFallback(row.webName, row.webNameAr),
          row.team.name,
          row.team.shortName,
          arClubs[row.team.shortName],
        ]
          .filter((val): val is string => typeof val === "string" && val.length > 0)
          .map(normalizeSearchToken)
          .join(" ");
        return hay.includes(token);
      })
      .slice(0, 30);
  }, [rows, search, dictionary]);

  function renderPickRow(row: PlayerBoardItem) {
    const name = formatPlayerDisplayName(row, locale);
    const club = formatPlayerClubName(row.team, true);
    const price = format(copy.priceFormat, {
      value: (row.nowCost / 10).toFixed(1),
    });

    return (
      <button
        key={row.id}
        type="button"
        onClick={() => {
          onSelectSellPlayer(row);
          onOpenChange(false);
          setSearch("");
        }}
        className="flex min-h-14 w-full cursor-pointer items-center justify-between gap-2.5 rounded-xl border border-border bg-card px-3 py-2 text-start transition-colors hover:border-sky-strong/45 hover:bg-muted/40 outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <span className="size-11 shrink-0 overflow-hidden rounded-xl border border-border bg-slate-100">
            <PlayerImage
              code={row.code}
              alt=""
              size={110}
              className="player-avatar-face-zoom size-full object-cover object-top"
            />
          </span>
          <span className="min-w-0">
            <span className="flex items-center gap-1.5">
              <span
                dir="ltr"
                className="truncate font-sans text-sm font-bold text-navy"
              >
                {name}
              </span>
              <PlayerBadges
                availability={row.availability}
                chanceOfPlaying={row.chanceOfPlaying}
                locale={locale}
              />
            </span>
            <span className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
              <TeamBadge
                code={row.team.code}
                shortName={row.team.shortName}
                className="size-3.5 shrink-0"
              />
              <span dir="ltr" className="shrink-0 font-semibold">
                {club}
              </span>
              <PositionBadge
                positionId={row.position.id}
                label={row.position.shortName}
                locale={locale}
                className="text-chip-gw px-1.5 py-0"
              />
            </span>
          </span>
        </span>

        <span className="flex shrink-0 flex-col items-end gap-0.5">
          <span
            dir="ltr"
            className="font-heading text-sm font-extrabold tabular-nums text-navy"
          >
            {price}
          </span>
          <span className="text-chart-axis font-semibold tabular-nums text-muted-foreground">
            {row.totalPoints} {copy.card.ptsLabel}
          </span>
        </span>
      </button>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="flex max-h-[calc(100dvh-var(--dialog-inset))] flex-col gap-0 overflow-hidden rounded-3xl p-0 max-sm:inset-x-0 max-sm:top-auto max-sm:bottom-0 max-sm:m-0 max-sm:max-h-[90dvh] max-sm:max-w-none max-sm:rounded-t-3xl max-sm:rounded-b-none max-sm:border-x-0 max-sm:border-b-0 sm:max-w-xl"
      >
        {/* Broadcast Stadium Header + Instant Search Stage */}
        <div className="bg-pitch-card shrink-0 border-b border-white/10 px-4 py-4 text-white sm:px-6">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <DialogTitle className="font-sans text-base font-extrabold text-white sm:text-lg">
                {copy.replacement.modalTitle}
              </DialogTitle>
              <DialogDescription className="mt-1 text-xs leading-relaxed text-white/75 sm:text-sm">
                {copy.replacement.modalSubtitle}
                {bankTenths > 0 ? (
                  <span className="ms-1.5 inline-block rounded-md border border-pitch/35 bg-pitch/15 px-2 py-0.5 text-chart-axis font-bold text-pitch">
                    {format(copy.replacement.bankIncluded, {
                      bank: (bankTenths / 10).toFixed(1),
                    })}
                  </span>
                ) : null}
              </DialogDescription>
            </div>

            <DialogClose className="inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-white/10 text-white/85 transition-colors hover:bg-white/20 hover:text-white outline-none focus-visible:ring-2 focus-visible:ring-white/70 sm:size-10">
              <X aria-hidden="true" className="size-4" />
              <span className="sr-only">{dictionary.common.close}</span>
            </DialogClose>
          </div>

          <div className="relative mt-3.5">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute start-3.5 top-1/2 size-4 -translate-y-1/2 text-white/55"
            />
            <input
              type="text"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={copy.replacement.searchPlaceholder}
              autoComplete="off"
              className="h-11 w-full rounded-xl border border-white/18 bg-white/10 ps-10 pe-10 text-sm font-medium text-white placeholder:text-white/55 focus-visible:border-sky-bright focus-visible:bg-white/14 focus-visible:outline-none"
            />
            {search ? (
              <button
                type="button"
                aria-label={copy.search.clear}
                onClick={() => setSearch("")}
                className="absolute inset-y-0 end-0 inline-flex w-10 cursor-pointer items-center justify-center text-white/70 hover:text-white"
              >
                <X aria-hidden="true" className="size-4" />
              </button>
            ) : null}
          </div>
        </div>

        {/* Scrollable Player Selection Stage */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto bg-card p-4 sm:p-5">
          {!search && squadPlayers.length > 0 ? (
            <div>
              <h3 className="mb-2 text-xs font-extrabold text-muted-foreground">
                {copy.replacement.yourSquadHeading}
              </h3>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {squadPlayers.map(renderPickRow)}
              </div>
            </div>
          ) : null}

          <div>
            <h3 className="mb-2 text-xs font-extrabold text-muted-foreground">
              {copy.replacement.allPlayersHeading}
            </h3>
            {searchMatches.length === 0 ? (
              <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-border bg-muted/20 px-4 py-8 text-center">
                <SearchX
                  aria-hidden="true"
                  className="size-6 text-muted-foreground/50"
                />
                <p className="text-xs font-semibold text-muted-foreground sm:text-sm">
                  {format(copy.search.noResultsBody, { query: search })}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {searchMatches.map(renderPickRow)}
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Clean single-row active transfer banner displayed ONLY when `query.sell` is set.
 * Budget adjustments stay solely in the Price Slider filter directly below so
 * there are zero redundant controls or extra buttons here.
 */
export function ReplacementActiveBanner({
  soldPlayer,
  effectiveMaxCost,
  bankTenths,
  locale,
  onExit,
}: {
  soldPlayer: PlayerBoardItem;
  effectiveMaxCost: number | null;
  bankTenths: number;
  locale: Locale;
  onExit: () => void;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.players;
  const name = formatPlayerDisplayName(soldPlayer, locale);
  const club = formatPlayerClubName(soldPlayer.team, true);
  const posLabel =
    (copy.positions.full as Record<number, string>)[soldPlayer.position.id] ??
    soldPlayer.position.name;

  return (
    <div className="bg-replacement-banner flex items-center justify-between gap-3 rounded-2xl border border-white/12 px-3.5 py-3 text-white shadow-sm sm:px-4 sm:py-3.5">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <div className="h-[var(--players-banner-photo-h)] w-[var(--players-banner-photo-w)] shrink-0 overflow-hidden rounded-2xl border border-white/18 bg-white/10 shadow-xs sm:size-14 sm:rounded-xl">
          <PlayerImage
            code={soldPlayer.code}
            alt=""
            size={110}
            className="size-full origin-top scale-115 object-cover object-top"
          />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-sans text-sm font-extrabold text-white sm:text-base">
              {format(copy.replacement.activeTitle, { name })}
            </h2>
            <span
              dir="ltr"
              className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-white/10 px-2 py-0.5 text-chart-axis font-bold text-white/90"
            >
              <TeamBadge
                code={soldPlayer.team.code}
                shortName={soldPlayer.team.shortName}
                className="size-3.5 shrink-0"
              />
              <span>{club}</span>
              <span>
                ·{" "}
                {format(copy.priceFormat, {
                  value: (soldPlayer.nowCost / 10).toFixed(1),
                })}
              </span>
            </span>
          </div>

          <p className="mt-0.5 text-xs text-white/80">
            {effectiveMaxCost !== null
              ? format(copy.replacement.budgetHint, {
                  pos: posLabel,
                  budget: (effectiveMaxCost / 10).toFixed(1),
                })
              : `${posLabel} · ${copy.budget.allPrices}`}
            {bankTenths > 0 && effectiveMaxCost !== null ? (
              <span className="ms-1.5 font-semibold text-pitch">
                (
                {format(copy.replacement.bankIncluded, {
                  bank: (bankTenths / 10).toFixed(1),
                })}
                )
              </span>
            ) : null}
          </p>
        </div>
      </div>

      <button
        type="button"
        onClick={onExit}
        aria-label={copy.replacement.exit}
        title={copy.replacement.exit}
        className="inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-white/18 bg-white/10 text-white/85 transition-colors hover:border-danger hover:bg-danger hover:text-white outline-none focus-visible:ring-2 focus-visible:ring-white/70"
      >
        <X aria-hidden="true" className="size-4" />
      </button>
    </div>
  );
}
