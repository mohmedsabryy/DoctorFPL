import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { clientIp } from "@/lib/client-ip";
import { getRedis } from "@/lib/redis";
import { sendErrorToSentry } from "@/lib/sentry-server";

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 16_384;
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 15;
const MAX_BUCKETS = 2_000;

type RateBucket = { count: number; resetAt: number };
const ipBuckets = new Map<string, RateBucket>();

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  if (ipBuckets.size > MAX_BUCKETS) {
    for (const [key, bucket] of ipBuckets) {
      if (bucket.resetAt <= now) ipBuckets.delete(key);
    }
  }
  const current = ipBuckets.get(ip);
  if (!current || current.resetAt <= now) {
    ipBuckets.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return false;
  }
  current.count += 1;
  return current.count > RATE_LIMIT_MAX;
}

function isAllowedOrigin(request: NextRequest): boolean {
  if (process.env.NODE_ENV !== "production") return true;
  const origin = request.headers.get("origin");
  const referer = request.headers.get("referer");
  const candidate = origin || referer;
  if (!candidate) return false;
  try {
    const host = new URL(candidate).hostname.toLowerCase();
    return host === "doctorfpl.com" || host === "www.doctorfpl.com";
  } catch {
    return false;
  }
}

type ClientErrorBody = {
  name?: unknown;
  message?: unknown;
  stack?: unknown;
  url?: unknown;
  source?: unknown;
  digest?: unknown;
  locale?: unknown;
};

/**
 * First-party same-origin client error relay (`doctorfpl.com/api/monitoring/report`).
 * Browser crashes forward through Hetzner to Sentry (EU Germany) so neither
 * adblockers (e.g. Brave Shields) nor regional ISPs drop real user bug reports.
 */
export async function POST(request: NextRequest) {
  if (!isAllowedOrigin(request)) {
    return NextResponse.json({ ok: false }, { status: 403 });
  }

  const ip = clientIp(request) ?? "anonymous";
  if (isRateLimited(ip)) {
    return NextResponse.json({ ok: true, throttled: true }, { status: 202 });
  }

  const rawText = await request.text().catch(() => "");
  if (!rawText || rawText.length > MAX_BODY_BYTES) {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  let parsed: ClientErrorBody;
  try {
    parsed = JSON.parse(rawText) as ClientErrorBody;
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  const message =
    typeof parsed.message === "string" ? parsed.message.trim() : "";
  if (!message) {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  const name =
    typeof parsed.name === "string" && parsed.name.trim()
      ? parsed.name.trim()
      : "Error";
  const stack = typeof parsed.stack === "string" ? parsed.stack : undefined;
  const url =
    typeof parsed.url === "string"
      ? parsed.url
      : request.headers.get("referer") ?? undefined;
  const source =
    typeof parsed.source === "string" && parsed.source.trim()
      ? parsed.source.trim().slice(0, 48)
      : "client_error";
  const digest =
    typeof parsed.digest === "string" ? parsed.digest.trim() : undefined;
  const locale =
    typeof parsed.locale === "string" ? parsed.locale.trim() : undefined;

  let skipTelegram = false;
  try {
    const redis = getRedis();
    if (redis) {
      const sigHash = createHash("sha1")
        .update(`${source}:${name}:${message.slice(0, 120)}`)
        .digest("hex")
        .slice(0, 16);
      const claimed = await redis.set(`sentry:tg:${sigHash}`, "1", {
        ex: 1800,
        nx: true,
      });
      if (!claimed) skipTelegram = true;
    }
  } catch {
    // Fallback cleanly to per-worker in-memory cooldown inside sentry-server.ts
  }

  await sendErrorToSentry({
    name,
    message,
    stack,
    platform: "javascript",
    source,
    url,
    method: "GET",
    userAgent: request.headers.get("user-agent") ?? undefined,
    locale,
    digest,
    skipTelegram,
  });

  return NextResponse.json({ ok: true }, { status: 202 });
}
