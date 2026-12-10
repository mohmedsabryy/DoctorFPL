import type {
  CardRiskTier,
  DisciplinaryPhase,
  InjuryPlayerItem,
  InjuryStatusCategory,
  InjuryTeamSummary,
  NewsReturnKind,
} from "./injuries-types";
import type { NextFixture } from "./player-types";
import { parseFplNewsReturnInfo } from "./xpts";

/**
 * Pure Premier League Disciplinary, Availability & Return-GW Engine.
 *
 * Official Premier League yellow-card accumulation rules:
 * - 5 yellow cards in a club's first 19 PL matches  -> 1-match ban
 * - 10 yellow cards in a club's first 32 PL matches -> 2-match ban
 * - 15 yellow cards in all 38 PL matches            -> 3-match ban
 * - 20 yellow cards                                 -> Regulatory commission
 *
 * Crucially, thresholds reset per CLUB match played (not global GW number),
 * and players who already hit 5+ yellows before Match 19 automatically roll
 * forward to the 10-card threshold instead of being mis-flagged as "5/5 danger".
 */

export const PL_CUTOFF_5_MATCH = 19 as const;
export const PL_CUTOFF_10_MATCH = 32 as const;
export const PL_CUTOFF_15_MATCH = 38 as const;

export const RECENT_NEWS_WINDOW_MS = 72 * 60 * 60 * 1000;

export type DisciplinaryInput = {
  yellowCards: number;
  redCards: number;
  status: string;
  minutes: number;
  teamFinishedFixtures: number;
};

export type DisciplinaryProfile = {
  yellowsPer90: number;
  activeThreshold: 5 | 10 | 15 | 20;
  activeCutoffMatch: 19 | 32 | 38;
  matchesUntilReset: number;
  cardsRemainingToBan: number;
  nextBanLength: 1 | 2 | 3;
  riskTier: CardRiskTier;
  alreadyServed5YellowBan: boolean;
};

export function classifyInjuryCategory(
  status: string,
  chanceOfPlaying: number | null
): InjuryStatusCategory {
  if (status === "i") return "injured";
  if (status === "s") return "suspended";
  if (status === "d") return "doubtful";
  if (status === "u") return "unavailable";
  if (
    status === "a" &&
    chanceOfPlaying !== null &&
    chanceOfPlaying > 0 &&
    chanceOfPlaying < 100
  ) {
    return "doubtful";
  }
  return status === "a" ? "available" : "unavailable";
}

export function isDepartedOrLoanedNews(
  status: string,
  news: string | null | undefined
): boolean {
  if (status !== "u") return false;
  const lower = (news ?? "").trim().toLowerCase();
  if (!lower) return true;
  if (
    lower.includes("parent club") ||
    lower.includes("ineligible to face") ||
    lower.includes("international") ||
    lower.includes("afcon") ||
    lower.includes("asian cup") ||
    lower.includes("personal") ||
    lower.includes("compassionate")
  ) {
    return false;
  }
  return (
    lower.includes("loan") ||
    lower.includes("joined ") ||
    lower.includes("transferred") ||
    lower.includes("permanent") ||
    lower.includes("left the club") ||
    lower.includes("released") ||
    lower.includes("contract") ||
    lower.includes("retired") ||
    lower.includes("not included") ||
    lower.includes("signed for")
  );
}

export function isRecentNewsTimestamp(
  newsAddedIso: string | null | undefined,
  nowMs: number
): boolean {
  if (!newsAddedIso) return false;
  const ts = Date.parse(newsAddedIso);
  if (!Number.isFinite(ts)) return false;
  const age = nowMs - ts;
  return age >= -60_000 && age <= RECENT_NEWS_WINDOW_MS;
}

export function computePlayerDisciplinaryProfile(
  input: DisciplinaryInput
): DisciplinaryProfile {
  const yellows = Math.max(0, Math.trunc(input.yellowCards || 0));
  const reds = Math.max(0, Math.trunc(input.redCards || 0));
  const played = Math.max(0, Math.min(38, Math.trunc(input.teamFinishedFixtures || 0)));
  const minutes = Math.max(0, Math.trunc(input.minutes || 0));

  const yellowsPer90 =
    minutes >= 90 ? Math.round(((yellows / minutes) * 90) * 100) / 100 : 0;

  let activeThreshold: 5 | 10 | 15 | 20;
  let activeCutoffMatch: 19 | 32 | 38;
  let nextBanLength: 1 | 2 | 3;

  if (played < PL_CUTOFF_5_MATCH && yellows < 5) {
    activeThreshold = 5;
    activeCutoffMatch = PL_CUTOFF_5_MATCH;
    nextBanLength = 1;
  } else if (played < PL_CUTOFF_10_MATCH && yellows < 10) {
    activeThreshold = 10;
    activeCutoffMatch = PL_CUTOFF_10_MATCH;
    nextBanLength = 2;
  } else if (yellows < 15) {
    activeThreshold = 15;
    activeCutoffMatch = PL_CUTOFF_15_MATCH;
    nextBanLength = 3;
  } else {
    activeThreshold = 20;
    activeCutoffMatch = PL_CUTOFF_15_MATCH;
    nextBanLength = 3;
  }

  const matchesUntilReset = Math.max(0, activeCutoffMatch - played);
  const cardsRemainingToBan = Math.max(0, activeThreshold - yellows);
  const alreadyServed5YellowBan =
    yellows >= 5 && input.status !== "s" && activeThreshold === 10;

  let riskTier: CardRiskTier;
  if (input.status === "s") {
    riskTier = "suspended";
  } else if (cardsRemainingToBan === 1 && matchesUntilReset > 0) {
    riskTier = "one_away";
  } else if (cardsRemainingToBan === 2 && matchesUntilReset > 0) {
    riskTier = "two_away";
  } else if (alreadyServed5YellowBan) {
    riskTier = "past_threshold";
  } else if (yellows > 0 || reds > 0) {
    riskTier = "watch";
  } else {
    riskTier = "clear";
  }

  return {
    yellowsPer90,
    activeThreshold,
    activeCutoffMatch,
    matchesUntilReset,
    cardsRemainingToBan,
    nextBanLength,
    riskTier,
    alreadyServed5YellowBan,
  };
}

export type GameweekWindowMeta = {
  id: number;
  deadlineMs: number;
};

/**
 * Converts FPL's official news calendar return date (`"Expected back 20 Dec"` /
 * `"Suspended until 19 Dec"`) into the exact Gameweek the player is projected
 * to return AND how many upcoming club matches they will miss.
 */
export function resolveExpectedReturnEstimate(params: {
  news: string | null | undefined;
  nextFixtures: ReadonlyArray<NextFixture>;
  upcomingGws: ReadonlyArray<GameweekWindowMeta>;
  nowMs: number;
}): {
  returnKind: NewsReturnKind;
  returnUtcMs: number | null;
  expectedReturnGw: number | null;
  missedMatchesEstimate: number | null;
} {
  const parsed = parseFplNewsReturnInfo(params.news, params.nowMs);
  if (parsed.kind === "none" || parsed.kind === "indefinite" || !parsed.returnUtcMs) {
    return {
      returnKind: parsed.kind,
      returnUtcMs: parsed.returnUtcMs,
      expectedReturnGw: null,
      missedMatchesEstimate: null,
    };
  }

  // Treat a return date ("Expected back 13 Dec") as available for matches on or
  // after the start of that UTC day (minus 6h safety margin for kickoff alignment).
  const eligibleFloorMs = parsed.returnUtcMs - 6 * 60 * 60 * 1000;

  let missedMatches = 0;
  let expectedReturnGw: number | null = null;

  for (const fx of params.nextFixtures) {
    if (!fx.kickoffTime) continue;
    const koMs = Date.parse(fx.kickoffTime);
    if (!Number.isFinite(koMs)) continue;
    if (koMs < eligibleFloorMs) {
      missedMatches += 1;
    } else if (expectedReturnGw === null) {
      expectedReturnGw = fx.gameweekId;
    }
  }

  // If return date lies beyond our next-5 fixture horizon, map via upcoming GW deadlines.
  if (expectedReturnGw === null && params.upcomingGws.length > 0) {
    const byDeadline = [...params.upcomingGws].sort(
      (a, b) => a.deadlineMs - b.deadlineMs
    );
    const matchGw = byDeadline.find(
      (gw) => gw.deadlineMs + 48 * 60 * 60 * 1000 >= eligibleFloorMs
    );
    if (matchGw) {
      expectedReturnGw = matchGw.id;
      const missedByGw = byDeadline.filter(
        (gw) => gw.deadlineMs + 48 * 60 * 60 * 1000 < eligibleFloorMs
      ).length;
      missedMatches = Math.max(missedMatches, missedByGw);
    }
  }

  return {
    returnKind: parsed.kind,
    returnUtcMs: parsed.returnUtcMs,
    expectedReturnGw,
    missedMatchesEstimate: expectedReturnGw !== null ? missedMatches : null,
  };
}

/**
 * Computes the current league-wide Premier League disciplinary threshold phase
 * from club match counts (uses minimum played across active clubs so the 5-card
 * alert stays live until the last club finishes its 19th match).
 */
export function computeLeagueCutoffSummary(
  teamFinishedCounts: ReadonlyArray<number>
): {
  leaguePhase: DisciplinaryPhase;
  leagueThreshold: 5 | 10 | 15;
  leagueCutoffMatch: 19 | 32 | 38;
  leagueMatchesUntilCutoff: number;
} {
  const valid = teamFinishedCounts.filter((n) => Number.isFinite(n) && n >= 0);
  const minPlayed = valid.length > 0 ? Math.min(...valid) : 0;

  if (minPlayed < PL_CUTOFF_5_MATCH) {
    return {
      leaguePhase: "phase_5",
      leagueThreshold: 5,
      leagueCutoffMatch: PL_CUTOFF_5_MATCH,
      leagueMatchesUntilCutoff: Math.max(1, PL_CUTOFF_5_MATCH - minPlayed),
    };
  }
  if (minPlayed < PL_CUTOFF_10_MATCH) {
    return {
      leaguePhase: "phase_10",
      leagueThreshold: 10,
      leagueCutoffMatch: PL_CUTOFF_10_MATCH,
      leagueMatchesUntilCutoff: Math.max(1, PL_CUTOFF_10_MATCH - minPlayed),
    };
  }
  return {
    leaguePhase: "phase_15",
    leagueThreshold: 15,
    leagueCutoffMatch: PL_CUTOFF_15_MATCH,
    leagueMatchesUntilCutoff: Math.max(0, PL_CUTOFF_15_MATCH - minPlayed),
  };
}

/**
 * Ranks 1-yellow-away tightrope players: user's own squad players first, then
 * highest FPL ownership, then fewest matches remaining before reset, then
 * highest booking rate per 90.
 */
export function sortTightropePlayers(
  players: ReadonlyArray<InjuryPlayerItem>,
  ownedIds: ReadonlySet<number>
): InjuryPlayerItem[] {
  return [...players]
    .filter((p) => p.riskTier === "one_away")
    .sort((a, b) => {
      const aOwned = ownedIds.has(a.id) ? 1 : 0;
      const bOwned = ownedIds.has(b.id) ? 1 : 0;
      if (aOwned !== bOwned) return bOwned - aOwned;
      if (b.selectedByPercent !== a.selectedByPercent) {
        return b.selectedByPercent - a.selectedByPercent;
      }
      if (a.matchesUntilReset !== b.matchesUntilReset) {
        return a.matchesUntilReset - b.matchesUntilReset;
      }
      return b.yellowsPer90 - a.yellowsPer90;
    });
}

export function buildInjuryTeamSummaries(params: {
  teams: ReadonlyArray<{
    id: number;
    code: number;
    shortName: string;
    name: string;
    nameAr: string | null;
    finishedFixtures: number;
    nextFixture: NextFixture | null;
  }>;
  players: ReadonlyArray<InjuryPlayerItem>;
}): InjuryTeamSummary[] {
  const byTeam = new Map<number, InjuryTeamSummary>();
  for (const t of params.teams) {
    const played = Math.max(0, Math.min(38, Math.trunc(t.finishedFixtures || 0)));
    byTeam.set(t.id, {
      id: t.id,
      code: t.code,
      shortName: t.shortName,
      name: t.name,
      nameAr: t.nameAr,
      finishedFixtures: played,
      matchesUntil5Reset: Math.max(0, PL_CUTOFF_5_MATCH - played),
      matchesUntil10Reset: Math.max(0, PL_CUTOFF_10_MATCH - played),
      nextFixture: t.nextFixture,
      injuredCount: 0,
      doubtfulCount: 0,
      suspendedCount: 0,
      unavailableCount: 0,
      oneAwayCount: 0,
      twoAwayCount: 0,
      totalYellows: 0,
      totalReds: 0,
    });
  }

  for (const p of params.players) {
    const sum = byTeam.get(p.teamId);
    if (!sum) continue;
    if (p.category === "injured") sum.injuredCount += 1;
    else if (p.category === "doubtful") sum.doubtfulCount += 1;
    else if (p.category === "suspended") sum.suspendedCount += 1;
    else if (p.category === "unavailable" && !p.isDepartedOrLoaned) {
      sum.unavailableCount += 1;
    }

    if (p.riskTier === "one_away") sum.oneAwayCount += 1;
    else if (p.riskTier === "two_away") sum.twoAwayCount += 1;

    sum.totalYellows += p.yellowCards;
    sum.totalReds += p.redCards;
  }

  return Array.from(byTeam.values()).sort((a, b) => {
    const aImpact =
      a.injuredCount + a.suspendedCount + a.doubtfulCount + a.oneAwayCount;
    const bImpact =
      b.injuredCount + b.suspendedCount + b.doubtfulCount + b.oneAwayCount;
    if (bImpact !== aImpact) return bImpact - aImpact;
    return a.shortName.localeCompare(b.shortName);
  });
}
