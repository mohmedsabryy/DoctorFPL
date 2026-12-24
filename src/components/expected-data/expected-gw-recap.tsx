"use client";

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowUpRight, TrendingDown, TrendingUp } from "lucide-react";
import { DreamTeamStarBadge } from "@/components/dream-team/dream-team-badge";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { clubDisplayName } from "@/lib/club-name";
import { fdrChipClass } from "@/lib/expected-data-engine";
import type {
  ExpectedGwRecap,
  ExpectedRecapClubHighlight,
  ExpectedRecapPlayerHighlight,
} from "@/lib/expected-data-types";
import { cn } from "@/lib/utils";

type RecapClubMetric = "attack" | "defence";

const ATTACK_METRIC: RecapClubMetric = "attack";
const DEFENCE_METRIC: RecapClubMetric = "defence";

function playerLabel(
  p: ExpectedRecapPlayerHighlight,
  locale: Locale
): string {
  return locale === "ar" ? p.webNameAr || p.webName : p.webName;
}

function formatCompactCount(n: number): string {
  if (n >= 1_000_000) {
    return `${(n / 1_000_000).toFixed(1)}M`;
  }
  if (n >= 1_000) {
    return `${Math.round(n / 1_000)}K`;
  }
  return String(n);
}

/* ---------- Authentic Bespoke FPL Recap Icons (100% Design Tokens) ---------- */

function CaptainBadgeIcon() {
  return (
    <span
      aria-hidden="true"
      className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-navy-deep font-sans text-xs font-black text-white ring-2 ring-gold/75"
    >
      {"C" /* i18n-exempt: universal FPL captain badge letter */}
    </span>
  );
}

function TransferInIcon() {
  return (
    <span
      aria-hidden="true"
      className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-pitch-strong text-white shadow-xs"
    >
      <ArrowUpRight className="size-3.5 stroke-[2.7]" />
    </span>
  );
}

function AssistRedBadgeIcon() {
  return (
    <span
      aria-hidden="true"
      className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-danger font-sans text-xs font-black text-white shadow-xs"
    >
      {"A" /* i18n-exempt: universal football assist badge letter */}
    </span>
  );
}

function TargetXgIcon() {
  return (
    <svg
      viewBox="0 0 28 28"
      fill="none"
      aria-hidden="true"
      className="size-6 shrink-0"
    >
      <circle cx="14" cy="14" r="12" fill="var(--color-sky-soft)" />
      <circle cx="14" cy="14" r="9" stroke="var(--color-sky)" strokeWidth="2" />
      <circle
        cx="14"
        cy="14"
        r="5.2"
        stroke="var(--color-sky-strong)"
        strokeWidth="2"
      />
      <circle cx="14" cy="14" r="2.2" fill="var(--color-sky-strong)" />
    </svg>
  );
}

function AttackSparkIcon() {
  return (
    <svg
      viewBox="0 0 28 28"
      fill="none"
      aria-hidden="true"
      className="size-6 shrink-0"
    >
      <rect width="28" height="28" rx="8" fill="var(--color-pitch-soft)" />
      <path
        d="M14 5.5L16.2 11.8L22.5 14L16.2 16.2L14 22.5L11.8 16.2L5.5 14L11.8 11.8L14 5.5Z"
        fill="var(--color-pitch-strong)"
      />
      <circle cx="20.5" cy="7.5" r="1.5" fill="var(--color-pitch)" />
    </svg>
  );
}

function DefenceShieldIcon() {
  return (
    <svg
      viewBox="0 0 28 28"
      fill="none"
      aria-hidden="true"
      className="size-6 shrink-0"
    >
      <path
        d="M14 3L23.5 6.8V13.8C23.5 19.6 19.4 23.6 14 25.5C8.6 23.6 4.5 19.6 4.5 13.8V6.8L14 3Z"
        fill="var(--color-navy)"
        stroke="var(--color-sky-bright)"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path
        d="M14 6.2L20.5 8.8V13.7C20.5 17.8 17.7 20.8 14 22.2V6.2Z"
        fill="var(--color-navy-light)"
      />
      <path
        d="M10.5 14.2L13 16.7L18 11.3"
        stroke="var(--color-pitch)"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function TrendUpBadgeIcon() {
  return (
    <span
      aria-hidden="true"
      className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-pitch-soft text-pitch-strong"
    >
      <TrendingUp className="size-3.5 stroke-[2.5]" />
    </span>
  );
}

function TrendDownBadgeIcon() {
  return (
    <span
      aria-hidden="true"
      className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-fdr-4-soft text-danger"
    >
      <TrendingDown className="size-3.5 stroke-[2.5]" />
    </span>
  );
}

export function ExpectedGwRecapView({
  recap,
  locale,
  onClubMetricChange,
}: {
  recap: ExpectedGwRecap;
  locale: Locale;
  onClubMetricChange?: (metric: RecapClubMetric) => void;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.expectedData.recap;
  const teamCopy = dictionary.expectedData.teams;

  const [clubMetric, setClubMetric] = useState<RecapClubMetric>(ATTACK_METRIC);

  const handleClubMetricChange = (next: RecapClubMetric) => {
    setClubMetric(next);
    onClubMetricChange?.(next);
  };

  const sortedClubs = useMemo(() => {
    const list = [...recap.clubs];
    if (clubMetric === ATTACK_METRIC) {
      return list.sort((a, b) => {
        if (b.xg !== a.xg) return b.xg - a.xg;
        return b.goalsFor - a.goalsFor;
      });
    }
    return list.sort((a, b) => {
      if (a.xgc !== b.xgc) return a.xgc - b.xgc;
      return a.goalsAgainst - b.goalsAgainst;
    });
  }, [recap.clubs, clubMetric]);

  const maxClubVal = useMemo(() => {
    if (sortedClubs.length === 0) return 3;
    if (clubMetric === ATTACK_METRIC) {
      return Math.max(2.5, sortedClubs[0]!.xg * 1.06);
    }
    const worstXgc = sortedClubs[sortedClubs.length - 1]?.xgc ?? 2.5;
    return Math.max(2.5, worstXgc * 1.06);
  }, [sortedClubs, clubMetric]);

  /**
   * Responsive Broadcast Recap Card:
   * - Mobile (`< sm`): Crisp 3-band vertical stack (1-line Icon+Label -> Avatar+Name -> Full-width Stat Bar)
   *   so labels NEVER break into 3 awkward lines and numbers NEVER collide with names.
   * - Desktop (`sm+`): Balanced horizontal broadcast split (`[Avatar + Label/Name/Club]` | `[Large Stat Box + Unit]`)
   *   filling the full card width cleanly with zero empty dead space.
   */
  const renderPlayerCard = (opts: {
    key: string;
    label: string;
    icon: ReactNode;
    statTone: string;
    statNumberTone: string;
    highlight: ExpectedRecapPlayerHighlight | null;
    statValue: string | null;
    statUnit: string;
    spanFullMobile?: boolean;
  }) => {
    const {
      key,
      label,
      icon,
      statTone,
      statNumberTone,
      highlight,
      statValue,
      statUnit,
      spanFullMobile,
    } = opts;
    if (!highlight) return null;

    return (
      <Link
        key={key}
        href={localePath(
          locale,
          `/players?q=${encodeURIComponent(highlight.webName)}`
        )}
        className={cn(
          "exp-surface-card group flex justify-between gap-2.5 rounded-2xl p-3 transition-all hover:-translate-y-0.5 hover:shadow-md sm:flex-row sm:items-center sm:gap-3 sm:p-3.5",
          spanFullMobile
            ? "col-span-2 flex-row items-center gap-3 p-3.5 sm:col-span-1"
            : "flex-col"
        )}
      >
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          {/* Crisp Icon + Label (Never Clipped) */}
          <div className="flex items-center gap-1.5">
            {icon}
            <span className="font-sans text-xs font-bold leading-tight text-slate-600">
              {label}
            </span>
          </div>

          {/* Player Portrait + Full Name + Club */}
          <div className="flex min-w-0 items-center gap-2.5">
            <PlayerImage
              code={highlight.code}
              alt=""
              size={40}
              className={cn(
                "shrink-0 rounded-full ring-1 ring-slate-200",
                spanFullMobile ? "size-11 sm:size-11" : "size-10 sm:size-11"
              )}
            />
            <div className="min-w-0 flex-1">
              <div className="font-sans text-sm font-bold leading-snug text-navy-deep group-hover:text-sky-strong">
                {playerLabel(highlight, locale)}
              </div>
              <div className="mt-0.5 flex items-center gap-1 text-chip-gw font-semibold text-muted-foreground">
                <TeamBadge
                  code={highlight.team.code}
                  shortName={highlight.team.shortName}
                  className="size-3.5 shrink-0"
                />
                <span className="leading-tight">
                  {clubDisplayName(highlight.team, locale, dictionary)}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Dedicated Stat Readout Box (Compact Side Box on Full-Width Hero & Desktop, Clean Footer on 2-Col Mobile) */}
        {statValue ? (
          <div
            className={cn(
              "flex shrink-0 rounded-xl sm:min-w-22 sm:flex-col sm:items-center sm:justify-center sm:gap-0.5 sm:px-3 sm:py-2.5 sm:text-center",
              spanFullMobile
                ? "min-w-20 flex-col items-center justify-center gap-0.5 px-3.5 py-2.5 text-center"
                : "items-baseline justify-between gap-1.5 px-2.5 py-1.5",
              statTone
            )}
          >
            <span
              dir="ltr"
              className={cn(
                "font-sans font-black tabular-nums",
                spanFullMobile ? "text-xl" : "text-sm sm:text-xl",
                statNumberTone
              )}
            >
              {statValue}
            </span>
            <span className="font-sans text-chip-gw font-bold opacity-85">
              {statUnit}
            </span>
          </div>
        ) : null}
      </Link>
    );
  };

  const renderClubCard = (opts: {
    key: string;
    label: string;
    icon: ReactNode;
    statTone: string;
    statNumberTone: string;
    highlight: ExpectedRecapClubHighlight | null;
    statValue: string;
    statUnit: string;
  }) => {
    const {
      key,
      label,
      icon,
      statTone,
      statNumberTone,
      highlight,
      statValue,
      statUnit,
    } = opts;
    if (!highlight) return null;

    return (
      <div
        key={key}
        className="exp-surface-card flex flex-col justify-between gap-2.5 rounded-2xl p-3 sm:flex-row sm:items-center sm:gap-3 sm:p-3.5"
      >
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="flex items-center gap-1.5">
            {icon}
            <span className="font-sans text-xs font-bold leading-tight text-slate-600">
              {label}
            </span>
          </div>

          <div className="flex min-w-0 items-center gap-2.5">
            <TeamBadge
              code={highlight.team.code}
              shortName={highlight.team.shortName}
              className="size-9 shrink-0 sm:size-11"
            />
            <span className="font-sans text-sm font-bold leading-snug text-navy-deep">
              {clubDisplayName(highlight.team, locale, dictionary)}
            </span>
          </div>
        </div>

        <div
          className={cn(
            "flex shrink-0 items-baseline justify-between gap-1.5 rounded-xl px-2.5 py-1.5 sm:min-w-22 sm:flex-col sm:items-center sm:justify-center sm:gap-0.5 sm:px-3 sm:py-2.5 sm:text-center",
            statTone
          )}
        >
          <span
            dir="ltr"
            className={cn(
              "font-sans text-sm font-black tabular-nums sm:text-xl",
              statNumberTone
            )}
          >
            {statValue}
          </span>
          <span className="font-sans text-chip-gw font-bold opacity-85">
            {statUnit}
          </span>
        </div>
      </div>
    );
  };

  const isAttack = clubMetric === ATTACK_METRIC;

  const mostCaptainedDisplay =
    recap.mostCaptained?.value !== null &&
    recap.mostCaptained?.value !== undefined
      ? formatCompactCount(recap.mostCaptained.value)
      : null;
  const mostCaptainedUnit =
    recap.mostCaptained?.pct !== null && recap.mostCaptained?.pct !== undefined
      ? `${recap.mostCaptained.pct.toFixed(0)}% ${copy.unitCaptains}`
      : copy.unitCaptains;

  const mostBoughtDisplay =
    recap.mostBought?.value !== null && recap.mostBought?.value !== undefined
      ? `+${formatCompactCount(recap.mostBought.value)}`
      : null;

  return (
    <div className="exp-panel-enter space-y-5">
      {/* Recap Section Header + Official GW Average / High */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-sans text-lg font-extrabold text-navy-deep sm:text-xl">
            {format(copy.heading, { gw: recap.gameweekId })}
          </h2>
          <p className="text-xs text-muted-foreground sm:text-sm">
            {copy.subline}
          </p>
        </div>

        {recap.averageScore !== null || recap.highestScore !== null ? (
          <div className="flex items-center gap-2">
            {recap.averageScore !== null ? (
              <span className="rounded-xl border border-border bg-white px-3 py-1.5 font-sans text-xs font-extrabold tabular-nums text-navy-deep shadow-xs">
                {format(copy.avgPoints, { pts: recap.averageScore })}
              </span>
            ) : null}
            {recap.highestScore !== null ? (
              <span className="rounded-xl border border-pitch-strong/25 bg-pitch-soft px-3 py-1.5 font-sans text-xs font-extrabold tabular-nums text-pitch-strong">
                {format(copy.highPoints, { pts: recap.highestScore })}
              </span>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* 9-Card Gameweek Recap Overview — Crisp Broadcast Split on Desktop & Zero-Wrap Stack on Mobile */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3.5">
        {renderPlayerCard({
          key: "most-points",
          label: copy.mostPoints,
          icon: <DreamTeamStarBadge className="size-6 shrink-0" />,
          statTone: "bg-navy text-white",
          statNumberTone: "text-pitch",
          highlight: recap.mostPoints,
          statValue:
            recap.mostPoints?.value !== null &&
            recap.mostPoints?.value !== undefined
              ? String(recap.mostPoints.value)
              : null,
          statUnit: copy.unitPts,
          spanFullMobile: true,
        })}

        {renderPlayerCard({
          key: "most-captained",
          label: copy.mostCaptained,
          icon: <CaptainBadgeIcon />,
          statTone: "bg-slate-100 text-navy-deep",
          statNumberTone: "text-navy-deep",
          highlight: recap.mostCaptained,
          statValue: mostCaptainedDisplay,
          statUnit: mostCaptainedUnit,
        })}

        {renderPlayerCard({
          key: "most-bought",
          label: copy.mostBought,
          icon: <TransferInIcon />,
          statTone: "bg-pitch-soft text-pitch-strong",
          statNumberTone: "text-pitch-strong",
          highlight: recap.mostBought,
          statValue: mostBoughtDisplay,
          statUnit: copy.unitBought,
        })}

        {renderPlayerCard({
          key: "most-xg",
          label: copy.mostXg,
          icon: <TargetXgIcon />,
          statTone: "bg-sky-soft text-sky-strong",
          statNumberTone: "text-sky-strong",
          highlight: recap.mostXg,
          statValue:
            recap.mostXg?.value !== null && recap.mostXg?.value !== undefined
              ? recap.mostXg.value.toFixed(2)
              : null,
          statUnit: copy.unitXg,
        })}

        {renderClubCard({
          key: "best-attack",
          label: copy.bestAttack,
          icon: <AttackSparkIcon />,
          statTone: "bg-pitch-soft text-pitch-strong",
          statNumberTone: "text-pitch-strong",
          highlight: recap.bestAttack,
          statValue: recap.bestAttack ? recap.bestAttack.value.toFixed(2) : "",
          statUnit: copy.unitXg,
        })}

        {renderPlayerCard({
          key: "xg-over",
          label: copy.xgOverperformer,
          icon: <TrendUpBadgeIcon />,
          statTone: "bg-pitch-soft text-pitch-strong",
          statNumberTone: "text-pitch-strong",
          highlight: recap.xgOverperformer,
          statValue:
            recap.xgOverperformer?.value !== null &&
            recap.xgOverperformer?.value !== undefined
              ? `+${recap.xgOverperformer.value.toFixed(2)}`
              : null,
          statUnit: copy.unitDelta,
        })}

        {renderPlayerCard({
          key: "most-xa",
          label: copy.mostXa,
          icon: <AssistRedBadgeIcon />,
          statTone: "bg-fdr-4-soft text-danger",
          statNumberTone: "text-danger",
          highlight: recap.mostXa,
          statValue:
            recap.mostXa?.value !== null && recap.mostXa?.value !== undefined
              ? recap.mostXa.value.toFixed(2)
              : null,
          statUnit: copy.unitXa,
        })}

        {renderClubCard({
          key: "best-defence",
          label: copy.bestDefence,
          icon: <DefenceShieldIcon />,
          statTone: "bg-sky-soft text-sky-strong",
          statNumberTone: "text-sky-strong",
          highlight: recap.bestDefence,
          statValue: recap.bestDefence ? recap.bestDefence.value.toFixed(2) : "",
          statUnit: copy.unitXgc,
        })}

        {renderPlayerCard({
          key: "xg-under",
          label: copy.xgUnderperformer,
          icon: <TrendDownBadgeIcon />,
          statTone: "bg-fdr-4-soft text-danger",
          statNumberTone: "text-danger",
          highlight: recap.xgUnderperformer,
          statValue:
            recap.xgUnderperformer?.value !== null &&
            recap.xgUnderperformer?.value !== undefined
              ? recap.xgUnderperformer.value.toFixed(2)
              : null,
          statUnit: copy.unitDelta,
        })}
      </div>

      {/* Actual Club xG & xGC Table — Dedicated Desktop Match Column + Official FDR Colors */}
      {sortedClubs.length > 0 ? (
        <section className="space-y-3">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <h3 className="font-sans text-base font-extrabold text-navy-deep">
              {copy.clubChartTitle}
            </h3>

            <div className="fdr-toolbar-card rounded-xl p-1 sm:inline-block">
              <div
                role="tablist"
                aria-label={copy.clubChartTitle}
                className="fdr-segmented-track grid grid-cols-2 gap-1 rounded-lg p-1 sm:inline-flex"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={isAttack}
                  onClick={() => handleClubMetricChange(ATTACK_METRIC)}
                  className={cn(
                    "min-h-8 cursor-pointer rounded-md px-3.5 py-1.5 text-xs font-extrabold whitespace-nowrap transition-all",
                    isAttack
                      ? "bg-navy text-white shadow-xs"
                      : "text-navy/75 hover:bg-white/80 hover:text-navy"
                  )}
                >
                  {copy.metricAttack}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={!isAttack}
                  onClick={() => handleClubMetricChange(DEFENCE_METRIC)}
                  className={cn(
                    "min-h-8 cursor-pointer rounded-md px-3.5 py-1.5 text-xs font-extrabold whitespace-nowrap transition-all",
                    !isAttack
                      ? "bg-navy text-white shadow-xs"
                      : "text-navy/75 hover:bg-white/80 hover:text-navy"
                  )}
                >
                  {copy.metricDefence}
                </button>
              </div>
            </div>
          </div>

          <div className="exp-surface-card overflow-hidden rounded-2xl">
            <div className="grid grid-cols-12 items-center gap-2 border-b border-border bg-slate-50/90 px-3 py-2.5 text-xs font-bold text-slate-600 sm:px-5">
              <div className="col-span-7 sm:col-span-3">{copy.colClub}</div>
              <div className="hidden sm:col-span-2 sm:block">
                {copy.colMatch}
              </div>
              <div className="col-span-5 sm:col-span-4">
                {isAttack ? copy.colXg : copy.colXgc}
              </div>
              <div className="hidden text-end sm:col-span-3 sm:grid sm:grid-cols-2 sm:gap-2">
                <span>{isAttack ? copy.colGoals : copy.colConceded}</span>
                <span>{isAttack ? copy.colXgc : copy.colXg}</span>
              </div>
            </div>

            <ul className="divide-y divide-border/70">
              {sortedClubs.map((row, index) => {
                const val = isAttack ? row.xg : row.xgc;
                const widthPct = Math.min(
                  100,
                  Math.max(6, Math.round((val / maxClubVal) * 100))
                );
                const barCls = isAttack
                  ? val >= 2.0
                    ? "exp-bar-elite"
                    : val >= 1.3
                      ? "exp-bar-strong"
                      : "exp-bar-low"
                  : val <= 0.8
                    ? "exp-bar-elite"
                    : val <= 1.35
                      ? "exp-bar-strong"
                      : "exp-bar-mid";
                const rankClass =
                  index === 0
                    ? "bg-pitch-soft text-pitch-strong"
                    : index < 3
                      ? "bg-navy/10 text-navy"
                      : "text-muted-foreground";

                return (
                  <li
                    key={row.team.id}
                    className="grid grid-cols-12 items-center gap-2 px-3 py-2.5 transition-colors hover:bg-slate-50/80 sm:px-5"
                  >
                    {/* Club Column (Mobile includes FDR Opponent + Score chip underneath) */}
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
                        <div className="font-sans text-xs font-bold leading-snug text-navy-deep sm:text-sm">
                          {clubDisplayName(row.team, locale, dictionary)}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1 sm:hidden">
                          {row.fixtures.map((fx) => (
                            <span
                              key={fx.fixtureId}
                              dir="ltr"
                              className="inline-flex items-center gap-1"
                            >
                              <span
                                className={cn(
                                  "shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 font-sans text-chip-gw font-extrabold",
                                  fdrChipClass(fx.difficulty)
                                )}
                              >
                                {fx.opponent.shortName} (
                                {fx.isHome
                                  ? teamCopy.homeShort
                                  : teamCopy.awayShort}
                                )
                              </span>
                              <span className="shrink-0 whitespace-nowrap rounded bg-slate-100 px-1.5 py-0.5 font-sans text-chip-gw font-extrabold tabular-nums text-navy-deep">
                                {fx.goalsFor}–{fx.goalsAgainst}
                              </span>
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Dedicated Desktop Match Column (FDR Opponent + Score Pill) */}
                    <div className="hidden flex-wrap items-center gap-1.5 sm:col-span-2 sm:flex">
                      {row.fixtures.map((fx) => (
                        <span
                          key={fx.fixtureId}
                          dir="ltr"
                          className="inline-flex items-center gap-1.5"
                        >
                          <span
                            className={cn(
                              "shrink-0 whitespace-nowrap rounded px-2 py-0.5 font-sans text-xs font-extrabold",
                              fdrChipClass(fx.difficulty)
                            )}
                          >
                            {fx.opponent.shortName} (
                            {fx.isHome
                              ? teamCopy.homeShort
                              : teamCopy.awayShort}
                            )
                          </span>
                          <span className="shrink-0 whitespace-nowrap rounded bg-slate-100 px-1.5 py-0.5 font-sans text-xs font-extrabold tabular-nums text-navy-deep">
                            {fx.goalsFor}–{fx.goalsAgainst}
                          </span>
                        </span>
                      ))}
                    </div>

                    {/* Bar + Primary Value */}
                    <div className="col-span-5 flex items-center gap-2 sm:col-span-4 sm:gap-3">
                      <div className="exp-bar-track flex-1">
                        <div
                          className={cn("exp-bar-fill", barCls)}
                          style={{ width: `${widthPct}%` }}
                        />
                      </div>
                      <span className="w-10 shrink-0 text-end font-sans text-sm font-black tabular-nums text-navy-deep sm:w-12 sm:text-base">
                        {val.toFixed(2)}
                      </span>
                    </div>

                    {/* Desktop Secondary Reference Columns (Goals/Conceded + Complementary xGC/xG) */}
                    <div className="hidden text-end font-sans text-xs font-extrabold tabular-nums text-slate-700 sm:col-span-3 sm:grid sm:grid-cols-2 sm:gap-2 sm:text-sm">
                      <span>{isAttack ? row.goalsFor : row.goalsAgainst}</span>
                      <span className="text-slate-500">
                        {(isAttack ? row.xgc : row.xg).toFixed(2)}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        </section>
      ) : null}
    </div>
  );
}
