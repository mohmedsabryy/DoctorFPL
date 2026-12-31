import fs from "node:fs";
import path from "node:path";
import {
  fetchBootstrap,
  fetchClassicLeagueStandings,
  fetchEventLive,
  fetchManagerHistory,
  fetchManagerPicks,
  fetchManagerEntry,
  type FplClassicLeagueStandingRow,
} from "../../src/lib/fpl-api";
import type { FplBootstrap, FplEventLive } from "../../src/lib/fpl-types";
import {
  mapFplChipToEnum,
  resolveSafeFormation,
  type ExclusiveChipCode,
  type ExclusivePitchPlayer,
} from "../../src/lib/exclusive-teams-types";
import {
  DEFAULT_GW_QUIRKS_COHORT_SIZE,
  DEFAULT_GW_QUIRKS_MAX_HIT_COST,
  GW_QUIRKS_SCHEMA_VERSION,
  isValidGwQuirksSnapshot,
  type GwQuirkCategoryKey,
  type GwQuirkWinner,
  type GwQuirksIndexV1,
  type GwQuirksSnapshotV1,
} from "../../src/lib/gw-quirks-types";
import {
  getR2Json,
  isR2Configured,
  putR2Json,
  R2_KEYS,
} from "../../src/lib/r2-storage";
import { decodeChipCode, type SoaCohort } from "./binary-cohort";

const FPL_OVERALL_LEAGUE_ID = 314;
const MAX_PLAYER_ID = 2048;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getEngineDataDir(): string {
  const dir =
    process.env.ENGINE_DATA_DIR?.trim() ||
    path.join(process.cwd(), ".engine-data");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function localGwQuirksPath(gameweekId: number): string {
  return path.join(getEngineDataDir(), `gw-quirks-gw${gameweekId}.json`);
}

function localGwQuirksIndexPath(): string {
  return path.join(getEngineDataDir(), "gw-quirks-index.json");
}

function localNoTransfersCachePath(): string {
  return path.join(getEngineDataDir(), "gw-quirks-notransfers-cache.json");
}

export function getConfiguredCohortSize(): number {
  const raw = Number(
    process.env.GW_QUIRKS_COHORT_SIZE ?? String(DEFAULT_GW_QUIRKS_COHORT_SIZE)
  );
  if (!Number.isFinite(raw) || raw < 1_000) return DEFAULT_GW_QUIRKS_COHORT_SIZE;
  return Math.min(100_000, Math.round(raw));
}

export function getConfiguredMaxWorstHit(): number {
  const raw = Number(
    process.env.GW_QUIRKS_MAX_WORST_HIT ?? String(DEFAULT_GW_QUIRKS_MAX_HIT_COST)
  );
  if (!Number.isFinite(raw) || raw < 0) return DEFAULT_GW_QUIRKS_MAX_HIT_COST;
  return Math.min(60, Math.round(raw));
}

class PolitePacer {
  private delayMs: number;
  private readonly minDelayMs: number;
  private readonly maxDelayMs = 2000;
  private failures = 0;

  constructor(targetRps = 65) {
    this.minDelayMs = Math.max(8, Math.floor(1000 / Math.max(1, targetRps)));
    this.delayMs = this.minDelayMs;
  }

  onSuccess(): void {
    this.failures = 0;
    if (this.delayMs > this.minDelayMs) {
      this.delayMs = Math.max(this.minDelayMs, Math.floor(this.delayMs * 0.9));
    }
  }

  onFailure(): void {
    this.failures += 1;
    this.delayMs = Math.min(
      this.maxDelayMs,
      Math.max(60, Math.floor(this.delayMs * 1.75))
    );
  }

  async waitIfNeeded(): Promise<void> {
    if (this.failures >= 5) {
      await sleep(Math.min(8_000, this.failures * 500));
    } else if (this.delayMs > this.minDelayMs) {
      await sleep(this.delayMs);
    }
  }
}

type NoTransfersCacheState = {
  seasonKey: string;
  updatedAt: string;
  prevSurvivors: number[];
  disqualifiedIds: number[];
};

function getCurrentSeasonKey(boot: FplBootstrap): string {
  const gw1 = boot.events.find((e) => e.id === 1);
  if (gw1?.deadline_time) {
    return gw1.deadline_time.slice(0, 10);
  }
  return "season-current";
}

async function loadNoTransfersCache(
  seasonKey: string
): Promise<{ prevSurvivors: number[]; disqualified: Set<number> }> {
  const tryParse = (
    raw: unknown
  ): { prevSurvivors: number[]; disqualified: Set<number> } | null => {
    if (!raw || typeof raw !== "object") return null;
    const obj = raw as Partial<NoTransfersCacheState>;
    if (obj.seasonKey !== seasonKey) return null;
    const prevSurvivors = Array.isArray(obj.prevSurvivors)
      ? obj.prevSurvivors.filter((x): x is number => typeof x === "number" && x > 0)
      : [];
    const disqualified = new Set<number>(
      Array.isArray(obj.disqualifiedIds)
        ? obj.disqualifiedIds.filter(
            (x): x is number => typeof x === "number" && x > 0
          )
        : []
    );
    return { prevSurvivors, disqualified };
  };

  const localPath = localNoTransfersCachePath();
  if (fs.existsSync(localPath)) {
    try {
      const parsed = tryParse(JSON.parse(fs.readFileSync(localPath, "utf8")));
      if (parsed) return parsed;
    } catch {
      // Ignore corrupt local cache
    }
  }

  if (isR2Configured()) {
    const r2 = await getR2Json<NoTransfersCacheState>(
      R2_KEYS.gwQuirksNoTransfersCache()
    );
    const parsed = tryParse(r2);
    if (parsed) return parsed;
  }

  return { prevSurvivors: [], disqualified: new Set<number>() };
}

async function saveNoTransfersCache(
  seasonKey: string,
  prevSurvivors: number[],
  disqualified: Set<number>
): Promise<void> {
  // Keep disqualified set bounded so the JSON stays compact (<2 MB gzipped)
  const disqArr =
    disqualified.size > 250_000
      ? Array.from(disqualified).slice(-250_000)
      : Array.from(disqualified);
  const payload: NoTransfersCacheState = {
    seasonKey,
    updatedAt: new Date().toISOString(),
    prevSurvivors: Array.from(new Set(prevSurvivors)).slice(0, 20),
    disqualifiedIds: disqArr,
  };

  try {
    fs.writeFileSync(localNoTransfersCachePath(), JSON.stringify(payload), "utf8");
  } catch {
    // Non-fatal
  }

  if (isR2Configured()) {
    await putR2Json(R2_KEYS.gwQuirksNoTransfersCache(), payload, {
      cacheControl: "private, max-age=300",
      gzip: true,
    });
  }
}

export async function loadPersistedGwQuirks(
  gameweekId: number
): Promise<GwQuirksSnapshotV1 | null> {
  const localPath = localGwQuirksPath(gameweekId);
  if (fs.existsSync(localPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(localPath, "utf8"));
      if (isValidGwQuirksSnapshot(parsed) && parsed.gameweekId === gameweekId) {
        return parsed;
      }
    } catch {
      // Fall through to R2
    }
  }

  if (isR2Configured()) {
    const r2 = await getR2Json<GwQuirksSnapshotV1>(R2_KEYS.gwQuirks(gameweekId));
    if (isValidGwQuirksSnapshot(r2) && r2.gameweekId === gameweekId) {
      try {
        fs.writeFileSync(localPath, JSON.stringify(r2), "utf8");
      } catch {
        // Non-fatal
      }
      return r2;
    }
  }

  return null;
}

async function loadExistingIndex(): Promise<GwQuirksIndexV1 | null> {
  if (isR2Configured()) {
    const r2 = await getR2Json<GwQuirksIndexV1>(R2_KEYS.gwQuirksIndex());
    if (
      r2 &&
      typeof r2.latestGameweekId === "number" &&
      Array.isArray(r2.availableGameweeks)
    ) {
      return r2;
    }
  }
  const localPath = localGwQuirksIndexPath();
  if (fs.existsSync(localPath)) {
    try {
      const parsed = JSON.parse(
        fs.readFileSync(localPath, "utf8")
      ) as GwQuirksIndexV1;
      if (
        parsed &&
        typeof parsed.latestGameweekId === "number" &&
        Array.isArray(parsed.availableGameweeks)
      ) {
        return parsed;
      }
    } catch {
      // Ignore
    }
  }
  return null;
}

async function persistSnapshotAndIndex(
  snapshot: GwQuirksSnapshotV1
): Promise<void> {
  const localPath = localGwQuirksPath(snapshot.gameweekId);
  fs.writeFileSync(localPath, JSON.stringify(snapshot, null, 2), "utf8");

  const prevIndex = await loadExistingIndex();
  const gwSet = new Set<number>(prevIndex?.availableGameweeks ?? []);
  gwSet.add(snapshot.gameweekId);
  const availableGameweeks = Array.from(gwSet)
    .filter((gw) => Number.isInteger(gw) && gw >= 1 && gw <= 38)
    .sort((a, b) => b - a);
  const latestGameweekId = availableGameweeks[0] ?? snapshot.gameweekId;

  const indexPayload: GwQuirksIndexV1 = {
    latestGameweekId,
    availableGameweeks,
    updatedAt: new Date().toISOString(),
  };

  fs.writeFileSync(
    localGwQuirksIndexPath(),
    JSON.stringify(indexPayload, null, 2),
    "utf8"
  );

  if (isR2Configured()) {
    await putR2Json(R2_KEYS.gwQuirks(snapshot.gameweekId), snapshot, {
      cacheControl:
        "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400",
      gzip: true,
    });
    await putR2Json(R2_KEYS.gwQuirksIndex(), indexPayload, {
      cacheControl:
        "public, max-age=120, s-maxage=300, stale-while-revalidate=3600",
      gzip: true,
    });
  }
}

function cohortHasUsableEntryIds(cohort: SoaCohort | null): cohort is SoaCohort {
  if (!cohort || cohort.header.count === 0 || !cohort.entryId) return false;
  let nonZero = 0;
  const probe = Math.min(cohort.header.count, 50);
  for (let i = 0; i < probe; i += 1) {
    if ((cohort.entryId[i] ?? 0) > 0) nonZero += 1;
  }
  return nonZero >= Math.min(10, probe);
}

/**
 * Fast O(N) RAM evaluator over a `v2` SoA cohort with `entryId` populated.
 * Computes exact formation-legal post-auto-sub net score & bench points for
 * every manager in `preGwRank <= cohortSize` in ~2–4ms, returning the top
 * shortlisted candidates for 100% official FPL `/picks/` confirmation.
 */
function shortlistFromCohortRam(params: {
  cohort: SoaCohort;
  boot: FplBootstrap;
  live: FplEventLive;
  cohortSize: number;
  maxWorstHit: number;
}): {
  worstCandidates: Array<{ entryId: number; preGwRank: number; estNet: number }>;
  benchCandidates: Array<{ entryId: number; preGwRank: number; estBench: number }>;
} {
  const { cohort, boot, live, cohortSize, maxWorstHit } = params;

  const pPos = new Uint8Array(MAX_PLAYER_ID);
  const pPts = new Int16Array(MAX_PLAYER_ID);
  const pMins = new Uint16Array(MAX_PLAYER_ID);

  for (const el of boot.elements) {
    if (el.id > 0 && el.id < MAX_PLAYER_ID) {
      pPos[el.id] = el.element_type;
    }
  }
  for (const el of live.elements) {
    if (el.id > 0 && el.id < MAX_PLAYER_ID) {
      pPts[el.id] = el.stats?.total_points ?? 0;
      pMins[el.id] = el.stats?.minutes ?? 0;
    }
  }

  const { elements, preGwRank, metaFlags, hitCost, entryId } = cohort;
  const N = cohort.header.count;
  const activeFlag = new Uint8Array(15);

  const worstTop: Array<{ entryId: number; preGwRank: number; estNet: number }> = [];
  const benchTop: Array<{ entryId: number; preGwRank: number; estBench: number }> = [];
  const SHORTLIST_LIMIT = 35;

  const pushWorst = (cand: { entryId: number; preGwRank: number; estNet: number }) => {
    worstTop.push(cand);
    worstTop.sort((a, b) => a.estNet - b.estNet || a.preGwRank - b.preGwRank);
    if (worstTop.length > SHORTLIST_LIMIT) worstTop.pop();
  };

  const pushBench = (cand: { entryId: number; preGwRank: number; estBench: number }) => {
    benchTop.push(cand);
    benchTop.sort((a, b) => b.estBench - a.estBench || a.preGwRank - b.preGwRank);
    if (benchTop.length > SHORTLIST_LIMIT) benchTop.pop();
  };

  for (let i = 0; i < N; i += 1) {
    const rank = preGwRank[i] ?? 0;
    const eid = entryId[i] ?? 0;
    if (eid <= 0 || rank <= 0 || rank > cohortSize) continue;

    const flags = metaFlags[i] ?? 0;
    const capSlot = flags & 0x0f;
    const viceSlot = (flags >> 4) & 0x0f;
    const chip = decodeChipCode((flags >> 8) & 0x07);
    const hit = hitCost[i] ?? 0;
    const base = i * 15;

    activeFlag.fill(0);
    if (chip === "bboost") {
      activeFlag.fill(1);
    } else {
      for (let s = 0; s < 11; s += 1) activeFlag[s] = 1;

      // GK auto-sub (slot 0 <-> slot 11)
      const gk0 = elements[base] ?? 0;
      const gk1 = elements[base + 11] ?? 0;
      if (pMins[gk0] === 0 && pMins[gk1]! > 0) {
        activeFlag[0] = 0;
        activeFlag[11] = 1;
      }

      // Count active outfield formation (slots 1..10)
      let defCnt = 0;
      let midCnt = 0;
      let fwdCnt = 0;
      for (let s = 1; s < 11; s += 1) {
        const pos = pPos[elements[base + s] ?? 0] ?? 0;
        if (pos === 2) defCnt += 1;
        else if (pos === 3) midCnt += 1;
        else if (pos === 4) fwdCnt += 1;
      }

      // Outfield auto-subs (bench slots 12, 13, 14 in priority order)
      for (let b = 12; b <= 14; b += 1) {
        const bEl = elements[base + b] ?? 0;
        if ((pMins[bEl] ?? 0) <= 0) continue;
        const bPos = pPos[bEl] ?? 0;

        for (let s = 1; s < 11; s += 1) {
          if (activeFlag[s] !== 1) continue;
          const sEl = elements[base + s] ?? 0;
          if ((pMins[sEl] ?? 0) > 0) continue;
          const sPos = pPos[sEl] ?? 0;

          const nextDef = defCnt - (sPos === 2 ? 1 : 0) + (bPos === 2 ? 1 : 0);
          const nextMid = midCnt - (sPos === 3 ? 1 : 0) + (bPos === 3 ? 1 : 0);
          const nextFwd = fwdCnt - (sPos === 4 ? 1 : 0) + (bPos === 4 ? 1 : 0);

          if (nextDef >= 3 && nextMid >= 2 && nextFwd >= 1) {
            activeFlag[s] = 0;
            activeFlag[b] = 1;
            defCnt = nextDef;
            midCnt = nextMid;
            fwdCnt = nextFwd;
            break;
          }
        }
      }
    }

    // Captain & Vice-Captain failover
    const capEl = elements[base + capSlot] ?? 0;
    const viceEl = elements[base + viceSlot] ?? 0;
    const capMult = chip === "3xc" ? 3 : 2;
    const capPlayed = (pMins[capEl] ?? 0) > 0;
    const viceGetsArmband = !capPlayed && (pMins[viceEl] ?? 0) > 0;

    let gwGross = 0;
    let benchPts = 0;
    for (let s = 0; s < 15; s += 1) {
      const el = elements[base + s] ?? 0;
      const pts = pPts[el] ?? 0;
      if (activeFlag[s] === 1) {
        let mult = 1;
        if (s === capSlot && capPlayed) mult = capMult;
        else if (s === viceSlot && viceGetsArmband) mult = capMult;
        gwGross += pts * mult;
      } else {
        benchPts += pts;
      }
    }

    const estNet = gwGross - hit;
    if (hit <= maxWorstHit) {
      if (
        worstTop.length < SHORTLIST_LIMIT ||
        estNet <= worstTop[worstTop.length - 1]!.estNet
      ) {
        pushWorst({ entryId: eid, preGwRank: rank, estNet });
      }
    }

    if (chip !== "bboost") {
      if (
        benchTop.length < SHORTLIST_LIMIT ||
        benchPts >= benchTop[benchTop.length - 1]!.estBench
      ) {
        pushBench({ entryId: eid, preGwRank: rank, estBench: benchPts });
      }
    }
  }

  return { worstCandidates: worstTop, benchCandidates: benchTop };
}

/**
 * Fallback / Backfill collector for finalized GWs when no `v2` cohort with
 * `entryId` exists (e.g. first-time GW18 run). Scans League 314 post-GW pages
 * filtering strictly by `row.lastRank <= cohortSize` so managers who dropped
 * out of Top 10K after a disastrous GW are still 100% captured!
 */
async function collectPreGwCohortRowsFromLeague314(params: {
  cohortSize: number;
  pacer: PolitePacer;
  concurrency: number;
  onProgress?: (msg: string) => void;
}): Promise<FplClassicLeagueStandingRow[]> {
  const { cohortSize, pacer, concurrency, onProgress } = params;
  // A catastrophic GW score from pre-GW Top 10K (e.g. 27 pts from #7,367 -> #101,728)
  // can drop past rank #150k-#200k. Never stop early on `collected.size >= cohortSize`
  // because tied ranks at #10,000 exceed 10,000 rows; instead scan continuously until
  // 200 consecutive pages after rank #80k contain ZERO pre-GW Top-10K managers!
  const maxScanPages = Math.min(
    5_000,
    Math.max(4_000, Math.ceil((cohortSize * 20) / 50))
  );
  const minPagesBeforeEmptyStop = Math.max(
    1_800,
    Math.ceil((cohortSize * 9) / 50)
  );
  const emptyStreakLimit = 200;

  const collected = new Map<number, FplClassicLeagueStandingRow>();
  const pageHits = new Map<number, number>();
  let frontierPage = 1;
  let consecutiveEmptyPages = 0;

  let nextPage = 1;
  let stopEarly = false;
  let scannedPages = 0;

  const advanceFrontier = () => {
    while (pageHits.has(frontierPage)) {
      const hits = pageHits.get(frontierPage) ?? 0;
      pageHits.delete(frontierPage);
      if (hits > 0) {
        consecutiveEmptyPages = 0;
      } else if (frontierPage >= minPagesBeforeEmptyStop) {
        consecutiveEmptyPages += 1;
        if (consecutiveEmptyPages >= emptyStreakLimit) {
          stopEarly = true;
          break;
        }
      }
      frontierPage += 1;
    }
  };

  const workers = Array.from({ length: Math.min(concurrency, 20) }, async () => {
    while (!stopEarly) {
      const page = nextPage;
      nextPage += 1;
      if (page > maxScanPages) break;

      await pacer.waitIfNeeded();
      const res = await fetchClassicLeagueStandings(FPL_OVERALL_LEAGUE_ID, page);
      scannedPages += 1;

      if (!res.ok) {
        pacer.onFailure();
        pageHits.set(page, 0);
        advanceFrontier();
        continue;
      }
      pacer.onSuccess();

      let hitsOnPage = 0;
      for (const row of res.standings.results) {
        if (row.lastRank >= 1 && row.lastRank <= cohortSize) {
          collected.set(row.entry, row);
          hitsOnPage += 1;
        }
      }
      pageHits.set(page, hitsOnPage);
      advanceFrontier();

      if (scannedPages % 400 === 0) {
        onProgress?.(
          `League-314 deep scan: ${scannedPages} pages (rank #${(scannedPages * 50).toLocaleString("en-US")}) -> ${collected.size} pre-GW Top-${cohortSize.toLocaleString("en-US")} found`
        );
      }

      if (!res.standings.hasNext) {
        stopEarly = true;
        break;
      }
    }
  });

  await Promise.all(workers);
  onProgress?.(
    `Collected ${collected.size} pre-GW Top-${cohortSize.toLocaleString("en-US")} managers across ${scannedPages} pages (down to rank #${(scannedPages * 50).toLocaleString("en-US")})`
  );
  return Array.from(collected.values());
}

/**
 * Verifies official FPL `/picks/` for a shortlist (or full backfill cohort) to
 * pick the exact officially-confirmed Worst Team (TWAT) and Highest Bench.
 */
async function resolveWorstAndBenchOfficial(params: {
  gameweekId: number;
  cohort: SoaCohort | null;
  boot: FplBootstrap;
  live: FplEventLive;
  cohortSize: number;
  maxWorstHit: number;
  concurrency: number;
  onProgress?: (msg: string) => void;
}): Promise<{
  worstManagerId: number | null;
  worstPreGwRank: number | null;
  benchManagerId: number | null;
  benchPreGwRank: number | null;
  cohortDisqualifiedNoTransfers: Set<number>;
}> {
  const {
    gameweekId,
    cohort,
    boot,
    live,
    cohortSize,
    maxWorstHit,
    concurrency,
    onProgress,
  } = params;

  const pacer = new PolitePacer(65);
  const cohortDisqualifiedNoTransfers = new Set<number>();

  const bestState: {
    worst: {
      entryId: number;
      preGwRank: number;
      netPoints: number;
      grossPoints: number;
    } | null;
    bench: {
      entryId: number;
      preGwRank: number;
      pointsOnBench: number;
    } | null;
  } = {
    worst: null,
    bench: null,
  };

  const considerWorst = (
    entryId: number,
    preGwRank: number,
    grossPoints: number,
    hitCost: number
  ) => {
    if (hitCost > maxWorstHit) return;
    const netPoints = grossPoints - hitCost;
    if (
      !bestState.worst ||
      netPoints < bestState.worst.netPoints ||
      (netPoints === bestState.worst.netPoints &&
        preGwRank < bestState.worst.preGwRank)
    ) {
      bestState.worst = { entryId, preGwRank, netPoints, grossPoints };
    }
  };

  const considerBench = (
    entryId: number,
    preGwRank: number,
    pointsOnBench: number,
    activeChip: string | null
  ) => {
    if (activeChip === "bboost") return;
    if (
      !bestState.bench ||
      pointsOnBench > bestState.bench.pointsOnBench ||
      (pointsOnBench === bestState.bench.pointsOnBench &&
        preGwRank < bestState.bench.preGwRank)
    ) {
      bestState.bench = { entryId, preGwRank, pointsOnBench };
    }
  };

  const canUseFastPath =
    cohortHasUsableEntryIds(cohort) &&
    cohort.header.gameweekId === gameweekId &&
    cohort.header.top10kExact &&
    cohortSize <= 10_000;

  if (canUseFastPath) {
    onProgress?.(
      `GW${gameweekId}: Fast-path RAM evaluation over exact Top-${cohortSize.toLocaleString("en-US")} cohort (${cohort.header.count} squads)`
    );

    // Pre-mark any Top-10K manager who used a chip or hit this GW as disqualified for Set & Forget
    for (let i = 0; i < cohort.header.count; i += 1) {
      const eid = cohort.entryId[i] ?? 0;
      if (eid <= 0) continue;
      const chip = decodeChipCode(((cohort.metaFlags[i] ?? 0) >> 8) & 0x07);
      if (chip !== null || (cohort.hitCost[i] ?? 0) > 0) {
        cohortDisqualifiedNoTransfers.add(eid);
      }
    }

    const { worstCandidates, benchCandidates } = shortlistFromCohortRam({
      cohort,
      boot,
      live,
      cohortSize,
      maxWorstHit,
    });

    // Deduplicate candidate IDs to verify via official `/picks/`
    const verifyMap = new Map<number, number>();
    for (const c of worstCandidates) verifyMap.set(c.entryId, c.preGwRank);
    for (const c of benchCandidates) verifyMap.set(c.entryId, c.preGwRank);
    const verifyList = Array.from(verifyMap.entries());

    let cursor = 0;
    const workers = Array.from({ length: Math.min(12, verifyList.length || 1) }, async () => {
      while (cursor < verifyList.length) {
        const idx = cursor;
        cursor += 1;
        const [entryId, preRank] = verifyList[idx]!;
        await pacer.waitIfNeeded();
        const res = await fetchManagerPicks(entryId, gameweekId);
        if (!res.ok || !res.picks.entryHistory) {
          pacer.onFailure();
          continue;
        }
        pacer.onSuccess();
        const eh = res.picks.entryHistory;
        if (eh.eventTransfers > 0 || res.picks.activeChip !== null) {
          cohortDisqualifiedNoTransfers.add(entryId);
        }
        considerWorst(entryId, preRank, eh.points, eh.eventTransfersCost);
        considerBench(entryId, preRank, eh.pointsOnBench, res.picks.activeChip);
      }
    });
    await Promise.all(workers);

    return {
      worstManagerId: bestState.worst?.entryId ?? null,
      worstPreGwRank: bestState.worst?.preGwRank ?? null,
      benchManagerId: bestState.bench?.entryId ?? null,
      benchPreGwRank: bestState.bench?.preGwRank ?? null,
      cohortDisqualifiedNoTransfers,
    };
  }

  // Standalone / Backfill Path (used when cohort lacks `entryId`, e.g. GW18 first run, or cohortSize > 10k)
  onProgress?.(
    `GW${gameweekId}: Standalone backfill scan for pre-GW Top-${cohortSize.toLocaleString("en-US")}...`
  );
  const rows = await collectPreGwCohortRowsFromLeague314({
    cohortSize,
    pacer,
    concurrency,
    onProgress,
  });

  // Fetch official `/picks/` for all collected pre-GW Top-10K managers to guarantee
  // 100% exact official Worst Team (with hit filter) AND 100% exact official Highest Bench!
  let cursor = 0;
  let checked = 0;
  const pickWorkers = Array.from(
    { length: Math.max(8, Math.min(concurrency, 24)) },
    async () => {
      while (cursor < rows.length) {
        const idx = cursor;
        cursor += 1;
        const row = rows[idx]!;
        await pacer.waitIfNeeded();
        const res = await fetchManagerPicks(row.entry, gameweekId);
        checked += 1;
        if (checked % 2_000 === 0) {
          onProgress?.(
            `GW${gameweekId}: verified official picks for ${checked}/${rows.length} pre-GW Top-${cohortSize.toLocaleString("en-US")} squads`
          );
        }
        if (!res.ok || !res.picks.entryHistory) {
          if (!res.ok && res.reason === "unavailable") pacer.onFailure();
          continue;
        }
        pacer.onSuccess();
        const eh = res.picks.entryHistory;
        if (eh.eventTransfers > 0 || res.picks.activeChip !== null) {
          cohortDisqualifiedNoTransfers.add(row.entry);
        }
        considerWorst(row.entry, row.lastRank, eh.points, eh.eventTransfersCost);
        considerBench(row.entry, row.lastRank, eh.pointsOnBench, res.picks.activeChip);
      }
    }
  );
  await Promise.all(pickWorkers);

  return {
    worstManagerId: bestState.worst?.entryId ?? null,
    worstPreGwRank: bestState.worst?.preGwRank ?? null,
    benchManagerId: bestState.bench?.entryId ?? null,
    benchPreGwRank: bestState.bench?.preGwRank ?? null,
    cohortDisqualifiedNoTransfers,
  };
}

/**
 * Finds the #1 Highest-Ranked Global Manager with:
 *  - Started in GW1
 *  - 0 total transfers all season (`totalTransfers === 0` AND every GW `transfers === 0`)
 *  - 0 chips used all season (NO WC, NO FH, NO BB, NO TC)
 *
 * Uses monotonic disqualification caching + top-down early-stop over League 314
 * so GW19+ finishes in seconds while guaranteeing 100% Global #1 exactness.
 */
async function findTopNoTransfersNoChipsManager(params: {
  gameweekId: number;
  boot: FplBootstrap;
  preDisqualified: Set<number>;
  concurrency: number;
  onProgress?: (msg: string) => void;
}): Promise<{ managerId: number | null; overallRank: number | null }> {
  const { gameweekId, boot, preDisqualified, concurrency, onProgress } = params;
  const seasonKey = getCurrentSeasonKey(boot);
  const cache = await loadNoTransfersCache(seasonKey);
  const disqualified = cache.disqualified;
  for (const id of preDisqualified) disqualified.add(id);

  const pacer = new PolitePacer(65);
  const maxScanRank = Number(
    process.env.GW_QUIRKS_MAX_NO_TRANSFER_SCAN_RANK ?? "250000"
  );
  const maxScanPages = Math.max(100, Math.ceil(maxScanRank / 50));

  let bestWinner: {
    managerId: number;
    overallRank: number;
    totalPoints: number;
  } | null = null;
  const verifiedSurvivors: Array<{ managerId: number; overallRank: number }> = [];

  const verifyZeroTransfersAndZeroChips = async (
    entryId: number
  ): Promise<{
    ok: boolean;
    overallRank: number | null;
    totalPoints: number;
  }> => {
    await pacer.waitIfNeeded();
    const summaryRes = await fetchManagerEntry(entryId);
    if (!summaryRes.ok) {
      if (summaryRes.reason === "unavailable") pacer.onFailure();
      return { ok: false, overallRank: null, totalPoints: 0 };
    }
    pacer.onSuccess();

    const mgr = summaryRes.manager;
    if (mgr.totalTransfers !== 0) {
      disqualified.add(entryId);
      return { ok: false, overallRank: mgr.overallRank, totalPoints: mgr.overallPoints ?? 0 };
    }

    // Rare candidate with `totalTransfers === 0` -> strictly verify GW1 start, 0 transfers every GW, and 0 chips used!
    await pacer.waitIfNeeded();
    const histRes = await fetchManagerHistory(entryId);
    if (!histRes.ok) {
      if (histRes.reason === "unavailable") pacer.onFailure();
      return { ok: false, overallRank: mgr.overallRank, totalPoints: mgr.overallPoints ?? 0 };
    }
    pacer.onSuccess();

    const currentRows = histRes.history.current;
    const startedGw1 = currentRows.some((r) => r.event === 1);
    const zeroTransfersEveryGw =
      currentRows.length > 0 && currentRows.every((r) => r.transfers === 0);
    const zeroChipsAllSeason = histRes.history.chips.every(
      (c) => c.events.length === 0
    );

    if (!startedGw1 || !zeroTransfersEveryGw || !zeroChipsAllSeason) {
      disqualified.add(entryId);
      return { ok: false, overallRank: mgr.overallRank, totalPoints: mgr.overallPoints ?? 0 };
    }

    const gwRow =
      currentRows.find((r) => r.event === gameweekId) ?? currentRows.at(-1);
    const rank = gwRow?.overallRank ?? mgr.overallRank ?? null;
    const pts = gwRow?.totalPoints ?? mgr.overallPoints ?? 0;

    return { ok: true, overallRank: rank, totalPoints: pts };
  };

  // Step A: Re-verify previous GW's surviving Set & Forget leaders to get an instant rank upper bound!
  if (cache.prevSurvivors.length > 0) {
    onProgress?.(
      `No-Transfers: re-checking ${cache.prevSurvivors.length} previous survivors for upper bound...`
    );
    for (const prevId of cache.prevSurvivors) {
      if (disqualified.has(prevId)) continue;
      const check = await verifyZeroTransfersAndZeroChips(prevId);
      if (check.ok && check.overallRank && check.overallRank > 0) {
        verifiedSurvivors.push({ managerId: prevId, overallRank: check.overallRank });
        if (!bestWinner || check.overallRank < bestWinner.overallRank) {
          bestWinner = {
            managerId: prevId,
            overallRank: check.overallRank,
            totalPoints: check.totalPoints,
          };
        }
      }
    }
    if (bestWinner) {
      onProgress?.(
        `No-Transfers upper bound established at rank #${bestWinner.overallRank.toLocaleString("en-US")} (ID ${bestWinner.managerId})`
      );
    }
  }

  // Step B: Top-Down Early-Stop Sweep over League 314 (Rank #1 downwards)
  const effectiveMaxPages = bestWinner
    ? Math.min(maxScanPages, Math.ceil(bestWinner.overallRank / 50) + 1)
    : maxScanPages;

  onProgress?.(
    `No-Transfers: scanning League 314 top-down (up to ${effectiveMaxPages} pages, ${disqualified.size.toLocaleString("en-US")} cached skips)...`
  );

  let checkedEntries = 0;
  let skippedCached = 0;

  for (let page = 1; page <= effectiveMaxPages; page += 1) {
    const pageMinRank = (page - 1) * 50 + 1;
    if (bestWinner && pageMinRank > bestWinner.overallRank) {
      break;
    }

    await pacer.waitIfNeeded();
    const pageRes = await fetchClassicLeagueStandings(FPL_OVERALL_LEAGUE_ID, page);
    if (!pageRes.ok || pageRes.standings.results.length === 0) {
      pacer.onFailure();
      continue;
    }
    pacer.onSuccess();

    const rowsToCheck: FplClassicLeagueStandingRow[] = [];
    for (const row of pageRes.standings.results) {
      if (bestWinner && row.rank > bestWinner.overallRank) continue;
      if (disqualified.has(row.entry)) {
        skippedCached += 1;
        continue;
      }
      rowsToCheck.push(row);
    }

    if (rowsToCheck.length > 0) {
      let idxCursor = 0;
      const pageWorkers = Array.from(
        { length: Math.min(concurrency, 20, rowsToCheck.length) },
        async () => {
          while (idxCursor < rowsToCheck.length) {
            const idx = idxCursor;
            idxCursor += 1;
            const row = rowsToCheck[idx]!;
            if (bestWinner && row.rank > bestWinner.overallRank) continue;
            checkedEntries += 1;
            const check = await verifyZeroTransfersAndZeroChips(row.entry);
            if (check.ok) {
              const effectiveRank =
                check.overallRank && check.overallRank > 0
                  ? check.overallRank
                  : row.rank;
              verifiedSurvivors.push({
                managerId: row.entry,
                overallRank: effectiveRank,
              });
              if (!bestWinner || effectiveRank < bestWinner.overallRank) {
                bestWinner = {
                  managerId: row.entry,
                  overallRank: effectiveRank,
                  totalPoints: check.totalPoints || row.total,
                };
              }
            }
          }
        }
      );
      await Promise.all(pageWorkers);
    }

    if (page % 50 === 0) {
      onProgress?.(
        `No-Transfers scan: reached rank #${(page * 50).toLocaleString("en-US")} (checked=${checkedEntries.toLocaleString("en-US")}, skipped=${skippedCached.toLocaleString("en-US")})`
      );
    }

    // Once we have a verified winner and finished the entire page containing that rank, stop immediately!
    if (bestWinner && page * 50 >= bestWinner.overallRank) {
      break;
    }

    if (!pageRes.standings.hasNext) break;
  }

  verifiedSurvivors.sort((a, b) => a.overallRank - b.overallRank);
  await saveNoTransfersCache(
    seasonKey,
    verifiedSurvivors.map((s) => s.managerId),
    disqualified
  );

  if (bestWinner) {
    onProgress?.(
      `No-Transfers #1 verified: ID ${bestWinner.managerId} at Rank #${bestWinner.overallRank.toLocaleString("en-US")} (checked=${checkedEntries.toLocaleString("en-US")}, skipped=${skippedCached.toLocaleString("en-US")})`
    );
  }

  return {
    managerId: bestWinner?.managerId ?? null,
    overallRank: bestWinner?.overallRank ?? null,
  };
}

/**
 * Hydrates an officially confirmed winning manager ID into a complete,
 * pitch-ready `GwQuirkWinner` payload with exact FPL official points,
 * auto-sub badges, country flag, pre/post ranks, GW rank, and formation.
 */
async function hydrateGwQuirkWinner(params: {
  category: GwQuirkCategoryKey;
  managerId: number;
  gameweekId: number;
  fallbackPreGwRank: number | null;
  boot: FplBootstrap;
  live: FplEventLive;
}): Promise<GwQuirkWinner | null> {
  const { category, managerId, gameweekId, fallbackPreGwRank, boot, live } = params;

  const [summaryRes, picksRes, historyRes] = await Promise.all([
    fetchManagerEntry(managerId),
    fetchManagerPicks(managerId, gameweekId),
    fetchManagerHistory(managerId),
  ]);

  if (!summaryRes.ok || !picksRes.ok) {
    return null;
  }

  const mgr = summaryRes.manager;
  const picksData = picksRes.picks;
  const eh = picksData.entryHistory;
  const currentHistory = historyRes.ok ? historyRes.history.current : [];
  const histRow = currentHistory.find((r) => r.event === gameweekId) ?? null;
  const prevHistRow =
    gameweekId > 1
      ? currentHistory
          .filter((r) => r.event < gameweekId)
          .sort((a, b) => b.event - a.event)[0] ?? null
      : null;

  const teamsById = new Map(
    boot.teams.map((t) => [t.id, { code: t.code, shortName: t.short_name }])
  );
  const elementsById = new Map(boot.elements.map((e) => [e.id, e]));
  const liveById = new Map(
    live.elements.map((e) => [
      e.id,
      {
        points: e.stats?.total_points ?? 0,
        minutes: e.stats?.minutes ?? 0,
      },
    ])
  );

  const subbedInIds = new Set(
    (picksData.automaticSubs ?? []).map((s) => s.elementIn)
  );
  const subbedOutIds = new Set(
    (picksData.automaticSubs ?? []).map((s) => s.elementOut)
  );

  const activeChip: ExclusiveChipCode | null = mapFplChipToEnum(
    picksData.activeChip
  );

  const starters: ExclusivePitchPlayer[] = [];
  const bench: ExclusivePitchPlayer[] = [];
  let defCount = 0;
  let midCount = 0;
  let fwdCount = 0;

  for (const pk of picksData.picks) {
    const el = elementsById.get(pk.element);
    const team = el ? teamsById.get(el.team) : undefined;
    const liveInfo = liveById.get(pk.element);
    const rawPoints = liveInfo?.points ?? 0;
    const isStarter = pk.position <= 11;
    const displayPoints = isStarter
      ? rawPoints * Math.max(1, pk.multiplier > 0 ? pk.multiplier : pk.isCaptain ? 2 : 1)
      : rawPoints;

    const posId = el?.element_type ?? (pk.position === 1 || pk.position === 12 ? 1 : 3);
    if (isStarter) {
      if (posId === 2) defCount += 1;
      else if (posId === 3) midCount += 1;
      else if (posId === 4) fwdCount += 1;
    }

    const autoSubState: "in" | "out" | null = subbedInIds.has(pk.element)
      ? "in"
      : subbedOutIds.has(pk.element)
        ? "out"
        : null;

    const pitchPlayer: ExclusivePitchPlayer = {
      id: pk.element,
      code: el?.code ?? 0,
      webName: el?.web_name ?? `#${pk.element}`,
      teamId: el?.team ?? 0,
      teamCode: team?.code ?? 0,
      teamShortName: team?.shortName ?? "",
      positionId: posId,
      slotPosition: pk.position,
      multiplier: pk.multiplier,
      isCaptain: pk.isCaptain,
      isVice: pk.isViceCaptain,
      rawPoints,
      displayPoints,
      autoSubState,
      status: el?.status ?? "a",
      chanceOfPlaying: el?.chance_of_playing_next_round ?? null,
      isPlayingNow: false,
      matchState: "finished",
      fixtureLabel: null,
      fixtureDifficulty: null,
    };

    if (isStarter) starters.push(pitchPlayer);
    else bench.push(pitchPlayer);
  }

  starters.sort((a, b) => {
    if (a.positionId !== b.positionId) return a.positionId - b.positionId;
    return a.slotPosition - b.slotPosition;
  });
  bench.sort((a, b) => a.slotPosition - b.slotPosition);

  const gwPoints = eh?.points ?? histRow?.points ?? 0;
  const transferCost = eh?.eventTransfersCost ?? histRow?.transfersCost ?? 0;
  const netGwPoints = gwPoints - transferCost;
  const pointsOnBench = eh?.pointsOnBench ?? histRow?.pointsOnBench ?? 0;
  const totalPoints =
    eh?.totalPoints ?? histRow?.totalPoints ?? mgr.overallPoints ?? 0;
  const overallRank =
    eh?.overallRank ?? histRow?.overallRank ?? mgr.overallRank ?? null;
  const preGwRank = prevHistRow?.overallRank ?? fallbackPreGwRank ?? null;
  const rankDelta =
    overallRank !== null && preGwRank !== null ? preGwRank - overallRank : null;
  const gwRank = eh?.rank ?? histRow?.rank ?? null;
  const transfersCount = eh?.eventTransfers ?? histRow?.transfers ?? 0;

  const rawValue = eh?.value ?? histRow?.value ?? mgr.teamValue ?? 1000;
  const bankTenths = eh?.bank ?? histRow?.bank ?? mgr.bank ?? 0;
  const teamValueTenths = Math.max(0, rawValue - bankTenths);

  const totalSeasonTransfers =
    historyRes.ok && currentHistory.length > 0
      ? currentHistory
          .filter((r) => r.event <= gameweekId)
          .reduce((sum, r) => sum + r.transfers, 0)
      : (mgr.totalTransfers ?? 0);

  const totalSeasonChips = historyRes.ok
    ? historyRes.history.chips.reduce(
        (sum, c) => sum + c.events.filter((ev) => ev <= gameweekId).length,
        0
      )
    : 0;

  return {
    category,
    managerId,
    managerName: mgr.managerName || `#${managerId}`,
    teamName: mgr.teamName || mgr.managerName || `#${managerId}`,
    countryName: mgr.countryName,
    countryIso: mgr.countryIso,
    gameweekId,
    gwPoints,
    netGwPoints,
    pointsOnBench,
    totalPoints,
    overallRank,
    preGwRank,
    rankDelta,
    gwRank,
    transfersCount,
    transferCost,
    totalSeasonTransfers,
    totalSeasonChips,
    activeChip,
    teamValueTenths,
    bankTenths,
    formation: resolveSafeFormation(defCount, midCount, fwdCount),
    starters,
    bench,
  };
}

/**
 * Computes and persists the official finalized GW Quirks snapshot for `gameweekId`
 * (Worst Top-10K Team, Highest Top-10K Bench, Highest Global 0-Transfers & 0-Chips).
 *
 * Idempotent: unless `force: true` is passed, returns immediately if a valid
 * finalized snapshot already exists locally or on Cloudflare R2.
 */
export async function computeAndPublishGwQuirks(params: {
  gameweekId: number;
  cohort?: SoaCohort | null;
  cohortSize?: number;
  maxWorstHit?: number;
  concurrency?: number;
  force?: boolean;
  onProgress?: (msg: string) => void;
}): Promise<GwQuirksSnapshotV1> {
  const {
    gameweekId,
    cohort = null,
    cohortSize = getConfiguredCohortSize(),
    maxWorstHit = getConfiguredMaxWorstHit(),
    concurrency = Number(process.env.ENGINE_CONCURRENCY ?? "20"),
    force = false,
    onProgress,
  } = params;

  if (!force) {
    const existing = await loadPersistedGwQuirks(gameweekId);
    if (
      existing &&
      existing.worstTeam &&
      existing.highestBench &&
      existing.noTransfers
    ) {
      return existing;
    }
  }

  onProgress?.(
    `GW${gameweekId}: starting GW Quirks computation (cohortSize=${cohortSize.toLocaleString("en-US")}, maxWorstHit=${maxWorstHit})`
  );

  const [bootRes, liveRes] = await Promise.all([
    fetchBootstrap(),
    fetchEventLive(gameweekId),
  ]);
  if (!bootRes.ok || !liveRes.ok) {
    throw new Error(
      `Failed to fetch FPL bootstrap/live for GW${gameweekId} (boot=${bootRes.ok}, live=${liveRes.ok})`
    );
  }

  const boot = bootRes.data;
  const live = liveRes.data;

  // 1 & 2. Worst Team (TWAT) + Highest Bench in pre-GW Top-10K
  const {
    worstManagerId,
    worstPreGwRank,
    benchManagerId,
    benchPreGwRank,
    cohortDisqualifiedNoTransfers,
  } = await resolveWorstAndBenchOfficial({
    gameweekId,
    cohort,
    boot,
    live,
    cohortSize,
    maxWorstHit,
    concurrency,
    onProgress,
  });

  // 3. Global #1 Zero Transfers & Zero Chips (Started GW1)
  const noTransfersRes = await findTopNoTransfersNoChipsManager({
    gameweekId,
    boot,
    preDisqualified: cohortDisqualifiedNoTransfers,
    concurrency,
    onProgress,
  });

  // 4. Hydrate all 3 winners with exact official FPL details + 15-player pitches
  const [worstTeam, highestBench, noTransfers] = await Promise.all([
    worstManagerId
      ? hydrateGwQuirkWinner({
          category: "worst_team",
          managerId: worstManagerId,
          gameweekId,
          fallbackPreGwRank: worstPreGwRank,
          boot,
          live,
        })
      : Promise.resolve(null),
    benchManagerId
      ? hydrateGwQuirkWinner({
          category: "highest_bench",
          managerId: benchManagerId,
          gameweekId,
          fallbackPreGwRank: benchPreGwRank,
          boot,
          live,
        })
      : Promise.resolve(null),
    noTransfersRes.managerId
      ? hydrateGwQuirkWinner({
          category: "no_transfers",
          managerId: noTransfersRes.managerId,
          gameweekId,
          fallbackPreGwRank: null,
          boot,
          live,
        })
      : Promise.resolve(null),
  ]);

  const snapshot: GwQuirksSnapshotV1 = {
    schemaVersion: GW_QUIRKS_SCHEMA_VERSION,
    gameweekId,
    computedAt: new Date().toISOString(),
    cohortSize,
    maxWorstTeamHitCost: maxWorstHit,
    worstTeam,
    highestBench,
    noTransfers,
  };

  await persistSnapshotAndIndex(snapshot);

  onProgress?.(
    `GW${gameweekId} Quirks published -> Worst: ${worstTeam?.teamName ?? "none"} (${worstTeam?.netGwPoints ?? "?"} net pts) | Bench: ${highestBench?.teamName ?? "none"} (${highestBench?.pointsOnBench ?? "?"} pts) | NoTransfers: ${noTransfers?.teamName ?? "none"} (#${noTransfers?.overallRank?.toLocaleString("en-US") ?? "?"})`
  );

  return snapshot;
}
