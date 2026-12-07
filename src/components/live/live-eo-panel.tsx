"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Award,
  Building2,
  CheckCircle2,
  Clock,
  Layers,
  ShieldAlert,
  TrendingUp,
  Users,
} from "lucide-react";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary, type Dictionary } from "@/i18n/dictionaries";
import type { ClubRankImpactRow, EoPlayerImpactRow } from "@/lib/live-scoring";
import type { LiveRankIntelligence } from "@/server/services/live-rank";
import { cn } from "@/lib/utils";
import { LiveClubImpactCard } from "./live-club-impact";
import { formatCompactRankPlaces, formatPointsText } from "./live-format";
import { LivePitchView } from "./live-pitch-view";

function describeHumanOwnership(
  row: EoPlayerImpactRow,
  copy: Dictionary["live"]
): string {
  const own = Math.round(row.ownershipPercent);
  const cap = Math.round(row.captainPercent);

  if (row.userMultiplier >= 2) {
    return format(copy.eoHumanCaptain, { cap });
  }
  if (row.userMultiplier === 1) {
    if (row.eoPercent > 100 && cap >= 10) {
      return format(copy.eoHumanOwnedNoCap, { cap });
    }
    return format(copy.eoHumanOwnedDiff, { own });
  }
  if (cap >= 10) {
    return format(copy.eoHumanUnownedCap, { own, cap });
  }
  return format(copy.eoHumanUnowned, { own });
}

function EoImpactCardRow({
  row,
  tone,
  locale,
  copy,
}: {
  row: EoPlayerImpactRow;
  tone: "booster" | "threat" | "upcoming" | "blank";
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
      className="flex items-center justify-between gap-2.5 px-3 py-2.5 transition-colors hover:bg-slate-50/90"
    >
      <div className="flex min-w-0 items-center gap-2">
        <div className="relative flex size-[var(--live-eo-avatar)] shrink-0 items-end justify-center overflow-hidden rounded-full border border-slate-200 bg-slate-100">
          <PlayerImage
            code={row.player.code}
            alt={row.player.webName}
            size={110}
            className="size-full object-cover object-top"
          />
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <TeamBadge
              code={row.player.teamCode}
              shortName={row.player.teamShort}
              className="size-3.5 shrink-0"
            />
            <span
              dir="ltr"
              className="text-[length:var(--text-live-body)] font-extrabold text-navy"
            >
              {row.player.webName}
            </span>
            <span
              dir="ltr"
              className="rounded bg-slate-100 px-1.5 py-0.5 text-[length:var(--text-badge-micro)] font-bold text-slate-500 tabular-nums"
            >
              {format(copy.eoBadgeShort, { eo: Math.round(row.eoPercent) })}
            </span>
            {row.hasInPlayFixture ? (
              <span className="rounded-full bg-pitch/20 px-1.5 py-0.5 text-[length:var(--text-badge-micro)] font-extrabold text-pitch-strong">
                {copy.badgeLiveMatch}
              </span>
            ) : null}
          </div>
          <p className="mt-0.5 text-[length:var(--text-live-micro)] font-semibold text-muted-foreground tabular-nums">
            {describeHumanOwnership(row, copy)}
          </p>
        </div>
      </div>

      <div className="flex shrink-0 flex-col items-end gap-0.5 text-end tabular-nums">
        {tone === "upcoming" ? (
          <span
            dir="ltr"
            className="rounded-lg bg-slate-100 px-2 py-0.5 text-[length:var(--text-live-sub)] font-extrabold text-navy"
          >
            {Math.round(row.eoPercent)}%
          </span>
        ) : tone === "blank" ? (
          <span className="rounded-lg bg-pitch-soft px-2 py-0.5 text-[length:var(--text-live-sub)] font-extrabold text-pitch-strong">
            {formatPointsText(row.livePoints, copy)}
          </span>
        ) : (
          <>
            <span
              dir="ltr"
              className={cn(
                "rounded-lg px-2 py-0.5 text-[length:var(--text-live-sub)] font-black",
                tone === "booster"
                  ? "live-arrow-up-light"
                  : "live-arrow-down-light"
              )}
            >
              {signedImpact}
            </span>
            <span className="text-[length:var(--text-live-micro)] font-semibold text-muted-foreground">
              {formatPointsText(row.livePoints, copy)}
              {Math.abs(row.ranksSwung) >= 1_000
                ? ` · ${
                    row.ranksSwung > 0
                      ? format(copy.ranksUpCompact, {
                          ranks: formatCompactRankPlaces(row.ranksSwung, copy),
                        })
                      : format(copy.ranksDownCompact, {
                          ranks: formatCompactRankPlaces(row.ranksSwung, copy),
                        })
                  }`
                : ""}
            </span>
          </>
        )}
      </div>
    </Link>
  );
}

export function CaptainAndChipsPulseCard({
  rank,
  tier = "near",
  locale,
  stacked = false,
}: {
  rank: LiveRankIntelligence;
  tier?: "near" | "top10k";
  locale: Locale;
  stacked?: boolean;
}) {
  const copy = getDictionary(locale).live;
  const activeCaptains =
    tier === "near" ? rank.captainLeadersNear : rank.captainLeadersTop10k;
  const activeChips =
    tier === "near" ? rank.chipUsageNear : rank.chipUsageTop10k;

  const chipTiles = [
    { label: copy.chipWildcard, pct: activeChips.wildcardPct },
    { label: copy.chipFreeHit, pct: activeChips.freehitPct },
    { label: copy.chipBenchBoost, pct: activeChips.bboostPct },
    { label: copy.chipTripleCaptain, pct: activeChips.tripleCapPct },
  ];

  return (
    <div
      className={cn(
        "grid grid-cols-1 gap-3",
        !stacked && "lg:grid-cols-12"
      )}
    >
      <section
        className={cn(
          "overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs",
          !stacked && "lg:col-span-7"
        )}
      >
        <div className="flex items-center gap-1.5 border-b border-slate-100 bg-slate-50/80 px-3.5 py-2.5">
          <Award aria-hidden="true" className="size-3.5 text-pitch-strong" />
          <h3 className="text-[length:var(--text-live-body)] font-extrabold text-navy">
            {copy.capPulseTitle}
          </h3>
        </div>
        <div className="divide-y divide-slate-100">
          {activeCaptains.map((cap) => (
            <div
              key={cap.player.id}
              className="flex items-center justify-between gap-2.5 px-3 py-2 tabular-nums"
            >
              <div className="flex min-w-0 items-center gap-2">
                <div className="relative flex size-8 shrink-0 items-end justify-center overflow-hidden rounded-full border border-slate-200 bg-slate-100">
                  <PlayerImage
                    code={cap.player.code}
                    alt={cap.player.webName}
                    size={110}
                    className="size-full object-cover object-top"
                  />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <TeamBadge
                      code={cap.player.teamCode}
                      shortName={cap.player.teamShort}
                      className="size-3.5 shrink-0"
                    />
                    <span
                      dir="ltr"
                      className="truncate text-[length:var(--text-live-body)] font-extrabold text-navy"
                    >
                      {cap.player.webName}
                    </span>
                    {cap.isYourCaptain ? (
                      <span className="rounded-full bg-navy px-1.5 py-0.5 text-[length:var(--text-badge-micro)] font-extrabold text-pitch">
                        {copy.capPulseYourBadge}
                      </span>
                    ) : null}
                  </div>
                  <p className="text-[length:var(--text-live-micro)] text-muted-foreground">
                    {format(copy.capPulseOwnedBy, {
                      pct: Math.round(cap.ownershipPercent),
                    })}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2.5">
                <span className="text-[length:var(--text-live-micro)] font-bold text-slate-600">
                  {formatPointsText(cap.doubledPoints, copy)}
                </span>
                <span
                  dir="ltr"
                  className="min-w-11 rounded-lg bg-sky-soft px-2 py-0.5 text-center text-[length:var(--text-live-sub)] font-black text-sky-strong"
                >
                  {cap.captainPercent}%
                </span>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section
        className={cn(
          "overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs",
          !stacked && "lg:col-span-5"
        )}
      >
        <div className="flex items-center gap-1.5 border-b border-slate-100 bg-slate-50/80 px-3.5 py-2.5">
          <Layers aria-hidden="true" className="size-3.5 text-sky-strong" />
          <h3 className="text-[length:var(--text-live-body)] font-extrabold text-navy">
            {copy.chipsPulseTitle}
          </h3>
        </div>
        <div className="grid grid-cols-2 gap-2 p-3 tabular-nums">
          {chipTiles.map((tile) => (
            <div
              key={tile.label}
              className="rounded-xl border border-slate-100 bg-slate-50/75 px-3 py-2.5 text-center"
            >
              <span className="block text-[length:var(--text-live-micro)] font-bold text-slate-600">
                {tile.label}
              </span>
              <span
                dir="ltr"
                className="mt-1 block text-base font-black text-navy"
              >
                {tile.pct.toFixed(1)}%
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

export function LiveEoPanel({
  rank,
  clubImpacts = [],
  locale,
  hideTopPulseOnDesktop = false,
}: {
  rank: LiveRankIntelligence;
  clubImpacts?: ClubRankImpactRow[];
  locale: Locale;
  hideTopPulseOnDesktop?: boolean;
}) {
  const copy = getDictionary(locale).live;
  const [tier, setTier] = useState<"near" | "top10k">("near");
  const [exploreMode, setExploreMode] = useState<
    "players" | "threat_pitch" | "clubs"
  >("players");

  const activeEo = tier === "near" ? rank.eoNearRank : rank.eoTop10k;

  return (
    <div className="space-y-3.5">
      {/* 3-Mode Broadcast Switcher + Tier Selector */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-2.5 shadow-2xs sm:px-3.5">
        <div className="inline-flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-0.5">
          <button
            type="button"
            onClick={() => setExploreMode("players")}
            className={cn(
              "inline-flex h-7.5 cursor-pointer items-center gap-1 rounded-lg px-2.5 text-[length:var(--text-live-sub)] font-extrabold transition-colors",
              exploreMode === "players"
                ? "bg-navy text-white shadow-2xs"
                : "text-slate-600 hover:text-navy"
            )}
          >
            <Users aria-hidden="true" className="size-3" />
            <span>{copy.ownModePlayers}</span>
          </button>
          {rank.threatSquadNear ? (
            <button
              type="button"
              onClick={() => setExploreMode("threat_pitch")}
              className={cn(
                "inline-flex h-7.5 cursor-pointer items-center gap-1 rounded-lg px-2.5 text-[length:var(--text-live-sub)] font-extrabold transition-colors",
                exploreMode === "threat_pitch"
                  ? "bg-navy text-white shadow-2xs"
                  : "text-slate-600 hover:text-navy"
              )}
            >
              <ShieldAlert aria-hidden="true" className="size-3" />
              <span>{copy.ownModeThreatPitch}</span>
            </button>
          ) : null}
          {clubImpacts.length > 0 ? (
            <button
              type="button"
              onClick={() => setExploreMode("clubs")}
              className={cn(
                "inline-flex h-7.5 cursor-pointer items-center gap-1 rounded-lg px-2.5 text-[length:var(--text-live-sub)] font-extrabold transition-colors",
                exploreMode === "clubs"
                  ? "bg-navy text-white shadow-2xs"
                  : "text-slate-600 hover:text-navy"
              )}
            >
              <Building2 aria-hidden="true" className="size-3" />
              <span>{copy.ownModeClubs}</span>
            </button>
          ) : null}
        </div>

        {exploreMode === "players" ? (
          <div className="inline-flex items-center rounded-xl bg-slate-100 p-0.5">
            <button
              type="button"
              onClick={() => setTier("near")}
              className={cn(
                "h-7.5 cursor-pointer rounded-lg px-2.5 text-[length:var(--text-live-micro)] font-extrabold transition-colors",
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
                "h-7.5 cursor-pointer rounded-lg px-2.5 text-[length:var(--text-live-micro)] font-extrabold transition-colors",
                tier === "top10k"
                  ? "bg-navy text-white shadow-2xs"
                  : "text-slate-600 hover:text-navy"
              )}
            >
              {copy.eoTierTop10k}
            </button>
          </div>
        ) : null}
      </div>

      {/* Captaincy & Active Chips Pulse (Inline on Mobile; Docked in Desktop Right Rail) */}
      <div className={cn(hideTopPulseOnDesktop && "lg:hidden")}>
        <CaptainAndChipsPulseCard rank={rank} tier={tier} locale={locale} />
      </div>

      {exploreMode === "threat_pitch" && rank.threatSquadNear ? (
        <section className="space-y-2.5">
          <div className="flex items-center gap-2.5 rounded-2xl border border-danger/25 bg-danger/5 px-3.5 py-2.5">
            <ShieldAlert aria-hidden="true" className="size-4 shrink-0 text-danger" />
            <div>
              <h3 className="text-sm font-extrabold text-navy">
                {copy.threatPitchTitle}
              </h3>
              <p className="text-xs text-slate-600">{copy.threatPitchSubtitle}</p>
            </div>
          </div>
          <LivePitchView
            squad={rank.threatSquadNear}
            playerEoMap={rank.playerEoMap}
            threatMode
            threatRanksLostByElement={rank.threatRanksLostNear}
            locale={locale}
            compactHeader
          />
        </section>
      ) : exploreMode === "clubs" && clubImpacts.length > 0 ? (
        <LiveClubImpactCard
          locale={locale}
          clubs={clubImpacts}
          defaultVisibleCount={20}
        />
      ) : (
        /* Mode 1: Human-Readable Boosters vs Threats */
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
        {/* Boosters (Only Genuine Contributors >= 4 pts!) */}
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
          <div className="flex items-center gap-2 border-b border-slate-100 bg-pitch-soft/65 px-3.5 py-2.5">
            <TrendingUp
              aria-hidden="true"
              className="size-4 shrink-0 text-pitch-strong"
            />
            <div>
              <h3 className="text-[length:var(--text-live-sec-title)] font-extrabold text-navy">
                {copy.eoBoostersTitle}
              </h3>
              <p className="text-[length:var(--text-live-micro)] text-slate-600">
                {copy.eoBoostersSubtitle}
              </p>
            </div>
          </div>

          {activeEo.boosters.length === 0 ? (
            <p className="px-4 py-6 text-center text-[length:var(--text-live-sub)] font-medium text-muted-foreground">
              {copy.eoBoostersEmpty}
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {activeEo.boosters.slice(0, 8).map((row) => (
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

        {/* Threats + Rival Blanks */}
        <div className="space-y-3.5">
          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
            <div className="flex items-center gap-2 border-b border-slate-100 bg-danger/8 px-3.5 py-2.5">
              <ShieldAlert
                aria-hidden="true"
                className="size-4 shrink-0 text-danger"
              />
              <div>
                <h3 className="text-[length:var(--text-live-sec-title)] font-extrabold text-navy">
                  {copy.eoThreatsTitle}
                </h3>
                <p className="text-[length:var(--text-live-micro)] text-slate-600">
                  {copy.eoThreatsSubtitle}
                </p>
              </div>
            </div>

            {activeEo.threatsScored.length === 0 ? (
              <p className="px-4 py-6 text-center text-[length:var(--text-live-sub)] font-medium text-muted-foreground">
                {copy.eoThreatsEmpty}
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {activeEo.threatsScored.slice(0, 8).map((row) => (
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

          {activeEo.threatsRemaining.length > 0 ? (
            <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
              <div className="flex items-center gap-2 border-b border-slate-100 bg-slate-50 px-3.5 py-2.5">
                <Clock
                  aria-hidden="true"
                  className="size-4 shrink-0 text-navy"
                />
                <div>
                  <h3 className="text-[length:var(--text-live-sec-title)] font-extrabold text-navy">
                    {copy.eoUpcomingThreatsTitle}
                  </h3>
                  <p className="text-[length:var(--text-live-micro)] text-slate-600">
                    {copy.eoUpcomingThreatsSubtitle}
                  </p>
                </div>
              </div>
              <div className="divide-y divide-slate-100">
                {activeEo.threatsRemaining.slice(0, 6).map((row) => (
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
          ) : activeEo.rivalBlanks.length > 0 ? (
            <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
              <div className="flex items-center gap-2 border-b border-slate-100 bg-pitch-soft/45 px-3.5 py-2.5">
                <CheckCircle2
                  aria-hidden="true"
                  className="size-4 shrink-0 text-pitch-strong"
                />
                <div>
                  <h3 className="text-[length:var(--text-live-sec-title)] font-extrabold text-navy">
                    {copy.eoRivalBlanksTitle}
                  </h3>
                  <p className="text-[length:var(--text-live-micro)] text-slate-600">
                    {copy.eoRivalBlanksSubtitle}
                  </p>
                </div>
              </div>
              <div className="divide-y divide-slate-100">
                {activeEo.rivalBlanks.slice(0, 5).map((row) => (
                  <EoImpactCardRow
                    key={row.player.id}
                    row={row}
                    tone="blank"
                    locale={locale}
                    copy={copy}
                  />
                ))}
              </div>
            </section>
          ) : null}
        </div>
      </div>
      )}
    </div>
  );
}
