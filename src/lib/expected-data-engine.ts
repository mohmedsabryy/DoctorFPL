import { evaluateDixonColesSummary } from "@/lib/odds-math";
import type {
  ExpectedClubRow,
  ExpectedDataRawFixture,
  ExpectedGameweekOption,
  ExpectedGwRecap,
  ExpectedMatchCard,
  ExpectedMatchScorerPreview,
  ExpectedPlayerRow,
  ExpectedPlayerSort,
  ExpectedProbTier,
  ExpectedRecapClubRow,
  ExpectedRecapPlayerHighlight,
  ExpectedTeamMetric,
  ExpectedTeamRef,
} from "@/lib/expected-data-types";

/**
 * Pure mathematical & query engine for `/expected-data`.
 *
 * Zero framework or database dependencies so both the Next.js server service
 * and `scripts/expected-data-check.ts` execute the exact same deterministic math.
 */

export const DIFFERENTIAL_OWNERSHIP_CAP = 10;

/**
 * Filters visible Gameweeks for the `/expected-data` upcoming switcher:
 * 1. Suppresses sparse/incomplete Gameweeks (e.g. an early future GW where
 *    bookmakers only priced 1/10 matches, or a finished legacy partial snapshot)
 *    while ALWAYS preserving any actively-playing current GW (`isCurrent &&
 *    unfinishedFixtureCount > 0`) and every GW with `>= 50%` fixture coverage
 *    (natively supporting Blank Gameweeks like 4/4).
 * 2. Drops fully finished Gameweeks (`unfinishedFixtureCount === 0`, already
 *    covered by the dedicated `GW {n} Recap` pill) whenever at least one
 *    upcoming/in-play Gameweek (`unfinishedFixtureCount > 0`) is available.
 */
export function selectVisibleExpectedGameweeks(
  options: ReadonlyArray<ExpectedGameweekOption>
): ExpectedGameweekOption[] {
  if (options.length <= 1) return [...options];
  const covered = options.filter((gw) => {
    const isLiveActiveGw = gw.isCurrent && gw.unfinishedFixtureCount > 0;
    if (isLiveActiveGw) return true;
    if (gw.totalScheduledFixtures <= 0) return gw.fixtureCount > 0;
    const minCoverage = Math.max(1, Math.ceil(gw.totalScheduledFixtures * 0.5));
    return gw.fixtureCount >= minCoverage;
  });
  const base = covered.length > 0 ? covered : [...options];
  const activeOrUpcoming = base.filter((gw) => gw.unfinishedFixtureCount > 0);
  return activeOrUpcoming.length > 0 ? activeOrUpcoming : base;
}

/**
 * Selects the default Gameweek tab for `/expected-data`:
 * - Stays on the active current GW across Day 1, Day 2, and Day 3 as long as
 *   at least one fixture in that GW has not finished yet (showing ALL 10/10
 *   full-GW fixtures, never just the remaining day's fixtures).
 * - Automatically advances to the next upcoming GW (`isNext`) as soon as all
 *   fixtures in the current GW finish (while keeping the full current GW
 *   selectable in the GW switcher until FPL marks the GW `finished: true`).
 */
export function resolveDefaultExpectedGameweek(
  options: ReadonlyArray<ExpectedGameweekOption>,
  nowMs = Date.now()
): ExpectedGameweekOption | null {
  if (options.length === 0) return null;
  return (
    options.find((g) => g.isCurrent && g.unfinishedFixtureCount > 0) ??
    options.find((g) => g.isNext && g.fixtureCount > 0) ??
    options.find((g) => g.deadlineTime && Date.parse(g.deadlineTime) > nowMs) ??
    options.find((g) => g.unfinishedFixtureCount > 0) ??
    options[0] ??
    null
  );
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function round4(v: number): number {
  return Math.round(v * 10000) / 10000;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

/**
 * Largest-remainder rounding so 3-way Win/Draw/Loss percentages always sum to
 * `100` cleanly without off-by-one display drift (`58 + 24 + 18 = 100`).
 */
export function allocateThreeWayPercentages(
  homeProb: number,
  drawProb: number,
  awayProb: number
): [number, number, number] {
  const sum = homeProb + drawProb + awayProb;
  if (!Number.isFinite(sum) || sum <= 0) return [34, 33, 33];

  const exact = [
    (homeProb / sum) * 100,
    (drawProb / sum) * 100,
    (awayProb / sum) * 100,
  ] as const;

  const floors = [Math.floor(exact[0]), Math.floor(exact[1]), Math.floor(exact[2])];
  const remainder = 100 - (floors[0]! + floors[1]! + floors[2]!);
  const order = [0, 1, 2].sort(
    (a, b) => exact[b]! - floors[b]! - (exact[a]! - floors[a]!)
  );

  for (let i = 0; i < remainder; i += 1) {
    const idx = order[i % 3]!;
    floors[idx] = floors[idx]! + 1;
  }

  return [floors[0]!, floors[1]!, floors[2]!];
}

/**
 * Combines independent event probabilities across a Double Gameweek into
 * `P(at least one occurrence) = 1 - Π(1 - p_i)`.
 */
export function combineAtLeastOneProb(probs: ReadonlyArray<number>): number {
  if (probs.length === 0) return 0;
  let missAll = 1;
  for (const p of probs) {
    missAll *= 1 - clamp(p, 0, 0.99);
  }
  return round4(clamp(1 - missAll, 0, 0.99));
}

/**
 * Converts a player's season/per-90 expected assists rate into a conservative
 * match-level anytime assist probability (`1 - exp(-λ_a)`), scaled smoothly by
 * team attacking strength in the fixture, used strictly as a transparent fallback
 * when bookmakers have not listed `player_assists` for a fixture.
 */
export function estimateModelAssistProb(params: {
  xaPer90: number;
  teamExpectedGoals: number;
  positionShort: string;
}): number | null {
  const { xaPer90, teamExpectedGoals, positionShort } = params;
  if (positionShort === "GKP") return null;
  if (!Number.isFinite(xaPer90) || xaPer90 <= 0.01) return null;

  // League average team xG is ~1.42 goals/match; damp ratio to prevent extreme tails
  const teamScale = clamp(Math.pow(Math.max(0.45, teamExpectedGoals) / 1.42, 0.65), 0.65, 1.5);
  // Empirical shrinkage toward modest match rate (assists are noisier than goals)
  const expectedMatchXa = clamp(xaPer90 * 0.88 * teamScale, 0.01, 0.72);
  const pAssist = 1 - Math.exp(-expectedMatchXa);
  return round4(clamp(pAssist, 0.01, 0.52));
}

export function computeGoalOrAssistProb(
  anytimeGoalProb: number,
  anytimeAssistProb: number | null
): number {
  const g = clamp(anytimeGoalProb, 0, 0.95);
  if (anytimeAssistProb === null || !Number.isFinite(anytimeAssistProb)) {
    return round4(g);
  }
  const a = clamp(anytimeAssistProb, 0, 0.85);
  return round4(clamp(1 - (1 - g) * (1 - a), g, 0.97));
}

export type ExpectedPlayerInput = {
  id: number;
  code: number;
  webName: string;
  webNameAr: string | null;
  teamId: number;
  positionId: number;
  positionShort: string;
  nowCost: number;
  selectedByPercent: number;
  status: string;
  chanceOfPlaying: number | null;
  penaltiesOrder: number | null;
  xaPer90: number;
  seasonMinutes: number;
  seasonStarts?: number;
  nextGwId: number | null;
  nextGwXpts: number | null;
  nextGwExpectedMins: number | null;
  /** Per-fixture expected minutes from `xMins 2.0` (used for starter gating across ALL GWs). */
  modelExpectedMinsPerMatch?: number | null;
  /** Highest starting probability (`0..100`) from `xMins 2.0` (used for starter gating across ALL GWs). */
  modelStartPct?: number | null;
};

/**
 * Classifies whether a player is a genuine regular starter (`isLikelyStarter`),
 * strictly preventing bench subs (like a 15-min cameo striker priced conditionally
 * by bookmakers "if starting") from hijacking Top Scorer / Top Differential cards
 * even when inspecting a Gameweek other than `nextGwId`.
 */
export function isPlayerLikelyStarter(
  p: ExpectedPlayerInput,
  minExpectedMins = 55,
  minStartPct = 55
): boolean {
  const isAvailable =
    p.status === "a" ||
    (p.status === "d" && p.chanceOfPlaying !== null && p.chanceOfPlaying >= 75);
  if (!isAvailable) return false;

  const modelMins =
    p.modelExpectedMinsPerMatch !== undefined &&
    p.modelExpectedMinsPerMatch !== null
      ? p.modelExpectedMinsPerMatch
      : p.nextGwExpectedMins;

  if (modelMins !== null && Number.isFinite(modelMins)) {
    if (modelMins < minExpectedMins) return false;
    if (
      p.modelStartPct !== undefined &&
      p.modelStartPct !== null &&
      Number.isFinite(p.modelStartPct) &&
      p.modelStartPct < minStartPct
    ) {
      return false;
    }
    return true;
  }

  // Fallback only when xMins 2.0 forecast is absent: require real starter volume
  if (typeof p.seasonStarts === "number") {
    return p.seasonMinutes >= 360 && p.seasonStarts >= 4;
  }
  return p.seasonMinutes >= 450;
}

/**
 * Builds Club Clean Sheet / xG / 2+ Goals rankings for a single Gameweek,
 * natively aggregating Double Gameweeks cleanly.
 */
export function buildExpectedClubRowsForGw(
  fixtures: ReadonlyArray<ExpectedDataRawFixture>,
  teamsById: ReadonlyMap<number, ExpectedTeamRef>,
  gwId: number
): ExpectedClubRow[] {
  type ClubAccumulator = {
    team: ExpectedTeamRef;
    fixtures: ExpectedClubRow["fixtures"];
    csProbs: number[];
    winProbs: number[];
    score2Probs: number[];
    concede2Probs: number[];
    xgSum: number;
    xgaSum: number;
    hasPinnacle: boolean;
    bookmakersCount: number;
  };

  const map = new Map<number, ClubAccumulator>();

  const pushSide = (
    teamId: number,
    opponentId: number,
    isHome: boolean,
    fx: ExpectedDataRawFixture,
    dc: ReturnType<typeof evaluateDixonColesSummary>
  ) => {
    const team = teamsById.get(teamId);
    const opponent = teamsById.get(opponentId);
    if (!team || !opponent) return;

    const existing = map.get(teamId) ?? {
      team,
      fixtures: [],
      csProbs: [],
      winProbs: [],
      score2Probs: [],
      concede2Probs: [],
      xgSum: 0,
      xgaSum: 0,
      hasPinnacle: false,
      bookmakersCount: 0,
    };

    existing.fixtures.push({
      fixtureId: fx.fixtureId,
      opponent,
      isHome,
      difficulty: isHome ? fx.homeDifficulty : fx.awayDifficulty,
      kickoffTime: fx.kickoffTime,
    });
    existing.csProbs.push(isHome ? fx.homeCleanSheetProb : fx.awayCleanSheetProb);
    existing.winProbs.push(isHome ? fx.homeWinProb : fx.awayWinProb);
    existing.score2Probs.push(
      isHome ? dc.homeScore2PlusProb : dc.awayScore2PlusProb
    );
    existing.concede2Probs.push(
      isHome ? dc.homeConcede2PlusProb : dc.awayConcede2PlusProb
    );
    existing.xgSum += isHome ? fx.homeExpectedGoals : fx.awayExpectedGoals;
    existing.xgaSum += isHome ? fx.awayExpectedGoals : fx.homeExpectedGoals;
    existing.hasPinnacle = existing.hasPinnacle || fx.hasPinnacle;
    existing.bookmakersCount = Math.max(existing.bookmakersCount, fx.bookmakersCount);

    map.set(teamId, existing);
  };

  for (const fx of fixtures) {
    if (fx.gameweekId !== gwId) continue;
    const dc = evaluateDixonColesSummary(fx.homeExpectedGoals, fx.awayExpectedGoals);
    pushSide(fx.homeTeamId, fx.awayTeamId, true, fx, dc);
    pushSide(fx.awayTeamId, fx.homeTeamId, false, fx, dc);
  }

  return [...map.values()].map((acc) => ({
    team: acc.team,
    gameweekId: gwId,
    fixtures: acc.fixtures,
    isDouble: acc.fixtures.length > 1,
    cleanSheetProb: combineAtLeastOneProb(acc.csProbs),
    expectedGoals: round2(acc.xgSum),
    expectedGoalsAgainst: round2(acc.xgaSum),
    score2PlusProb: combineAtLeastOneProb(acc.score2Probs),
    concede2PlusProb: combineAtLeastOneProb(acc.concede2Probs),
    winProb: combineAtLeastOneProb(acc.winProbs),
    hasPinnacle: acc.hasPinnacle,
    bookmakersCount: acc.bookmakersCount,
  }));
}

export function sortExpectedClubRows(
  rows: ReadonlyArray<ExpectedClubRow>,
  metric: ExpectedTeamMetric
): ExpectedClubRow[] {
  return [...rows].sort((a, b) => {
    if (metric === "cleanSheet") {
      if (b.cleanSheetProb !== a.cleanSheetProb) {
        return b.cleanSheetProb - a.cleanSheetProb;
      }
      return a.expectedGoalsAgainst - b.expectedGoalsAgainst;
    }
    if (metric === "expectedGoals") {
      if (b.expectedGoals !== a.expectedGoals) {
        return b.expectedGoals - a.expectedGoals;
      }
      return b.score2PlusProb - a.score2PlusProb;
    }
    if (b.score2PlusProb !== a.score2PlusProb) {
      return b.score2PlusProb - a.score2PlusProb;
    }
    return b.expectedGoals - a.expectedGoals;
  });
}

/**
 * Builds crisp Match Odds cards for a single Gameweek, complete with exact
 * 100%-summing 1X2 percentages, Dixon-Coles derived Over 2.5 / BTTS / 2+ Goals,
 * and top 3 likely goalscorers per club when props are synced.
 */
export function buildExpectedMatchCardsForGw(
  fixtures: ReadonlyArray<ExpectedDataRawFixture>,
  teamsById: ReadonlyMap<number, ExpectedTeamRef>,
  playersById: ReadonlyMap<number, ExpectedPlayerInput>,
  gwId: number
): ExpectedMatchCard[] {
  const out: ExpectedMatchCard[] = [];

  for (const fx of fixtures) {
    if (fx.gameweekId !== gwId) continue;
    const homeTeam = teamsById.get(fx.homeTeamId);
    const awayTeam = teamsById.get(fx.awayTeamId);
    if (!homeTeam || !awayTeam) continue;

    const dc = evaluateDixonColesSummary(fx.homeExpectedGoals, fx.awayExpectedGoals);
    const [homeWinPct, drawPct, awayWinPct] = allocateThreeWayPercentages(
      fx.homeWinProb,
      fx.drawProb,
      fx.awayWinProb
    );

    const homeScorers: ExpectedMatchScorerPreview[] = [];
    const awayScorers: ExpectedMatchScorerPreview[] = [];

    for (const [pIdStr, prop] of Object.entries(fx.playerProps)) {
      const p = playersById.get(Number(pIdStr));
      if (!p) continue;
      if (!isPlayerLikelyStarter(p, 50, 50)) continue;

      const entry: ExpectedMatchScorerPreview = {
        playerId: p.id,
        code: p.code,
        webName: p.webName,
        webNameAr: p.webNameAr,
        positionShort: p.positionShort,
        anytimeGoalProb: round4(prop.anytimeGoalProb),
        nowCost: p.nowCost,
        selectedByPercent: round2(p.selectedByPercent),
      };
      if (p.teamId === fx.homeTeamId) homeScorers.push(entry);
      else if (p.teamId === fx.awayTeamId) awayScorers.push(entry);
    }

    homeScorers.sort((a, b) => b.anytimeGoalProb - a.anytimeGoalProb);
    awayScorers.sort((a, b) => b.anytimeGoalProb - a.anytimeGoalProb);

    const bttsMarket = fx.bttsProb !== null && Number.isFinite(fx.bttsProb);

    out.push({
      fixtureId: fx.fixtureId,
      gameweekId: gwId,
      kickoffTime: fx.kickoffTime,
      homeTeam,
      awayTeam,
      homeWinProb: round4(fx.homeWinProb),
      drawProb: round4(fx.drawProb),
      awayWinProb: round4(fx.awayWinProb),
      homeWinPct,
      drawPct,
      awayWinPct,
      homeExpectedGoals: round2(fx.homeExpectedGoals),
      awayExpectedGoals: round2(fx.awayExpectedGoals),
      homeCleanSheetProb: round4(fx.homeCleanSheetProb),
      awayCleanSheetProb: round4(fx.awayCleanSheetProb),
      over25Prob: round4(fx.over25Prob ?? dc.over25Prob),
      bttsProb: round4(bttsMarket ? fx.bttsProb! : dc.bttsProb),
      bttsSource: bttsMarket ? "market" : "model",
      homeScore2PlusProb: round4(dc.homeScore2PlusProb),
      awayScore2PlusProb: round4(dc.awayScore2PlusProb),
      mostLikelyScore: {
        home: dc.mostLikelyScore.home,
        away: dc.mostLikelyScore.away,
        prob: round4(dc.mostLikelyScore.prob),
      },
      bookmakersCount: fx.bookmakersCount,
      hasPinnacle: fx.hasPinnacle,
      topHomeScorers: homeScorers.slice(0, 3),
      topAwayScorers: awayScorers.slice(0, 3),
    });
  }

  return out.sort((a, b) => {
    const ka = a.kickoffTime ?? "";
    const kb = b.kickoffTime ?? "";
    if (ka !== kb) return ka.localeCompare(kb);
    return a.fixtureId - b.fixtureId;
  });
}

/**
 * Builds Player Goalscorer & Assist probabilities for a single Gameweek,
 * DGW-aggregating across multiple fixtures when applicable and aligning `xPts`
 * strictly with DoctorFPL's unified `/players` & `/planner` projection engine.
 */
export function buildExpectedPlayerRowsForGw(
  fixtures: ReadonlyArray<ExpectedDataRawFixture>,
  teamsById: ReadonlyMap<number, ExpectedTeamRef>,
  playersById: ReadonlyMap<number, ExpectedPlayerInput>,
  gwId: number
): ExpectedPlayerRow[] {
  type PlayerAcc = {
    player: ExpectedPlayerInput;
    team: ExpectedTeamRef;
    fixtures: ExpectedPlayerRow["fixtures"];
    goalProbs: number[];
    marketAssistProbs: number[];
    modelAssistProbs: number[];
    impliedXgSum: number;
    bookmakersCount: number;
  };

  const accByPlayer = new Map<number, PlayerAcc>();

  for (const fx of fixtures) {
    if (fx.gameweekId !== gwId) continue;
    for (const [pIdStr, prop] of Object.entries(fx.playerProps)) {
      const pId = Number(pIdStr);
      const player = playersById.get(pId);
      if (!player) continue;
      if (player.teamId !== fx.homeTeamId && player.teamId !== fx.awayTeamId) continue;

      const isHome = player.teamId === fx.homeTeamId;
      const team = teamsById.get(player.teamId);
      const opponent = teamsById.get(isHome ? fx.awayTeamId : fx.homeTeamId);
      if (!team || !opponent) continue;

      const acc = accByPlayer.get(pId) ?? {
        player,
        team,
        fixtures: [],
        goalProbs: [],
        marketAssistProbs: [],
        modelAssistProbs: [],
        impliedXgSum: 0,
        bookmakersCount: 0,
      };

      acc.fixtures.push({
        fixtureId: fx.fixtureId,
        opponent,
        isHome,
        difficulty: isHome ? fx.homeDifficulty : fx.awayDifficulty,
        kickoffTime: fx.kickoffTime,
      });
      acc.goalProbs.push(prop.anytimeGoalProb);
      if (prop.anytimeAssistProb !== null && Number.isFinite(prop.anytimeAssistProb)) {
        acc.marketAssistProbs.push(prop.anytimeAssistProb);
      } else {
        const teamXg = isHome ? fx.homeExpectedGoals : fx.awayExpectedGoals;
        const est = estimateModelAssistProb({
          xaPer90: player.xaPer90,
          teamExpectedGoals: teamXg,
          positionShort: player.positionShort,
        });
        if (est !== null) acc.modelAssistProbs.push(est);
      }
      acc.impliedXgSum += prop.impliedXgGivenStart;
      acc.bookmakersCount = Math.max(acc.bookmakersCount, prop.bookmakersCount);

      accByPlayer.set(pId, acc);
    }
  }

  const rows: ExpectedPlayerRow[] = [];
  for (const acc of accByPlayer.values()) {
    const p = acc.player;
    const anytimeGoalProb = combineAtLeastOneProb(acc.goalProbs);
    const hasMarketAssist = acc.marketAssistProbs.length > 0;
    const anytimeAssistProb = hasMarketAssist
      ? combineAtLeastOneProb(acc.marketAssistProbs)
      : acc.modelAssistProbs.length > 0
        ? combineAtLeastOneProb(acc.modelAssistProbs)
        : null;
    const goalOrAssistProb = computeGoalOrAssistProb(anytimeGoalProb, anytimeAssistProb);
    const isDifferential = p.selectedByPercent < DIFFERENTIAL_OWNERSHIP_CAP;
    const isAvailableForDifferential =
      p.status === "a" ||
      (p.status === "d" && p.chanceOfPlaying !== null && p.chanceOfPlaying >= 75);
    const xPts =
      p.nextGwId === gwId && p.nextGwXpts !== null ? round2(p.nextGwXpts) : null;
    const expectedMins =
      p.nextGwId === gwId && p.nextGwExpectedMins !== null
        ? Math.round(p.nextGwExpectedMins)
        : null;
    const isLikelyStarter = isPlayerLikelyStarter(p, 55, 55);

    rows.push({
      playerId: p.id,
      code: p.code,
      webName: p.webName,
      webNameAr: p.webNameAr,
      team: acc.team,
      positionId: p.positionId,
      positionShort: p.positionShort,
      nowCost: p.nowCost,
      selectedByPercent: round2(p.selectedByPercent),
      status: p.status,
      chanceOfPlaying: p.chanceOfPlaying,
      penaltiesOrder: p.penaltiesOrder,
      gameweekId: gwId,
      fixtures: acc.fixtures,
      isDouble: acc.fixtures.length > 1,
      anytimeGoalProb,
      anytimeAssistProb,
      assistSource: hasMarketAssist ? "market" : "model",
      goalOrAssistProb,
      impliedXg: round2(acc.impliedXgSum),
      xPts,
      expectedMins,
      seasonMinutes: p.seasonMinutes,
      bookmakersCount: acc.bookmakersCount,
      isDifferential,
      isAvailableForDifferential,
      isLikelyStarter,
    });
  }

  return sortExpectedPlayers(rows, "goalProb");
}

/**
 * Selects the top low-ownership Differential targets (`Own < 10%`, fit/available)
 * ranked by sharp bookmaker anytime goal probability (tie-broken by Goal-or-Assist %
 * then `xPts`).
 */
export function selectDifferentialPicks(
  players: ReadonlyArray<ExpectedPlayerRow>,
  maxCount = 5,
  maxOwnership = DIFFERENTIAL_OWNERSHIP_CAP
): ExpectedPlayerRow[] {
  const candidates = [...players].filter(
    (p) =>
      p.selectedByPercent < maxOwnership &&
      p.isLikelyStarter &&
      (p.xPts === null || p.xPts >= 2.5) &&
      p.anytimeGoalProb >= 0.16 &&
      p.positionShort !== "GKP"
  );
  // Prefer multi-bookmaker consensus (`>= 2` books) whenever enough candidates
  // qualify so single-bookmaker outlier quotes don't hijack the Top Differential.
  const multiBook = candidates.filter((p) => p.bookmakersCount >= 2);
  const pool = multiBook.length >= maxCount ? multiBook : candidates;

  return pool
    .sort((a, b) => {
      if (b.anytimeGoalProb !== a.anytimeGoalProb) {
        return b.anytimeGoalProb - a.anytimeGoalProb;
      }
      if (b.goalOrAssistProb !== a.goalOrAssistProb) {
        return b.goalOrAssistProb - a.goalOrAssistProb;
      }
      return (b.xPts ?? 0) - (a.xPts ?? 0);
    })
    .slice(0, maxCount);
}

export function sortExpectedPlayers(
  rows: ReadonlyArray<ExpectedPlayerRow>,
  sort: ExpectedPlayerSort
): ExpectedPlayerRow[] {
  return [...rows].sort((a, b) => {
    switch (sort) {
      case "returnProb":
        if (b.goalOrAssistProb !== a.goalOrAssistProb) {
          return b.goalOrAssistProb - a.goalOrAssistProb;
        }
        return b.anytimeGoalProb - a.anytimeGoalProb;
      case "assistProb": {
        const aa = a.anytimeAssistProb ?? -1;
        const ba = b.anytimeAssistProb ?? -1;
        if (ba !== aa) return ba - aa;
        return b.goalOrAssistProb - a.goalOrAssistProb;
      }
      case "xPts": {
        const ax = a.xPts ?? -1;
        const bx = b.xPts ?? -1;
        if (bx !== ax) return bx - ax;
        return b.anytimeGoalProb - a.anytimeGoalProb;
      }
      case "ownership":
        if (a.selectedByPercent !== b.selectedByPercent) {
          return a.selectedByPercent - b.selectedByPercent;
        }
        return b.anytimeGoalProb - a.anytimeGoalProb;
      case "price":
        if (a.nowCost !== b.nowCost) return a.nowCost - b.nowCost;
        return b.anytimeGoalProb - a.anytimeGoalProb;
      case "goalProb":
      default:
        if (b.anytimeGoalProb !== a.anytimeGoalProb) {
          return b.anytimeGoalProb - a.anytimeGoalProb;
        }
        return b.goalOrAssistProb - a.goalOrAssistProb;
    }
  });
}

export function filterAndSortExpectedPlayers(
  rows: ReadonlyArray<ExpectedPlayerRow>,
  options: {
    search: string;
    position: string; // "ALL" | "GKP" | "DEF" | "MID" | "FWD"
    teamId: number | null;
    differentialsOnly: boolean;
    availableOnly: boolean;
    sort: ExpectedPlayerSort;
  }
): ExpectedPlayerRow[] {
  const q = options.search.trim().toLowerCase();
  const filtered = rows.filter((p) => {
    if (options.position !== "ALL" && p.positionShort !== options.position) {
      return false;
    }
    if (options.teamId !== null && p.team.id !== options.teamId) {
      return false;
    }
    if (options.differentialsOnly && !p.isDifferential) {
      return false;
    }
    if (options.availableOnly && !p.isLikelyStarter) {
      return false;
    }
    if (q.length > 0) {
      const hay = [
        p.webName,
        p.webNameAr ?? "",
        p.team.name,
        p.team.nameAr ?? "",
        p.team.shortName,
        p.team.shortNameAr ?? "",
      ]
        .join(" ")
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  return sortExpectedPlayers(filtered, options.sort);
}

/**
 * Semantic strength tier for graduated horizontal bars and stat chips.
 */
export function resolveProbabilityTier(
  value: number,
  kind: "cleanSheet" | "expectedGoals" | "score2Plus" | "goalProb" | "returnProb"
): ExpectedProbTier {
  if (kind === "cleanSheet") {
    if (value >= 0.42) return "elite";
    if (value >= 0.32) return "strong";
    if (value >= 0.22) return "mid";
    return "low";
  }
  if (kind === "expectedGoals") {
    if (value >= 2.0) return "elite";
    if (value >= 1.55) return "strong";
    if (value >= 1.15) return "mid";
    return "low";
  }
  if (kind === "score2Plus") {
    if (value >= 0.58) return "elite";
    if (value >= 0.44) return "strong";
    if (value >= 0.3) return "mid";
    return "low";
  }
  if (kind === "goalProb") {
    if (value >= 0.42) return "elite";
    if (value >= 0.28) return "strong";
    if (value >= 0.16) return "mid";
    return "low";
  }
  // returnProb
  if (value >= 0.52) return "elite";
  if (value >= 0.36) return "strong";
  if (value >= 0.22) return "mid";
  return "low";
}

/**
 * Official Fantasy Premier League FDR chip styling (`1` Dark Green -> `5` Deep Burgundy)
 * backed strictly by DoctorFPL CSS design tokens.
 */
export function fdrChipClass(difficulty: number | null): string {
  switch (difficulty) {
    case 1:
      return "bg-fdr-1 text-white";
    case 2:
      return "bg-fdr-2 text-navy-deep";
    case 3:
      return "bg-fdr-3 text-navy";
    case 4:
      return "bg-fdr-4 text-white";
    case 5:
      return "bg-fdr-5 text-white";
    default:
      return "bg-slate-100 text-slate-600";
  }
}

export type ExpectedRecapStatRowInput = {
  playerId: number;
  points: number;
  goals: number;
  minutes: number;
  expectedGoals: number;
  expectedAssists: number;
};

export type ExpectedRecapFixtureInput = {
  fixtureId: number;
  homeTeamId: number;
  awayTeamId: number;
  homeDifficulty: number | null;
  awayDifficulty: number | null;
  homeScore: number;
  awayScore: number;
};

/**
 * Computes interval-weighted Overall captaincy percentage & manager count for
 * a player from `LiveTickSnapshotV1` (`nearBands` + `top10kEo` + `totalManagers`).
 */
export function estimateOverallCaptaincyFromTick(params: {
  playerId: number;
  totalManagers: number;
  top10kCapTenths: number | null;
  nearBands: ReadonlyArray<{ centerRank: number; capTenths: number }>;
}): { count: number; pct: number } | null {
  const { totalManagers, top10kCapTenths, nearBands } = params;
  if (!Number.isFinite(totalManagers) || totalManagers <= 0) return null;

  const points: Array<{ rank: number; frac: number }> = [];
  if (top10kCapTenths !== null && Number.isFinite(top10kCapTenths)) {
    points.push({ rank: 5_000, frac: clamp(top10kCapTenths / 1000, 0, 1) });
  }
  for (const b of nearBands) {
    if (b.centerRank > 10_000 && Number.isFinite(b.capTenths)) {
      points.push({
        rank: b.centerRank,
        frac: clamp(b.capTenths / 1000, 0, 1),
      });
    }
  }
  if (points.length === 0) return null;
  points.sort((a, b) => a.rank - b.rank);

  let weightedCap = 0;
  let totalSpan = 0;
  for (let i = 0; i < points.length; i += 1) {
    const left =
      i === 0 ? 1 : (points[i - 1]!.rank + points[i]!.rank) / 2;
    const right =
      i === points.length - 1
        ? totalManagers
        : (points[i]!.rank + points[i + 1]!.rank) / 2;
    const span = Math.max(0, right - left);
    weightedCap += span * points[i]!.frac;
    totalSpan += span;
  }
  if (totalSpan <= 0) return null;

  const overallFrac = clamp(weightedCap / totalSpan, 0, 1);
  return {
    count: Math.round(overallFrac * totalManagers),
    pct: Math.round(overallFrac * 1000) / 10,
  };
}

/**
 * Pure deterministic builder for a finished Gameweek's Recap (`GW {n} Recap`),
 * aggregating all 9 headline metrics + full 20-club actual `xG` & `xGC` rankings.
 */
export function buildExpectedGwRecap(params: {
  gameweekId: number;
  averageScore: number | null;
  highestScore: number | null;
  mostCaptainedId: number | null;
  mostCaptainedCount?: number | null;
  mostCaptainedPct?: number | null;
  mostBoughtId: number | null;
  mostBoughtCount?: number | null;
  statRows: ReadonlyArray<ExpectedRecapStatRowInput>;
  fixtures: ReadonlyArray<ExpectedRecapFixtureInput>;
  teamXgcByTeamId: ReadonlyMap<number, number>;
  teamsById: ReadonlyMap<number, ExpectedTeamRef>;
  playersById: ReadonlyMap<number, ExpectedPlayerInput>;
}): ExpectedGwRecap | null {
  const {
    gameweekId,
    averageScore,
    highestScore,
    mostCaptainedId,
    mostCaptainedCount = null,
    mostCaptainedPct = null,
    mostBoughtId,
    mostBoughtCount = null,
    statRows,
    fixtures,
    teamXgcByTeamId,
    teamsById,
    playersById,
  } = params;

  if (statRows.length === 0 && fixtures.length === 0) return null;

  // Aggregate per-player totals across the GW (DGW-safe!)
  type PlayerGwAgg = {
    player: ExpectedPlayerInput;
    team: ExpectedTeamRef;
    points: number;
    goals: number;
    minutes: number;
    xg: number;
    xa: number;
  };
  const aggByPlayer = new Map<number, PlayerGwAgg>();
  const teamXgSum = new Map<number, number>();

  for (const r of statRows) {
    const p = playersById.get(r.playerId);
    if (!p) continue;
    const team = teamsById.get(p.teamId);
    if (!team) continue;

    const prev = aggByPlayer.get(r.playerId) ?? {
      player: p,
      team,
      points: 0,
      goals: 0,
      minutes: 0,
      xg: 0,
      xa: 0,
    };
    prev.points += r.points;
    prev.goals += r.goals;
    prev.minutes += r.minutes;
    prev.xg += r.expectedGoals;
    prev.xa += r.expectedAssists;
    aggByPlayer.set(r.playerId, prev);

    teamXgSum.set(p.teamId, (teamXgSum.get(p.teamId) ?? 0) + r.expectedGoals);
  }

  const allAggs = [...aggByPlayer.values()];
  const playedAggs = allAggs.filter((a) => a.minutes > 0);

  const toHighlight = (
    p: ExpectedPlayerInput | undefined,
    value: number | null,
    pct: number | null = null
  ): ExpectedRecapPlayerHighlight | null => {
    if (!p) return null;
    const team = teamsById.get(p.teamId);
    if (!team) return null;
    return {
      playerId: p.id,
      code: p.code,
      webName: p.webName,
      webNameAr: p.webNameAr,
      team,
      value,
      pct,
    };
  };

  const mostCaptained =
    mostCaptainedId !== null
      ? toHighlight(
          playersById.get(mostCaptainedId),
          mostCaptainedCount,
          mostCaptainedPct
        )
      : null;
  const mostBought =
    mostBoughtId !== null
      ? toHighlight(playersById.get(mostBoughtId), mostBoughtCount)
      : null;

  const topPointsAgg = [...allAggs].sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    return b.xg - a.xg;
  })[0];
  const mostPoints = topPointsAgg
    ? toHighlight(topPointsAgg.player, topPointsAgg.points)
    : null;

  const topXgAgg = [...playedAggs].sort((a, b) => {
    if (b.xg !== a.xg) return b.xg - a.xg;
    return b.points - a.points;
  })[0];
  const mostXg =
    topXgAgg && topXgAgg.xg > 0
      ? toHighlight(topXgAgg.player, round2(topXgAgg.xg))
      : null;

  const topXaAgg = [...playedAggs].sort((a, b) => {
    if (b.xa !== a.xa) return b.xa - a.xa;
    return b.points - a.points;
  })[0];
  const mostXa =
    topXaAgg && topXaAgg.xa > 0
      ? toHighlight(topXaAgg.player, round2(topXaAgg.xa))
      : null;

  const topOverAgg = [...playedAggs]
    .filter((a) => a.goals > 0)
    .sort((a, b) => {
      const da = a.goals - a.xg;
      const db = b.goals - b.xg;
      if (db !== da) return db - da;
      return b.goals - a.goals;
    })[0];
  const xgOverperformer =
    topOverAgg && topOverAgg.goals - topOverAgg.xg > 0
      ? toHighlight(topOverAgg.player, round2(topOverAgg.goals - topOverAgg.xg))
      : null;

  const topUnderAgg = [...playedAggs]
    .filter((a) => a.xg > 0)
    .sort((a, b) => {
      const da = a.goals - a.xg;
      const db = b.goals - b.xg;
      if (da !== db) return da - db;
      return b.xg - a.xg;
    })[0];
  const xgUnderperformer =
    topUnderAgg && topUnderAgg.goals - topUnderAgg.xg < 0
      ? toHighlight(
          topUnderAgg.player,
          round2(topUnderAgg.goals - topUnderAgg.xg)
        )
      : null;

  // Build Club xG & xGC rows
  type ClubAcc = {
    team: ExpectedTeamRef;
    fixtures: ExpectedRecapClubRow["fixtures"];
    goalsFor: number;
    goalsAgainst: number;
    oppXgFallback: number;
  };
  const clubMap = new Map<number, ClubAcc>();
  const addClubSide = (
    teamId: number,
    opponentId: number,
    isHome: boolean,
    difficulty: number | null,
    fixtureId: number,
    gf: number,
    ga: number
  ) => {
    const team = teamsById.get(teamId);
    const opponent = teamsById.get(opponentId);
    if (!team || !opponent) return;
    const acc = clubMap.get(teamId) ?? {
      team,
      fixtures: [],
      goalsFor: 0,
      goalsAgainst: 0,
      oppXgFallback: 0,
    };
    acc.fixtures.push({
      fixtureId,
      opponent,
      isHome,
      difficulty,
      goalsFor: gf,
      goalsAgainst: ga,
    });
    acc.goalsFor += gf;
    acc.goalsAgainst += ga;
    acc.oppXgFallback += teamXgSum.get(opponentId) ?? 0;
    clubMap.set(teamId, acc);
  };

  for (const fx of fixtures) {
    addClubSide(
      fx.homeTeamId,
      fx.awayTeamId,
      true,
      fx.homeDifficulty,
      fx.fixtureId,
      fx.homeScore,
      fx.awayScore
    );
    addClubSide(
      fx.awayTeamId,
      fx.homeTeamId,
      false,
      fx.awayDifficulty,
      fx.fixtureId,
      fx.awayScore,
      fx.homeScore
    );
  }

  const clubs: ExpectedRecapClubRow[] = [...clubMap.values()].map((acc) => {
    const liveXgc = teamXgcByTeamId.get(acc.team.id);
    const xgc =
      liveXgc !== undefined && Number.isFinite(liveXgc)
        ? liveXgc
        : acc.oppXgFallback;
    return {
      team: acc.team,
      fixtures: acc.fixtures,
      xg: round2(teamXgSum.get(acc.team.id) ?? 0),
      xgc: round2(xgc),
      goalsFor: acc.goalsFor,
      goalsAgainst: acc.goalsAgainst,
    };
  });

  const sortedByAttack = [...clubs].sort((a, b) => {
    if (b.xg !== a.xg) return b.xg - a.xg;
    return b.goalsFor - a.goalsFor;
  });
  const sortedByDefence = [...clubs].sort((a, b) => {
    if (a.xgc !== b.xgc) return a.xgc - b.xgc;
    return a.goalsAgainst - b.goalsAgainst;
  });

  const bestAttack = sortedByAttack[0]
    ? { team: sortedByAttack[0].team, value: sortedByAttack[0].xg }
    : null;
  const bestDefence = sortedByDefence[0]
    ? { team: sortedByDefence[0].team, value: sortedByDefence[0].xgc }
    : null;

  return {
    gameweekId,
    averageScore,
    highestScore,
    mostCaptained,
    mostBought,
    mostPoints,
    mostXg,
    mostXa,
    xgOverperformer,
    xgUnderperformer,
    bestAttack,
    bestDefence,
    clubs: sortedByAttack,
  };
}
