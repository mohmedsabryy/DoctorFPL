import {
  fetchBootstrap,
  fetchManagerEntry,
  isValidManagerId,
  type FplManagerPicks,
  type FplManagerSummary,
} from "@/lib/fpl-api";
import {
  CACHE_KEYS,
  CACHE_TTL_SECONDS,
  cacheGet,
  cacheSet,
  tryAcquireLock,
} from "@/lib/fpl-cache";
import {
  loadManagerGwPicks,
  loadManagerHistory,
  loadManagerTransfers,
} from "@/lib/fpl-manager";
import type { FplBootstrap, FplElement } from "@/lib/fpl-types";
import {
  buildInjuryTeamSummaries,
  classifyInjuryCategory,
  computeLeagueCutoffSummary,
  computePlayerDisciplinaryProfile,
  isDepartedOrLoanedNews,
  isRecentNewsTimestamp,
  resolveExpectedReturnEstimate,
  type GameweekWindowMeta,
} from "@/lib/injuries-engine";
import type {
  InjuriesBoardCounts,
  InjuriesBoardData,
  InjuryPlayerItem,
  ManagerSquadInjuryLink,
} from "@/lib/injuries-types";
import { MemoryLruCache } from "@/lib/memory-cache";
import {
  calculateSellingPrice,
  reconstructSquadPurchasePrices,
} from "@/lib/planner-engine";
import type { PlannerHistoricalChip } from "@/lib/planner-types";
import type { NextFixture } from "@/lib/player-types";
import { prisma } from "@/lib/prisma";
import type { FplManagerHistory } from "@/lib/profile";
import { getPlayerBoard, queryPlayerBoard } from "./players";

/**
 * Server-side data engine for `/injuries` (`الإصابات والإيقافات`).
 *
 * Caching strategy (zero-lag, minimal DB egress):
 * - L1 in-process MemoryLruCache (3 minutes) -> instant warm reads
 * - L2 Upstash Redis SWR (`injuries:board:v1`, 15-min freshness window matching
 *   official FPL bootstrap cadence, 2h soft retention) + single-flight lock
 * - Combines live 2026/27 FPL `bootstrap-static` availability, `news_added`,
 *   yellow/red card counts with cached `DoctorFPL xPts` + `Next 3` FDR from
 *   `getPlayerBoard()` and Premier League per-club disciplinary cutoffs.
 */

const FRESHNESS_MS = 15 * 60 * 1000;
const L1_TTL_MS = 3 * 60 * 1000;
const LOCK_TTL_SECONDS = 90;

const l1BoardCache = new MemoryLruCache<{
  board: InjuriesBoardData;
  storedAtMs: number;
}>("injuries-board-v1", 2);

const l1SquadCache = new MemoryLruCache<ManagerSquadInjuryLink>(
  "injuries-squad-v1",
  64
);

function parseNum(value: unknown, fallback = 0): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function asRecord(val: unknown): Record<string, unknown> | null {
  return typeof val === "object" && val !== null && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

function extractNewsAddedIso(raw: Record<string, unknown> | null): string | null {
  if (!raw) return null;
  const val = raw.news_added;
  if (typeof val === "string" && val.trim().length > 0) {
    const ts = Date.parse(val);
    if (Number.isFinite(ts)) return new Date(ts).toISOString();
  }
  return null;
}

async function loadPlayerBoardSafe() {
  try {
    return await getPlayerBoard();
  } catch {
    return await queryPlayerBoard();
  }
}

async function buildFreshInjuriesBoard(): Promise<InjuriesBoardData> {
  const now = new Date();
  const nowMs = now.getTime();

  const [liveBootRes, boardFresh, dbGameweeks] = await Promise.all([
    fetchBootstrap(),
    loadPlayerBoardSafe(),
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
  ]);

  const liveBoot: FplBootstrap | null = liveBootRes.ok ? liveBootRes.data : null;
  const source: "live_fpl" | "db_fallback" = liveBoot
    ? "live_fpl"
    : "db_fallback";

  // Fallback raw map from DB only when live FPL bootstrap failed
  const dbNewsAddedById = new Map<number, string | null>();
  if (!liveBoot) {
    const dbPlayers = await prisma.player.findMany({
      where: { OR: [{ status: { not: "a" } }, { news: { not: null } }] },
      select: { id: true, raw: true },
    });
    for (const row of dbPlayers) {
      dbNewsAddedById.set(row.id, extractNewsAddedIso(asRecord(row.raw)));
    }
  }

  const liveElById = new Map<number, FplElement>();
  if (liveBoot) {
    for (const el of liveBoot.elements) {
      liveElById.set(el.id, el);
    }
  }

  // Active & next GW + upcoming GW window metadata
  let activeGw = 1;
  let nextGw = 1;
  let nextDeadlineIso: string | null = null;
  const upcomingGws: GameweekWindowMeta[] = [];

  if (liveBoot && liveBoot.events.length > 0) {
    const cur = liveBoot.events.find((e) => e.is_current);
    const nxt = liveBoot.events.find((e) => e.is_next);
    activeGw = cur?.id ?? nxt?.id ?? 1;
    nextGw = nxt?.id ?? activeGw;
    nextDeadlineIso = nxt?.deadline_time ?? cur?.deadline_time ?? null;

    for (const ev of liveBoot.events) {
      const ms = Date.parse(ev.deadline_time);
      if (Number.isFinite(ms) && ev.id >= nextGw) {
        upcomingGws.push({ id: ev.id, deadlineMs: ms });
      }
    }
  } else if (dbGameweeks.length > 0) {
    const cur = dbGameweeks.find((g) => g.isCurrent);
    const nxt = dbGameweeks.find((g) => g.isNext);
    activeGw = cur?.id ?? nxt?.id ?? 1;
    nextGw = nxt?.id ?? activeGw;
    nextDeadlineIso =
      nxt?.deadlineTime.toISOString() ??
      cur?.deadlineTime.toISOString() ??
      null;

    for (const g of dbGameweeks) {
      if (g.id >= nextGw) {
        upcomingGws.push({ id: g.id, deadlineMs: g.deadlineTime.getTime() });
      }
    }
  }

  const boardRows = boardFresh.data ?? [];
  const teamMetaMap = new Map<
    number,
    {
      id: number;
      code: number;
      shortName: string;
      name: string;
      nameAr: string | null;
      finishedFixtures: number;
      nextFixture: NextFixture | null;
    }
  >();

  const players: InjuryPlayerItem[] = [];

  for (const bp of boardRows) {
    const liveEl = liveElById.get(bp.id);

    const status = (liveEl?.status ?? bp.status ?? "a").toLowerCase();
    const chanceOfPlaying = liveEl
      ? liveEl.chance_of_playing_next_round
      : bp.chanceOfPlaying;
    const rawNews = liveEl
      ? liveEl.news?.trim() || null
      : bp.news?.trim() || null;
    const newsAddedIso = liveEl
      ? typeof liveEl.news_added === "string" && liveEl.news_added.trim().length > 0
        ? liveEl.news_added
        : null
      : dbNewsAddedById.get(bp.id) ?? null;

    const yellowCards = Math.max(
      0,
      liveEl ? liveEl.yellow_cards : bp.yellowCards ?? 0
    );
    const redCards = Math.max(
      0,
      liveEl ? liveEl.red_cards : bp.redCards ?? 0
    );
    const minutes = Math.max(0, liveEl ? liveEl.minutes : bp.minutes ?? 0);
    const nowCost = liveEl ? liveEl.now_cost : bp.nowCost;
    const totalPoints = liveEl ? liveEl.total_points : bp.totalPoints;
    const selectedByPercent =
      Math.round(
        parseNum(
          liveEl ? liveEl.selected_by_percent : bp.selectedByPercent,
          0
        ) * 10
      ) / 10;
    const form =
      Math.round(parseNum(liveEl ? liveEl.form : bp.form, 0) * 10) / 10;

    const category = classifyInjuryCategory(status, chanceOfPlaying);
    const departed = isDepartedOrLoanedNews(status, rawNews);
    const isRecentNews =
      category !== "available" && isRecentNewsTimestamp(newsAddedIso, nowMs);

    const returnEst = resolveExpectedReturnEstimate({
      news: rawNews,
      nextFixtures: bp.nextFixtures,
      upcomingGws,
      nowMs,
    });

    const disc = computePlayerDisciplinaryProfile({
      yellowCards,
      redCards,
      status,
      minutes,
      teamFinishedFixtures: bp.teamFinishedFixtures,
    });

    const next3Fixtures = bp.nextFixtures.slice(0, 3);
    const next3AvgFdr =
      typeof bp.next3Average === "number" && Number.isFinite(bp.next3Average)
        ? bp.next3Average
        : 3;

    if (!teamMetaMap.has(bp.team.id)) {
      teamMetaMap.set(bp.team.id, {
        id: bp.team.id,
        code: bp.team.code,
        shortName: bp.team.shortName,
        name: bp.team.name,
        nameAr: bp.team.nameAr,
        finishedFixtures: bp.teamFinishedFixtures,
        nextFixture: next3Fixtures[0] ?? null,
      });
    }

    players.push({
      id: bp.id,
      code: bp.code,
      webName: bp.webName,
      webNameAr: bp.webNameAr,
      firstName: bp.firstName ?? "",
      secondName: bp.secondName ?? "",
      teamId: bp.team.id,
      teamCode: bp.team.code,
      teamShort: bp.team.shortName,
      teamName: bp.team.name,
      teamNameAr: bp.team.nameAr,
      positionId: bp.position.id,
      positionShort: bp.position.shortName,
      nowCost,
      selectedByPercent,
      totalPoints,
      minutes,
      starts: bp.starts ?? 0,
      form,
      gwXpts:
        typeof bp.xPtsBreakdown?.total === "number" &&
        Number.isFinite(bp.xPtsBreakdown.total)
          ? Math.round(bp.xPtsBreakdown.total * 10) / 10
          : typeof bp.epNext === "number" && Number.isFinite(bp.epNext)
            ? Math.round(bp.epNext * 10) / 10
            : 0,
      next3AvgFdr,
      next3Fixtures,

      status,
      category,
      chanceOfPlaying,
      news: rawNews,
      newsAr: bp.newsAr ?? null,
      newsAddedIso,
      isRecentNews,
      returnKind: returnEst.returnKind,
      returnUtcMs: returnEst.returnUtcMs,
      expectedReturnGw: returnEst.expectedReturnGw,
      missedMatchesEstimate: returnEst.missedMatchesEstimate,
      isDepartedOrLoaned: departed,

      yellowCards,
      redCards,
      yellowsPer90: disc.yellowsPer90,
      teamFinishedFixtures: bp.teamFinishedFixtures,
      activeThreshold: disc.activeThreshold,
      activeCutoffMatch: disc.activeCutoffMatch,
      matchesUntilReset: disc.matchesUntilReset,
      cardsRemainingToBan: disc.cardsRemainingToBan,
      nextBanLength: disc.nextBanLength,
      riskTier: disc.riskTier,
      alreadyServed5YellowBan: disc.alreadyServed5YellowBan,
    });
  }

  const teams = buildInjuryTeamSummaries({
    teams: Array.from(teamMetaMap.values()),
    players,
  });

  const leagueSummary = computeLeagueCutoffSummary(
    teams.map((t) => t.finishedFixtures)
  );

  const counts: InjuriesBoardCounts = {
    injured: 0,
    doubtful: 0,
    suspended: 0,
    unavailable: 0,
    flaggedCore: 0,
    oneAway: 0,
    twoAway: 0,
    pastThreshold: 0,
    withCards: 0,
    withReds: 0,
    recentNews: 0,
  };

  for (const p of players) {
    if (p.category === "injured") counts.injured += 1;
    else if (p.category === "doubtful") counts.doubtful += 1;
    else if (p.category === "suspended") counts.suspended += 1;
    else if (p.category === "unavailable") counts.unavailable += 1;

    if (
      p.category === "injured" ||
      p.category === "doubtful" ||
      p.category === "suspended"
    ) {
      counts.flaggedCore += 1;
    }

    if (p.riskTier === "one_away") counts.oneAway += 1;
    else if (p.riskTier === "two_away") counts.twoAway += 1;
    else if (p.riskTier === "past_threshold") counts.pastThreshold += 1;

    if (p.yellowCards > 0 || p.redCards > 0) counts.withCards += 1;
    if (p.redCards > 0) counts.withReds += 1;
    if (p.isRecentNews) counts.recentNews += 1;
  }

  return {
    activeGw,
    nextGw,
    nextDeadlineIso,
    fetchedAtIso: now.toISOString(),
    source,
    leaguePhase: leagueSummary.leaguePhase,
    leagueThreshold: leagueSummary.leagueThreshold,
    leagueCutoffMatch: leagueSummary.leagueCutoffMatch,
    leagueMatchesUntilCutoff: leagueSummary.leagueMatchesUntilCutoff,
    teams,
    players,
    counts,
  };
}

export async function loadInjuriesBoard(options?: {
  forceRefresh?: boolean;
}): Promise<{ board: InjuriesBoardData; needsRefresh: boolean }> {
  const forceRefresh = Boolean(options?.forceRefresh);
  const nowMs = Date.now();

  if (!forceRefresh) {
    const l1 = l1BoardCache.get("board");
    if (l1) {
      const age = nowMs - l1.storedAtMs;
      return { board: l1.board, needsRefresh: age >= FRESHNESS_MS };
    }

    const l2 = await cacheGet<InjuriesBoardData>(CACHE_KEYS.injuriesBoard());
    if (l2 && Array.isArray(l2.value?.players) && l2.value.players.length > 0) {
      const fetchedMs = Date.parse(l2.fetchedAt);
      const age = Number.isFinite(fetchedMs) ? nowMs - fetchedMs : FRESHNESS_MS;
      l1BoardCache.set(
        "board",
        {
          board: l2.value,
          storedAtMs: Number.isFinite(fetchedMs) ? fetchedMs : nowMs,
        },
        L1_TTL_MS
      );
      return { board: l2.value, needsRefresh: age >= FRESHNESS_MS };
    }
  }

  const fresh = await buildFreshInjuriesBoard();
  l1BoardCache.set("board", { board: fresh, storedAtMs: nowMs }, L1_TTL_MS);
  await cacheSet(
    CACHE_KEYS.injuriesBoard(),
    fresh,
    CACHE_TTL_SECONDS.injuriesBoardSoft
  );
  return { board: fresh, needsRefresh: false };
}

export async function triggerBackgroundInjuriesRefresh(): Promise<void> {
  const acquired = await tryAcquireLock(
    CACHE_KEYS.injuriesRefreshLock(),
    LOCK_TTL_SECONDS
  );
  if (!acquired) return;
  try {
    const fresh = await buildFreshInjuriesBoard();
    l1BoardCache.set(
      "board",
      { board: fresh, storedAtMs: Date.now() },
      L1_TTL_MS
    );
    await cacheSet(
      CACHE_KEYS.injuriesBoard(),
      fresh,
      CACHE_TTL_SECONDS.injuriesBoardSoft
    );
  } catch (err) {
    console.error("[injuries] background refresh failed:", err);
  }
}

function flattenChips(history: FplManagerHistory | null): PlannerHistoricalChip[] {
  if (!history?.chips) return [];
  const out: PlannerHistoricalChip[] = [];
  for (const item of history.chips) {
    for (const gw of item.events) {
      out.push({ code: item.code, event: gw });
    }
  }
  out.sort((a, b) => a.event - b.event);
  return out;
}

async function readOrFetchEntrySummary(
  managerId: number,
  forceRefresh: boolean
): Promise<
  | { ok: true; manager: FplManagerSummary }
  | { ok: false; reason: "invalid_id" | "not_found" | "unavailable" }
> {
  if (!forceRefresh) {
    const cached = await cacheGet<FplManagerSummary>(
      CACHE_KEYS.entry(managerId)
    );
    if (cached) return { ok: true, manager: cached.value };
  }
  const fetched = await fetchManagerEntry(managerId);
  if (!fetched.ok) return fetched;
  await cacheSet(
    CACHE_KEYS.entry(managerId),
    fetched.manager,
    CACHE_TTL_SECONDS.entry
  );
  return fetched;
}

/**
 * Loads a manager's 15-player active squad (with Free Hit reversion and
 * 50%-profit selling prices) for the personalized "My Squad Risk Radar" strip
 * and accurate in-page Replacement Finder budgets.
 */
export async function loadManagerInjurySquad(
  managerId: number,
  boardPlayers: ReadonlyArray<InjuryPlayerItem>,
  options?: { forceRefresh?: boolean; activeGw?: number }
): Promise<
  | { ok: true; squad: ManagerSquadInjuryLink }
  | { ok: false; reason: "invalid_id" | "not_found" | "unavailable" }
> {
  if (!isValidManagerId(managerId)) {
    return { ok: false, reason: "invalid_id" };
  }

  const forceRefresh = Boolean(options?.forceRefresh);
  const cacheKey = `${managerId}:${options?.activeGw ?? 0}`;
  if (!forceRefresh) {
    const mem = l1SquadCache.get(cacheKey);
    if (mem) return { ok: true, squad: mem };
  }

  const entryRes = await readOrFetchEntrySummary(managerId, forceRefresh);
  if (!entryRes.ok) return entryRes;

  const summary = entryRes.manager;
  const targetGw = Math.max(
    1,
    summary.currentEvent ?? options?.activeGw ?? 1
  );

  const [history, transfers, primaryPicks] = await Promise.all([
    loadManagerHistory(managerId, forceRefresh),
    loadManagerTransfers(managerId, forceRefresh),
    loadManagerGwPicks(managerId, targetGw),
  ]);

  if (!primaryPicks || primaryPicks.data.picks.length === 0) {
    return { ok: false, reason: "unavailable" };
  }

  let effectivePicks: FplManagerPicks = primaryPicks.data;
  let sourceGw = primaryPicks.sourceGw;
  let bankTenths =
    typeof effectivePicks.entryHistory?.bank === "number"
      ? effectivePicks.entryHistory.bank
      : typeof summary.bank === "number"
        ? summary.bank
        : 0;

  if (effectivePicks.activeChip === "freehit" && sourceGw > 1) {
    const prev = await loadManagerGwPicks(managerId, sourceGw - 1);
    if (prev && prev.data.picks.length > 0) {
      effectivePicks = prev.data;
      sourceGw = prev.sourceGw;
      const preFhRow = history?.current.find((r) => r.event === sourceGw);
      if (preFhRow) {
        bankTenths = preFhRow.bank;
      }
    }
  }

  const squadIds = effectivePicks.picks.map((p) => p.element);
  const firstEvent = history?.current[0]?.event ?? 1;
  const historicalChips = flattenChips(history);

  // Pull costChangeStart for the 15 owned players to compute exact selling prices
  const dbCosts = await prisma.player.findMany({
    where: { id: { in: squadIds } },
    select: { id: true, nowCost: true, costChangeStart: true },
  });
  const costStartById = new Map(dbCosts.map((c) => [c.id, c.costChangeStart]));

  const playerPriceMap = new Map(
    boardPlayers.map((p) => [
      p.id,
      { nowCost: p.nowCost, costChangeStart: costStartById.get(p.id) ?? 0 },
    ])
  );

  let firstEventValueMap: Map<number, number> | undefined;
  if (firstEvent > 1 && squadIds.length > 0) {
    const statRows = await prisma.playerGameweekStat.findMany({
      where: { gameweekId: firstEvent, playerId: { in: squadIds } },
      select: { playerId: true, value: true },
    });
    firstEventValueMap = new Map();
    for (const row of statRows) {
      if (row.value > 0 && !firstEventValueMap.has(row.playerId)) {
        firstEventValueMap.set(row.playerId, row.value);
      }
    }
  }

  const purchaseList = reconstructSquadPurchasePrices({
    squadIds,
    transfers: transfers ?? [],
    historicalChips,
    firstEvent,
    playerPriceMap,
    firstEventValueMap,
  });

  const nowCostById = new Map(boardPlayers.map((p) => [p.id, p.nowCost]));
  const sellPriceById: Record<string, number> = {};
  for (const item of purchaseList) {
    const current = nowCostById.get(item.id) ?? item.purchasePrice;
    sellPriceById[String(item.id)] = calculateSellingPrice(
      item.purchasePrice,
      current
    );
  }

  const squad: ManagerSquadInjuryLink = {
    managerId: summary.id,
    teamName: summary.teamName,
    gw: sourceGw,
    bankTenths,
    playerIds: squadIds,
    sellPriceById,
  };

  l1SquadCache.set(cacheKey, squad, 5 * 60 * 1000);
  return { ok: true, squad };
}
