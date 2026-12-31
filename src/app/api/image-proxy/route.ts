import { NextResponse, type NextRequest } from "next/server";

export const runtime = "nodejs";

/**
 * Strict allowlist preventing SSRF: only official Premier League player
 * cutouts, club badges, kits, and flagcdn country flags used by Canvas2D PNG
 * exporters may be proxied same-origin.
 */
const ALLOWED_PATTERNS: readonly RegExp[] = [
  /^https:\/\/resources\.premierleague\.com\/premierleague\d*\/(?:photos\/players|badges|shirts)\/[a-zA-Z0-9/_.-]+\.(?:png|webp|svg)$/i,
  /^https:\/\/flagcdn\.com\/w(?:40|80)\/[a-z]{2}(?:-[a-z]{2,3})?\.png$/i,
  /^https:\/\/(?:cdn\.doctorfpl\.com|[a-z0-9.-]+\.r2\.dev)\/media\/avatars\/[a-zA-Z0-9/_.-]+\.(?:png|webp|jpe?g|avif)$/i,
  /^https:\/\/doctorfpl\.com\/r2\/media\/avatars\/[a-zA-Z0-9/_.-]+\.(?:png|webp|jpe?g|avif)$/i,
];

type CacheEntry = {
  bytes: ArrayBuffer;
  contentType: string;
  expiresAt: number;
};

const MAX_CACHE_ENTRIES = 180;
const CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const UPSTREAM_TIMEOUT_MS = 7000;

const byteCache = new Map<string, CacheEntry>();

function isAllowedImageUrl(raw: string): boolean {
  if (!raw || raw.length > 320 || raw.includes("..")) return false;
  return ALLOWED_PATTERNS.some((re) => re.test(raw));
}

function getCached(url: string): CacheEntry | null {
  const entry = byteCache.get(url);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    byteCache.delete(url);
    return null;
  }
  // Refresh LRU order
  byteCache.delete(url);
  byteCache.set(url, entry);
  return entry;
}

function setCached(url: string, bytes: ArrayBuffer, contentType: string) {
  if (byteCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = byteCache.keys().next().value;
    if (oldestKey) byteCache.delete(oldestKey);
  }
  byteCache.set(url, {
    bytes,
    contentType,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });
}

function imageResponse(bytes: ArrayBuffer, contentType: string) {
  return new NextResponse(bytes, {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Cache-Control": "public, max-age=604800, s-maxage=604800, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function GET(request: NextRequest) {
  const target = request.nextUrl.searchParams.get("url")?.trim() ?? "";
  if (!isAllowedImageUrl(target)) {
    return NextResponse.json({ error: "invalid_image_url" }, { status: 400 });
  }

  const cached = getCached(target);
  if (cached) {
    return imageResponse(cached.bytes, cached.contentType);
  }

  try {
    const upstream = await fetch(target, {
      redirect: "error",
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      headers: {
        Accept: "image/png,image/webp,image/svg+xml,image/*;q=0.8",
      },
    });

    if (!upstream.ok) {
      return new NextResponse(null, {
        status: upstream.status === 404 ? 404 : 502,
        headers: {
          "Cache-Control": "public, max-age=300",
        },
      });
    }

    const rawType = upstream.headers.get("content-type")?.split(";")[0]?.trim() ?? "";
    const contentType = rawType.startsWith("image/") ? rawType : "image/png";
    const bytes = await upstream.arrayBuffer();

    if (bytes.byteLength === 0 || bytes.byteLength > 4 * 1024 * 1024) {
      return new NextResponse(null, { status: 502 });
    }

    setCached(target, bytes, contentType);
    return imageResponse(bytes, contentType);
  } catch {
    return new NextResponse(null, { status: 504 });
  }
}
