"use client";

import { useMemo } from "react";
import { TeamBadge } from "@/components/team-badge";
import type { Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { clubDisplayName } from "@/lib/club-name";
import {
  fdrChipClass,
  resolveProbabilityTier,
  sortExpectedClubRows,
} from "@/lib/expected-data-engine";
import type {
  ExpectedClubRow,
  ExpectedProbTier,
  ExpectedTeamMetric,
} from "@/lib/expected-data-types";
import { cn } from "@/lib/utils";

function tierBarClass(tier: ExpectedProbTier): string {
  switch (tier) {
    case "elite":
      return "exp-bar-elite";
    case "strong":
      return "exp-bar-strong";
    case "mid":
      return "exp-bar-mid";
    case "low":
    default:
      return "exp-bar-low";
  }
}

function tierValueClass(tier: ExpectedProbTier): string {
  switch (tier) {
    case "elite":
      return "text-pitch-strong";
    case "strong":
      return "text-sky-strong";
    case "mid":
      return "text-gold-strong";
    case "low":
    default:
      return "text-slate-600";
  }
}

export function ExpectedTeamsChart({
  clubs,
  metric,
  onMetricChange,
  locale,
}: {
  clubs: ReadonlyArray<ExpectedClubRow>;
  metric: ExpectedTeamMetric;
  onMetricChange: (next: ExpectedTeamMetric) => void;
  locale: Locale;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.expectedData.teams;

  const sorted = useMemo(
    () => sortExpectedClubRows(clubs, metric),
    [clubs, metric]
  );

  const scaleMax = useMemo(() => {
    if (sorted.length === 0) return 1;
    if (metric === "cleanSheet") {
      return Math.max(0.52, sorted[0]!.cleanSheetProb * 1.08);
    }
    if (metric === "expectedGoals") {
      return Math.max(2.5, sorted[0]!.expectedGoals * 1.08);
    }
    return Math.max(0.72, sorted[0]!.score2PlusProb * 1.08);
  }, [sorted, metric]);

  if (sorted.length === 0) {
    return (
      <div className="exp-surface-card rounded-2xl p-8 text-center text-sm text-muted-foreground">
        {copy.emptyGw}
      </div>
    );
  }

  const metrics: Array<{ id: ExpectedTeamMetric; label: string }> = [
    { id: "cleanSheet", label: copy.metricCleanSheet },
    { id: "expectedGoals", label: copy.metricExpectedGoals },
    { id: "score2Plus", label: copy.metricScore2Plus },
  ];

  const isCleanSheet = metric === "cleanSheet";
  const isExpectedGoals = metric === "expectedGoals";
  const primaryColLabel = isCleanSheet
    ? copy.colCleanSheet
    : isExpectedGoals
      ? copy.colExpectedGoals
      : copy.colScore2Plus;
  const secondaryColALabel = isCleanSheet
    ? copy.colExpectedGoals
    : copy.colCleanSheet;
  const secondaryColBLabel = copy.colConcede2Plus;

  return (
    <div className="exp-panel-enter space-y-3.5">
      {/* Crisp Single-Line Metric Switcher + Calm Legend */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="fdr-toolbar-card rounded-xl p-1 sm:inline-block">
          <div
            role="tablist"
            aria-label={copy.metricCleanSheet}
            className="fdr-segmented-track grid grid-cols-3 gap-1 rounded-lg p-1 sm:inline-flex"
          >
            {metrics.map((m) => {
              const active = metric === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onMetricChange(m.id)}
                  className={cn(
                    "min-h-9 cursor-pointer rounded-md px-2.5 py-1.5 text-xs font-extrabold whitespace-nowrap transition-all sm:px-3.5",
                    active
                      ? "bg-navy text-white shadow-xs"
                      : "text-navy/75 hover:bg-white/80 hover:text-navy"
                  )}
                >
                  {m.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-4 px-1 text-xs font-medium text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="exp-bar-elite size-2.5 rounded-full" />
            {copy.legendHigh}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="exp-bar-strong size-2.5 rounded-full" />
            {copy.legendMid}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="exp-bar-low size-2.5 rounded-full" />
            {copy.legendLow}
          </span>
        </div>
      </div>

      {/* Horizontal Probability Bar Chart — Dedicated Desktop Fixture Column */}
      <div className="exp-surface-card overflow-hidden rounded-2xl">
        <div className="grid grid-cols-12 items-center gap-2 border-b border-border bg-slate-50/90 px-3 py-2.5 text-xs font-bold text-slate-600 sm:px-5">
          <div className="col-span-7 sm:col-span-3">{copy.colClub}</div>
          <div className="hidden sm:col-span-2 sm:block">{copy.colFixture}</div>
          <div className="col-span-5 sm:col-span-4">{primaryColLabel}</div>
          <div className="hidden text-end sm:col-span-3 sm:grid sm:grid-cols-2 sm:gap-2">
            <span>{secondaryColALabel}</span>
            <span>{secondaryColBLabel}</span>
          </div>
        </div>

        <ul className="divide-y divide-border/70">
          {sorted.map((row, index) => {
            const rawVal = isCleanSheet
              ? row.cleanSheetProb
              : isExpectedGoals
                ? row.expectedGoals
                : row.score2PlusProb;
            const widthPct = Math.min(
              100,
              Math.max(5, Math.round((rawVal / scaleMax) * 100))
            );
            const tier = resolveProbabilityTier(rawVal, metric);
            const primaryDisplay = isExpectedGoals
              ? row.expectedGoals.toFixed(2)
              : `${Math.round(rawVal * 100)}%`;
            const secondaryA = isCleanSheet
              ? row.expectedGoals.toFixed(2)
              : `${Math.round(row.cleanSheetProb * 100)}%`;
            const secondaryB = `${Math.round(row.concede2PlusProb * 100)}%`;

            const rankClass =
              index === 0
                ? "bg-pitch-soft text-pitch-strong"
                : index < 3
                  ? "bg-navy/10 text-navy"
                  : "text-muted-foreground";

            return (
              <li
                key={row.team.id}
                className="grid grid-cols-12 items-center gap-2 px-3 py-3 transition-colors hover:bg-slate-50/80 sm:px-5"
              >
                {/* Rank + Crest + Club Name (Mobile includes FDR Chip underneath) */}
                <div className="col-span-7 flex min-w-0 items-center gap-2 sm:col-span-3 sm:gap-2.5">
                  <span
                    className={cn(
                      "inline-flex size-6 shrink-0 items-center justify-center rounded-md font-sans text-xs font-extrabold tabular-nums",
                      rankClass
                    )}
                  >
                    {index + 1}
                  </span>
                  <TeamBadge
                    code={row.team.code}
                    shortName={row.team.shortName}
                    className="size-7 shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="font-sans text-xs font-bold leading-snug text-navy-deep sm:text-sm">
                        {clubDisplayName(row.team, locale, dictionary)}
                      </span>
                      {row.isDouble ? (
                        <span className="shrink-0 rounded bg-pitch-soft px-1.5 py-0.5 text-chip-gw font-extrabold text-pitch-strong">
                          {copy.dgwBadge}
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1 sm:hidden">
                      {row.fixtures.map((fx) => (
                        <span
                          key={fx.fixtureId}
                          dir="ltr"
                          className={cn(
                            "inline-flex shrink-0 items-center whitespace-nowrap rounded px-1.5 py-0.5 font-sans text-chip-gw font-extrabold",
                            fdrChipClass(fx.difficulty)
                          )}
                        >
                          {fx.opponent.shortName} (
                          {fx.isHome ? copy.homeShort : copy.awayShort})
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Dedicated Desktop Fixture Column with Official FPL FDR Colors */}
                <div className="hidden flex-wrap items-center gap-1 sm:col-span-2 sm:flex">
                  {row.fixtures.map((fx) => (
                    <span
                      key={fx.fixtureId}
                      dir="ltr"
                      className={cn(
                        "inline-flex shrink-0 items-center whitespace-nowrap rounded px-2 py-0.5 font-sans text-xs font-extrabold",
                        fdrChipClass(fx.difficulty)
                      )}
                    >
                      {fx.opponent.shortName} (
                      {fx.isHome ? copy.homeShort : copy.awayShort})
                    </span>
                  ))}
                </div>

                {/* Primary Graduated Horizontal Bar + Value */}
                <div className="col-span-5 flex items-center gap-2 sm:col-span-4 sm:gap-3">
                  <div className="exp-bar-track flex-1">
                    <div
                      className={cn("exp-bar-fill", tierBarClass(tier))}
                      style={{ width: `${widthPct}%` }}
                    />
                  </div>
                  <span
                    className={cn(
                      "w-10 shrink-0 text-end font-sans text-sm font-black tabular-nums sm:w-12 sm:text-base",
                      tierValueClass(tier)
                    )}
                  >
                    {primaryDisplay}
                  </span>
                </div>

                {/* Secondary Reference Stats (Desktop) */}
                <div className="hidden text-end font-sans text-xs font-bold tabular-nums text-slate-600 sm:col-span-3 sm:grid sm:grid-cols-2 sm:gap-2 sm:text-sm">
                  <span>{secondaryA}</span>
                  <span>{secondaryB}</span>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
