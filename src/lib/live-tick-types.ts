import type { FplPositionId } from "./fpl-rules";
import type {
  FplClassicLeagueStandingRow,
  FplManagerClassicLeague,
  FplManagerPicks,
  FplManagerTransfer,
} from "./fpl-api";
import type { LivePlayerMeta } from "./live-scoring";
import type { FplLiveStats } from "./fpl-types";
import type { FplManagerHistory } from "./profile";
import type {
  LiveGwBundle,
  ProjectedFixture,
} from "@/server/services/live-matchday";
import type { TierChipUsage } from "@/server/services/live-rank";

/**
 * Universal DoctorFPL Live Engine Wire Contract (`v1`).
 *
 * Shared identically between:
 *  1. Standalone Hetzner Engine (`engine/src/live-loop.ts` -> Cloudflare R2)
 *  2. Next.js Fallback API (`/api/live/tick` -> Vercel Edge CDN / Redis)
 *  3. Browser Live Compute Engine (`src/lib/live-client-engine.ts`, `< 2ms`)
 *
 * Separating immutable manager data (`ManagerStaticBundleV1`, fetched once per
 * GW) from the globally shared live snapshot (`LiveTickSnapshotV1`, ~25-35 KB
 * gzipped on CDN) eliminates per-user serverless compute, Redis polling load,
 * and upstream FPL API storms during live matchdays.
 */

export const LIVE_TICK_SCHEMA_VERSION = 1 as const;
export const LIVE_MANAGER_COOKIE = "doctorfpl_live_id";

/**
 * Compact per-player metadata tuple (~26 bytes raw JSON):
 * `[id, code, webName, teamId, positionId, nowCost, selectedByPercent, status, expectedMatchPoints]`
 */
export type TickPlayerMetaTuple = [
  number,
  number,
  string,
  number,
  FplPositionId,
  number,
  number,
  string,
  number,
];

/**
 * Compact per-player live stats tuple (only emitted for players with >0 stats or DGW):
 * `[id, minutes, total_points, bps, bonus, goals_scored, assists, yellow_cards, red_cards, saves, defensive_contribution, own_goals, penalties_saved, penalties_missed, goals_conceded, clean_sheets, fixtureMap?]`
 */
export type TickLiveElementTuple = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  Record<string, Partial<FplLiveStats>>?,
];

/**
 * Compact EO triple in tenths of a percent (`Math.round(frac * 1000)`):
 * `[eoTenths, ownTenths, capTenths]` — e.g. `1452` = `145.2%` EO.
 */
export type TickEoTriple = [number, number, number];

/**
 * Pre-computed rank-band EO + average snapshot used for near-rank interpolation
 * (covering `#15k` through `#11.3M` in ~18-24 compact bands).
 */
export type TickNearBand = {
  /** Representative center rank of this band (e.g. 25_000, 100_000, 500_000, 11_000_000). */
  centerRank: number;
  /** Average net GW score of managers in this rank band. */
  avgNet: number;
  /** Average captain contribution of managers in this rank band. */
  capAvg: number;
  /** Active chip usage % in this band. */
  chips: TierChipUsage;
  /** Effective Ownership map (`playerId -> [eoTenths, ownTenths, capTenths]`, entries >= 0.5%). */
  eo: Record<number, TickEoTriple>;
};

/**
 * Stratum shift summary used to anchor `exactPreGwPageRow` smoothly when
 * `exactPreGwPageRow.eventTotal > 0` matches `tick.nightlyBatchApplied`:
 * `[logRank, count, meanPreShift, meanPostShift]`
 */
export type TickStratumShiftTuple = [number, number, number, number];

/**
 * Exact Horvitz-Thompson weighted total-score histogram emitted by the
 * standalone engine (`N >= 5,000` squads) so clients reconstruct the exact
 * Empirical CDF in O(scores) without Jensen's-inequality mean-shift bias.
 * Counts are error-diffused integers (`<= 0.5` cumulative drift across all scores).
 */
export type TickScoreCdf = {
  /** Minimum integer total score represented by index `0`. */
  minScore: number;
  /** Weighted manager count at each integer pre-subs live total (`minScore + k`). */
  preCounts: number[];
  /** Weighted manager count at each integer post-subs live total (`minScore + k`). */
  postCounts: number[];
  /** Weighted manager count at each integer pre-GW total (`minScore + k`, before GW hits) for tiebreaker percentile calibration. */
  preGwCounts: number[];
};

export type LiveTickSnapshotV1 = {
  v: typeof LIVE_TICK_SCHEMA_VERSION;
  gw: number;
  updatedAt: string;
  source: "engine" | "fallback";
  cohortSize: number;
  top10kExact: boolean;
  totalManagers: number;
  nightlyBatchApplied: boolean;
  officialTableHasAutoSubs: boolean;
  allFinished: boolean;
  allBonusConfirmed: boolean;
  /** True only when Official FPL `bootstrap.events[gw]` reports `finished && data_checked`. */
  officialGwFinalized?: boolean;
  overallAverageGross: number | null;
  overallAverageNet: number;
  /** Live weighted Pre-Subs Gross GW Average (matches Official FPL before auto-subs). */
  preSubsOverallAvgGross?: number;
  /** Live weighted Post-Subs Gross GW Average (matches Official FPL after auto-subs). */
  postSubsOverallAvgGross?: number;
  top10kAverageNet: number;
  /** Live weighted Top 10k Pre-Subs Net GW Average (for Pre-Subs toggle parity). */
  preSubsTop10kAverageNet?: number;
  eliteAverageNet: number;
  top10kCapAvg: number;
  eliteCapAvg: number;
  overallCapAvg: number;
  chipUsageTop10k: TierChipUsage;
  /** Monotone League-314 anchors: `[rank, preSubsScore, postSubsScore]` sorted ascending by rank. */
  rankAnchors: Array<[number, number, number]>;
  /** Exact Empirical CDF total-score histograms (present on engine ticks with N >= 5,000). */
  scoreCdf?: TickScoreCdf;
  /** Stratum shift tuples for exact pre-GW page safety anchoring. */
  stratumShifts: TickStratumShiftTuple[];
  /**
   * Compact GW net-points rank curve: `[netGwPoints, estimatedGwRank]` sorted
   * ascending by `netGwPoints` (`-10..180`). Enables O(log N) instant GW Rank!
   */
  gwRankCurve: Array<[number, number]>;
  /** Compact Pre-Subs GW net-points rank curve: `[preSubsNetGw, estimatedGwRank]`. */
  preSubsGwRankCurve?: Array<[number, number]>;
  /** Static team lookup (`teamId -> [teamCode, teamShort]`). */
  teams: Record<number, [number, string]>;
  /** All Premier League players metadata in compact tuple form (~18 KB raw). */
  players: TickPlayerMetaTuple[];
  /** Projected fixtures for this gameweek (typically 10). */
  fixtures: ProjectedFixture[];
  /** Compact live element stats (only played / non-zero / DGW players). */
  liveElements: TickLiveElementTuple[];
  /** Top 10k EO map (`playerId -> [eoTenths, ownTenths, capTenths]`). */
  top10kEo: Record<number, TickEoTriple>;
  /** Ordered rank-tier Near-Rank bands sorted ascending by `centerRank`. */
  nearBands: TickNearBand[];
  /** Popular GW transfer pairs (`[outId, inId, pct]`). */
  popularPairs: Array<[number, number, number]>;
};

/**
 * Immutable per-manager Gameweek snapshot fetched ONCE per GW/session and
 * combined locally in the browser with `LiveTickSnapshotV1`.
 */
export type ManagerStaticBundleV1 = {
  v: 1;
  gameweekId: number;
  fetchedAt: string;
  manager: {
    id: number;
    managerName: string;
    teamName: string;
    countryName: string | null;
    countryIso: string | null;
    favouriteTeamId: number | null;
    teamValueTenths: number | null;
    bankTenths: number | null;
  };
  picks: FplManagerPicks;
  transfers: FplManagerTransfer[] | null;
  history: FplManagerHistory | null;
  leagues: FplManagerClassicLeague[];
  preGwTotalPoints: number;
  preGwRank: number | null;
  hitCost: number;
  exactPreGwPageRow: FplClassicLeagueStandingRow | null;
  /** Official live overall total points from `/entry/{id}/` at `officialEntryFetchedAt`. */
  officialOverallPoints?: number | null;
  /** Official live overall rank from `/entry/{id}/` at `officialEntryFetchedAt`. */
  officialOverallRank?: number | null;
  /** Exact ISO timestamp when `/entry/{id}/` was fetched from Official FPL. */
  officialEntryFetchedAt?: string | null;
};

const POS_SHORT_BY_ID: Record<FplPositionId, string> = {
  1: "GKP",
  2: "DEF",
  3: "MID",
  4: "FWD",
};

export function encodeTickPlayers(players: readonly LivePlayerMeta[]): {
  teams: Record<number, [number, string]>;
  tuples: TickPlayerMetaTuple[];
} {
  const teams: Record<number, [number, string]> = {};
  const tuples: TickPlayerMetaTuple[] = [];
  for (const p of players) {
    if (!teams[p.teamId]) {
      teams[p.teamId] = [p.teamCode, p.teamShort];
    }
    tuples.push([
      p.id,
      p.code,
      p.webName,
      p.teamId,
      p.positionId,
      p.nowCost,
      p.selectedByPercent,
      p.status,
      p.expectedMatchPoints ?? 0,
    ]);
  }
  return { teams, tuples };
}

export function decodeTickPlayers(
  teams: Record<number, [number, string]>,
  tuples: readonly TickPlayerMetaTuple[]
): LivePlayerMeta[] {
  return tuples.map((t) => {
    const club = teams[t[3]];
    const posId = t[4];
    return {
      id: t[0],
      code: t[1],
      webName: t[2],
      teamId: t[3],
      teamCode: club?.[0] ?? 0,
      teamShort: club?.[1] ?? "---",
      positionId: posId,
      positionShort: POS_SHORT_BY_ID[posId] ?? "MID",
      nowCost: t[5],
      selectedByPercent: t[6],
      status: t[7],
      expectedMatchPoints: t[8],
    };
  });
}

export function encodeTickLiveElements(
  bundle: LiveGwBundle | null
): TickLiveElementTuple[] {
  if (!bundle?.live) return [];
  const out: TickLiveElementTuple[] = [];
  for (const el of bundle.live.elements) {
    const s = el.stats;
    const mins = s.minutes ?? 0;
    const pts = s.total_points ?? 0;
    const bps = s.bps ?? 0;
    const bonus = s.bonus ?? 0;
    const g = s.goals_scored ?? 0;
    const a = s.assists ?? 0;
    const yc = s.yellow_cards ?? 0;
    const rc = s.red_cards ?? 0;
    const sv = s.saves ?? 0;
    const def = s.defensive_contribution ?? 0;
    const og = s.own_goals ?? 0;
    const ps = s.penalties_saved ?? 0;
    const pm = s.penalties_missed ?? 0;
    const gc = s.goals_conceded ?? 0;
    const cs = s.clean_sheets ?? 0;

    const hasAny =
      mins !== 0 ||
      pts !== 0 ||
      bps !== 0 ||
      bonus !== 0 ||
      g !== 0 ||
      a !== 0 ||
      yc !== 0 ||
      rc !== 0 ||
      sv !== 0 ||
      def !== 0 ||
      og !== 0 ||
      ps !== 0 ||
      pm !== 0 ||
      gc !== 0 ||
      cs !== 0 ||
      el.fixtureMap !== undefined;

    if (!hasAny) continue;

    const tuple: TickLiveElementTuple =
      el.fixtureMap !== undefined
        ? [
            el.id,
            mins,
            pts,
            bps,
            bonus,
            g,
            a,
            yc,
            rc,
            sv,
            def,
            og,
            ps,
            pm,
            gc,
            cs,
            el.fixtureMap,
          ]
        : [
            el.id,
            mins,
            pts,
            bps,
            bonus,
            g,
            a,
            yc,
            rc,
            sv,
            def,
            og,
            ps,
            pm,
            gc,
            cs,
          ];
    out.push(tuple);
  }
  return out;
}

export function decodeTickLiveBundle(tick: LiveTickSnapshotV1): LiveGwBundle {
  const teamIds = [
    ...new Set(tick.fixtures.flatMap((f) => [f.team_h, f.team_a])),
  ];
  return {
    gameweekId: tick.gw,
    fixtures: tick.fixtures,
    teamIds,
    allFinished: tick.allFinished,
    allBonusConfirmed: tick.allBonusConfirmed,
    live: {
      elements: tick.liveElements.map((t) => {
        const stats: Record<string, number> = {
          minutes: t[1],
          total_points: t[2],
          bps: t[3],
          bonus: t[4],
          goals_scored: t[5],
          assists: t[6],
          yellow_cards: t[7],
          red_cards: t[8],
          saves: t[9],
          defensive_contribution: t[10],
        };
        if (t[11] > 0) stats.own_goals = t[11];
        if (t[12] > 0) stats.penalties_saved = t[12];
        if (t[13] > 0) stats.penalties_missed = t[13];
        if (t[14] > 0) stats.goals_conceded = t[14];
        if (t[15] > 0) stats.clean_sheets = t[15];
        return t[16] !== undefined
          ? { id: t[0], stats, fixtureMap: t[16] }
          : { id: t[0], stats };
      }),
    },
  };
}
