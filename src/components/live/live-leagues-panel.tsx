"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Minus,
  Trophy,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import type { Locale } from "@/i18n/config";
import { format, getDictionary, type Dictionary } from "@/i18n/dictionaries";
import type { FplManagerClassicLeague } from "@/lib/fpl-api";
import type { EvaluatedSquadLive } from "@/lib/live-scoring";
import type { FplChipCode } from "@/lib/profile";
import type {
  LiveMiniLeaguePayload,
  LiveMiniLeagueStandingItem,
} from "@/server/services/live-rank";
import { cn } from "@/lib/utils";
import { RivalComparisonDialog } from "./rival-comparison-dialog";

const numberFormat = new Intl.NumberFormat("en-US");

function chipShortTag(
  chip: FplChipCode | null,
  copy: Dictionary["live"]
): string | null {
  switch (chip) {
    case "wildcard":
      return copy.chipWildcard;
    case "freehit":
      return copy.chipFreeHit;
    case "bboost":
      return copy.chipBenchBoost;
    case "3xc":
      return copy.chipTripleCaptain;
    default:
      return null;
  }
}

function LeagueStandingRow({
  item,
  copy,
  onSelect,
}: {
  item: LiveMiniLeagueStandingItem;
  copy: Dictionary["live"];
  onSelect: (item: LiveMiniLeagueStandingItem) => void;
}) {
  const chipLabel = chipShortTag(item.activeChip, copy);

  return (
    <tr
      onClick={() => {
        if (item.squad) onSelect(item);
      }}
      className={cn(
        "cursor-pointer transition-colors hover:bg-slate-50",
        item.isViewer && "live-viewer-row"
      )}
    >
      {/* Rank + Live Arrow */}
      <td className="w-16 px-2.5 py-2.5 sm:w-20 sm:px-3.5">
        <div className="flex items-center gap-1 tabular-nums">
          <span
            dir="ltr"
            className={cn(
              "text-xs font-extrabold sm:text-sm",
              item.liveLeagueRank === 1 ? "text-pitch-strong" : "text-navy"
            )}
          >
            {numberFormat.format(item.liveLeagueRank)}
          </span>
          {item.leagueRankDelta > 0 ? (
            <span
              dir="ltr"
              className="inline-flex items-center gap-0.5 rounded-full px-1 py-0.5 text-[length:var(--text-badge-micro)] font-extrabold live-arrow-up-light"
            >
              <ArrowUp aria-hidden="true" className="size-2.5" />
              {item.leagueRankDelta}
            </span>
          ) : item.leagueRankDelta < 0 ? (
            <span
              dir="ltr"
              className="inline-flex items-center gap-0.5 rounded-full px-1 py-0.5 text-[length:var(--text-badge-micro)] font-extrabold live-arrow-down-light"
            >
              <ArrowDown aria-hidden="true" className="size-2.5" />
              {Math.abs(item.leagueRankDelta)}
            </span>
          ) : (
            <Minus aria-hidden="true" className="size-3 text-slate-300" />
          )}
        </div>
      </td>

      {/* Team & Manager (+ Mobile Captain & Played inline!) */}
      <td className="min-w-0 px-2 py-2.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1">
            <span
              dir="auto"
              className="max-w-36 truncate text-xs font-extrabold text-navy sm:max-w-60 sm:text-sm"
            >
              {item.entryName || item.playerName}
            </span>
            {item.isViewer ? (
              <span className="rounded-full bg-navy px-1.5 py-0.5 text-[length:var(--text-badge-micro)] font-extrabold text-pitch">
                {copy.youBadge}
              </span>
            ) : null}
            {chipLabel ? (
              <span className="rounded-full bg-sky-soft px-1.5 py-0.5 text-[length:var(--text-badge-micro)] font-bold text-sky-strong">
                {chipLabel}
              </span>
            ) : null}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-micro text-muted-foreground tabular-nums">
            <span dir="auto" className="max-w-28 truncate sm:max-w-44">
              {item.playerName}
            </span>
            {item.captainName ? (
              <span className="font-semibold text-slate-700 sm:hidden" dir="ltr">
                · {format(copy.leagueCapInline, {
                  name: item.captainName,
                  pts: item.captainPoints,
                })}
              </span>
            ) : null}
          </div>
        </div>
      </td>

      {/* Desktop Captain */}
      <td className="hidden px-2 py-2.5 text-center sm:table-cell">
        {item.captainName ? (
          <div className="inline-flex flex-col items-center tabular-nums">
            <span dir="ltr" className="text-xs font-bold text-navy">
              {item.captainName}
            </span>
            <span
              dir="ltr"
              className="text-micro font-semibold text-pitch-strong"
            >
              +{item.captainPoints}
            </span>
          </div>
        ) : (
          <span className="text-xs text-muted-foreground">–</span>
        )}
      </td>

      {/* Desktop Played Slots */}
      <td className="hidden px-2 py-2.5 text-center tabular-nums md:table-cell">
        <span dir="ltr" className="text-xs font-bold text-slate-700">
          {item.playedScoringSlots}/{item.totalScoringSlots}
        </span>
      </td>

      {/* Live GW Net Points */}
      <td className="w-12 px-1.5 py-2.5 text-center tabular-nums sm:w-16">
        <div className="inline-flex flex-col items-center">
          <span dir="ltr" className="text-xs font-extrabold text-navy sm:text-sm">
            {item.liveNetGwPoints}
          </span>
          {item.transferHitCost > 0 ? (
            <span
              dir="ltr"
              className="text-[length:var(--text-badge-micro)] font-bold text-danger"
            >
              -{item.transferHitCost}
            </span>
          ) : null}
        </div>
      </td>

      {/* Live Total Points + Single-Line Leader Gap */}
      <td className="w-16 px-2.5 py-2.5 text-end tabular-nums sm:w-20 sm:px-3.5">
        <div className="inline-flex flex-col items-end">
          <span dir="ltr" className="text-xs font-black text-navy sm:text-sm">
            {numberFormat.format(item.liveTotalPoints)}
          </span>
          <span
            dir="ltr"
            className="whitespace-nowrap text-[length:var(--text-badge-micro)] font-semibold text-muted-foreground sm:text-micro"
          >
            {item.pointsGapToLeader === 0
              ? copy.gapLeader
              : format(copy.gapShort, { gap: item.pointsGapToLeader })}
          </span>
        </div>
      </td>
    </tr>
  );
}

export function LiveLeaguesPanel({
  leagues,
  gameweekId,
  viewerManagerId,
  viewerTeamName,
  viewerSquad,
  refreshVersion,
  locale,
}: {
  leagues: readonly FplManagerClassicLeague[];
  gameweekId: number;
  viewerManagerId: number;
  viewerTeamName: string;
  viewerSquad: EvaluatedSquadLive;
  refreshVersion: number;
  locale: Locale;
}) {
  const copy = getDictionary(locale).live;

  const defaultLeagueId =
    leagues.find((l) => l.leagueType === "x")?.id ?? leagues[0]?.id ?? null;

  const [selectedLeagueId, setSelectedLeagueId] = useState<number | null>(
    defaultLeagueId
  );
  const [page, setPage] = useState(1);
  const [customInput, setCustomInput] = useState("");
  const [payload, setPayload] = useState<LiveMiniLeaguePayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedRival, setSelectedRival] =
    useState<LiveMiniLeagueStandingItem | null>(null);

  useEffect(() => {
    const nextDefault =
      leagues.find((l) => l.leagueType === "x")?.id ?? leagues[0]?.id ?? null;
    setSelectedLeagueId(nextDefault);
    setPage(1);
  }, [viewerManagerId, leagues]);

  const fetchLeague = useCallback(
    async (leagueId: number, targetPage: number, silent = false) => {
      if (!silent) setLoading(true);
      setError(null);

      try {
        const res = await fetch(
          `/api/live/league?leagueId=${leagueId}&gw=${gameweekId}&viewerId=${viewerManagerId}&page=${targetPage}`,
          { cache: "no-store" }
        );
        if (!res.ok) {
          setError(copy.errorUnavailable);
          return;
        }
        const json = (await res.json()) as { data?: LiveMiniLeaguePayload };
        if (json.data) {
          setPayload(json.data);
        }
      } catch {
        setError(copy.errorUnavailable);
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [gameweekId, viewerManagerId, copy.errorUnavailable]
  );

  useEffect(() => {
    if (selectedLeagueId === null) return;
    void fetchLeague(selectedLeagueId, page, false);
  }, [selectedLeagueId, page, fetchLeague]);

  useEffect(() => {
    if (refreshVersion === 0 || selectedLeagueId === null) return;
    void fetchLeague(selectedLeagueId, page, true);
  }, [refreshVersion, selectedLeagueId, page, fetchLeague]);

  const onSubmitCustomLeague = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = customInput.replace(/\D+/g, "");
    if (!cleaned) return;
    const parsed = Number(cleaned);
    if (Number.isInteger(parsed) && parsed > 0) {
      setSelectedLeagueId(parsed);
      setPage(1);
      setCustomInput("");
    }
  };

  return (
    <div className="space-y-3">
      {/* League Selector Bar */}
      <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-white p-3 shadow-2xs">
        {leagues.length > 0 ? (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {leagues.map((league) => {
              const active = league.id === selectedLeagueId;
              return (
                <button
                  key={league.id}
                  type="button"
                  onClick={() => {
                    setSelectedLeagueId(league.id);
                    setPage(1);
                  }}
                  className={cn(
                    "inline-flex h-8 max-w-[var(--live-league-pill-max-w)] shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 text-micro font-bold transition-colors sm:h-9 sm:text-xs",
                    active
                      ? "border-navy bg-navy text-white shadow-2xs"
                      : "border-slate-200 bg-slate-50 text-navy hover:bg-slate-100"
                  )}
                >
                  <Trophy
                    aria-hidden="true"
                    className={cn(
                      "size-3 shrink-0 sm:size-3.5",
                      active
                        ? "text-pitch"
                        : league.leagueType === "x"
                          ? "text-gold-strong"
                          : "text-slate-400"
                    )}
                  />
                  <span dir="auto" className="truncate">
                    {league.name}
                  </span>
                  {league.entryRank ? (
                    <span
                      dir="ltr"
                      className={cn(
                        "rounded-full px-1.5 py-0.5 text-[length:var(--text-badge-micro)] font-extrabold tabular-nums",
                        active
                          ? "bg-white/15 text-pitch"
                          : "bg-white text-slate-600"
                      )}
                    >
                      #{numberFormat.format(league.entryRank)}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        ) : (
          <p className="text-xs font-medium text-muted-foreground">
            {copy.leaguesEmpty}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2">
          <p className="text-micro font-medium text-muted-foreground">
            {copy.leaguesTapHint}
          </p>
          <form
            onSubmit={onSubmitCustomLeague}
            className="flex items-center gap-1.5"
          >
            <Input
              value={customInput}
              onChange={(e) => setCustomInput(e.target.value)}
              placeholder={copy.leaguesCustomPlaceholder}
              aria-label={copy.leaguesCustomAria}
              className="h-8 w-36 text-xs"
            />
            <Button
              type="submit"
              size="sm"
              variant="outline"
              className="h-8 px-2.5 text-xs"
            >
              {copy.leaguesLoadBtn}
            </Button>
          </form>
        </div>
      </div>

      {/* Standings Card */}
      {loading ? (
        <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-3.5">
          {Array.from({ length: 8 }).map((_, idx) => (
            <Skeleton key={idx} className="h-11 w-full rounded-xl" />
          ))}
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-danger/25 bg-white p-6 text-center text-xs font-medium text-danger">
          {error}
        </div>
      ) : payload ? (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-3.5 py-2.5">
            <div className="flex items-center gap-1.5">
              <Trophy aria-hidden="true" className="size-4 text-pitch-strong" />
              <h3 dir="auto" className="text-xs font-extrabold text-navy sm:text-sm">
                {payload.league.name}
              </h3>
            </div>

            {page > 1 || payload.league.hasNext ? (
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="h-7 gap-1 px-2 text-micro"
                >
                  <ChevronLeft
                    aria-hidden="true"
                    className="size-3 rtl:rotate-180"
                  />
                  <span>{copy.prevPage}</span>
                </Button>
                <span className="px-1 text-micro font-bold text-slate-600 tabular-nums">
                  {format(copy.pageIndicator, { page })}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!payload.league.hasNext}
                  onClick={() => setPage((p) => p + 1)}
                  className="h-7 gap-1 px-2 text-micro"
                >
                  <span>{copy.nextPage}</span>
                  <ChevronRight
                    aria-hidden="true"
                    className="size-3 rtl:rotate-180"
                  />
                </Button>
              </div>
            ) : null}
          </div>

          {payload.pinnedViewerRow ? (
            <div className="border-b-2 border-pitch/35">
              <div className="bg-pitch-soft/80 px-3.5 py-1 text-micro font-extrabold text-pitch-strong">
                {copy.pinnedYourRankLabel}
              </div>
              <table className="w-full border-collapse">
                <tbody>
                  <LeagueStandingRow
                    item={payload.pinnedViewerRow}
                    copy={copy}
                    onSelect={setSelectedRival}
                  />
                </tbody>
              </table>
            </div>
          ) : null}

          <table className="w-full border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/90 text-[length:var(--text-live-tile-label)] font-extrabold text-slate-500 uppercase">
                <th className="w-16 px-2.5 py-2 text-start sm:w-20 sm:px-3.5">
                  {copy.colRank}
                </th>
                <th className="px-2 py-2 text-start">{copy.colManager}</th>
                <th className="hidden px-2 py-2 text-center sm:table-cell">
                  {copy.colCaptain}
                </th>
                <th className="hidden px-2 py-2 text-center md:table-cell">
                  {copy.colPlayed}
                </th>
                <th className="w-12 px-1.5 py-2 text-center sm:w-16">
                  {copy.colGwNet}
                </th>
                <th className="w-16 px-2.5 py-2 text-end sm:w-20 sm:px-3.5">
                  {copy.colTotal}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {payload.standings.map((item) => (
                <LeagueStandingRow
                  key={item.entry}
                  item={item}
                  copy={copy}
                  onSelect={setSelectedRival}
                />
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <RivalComparisonDialog
        open={selectedRival !== null}
        onOpenChange={(next) => {
          if (!next) setSelectedRival(null);
        }}
        viewerSquad={viewerSquad}
        viewerTeamName={viewerTeamName}
        rival={selectedRival}
        locale={locale}
      />
    </div>
  );
}
