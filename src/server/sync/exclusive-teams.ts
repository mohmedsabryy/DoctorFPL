import "server-only";

import {
  mapFplChipToEnum,
  resolveSafeFormation,
  type ExclusiveCompactAutoSub,
  type ExclusiveCompactPick,
  type ExclusiveCompactTransfer,
} from "@/lib/exclusive-teams-types";
import {
  fetchEventLive,
  fetchManagerEntry,
  fetchManagerHistory,
  fetchManagerPicks,
  fetchManagerTransfers,
} from "@/lib/fpl-api";
import { getSquadValueTenths } from "@/lib/profile";
import {
  CACHE_KEYS,
  CACHE_TTL_SECONDS,
  cacheGet,
  cacheSet,
  tryAcquireLock,
} from "@/lib/fpl-cache";
import type { FplEventLive } from "@/lib/fpl-types";
import { prisma } from "@/lib/prisma";
import { revalidateTagAllWorkers, TAGS } from "@/server/services/cache";

/**
 * SERVER-ONLY Exclusive Teams Sync Engine.
 *
 * SECURITY INVARIANT:
 * - This module and `src/actions/admin-exclusive-teams.ts` are the ONLY files
 *   allowed to read `ExclusiveStar.fplManagerId`.
 * - NEVER log `fplManagerId`, NEVER include it in thrown errors, NEVER include
 *   it in returned summaries, and NEVER store raw FPL `teamName`/`managerName`.
 */

export type StarSyncOutcome = {
  starId: string;
  ok: boolean;
  syncedGws: number[];
  latestGwId: number | null;
  errorCode: string | null;
};

export type AllStarsSyncOutcome = {
  ok: boolean;
  skipped: boolean;
  reason?: string;
  totalStars: number;
  syncedStars: number;
  failedStars: number;
  targetGwId: number | null;
};

const POLITE_DELAY_MS = 110;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function loadGwLivePointsMap(
  gwId: number,
  isFinalized: boolean,
  memo: Map<number, Map<number, number>>
): Promise<Map<number, number>> {
  const existing = memo.get(gwId);
  if (existing) return existing;

  const map = new Map<number, number>();

  // 1. Check Redis live event cache first (zero FPL calls if already cached)
  const cached = await cacheGet<FplEventLive>(CACHE_KEYS.liveEvent(gwId));
  let liveData: FplEventLive | null = cached?.value ?? null;

  // 2. Fetch official FPL live payload once and cache it cleanly
  if (!liveData) {
    const res = await fetchEventLive(gwId);
    if (res.ok) {
      liveData = res.data;
      await cacheSet(
        CACHE_KEYS.liveEvent(gwId),
        res.data,
        isFinalized
          ? CACHE_TTL_SECONDS.historicalLive
          : CACHE_TTL_SECONDS.liveEvent
      );
    }
  }

  if (liveData && Array.isArray(liveData.elements)) {
    for (const el of liveData.elements) {
      const pts =
        typeof el.stats?.total_points === "number" &&
        Number.isFinite(el.stats.total_points)
          ? el.stats.total_points
          : 0;
      map.set(el.id, pts);
    }
  }

  memo.set(gwId, map);
  return map;
}

async function loadPlayerPositionMap(): Promise<Map<number, number>> {
  const players = await prisma.player.findMany({
    select: { id: true, positionId: true },
  });
  return new Map(players.map((p) => [p.id, p.positionId]));
}

type SyncGwMeta = {
  id: number;
  deadlineTime: Date;
  finished: boolean;
  dataChecked: boolean;
  isCurrent: boolean;
};

async function loadStartedGameweeks(): Promise<SyncGwMeta[]> {
  const now = new Date();
  const rows = await prisma.gameweek.findMany({
    where: {
      OR: [
        { isCurrent: true },
        { finished: true },
        { deadlineTime: { lte: now } },
      ],
    },
    select: {
      id: true,
      deadlineTime: true,
      finished: true,
      dataChecked: true,
      isCurrent: true,
    },
    orderBy: { id: "asc" },
  });
  return rows;
}

function safeRevalidateExclusiveTeams() {
  revalidateTagAllWorkers([TAGS.exclusiveTeams, TAGS.homepage], {
    paths: ["/ar/exclusive-teams", "/en/exclusive-teams"],
  });
}

/**
 * Syncs one Exclusive Star's FPL squad(s) & transfers server-side.
 * - `backfillAll`: pulls all played GWs (`GW 1..current`) not yet finalized.
 * - Default: pulls latest locked GW + any unfinalized previously stored GWs.
 */
export async function syncExclusiveStarById(
  starId: string,
  options?: {
    backfillAll?: boolean;
    targetGwId?: number;
    positionMap?: Map<number, number>;
    liveMemo?: Map<number, Map<number, number>>;
    startedGws?: SyncGwMeta[];
    skipRevalidate?: boolean;
  }
): Promise<StarSyncOutcome> {
  const star = await prisma.exclusiveStar.findUnique({
    where: { id: starId },
    select: {
      id: true,
      fplManagerId: true,
      active: true,
      gws: {
        select: {
          gameweekId: true,
          isFinalized: true,
        },
      },
    },
  });

  if (!star) {
    return {
      starId,
      ok: false,
      syncedGws: [],
      latestGwId: null,
      errorCode: "not_found",
    };
  }

  const startedGws = options?.startedGws ?? (await loadStartedGameweeks());
  if (startedGws.length === 0) {
    return {
      starId: star.id,
      ok: true,
      syncedGws: [],
      latestGwId: null,
      errorCode: null,
    };
  }

  const gwById = new Map(startedGws.map((g) => [g.id, g]));
  const latestStartedGw = startedGws[startedGws.length - 1]!;

  const existingByGw = new Map(
    star.gws.map((g) => [g.gameweekId, g.isFinalized])
  );

  // Fetch manager profile (countryIso only — NEVER store raw teamName/managerName!),
  // history (career seasons & chips), and transfers server-side.
  const [entryRes, historyRes, transfersRes] = await Promise.all([
    fetchManagerEntry(star.fplManagerId),
    fetchManagerHistory(star.fplManagerId),
    fetchManagerTransfers(star.fplManagerId),
  ]);

  if (!historyRes.ok) {
    const code = historyRes.reason;
    await prisma.exclusiveStar.update({
      where: { id: star.id },
      data: { syncError: code },
      select: { id: true },
    });
    return {
      starId: star.id,
      ok: false,
      syncedGws: [],
      latestGwId: null,
      errorCode: code,
    };
  }

  const countryIso = entryRes.ok ? (entryRes.manager.countryIso ?? null) : null;
  const compactChips = historyRes.history.chips
    .map((chip) => {
      const mapped = mapFplChipToEnum(chip.code);
      return mapped ? { c: mapped, e: chip.events } : null;
    })
    .filter((item): item is { c: "WC" | "FH" | "BB" | "TC"; e: number[] } => item !== null);
  const compactCareer = historyRes.history.past.map((season) => ({
    s: season.seasonName,
    r: season.rank,
    p: season.totalPoints,
  }));

  const historyByGw = new Map(
    historyRes.history.current.map((row) => [row.event, row])
  );

  const transfersByGw = new Map<number, ExclusiveCompactTransfer[]>();
  if (transfersRes.ok) {
    for (const tr of transfersRes.transfers) {
      const list = transfersByGw.get(tr.event) ?? [];
      list.push({ in: tr.elementIn, out: tr.elementOut });
      transfersByGw.set(tr.event, list);
    }
  }

  // Decide which GWs to fetch & upsert
  const targetGwSet = new Set<number>();

  if (options?.targetGwId && gwById.has(options.targetGwId)) {
    targetGwSet.add(options.targetGwId);
  } else if (options?.backfillAll) {
    for (const row of historyRes.history.current) {
      if (!gwById.has(row.event)) continue;
      if (existingByGw.get(row.event) === true) continue;
      targetGwSet.add(row.event);
    }
    if (existingByGw.get(latestStartedGw.id) !== true) {
      targetGwSet.add(latestStartedGw.id);
    }
  } else {
    // Sync current locked GW + any previously stored unfinalized GWs + any missing GWs from history
    if (existingByGw.get(latestStartedGw.id) !== true) {
      targetGwSet.add(latestStartedGw.id);
    }
    for (const [gwId, isFinal] of existingByGw.entries()) {
      if (!isFinal && gwById.has(gwId)) {
        targetGwSet.add(gwId);
      }
    }
    // Also backfill any missing GW present in history
    for (const row of historyRes.history.current) {
      if (gwById.has(row.event) && !existingByGw.has(row.event)) {
        targetGwSet.add(row.event);
      }
    }
  }

  const gwsToSync = Array.from(targetGwSet).sort((a, b) => a - b);
  if (gwsToSync.length === 0) {
    const maxGw = star.gws.reduce((acc, g) => Math.max(acc, g.gameweekId), 0);
    await prisma.exclusiveStar.update({
      where: { id: star.id },
      data: {
        countryIso,
        chipsHistory: compactChips,
        careerSeasons: compactCareer,
        lastSyncedGw: maxGw > 0 ? maxGw : null,
        lastSyncedAt: new Date(),
        syncError: null,
      },
      select: { id: true },
    });
    // Backfill teamValue & bank on existing rows directly from historyRes if missing
    for (const row of historyRes.history.current) {
      if (!existingByGw.has(row.event)) continue;
      const pureSquadVal = getSquadValueTenths(row.value, row.bank);
      await prisma.exclusiveStarGw.updateMany({
        where: { starId: star.id, gameweekId: row.event, teamValue: null },
        data: { teamValue: pureSquadVal, bank: row.bank },
      });
    }
    return {
      starId: star.id,
      ok: true,
      syncedGws: [],
      latestGwId: maxGw > 0 ? maxGw : null,
      errorCode: null,
    };
  }

  const positionMap = options?.positionMap ?? (await loadPlayerPositionMap());
  const liveMemo = options?.liveMemo ?? new Map<number, Map<number, number>>();
  const syncedGws: number[] = [];

  for (let i = 0; i < gwsToSync.length; i++) {
    const gwId = gwsToSync[i]!;
    const gwMeta = gwById.get(gwId);
    if (!gwMeta) continue;

    if (i > 0) {
      await sleep(POLITE_DELAY_MS);
    }

    const picksRes = await fetchManagerPicks(star.fplManagerId, gwId);
    if (!picksRes.ok) {
      // Right after deadline while FPL is still updating, current GW picks may temporarily 404.
      continue;
    }

    const isFinalized = Boolean(gwMeta.finished && gwMeta.dataChecked);
    const livePtsMap = await loadGwLivePointsMap(gwId, isFinalized, liveMemo);

    const compactPicks: ExclusiveCompactPick[] = picksRes.picks.picks.map(
      (pk) => ({
        e: pk.element,
        p: pk.position,
        m: pk.multiplier,
        c: pk.isCaptain,
        v: pk.isViceCaptain,
        pts: livePtsMap.get(pk.element) ?? 0,
      })
    );

    let defCount = 0;
    let midCount = 0;
    let fwdCount = 0;
    let captainPlayerId: number | null = null;
    let vicePlayerId: number | null = null;

    for (const pk of compactPicks) {
      if (pk.c) captainPlayerId = pk.e;
      if (pk.v) vicePlayerId = pk.e;
      if (pk.p <= 11) {
        const pos = positionMap.get(pk.e) ?? 3;
        if (pos === 2) defCount++;
        else if (pos === 3) midCount++;
        else if (pos === 4) fwdCount++;
      }
    }

    const formation = resolveSafeFormation(defCount, midCount, fwdCount);
    const activeChip = mapFplChipToEnum(picksRes.picks.activeChip);
    const entryHist = picksRes.picks.entryHistory;
    const histRow = historyByGw.get(gwId);
    const prevHistRow = gwId > 1 ? historyByGw.get(gwId - 1) : undefined;

    // Official FPL updates `/entry/{id}/` (`summary_overall_rank`,
    // `summary_overall_points`, `summary_event_points`, `summary_event_rank`)
    // hours before it materializes `entry_history.overall_rank` / `total_points`
    // inside `/picks/` and `/history/` after each matchday batch. Prefer the
    // live `/entry/` summary whenever it points at this exact Gameweek.
    const entrySummary =
      entryRes.ok && entryRes.manager.currentEvent === gwId
        ? entryRes.manager
        : null;

    const gwPoints =
      entrySummary?.eventPoints ??
      entryHist?.points ??
      histRow?.points ??
      0;
    const transferCost =
      entryHist?.eventTransfersCost ?? histRow?.transfersCost ?? 0;
    const transfersCount =
      entryHist?.eventTransfers ?? histRow?.transfers ?? 0;
    const pointsOnBench =
      entryHist?.pointsOnBench ?? histRow?.pointsOnBench ?? 0;

    const fallbackTotalPoints =
      entryHist?.totalPoints ?? histRow?.totalPoints ?? 0;
    const derivedTotalFromPrev =
      prevHistRow && Number.isFinite(prevHistRow.totalPoints)
        ? prevHistRow.totalPoints + gwPoints - transferCost
        : null;
    const totalPoints =
      entrySummary?.overallPoints ??
      (!isFinalized &&
      derivedTotalFromPrev !== null &&
      derivedTotalFromPrev !== fallbackTotalPoints &&
      gwPoints > 0
        ? derivedTotalFromPrev
        : fallbackTotalPoints);

    const rawValue = entryHist?.value ?? histRow?.value ?? null;
    const rawBank = entryHist?.bank ?? histRow?.bank ?? null;
    const pureSquadValue = getSquadValueTenths(rawValue, rawBank);
    const overallRank =
      entrySummary?.overallRank ??
      entryHist?.overallRank ??
      histRow?.overallRank ??
      null;
    const gwRank =
      entrySummary?.eventRank ??
      entryHist?.rank ??
      histRow?.rank ??
      null;

    const autoSubs: ExclusiveCompactAutoSub[] = (
      picksRes.picks.automaticSubs ?? []
    ).map((sub) => ({
      in: sub.elementIn,
      out: sub.elementOut,
    }));

    const gwTransfers: ExclusiveCompactTransfer[] =
      activeChip === "WC" || activeChip === "FH"
        ? []
        : (transfersByGw.get(gwId) ?? []);

    await prisma.exclusiveStarGw.upsert({
      where: {
        starId_gameweekId: {
          starId: star.id,
          gameweekId: gwId,
        },
      },
      create: {
        starId: star.id,
        gameweekId: gwId,
        formation,
        activeChip,
        gwPoints,
        transferCost,
        transfersCount,
        pointsOnBench,
        totalPoints,
        teamValue: pureSquadValue,
        bank: rawBank,
        overallRank,
        gwRank,
        captainPlayerId,
        vicePlayerId,
        picks: compactPicks,
        transfers: gwTransfers,
        autoSubs,
        isFinalized,
        syncedAt: new Date(),
      },
      update: {
        formation,
        activeChip,
        gwPoints,
        transferCost,
        transfersCount,
        pointsOnBench,
        totalPoints,
        teamValue: pureSquadValue,
        bank: rawBank,
        overallRank,
        gwRank,
        captainPlayerId,
        vicePlayerId,
        picks: compactPicks,
        transfers: gwTransfers,
        autoSubs,
        isFinalized,
        syncedAt: new Date(),
      },
      select: { id: true },
    });

    syncedGws.push(gwId);
  }

  const allSyncedGwIds = [
    ...Array.from(existingByGw.keys()),
    ...syncedGws,
  ];
  const latestGwId =
    allSyncedGwIds.length > 0 ? Math.max(...allSyncedGwIds) : null;

  await prisma.exclusiveStar.update({
    where: { id: star.id },
    data: {
      countryIso,
      chipsHistory: compactChips,
      careerSeasons: compactCareer,
      lastSyncedGw: latestGwId,
      lastSyncedAt: new Date(),
      syncError: null,
    },
    select: { id: true },
  });

  if (!options?.skipRevalidate) {
    safeRevalidateExclusiveTeams();
  }

  return {
    starId: star.id,
    ok: true,
    syncedGws,
    latestGwId,
    errorCode: null,
  };
}

/**
 * Syncs all active Exclusive Stars in polite throttled batches behind a
 * single-flight Redis lock. Safe to call from scheduled crons AND Admin UI.
 */
export async function syncAllExclusiveStars(options?: {
  force?: boolean;
  backfillAll?: boolean;
}): Promise<AllStarsSyncOutcome> {
  const startedGws = await loadStartedGameweeks();
  if (startedGws.length === 0) {
    return {
      ok: true,
      skipped: true,
      reason: "no_started_gameweeks",
      totalStars: 0,
      syncedStars: 0,
      failedStars: 0,
      targetGwId: null,
    };
  }

  // Always target the newest started GW (highest id with deadlineTime <= now),
  // even before hourly bootstrap flips `isCurrent = true` right after deadline.
  const latestGw = startedGws[startedGws.length - 1]!;
  const phase =
    latestGw.finished && latestGw.dataChecked ? "finalized" : "locked";

  // Fast exit on automated bootstrap cron ticks if this GW phase already completed.
  if (!options?.force && !options?.backfillAll) {
    const marker = await cacheGet<boolean>(
      CACHE_KEYS.exclusiveAutoSyncGw(latestGw.id, phase)
    );
    if (marker?.value === true) {
      return {
        ok: true,
        skipped: true,
        reason: "already_synced_phase",
        totalStars: 0,
        syncedStars: 0,
        failedStars: 0,
        targetGwId: latestGw.id,
      };
    }
  }

  const locked = await tryAcquireLock(CACHE_KEYS.exclusiveSyncLock(), 180);
  if (!locked) {
    return {
      ok: true,
      skipped: true,
      reason: "sync_in_progress",
      totalStars: 0,
      syncedStars: 0,
      failedStars: 0,
      targetGwId: latestGw.id,
    };
  }

  const stars = await prisma.exclusiveStar.findMany({
    where: { active: true },
    select: { id: true },
    orderBy: [{ category: "asc" }, { allTimeRank: "asc" }, { sortOrder: "asc" }],
  });

  if (stars.length === 0) {
    return {
      ok: true,
      skipped: false,
      totalStars: 0,
      syncedStars: 0,
      failedStars: 0,
      targetGwId: latestGw.id,
    };
  }

  const positionMap = await loadPlayerPositionMap();
  const liveMemo = new Map<number, Map<number, number>>();

  let syncedStars = 0;
  let failedStars = 0;
  let allReachedLatestGw = true;

  const BATCH_SIZE = 3;
  for (let i = 0; i < stars.length; i += BATCH_SIZE) {
    const batch = stars.slice(i, i + BATCH_SIZE);
    const outcomes = await Promise.all(
      batch.map((s) =>
        syncExclusiveStarById(s.id, {
          backfillAll: options?.backfillAll,
          positionMap,
          liveMemo,
          startedGws,
          skipRevalidate: true,
        })
      )
    );

    for (const outcome of outcomes) {
      if (outcome.ok) {
        syncedStars++;
        if (outcome.latestGwId === null || outcome.latestGwId < latestGw.id) {
          allReachedLatestGw = false;
        }
      } else {
        failedStars++;
        allReachedLatestGw = false;
      }
    }

    if (i + BATCH_SIZE < stars.length) {
      await sleep(160);
    }
  }

  safeRevalidateExclusiveTeams();

  if (allReachedLatestGw && failedStars === 0) {
    await cacheSet(
      CACHE_KEYS.exclusiveAutoSyncGw(latestGw.id, phase),
      true,
      phase === "finalized" ? 7 * 24 * 60 * 60 : 45 * 60
    );
  }

  return {
    ok: failedStars === 0,
    skipped: false,
    totalStars: stars.length,
    syncedStars,
    failedStars,
    targetGwId: latestGw.id,
  };
}

const POST_DEADLINE_MIN_DELAY_MS = 8 * 60 * 1000; // Wait 8m for FPL "Game is being updated"
const POST_DEADLINE_WINDOW_MS = 6 * 60 * 60 * 1000; // Auto-poll for up to 6h post-deadline
const POST_DEADLINE_CHECK_THROTTLE_SECONDS = 180; // Max 1 check per 3 min (0 DB queries otherwise)
const OFFICIAL_RANK_PROBE_THROTTLE_SECONDS = 8 * 60; // Probe 1 star every 8m for post-matchday FPL rank batches

/**
 * Lightweight Redis-throttled lifecycle sync trigger invoked from `/api/cron/live`:
 * - Costs 0 DB queries outside the 3-minute throttle.
 * - Handles all 3 Exclusive Teams sync milestones automatically without waiting
 *   for the hourly bootstrap cron:
 *   1. **Finalized GW**: As soon as DB `Gameweek` flips `finished && dataChecked`,
 *      syncs all 155 stars with `isFinalized: true` + official auto-subs/ranks.
 *   2. **Post-Deadline (`deadline + 8m .. +6h`)**: Probes 1 star's `/picks/{gw}`
 *      and syncs all 155 squads within 10-15m of deadline.
 *   3. **Post-Matchday Official Rank Batch (active GW, every 8m)**: Probes 1
 *      star's `/entry/{id}/`; the moment FPL updates `summary_overall_rank` /
 *      `summary_overall_points` after a matchday ends, immediately syncs all
 *      155 stars and broadcasts multi-worker cache revalidation.
 */
export async function checkAndTriggerPostDeadlineExclusiveSync(): Promise<{
  ok: boolean;
  skipped: boolean;
  reason?: string;
  targetGwId?: number;
}> {
  const canCheck = await tryAcquireLock(
    CACHE_KEYS.exclusivePostDeadlineThrottle(),
    POST_DEADLINE_CHECK_THROTTLE_SECONDS
  );
  if (!canCheck) {
    return { ok: true, skipped: true, reason: "throttled" };
  }

  const now = new Date();
  const latestGw = await prisma.gameweek.findFirst({
    where: {
      OR: [{ isCurrent: true }, { deadlineTime: { lte: now } }],
    },
    orderBy: { id: "desc" },
    select: {
      id: true,
      deadlineTime: true,
      finished: true,
      dataChecked: true,
    },
  });

  if (!latestGw) {
    return { ok: true, skipped: true, reason: "no_started_gw" };
  }

  // 1. Finalized GW catch-up: immediately finalize all 155 stars if not done yet
  if (latestGw.finished && latestGw.dataChecked) {
    const alreadyFinalized = await cacheGet<boolean>(
      CACHE_KEYS.exclusiveAutoSyncGw(latestGw.id, "finalized")
    );
    if (alreadyFinalized?.value === true) {
      return {
        ok: true,
        skipped: true,
        reason: "gw_finalized",
        targetGwId: latestGw.id,
      };
    }

    const outcome = await syncAllExclusiveStars();
    return {
      ok: outcome.ok,
      skipped: outcome.skipped,
      reason: outcome.reason ?? "finalized_sync_triggered",
      targetGwId: latestGw.id,
    };
  }

  const elapsedMs = now.getTime() - latestGw.deadlineTime.getTime();
  if (elapsedMs < POST_DEADLINE_MIN_DELAY_MS) {
    return {
      ok: true,
      skipped: true,
      reason: "before_post_deadline_delay",
      targetGwId: latestGw.id,
    };
  }

  // 2. Post-deadline initial locked-squad sync (within 6h of deadline)
  if (elapsedMs <= POST_DEADLINE_WINDOW_MS) {
    const alreadySynced = await cacheGet<boolean>(
      CACHE_KEYS.exclusiveAutoSyncGw(latestGw.id, "locked")
    );
    if (alreadySynced?.value !== true) {
      const probeStar = await prisma.exclusiveStar.findFirst({
        where: { active: true },
        select: { fplManagerId: true },
        orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
      });
      if (!probeStar) {
        return { ok: true, skipped: true, reason: "no_active_stars" };
      }

      const probeRes = await fetchManagerPicks(
        probeStar.fplManagerId,
        latestGw.id
      );
      if (
        !probeRes.ok ||
        !Array.isArray(probeRes.picks.picks) ||
        probeRes.picks.picks.length === 0
      ) {
        return {
          ok: true,
          skipped: true,
          reason: "fpl_picks_not_ready",
          targetGwId: latestGw.id,
        };
      }

      const outcome = await syncAllExclusiveStars();
      return {
        ok: outcome.ok,
        skipped: outcome.skipped,
        reason: outcome.reason,
        targetGwId: latestGw.id,
      };
    }
  }

  // 3. Active GW post-matchday official rank batch detection (throttled every 8m):
  //    Probe ONE active star's `/entry/` summary against its stored DB GW row.
  //    The moment FPL finishes a matchday rank batch, sync all 155 stars immediately!
  const canProbeRanks = await tryAcquireLock(
    CACHE_KEYS.exclusiveOfficialRankProbeThrottle(),
    OFFICIAL_RANK_PROBE_THROTTLE_SECONDS
  );
  if (!canProbeRanks) {
    return {
      ok: true,
      skipped: true,
      reason: "official_rank_probe_throttled",
      targetGwId: latestGw.id,
    };
  }

  const probeStar = await prisma.exclusiveStar.findFirst({
    where: { active: true },
    select: {
      id: true,
      fplManagerId: true,
      gws: {
        where: { gameweekId: latestGw.id },
        take: 1,
        select: {
          gwPoints: true,
          totalPoints: true,
          overallRank: true,
        },
      },
    },
    orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
  });

  if (!probeStar) {
    return { ok: true, skipped: true, reason: "no_active_stars" };
  }

  const entryRes = await fetchManagerEntry(probeStar.fplManagerId);
  if (!entryRes.ok || entryRes.manager.currentEvent !== latestGw.id) {
    return {
      ok: true,
      skipped: true,
      reason: "entry_summary_not_on_latest_gw",
      targetGwId: latestGw.id,
    };
  }

  const stored = probeStar.gws[0] ?? null;
  const officialChanged =
    stored === null ||
    (entryRes.manager.overallRank !== null &&
      entryRes.manager.overallRank !== stored.overallRank) ||
    (entryRes.manager.overallPoints !== null &&
      entryRes.manager.overallPoints !== stored.totalPoints) ||
    (entryRes.manager.eventPoints !== null &&
      entryRes.manager.eventPoints !== stored.gwPoints);

  if (!officialChanged) {
    return {
      ok: true,
      skipped: true,
      reason: "official_rank_unchanged",
      targetGwId: latestGw.id,
    };
  }

  const outcome = await syncAllExclusiveStars({ force: true });
  return {
    ok: outcome.ok,
    skipped: outcome.skipped,
    reason: outcome.reason ?? "official_rank_batch_synced",
    targetGwId: latestGw.id,
  };
}
