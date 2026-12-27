import {
  buildOptimizerCacheKey,
  getActiveXptsVersion,
  getOptimizerCache,
  invalidateLocalOptimizerVersionCache,
  setOptimizerCache,
} from "@/lib/optimizer-cache";
import type {
  DoctorSuggestBundleResponse,
  EvaluateChipsApiResponse,
  OptimizeXiApiResponse,
  OptimizerChipCode,
  OptimizerChipMode,
  OptimizerHealthResponse,
  OptimizerSquadSlotIn,
  SuggestTransfersApiResponse,
} from "@/lib/optimizer-types";
import { prisma } from "@/lib/prisma";

const DEFAULT_OPTIMIZER_URL = "http://127.0.0.1:8001";
const CIRCUIT_TIMEOUT_MS = 4500;
const HEALTH_TIMEOUT_MS = 1200;
const RELOAD_TIMEOUT_MS = 4000;
const RESULT_CACHE_TTL_SEC = 1800;

function getOptimizerBaseUrl(): string {
  return (process.env.OPTIMIZER_SERVICE_URL || DEFAULT_OPTIMIZER_URL).replace(
    /\/+$/,
    ""
  );
}

function getInternalSecret(): string {
  return (
    process.env.OPTIMIZER_INTERNAL_SECRET ||
    process.env.CRON_SECRET ||
    "dev-local-optimizer-secret"
  );
}

export class OptimizerHttpError extends Error {
  readonly status: number;
  readonly detail: string | null;

  constructor(status: number, detail: string | null = null) {
    super(detail ? `optimizer_http_${status}:${detail}` : `optimizer_http_${status}`);
    this.name = "OptimizerHttpError";
    this.status = status;
    this.detail = detail;
  }
}

async function fetchPythonJson<T>(
  path: string,
  options: {
    method?: "GET" | "POST";
    body?: unknown;
    timeoutMs?: number;
    requireSecret?: boolean;
  } = {}
): Promise<T> {
  const {
    method = "POST",
    body,
    timeoutMs = CIRCUIT_TIMEOUT_MS,
    requireSecret = true,
  } = options;
  const headers: Record<string, string> = {
    Accept: "application/json",
  };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (requireSecret) {
    headers["X-Internal-Secret"] = getInternalSecret();
  }

  const response = await fetch(`${getOptimizerBaseUrl()}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });

  if (!response.ok) {
    let detail: string | null = null;
    try {
      const errBody = (await response.json()) as { detail?: unknown };
      if (typeof errBody?.detail === "string" && errBody.detail.length > 0) {
        detail = errBody.detail;
      }
    } catch {
      // Non-JSON error body
    }
    throw new OptimizerHttpError(response.status, detail);
  }
  return (await response.json()) as T;
}

/**
 * Calls Python `POST /optimize-xi` with Redis caching + 2.5s circuit breaker.
 */
export async function callOptimizeXi(input: {
  squadPlayerIds: number[];
  gw?: number;
  chipMode?: "none" | "bench_boost" | "triple_captain";
}): Promise<OptimizeXiApiResponse> {
  const sortedIds = [...input.squadPlayerIds].sort((a, b) => a - b);
  const chipMode = input.chipMode ?? "none";
  const dataVersion = await getActiveXptsVersion();

  const cacheKey = buildOptimizerCacheKey(
    "xi",
    { ids: sortedIds, gw: input.gw ?? null, chipMode },
    dataVersion
  );
  const cached = await getOptimizerCache<OptimizeXiApiResponse>(cacheKey);
  if (cached) {
    return { ...cached, cached: true, source: "python_highs" };
  }

  const live = await fetchPythonJson<OptimizeXiApiResponse>("/optimize-xi", {
    method: "POST",
    body: {
      squad_player_ids: input.squadPlayerIds,
      gw: input.gw ?? null,
      chip_mode: chipMode,
    },
    timeoutMs: CIRCUIT_TIMEOUT_MS,
  });

  const payload: OptimizeXiApiResponse = {
    ...live,
    cached: false,
    source: "python_highs",
  };
  await setOptimizerCache(cacheKey, payload, RESULT_CACHE_TTL_SEC);
  return payload;
}

/**
 * Calls Python `POST /suggest-transfers` + `POST /evaluate-chips` in parallel,
 * cached in local Redis keyed by `(squad + selling_prices + bank + ft + chips + gw + chip_mode + constraints + data_version)`.
 */
export async function callDoctorSuggestBundle(input: {
  squad: OptimizerSquadSlotIn[];
  bank: number;
  freeTransfers: number;
  availableChips: OptimizerChipCode[];
  gw?: number;
  chipMode?: OptimizerChipMode;
  lockedPlayerIds?: number[];
  excludedPlayerIds?: number[];
}): Promise<DoctorSuggestBundleResponse> {
  const sortedSquad = [...input.squad]
    .map((s) => ({ player_id: s.player_id, selling_price: s.selling_price }))
    .sort((a, b) => a.player_id - b.player_id);
  const sortedChips = [...input.availableChips].sort();
  const sortedLocked = [...(input.lockedPlayerIds ?? [])].sort((a, b) => a - b);
  const sortedExcluded = [...(input.excludedPlayerIds ?? [])].sort(
    (a, b) => a - b
  );
  const chipMode = input.chipMode ?? "none";
  const dataVersion = await getActiveXptsVersion();

  const cacheKey = buildOptimizerCacheKey(
    "suggest",
    {
      squad: sortedSquad,
      bank: input.bank,
      ft: input.freeTransfers,
      chips: sortedChips,
      gw: input.gw ?? null,
      chipMode,
      locked: sortedLocked,
      excluded: sortedExcluded,
    },
    dataVersion
  );

  const cached = await getOptimizerCache<DoctorSuggestBundleResponse>(cacheKey);
  if (cached) {
    return { ...cached, cached: true };
  }

  const suggestPromise = fetchPythonJson<SuggestTransfersApiResponse>(
    "/suggest-transfers",
    {
      method: "POST",
      body: {
        squad: sortedSquad,
        bank: input.bank,
        free_transfers: input.freeTransfers,
        available_chips: sortedChips,
        gw: input.gw ?? null,
        chip_mode: chipMode,
        locked_player_ids: sortedLocked,
        excluded_player_ids: sortedExcluded,
      },
      timeoutMs: CIRCUIT_TIMEOUT_MS,
    }
  );

  const chipsPromise = fetchPythonJson<EvaluateChipsApiResponse>(
    "/evaluate-chips",
    {
      method: "POST",
      body: {
        squad: sortedSquad,
        bank: input.bank,
        free_transfers: input.freeTransfers,
        available_chips: sortedChips,
        gw: input.gw ?? null,
      },
      timeoutMs: CIRCUIT_TIMEOUT_MS,
    }
  ).catch(() => null);

  const [suggest, chipsRaw] = await Promise.all([suggestPromise, chipsPromise]);
  const chips: EvaluateChipsApiResponse = chipsRaw ?? {
    gw: suggest.gw,
    data_version: suggest.data_version,
    solve_ms: 0,
    recommended_chip: "save",
    reason_code: "save_chips_normal_gw",
    evaluations: (
      ["wildcard", "free_hit", "bench_boost", "triple_captain"] as const
    ).map((chip) => ({
      chip,
      available: sortedChips.includes(chip),
      triggered: false,
      score_value: 0,
      threshold:
        chip === "wildcard"
          ? 22
          : chip === "free_hit"
            ? 18
            : chip === "bench_boost"
              ? 16.5
              : 12,
      reason_code: sortedChips.includes(chip)
        ? "save_chips_normal_gw"
        : "chip_unavailable",
      meta: {},
    })),
  };

  const bundle: DoctorSuggestBundleResponse = {
    ok: true,
    cached: false,
    source: "python_highs",
    data_version: suggest.data_version,
    suggest,
    chips,
  };
  if (chipsRaw !== null) {
    await setOptimizerCache(cacheKey, bundle, RESULT_CACHE_TTL_SEC);
  }
  return bundle;
}

/**
 * Checks Python optimizer liveness & active snapshot version (non-throwing for Admin UI).
 */
export async function callOptimizerHealth(): Promise<OptimizerHealthResponse | null> {
  try {
    return await fetchPythonJson<OptimizerHealthResponse>("/health", {
      method: "GET",
      timeoutMs: HEALTH_TIMEOUT_MS,
      requireSecret: false,
    });
  } catch {
    return null;
  }
}

/**
 * Tells FastAPI workers to reload active `player_xpts` + `player_xmins_overrides` immediately
 * and clears Next.js's local version pointer cache.
 */
export async function callReloadOptimizer(dataVersion?: string): Promise<{
  ok: boolean;
  dataVersion?: string;
  playersLoaded?: number;
  error?: string;
}> {
  invalidateLocalOptimizerVersionCache();
  try {
    const res = await fetchPythonJson<{
      ok: boolean;
      data_version: string;
      players_loaded: number;
    }>("/internal/reload", {
      method: "POST",
      body: { data_version: dataVersion ?? null },
      timeoutMs: RELOAD_TIMEOUT_MS,
    });
    return {
      ok: Boolean(res.ok),
      dataVersion: res.data_version,
      playersLoaded: res.players_loaded,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "reload_failed",
    };
  }
}

export type PrecomputedXptsOverlay = {
  dataVersion: string;
  byPlayerId: Map<
    number,
    Record<
      number,
      {
        xpts: number;
        expectedMinutes: number;
        rotationRisk: "low" | "medium" | "high";
      }
    >
  >;
};

/**
 * Loads the active precomputed `player_xpts` table from Postgres so the Planner pitch
 * displays the exact same 6-GW `xP` & `rotation_risk` that Python HiGHS optimizes against.
 */
export async function loadPrecomputedXptsOverlay(): Promise<PrecomputedXptsOverlay | null> {
  try {
    const rawVersion = await getActiveXptsVersion();
    const activeVersion = rawVersion.split(":")[0] || rawVersion;
    if (!activeVersion || activeVersion === "v0") return null;

    const rows = await prisma.playerXpts.findMany({
      where: { dataVersion: activeVersion },
      select: {
        playerId: true,
        gameweekId: true,
        xpts: true,
        expectedMinutes: true,
        rotationRisk: true,
      },
    });
    if (rows.length < 600) return null;

    const byPlayerId: PrecomputedXptsOverlay["byPlayerId"] = new Map();
    for (const r of rows) {
      let bucket = byPlayerId.get(r.playerId);
      if (!bucket) {
        bucket = {};
        byPlayerId.set(r.playerId, bucket);
      }
      const rot =
        r.rotationRisk === "high" || r.rotationRisk === "medium"
          ? r.rotationRisk
          : "low";
      bucket[r.gameweekId] = {
        xpts: Number(r.xpts),
        expectedMinutes: Number(r.expectedMinutes),
        rotationRisk: rot,
      };
    }

    return { dataVersion: activeVersion, byPlayerId };
  } catch {
    return null;
  }
}
