"use client";

import { memo, useState, useTransition } from "react";
import { ArrowRight } from "lucide-react";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import type { Locale } from "@/i18n/config";
import { format, getDictionary, type Dictionary } from "@/i18n/dictionaries";
import {
  lookupWhatIfCurveRank,
  type LivePlayerMeta,
} from "@/lib/live-scoring";
import type { LiveManagerDashboardData } from "@/server/services/live-rank";
import { cn } from "@/lib/utils";
import {
  formatChipName,
  formatCompactRankSymbol,
  formatPointsText,
  formatSignedPointsText,
  formatTierLabel,
  pointUnitForCount,
} from "./live-format";

function formatPriceMillions(tenths: number): string {
  return `£${(tenths / 10).toFixed(1)}m`;
}

type TransferDuelVerdict = "won" | "lost" | "even";

/**
 * Realistic FPL transfer verdict: a blank-for-blank swap (e.g. selling a 1–2 pt
 * player for a 2–3 pt player with no real FPL return) stays "Even" instead of
 * being celebrated as "Won" (and symmetrically for minor 1–2 pt blank dips).
 */
function resolveTransferDuelVerdict(
  outPoints: number,
  inPoints: number,
  pointsDiff: number
): TransferDuelVerdict {
  if (pointsDiff > 0) {
    if (inPoints <= 3 && pointsDiff <= 3) return "even";
    return "won";
  }
  if (pointsDiff < 0) {
    if (outPoints <= 3 && inPoints >= 1 && pointsDiff >= -2) return "even";
    return "lost";
  }
  return "even";
}

const TransferDuelRow = memo(function TransferDuelRow({
  playerOut,
  outPoints,
  outCostTenths,
  playerIn,
  inPoints,
  inCostTenths,
  pointsDiff,
  ranksSwung,
  sharePercent,
  isYourMove,
  copy,
}: {
  playerOut: LivePlayerMeta;
  outPoints: number;
  outCostTenths?: number;
  playerIn: LivePlayerMeta;
  inPoints: number;
  inCostTenths?: number;
  pointsDiff: number;
  ranksSwung: number;
  sharePercent?: number;
  isYourMove?: boolean;
  copy: Dictionary["live"];
}) {
  const verdict = resolveTransferDuelVerdict(outPoints, inPoints, pointsDiff);
  const isWon = verdict === "won";
  const isLost = verdict === "lost";
  const verdictLabel = isWon
    ? copy.transferVerdictWon
    : isLost
      ? copy.transferVerdictLost
      : copy.transferVerdictEven;

  const effOutCost = outCostTenths ?? playerOut.nowCost;
  const effInCost = inCostTenths ?? playerIn.nowCost;
  const budgetDeltaTenths = effOutCost - effInCost;
  const hasRankSwing = Math.abs(ranksSwung) >= 10;
  const compactRank = hasRankSwing ? formatCompactRankSymbol(ranksSwung) : null;

  return (
    <div
      className={cn(
        "rounded-xl border px-3 py-3 transition-colors",
        isYourMove
          ? "border-pitch-strong/35 bg-pitch-soft/20"
          : "border-slate-200/80 bg-white"
      )}
    >
      {/* Top Verdict + Optional Top-10K Share + Signed Net Diff */}
      <div className="mb-3 flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span
            className={cn(
              "inline-flex items-center rounded-md px-2 py-0.5 text-[length:var(--text-live-micro)] font-extrabold whitespace-nowrap",
              isWon
                ? "live-arrow-up-light"
                : isLost
                  ? "live-arrow-down-light"
                  : "bg-slate-100 text-slate-600"
            )}
          >
            {verdictLabel}
          </span>

          {sharePercent !== undefined ? (
            <span className="text-[length:var(--text-live-micro)] font-semibold text-slate-500 tabular-nums whitespace-nowrap">
              {format(copy.popularTransfersShare, {
                pct: sharePercent.toFixed(1),
              })}
            </span>
          ) : null}

          {isYourMove ? (
            <span className="rounded-md bg-navy px-1.5 py-0.5 text-[length:var(--text-badge-micro)] font-extrabold text-pitch whitespace-nowrap">
              {copy.popularMoveYours}
            </span>
          ) : null}
        </div>

        <span
          className={cn(
            "shrink-0 rounded-lg px-2 py-0.5 font-heading text-xs font-black tabular-nums whitespace-nowrap",
            isWon
              ? "live-arrow-up-light"
              : isLost
                ? "live-arrow-down-light"
                : "bg-slate-100 text-slate-600"
          )}
        >
          {formatSignedPointsText(pointsDiff, copy)}
        </span>
      </div>

      {/* Head-to-Head Transfer Duel: OUT -> IN with Larger Studio Portraits */}
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
        {/* OUT Player */}
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="live-trio-portrait-stage relative size-12 shrink-0 overflow-hidden rounded-xl opacity-85 sm:size-13">
            <PlayerImage
              code={playerOut.code}
              alt={playerOut.webName}
              size={110}
              className="size-full object-contain object-top pt-0.5"
            />
            <TeamBadge
              code={playerOut.teamCode}
              shortName={playerOut.teamShort}
              className="absolute end-0 bottom-0 size-4 rounded-full bg-white p-0.5 shadow-2xs"
            />
          </div>
          <div className="min-w-0">
            <span
              dir="ltr"
              className="block truncate font-sans text-xs font-bold text-slate-700"
            >
              {playerOut.webName}
            </span>
            <div className="mt-0.5 flex items-baseline gap-1 text-[length:var(--text-live-micro)] whitespace-nowrap tabular-nums">
              <span className="font-extrabold text-danger">
                {copy.auditTransferOutLabel}
              </span>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <span className="inline-flex items-baseline gap-0.5">
                <span
                  dir="ltr"
                  className="font-heading text-xs font-extrabold text-slate-700"
                >
                  {outPoints}
                </span>
                <span className="font-semibold text-slate-500">
                  {pointUnitForCount(outPoints, copy)}
                </span>
              </span>
            </div>
            <span
              dir="ltr"
              className="mt-0.5 block text-[length:var(--text-live-micro)] font-semibold text-slate-400 tabular-nums"
            >
              {formatPriceMillions(effOutCost)}
            </span>
          </div>
        </div>

        {/* Directional Transfer Arrow (auto-flips in RTL) */}
        <span
          aria-hidden="true"
          className="flex size-6 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-400"
        >
          <ArrowRight className="size-3.5 rtl:rotate-180" />
        </span>

        {/* IN Player */}
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="live-trio-portrait-stage relative size-12 shrink-0 overflow-hidden rounded-xl ring-1 ring-pitch-strong/25 sm:size-13">
            <PlayerImage
              code={playerIn.code}
              alt={playerIn.webName}
              size={110}
              className="size-full object-contain object-top pt-0.5"
            />
            <TeamBadge
              code={playerIn.teamCode}
              shortName={playerIn.teamShort}
              className="absolute end-0 bottom-0 size-4 rounded-full bg-white p-0.5 shadow-2xs"
            />
          </div>
          <div className="min-w-0">
            <span
              dir="ltr"
              className="block truncate font-sans text-xs font-extrabold text-navy"
            >
              {playerIn.webName}
            </span>
            <div className="mt-0.5 flex items-baseline gap-1 text-[length:var(--text-live-micro)] whitespace-nowrap tabular-nums">
              <span className="font-extrabold text-pitch-strong">
                {copy.auditTransferInLabel}
              </span>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <span className="inline-flex items-baseline gap-0.5">
                <span
                  dir="ltr"
                  className="font-heading text-xs font-black text-navy"
                >
                  {inPoints}
                </span>
                <span className="font-semibold text-slate-500">
                  {pointUnitForCount(inPoints, copy)}
                </span>
              </span>
            </div>
            <span
              dir="ltr"
              className="mt-0.5 block text-[length:var(--text-live-micro)] font-semibold text-slate-500 tabular-nums"
            >
              {formatPriceMillions(effInCost)}
            </span>
          </div>
        </div>
      </div>

      {/* Rich Transfer Footer: Budget Change + Exact Rank Swing */}
      <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-slate-100 pt-2 text-[length:var(--text-live-micro)]">
        <span
          className={cn(
            "inline-flex items-center gap-1 font-bold tabular-nums",
            budgetDeltaTenths > 0
              ? "text-pitch-strong"
              : budgetDeltaTenths < 0
                ? "text-slate-600"
                : "text-slate-400"
          )}
        >
          {budgetDeltaTenths > 0
            ? (() => {
                const parts = copy.transferBudgetSaved.split("{amount}");
                return (
                  <>
                    {parts[0]}
                    <span dir="ltr" className="inline-block">
                      {formatPriceMillions(budgetDeltaTenths)}
                    </span>
                    {parts[1] ?? ""}
                  </>
                );
              })()
            : budgetDeltaTenths < 0
              ? (() => {
                  const hasPlusPrefix =
                    copy.transferBudgetSpent.includes("+{amount}");
                  const parts = copy.transferBudgetSpent.split(
                    hasPlusPrefix ? "+{amount}" : "{amount}"
                  );
                  const amountText = formatPriceMillions(
                    Math.abs(budgetDeltaTenths)
                  );
                  return (
                    <>
                      {parts[0]}
                      <span dir="ltr" className="inline-block">
                        {hasPlusPrefix ? `+${amountText}` : amountText}
                      </span>
                      {parts[1] ?? ""}
                    </>
                  );
                })()
              : copy.transferBudgetSame}
        </span>

        {compactRank ? (
          <span
            dir="ltr"
            className={cn(
              "font-heading text-xs font-extrabold whitespace-nowrap tabular-nums",
              ranksSwung > 0 ? "text-pitch-strong" : "text-danger"
            )}
          >
            {ranksSwung > 0 ? `▲ +${compactRank}` : `▼ -${compactRank}`}
          </span>
        ) : null}
      </div>
    </div>
  );
});

export const LiveGwAudit = memo(function LiveGwAudit({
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
  const [, startTransition] = useTransition();
  const { squad, rank, transfersReceipt, popularTransfers } = data;
  const cap = rank.captainComparison;

  const computeTransferRankSwing = (ptsDiff: number): number => {
    if (ptsDiff === 0) return 0;
    const rankWithout = lookupWhatIfCurveRank(
      squad.liveTotalPoints - ptsDiff,
      rank.whatIfCurve,
      rank.postSubsRank,
      rank.totalManagers
    );
    return rankWithout - rank.postSubsRank;
  };

  const maxCapVal = Math.max(
    10,
    cap.yourCaptainPoints,
    cap.nearRankAvg,
    cap.top10kAvg,
    cap.eliteAvg,
    cap.overallAvg
  );

  const capBars = [
    { label: copy.capYou, val: cap.yourCaptainPoints, barClass: "bg-pitch-strong" },
    { label: copy.capNear, val: cap.nearRankAvg, barClass: "bg-sky" },
    { label: copy.capTop10k, val: cap.top10kAvg, barClass: "bg-navy" },
    { label: copy.capElite, val: cap.eliteAvg, barClass: "bg-gold-strong" },
  ];

  // Show up to 4 most relevant upcoming/reached rank milestones
  const relevantMilestones = (() => {
    const unreached = rank.milestones.filter((m) => m.pointsAway > 0);
    const reached = rank.milestones.filter((m) => m.pointsAway === 0);
    return [...unreached.slice(-3), ...reached.slice(0, 1)];
  })();

  const activeChipName = formatChipName(squad.activeChip, copy);

  return (
    <div className="space-y-3.5">
      {/* Clean Section Header with Signature Vertical Marker + Bench Points Pill */}
      <div className="flex items-center justify-between gap-2 px-0.5">
        <div className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className="h-4.5 w-1 shrink-0 rounded-full bg-pitch-strong"
          />
          <h2 className="font-sans text-sm font-extrabold tracking-tight text-navy sm:text-base">
            {copy.auditSectionTitle}
          </h2>
        </div>
        <span className="rounded-full border border-slate-200/90 bg-white px-2.5 py-0.5 text-[length:var(--text-live-micro)] font-bold text-slate-600 tabular-nums shadow-2xs">
          {format(copy.auditBenchSummary, {
            pts: formatPointsText(squad.benchPoints, copy),
          })}
        </span>
      </div>

      {/* Row 1: GW Transfers Duel + Captaincy Card */}
      <div
        className={cn(
          "grid grid-cols-1 gap-3.5",
          layout === "stack" && "lg:grid-cols-2"
        )}
      >
        {/* Card A: My Transfers & Popular GW Moves */}
        <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
          <div className="flex flex-col gap-2.5 border-b border-slate-100 px-3.5 py-3">
            <div className="grid grid-cols-2 rounded-xl bg-slate-100 p-0.5 sm:inline-flex sm:self-start">
              <button
                type="button"
                onClick={() => startTransition(() => setTransferTab("mine"))}
                className={cn(
                  "h-8 cursor-pointer rounded-lg px-3.5 font-sans text-xs font-extrabold whitespace-nowrap transition-colors",
                  transferTab === "mine"
                    ? "bg-navy text-pitch shadow-2xs"
                    : "text-slate-600 hover:text-navy"
                )}
              >
                {copy.tabMyTransfers}
              </button>
              <button
                type="button"
                onClick={() => startTransition(() => setTransferTab("popular"))}
                className={cn(
                  "h-8 cursor-pointer rounded-lg px-3.5 font-sans text-xs font-extrabold whitespace-nowrap transition-colors",
                  transferTab === "popular"
                    ? "bg-navy text-pitch shadow-2xs"
                    : "text-slate-600 hover:text-navy"
                )}
              >
                {copy.tabPopularTransfers}
              </button>
            </div>

            {transferTab === "mine" && transfersReceipt.mode === "made" ? (
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={cn(
                    "rounded-lg px-2.5 py-1 text-[length:var(--text-live-micro)] font-extrabold tabular-nums whitespace-nowrap",
                    transfersReceipt.netDiff > 0
                      ? "live-arrow-up-light"
                      : transfersReceipt.netDiff < 0
                        ? "live-arrow-down-light"
                        : "bg-slate-100 text-slate-600"
                  )}
                >
                  {transfersReceipt.netDiff > 0
                    ? format(copy.auditTransferNetGain, {
                        pts: formatSignedPointsText(
                          transfersReceipt.netDiff,
                          copy
                        ),
                      })
                    : transfersReceipt.netDiff < 0
                      ? format(copy.auditTransferNetLoss, {
                          pts: formatSignedPointsText(
                            transfersReceipt.netDiff,
                            copy
                          ),
                        })
                      : copy.auditTransferNetEven}
                </span>

                <span
                  className={cn(
                    "rounded-lg px-2.5 py-1 text-[length:var(--text-live-micro)] font-bold tabular-nums whitespace-nowrap",
                    transfersReceipt.hitCost > 0
                      ? "live-arrow-down-light"
                      : "bg-slate-100 text-slate-600"
                  )}
                >
                  {transfersReceipt.hitCost > 0
                    ? format(copy.transferCostHit, {
                        cost: formatPointsText(transfersReceipt.hitCost, copy),
                      })
                    : copy.transferCostFree}
                </span>
              </div>
            ) : null}
          </div>

          <div className="bg-slate-50/45 p-3">
            {transferTab === "popular" ? (
              popularTransfers.length === 0 ? (
                <p className="rounded-xl border border-slate-100 bg-white px-3.5 py-3 text-center text-xs leading-relaxed font-semibold text-slate-500">
                  {copy.popularTransfersEmpty}
                </p>
              ) : (
                <div className="live-thin-scroll space-y-2.5 lg:max-h-[var(--live-popular-moves-max-h)] lg:overflow-y-auto lg:pe-1">
                  {popularTransfers.slice(0, 6).map((item) => (
                    <TransferDuelRow
                      key={`${item.playerOut.id}-${item.playerIn.id}`}
                      playerOut={item.playerOut}
                      outPoints={item.outPoints}
                      playerIn={item.playerIn}
                      inPoints={item.inPoints}
                      pointsDiff={item.pointsDiff}
                      ranksSwung={computeTransferRankSwing(item.pointsDiff)}
                      sharePercent={item.percent}
                      isYourMove={item.isYourMove}
                      copy={copy}
                    />
                  ))}
                </div>
              )
            ) : transfersReceipt.mode === "chip" ? (
              <p className="rounded-xl border border-sky/20 bg-sky-soft/45 px-3.5 py-3 text-xs leading-relaxed font-semibold text-navy">
                {format(copy.auditTransfersChipActive, {
                  chip: activeChipName ?? "",
                })}
              </p>
            ) : transfersReceipt.mode === "rolled" ? (
              <p className="rounded-xl border border-slate-200/80 bg-white px-3.5 py-3 text-center text-xs leading-relaxed font-semibold text-slate-600">
                {copy.auditTransfersRolled}
              </p>
            ) : (
              <div className="space-y-2.5">
                {transfersReceipt.moves.map((move) => (
                  <TransferDuelRow
                    key={`${move.playerOut.id}-${move.playerIn.id}`}
                    playerOut={move.playerOut}
                    outPoints={move.outPoints}
                    outCostTenths={move.outCostTenths}
                    playerIn={move.playerIn}
                    inPoints={move.inPoints}
                    inCostTenths={move.inCostTenths}
                    pointsDiff={move.pointsDiff}
                    ranksSwung={computeTransferRankSwing(move.pointsDiff)}
                    copy={copy}
                  />
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Card B: Captaincy Review (Official Armband C Emblem + Full Name + Tier Bars) */}
        <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
          <div className="flex items-center gap-2.5 border-b border-slate-100 px-4 py-3.5">
            <span
              aria-hidden="true"
              className="inline-flex size-6 shrink-0 items-center justify-center rounded-full border-2 border-gold bg-navy font-heading text-xs leading-none font-black text-gold shadow-2xs"
            >
              {copy.capShort}
            </span>
            <h3 className="font-sans text-sm font-extrabold tracking-tight text-navy sm:text-base">
              {copy.auditCaptainTitle}
            </h3>
          </div>

          <div className="space-y-4 p-4">
            {/* Captain Identity Row (zero name truncation!) */}
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
              <div className="flex min-w-0 items-center gap-3">
                <div className="live-trio-portrait-stage relative size-13 shrink-0 overflow-hidden rounded-xl">
                  {cap.yourCaptainCode ? (
                    <PlayerImage
                      code={cap.yourCaptainCode}
                      alt={cap.yourCaptainName ?? ""}
                      size={110}
                      className="size-full object-contain object-top pt-0.5"
                    />
                  ) : null}
                </div>
                <div className="min-w-0">
                  <span
                    dir="ltr"
                    className="block truncate font-sans text-sm leading-tight font-extrabold text-navy sm:text-base"
                  >
                    {cap.yourCaptainName ?? "–"}
                  </span>
                  <span className="mt-0.5 block text-xs font-semibold text-slate-500">
                    {copy.auditCaptainRoleSub}
                  </span>
                </div>
              </div>

              <div className="shrink-0 text-end">
                <span
                  dir="ltr"
                  className={cn(
                    "block font-heading text-2xl leading-none font-black tabular-nums",
                    cap.yourCaptainPoints >= cap.nearRankAvg
                      ? "text-pitch-strong"
                      : "text-navy"
                  )}
                >
                  {cap.yourCaptainPoints}
                </span>
                <span className="mt-0.5 block text-[length:var(--text-live-micro)] font-bold text-slate-400">
                  {pointUnitForCount(cap.yourCaptainPoints, copy)}
                </span>
              </div>
            </div>

            {/* Clean Tier Comparison Bars */}
            <div className="space-y-2.5">
              {capBars.map((row) => {
                const widthPct = Math.max(
                  6,
                  Math.min(100, Math.round((row.val / maxCapVal) * 100))
                );
                return (
                  <div
                    key={row.label}
                    className="grid grid-cols-12 items-center gap-2 text-xs tabular-nums"
                  >
                    <span className="col-span-4 truncate font-bold text-slate-600">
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
                      className="col-span-2 text-end font-heading text-sm font-extrabold text-navy"
                    >
                      {row.val}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Clean Accent-Bordered Verdict Strip */}
            {cap.bestSquadAlternative ? (
              <p className="rounded-xl border border-slate-200/80 border-s-4 border-s-gold-strong bg-slate-50/75 px-3.5 py-2.5 text-xs leading-relaxed font-semibold text-navy">
                {format(copy.auditCaptainMissedBest, {
                  name: cap.bestSquadAlternative.player.webName,
                  raw: formatPointsText(
                    cap.bestSquadAlternative.rawPoints,
                    copy
                  ),
                  extra: formatSignedPointsText(
                    cap.bestSquadAlternative.missedExtraPoints,
                    copy
                  ),
                })}
              </p>
            ) : cap.yourCaptainPoints > 0 ? (
              <p className="rounded-xl border border-slate-200/80 border-s-4 border-s-pitch-strong bg-slate-50/75 px-3.5 py-2.5 text-xs leading-relaxed font-bold text-navy">
                {copy.auditCaptainNailedBest}
              </p>
            ) : null}
          </div>
        </section>
      </div>

      {/* Optional Compact Milestones (hidden when full LiveRankLadderCard is rendered) */}
      {!hideMiniMilestones && relevantMilestones.length > 0 ? (
        <section className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
          <div className="mb-3 flex items-center gap-2">
            <span
              aria-hidden="true"
              className="h-4 w-1 shrink-0 rounded-full bg-pitch-strong"
            />
            <h3 className="font-sans text-sm font-extrabold text-navy">
              {copy.auditMilestonesHeading}
            </h3>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {relevantMilestones.map((m) => (
              <div
                key={m.key}
                className="flex items-center justify-between gap-1.5 rounded-xl border border-slate-100 bg-slate-50/75 px-2.5 py-2 tabular-nums"
              >
                <div className="min-w-0">
                  <span
                    dir="ltr"
                    className="block truncate font-heading text-sm font-black text-navy"
                  >
                    {formatTierLabel(m.key, copy)}
                  </span>
                  <span className="block text-[length:var(--text-live-micro)] font-semibold text-slate-500">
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
  );
});
