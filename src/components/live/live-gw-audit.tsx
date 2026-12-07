"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowLeftRight,
  Award,
  Flame,
  ShieldAlert,
  Target,
  TrendingUp,
} from "lucide-react";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type { LiveManagerDashboardData } from "@/server/services/live-rank";
import { cn } from "@/lib/utils";
import {
  formatChipName,
  formatCompactRankPlaces,
  formatPointsText,
  formatTierLabel,
} from "./live-format";

export function LiveGwAudit({
  data,
  locale,
  layout = "stack",
  hideMiniMilestones = false,
}: {
  data: LiveManagerDashboardData;
  locale: Locale;
  layout?: "rail" | "stack";
  hideMiniMilestones?: boolean;
}) {
  const copy = getDictionary(locale).live;
  const [transferTab, setTransferTab] = useState<"mine" | "popular">("mine");
  const { squad, rank, transfersReceipt, popularTransfers } = data;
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
  ];

  // Show up to 4 most relevant upcoming/reached rank milestones
  const relevantMilestones = (() => {
    const unreached = rank.milestones.filter((m) => m.pointsAway > 0);
    const reached = rank.milestones.filter((m) => m.pointsAway === 0);
    return [...unreached.slice(-3), ...reached.slice(0, 1)];
  })();

  const activeChipName = formatChipName(squad.activeChip, copy);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between px-0.5">
        <h2 className="text-[length:var(--text-live-sec-title)] font-extrabold text-navy sm:text-sm">
          {copy.auditSectionTitle}
        </h2>
        <span className="text-[length:var(--text-live-micro)] font-semibold text-muted-foreground tabular-nums">
          {format(copy.auditBenchSummary, {
            pts: formatPointsText(squad.benchPoints, copy),
          })}
        </span>
      </div>

      {/* Row 1: GW Transfers Receipt + Popular GW Moves & Captain Review */}
      <div
        className={cn(
          "grid grid-cols-1 gap-3",
          layout === "stack" && "lg:grid-cols-2"
        )}
      >
        {/* Card A: GW Transfers Net Impact + Popular GW Transfers */}
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/80 px-3.5 py-2.5">
            <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-[length:var(--text-live-micro)] font-extrabold">
              <button
                type="button"
                onClick={() => setTransferTab("mine")}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 transition",
                  transferTab === "mine"
                    ? "bg-navy text-white shadow-2xs"
                    : "text-slate-600 hover:text-navy"
                )}
              >
                <ArrowLeftRight aria-hidden="true" className="size-3" />
                <span>{copy.tabMyTransfers}</span>
              </button>
              <button
                type="button"
                onClick={() => setTransferTab("popular")}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 transition",
                  transferTab === "popular"
                    ? "bg-navy text-white shadow-2xs"
                    : "text-slate-600 hover:text-navy"
                )}
              >
                <Flame aria-hidden="true" className="size-3" />
                <span>{copy.tabPopularTransfers}</span>
              </button>
            </div>

            {transferTab === "mine" && transfersReceipt.mode === "made" ? (
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-[length:var(--text-live-micro)] font-extrabold tabular-nums",
                  transfersReceipt.netDiff > 0
                    ? "live-arrow-up-light"
                    : transfersReceipt.netDiff < 0
                      ? "live-arrow-down-light"
                      : "bg-slate-100 text-slate-700"
                )}
              >
                {transfersReceipt.netDiff > 0
                  ? format(copy.auditTransferNetGain, {
                      pts: formatPointsText(transfersReceipt.netDiff, copy),
                    })
                  : transfersReceipt.netDiff < 0
                    ? format(copy.auditTransferNetLoss, {
                        pts: formatPointsText(transfersReceipt.netDiff, copy),
                      })
                    : copy.auditTransferNetEven}
              </span>
            ) : null}
          </div>

          <div className="p-3">
            {transferTab === "popular" ? (
              popularTransfers.length === 0 ? (
                <p className="rounded-xl bg-slate-50 px-3 py-2.5 text-[length:var(--text-live-sub)] font-semibold text-slate-600">
                  {copy.popularTransfersEmpty}
                </p>
              ) : (
                <div className="space-y-2">
                  {popularTransfers.slice(0, 6).map((item) => (
                    <div
                      key={`${item.playerOut.id}-${item.playerIn.id}`}
                      className={cn(
                        "flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2",
                        item.isYourMove
                          ? "border-pitch-strong/35 bg-pitch-soft/35"
                          : "border-slate-100 bg-slate-50/60"
                      )}
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-[length:var(--text-live-sub)]">
                          <span className="rounded bg-pitch-soft px-1.5 py-0.5 text-[length:var(--text-live-micro)] font-extrabold text-pitch-strong">
                            {copy.auditTransferInLabel}
                          </span>
                          <TeamBadge
                            code={item.playerIn.teamCode}
                            shortName={item.playerIn.teamShort}
                            className="size-3.5 shrink-0"
                          />
                          <span dir="ltr" className="truncate font-extrabold text-navy">
                            {item.playerIn.webName}
                          </span>
                          <span className="font-bold text-pitch-strong tabular-nums">
                            ({item.inPoints})
                          </span>
                          {item.isYourMove ? (
                            <span className="rounded-full bg-navy px-1.5 py-0.5 text-[length:var(--text-badge-micro)] font-extrabold text-pitch">
                              {copy.popularMoveYours}
                            </span>
                          ) : null}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 text-[length:var(--text-live-micro)] text-slate-500">
                          <span className="rounded bg-danger/10 px-1.5 py-0.5 font-extrabold text-danger">
                            {copy.auditTransferOutLabel}
                          </span>
                          <TeamBadge
                            code={item.playerOut.teamCode}
                            shortName={item.playerOut.teamShort}
                            className="size-3 shrink-0"
                          />
                          <span dir="ltr" className="truncate font-semibold">
                            {item.playerOut.webName}
                          </span>
                          <span className="tabular-nums">({item.outPoints})</span>
                          <span>·</span>
                          <span className="font-semibold text-slate-600 tabular-nums">
                            {format(copy.popularTransfersShare, {
                              pct: item.percent.toFixed(1),
                            })}
                          </span>
                        </div>
                      </div>

                      <span
                        dir="ltr"
                        className={cn(
                          "shrink-0 rounded-lg px-2 py-1 text-[length:var(--text-live-body)] font-black tabular-nums",
                          item.pointsDiff > 0
                            ? "live-arrow-up-light"
                            : item.pointsDiff < 0
                              ? "live-arrow-down-light"
                              : "bg-slate-100 text-slate-600"
                        )}
                      >
                        {item.pointsDiff > 0
                          ? `+${item.pointsDiff}`
                          : item.pointsDiff}
                      </span>
                    </div>
                  ))}
                </div>
              )
            ) : transfersReceipt.mode === "chip" ? (
              <p className="rounded-xl bg-sky-soft/70 px-3 py-2.5 text-[length:var(--text-live-sub)] font-semibold text-navy">
                {format(copy.auditTransfersChipActive, {
                  chip: activeChipName ?? "",
                })}
              </p>
            ) : transfersReceipt.mode === "rolled" ? (
              <p className="rounded-xl bg-slate-50 px-3 py-2.5 text-[length:var(--text-live-sub)] font-semibold text-slate-600">
                {copy.auditTransfersRolled}
              </p>
            ) : (
              <div className="space-y-2">
                {transfersReceipt.moves.map((move) => (
                  <div
                    key={`${move.playerOut.id}-${move.playerIn.id}`}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/60 px-2.5 py-2"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-1.5 text-[length:var(--text-live-sub)]">
                        <span className="rounded bg-pitch-soft px-1.5 py-0.5 text-[length:var(--text-live-micro)] font-extrabold text-pitch-strong">
                          {copy.auditTransferInLabel}
                        </span>
                        <TeamBadge
                          code={move.playerIn.teamCode}
                          shortName={move.playerIn.teamShort}
                          className="size-3.5 shrink-0"
                        />
                        <span dir="ltr" className="truncate font-extrabold text-navy">
                          {move.playerIn.webName}
                        </span>
                        <span className="font-bold text-pitch-strong tabular-nums">
                          ({formatPointsText(move.inPoints, copy)})
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 text-[length:var(--text-live-sub)] text-slate-500">
                        <span className="rounded bg-danger/10 px-1.5 py-0.5 text-[length:var(--text-live-micro)] font-extrabold text-danger">
                          {copy.auditTransferOutLabel}
                        </span>
                        <TeamBadge
                          code={move.playerOut.teamCode}
                          shortName={move.playerOut.teamShort}
                          className="size-3.5 shrink-0"
                        />
                        <span dir="ltr" className="truncate font-semibold">
                          {move.playerOut.webName}
                        </span>
                        <span className="tabular-nums">
                          ({formatPointsText(move.outPoints, copy)})
                        </span>
                      </div>
                    </div>

                    <span
                      dir="ltr"
                      className={cn(
                        "shrink-0 rounded-lg px-2 py-1 text-[length:var(--text-live-body)] font-black tabular-nums",
                        move.pointsDiff > 0
                          ? "live-arrow-up-light"
                          : move.pointsDiff < 0
                            ? "live-arrow-down-light"
                            : "bg-slate-100 text-slate-600"
                      )}
                    >
                      {move.pointsDiff > 0
                        ? `+${move.pointsDiff}`
                        : move.pointsDiff}
                    </span>
                  </div>
                ))}

                {transfersReceipt.hitCost > 0 ? (
                  <p className="text-end text-[length:var(--text-live-micro)] font-bold text-danger tabular-nums">
                    {format(copy.auditTransferHitLabel, {
                      cost: formatPointsText(transfersReceipt.hitCost, copy),
                    })}
                  </p>
                ) : null}
              </div>
            )}
          </div>
        </section>

        {/* Card B: Captain Review & Tier Comparison */}
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
          <div className="flex items-center gap-1.5 border-b border-slate-100 bg-slate-50/80 px-3.5 py-2.5">
            <Award aria-hidden="true" className="size-3.5 text-pitch-strong" />
            <h3 className="text-[length:var(--text-live-body)] font-extrabold text-navy">
              {copy.auditCaptainTitle}
            </h3>
          </div>

          <div className="space-y-2.5 p-3">
            <div className="flex items-center gap-3">
              <div className="flex w-16 shrink-0 flex-col items-center text-center">
                <div className="relative flex size-11 items-end justify-center overflow-hidden rounded-xl bg-navy-deep">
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
                  className="mt-1 max-w-full truncate text-[length:var(--text-live-sub)] font-extrabold text-navy"
                >
                  {cap.yourCaptainName ?? "–"}
                </span>
                <span className="text-[length:var(--text-live-micro)] font-bold text-pitch-strong tabular-nums">
                  {formatPointsText(cap.yourCaptainPoints, copy)}
                </span>
              </div>

              <div className="min-w-0 flex-1 space-y-1.5">
                {capBars.map((row) => {
                  const widthPct = Math.max(
                    8,
                    Math.min(100, Math.round((row.val / maxCapVal) * 100))
                  );
                  return (
                    <div
                      key={row.label}
                      className="grid grid-cols-12 items-center gap-1.5 text-[length:var(--text-live-micro)] tabular-nums"
                    >
                      <span className="col-span-4 truncate font-semibold text-slate-600">
                        {row.label}
                      </span>
                      <div className="col-span-6 h-1.5 overflow-hidden rounded-full bg-slate-100">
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

            {cap.bestSquadAlternative ? (
              <p className="rounded-xl bg-gold-soft/55 px-2.5 py-2 text-[length:var(--text-live-sub)] font-semibold text-navy">
                {format(copy.auditCaptainMissedBest, {
                  name: cap.bestSquadAlternative.player.webName,
                  raw: formatPointsText(cap.bestSquadAlternative.rawPoints, copy),
                  extra: formatPointsText(
                    cap.bestSquadAlternative.missedExtraPoints,
                    copy
                  ),
                })}
              </p>
            ) : cap.yourCaptainPoints > 0 ? (
              <p className="rounded-xl bg-pitch-soft/75 px-2.5 py-2 text-[length:var(--text-live-sub)] font-bold text-pitch-strong">
                {copy.auditCaptainNailedBest}
              </p>
            ) : null}
          </div>
        </section>
      </div>

      {/* Row 2: Top Star vs Biggest Threat + Optional Mini Milestones */}
      <div
        className={cn(
          "grid grid-cols-1 gap-3",
          layout === "stack" && !hideMiniMilestones && "lg:grid-cols-12"
        )}
      >
        <div
          className={cn(
            "grid grid-cols-1 gap-2.5 sm:grid-cols-2",
            layout === "stack" && !hideMiniMilestones && "lg:col-span-7"
          )}
        >
          {/* Best Star (only if genuinely returned >= 4 pts!) */}
          <div className="live-star-card rounded-2xl p-3">
            <div className="flex items-center gap-1 text-[length:var(--text-live-micro)] font-extrabold text-pitch-strong">
              <TrendingUp aria-hidden="true" className="size-3" />
              <span>{copy.spotlightTopGain}</span>
            </div>
            {rank.starPlayer ? (
              <Link
                href={`${localePath(locale, "/players")}?player=${rank.starPlayer.player.id}`}
                className="mt-2 flex items-center justify-between gap-2.5"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <div className="relative flex size-10 shrink-0 items-end justify-center overflow-hidden rounded-xl bg-navy-deep">
                    <PlayerImage
                      code={rank.starPlayer.player.code}
                      alt={rank.starPlayer.player.webName}
                      size={110}
                      className="size-full object-contain object-bottom pt-0.5"
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1">
                      <TeamBadge
                        code={rank.starPlayer.player.teamCode}
                        shortName={rank.starPlayer.player.teamShort}
                        className="size-3.5 shrink-0"
                      />
                      <span
                        dir="ltr"
                        className="truncate text-[length:var(--text-live-body)] font-extrabold text-navy"
                      >
                        {rank.starPlayer.player.webName}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[length:var(--text-live-micro)] font-bold text-pitch-strong tabular-nums">
                      {format(copy.gainLabel, {
                        pts: rank.starPlayer.netImpactPoints.toFixed(1),
                      })}
                    </p>
                    {rank.starPlayer.ranksSwung >= 1_000 ? (
                      <p className="text-[length:var(--text-badge-micro)] font-extrabold text-navy tabular-nums">
                        {format(copy.ranksUpCompact, {
                          ranks: formatCompactRankPlaces(
                            rank.starPlayer.ranksSwung,
                            copy
                          ),
                        })}
                      </p>
                    ) : null}
                  </div>
                </div>
                <span className="shrink-0 rounded-lg bg-white/90 px-2 py-1 text-[length:var(--text-live-body)] font-black text-navy shadow-2xs tabular-nums">
                  {formatPointsText(rank.starPlayer.rawPoints, copy)}
                </span>
              </Link>
            ) : (
              <p className="mt-2 text-[length:var(--text-live-sub)] text-slate-600">
                {copy.auditNoStarYet}
              </p>
            )}
          </div>

          {/* Biggest Threat Against You */}
          <div className="live-killer-card rounded-2xl p-3">
            <div className="flex items-center gap-1 text-[length:var(--text-live-micro)] font-extrabold text-danger">
              <ShieldAlert aria-hidden="true" className="size-3" />
              <span>{copy.spotlightBiggestHurt}</span>
            </div>
            {rank.killerPlayer ? (
              <Link
                href={`${localePath(locale, "/players")}?player=${rank.killerPlayer.player.id}`}
                className="mt-2 flex items-center justify-between gap-2.5"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <div className="relative flex size-10 shrink-0 items-end justify-center overflow-hidden rounded-xl bg-navy-deep">
                    <PlayerImage
                      code={rank.killerPlayer.player.code}
                      alt={rank.killerPlayer.player.webName}
                      size={110}
                      className="size-full object-contain object-bottom pt-0.5"
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1">
                      <TeamBadge
                        code={rank.killerPlayer.player.teamCode}
                        shortName={rank.killerPlayer.player.teamShort}
                        className="size-3.5 shrink-0"
                      />
                      <span
                        dir="ltr"
                        className="truncate text-[length:var(--text-live-body)] font-extrabold text-navy"
                      >
                        {rank.killerPlayer.player.webName}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[length:var(--text-live-micro)] font-bold text-danger tabular-nums">
                      {format(copy.lossLabel, {
                        pts: rank.killerPlayer.netImpactPoints.toFixed(1),
                      })}
                    </p>
                    {rank.killerPlayer.ranksSwung <= -1_000 ? (
                      <p className="text-[length:var(--text-badge-micro)] font-extrabold text-danger tabular-nums">
                        {format(copy.ranksDownCompact, {
                          ranks: formatCompactRankPlaces(
                            rank.killerPlayer.ranksSwung,
                            copy
                          ),
                        })}
                      </p>
                    ) : null}
                  </div>
                </div>
                <span className="shrink-0 rounded-lg bg-white/90 px-2 py-1 text-[length:var(--text-live-body)] font-black text-navy shadow-2xs tabular-nums">
                  {formatPointsText(rank.killerPlayer.rawPoints, copy)}
                </span>
              </Link>
            ) : (
              <p className="mt-2 text-[length:var(--text-live-sub)] text-slate-600">
                {copy.auditNoKillerYet}
              </p>
            )}
          </div>
        </div>

        {/* Optional Compact Milestones (hidden when full LiveRankLadderCard is rendered) */}
        {!hideMiniMilestones && relevantMilestones.length > 0 ? (
          <section className="rounded-2xl border border-slate-200 bg-white p-3 shadow-2xs lg:col-span-5">
            <div className="mb-2 flex items-center gap-1.5">
              <Target aria-hidden="true" className="size-3.5 text-navy" />
              <h3 className="text-[length:var(--text-live-body)] font-extrabold text-navy">
                {copy.auditMilestonesHeading}
              </h3>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {relevantMilestones.map((m) => (
                <div
                  key={m.key}
                  className="flex items-center justify-between gap-1.5 rounded-xl border border-slate-100 bg-slate-50/75 px-2.5 py-2 tabular-nums"
                >
                  <div className="min-w-0">
                    <span className="block truncate text-[length:var(--text-live-sub)] font-extrabold text-navy">
                      {formatTierLabel(m.key, copy)}
                    </span>
                    <span className="block text-[length:var(--text-live-micro)] text-muted-foreground">
                      {formatPointsText(m.requiredScore, copy)}
                    </span>
                  </div>
                  <span
                    className={cn(
                      "shrink-0 rounded-lg px-1.5 py-0.5 text-[length:var(--text-live-micro)] font-extrabold",
                      m.pointsAway === 0
                        ? "live-arrow-up-light"
                        : "bg-white text-navy shadow-2xs"
                    )}
                  >
                    {m.pointsAway === 0
                      ? copy.milestoneReached
                      : format(copy.auditMilestoneNeedPts, {
                          pts: formatPointsText(m.pointsAway, copy),
                        })}
                  </span>
                </div>
              ))}
            </div>
          </section>
        ) : null}
      </div>
    </div>
  );
}
