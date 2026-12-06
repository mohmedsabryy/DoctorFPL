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
import {
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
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
    <TableRow
      onClick={() => {
        if (item.squad) onSelect(item);
      }}
      className={cn(
        "cursor-pointer transition-colors hover:bg-slate-50",
        item.isViewer && "live-viewer-row"
      )}
    >
      {/* Rank + Live Arrow */}
      <TableCell className="w-20">
        <div className="flex items-center gap-1.5 tabular-nums">
          <span
            dir="ltr"
            className={cn(
              "text-sm font-extrabold",
              item.liveLeagueRank === 1 ? "text-pitch-strong" : "text-navy"
            )}
          >
            {numberFormat.format(item.liveLeagueRank)}
          </span>
          {item.leagueRankDelta > 0 ? (
            <span
              dir="ltr"
              className="inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[length:var(--text-badge-micro)] font-extrabold live-arrow-up-light"
            >
              <ArrowUp aria-hidden="true" className="size-2.5" />
              {item.leagueRankDelta}
            </span>
          ) : item.leagueRankDelta < 0 ? (
            <span
              dir="ltr"
              className="inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[length:var(--text-badge-micro)] font-extrabold live-arrow-down-light"
            >
              <ArrowDown aria-hidden="true" className="size-2.5" />
              {Math.abs(item.leagueRankDelta)}
            </span>
          ) : (
            <Minus aria-hidden="true" className="size-3 text-slate-300" />
          )}
        </div>
      </TableCell>

      {/* Team & Manager */}
      <TableCell className="min-w-0">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              dir="auto"
              className="max-w-44 truncate text-sm font-bold text-navy sm:max-w-64"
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
          <p dir="auto" className="truncate text-micro text-muted-foreground">
            {item.playerName}
          </p>
        </div>
      </TableCell>

      {/* Captain */}
      <TableCell className="hidden text-center sm:table-cell">
        {item.captainName ? (
          <div className="inline-flex flex-col items-center tabular-nums">
            <span dir="ltr" className="text-xs font-bold text-navy">
              {item.captainName}
            </span>
            <span dir="ltr" className="text-micro font-semibold text-pitch-strong">
              +{item.captainPoints}
            </span>
          </div>
        ) : (
          <span className="text-xs text-muted-foreground">–</span>
        )}
      </TableCell>

      {/* Played Slots */}
      <TableCell className="hidden text-center tabular-nums md:table-cell">
        <span dir="ltr" className="text-xs font-bold text-slate-700">
          {item.playedScoringSlots}/{item.totalScoringSlots}
        </span>
      </TableCell>

      {/* Live GW Net Points */}
      <TableCell className="text-center tabular-nums">
        <div className="inline-flex flex-col items-center">
          <span dir="ltr" className="text-sm font-extrabold text-navy">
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
      </TableCell>

      {/* Live Total Points + Leader Gap */}
      <TableCell className="text-end tabular-nums">
        <div className="inline-flex flex-col items-end">
          <span dir="ltr" className="text-sm font-black text-navy">
            {numberFormat.format(item.liveTotalPoints)}
          </span>
          <span className="text-micro font-medium text-muted-foreground" dir="ltr">
            {item.pointsGapToLeader === 0
              ? copy.gapLeader
              : format(copy.gapPoints, { gap: item.pointsGapToLeader })}
          </span>
        </div>
      </TableCell>
    </TableRow>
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

  // Silent re-sync whenever parent live matchday polling ticks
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
    <div className="space-y-4">
      {/* League Selector Bar */}
      <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs">
        {leagues.length > 0 ? (
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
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
                    "inline-flex h-9 max-w-[var(--live-league-pill-max-w)] shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-colors",
                    active
                      ? "border-navy bg-navy text-white shadow-2xs"
                      : "border-slate-200 bg-slate-50 text-navy hover:bg-slate-100"
                  )}
                >
                  <Trophy
                    aria-hidden="true"
                    className={cn(
                      "size-3.5 shrink-0",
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

        {/* Custom League ID Lookup + Hint */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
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
              className="h-8 w-40 text-xs"
            />
            <Button type="submit" size="sm" variant="outline" className="h-8 px-3 text-xs">
              {copy.leaguesLoadBtn}
            </Button>
          </form>
        </div>
      </div>

      {/* Standings Card */}
      {loading ? (
        <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4">
          {Array.from({ length: 8 }).map((_, idx) => (
            <Skeleton key={idx} className="h-12 w-full rounded-xl" />
          ))}
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-danger/25 bg-white p-6 text-center text-sm font-medium text-danger">
          {error}
        </div>
      ) : payload ? (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-4 py-3">
            <div className="flex items-center gap-2">
              <Trophy aria-hidden="true" className="size-4 text-pitch-strong" />
              <h3 dir="auto" className="text-sm font-extrabold text-navy sm:text-base">
                {payload.league.name}
              </h3>
            </div>

            {page > 1 || payload.league.hasNext ? (
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="h-8 gap-1 px-2.5 text-xs"
                >
                  <ChevronLeft
                    aria-hidden="true"
                    className="size-3.5 rtl:rotate-180"
                  />
                  <span>{copy.prevPage}</span>
                </Button>
                <span className="px-1.5 text-xs font-bold text-slate-600 tabular-nums">
                  {format(copy.pageIndicator, { page })}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!payload.league.hasNext}
                  onClick={() => setPage((p) => p + 1)}
                  className="h-8 gap-1 px-2.5 text-xs"
                >
                  <span>{copy.nextPage}</span>
                  <ChevronRight
                    aria-hidden="true"
                    className="size-3.5 rtl:rotate-180"
                  />
                </Button>
              </div>
            ) : null}
          </div>

          {/* Pinned Viewer Row when viewer is outside current page */}
          {payload.pinnedViewerRow ? (
            <div className="border-b-2 border-pitch/35">
              <div className="bg-pitch-soft/80 px-4 py-1 text-micro font-extrabold text-pitch-strong">
                {copy.pinnedYourRankLabel}
              </div>
              <TableContainer>
                <Table>
                  <TableBody>
                    <LeagueStandingRow
                      item={payload.pinnedViewerRow}
                      copy={copy}
                      onSelect={setSelectedRival}
                    />
                  </TableBody>
                </Table>
              </TableContainer>
            </div>
          ) : null}

          <TableContainer>
            <Table>
              <TableHeader>
                <TableRow className="bg-slate-50/80">
                  <TableHead className="w-20 text-start">{copy.colRank}</TableHead>
                  <TableHead className="text-start">{copy.colManager}</TableHead>
                  <TableHead className="hidden text-center sm:table-cell">
                    {copy.colCaptain}
                  </TableHead>
                  <TableHead className="hidden text-center md:table-cell">
                    {copy.colPlayed}
                  </TableHead>
                  <TableHead className="text-center">{copy.colGwNet}</TableHead>
                  <TableHead className="text-end">{copy.colTotal}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {payload.standings.map((item) => (
                  <LeagueStandingRow
                    key={item.entry}
                    item={item}
                    copy={copy}
                    onSelect={setSelectedRival}
                  />
                ))}
              </TableBody>
            </Table>
          </TableContainer>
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
