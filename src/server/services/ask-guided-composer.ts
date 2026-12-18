import { format, getDictionary } from "@/i18n/dictionaries";
import type {
  AskCaptaincyCandidate,
  AskCaptaincyGridBlock,
  AskChipCode,
  AskChipStrategyBlock,
  AskComparePlayerItem,
  AskGuidedFollowUpAction,
  AskIllegalMoveReason,
  AskLineupAuditBlock,
  AskManagerStyle,
  AskPlayerCompareBlock,
  AskScoutListBlock,
  AskTransferPlanBlock,
} from "@/lib/ask-types";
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
  return `£${(tenths / 10).toFixed(1)}m`;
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
  urgency: "buy_tonight" | "sell_tonight" | "safe_to_wait" | null | undefined
): { ar: string; en: string } | null {
  const arV = arDict().ask.guided.verdicts;
  const enV = enDict().ask.guided.verdicts;
  if (urgency === "buy_tonight") {
    return { ar: arV.trBulletPriceBuy, en: enV.trBulletPriceBuy };
  }
  if (urgency === "sell_tonight") {
    return { ar: arV.trBulletPriceSell, en: enV.trBulletPriceSell };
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
  style?: AskManagerStyle;
  toolResult: AskToolResult;
  ctx: AskSessionContext;
}): ComposedGuidedReply {
  const {
    gwId,
    linked,
    includeGeneral,
    style = "balanced",
    toolResult,
    ctx,
  } = input;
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
  const rawDiff = trueDiff ? ctx.playerById.get(trueDiff.playerId) : undefined;
  const rawSecondary = secondary
    ? ctx.playerById.get(secondary.playerId)
    : undefined;
  const safeOpp = fmtOpp(safe);
  const safeHaul = Math.round(safe.haulProb * 100);
  const safeOwn = fmtOwn(safe.ownershipPct);
  const isSquadScoped = Boolean(block?.scopedToSquad);

  let verdictAr: string;
  let verdictEn: string;
  const diffGap = trueDiff ? safe.gwXpts - trueDiff.gwXpts : 99;
  const aggressiveDiffViable = Boolean(
    trueDiff && (diffGap <= 1.6 || trueDiff.haulProb >= 0.24)
  );

  if (style === "safe") {
    verdictAr = format(arV.capVerdictSafe, {
      gw: gwId,
      safe: safe.webName,
      safeXp: safe.gwXpts.toFixed(1),
      opp: safeOpp,
      own: safeOwn,
    });
    verdictEn = format(enV.capVerdictSafe, {
      gw: gwId,
      safe: safe.webName,
      safeXp: safe.gwXpts.toFixed(1),
      opp: safeOpp,
      own: safeOwn,
    });
  } else if (style === "aggressive") {
    if (trueDiff && aggressiveDiffViable) {
      verdictAr = format(arV.capVerdictAggressiveDiff, {
        gw: gwId,
        diff: trueDiff.webName,
        diffXp: trueDiff.gwXpts.toFixed(1),
        opp: fmtOpp(trueDiff),
        haul: Math.round(trueDiff.haulProb * 100),
        own: fmtOwn(trueDiff.ownershipPct),
        safe: safe.webName,
        safeXp: safe.gwXpts.toFixed(1),
      });
      verdictEn = format(enV.capVerdictAggressiveDiff, {
        gw: gwId,
        diff: trueDiff.webName,
        diffXp: trueDiff.gwXpts.toFixed(1),
        opp: fmtOpp(trueDiff),
        haul: Math.round(trueDiff.haulProb * 100),
        own: fmtOwn(trueDiff.ownershipPct),
        safe: safe.webName,
        safeXp: safe.gwXpts.toFixed(1),
      });
    } else if (trueDiff) {
      verdictAr = format(arV.capVerdictAggressiveGuard, {
        safe: safe.webName,
        safeXp: safe.gwXpts.toFixed(1),
        diffXp: trueDiff.gwXpts.toFixed(1),
        opp: safeOpp,
      });
      verdictEn = format(enV.capVerdictAggressiveGuard, {
        safe: safe.webName,
        safeXp: safe.gwXpts.toFixed(1),
        diffXp: trueDiff.gwXpts.toFixed(1),
        opp: safeOpp,
      });
    } else {
      verdictAr = format(arV.capVerdictAggressiveSafeLead, {
        gw: gwId,
        safe: safe.webName,
        safeXp: safe.gwXpts.toFixed(1),
        opp: safeOpp,
        own: safeOwn,
      });
      verdictEn = format(enV.capVerdictAggressiveSafeLead, {
        gw: gwId,
        safe: safe.webName,
        safeXp: safe.gwXpts.toFixed(1),
        opp: safeOpp,
        own: safeOwn,
      });
    }
  } else {
    verdictAr = isSquadScoped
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

    verdictEn = isSquadScoped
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
  }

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
  const pickedAggDiff = Boolean(style === "aggressive" && trueDiff && aggressiveDiffViable);
  const contrastLine =
    rawSafe && rawSecondary && !pickedAggDiff
      ? buildCaptaincyOpponentContrastBullet({
          safePlayer: rawSafe,
          altPlayer: rawSecondary,
          gwId,
          ctx,
        })
      : null;

  const focusPlayer = pickedAggDiff && rawDiff ? rawDiff : rawSafe;
  if (focusPlayer) {
    const profileLine = buildPlayerProfileBullet({
      player: focusPlayer,
      gwId,
      ctx,
    });
    if (!profileLine?.includesOpponent && !contrastLine?.includesOpponent) {
      const oppLine = buildOpponentMatchupBullet({
        player: focusPlayer,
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

  if (!pickedAggDiff) {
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
  style?: AskManagerStyle;
  toolResult: AskToolResult;
  ctx: AskSessionContext;
}): ComposedGuidedReply {
  const { gwId, style = "balanced", toolResult, ctx } = input;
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
  const isRoll = !topPlan || block?.verdict === "roll";
  const movesText = topPlan
    ? topPlan.moves.map((m) => `${m.out.webName} → ${m.in.webName}`).join(" + ")
    : "";

  const linesAr: string[] = [];
  const linesEn: string[] = [];

  if (isRoll) {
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

    const priceB = priceUrgencyBullets(topPlan.priceUrgency);
    if (priceB) {
      linesAr.push(priceB.ar);
      linesEn.push(priceB.en);
    }

    const firstLeg = topPlan.moves[0];
    if (firstLeg && !isRoll) {
      const inPlayer = ctx.playerById.get(firstLeg.in.playerId);
      if (inPlayer) {
        const inProfileLine = buildPlayerProfileBullet({
          player: inPlayer,
          gwId,
          ctx,
          includeSteadyFallback: true,
        });
        if (inProfileLine) {
          linesAr.push(inProfileLine.ar);
          linesEn.push(inProfileLine.en);
        }
        if (!inProfileLine?.includesOpponent && linesAr.length < 5) {
          const inOppLine = buildOpponentMatchupBullet({
            player: inPlayer,
            gwId,
            ctx,
          });
          if (inOppLine) {
            linesAr.push(inOppLine.ar);
            linesEn.push(inOppLine.en);
          }
        }
      }
    }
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

  const crisisCount = Number(toolResult.llmData.crisisCount ?? 0);
  if (style === "safe" && !isRoll && ft < 5 && crisisCount === 0) {
    linesAr.push(arV.trBulletStyleSafeRoll);
    linesEn.push(enV.trBulletStyleSafeRoll);
  } else if (
    style === "aggressive" &&
    isRoll &&
    topPlan &&
    topPlan.netGain >= 1.2 &&
    movesText
  ) {
    linesAr.push(
      format(arV.trBulletStyleAggUpside, {
        moves: movesText,
        net: fmtSigned(topPlan.netGain),
      })
    );
    linesEn.push(
      format(enV.trBulletStyleAggUpside, {
        moves: movesText,
        net: fmtSigned(topPlan.netGain),
      })
    );
  }

  const followUps: AskGuidedFollowUpAction[] = [];
  const firstMove = topPlan?.moves[0];
  if (firstMove) {
    followUps.push({
      questionId: "compare_two_players",
      labelAr: format(arV.fuComparePair, {
        a: firstMove.out.webName,
        b: firstMove.in.webName,
      }),
      labelEn: format(enV.fuComparePair, {
        a: firstMove.out.webName,
        b: firstMove.in.webName,
      }),
      params: { playerA: firstMove.out.playerId, playerB: firstMove.in.playerId },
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

  const priceB = priceUrgencyBullets(topPlan.priceUrgency);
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

  const followUps: AskGuidedFollowUpAction[] = [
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
    },
  ];

  return {
    answerAr: joinReply(linesAr),
    answerEn: joinReply(linesEn),
    followUps: dedupeFollowUps(followUps),
  };
}

// ── 4) Evaluate User-Proposed Transfer Composer ─────────────────────────────

export function composeEvaluateTransferReply(input: {
  gwId: number;
  style?: AskManagerStyle;
  outId: number;
  outName: string;
  inId: number;
  inName: string;
  toolResult: AskToolResult;
  ctx?: AskSessionContext;
}): ComposedGuidedReply {
  const {
    gwId,
    style = "balanced",
    outId,
    outName,
    inId,
    inName,
    toolResult,
    ctx,
  } = input;
  const arV = arDict().ask.guided.verdicts;
  const enV = enDict().ask.guided.verdicts;

  const block =
    toolResult.uiBlock?.kind === "transfer_plan"
      ? (toolResult.uiBlock as AskTransferPlanBlock)
      : null;
  const plan = block?.plans[0] ?? null;
  const illegalReasons = (block?.illegalReasons ?? []) as AskIllegalMoveReason[];

  const linesAr: string[] = [];
  const linesEn: string[] = [];

  if (illegalReasons.length > 0) {
    const reasonsAr = illegalReasons
      .map((r) => illegalReasonLabel(r, "ar"))
      .join(" · ");
    const reasonsEn = illegalReasons
      .map((r) => illegalReasonLabel(r, "en"))
      .join(" · ");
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
  } else if (plan && block?.verdict === "hit_worth_it") {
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
  } else if (plan && block?.verdict === "make_move") {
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
  } else if (plan) {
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
    const chance = toolResult.llmData.inPlayerChance as number | null | undefined;
    const detailAr =
      chance !== null && chance !== undefined
        ? format(arDict().ask.cards.transferInjuredFlag, { chance })
        : arDict().ask.cards.transferUnavailableFlag;
    const detailEn =
      chance !== null && chance !== undefined
        ? format(enDict().ask.cards.transferInjuredFlag, { chance })
        : enDict().ask.cards.transferUnavailableFlag;
    linesAr.push(
      format(arV.evalBulletFlaggedIn, { inPlayer: inName, detail: detailAr })
    );
    linesEn.push(
      format(enV.evalBulletFlaggedIn, { inPlayer: inName, detail: detailEn })
    );
  }

  if (plan) {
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
      if (style === "safe" && illegalReasons.length === 0) {
        linesAr.push(
          format(arV.evalBulletStyleSafeNoHit, { hit: plan.hitCost })
        );
        linesEn.push(
          format(enV.evalBulletStyleSafeNoHit, { hit: plan.hitCost })
        );
      }
    }

    const priceB = priceUrgencyBullets(plan.priceUrgency);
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

    if (ctx && illegalReasons.length === 0) {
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

  const followUps: AskGuidedFollowUpAction[] = [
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
    },
    {
      questionId: "evaluate_my_transfer",
      labelAr: arV.fuEvalAnother,
      labelEn: enV.fuEvalAnother,
      pickerKind: "evaluate_transfer",
    },
  ];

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
    format(arV.buyVerdictFound, {
      player: targetName,
      price: fmtPrice(targetPriceTenths),
      gw: gwId,
      moves: movesText,
      net: fmtSigned(topPlan.netGain),
      hitLabel: hitAr,
    }),
  ];
  const linesEn: string[] = [
    format(enV.buyVerdictFound, {
      player: targetName,
      price: fmtPrice(targetPriceTenths),
      gw: gwId,
      moves: movesText,
      net: fmtSigned(topPlan.netGain),
      hitLabel: hitEn,
    }),
  ];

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

  const priceB = priceUrgencyBullets(topPlan.priceUrgency);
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
  style?: AskManagerStyle;
  linked: boolean;
  toolResult: AskToolResult;
  ctx: AskSessionContext;
}): ComposedGuidedReply {
  const {
    gwId,
    mode,
    style = "balanced",
    linked,
    toolResult,
    ctx,
  } = input;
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
    // 1-GW starting decision tailored to manager style:
    // - safe: emphasizes floor, nailed minutes & low rotation risk
    // - balanced: balanced GW xP + haul ceiling - rotation penalty
    // - aggressive: emphasizes +10 haul upside & ceiling on tight calls
    const scoreStart = (p: AskComparePlayerItem) => {
      const rotPen =
        p.rotationRisk === "high"
          ? 0.5
          : p.rotationRisk === "medium"
            ? 0.25
            : 0;
      if (style === "safe") {
        return (
          p.gwXpts -
          rotPen * 1.6 +
          (p.rotationRisk === "nailed" ? 0.22 : 0) +
          Math.min(0.25, p.ownershipPct / 200)
        );
      }
      if (style === "aggressive") {
        return p.gwXpts + p.haulProb * 1.9 - rotPen * 0.6;
      }
      return p.gwXpts + p.haulProb * 0.6 - rotPen;
    };
    const [winner, loser] =
      scoreStart(pA) >= scoreStart(pB) ? [pA, pB] : [pB, pA];
    const isTight = Math.abs(winner.gwXpts - loser.gwXpts) <= 0.45;

    if (style === "safe" && isTight) {
      linesAr.push(
        format(arV.sbVerdictSafe, {
          gw: gwId,
          winner: winner.webName,
          loser: loser.webName,
          winXp: winner.gwXpts.toFixed(1),
          loseXp: loser.gwXpts.toFixed(1),
        })
      );
      linesEn.push(
        format(enV.sbVerdictSafe, {
          gw: gwId,
          winner: winner.webName,
          loser: loser.webName,
          winXp: winner.gwXpts.toFixed(1),
          loseXp: loser.gwXpts.toFixed(1),
        })
      );
    } else if (style === "aggressive" && isTight) {
      linesAr.push(
        format(arV.sbVerdictAggressive, {
          gw: gwId,
          winner: winner.webName,
          loser: loser.webName,
          winXp: winner.gwXpts.toFixed(1),
          loseXp: loser.gwXpts.toFixed(1),
          haulWin: Math.round(winner.haulProb * 100),
          haulLose: Math.round(loser.haulProb * 100),
        })
      );
      linesEn.push(
        format(enV.sbVerdictAggressive, {
          gw: gwId,
          winner: winner.webName,
          loser: loser.webName,
          winXp: winner.gwXpts.toFixed(1),
          loseXp: loser.gwXpts.toFixed(1),
          haulWin: Math.round(winner.haulProb * 100),
          haulLose: Math.round(loser.haulProb * 100),
        })
      );
    } else {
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
    }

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

  // Standard 5-GW head-to-head comparison
  const gws = block?.horizonGws ?? 5;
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

  for (const c of block.chips.filter((ch) => ch.available).slice(0, 3)) {
    if (c.status === "blocked") {
      linesAr.push(
        format(arV.chpBulletBlocked, {
          chip: chipName(c.chip, "ar"),
          reason: arDict().ask.cards.chipBlocked,
        })
      );
      linesEn.push(
        format(enV.chpBulletBlocked, {
          chip: chipName(c.chip, "en"),
          reason: enDict().ask.cards.chipBlocked,
        })
      );
    } else if (c.recommendedGw) {
      const gainAr =
        c.highlightGainPts && c.highlightGainPts > 0
          ? ` (+${c.highlightGainPts.toFixed(1)} ${arDict().ask.cards.ptsUnit})`
          : "";
      const gainEn =
        c.highlightGainPts && c.highlightGainPts > 0
          ? ` (+${c.highlightGainPts.toFixed(1)} ${enDict().ask.cards.ptsUnit})`
          : "";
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
  style?: AskManagerStyle;
  linked: boolean;
  toolResult: AskToolResult;
  ctx?: AskSessionContext;
}): ComposedGuidedReply {
  const { gwId, style = "balanced", linked, toolResult, ctx } = input;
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

  const linesAr: string[] = [
    format(linked ? arV.sctVerdictLinked : arV.sctVerdictGuest, {
      top1: top1.webName,
      team: top1.teamShort,
      price: fmtPrice(top1.priceTenths),
      horizonXp: top1.horizonXpts.toFixed(1),
      own: fmtOwn(top1.ownershipPct),
    }),
  ];
  const linesEn: string[] = [
    format(linked ? enV.sctVerdictLinked : enV.sctVerdictGuest, {
      top1: top1.webName,
      team: top1.teamShort,
      price: fmtPrice(top1.priceTenths),
      horizonXp: top1.horizonXpts.toFixed(1),
      own: fmtOwn(top1.ownershipPct),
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
        if (oppLine) {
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

  if (style === "aggressive") {
    linesAr.push(arV.sctStyleAggNote);
    linesEn.push(enV.sctStyleAggNote);
  } else if (style === "safe") {
    linesAr.push(arV.sctStyleSafeNote);
    linesEn.push(enV.sctStyleSafeNote);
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
