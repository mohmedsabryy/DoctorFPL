import type { ContentStatus } from "@prisma/client";
import type { EditorialClubBadge } from "@/lib/content-types";
import {
  buildCarryOverAutoFill,
  buildLastMatchAutoFill,
  buildPotentialStarters,
  computePlayerStartProbability,
  computeStarterScore,
  isPlayerDoubtful,
  isPlayerHardUnavailable,
} from "@/lib/lineups-autofill";
import { normalizeRealFormation } from "@/lib/lineups-formations";
import type {
  AdminLineupClubRow,
  AdminLineupEditorData,
  AdminLineupsBoardData,
  AdminSquadCandidate,
  AutoFillLineupResult,
  LineupFixtureChip,
  LineupGameweekOption,
  LineupPlayerData,
  PublicClubLineupItem,
  PublicLineupMatchItem,
  PublicLineupsHubData,
  PublicPredictedLineup,
  RealFormationId,
} from "@/lib/lineups-types";
import { prisma } from "@/lib/prisma";
import { cachedRead, TAGS } from "@/server/services/cache";
import { getLiveEvent } from "@/server/services/fpl-data";

function clampFdr(val: number | null | undefined): 1 | 2 | 3 | 4 | 5 {
  if (!val || !Number.isFinite(val)) return 3;
  if (val <= 1) return 1;
  if (val >= 5) return 5;
  return Math.round(val) as 1 | 2 | 3 | 4 | 5;
}

function toNumberOrNull(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function normalizePosShort(raw: string): "GKP" | "DEF" | "MID" | "FWD" {
  const upper = raw.trim().toUpperCase();
  if (upper === "GKP" || upper === "GK") return "GKP";
  if (upper === "DEF") return "DEF";
  if (upper === "MID") return "MID";
  return "FWD";
}

type GwRowLite = {
  id: number;
  deadlineTime: Date;
  isCurrent: boolean;
  isNext: boolean;
  finished: boolean;
};

/**
 * Picks the upcoming open Gameweek for Predicted Lineups (pre-deadline week).
 * Prefers `isNext`, then the earliest GW whose deadline is still ahead, then
 * `isCurrent`, then the first unfinished GW, and finally the latest GW.
 */
export function resolveDefaultLineupsGameweekId(
  gameweeks: ReadonlyArray<GwRowLite>
): number {
  const nowMs = Date.now();
  const nextFlag = gameweeks.find((g) => g.isNext);
  if (nextFlag) return nextFlag.id;
  const openDeadline = gameweeks.find((g) => g.deadlineTime.getTime() > nowMs);
  if (openDeadline) return openDeadline.id;
  const current = gameweeks.find((g) => g.isCurrent);
  if (current) return current.id;
  const unfinished = gameweeks.find((g) => !g.finished);
  if (unfinished) return unfinished.id;
  return gameweeks[gameweeks.length - 1]?.id ?? 1;
}

type RawTeamRow = {
  id: number;
  code: number;
  shortName: string;
  name: string;
  nameAr: string | null;
};

function toClubBadge(team: RawTeamRow): EditorialClubBadge {
  return {
    id: team.id,
    code: team.code,
    shortName: team.shortName,
    nameEn: team.name,
    nameAr: team.nameAr,
  };
}

const LINEUP_PLAYER_SELECT = {
  id: true,
  code: true,
  webName: true,
  webNameAr: true,
  firstName: true,
  secondName: true,
  positionId: true,
  nowCost: true,
  status: true,
  chanceOfPlaying: true,
  news: true,
  newsAr: true,
  selectedByPercent: true,
  yellowCards: true,
  minutes: true,
  position: {
    select: {
      shortName: true,
    },
  },
} as const;

type RawLineupPlayerRow = {
  id: number;
  code: number;
  webName: string;
  webNameAr: string | null;
  firstName: string;
  secondName: string;
  positionId: number;
  nowCost: number;
  status: string;
  chanceOfPlaying: number | null;
  news: string | null;
  newsAr: string | null;
  selectedByPercent: unknown;
  yellowCards: number;
  minutes: number;
  position: { shortName: string };
};

function mapLineupPlayer(p: RawLineupPlayerRow): LineupPlayerData {
  return {
    id: p.id,
    code: p.code,
    webName: p.webName,
    webNameAr: p.webNameAr,
    firstName: p.firstName,
    secondName: p.secondName,
    positionId: p.positionId,
    positionShort: normalizePosShort(p.position.shortName),
    nowCost: p.nowCost,
    status: p.status,
    chanceOfPlaying: p.chanceOfPlaying,
    news: p.news,
    newsAr: p.newsAr,
    selectedByPercent: toNumberOrNull(p.selectedByPercent),
    yellowCards: p.yellowCards,
    minutes: p.minutes,
  };
}

const PUBLIC_LINEUP_SELECT = {
  id: true,
  gameweekId: true,
  teamId: true,
  formation: true,
  status: true,
  notesAr: true,
  notesEn: true,
  updatedAt: true,
  team: {
    select: {
      id: true,
      code: true,
      shortName: true,
      name: true,
      nameAr: true,
    },
  },
  players: {
    where: { isStarting: true },
    orderBy: { slot: "asc" as const },
    select: {
      slot: true,
      player: {
        select: LINEUP_PLAYER_SELECT,
      },
    },
  },
} as const;

type RawPublicLineupRow = {
  id: string;
  gameweekId: number;
  teamId: number;
  formation: string;
  status: ContentStatus;
  notesAr: string | null;
  notesEn: string | null;
  updatedAt: Date;
  team: RawTeamRow;
  players: Array<{
    slot: number;
    player: RawLineupPlayerRow;
  }>;
};

function mapPublicLineup(row: RawPublicLineupRow): PublicPredictedLineup {
  const notesAr = row.notesAr?.trim() || null;
  const notesEn = row.notesEn?.trim() || null;
  return {
    id: row.id,
    gameweekId: row.gameweekId,
    teamId: row.teamId,
    team: toClubBadge(row.team),
    formation: normalizeRealFormation(row.formation),
    status: row.status,
    notesAr,
    notesEn,
    updatedAt: row.updatedAt.toISOString(),
    players: row.players.map((p) => ({
      slot: p.slot,
      player: mapLineupPlayer(p.player),
    })),
  };
}

async function loadGwFixturesByTeam(
  gameweekId: number,
  teams: ReadonlyArray<RawTeamRow>
): Promise<Map<number, LineupFixtureChip[]>> {
  const byTeam = new Map<number, LineupFixtureChip[]>();
  const teamById = new Map(teams.map((t) => [t.id, t]));

  const rows = await prisma.fixture.findMany({
    where: { gameweekId },
    orderBy: [{ kickoffTime: "asc" }, { id: "asc" }],
    select: {
      id: true,
      homeTeamId: true,
      awayTeamId: true,
      teamHDifficulty: true,
      teamADifficulty: true,
      kickoffTime: true,
    },
  });

  for (const fx of rows) {
    const home = teamById.get(fx.homeTeamId);
    const away = teamById.get(fx.awayTeamId);
    const kickoffIso = fx.kickoffTime ? fx.kickoffTime.toISOString() : null;

    if (home && away) {
      const homeList = byTeam.get(home.id) ?? [];
      homeList.push({
        fixtureId: fx.id,
        opponentCode: away.code,
        opponentShort: away.shortName,
        opponentNameEn: away.name,
        opponentNameAr: away.nameAr,
        isHome: true,
        difficulty: clampFdr(fx.teamHDifficulty),
        kickoffTime: kickoffIso,
      });
      byTeam.set(home.id, homeList);

      const awayList = byTeam.get(away.id) ?? [];
      awayList.push({
        fixtureId: fx.id,
        opponentCode: home.code,
        opponentShort: home.shortName,
        opponentNameEn: home.name,
        opponentNameAr: home.nameAr,
        isHome: false,
        difficulty: clampFdr(fx.teamADifficulty),
        kickoffTime: kickoffIso,
      });
      byTeam.set(away.id, awayList);
    }
  }

  return byTeam;
}

// ---------------------------------------------------------------------------
// Public Predicted Lineups Queries (Cached per GW)
// ---------------------------------------------------------------------------

export async function queryPublicLineupsByGw(
  requestedGwId?: number | null
): Promise<PublicLineupsHubData> {
  const [gameweeks, teams, publishedCounts] = await Promise.all([
    prisma.gameweek.findMany({
      orderBy: { id: "asc" },
      select: {
        id: true,
        deadlineTime: true,
        isCurrent: true,
        isNext: true,
        finished: true,
      },
    }),
    prisma.team.findMany({
      orderBy: { shortName: "asc" },
      select: {
        id: true,
        code: true,
        shortName: true,
        name: true,
        nameAr: true,
      },
    }),
    prisma.predictedLineup.groupBy({
      by: ["gameweekId"],
      where: { status: "PUBLISHED" },
      _count: { _all: true },
    }),
  ]);

  const countByGw = new Map<number, number>();
  for (const row of publishedCounts) {
    countByGw.set(row.gameweekId, row._count._all);
  }

  const defaultGameweekId = resolveDefaultLineupsGameweekId(gameweeks);
  const validGwSet = new Set(gameweeks.map((g) => g.id));
  const gameweekId =
    requestedGwId && validGwSet.has(requestedGwId)
      ? requestedGwId
      : defaultGameweekId;

  const latestWithContentGwId =
    publishedCounts
      .filter((r) => r._count._all > 0)
      .map((r) => r.gameweekId)
      .sort((a, b) => b - a)[0] ?? null;

  const [fixtures, lineupRows, fixturesByTeam] = await Promise.all([
    prisma.fixture.findMany({
      where: { gameweekId },
      orderBy: [{ kickoffTime: "asc" }, { id: "asc" }],
      select: {
        id: true,
        gameweekId: true,
        homeTeamId: true,
        awayTeamId: true,
        kickoffTime: true,
        finished: true,
        started: true,
        homeScore: true,
        awayScore: true,
        teamHDifficulty: true,
        teamADifficulty: true,
      },
    }),
    prisma.predictedLineup.findMany({
      where: {
        gameweekId,
        status: "PUBLISHED",
      },
      orderBy: [{ updatedAt: "desc" }],
      select: PUBLIC_LINEUP_SELECT,
    }),
    loadGwFixturesByTeam(gameweekId, teams),
  ]);

  const fallbackLastPlayedGwId =
    [...gameweeks]
      .reverse()
      .find((g) => g.id < gameweekId && g.finished)?.id ??
    (gameweekId > 1 ? gameweekId - 1 : null);

  const publishedTeamIds = lineupRows.map((row) => row.teamId);
  const enrichedSquadsByTeam =
    publishedTeamIds.length > 0
      ? await loadEnrichedSquadsByTeam(publishedTeamIds, gameweekId)
      : new Map<number, AdminSquadCandidate[]>();

  const teamById = new Map(teams.map((t) => [t.id, toClubBadge(t)]));
  const lineupByTeamId = new Map<number, PublicPredictedLineup>();
  const clubLineups: PublicClubLineupItem[] = [];
  let maxObservedPlayedGwId: number | null = null;

  for (const row of lineupRows) {
    const baseLineup = mapPublicLineup(row);
    const squad = enrichedSquadsByTeam.get(row.teamId) ?? [];
    const squadById = new Map(squad.map((p) => [p.id, p]));
    const starterIds = new Set(baseLineup.players.map((p) => p.player.id));
    const clubLastPlayedGwId = squad[0]?.lastMatchGwId ?? null;
    if (
      clubLastPlayedGwId !== null &&
      (maxObservedPlayedGwId === null ||
        clubLastPlayedGwId > maxObservedPlayedGwId)
    ) {
      maxObservedPlayedGwId = clubLastPlayedGwId;
    }

    const enrichedPlayers = baseLineup.players.map((assignment) => {
      const candidate = squadById.get(assignment.player.id);
      if (!candidate) {
        return {
          ...assignment,
          lastMatchMinutes: 0,
          startProbability: 80,
        };
      }
      return {
        ...assignment,
        lastMatchMinutes: candidate.lastMatchMinutes,
        startProbability: computePlayerStartProbability(candidate, true),
      };
    });

    const enrichedLineup: PublicPredictedLineup = {
      ...baseLineup,
      players: enrichedPlayers,
    };

    lineupByTeamId.set(row.teamId, enrichedLineup);
    clubLineups.push({
      team: enrichedLineup.team,
      fixtures: fixturesByTeam.get(row.teamId) ?? [],
      lineup: enrichedLineup,
      lastPlayedGwId: clubLastPlayedGwId,
      potentialStarters: buildPotentialStarters(squad, starterIds, 5),
    });
  }

  const lastPlayedGwId = maxObservedPlayedGwId ?? fallbackLastPlayedGwId;

  const matches: PublicLineupMatchItem[] = [];
  for (const fx of fixtures) {
    const homeTeam = teamById.get(fx.homeTeamId);
    const awayTeam = teamById.get(fx.awayTeamId);
    if (!homeTeam || !awayTeam) continue;

    matches.push({
      fixtureId: fx.id,
      gameweekId,
      kickoffTime: fx.kickoffTime ? fx.kickoffTime.toISOString() : null,
      finished: fx.finished,
      started: Boolean(fx.started),
      homeScore: fx.homeScore,
      awayScore: fx.awayScore,
      homeDifficulty: clampFdr(fx.teamHDifficulty),
      awayDifficulty: clampFdr(fx.teamADifficulty),
      homeTeam,
      awayTeam,
      homeLineup: lineupByTeamId.get(fx.homeTeamId) ?? null,
      awayLineup: lineupByTeamId.get(fx.awayTeamId) ?? null,
    });
  }

  const gwOptions: LineupGameweekOption[] = gameweeks.map((g) => ({
    id: g.id,
    isCurrent: g.isCurrent,
    isNext: g.isNext,
    finished: g.finished,
    deadlineTime: g.deadlineTime.toISOString(),
    publishedCount: countByGw.get(g.id) ?? 0,
  }));

  return {
    gameweekId,
    defaultGameweekId,
    lastPlayedGwId,
    latestWithContentGwId,
    gameweeks: gwOptions,
    clubs: teams.map(toClubBadge),
    matches,
    clubLineups,
    publishedTeamCount: lineupByTeamId.size,
    totalTeamCount: teams.length,
  };
}

export const getPublicLineupsByGw = cachedRead(
  queryPublicLineupsByGw,
  ["predicted-lineups-by-gw-v4"],
  { revalidate: 60, tags: [TAGS.content, TAGS.bootstrap, TAGS.fixtures] }
);

/**
 * Lightweight map of published Predicted Lineups keyed by `teamId` for a single
 * Gameweek — consumed directly by `/fixtures` to display predicted lineups inside
 * upcoming matches without duplicating queries or data.
 */
export async function queryPublishedLineupsMapForGw(
  gameweekId: number
): Promise<Record<number, PublicPredictedLineup>> {
  const rows = await prisma.predictedLineup.findMany({
    where: {
      gameweekId,
      status: "PUBLISHED",
    },
    select: PUBLIC_LINEUP_SELECT,
  });

  const result: Record<number, PublicPredictedLineup> = {};
  for (const row of rows) {
    result[row.teamId] = mapPublicLineup(row);
  }
  return result;
}

export const getPublishedLineupsMapForGw = cachedRead(
  queryPublishedLineupsMapForGw,
  ["predicted-lineups-map-v2"],
  { revalidate: 60, tags: [TAGS.content, TAGS.bootstrap, TAGS.fixtures] }
);

// ---------------------------------------------------------------------------
// Admin Squad Enrichment & Smart Auto-Fill Loader
// ---------------------------------------------------------------------------

type RawAdminSquadPlayer = RawLineupPlayerRow & {
  teamId: number;
  expectedGoals: unknown;
  expectedAssists: unknown;
  expectedGoalInvolvements: unknown;
};

type LineupStatEntry = {
  playerId: number;
  gameweekId: number;
  fixtureId: number;
  minutes: number;
  defcon: number | null;
};

type LiveExplainStat = {
  identifier?: string;
  value?: number;
};

type LiveExplainEntry = {
  fixture?: number;
  stats?: LiveExplainStat[];
};

function sumExplainIdentifier(
  stats: ReadonlyArray<LiveExplainStat>,
  identifier: string
): number {
  let total = 0;
  for (const item of stats) {
    if (item.identifier === identifier && typeof item.value === "number") {
      total += item.value;
    }
  }
  return total;
}

/**
 * Loads enriched squad candidates for one or multiple teams in a single batched
 * database pass (combining live FPL availability + last 3 finished matches'
 * minutes & DEFCON for smart real-football tactical auto-fill).
 *
 * Uses actual finished `Fixture` rows per club (immune to mid-season transfer
 * distortion and chronological in DGWs) and overlays live `event/{gw}/live`
 * minutes for any recently finished match whose `player_gameweek_stats` rows
 * have not yet been mirrored by the hourly sync.
 */
export async function loadEnrichedSquadsByTeam(
  teamIds: readonly number[],
  beforeGameweekId: number
): Promise<Map<number, AdminSquadCandidate[]>> {
  const result = new Map<number, AdminSquadCandidate[]>();
  if (teamIds.length === 0) return result;

  const uniqueTeamIds = [...new Set(teamIds)];
  const uniqueTeamSet = new Set(uniqueTeamIds);

  const [players, finishedFixtures, recentStats] = await Promise.all([
    prisma.player.findMany({
      where: { teamId: { in: uniqueTeamIds } },
      select: {
        ...LINEUP_PLAYER_SELECT,
        teamId: true,
        expectedGoals: true,
        expectedAssists: true,
        expectedGoalInvolvements: true,
      },
    }),
    prisma.fixture.findMany({
      where: {
        gameweekId: { lt: beforeGameweekId, not: null },
        finished: true,
        OR: [
          { homeTeamId: { in: uniqueTeamIds } },
          { awayTeamId: { in: uniqueTeamIds } },
        ],
      },
      orderBy: [{ gameweekId: "desc" }, { kickoffTime: "desc" }, { id: "desc" }],
      select: {
        id: true,
        gameweekId: true,
        homeTeamId: true,
        awayTeamId: true,
      },
    }),
    prisma.playerGameweekStat.findMany({
      where: {
        player: { teamId: { in: uniqueTeamIds } },
        gameweekId: { lt: beforeGameweekId },
        minutes: { gt: 0 },
      },
      orderBy: [{ gameweekId: "desc" }, { fixtureId: "desc" }],
      select: {
        playerId: true,
        gameweekId: true,
        fixtureId: true,
        minutes: true,
        defcon: true,
      },
    }),
  ]);

  const playerTeamById = new Map<number, number>(
    players.map((p) => [p.id, p.teamId])
  );

  // Identify each club's true last 3 finished fixtures (newest first) directly
  // from the `fixtures` table so Blank GWs, Monday matches, and January moves
  // never misattribute a club's latest played Gameweek.
  const teamRecentFixtures = new Map<
    number,
    Array<{ id: number; gameweekId: number }>
  >();
  const finishedFixtureTeams = new Map<
    number,
    { gameweekId: number; homeTeamId: number; awayTeamId: number }
  >();
  const clubFinishedFxByGwKey = new Map<string, number[]>();

  for (const fx of finishedFixtures) {
    if (fx.gameweekId === null) continue;
    finishedFixtureTeams.set(fx.id, {
      gameweekId: fx.gameweekId,
      homeTeamId: fx.homeTeamId,
      awayTeamId: fx.awayTeamId,
    });

    for (const tid of [fx.homeTeamId, fx.awayTeamId]) {
      if (!uniqueTeamSet.has(tid)) continue;
      const gwKey = `${fx.gameweekId}:${tid}`;
      const gwFxList = clubFinishedFxByGwKey.get(gwKey) ?? [];
      gwFxList.push(fx.id);
      clubFinishedFxByGwKey.set(gwKey, gwFxList);

      let list = teamRecentFixtures.get(tid);
      if (!list) {
        list = [];
        teamRecentFixtures.set(tid, list);
      }
      if (list.length < 4 && !list.some((item) => item.id === fx.id)) {
        list.push({ id: fx.id, gameweekId: fx.gameweekId });
      }
    }
  }

  // Track which fixtures already exist in `player_gameweek_stats`
  const syncedFixtureIds = new Set<number>(recentStats.map((r) => r.fixtureId));

  // Only overlay missing fixtures among each club's top 3 finished matches
  const missingFixturesByGw = new Map<number, Set<number>>();
  for (const fxList of teamRecentFixtures.values()) {
    for (const fx of fxList.slice(0, 3)) {
      if (syncedFixtureIds.has(fx.id)) continue;
      let set = missingFixturesByGw.get(fx.gameweekId);
      if (!set) {
        set = new Set<number>();
        missingFixturesByGw.set(fx.gameweekId, set);
      }
      set.add(fx.id);
    }
  }

  const allStats: LineupStatEntry[] = recentStats.map((r) => ({
    playerId: r.playerId,
    gameweekId: r.gameweekId,
    fixtureId: r.fixtureId,
    minutes: r.minutes,
    defcon: r.defcon,
  }));

  if (missingFixturesByGw.size > 0) {
    const liveOverlays = await Promise.all(
      [...missingFixturesByGw.entries()].map(async ([gwId, missingFxIds]) => {
        const live = await getLiveEvent(gwId);
        return { gwId, missingFxIds, liveData: live.data };
      })
    );

    const existingStatKeys = new Set<string>(
      allStats.map((r) => `${r.playerId}:${r.fixtureId}`)
    );

    for (const { gwId, missingFxIds, liveData } of liveOverlays) {
      if (!liveData) continue;

      for (const el of liveData.elements) {
        const teamId = playerTeamById.get(el.id);
        if (teamId === undefined) continue;

        const st = el.stats;
        const totalMins = st.minutes ?? 0;
        if (totalMins <= 0) continue;

        const rawExplain = Array.isArray(el.explain)
          ? (el.explain as LiveExplainEntry[])
          : [];

        if (rawExplain.length <= 1) {
          const explainedFxId =
            rawExplain.length === 1 && typeof rawExplain[0]?.fixture === "number"
              ? rawExplain[0].fixture
              : undefined;
          const clubFxList = clubFinishedFxByGwKey.get(`${gwId}:${teamId}`);
          const fxId =
            explainedFxId !== undefined
              ? missingFxIds.has(explainedFxId)
                ? explainedFxId
                : undefined
              : clubFxList && clubFxList.length === 1 && missingFxIds.has(clubFxList[0])
                ? clubFxList[0]
                : undefined;

          if (!fxId) continue;
          const key = `${el.id}:${fxId}`;
          if (existingStatKeys.has(key)) continue;
          existingStatKeys.add(key);

          allStats.push({
            playerId: el.id,
            gameweekId: gwId,
            fixtureId: fxId,
            minutes: totalMins,
            defcon: st.defensive_contribution ?? null,
          });
        } else {
          for (const ex of rawExplain) {
            if (typeof ex.fixture !== "number" || !missingFxIds.has(ex.fixture)) {
              continue;
            }
            const exStats = Array.isArray(ex.stats) ? ex.stats : [];
            const fxMins = sumExplainIdentifier(exStats, "minutes");
            if (fxMins <= 0) continue;

            const key = `${el.id}:${ex.fixture}`;
            if (existingStatKeys.has(key)) continue;
            existingStatKeys.add(key);

            allStats.push({
              playerId: el.id,
              gameweekId: gwId,
              fixtureId: ex.fixture,
              minutes: fxMins,
              defcon: sumExplainIdentifier(exStats, "defensive_contribution"),
            });
          }
        }
      }
    }
  }

  // Keep only fixtures that actually have minute records (either persisted in
  // `player_gameweek_stats` or overlaid from `getLiveEvent`), guaranteeing the
  // per-club `GW{X} Mins` header NEVER diverges from the displayed minutes even
  // during an upstream FPL outage.
  const populatedFixtureIds = new Set<number>(allStats.map((r) => r.fixtureId));
  for (const tid of uniqueTeamIds) {
    const rawList = teamRecentFixtures.get(tid);
    if (!rawList) continue;
    const populated = rawList
      .filter((item) => populatedFixtureIds.has(item.id))
      .slice(0, 3);
    if (populated.length > 0) {
      teamRecentFixtures.set(tid, populated);
    } else {
      teamRecentFixtures.delete(tid);
    }
  }

  // Fallback for clubs with stats in `player_gameweek_stats` but no `finished`
  // fixture rows (e.g. synthetic fixtures in tests): derive from `allStats`.
  for (const row of allStats) {
    const tid = playerTeamById.get(row.playerId);
    if (tid === undefined) continue;
    if (teamRecentFixtures.has(tid)) continue;
    const fxMeta = finishedFixtureTeams.get(row.fixtureId);
    if (fxMeta && fxMeta.homeTeamId !== tid && fxMeta.awayTeamId !== tid) {
      continue;
    }
    teamRecentFixtures.set(tid, [
      { id: row.fixtureId, gameweekId: row.gameweekId },
    ]);
  }

  // Build per-club quick lookup sets for:
  // - latest finished GW (sum of club's populated finished fixtures in that GW for `GW{gw} Mins`)
  // - single most recent finished fixture (for `startedLastMatch`)
  // - last 3 finished fixtures (for `recent3Minutes` & `recent3Starts`)
  const clubLastPlayedGwId = new Map<number, number | null>();
  const clubLatestFixtureId = new Map<number, number | null>();
  const clubLastGwFixtureIdSet = new Map<number, Set<number>>();
  const clubRecent3FixtureIdSet = new Map<number, Set<number>>();

  for (const tid of uniqueTeamIds) {
    const list = teamRecentFixtures.get(tid) ?? [];
    const latest = list[0] ?? null;
    const lastGw = latest ? latest.gameweekId : null;
    clubLastPlayedGwId.set(tid, lastGw);
    clubLatestFixtureId.set(tid, latest ? latest.id : null);
    clubRecent3FixtureIdSet.set(tid, new Set(list.map((item) => item.id)));

    const lastGwSet = new Set<number>();
    if (lastGw !== null) {
      const allClubFxInLastGw = (
        clubFinishedFxByGwKey.get(`${lastGw}:${tid}`) ?? []
      ).filter((fid) => populatedFixtureIds.has(fid));
      if (allClubFxInLastGw.length > 0) {
        for (const fid of allClubFxInLastGw) lastGwSet.add(fid);
      } else if (latest) {
        lastGwSet.add(latest.id);
      }
    }
    clubLastGwFixtureIdSet.set(tid, lastGwSet);
  }

  // Group stats per player across their club's last finished GW & last 3 matches
  const lastGwMinsByPlayer = new Map<number, number>();
  const latestFixtureMinsByPlayer = new Map<number, number>();
  const recent3MinsByPlayer = new Map<number, number>();
  const recent3StartsByPlayer = new Map<number, number>();
  const defconSumByPlayer = new Map<number, number>();
  const defconMinsByPlayer = new Map<number, number>();

  for (const row of allStats) {
    const tid = playerTeamById.get(row.playerId);
    if (tid === undefined) continue;

    // Accumulate season DEFCON/90 across all synced played fixtures
    if (typeof row.defcon === "number" && row.minutes > 0) {
      defconSumByPlayer.set(
        row.playerId,
        (defconSumByPlayer.get(row.playerId) ?? 0) + row.defcon
      );
      defconMinsByPlayer.set(
        row.playerId,
        (defconMinsByPlayer.get(row.playerId) ?? 0) + row.minutes
      );
    }

    const lastGwSet = clubLastGwFixtureIdSet.get(tid);
    if (lastGwSet && lastGwSet.has(row.fixtureId)) {
      lastGwMinsByPlayer.set(
        row.playerId,
        (lastGwMinsByPlayer.get(row.playerId) ?? 0) + row.minutes
      );
    }

    if (row.fixtureId === clubLatestFixtureId.get(tid)) {
      latestFixtureMinsByPlayer.set(
        row.playerId,
        (latestFixtureMinsByPlayer.get(row.playerId) ?? 0) + row.minutes
      );
    }

    const recent3Set = clubRecent3FixtureIdSet.get(tid);
    if (recent3Set && recent3Set.has(row.fixtureId)) {
      recent3MinsByPlayer.set(
        row.playerId,
        (recent3MinsByPlayer.get(row.playerId) ?? 0) + row.minutes
      );
      if (row.minutes >= 46) {
        recent3StartsByPlayer.set(
          row.playerId,
          (recent3StartsByPlayer.get(row.playerId) ?? 0) + 1
        );
      }
    }
  }

  // Compute top-11 minutes cut-off per club's last match so early-subbed starters
  // (`>= 46` mins, or within the top 11 minutes in that fixture) are accurately marked.
  const playersByTeam = new Map<number, RawAdminSquadPlayer[]>();
  for (const p of players) {
    const list = playersByTeam.get(p.teamId) ?? [];
    list.push(p);
    playersByTeam.set(p.teamId, list);
  }

  for (const tid of uniqueTeamIds) {
    const rawList = playersByTeam.get(tid) ?? [];
    const lastMatchGwId = clubLastPlayedGwId.get(tid) ?? null;
    const lastMatchSorted = rawList
      .map((p) => ({
        id: p.id,
        mins: latestFixtureMinsByPlayer.get(p.id) ?? 0,
      }))
      .filter((item) => item.mins > 0)
      .sort((a, b) => b.mins - a.mins);

    const lastMatchStarterIds = new Set<number>();
    for (let i = 0; i < lastMatchSorted.length; i += 1) {
      const item = lastMatchSorted[i];
      if (item.mins >= 46 || i < 11) {
        if (item.mins >= 30 || (i < 11 && item.mins >= 15)) {
          lastMatchStarterIds.add(item.id);
        }
      }
    }

    const candidates: AdminSquadCandidate[] = rawList.map((raw) => {
      const base = mapLineupPlayer(raw);
      const mins90 = Math.max(1, raw.minutes / 90);
      const xg = toNumberOrNull(raw.expectedGoals) ?? 0;
      const xa = toNumberOrNull(raw.expectedAssists) ?? 0;
      const xgi = toNumberOrNull(raw.expectedGoalInvolvements) ?? xg + xa;

      const defconMins = defconMinsByPlayer.get(raw.id) ?? 0;
      const defconSum = defconSumByPlayer.get(raw.id) ?? 0;
      const avgDefconPer90 =
        defconMins >= 45 ? Number(((defconSum / defconMins) * 90).toFixed(2)) : 0;

      const lastMatchMinutes = lastGwMinsByPlayer.get(raw.id) ?? 0;

      return {
        ...base,
        lastMatchMinutes,
        lastMatchGwId,
        startedLastMatch: lastMatchStarterIds.has(raw.id),
        recent3Minutes: recent3MinsByPlayer.get(raw.id) ?? 0,
        recent3Starts: recent3StartsByPlayer.get(raw.id) ?? 0,
        avgDefconPer90,
        xgiPer90: raw.minutes >= 45 ? Number((xgi / mins90).toFixed(2)) : 0,
        xgPer90: raw.minutes >= 45 ? Number((xg / mins90).toFixed(2)) : 0,
        xaPer90: raw.minutes >= 45 ? Number((xa / mins90).toFixed(2)) : 0,
      };
    });

    candidates.sort(
      (a, b) =>
        computeStarterScore(b) - computeStarterScore(a) ||
        b.minutes - a.minutes ||
        a.webName.localeCompare(b.webName)
    );

    result.set(tid, candidates);
  }

  return result;
}

// ---------------------------------------------------------------------------
// Admin Lineups Board & Single-Club Editor Queries (Live Uncached)
// ---------------------------------------------------------------------------

export async function getAdminLineupsBoard(
  requestedGwId?: number | null
): Promise<AdminLineupsBoardData> {
  const [gameweeks, teams, publishedCounts] = await Promise.all([
    prisma.gameweek.findMany({
      orderBy: { id: "asc" },
      select: {
        id: true,
        deadlineTime: true,
        isCurrent: true,
        isNext: true,
        finished: true,
      },
    }),
    prisma.team.findMany({
      orderBy: { name: "asc" },
      select: {
        id: true,
        code: true,
        shortName: true,
        name: true,
        nameAr: true,
      },
    }),
    prisma.predictedLineup.groupBy({
      by: ["gameweekId"],
      where: { status: "PUBLISHED" },
      _count: { _all: true },
    }),
  ]);

  const countByGw = new Map<number, number>();
  for (const row of publishedCounts) {
    countByGw.set(row.gameweekId, row._count._all);
  }

  const defaultGameweekId = resolveDefaultLineupsGameweekId(gameweeks);
  const validGwSet = new Set(gameweeks.map((g) => g.id));
  const gameweekId =
    requestedGwId && validGwSet.has(requestedGwId)
      ? requestedGwId
      : defaultGameweekId;

  const [lineups, fixturesByTeam] = await Promise.all([
    prisma.predictedLineup.findMany({
      where: { gameweekId },
      select: {
        id: true,
        teamId: true,
        formation: true,
        status: true,
        notesAr: true,
        notesEn: true,
        updatedAt: true,
        players: {
          where: { isStarting: true },
          select: {
            player: {
              select: {
                status: true,
                chanceOfPlaying: true,
              },
            },
          },
        },
      },
    }),
    loadGwFixturesByTeam(gameweekId, teams),
  ]);

  const lineupByTeamId = new Map<number, AdminLineupClubRow["lineup"]>();
  for (const row of lineups) {
    let flaggedCount = 0;
    let unavailableCount = 0;
    for (const p of row.players) {
      if (isPlayerHardUnavailable(p.player)) {
        flaggedCount += 1;
        unavailableCount += 1;
      } else if (isPlayerDoubtful(p.player)) {
        flaggedCount += 1;
      }
    }

    lineupByTeamId.set(row.teamId, {
      id: row.id,
      formation: normalizeRealFormation(row.formation),
      status: row.status,
      playerCount: row.players.length,
      flaggedCount,
      unavailableCount,
      hasNotes: Boolean(row.notesAr?.trim() || row.notesEn?.trim()),
      updatedAt: row.updatedAt.toISOString(),
    });
  }

  let published = 0;
  let drafts = 0;
  const clubs: AdminLineupClubRow[] = teams.map((team) => {
    const lineup = lineupByTeamId.get(team.id) ?? null;
    if (lineup?.status === "PUBLISHED") published += 1;
    else if (lineup) drafts += 1;
    return {
      team: toClubBadge(team),
      fixtures: fixturesByTeam.get(team.id) ?? [],
      lineup,
    };
  });

  const gwOptions: LineupGameweekOption[] = gameweeks.map((g) => ({
    id: g.id,
    isCurrent: g.isCurrent,
    isNext: g.isNext,
    finished: g.finished,
    deadlineTime: g.deadlineTime.toISOString(),
    publishedCount: countByGw.get(g.id) ?? 0,
  }));

  return {
    gameweekId,
    defaultGameweekId,
    gameweeks: gwOptions,
    clubs,
    kpis: {
      published,
      drafts,
      remaining: Math.max(0, teams.length - published - drafts),
    },
  };
}

export async function getAdminLineupEditorData(
  requestedGwId: number | null,
  requestedTeamId: number | null
): Promise<AdminLineupEditorData> {
  const [gameweeks, teams] = await Promise.all([
    prisma.gameweek.findMany({
      orderBy: { id: "asc" },
      select: {
        id: true,
        deadlineTime: true,
        isCurrent: true,
        isNext: true,
        finished: true,
      },
    }),
    prisma.team.findMany({
      orderBy: { name: "asc" },
      select: {
        id: true,
        code: true,
        shortName: true,
        name: true,
        nameAr: true,
      },
    }),
  ]);

  const defaultGwId = resolveDefaultLineupsGameweekId(gameweeks);
  const validGwSet = new Set(gameweeks.map((g) => g.id));
  const gameweekId =
    requestedGwId && validGwSet.has(requestedGwId)
      ? requestedGwId
      : defaultGwId;

  const teamRow =
    teams.find((t) => t.id === requestedTeamId) ?? teams[0];
  const teamId = teamRow.id;

  const [existingRow, previousRow, fixturesByTeam, squadsMap] =
    await Promise.all([
      prisma.predictedLineup.findUnique({
        where: {
          teamId_gameweekId: {
            teamId,
            gameweekId,
          },
        },
        select: {
          id: true,
          formation: true,
          status: true,
          notesAr: true,
          notesEn: true,
          updatedAt: true,
          players: {
            where: { isStarting: true },
            orderBy: { slot: "asc" },
            select: { slot: true, playerId: true },
          },
        },
      }),
      prisma.predictedLineup.findFirst({
        where: {
          teamId,
          gameweekId: { lt: gameweekId },
        },
        orderBy: [{ gameweekId: "desc" }],
        select: {
          gameweekId: true,
          formation: true,
          players: {
            where: { isStarting: true },
            orderBy: { slot: "asc" },
            select: { slot: true, playerId: true },
          },
        },
      }),
      loadGwFixturesByTeam(gameweekId, teams),
      loadEnrichedSquadsByTeam([teamId], gameweekId),
    ]);

  const squad = squadsMap.get(teamId) ?? [];

  const existing = existingRow
    ? {
        id: existingRow.id,
        formation: normalizeRealFormation(existingRow.formation),
        status: existingRow.status,
        notesAr: existingRow.notesAr ?? null,
        notesEn: existingRow.notesEn ?? null,
        updatedAt: existingRow.updatedAt.toISOString(),
        slots: Object.fromEntries(
          existingRow.players.map((p) => [p.slot, p.playerId])
        ) as Record<number, number>,
      }
    : null;

  const previousLineup =
    previousRow && previousRow.players.length > 0
      ? {
          gameweekId: previousRow.gameweekId,
          formation: normalizeRealFormation(previousRow.formation),
          slots: Object.fromEntries(
            previousRow.players.map((p) => [p.slot, p.playerId])
          ) as Record<number, number>,
        }
      : null;

  const suggestedAutoFill = buildCarryOverAutoFill({
    clubShortName: teamRow.shortName,
    squad,
    previousLineup,
  });

  const lastMatchAutoFill = buildLastMatchAutoFill({
    clubShortName: teamRow.shortName,
    squad,
  });

  return {
    gameweekId,
    team: toClubBadge(teamRow),
    allTeams: teams.map(toClubBadge),
    fixtures: fixturesByTeam.get(teamId) ?? [],
    squad,
    existing,
    previousLineup,
    suggestedAutoFill,
    lastMatchAutoFill,
  };
}

/**
 * Computes batched auto-fill proposals for all clubs that do not yet have a
 * saved lineup in `gameweekId` (used by 1-click "Auto-Fill All 20 Clubs").
 */
export async function computeBatchAutoDraftForGw(gameweekId: number): Promise<
  Array<{
    teamId: number;
    clubShortName: string;
    result: AutoFillLineupResult;
  }>
> {
  const [teams, existingInGw, priorLineups] = await Promise.all([
    prisma.team.findMany({
      orderBy: { name: "asc" },
      select: { id: true, shortName: true },
    }),
    prisma.predictedLineup.findMany({
      where: { gameweekId },
      select: { teamId: true },
    }),
    prisma.predictedLineup.findMany({
      where: { gameweekId: { lt: gameweekId } },
      orderBy: [{ gameweekId: "desc" }],
      select: {
        teamId: true,
        gameweekId: true,
        formation: true,
        players: {
          where: { isStarting: true },
          orderBy: { slot: "asc" },
          select: { slot: true, playerId: true },
        },
      },
    }),
  ]);

  const existingSet = new Set(existingInGw.map((e) => e.teamId));
  const missingTeams = teams.filter((t) => !existingSet.has(t.id));
  if (missingTeams.length === 0) return [];

  // Latest prior lineup per missing team
  const latestPriorByTeam = new Map<
    number,
    {
      gameweekId: number;
      formation: RealFormationId;
      slots: Record<number, number>;
    }
  >();

  for (const row of priorLineups) {
    if (latestPriorByTeam.has(row.teamId) || row.players.length === 0) continue;
    latestPriorByTeam.set(row.teamId, {
      gameweekId: row.gameweekId,
      formation: normalizeRealFormation(row.formation),
      slots: Object.fromEntries(
        row.players.map((p) => [p.slot, p.playerId])
      ) as Record<number, number>,
    });
  }

  const squadsMap = await loadEnrichedSquadsByTeam(
    missingTeams.map((t) => t.id),
    gameweekId
  );

  return missingTeams.map((team) => {
    const squad = squadsMap.get(team.id) ?? [];
    const previousLineup = latestPriorByTeam.get(team.id) ?? null;
    const result = buildCarryOverAutoFill({
      clubShortName: team.shortName,
      squad,
      previousLineup,
    });
    return {
      teamId: team.id,
      clubShortName: team.shortName,
      result,
    };
  });
}
