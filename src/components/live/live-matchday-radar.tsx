"use client";

import { useMemo, useState } from "react";
import {
  Activity,
  Award,
  ChevronDown,
  Compass,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { LocalTime } from "@/components/local-time";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import type { Locale } from "@/i18n/config";
import { format, getDictionary, type Dictionary } from "@/i18n/dictionaries";
import type { EdgeRadarItem, MatchdayStakeCard } from "@/lib/live-scoring";
import { cn } from "@/lib/utils";
import { formatCompactRankPlaces, formatPointsText } from "./live-format";

function describeLiveRadarItem(
  item: EdgeRadarItem,
  copy: Dictionary["live"]
): string {
  switch (item.kind) {
    case "defcon_imminent":
      return format(copy.radarDefconImminent, {
        gap: item.gapValue,
        pts: item.bonusPoints,
        cur: item.currentValue,
        target: item.targetValue,
      });
    case "saves_imminent":
      return format(copy.radarSavesImminent, {
        pts: item.bonusPoints,
        cur: item.currentValue,
        target: item.targetValue,
      });
    case "bps_chasing":
      return format(copy.radarBpsChasing, {
        gap: item.gapValue,
      });
    case "bps_fragile":
      return format(copy.radarBpsFragile, {
        pts: item.bonusPoints,
        gap: item.gapValue,
      });
    case "mins_60_imminent":
      return format(copy.radarMins60Imminent, {
        gap: item.gapValue,
      });
    default:
      return format(copy.radarBonusEarned, {
        pts: item.bonusPoints,
        cur: item.currentValue,
      });
  }
}

function MatchCentreCard({
  match,
  locale,
  copy,
}: {
  match: MatchdayStakeCard;
  locale: Locale;
  copy: Dictionary["live"];
}) {
  const [bpsOpen, setBpsOpen] = useState(false);
  const isLive = match.started && !match.finished;

  return (
    <article
      className={cn(
        "overflow-hidden rounded-2xl border bg-white shadow-2xs transition-colors",
        isLive ? "border-pitch/55 ring-1 ring-pitch/25" : "border-slate-200"
      )}
    >
      {/* Match Broadcast Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/75 px-3 py-2.5">
        <div
          dir="ltr"
          className="flex items-center gap-2 text-[length:var(--text-live-body)] font-extrabold text-navy"
        >
          <span className="inline-flex items-center gap-1">
            <TeamBadge
              code={match.homeCode}
              shortName={match.homeShort}
              className="size-4 shrink-0"
            />
            <span>{match.homeShort}</span>
          </span>

          {match.started ? (
            <span
              className={cn(
                "rounded-lg px-2 py-0.5 text-[length:var(--text-live-body)] font-black tabular-nums",
                isLive
                  ? "bg-pitch text-navy-deep"
                  : "bg-navy text-white"
              )}
            >
              {match.homeScore ?? 0} - {match.awayScore ?? 0}
            </span>
          ) : match.kickoffTime ? (
            <LocalTime
              iso={match.kickoffTime}
              locale={locale}
              variant="time"
              className="rounded-lg bg-slate-200/80 px-2 py-0.5 text-[length:var(--text-live-micro)] font-bold text-slate-700"
            />
          ) : (
            <span className="text-slate-400">–</span>
          )}

          <span className="inline-flex items-center gap-1">
            <span>{match.awayShort}</span>
            <TeamBadge
              code={match.awayCode}
              shortName={match.awayShort}
              className="size-4 shrink-0"
            />
          </span>

          {isLive && match.minutes > 0 ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-pitch-soft px-1.5 py-0.5 text-[length:var(--text-live-micro)] font-extrabold text-pitch-strong">
              <span className="size-1.5 rounded-full bg-pitch-strong animate-live-pulse" />
              {format(copy.matchLiveMinBadge, { min: match.minutes })}
            </span>
          ) : match.finished ? (
            <span className="text-[length:var(--text-live-micro)] font-semibold text-muted-foreground">
              {copy.badgeFullTime}
            </span>
          ) : null}
        </div>

        {/* Plain Human Verdict Badge (Zero Cryptic `-5.5` Numbers!) */}
        {match.started ? (
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[length:var(--text-live-micro)] font-extrabold",
              match.verdict === "positive"
                ? "live-arrow-up-light"
                : match.verdict === "negative"
                  ? "live-arrow-down-light"
                  : "bg-slate-100 text-slate-600"
            )}
          >
            {match.verdict === "positive" ? (
              <>
                <TrendingUp aria-hidden="true" className="size-2.5" />
                <span>{copy.matchVerdictPositive}</span>
              </>
            ) : match.verdict === "negative" ? (
              <>
                <TrendingDown aria-hidden="true" className="size-2.5" />
                <span>{copy.matchVerdictNegative}</span>
              </>
            ) : (
              <span>{copy.matchVerdictNeutral}</span>
            )}
          </span>
        ) : null}
      </div>

      {/* 2-Column Fantasy Breakdown: Your Players vs Rival Threats */}
      <div className="grid grid-cols-1 divide-y divide-slate-100 sm:grid-cols-2 sm:divide-x sm:divide-y-0">
        {/* Column 1: Your Players */}
        <div className="p-3">
          <p className="mb-2 text-[length:var(--text-live-micro)] font-extrabold text-pitch-strong">
            {copy.matchOwnedHeading}
          </p>
          {match.ownedActive.length === 0 ? (
            <p className="text-[length:var(--text-live-sub)] text-muted-foreground">
              {copy.matchNoOwned}
            </p>
          ) : (
            <div className="space-y-2">
              {match.ownedActive.map((item) => (
                <div
                  key={item.player.id}
                  className="flex items-center justify-between gap-2"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <div className="relative flex size-7 shrink-0 items-end justify-center overflow-hidden rounded-full border border-slate-200 bg-slate-100">
                      <PlayerImage
                        code={item.player.code}
                        alt={item.player.webName}
                        size={110}
                        className="size-full object-cover object-top"
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1">
                        <span
                          dir="ltr"
                          className="truncate text-[length:var(--text-live-body)] font-extrabold text-navy"
                        >
                          {item.player.webName}
                        </span>
                        {item.multiplier >= 2 ? (
                          <span
                            dir="ltr"
                            className="rounded bg-navy px-1 py-0.5 text-[length:var(--text-badge-micro)] font-black text-pitch"
                          >
                            {item.multiplier}×
                          </span>
                        ) : null}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[length:var(--text-live-micro)] text-slate-600">
                        {item.goals > 0 ? (
                          <span className="rounded bg-pitch-soft px-1 font-bold text-pitch-strong">
                            {format(copy.matchTagGoal, { count: item.goals })}
                          </span>
                        ) : null}
                        {item.assists > 0 ? (
                          <span className="rounded bg-pitch-soft px-1 font-bold text-pitch-strong">
                            {format(copy.matchTagAssist, { count: item.assists })}
                          </span>
                        ) : null}
                        {item.cleanSheet ? (
                          <span className="rounded bg-sky-soft px-1 font-bold text-sky-strong">
                            {copy.matchTagCs}
                          </span>
                        ) : null}
                        {item.bonusPoints > 0 ? (
                          <span className="rounded bg-gold-soft px-1 font-bold text-gold-strong">
                            {format(copy.matchTagBonus, { pts: item.bonusPoints })}
                          </span>
                        ) : null}
                        {item.defconEarned ? (
                          <span className="rounded bg-slate-100 px-1 font-bold text-navy">
                            {copy.matchTagDefcon}
                          </span>
                        ) : null}
                        {item.savesEarned > 0 ? (
                          <span className="rounded bg-slate-100 px-1 font-bold text-navy">
                            {format(copy.matchTagSaves, { pts: item.savesEarned })}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  <span className="shrink-0 rounded-lg bg-pitch-soft/80 px-2 py-0.5 text-[length:var(--text-live-sub)] font-black text-navy tabular-nums">
                    {formatPointsText(item.multipliedPoints, copy)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Column 2: Meaningful Rival Threats */}
        <div className="p-3">
          <p className="mb-2 flex items-center gap-1 text-[length:var(--text-live-micro)] font-extrabold text-danger">
            <ShieldAlert aria-hidden="true" className="size-3" />
            <span>{copy.matchRivalsHeading}</span>
          </p>
          {match.rivalThreats.length === 0 ? (
            <p className="text-[length:var(--text-live-sub)] text-muted-foreground">
              {copy.matchNoRivals}
            </p>
          ) : (
            <div className="space-y-2">
              {match.rivalThreats.map((item) => (
                <div
                  key={item.player.id}
                  className="flex items-center justify-between gap-2"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <div className="relative flex size-7 shrink-0 items-end justify-center overflow-hidden rounded-full border border-slate-200 bg-slate-100">
                      <PlayerImage
                        code={item.player.code}
                        alt={item.player.webName}
                        size={110}
                        className="size-full object-cover object-top"
                      />
                    </div>
                    <div className="min-w-0">
                      <span
                        dir="ltr"
                        className="block truncate text-[length:var(--text-live-body)] font-extrabold text-navy"
                      >
                        {item.player.webName}
                      </span>
                      <span className="block text-[length:var(--text-live-micro)] text-muted-foreground tabular-nums">
                        {format(copy.capPulseOwnedBy, {
                          pct: Math.round(item.ownershipPercent),
                        })}
                        {item.captainPercent >= 5
                          ? ` · ${format(copy.capPulseCaptainedBy, {
                              pct: Math.round(item.captainPercent),
                            })}`
                          : ""}
                      </span>
                    </div>
                  </div>

                  <span className="shrink-0 rounded-lg bg-danger/10 px-2 py-0.5 text-[length:var(--text-live-sub)] font-black text-danger tabular-nums">
                    {formatPointsText(item.livePoints, copy)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Root-For Rank Calculator Strip */}
      {match.rootForHints && match.rootForHints.length > 0 ? (
        <div className="border-t border-slate-100 bg-slate-50/70 px-3 py-2">
          <div className="mb-1.5 flex items-center gap-1 text-[length:var(--text-live-micro)] font-extrabold text-navy">
            <Compass aria-hidden="true" className="size-3 text-pitch-strong" />
            <span>{copy.rootForHeading}</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {match.rootForHints.map((hint, idx) => {
              const ranksLabel = formatCompactRankPlaces(hint.ranksSwing, copy);
              const text =
                hint.eventType === "goal"
                  ? format(copy.rootForGoal, {
                      name: hint.labelTarget,
                      ranks: ranksLabel,
                    })
                  : hint.eventType === "cs_keep"
                    ? format(copy.rootForCsKeep, {
                        club: hint.labelTarget,
                        ranks: ranksLabel,
                      })
                    : format(copy.rootForCsBreak, {
                        club: hint.labelTarget,
                        ranks: ranksLabel,
                      });

              return (
                <span
                  key={`${hint.eventType}-${hint.labelTarget}-${idx}`}
                  className={cn(
                    "inline-flex items-center rounded-full px-2 py-0.5 text-[length:var(--text-live-micro)] font-bold tabular-nums",
                    hint.kind === "danger"
                      ? "bg-danger/10 text-danger"
                      : "bg-pitch-soft text-pitch-strong"
                  )}
                >
                  {text}
                </span>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* Expandable Bonus Points (BPS) Race Drawer */}
      {match.started && match.bpsLeaders.length > 0 ? (
        <div className="border-t border-slate-100">
          <button
            type="button"
            onClick={() => setBpsOpen((prev) => !prev)}
            aria-expanded={bpsOpen}
            className="flex w-full cursor-pointer items-center justify-between px-3 py-2 text-[length:var(--text-live-sub)] font-bold text-slate-600 transition-colors hover:bg-slate-50 hover:text-navy"
          >
            <span className="inline-flex items-center gap-1.5">
              <Award aria-hidden="true" className="size-3.5 text-gold-strong" />
              <span>{copy.matchBpsToggle}</span>
            </span>
            <ChevronDown
              aria-hidden="true"
              className={cn(
                "size-3.5 transition-transform",
                bpsOpen && "rotate-180"
              )}
            />
          </button>

          {bpsOpen ? (
            <div className="divide-y divide-slate-100 border-t border-slate-100 bg-slate-50/50 px-3 py-1">
              {match.bpsLeaders.map((b) => (
                <div
                  key={b.player.id}
                  className="flex items-center justify-between gap-2 py-1.5 text-[length:var(--text-live-sub)] tabular-nums"
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    <TeamBadge
                      code={b.player.teamCode}
                      shortName={b.player.teamShort}
                      className="size-3.5 shrink-0"
                    />
                    <span
                      dir="ltr"
                      className={cn(
                        "truncate font-bold",
                        b.isOwned ? "text-pitch-strong" : "text-navy"
                      )}
                    >
                      {b.player.webName}
                    </span>
                    {b.isOwned ? (
                      <span className="rounded bg-navy px-1 py-0.5 text-[length:var(--text-badge-micro)] font-extrabold text-pitch">
                        {copy.youBadge}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span dir="ltr" className="font-semibold text-slate-600">
                      {format(copy.cardBpsTag, { bps: b.bps })}
                    </span>
                    {b.bonus > 0 ? (
                      <span
                        dir="ltr"
                        className={cn(
                          "rounded-md px-1.5 py-0.5 text-[length:var(--text-live-micro)] font-black",
                          b.isOfficial
                            ? "live-arrow-up-light"
                            : "bg-sky-soft text-sky-strong"
                        )}
                      >
                        +{b.bonus}
                      </span>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

export function LiveMatchdayRadar({
  edgeRadar,
  matchdayStakes,
  locale,
}: {
  edgeRadar: EdgeRadarItem[];
  matchdayStakes: MatchdayStakeCard[];
  locale: Locale;
}) {
  const copy = getDictionary(locale).live;
  const [filter, setFilter] = useState<"all" | "mine" | "live">("all");

  const liveUrgentAlerts = useMemo(
    () => edgeRadar.filter((item) => item.isLiveUrgent),
    [edgeRadar]
  );

  const liveCount = useMemo(
    () => matchdayStakes.filter((m) => m.started && !m.finished).length,
    [matchdayStakes]
  );
  const mineCount = useMemo(
    () => matchdayStakes.filter((m) => m.ownedActive.length > 0).length,
    [matchdayStakes]
  );

  const visibleMatches = useMemo(() => {
    if (filter === "live") {
      return matchdayStakes.filter((m) => m.started && !m.finished);
    }
    if (filter === "mine") {
      return matchdayStakes.filter((m) => m.ownedActive.length > 0);
    }
    return matchdayStakes;
  }, [matchdayStakes, filter]);

  return (
    <div className="space-y-3.5">
      {/* Live-Only "One-Action Away" Strip (NEVER shown for finished GWs!) */}
      {liveUrgentAlerts.length > 0 ? (
        <section className="overflow-hidden rounded-2xl border border-pitch/45 bg-navy-deep p-3 text-white shadow-xs">
          <div className="mb-2 flex items-center gap-1.5">
            <Activity aria-hidden="true" className="size-3.5 text-pitch" />
            <h2 className="text-[length:var(--text-live-body)] font-extrabold text-white">
              {copy.matchEdgeLiveBanner}
            </h2>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {liveUrgentAlerts.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2 rounded-xl bg-white/8 px-2.5 py-2"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <TeamBadge
                    code={item.player.teamCode}
                    shortName={item.player.teamShort}
                    className="size-4 shrink-0"
                  />
                  <div className="min-w-0">
                    <span
                      dir="ltr"
                      className="block truncate text-[length:var(--text-live-body)] font-extrabold text-white"
                    >
                      {item.player.webName}
                    </span>
                    <span className="block text-[length:var(--text-live-micro)] text-white/80">
                      {describeLiveRadarItem(item, copy)}
                    </span>
                  </div>
                </div>
                <span className="shrink-0 rounded-full bg-pitch px-2 py-0.5 text-[length:var(--text-live-micro)] font-black text-navy-deep">
                  {copy.radarLivePill}
                </span>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* Compact Filter Pills */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-1 shadow-2xs">
          <button
            type="button"
            onClick={() => setFilter("all")}
            className={cn(
              "h-7 cursor-pointer rounded-lg px-2.5 text-[length:var(--text-live-sub)] font-extrabold transition-colors",
              filter === "all"
                ? "bg-navy text-white"
                : "text-slate-600 hover:text-navy"
            )}
          >
            {format(copy.matchFilterAll, { count: matchdayStakes.length })}
          </button>
          <button
            type="button"
            onClick={() => setFilter("mine")}
            className={cn(
              "h-7 cursor-pointer rounded-lg px-2.5 text-[length:var(--text-live-sub)] font-extrabold transition-colors",
              filter === "mine"
                ? "bg-navy text-white"
                : "text-slate-600 hover:text-navy"
            )}
          >
            {format(copy.matchFilterMine, { count: mineCount })}
          </button>
          {liveCount > 0 ? (
            <button
              type="button"
              onClick={() => setFilter("live")}
              className={cn(
                "h-7 cursor-pointer rounded-lg px-2.5 text-[length:var(--text-live-sub)] font-extrabold transition-colors",
                filter === "live"
                  ? "bg-pitch text-navy-deep"
                  : "text-pitch-strong hover:bg-pitch-soft"
              )}
            >
              {format(copy.matchFilterLive, { count: liveCount })}
            </button>
          ) : null}
        </div>
      </div>

      {/* Matchday Broadcast Cards Grid */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {visibleMatches.map((match) => (
          <MatchCentreCard
            key={match.fixtureId}
            match={match}
            locale={locale}
            copy={copy}
          />
        ))}
      </div>
    </div>
  );
}
