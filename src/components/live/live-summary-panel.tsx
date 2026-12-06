"use client";

import Link from "next/link";
import { Award, ShieldAlert, TrendingDown, TrendingUp } from "lucide-react";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary, type Dictionary } from "@/i18n/dictionaries";
import type { SpotlightImpactCard } from "@/lib/live-scoring";
import type { LiveManagerDashboardData } from "@/server/services/live-rank";
import { cn } from "@/lib/utils";
import { LiveEoPanel } from "./live-eo-panel";

function ImpactSpotlightRowCard({
  kind,
  title,
  card,
  locale,
  copy,
}: {
  kind: "gain" | "low" | "hurt";
  title: string;
  card: SpotlightImpactCard | null;
  locale: Locale;
  copy: Dictionary["live"];
}) {
  if (!card) return null;

  const shellClass =
    kind === "gain"
      ? "live-star-card"
      : kind === "hurt"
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
        "flex items-center justify-between gap-3 rounded-2xl p-3 transition-transform hover:-translate-y-0.5",
        shellClass
      )}
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <div className="relative flex size-11 shrink-0 items-end justify-center overflow-hidden rounded-xl bg-navy-deep/95">
          <PlayerImage
            code={card.player.code}
            alt={card.player.webName}
            size={110}
            className="size-full object-contain object-bottom pt-0.5"
          />
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-1 text-[length:var(--text-live-tile-label)] font-extrabold uppercase">
            {kind === "gain" ? (
              <TrendingUp aria-hidden="true" className="size-3 text-pitch-strong" />
            ) : kind === "hurt" ? (
              <ShieldAlert aria-hidden="true" className="size-3 text-danger" />
            ) : (
              <TrendingDown aria-hidden="true" className="size-3 text-slate-500" />
            )}
            <span
              className={cn(
                kind === "gain"
                  ? "text-pitch-strong"
                  : kind === "hurt"
                    ? "text-danger"
                    : "text-slate-600"
              )}
            >
              {title}
            </span>
          </div>

          <div className="mt-0.5 flex items-center gap-1.5">
            <TeamBadge
              code={card.player.teamCode}
              shortName={card.player.teamShort}
              className="size-3.5 shrink-0"
            />
            {/* Full Unclipped Player Name! */}
            <span
              dir="ltr"
              className="text-xs font-extrabold text-navy sm:text-sm"
            >
              {card.player.webName}
            </span>
          </div>
        </div>
      </div>

      <div className="flex shrink-0 flex-col items-end text-end tabular-nums">
        <span dir="ltr" className="text-sm font-black text-navy">
          {format(copy.eoPtsLabel, { pts: card.rawPoints })}
        </span>
        <span
          dir="ltr"
          className={cn(
            "mt-0.5 text-micro font-extrabold",
            card.netImpactPoints >= 0 ? "text-pitch-strong" : "text-danger"
          )}
        >
          {impactStr}
        </span>
      </div>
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
  const { rank } = data;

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
    { label: copy.capYou, val: cap.yourCaptainPoints, barClass: "bg-pitch" },
    { label: copy.capNear, val: cap.nearRankAvg, barClass: "bg-sky" },
    { label: copy.capTop10k, val: cap.top10kAvg, barClass: "bg-navy" },
    { label: copy.capElite, val: cap.eliteAvg, barClass: "bg-gold" },
    {
      label: copy.capOverall,
      val: cap.overallAvg,
      barClass: "bg-fpl-violet",
    },
  ];

  return (
    <div className="space-y-4">
      {/* Unclipped 3-Card Spotlight + Captain Comparison */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 lg:col-span-7">
          <ImpactSpotlightRowCard
            kind="gain"
            title={copy.spotlightTopGain}
            card={rank.starPlayer}
            locale={locale}
            copy={copy}
          />
          <ImpactSpotlightRowCard
            kind="low"
            title={copy.spotlightLowestStarter}
            card={rank.flopPlayer}
            locale={locale}
            copy={copy}
          />
          <ImpactSpotlightRowCard
            kind="hurt"
            title={copy.spotlightBiggestHurt}
            card={rank.killerPlayer}
            locale={locale}
            copy={copy}
          />
        </div>

        {/* Captain vs Tiers */}
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs lg:col-span-5">
          <div className="mb-2.5 flex items-center gap-2">
            <Award aria-hidden="true" className="size-4 text-pitch-strong" />
            <h3 className="text-xs font-extrabold text-navy">
              {copy.captainSectionTitle}
            </h3>
          </div>

          <div className="flex items-center gap-3">
            <div className="flex w-16 shrink-0 flex-col items-center text-center">
              <div className="relative flex size-12 items-end justify-center overflow-hidden rounded-xl bg-navy-deep">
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
                className="mt-1 text-[length:var(--text-live-player-name)] font-extrabold text-navy"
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

            <div className="min-w-0 flex-1 space-y-1.5">
              {capBars.map((row) => {
                const widthPct = Math.max(
                  6,
                  Math.min(100, Math.round((row.val / maxCapVal) * 100))
                );
                return (
                  <div
                    key={row.label}
                    className="grid grid-cols-12 items-center gap-1.5 text-micro tabular-nums"
                  >
                    <span className="col-span-4 font-semibold text-slate-600">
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
      </div>

      {/* Detailed Boosters & Rival Threats */}
      <LiveEoPanel
        eoNearRank={rank.eoNearRank}
        eoTop10k={rank.eoTop10k}
        locale={locale}
      />
    </div>
  );
}
