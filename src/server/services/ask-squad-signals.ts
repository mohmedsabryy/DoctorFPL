import { format, getDictionary } from "@/i18n/dictionaries";
import type {
  AskGuidedQuestionItem,
  AskLiveFixtureStatus,
} from "@/lib/ask-types";
import {
  computeCaptaincyAdvice,
  computeChipWindowRadar,
  computeLeagueCaptaincyBoard,
  FPL_FINAL_GW,
  getPlayerGwXpts,
  getPlayerHorizonXpts,
  getRemainingFreeTransfers,
  optimizeLineupForSquad,
} from "@/lib/planner-engine";
import type { PlannerPlayer } from "@/lib/planner-types";
import type { FplChipCode } from "@/lib/profile";
import {
  buildLiveFixtureStatusByTeamId,
  type AskSessionContext,
} from "@/server/services/ask-tools";

export type SquadSignalPriceEntry = {
  id: number;
  webName: string;
  tonightLikelihood: number;
  priceChangePercent: number;
};

export type SquadSignalInjuryEntry = {
  id: number;
  webName: string;
  yellowCards: number;
  activeThreshold: number;
  riskTier: string;
};

export type SquadSignalBucket =
  | "injury"
  | "special_gw"
  | "price"
  | "captain"
  | "transfer"
  | "lineup"
  | "target"
  | "club"
  | "chips"
  | "live_rank"
  | "live_whatif"
  | "live_threats";

export type DiagnosedSquadSignal = {
  signalKey: string;
  bucket: SquadSignalBucket;
  priority: number;
  item: AskGuidedQuestionItem;
};

function formatBank(tenths: number): string {
  return `£${(tenths / 10).toFixed(1)}m`;
}

function chipLabelPair(code: FplChipCode): { ar: string; en: string } {
  const arQ = getDictionary("ar").ask.guided.questions;
  const enQ = getDictionary("en").ask.guided.questions;
  switch (code) {
    case "wildcard":
      return { ar: arQ.chipWc, en: enQ.chipWc };
    case "freehit":
      return { ar: arQ.chipFh, en: enQ.chipFh };
    case "bboost":
      return { ar: arQ.chipBb, en: enQ.chipBb };
    case "3xc":
      return { ar: arQ.chipTc, en: enQ.chipTc };
  }
}

function averageNextFixturesFdr(
  ctx: AskSessionContext,
  teamId: number,
  startGw: number,
  window = 3
): { avgFdr: number; blankCount: number } {
  const endGw = Math.min(FPL_FINAL_GW, startGw + window - 1);
  let sum = 0;
  let count = 0;
  let blankCount = 0;
  for (let gw = startGw; gw <= endGw; gw++) {
    const fxs = ctx.dataset.teamFixtures[teamId]?.[gw] ?? [];
    if (fxs.length === 0) {
      blankCount += 1;
      sum += 5;
      count += 1;
    } else {
      for (const fx of fxs) {
        sum += fx.difficulty;
        count += 1;
      }
    }
  }
  return {
    avgFdr: count > 0 ? sum / count : 3,
    blankCount,
  };
}

export type LiveWhatIfSpotlight = {
  player: PlannerPlayer;
  matchStatus: "live" | "upcoming";
  isCaptain: boolean;
};

function resolveLiveFixtureStatusMap(ctx: AskSessionContext): {
  statusByTeamId: Partial<Record<number, AskLiveFixtureStatus>>;
  allFinished: boolean;
} {
  if (ctx.liveFixtureStatusByTeamId) {
    return {
      statusByTeamId: ctx.liveFixtureStatusByTeamId,
      allFinished: Boolean(ctx.allLiveGwFixturesFinished),
    };
  }
  const gwFixtures = (ctx.dataset.fdrDataset?.fixtures ?? []).filter(
    (f) => f.gameweekId === ctx.currentGwId
  );
  if (gwFixtures.length === 0) {
    return { statusByTeamId: {}, allFinished: false };
  }
  return buildLiveFixtureStatusByTeamId({
    fixtures: gwFixtures.map((f) => ({
      homeTeamId: f.homeTeamId,
      awayTeamId: f.awayTeamId,
      started: f.started,
      finished: f.finished,
    })),
    allTeamIds: ctx.dataset.teams.map((t) => t.id),
  });
}

/**
 * Selects the single highest-impact outfield player from the manager's ACTUAL
 * locked `currentGwId` squad whose club STILL has an unfinished match (`live`
 * or `upcoming`) in `currentGwId`.
 *
 * Strictly returns `null` when every eligible player's match has already
 * finished (or all GW fixtures have finished) so Ask Doctor NEVER proposes
 * "What if X scores now?" for a player whose match is already over.
 */
export function selectLiveWhatIfSpotlightPlayer(
  ctx: AskSessionContext
): LiveWhatIfSpotlight | null {
  const { statusByTeamId, allFinished } = resolveLiveFixtureStatusMap(ctx);
  if (allFinished) return null;

  const lineup = ctx.liveCurrentGwLineup;
  const gwState = ctx.openGwState;
  const activeChip = lineup?.activeChip ?? null;
  const captainId = lineup ? lineup.captainId : (gwState?.captainId ?? null);
  const viceCaptainId = lineup
    ? lineup.viceCaptainId
    : (gwState?.viceCaptainId ?? null);

  const candidateIds: number[] = lineup
    ? activeChip === "bboost"
      ? [...lineup.starterIds, ...lineup.benchIds]
      : [...lineup.starterIds]
    : gwState
      ? gwState.starters.map((s) => s.player.id)
      : [];

  if (candidateIds.length === 0) return null;

  const hasFixtureMap = Object.keys(statusByTeamId).length > 0;
  const eligible: Array<{
    player: PlannerPlayer;
    matchStatus: "live" | "upcoming";
    tier: number;
    gwXp: number;
  }> = [];

  const seen = new Set<number>();
  for (const id of candidateIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    const p = ctx.playerById.get(id);
    if (!p) continue;
    // Goal What-If spotlight targets outfield players who aren't definitively ruled out
    if (p.position.id === 1) continue;
    if (
      p.status === "i" ||
      p.status === "s" ||
      p.status === "u" ||
      p.chanceOfPlaying === 0
    ) {
      continue;
    }

    const rawStatus: AskLiveFixtureStatus | undefined = hasFixtureMap
      ? statusByTeamId[p.team.id]
      : "upcoming";
    if (!rawStatus || rawStatus === "finished") continue;

    const tier =
      p.id === captainId
        ? 4
        : p.id === viceCaptainId
          ? 3
          : rawStatus === "live"
            ? 2
            : 1;

    eligible.push({
      player: p,
      matchStatus: rawStatus,
      tier,
      gwXp: getPlayerGwXpts(p, ctx.currentGwId),
    });
  }

  if (eligible.length === 0) return null;

  eligible.sort(
    (a, b) =>
      b.tier - a.tier ||
      b.gwXp - a.gwXp ||
      b.player.nowCost - a.player.nowCost ||
      (b.player.selectedByPercent ?? 0) - (a.player.selectedByPercent ?? 0)
  );

  const top = eligible[0]!;
  return {
    player: top.player,
    matchStatus: top.matchStatus,
    isCaptain: top.player.id === captainId,
  };
}

/**
 * Deterministic, zero-AI Squad Diagnostic Brain (`<5ms`, zero extra DB queries).
 *
 * Reads the manager's live 15-player squad, optimal XI vs bench, captaincy race,
 * free transfers, idle bank, 3/3 club caps, upcoming fixtures, price threats,
 * yellow-card tightropes, missing template stars, and chip windows to synthesize
 * prioritized, player-named questions unique to this exact FPL account.
 */
export function diagnoseSquadSignals(input: {
  ctx: AskSessionContext;
  pricePlayers?: ReadonlyArray<SquadSignalPriceEntry>;
  injuryPlayers?: ReadonlyArray<SquadSignalInjuryEntry>;
}): DiagnosedSquadSignal[] {
  const { ctx, pricePlayers = [], injuryPlayers = [] } = input;
  const gwState = ctx.openGwState;
  if (!gwState) return [];

  const arQ = getDictionary("ar").ask.guided.questions;
  const enQ = getDictionary("en").ask.guided.questions;
  const openGw = ctx.openGwId;
  const activeGw = ctx.gwPhase === "live" ? ctx.currentGwId : ctx.openGwId;
  const signals: DiagnosedSquadSignal[] = [];

  // ── LIVE GAMEWEEK MODE ───────────────────────────────────────────────────
  if (ctx.gwPhase === "live") {
    signals.push({
      signalKey: `sig:live:rank:${activeGw}`,
      bucket: "live_rank",
      priority: 100,
      item: {
        id: "my_live_rank",
        signalKey: `sig:live:rank:${activeGw}`,
        category: "my_team",
        labelAr: arQ.myLiveRankLabel,
        labelEn: enQ.myLiveRankLabel,
        subtitleAr: arQ.myLiveRankSub,
        subtitleEn: enQ.myLiveRankSub,
        requiresSquad: true,
        personalizedBadge: true,
      },
    });

    // Spotlight What-If strictly on an UNFINISHED-match player from the manager's
    // actual locked `currentGwId` squad (never finished matches, never next-GW draft!).
    const spotlight = selectLiveWhatIfSpotlightPlayer(ctx);
    if (spotlight) {
      const sp = spotlight.player;
      const key = `sig:live:whatif:${sp.id}:${activeGw}`;
      const labelAr =
        spotlight.matchStatus === "live"
          ? format(arQ.sigLiveWhatIfLabel, { player: sp.webName })
          : format(arQ.sigLiveWhatIfUpcomingLabel, { player: sp.webName });
      const labelEn =
        spotlight.matchStatus === "live"
          ? format(enQ.sigLiveWhatIfLabel, { player: sp.webName })
          : format(enQ.sigLiveWhatIfUpcomingLabel, { player: sp.webName });
      signals.push({
        signalKey: key,
        bucket: "live_whatif",
        priority: 94,
        item: {
          id: "live_what_if",
          signalKey: key,
          category: "my_team",
          labelAr,
          labelEn,
          subtitleAr: format(arQ.sigLiveWhatIfSub, {
            player: sp.webName,
            gw: activeGw,
          }),
          subtitleEn: format(enQ.sigLiveWhatIfSub, {
            player: sp.webName,
            gw: activeGw,
          }),
          requiresSquad: true,
          personalizedBadge: true,
          params: { playerId: sp.id, event: "goal" },
        },
      });
    }

    // Keep live_threats in the same `live_rank` bucket so it remains available in
    // the My Team directory & follow-ups without duplicating `my_live_rank` in Featured.
    const threatsKey = `sig:live:threats:${activeGw}`;
    signals.push({
      signalKey: threatsKey,
      bucket: "live_rank",
      priority: 88,
      item: {
        id: "live_threats",
        signalKey: threatsKey,
        category: "my_team",
        labelAr: arQ.sigLiveThreatsLabel,
        labelEn: enQ.sigLiveThreatsLabel,
        subtitleAr: format(arQ.sigLiveThreatsSub, { gw: activeGw }),
        subtitleEn: format(enQ.sigLiveThreatsSub, { gw: activeGw }),
        requiresSquad: true,
        personalizedBadge: true,
      },
    });

    // Surface urgent tonight price-drop alerts on the manager's real owned squad
    // even while the GW is live (price changes still fire nightly during live GWs).
    const fallingOwnedLive = pricePlayers
      .filter((p) => ctx.ownedPlayerIds.has(p.id) && p.tonightLikelihood <= -3)
      .sort((a, b) => a.priceChangePercent - b.priceChangePercent)[0];
    if (fallingOwnedLive) {
      const key = `sig:price_drop:${fallingOwnedLive.id}`;
      signals.push({
        signalKey: key,
        bucket: "price",
        priority: 90,
        item: {
          id: "my_price_shield",
          signalKey: key,
          category: "my_team",
          labelAr: format(arQ.urgentPriceDropLabel, {
            player: fallingOwnedLive.webName,
          }),
          labelEn: format(enQ.urgentPriceDropLabel, {
            player: fallingOwnedLive.webName,
          }),
          subtitleAr: arQ.urgentPriceDropSub,
          subtitleEn: enQ.urgentPriceDropSub,
          requiresSquad: true,
          personalizedBadge: true,
          urgent: true,
        },
      });
    }

    return signals.sort((a, b) => b.priority - a.priority);
  }

  // ── PRE-DEADLINE MODE ────────────────────────────────────────────────────
  const addressedReplaceIds = new Set<number>();

  // Compute optimal XI once so Start-vs-Bench, Weak Link, and Captaincy stay 100% consistent
  const members = gwState.squad.map((s) => ({
    id: s.player.id,
    purchasePrice: s.purchasePrice,
  }));
  const optimal = optimizeLineupForSquad(
    members,
    ctx.playerById,
    openGw,
    ctx.dataset.teamFixtures,
    ctx.dataset.clubHealthByTeamId
  );
  const starterIdSet = new Set(optimal.starterIds);

  // 1) Fire Alarm: Injured / Suspended / <=50% Starter
  const hardFlaggedStarters = gwState.squad
    .filter((n) => {
      const p = n.player;
      const isHardFlag =
        p.status === "i" ||
        p.status === "s" ||
        p.status === "u" ||
        (p.chanceOfPlaying !== null && p.chanceOfPlaying <= 50);
      if (!isHardFlag) return false;
      return (
        gwState.starters.some((st) => st.player.id === p.id) ||
        p.nowCost >= 65
      );
    })
    .sort((a, b) => b.nowCost - a.nowCost);

  const primaryInjured = hardFlaggedStarters[0] ?? null;
  if (primaryInjured) {
    const p = primaryInjured.player;
    addressedReplaceIds.add(p.id);
    const key = `sig:injured:${p.id}:${openGw}`;
    signals.push({
      signalKey: key,
      bucket: "injury",
      priority: 100,
      item: {
        id: "replace_my_player",
        signalKey: key,
        category: "my_team",
        labelAr: format(arQ.urgentReplaceLabel, { player: p.webName }),
        labelEn: format(enQ.urgentReplaceLabel, { player: p.webName }),
        subtitleAr: arQ.urgentReplaceSub,
        subtitleEn: enQ.urgentReplaceSub,
        requiresSquad: true,
        personalizedBadge: true,
        urgent: true,
        params: { playerId: p.id },
      },
    });
  }

  // 1B) Blank GW Alert (`openGw` or `openGw + 1` with >=2 blanking squad players or >=1 blanking starter in openGw)
  const bgwScanEnd = Math.min(FPL_FINAL_GW, openGw + 1);
  let alertedBgw: { gw: number; count: number; urgent: boolean } | null = null;
  for (let g = openGw; g <= bgwScanEnd; g += 1) {
    const blankMembers = gwState.squad.filter(
      (m) => (ctx.dataset.teamFixtures[m.player.team.id]?.[g]?.length ?? 0) === 0
    );
    const blankStartersNow =
      g === openGw
        ? blankMembers.filter((m) => starterIdSet.has(m.player.id)).length
        : 0;
    if (
      (g === openGw && (blankStartersNow >= 1 || blankMembers.length >= 2)) ||
      (g > openGw && blankMembers.length >= 2)
    ) {
      alertedBgw = {
        gw: g,
        count: blankMembers.length,
        urgent: g === openGw || blankMembers.length >= 3,
      };
      break;
    }
  }
  if (alertedBgw) {
    const key = `sig:bgw_alert:${alertedBgw.gw}`;
    signals.push({
      signalKey: key,
      bucket: "special_gw",
      priority: alertedBgw.gw === openGw ? 96 : 87,
      item: {
        id: "dgw_bgw_radar",
        signalKey: key,
        category: "my_team",
        labelAr: format(arQ.sigBgwAlertLabel, {
          gw: alertedBgw.gw,
          count: alertedBgw.count,
        }),
        labelEn: format(enQ.sigBgwAlertLabel, {
          gw: alertedBgw.gw,
          count: alertedBgw.count,
        }),
        subtitleAr: format(arQ.sigBgwAlertSub, { gw: alertedBgw.gw }),
        subtitleEn: format(enQ.sigBgwAlertSub, { gw: alertedBgw.gw }),
        requiresSquad: true,
        personalizedBadge: true,
        urgent: alertedBgw.urgent,
      },
    });
  }

  // 1C) Double GW Radar (`openGw..openGw+4` with >=2 officially doubling clubs)
  const dgwScanEnd = Math.min(FPL_FINAL_GW, openGw + 4);
  for (let g = openGw; g <= dgwScanEnd; g += 1) {
    const dgwClubIds = new Set<number>();
    for (const team of ctx.dataset.teams) {
      if ((ctx.dataset.teamFixtures[team.id]?.[g]?.length ?? 0) >= 2) {
        dgwClubIds.add(team.id);
      }
    }
    if (dgwClubIds.size >= 2) {
      const ownedDgwCount = gwState.squad.filter((m) =>
        dgwClubIds.has(m.player.team.id)
      ).length;
      const key = `sig:dgw_prep:${g}`;
      signals.push({
        signalKey: key,
        bucket: alertedBgw ? "chips" : "special_gw",
        priority: g === openGw ? 91 : 80,
        item: {
          id: "dgw_bgw_radar",
          signalKey: key,
          category: "my_team",
          labelAr: format(arQ.sigDgwPrepLabel, {
            gw: g,
            owned: ownedDgwCount,
            clubs: dgwClubIds.size,
          }),
          labelEn: format(enQ.sigDgwPrepLabel, {
            gw: g,
            owned: ownedDgwCount,
            clubs: dgwClubIds.size,
          }),
          subtitleAr: arQ.sigDgwPrepSub,
          subtitleEn: enQ.sigDgwPrepSub,
          requiresSquad: true,
          personalizedBadge: true,
          urgent: g === openGw && ownedDgwCount <= 2,
        },
      });
      break;
    }
  }

  // 2) 5 Free Transfers Burn Risk
  const ft = getRemainingFreeTransfers(gwState);
  if (ft >= 5) {
    const key = `sig:five_ft:${openGw}`;
    signals.push({
      signalKey: key,
      bucket: "transfer",
      priority: 95,
      item: {
        id: "my_best_transfer",
        signalKey: key,
        category: "my_team",
        labelAr: format(arQ.sigFiveFtLabel, { ft }),
        labelEn: format(enQ.sigFiveFtLabel, { ft }),
        subtitleAr: format(arQ.sigFiveFtSub, { gw: openGw }),
        subtitleEn: format(enQ.sigFiveFtSub, { gw: openGw }),
        requiresSquad: true,
        personalizedBadge: true,
        urgent: true,
      },
    });
  }

  // 3) Tonight Price Drop Danger on Owned Player
  const fallingOwned = pricePlayers
    .filter((p) => ctx.ownedPlayerIds.has(p.id) && p.tonightLikelihood <= -3)
    .sort((a, b) => a.priceChangePercent - b.priceChangePercent)[0];

  if (fallingOwned) {
    addressedReplaceIds.add(fallingOwned.id);
    const key = `sig:price_drop:${fallingOwned.id}`;
    signals.push({
      signalKey: key,
      bucket: "price",
      priority: 92,
      item: {
        id: "my_price_shield",
        signalKey: key,
        category: "my_team",
        labelAr: format(arQ.urgentPriceDropLabel, {
          player: fallingOwned.webName,
        }),
        labelEn: format(enQ.urgentPriceDropLabel, {
          player: fallingOwned.webName,
        }),
        subtitleAr: arQ.urgentPriceDropSub,
        subtitleEn: enQ.urgentPriceDropSub,
        requiresSquad: true,
        personalizedBadge: true,
        urgent: true,
      },
    });
  }

  // 4) Personalized Captaincy Race (Safe vs Differential named from THIS squad)
  const captaincy = computeCaptaincyAdvice(
    gwState,
    ctx.dataset.clubHealthByTeamId,
    new Set(),
    { includeBench: true }
  );
  const safeCap = captaincy.normal?.node.player ?? null;
  const diffCap =
    captaincy.aggressive?.node.player &&
    captaincy.aggressive.node.player.id !== safeCap?.id
      ? captaincy.aggressive.node.player
      : null;

  if (safeCap && diffCap) {
    const xpA = getPlayerGwXpts(safeCap, openGw);
    const xpB = getPlayerGwXpts(diffCap, openGw);
    const closeDuel = Math.abs(xpA - xpB) <= 1.4;
    const key = `sig:captain:${safeCap.id}:${diffCap.id}:${openGw}`;
    signals.push({
      signalKey: key,
      bucket: "captain",
      priority: closeDuel ? 88 : 82,
      item: {
        id: "my_captain",
        signalKey: key,
        category: "my_team",
        labelAr: format(
          closeDuel ? arQ.sigCaptainDuelLabel : arQ.sigCaptainSoloLabel,
          { gw: openGw, capA: safeCap.webName, capB: diffCap.webName }
        ),
        labelEn: format(
          closeDuel ? enQ.sigCaptainDuelLabel : enQ.sigCaptainSoloLabel,
          { gw: openGw, capA: safeCap.webName, capB: diffCap.webName }
        ),
        subtitleAr: format(
          closeDuel ? arQ.sigCaptainDuelSub : arQ.sigCaptainSoloSub,
          { xpA: xpA.toFixed(1), xpB: xpB.toFixed(1) }
        ),
        subtitleEn: format(
          closeDuel ? enQ.sigCaptainDuelSub : enQ.sigCaptainSoloSub,
          { xpA: xpA.toFixed(1), xpB: xpB.toFixed(1) }
        ),
        requiresSquad: true,
        personalizedBadge: true,
      },
    });
  }

  // 5) Missing Template / Mega-Captain Giant ("How to buy Haaland / Palmer from MY squad?")
  const leagueBoard = computeLeagueCaptaincyBoard({
    dataset: ctx.dataset,
    gwId: openGw,
  });
  const missingMega =
    leagueBoard.featured.find((p) => {
      if (ctx.ownedPlayerIds.has(p.id)) return false;
      const own = p.selectedByPercent ?? 0;
      const gwXp = getPlayerGwXpts(p, openGw);
      return (own >= 38 && gwXp >= 5.0) || (p.id === leagueBoard.safeId && own >= 28);
    }) ?? null;

  if (missingMega) {
    const key = `sig:missing_star:${missingMega.id}:${openGw}`;
    signals.push({
      signalKey: key,
      bucket: "target",
      priority: 86,
      item: {
        id: "buy_player_route",
        signalKey: key,
        category: "my_team",
        labelAr: format(arQ.sigMissingStarLabel, { star: missingMega.webName }),
        labelEn: format(enQ.sigMissingStarLabel, { star: missingMega.webName }),
        subtitleAr: format(arQ.sigMissingStarSub, {
          own: Math.round(missingMega.selectedByPercent ?? 0),
          xp: getPlayerGwXpts(missingMega, openGw).toFixed(1),
        }),
        subtitleEn: format(enQ.sigMissingStarSub, {
          own: Math.round(missingMega.selectedByPercent ?? 0),
          xp: getPlayerGwXpts(missingMega, openGw).toFixed(1),
        }),
        requiresSquad: true,
        personalizedBadge: true,
        params: { playerId: missingMega.id },
      },
    });
  }

  // 6) Chip Strategy Window Alert (Fire Now or Expiring Half-1 Chips GW15..19)
  if (ctx.horizonMap) {
    const radar = computeChipWindowRadar(
      ctx.horizonMap,
      openGw,
      ctx.dataset.optimalXiXptsByGw,
      ctx.dataset.teamFixtures,
      ctx.dataset.clubHealthByTeamId
    );
    const fireNowTip = radar.tips.find((t) => {
      const st = gwState.chips[t.code]?.status;
      return (
        (st === "available" || st === "active") &&
        !t.scheduled &&
        !t.blockedReason &&
        t.gameweekId === openGw &&
        t.gainPts >= 4
      );
    });

    if (fireNowTip) {
      const chipNames = chipLabelPair(fireNowTip.code);
      const key = `sig:chip_fire:${fireNowTip.code}:${openGw}`;
      signals.push({
        signalKey: key,
        bucket: "chips",
        priority: 84,
        item: {
          id: "my_chips",
          signalKey: key,
          category: "my_team",
          labelAr: format(arQ.sigChipFireLabel, {
            gw: openGw,
            chip: chipNames.ar,
          }),
          labelEn: format(enQ.sigChipFireLabel, {
            gw: openGw,
            chip: chipNames.en,
          }),
          subtitleAr: format(arQ.sigChipFireSub, {
            gw: openGw,
            gain: fireNowTip.gainPts.toFixed(1),
          }),
          subtitleEn: format(enQ.sigChipFireSub, {
            gw: openGw,
            gain: fireNowTip.gainPts.toFixed(1),
          }),
          requiresSquad: true,
          personalizedBadge: true,
        },
      });
    } else if (
      openGw >= 15 &&
      openGw <= 19 &&
      radar.expiringHalf1Chips.length > 0
    ) {
      const expCode = radar.expiringHalf1Chips[0]!;
      const chipNames = chipLabelPair(expCode);
      const key = `sig:chip_exp:${expCode}:${openGw}`;
      signals.push({
        signalKey: key,
        bucket: "chips",
        priority: openGw >= 18 ? 85 : 68,
        item: {
          id: "my_chips",
          signalKey: key,
          category: "my_team",
          labelAr: format(arQ.sigChipExpiryLabel, {
            gwsLeft: radar.gwsLeftInHalf1,
            chip: chipNames.ar,
          }),
          labelEn: format(enQ.sigChipExpiryLabel, {
            gwsLeft: radar.gwsLeftInHalf1,
            chip: chipNames.en,
          }),
          subtitleAr: arQ.sigChipExpirySub,
          subtitleEn: enQ.sigChipExpirySub,
          requiresSquad: true,
          personalizedBadge: true,
        },
      });
    }
  }

  // 7) Idle Bank Upgrade (>= £2.0m sitting ITB, when not already emitting 5-FT burn)
  if (gwState.bankTenths >= 20 && ft < 5) {
    const bankStr = formatBank(gwState.bankTenths);
    const key = `sig:idle_bank:${gwState.bankTenths}:${openGw}`;
    signals.push({
      signalKey: key,
      bucket: "transfer",
      priority: gwState.bankTenths >= 30 ? 81 : 75,
      item: {
        id: "my_best_transfer",
        signalKey: key,
        category: "my_team",
        labelAr: format(arQ.sigIdleBankLabel, { bank: bankStr }),
        labelEn: format(enQ.sigIdleBankLabel, { bank: bankStr }),
        subtitleAr: format(arQ.sigIdleBankSub, { ft, gw: openGw }),
        subtitleEn: format(enQ.sigIdleBankSub, { ft, gw: openGw }),
        requiresSquad: true,
        personalizedBadge: true,
      },
    });
  }

  // 8) Doubtful Starter (75%) or Yellow-Card Suspension Tightrope (4/5)
  const injuryById = new Map(injuryPlayers.map((ip) => [ip.id, ip]));
  const tightropeStarter = gwState.squad
    .filter((n) => {
      if (addressedReplaceIds.has(n.player.id)) return false;
      const inj = injuryById.get(n.player.id);
      return Boolean(inj && inj.riskTier === "one_away" && starterIdSet.has(n.player.id));
    })
    .sort((a, b) => b.nowCost - a.nowCost)[0];

  const doubtfulStarter = gwState.squad
    .filter((n) => {
      if (addressedReplaceIds.has(n.player.id)) return false;
      const p = n.player;
      return (
        starterIdSet.has(p.id) &&
        p.status === "d" &&
        p.chanceOfPlaying !== null &&
        p.chanceOfPlaying > 50 &&
        p.chanceOfPlaying < 100
      );
    })
    .sort((a, b) => b.nowCost - a.nowCost)[0];

  if (doubtfulStarter) {
    const p = doubtfulStarter.player;
    addressedReplaceIds.add(p.id);
    const detail = `${p.chanceOfPlaying}%`;
    const key = `sig:doubtful:${p.id}:${openGw}`;
    signals.push({
      signalKey: key,
      bucket: primaryInjured ? "target" : "injury",
      priority: 79,
      item: {
        id: "replace_my_player",
        signalKey: key,
        category: "my_team",
        labelAr: format(arQ.sigDoubtfulLabel, { player: p.webName, detail }),
        labelEn: format(enQ.sigDoubtfulLabel, { player: p.webName, detail }),
        subtitleAr: format(arQ.sigDoubtfulSub, { gw: openGw }),
        subtitleEn: format(enQ.sigDoubtfulSub, { gw: openGw }),
        requiresSquad: true,
        personalizedBadge: true,
        params: { playerId: p.id },
      },
    });
  } else if (tightropeStarter) {
    const p = tightropeStarter.player;
    const inj = injuryById.get(p.id)!;
    addressedReplaceIds.add(p.id);
    const key = `sig:tightrope:${p.id}:${openGw}`;
    signals.push({
      signalKey: key,
      bucket: primaryInjured ? "target" : "injury",
      priority: 74,
      item: {
        id: "replace_my_player",
        signalKey: key,
        category: "my_team",
        labelAr: format(arQ.sigTightropeLabel, { player: p.webName }),
        labelEn: format(enQ.sigTightropeLabel, { player: p.webName }),
        subtitleAr: format(arQ.sigTightropeSub, {
          cards: inj.yellowCards,
          threshold: inj.activeThreshold,
        }),
        subtitleEn: format(enQ.sigTightropeSub, {
          cards: inj.yellowCards,
          threshold: inj.activeThreshold,
        }),
        requiresSquad: true,
        personalizedBadge: true,
        params: { playerId: p.id },
      },
    });
  }

  // 9) Start vs Bench Tight Dilemma (lowest fit outfield starter vs #1 fit outfield bench)
  const outfieldStarters = optimal.starterIds
    .map((id) => ctx.playerById.get(id))
    .filter(
      (p): p is PlannerPlayer =>
        Boolean(p && p.position.id !== 1 && p.status === "a")
    )
    .sort((a, b) => getPlayerGwXpts(a, openGw) - getPlayerGwXpts(b, openGw));

  const outfieldBench = optimal.benchIds
    .map((id) => ctx.playerById.get(id))
    .filter(
      (p): p is PlannerPlayer =>
        Boolean(p && p.position.id !== 1 && p.status === "a")
    )
    .sort((a, b) => getPlayerGwXpts(b, openGw) - getPlayerGwXpts(a, openGw));

  const borderlineStarter = outfieldStarters[0] ?? null;
  const topBenchPlayer = outfieldBench[0] ?? null;
  if (borderlineStarter && topBenchPlayer) {
    const xpA = getPlayerGwXpts(borderlineStarter, openGw);
    const xpB = getPlayerGwXpts(topBenchPlayer, openGw);
    if (xpB >= 2.8 && Math.abs(xpA - xpB) <= 1.1) {
      const key = `sig:start_bench:${borderlineStarter.id}:${topBenchPlayer.id}:${openGw}`;
      signals.push({
        signalKey: key,
        bucket: "lineup",
        priority: Math.abs(xpA - xpB) <= 0.5 ? 77 : 72,
        item: {
          id: "start_vs_bench",
          signalKey: key,
          category: "my_team",
          labelAr: format(arQ.sigStartBenchLabel, {
            playerA: borderlineStarter.webName,
            playerB: topBenchPlayer.webName,
            gw: openGw,
          }),
          labelEn: format(enQ.sigStartBenchLabel, {
            playerA: borderlineStarter.webName,
            playerB: topBenchPlayer.webName,
            gw: openGw,
          }),
          subtitleAr: format(arQ.sigStartBenchSub, {
            xpA: xpA.toFixed(1),
            xpB: xpB.toFixed(1),
          }),
          subtitleEn: format(enQ.sigStartBenchSub, {
            xpA: xpA.toFixed(1),
            xpB: xpB.toFixed(1),
          }),
          requiresSquad: true,
          personalizedBadge: true,
          params: {
            playerA: borderlineStarter.id,
            playerB: topBenchPlayer.id,
          },
        },
      });
    }
  }

  // 10) Weak-Link Starter Facing Tough Fixtures (next 3 GWs avg FDR >= 3.65)
  const toughStarterCandidates = gwState.squad
    .filter((n) => {
      const p = n.player;
      if (addressedReplaceIds.has(p.id)) return false;
      if (p.position.id === 1 || p.status !== "a") return false;
      if (!starterIdSet.has(p.id) && p.nowCost < 60) return false;
      const fxInfo = averageNextFixturesFdr(ctx, p.team.id, openGw, 3);
      return fxInfo.avgFdr >= 3.6 || fxInfo.blankCount > 0;
    })
    .map((n) => {
      const fxInfo = averageNextFixturesFdr(ctx, n.player.team.id, openGw, 3);
      const horizonXp = getPlayerHorizonXpts(n.player, openGw, 5);
      return { node: n, avgFdr: fxInfo.avgFdr, horizonXp };
    })
    .sort((a, b) => b.avgFdr - a.avgFdr || a.horizonXp - b.horizonXp);

  const weakFixturePick = toughStarterCandidates[0] ?? null;
  if (weakFixturePick) {
    const p = weakFixturePick.node.player;
    addressedReplaceIds.add(p.id);
    const key = `sig:weak_fx:${p.id}:${openGw}`;
    signals.push({
      signalKey: key,
      bucket: missingMega ? "club" : "target",
      priority: 69,
      item: {
        id: "replace_my_player",
        signalKey: key,
        category: "my_team",
        labelAr: format(arQ.sigWeakFixtureLabel, { player: p.webName }),
        labelEn: format(enQ.sigWeakFixtureLabel, { player: p.webName }),
        subtitleAr: format(arQ.sigWeakFixtureSub, {
          horizonXp: weakFixturePick.horizonXp.toFixed(1),
        }),
        subtitleEn: format(enQ.sigWeakFixtureSub, {
          horizonXp: weakFixturePick.horizonXp.toFixed(1),
        }),
        requiresSquad: true,
        personalizedBadge: true,
        params: { playerId: p.id },
      },
    });
  }

  // 11) 3-Per-Club Triple-Up Insight
  const clubCounts = new Map<
    number,
    { shortName: string; count: number; totalCost: number }
  >();
  for (const node of gwState.squad) {
    const tid = node.player.team.id;
    const prev = clubCounts.get(tid) ?? {
      shortName: node.player.team.shortName,
      count: 0,
      totalCost: 0,
    };
    prev.count += 1;
    prev.totalCost += node.nowCost;
    clubCounts.set(tid, prev);
  }
  const topTripleClub = Array.from(clubCounts.values())
    .filter((c) => c.count >= 3)
    .sort((a, b) => b.totalCost - a.totalCost)[0];

  if (topTripleClub) {
    const key = `sig:triple:${topTripleClub.shortName}:${openGw}`;
    signals.push({
      signalKey: key,
      bucket: "club",
      priority: 64,
      item: {
        id: "club_dossier",
        signalKey: key,
        category: "my_team",
        labelAr: format(arQ.sigClubTripleLabel, {
          club: topTripleClub.shortName,
        }),
        labelEn: format(enQ.sigClubTripleLabel, {
          club: topTripleClub.shortName,
        }),
        subtitleAr: format(arQ.sigClubTripleSub, {
          club: topTripleClub.shortName,
        }),
        subtitleEn: format(enQ.sigClubTripleSub, {
          club: topTripleClub.shortName,
        }),
        requiresSquad: true,
        personalizedBadge: true,
        params: { club: topTripleClub.shortName },
      },
    });
  }

  // 12) Healthy Squad with 1 FT -> Roll vs Make a Move
  if (!primaryInjured && ft >= 1 && ft < 5 && gwState.bankTenths < 20) {
    const key = `sig:roll_vs_move:${openGw}`;
    signals.push({
      signalKey: key,
      bucket: "transfer",
      priority: 67,
      item: {
        id: "my_best_transfer",
        signalKey: key,
        category: "my_team",
        labelAr: format(arQ.sigRollVsMoveLabel, { gw: openGw }),
        labelEn: format(enQ.sigRollVsMoveLabel, { gw: openGw }),
        subtitleAr: arQ.sigRollVsMoveSub,
        subtitleEn: enQ.sigRollVsMoveSub,
        requiresSquad: true,
        personalizedBadge: true,
      },
    });
  }

  return signals.sort((a, b) => b.priority - a.priority);
}

/**
 * Selects up to 4 diverse, highest-priority Featured questions ("مقترح لك الآن")
 * by picking at most 1 signal per tactical bucket, then filling remaining slots
 * with phase-appropriate staples.
 */
export function selectFeaturedGuidedQuestions(input: {
  ctx: AskSessionContext;
  signals: ReadonlyArray<DiagnosedSquadSignal>;
  catalogQuestions: ReadonlyArray<AskGuidedQuestionItem>;
}): AskGuidedQuestionItem[] {
  const { ctx, signals, catalogQuestions } = input;
  const linked = Boolean(ctx.openGwState);
  const featured: AskGuidedQuestionItem[] = [];
  const usedBuckets = new Set<SquadSignalBucket>();
  const usedIds = new Set<string>();

  const pushUnique = (item: AskGuidedQuestionItem | undefined) => {
    if (!item || featured.length >= 4) return;
    if (
      item.signalKey &&
      featured.some((f) => f.signalKey === item.signalKey)
    ) {
      return;
    }
    if (!item.signalKey && usedIds.has(item.id)) return;
    usedIds.add(item.id);
    featured.push(item);
  };

  if (linked) {
    for (const sig of signals) {
      if (featured.length >= 4) break;
      if (usedBuckets.has(sig.bucket)) continue;
      // Avoid repeating two non-parameterized identical question IDs in Featured
      if (!sig.item.params && usedIds.has(sig.item.id)) continue;
      usedBuckets.add(sig.bucket);
      usedIds.add(sig.item.id);
      featured.push(sig.item);
    }

    const fallbackIds =
      ctx.gwPhase === "live"
        ? [
            "gw_fixtures_deadline",
            "my_best_transfer",
            "my_captain",
            "all_time_number_one",
          ]
        : [
            "my_lineup_audit",
            "my_captain",
            "my_best_transfer",
            "all_time_number_one",
          ];

    for (const fid of fallbackIds) {
      if (featured.length >= 4) break;
      if (usedIds.has(fid)) continue;
      pushUnique(catalogQuestions.find((q) => q.id === fid && !q.signalKey));
    }
  } else {
    const guestIds =
      ctx.gwPhase === "live"
        ? [
            "gw_fixtures_deadline",
            "all_time_number_one",
            "all_time_consensus",
            "dream_team",
          ]
        : [
            "my_captain",
            "all_time_number_one",
            "scout_differentials",
            "guide_getting_started",
          ];

    for (const gid of guestIds) {
      pushUnique(catalogQuestions.find((q) => q.id === gid && !q.signalKey));
    }
  }

  return featured.slice(0, 4);
}
