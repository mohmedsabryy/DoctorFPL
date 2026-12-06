"use client";

import Link from "next/link";
import { Award, ShieldAlert, Star, Target, TrendingDown } from "lucide-react";
import { PlayerImage } from "@/components/player-image";
import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary, type Dictionary } from "@/i18n/dictionaries";
import type { SpotlightImpactCard } from "@/lib/live-scoring";
import type { LiveManagerDashboardData } from "@/server/services/live-rank";
import { cn } from "@/lib/utils";

const numFmt = new Intl.NumberFormat("en-US");

function CompactMetricTile({
  label,
  value,
  tone = "default",
}: {
  label: string;
  value: string;
  tone?: "default" | "up" | "down";
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-xl border px-2 py-2.5 text-center tabular-nums",
        tone === "up"
          ? "live-arrow-up-light"
          : tone === "down"
            ? "live-arrow-down-light"
            : "border-slate-200/90 bg-slate-50/75 text-navy"
      )}
    >
      <span className="max-w-full truncate text-[length:var(--text-live-tile-label)] font-bold tracking-wide text-slate-500 uppercase">
        {label}
      </span>
      <span
        dir="ltr"
        className={cn(
          "mt-0.5 max-w-full truncate text-[length:var(--text-live-tile-val)] leading-tight font-extrabold sm:text-lg",
          tone === "up"
            ? "text-pitch-strong"
            : tone === "down"
              ? "text-danger"
              : "text-navy"
        )}
      >
        {value}
      </span>
    </div>
  );
}

function SpotlightTrioCard({
  kind,
  title,
  card,
  locale,
  copy,
}: {
  kind: "star" | "flop" | "killer";
  title: string;
  card: SpotlightImpactCard | null;
  locale: Locale;
  copy: Dictionary["live"];
}) {
  if (!card) return null;

  const shellClass =
    kind === "star"
      ? "live-star-card"
      : kind === "killer"
        ? "live-killer-card"
        : "live-flop-card";

  const impactStr =
    card.netImpactPoints >= 0
      ? format(copy.gainLabel, { pts: card.netImpactPoints.toFixed(1) })
      : format(copy.lossLabel, { pts: card.netImpactPoints.toFixed(1) });

  return (
    <Link
      href={`${localePath(locale, "/players")}?player=${card.player.id}`}
      className={cn(
        "flex flex-col items-center justify-between rounded-2xl p-2.5 text-center transition-transform hover:-translate-y-0.5",
        shellClass
      )}
    >
      <div className="flex items-center gap-1 text-[length:var(--text-live-tile-label)] font-black tracking-wide uppercase">
        {kind === "star" ? (
          <Star aria-hidden="true" className="size-3 text-gold-strong" />
        ) : kind === "killer" ? (
          <ShieldAlert aria-hidden="true" className="size-3 text-danger" />
        ) : (
          <TrendingDown aria-hidden="true" className="size-3 text-slate-500" />
        )}
        <span
          className={cn(
            kind === "star"
              ? "text-gold-strong"
              : kind === "killer"
                ? "text-danger"
                : "text-slate-600"
          )}
        >
          {title}
        </span>
      </div>

      <div className="relative my-1.5 flex h-12 w-12 items-end justify-center overflow-hidden rounded-xl bg-navy-deep/90">
        <PlayerImage
          code={card.player.code}
          alt={card.player.webName}
          size={110}
          className="size-full object-contain object-bottom pt-0.5"
        />
      </div>

      <span
        dir="ltr"
        className="w-full truncate rounded-md bg-white/80 px-1.5 py-0.5 text-xs font-extrabold text-navy"
      >
        {card.player.webName}
      </span>

      <span
        dir="ltr"
        className="mt-1 text-base leading-none font-black text-navy tabular-nums"
      >
        {card.rawPoints}
      </span>

      <span
        dir="ltr"
        className={cn(
          "mt-1 max-w-full truncate text-[length:var(--text-badge-micro)] font-extrabold tabular-nums sm:text-micro",
          card.netImpactPoints >= 0 ? "text-pitch-strong" : "text-danger"
        )}
      >
        {impactStr}
      </span>
    </Link>
  );
}

export function LiveSummaryPanel({
  data,
  locale,
}: {
  data: LiveManagerDashboardData;
  locale: Locale;
}) {
  const copy = getDictionary(locale).live;
  const { squad, rank } = data;

  const signedSafety =
    rank.safetyDelta > 0 ? `+${rank.safetyDelta}` : `${rank.safetyDelta}`;
  const signedRankDelta =
    rank.rankDelta !== null
      ? rank.rankDelta > 0
        ? `+${numFmt.format(rank.rankDelta)}`
        : numFmt.format(rank.rankDelta)
      : "0";
  const changePctText =
    rank.rankDeltaPercent !== null
      ? `${rank.rankDeltaPercent > 0 ? "+" : ""}${rank.rankDeltaPercent}%`
      : "0%";

  // Captain bars max scale
  const cap = rank.captainComparison;
  const maxCapVal = Math.max(
    10,
    cap.yourCaptainPoints,
    cap.nearRankAvg,
    cap.top10kAvg,
    cap.eliteAvg,
    cap.overallAvg
  );

  const capBars = [
    {
      label: copy.capYou,
      val: cap.yourCaptainPoints,
      barClass: "bg-pitch",
    },
    {
      label: copy.capNear,
      val: cap.nearRankAvg,
      barClass: "bg-sky",
    },
    {
      label: copy.capTop10k,
      val: cap.top10kAvg,
      barClass: "bg-navy",
    },
    {
      label: copy.capElite,
      val: cap.eliteAvg,
      barClass: "bg-gold",
    },
    {
      label: copy.capOverall,
      val: cap.overallAvg,
      barClass: "bg-fpl-violet",
    },
  ];

  // Select 4 most relevant milestones around the manager's rank
  const relevantMilestones = (() => {
    if (rank.milestones.length <= 4) return rank.milestones;
    const unreached = rank.milestones.filter((m) => m.pointsAway > 0);
    const reached = rank.milestones.filter((m) => m.pointsAway === 0);
    const picked = [
      ...unreached.slice(-3),
      ...(reached.length > 0 ? [reached[0]!] : []),
    ];
    if (picked.length < 4) {
      for (const m of rank.milestones) {
        if (!picked.some((p) => p.key === m.key) && picked.length < 4) {
          picked.push(m);
        }
      }
    }
    return picked.sort((a, b) => a.targetRank - b.targetRank);
  })();

  return (
    <div className="space-y-4">
      {/* Section 1: Compact Points & Rank Grids (Zero Oversized Text!) */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {/* Points Block */}
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs">
          <p className="mb-2.5 text-xs font-extrabold text-navy tabular-nums">
            {format(copy.pointsVsSafetyHeading, { pts: signedSafety })}
          </p>
          <div className="grid grid-cols-3 gap-2">
            <CompactMetricTile
              label={copy.tileGwLive}
              value={String(squad.netGwPoints)}
            />
            <CompactMetricTile
              label={copy.tileTotal}
              value={numFmt.format(squad.liveTotalPoints)}
            />
            <CompactMetricTile
              label={copy.tileBench}
              value={String(squad.benchPoints)}
            />
            <CompactMetricTile
              label={copy.tileSafety}
              value={String(rank.safetyScore)}
            />
            <CompactMetricTile
              label={copy.tileTemplate}
              value={`${rank.templateRating}%`}
            />
            <CompactMetricTile
              label={
                squad.inPlayScoringSlots > 0
                  ? copy.tileInPlay
                  : copy.tileToPlay
              }
              value={
                squad.inPlayScoringSlots > 0
                  ? String(squad.inPlayScoringSlots)
                  : String(squad.toPlayScoringSlots)
              }
            />
          </div>
        </div>

        {/* Ranks Block */}
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs">
          <p className="mb-2.5 text-xs font-extrabold text-navy tabular-nums">
            {format(copy.ranksMovedHeading, { delta: signedRankDelta })}
          </p>
          <div className="grid grid-cols-3 gap-2">
            <CompactMetricTile
              label={copy.tilePreSubs}
              value={numFmt.format(rank.preSubsRank)}
            />
            <CompactMetricTile
              label={copy.tileOldRank}
              value={
                rank.preGwRank ? numFmt.format(rank.preGwRank) : "–"
              }
            />
            <CompactMetricTile
              label={copy.tileChangePct}
              value={changePctText}
              tone={
                (rank.rankDelta ?? 0) > 0
                  ? "up"
                  : (rank.rankDelta ?? 0) < 0
                    ? "down"
                    : "default"
              }
            />
            <CompactMetricTile
              label={copy.tilePostSubs}
              value={numFmt.format(rank.postSubsRank)}
            />
            <CompactMetricTile
              label={copy.tileGwRank}
              value={rank.gwRank ? numFmt.format(rank.gwRank) : "–"}
            />
            <CompactMetricTile
              label={copy.tileRankPct}
              value={format(copy.topPercentBadge, {
                pct: rank.overallRankPercent,
              })}
            />
          </div>
        </div>
      </div>

      {/* Section 2: Star · Flop · Killer Spotlight Trio */}
      {rank.starPlayer || rank.flopPlayer || rank.killerPlayer ? (
        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          <SpotlightTrioCard
            kind="star"
            title={copy.starTitle}
            card={rank.starPlayer}
            locale={locale}
            copy={copy}
          />
          <SpotlightTrioCard
            kind="flop"
            title={copy.flopTitle}
            card={rank.flopPlayer}
            locale={locale}
            copy={copy}
          />
          <SpotlightTrioCard
            kind="killer"
            title={copy.killerTitle}
            card={rank.killerPlayer}
            locale={locale}
            copy={copy}
          />
        </div>
      ) : null}

      {/* Section 3: Captain Comparison + Rank Milestones */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {/* Captain vs Tier Averages */}
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs">
          <div className="mb-3 flex items-center gap-2">
            <Award aria-hidden="true" className="size-4 text-pitch-strong" />
            <h3 className="text-xs font-extrabold text-navy sm:text-sm">
              {copy.captainSectionTitle}
            </h3>
          </div>

          <div className="flex items-center gap-3.5">
            {/* Captain Avatar */}
            <div className="flex w-20 shrink-0 flex-col items-center text-center">
              <div className="relative flex size-13 items-end justify-center overflow-hidden rounded-xl bg-navy-deep">
                {cap.yourCaptainCode ? (
                  <PlayerImage
                    code={cap.yourCaptainCode}
                    alt={cap.yourCaptainName ?? ""}
                    size={110}
                    className="size-full object-contain object-bottom pt-0.5"
                  />
                ) : null}
              </div>
              <span
                dir="ltr"
                className="mt-1 max-w-full truncate text-xs font-extrabold text-navy"
              >
                {cap.yourCaptainName ?? "–"}
              </span>
              <span
                dir="ltr"
                className="text-micro font-bold text-pitch-strong tabular-nums"
              >
                {format(copy.eoPtsLabel, { pts: cap.yourCaptainPoints })}
              </span>
            </div>

            {/* Bars */}
            <div className="min-w-0 flex-1 space-y-2">
              {capBars.map((row) => {
                const widthPct = Math.max(
                  6,
                  Math.min(100, Math.round((row.val / maxCapVal) * 100))
                );
                return (
                  <div
                    key={row.label}
                    className="grid grid-cols-12 items-center gap-2 text-micro tabular-nums"
                  >
                    <span className="col-span-4 truncate font-semibold text-slate-600">
                      {row.label}
                    </span>
                    <div className="col-span-6 h-2 overflow-hidden rounded-full bg-slate-100">
                      <div
                        className={cn("h-full rounded-full", row.barClass)}
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                    <span
                      dir="ltr"
                      className="col-span-2 text-end font-extrabold text-navy"
                    >
                      {row.val}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Rank Milestones */}
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs">
          <div className="mb-3 flex items-center gap-2">
            <Target aria-hidden="true" className="size-4 text-navy" />
            <h3 className="text-xs font-extrabold text-navy sm:text-sm">
              {copy.milestonesTitle}
            </h3>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {relevantMilestones.map((m) => (
              <div
                key={m.key}
                className="flex items-center justify-between rounded-xl border border-slate-200/90 bg-slate-50/75 px-3 py-2.5 tabular-nums"
              >
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-navy uppercase">
                    {format(copy.milestoneTopLabel, {
                      tier: m.key.toUpperCase(),
                    })}
                  </p>
                  <p dir="ltr" className="text-micro font-medium text-slate-500">
                    {format(copy.eoPtsLabel, { pts: m.requiredScore })}
                  </p>
                </div>
                <span
                  className={cn(
                    "shrink-0 rounded-lg px-2 py-1 text-micro font-extrabold",
                    m.pointsAway === 0
                      ? "live-arrow-up-light"
                      : "bg-white text-navy shadow-2xs"
                  )}
                >
                  {m.pointsAway === 0
                    ? copy.milestoneReached
                    : format(copy.milestoneOffPts, { pts: m.pointsAway })}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
