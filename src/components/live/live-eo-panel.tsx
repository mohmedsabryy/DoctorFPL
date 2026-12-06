"use client";

import { useState } from "react";
import Link from "next/link";
import { ShieldAlert, TrendingUp, Clock } from "lucide-react";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary, type Dictionary } from "@/i18n/dictionaries";
import type { EoBreakdownResult, EoPlayerImpactRow } from "@/lib/live-scoring";
import { cn } from "@/lib/utils";

function EoImpactCardRow({
  row,
  tone,
  locale,
  copy,
}: {
  row: EoPlayerImpactRow;
  tone: "booster" | "threat" | "upcoming";
  locale: Locale;
  copy: Dictionary["live"];
}) {
  const signedImpact =
    row.netImpactPoints > 0
      ? `+${row.netImpactPoints.toFixed(1)}`
      : row.netImpactPoints.toFixed(1);

  return (
    <Link
      href={`${localePath(locale, "/players")}?player=${row.player.id}`}
      className="flex items-center justify-between gap-3 px-3.5 py-2.5 transition-colors hover:bg-slate-50/90"
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <div className="relative flex size-[var(--live-eo-avatar)] shrink-0 items-end justify-center overflow-hidden rounded-full border border-slate-200 bg-slate-100">
          <PlayerImage
            code={row.player.code}
            alt={row.player.webName}
            size={110}
            className="size-full object-cover object-top"
          />
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <TeamBadge
              code={row.player.teamCode}
              shortName={row.player.teamShort}
              className="size-4 shrink-0"
            />
            <span
              dir="ltr"
              className="text-[length:var(--text-live-player-name)] font-extrabold text-navy sm:text-xs"
            >
              {row.player.webName}
            </span>
            {row.hasInPlayFixture ? (
              <span className="rounded-full bg-pitch/20 px-1.5 py-0.5 text-[length:var(--text-badge-micro)] font-extrabold text-pitch-strong">
                {copy.badgeLiveMatch}
              </span>
            ) : null}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-micro text-muted-foreground tabular-nums">
            <span className="font-semibold text-slate-700">
              {row.userMultiplier > 0
                ? format(copy.eoYourMult, { mult: row.userMultiplier })
                : copy.eoUnowned}
            </span>
            <span>·</span>
            <span dir="ltr">
              {format(copy.eoStatLine, {
                eo: row.eoPercent.toFixed(1),
                own: row.ownershipPercent.toFixed(1),
              })}
            </span>
          </div>
        </div>
      </div>

      <div className="flex shrink-0 flex-col items-end gap-0.5 text-end tabular-nums">
        {tone === "upcoming" ? (
          <span
            dir="ltr"
            className="rounded-lg bg-slate-100 px-2 py-1 text-xs font-extrabold text-navy"
          >
            {format(copy.eoBadgeShort, { eo: row.eoPercent.toFixed(0) })}
          </span>
        ) : (
          <span
            dir="ltr"
            className={cn(
              "rounded-lg px-2 py-0.5 text-xs font-extrabold",
              tone === "booster"
                ? "live-arrow-up-light"
                : "live-arrow-down-light"
            )}
          >
            {signedImpact}
          </span>
        )}
        <span className="text-micro font-semibold text-muted-foreground">
          {tone === "upcoming"
            ? row.fixtures
                .filter((f) => !f.finished)
                .map(
                  (f) =>
                    `${f.opponentShort}(${f.isHome ? copy.venueHomeShort : copy.venueAwayShort})`
                )
                .join(", ")
            : format(copy.eoPtsLabel, { pts: row.livePoints })}
        </span>
      </div>
    </Link>
  );
}

export function LiveEoPanel({
  eoNearRank,
  eoTop10k,
  locale,
}: {
  eoNearRank: EoBreakdownResult;
  eoTop10k: EoBreakdownResult;
  locale: Locale;
}) {
  const copy = getDictionary(locale).live;
  const [tier, setTier] = useState<"near" | "top10k">("near");

  const active = tier === "near" ? eoNearRank : eoTop10k;

  return (
    <div className="space-y-4">
      {/* Tier Selector Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-3.5 py-2.5 shadow-2xs">
        <span className="text-xs font-bold text-slate-600">
          {copy.eoTierLabel}
        </span>
        <div className="inline-flex items-center rounded-xl bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setTier("near")}
            className={cn(
              "h-8 cursor-pointer rounded-lg px-3 text-xs font-bold transition-colors",
              tier === "near"
                ? "bg-navy text-white shadow-2xs"
                : "text-slate-600 hover:text-navy"
            )}
          >
            {copy.eoTierNear}
          </button>
          <button
            type="button"
            onClick={() => setTier("top10k")}
            className={cn(
              "h-8 cursor-pointer rounded-lg px-3 text-xs font-bold transition-colors",
              tier === "top10k"
                ? "bg-navy text-white shadow-2xs"
                : "text-slate-600 hover:text-navy"
            )}
          >
            {copy.eoTierTop10k}
          </button>
        </div>
      </div>

      {/* 2-Column Boosters vs Threats */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Boosters */}
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="flex items-center gap-2.5 border-b border-slate-100 bg-pitch-soft/65 px-4 py-3">
            <TrendingUp
              aria-hidden="true"
              className="size-4 shrink-0 text-pitch-strong"
            />
            <div>
              <h3 className="text-sm font-extrabold text-navy">
                {copy.eoBoostersTitle}
              </h3>
              <p className="text-micro text-slate-600">
                {copy.eoBoostersSubtitle}
              </p>
            </div>
          </div>

          {active.boosters.length === 0 ? (
            <p className="px-4 py-8 text-center text-xs font-medium text-muted-foreground">
              {copy.eoBoostersEmpty}
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {active.boosters.slice(0, 10).map((row) => (
                <EoImpactCardRow
                  key={row.player.id}
                  row={row}
                  tone="booster"
                  locale={locale}
                  copy={copy}
                />
              ))}
            </div>
          )}
        </section>

        {/* Threats */}
        <div className="space-y-4">
          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
            <div className="flex items-center gap-2.5 border-b border-slate-100 bg-danger/8 px-4 py-3">
              <ShieldAlert
                aria-hidden="true"
                className="size-4 shrink-0 text-danger"
              />
              <div>
                <h3 className="text-sm font-extrabold text-navy">
                  {copy.eoThreatsTitle}
                </h3>
                <p className="text-micro text-slate-600">
                  {copy.eoThreatsSubtitle}
                </p>
              </div>
            </div>

            {active.threatsScored.length === 0 ? (
              <p className="px-4 py-8 text-center text-xs font-medium text-muted-foreground">
                {copy.eoThreatsEmpty}
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {active.threatsScored.slice(0, 10).map((row) => (
                  <EoImpactCardRow
                    key={row.player.id}
                    row={row}
                    tone="threat"
                    locale={locale}
                    copy={copy}
                  />
                ))}
              </div>
            )}
          </section>

          {active.threatsRemaining.length > 0 ? (
            <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
              <div className="flex items-center gap-2.5 border-b border-slate-100 bg-slate-50 px-4 py-3">
                <Clock
                  aria-hidden="true"
                  className="size-4 shrink-0 text-navy"
                />
                <div>
                  <h3 className="text-sm font-extrabold text-navy">
                    {copy.eoUpcomingThreatsTitle}
                  </h3>
                  <p className="text-micro text-slate-600">
                    {copy.eoUpcomingThreatsSubtitle}
                  </p>
                </div>
              </div>
              <div className="divide-y divide-slate-100">
                {active.threatsRemaining.slice(0, 8).map((row) => (
                  <EoImpactCardRow
                    key={row.player.id}
                    row={row}
                    tone="upcoming"
                    locale={locale}
                    copy={copy}
                  />
                ))}
              </div>
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}
