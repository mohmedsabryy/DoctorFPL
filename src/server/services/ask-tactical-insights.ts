import { format, getDictionary } from "@/i18n/dictionaries";
import type { PlannerClubHealth, PlannerPlayer } from "@/lib/planner-types";
import type { AskSessionContext } from "@/server/services/ask-tools";

export type BilingualLine = {
  ar: string;
  en: string;
  includesOpponent?: boolean;
};

const arV = () => getDictionary("ar").ask.guided.verdicts;
const enV = () => getDictionary("en").ask.guided.verdicts;

function getFirstOpponentHealth(
  player: PlannerPlayer,
  gwId: number,
  ctx: AskSessionContext
): {
  oppShort: string;
  isHome: boolean;
  health: PlannerClubHealth;
} | null {
  const fxs = ctx.dataset.teamFixtures[player.team.id]?.[gwId] ?? [];
  const first = fxs[0];
  if (!first) return null;
  const health = ctx.dataset.clubHealthByTeamId?.[first.opponentId];
  if (!health || health.played < 4) return null;
  return {
    oppShort: first.opponentShort,
    isHome: first.isHome,
    health,
  };
}

/**
 * Generates a live, self-adapting opponent tactical read for a player's GW fixture.
 * Automatically shifts across GW1..GW38 as clubs tighten up or collapse defensively/offensively.
 */
export function buildOpponentMatchupBullet(input: {
  player: PlannerPlayer;
  gwId: number;
  ctx: AskSessionContext;
}): BilingualLine | null {
  const { player, gwId, ctx } = input;
  const opp = getFirstOpponentHealth(player, gwId, ctx);
  if (!opp) return null;

  const h = opp.health;
  const isAttacking =
    player.position.id >= 3 || Boolean(player.tacticalProfile?.isOopAttacker);
  const oppLabel = `${opp.oppShort} (${opp.isHome ? "H" : "A"})`;
  const ga = h.seasonGa ?? h.recent5Ga;
  const streak = h.no2PlusStreak ?? 0;

  if (isAttacking) {
    if (h.defTrend === "fortress" || (h.leagueRank <= 7 && h.recent5Ga <= 3)) {
      if (streak >= 3) {
        const params = {
          opp: oppLabel,
          rank: h.leagueRank,
          r5ga: h.recent5Ga,
          streak,
        };
        return {
          ar: format(arV().oppFortressStreak, params),
          en: format(enV().oppFortressStreak, params),
        };
      }
      const params = {
        opp: oppLabel,
        rank: h.leagueRank,
        ga,
        played: h.played,
        r5ga: h.recent5Ga,
      };
      return {
        ar: format(arV().oppFortressTight, params),
        en: format(enV().oppFortressTight, params),
      };
    }

    if (h.defTrend === "leaking" || h.recent5Ga >= 10) {
      const params = {
        opp: oppLabel,
        rank: h.leagueRank,
        r5ga: h.recent5Ga,
        ga,
      };
      return {
        ar: format(arV().oppLeaking, params),
        en: format(enV().oppLeaking, params),
      };
    }

    if (h.defTrend === "improving" && h.recent5Ga <= 4) {
      const params = {
        opp: oppLabel,
        rank: h.leagueRank,
        r5ga: h.recent5Ga,
      };
      return {
        ar: format(arV().oppImproving, params),
        en: format(enV().oppImproving, params),
      };
    }
    return null;
  }

  // Defenders & Goalkeepers: evaluate opponent's live attacking firepower
  if (h.attTrend === "blunt" || (h.recent5Played >= 4 && h.recent5Gf <= 4)) {
    const params = {
      opp: oppLabel,
      rank: h.leagueRank,
      r5gf: h.recent5Gf,
    };
    return {
      ar: format(arV().oppBluntCs, params),
      en: format(enV().oppBluntCs, params),
    };
  }
  if (h.attTrend === "surging" || (h.recent5Played >= 4 && h.recent5Gf >= 10)) {
    const params = {
      opp: oppLabel,
      rank: h.leagueRank,
      r5gf: h.recent5Gf,
    };
    return {
      ar: format(arV().oppSurgingWarn, params),
      en: format(enV().oppSurgingWarn, params),
    };
  }

  return null;
}

/**
 * Highlights a sharp matchup contrast between two captaincy options when one faces
 * an organized fortress while the alternative faces a leaking defence.
 */
export function buildCaptaincyOpponentContrastBullet(input: {
  safePlayer: PlannerPlayer;
  altPlayer: PlannerPlayer;
  gwId: number;
  ctx: AskSessionContext;
}): BilingualLine | null {
  const { safePlayer, altPlayer, gwId, ctx } = input;
  const safeOpp = getFirstOpponentHealth(safePlayer, gwId, ctx);
  const altOpp = getFirstOpponentHealth(altPlayer, gwId, ctx);
  if (!safeOpp || !altOpp) return null;

  const safeFacesWall =
    safeOpp.health.defTrend === "fortress" || safeOpp.health.recent5Ga <= 4;
  const safeFacesLeaky =
    safeOpp.health.defTrend === "leaking" || safeOpp.health.recent5Ga >= 10;
  const altFacesWall =
    altOpp.health.defTrend === "fortress" || altOpp.health.recent5Ga <= 4;
  const altFacesLeaky =
    altOpp.health.defTrend === "leaking" || altOpp.health.recent5Ga >= 10;

  if (safeFacesWall && altFacesLeaky) {
    const params = {
      safe: safePlayer.webName,
      safeOpp: safeOpp.oppShort,
      safeR5ga: safeOpp.health.recent5Ga,
      alt: altPlayer.webName,
      altOpp: altOpp.oppShort,
      altR5ga: altOpp.health.recent5Ga,
      altRank: altOpp.health.leagueRank,
    };
    return {
      ar: format(arV().oppContrastCap, params),
      en: format(enV().oppContrastCap, params),
      includesOpponent: true,
    };
  }

  if (safeFacesLeaky && altFacesWall) {
    const params = {
      safe: safePlayer.webName,
      safeOpp: safeOpp.oppShort,
      safeRank: safeOpp.health.leagueRank,
      safeR5ga: safeOpp.health.recent5Ga,
      alt: altPlayer.webName,
      altOpp: altOpp.oppShort,
      altRank: altOpp.health.leagueRank,
      altR5ga: altOpp.health.recent5Ga,
    };
    return {
      ar: format(arV().oppContrastSafeWins, params),
      en: format(enV().oppContrastSafeWins, params),
      includesOpponent: true,
    };
  }

  return null;
}

/**
 * Generates the single highest-signal football story for a player from their full-season
 * participation, rolling 5-GW xG/xA vs actual returns, role tags, and upcoming opponent.
 */
export function buildPlayerProfileBullet(input: {
  player: PlannerPlayer;
  gwId: number;
  ctx: AskSessionContext;
  includeSteadyFallback?: boolean;
}): BilingualLine | null {
  const { player, gwId, ctx, includeSteadyFallback = false } = input;
  const tp = player.tacticalProfile;
  if (!tp) return null;

  const starts = player.starts ?? 0;
  const played = Math.max(1, player.teamFinishedFixtures || 1);
  const seasonXgi = (player.expectedGoalInvolvements ?? 0).toFixed(1);
  const seasonGa = (player.goalsScored ?? 0) + (player.assists ?? 0);
  const r5Xg = tp.recent5Xg ?? 0;
  const r5Xa = tp.recent5Xa ?? 0;
  const r5Xgi = (r5Xg + r5Xa).toFixed(1);
  const r5Ga = (tp.recent5Goals ?? 0) + (tp.recent5Assists ?? 0);
  const r5St = tp.recent5Starts ?? 0;
  const avgMins = tp.avgStartMins ?? 80;
  const opp = getFirstOpponentHealth(player, gwId, ctx);

  // 1) Overdue high-xG attacker facing a leaking defence -> Breakout Watch!
  if (tp.formState === "overdue") {
    if (opp && (opp.health.defTrend === "leaking" || opp.health.recent5Ga >= 10)) {
      const params = {
        player: player.webName,
        starts,
        played,
        xgi: seasonXgi,
        ga: seasonGa,
        opp: opp.oppShort,
        r5ga: opp.health.recent5Ga,
      };
      return {
        ar: format(arV().plOverdueLeaky, params),
        en: format(enV().plOverdueLeaky, params),
        includesOpponent: true,
      };
    }
    const params = {
      player: player.webName,
      starts,
      played,
      xgi: seasonXgi,
      ga: seasonGa,
      r5xgi: r5Xgi,
    };
    return {
      ar: format(arV().plOverdue, params),
      en: format(enV().plOverdue, params),
    };
  }

  // 2) Rotation / low-starts warning
  if (
    tp.participationTier === "rotation" ||
    tp.participationTier === "impact_sub" ||
    tp.participationTier === "fringe" ||
    (played >= 6 && starts / played < 0.6)
  ) {
    const params = {
      player: player.webName,
      starts,
      played,
      r5st: r5St,
      avgMins,
    };
    return {
      ar: format(arV().plRotationRisk, params),
      en: format(enV().plRotationRisk, params),
    };
  }

  // 3) Genuine surging form backed by xGI & nailed starts
  if (tp.formState === "surging") {
    const params = {
      player: player.webName,
      starts,
      played,
      avgMins,
      r5ga: r5Ga,
      r5xgi: r5Xgi,
    };
    return {
      ar: format(arV().plSurging, params),
      en: format(enV().plSurging, params),
    };
  }

  // 4) Cold attacking drought warning
  if (tp.formState === "cold") {
    const params = {
      player: player.webName,
      starts,
      played,
      r5xgi: r5Xgi,
      r5ga: r5Ga,
    };
    return {
      ar: format(arV().plCold, params),
      en: format(enV().plCold, params),
    };
  }

  // 5) Overperforming sustainability caution
  if (tp.formState === "overperforming") {
    const params = {
      player: player.webName,
      starts,
      played,
      ga: seasonGa,
      xgi: seasonXgi,
    };
    return {
      ar: format(arV().plOverperforming, params),
      en: format(enV().plOverperforming, params),
    };
  }

  // 6) Role specialists (OOP / DEFCON / Ironman)
  if (tp.isOopAttacker) {
    const params = {
      player: player.webName,
      starts,
      played,
      xgi: seasonXgi,
    };
    return {
      ar: format(arV().plOopDual, params),
      en: format(enV().plOopDual, params),
    };
  }

  if (tp.isDefconMonster) {
    const params = {
      player: player.webName,
      starts,
      played,
      defcon90: tp.calibratedDefcon90.toFixed(1),
    };
    return {
      ar: format(arV().plDefconFloor, params),
      en: format(enV().plDefconFloor, params),
    };
  }

  if (includeSteadyFallback && (tp.participationTier === "ironman" || tp.participationTier === "nailed")) {
    const params = {
      player: player.webName,
      starts,
      played,
      avgMins,
      xgi: seasonXgi,
    };
    return {
      ar: format(arV().plIronmanSteady, params),
      en: format(enV().plIronmanSteady, params),
    };
  }

  return null;
}

/**
 * Surfaces a clear season-long participation gap when comparing two players where one
 * is nailed/ironman and the other carries clear starts/minutes risk.
 */
export function buildMinutesComparisonBullet(
  playerA: PlannerPlayer,
  playerB: PlannerPlayer
): BilingualLine | null {
  const pA = Math.max(1, playerA.teamFinishedFixtures || 1);
  const pB = Math.max(1, playerB.teamFinishedFixtures || 1);
  const rA = (playerA.starts ?? 0) / pA;
  const rB = (playerB.starts ?? 0) / pB;
  if (Math.abs(rA - rB) < 0.2) return null;

  const [moreNailed, lessNailed] = rA >= rB ? [playerA, playerB] : [playerB, playerA];
  const params = {
    winner: moreNailed.webName,
    wStarts: moreNailed.starts ?? 0,
    wPlayed: Math.max(1, moreNailed.teamFinishedFixtures || 1),
    loser: lessNailed.webName,
    lStarts: lessNailed.starts ?? 0,
    lPlayed: Math.max(1, lessNailed.teamFinishedFixtures || 1),
  };
  return {
    ar: format(arV().cmpMinutesEdge, params),
    en: format(enV().cmpMinutesEdge, params),
  };
}

/**
 * Builds a dynamic live club form dossier summary (table rank, goals, clean sheets,
 * recent-5 trend & defensive solidity/leakiness) that adapts automatically every GW.
 */
export function buildClubDossierSummary(input: {
  clubId: number;
  clubName: string;
  ctx: AskSessionContext;
}): BilingualLine | null {
  const { clubId, clubName, ctx } = input;
  const h = ctx.dataset.clubHealthByTeamId?.[clubId];
  if (!h || h.played < 1) return null;

  const summaryParams = {
    club: clubName,
    rank: h.leagueRank,
    pts: h.seasonPoints,
    played: h.played,
    gf: h.seasonGf ?? h.recent5Gf,
    ga: h.seasonGa ?? h.recent5Ga,
    cs: h.cleanSheets ?? 0,
  };
  const headerAr = format(arV().clubSummaryLine, summaryParams);
  const headerEn = format(enV().clubSummaryLine, summaryParams);

  const attNoteAr =
    h.attTrend === "surging"
      ? arV().clubAttSurgingTag
      : h.attTrend === "blunt"
        ? arV().clubAttBluntTag
        : "";
  const attNoteEn =
    h.attTrend === "surging"
      ? enV().clubAttSurgingTag
      : h.attTrend === "blunt"
        ? enV().clubAttBluntTag
        : "";

  let momAr: string;
  let momEn: string;
  if (h.defTrend === "fortress") {
    const mp = {
      r5gf: h.recent5Gf,
      r5ga: h.recent5Ga,
      streak: Math.max(1, h.no2PlusStreak ?? 1),
      attNote: attNoteAr,
    };
    momAr = format(arV().clubMomentumFortress, mp);
    momEn = format(enV().clubMomentumFortress, { ...mp, attNote: attNoteEn });
  } else if (h.defTrend === "leaking") {
    momAr = format(arV().clubMomentumLeaking, {
      r5gf: h.recent5Gf,
      r5ga: h.recent5Ga,
      attNote: attNoteAr,
    });
    momEn = format(enV().clubMomentumLeaking, {
      r5gf: h.recent5Gf,
      r5ga: h.recent5Ga,
      attNote: attNoteEn,
    });
  } else if (h.defTrend === "improving") {
    momAr = format(arV().clubMomentumImproving, {
      r5gf: h.recent5Gf,
      r5ga: h.recent5Ga,
      attNote: attNoteAr,
    });
    momEn = format(enV().clubMomentumImproving, {
      r5gf: h.recent5Gf,
      r5ga: h.recent5Ga,
      attNote: attNoteEn,
    });
  } else {
    momAr = format(arV().clubMomentumBalanced, {
      r5gf: h.recent5Gf,
      r5ga: h.recent5Ga,
      attNote: attNoteAr,
    });
    momEn = format(enV().clubMomentumBalanced, {
      r5gf: h.recent5Gf,
      r5ga: h.recent5Ga,
      attNote: attNoteEn,
    });
  }

  return {
    ar: `${headerAr}\n\n${momAr}`,
    en: `${headerEn}\n\n${momEn}`,
  };
}
