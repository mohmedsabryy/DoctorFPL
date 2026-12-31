import fs from "node:fs";
import path from "node:path";
import { cacheGet, cacheSet } from "@/lib/fpl-cache";
import {
  isValidGwQuirksSnapshot,
  type GwQuirksIndexV1,
  type GwQuirksPagePayload,
  type GwQuirksSnapshotV1,
} from "@/lib/gw-quirks-types";
import { MemoryLruCache } from "@/lib/memory-cache";
import {
  getPublicLiveCdnBaseUrl,
  getR2Json,
  isR2Configured,
  R2_KEYS,
} from "@/lib/r2-storage";

const INDEX_L1_TTL_MS = 60_000;
const SNAPSHOT_L1_TTL_MS = 180_000;
const INDEX_REDIS_TTL_SECONDS = 120;
const SNAPSHOT_REDIS_TTL_SECONDS = 600;

const indexL1 = new MemoryLruCache<GwQuirksIndexV1>("gw-quirks-index", 4);
const snapshotL1 = new MemoryLruCache<GwQuirksSnapshotV1>(
  "gw-quirks-snapshot",
  40
);

function engineDataDir(): string {
  return (
    process.env.ENGINE_DATA_DIR?.trim() ||
    path.join(process.cwd(), ".engine-data")
  );
}

function readLocalJson<T>(filename: string): T | null {
  try {
    const filePath = path.join(engineDataDir(), filename);
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, "utf8")) as T;
  } catch {
    return null;
  }
}

async function fetchPublicCdnJson<T>(objectKey: string): Promise<T | null> {
  const base = getPublicLiveCdnBaseUrl();
  if (!base) return null;
  try {
    const res = await fetch(`${base}/${objectKey}`, {
      next: { revalidate: 120 },
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function loadGwQuirksIndex(): Promise<GwQuirksIndexV1 | null> {
  const mem = indexL1.get("index");
  if (mem) return mem;

  const redisKey = "gw-quirks:index:v2";
  const cached = await cacheGet<GwQuirksIndexV1>(redisKey);
  if (
    cached?.value &&
    typeof cached.value.latestGameweekId === "number" &&
    Array.isArray(cached.value.availableGameweeks)
  ) {
    indexL1.set("index", cached.value, INDEX_L1_TTL_MS);
    return cached.value;
  }

  let resolved: GwQuirksIndexV1 | null = null;

  // 1. Authenticated R2 read (fresh, bypasses edge CDN staleness)
  if (isR2Configured()) {
    const r2 = await getR2Json<GwQuirksIndexV1>(R2_KEYS.gwQuirksIndex());
    if (
      r2 &&
      typeof r2.latestGameweekId === "number" &&
      Array.isArray(r2.availableGameweeks)
    ) {
      resolved = r2;
    }
  }

  // 2. Public CDN fallback
  if (!resolved) {
    const cdn = await fetchPublicCdnJson<GwQuirksIndexV1>(
      R2_KEYS.gwQuirksIndex()
    );
    if (
      cdn &&
      typeof cdn.latestGameweekId === "number" &&
      Array.isArray(cdn.availableGameweeks)
    ) {
      resolved = cdn;
    }
  }

  // 3. Local engine disk fallback (same VPS / local dev)
  if (!resolved) {
    const local = readLocalJson<GwQuirksIndexV1>("gw-quirks-index.json");
    if (
      local &&
      typeof local.latestGameweekId === "number" &&
      Array.isArray(local.availableGameweeks)
    ) {
      resolved = local;
    }
  }

  if (resolved) {
    indexL1.set("index", resolved, INDEX_L1_TTL_MS);
    await cacheSet(redisKey, resolved, INDEX_REDIS_TTL_SECONDS);
  }
  return resolved;
}

export async function loadGwQuirksSnapshot(
  gameweekId: number
): Promise<GwQuirksSnapshotV1 | null> {
  if (!Number.isInteger(gameweekId) || gameweekId < 1 || gameweekId > 38) {
    return null;
  }

  const key = `gw:${gameweekId}`;
  const mem = snapshotL1.get(key);
  if (mem) return mem;

  const redisKey = `gw-quirks:gw${gameweekId}:v2`;
  const cached = await cacheGet<GwQuirksSnapshotV1>(redisKey);
  if (cached?.value && isValidGwQuirksSnapshot(cached.value)) {
    snapshotL1.set(key, cached.value, SNAPSHOT_L1_TTL_MS);
    return cached.value;
  }

  let resolved: GwQuirksSnapshotV1 | null = null;

  if (isR2Configured()) {
    const r2 = await getR2Json<GwQuirksSnapshotV1>(
      R2_KEYS.gwQuirks(gameweekId)
    );
    if (isValidGwQuirksSnapshot(r2)) {
      resolved = r2;
    }
  }

  if (!resolved) {
    const cdn = await fetchPublicCdnJson<GwQuirksSnapshotV1>(
      R2_KEYS.gwQuirks(gameweekId)
    );
    if (isValidGwQuirksSnapshot(cdn)) {
      resolved = cdn;
    }
  }

  if (!resolved) {
    const local = readLocalJson<GwQuirksSnapshotV1>(
      `gw-quirks-gw${gameweekId}.json`
    );
    if (isValidGwQuirksSnapshot(local)) {
      resolved = local;
    }
  }

  if (resolved) {
    snapshotL1.set(key, resolved, SNAPSHOT_L1_TTL_MS);
    await cacheSet(redisKey, resolved, SNAPSHOT_REDIS_TTL_SECONDS);
  }

  return resolved;
}

export async function loadGwQuirksPagePayload(
  requestedGwId: number | null
): Promise<GwQuirksPagePayload> {
  const index = await loadGwQuirksIndex();
  const availableGameweeks = index?.availableGameweeks ?? [];
  const latestGameweekId = index?.latestGameweekId ?? null;

  const targetGwId =
    requestedGwId && availableGameweeks.includes(requestedGwId)
      ? requestedGwId
      : (requestedGwId ?? latestGameweekId);

  const snapshot = targetGwId ? await loadGwQuirksSnapshot(targetGwId) : null;

  return {
    snapshot,
    availableGameweeks:
      snapshot && !availableGameweeks.includes(snapshot.gameweekId)
        ? [snapshot.gameweekId, ...availableGameweeks].sort((a, b) => b - a)
        : availableGameweeks,
    latestGameweekId: latestGameweekId ?? snapshot?.gameweekId ?? null,
    activeGameweekId: snapshot?.gameweekId ?? targetGwId ?? null,
  };
}
