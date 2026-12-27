import fs from "node:fs";
import path from "node:path";
import {
  fetchClassicLeagueStandings,
  fetchManagerPicks,
  fetchManagerTransfers,
  type FplManagerTransfer,
} from "../../src/lib/fpl-api";
import {
  getR2Json,
  isR2Configured,
  putR2Json,
  R2_KEYS,
} from "../../src/lib/r2-storage";

/**
 * Top-10K Popular GW Transfers Computer & Persistent Cache (`engine/`).
 *
 * Computes the most popular `OUT -> IN` transfer pairs made for a locked
 * Gameweek across a stratified Top-10,000 sample (10 League-314 pages spanning
 * ranks #1..#9,750, 120 sampled managers, Wildcard/Free-Hit squads excluded).
 *
 * Since locked GW transfers are 100% immutable once the deadline passes, the
 * result is computed ONCE per Gameweek and persisted to local NVMe + R2 so
 * restarts and live ticks incur zero extra FPL API calls.
 */

const FPL_OVERALL_LEAGUE_ID = 314;
const TOP10K_SAMPLE_PAGES = [1, 10, 25, 45, 70, 95, 120, 145, 170, 195] as const;
const DEFAULT_SAMPLE_SIZE = 120;
const DEFAULT_CONCURRENCY = 12;
const MIN_VALID_SAMPLE_MANAGERS = 20;

export type CachedPopularTransfersPayload = {
  gameweekId: number;
  sampleSize: number;
  computedAt: string;
  /** Compact tuples `[outId, inId, pctOfTop10k]` sorted descending by share. */
  pairs: Array<[number, number, number]>;
};

function getCacheDir(): string {
  const dir =
    process.env.ENGINE_DATA_DIR?.trim() ||
    path.join(process.cwd(), ".engine-data");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function localPopularTransfersPath(gameweekId: number): string {
  return path.join(getCacheDir(), `popular-transfers-gw${gameweekId}.json`);
}

function isValidPayload(
  raw: unknown,
  expectedGw: number
): raw is CachedPopularTransfersPayload {
  if (!raw || typeof raw !== "object") return false;
  const obj = raw as Record<string, unknown>;
  if (obj.gameweekId !== expectedGw) return false;
  if (typeof obj.sampleSize !== "number" || obj.sampleSize < 10) return false;
  if (!Array.isArray(obj.pairs) || obj.pairs.length === 0) return false;
  return obj.pairs.every(
    (p) =>
      Array.isArray(p) &&
      p.length === 3 &&
      typeof p[0] === "number" &&
      p[0] > 0 &&
      typeof p[1] === "number" &&
      p[1] > 0 &&
      typeof p[2] === "number" &&
      p[2] > 0
  );
}

function sampleEvenly<T>(items: readonly T[], count: number): T[] {
  if (items.length <= count) return [...items];
  if (count <= 0) return [];
  if (count === 1) return [items[0]!];
  const out: T[] = [];
  const step = (items.length - 1) / (count - 1);
  const seen = new Set<number>();
  for (let i = 0; i < count; i += 1) {
    const idx = Math.round(i * step);
    if (!seen.has(idx) && items[idx] !== undefined) {
      seen.add(idx);
      out.push(items[idx]!);
    }
  }
  return out;
}

/**
 * Collapses chain transfers (`A -> B` and `B -> C` => `A -> C`) and pairs
 * incoming players with same-position outgoing players first.
 */
export function extractNetTransferPairs(
  gwMoves: readonly FplManagerTransfer[],
  playerPositionById: ReadonlyMap<number, number>
): Array<[number, number]> {
  if (gwMoves.length === 0) return [];

  const netOut: number[] = [];
  const netIn: number[] = [];
  for (const tr of gwMoves) {
    const outIdx = netIn.indexOf(tr.elementOut);
    if (outIdx !== -1) netIn.splice(outIdx, 1);
    else netOut.push(tr.elementOut);

    const inIdx = netOut.indexOf(tr.elementIn);
    if (inIdx !== -1) netOut.splice(inIdx, 1);
    else netIn.push(tr.elementIn);
  }

  const remOuts = [...netOut];
  const pairs: Array<[number, number]> = [];
  const seen = new Set<string>();

  for (const inId of netIn) {
    const inPos = playerPositionById.get(inId);
    let idx =
      inPos !== undefined
        ? remOuts.findIndex((oid) => playerPositionById.get(oid) === inPos)
        : -1;
    if (idx === -1) idx = 0;
    const outId = remOuts.splice(idx, 1)[0];
    if (outId === undefined || outId === inId) continue;
    const key = `${outId}:${inId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    pairs.push([outId, inId]);
  }

  return pairs;
}

export async function loadPersistedPopularTransfers(
  gameweekId: number
): Promise<CachedPopularTransfersPayload | null> {
  if (gameweekId <= 1) {
    return {
      gameweekId,
      sampleSize: 0,
      computedAt: new Date().toISOString(),
      pairs: [],
    };
  }

  const localPath = localPopularTransfersPath(gameweekId);
  if (fs.existsSync(localPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(localPath, "utf8")) as unknown;
      if (isValidPayload(parsed, gameweekId)) {
        return parsed;
      }
    } catch {
      // Corrupt local file — fall through to R2 or recompute.
    }
  }

  if (isR2Configured()) {
    const r2Hit = await getR2Json<unknown>(
      R2_KEYS.popularTransfers(gameweekId)
    );
    if (isValidPayload(r2Hit, gameweekId)) {
      try {
        fs.writeFileSync(localPath, JSON.stringify(r2Hit), "utf8");
      } catch {
        // Non-fatal local disk write error.
      }
      return r2Hit;
    }
  }

  return null;
}

export async function computeAndPersistPopularTransfers(params: {
  gameweekId: number;
  playerPositionById: ReadonlyMap<number, number>;
  sampleSize?: number;
  concurrency?: number;
  persist?: boolean;
  onProgress?: (msg: string) => void;
}): Promise<CachedPopularTransfersPayload | null> {
  const {
    gameweekId,
    playerPositionById,
    sampleSize = DEFAULT_SAMPLE_SIZE,
    concurrency = DEFAULT_CONCURRENCY,
    persist = true,
    onProgress,
  } = params;

  if (gameweekId <= 1) {
    return {
      gameweekId,
      sampleSize: 0,
      computedAt: new Date().toISOString(),
      pairs: [],
    };
  }

  // 1. Fetch stratified Top-10K League 314 pages (#1 .. #9,750)
  const pageResults = await Promise.all(
    TOP10K_SAMPLE_PAGES.map((page) =>
      fetchClassicLeagueStandings(FPL_OVERALL_LEAGUE_ID, page)
    )
  );

  const uniqueEntries: number[] = [];
  const seenEntries = new Set<number>();
  const perPageTarget = Math.max(
    4,
    Math.ceil(sampleSize / TOP10K_SAMPLE_PAGES.length)
  );

  for (const res of pageResults) {
    if (!res.ok || res.standings.results.length === 0) continue;
    const picked = sampleEvenly(res.standings.results, perPageTarget);
    for (const row of picked) {
      if (seenEntries.has(row.entry)) continue;
      seenEntries.add(row.entry);
      uniqueEntries.push(row.entry);
    }
  }

  const sampledEntries = sampleEvenly(uniqueEntries, sampleSize);
  if (sampledEntries.length < MIN_VALID_SAMPLE_MANAGERS) {
    onProgress?.(
      `GW${gameweekId}: insufficient Top-10K entries (${sampledEntries.length})`
    );
    return null;
  }

  onProgress?.(
    `GW${gameweekId}: sampling transfers for ${sampledEntries.length} Top-10K managers...`
  );

  // 2. Fetch transfers politely in bounded parallel workers
  const pairCounts = new Map<string, number>();
  let sampledManagers = 0;
  let skippedChipManagers = 0;

  let cursor = 0;
  const workerCount = Math.max(2, Math.min(concurrency, sampledEntries.length));
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (cursor < sampledEntries.length) {
        const idx = cursor;
        cursor += 1;
        const entryId = sampledEntries[idx]!;
        const trRes = await fetchManagerTransfers(entryId);
        if (!trRes.ok) continue;

        const gwMoves = trRes.transfers.filter((t) => t.event === gameweekId);

        // Exclude Wildcard & Free Hit squads (only fetch picks when >= 4 moves
        // to keep extra FPL API calls minimal while preventing WC pollution).
        if (gwMoves.length >= 4) {
          const picksRes = await fetchManagerPicks(entryId, gameweekId);
          if (
            picksRes.ok &&
            (picksRes.picks.activeChip === "wildcard" ||
              picksRes.picks.activeChip === "freehit")
          ) {
            skippedChipManagers += 1;
            continue;
          }
          // Even if picks fetch transiently fails, skip obvious 7+ WC storms
          if (!picksRes.ok && gwMoves.length >= 7) {
            skippedChipManagers += 1;
            continue;
          }
        }

        sampledManagers += 1;
        if (gwMoves.length === 0) continue;

        const pairs = extractNetTransferPairs(gwMoves, playerPositionById);
        for (const [outId, inId] of pairs) {
          const key = `${outId}:${inId}`;
          pairCounts.set(key, (pairCounts.get(key) ?? 0) + 1);
        }
      }
    })
  );

  if (sampledManagers < MIN_VALID_SAMPLE_MANAGERS) {
    onProgress?.(
      `GW${gameweekId}: too few valid transfer samples (${sampledManagers})`
    );
    return null;
  }

  const pairs: Array<[number, number, number]> = [...pairCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 10)
    .map(([key, count]): [number, number, number] => {
      const [outId, inId] = key.split(":").map(Number);
      const pct = Math.round((count / sampledManagers) * 1000) / 10;
      return [outId ?? 0, inId ?? 0, pct];
    })
    .filter(([outId, inId, pct]) => outId > 0 && inId > 0 && pct > 0);

  if (pairs.length === 0) {
    onProgress?.(
      `GW${gameweekId}: 0 transfer pairs found across ${sampledManagers} managers`
    );
    return null;
  }

  const payload: CachedPopularTransfersPayload = {
    gameweekId,
    sampleSize: sampledManagers,
    computedAt: new Date().toISOString(),
    pairs,
  };

  if (persist) {
    try {
      fs.writeFileSync(
        localPopularTransfersPath(gameweekId),
        JSON.stringify(payload),
        "utf8"
      );
    } catch {
      // Non-fatal local disk write error.
    }

    if (isR2Configured()) {
      await putR2Json(R2_KEYS.popularTransfers(gameweekId), payload, {
        cacheControl:
          "public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400",
        gzip: true,
      });
    }
  }

  onProgress?.(
    `GW${gameweekId}: popular transfers ready (${pairs.length} pairs from ${sampledManagers} Top-10K managers, skipped ${skippedChipManagers} WC/FH)`
  );
  return payload;
}

export async function getOrComputePopularTransfers(params: {
  gameweekId: number;
  playerPositionById: ReadonlyMap<number, number>;
  sampleSize?: number;
  concurrency?: number;
  onProgress?: (msg: string) => void;
}): Promise<CachedPopularTransfersPayload | null> {
  const persisted = await loadPersistedPopularTransfers(params.gameweekId);
  if (persisted) return persisted;
  return computeAndPersistPopularTransfers(params);
}
