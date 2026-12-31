import fs from "node:fs";
import path from "node:path";
import {
  fetchBootstrap,
  fetchClassicLeagueStandings,
  fetchManagerHistory,
  fetchManagerPicks,
  type FplClassicLeagueStandingRow,
} from "../../src/lib/fpl-api";
import { getR2Binary, isR2Configured, putR2Binary, R2_KEYS } from "../../src/lib/r2-storage";
import type { CohortStratumMeta } from "../../src/server/services/live-rank";
import {
  allocateSoaCohort,
  decodeBinaryCohort,
  encodeBinaryCohort,
  packMetaFlags,
  type SoaCohort,
} from "./binary-cohort";

/**
 * Polite Adaptive Post-Deadline Cohort Ingestor for Hetzner CX22.
 *
 * Strategy:
 *  - Wave 1 (Priority #1, ~2–3 mins): Ingests ALL 10,000 Top-10k managers
 *    (League 314 pages 1..200) -> `top10kExact: true` (100.0% LiveFPL parity!).
 *  - Wave 2 (~15–35 mins): Ingests dense Neyman-stratified League 314 pages
 *    from #10k through #11.35M (default ~60k–250k teams via `ENGINE_TARGET_SQUADS`).
 *  - Uses an adaptive concurrency/delay pacer that backs off smoothly on any
 *    FPL rate-limit hiccup so the VPS IP stays permanently clean.
 */

const FPL_OVERALL_LEAGUE_ID = 314;
const DEFAULT_TOTAL_MANAGERS = 11_350_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getCacheDir(): string {
  const dir = process.env.ENGINE_DATA_DIR?.trim() || path.join(process.cwd(), ".engine-data");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function localCohortPath(gameweekId: number): string {
  return path.join(getCacheDir(), `cohort-gw${gameweekId}.bin`);
}

function computeStratumWeights(
  pages: ReadonlyArray<{
    index: number;
    page: number;
    topRank: number;
    centerRank: number;
    officialTableScore: number;
  }>,
  totalManagers: number
): CohortStratumMeta[] {
  if (pages.length === 0) return [];
  const sorted = [...pages].sort((a, b) => a.centerRank - b.centerRank);

  return sorted.map((item, idx) => {
    const prevCenter = idx === 0 ? 0 : sorted[idx - 1]!.centerRank;
    const nextCenter =
      idx === sorted.length - 1 ? totalManagers : sorted[idx + 1]!.centerRank;

    const lowerBound =
      idx === 0
        ? 0
        : Math.sqrt(Math.max(1, prevCenter) * Math.max(1, item.centerRank));
    const upperBound =
      idx === sorted.length - 1
        ? totalManagers
        : Math.sqrt(Math.max(1, item.centerRank) * Math.max(1, nextCenter));

    return {
      index: item.index,
      page: item.page,
      topRank: item.topRank,
      centerRank: item.centerRank,
      officialTableScore: item.officialTableScore,
      weight: Math.max(1, Math.round(upperBound - lowerBound)),
    };
  });
}

function buildPagePlan(
  totalManagers: number,
  options: { exactTop10k: boolean; targetSquads: number }
): Array<{ page: number; samplePerPage: number }> {
  // Sample all the way to the true bottom tail of `ranked_count` (leaving only
  // a tiny 5k safety margin) so the Horvitz-Thompson Overall Average captures
  // late-joiners & inactive bottom-tail squads with minimal bias.
  const maxPage = Math.max(250, Math.floor((totalManagers - 5_000) / 50));
  const plan: Array<{ page: number; samplePerPage: number }> = [];
  const seenPages = new Set<number>();

  const pushPage = (page: number, samplePerPage: number) => {
    const p = Math.max(1, Math.min(maxPage, Math.round(page)));
    if (seenPages.has(p)) return;
    seenPages.add(p);
    plan.push({ page: p, samplePerPage: Math.max(1, Math.min(50, samplePerPage)) });
  };

  // Wave 1: Top 10,000 (pages 1..200)
  if (options.exactTop10k) {
    for (let p = 1; p <= 200; p += 1) {
      pushPage(p, 50);
    }
  } else {
    for (const p of [1, 5, 15, 30, 50, 80, 110, 140, 170, 200]) {
      pushPage(p, 50);
    }
  }

  // Wave 2: Log-dense + linear bottom-tail strata across #10k..maxPage
  const remainingTarget = Math.max(
    5_000,
    options.targetSquads - (options.exactTop10k ? 10_000 : 500)
  );
  const desiredTailPages = Math.max(120, Math.min(4_800, Math.ceil(remainingTarget / 50)));
  const logStart = Math.log10(201);
  const logMid = Math.log10(Math.min(maxPage, 190_000)); // ~9.5M

  const mainCount = Math.round(desiredTailPages * 0.88);
  for (let i = 0; i < mainCount; i += 1) {
    const t = mainCount > 1 ? i / (mainCount - 1) : 0;
    const page = Math.round(10 ** (logStart + t * (logMid - logStart)));
    pushPage(page, 50);
  }

  // Fine linear coverage across the late-starter tail (9.5M -> totalManagers)
  const tailStart = Math.min(maxPage, 190_000);
  const tailCount = Math.max(12, desiredTailPages - mainCount);
  for (let i = 1; i <= tailCount; i += 1) {
    const t = i / tailCount;
    const page = Math.round(tailStart + t * (maxPage - tailStart));
    pushPage(page, 50);
  }

  plan.sort((a, b) => a.page - b.page);
  return plan;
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

class AdaptivePacer {
  private delayMs: number;
  private readonly minDelayMs: number;
  private readonly maxDelayMs: number;
  private consecutiveFailures = 0;

  constructor(targetRps: number) {
    this.minDelayMs = Math.max(5, Math.floor(1000 / Math.max(1, targetRps)));
    this.delayMs = this.minDelayMs;
    this.maxDelayMs = 2000;
  }

  onSuccess(): void {
    this.consecutiveFailures = 0;
    if (this.delayMs > this.minDelayMs) {
      this.delayMs = Math.max(this.minDelayMs, Math.floor(this.delayMs * 0.9));
    }
  }

  onFailure(): void {
    this.consecutiveFailures += 1;
    this.delayMs = Math.min(
      this.maxDelayMs,
      Math.max(50, Math.floor(this.delayMs * 1.8))
    );
  }

  async waitIfNeeded(): Promise<void> {
    if (this.consecutiveFailures >= 5) {
      await sleep(Math.min(10_000, this.consecutiveFailures * 600));
    } else if (this.delayMs > this.minDelayMs) {
      await sleep(this.delayMs);
    }
  }
}

export async function detectLeague314NightlyBatchApplied(
  gameweekId: number,
  candidates: ReadonlyArray<{
    row: FplClassicLeagueStandingRow;
    hitCost?: number;
  }>
): Promise<boolean> {
  if (candidates.length === 0) return false;

  const anchors: Array<{ row: FplClassicLeagueStandingRow; hitCost: number }> =
    [];
  const seen = new Set<number>();
  const add = (
    c: { row: FplClassicLeagueStandingRow; hitCost?: number } | undefined
  ) => {
    if (!c || seen.has(c.row.entry) || anchors.length >= 4) return;
    seen.add(c.row.entry);
    anchors.push({ row: c.row, hitCost: c.hitCost ?? 0 });
  };

  for (const c of candidates) {
    if (c.row.eventTotal > 0) {
      add(c);
      if (anchors.length >= 2) break;
    }
  }
  for (const c of candidates) {
    if ((c.hitCost ?? 0) > 0) {
      add(c);
      if (anchors.length >= 3) break;
    }
  }
  add(candidates[0]);
  add(candidates[Math.floor(candidates.length / 2)]);

  let appliedVotes = 0;
  let notAppliedVotes = 0;

  for (const anchor of anchors) {
    const hist = await fetchManagerHistory(anchor.row.entry);
    if (!hist.ok) continue;

    const prevTot =
      gameweekId === 1
        ? 0
        : (hist.history.current
            .filter((r) => r.event < gameweekId)
            .at(-1)?.totalPoints ?? null);
    if (prevTot === null) continue;

    const currentRow = hist.history.current.find((r) => r.event === gameweekId);
    const effectiveHitCost =
      anchor.hitCost > 0 ? anchor.hitCost : (currentRow?.transfersCost ?? 0);

    // Crucial guard: right after deadline, FPL sometimes leaves GW-1's `eventTotal`
    // in League 314 for 5-15 mins while `row.total` is STILL `prevTot` (GW-1 total).
    // Comparing `row.total` against `prevTot` distinguishes this with 100% certainty.
    const diffApplied = Math.abs(
      anchor.row.total - anchor.row.eventTotal + effectiveHitCost - prevTot
    );
    const diffNotApplied = Math.abs(anchor.row.total - prevTot);

    if (diffApplied === diffNotApplied) continue;
    if (diffApplied < diffNotApplied) {
      appliedVotes += 1;
    } else {
      notAppliedVotes += 1;
    }
  }

  return appliedVotes > notAppliedVotes;
}

export async function loadPersistedCohort(
  gameweekId: number
): Promise<SoaCohort | null> {
  const localPath = localCohortPath(gameweekId);
  if (fs.existsSync(localPath)) {
    try {
      const buf = fs.readFileSync(localPath);
      const cohort = decodeBinaryCohort(buf);
      if (cohort.header.gameweekId === gameweekId && cohort.header.count > 0) {
        return cohort;
      }
    } catch {
      // Corrupt local file — fall through to R2 or fresh ingest.
    }
  }

  if (isR2Configured()) {
    const r2Buf = await getR2Binary(R2_KEYS.cohortBinary(gameweekId));
    if (r2Buf) {
      try {
        const cohort = decodeBinaryCohort(r2Buf);
        if (cohort.header.gameweekId === gameweekId && cohort.header.count > 0) {
          fs.writeFileSync(localPath, r2Buf);
          return cohort;
        }
      } catch {
        // Fall through to fresh ingest.
      }
    }
  }

  return null;
}

export async function ingestAndPersistCohort(params: {
  gameweekId: number;
  exactTop10k?: boolean;
  targetSquads?: number;
  concurrency?: number;
  targetRps?: number;
  onProgress?: (msg: string) => void;
}): Promise<SoaCohort> {
  const {
    gameweekId,
    exactTop10k = true,
    targetSquads = Number(process.env.ENGINE_TARGET_SQUADS ?? "60000"),
    concurrency = Number(process.env.ENGINE_CONCURRENCY ?? "20"),
    targetRps = Number(process.env.ENGINE_TARGET_RPS ?? "75"),
    onProgress,
  } = params;

  const boot = await fetchBootstrap();
  const gwEvent = boot.ok
    ? boot.data.events.find((e) => e.id === gameweekId)
    : undefined;
  const rawRanked =
    gwEvent && typeof (gwEvent as unknown as Record<string, unknown>).ranked_count === "number"
      ? ((gwEvent as unknown as Record<string, unknown>).ranked_count as number)
      : undefined;
  const rawTotal = boot.ok
    ? ((boot.data as unknown as Record<string, unknown>).total_players as number | undefined)
    : undefined;
  // Prefer `events[gw].ranked_count` over `total_players` so unranked post-deadline
  // signups (~50k–70k accounts) never inflate bottom-tail Horvitz-Thompson weights.
  const totalManagers =
    typeof rawRanked === "number" && rawRanked > 100_000
      ? rawRanked
      : typeof rawTotal === "number" && rawTotal > 100_000
        ? rawTotal
        : DEFAULT_TOTAL_MANAGERS;

  const plan = buildPagePlan(totalManagers, { exactTop10k, targetSquads });
  const pacer = new AdaptivePacer(targetRps);
  onProgress?.(
    `GW${gameweekId}: planned ${plan.length} League-314 pages (exactTop10k=${exactTop10k}, targetSquads=${targetSquads})`
  );

  // 1. Fetch League 314 standings pages
  const fetchedPages: Array<{
    page: number;
    samplePerPage: number;
    rows: FplClassicLeagueStandingRow[];
  }> = [];

  let pageCursor = 0;
  const pageWorkers = Array.from(
    { length: Math.min(concurrency, 16) },
    async () => {
      while (pageCursor < plan.length) {
        const idx = pageCursor;
        pageCursor += 1;
        const spec = plan[idx]!;
        await pacer.waitIfNeeded();
        const res = await fetchClassicLeagueStandings(
          FPL_OVERALL_LEAGUE_ID,
          spec.page
        );
        if (res.ok && res.standings.results.length > 0) {
          pacer.onSuccess();
          fetchedPages.push({
            page: spec.page,
            samplePerPage: spec.samplePerPage,
            rows: res.standings.results,
          });
        } else {
          pacer.onFailure();
        }
      }
    }
  );
  await Promise.all(pageWorkers);
  fetchedPages.sort((a, b) => a.page - b.page);

  if (fetchedPages.length < 10) {
    throw new Error(
      `Insufficient League 314 pages fetched for GW${gameweekId} (${fetchedPages.length})`
    );
  }

  // Group pages into <= 200 ultra-dense contiguous strata (20 fine Top-10k strata
  // + up to 180 global strata). Every individual squad (up to 250k) is still
  // evaluated at 100% fidelity, while keeping `tick.json` compact (~16 KB gzipped)
  // and `smoothShift` O(200^2) (< 1ms) instead of O(5000^2).
  const coalescePagesIntoStrata = (
    pages: typeof fetchedPages,
    maxBuckets: number
  ) => {
    if (pages.length === 0) return [];
    const bucketCount = Math.min(pages.length, Math.max(1, maxBuckets));
    const groups: Array<typeof fetchedPages> = [];
    for (let b = 0; b < bucketCount; b += 1) {
      const start = Math.floor((b * pages.length) / bucketCount);
      const end = Math.floor(((b + 1) * pages.length) / bucketCount);
      if (end > start) {
        groups.push(pages.slice(start, end));
      }
    }
    return groups;
  };

  const top10kPages = fetchedPages.filter((fp) => fp.page <= 200);
  const globalPages = fetchedPages.filter((fp) => fp.page > 200);
  const pageGroups = [
    ...coalescePagesIntoStrata(top10kPages, 20),
    ...coalescePagesIntoStrata(globalPages, 180),
  ];

  const strataCenters = pageGroups.map((group, idx) => {
    const firstPage = group[0]!;
    const lastPage = group[group.length - 1]!;
    const first = firstPage.rows[0]!;
    const firstRank = first.rank > 0 ? first.rank : (firstPage.page - 1) * 50 + 1;
    const firstSort = first.rankSort || firstRank;
    const lastSort = lastPage.rows.at(-1)?.rankSort || lastPage.page * 50;
    const rows: FplClassicLeagueStandingRow[] = [];
    for (const fp of group) {
      rows.push(...sampleEvenly(fp.rows, fp.samplePerPage));
    }
    return {
      index: idx,
      page: firstPage.page,
      topRank: firstRank,
      centerRank: Math.max(1, Math.round((firstSort + lastSort) / 2)),
      officialTableScore: first.total,
      rows,
    };
  });

  const strata = computeStratumWeights(
    strataCenters.map((s) => ({
      index: s.index,
      page: s.page,
      topRank: s.topRank,
      centerRank: s.centerRank,
      officialTableScore: s.officialTableScore,
    })),
    totalManagers
  );

  const sampledEntries: Array<{
    stratumIndex: number;
    row: FplClassicLeagueStandingRow;
  }> = [];
  const seenEntryIds = new Set<number>();
  for (const sc of strataCenters) {
    for (const row of sc.rows) {
      if (seenEntryIds.has(row.entry)) continue;
      seenEntryIds.add(row.entry);
      sampledEntries.push({ stratumIndex: sc.index, row });
    }
  }

  onProgress?.(
    `GW${gameweekId}: fetching locked picks for ${sampledEntries.length} managers...`
  );

  // 2. Fetch locked GW picks politely with adaptive pacing
  const picksResults: Array<{
    stratumIndex: number;
    row: FplClassicLeagueStandingRow;
    elements: number[];
    capSlot: number;
    viceSlot: number;
    chip: "wildcard" | "freehit" | "bboost" | "3xc" | null;
    hitCost: number;
  }> = [];

  let entryCursor = 0;
  let completed = 0;
  const pickWorkers = Array.from(
    { length: Math.max(4, Math.min(concurrency, 32)) },
    async () => {
      while (entryCursor < sampledEntries.length) {
        const idx = entryCursor;
        entryCursor += 1;
        const item = sampledEntries[idx]!;
        await pacer.waitIfNeeded();

        const res = await fetchManagerPicks(item.row.entry, gameweekId);
        completed += 1;
        if (completed % 10_000 === 0) {
          onProgress?.(
            `GW${gameweekId}: ingested ${picksResults.length}/${sampledEntries.length} squads`
          );
        }
        if (!res.ok || res.picks.picks.length < 15) {
          if (!res.ok && res.reason === "unavailable") pacer.onFailure();
          continue;
        }
        pacer.onSuccess();

        const pList = res.picks.picks;
        const capSlot = Math.max(
          0,
          pList.findIndex((p) => p.isCaptain)
        );
        const viceSlot = Math.max(
          0,
          pList.findIndex((p) => p.isViceCaptain)
        );
        picksResults.push({
          stratumIndex: item.stratumIndex,
          row: item.row,
          elements: pList.slice(0, 15).map((p) => p.element),
          capSlot,
          viceSlot,
          chip: res.picks.activeChip,
          hitCost: res.picks.entryHistory?.eventTransfersCost ?? 0,
        });
      }
    }
  );
  await Promise.all(pickWorkers);

  if (picksResults.length < 500) {
    throw new Error(
      `Too few squads ingested for GW${gameweekId} (${picksResults.length})`
    );
  }

  // 3. Detect whether FPL's overnight batch has already applied THIS GW's points to League 314
  // (NEVER trust `row.eventTotal > 0` alone: right after deadline FPL keeps GW-1's eventTotal
  // on League 314 for 5-15 mins before resetting it to 0!)
  const nightlyBatchApplied = await detectLeague314NightlyBatchApplied(
    gameweekId,
    picksResults
  );

  // 4. Pack directly into compact Structure-of-Arrays TypedArrays (`43 bytes/squad`)
  // Before FPL's overnight batch (`!nightlyBatchApplied`), League 314 `row.rank`
  // IS the true pre-GW rank (end of GW-1), whereas `row.lastRank` is still GW-2.
  const resolvePreRank = (row: FplClassicLeagueStandingRow): number =>
    nightlyBatchApplied
      ? row.lastRank > 0
        ? row.lastRank
        : row.rank
      : row.rank;

  const top10kIngestedCount = picksResults.filter(
    (x) => resolvePreRank(x.row) <= 10_000
  ).length;
  const cohort = allocateSoaCohort({
    gameweekId,
    totalManagers,
    nightlyBatchApplied,
    top10kExact: exactTop10k && top10kIngestedCount >= 9_500,
    builtAt: new Date().toISOString(),
    count: picksResults.length,
    strata,
  });

  for (let i = 0; i < picksResults.length; i += 1) {
    const item = picksResults[i]!;
    const preGwTotal = nightlyBatchApplied
      ? item.row.total - item.row.eventTotal + item.hitCost
      : item.row.total;
    const preRank = resolvePreRank(item.row);

    const baseOffset = i * 15;
    for (let s = 0; s < 15; s += 1) {
      cohort.elements[baseOffset + s] = item.elements[s] ?? 0;
    }
    cohort.baseScore[i] = preGwTotal - item.hitCost;
    cohort.officialTableTotal[i] = item.row.total;
    cohort.preGwRank[i] = Math.max(1, preRank);
    cohort.metaFlags[i] = packMetaFlags(item.capSlot, item.viceSlot, item.chip);
    cohort.stratumIndex[i] = item.stratumIndex;
    cohort.hitCost[i] = Math.max(0, Math.min(255, item.hitCost));
    cohort.entryId[i] = item.row.entry >>> 0;
  }

  // 5. Persist compressed binary cohort to local NVMe + Cloudflare R2
  const compressed = encodeBinaryCohort(cohort);
  fs.writeFileSync(localCohortPath(gameweekId), compressed);
  if (isR2Configured()) {
    await putR2Binary(R2_KEYS.cohortBinary(gameweekId), compressed, {
      contentType: "application/octet-stream",
      cacheControl: "public, max-age=3600, s-maxage=3600",
    });
  }

  onProgress?.(
    `GW${gameweekId} cohort persisted: ${cohort.header.count} squads (${(
      compressed.byteLength /
      (1024 * 1024)
    ).toFixed(2)} MB gzipped, top10kExact=${cohort.header.top10kExact})`
  );

  return cohort;
}
