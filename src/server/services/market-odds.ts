import {
  createEmptyMarketOddsSnapshot,
  MARKET_ODDS_LEDGER_KEY,
  MARKET_ODDS_SNAPSHOT_KEY,
  parseClubEloSnapshot,
  parseMarketOddsLedger,
  parseMarketOddsSnapshot,
  CLUB_ELO_SNAPSHOT_KEY,
  type ClubEloSnapshot,
  type MarketFixtureOdds,
  type MarketOddsQuotaLedger,
  type MarketOddsSnapshot,
  type MarketPlayerProp,
} from "@/lib/market-odds-types";
import { prisma } from "@/lib/prisma";

/**
 * Fast read-only service exposing cached Market Odds (vig-removed fair probabilities
 * & Dixon-Coles expected goals/clean sheets) and ClubElo ratings to:
 * - `src/server/services/planner.ts` & `src/server/services/players.ts` (`xPts V2`)
 * - Future `/odds` Match & Player Probabilities page (`0` external API calls!)
 */

export type MarketIntelBundle = {
  odds: MarketOddsSnapshot;
  clubElo: ClubEloSnapshot | null;
  ledger: MarketOddsQuotaLedger;
};

export async function loadMarketIntelBundle(): Promise<MarketIntelBundle> {
  try {
    const rows = await prisma.siteSetting.findMany({
      where: {
        key: {
          in: [MARKET_ODDS_SNAPSHOT_KEY, MARKET_ODDS_LEDGER_KEY, CLUB_ELO_SNAPSHOT_KEY],
        },
      },
      select: { key: true, value: true },
    });

    let odds = createEmptyMarketOddsSnapshot();
    let clubElo: ClubEloSnapshot | null = null;
    let ledger = parseMarketOddsLedger(null);

    for (const r of rows) {
      if (r.key === MARKET_ODDS_SNAPSHOT_KEY) {
        odds = parseMarketOddsSnapshot(r.value);
      } else if (r.key === CLUB_ELO_SNAPSHOT_KEY) {
        clubElo = parseClubEloSnapshot(r.value);
      } else if (r.key === MARKET_ODDS_LEDGER_KEY) {
        ledger = parseMarketOddsLedger(r.value);
      }
    }

    return { odds, clubElo, ledger };
  } catch {
    return {
      odds: createEmptyMarketOddsSnapshot(),
      clubElo: null,
      ledger: parseMarketOddsLedger(null),
    };
  }
}

/**
 * Indexes fixture-level market lambdas & clean sheets cleanly for `xpts.ts`.
 */
export function buildMarketFixtureMap(
  snapshot: MarketOddsSnapshot
): Record<
  number,
  {
    homeExpectedGoals: number;
    awayExpectedGoals: number;
    homeCleanSheetProb: number;
    awayCleanSheetProb: number;
    homeWinProb: number;
    drawProb: number;
    awayWinProb: number;
    hasPinnacle: boolean;
  }
> {
  const out: Record<
    number,
    {
      homeExpectedGoals: number;
      awayExpectedGoals: number;
      homeCleanSheetProb: number;
      awayCleanSheetProb: number;
      homeWinProb: number;
      drawProb: number;
      awayWinProb: number;
      hasPinnacle: boolean;
    }
  > = {};

  for (const fx of Object.values(snapshot.fixturesById)) {
    out[fx.fixtureId] = {
      homeExpectedGoals: fx.homeExpectedGoals,
      awayExpectedGoals: fx.awayExpectedGoals,
      homeCleanSheetProb: fx.homeCleanSheetProb,
      awayCleanSheetProb: fx.awayCleanSheetProb,
      homeWinProb: fx.homeWinProb,
      drawProb: fx.drawProb,
      awayWinProb: fx.awayWinProb,
      hasPinnacle: fx.hasPinnacle,
    };
  }
  return out;
}

/**
 * Indexes per-player per-fixture market goalscorer/assist props keyed by `"${playerId}:${fixtureId}"`.
 */
export function buildMarketPlayerPropsByKey(
  snapshot: MarketOddsSnapshot
): Record<string, MarketPlayerProp> {
  const out: Record<string, MarketPlayerProp> = {};
  for (const fx of Object.values(snapshot.fixturesById)) {
    for (const [playerIdStr, prop] of Object.entries(fx.playerProps)) {
      out[`${playerIdStr}:${fx.fixtureId}`] = prop;
    }
  }
  return out;
}

export function listUpcomingMarketFixtureOdds(
  snapshot: MarketOddsSnapshot,
  gameweekId?: number
): MarketFixtureOdds[] {
  return Object.values(snapshot.fixturesById)
    .filter((f) => (gameweekId !== undefined ? f.gameweekId === gameweekId : true))
    .sort((a, b) => {
      if (a.gameweekId !== b.gameweekId) return a.gameweekId - b.gameweekId;
      return (a.kickoffTime ?? "").localeCompare(b.kickoffTime ?? "");
    });
}
