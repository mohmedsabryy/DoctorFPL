import { format, getDictionary } from "@/i18n/dictionaries";
import type {
  AskCaptaincyCandidate,
  AskCaptaincyGridBlock,
  AskChipCode,
  AskChipStrategyBlock,
  AskComparePlayerItem,
  AskDoctorIntelBlock,
  AskGuidedFollowUpAction,
  AskIllegalMoveReason,
  AskLineupAuditBlock,
  AskLiveImpactBlock,
  AskPlayerCompareBlock,
  AskPriceOutlookBlock,
  AskScoutListBlock,
  AskTransferPlanBlock,
} from "@/lib/ask-types";
import type { ExclusiveAllTimeStatsSnapshot } from "@/lib/exclusive-teams-types";
import {
  buildCaptaincyOpponentContrastBullet,
  buildMinutesComparisonBullet,
  buildOpponentMatchupBullet,
  buildPlayerProfileBullet,
} from "@/server/services/ask-tactical-insights";
import type { AskSessionContext, AskToolResult } from "@/server/services/ask-tools";

export type ComposedGuidedReply = {
  answerAr: string;
  answerEn: string;
  followUps: AskGuidedFollowUpAction[];
};

const arDict = () => getDictionary("ar");
const enDict = () => getDictionary("en");

function fmtPrice(tenths: number): string {
  return `${tenths < 0 ? "-" : ""}£${(Math.abs(tenths) / 10).toFixed(1)}m`;
}

function fmtSigned(val: number): string {
  const rounded = Math.round(val * 10) / 10;
  return `${rounded >= 0 ? "+" : ""}${rounded.toFixed(1)}`;
}

function fmtOwn(pct: number): string {
  if (!Number.isFinite(pct) || pct <= 0) return "0";
  if (pct < 1) return pct.toFixed(1);
  return String(Math.round(pct));
}

function fmtOpp(c: AskCaptaincyCandidate): string {
  if (c.fixtures && c.fixtures.length >= 2) {
    return c.fixtures
      .map((f) => `${f.opponentShort} (${f.isHome ? "H" : "A"})`)
      .join(" + ");
  }
  return `${c.opponentShort} (${c.isHome ? "H" : "A"})`;
}

function chipName(code: AskChipCode, locale: "ar" | "en"): string {
  const q = getDictionary(locale).ask.guided.questions;
  switch (code) {
    case "WC":
      return q.chipWc;
    case "FH":
      return q.chipFh;
    case "BB":
      return q.chipBb;
    case "TC":
      return q.chipTc;
  }
}

function illegalReasonLabel(
  reason: AskIllegalMoveReason,
  locale: "ar" | "en"
): string {
  const c = getDictionary(locale).ask.cards;
  switch (reason) {
    case "club_cap_exceeded":
      return c.transferIllegalClubCap;
    case "unaffordable":
      return c.transferIllegalBudget;
    case "wrong_position":
      return c.transferIllegalPos;
    case "already_owned":
      return c.transferIllegalOwned;
    case "not_owned":
      return c.transferIllegalNotOwned;
    case "player_unavailable":
      return c.transferIllegalUnavailable;
  }
}

function priceUrgencyBullets(
  urgency: "buy_tonight" | "sell_tonight" | "safe_to_wait" | null | undefined,
  playerName?: string | null
): { ar: string; en: string } | null {
  const arV = arDict().ask.guided.verdicts;
  const enV = enDict().ask.guided.verdicts;
  if (urgency === "buy_tonight") {
    return playerName
      ? {
          ar: format(arV.trBulletPriceBuyNamed, { player: playerName }),
          en: format(enV.trBulletPriceBuyNamed, { player: playerName }),
        }
      : { ar: arV.trBulletPriceBuy, en: enV.trBulletPriceBuy };
  }
  if (urgency === "sell_tonight") {
    return playerName
      ? {
          ar: format(arV.trBulletPriceSellNamed, { player: playerName }),
          en: format(enV.trBulletPriceSellNamed, { player: playerName }),
        }
      : { ar: arV.trBulletPriceSell, en: enV.trBulletPriceSell };
  }
  if (urgency === "safe_to_wait") {
    return { ar: arV.trBulletPriceSafe, en: enV.trBulletPriceSafe };
  }
  return null;
}

function joinReply(lines: string[]): string {
  return lines.filter((l) => l.trim().length > 0).join("\n\n");
}

function dedupeFollowUps(
  items: AskGuidedFollowUpAction[]
): AskGuidedFollowUpAction[] {
  const seen = new Set<string>();
  const out: AskGuidedFollowUpAction[] = [];
  for (const item of items) {
    const key = `${item.questionId}:${item.pickerKind ?? ""}:${JSON.stringify(item.params ?? {})}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
    if (out.length >= 4) break;
  }
  return out;
}

// ── 1) Captaincy Tactical Verdict Composer ──────────────────────────────────

export function composeCaptaincyReply(input: {
  gwId: number;
  linked: boolean;
  includeGeneral: boolean;
  toolResult: AskToolResult;
  ctx: AskSessionContext;
}): ComposedGuidedReply {
  const { gwId, linked, includeGeneral, toolResult, ctx } = input;
  const arG = arDict().ask.guided;
  const enG = enDict().ask.guided;
  const arV = arG.verdicts;
  const enV = enG.verdicts;

  const block =
    toolResult.uiBlock?.kind === "captaincy_grid"
      ? (toolResult.uiBlock as AskCaptaincyGridBlock)
      : null;

  const safe =
    block?.candidates.find((c) => c.roleTag === "safe") ??
    block?.candidates[0] ??
    null;
  const trueDiff =
    block?.candidates.find((c) => c.roleTag === "differential") ?? null;
  const runnerUp =
    block?.candidates.find(
      (c) => c.playerId !== safe?.playerId && c.playerId !== trueDiff?.playerId
    ) ?? null;
  const secondary = trueDiff ?? runnerUp;

  if (!safe) {
    return {
      answerAr: format(arG.answers.captainFallback, { gw: gwId }),
      answerEn: format(enG.answers.captainFallback, { gw: gwId }),
      followUps: [],
    };
  }

  const rawSafe = ctx.playerById.get(safe.playerId);
  const rawSecondary = secondary
    ? ctx.playerById.get(secondary.playerId)
    : undefined;
  const safeOpp = fmtOpp(safe);
  const safeHaul = Math.round(safe.haulProb * 100);
  const safeOwn = fmtOwn(safe.ownershipPct);
  const isSquadScoped = Boolean(block?.scopedToSquad);
  const diffGap = trueDiff ? safe.gwXpts - trueDiff.gwXpts : 99;

  const verdictAr = isSquadScoped
    ? format(
        safe.isCurrentCaptain ? arV.capVerdictAlready : arV.capVerdictSwitch,
        { gw: gwId, safe: safe.webName, safeXp: safe.gwXpts.toFixed(1), opp: safeOpp }
      )
    : format(arV.capVerdictLeague, {
        gw: gwId,
        safe: safe.webName,
        safeXp: safe.gwXpts.toFixed(1),
        opp: safeOpp,
      });

  const verdictEn = isSquadScoped
    ? format(
        safe.isCurrentCaptain ? enV.capVerdictAlready : enV.capVerdictSwitch,
        { gw: gwId, safe: safe.webName, safeXp: safe.gwXpts.toFixed(1), opp: safeOpp }
      )
    : format(enV.capVerdictLeague, {
        gw: gwId,
        safe: safe.webName,
        safeXp: safe.gwXpts.toFixed(1),
        opp: safeOpp,
      });

  const penPartAr = rawSafe?.penaltiesOrder === 1 ? arV.capPenTag : "";
  const penPartEn = rawSafe?.penaltiesOrder === 1 ? enV.capPenTag : "";
  const atPartAr =
    safe.allTimeCapPct !== null && safe.allTimeCapPct >= 10
      ? format(arV.capAllTimeTag, { pct: Math.round(safe.allTimeCapPct) })
      : "";
  const atPartEn =
    safe.allTimeCapPct !== null && safe.allTimeCapPct >= 10
      ? format(enV.capAllTimeTag, { pct: Math.round(safe.allTimeCapPct) })
      : "";

  const linesAr: string[] = [
    verdictAr,
    format(arV.capBulletSafeWhy, {
      safe: safe.webName,
      haul: safeHaul,
      own: safeOwn,
      penPart: penPartAr,
      atPart: atPartAr,
    }),
  ];
  const linesEn: string[] = [
    verdictEn,
    format(enV.capBulletSafeWhy, {
      safe: safe.webName,
      haul: safeHaul,
      own: safeOwn,
      penPart: penPartEn,
      atPart: atPartEn,
    }),
  ];

  if (safe.isDoubleGw) {
    linesAr.push(format(arV.capBulletDgw, { player: safe.webName, gw: gwId }));
    linesEn.push(format(enV.capBulletDgw, { player: safe.webName, gw: gwId }));
  }

  // Live self-adapting Opponent Read, Matchup Contrast & Player Form/Minutes Story
  const contrastLine =
    rawSafe && rawSecondary
      ? buildCaptaincyOpponentContrastBullet({
          safePlayer: rawSafe,
          altPlayer: rawSecondary,
          gwId,
          ctx,
        })
      : null;

  if (rawSafe) {
    const profileLine = buildPlayerProfileBullet({
      player: rawSafe,
      gwId,
      ctx,
    });
    if (!profileLine?.includesOpponent && !contrastLine?.includesOpponent) {
      const oppLine = buildOpponentMatchupBullet({
        player: rawSafe,
        gwId,
        ctx,
      });
      if (oppLine) {
        linesAr.push(oppLine.ar);
        linesEn.push(oppLine.en);
      }
    }
    if (profileLine) {
      linesAr.push(profileLine.ar);
      linesEn.push(profileLine.en);
    }
  }

  if (contrastLine) {
    linesAr.push(contrastLine.ar);
    linesEn.push(contrastLine.en);
  }

  if (trueDiff) {
    const diffOpp = fmtOpp(trueDiff);
    const isClose = diffGap <= 1.25;
    linesAr.push(
      format(isClose ? arV.capBulletDiffClose : arV.capBulletDiffGap, {
        diff: trueDiff.webName,
        diffXp: trueDiff.gwXpts.toFixed(1),
        opp: diffOpp,
        haul: Math.round(trueDiff.haulProb * 100),
        own: fmtOwn(trueDiff.ownershipPct),
      })
    );
    linesEn.push(
      format(isClose ? enV.capBulletDiffClose : enV.capBulletDiffGap, {
        diff: trueDiff.webName,
        diffXp: trueDiff.gwXpts.toFixed(1),
        opp: diffOpp,
        haul: Math.round(trueDiff.haulProb * 100),
        own: fmtOwn(trueDiff.ownershipPct),
      })
    );
  } else if (runnerUp) {
    linesAr.push(
      format(arV.capBulletRunnerUp, {
        alt: runnerUp.webName,
        altXp: runnerUp.gwXpts.toFixed(1),
        opp: fmtOpp(runnerUp),
        haul: Math.round(runnerUp.haulProb * 100),
        own: fmtOwn(runnerUp.ownershipPct),
        safe: safe.webName,
      })
    );
    linesEn.push(
      format(enV.capBulletRunnerUp, {
        alt: runnerUp.webName,
        altXp: runnerUp.gwXpts.toFixed(1),
        opp: fmtOpp(runnerUp),
        haul: Math.round(runnerUp.haulProb * 100),
        own: fmtOwn(runnerUp.ownershipPct),
        safe: safe.webName,
      })
    );
  }

  const rotationCandidate = block?.candidates.find(
    (c) => c.rotationRisk === "medium" || c.rotationRisk === "high"
  );
  if (rotationCandidate) {
    linesAr.push(
      format(arV.capBulletRotation, { player: rotationCandidate.webName })
    );
    linesEn.push(
      format(enV.capBulletRotation, { player: rotationCandidate.webName })
    );
  }

  const followUps: AskGuidedFollowUpAction[] = [];
  if (secondary) {
    followUps.push({
      questionId: "compare_two_players",
      labelAr: format(arV.fuComparePair, { a: safe.webName, b: secondary.webName }),
      labelEn: format(enV.fuComparePair, { a: safe.webName, b: secondary.webName }),
      params: { playerA: safe.playerId, playerB: secondary.playerId },
    });
  }
  if (linked && !includeGeneral) {
    followUps.push({
      questionId: "my_captain",
      labelAr: arV.fuLeagueCaptains,
      labelEn: enV.fuLeagueCaptains,
      params: { scope: "all" },
    });
  }
  if (linked) {
    followUps.push({
      questionId: "my_best_transfer",
      labelAr: format(arG.questions.myTransferLabel, { gw: gwId }),
      labelEn: format(enG.questions.myTransferLabel, { gw: gwId }),
    });
  }
  followUps.push({
    questionId: "club_dossier",
    labelAr: format(arV.fuClubDossier, { club: safe.teamShort }),
    labelEn: format(enV.fuClubDossier, { club: safe.teamShort }),
    params: { club: safe.teamShort },
  });

  return {
    answerAr: joinReply(linesAr),
    answerEn: joinReply(linesEn),
    followUps: dedupeFollowUps(followUps),
  };
}

// ── 2) Best Transfer Plan Tactical Verdict Composer ─────────────────────────

export function composeBestTransferReply(input: {
  gwId: number;
  toolResult: AskToolResult;
  ctx: AskSessionContext;
}): ComposedGuidedReply {
  const { gwId, toolResult, ctx } = input;
  const arG = arDict().ask.guided;
  const enG = enDict().ask.guided;
  const arV = arG.verdicts;
  const enV = enG.verdicts;

  const block =
    toolResult.uiBlock?.kind === "transfer_plan"
      ? (toolResult.uiBlock as AskTransferPlanBlock)
      : null;
  const topPlan = block?.plans[0] ?? null;
  const ft = block?.freeTransfers ?? ctx.openGwState?.freeTransfersAvailable ?? 1;
  const bank = fmtPrice(block?.bankTenths ?? ctx.openGwState?.bankTenths ?? 0);
  const isCrisisChip = block?.verdict === "crisis_chip";
  const isBalanceBudget = block?.verdict === "balance_budget";
  const isKeepSquad = block?.verdict === "keep_squad";
  const isRoll =
    !isCrisisChip &&
    !isBalanceBudget &&
    !isKeepSquad &&
    (!topPlan || block?.verdict === "roll");
  const movesText = topPlan
    ? topPlan.moves.map((m) => `${m.out.webName} → ${m.in.webName}`).join(" + ")
    : "";

  const linesAr: string[] = [];
  const linesEn: string[] = [];

  if (isCrisisChip) {
    const recChip: AskChipCode =
      block?.recommendedChipCode === "freehit" ? "FH" : "WC";
    const chipReason = block?.recommendedChipReason ?? null;
    const crisisCount = Math.max(
      3,
      Number(block?.crisisCount ?? toolResult.llmData.crisisCount ?? 3)
    );
    const arTemplate =
      chipReason === "squad_collision"
        ? arV.trVerdictCrisisCollision
        : chipReason === "gw_bottleneck"
          ? arV.trVerdictCrisisBottleneck
          : chipReason === "horizon_decay"
            ? arV.trVerdictCrisisDecay
            : arV.trVerdictCrisisChip;
    const enTemplate =
      chipReason === "squad_collision"
        ? enV.trVerdictCrisisCollision
        : chipReason === "gw_bottleneck"
          ? enV.trVerdictCrisisBottleneck
          : chipReason === "horizon_decay"
            ? enV.trVerdictCrisisDecay
            : enV.trVerdictCrisisChip;
    linesAr.push(
      format(arTemplate, {
        count: crisisCount,
        gw: gwId,
        chip: chipName(recChip, "ar"),
      })
    );
    linesEn.push(
      format(enTemplate, {
        count: crisisCount,
        gw: gwId,
        chip: chipName(recChip, "en"),
      })
    );
  } else if (isBalanceBudget && topPlan) {
    linesAr.push(format(arV.trVerdictBalanceBudget, { moves: movesText }));
    linesEn.push(format(enV.trVerdictBalanceBudget, { moves: movesText }));
  } else if (isKeepSquad) {
    linesAr.push(format(arV.trVerdictKeepSquad, { gw: gwId, bank }));
    linesEn.push(format(enV.trVerdictKeepSquad, { gw: gwId, bank }));
  } else if (isRoll) {
    linesAr.push(format(arV.trVerdictRoll, { gw: gwId, ft, bank }));
    linesEn.push(format(enV.trVerdictRoll, { gw: gwId, ft, bank }));
  } else if (ft >= 5 && topPlan) {
    linesAr.push(
      format(arV.trVerdictBurn, {
        ft,
        moves: movesText,
        net: fmtSigned(topPlan.netGain),
        gws: topPlan.horizonGws,
      })
    );
    linesEn.push(
      format(enV.trVerdictBurn, {
        ft,
        moves: movesText,
        net: fmtSigned(topPlan.netGain),
        gws: topPlan.horizonGws,
      })
    );
  } else if (block?.verdict === "hit_worth_it" && topPlan) {
    linesAr.push(
      format(arV.trVerdictHit, {
        moves: movesText,
        net: fmtSigned(topPlan.netGain),
        gws: topPlan.horizonGws,
      })
    );
    linesEn.push(
      format(enV.trVerdictHit, {
        moves: movesText,
        net: fmtSigned(topPlan.netGain),
        gws: topPlan.horizonGws,
      })
    );
  } else if (topPlan) {
    linesAr.push(
      format(arV.trVerdictMakeMove, {
        gw: gwId,
        moves: movesText,
        net: fmtSigned(topPlan.netGain),
        gws: topPlan.horizonGws,
        ft,
        bank,
      })
    );
    linesEn.push(
      format(enV.trVerdictMakeMove, {
        gw: gwId,
        moves: movesText,
        net: fmtSigned(topPlan.netGain),
        gws: topPlan.horizonGws,
        ft,
        bank,
      })
    );
  }

  if (topPlan) {
    linesAr.push(
      format(arV.trBulletGain, {
        gw: gwId,
        gwGain: fmtSigned(topPlan.gwXptsGain),
        netGain: fmtSigned(topPlan.netGain),
        gws: topPlan.horizonGws,
        bankAfter: fmtPrice(topPlan.bankAfterTenths),
      })
    );
    linesEn.push(
      format(enV.trBulletGain, {
        gw: gwId,
        gwGain: fmtSigned(topPlan.gwXptsGain),
        netGain: fmtSigned(topPlan.netGain),
        gws: topPlan.horizonGws,
        bankAfter: fmtPrice(topPlan.bankAfterTenths),
      })
    );

    const priceB = priceUrgencyBullets(
      topPlan.priceUrgency,
      topPlan.priceUrgencyPlayer
    );
    if (priceB) {
      linesAr.push(priceB.ar);
      linesEn.push(priceB.en);
    }

    // For 1-move & 2-move combos, prioritize the primary attacking upgrade first
    // and also surface the secondary leg's profile so both incoming players are explained.
    if (!isRoll && !isKeepSquad && topPlan.moves.length > 0) {
      const sortedLegs = [...topPlan.moves].sort((a, b) => {
        const aAtt = a.in.positionId >= 3 ? 1 : 0;
        const bAtt = b.in.positionId >= 3 ? 1 : 0;
        if (bAtt !== aAtt) return bAtt - aAtt;
        return b.inCostTenths - a.inCostTenths;
      });
      let addedOpp = false;
      for (let i = 0; i < sortedLegs.length && linesAr.length < 5; i++) {
        const leg = sortedLegs[i]!;
        const inPlayer = ctx.playerById.get(leg.in.playerId);
        if (!inPlayer) continue;
        const inProfileLine = buildPlayerProfileBullet({
          player: inPlayer,
          gwId,
          ctx,
          includeSteadyFallback: i === 0,
        });
        if (inProfileLine) {
          linesAr.push(inProfileLine.ar);
          linesEn.push(inProfileLine.en);
          if (inProfileLine.includesOpponent) addedOpp = true;
        }
        if (i === 0 && !addedOpp && linesAr.length < 5) {
          const inOppLine = buildOpponentMatchupBullet({
            player: inPlayer,
            gwId,
            ctx,
          });
          if (inOppLine) {
            linesAr.push(inOppLine.ar);
            linesEn.push(inOppLine.en);
            addedOpp = true;
          }
        }
      }
    }
  }

  const plannedChip = toolResult.llmData.plannedChipContext as
    | { kind: "dead_end_wc" | "skip_fh" | "prep_bb"; chipGw: number }
    | null
    | undefined;
  if (plannedChip) {
    const horizonGws = block?.horizonGws ?? 5;
    if (plannedChip.kind === "dead_end_wc") {
      linesAr.push(
        format(arV.trBulletPlannedWc, {
          gw: plannedChip.chipGw,
          gws: horizonGws,
        })
      );
      linesEn.push(
        format(enV.trBulletPlannedWc, {
          gw: plannedChip.chipGw,
          gws: horizonGws,
        })
      );
    } else if (plannedChip.kind === "skip_fh") {
      linesAr.push(format(arV.trBulletPlannedFh, { gw: plannedChip.chipGw }));
      linesEn.push(format(enV.trBulletPlannedFh, { gw: plannedChip.chipGw }));
    } else if (plannedChip.kind === "prep_bb") {
      linesAr.push(format(arV.trBulletPlannedBb, { gw: plannedChip.chipGw }));
      linesEn.push(format(enV.trBulletPlannedBb, { gw: plannedChip.chipGw }));
    }
  }

  const rollTip = toolResult.llmData.rollIntoNextGwTip as
    | {
        nextGw: number;
        nextGwFreeTransfers: number;
        moves: string[];
        nextGwHorizonGain: number;
        hasDgwTarget: boolean;
      }
    | null
    | undefined;
  if (rollTip && rollTip.moves.length > 0) {
    const rollKey = rollTip.hasDgwTarget
      ? "trBulletRollNextGwDgw"
      : "trBulletRollNextGw";
    const rollMovesText = rollTip.moves.join(" + ");
    linesAr.push(
      format(arV[rollKey], {
        nextGw: rollTip.nextGw,
        ft: rollTip.nextGwFreeTransfers,
        moves: rollMovesText,
        gain: rollTip.nextGwHorizonGain.toFixed(1),
      })
    );
    linesEn.push(
      format(enV[rollKey], {
        nextGw: rollTip.nextGw,
        ft: rollTip.nextGwFreeTransfers,
        moves: rollMovesText,
        gain: rollTip.nextGwHorizonGain.toFixed(1),
      })
    );
  }

  const benchTip = toolResult.llmData.benchCoverTip as
    | { starterOut: string; benchIn: string; gwGain: number }
    | null
    | undefined;
  if (benchTip && isRoll) {
    linesAr.push(
      format(arV.trBulletBenchCover, {
        benchIn: benchTip.benchIn,
        starterOut: benchTip.starterOut,
        gw: gwId,
        gwGain: fmtSigned(benchTip.gwGain),
      })
    );
    linesEn.push(
      format(enV.trBulletBenchCover, {
        benchIn: benchTip.benchIn,
        starterOut: benchTip.starterOut,
        gw: gwId,
        gwGain: fmtSigned(benchTip.gwGain),
      })
    );
  }

  const holdTip = toolResult.llmData.holdShieldTip as
    | { player: string; lockedProfit: number; futureXpts: number }
    | null
    | undefined;
  if (holdTip && holdTip.lockedProfit >= 0.1) {
    linesAr.push(
      format(arV.trBulletHoldShield, {
        player: holdTip.player,
        profit: `£${holdTip.lockedProfit.toFixed(1)}m`,
        futureXp: holdTip.futureXpts.toFixed(1),
      })
    );
    linesEn.push(
      format(enV.trBulletHoldShield, {
        player: holdTip.player,
        profit: `£${holdTip.lockedProfit.toFixed(1)}m`,
        futureXp: holdTip.futureXpts.toFixed(1),
      })
    );
  }

  const followUps: AskGuidedFollowUpAction[] = [];
  const prioritizedLegs = [...(topPlan?.moves ?? [])].sort((a, b) => {
    const aAtt = a.in.positionId >= 3 ? 1 : 0;
    const bAtt = b.in.positionId >= 3 ? 1 : 0;
    return bAtt - aAtt || b.inCostTenths - a.inCostTenths;
  });
  for (const mv of prioritizedLegs.slice(0, 2)) {
    followUps.push({
      questionId: "compare_two_players",
      labelAr: format(arV.fuComparePair, {
        a: mv.out.webName,
        b: mv.in.webName,
      }),
      labelEn: format(enV.fuComparePair, {
        a: mv.out.webName,
        b: mv.in.webName,
      }),
      params: { playerA: mv.out.playerId, playerB: mv.in.playerId },
    });
  }
  followUps.push(
    {
      questionId: "evaluate_my_transfer",
      labelAr: arV.fuEvalAnother,
      labelEn: enV.fuEvalAnother,
      pickerKind: "evaluate_transfer",
    },
    {
      questionId: "my_price_shield",
      labelAr: arG.questions.myPriceShieldLabel,
      labelEn: enG.questions.myPriceShieldLabel,
    },
    {
      questionId: "my_lineup_audit",
      labelAr: format(arG.questions.myLineupLabel, { gw: gwId }),
      labelEn: format(enG.questions.myLineupLabel, { gw: gwId }),
    }
  );

  return {
    answerAr: joinReply(linesAr),
    answerEn: joinReply(linesEn),
    followUps: dedupeFollowUps(followUps),
  };
}

// ── 3) Replace Specific Squad Player Composer ───────────────────────────────

export function composeReplacePlayerReply(input: {
  gwId: number;
  playerName: string;
  toolResult: AskToolResult;
  ctx?: AskSessionContext;
}): ComposedGuidedReply {
  const { gwId, playerName, toolResult, ctx } = input;
  const arG = arDict().ask.guided;
  const enG = enDict().ask.guided;
  const arV = arG.verdicts;
  const enV = enG.verdicts;

  const block =
    toolResult.uiBlock?.kind === "transfer_plan"
      ? (toolResult.uiBlock as AskTransferPlanBlock)
      : null;
  const topPlan = block?.plans[0] ?? null;
  const topMove = topPlan?.moves[0] ?? null;

  const sellInfo = toolResult.llmData.sellPlayer as
    | {
        name: string;
        sellingPrice: number;
        gwXpts: number;
        horizonXpts: number;
        status: string;
        chance: number | null;
        yellowCards?: number;
        onSuspensionTightrope?: boolean;
        yellowResetGw?: number;
        gwsUntilYellowReset?: number;
        outGwOpponent?: string;
        outIsEasyHome?: boolean;
        benchCoverPlayer?: { name: string; gwXpts: number } | null;
        weakerSamePosTeammate?: {
          id: number;
          name: string;
          team: string;
          sellingPrice: number;
          gwXpts: number;
          horizonXpts: number;
          gwOpp: string;
        } | null;
      }
    | undefined;
  const featuredReps = (toolResult.llmData.featuredReplacements ?? []) as Array<{
    inPlayer: string;
    inTeam: string;
    inPrice: number;
    next3Fixtures: string[];
  }>;
  const blockedClub = (toolResult.llmData.blockedByClubCap ?? []) as Array<{
    name: string;
    team: string;
  }>;

  if (!topPlan || !topMove) {
    return {
      answerAr: format(arG.answers.replacePlayerAnswer, {
        player: playerName,
        gw: gwId,
      }),
      answerEn: format(enG.answers.replacePlayerAnswer, {
        player: playerName,
        gw: gwId,
      }),
      followUps: dedupeFollowUps([
        {
          questionId: "my_best_transfer",
          labelAr: format(arG.questions.myTransferLabel, { gw: gwId }),
          labelEn: format(enG.questions.myTransferLabel, { gw: gwId }),
        },
        {
          questionId: "evaluate_my_transfer",
          labelAr: arV.fuEvalAnother,
          labelEn: enV.fuEvalAnother,
          pickerKind: "evaluate_transfer",
        },
      ]),
    };
  }

  const isUnavailable =
    sellInfo &&
    (sellInfo.status === "i" ||
      sellInfo.status === "s" ||
      sellInfo.status === "u" ||
      (sellInfo.chance !== null && sellInfo.chance <= 50));

  const linesAr: string[] = [];
  const linesEn: string[] = [];

  const weakerSamePos = sellInfo?.weakerSamePosTeammate ?? null;
  const shouldKeepEasyHomeAndUseWeaker = Boolean(
    !isUnavailable &&
      sellInfo &&
      sellInfo.outIsEasyHome &&
      sellInfo.gwXpts >= 5.0 &&
      weakerSamePos &&
      block?.verdict !== "roll"
  );

  if (isUnavailable) {
    linesAr.push(
      format(arV.repVerdictOut, {
        player: playerName,
        topIn: topMove.in.webName,
        net: fmtSigned(topPlan.netGain),
        gws: topPlan.horizonGws,
      })
    );
    linesEn.push(
      format(enV.repVerdictOut, {
        player: playerName,
        topIn: topMove.in.webName,
        net: fmtSigned(topPlan.netGain),
        gws: topPlan.horizonGws,
      })
    );
  } else if (shouldKeepEasyHomeAndUseWeaker && sellInfo && weakerSamePos) {
    linesAr.push(
      format(arV.repVerdictKeepUseWeaker, {
        player: playerName,
        opp: sellInfo.outGwOpponent ?? "",
        gwXp: sellInfo.gwXpts.toFixed(1),
        topIn: topMove.in.webName,
        weaker: weakerSamePos.name,
        weakerXp: weakerSamePos.gwXpts.toFixed(1),
      })
    );
    linesEn.push(
      format(enV.repVerdictKeepUseWeaker, {
        player: playerName,
        opp: sellInfo.outGwOpponent ?? "",
        gwXp: sellInfo.gwXpts.toFixed(1),
        topIn: topMove.in.webName,
        weaker: weakerSamePos.name,
        weakerXp: weakerSamePos.gwXpts.toFixed(1),
      })
    );
  } else if (block?.verdict === "roll") {
    linesAr.push(format(arV.repVerdictHold, { player: playerName }));
    linesEn.push(format(enV.repVerdictHold, { player: playerName }));
  } else {
    linesAr.push(
      format(arV.repVerdictSell, {
        player: playerName,
        topIn: topMove.in.webName,
        net: fmtSigned(topPlan.netGain),
        gws: topPlan.horizonGws,
      })
    );
    linesEn.push(
      format(enV.repVerdictSell, {
        player: playerName,
        topIn: topMove.in.webName,
        net: fmtSigned(topPlan.netGain),
        gws: topPlan.horizonGws,
      })
    );
  }

  if (sellInfo?.onSuspensionTightrope) {
    const bench = sellInfo.benchCoverPlayer;
    const benchNoteAr = bench
      ? format(arV.repYellowBenchCover, {
          bench: bench.name,
          benchXp: bench.gwXpts.toFixed(1),
        })
      : "";
    const benchNoteEn = bench
      ? format(enV.repYellowBenchCover, {
          bench: bench.name,
          benchXp: bench.gwXpts.toFixed(1),
        })
      : "";
    linesAr.push(
      format(arV.repBulletYellowTightrope, {
        cards: sellInfo.yellowCards ?? 4,
        player: sellInfo.name,
        resetGw: sellInfo.yellowResetGw ?? 19,
        gwsLeft: sellInfo.gwsUntilYellowReset ?? 0,
        benchNote: benchNoteAr,
      })
    );
    linesEn.push(
      format(enV.repBulletYellowTightrope, {
        cards: sellInfo.yellowCards ?? 4,
        player: sellInfo.name,
        resetGw: sellInfo.yellowResetGw ?? 19,
        gwsLeft: sellInfo.gwsUntilYellowReset ?? 0,
        benchNote: benchNoteEn,
      })
    );
  }

  if (shouldKeepEasyHomeAndUseWeaker && sellInfo && weakerSamePos) {
    linesAr.push(
      format(arV.repBulletWeakerSwapTip, {
        weaker: weakerSamePos.name,
        weakerTeam: weakerSamePos.team,
        weakerOpp: weakerSamePos.gwOpp,
        weakerXp: weakerSamePos.gwXpts.toFixed(1),
        player: playerName,
        topIn: topMove.in.webName,
      })
    );
    linesEn.push(
      format(enV.repBulletWeakerSwapTip, {
        weaker: weakerSamePos.name,
        weakerTeam: weakerSamePos.team,
        weakerOpp: weakerSamePos.gwOpp,
        weakerXp: weakerSamePos.gwXpts.toFixed(1),
        player: playerName,
        topIn: topMove.in.webName,
      })
    );
  }

  if (sellInfo) {
    const statusAr =
      isUnavailable
        ? ` · ${arDict().ask.cards.transferUnavailableFlag}`
        : sellInfo.chance !== null && sellInfo.chance < 100
          ? ` · ${format(arDict().ask.cards.transferInjuredFlag, { chance: sellInfo.chance })}`
          : "";
    const statusEn =
      isUnavailable
        ? ` · ${enDict().ask.cards.transferUnavailableFlag}`
        : sellInfo.chance !== null && sellInfo.chance < 100
          ? ` · ${format(enDict().ask.cards.transferInjuredFlag, { chance: sellInfo.chance })}`
          : "";

    linesAr.push(
      format(arV.repBulletOutStatus, {
        player: sellInfo.name,
        sell: `£${sellInfo.sellingPrice.toFixed(1)}m`,
        gwXp: sellInfo.gwXpts.toFixed(1),
        horizonXp: sellInfo.horizonXpts.toFixed(1),
        gws: topPlan.horizonGws,
        gw: gwId,
        statusNote: statusAr,
      })
    );
    linesEn.push(
      format(enV.repBulletOutStatus, {
        player: sellInfo.name,
        sell: `£${sellInfo.sellingPrice.toFixed(1)}m`,
        gwXp: sellInfo.gwXpts.toFixed(1),
        horizonXp: sellInfo.horizonXpts.toFixed(1),
        gws: topPlan.horizonGws,
        gw: gwId,
        statusNote: statusEn,
      })
    );
  }

  const firstRep = featuredReps[0];
  const secondRep = featuredReps[1];
  if (firstRep) {
    const fixturesText = firstRep.next3Fixtures
      .map((s) => s.replace(/\[FDR\d\]/g, ""))
      .join(" · ");
    const runnerAr = secondRep
      ? format(arV.repRunnerUpPart, {
          name: secondRep.inPlayer,
          price: `£${secondRep.inPrice.toFixed(1)}m`,
        })
      : "";
    const runnerEn = secondRep
      ? format(enV.repRunnerUpPart, {
          name: secondRep.inPlayer,
          price: `£${secondRep.inPrice.toFixed(1)}m`,
        })
      : "";
    linesAr.push(
      format(arV.repBulletTopPick, {
        inPlayer: firstRep.inPlayer,
        team: firstRep.inTeam,
        price: `£${firstRep.inPrice.toFixed(1)}m`,
        fixtures: fixturesText,
        runnerUp: runnerAr,
      })
    );
    linesEn.push(
      format(enV.repBulletTopPick, {
        inPlayer: firstRep.inPlayer,
        team: firstRep.inTeam,
        price: `£${firstRep.inPrice.toFixed(1)}m`,
        fixtures: fixturesText,
        runnerUp: runnerEn,
      })
    );
  }

  const priceB = priceUrgencyBullets(
    topPlan.priceUrgency,
    topPlan.priceUrgencyPlayer
  );
  if (priceB) {
    linesAr.push(priceB.ar);
    linesEn.push(priceB.en);
  }

  if (ctx) {
    const inPlayer = ctx.playerById.get(topMove.in.playerId);
    if (inPlayer) {
      const profLine = buildPlayerProfileBullet({
        player: inPlayer,
        gwId,
        ctx,
        includeSteadyFallback: true,
      });
      if (profLine) {
        linesAr.push(profLine.ar);
        linesEn.push(profLine.en);
      }
      if (!profLine?.includesOpponent && linesAr.length < 5) {
        const oppLine = buildOpponentMatchupBullet({
          player: inPlayer,
          gwId,
          ctx,
        });
        if (oppLine) {
          linesAr.push(oppLine.ar);
          linesEn.push(oppLine.en);
        }
      }
    }
  }

  if (blockedClub.length > 0) {
    const names = blockedClub.map((b) => `${b.name} (${b.team})`).join("، ");
    const namesEn = blockedClub.map((b) => `${b.name} (${b.team})`).join(", ");
    linesAr.push(format(arV.trBulletClubBlocked, { names }));
    linesEn.push(format(enV.trBulletClubBlocked, { names: namesEn }));
  }

  const followUps: AskGuidedFollowUpAction[] = [];
  if (shouldKeepEasyHomeAndUseWeaker && weakerSamePos) {
    followUps.push({
      questionId: "evaluate_my_transfer",
      labelAr: format(arV.fuEvalWeakerSwap, {
        weaker: weakerSamePos.name,
        topIn: topMove.in.webName,
        player: playerName,
      }),
      labelEn: format(enV.fuEvalWeakerSwap, {
        weaker: weakerSamePos.name,
        topIn: topMove.in.webName,
        player: playerName,
      }),
      params: { sellId: weakerSamePos.id, buyId: topMove.in.playerId },
    });
  }
  followUps.push(
    {
      questionId: "compare_two_players",
      labelAr: format(arV.fuComparePair, {
        a: topMove.out.webName,
        b: topMove.in.webName,
      }),
      labelEn: format(enV.fuComparePair, {
        a: topMove.out.webName,
        b: topMove.in.webName,
      }),
      params: { playerA: topMove.out.playerId, playerB: topMove.in.playerId },
    },
    {
      questionId: "club_dossier",
      labelAr: format(arV.fuClubDossier, { club: topMove.in.teamShort }),
      labelEn: format(enV.fuClubDossier, { club: topMove.in.teamShort }),
      params: { club: topMove.in.teamShort },
    },
    {
      questionId: "evaluate_my_transfer",
      labelAr: arV.fuEvalAnother,
      labelEn: enV.fuEvalAnother,
      pickerKind: "evaluate_transfer",
    }
  );

  return {
    answerAr: joinReply(linesAr),
    answerEn: joinReply(linesEn),
    followUps: dedupeFollowUps(followUps),
  };
}

// ── 4) Evaluate User-Proposed Transfer Bundle Composer (1..15 Moves + WC/FH) ─

export function composeEvaluateTransferReply(input: {
  gwId: number;
  outId: number;
  outName: string;
  inId: number;
  inName: string;
  toolResult: AskToolResult;
  ctx?: AskSessionContext;
}): ComposedGuidedReply {
  const { gwId, outId, outName, inId, inName, toolResult, ctx } = input;
  const arV = arDict().ask.guided.verdicts;
  const enV = enDict().ask.guided.verdicts;

  const block =
    toolResult.uiBlock?.kind === "transfer_plan"
      ? (toolResult.uiBlock as AskTransferPlanBlock)
      : null;
  const plan = block?.plans[0] ?? null;
  const illegalReasons = (block?.illegalReasons ?? []) as AskIllegalMoveReason[];
  const moves = plan?.moves ?? [];
  const moveCount = moves.length || 1;
  const isMultiBundle = moveCount >= 2;
  const chipOverride = block?.chipOverride ?? null;
  const chipTagAr =
    chipOverride === "wildcard"
      ? arV.evalBundleChipTagWc
      : chipOverride === "freehit"
        ? arV.evalBundleChipTagFh
        : "";
  const chipTagEn =
    chipOverride === "wildcard"
      ? enV.evalBundleChipTagWc
      : chipOverride === "freehit"
        ? enV.evalBundleChipTagFh
        : "";

  const linesAr: string[] = [];
  const linesEn: string[] = [];

  if (illegalReasons.length > 0) {
    const reasonsAr = illegalReasons
      .map((r) => illegalReasonLabel(r, "ar"))
      .join(" · ");
    const reasonsEn = illegalReasons
      .map((r) => illegalReasonLabel(r, "en"))
      .join(" · ");
    if (isMultiBundle) {
      linesAr.push(
        format(arV.evalVerdictBundleIllegal, {
          count: moveCount,
          reasons: reasonsAr,
        })
      );
      linesEn.push(
        format(enV.evalVerdictBundleIllegal, {
          count: moveCount,
          reasons: reasonsEn,
        })
      );
    } else {
      linesAr.push(
        format(arV.evalVerdictIllegal, {
          out: outName,
          in: inName,
          reasons: reasonsAr,
        })
      );
      linesEn.push(
        format(enV.evalVerdictIllegal, {
          out: outName,
          in: inName,
          reasons: reasonsEn,
        })
      );
    }
  } else if (plan && chipOverride === "freehit" && block?.verdict === "make_move") {
    linesAr.push(
      format(arV.evalVerdictBundleFhMake, {
        gw: gwId,
        count: moveCount,
        gwGain: fmtSigned(plan.gwXptsGain),
      })
    );
    linesEn.push(
      format(enV.evalVerdictBundleFhMake, {
        gw: gwId,
        count: moveCount,
        gwGain: fmtSigned(plan.gwXptsGain),
      })
    );
  } else if (plan && block?.verdict === "hit_worth_it") {
    if (isMultiBundle) {
      linesAr.push(
        format(arV.evalVerdictBundleHit, {
          count: moveCount,
          hit: plan.hitCost,
          net: fmtSigned(plan.netGain),
          gws: plan.horizonGws,
        })
      );
      linesEn.push(
        format(enV.evalVerdictBundleHit, {
          count: moveCount,
          hit: plan.hitCost,
          net: fmtSigned(plan.netGain),
          gws: plan.horizonGws,
        })
      );
    } else {
      linesAr.push(
        format(arV.evalVerdictHit, {
          out: outName,
          in: inName,
          net: fmtSigned(plan.netGain),
        })
      );
      linesEn.push(
        format(enV.evalVerdictHit, {
          out: outName,
          in: inName,
          net: fmtSigned(plan.netGain),
        })
      );
    }
  } else if (plan && block?.verdict === "make_move") {
    if (isMultiBundle || chipOverride) {
      linesAr.push(
        format(arV.evalVerdictBundleMake, {
          count: moveCount,
          chipTag: chipTagAr,
          net: fmtSigned(plan.netGain),
          gws: plan.horizonGws,
        })
      );
      linesEn.push(
        format(enV.evalVerdictBundleMake, {
          count: moveCount,
          chipTag: chipTagEn,
          net: fmtSigned(plan.netGain),
          gws: plan.horizonGws,
        })
      );
    } else {
      linesAr.push(
        format(arV.evalVerdictMake, {
          out: outName,
          in: inName,
          net: fmtSigned(plan.netGain),
          gws: plan.horizonGws,
        })
      );
      linesEn.push(
        format(enV.evalVerdictMake, {
          out: outName,
          in: inName,
          net: fmtSigned(plan.netGain),
          gws: plan.horizonGws,
        })
      );
    }
  } else if (plan) {
    if (isMultiBundle || chipOverride) {
      linesAr.push(
        format(arV.evalVerdictBundleSkip, {
          count: moveCount,
          chipTag: chipTagAr,
          net: fmtSigned(plan.netGain),
        })
      );
      linesEn.push(
        format(enV.evalVerdictBundleSkip, {
          count: moveCount,
          chipTag: chipTagEn,
          net: fmtSigned(plan.netGain),
        })
      );
    } else {
      linesAr.push(
        format(arV.evalVerdictSkip, {
          out: outName,
          in: inName,
          net: fmtSigned(plan.netGain),
        })
      );
      linesEn.push(
        format(enV.evalVerdictSkip, {
          out: outName,
          in: inName,
          net: fmtSigned(plan.netGain),
        })
      );
    }
  }

  const existingClubPlayers = (toolResult.llmData.existingSameClubPlayers ??
    []) as string[];
  const clubCapTeam = toolResult.llmData.clubCapTeam as string | null | undefined;
  if (
    illegalReasons.includes("club_cap_exceeded") &&
    clubCapTeam &&
    existingClubPlayers.length > 0
  ) {
    linesAr.push(
      format(arV.evalBulletClubCap, {
        club: clubCapTeam,
        members: existingClubPlayers.join("، "),
      })
    );
    linesEn.push(
      format(enV.evalBulletClubCap, {
        club: clubCapTeam,
        members: existingClubPlayers.join(", "),
      })
    );
  }

  if (toolResult.llmData.inPlayerFlagged) {
    const flaggedMove = moves.find(
      (m) =>
        m.in.status !== "a" ||
        (m.in.chanceOfPlaying !== null && m.in.chanceOfPlaying < 100)
    );
    const flaggedName = flaggedMove?.in.webName ?? inName;
    const chance =
      flaggedMove?.in.chanceOfPlaying ??
      (toolResult.llmData.inPlayerChance as number | null | undefined);
    const detailAr =
      chance !== null && chance !== undefined
        ? format(arDict().ask.cards.transferInjuredFlag, { chance })
        : arDict().ask.cards.transferUnavailableFlag;
    const detailEn =
      chance !== null && chance !== undefined
        ? format(enDict().ask.cards.transferInjuredFlag, { chance })
        : enDict().ask.cards.transferUnavailableFlag;
    linesAr.push(
      format(arV.evalBulletFlaggedIn, { inPlayer: flaggedName, detail: detailAr })
    );
    linesEn.push(
      format(enV.evalBulletFlaggedIn, { inPlayer: flaggedName, detail: detailEn })
    );
  }

  if (plan) {
    if (plan.horizonGws <= 1) {
      linesAr.push(
        format(arV.trBulletGainSingleGw, {
          gw: gwId,
          gwGain: fmtSigned(plan.gwXptsGain),
          bankAfter: fmtPrice(plan.bankAfterTenths),
        })
      );
      linesEn.push(
        format(enV.trBulletGainSingleGw, {
          gw: gwId,
          gwGain: fmtSigned(plan.gwXptsGain),
          bankAfter: fmtPrice(plan.bankAfterTenths),
        })
      );
    } else {
      linesAr.push(
        format(arV.trBulletGain, {
          gw: gwId,
          gwGain: fmtSigned(plan.gwXptsGain),
          netGain: fmtSigned(plan.netGain),
          gws: plan.horizonGws,
          bankAfter: fmtPrice(plan.bankAfterTenths),
        })
      );
      linesEn.push(
        format(enV.trBulletGain, {
          gw: gwId,
          gwGain: fmtSigned(plan.gwXptsGain),
          netGain: fmtSigned(plan.netGain),
          gws: plan.horizonGws,
          bankAfter: fmtPrice(plan.bankAfterTenths),
        })
      );
    }

    if (plan.hitCost > 0) {
      linesAr.push(
        format(arV.evalBulletHitCost, {
          hitLabel: format(arV.evalHitPaid, { hit: plan.hitCost }),
          bankAfter: fmtPrice(plan.bankAfterTenths),
        })
      );
      linesEn.push(
        format(enV.evalBulletHitCost, {
          hitLabel: format(enV.evalHitPaid, { hit: plan.hitCost }),
          bankAfter: fmtPrice(plan.bankAfterTenths),
        })
      );
    }

    // Per-move breakdown for multi-transfer bundles (highlight strongest & any dragging leg)
    if (isMultiBundle && moves.length >= 2) {
      const sortedByDelta = [...moves].sort(
        (a, b) => (b.moveHorizonDelta ?? 0) - (a.moveHorizonDelta ?? 0)
      );
      const bestLeg = sortedByDelta[0]!;
      const worstLeg = sortedByDelta[sortedByDelta.length - 1]!;
      if (plan.horizonGws <= 1) {
        linesAr.push(
          format(arV.evalBulletBestLegSingleGw, {
            gw: gwId,
            out: bestLeg.out.webName,
            inPlayer: bestLeg.in.webName,
            delta: fmtSigned(bestLeg.moveHorizonDelta ?? 0),
          })
        );
        linesEn.push(
          format(enV.evalBulletBestLegSingleGw, {
            gw: gwId,
            out: bestLeg.out.webName,
            inPlayer: bestLeg.in.webName,
            delta: fmtSigned(bestLeg.moveHorizonDelta ?? 0),
          })
        );
      } else {
        linesAr.push(
          format(arV.evalBulletBestLeg, {
            out: bestLeg.out.webName,
            inPlayer: bestLeg.in.webName,
            delta: fmtSigned(bestLeg.moveHorizonDelta ?? 0),
            gws: plan.horizonGws,
          })
        );
        linesEn.push(
          format(enV.evalBulletBestLeg, {
            out: bestLeg.out.webName,
            inPlayer: bestLeg.in.webName,
            delta: fmtSigned(bestLeg.moveHorizonDelta ?? 0),
            gws: plan.horizonGws,
          })
        );
      }
      if (
        worstLeg !== bestLeg &&
        (worstLeg.moveHorizonDelta ?? 0) <= -0.5
      ) {
        linesAr.push(
          format(arV.evalBulletWeakLeg, {
            out: worstLeg.out.webName,
            inPlayer: worstLeg.in.webName,
            delta: fmtSigned(worstLeg.moveHorizonDelta ?? 0),
          })
        );
        linesEn.push(
          format(enV.evalBulletWeakLeg, {
            out: worstLeg.out.webName,
            inPlayer: worstLeg.in.webName,
            delta: fmtSigned(worstLeg.moveHorizonDelta ?? 0),
          })
        );
      }
    }

    if (!chipOverride && plan.hitCost >= 12) {
      linesAr.push(format(arV.evalBulletWcHint, { hit: plan.hitCost }));
      linesEn.push(format(enV.evalBulletWcHint, { hit: plan.hitCost }));
    }

    const priceB = priceUrgencyBullets(
      plan.priceUrgency,
      plan.priceUrgencyPlayer
    );
    if (
      priceB &&
      illegalReasons.length === 0 &&
      (block?.verdict !== "roll" ||
        plan.priceUrgency === "buy_tonight" ||
        plan.priceUrgency === "sell_tonight")
    ) {
      linesAr.push(priceB.ar);
      linesEn.push(priceB.en);
    }

    if (ctx && illegalReasons.length === 0 && !isMultiBundle) {
      const inPlayer = ctx.playerById.get(inId);
      if (inPlayer) {
        const profLine = buildPlayerProfileBullet({
          player: inPlayer,
          gwId,
          ctx,
        });
        if (profLine) {
          linesAr.push(profLine.ar);
          linesEn.push(profLine.en);
        }
        if (!profLine?.includesOpponent && linesAr.length < 5) {
          const oppLine = buildOpponentMatchupBullet({
            player: inPlayer,
            gwId,
            ctx,
          });
          if (oppLine) {
            linesAr.push(oppLine.ar);
            linesEn.push(oppLine.en);
          }
        }
      }
    }
  }

  const followUps: AskGuidedFollowUpAction[] = [];
  if (isMultiBundle && plan && !chipOverride && plan.hitCost >= 8) {
    followUps.push({
      questionId: "evaluate_my_transfer",
      labelAr: arV.fuEvalRetryWc,
      labelEn: enV.fuEvalRetryWc,
      params: {
        sellIds: moves.map((m) => m.out.playerId).join(","),
        buyIds: moves.map((m) => m.in.playerId).join(","),
        chipMode: "wildcard",
      },
    });
  }
  if (!isMultiBundle) {
    followUps.push(
      {
        questionId: "compare_two_players",
        labelAr: format(arV.fuComparePair, { a: outName, b: inName }),
        labelEn: format(enV.fuComparePair, { a: outName, b: inName }),
        params: { playerA: outId, playerB: inId },
      },
      {
        questionId: "replace_my_player",
        labelAr: format(arV.fuReplacePlayer, { player: outName }),
        labelEn: format(enV.fuReplacePlayer, { player: outName }),
        params: { playerId: outId },
      }
    );
  } else if (moves[0]) {
    followUps.push({
      questionId: "my_best_transfer",
      labelAr: format(arDict().ask.guided.questions.myTransferLabel, { gw: gwId }),
      labelEn: format(enDict().ask.guided.questions.myTransferLabel, { gw: gwId }),
    });
  }
  followUps.push({
    questionId: "evaluate_my_transfer",
    labelAr: arV.fuEvalAnother,
    labelEn: enV.fuEvalAnother,
    pickerKind: "evaluate_transfer",
  });

  return {
    answerAr: joinReply(linesAr),
    answerEn: joinReply(linesEn),
    followUps: dedupeFollowUps(followUps),
  };
}

// ── 5) Buy Target Route Composer ────────────────────────────────────────────

export function composeBuyRouteReply(input: {
  gwId: number;
  targetId?: number;
  targetName: string;
  targetClub: string;
  targetPriceTenths: number;
  toolResult: AskToolResult;
  ctx?: AskSessionContext;
}): ComposedGuidedReply {
  const {
    gwId,
    targetId,
    targetName,
    targetClub,
    targetPriceTenths,
    toolResult,
    ctx,
  } = input;
  const arG = arDict().ask.guided;
  const enG = enDict().ask.guided;
  const arV = arG.verdicts;
  const enV = enG.verdicts;

  const alreadyOwned = Boolean(toolResult.llmData.alreadyOwned);
  const block =
    toolResult.uiBlock?.kind === "transfer_plan"
      ? (toolResult.uiBlock as AskTransferPlanBlock)
      : null;
  const topPlan = block?.plans[0] ?? null;

  if (alreadyOwned) {
    return {
      answerAr: format(arG.answers.buyRouteAlreadyOwned, {
        player: targetName,
        gw: gwId,
      }),
      answerEn: format(enG.answers.buyRouteAlreadyOwned, {
        player: targetName,
        gw: gwId,
      }),
      followUps: dedupeFollowUps([
        {
          questionId: "my_captain",
          labelAr: format(arG.questions.myCaptainLabel, { gw: gwId }),
          labelEn: format(enG.questions.myCaptainLabel, { gw: gwId }),
        },
        {
          questionId: "my_best_transfer",
          labelAr: format(arG.questions.myTransferLabel, { gw: gwId }),
          labelEn: format(enG.questions.myTransferLabel, { gw: gwId }),
        },
      ]),
    };
  }

  if (!topPlan) {
    return {
      answerAr: format(arG.answers.buyRouteUnavailable, { player: targetName }),
      answerEn: format(enG.answers.buyRouteUnavailable, { player: targetName }),
      followUps: dedupeFollowUps([
        {
          questionId: "my_best_transfer",
          labelAr: format(arG.questions.myTransferLabel, { gw: gwId }),
          labelEn: format(enG.questions.myTransferLabel, { gw: gwId }),
        },
        {
          questionId: "scout_by_filter",
          labelAr: arV.fuScoutFilter,
          labelEn: enV.fuScoutFilter,
          pickerKind: "scout_filter",
        },
      ]),
    };
  }

  const movesText = topPlan.moves
    .map((m) => `${m.out.webName} → ${m.in.webName}`)
    .join(" + ");
  const hitAr =
    topPlan.hitCost > 0
      ? format(arV.evalHitPaid, { hit: topPlan.hitCost })
      : arV.evalHitFree;
  const hitEn =
    topPlan.hitCost > 0
      ? format(enV.evalHitPaid, { hit: topPlan.hitCost })
      : enV.evalHitFree;

  const linesAr: string[] = [
    topPlan.netGain < 0
      ? format(arV.buyVerdictNegativeWarn, {
          player: targetName,
          price: fmtPrice(targetPriceTenths),
          moves: movesText,
          hitLabel: hitAr,
          net: fmtSigned(topPlan.netGain),
          gws: topPlan.horizonGws,
        })
      : format(arV.buyVerdictFound, {
          player: targetName,
          price: fmtPrice(targetPriceTenths),
          gw: gwId,
          moves: movesText,
          net: fmtSigned(topPlan.netGain),
          hitLabel: hitAr,
        }),
  ];
  const linesEn: string[] = [
    topPlan.netGain < 0
      ? format(enV.buyVerdictNegativeWarn, {
          player: targetName,
          price: fmtPrice(targetPriceTenths),
          moves: movesText,
          hitLabel: hitEn,
          net: fmtSigned(topPlan.netGain),
          gws: topPlan.horizonGws,
        })
      : format(enV.buyVerdictFound, {
          player: targetName,
          price: fmtPrice(targetPriceTenths),
          gw: gwId,
          moves: movesText,
          net: fmtSigned(topPlan.netGain),
          hitLabel: hitEn,
        }),
  ];

  // Transparently explain WHY 2 moves were needed (exact £0.1m+ budget deficit math!)
  const minDirectDeficitTenths = Number(
    toolResult.llmData.minDirectDeficitTenths ?? 0
  );
  const maxDirectSellPlayerName = toolResult.llmData.maxDirectSellPlayerName as
    | string
    | null
    | undefined;
  const maxDirectSellTenths = Number(
    toolResult.llmData.maxDirectSellTenths ?? 0
  );
  const bankTenths = Number(
    toolResult.llmData.bankTenths ?? block?.bankTenths ?? 0
  );
  if (
    topPlan.moves.length >= 2 &&
    minDirectDeficitTenths > 0 &&
    maxDirectSellPlayerName
  ) {
    const enablerLeg =
      topPlan.moves.find((m) => m.in.playerId !== targetId) ?? topPlan.moves[0]!;
    linesAr.push(
      format(arV.buyBulletDeficitWhy, {
        maxOut: maxDirectSellPlayerName,
        maxSell: fmtPrice(maxDirectSellTenths),
        bank: fmtPrice(bankTenths),
        deficit: fmtPrice(minDirectDeficitTenths),
        player: targetName,
        price: fmtPrice(targetPriceTenths),
        enablerOut: enablerLeg.out.webName,
        enablerIn: enablerLeg.in.webName,
      })
    );
    linesEn.push(
      format(enV.buyBulletDeficitWhy, {
        maxOut: maxDirectSellPlayerName,
        maxSell: fmtPrice(maxDirectSellTenths),
        bank: fmtPrice(bankTenths),
        deficit: fmtPrice(minDirectDeficitTenths),
        player: targetName,
        price: fmtPrice(targetPriceTenths),
        enablerOut: enablerLeg.out.webName,
        enablerIn: enablerLeg.in.webName,
      })
    );
  }

  const altPlan = block?.plans[1] ?? null;
  if (altPlan && altPlan.moves.length > 0) {
    const altMovesText = altPlan.moves
      .map((m) => `${m.out.webName} → ${m.in.webName}`)
      .join(" + ");
    linesAr.push(
      format(arV.buyBulletAltRoute, {
        moves: altMovesText,
        net: fmtSigned(altPlan.netGain),
        bankAfter: fmtPrice(altPlan.bankAfterTenths),
      })
    );
    linesEn.push(
      format(enV.buyBulletAltRoute, {
        moves: altMovesText,
        net: fmtSigned(altPlan.netGain),
        bankAfter: fmtPrice(altPlan.bankAfterTenths),
      })
    );
  }

  const gwXp = Number(toolResult.llmData.targetGwXpts ?? 0);
  const hXp = Number(toolResult.llmData.targetHorizonXpts ?? 0);
  linesAr.push(
    format(arV.buyBulletTargetStats, {
      player: targetName,
      gw: gwId,
      gwXp: gwXp.toFixed(1),
      horizonXp: hXp.toFixed(1),
    })
  );
  linesEn.push(
    format(enV.buyBulletTargetStats, {
      player: targetName,
      gw: gwId,
      gwXp: gwXp.toFixed(1),
      horizonXp: hXp.toFixed(1),
    })
  );

  const existingClub = (toolResult.llmData.existingSameClubPlayers ??
    []) as string[];
  if (toolResult.llmData.clubCapBlockedDirect && existingClub.length > 0) {
    linesAr.push(
      format(arV.buyBulletClubUnlock, {
        club: targetClub,
        members: existingClub.join("، "),
      })
    );
    linesEn.push(
      format(enV.buyBulletClubUnlock, {
        club: targetClub,
        members: existingClub.join(", "),
      })
    );
  }

  if (toolResult.llmData.isTargetFlagged) {
    linesAr.push(format(arV.buyBulletTargetFlagged, { player: targetName }));
    linesEn.push(format(enV.buyBulletTargetFlagged, { player: targetName }));
  }

  const priceB = priceUrgencyBullets(
    topPlan.priceUrgency,
    topPlan.priceUrgencyPlayer
  );
  if (priceB) {
    linesAr.push(priceB.ar);
    linesEn.push(priceB.en);
  }

  if (ctx && targetId) {
    const targetP = ctx.playerById.get(targetId);
    if (targetP) {
      const profLine = buildPlayerProfileBullet({
        player: targetP,
        gwId,
        ctx,
      });
      if (profLine) {
        linesAr.push(profLine.ar);
        linesEn.push(profLine.en);
      }
      if (!profLine?.includesOpponent && linesAr.length < 5) {
        const oppLine = buildOpponentMatchupBullet({
          player: targetP,
          gwId,
          ctx,
        });
        if (oppLine) {
          linesAr.push(oppLine.ar);
          linesEn.push(oppLine.en);
        }
      }
    }
  }

  return {
    answerAr: joinReply(linesAr),
    answerEn: joinReply(linesEn),
    followUps: dedupeFollowUps([
      {
        questionId: "club_dossier",
        labelAr: format(arV.fuClubDossier, { club: targetClub }),
        labelEn: format(enV.fuClubDossier, { club: targetClub }),
        params: { club: targetClub },
      },
      {
        questionId: "my_captain",
        labelAr: format(arG.questions.myCaptainLabel, { gw: gwId }),
        labelEn: format(enG.questions.myCaptainLabel, { gw: gwId }),
      },
      {
        questionId: "evaluate_my_transfer",
        labelAr: arV.fuEvalAnother,
        labelEn: enV.fuEvalAnother,
        pickerKind: "evaluate_transfer",
      },
    ]),
  };
}

// ── 6) Compare 2 Players & Start vs Bench Composer ──────────────────────────

function formatFirstFixture(p: AskComparePlayerItem): string {
  const f = p.nextFixtures[0];
  if (!f) return "BGW";
  if (f.isBlank) return "BGW";
  return `${f.opponentShort} (${f.isHome ? "H" : "A"})`;
}

export function composeCompareOrStartBenchReply(input: {
  gwId: number;
  mode: "compare" | "start_vs_bench";
  linked: boolean;
  toolResult: AskToolResult;
  ctx: AskSessionContext;
}): ComposedGuidedReply {
  const { gwId, mode, linked, toolResult, ctx } = input;
  const arG = arDict().ask.guided;
  const enG = enDict().ask.guided;
  const arV = arG.verdicts;
  const enV = enG.verdicts;

  const block =
    toolResult.uiBlock?.kind === "player_compare"
      ? (toolResult.uiBlock as AskPlayerCompareBlock)
      : null;
  const pA = block?.players[0];
  const pB = block?.players[1];

  if (!pA || !pB) {
    return {
      answerAr: arG.answers.scoutXpts,
      answerEn: enG.answers.scoutXpts,
      followUps: [],
    };
  }

  const llmPlayers = (toolResult.llmData.players ?? []) as Array<{
    name: string;
    penaltiesOrder: number | null;
    clubCapBlocked: boolean;
    team: string;
  }>;
  const metaByName = new Map(llmPlayers.map((lp) => [lp.name, lp]));

  const linesAr: string[] = [];
  const linesEn: string[] = [];

  if (mode === "start_vs_bench") {
    const scoreStart = (p: AskComparePlayerItem) => {
      const rotPen =
        p.rotationRisk === "high"
          ? 0.5
          : p.rotationRisk === "medium"
            ? 0.25
            : 0;
      return p.gwXpts + p.haulProb * 0.6 - rotPen;
    };
    const [winner, loser] =
      scoreStart(pA) >= scoreStart(pB) ? [pA, pB] : [pB, pA];
    const isTight = Math.abs(winner.gwXpts - loser.gwXpts) <= 0.45;

    linesAr.push(
      format(isTight ? arV.sbVerdictTight : arV.sbVerdictClear, {
        gw: gwId,
        winner: winner.webName,
        loser: loser.webName,
        winXp: winner.gwXpts.toFixed(1),
        loseXp: loser.gwXpts.toFixed(1),
      })
    );
    linesEn.push(
      format(isTight ? enV.sbVerdictTight : enV.sbVerdictClear, {
        gw: gwId,
        winner: winner.webName,
        loser: loser.webName,
        winXp: winner.gwXpts.toFixed(1),
        loseXp: loser.gwXpts.toFixed(1),
      })
    );

    linesAr.push(
      format(arV.sbBulletFixtures, {
        gw: gwId,
        winner: winner.webName,
        fxWin: formatFirstFixture(winner),
        loser: loser.webName,
        fxLose: formatFirstFixture(loser),
      })
    );
    linesEn.push(
      format(enV.sbBulletFixtures, {
        gw: gwId,
        winner: winner.webName,
        fxWin: formatFirstFixture(winner),
        loser: loser.webName,
        fxLose: formatFirstFixture(loser),
      })
    );

    linesAr.push(
      format(arV.sbBulletCeiling, {
        winner: winner.webName,
        haulWin: Math.round(winner.haulProb * 100),
        formWin: winner.form.toFixed(1),
        loser: loser.webName,
        haulLose: Math.round(loser.haulProb * 100),
        formLose: loser.form.toFixed(1),
      })
    );
    linesEn.push(
      format(enV.sbBulletCeiling, {
        winner: winner.webName,
        haulWin: Math.round(winner.haulProb * 100),
        formWin: winner.form.toFixed(1),
        loser: loser.webName,
        haulLose: Math.round(loser.haulProb * 100),
        formLose: loser.form.toFixed(1),
      })
    );

    const rawWinner = ctx.playerById.get(winner.playerId);
    const rawLoser = ctx.playerById.get(loser.playerId);
    if (rawWinner) {
      const profLine = buildPlayerProfileBullet({
        player: rawWinner,
        gwId,
        ctx,
      });
      if (!profLine?.includesOpponent) {
        const oppLine = buildOpponentMatchupBullet({
          player: rawWinner,
          gwId,
          ctx,
        });
        if (oppLine) {
          linesAr.push(oppLine.ar);
          linesEn.push(oppLine.en);
        }
      }
      if (profLine) {
        linesAr.push(profLine.ar);
        linesEn.push(profLine.en);
      }
    }
    if (rawWinner && rawLoser) {
      const minLine = buildMinutesComparisonBullet(rawWinner, rawLoser);
      if (minLine && linesAr.length < 5) {
        linesAr.push(minLine.ar);
        linesEn.push(minLine.en);
      }
    }

    const risky = [winner, loser].find(
      (p) => p.rotationRisk === "high" || p.rotationRisk === "medium" || p.status !== "a"
    );
    if (risky) {
      linesAr.push(format(arV.sbBulletSafety, { player: risky.webName }));
      linesEn.push(format(enV.sbBulletSafety, { player: risky.webName }));
    }

    return {
      answerAr: joinReply(linesAr),
      answerEn: joinReply(linesEn),
      followUps: dedupeFollowUps([
        {
          questionId: "my_lineup_audit",
          labelAr: format(arG.questions.myLineupLabel, { gw: gwId }),
          labelEn: format(enG.questions.myLineupLabel, { gw: gwId }),
        },
        {
          questionId: "replace_my_player",
          labelAr: format(arV.fuReplacePlayer, { player: loser.webName }),
          labelEn: format(enV.fuReplacePlayer, { player: loser.webName }),
          params: { playerId: loser.playerId },
        },
        {
          questionId: "my_captain",
          labelAr: format(arG.questions.myCaptainLabel, { gw: gwId }),
          labelEn: format(enG.questions.myCaptainLabel, { gw: gwId }),
        },
      ]),
    };
  }

  // Standard 5-GW head-to-head comparison (supports 2 OR 3 players cleanly!)
  const gws = block?.horizonGws ?? 5;
  const allPlayers = block?.players ?? [pA, pB];

  if (allPlayers.length >= 3) {
    const ranked = [...allPlayers].sort((a, b) => b.horizonXpts - a.horizonXpts);
    const [w1, w2, w3] = ranked as [
      AskComparePlayerItem,
      AskComparePlayerItem,
      AskComparePlayerItem,
    ];
    const gwBest = [...allPlayers].sort((a, b) => b.gwXpts - a.gwXpts)[0]!;
    const gwEdge =
      gwBest.playerId !== w1.playerId && gwBest.gwXpts > w1.gwXpts + 0.3
        ? {
            ar: format(arV.cmpGwSplitNote, {
              gwWinner: gwBest.webName,
              gw: gwId,
              gwWinXp: gwBest.gwXpts.toFixed(1),
              gwLoseXp: w1.gwXpts.toFixed(1),
            }),
            en: format(enV.cmpGwSplitNote, {
              gwWinner: gwBest.webName,
              gw: gwId,
              gwWinXp: gwBest.gwXpts.toFixed(1),
              gwLoseXp: w1.gwXpts.toFixed(1),
            }),
          }
        : { ar: "", en: "" };

    linesAr.push(
      format(arV.cmp3VerdictClear, {
        winner: w1.webName,
        gws,
        winXp: w1.horizonXpts.toFixed(1),
        second: w2.webName,
        secXp: w2.horizonXpts.toFixed(1),
        third: w3.webName,
        thirdXp: w3.horizonXpts.toFixed(1),
        gwEdge: gwEdge.ar,
      })
    );
    linesEn.push(
      format(enV.cmp3VerdictClear, {
        winner: w1.webName,
        gws,
        winXp: w1.horizonXpts.toFixed(1),
        second: w2.webName,
        secXp: w2.horizonXpts.toFixed(1),
        third: w3.webName,
        thirdXp: w3.horizonXpts.toFixed(1),
        gwEdge: gwEdge.en,
      })
    );

    const cheapest = [...allPlayers].sort(
      (a, b) => a.priceTenths - b.priceTenths
    )[0]!;
    const ownListAr = ranked
      .map((p) => `${p.webName} (${Math.round(p.ownershipPct)}%)`)
      .join(" · ");
    linesAr.push(
      format(arV.cmp3BulletPrices, {
        cheaper: cheapest.webName,
        cheapPrice: fmtPrice(cheapest.priceTenths),
        list: ownListAr,
      })
    );
    linesEn.push(
      format(enV.cmp3BulletPrices, {
        cheaper: cheapest.webName,
        cheapPrice: fmtPrice(cheapest.priceTenths),
        list: ownListAr,
      })
    );

    const topHaul = [...allPlayers].sort((a, b) => b.haulProb - a.haulProb)[0]!;
    const formList = ranked
      .map((p) => `${p.webName} (${p.form.toFixed(1)})`)
      .join(" · ");
    linesAr.push(
      format(arV.cmp3BulletUpside, {
        gw: gwId,
        topHaul: topHaul.webName,
        haulPct: Math.round(topHaul.haulProb * 100),
        formList,
      })
    );
    linesEn.push(
      format(enV.cmp3BulletUpside, {
        gw: gwId,
        topHaul: topHaul.webName,
        haulPct: Math.round(topHaul.haulProb * 100),
        formList,
      })
    );

    const rawW1 = ctx.playerById.get(w1.playerId);
    if (rawW1) {
      const winProfile = buildPlayerProfileBullet({
        player: rawW1,
        gwId,
        ctx,
        includeSteadyFallback: true,
      });
      if (winProfile) {
        linesAr.push(winProfile.ar);
        linesEn.push(winProfile.en);
      }
      if (!winProfile?.includesOpponent) {
        const winOpp = buildOpponentMatchupBullet({
          player: rawW1,
          gwId,
          ctx,
        });
        if (winOpp) {
          linesAr.push(winOpp.ar);
          linesEn.push(winOpp.en);
        }
      }
    }

    const penTaker = ranked.find(
      (p) => metaByName.get(p.webName)?.penaltiesOrder === 1
    );
    if (penTaker) {
      linesAr.push(format(arV.cmpBulletPen, { player: penTaker.webName }));
      linesEn.push(format(enV.cmpBulletPen, { player: penTaker.webName }));
    }

    const followUps3: AskGuidedFollowUpAction[] = [];
    if (linked && !ctx.ownedPlayerIds.has(w1.playerId)) {
      followUps3.push({
        questionId: "buy_player_route",
        labelAr: format(arV.fuBuyStar, { player: w1.webName }),
        labelEn: format(enV.fuBuyStar, { player: w1.webName }),
        params: { playerId: w1.playerId },
      });
    }
    followUps3.push(
      {
        questionId: "player_dossier",
        labelAr: format(arV.fuPlayerDossier, { player: w1.webName }),
        labelEn: format(enV.fuPlayerDossier, { player: w1.webName }),
        params: { playerId: w1.playerId },
      },
      {
        questionId: "club_dossier",
        labelAr: format(arV.fuClubDossier, { club: w1.teamShort }),
        labelEn: format(enV.fuClubDossier, { club: w1.teamShort }),
        params: { club: w1.teamShort },
      }
    );

    return {
      answerAr: joinReply(linesAr),
      answerEn: joinReply(linesEn),
      followUps: dedupeFollowUps(followUps3),
    };
  }

  const [winner, loser] =
    pA.horizonXpts >= pB.horizonXpts ? [pA, pB] : [pB, pA];
  const isClose = Math.abs(winner.horizonXpts - loser.horizonXpts) <= 1.2;
  const gwSplit =
    loser.gwXpts > winner.gwXpts + 0.3
      ? {
          ar: format(arV.cmpGwSplitNote, {
            gwWinner: loser.webName,
            gw: gwId,
            gwWinXp: loser.gwXpts.toFixed(1),
            gwLoseXp: winner.gwXpts.toFixed(1),
          }),
          en: format(enV.cmpGwSplitNote, {
            gwWinner: loser.webName,
            gw: gwId,
            gwWinXp: loser.gwXpts.toFixed(1),
            gwLoseXp: winner.gwXpts.toFixed(1),
          }),
        }
      : { ar: "", en: "" };

  linesAr.push(
    isClose
      ? format(arV.cmpVerdictClose, {
          a: pA.webName,
          xpA: pA.horizonXpts.toFixed(1),
          b: pB.webName,
          xpB: pB.horizonXpts.toFixed(1),
          gws,
          winner: winner.webName,
        })
      : format(arV.cmpVerdictClear, {
          winner: winner.webName,
          gws,
          winXp: winner.horizonXpts.toFixed(1),
          loseXp: loser.horizonXpts.toFixed(1),
          gwEdge: gwSplit.ar,
        })
  );
  linesEn.push(
    isClose
      ? format(enV.cmpVerdictClose, {
          a: pA.webName,
          xpA: pA.horizonXpts.toFixed(1),
          b: pB.webName,
          xpB: pB.horizonXpts.toFixed(1),
          gws,
          winner: winner.webName,
        })
      : format(enV.cmpVerdictClear, {
          winner: winner.webName,
          gws,
          winXp: winner.horizonXpts.toFixed(1),
          loseXp: loser.horizonXpts.toFixed(1),
          gwEdge: gwSplit.en,
        })
  );

  // Price & ownership bullet
  if (pA.priceTenths === pB.priceTenths) {
    linesAr.push(
      format(arV.cmpBulletSamePrice, {
        price: fmtPrice(pA.priceTenths),
        a: pA.webName,
        ownA: Math.round(pA.ownershipPct),
        b: pB.webName,
        ownB: Math.round(pB.ownershipPct),
      })
    );
    linesEn.push(
      format(enV.cmpBulletSamePrice, {
        price: fmtPrice(pA.priceTenths),
        a: pA.webName,
        ownA: Math.round(pA.ownershipPct),
        b: pB.webName,
        ownB: Math.round(pB.ownershipPct),
      })
    );
  } else {
    const [cheaper, exp] = pA.priceTenths < pB.priceTenths ? [pA, pB] : [pB, pA];
    const diffStr = fmtPrice(exp.priceTenths - cheaper.priceTenths);
    linesAr.push(
      format(arV.cmpBulletPrice, {
        cheaper: cheaper.webName,
        diff: diffStr,
        pCheap: fmtPrice(cheaper.priceTenths),
        pExp: fmtPrice(exp.priceTenths),
        a: pA.webName,
        ownA: Math.round(pA.ownershipPct),
        b: pB.webName,
        ownB: Math.round(pB.ownershipPct),
      })
    );
    linesEn.push(
      format(enV.cmpBulletPrice, {
        cheaper: cheaper.webName,
        diff: diffStr,
        pCheap: fmtPrice(cheaper.priceTenths),
        pExp: fmtPrice(exp.priceTenths),
        a: pA.webName,
        ownA: Math.round(pA.ownershipPct),
        b: pB.webName,
        ownB: Math.round(pB.ownershipPct),
      })
    );
  }

  // Haul & Form bullet
  linesAr.push(
    format(arV.cmpBulletUpside, {
      gw: gwId,
      a: pA.webName,
      haulA: Math.round(pA.haulProb * 100),
      b: pB.webName,
      haulB: Math.round(pB.haulProb * 100),
      formA: pA.form.toFixed(1),
      formB: pB.form.toFixed(1),
    })
  );
  linesEn.push(
    format(enV.cmpBulletUpside, {
      gw: gwId,
      a: pA.webName,
      haulA: Math.round(pA.haulProb * 100),
      b: pB.webName,
      haulB: Math.round(pB.haulProb * 100),
      formA: pA.form.toFixed(1),
      formB: pB.form.toFixed(1),
    })
  );

  const rawWinner = ctx.playerById.get(winner.playerId);
  const rawLoser = ctx.playerById.get(loser.playerId);
  if (rawWinner && rawLoser) {
    const minLine = buildMinutesComparisonBullet(rawWinner, rawLoser);
    if (minLine) {
      linesAr.push(minLine.ar);
      linesEn.push(minLine.en);
    }
    const winProfile = buildPlayerProfileBullet({
      player: rawWinner,
      gwId,
      ctx,
      includeSteadyFallback: true,
    });
    if (winProfile) {
      linesAr.push(winProfile.ar);
      linesEn.push(winProfile.en);
    }
    if (!winProfile?.includesOpponent) {
      const winOpp = buildOpponentMatchupBullet({
        player: rawWinner,
        gwId,
        ctx,
      });
      if (winOpp) {
        linesAr.push(winOpp.ar);
        linesEn.push(winOpp.en);
      } else {
        const loseProfile = buildPlayerProfileBullet({
          player: rawLoser,
          gwId,
          ctx,
        });
        if (loseProfile) {
          linesAr.push(loseProfile.ar);
          linesEn.push(loseProfile.en);
        }
      }
    }
  }

  // Penalties & 3/3 Club cap bullet
  const penA = metaByName.get(pA.webName)?.penaltiesOrder === 1;
  const penB = metaByName.get(pB.webName)?.penaltiesOrder === 1;
  if (penA !== penB) {
    const taker = penA ? pA.webName : pB.webName;
    linesAr.push(format(arV.cmpBulletPen, { player: taker }));
    linesEn.push(format(enV.cmpBulletPen, { player: taker }));
  }

  for (const p of [pA, pB]) {
    if (metaByName.get(p.webName)?.clubCapBlocked) {
      linesAr.push(
        format(arV.cmpBulletClubCap, { player: p.webName, club: p.teamShort })
      );
      linesEn.push(
        format(enV.cmpBulletClubCap, { player: p.webName, club: p.teamShort })
      );
      break;
    }
  }

  const followUps: AskGuidedFollowUpAction[] = [];
  if (linked) {
    const aOwned = ctx.ownedPlayerIds.has(pA.playerId);
    const bOwned = ctx.ownedPlayerIds.has(pB.playerId);
    if (aOwned && bOwned) {
      followUps.push({
        questionId: "start_vs_bench",
        labelAr: format(arV.fuStartBenchPair, {
          a: pA.webName,
          b: pB.webName,
          gw: gwId,
        }),
        labelEn: format(enV.fuStartBenchPair, {
          a: pA.webName,
          b: pB.webName,
          gw: gwId,
        }),
        params: { playerA: pA.playerId, playerB: pB.playerId },
      });
    } else if (aOwned && !bOwned && pA.positionId === pB.positionId) {
      followUps.push({
        questionId: "evaluate_my_transfer",
        labelAr: `${pA.webName} → ${pB.webName}`,
        labelEn: `${pA.webName} → ${pB.webName}`,
        params: { sellId: pA.playerId, buyId: pB.playerId },
      });
    } else if (bOwned && !aOwned && pA.positionId === pB.positionId) {
      followUps.push({
        questionId: "evaluate_my_transfer",
        labelAr: `${pB.webName} → ${pA.webName}`,
        labelEn: `${pB.webName} → ${pA.webName}`,
        params: { sellId: pB.playerId, buyId: pA.playerId },
      });
    } else if (!ctx.ownedPlayerIds.has(winner.playerId)) {
      followUps.push({
        questionId: "buy_player_route",
        labelAr: format(arV.fuBuyStar, { player: winner.webName }),
        labelEn: format(enV.fuBuyStar, { player: winner.webName }),
        params: { playerId: winner.playerId },
      });
    }
  }
  followUps.push(
    {
      questionId: "club_dossier",
      labelAr: format(arV.fuClubDossier, { club: winner.teamShort }),
      labelEn: format(enV.fuClubDossier, { club: winner.teamShort }),
      params: { club: winner.teamShort },
    },
    {
      questionId: "my_captain",
      labelAr: format(arG.questions.myCaptainLabel, { gw: gwId }),
      labelEn: format(enG.questions.myCaptainLabel, { gw: gwId }),
    }
  );

  return {
    answerAr: joinReply(linesAr),
    answerEn: joinReply(linesEn),
    followUps: dedupeFollowUps(followUps),
  };
}

// ── 7) Lineup Audit Tactical Composer ───────────────────────────────────────

export function composeLineupAuditReply(input: {
  gwId: number;
  toolResult: AskToolResult;
}): ComposedGuidedReply {
  const { gwId, toolResult } = input;
  const arG = arDict().ask.guided;
  const enG = enDict().ask.guided;
  const arV = arG.verdicts;
  const enV = enG.verdicts;

  const block =
    toolResult.uiBlock?.kind === "lineup_audit"
      ? (toolResult.uiBlock as AskLineupAuditBlock)
      : null;

  if (!block) {
    return {
      answerAr: format(arG.answers.lineupAuditGuest, { gw: gwId }),
      answerEn: format(enG.answers.lineupAuditGuest, { gw: gwId }),
      followUps: [],
    };
  }

  const firstOutfieldBench =
    block.benchOrder.find((b) => b.positionId !== 1) ?? block.benchOrder[0];

  const linesAr: string[] = [
    format(arV.audVerdict, {
      gw: gwId,
      formation: block.formation,
      xpts: block.projectedXiXpts.toFixed(1),
      rating: Math.round(block.expertRatingPct),
      captain: block.captain.webName,
      vice: block.vice.webName,
    }),
  ];
  const linesEn: string[] = [
    format(enV.audVerdict, {
      gw: gwId,
      formation: block.formation,
      xpts: block.projectedXiXpts.toFixed(1),
      rating: Math.round(block.expertRatingPct),
      captain: block.captain.webName,
      vice: block.vice.webName,
    }),
  ];

  const urgentAlerts = block.alerts.filter(
    (a) => a.severity === "danger" || a.severity === "warn"
  );
  if (urgentAlerts.length > 0) {
    const uniqueNames = Array.from(
      new Set(
        urgentAlerts
          .map((a) => a.playerName)
          .filter((n): n is string => Boolean(n))
      )
    );
    const shown = uniqueNames.slice(0, 4);
    const suffix = uniqueNames.length > shown.length ? "…" : "";
    const summaryAr = `${shown.join("، ")}${suffix}`;
    const summaryEn = `${shown.join(", ")}${suffix}`;
    if (shown.length > 0) {
      linesAr.push(
        format(arV.audBulletAlerts, {
          count: urgentAlerts.length,
          summary: summaryAr,
        })
      );
      linesEn.push(
        format(enV.audBulletAlerts, {
          count: urgentAlerts.length,
          summary: summaryEn,
        })
      );
    }
  } else {
    linesAr.push(arV.audBulletClean);
    linesEn.push(enV.audBulletClean);
  }

  if (firstOutfieldBench) {
    linesAr.push(
      format(arV.audBulletBench, { bench1: firstOutfieldBench.webName })
    );
    linesEn.push(
      format(enV.audBulletBench, { bench1: firstOutfieldBench.webName })
    );
  }

  const followUps: AskGuidedFollowUpAction[] = [];
  const firstPlayerAlert = urgentAlerts.find((a) => a.playerId && a.playerName);
  if (firstPlayerAlert?.playerId && firstPlayerAlert.playerName) {
    followUps.push({
      questionId: "replace_my_player",
      labelAr: format(arV.fuReplacePlayer, {
        player: firstPlayerAlert.playerName,
      }),
      labelEn: format(enV.fuReplacePlayer, {
        player: firstPlayerAlert.playerName,
      }),
      params: { playerId: firstPlayerAlert.playerId },
    });
  }
  followUps.push(
    {
      questionId: "my_best_transfer",
      labelAr: format(arG.questions.myTransferLabel, { gw: gwId }),
      labelEn: format(enG.questions.myTransferLabel, { gw: gwId }),
    },
    {
      questionId: "start_vs_bench",
      labelAr: format(arG.questions.startVsBenchLabel, { gw: gwId }),
      labelEn: format(enG.questions.startVsBenchLabel, { gw: gwId }),
      pickerKind: "start_vs_bench",
    },
    {
      questionId: "my_price_shield",
      labelAr: arG.questions.myPriceShieldLabel,
      labelEn: enG.questions.myPriceShieldLabel,
    }
  );

  return {
    answerAr: joinReply(linesAr),
    answerEn: joinReply(linesEn),
    followUps: dedupeFollowUps(followUps),
  };
}

// ── 8) Chip Strategy Tactical Composer ──────────────────────────────────────

export function composeChipsReply(input: {
  gwId: number;
  linked: boolean;
  toolResult: AskToolResult;
}): ComposedGuidedReply {
  const { gwId, linked, toolResult } = input;
  const arG = arDict().ask.guided;
  const enG = enDict().ask.guided;
  const arV = arG.verdicts;
  const enV = enG.verdicts;

  const block =
    toolResult.uiBlock?.kind === "chip_strategy"
      ? (toolResult.uiBlock as AskChipStrategyBlock)
      : null;

  if (!linked || !block) {
    return {
      answerAr: format(arG.answers.chipsGuest, { gw: gwId }),
      answerEn: format(enG.answers.chipsGuest, { gw: gwId }),
      followUps: dedupeFollowUps([
        {
          questionId: "fdr_swings",
          labelAr: arG.questions.fdrSwingsLabel,
          labelEn: enG.questions.fdrSwingsLabel,
        },
        {
          questionId: "all_time_consensus",
          labelAr: arG.questions.allTimeConsensusLabel,
          labelEn: enG.questions.allTimeConsensusLabel,
        },
      ]),
    };
  }

  const fireChip = block.chips.find((c) => c.status === "fire_now") ?? null;
  const expiring = (toolResult.llmData.expiringHalf1Chips ?? []) as AskChipCode[];
  const gwsLeft = Number(toolResult.llmData.gwsLeftInHalf1 ?? 0);

  const linesAr: string[] = [];
  const linesEn: string[] = [];

  if (fireChip) {
    linesAr.push(
      format(arV.chpVerdictFire, {
        gw: fireChip.recommendedGw ?? gwId,
        chip: chipName(fireChip.chip, "ar"),
        gain: (fireChip.highlightGainPts ?? fireChip.score).toFixed(1),
      })
    );
    linesEn.push(
      format(enV.chpVerdictFire, {
        gw: fireChip.recommendedGw ?? gwId,
        chip: chipName(fireChip.chip, "en"),
        gain: (fireChip.highlightGainPts ?? fireChip.score).toFixed(1),
      })
    );
  } else if (expiring.length > 0 && gwId <= 19) {
    linesAr.push(
      format(arV.chpVerdictExpiry, {
        chips: expiring.map((c) => chipName(c, "ar")).join("، "),
        gwsLeft,
      })
    );
    linesEn.push(
      format(enV.chpVerdictExpiry, {
        chips: expiring.map((c) => chipName(c, "en")).join(", "),
        gwsLeft,
      })
    );
  } else {
    linesAr.push(format(arV.chpVerdictHold, { gw: gwId }));
    linesEn.push(format(enV.chpVerdictHold, { gw: gwId }));
  }

  const chipReasonForLocale = (
    c: AskChipStrategyBlock["chips"][number],
    loc: "ar" | "en"
  ): string | null => {
    const pChips = (loc === "ar" ? arDict() : enDict()).planner.chips;
    if (c.chip === "TC") {
      if (c.highlightPlayerName && c.fixtureLabel) {
        return format(pChips.tipReasonTc, {
          player: c.highlightPlayerName,
          fixture: c.fixtureLabel,
        });
      }
      return c.highlightPlayerName ?? null;
    }
    if (c.chip === "BB") {
      if (c.blockedReason === "bench_not_ready") {
        return format(pChips.tipReasonBbBlocked, {
          count: c.nonPlayingBenchCount ?? 2,
        });
      }
      if (c.requiresPrecedingWc && c.recommendedGw) {
        return format(pChips.tipReasonBbWcChain, { gw: c.recommendedGw });
      }
      if (c.isDgwChip) {
        return pChips.tipReasonBbDgw;
      }
      if (c.playingBenchCount) {
        return format(pChips.tipReasonBb, { count: c.playingBenchCount });
      }
      return null;
    }
    if (c.chip === "FH") {
      if (c.fhReason === "dgw_surge") {
        return format(pChips.tipReasonFhDgw, {
          count: c.dgwTeamsCount ?? 4,
        });
      }
      if (c.fhReason === "blank_wave") {
        return format(pChips.tipReasonFhBlank, {
          count: c.hardOrBlankCount ?? 2,
        });
      }
      if (c.hardOrBlankCount !== null && c.hardOrBlankCount !== undefined) {
        return format(pChips.tipReasonFh, { count: c.hardOrBlankCount });
      }
      return null;
    }
    if (c.chip === "WC") {
      if (c.wcReason === "crisis") {
        return format(pChips.tipReasonWcCrisis, { count: c.crisisCount ?? 3 });
      }
      if (c.wcReason === "dgw_setup") {
        return format(pChips.tipReasonWcDgw, {
          dgw: c.dgwTargetGw ?? Math.min(38, (c.recommendedGw ?? gwId) + 1),
        });
      }
      if (c.recommendedGw) {
        return format(pChips.tipReasonWc, {
          gw: c.recommendedGw,
          endGw: c.horizonEndGw ?? Math.min(38, c.recommendedGw + 3),
        });
      }
    }
    return null;
  };

  const availableChips = block.chips.filter((ch) => ch.available);
  let chipBulletsAdded = 0;
  for (const c of availableChips.slice(0, 4)) {
    if (c.status === "blocked") {
      const reasonAr =
        chipReasonForLocale(c, "ar") ?? arDict().ask.cards.chipBlocked;
      const reasonEn =
        chipReasonForLocale(c, "en") ?? enDict().ask.cards.chipBlocked;
      linesAr.push(
        format(arV.chpBulletBlocked, {
          chip: chipName(c.chip, "ar"),
          reason: reasonAr,
        })
      );
      linesEn.push(
        format(enV.chpBulletBlocked, {
          chip: chipName(c.chip, "en"),
          reason: reasonEn,
        })
      );
      chipBulletsAdded++;
    } else if (c.recommendedGw) {
      const gainAr =
        c.highlightGainPts && c.highlightGainPts > 0
          ? ` (+${c.highlightGainPts.toFixed(1)} ${arDict().ask.cards.ptsUnit})`
          : "";
      const gainEn =
        c.highlightGainPts && c.highlightGainPts > 0
          ? ` (+${c.highlightGainPts.toFixed(1)} ${enDict().ask.cards.ptsUnit})`
          : "";
      const reasonAr = chipReasonForLocale(c, "ar");
      const reasonEn = chipReasonForLocale(c, "en");
      const halfNum = c.half ?? (gwId <= 19 ? 1 : 2);
      if (reasonAr && reasonEn) {
        linesAr.push(
          format(arV.chpBulletWindowDetailed, {
            chip: chipName(c.chip, "ar"),
            halfTag: format(arDict().ask.cards.chipHalfTag, { half: halfNum }),
            gw: c.recommendedGw,
            reason: reasonAr,
            gainPart: gainAr,
          })
        );
        linesEn.push(
          format(enV.chpBulletWindowDetailed, {
            chip: chipName(c.chip, "en"),
            halfTag: format(enDict().ask.cards.chipHalfTag, { half: halfNum }),
            gw: c.recommendedGw,
            reason: reasonEn,
            gainPart: gainEn,
          })
        );
      } else {
        const playerAr = c.highlightPlayerName ? ` · ${c.highlightPlayerName}` : "";
        const playerEn = c.highlightPlayerName ? ` · ${c.highlightPlayerName}` : "";
        linesAr.push(
          format(arV.chpBulletWindow, {
            chip: chipName(c.chip, "ar"),
            gw: c.recommendedGw,
            gainPart: gainAr,
            playerPart: playerAr,
          })
        );
        linesEn.push(
          format(enV.chpBulletWindow, {
            chip: chipName(c.chip, "en"),
            gw: c.recommendedGw,
            gainPart: gainEn,
            playerPart: playerEn,
          })
        );
      }
      chipBulletsAdded++;
    }
  }

  if (block.projectedAdvisories && block.projectedAdvisories.length > 0) {
    const topAdv = block.projectedAdvisories[0]!;
    const kindAr =
      topAdv.kind === "dgw"
        ? arDict().ask.cards.specialGwsKindDgw
        : topAdv.kind === "bgw"
          ? arDict().ask.cards.specialGwsKindBgw
          : arDict().ask.cards.specialGwsKindMixed;
    const kindEn =
      topAdv.kind === "dgw"
        ? enDict().ask.cards.specialGwsKindDgw
        : topAdv.kind === "bgw"
          ? enDict().ask.cards.specialGwsKindBgw
          : enDict().ask.cards.specialGwsKindMixed;
    linesAr.push(
      format(arV.chpBulletProjectedAdvisory, {
        gw: topAdv.gwId,
        kind: kindAr,
        pct: topAdv.probabilityPct,
      })
    );
    linesEn.push(
      format(enV.chpBulletProjectedAdvisory, {
        gw: topAdv.gwId,
        kind: kindEn,
        pct: topAdv.probabilityPct,
      })
    );
  }

  if (chipBulletsAdded === 0) {
    if (availableChips.length > 0) {
      linesAr.push(
        format(arV.chpBulletAvailableList, {
          chips: availableChips.map((c) => chipName(c.chip, "ar")).join("، "),
          gw: gwId,
        })
      );
      linesEn.push(
        format(enV.chpBulletAvailableList, {
          chips: availableChips.map((c) => chipName(c.chip, "en")).join(", "),
          gw: gwId,
        })
      );
    } else {
      linesAr.push(arV.chpBulletAllUsed);
      linesEn.push(enV.chpBulletAllUsed);
    }
  }

  if (!fireChip && expiring.length > 0 && gwId <= 19 && linesAr.length < 4) {
    const alreadyMentionedExpiry = linesAr[0]?.includes("19") ?? false;
    if (!alreadyMentionedExpiry) {
      linesAr.push(
        format(arV.chpBulletHalf1Remind, {
          gwsLeft,
          chips: expiring.map((c) => chipName(c, "ar")).join("، "),
        })
      );
      linesEn.push(
        format(enV.chpBulletHalf1Remind, {
          gwsLeft,
          chips: expiring.map((c) => chipName(c, "en")).join(", "),
        })
      );
    }
  }

  return {
    answerAr: joinReply(linesAr),
    answerEn: joinReply(linesEn),
    followUps: dedupeFollowUps([
      {
        questionId: "fdr_swings",
        labelAr: arG.questions.fdrSwingsLabel,
        labelEn: enG.questions.fdrSwingsLabel,
      },
      {
        questionId: "my_best_transfer",
        labelAr: format(arG.questions.myTransferLabel, { gw: gwId }),
        labelEn: format(enG.questions.myTransferLabel, { gw: gwId }),
      },
      {
        questionId: "all_time_consensus",
        labelAr: arG.questions.allTimeConsensusLabel,
        labelEn: enG.questions.allTimeConsensusLabel,
      },
    ]),
  };
}

// ── 9) Scout Recommendations Tactical Composer ──────────────────────────────

export function composeScoutReply(input: {
  gwId: number;
  linked: boolean;
  toolResult: AskToolResult;
  ctx?: AskSessionContext;
}): ComposedGuidedReply {
  const { gwId, linked, toolResult, ctx } = input;
  const arG = arDict().ask.guided;
  const enG = enDict().ask.guided;
  const arV = arG.verdicts;
  const enV = enG.verdicts;

  const block =
    toolResult.uiBlock?.kind === "scout_list"
      ? (toolResult.uiBlock as AskScoutListBlock)
      : null;
  const players = block?.players ?? [];
  const top1 = players[0];

  if (!top1) {
    return {
      answerAr: arV.sctBulletEmpty,
      answerEn: enV.sctBulletEmpty,
      followUps: dedupeFollowUps([
        {
          questionId: "scout_by_filter",
          labelAr: arV.fuScoutFilter,
          labelEn: enV.fuScoutFilter,
          pickerKind: "scout_filter",
        },
        {
          questionId: "scout_xpts",
          labelAr: arG.questions.scoutXptsLabel,
          labelEn: enG.questions.scoutXptsLabel,
        },
      ]),
    };
  }

  const isDifferential = block?.sortBy === "differential";
  const maxOwnRaw = Number(toolResult.llmData.maxOwnershipPct ?? 10);
  const maxOwn = Number.isFinite(maxOwnRaw) && maxOwnRaw > 0 ? Math.round(maxOwnRaw) : 10;

  const verdictArTpl = isDifferential
    ? linked
      ? arV.sctVerdictDiffLinked
      : arV.sctVerdictDiffGuest
    : linked
      ? arV.sctVerdictLinked
      : arV.sctVerdictGuest;
  const verdictEnTpl = isDifferential
    ? linked
      ? enV.sctVerdictDiffLinked
      : enV.sctVerdictDiffGuest
    : linked
      ? enV.sctVerdictLinked
      : enV.sctVerdictGuest;

  const ownDisplay =
    top1.ownershipPct < 10 ? top1.ownershipPct.toFixed(1) : fmtOwn(top1.ownershipPct);
  const linesAr: string[] = [
    format(verdictArTpl, {
      top1: top1.webName,
      team: top1.teamShort,
      price: fmtPrice(top1.priceTenths),
      horizonXp: top1.horizonXpts.toFixed(1),
      own: ownDisplay,
      maxOwn,
    }),
  ];
  const linesEn: string[] = [
    format(verdictEnTpl, {
      top1: top1.webName,
      team: top1.teamShort,
      price: fmtPrice(top1.priceTenths),
      horizonXp: top1.horizonXpts.toFixed(1),
      own: ownDisplay,
      maxOwn,
    }),
  ];

  if (ctx) {
    const top1Player = ctx.playerById.get(top1.playerId);
    if (top1Player) {
      const profLine = buildPlayerProfileBullet({
        player: top1Player,
        gwId,
        ctx,
        includeSteadyFallback: true,
      });
      if (profLine) {
        linesAr.push(profLine.ar);
        linesEn.push(profLine.en);
      }
      if (!profLine?.includesOpponent) {
        const oppLine = buildOpponentMatchupBullet({
          player: top1Player,
          gwId,
          ctx,
        });
        const firstFx = ctx.dataset.teamFixtures[top1Player.team.id]?.[gwId]?.[0];
        const oppHealth = firstFx
          ? ctx.dataset.clubHealthByTeamId?.[firstFx.opponentId]
          : undefined;
        const isTightOpenerOn5GwRun =
          (block?.horizonGws ?? 5) >= 4 &&
          firstFx &&
          oppHealth &&
          (top1Player.position.id >= 3 ||
            Boolean(top1Player.tacticalProfile?.isOopAttacker)) &&
          (oppHealth.defTrend === "fortress" ||
            oppHealth.defTrend === "improving" ||
            oppHealth.recent5Ga <= 4);

        if (isTightOpenerOn5GwRun && firstFx) {
          const runParts: string[] = [];
          for (let g = gwId + 1; g <= Math.min(38, gwId + 4); g++) {
            const gFx = ctx.dataset.teamFixtures[top1Player.team.id]?.[g]?.[0];
            if (gFx) {
              runParts.push(`${gFx.opponentShort} (${gFx.isHome ? "H" : "A"})`);
            }
          }
          if (runParts.length > 0) {
            const isFortress = oppHealth.defTrend === "fortress";
            const oppLabel = `${firstFx.opponentShort} (${firstFx.isHome ? "H" : "A"})`;
            linesAr.push(
              format(arV.sctBulletDiffHorizonNote, {
                gw: gwId,
                opp: oppLabel,
                tone: isFortress ? arV.sctToneTough : arV.sctToneMedium,
                run: runParts.slice(0, 3).join("، "),
              })
            );
            linesEn.push(
              format(enV.sctBulletDiffHorizonNote, {
                gw: gwId,
                opp: oppLabel,
                tone: isFortress ? enV.sctToneTough : enV.sctToneMedium,
                run: runParts.slice(0, 3).join(", "),
              })
            );
          } else if (oppLine) {
            linesAr.push(oppLine.ar);
            linesEn.push(oppLine.en);
          }
        } else if (oppLine) {
          linesAr.push(oppLine.ar);
          linesEn.push(oppLine.en);
        }
      }
    }
  }

  const runnerList = players
    .slice(1, 4)
    .map(
      (p) =>
        `**${p.webName}** (${p.teamShort} · ${fmtPrice(p.priceTenths)} · ${p.horizonXpts.toFixed(1)} xP)`
    );
  if (runnerList.length > 0) {
    linesAr.push(
      format(arV.sctBulletStandouts, { list: runnerList.join("، ") })
    );
    linesEn.push(
      format(enV.sctBulletStandouts, { list: runnerList.join(", ") })
    );
  }

  const risingWatch = (toolResult.llmData.risingTemplateWatch ?? []) as Array<{
    name: string;
    team: string;
    ownPct: number;
    horizonXpts: number;
  }>;
  if (isDifferential && risingWatch.length > 0) {
    const rwList = risingWatch.map(
      (r) =>
        `**${r.name}** (${r.team} · ${r.ownPct.toFixed(1)}% · ${r.horizonXpts.toFixed(1)} xP)`
    );
    linesAr.push(
      format(arV.sctBulletRisingTemplate, { list: rwList.join("، ") })
    );
    linesEn.push(
      format(enV.sctBulletRisingTemplate, { list: rwList.join(", ") })
    );
  }

  const excludedClub = (toolResult.llmData.excludedByClubCap ?? []) as Array<{
    name: string;
    team: string;
  }>;
  if (excludedClub.length > 0) {
    linesAr.push(
      format(arV.trBulletClubBlocked, {
        names: excludedClub.map((e) => `${e.name} (${e.team})`).join("، "),
      })
    );
    linesEn.push(
      format(enV.trBulletClubBlocked, {
        names: excludedClub.map((e) => `${e.name} (${e.team})`).join(", "),
      })
    );
  }

  const followUps: AskGuidedFollowUpAction[] = [];
  const top2 = players[1];
  if (top2) {
    followUps.push({
      questionId: "compare_two_players",
      labelAr: format(arV.fuComparePair, { a: top1.webName, b: top2.webName }),
      labelEn: format(enV.fuComparePair, { a: top1.webName, b: top2.webName }),
      params: { playerA: top1.playerId, playerB: top2.playerId },
    });
  }
  if (linked) {
    followUps.push({
      questionId: "buy_player_route",
      labelAr: format(arV.fuBuyStar, { player: top1.webName }),
      labelEn: format(enV.fuBuyStar, { player: top1.webName }),
      params: { playerId: top1.playerId },
    });
  }
  if (isDifferential && maxOwn <= 10) {
    followUps.push({
      questionId: "scout_differentials",
      labelAr: arV.fuExpandDiff15,
      labelEn: enV.fuExpandDiff15,
      params: { maxOwnershipPct: 15 },
    });
  }
  followUps.push(
    {
      questionId: "scout_by_filter",
      labelAr: arV.fuScoutFilter,
      labelEn: enV.fuScoutFilter,
      pickerKind: "scout_filter",
    },
    {
      questionId: "my_best_transfer",
      labelAr: format(arG.questions.myTransferLabel, { gw: gwId }),
      labelEn: format(enG.questions.myTransferLabel, { gw: gwId }),
    }
  );

  return {
    answerAr: joinReply(linesAr),
    answerEn: joinReply(linesEn),
    followUps: dedupeFollowUps(followUps),
  };
}

// ── 10) Single-Player Dossier Composer (Buy / Hold / Avoid Verdict) ─────────

export function composePlayerDossierReply(input: {
  gwId: number;
  linked: boolean;
  toolResult: AskToolResult;
  ctx: AskSessionContext;
}): ComposedGuidedReply {
  const { gwId, linked, toolResult, ctx } = input;
  const arG = arDict().ask.guided;
  const enG = enDict().ask.guided;
  const arV = arG.verdicts;
  const enV = enG.verdicts;

  const block =
    toolResult.uiBlock?.kind === "player_compare"
      ? (toolResult.uiBlock as AskPlayerCompareBlock)
      : null;
  const item = block?.players[0];
  if (!item) {
    return {
      answerAr: arG.answers.scoutXpts,
      answerEn: enG.answers.scoutXpts,
      followUps: [],
    };
  }

  const raw = ctx.playerById.get(item.playerId);
  const llmList = (toolResult.llmData.players ?? []) as Array<{
    name: string;
    goals?: number;
    assists?: number;
    penaltiesOrder?: number | null;
    clubCapBlocked?: boolean;
  }>;
  const meta = llmList[0];
  const owned = linked && ctx.ownedPlayerIds.has(item.playerId);
  const isOut =
    item.status === "i" ||
    item.status === "s" ||
    item.status === "u" ||
    item.chanceOfPlaying === 0;
  const isDoubt =
    !isOut &&
    (item.status === "d" ||
      (item.chanceOfPlaying !== null && item.chanceOfPlaying < 100));
  const detailAr = isOut
    ? arDict().ask.cards.transferUnavailableFlag
    : format(arDict().ask.cards.transferInjuredFlag, {
        chance: item.chanceOfPlaying ?? 75,
      });
  const detailEn = isOut
    ? enDict().ask.cards.transferUnavailableFlag
    : format(enDict().ask.cards.transferInjuredFlag, {
        chance: item.chanceOfPlaying ?? 75,
      });

  const strongHorizonThreshold = item.positionId <= 2 ? 19.5 : 22.5;
  const isStrong =
    item.horizonXpts >= strongHorizonThreshold || item.gwXpts >= 5.2;

  const linesAr: string[] = [];
  const linesEn: string[] = [];

  if (owned) {
    if (isOut || isDoubt) {
      linesAr.push(
        format(arV.dosVerdictOwnedFlagged, {
          player: item.webName,
          detail: detailAr,
        })
      );
      linesEn.push(
        format(enV.dosVerdictOwnedFlagged, {
          player: item.webName,
          detail: detailEn,
        })
      );
    } else {
      const vp = {
        player: item.webName,
        team: item.teamShort,
        price: fmtPrice(item.priceTenths),
        gw: gwId,
        gwXp: item.gwXpts.toFixed(1),
        horizonXp: item.horizonXpts.toFixed(1),
      };
      linesAr.push(
        format(isStrong ? arV.dosVerdictOwnedKeep : arV.dosVerdictOwnedWatch, vp)
      );
      linesEn.push(
        format(isStrong ? enV.dosVerdictOwnedKeep : enV.dosVerdictOwnedWatch, vp)
      );
    }
  } else if (isOut || isDoubt) {
    linesAr.push(
      format(arV.dosVerdictBuyAvoidFlag, {
        player: item.webName,
        detail: detailAr,
      })
    );
    linesEn.push(
      format(enV.dosVerdictBuyAvoidFlag, {
        player: item.webName,
        detail: detailEn,
      })
    );
  } else {
    const vp = {
      player: item.webName,
      team: item.teamShort,
      price: fmtPrice(item.priceTenths),
      gw: gwId,
      gwXp: item.gwXpts.toFixed(1),
      horizonXp: item.horizonXpts.toFixed(1),
      own: fmtOwn(item.ownershipPct),
    };
    linesAr.push(
      format(isStrong ? arV.dosVerdictBuyStrong : arV.dosVerdictBuyWatch, vp)
    );
    linesEn.push(
      format(isStrong ? enV.dosVerdictBuyStrong : enV.dosVerdictBuyWatch, vp)
    );
  }

  const penAr = meta?.penaltiesOrder === 1 ? arV.capPenTag : "";
  const penEn = meta?.penaltiesOrder === 1 ? enV.capPenTag : "";
  linesAr.push(
    format(arV.dosBulletSeason, {
      pts: item.seasonPoints,
      goals: meta?.goals ?? raw?.goalsScored ?? 0,
      assists: meta?.assists ?? raw?.assists ?? 0,
      gw: gwId,
      haul: Math.round(item.haulProb * 100),
      form: item.form.toFixed(1),
      penPart: penAr,
    })
  );
  linesEn.push(
    format(enV.dosBulletSeason, {
      pts: item.seasonPoints,
      goals: meta?.goals ?? raw?.goalsScored ?? 0,
      assists: meta?.assists ?? raw?.assists ?? 0,
      gw: gwId,
      haul: Math.round(item.haulProb * 100),
      form: item.form.toFixed(1),
      penPart: penEn,
    })
  );

  if (raw) {
    const profLine = buildPlayerProfileBullet({
      player: raw,
      gwId,
      ctx,
      includeSteadyFallback: true,
    });
    if (profLine) {
      linesAr.push(profLine.ar);
      linesEn.push(profLine.en);
    }
    if (!profLine?.includesOpponent) {
      const oppLine = buildOpponentMatchupBullet({
        player: raw,
        gwId,
        ctx,
      });
      if (oppLine) {
        linesAr.push(oppLine.ar);
        linesEn.push(oppLine.en);
      }
    }
  }

  const fxStr = item.nextFixtures
    .slice(0, 5)
    .map((f) => (f.isBlank ? "BGW" : `${f.opponentShort}(${f.isHome ? "H" : "A"})`))
    .join(" · ");
  if (fxStr) {
    linesAr.push(format(arV.dosBulletFixtures, { fixtures: fxStr }));
    linesEn.push(format(enV.dosBulletFixtures, { fixtures: fxStr }));
  }

  if (meta?.clubCapBlocked && !owned) {
    linesAr.push(
      format(arV.cmpBulletClubCap, {
        player: item.webName,
        club: item.teamShort,
      })
    );
    linesEn.push(
      format(enV.cmpBulletClubCap, {
        player: item.webName,
        club: item.teamShort,
      })
    );
  }

  const followUps: AskGuidedFollowUpAction[] = [];
  if (owned) {
    followUps.push({
      questionId: "replace_my_player",
      labelAr: format(arV.fuReplacePlayer, { player: item.webName }),
      labelEn: format(enV.fuReplacePlayer, { player: item.webName }),
      params: { playerId: item.playerId },
    });
  } else if (linked) {
    followUps.push({
      questionId: "buy_player_route",
      labelAr: format(arV.fuBuyStar, { player: item.webName }),
      labelEn: format(enV.fuBuyStar, { player: item.webName }),
      params: { playerId: item.playerId },
    });
  }
  followUps.push(
    {
      questionId: "club_dossier",
      labelAr: format(arV.fuClubDossier, { club: item.teamShort }),
      labelEn: format(enV.fuClubDossier, { club: item.teamShort }),
      params: { club: item.teamShort },
    },
    {
      questionId: "compare_two_players",
      labelAr: arG.questions.comparePlayersLabel,
      labelEn: enG.questions.comparePlayersLabel,
      pickerKind: "compare_two_players",
    }
  );

  return {
    answerAr: joinReply(linesAr),
    answerEn: joinReply(linesEn),
    followUps: dedupeFollowUps(followUps),
  };
}

// ── 11) Price Shield & Tonight Market Movers Composer ───────────────────────

export function composePriceOutlookReply(input: {
  gwId: number;
  isSquadScope: boolean;
  linked: boolean;
  toolResult: AskToolResult;
  ctx: AskSessionContext;
}): ComposedGuidedReply {
  const { gwId, isSquadScope, linked, toolResult, ctx } = input;
  const arG = arDict().ask.guided;
  const enG = enDict().ask.guided;
  const arV = arG.verdicts;
  const enV = enG.verdicts;

  const block =
    toolResult.uiBlock?.kind === "price_outlook"
      ? (toolResult.uiBlock as AskPriceOutlookBlock)
      : null;

  const squadMovers = (toolResult.llmData.squadMovers ?? []) as Array<{
    playerId?: number;
    name: string;
    team?: string;
    currentPriceTenths?: number;
    sellingPriceTenths?: number;
    shieldStatus: string;
    progressPct: number;
    tonightLikelihood: number;
    dropCushionTenths?: number;
  }>;
  const topRisers = (toolResult.llmData.topRisers ?? []) as Array<{
    name: string;
    pct: number;
  }>;
  const topFallers = (toolResult.llmData.topFallers ?? []) as Array<{
    name: string;
    pct: number;
  }>;

  const risersSummary =
    topRisers
      .slice(0, 3)
      .map((r) => `${r.name} (+${Math.round(r.pct)}%)`)
      .join("، ") || "—";
  const risersSummaryEn =
    topRisers
      .slice(0, 3)
      .map((r) => `${r.name} (+${Math.round(r.pct)}%)`)
      .join(", ") || "—";
  const fallersSummary =
    topFallers
      .slice(0, 3)
      .map((f) => `${f.name} (${Math.round(f.pct)}%)`)
      .join("، ") || "—";
  const fallersSummaryEn =
    topFallers
      .slice(0, 3)
      .map((f) => `${f.name} (${Math.round(f.pct)}%)`)
      .join(", ") || "—";

  const linesAr: string[] = [];
  const linesEn: string[] = [];
  const followUps: AskGuidedFollowUpAction[] = [];

  if (isSquadScope && linked) {
    const dangers = squadMovers.filter((m) => m.shieldStatus === "danger_drop");
    const cushions = squadMovers.filter((m) => m.shieldStatus === "cushion_safe");
    const profits = squadMovers.filter((m) => m.shieldStatus === "profit_unlock");

    if (dangers.length > 0) {
      const top = dangers[0]!;
      linesAr.push(
        format(arV.prcVerdictDanger, {
          count: dangers.length,
          playerLabel:
            dangers.length === 1 ? arV.prcPlayerSingle : arV.prcPlayerPlural,
          topName: top.name,
          sell: fmtPrice(top.sellingPriceTenths ?? top.currentPriceTenths ?? 50),
          pct: Math.round(top.progressPct),
        })
      );
      linesEn.push(
        format(enV.prcVerdictDanger, {
          count: dangers.length,
          playerLabel:
            dangers.length === 1 ? enV.prcPlayerSingle : enV.prcPlayerPlural,
          topName: top.name,
          sell: fmtPrice(top.sellingPriceTenths ?? top.currentPriceTenths ?? 50),
          pct: Math.round(top.progressPct),
        })
      );
      if (top.playerId) {
        followUps.push({
          questionId: "replace_my_player",
          labelAr: format(arV.fuReplacePlayer, { player: top.name }),
          labelEn: format(enV.fuReplacePlayer, { player: top.name }),
          params: { playerId: top.playerId },
        });
      }
    } else if (cushions.length > 0) {
      const top = cushions[0]!;
      linesAr.push(
        format(arV.prcVerdictCushion, {
          topName: top.name,
          pct: Math.round(top.progressPct),
          sell: fmtPrice(top.sellingPriceTenths ?? top.currentPriceTenths ?? 50),
        })
      );
      linesEn.push(
        format(enV.prcVerdictCushion, {
          topName: top.name,
          pct: Math.round(top.progressPct),
          sell: fmtPrice(top.sellingPriceTenths ?? top.currentPriceTenths ?? 50),
        })
      );
    } else if (profits.length > 0) {
      const top = profits[0]!;
      linesAr.push(
        format(arV.prcVerdictProfit, {
          topName: top.name,
          pct: Math.round(top.progressPct),
        })
      );
      linesEn.push(
        format(enV.prcVerdictProfit, {
          topName: top.name,
          pct: Math.round(top.progressPct),
        })
      );
    } else {
      linesAr.push(arV.prcVerdictSafe);
      linesEn.push(enV.prcVerdictSafe);
    }

    for (const d of dangers.slice(0, 2)) {
      linesAr.push(
        format(arV.prcBulletDangerItem, {
          name: d.name,
          now: fmtPrice(d.currentPriceTenths ?? 50),
          sell: fmtPrice(d.sellingPriceTenths ?? d.currentPriceTenths ?? 50),
          pct: Math.round(d.progressPct),
        })
      );
      linesEn.push(
        format(enV.prcBulletDangerItem, {
          name: d.name,
          now: fmtPrice(d.currentPriceTenths ?? 50),
          sell: fmtPrice(d.sellingPriceTenths ?? d.currentPriceTenths ?? 50),
          pct: Math.round(d.progressPct),
        })
      );
    }

    for (const c of cushions.slice(0, 2)) {
      linesAr.push(
        format(arV.prcBulletCushionItem, {
          name: c.name,
          pct: Math.round(c.progressPct),
          cushion: fmtPrice(Math.max(1, c.dropCushionTenths ?? 1)),
          sell: fmtPrice(c.sellingPriceTenths ?? c.currentPriceTenths ?? 50),
        })
      );
      linesEn.push(
        format(enV.prcBulletCushionItem, {
          name: c.name,
          pct: Math.round(c.progressPct),
          cushion: fmtPrice(Math.max(1, c.dropCushionTenths ?? 1)),
          sell: fmtPrice(c.sellingPriceTenths ?? c.currentPriceTenths ?? 50),
        })
      );
    }

    for (const pr of profits.slice(0, 1)) {
      linesAr.push(
        format(arV.prcBulletProfitItem, {
          name: pr.name,
          pct: Math.round(pr.progressPct),
          sell: fmtPrice(pr.sellingPriceTenths ?? pr.currentPriceTenths ?? 50),
        })
      );
      linesEn.push(
        format(enV.prcBulletProfitItem, {
          name: pr.name,
          pct: Math.round(pr.progressPct),
          sell: fmtPrice(pr.sellingPriceTenths ?? pr.currentPriceTenths ?? 50),
        })
      );
    }

    if (linesAr.length < 4 && (topRisers.length > 0 || topFallers.length > 0)) {
      linesAr.push(
        format(arV.prcBulletMarketMovers, {
          risers: risersSummary,
          fallers: fallersSummary,
        })
      );
      linesEn.push(
        format(enV.prcBulletMarketMovers, {
          risers: risersSummaryEn,
          fallers: fallersSummaryEn,
        })
      );
    }
  } else {
    linesAr.push(
      format(arV.prcVerdictMarket, {
        risers: risersSummary,
        fallers: fallersSummary,
      })
    );
    linesEn.push(
      format(enV.prcVerdictMarket, {
        risers: risersSummaryEn,
        fallers: fallersSummaryEn,
      })
    );

    if (linked && block) {
      const ownedNames = [...block.risers, ...block.fallers]
        .filter((m) => ctx.ownedPlayerIds.has(m.playerId))
        .map((m) => m.webName);
      if (ownedNames.length > 0) {
        const uniq = Array.from(new Set(ownedNames));
        linesAr.push(
          format(arV.prcBulletOwnedOnMarket, { names: uniq.join("، ") })
        );
        linesEn.push(
          format(enV.prcBulletOwnedOnMarket, { names: uniq.join(", ") })
        );
        followUps.push({
          questionId: "my_price_shield",
          labelAr: arV.fuPriceShield,
          labelEn: enV.fuPriceShield,
        });
      }
    }
  }

  followUps.push(
    {
      questionId: "my_best_transfer",
      labelAr: format(arG.questions.myTransferLabel, { gw: gwId }),
      labelEn: format(enG.questions.myTransferLabel, { gw: gwId }),
    },
    {
      questionId: "scout_differentials",
      labelAr: arG.questions.scoutDiffsLabel,
      labelEn: enG.questions.scoutDiffsLabel,
    }
  );

  return {
    answerAr: joinReply(linesAr),
    answerEn: joinReply(linesEn),
    followUps: dedupeFollowUps(followUps),
  };
}

// ── 12) Live Rank & Threats Tactical Composer ───────────────────────────────

export function composeLiveRankReply(input: {
  block: AskLiveImpactBlock;
}): ComposedGuidedReply {
  const { block } = input;
  const arG = arDict().ask.guided;
  const enG = enDict().ask.guided;
  const arV = arG.verdicts;
  const enV = enG.verdicts;

  const numFmt = new Intl.NumberFormat("en-US");
  const pts = block.livePoints ?? 0;
  const safety = block.safetyScore ?? 0;
  const rankStr = block.liveRank ? `#${numFmt.format(block.liveRank)}` : "—";
  const diff = Math.round(pts - safety);

  const linesAr: string[] = [];
  const linesEn: string[] = [];

  if (diff > 0 || (diff === 0 && block.arrow === "green")) {
    linesAr.push(
      format(arV.liveVerdictGreen, {
        gw: block.gwId,
        pts,
        diff: Math.max(0, diff),
        safety,
        rank: rankStr,
      })
    );
    linesEn.push(
      format(enV.liveVerdictGreen, {
        gw: block.gwId,
        pts,
        diff: Math.max(0, diff),
        safety,
        rank: rankStr,
      })
    );
  } else if (diff < 0 || block.arrow === "red") {
    linesAr.push(
      format(arV.liveVerdictRed, {
        gw: block.gwId,
        pts,
        need: Math.max(1, Math.abs(diff)),
        safety,
        rank: rankStr,
      })
    );
    linesEn.push(
      format(enV.liveVerdictRed, {
        gw: block.gwId,
        pts,
        need: Math.max(1, Math.abs(diff)),
        safety,
        rank: rankStr,
      })
    );
  } else {
    linesAr.push(
      format(arV.liveVerdictFlat, {
        gw: block.gwId,
        pts,
        safety,
        rank: rankStr,
      })
    );
    linesEn.push(
      format(enV.liveVerdictFlat, {
        gw: block.gwId,
        pts,
        safety,
        rank: rankStr,
      })
    );
  }

  const topThreat = block.threats[0];
  if (topThreat) {
    const swingAbs = Math.abs(Math.round(topThreat.rankSwing));
    const swingStr =
      swingAbs >= 1000
        ? `${(swingAbs / 1000).toFixed(swingAbs >= 100_000 ? 0 : 1)}K`
        : String(swingAbs);
    linesAr.push(
      format(arV.liveBulletTopThreat, {
        player: topThreat.webName,
        pts: topThreat.livePoints,
        eo: Math.round(topThreat.eoPct),
        swing: swingStr,
      })
    );
    linesEn.push(
      format(enV.liveBulletTopThreat, {
        player: topThreat.webName,
        pts: topThreat.livePoints,
        eo: Math.round(topThreat.eoPct),
        swing: swingStr,
      })
    );
  } else {
    linesAr.push(arV.liveBulletNoThreats);
    linesEn.push(enV.liveBulletNoThreats);
  }

  const topAtCap = block.allTimeTopCaptains[0];
  if (topAtCap) {
    linesAr.push(
      format(arV.liveBulletAllTimeCap, {
        player: topAtCap.webName,
        pct: Math.round(topAtCap.pct),
      })
    );
    linesEn.push(
      format(enV.liveBulletAllTimeCap, {
        player: topAtCap.webName,
        pct: Math.round(topAtCap.pct),
      })
    );
  }

  return {
    answerAr: joinReply(linesAr),
    answerEn: joinReply(linesEn),
    followUps: dedupeFollowUps([
      {
        questionId: "live_what_if",
        labelAr: arV.fuLiveWhatIfCustom,
        labelEn: enV.fuLiveWhatIfCustom,
        pickerKind: "live_what_if_player",
      },
      {
        questionId: "squad_vs_all_time",
        labelAr: arV.fuSquadVsAllTime,
        labelEn: enV.fuSquadVsAllTime,
      },
      {
        questionId: "gw_fixtures_deadline",
        labelAr: format(arG.questions.gwFixturesLabel, { gw: block.gwId }),
        labelEn: format(enG.questions.gwFixturesLabel, { gw: block.gwId }),
      },
    ]),
  };
}

// ── 13) Doctor Intel Squad-First Composer (Injuries / Press / Lineups / News)

export function composeDoctorIntelReply(input: {
  topic: "injuries" | "press" | "lineups" | "editorial";
  gwId: number;
  linked: boolean;
  block: AskDoctorIntelBlock;
  ctx: AskSessionContext;
}): ComposedGuidedReply {
  const { topic, gwId, linked, block, ctx } = input;
  const arG = arDict().ask.guided;
  const enG = enDict().ask.guided;
  const arV = arG.verdicts;
  const enV = enG.verdicts;

  const linesAr: string[] = [];
  const linesEn: string[] = [];

  const ownedClubs = new Set<string>();
  const ownedNames = new Map<string, string>();
  if (linked && ctx.openGwState) {
    for (const node of ctx.openGwState.squad) {
      ownedClubs.add(node.player.team.shortName.toUpperCase());
      ownedNames.set(node.player.webName.toLowerCase(), node.player.webName);
    }
  }

  const matchedLabels: string[] = [];
  let squadHits = 0;
  if (linked && ownedClubs.size > 0) {
    for (const item of block.items) {
      const titleLower = item.title.toLowerCase();
      let matched = false;
      for (const [lower, rawName] of ownedNames.entries()) {
        if (lower.length >= 3 && titleLower.includes(lower)) {
          matchedLabels.push(rawName);
          matched = true;
          break;
        }
      }
      if (!matched && item.clubShort && ownedClubs.has(item.clubShort.toUpperCase())) {
        matchedLabels.push(item.clubShort.toUpperCase());
        matched = true;
      }
      if (matched) squadHits++;
    }
  }

  if (linked && squadHits > 0) {
    const uniq = Array.from(new Set(matchedLabels)).slice(0, 4);
    linesAr.push(
      format(arV.intSquadHits, {
        count: squadHits,
        names: uniq.join("، "),
      })
    );
    linesEn.push(
      format(enV.intSquadHits, {
        count: squadHits,
        names: uniq.join(", "),
      })
    );
  } else if (linked) {
    if (topic === "injuries") {
      linesAr.push(arV.intSquadClearInjuries);
      linesEn.push(enV.intSquadClearInjuries);
    } else {
      linesAr.push(format(arV.intSquadClearGeneric, { gw: gwId }));
      linesEn.push(format(enV.intSquadClearGeneric, { gw: gwId }));
    }
  } else {
    const baseAr =
      topic === "injuries"
        ? arG.answers.injuriesAnswer
        : topic === "press"
          ? format(arG.answers.pressConfsAnswer, { gw: gwId })
          : topic === "lineups"
            ? format(arG.answers.lineupsAnswer, { gw: gwId })
            : arG.answers.articlesAnswer;
    const baseEn =
      topic === "injuries"
        ? enG.answers.injuriesAnswer
        : topic === "press"
          ? format(enG.answers.pressConfsAnswer, { gw: gwId })
          : topic === "lineups"
            ? format(enG.answers.lineupsAnswer, { gw: gwId })
            : enG.answers.articlesAnswer;
    linesAr.push(baseAr);
    linesEn.push(baseEn);
  }

  const firstItem = block.items[0];
  if (firstItem) {
    linesAr.push(format(arV.intBulletTopItem, { title: firstItem.title }));
    linesEn.push(format(enV.intBulletTopItem, { title: firstItem.title }));
  }

  return {
    answerAr: joinReply(linesAr),
    answerEn: joinReply(linesEn),
    followUps: dedupeFollowUps([
      {
        questionId:
          topic === "injuries" ? "press_conferences" : "injuries_cards",
        labelAr:
          topic === "injuries"
            ? arG.questions.pressConfsLabel
            : arG.questions.injuriesCardsLabel,
        labelEn:
          topic === "injuries"
            ? enG.questions.pressConfsLabel
            : enG.questions.injuriesCardsLabel,
      },
      {
        questionId:
          topic === "lineups" ? "doctor_articles" : "predicted_lineups",
        labelAr:
          topic === "lineups"
            ? arG.questions.doctorArticlesLabel
            : format(arG.questions.predictedLineupsLabel, { gw: gwId }),
        labelEn:
          topic === "lineups"
            ? enG.questions.doctorArticlesLabel
            : format(enG.questions.predictedLineupsLabel, { gw: gwId }),
      },
      ...(linked
        ? [
            {
              questionId: "my_lineup_audit",
              labelAr: format(arG.questions.myLineupLabel, { gw: gwId }),
              labelEn: format(enG.questions.myLineupLabel, { gw: gwId }),
            },
          ]
        : []),
    ]),
  };
}

// ── 14) All-Time Consensus & Squad-vs-All-Time Comparison Composer ──────────

export function composeAllTimeConsensusOrCompareReply(input: {
  mode: "consensus" | "squad_vs_all_time";
  gwId: number;
  linked: boolean;
  stats: ExclusiveAllTimeStatsSnapshot;
  ctx: AskSessionContext;
}): ComposedGuidedReply {
  const { mode, gwId, linked, stats, ctx } = input;
  const arG = arDict().ask.guided;
  const enG = enDict().ask.guided;
  const arV = arG.verdicts;
  const enV = enG.verdicts;

  const topCap = stats.mostCaptained[0] ?? null;
  const topSel = stats.mostSelected[0] ?? null;
  const corePool = stats.mostSelected.slice(0, 6);

  const linesAr: string[] = [];
  const linesEn: string[] = [];
  const followUps: AskGuidedFollowUpAction[] = [];

  if (linked && ctx.openGwState) {
    const ownedCore = corePool.filter((p) => ctx.ownedPlayerIds.has(p.id));
    const missingCore = corePool.filter((p) => !ctx.ownedPlayerIds.has(p.id));

    if (mode === "squad_vs_all_time") {
      linesAr.push(
        format(arV.atVerdictMatch, {
          gw: gwId,
          overlap: ownedCore.length,
          total: corePool.length,
          count: stats.managersCount,
        })
      );
      linesEn.push(
        format(enV.atVerdictMatch, {
          gw: gwId,
          overlap: ownedCore.length,
          total: corePool.length,
          count: stats.managersCount,
        })
      );
    } else if (topCap && topSel) {
      linesAr.push(
        format(arG.answers.allTimeConsensusAnswer, {
          count: stats.managersCount,
          gw: gwId,
          topCap: topCap.webName,
          capPct: topCap.percent,
          topSel: topSel.webName,
          selPct: topSel.percent,
        })
      );
      linesEn.push(
        format(enG.answers.allTimeConsensusAnswer, {
          count: stats.managersCount,
          gw: gwId,
          topCap: topCap.webName,
          capPct: topCap.percent,
          topSel: topSel.webName,
          selPct: topSel.percent,
        })
      );
    }

    if (topCap) {
      const capOwned = ctx.ownedPlayerIds.has(topCap.id);
      linesAr.push(
        format(capOwned ? arV.atBulletCapOwned : arV.atBulletCapMissing, {
          cap: topCap.webName,
          pct: topCap.percent,
          gw: gwId,
        })
      );
      linesEn.push(
        format(capOwned ? enV.atBulletCapOwned : enV.atBulletCapMissing, {
          cap: topCap.webName,
          pct: topCap.percent,
          gw: gwId,
        })
      );
    }

    if (missingCore.length > 0) {
      const missingAr = missingCore
        .slice(0, 3)
        .map((m) => `**${m.webName}** (${m.percent}%)`)
        .join("، ");
      const missingEn = missingCore
        .slice(0, 3)
        .map((m) => `**${m.webName}** (${m.percent}%)`)
        .join(", ");
      linesAr.push(format(arV.atBulletMissingCore, { names: missingAr }));
      linesEn.push(format(enV.atBulletMissingCore, { names: missingEn }));
      const topMissing = missingCore[0]!;
      followUps.push({
        questionId: "buy_player_route",
        labelAr: format(arV.fuBuyStar, { player: topMissing.webName }),
        labelEn: format(enV.fuBuyStar, { player: topMissing.webName }),
        params: { playerId: topMissing.id },
      });
    }

    // Surface manager's strongest squad differentials outside the All-Time core
    const coreIdSet = new Set(stats.mostSelected.map((p) => p.id));
    const userDiffs = [...ctx.openGwState.starters]
      .filter((s) => s.player.position.id !== 1 && !coreIdSet.has(s.player.id))
      .sort((a, b) => b.gwXpts - a.gwXpts)
      .slice(0, 3);
    if (userDiffs.length > 0) {
      linesAr.push(
        format(arV.atBulletYourDiffs, {
          names: userDiffs.map((d) => `**${d.player.webName}**`).join("، "),
        })
      );
      linesEn.push(
        format(enV.atBulletYourDiffs, {
          names: userDiffs.map((d) => `**${d.player.webName}**`).join(", "),
        })
      );
    }
  } else if (topCap && topSel) {
    linesAr.push(
      format(arG.answers.allTimeConsensusAnswer, {
        count: stats.managersCount,
        gw: gwId,
        topCap: topCap.webName,
        capPct: topCap.percent,
        topSel: topSel.webName,
        selPct: topSel.percent,
      })
    );
    linesEn.push(
      format(enG.answers.allTimeConsensusAnswer, {
        count: stats.managersCount,
        gw: gwId,
        topCap: topCap.webName,
        capPct: topCap.percent,
        topSel: topSel.webName,
        selPct: topSel.percent,
      })
    );
  }

  if (stats.mostTransferredIn.length > 0 && linesAr.length < 4) {
    const inAr = stats.mostTransferredIn
      .slice(0, 3)
      .map((p) => `**${p.webName}** (${p.percent}%)`)
      .join("، ");
    const inEn = stats.mostTransferredIn
      .slice(0, 3)
      .map((p) => `**${p.webName}** (${p.percent}%)`)
      .join(", ");
    linesAr.push(format(arV.atBulletMostIn, { names: inAr }));
    linesEn.push(format(enV.atBulletMostIn, { names: inEn }));
  }

  followUps.push(
    {
      questionId: "all_time_number_one",
      labelAr: arG.questions.allTimeOneLabel,
      labelEn: enG.questions.allTimeOneLabel,
    },
    {
      questionId: "my_captain",
      labelAr: format(arG.questions.myCaptainLabel, { gw: ctx.openGwId }),
      labelEn: format(enG.questions.myCaptainLabel, { gw: ctx.openGwId }),
    }
  );
  if (mode === "consensus" && linked) {
    followUps.unshift({
      questionId: "squad_vs_all_time",
      labelAr: arV.fuSquadVsAllTime,
      labelEn: enV.fuSquadVsAllTime,
    });
  }

  return {
    answerAr: joinReply(linesAr),
    answerEn: joinReply(linesEn),
    followUps: dedupeFollowUps(followUps),
  };
}
