/**
 * Pure domain types & runtime sanitizers for DoctorFPL Market Odds & ClubElo snapshots.
 *
 * Stored compactly inside Postgres `SiteSetting` (zero schema migration risk) so:
 * - Every user read is 100% cache-backed (`0` external API calls per visitor).
 * - Both `xPts V2` (Planner + Ask Doctor + Players) AND the upcoming dedicated
 *   Match/Player Probabilities page share the exact same vig-removed probabilities.
 */

export const MARKET_ODDS_SNAPSHOT_KEY = "market_odds_snapshot_v1";
export const MARKET_ODDS_LEDGER_KEY = "market_odds_ledger_v1";
export const CLUB_ELO_SNAPSHOT_KEY = "club_elo_snapshot_v1";

export type OddsSyncSlotId = "T36h" | "T12h" | "T90m";

export type MarketPlayerProp = {
  /** Vig-removed fair probability (`0..1`) of scoring `>= 1` goal assuming player starts. */
  anytimeGoalProb: number;
  /** Vig-removed fair probability (`0..1`) of recording `>= 1` assist assuming start (`null` if unavailable). */
  anytimeAssistProb: number | null;
  /** Poisson conditional expected goals (`-ln(1 - anytimeGoalProb)`) given start. */
  impliedXgGivenStart: number;
  /** Poisson conditional expected assists (`-ln(1 - anytimeAssistProb)`) given start (`null` if unavailable). */
  impliedXaGivenStart: number | null;
  /** Number of bookmakers pricing this player. */
  bookmakersCount: number;
  updatedAt: string;
};

export type MarketFixtureOdds = {
  /** Official FPL `Fixture.id` in Postgres. */
  fixtureId: number;
  /** Official FPL `Gameweek.id` (`1..38`). */
  gameweekId: number;
  homeTeamId: number;
  awayTeamId: number;
  kickoffTime: string | null;
  /** Upstream The Odds API event identifier (reused for player props with `0` extra `/events` calls). */
  oddsEventId: string;
  /** Fair vig-removed 1X2 probabilities (`homeWinProb + drawProb + awayWinProb = 1`). */
  homeWinProb: number;
  drawProb: number;
  awayWinProb: number;
  /** Fair vig-removed Over 2.5 total goals probability (`null` if market unavailable). */
  over25Prob: number | null;
  /** Fair vig-removed Both Teams To Score probability (`null` if market unavailable). */
  bttsProb: number | null;
  /** Dixon-Coles inverted market-implied expected goals for Home & Away sides. */
  homeExpectedGoals: number;
  awayExpectedGoals: number;
  /** Dixon-Coles market-implied clean sheet probabilities (`0..1`). */
  homeCleanSheetProb: number;
  awayCleanSheetProb: number;
  bookmakersCount: number;
  hasPinnacle: boolean;
  updatedAt: string;
  /** Per-player market props keyed by official FPL `Player.id` (strictly scoped to the 2 playing clubs). */
  playerProps: Record<number, MarketPlayerProp>;
};

export type MarketOddsSnapshot = {
  version: 1;
  updatedAt: string;
  matchUpdatedAt: string | null;
  propsUpdatedAt: string | null;
  fixturesById: Record<number, MarketFixtureOdds>;
};

export type MarketOddsQuotaLedger = {
  version: 1;
  /** UTC year-month key (`YYYY-MM`) — auto-resets on the 1st of each month at 00:00 UTC. */
  monthKey: string;
  monthlyCap: number;
  usedThisMonth: number;
  /** Exact `x-requests-remaining` header reported by The Odds API on the last live call. */
  remainingReported: number | null;
  lastMatchSyncAt: string | null;
  lastPropsSyncAt: string | null;
  /** Tracks executed deadline-window prop slots per GW so re-runs never double-spend credits. */
  propsSyncedSlotsByGw: Record<number, OddsSyncSlotId[]>;
  /** Tracks which GWs already fetched `player_assists` on the final pre-deadline slot. */
  assistsSyncedGwIds: number[];
  lastMode: "full" | "lean" | "emergency_match_only" | "halted";
  lastError: string | null;
};

export type ClubEloEntry = {
  elo: number;
  rank: number | null;
  clubName: string;
};

export type ClubEloSnapshot = {
  version: 1;
  updatedAt: string;
  asOfDate: string;
  eloByTeamId: Record<number, ClubEloEntry>;
};

function finiteNum(val: unknown): number | null {
  return typeof val === "number" && Number.isFinite(val) ? val : null;
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

export function getUtcMonthKey(nowMs = Date.now()): string {
  const d = new Date(nowMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

export function createEmptyMarketOddsSnapshot(): MarketOddsSnapshot {
  return {
    version: 1,
    updatedAt: new Date(0).toISOString(),
    matchUpdatedAt: null,
    propsUpdatedAt: null,
    fixturesById: {},
  };
}

export function createDefaultMarketOddsLedger(
  nowMs = Date.now()
): MarketOddsQuotaLedger {
  return {
    version: 1,
    monthKey: getUtcMonthKey(nowMs),
    monthlyCap: 500,
    usedThisMonth: 0,
    remainingReported: null,
    lastMatchSyncAt: null,
    lastPropsSyncAt: null,
    propsSyncedSlotsByGw: {},
    assistsSyncedGwIds: [],
    lastMode: "full",
    lastError: null,
  };
}

export function parseMarketOddsSnapshot(raw: unknown): MarketOddsSnapshot {
  const fallback = createEmptyMarketOddsSnapshot();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fallback;
  const obj = raw as Record<string, unknown>;
  const rawFixtures = obj.fixturesById;
  const fixturesById: Record<number, MarketFixtureOdds> = {};

  if (rawFixtures && typeof rawFixtures === "object" && !Array.isArray(rawFixtures)) {
    for (const [k, v] of Object.entries(rawFixtures as Record<string, unknown>)) {
      const fxId = Number(k);
      if (!Number.isInteger(fxId) || fxId <= 0 || !v || typeof v !== "object") continue;
      const f = v as Record<string, unknown>;
      const gwId = finiteNum(f.gameweekId);
      const hId = finiteNum(f.homeTeamId);
      const aId = finiteNum(f.awayTeamId);
      const hXg = finiteNum(f.homeExpectedGoals);
      const aXg = finiteNum(f.awayExpectedGoals);
      const hCs = finiteNum(f.homeCleanSheetProb);
      const aCs = finiteNum(f.awayCleanSheetProb);
      const hWin = finiteNum(f.homeWinProb);
      const draw = finiteNum(f.drawProb);
      const aWin = finiteNum(f.awayWinProb);
      if (
        gwId === null ||
        hId === null ||
        aId === null ||
        hXg === null ||
        aXg === null ||
        hCs === null ||
        aCs === null ||
        hWin === null ||
        draw === null ||
        aWin === null
      ) {
        continue;
      }

      const playerProps: Record<number, MarketPlayerProp> = {};
      if (f.playerProps && typeof f.playerProps === "object" && !Array.isArray(f.playerProps)) {
        for (const [pk, pv] of Object.entries(f.playerProps as Record<string, unknown>)) {
          const pId = Number(pk);
          if (!Number.isInteger(pId) || pId <= 0 || !pv || typeof pv !== "object") continue;
          const pObj = pv as Record<string, unknown>;
          const gProb = finiteNum(pObj.anytimeGoalProb);
          const impXg = finiteNum(pObj.impliedXgGivenStart);
          if (gProb === null || impXg === null) continue;
          const aProb = finiteNum(pObj.anytimeAssistProb);
          const impXa = finiteNum(pObj.impliedXaGivenStart);
          playerProps[pId] = {
            anytimeGoalProb: clamp(gProb, 0.002, 0.85),
            anytimeAssistProb: aProb !== null ? clamp(aProb, 0.002, 0.72) : null,
            impliedXgGivenStart: clamp(impXg, 0.002, 2.2),
            impliedXaGivenStart: impXa !== null ? clamp(impXa, 0.002, 1.5) : null,
            bookmakersCount: Math.max(1, Math.trunc(finiteNum(pObj.bookmakersCount) ?? 1)),
            updatedAt: typeof pObj.updatedAt === "string" ? pObj.updatedAt : new Date().toISOString(),
          };
        }
      }

      const over25 = finiteNum(f.over25Prob);
      const btts = finiteNum(f.bttsProb);
      fixturesById[fxId] = {
        fixtureId: fxId,
        gameweekId: Math.trunc(gwId),
        homeTeamId: Math.trunc(hId),
        awayTeamId: Math.trunc(aId),
        kickoffTime: typeof f.kickoffTime === "string" ? f.kickoffTime : null,
        oddsEventId: typeof f.oddsEventId === "string" ? f.oddsEventId : "",
        homeWinProb: clamp(hWin, 0.01, 0.96),
        drawProb: clamp(draw, 0.02, 0.65),
        awayWinProb: clamp(aWin, 0.01, 0.96),
        over25Prob: over25 !== null ? clamp(over25, 0.05, 0.95) : null,
        bttsProb: btts !== null ? clamp(btts, 0.05, 0.95) : null,
        homeExpectedGoals: clamp(hXg, 0.2, 4.5),
        awayExpectedGoals: clamp(aXg, 0.2, 4.5),
        homeCleanSheetProb: clamp(hCs, 0.02, 0.85),
        awayCleanSheetProb: clamp(aCs, 0.02, 0.85),
        bookmakersCount: Math.max(1, Math.trunc(finiteNum(f.bookmakersCount) ?? 1)),
        hasPinnacle: Boolean(f.hasPinnacle),
        updatedAt: typeof f.updatedAt === "string" ? f.updatedAt : new Date().toISOString(),
        playerProps,
      };
    }
  }

  return {
    version: 1,
    updatedAt: typeof obj.updatedAt === "string" ? obj.updatedAt : fallback.updatedAt,
    matchUpdatedAt: typeof obj.matchUpdatedAt === "string" ? obj.matchUpdatedAt : null,
    propsUpdatedAt: typeof obj.propsUpdatedAt === "string" ? obj.propsUpdatedAt : null,
    fixturesById,
  };
}

export function parseMarketOddsLedger(
  raw: unknown,
  nowMs = Date.now()
): MarketOddsQuotaLedger {
  const curMonth = getUtcMonthKey(nowMs);
  const def = createDefaultMarketOddsLedger(nowMs);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return def;
  const obj = raw as Record<string, unknown>;
  const storedMonth = typeof obj.monthKey === "string" ? obj.monthKey : curMonth;

  // Auto-reset cleanly on the 1st of every UTC month (matches The Odds API billing reset!)
  if (storedMonth !== curMonth) {
    return def;
  }

  const slotsByGw: Record<number, OddsSyncSlotId[]> = {};
  if (
    obj.propsSyncedSlotsByGw &&
    typeof obj.propsSyncedSlotsByGw === "object" &&
    !Array.isArray(obj.propsSyncedSlotsByGw)
  ) {
    for (const [k, v] of Object.entries(obj.propsSyncedSlotsByGw as Record<string, unknown>)) {
      const gw = Number(k);
      if (!Number.isInteger(gw) || gw < 1 || gw > 38 || !Array.isArray(v)) continue;
      const valid = v.filter(
        (s): s is OddsSyncSlotId => s === "T36h" || s === "T12h" || s === "T90m"
      );
      if (valid.length > 0) slotsByGw[gw] = valid;
    }
  }

  const assistsGws = Array.isArray(obj.assistsSyncedGwIds)
    ? obj.assistsSyncedGwIds
        .map((n) => Number(n))
        .filter((n) => Number.isInteger(n) && n >= 1 && n <= 38)
    : [];

  const mode = obj.lastMode;
  return {
    version: 1,
    monthKey: curMonth,
    monthlyCap: Math.max(100, Math.trunc(finiteNum(obj.monthlyCap) ?? 500)),
    usedThisMonth: Math.max(0, Math.trunc(finiteNum(obj.usedThisMonth) ?? 0)),
    remainingReported:
      finiteNum(obj.remainingReported) !== null
        ? Math.max(0, Math.trunc(finiteNum(obj.remainingReported)!))
        : null,
    lastMatchSyncAt: typeof obj.lastMatchSyncAt === "string" ? obj.lastMatchSyncAt : null,
    lastPropsSyncAt: typeof obj.lastPropsSyncAt === "string" ? obj.lastPropsSyncAt : null,
    propsSyncedSlotsByGw: slotsByGw,
    assistsSyncedGwIds: assistsGws,
    lastMode:
      mode === "full" ||
      mode === "lean" ||
      mode === "emergency_match_only" ||
      mode === "halted"
        ? mode
        : "full",
    lastError: typeof obj.lastError === "string" ? obj.lastError : null,
  };
}

export function parseClubEloSnapshot(raw: unknown): ClubEloSnapshot | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const rawMap = obj.eloByTeamId;
  if (!rawMap || typeof rawMap !== "object" || Array.isArray(rawMap)) return null;

  const eloByTeamId: Record<number, ClubEloEntry> = {};
  for (const [k, v] of Object.entries(rawMap as Record<string, unknown>)) {
    const tid = Number(k);
    if (!Number.isInteger(tid) || tid <= 0 || !v || typeof v !== "object") continue;
    const entry = v as Record<string, unknown>;
    const elo = finiteNum(entry.elo);
    if (elo === null || elo < 1000 || elo > 2500) continue;
    const rank = finiteNum(entry.rank);
    eloByTeamId[tid] = {
      elo,
      rank: rank !== null ? Math.trunc(rank) : null,
      clubName: typeof entry.clubName === "string" ? entry.clubName : "",
    };
  }

  if (Object.keys(eloByTeamId).length === 0) return null;
  return {
    version: 1,
    updatedAt: typeof obj.updatedAt === "string" ? obj.updatedAt : new Date().toISOString(),
    asOfDate: typeof obj.asOfDate === "string" ? obj.asOfDate : "",
    eloByTeamId,
  };
}
