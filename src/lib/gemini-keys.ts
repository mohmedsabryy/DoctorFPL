import { createHash } from "node:crypto";

/**
 * Production Gemini API Key Pool & Health Failover Manager.
 *
 * Security & Resilience features:
 * - Reads 1 or more configured keys from `.env` cleanly without duplicating:
 *   `GOOGLE_GEMINI_API_KEYS` / `GEMINI_API_KEYS` (comma/newline separated),
 *   plus `GOOGLE_GEMINI_API_KEY`, `GEMINI_API_KEY`, `GOOGLE_GEMINI_API_KEY_2..5`,
 *   `GEMINI_API_KEY_2..5`, `GOOGLE_GEMINI_API_KEY_FALLBACK`, `GEMINI_API_KEY_FALLBACK`.
 * - Sends keys ONLY via the official `x-goog-api-key` HTTP header (never in URL query strings).
 * - Tracks per-key health cooldowns on HTTP `429` (quota/rate limit) and `401`/`403` (auth/revoked)
 *   so requests automatically fail over to the next healthy backup key seamlessly.
 * - Redacts all secret key patterns from error logs and exposes only safe masked slot metadata
 *   (`slot #1`, `...XXXX`, status) for `/admin/ask`.
 */

export type GeminiKeySlot = {
  slot: number;
  id: string;
  masked: string;
  value: string;
};

export type GeminiKeyStatusSnapshot = {
  slot: number;
  masked: string;
  status: "healthy" | "cooldown_quota" | "cooldown_auth";
  cooldownSecondsRemaining: number;
};

type KeyHealthState = {
  reason: "quota" | "auth";
  cooldownUntilMs: number;
};

const COOLDOWN_RATE_LIMIT_MS = 10 * 60 * 1000;
const COOLDOWN_DAILY_QUOTA_MS = 60 * 60 * 1000;
const COOLDOWN_AUTH_ERROR_MS = 24 * 60 * 60 * 1000;

const keyHealthById = new Map<string, KeyHealthState>();
const keyModelQuotaUntil = new Map<string, number>();

function keyModelPair(keyId: string, model: string): string {
  return `${keyId}::${model}`;
}

function keyFingerprint(raw: string): string {
  return createHash("sha256").update(raw).digest("hex").slice(0, 12);
}

function maskKey(raw: string): string {
  if (raw.length <= 6) return "***";
  return `...${raw.slice(-4)}`;
}

function splitMultiKeyEnv(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(/[\s,;]+/)
    .map((part) => part.trim())
    .filter((part) => part.length >= 16);
}

/**
 * Resolves all unique configured Gemini API keys in deterministic priority order.
 * Preferred prefix keys (`AIza...` / `AQ....`) are preserved in their declared order.
 */
export function resolveGeminiKeyPool(): GeminiKeySlot[] {
  const candidates: string[] = [
    ...splitMultiKeyEnv(process.env.GOOGLE_GEMINI_API_KEYS),
    ...splitMultiKeyEnv(process.env.GEMINI_API_KEYS),
    process.env.GOOGLE_GEMINI_API_KEY?.trim() ?? "",
    process.env.GEMINI_API_KEY?.trim() ?? "",
    process.env.GOOGLE_GEMINI_API_KEY_2?.trim() ?? "",
    process.env.GEMINI_API_KEY_2?.trim() ?? "",
    process.env.GOOGLE_GEMINI_API_KEY_3?.trim() ?? "",
    process.env.GEMINI_API_KEY_3?.trim() ?? "",
    process.env.GOOGLE_GEMINI_API_KEY_4?.trim() ?? "",
    process.env.GEMINI_API_KEY_4?.trim() ?? "",
    process.env.GOOGLE_GEMINI_API_KEY_5?.trim() ?? "",
    process.env.GEMINI_API_KEY_5?.trim() ?? "",
    process.env.GOOGLE_GEMINI_API_KEY_FALLBACK?.trim() ?? "",
    process.env.GEMINI_API_KEY_FALLBACK?.trim() ?? "",
  ].filter((k) => k.length >= 16);

  const seen = new Set<string>();
  const unique: string[] = [];
  for (const key of candidates) {
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(key);
  }

  // Prefer official Google AI Studio keys (`AIza...`) ahead of `AQ.` and generic tokens
  const ordered = [
    ...unique.filter((k) => k.startsWith("AIza")),
    ...unique.filter((k) => k.startsWith("AQ.")),
    ...unique.filter((k) => !k.startsWith("AIza") && !k.startsWith("AQ.")),
  ];

  return ordered.map((value, idx) => ({
    slot: idx + 1,
    id: keyFingerprint(value),
    masked: maskKey(value),
    value,
  }));
}

export function isGeminiKeyCoolingDown(
  keyId: string,
  nowMs = Date.now()
): boolean {
  const state = keyHealthById.get(keyId);
  if (!state) return false;
  if (state.cooldownUntilMs <= nowMs) {
    keyHealthById.delete(keyId);
    return false;
  }
  return true;
}

/**
 * Returns keys ordered with healthy keys first for the requested `model` (if provided).
 * - Auth-invalid keys (`401`/`403`/`API_KEY_INVALID`) are excluded across ALL models.
 * - Per-model `429` cooldowns (`keyId::model`) keep the key available for other models
 *   that have separate daily quotas (e.g. `gemini-3.1-flash-lite` vs `gemini-3-flash-preview`).
 */
export function getOrderedGeminiKeys(
  nowMs = Date.now(),
  model?: string
): GeminiKeySlot[] {
  const pool = resolveGeminiKeyPool();
  if (pool.length === 0) return [];

  const healthy: GeminiKeySlot[] = [];
  const quotaCooled: Array<{ slot: GeminiKeySlot; until: number }> = [];

  for (const entry of pool) {
    const state = keyHealthById.get(entry.id);
    if (state && state.cooldownUntilMs > nowMs) {
      if (state.reason === "quota") {
        quotaCooled.push({ slot: entry, until: state.cooldownUntilMs });
      }
      continue;
    }
    if (state) keyHealthById.delete(entry.id);

    if (model) {
      const pairKey = keyModelPair(entry.id, model);
      const pairUntil = keyModelQuotaUntil.get(pairKey);
      if (pairUntil && pairUntil > nowMs) {
        quotaCooled.push({ slot: entry, until: pairUntil });
        continue;
      }
      if (pairUntil) keyModelQuotaUntil.delete(pairKey);
    }

    healthy.push(entry);
  }

  if (healthy.length > 0) {
    return healthy;
  }

  // Only fall back to quota-cooled keys when NO specific model was requested;
  // when a specific model is saturated on every key, returning [] lets the
  // orchestrator move cleanly to the next model in the chain!
  if (model) {
    return [];
  }

  quotaCooled.sort((a, b) => a.until - b.until);
  return quotaCooled.map((q) => q.slot);
}

/**
 * Marks a key slot as temporarily unhealthy after a 429 quota/rate error or 401/403 auth error.
 * When `model` is provided on a `429`, records a per-model cooldown first and only elevates
 * the key to global `cooldown_quota` (and recommends alerting the admin) once a key hits `429`
 * on 2+ distinct models or on a core non-preview model.
 */
export function markGeminiKeyUnhealthy(params: {
  key: GeminiKeySlot;
  reason: "quota" | "auth";
  model?: string;
  isDailyQuotaExhausted?: boolean;
  nowMs?: number;
}): {
  remainingHealthyKeys: number;
  totalKeys: number;
  shouldAlertAdmin: boolean;
} {
  const nowMs = params.nowMs ?? Date.now();
  const duration =
    params.reason === "auth"
      ? COOLDOWN_AUTH_ERROR_MS
      : params.isDailyQuotaExhausted
        ? COOLDOWN_DAILY_QUOTA_MS
        : COOLDOWN_RATE_LIMIT_MS;

  let shouldAlertAdmin = true;

  if (params.reason === "auth" || !params.model) {
    keyHealthById.set(params.key.id, {
      reason: params.reason,
      cooldownUntilMs: nowMs + duration,
    });
  } else {
    keyModelQuotaUntil.set(
      keyModelPair(params.key.id, params.model),
      nowMs + duration
    );

    // Count how many distinct active models have 429'd on this exact key
    let cooledModelsForKey = 0;
    const prefix = `${params.key.id}::`;
    for (const [k, until] of keyModelQuotaUntil.entries()) {
      if (k.startsWith(prefix)) {
        if (until > nowMs) cooledModelsForKey += 1;
        else keyModelQuotaUntil.delete(k);
      }
    }

    const isPreviewOnlyModel = params.model.includes("preview");
    if (!isPreviewOnlyModel || cooledModelsForKey >= 2) {
      keyHealthById.set(params.key.id, {
        reason: "quota",
        cooldownUntilMs: nowMs + duration,
      });
    } else {
      // Single preview-model 429 shouldn't page admin while the key is healthy on core models
      shouldAlertAdmin = false;
    }
  }

  const pool = resolveGeminiKeyPool();
  let remainingHealthyKeys = 0;
  for (const entry of pool) {
    if (!isGeminiKeyCoolingDown(entry.id, nowMs)) {
      remainingHealthyKeys += 1;
    }
  }

  return {
    remainingHealthyKeys,
    totalKeys: pool.length,
    shouldAlertAdmin,
  };
}

/** Resets in-memory key cooldowns (used by automated tests or admin recovery). */
export function resetGeminiKeyHealth(): void {
  keyHealthById.clear();
  keyModelQuotaUntil.clear();
}

/** Returns safe, secret-free key pool health metadata for `/admin/ask`. */
export function getGeminiKeyPoolStatus(
  nowMs = Date.now()
): GeminiKeyStatusSnapshot[] {
  const pool = resolveGeminiKeyPool();
  return pool.map((entry) => {
    const state = keyHealthById.get(entry.id);
    if (!state || state.cooldownUntilMs <= nowMs) {
      if (state) keyHealthById.delete(entry.id);
      return {
        slot: entry.slot,
        masked: entry.masked,
        status: "healthy",
        cooldownSecondsRemaining: 0,
      };
    }
    return {
      slot: entry.slot,
      masked: entry.masked,
      status: state.reason === "auth" ? "cooldown_auth" : "cooldown_quota",
      cooldownSecondsRemaining: Math.max(
        1,
        Math.ceil((state.cooldownUntilMs - nowMs) / 1000)
      ),
    };
  });
}

/** Builds official header-based auth headers for Gemini REST calls (never passing key in URL). */
export function buildGeminiRequestHeaders(apiKey: string): Record<string, string> {
  return {
    // i18n-exempt: HTTP REST protocol headers, never rendered.
    "content-type": "application/json",
    // i18n-exempt: Google Gemini API header authentication, never rendered.
    "x-goog-api-key": apiKey,
  };
}

const SECRET_REDACTION_PATTERNS: ReadonlyArray<RegExp> = [
  /([?&]key=)[^&\s]+/gi,
  /\bAIza[A-Za-z0-9_-]{16,}\b/g,
  /\bAQ\.[A-Za-z0-9_-]{16,}\b/g,
  /\bsk-[A-Za-z0-9_-]{16,}\b/g,
  /\bgsk_[A-Za-z0-9_-]{16,}\b/g,
  /Bearer\s+[A-Za-z0-9._-]{16,}/gi,
];

/** Scrubs API keys and Bearer tokens from any error string before logging. */
export function redactSecretsFromLog(input: string): string {
  let out = input;
  for (const pat of SECRET_REDACTION_PATTERNS) {
    out = out.replace(pat, (match, prefix?: string) =>
      typeof prefix === "string" && prefix.startsWith("?") ||
      (typeof prefix === "string" && prefix.startsWith("&"))
        ? `${prefix}[REDACTED]`
        : "[REDACTED]"
    );
  }
  return out;
}
