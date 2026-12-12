"use client";

import Link from "next/link";
import { memo, useMemo, useState, useTransition } from "react";
import { Activity, ChevronRight } from "lucide-react";
import { LocalTime } from "@/components/local-time";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import { useIsDesktop } from "@/hooks/use-media-query";
import type { Locale } from "@/i18n/config";
import { format, getDictionary, type Dictionary } from "@/i18n/dictionaries";
import type {
  EdgeRadarItem,
  MatchRootForHint,
  MatchTakeaway,
  MatchdayStakeCard,
} from "@/lib/live-scoring";
import { cn } from "@/lib/utils";
import {
  formatCompactRankSymbol,
  formatMinutesText,
  formatPointsText,
} from "./live-format";

type MatchFilterMode = "all" | "mine" | "live" | "helped" | "hurt";
type LensTier = "near" | "top10k";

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
    case "mins_60_cs_imminent":
      return format(copy.radarMins60CsImminent, {
        mins: formatMinutesText(item.gapValue, copy),
        pts: item.bonusPoints,
      });
    case "mins_60_imminent":
      return format(copy.radarMins60Imminent, {
        mins: formatMinutesText(item.gapValue, copy),
        pts: item.bonusPoints,
      });
    default:
      return format(copy.radarBonusEarned, {
        pts: item.bonusPoints,
        cur: item.currentValue,
      });
  }
}

function formatGoalTag(count: number, copy: Dictionary["live"]): string {
  if (count === 1) return copy.matchTagGoalOne;
  if (count === 2) return copy.matchTagGoalTwo;
  return format(copy.matchTagGoal, { count });
}

function formatAssistTag(count: number, copy: Dictionary["live"]): string {
  if (count === 1) return copy.matchTagAssistOne;
  return format(copy.matchTagAssist, { count });
}

function renderTemplateWithLtrToken(
  template: string,
  tokenKey: string,
  ltrValue: string
) {
  const parts = template.split(`{${tokenKey}}`);
  if (parts.length < 2) return template;
  return (
    <>
      {parts[0]}
      <span dir="ltr" className="inline-block font-extrabold">
        {ltrValue}
      </span>
      {parts[1]}
    </>
  );
}

function renderRootForLabel(
  hint: MatchRootForHint,
  copy: Dictionary["live"]
) {
  if (hint.eventType === "goal") {
    const tmpl =
      hint.kind === "danger" ? copy.rootForGoalDanger : copy.rootForGoal;
    return renderTemplateWithLtrToken(tmpl, "name", hint.labelTarget);
  }
  if (hint.eventType === "cs_keep") {
    return renderTemplateWithLtrToken(
      copy.rootForCsKeep,
      "club",
      hint.labelTarget
    );
  }
  return renderTemplateWithLtrToken(
    copy.rootForCsBreak,
    "club",
    hint.labelTarget
  );
}

function renderTakeawayLabel(
  takeaway: MatchTakeaway,
  copy: Dictionary["live"]
) {
  switch (takeaway.kind) {
    case "cs_helped":
      return renderTemplateWithLtrToken(
        copy.matchTakeawayCsHelped,
        "club",
        takeaway.labelTarget
      );
    case "cs_hurt":
      return renderTemplateWithLtrToken(
        copy.matchTakeawayCsHurt,
        "club",
        takeaway.labelTarget
      );
    case "cs_wipe_helped":
      return renderTemplateWithLtrToken(
        copy.matchTakeawayCsWipeHelped,
        "club",
        takeaway.labelTarget
      );
    case "cs_wipe_hurt":
      return renderTemplateWithLtrToken(
        copy.matchTakeawayCsWipeHurt,
        "club",
        takeaway.labelTarget
      );
    case "top_boost":
      return renderTemplateWithLtrToken(
        copy.matchTakeawayTopBoost,
        "name",
        takeaway.labelTarget
      );
    case "top_threat":
      return renderTemplateWithLtrToken(
        copy.matchTakeawayTopThreat,
        "name",
        takeaway.labelTarget
      );
  }
}

function RankSwingBadge({
  ranks,
  size = "sm",
}: {
  ranks: number;
  size?: "sm" | "xs";
}) {
  const isPos = ranks > 0;
  const compact = formatCompactRankSymbol(ranks);
  return (
    <span
      dir="ltr"
      className={cn(
        "inline-flex shrink-0 items-center rounded-lg font-heading font-extrabold whitespace-nowrap tabular-nums",
        size === "sm"
          ? "px-2 py-0.5 text-xs"
          : "px-1.5 py-0.5 text-[length:var(--text-live-micro)]",
        isPos ? "live-arrow-up-light" : "live-arrow-down-light"
      )}
    >
      {isPos ? `▲ +${compact}` : `▼ -${compact}`}
    </span>
  );
}

const MatchImpactCard = memo(function MatchImpactCard({
  match,
  tier,
  gameweekId,
  liveAlertsByPlayer,
  className,
  locale,
  copy,
}: {
  match: MatchdayStakeCard;
  tier: LensTier;
  gameweekId: number;
  liveAlertsByPlayer: ReadonlyMap<number, EdgeRadarItem>;
  className?: string;
  locale: Locale;
  copy: Dictionary["live"];
}) {
  const isLive = match.started && !match.finished;
  const verdict = tier === "near" ? match.verdict : match.verdictTop10k;
  const ranksSwung =
    tier === "near" ? match.ranksSwungNear : match.ranksSwungTop10k;
  const netPts =
    tier === "near" ? match.netMatchSwing : match.netMatchSwingTop10k;
  const rivalsAvg =
    tier === "near" ? match.nearRivalsAvgPoints : match.top10kRivalsAvgPoints;
  const rivalThreats =
    tier === "near" ? match.rivalThreats : match.rivalThreatsTop10k;
  const dodgedRivals =
    tier === "near" ? match.dodgedRivals : match.dodgedRivalsTop10k;
  const rootForHints =
    tier === "near" ? match.rootForHints : match.rootForHintsTop10k;
  const takeaway = tier === "near" ? match.takeaway : match.takeawayTop10k;

  const hasRankSwing = match.started && Math.abs(ranksSwung) >= 10;
  const showRivalsSection = rivalThreats.length > 0;
  const showDodgedSection =
    !showRivalsSection &&
    match.finished &&
    verdict !== "negative" &&
    dodgedRivals.length > 0;

  const cardToneClass = isLive
    ? "live-match-card-live"
    : match.started && verdict === "positive"
      ? "live-match-card-up"
      : match.started && verdict === "negative"
        ? "live-match-card-down"
        : "live-match-card-neutral";

  const upcomingOwnedLabel =
    match.ownedActive.length === 0
      ? copy.matchUpcomingNoneOwned
      : match.ownedActive.length === 1
        ? copy.matchUpcomingOneOwned
        : format(copy.matchUpcomingMultiOwned, {
            count: match.ownedActive.length,
          });

  const netPtsSignStr =
    netPts > 0
      ? `+${netPts.toFixed(1)}`
      : netPts < 0
        ? netPts.toFixed(1)
        : "0.0";
  const netPtsParts = copy.matchScoreNet.split("{val}");

  const fixtureHref = `/${locale}/fixtures?gw=${gameweekId}&match=${match.fixtureId}`;

  return (
    <article
      className={cn(
        "live-card-cv flex flex-col overflow-hidden rounded-2xl transition-colors",
        cardToneClass,
        className
      )}
    >
      {/* Zone A: Match Scoreboard Header + Exact Rank Impact */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <div
            dir="ltr"
            className="flex shrink-0 items-center gap-1.5 text-[length:var(--text-live-body)] font-extrabold text-navy"
          >
            <span className="inline-flex items-center gap-1">
              <TeamBadge
                code={match.homeCode}
                shortName={match.homeShort}
                className="size-4.5 shrink-0"
              />
              <span className="font-heading tracking-wide">
                {match.homeShort}
              </span>
            </span>

            {match.started ? (
              <span
                className={cn(
                  "rounded-lg px-2 py-0.5 font-heading text-[length:var(--text-live-body)] font-black tabular-nums",
                  isLive ? "bg-pitch text-navy-deep" : "bg-navy text-white"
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
              <span className="font-heading tracking-wide">
                {match.awayShort}
              </span>
              <TeamBadge
                code={match.awayCode}
                shortName={match.awayShort}
                className="size-4.5 shrink-0"
              />
            </span>
          </div>

          {isLive ? (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-pitch-soft px-1.5 py-0.5 text-[length:var(--text-live-micro)] font-extrabold text-pitch-strong">
              <span className="size-1.5 rounded-full bg-pitch-strong animate-live-pulse" />
              <span dir="ltr" className="inline-block tabular-nums">
                {match.minutes > 0
                  ? format(copy.matchLiveMinBadge, { min: match.minutes })
                  : copy.liveBadge}
              </span>
            </span>
          ) : match.finished ? (
            <span className="shrink-0 rounded-md bg-slate-200/70 px-1.5 py-0.5 text-[length:var(--text-live-micro)] font-bold text-slate-600">
              {copy.badgeFullTime}
            </span>
          ) : null}
        </div>

        {/* End side: Exact Rank Impact or Upcoming Starter Count */}
        {match.started ? (
          hasRankSwing ? (
            <RankSwingBadge ranks={ranksSwung} />
          ) : (
            <span className="shrink-0 rounded-lg bg-slate-100 px-2 py-0.5 text-[length:var(--text-live-micro)] font-bold text-slate-500">
              {copy.matchVerdictNeutral}
            </span>
          )
        ) : (
          <span
            className={cn(
              "shrink-0 rounded-lg px-2 py-0.5 text-[length:var(--text-live-micro)] font-bold whitespace-nowrap",
              match.ownedActive.length > 0
                ? "bg-navy/8 text-navy"
                : "bg-slate-100 text-slate-500"
            )}
          >
            {upcomingOwnedLabel}
          </span>
        )}
      </div>

      {/* Zone B: Compact Match Points vs Rivals Comparison Bar (Started / FT only) */}
      {match.started ? (
        <div className="flex items-center justify-between gap-2 border-b border-slate-100/90 bg-white px-3.5 py-1.5 text-[length:var(--text-live-micro)] tabular-nums">
          <div className="flex items-center gap-2 text-slate-500">
            <span className="inline-flex items-center gap-1">
              <span>{copy.matchScoreYours}</span>
              <span dir="ltr" className="font-heading text-xs font-black text-navy">
                {match.yourMatchPoints}
              </span>
            </span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span className="inline-flex items-center gap-1">
              <span>{copy.matchScoreRivals}</span>
              <span dir="ltr" className="font-heading text-xs font-bold text-slate-600">
                {rivalsAvg.toFixed(1)}
              </span>
            </span>
          </div>

          <span
            className={cn(
              "inline-flex items-center gap-1 font-bold",
              netPts >= 0.5
                ? "text-pitch-strong"
                : netPts <= -0.5
                  ? "text-danger"
                  : "text-slate-400"
            )}
          >
            {netPtsParts[0]}
            <span dir="ltr" className="inline-block font-heading font-extrabold">
              {netPtsSignStr}
            </span>
            {netPtsParts[1] ?? ""}
          </span>
        </div>
      ) : null}

      {/* Zone C: Structured Players Breakdown */}
      <div className="flex-1 divide-y divide-slate-100">
        {/* Your Players */}
        <div className="px-3.5 py-2.5">
          <div className="mb-2 flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="size-1.5 shrink-0 rounded-full bg-pitch-strong"
            />
            <p className="text-[length:var(--text-live-micro)] font-extrabold text-slate-500">
              {copy.matchOwnedHeading}
            </p>
          </div>

          {match.ownedActive.length === 0 && match.ownedBench.length === 0 ? (
            <p className="text-[length:var(--text-live-sub)] text-slate-400">
              {copy.matchNoOwned}
            </p>
          ) : (
            <div className="space-y-2.5">
              {match.ownedActive.map((item) => {
                const eoVal =
                  tier === "near" ? item.eoPercent : item.top10kEoPercent;
                const playerSwing =
                  tier === "near"
                    ? item.ranksSwungNear
                    : item.ranksSwungTop10k;
                const liveAlert = isLive
                  ? liveAlertsByPlayer.get(item.player.id)
                  : undefined;

                const showCleanSheet =
                  item.cleanSheet && item.player.positionId <= 3;

                const hasTags =
                  item.goals > 0 ||
                  item.assists > 0 ||
                  showCleanSheet ||
                  item.bonusPoints > 0 ||
                  item.defconEarned ||
                  item.savesEarned > 0 ||
                  item.yellowCards > 0 ||
                  item.redCards > 0 ||
                  Boolean(liveAlert);

                return (
                  <div
                    key={item.player.id}
                    className="flex items-center justify-between gap-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div className="live-trio-portrait-stage relative flex size-9 shrink-0 items-end justify-center overflow-hidden rounded-full">
                        <PlayerImage
                          code={item.player.code}
                          alt={item.player.webName}
                          size={110}
                          className="size-full object-cover object-top"
                        />
                      </div>

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            dir="ltr"
                            className="truncate text-[length:var(--text-live-body)] font-extrabold text-navy"
                          >
                            {item.player.webName}
                          </span>
                          {item.multiplier >= 2 ? (
                            <span
                              dir="ltr"
                              className="rounded bg-navy px-1.5 py-0.5 font-heading text-[length:var(--text-badge-micro)] font-black text-pitch"
                            >
                              {item.multiplier}×
                            </span>
                          ) : null}
                          <span className="text-[length:var(--text-live-micro)] font-semibold text-slate-400 tabular-nums">
                            {format(copy.matchEoShort, {
                              pct: Math.round(eoVal),
                            })}
                          </span>
                        </div>

                        {hasTags ? (
                          <div className="mt-1 flex flex-wrap items-center gap-1 text-[length:var(--text-live-micro)]">
                            {item.goals > 0 ? (
                              <span className="rounded bg-pitch-soft px-1.5 py-0.5 font-bold text-pitch-strong">
                                {formatGoalTag(item.goals, copy)}
                              </span>
                            ) : null}
                            {item.assists > 0 ? (
                              <span className="rounded bg-pitch-soft px-1.5 py-0.5 font-bold text-pitch-strong">
                                {formatAssistTag(item.assists, copy)}
                              </span>
                            ) : null}
                            {showCleanSheet ? (
                              <span className="rounded bg-sky-soft px-1.5 py-0.5 font-bold text-sky-strong">
                                {copy.matchTagCs}
                              </span>
                            ) : null}
                            {item.bonusPoints > 0 ? (
                              <span className="rounded bg-gold-soft px-1.5 py-0.5 font-bold text-gold-strong">
                                {format(copy.matchTagBonus, {
                                  pts: item.bonusPoints,
                                })}
                              </span>
                            ) : null}
                            {item.defconEarned ? (
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-bold text-navy">
                                {copy.matchTagDefcon}
                              </span>
                            ) : null}
                            {item.savesEarned > 0 ? (
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-bold text-navy">
                                {format(copy.matchTagSaves, {
                                  pts: item.savesEarned,
                                })}
                              </span>
                            ) : null}
                            {item.yellowCards > 0 ? (
                              <span className="rounded bg-gold-soft/80 px-1.5 py-0.5 font-bold text-gold-strong">
                                {copy.matchTagYellow}
                              </span>
                            ) : null}
                            {item.redCards > 0 ? (
                              <span className="rounded bg-danger/12 px-1.5 py-0.5 font-bold text-danger">
                                {copy.matchTagRed}
                              </span>
                            ) : null}
                            {liveAlert ? (
                              <span className="rounded bg-navy px-1.5 py-0.5 font-bold text-pitch">
                                {describeLiveRadarItem(liveAlert, copy)}
                              </span>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-col items-end gap-0.5 tabular-nums">
                      {match.started ? (
                        <>
                          <span className="rounded-lg bg-slate-100/90 px-2 py-0.5 text-[length:var(--text-live-sub)] font-black text-navy">
                            {formatPointsText(item.multipliedPoints, copy)}
                          </span>
                          {Math.abs(playerSwing) >= 10 ? (
                            <span
                              dir="ltr"
                              className={cn(
                                "font-heading text-[length:var(--text-live-micro)] font-extrabold",
                                playerSwing > 0
                                  ? "text-pitch-strong"
                                  : "text-danger"
                              )}
                            >
                              {playerSwing > 0
                                ? `▲ +${formatCompactRankSymbol(playerSwing)}`
                                : `▼ -${formatCompactRankSymbol(playerSwing)}`}
                            </span>
                          ) : null}
                        </>
                      ) : (
                        <span className="text-xs font-bold text-slate-300">
                          –
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}

              {/* Compact Bench Player Rows (if any bench player is in this fixture) */}
              {match.ownedBench.length > 0 ? (
                <div
                  className={cn(
                    "space-y-1.5",
                    match.ownedActive.length > 0 &&
                      "border-t border-dashed border-slate-100 pt-2"
                  )}
                >
                  {match.ownedBench.map((b) => (
                    <div
                      key={b.player.id}
                      className="flex items-center justify-between gap-2 text-slate-500"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <div className="live-trio-portrait-stage relative flex size-6.5 shrink-0 items-end justify-center overflow-hidden rounded-full opacity-80">
                          <PlayerImage
                            code={b.player.code}
                            alt={b.player.webName}
                            size={110}
                            className="size-full object-cover object-top"
                          />
                        </div>
                        <span
                          dir="ltr"
                          className="truncate text-[length:var(--text-live-sub)] font-bold text-slate-600"
                        >
                          {b.player.webName}
                        </span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[length:var(--text-badge-micro)] font-bold text-slate-500">
                          {copy.matchBenchTag}
                        </span>
                      </div>
                      <span className="shrink-0 text-[length:var(--text-live-sub)] font-bold text-slate-500 tabular-nums">
                        {match.started
                          ? formatPointsText(b.rawPoints, copy)
                          : "–"}
                      </span>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          )}
        </div>

        {/* Meaningful Rival Threats (Only shown when non-empty!) */}
        {showRivalsSection ? (
          <div className="px-3.5 py-2.5">
            <div className="mb-2 flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="size-1.5 shrink-0 rounded-full bg-danger"
              />
              <p className="text-[length:var(--text-live-micro)] font-extrabold text-danger">
                {match.started
                  ? copy.matchRivalsHeading
                  : copy.matchRivalsWatchHeading}
              </p>
            </div>

            <div className="space-y-2">
              {rivalThreats.map((item) => {
                const showCleanSheet =
                  item.cleanSheet && item.player.positionId <= 3;
                const hasTags =
                  match.started &&
                  (item.goals > 0 ||
                    item.assists > 0 ||
                    showCleanSheet ||
                    item.bonusPoints > 0 ||
                    item.defconEarned ||
                    item.savesEarned > 0);

                return (
                  <div
                    key={item.player.id}
                    className="flex items-center justify-between gap-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div className="live-trio-portrait-stage relative flex size-8 shrink-0 items-end justify-center overflow-hidden rounded-full">
                        <PlayerImage
                          code={item.player.code}
                          alt={item.player.webName}
                          size={110}
                          className="size-full object-cover object-top"
                        />
                      </div>

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            dir="ltr"
                            className="truncate text-[length:var(--text-live-body)] font-extrabold text-navy"
                          >
                            {item.player.webName}
                          </span>
                          <span className="text-[length:var(--text-live-micro)] text-slate-500 tabular-nums">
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

                        {hasTags ? (
                          <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[length:var(--text-live-micro)]">
                            {item.goals > 0 ? (
                              <span className="rounded bg-danger/10 px-1.5 py-0.5 font-bold text-danger">
                                {formatGoalTag(item.goals, copy)}
                              </span>
                            ) : null}
                            {item.assists > 0 ? (
                              <span className="rounded bg-danger/10 px-1.5 py-0.5 font-bold text-danger">
                                {formatAssistTag(item.assists, copy)}
                              </span>
                            ) : null}
                            {showCleanSheet ? (
                              <span className="rounded bg-sky-soft px-1.5 py-0.5 font-bold text-sky-strong">
                                {copy.matchTagCs}
                              </span>
                            ) : null}
                            {item.bonusPoints > 0 ? (
                              <span className="rounded bg-gold-soft px-1.5 py-0.5 font-bold text-gold-strong">
                                {format(copy.matchTagBonus, {
                                  pts: item.bonusPoints,
                                })}
                              </span>
                            ) : null}
                            {item.defconEarned ? (
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-bold text-navy">
                                {copy.matchTagDefcon}
                              </span>
                            ) : null}
                            {item.savesEarned > 0 ? (
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-bold text-navy">
                                {format(copy.matchTagSaves, {
                                  pts: item.savesEarned,
                                })}
                              </span>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-col items-end gap-0.5 tabular-nums">
                      {match.started ? (
                        <>
                          <span className="rounded-lg bg-danger/10 px-2 py-0.5 text-[length:var(--text-live-sub)] font-black text-danger">
                            {formatPointsText(item.livePoints, copy)}
                          </span>
                          {Math.abs(item.ranksSwung) >= 10 ? (
                            <span
                              dir="ltr"
                              className="font-heading text-[length:var(--text-live-micro)] font-extrabold text-danger"
                            >
                              {`▼ -${formatCompactRankSymbol(item.ranksSwung)}`}
                            </span>
                          ) : null}
                        </>
                      ) : (
                        <span className="rounded-lg bg-danger/10 px-2 py-0.5 text-[length:var(--text-live-micro)] font-extrabold text-danger">
                          {format(copy.matchEoShort, {
                            pct: Math.round(item.eoPercent),
                          })}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : showDodgedSection ? (
          /* Finished Match Relief: High-EO Rivals Who Blanked! */
          <div className="px-3.5 py-2.5">
            <div className="mb-2 flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="size-1.5 shrink-0 rounded-full bg-pitch-strong"
              />
              <p className="text-[length:var(--text-live-micro)] font-extrabold text-pitch-strong">
                {copy.matchDodgedHeading}
              </p>
            </div>

            <div className="space-y-1.5">
              {dodgedRivals.map((item) => (
                <div
                  key={item.player.id}
                  className="flex items-center justify-between gap-2"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <div className="live-trio-portrait-stage relative flex size-7 shrink-0 items-end justify-center overflow-hidden rounded-full">
                      <PlayerImage
                        code={item.player.code}
                        alt={item.player.webName}
                        size={110}
                        className="size-full object-cover object-top"
                      />
                    </div>
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <span
                        dir="ltr"
                        className="truncate text-[length:var(--text-live-body)] font-bold text-navy"
                      >
                        {item.player.webName}
                      </span>
                      <span className="text-[length:var(--text-live-micro)] text-slate-500 tabular-nums">
                        {format(copy.matchEoShort, {
                          pct: Math.round(item.eoPercent),
                        })}
                      </span>
                    </div>
                  </div>

                  <span className="shrink-0 rounded-lg bg-pitch-soft/80 px-2 py-0.5 text-[length:var(--text-live-micro)] font-extrabold text-pitch-strong tabular-nums">
                    {`${copy.matchBlankTag} · ${formatPointsText(item.livePoints, copy)}`}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>

      {/* Zone D: State-Aware Footer (Upcoming/Live = Who to Root For | FT = Turning Point + Match Details Link) */}
      {!match.finished ? (
        <div className="border-t border-slate-100 bg-slate-50/70 px-3.5 py-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[length:var(--text-live-micro)] font-extrabold text-navy">
              {rootForHints.length > 0 ? copy.rootForHeading : ""}
            </span>
            <Link
              href={fixtureHref}
              className="group inline-flex items-center gap-0.5 text-[length:var(--text-live-micro)] font-bold text-slate-500 transition-colors hover:text-navy"
            >
              <span>{copy.matchDetailsLink}</span>
              <ChevronRight
                aria-hidden="true"
                className="size-3 transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
              />
            </Link>
          </div>

          {rootForHints.length > 0 ? (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {rootForHints.map((hint, idx) => {
                const isDanger = hint.kind === "danger";
                const compactRanks = formatCompactRankSymbol(hint.ranksSwing);
                return (
                  <span
                    key={`${hint.eventType}-${hint.labelTarget}-${idx}`}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[length:var(--text-live-micro)] font-bold",
                      isDanger
                        ? "bg-danger/10 text-danger"
                        : "bg-pitch-soft text-pitch-strong"
                    )}
                  >
                    <span>{renderRootForLabel(hint, copy)}</span>
                    <span
                      dir="ltr"
                      className="inline-block font-heading font-black tabular-nums"
                    >
                      {isDanger ? `▼ -${compactRanks}` : `▲ +${compactRanks}`}
                    </span>
                  </span>
                );
              })}
            </div>
          ) : null}
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/70 px-3.5 py-2">
          {takeaway ? (
            <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-[length:var(--text-live-micro)] font-bold text-slate-600">
              <span className="leading-snug">
                {renderTakeawayLabel(takeaway, copy)}
              </span>
              <RankSwingBadge ranks={takeaway.ranksSwing} size="xs" />
            </div>
          ) : (
            <span />
          )}

          <Link
            href={fixtureHref}
            className="group inline-flex shrink-0 items-center gap-0.5 text-[length:var(--text-live-micro)] font-bold text-slate-500 transition-colors hover:text-navy"
          >
            <span>{copy.matchDetailsLink}</span>
            <ChevronRight
              aria-hidden="true"
              className="size-3 transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
            />
          </Link>
        </div>
      )}
    </article>
  );
});

const DesktopMatchStageCard = memo(function DesktopMatchStageCard({
  match,
  tier,
  gameweekId,
  liveAlertsByPlayer,
  locale,
  copy,
}: {
  match: MatchdayStakeCard;
  tier: LensTier;
  gameweekId: number;
  liveAlertsByPlayer: ReadonlyMap<number, EdgeRadarItem>;
  locale: Locale;
  copy: Dictionary["live"];
}) {
  const isLive = match.started && !match.finished;
  const verdict = tier === "near" ? match.verdict : match.verdictTop10k;
  const ranksSwung =
    tier === "near" ? match.ranksSwungNear : match.ranksSwungTop10k;
  const netPts =
    tier === "near" ? match.netMatchSwing : match.netMatchSwingTop10k;
  const rivalsAvg =
    tier === "near" ? match.nearRivalsAvgPoints : match.top10kRivalsAvgPoints;
  const rivalThreats =
    tier === "near" ? match.rivalThreats : match.rivalThreatsTop10k;
  const dodgedRivals =
    tier === "near" ? match.dodgedRivals : match.dodgedRivalsTop10k;
  const rootForHints =
    tier === "near" ? match.rootForHints : match.rootForHintsTop10k;
  const takeaway = tier === "near" ? match.takeaway : match.takeawayTop10k;

  const hasRankSwing = match.started && Math.abs(ranksSwung) >= 10;
  const showRivalsSection = rivalThreats.length > 0;
  const showDodgedSection =
    !showRivalsSection &&
    match.finished &&
    verdict !== "negative" &&
    dodgedRivals.length > 0;

  const upcomingOwnedLabel =
    match.ownedActive.length === 0
      ? copy.matchUpcomingNoneOwned
      : match.ownedActive.length === 1
        ? copy.matchUpcomingOneOwned
        : format(copy.matchUpcomingMultiOwned, {
            count: match.ownedActive.length,
          });

  const netPtsSignStr =
    netPts > 0
      ? `+${netPts.toFixed(1)}`
      : netPts < 0
        ? netPts.toFixed(1)
        : "0.0";
  const netPtsParts = copy.matchScoreNet.split("{val}");
  const fixtureHref = `/${locale}/fixtures?gw=${gameweekId}&match=${match.fixtureId}`;

  return (
    <article
      id={`live-match-card-${match.fixtureId}`}
      className="live-card-cv flex h-full flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs transition-shadow hover:shadow-md"
    >
      {/* Dark Royal Navy Broadcast Match Scoreboard Banner */}
      <div className="live-match-stage-banner shrink-0 px-4 py-3.5 text-white">
        <div className="flex items-center justify-between gap-2">
          {isLive ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-pitch px-2.5 py-0.5 text-[length:var(--text-live-micro)] font-black text-navy-deep">
              <span className="size-1.5 rounded-full bg-navy-deep animate-live-pulse" />
              <span dir="ltr" className="inline-block tabular-nums">
                {match.minutes > 0
                  ? format(copy.matchLiveMinBadge, { min: match.minutes })
                  : copy.liveBadge}
              </span>
            </span>
          ) : match.finished ? (
            <span className="rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[length:var(--text-live-micro)] font-extrabold text-white/90">
              {copy.badgeFullTime}
            </span>
          ) : match.kickoffTime ? (
            <LocalTime
              iso={match.kickoffTime}
              locale={locale}
              variant="fixtureKickoff"
              className="rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[length:var(--text-live-micro)] font-bold text-white/85"
            />
          ) : (
            <span />
          )}

          <Link
            href={fixtureHref}
            className="group inline-flex h-7.5 items-center gap-1 rounded-lg border border-white/15 bg-white/10 px-2.5 text-[length:var(--text-live-micro)] font-bold text-white/90 transition-colors hover:border-pitch/50 hover:bg-white/16 hover:text-white"
          >
            <span>{copy.matchDetailsLink}</span>
            <ChevronRight
              aria-hidden="true"
              className="size-3.5 transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
            />
          </Link>
        </div>

        {/* Center Stadium Scoreboard */}
        <div
          dir="ltr"
          className="mt-2.5 flex items-center justify-center gap-3.5 tabular-nums"
        >
          <div className="flex min-w-0 flex-1 items-center justify-end gap-2">
            <span className="font-heading text-lg font-black tracking-wide text-white">
              {match.homeShort}
            </span>
            <TeamBadge
              code={match.homeCode}
              shortName={match.homeShort}
              className="size-8 shrink-0 drop-shadow-xs"
            />
          </div>

          {match.started ? (
            <span
              className={cn(
                "shrink-0 rounded-xl px-3.5 py-1 font-heading text-xl leading-none font-black tracking-tight shadow-xs",
                isLive
                  ? "bg-pitch text-navy-deep"
                  : "bg-white/12 text-white ring-1 ring-white/15"
              )}
            >
              {match.homeScore ?? 0} - {match.awayScore ?? 0}
            </span>
          ) : match.kickoffTime ? (
            <LocalTime
              iso={match.kickoffTime}
              locale={locale}
              variant="time"
              className="shrink-0 rounded-xl bg-white/12 px-3.5 py-1 font-heading text-sm font-extrabold text-white ring-1 ring-white/15"
            />
          ) : (
            <span className="font-heading text-lg font-black text-white/50">
              –
            </span>
          )}

          <div className="flex min-w-0 flex-1 items-center justify-start gap-2">
            <TeamBadge
              code={match.awayCode}
              shortName={match.awayShort}
              className="size-8 shrink-0 drop-shadow-xs"
            />
            <span className="font-heading text-lg font-black tracking-wide text-white">
              {match.awayShort}
            </span>
          </div>
        </div>

        {/* 3-Pillar Match Impact Ticker */}
        <div className="mt-3.5 grid grid-cols-3 border-t border-white/12 pt-2.5 text-center tabular-nums">
          <div className="flex flex-col items-center justify-center px-1.5">
            <span className="text-[length:var(--text-live-micro)] font-bold text-white/70">
              {copy.matchScoreYours}
            </span>
            <span className="mt-0.5 font-heading text-[length:var(--text-live-sec-title)] font-black text-white">
              {match.started
                ? formatPointsText(match.yourMatchPoints, copy)
                : upcomingOwnedLabel}
            </span>
          </div>

          <div className="flex flex-col items-center justify-center border-s border-white/10 px-1.5">
            <span className="text-[length:var(--text-live-micro)] font-bold text-white/70">
              {copy.matchScoreRivals}
            </span>
            {match.started ? (
              <div className="mt-0.5 flex flex-wrap items-baseline justify-center gap-1.5">
                <span
                  dir="ltr"
                  className="font-heading text-[length:var(--text-live-sec-title)] font-black text-white"
                >
                  {rivalsAvg.toFixed(1)}
                </span>
                <span
                  className={cn(
                    "inline-flex items-baseline gap-1 text-[length:var(--text-live-micro)] font-extrabold whitespace-nowrap",
                    netPts >= 0.5
                      ? "text-pitch"
                      : netPts <= -0.5
                        ? "live-delta-pct-down"
                        : "text-white/60"
                  )}
                >
                  <span>{netPtsParts[0].trim()}</span>
                  <span dir="ltr" className="inline-block font-heading">
                    {netPtsSignStr}
                  </span>
                  {netPtsParts[1]?.trim() ? (
                    <span>{netPtsParts[1].trim()}</span>
                  ) : null}
                </span>
              </div>
            ) : (
              <span className="mt-0.5 font-heading text-[length:var(--text-live-sec-title)] font-black text-white/45">
                –
              </span>
            )}
          </div>

          <div className="flex flex-col items-center justify-center border-s border-white/10 px-1.5">
            <span className="text-[length:var(--text-live-micro)] font-bold text-white/70">
              {copy.colClubNet}
            </span>
            <div className="mt-0.5">
              {hasRankSwing ? (
                <span
                  dir="ltr"
                  className={cn(
                    "inline-flex items-center rounded-lg px-2.5 py-0.5 font-heading text-xs font-black whitespace-nowrap",
                    ranksSwung > 0 ? "live-arrow-up" : "live-arrow-down"
                  )}
                >
                  {ranksSwung > 0
                    ? `▲ +${formatCompactRankSymbol(ranksSwung)}`
                    : `▼ -${formatCompactRankSymbol(ranksSwung)}`}
                </span>
              ) : (
                <span className="inline-flex items-center rounded-lg bg-white/10 px-2.5 py-0.5 text-[length:var(--text-live-micro)] font-bold text-white/80">
                  {match.started ? copy.matchVerdictNeutral : upcomingOwnedLabel}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Face-to-Face 2-Column Players Arena: Your Players vs Rival Threats */}
      <div className="grid flex-1 grid-cols-2">
        {/* Column 1: Your Players */}
        <div className="flex flex-col border-e border-slate-100">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-pitch-soft/45 px-3.5 py-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <span
                aria-hidden="true"
                className="size-1.5 shrink-0 rounded-full bg-pitch-strong"
              />
              <h3 className="truncate text-[length:var(--text-live-sub)] font-extrabold text-navy">
                {copy.matchOwnedHeading}
              </h3>
            </div>
            {match.started && match.ownedActive.length > 0 ? (
              <span className="shrink-0 rounded-md bg-white px-2 py-0.5 font-heading text-[length:var(--text-live-micro)] font-black text-pitch-strong tabular-nums shadow-2xs">
                {formatPointsText(match.yourMatchPoints, copy)}
              </span>
            ) : null}
          </div>

          <div className="flex-1 p-3">
            {match.ownedActive.length === 0 && match.ownedBench.length === 0 ? (
              <div className="flex h-full min-h-20 items-center justify-center text-center">
                <p className="text-[length:var(--text-live-sub)] font-semibold text-slate-400">
                  {copy.matchNoOwned}
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {match.ownedActive.map((item) => {
                  const eoVal =
                    tier === "near" ? item.eoPercent : item.top10kEoPercent;
                  const playerSwing =
                    tier === "near"
                      ? item.ranksSwungNear
                      : item.ranksSwungTop10k;
                  const liveAlert = isLive
                    ? liveAlertsByPlayer.get(item.player.id)
                    : undefined;
                  const showCleanSheet =
                    item.cleanSheet && item.player.positionId <= 3;
                  const hasTags =
                    item.goals > 0 ||
                    item.assists > 0 ||
                    showCleanSheet ||
                    item.bonusPoints > 0 ||
                    item.defconEarned ||
                    item.savesEarned > 0 ||
                    item.yellowCards > 0 ||
                    item.redCards > 0 ||
                    Boolean(liveAlert);

                  return (
                    <div
                      key={item.player.id}
                      className="rounded-xl border border-slate-100 bg-slate-50/55 p-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <div className="live-trio-portrait-stage relative flex size-9 shrink-0 items-end justify-center overflow-hidden rounded-full">
                            <PlayerImage
                              code={item.player.code}
                              alt={item.player.webName}
                              size={110}
                              className="size-full object-cover object-top"
                            />
                          </div>

                          <div className="min-w-0">
                            <div className="flex items-center gap-1">
                              <span
                                dir="ltr"
                                className="truncate text-[length:var(--text-live-body)] font-extrabold text-navy"
                              >
                                {item.player.webName}
                              </span>
                              {item.multiplier >= 2 ? (
                                <span
                                  dir="ltr"
                                  className="shrink-0 rounded bg-navy px-1 py-0.5 font-heading text-[length:var(--text-badge-micro)] font-black text-pitch"
                                >
                                  {item.multiplier}×
                                </span>
                              ) : null}
                            </div>
                            <span className="mt-0.5 block truncate text-[length:var(--text-live-micro)] font-semibold text-slate-400 tabular-nums">
                              {format(copy.matchEoShort, {
                                pct: Math.round(eoVal),
                              })}
                            </span>
                          </div>
                        </div>

                        <div className="flex shrink-0 flex-col items-end gap-0.5 tabular-nums">
                          {match.started ? (
                            <>
                              <span className="rounded-lg bg-white px-2 py-0.5 text-[length:var(--text-live-micro)] font-black text-navy shadow-2xs ring-1 ring-slate-200/70">
                                {formatPointsText(item.multipliedPoints, copy)}
                              </span>
                              {Math.abs(playerSwing) >= 10 ? (
                                <span
                                  dir="ltr"
                                  className={cn(
                                    "font-heading text-[length:var(--text-live-micro)] font-extrabold",
                                    playerSwing > 0
                                      ? "text-pitch-strong"
                                      : "text-danger"
                                  )}
                                >
                                  {playerSwing > 0
                                    ? `▲ +${formatCompactRankSymbol(playerSwing)}`
                                    : `▼ -${formatCompactRankSymbol(playerSwing)}`}
                                </span>
                              ) : null}
                            </>
                          ) : (
                            <span className="text-xs font-bold text-slate-300">
                              –
                            </span>
                          )}
                        </div>
                      </div>

                      {hasTags ? (
                        <div className="mt-2 flex flex-wrap items-center gap-1 text-[length:var(--text-live-micro)]">
                          {item.goals > 0 ? (
                            <span className="rounded bg-pitch-soft px-1.5 py-0.5 font-bold text-pitch-strong">
                              {formatGoalTag(item.goals, copy)}
                            </span>
                          ) : null}
                          {item.assists > 0 ? (
                            <span className="rounded bg-pitch-soft px-1.5 py-0.5 font-bold text-pitch-strong">
                              {formatAssistTag(item.assists, copy)}
                            </span>
                          ) : null}
                          {showCleanSheet ? (
                            <span className="rounded bg-sky-soft px-1.5 py-0.5 font-bold text-sky-strong">
                              {copy.matchTagCs}
                            </span>
                          ) : null}
                          {item.bonusPoints > 0 ? (
                            <span className="rounded bg-gold-soft px-1.5 py-0.5 font-bold text-gold-strong">
                              {format(copy.matchTagBonus, {
                                pts: item.bonusPoints,
                              })}
                            </span>
                          ) : null}
                          {item.defconEarned ? (
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-bold text-navy">
                              {copy.matchTagDefcon}
                            </span>
                          ) : null}
                          {item.savesEarned > 0 ? (
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-bold text-navy">
                              {format(copy.matchTagSaves, {
                                pts: item.savesEarned,
                              })}
                            </span>
                          ) : null}
                          {item.yellowCards > 0 ? (
                            <span className="rounded bg-gold-soft/80 px-1.5 py-0.5 font-bold text-gold-strong">
                              {copy.matchTagYellow}
                            </span>
                          ) : null}
                          {item.redCards > 0 ? (
                            <span className="rounded bg-danger/12 px-1.5 py-0.5 font-bold text-danger">
                              {copy.matchTagRed}
                            </span>
                          ) : null}
                          {liveAlert ? (
                            <span className="rounded bg-navy px-1.5 py-0.5 font-bold text-pitch">
                              {describeLiveRadarItem(liveAlert, copy)}
                            </span>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  );
                })}

                {match.ownedBench.length > 0 ? (
                  <div
                    className={cn(
                      "space-y-1.5",
                      match.ownedActive.length > 0 &&
                        "border-t border-dashed border-slate-200 pt-2"
                    )}
                  >
                    {match.ownedBench.map((b) => (
                      <div
                        key={b.player.id}
                        className="flex items-center justify-between gap-2 rounded-lg bg-slate-50/80 px-2.5 py-1.5 text-slate-500"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <div className="live-trio-portrait-stage relative flex size-7 shrink-0 items-end justify-center overflow-hidden rounded-full opacity-85">
                            <PlayerImage
                              code={b.player.code}
                              alt={b.player.webName}
                              size={110}
                              className="size-full object-cover object-top"
                            />
                          </div>
                          <span
                            dir="ltr"
                            className="truncate text-[length:var(--text-live-sub)] font-bold text-slate-600"
                          >
                            {b.player.webName}
                          </span>
                          <span className="shrink-0 rounded bg-slate-200/70 px-1.5 py-0.5 text-[length:var(--text-badge-micro)] font-bold text-slate-600">
                            {copy.matchBenchTag}
                          </span>
                        </div>
                        <span className="shrink-0 text-[length:var(--text-live-micro)] font-bold text-slate-600 tabular-nums">
                          {match.started
                            ? formatPointsText(b.rawPoints, copy)
                            : "–"}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            )}
          </div>
        </div>

        {/* Column 2: Rival Threats OR Dodged Blanked Stars */}
        <div className="flex flex-col">
          <div
            className={cn(
              "flex items-center justify-between gap-2 border-b border-slate-100 px-3.5 py-2",
              showDodgedSection ? "bg-pitch-soft/35" : "bg-danger/6"
            )}
          >
            <div className="flex min-w-0 items-center gap-1.5">
              <span
                aria-hidden="true"
                className={cn(
                  "size-1.5 shrink-0 rounded-full",
                  showDodgedSection ? "bg-pitch-strong" : "bg-danger"
                )}
              />
              <h3
                className={cn(
                  "truncate text-[length:var(--text-live-sub)] font-extrabold",
                  showDodgedSection ? "text-pitch-strong" : "text-danger"
                )}
              >
                {showDodgedSection
                  ? copy.matchDodgedHeading
                  : match.started
                    ? copy.matchRivalsHeading
                    : copy.matchRivalsWatchHeading}
              </h3>
            </div>
          </div>

          <div className="flex-1 p-3">
            {showRivalsSection ? (
              <div className="space-y-2.5">
                {rivalThreats.map((item) => {
                  const showCleanSheet =
                    item.cleanSheet && item.player.positionId <= 3;
                  const hasTags =
                    match.started &&
                    (item.goals > 0 ||
                      item.assists > 0 ||
                      showCleanSheet ||
                      item.bonusPoints > 0 ||
                      item.defconEarned ||
                      item.savesEarned > 0);

                  return (
                    <div
                      key={item.player.id}
                      className="rounded-xl border border-danger/15 bg-danger/5 p-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <div className="live-trio-portrait-stage relative flex size-9 shrink-0 items-end justify-center overflow-hidden rounded-full">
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
                            <span className="mt-0.5 block truncate text-[length:var(--text-live-micro)] text-slate-500 tabular-nums">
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

                        <div className="flex shrink-0 flex-col items-end gap-0.5 tabular-nums">
                          {match.started ? (
                            <>
                              <span className="rounded-lg bg-danger/10 px-2 py-0.5 text-[length:var(--text-live-micro)] font-black text-danger">
                                {formatPointsText(item.livePoints, copy)}
                              </span>
                              {Math.abs(item.ranksSwung) >= 10 ? (
                                <span
                                  dir="ltr"
                                  className="font-heading text-[length:var(--text-live-micro)] font-extrabold text-danger"
                                >
                                  {`▼ -${formatCompactRankSymbol(item.ranksSwung)}`}
                                </span>
                              ) : null}
                            </>
                          ) : (
                            <span className="rounded-lg bg-danger/10 px-2 py-0.5 text-[length:var(--text-live-micro)] font-extrabold text-danger">
                              {format(copy.matchEoShort, {
                                pct: Math.round(item.eoPercent),
                              })}
                            </span>
                          )}
                        </div>
                      </div>

                      {hasTags ? (
                        <div className="mt-2 flex flex-wrap items-center gap-1 text-[length:var(--text-live-micro)]">
                          {item.goals > 0 ? (
                            <span className="rounded bg-danger/10 px-1.5 py-0.5 font-bold text-danger">
                              {formatGoalTag(item.goals, copy)}
                            </span>
                          ) : null}
                          {item.assists > 0 ? (
                            <span className="rounded bg-danger/10 px-1.5 py-0.5 font-bold text-danger">
                              {formatAssistTag(item.assists, copy)}
                            </span>
                          ) : null}
                          {showCleanSheet ? (
                            <span className="rounded bg-sky-soft px-1.5 py-0.5 font-bold text-sky-strong">
                              {copy.matchTagCs}
                            </span>
                          ) : null}
                          {item.bonusPoints > 0 ? (
                            <span className="rounded bg-gold-soft px-1.5 py-0.5 font-bold text-gold-strong">
                              {format(copy.matchTagBonus, {
                                pts: item.bonusPoints,
                              })}
                            </span>
                          ) : null}
                          {item.defconEarned ? (
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-bold text-navy">
                              {copy.matchTagDefcon}
                            </span>
                          ) : null}
                          {item.savesEarned > 0 ? (
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-bold text-navy">
                              {format(copy.matchTagSaves, {
                                pts: item.savesEarned,
                              })}
                            </span>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : showDodgedSection ? (
              <div className="space-y-2.5">
                {dodgedRivals.map((item) => (
                  <div
                    key={item.player.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-pitch-strong/15 bg-pitch-soft/25 p-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <div className="live-trio-portrait-stage relative flex size-9 shrink-0 items-end justify-center overflow-hidden rounded-full">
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
                        <span className="mt-0.5 block truncate text-[length:var(--text-live-micro)] text-slate-500 tabular-nums">
                          {format(copy.matchEoShort, {
                            pct: Math.round(item.eoPercent),
                          })}
                        </span>
                      </div>
                    </div>

                    <span className="shrink-0 rounded-lg bg-pitch-soft px-2 py-0.5 text-[length:var(--text-live-micro)] font-extrabold text-pitch-strong tabular-nums">
                      {`${copy.matchBlankTag} · ${formatPointsText(item.livePoints, copy)}`}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex h-full min-h-20 items-center justify-center text-center">
                <p className="text-[length:var(--text-live-sub)] font-semibold text-slate-400">
                  {copy.matchNoRivals}
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* State-Aware Bottom Takeaway / Who-to-Root-For Bar */}
      {!match.finished && rootForHints.length > 0 ? (
        <div className="shrink-0 border-t border-slate-100 bg-slate-50/80 px-4 py-2.5">
          <p className="mb-1.5 text-[length:var(--text-live-micro)] font-extrabold text-navy">
            {copy.rootForHeading}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {rootForHints.map((hint, idx) => {
              const isDanger = hint.kind === "danger";
              const compactRanks = formatCompactRankSymbol(hint.ranksSwing);
              return (
                <span
                  key={`${hint.eventType}-${hint.labelTarget}-${idx}`}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[length:var(--text-live-micro)] font-bold",
                    isDanger
                      ? "bg-danger/10 text-danger"
                      : "bg-pitch-soft text-pitch-strong"
                  )}
                >
                  <span>{renderRootForLabel(hint, copy)}</span>
                  <span
                    dir="ltr"
                    className="inline-block font-heading font-black tabular-nums"
                  >
                    {isDanger ? `▼ -${compactRanks}` : `▲ +${compactRanks}`}
                  </span>
                </span>
              );
            })}
          </div>
        </div>
      ) : match.finished && takeaway ? (
        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/80 px-4 py-2.5">
          <div className="flex min-w-0 flex-wrap items-center gap-2 text-[length:var(--text-live-sub)] font-bold text-navy">
            <span>{renderTakeawayLabel(takeaway, copy)}</span>
            <RankSwingBadge ranks={takeaway.ranksSwing} size="xs" />
          </div>
        </div>
      ) : null}
    </article>
  );
});

export function LiveMatchdayRadar({
  edgeRadar,
  matchdayStakes,
  gameweekId,
  locale,
}: {
  edgeRadar: EdgeRadarItem[];
  matchdayStakes: MatchdayStakeCard[];
  gameweekId: number;
  locale: Locale;
}) {
  const copy = getDictionary(locale).live;
  const isDesktop = useIsDesktop();
  const [filter, setFilter] = useState<MatchFilterMode>("all");
  const [tier, setTier] = useState<LensTier>("near");
  const [, startTransition] = useTransition();

  const handleSetFilter = (next: MatchFilterMode) => {
    startTransition(() => setFilter(next));
  };
  const handleSetTier = (next: LensTier) => {
    startTransition(() => setTier(next));
  };

  const liveUrgentAlerts = useMemo(
    () => edgeRadar.filter((item) => item.isLiveUrgent),
    [edgeRadar]
  );

  const liveAlertsByPlayer = useMemo(() => {
    const map = new Map<number, EdgeRadarItem>();
    for (const item of liveUrgentAlerts) {
      if (!map.has(item.player.id)) {
        map.set(item.player.id, item);
      }
    }
    return map;
  }, [liveUrgentAlerts]);

  const stats = useMemo(() => {
    let liveCount = 0;
    let mineCount = 0;
    let helpedCount = 0;
    let hurtCount = 0;
    let upcomingCount = 0;
    let bestMatch: MatchdayStakeCard | null = null;
    let worstMatch: MatchdayStakeCard | null = null;

    for (const m of matchdayStakes) {
      if (m.started && !m.finished) liveCount += 1;
      if (!m.started) upcomingCount += 1;
      if (m.ownedActive.length > 0) mineCount += 1;

      const verdict = tier === "near" ? m.verdict : m.verdictTop10k;
      const swing = tier === "near" ? m.ranksSwungNear : m.ranksSwungTop10k;

      if (m.started) {
        if (verdict === "positive") helpedCount += 1;
        else if (verdict === "negative") hurtCount += 1;

        if (
          swing > 0 &&
          (!bestMatch ||
            swing >
              (tier === "near"
                ? bestMatch.ranksSwungNear
                : bestMatch.ranksSwungTop10k))
        ) {
          bestMatch = m;
        }
        if (
          swing < 0 &&
          (!worstMatch ||
            swing <
              (tier === "near"
                ? worstMatch.ranksSwungNear
                : worstMatch.ranksSwungTop10k))
        ) {
          worstMatch = m;
        }
      }
    }

    return {
      liveCount,
      mineCount,
      helpedCount,
      hurtCount,
      upcomingCount,
      bestMatch,
      worstMatch,
    };
  }, [matchdayStakes, tier]);

  const visibleMatches = useMemo(() => {
    const filtered = matchdayStakes.filter((m) => {
      if (filter === "live") return m.started && !m.finished;
      if (filter === "mine") return m.ownedActive.length > 0;
      const verdict = tier === "near" ? m.verdict : m.verdictTop10k;
      if (filter === "helped") return m.started && verdict === "positive";
      if (filter === "hurt") return m.started && verdict === "negative";
      return true;
    });

    return [...filtered].sort((a, b) => {
      const aState = a.started && !a.finished ? 0 : !a.started ? 1 : 2;
      const bState = b.started && !b.finished ? 0 : !b.started ? 1 : 2;
      if (aState !== bState) return aState - bState;
      const aSwing = Math.abs(
        tier === "near" ? a.ranksSwungNear : a.ranksSwungTop10k
      );
      const bSwing = Math.abs(
        tier === "near" ? b.ranksSwungNear : b.ranksSwungTop10k
      );
      if (aState === 2 && aSwing !== bSwing) {
        return bSwing - aSwing;
      }
      const aHasOwned = a.ownedActive.length > 0 ? 0 : 1;
      const bHasOwned = b.ownedActive.length > 0 ? 0 : 1;
      if (aHasOwned !== bHasOwned) return aHasOwned - bHasOwned;
      const ta = a.kickoffTime ? Date.parse(a.kickoffTime) : 0;
      const tb = b.kickoffTime ? Date.parse(b.kickoffTime) : 0;
      return ta - tb;
    });
  }, [matchdayStakes, filter, tier]);

  const activeBestSwing = stats.bestMatch
    ? tier === "near"
      ? stats.bestMatch.ranksSwungNear
      : stats.bestMatch.ranksSwungTop10k
    : 0;
  const activeWorstSwing = stats.worstMatch
    ? tier === "near"
      ? stats.worstMatch.ranksSwungNear
      : stats.worstMatch.ranksSwungTop10k
    : 0;
  const activeBestRivalsAvg = stats.bestMatch
    ? tier === "near"
      ? stats.bestMatch.nearRivalsAvgPoints
      : stats.bestMatch.top10kRivalsAvgPoints
    : 0;
  const activeWorstRivalsAvg = stats.worstMatch
    ? tier === "near"
      ? stats.worstMatch.nearRivalsAvgPoints
      : stats.worstMatch.top10kRivalsAvgPoints
    : 0;
  const activeBestNet = stats.bestMatch
    ? tier === "near"
      ? stats.bestMatch.netMatchSwing
      : stats.bestMatch.netMatchSwingTop10k
    : 0;
  const activeWorstNet = stats.worstMatch
    ? tier === "near"
      ? stats.worstMatch.netMatchSwing
      : stats.worstMatch.netMatchSwingTop10k
    : 0;
  const netLabelParts = copy.matchScoreNet.split("{val}");

  function scrollToMatchCard(fixtureId: number) {
    const isVisible = visibleMatches.some((m) => m.fixtureId === fixtureId);
    if (!isVisible) {
      setFilter("all");
      requestAnimationFrame(() => {
        document
          .getElementById(`live-match-card-${fixtureId}`)
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
      });
      return;
    }
    document
      .getElementById(`live-match-card-${fixtureId}`)
      ?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  return (
    <div className="space-y-3.5">
      {/* Live-Only Urgent "One Action Away" Banner */}
      {liveUrgentAlerts.length > 0 ? (
        <section className="overflow-hidden rounded-2xl border border-pitch/45 bg-navy-deep p-3.5 text-white shadow-xs">
          <div className="mb-2.5 flex items-center gap-1.5">
            <Activity aria-hidden="true" className="size-3.5 text-pitch" />
            <h2 className="font-sans text-[length:var(--text-live-body)] font-extrabold text-white">
              {copy.matchEdgeLiveBanner}
            </h2>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {liveUrgentAlerts.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2 rounded-xl bg-white/8 px-3 py-2"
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

      {/* Mobile (< lg) Overview Pulse Header OR Desktop (lg+) 3-Card Bento Strip (never mounted simultaneously) */}
      {!isDesktop ? (
      <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
        <div className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className="h-4.5 w-1 shrink-0 rounded-full bg-pitch-strong"
              />
              <h2 className="font-sans text-sm font-extrabold tracking-tight text-navy sm:text-base">
                {copy.matchSectionTitle}
              </h2>
            </div>

            <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 ps-3 text-xs font-semibold tabular-nums">
              {stats.helpedCount > 0 ? (
                <span className="inline-flex items-center gap-1 text-pitch-strong">
                  <span
                    aria-hidden="true"
                    className="size-1.5 rounded-full bg-pitch-strong"
                  />
                  {format(copy.matchPulseHelpedCount, {
                    count: stats.helpedCount,
                  })}
                </span>
              ) : null}
              {stats.hurtCount > 0 ? (
                <span className="inline-flex items-center gap-1 text-danger">
                  <span
                    aria-hidden="true"
                    className="size-1.5 rounded-full bg-danger"
                  />
                  {format(copy.matchPulseHurtCount, {
                    count: stats.hurtCount,
                  })}
                </span>
              ) : null}
              {stats.upcomingCount > 0 ? (
                <span className="inline-flex items-center gap-1 text-slate-500">
                  <span
                    aria-hidden="true"
                    className="size-1.5 rounded-full bg-slate-400"
                  />
                  {format(copy.matchPulseLeftCount, {
                    count: stats.upcomingCount,
                  })}
                </span>
              ) : null}
            </div>
          </div>

          <div className="grid grid-cols-2 rounded-xl bg-slate-100 p-0.5 sm:inline-flex sm:shrink-0">
            <button
              type="button"
              onClick={() => handleSetTier("near")}
              className={cn(
                "h-8 cursor-pointer rounded-lg px-3 text-[length:var(--text-live-sub)] font-extrabold whitespace-nowrap transition-colors",
                tier === "near"
                  ? "bg-navy text-pitch shadow-2xs"
                  : "text-slate-600 hover:text-navy"
              )}
            >
              {copy.pitchEoMyRank}
            </button>
            <button
              type="button"
              onClick={() => handleSetTier("top10k")}
              className={cn(
                "h-8 cursor-pointer rounded-lg px-3 text-[length:var(--text-live-sub)] font-extrabold whitespace-nowrap transition-colors",
                tier === "top10k"
                  ? "bg-navy text-pitch shadow-2xs"
                  : "text-slate-600 hover:text-navy"
              )}
            >
              {copy.pitchEoTop10k}
            </button>
          </div>
        </div>

        {/* Best & Toughest Match Quick Strip */}
        {stats.bestMatch || stats.worstMatch ? (
          <div className="grid grid-cols-2 border-t border-slate-100 bg-slate-50/55">
            <div className="flex min-w-0 flex-col gap-1 border-e border-slate-100 px-3.5 py-2 sm:flex-row sm:items-center sm:justify-between sm:px-4">
              <span className="text-[length:var(--text-live-micro)] font-extrabold text-pitch-strong">
                {copy.matchPulseBestLabel}
              </span>
              {stats.bestMatch && activeBestSwing > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    dir="ltr"
                    className="inline-flex items-center gap-1 font-heading text-[length:var(--text-live-sub)] font-extrabold text-navy"
                  >
                    <TeamBadge
                      code={stats.bestMatch.homeCode}
                      shortName={stats.bestMatch.homeShort}
                      className="size-3.5 shrink-0"
                    />
                    <span>{stats.bestMatch.homeShort}</span>
                    <span className="text-slate-400">-</span>
                    <span>{stats.bestMatch.awayShort}</span>
                    <TeamBadge
                      code={stats.bestMatch.awayCode}
                      shortName={stats.bestMatch.awayShort}
                      className="size-3.5 shrink-0"
                    />
                  </span>
                  <RankSwingBadge ranks={activeBestSwing} size="xs" />
                </div>
              ) : (
                <span className="text-xs font-bold text-slate-300">–</span>
              )}
            </div>

            <div className="flex min-w-0 flex-col gap-1 px-3.5 py-2 sm:flex-row sm:items-center sm:justify-between sm:px-4">
              <span className="text-[length:var(--text-live-micro)] font-extrabold text-danger">
                {copy.matchPulseWorstLabel}
              </span>
              {stats.worstMatch && activeWorstSwing < 0 ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    dir="ltr"
                    className="inline-flex items-center gap-1 font-heading text-[length:var(--text-live-sub)] font-extrabold text-navy"
                  >
                    <TeamBadge
                      code={stats.worstMatch.homeCode}
                      shortName={stats.worstMatch.homeShort}
                      className="size-3.5 shrink-0"
                    />
                    <span>{stats.worstMatch.homeShort}</span>
                    <span className="text-slate-400">-</span>
                    <span>{stats.worstMatch.awayShort}</span>
                    <TeamBadge
                      code={stats.worstMatch.awayCode}
                      shortName={stats.worstMatch.awayShort}
                      className="size-3.5 shrink-0"
                    />
                  </span>
                  <RankSwingBadge ranks={activeWorstSwing} size="xs" />
                </div>
              ) : (
                <span className="text-xs font-bold text-slate-300">–</span>
              )}
            </div>
          </div>
        ) : null}
      </section>
      ) : (
      <section className="grid grid-cols-12 items-stretch gap-4">
        {/* Bento Card 1: Match Impact Overview + Lens Switcher */}
        <div className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs lg:col-span-4">
          <div>
            <div className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className="h-4.5 w-1 shrink-0 rounded-full bg-pitch-strong"
              />
              <h2 className="font-sans text-[length:var(--text-live-sec-title)] font-extrabold tracking-tight text-navy">
                {copy.matchSectionTitle}
              </h2>
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[length:var(--text-live-micro)] font-bold tabular-nums">
              {stats.helpedCount > 0 ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-pitch-soft px-2.5 py-0.5 text-pitch-strong">
                  <span
                    aria-hidden="true"
                    className="size-1.5 rounded-full bg-pitch-strong"
                  />
                  {format(copy.matchPulseHelpedCount, {
                    count: stats.helpedCount,
                  })}
                </span>
              ) : null}
              {stats.hurtCount > 0 ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-danger/10 px-2.5 py-0.5 text-danger">
                  <span
                    aria-hidden="true"
                    className="size-1.5 rounded-full bg-danger"
                  />
                  {format(copy.matchPulseHurtCount, {
                    count: stats.hurtCount,
                  })}
                </span>
              ) : null}
              {stats.upcomingCount > 0 ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-0.5 text-slate-600">
                  <span
                    aria-hidden="true"
                    className="size-1.5 rounded-full bg-slate-400"
                  />
                  {format(copy.matchPulseLeftCount, {
                    count: stats.upcomingCount,
                  })}
                </span>
              ) : null}
            </div>
          </div>

          <div className="grid grid-cols-2 rounded-xl bg-slate-100 p-0.5">
            <button
              type="button"
              onClick={() => handleSetTier("near")}
              className={cn(
                "h-8.5 cursor-pointer rounded-lg px-3 text-[length:var(--text-live-sub)] font-extrabold whitespace-nowrap transition-colors",
                tier === "near"
                  ? "bg-navy text-pitch shadow-2xs"
                  : "text-slate-600 hover:text-navy"
              )}
            >
              {copy.pitchEoMyRank}
            </button>
            <button
              type="button"
              onClick={() => handleSetTier("top10k")}
              className={cn(
                "h-8.5 cursor-pointer rounded-lg px-3 text-[length:var(--text-live-sub)] font-extrabold whitespace-nowrap transition-colors",
                tier === "top10k"
                  ? "bg-navy text-pitch shadow-2xs"
                  : "text-slate-600 hover:text-navy"
              )}
            >
              {copy.pitchEoTop10k}
            </button>
          </div>
        </div>

        {/* Bento Card 2: Best Match Interactive Spotlight */}
        {stats.bestMatch && activeBestSwing > 0 ? (
          <button
            type="button"
            onClick={() => scrollToMatchCard(stats.bestMatch!.fixtureId)}
            className="live-match-card-up group flex h-full w-full cursor-pointer flex-col justify-between gap-2.5 rounded-2xl p-4 text-start transition-all hover:-translate-y-0.5 hover:shadow-md lg:col-span-4"
          >
            <div className="flex w-full items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[length:var(--text-live-micro)] font-extrabold text-pitch-strong">
                <span
                  aria-hidden="true"
                  className="size-1.5 rounded-full bg-pitch-strong"
                />
                {copy.matchPulseBestLabel}
              </span>
              <RankSwingBadge ranks={activeBestSwing} />
            </div>

            <div
              dir="ltr"
              className="flex w-full items-center justify-center gap-2.5 py-0.5 text-[length:var(--text-live-sec-title)] font-extrabold text-navy tabular-nums"
            >
              <span className="inline-flex items-center gap-1.5">
                <TeamBadge
                  code={stats.bestMatch.homeCode}
                  shortName={stats.bestMatch.homeShort}
                  className="size-5.5 shrink-0"
                />
                <span className="font-heading tracking-wide">
                  {stats.bestMatch.homeShort}
                </span>
              </span>
              <span className="rounded-lg bg-navy px-2.5 py-0.5 font-heading text-sm font-black text-white">
                {stats.bestMatch.homeScore ?? 0} -{" "}
                {stats.bestMatch.awayScore ?? 0}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="font-heading tracking-wide">
                  {stats.bestMatch.awayShort}
                </span>
                <TeamBadge
                  code={stats.bestMatch.awayCode}
                  shortName={stats.bestMatch.awayShort}
                  className="size-5.5 shrink-0"
                />
              </span>
            </div>

            <div className="flex w-full items-center justify-between gap-2 border-t border-slate-100 pt-2 text-[length:var(--text-live-micro)] tabular-nums">
              <div className="flex items-center gap-2 text-slate-500">
                <span>
                  {copy.matchScoreYours}{" "}
                  <strong dir="ltr" className="font-heading text-navy">
                    {stats.bestMatch.yourMatchPoints}
                  </strong>
                </span>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <span>
                  {copy.matchScoreRivals}{" "}
                  <strong dir="ltr" className="font-heading text-slate-600">
                    {activeBestRivalsAvg.toFixed(1)}
                  </strong>
                </span>
              </div>
              <span className="inline-flex items-baseline gap-1 font-extrabold text-pitch-strong">
                <span>{netLabelParts[0].trim()}</span>
                <span dir="ltr" className="inline-block font-heading">
                  {activeBestNet > 0
                    ? `+${activeBestNet.toFixed(1)}`
                    : activeBestNet.toFixed(1)}
                </span>
                {netLabelParts[1]?.trim() ? (
                  <span>{netLabelParts[1].trim()}</span>
                ) : null}
              </span>
            </div>
          </button>
        ) : (
          <div className="live-match-card-neutral flex h-full flex-col justify-between rounded-2xl p-4 lg:col-span-4">
            <span className="inline-flex items-center gap-1.5 text-[length:var(--text-live-micro)] font-extrabold text-pitch-strong">
              <span
                aria-hidden="true"
                className="size-1.5 rounded-full bg-pitch-strong"
              />
              {copy.matchPulseBestLabel}
            </span>
            <p className="py-3 text-center text-sm font-bold text-slate-300">
              –
            </p>
            <span />
          </div>
        )}

        {/* Bento Card 3: Toughest Match Interactive Spotlight */}
        {stats.worstMatch && activeWorstSwing < 0 ? (
          <button
            type="button"
            onClick={() => scrollToMatchCard(stats.worstMatch!.fixtureId)}
            className="live-match-card-down group flex h-full w-full cursor-pointer flex-col justify-between gap-2.5 rounded-2xl p-4 text-start transition-all hover:-translate-y-0.5 hover:shadow-md lg:col-span-4"
          >
            <div className="flex w-full items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[length:var(--text-live-micro)] font-extrabold text-danger">
                <span
                  aria-hidden="true"
                  className="size-1.5 rounded-full bg-danger"
                />
                {copy.matchPulseWorstLabel}
              </span>
              <RankSwingBadge ranks={activeWorstSwing} />
            </div>

            <div
              dir="ltr"
              className="flex w-full items-center justify-center gap-2.5 py-0.5 text-[length:var(--text-live-sec-title)] font-extrabold text-navy tabular-nums"
            >
              <span className="inline-flex items-center gap-1.5">
                <TeamBadge
                  code={stats.worstMatch.homeCode}
                  shortName={stats.worstMatch.homeShort}
                  className="size-5.5 shrink-0"
                />
                <span className="font-heading tracking-wide">
                  {stats.worstMatch.homeShort}
                </span>
              </span>
              <span className="rounded-lg bg-navy px-2.5 py-0.5 font-heading text-sm font-black text-white">
                {stats.worstMatch.homeScore ?? 0} -{" "}
                {stats.worstMatch.awayScore ?? 0}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="font-heading tracking-wide">
                  {stats.worstMatch.awayShort}
                </span>
                <TeamBadge
                  code={stats.worstMatch.awayCode}
                  shortName={stats.worstMatch.awayShort}
                  className="size-5.5 shrink-0"
                />
              </span>
            </div>

            <div className="flex w-full items-center justify-between gap-2 border-t border-slate-100 pt-2 text-[length:var(--text-live-micro)] tabular-nums">
              <div className="flex items-center gap-2 text-slate-500">
                <span>
                  {copy.matchScoreYours}{" "}
                  <strong dir="ltr" className="font-heading text-navy">
                    {stats.worstMatch.yourMatchPoints}
                  </strong>
                </span>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <span>
                  {copy.matchScoreRivals}{" "}
                  <strong dir="ltr" className="font-heading text-slate-600">
                    {activeWorstRivalsAvg.toFixed(1)}
                  </strong>
                </span>
              </div>
              <span className="inline-flex items-baseline gap-1 font-extrabold text-danger">
                <span>{netLabelParts[0].trim()}</span>
                <span dir="ltr" className="inline-block font-heading">
                  {activeWorstNet > 0
                    ? `+${activeWorstNet.toFixed(1)}`
                    : activeWorstNet.toFixed(1)}
                </span>
                {netLabelParts[1]?.trim() ? (
                  <span>{netLabelParts[1].trim()}</span>
                ) : null}
              </span>
            </div>
          </button>
        ) : (
          <div className="live-match-card-neutral flex h-full flex-col justify-between rounded-2xl p-4 lg:col-span-4">
            <span className="inline-flex items-center gap-1.5 text-[length:var(--text-live-micro)] font-extrabold text-danger">
              <span
                aria-hidden="true"
                className="size-1.5 rounded-full bg-danger"
              />
              {copy.matchPulseWorstLabel}
            </span>
            <p className="py-3 text-center text-sm font-bold text-slate-300">
              –
            </p>
            <span />
          </div>
        )}
      </section>
      )}

      {/* Smart Filter Pills */}
      <div className="flex flex-wrap items-center gap-1.5 lg:gap-2">
        <button
          type="button"
          onClick={() => handleSetFilter("all")}
          className={cn(
            "h-8 cursor-pointer rounded-xl px-3 text-[length:var(--text-live-sub)] font-extrabold transition-colors lg:h-9 lg:px-3.5",
            filter === "all"
              ? "bg-navy text-white shadow-2xs"
              : "border border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-navy"
          )}
        >
          {format(copy.matchFilterAll, { count: matchdayStakes.length })}
        </button>

        <button
          type="button"
          onClick={() => handleSetFilter("mine")}
          className={cn(
            "h-8 cursor-pointer rounded-xl px-3 text-[length:var(--text-live-sub)] font-extrabold transition-colors lg:h-9 lg:px-3.5",
            filter === "mine"
              ? "bg-navy text-white shadow-2xs"
              : "border border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-navy"
          )}
        >
          {format(copy.matchFilterMine, { count: stats.mineCount })}
        </button>

        {stats.liveCount > 0 ? (
          <button
            type="button"
            onClick={() => handleSetFilter("live")}
            className={cn(
              "h-8 cursor-pointer rounded-xl px-3 text-[length:var(--text-live-sub)] font-extrabold transition-colors lg:h-9 lg:px-3.5",
              filter === "live"
                ? "bg-pitch text-navy-deep shadow-2xs"
                : "border border-pitch/45 bg-pitch-soft/60 text-pitch-strong hover:bg-pitch-soft"
            )}
          >
            {format(copy.matchFilterLive, { count: stats.liveCount })}
          </button>
        ) : null}

        {stats.helpedCount > 0 ? (
          <button
            type="button"
            onClick={() => handleSetFilter("helped")}
            className={cn(
              "h-8 cursor-pointer rounded-xl px-3 text-[length:var(--text-live-sub)] font-extrabold transition-colors lg:h-9 lg:px-3.5",
              filter === "helped"
                ? "bg-pitch-strong text-white shadow-2xs"
                : "border border-slate-200 bg-white text-pitch-strong hover:border-pitch-strong/40"
            )}
          >
            {format(copy.matchFilterHelped, { count: stats.helpedCount })}
          </button>
        ) : null}

        {stats.hurtCount > 0 ? (
          <button
            type="button"
            onClick={() => handleSetFilter("hurt")}
            className={cn(
              "h-8 cursor-pointer rounded-xl px-3 text-[length:var(--text-live-sub)] font-extrabold transition-colors lg:h-9 lg:px-3.5",
              filter === "hurt"
                ? "bg-danger text-white shadow-2xs"
                : "border border-slate-200 bg-white text-danger hover:border-danger/40"
            )}
          >
            {format(copy.matchFilterHurt, { count: stats.hurtCount })}
          </button>
        ) : null}
      </div>

      {/* Match Impact: Mobile Vertical Cards (< lg) | Desktop Uniform 2-Column Broadcast Cards (lg+) */}
      {visibleMatches.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white px-4 py-8 text-center text-xs font-semibold text-slate-500">
          {copy.matchFilterEmpty}
        </div>
      ) : !isDesktop ? (
          <div className="grid grid-cols-1 gap-3.5">
            {visibleMatches.map((match) => (
              <MatchImpactCard
                key={match.fixtureId}
                match={match}
                tier={tier}
                gameweekId={gameweekId}
                liveAlertsByPlayer={liveAlertsByPlayer}
                locale={locale}
                copy={copy}
              />
            ))}
          </div>
      ) : (
          <div className="grid grid-cols-2 items-stretch gap-5">
            {visibleMatches.map((match) => (
              <DesktopMatchStageCard
                key={match.fixtureId}
                match={match}
                tier={tier}
                gameweekId={gameweekId}
                liveAlertsByPlayer={liveAlertsByPlayer}
                locale={locale}
                copy={copy}
              />
            ))}
          </div>
      )}
    </div>
  );
}
