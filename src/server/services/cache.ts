import { revalidatePath, revalidateTag, unstable_cache } from "next/cache";

/**
 * The caching wrapper every Phase 2 read service goes through.
 *
 * Route-level `revalidate` cannot protect these pages: reading `searchParams`
 * makes a route dynamic, and the reads come from Prisma, not `fetch`, so
 * Next's fetch cache never sees them. The cache therefore lives here, keyed by
 * the function's arguments (Next serialises them into the cache key) and
 * invalidated by tag from the cron routes after a successful sync: bootstrap
 * and fixtures call `revalidateTag` on success; `player-pages` stays Gate 5.
 *
 * The raw `query*` functions each service exports alongside its cached wrapper
 * exist because `unstable_cache` requires a Next request context: verified
 * against next/cache, calling it from a plain tsx script throws
 * "Invariant: incrementalCache missing". Check scripts test the raw queries;
 * the HTTP assertions cover the wired path.
 */

export const TAGS = {
  /** Written by the bootstrap job: players, teams, gameweeks, statuses. */
  bootstrap: "bootstrap",
  /** Written by the fixtures job: fixture rows and difficulty. */
  fixtures: "fixtures",
  /** Written by the element-summary job: per-player history pages. */
  playerPages: "player-pages",
  /** Written by admin content mutations: articles, leaks, press conferences, tips. */
  content: "content",
  /** Written by admin social/Telegram settings mutations. */
  social: "social",
  /** Written by exclusive teams admin mutations & post-deadline syncs. */
  exclusiveTeams: "exclusive-teams",
  /** Written by Ask Doctor custom Q&A admin mutations. */
  askFaqs: "ask-faqs",
  /** Written by Homepage Studio admin configuration mutations. */
  homepage: "homepage",
} as const;

export type CacheTag = (typeof TAGS)[keyof typeof TAGS];

const MULTI_WORKER_PORTS = [3000, 3001, 3002, 3003] as const;

/**
 * Invalidates Next.js `unstable_cache` tags (and optional paths) on BOTH the
 * current Node worker AND every sibling loopback worker (`3000..3003`) in
 * production multi-worker Hetzner deployments, preventing split-brain stale
 * caches after crons or Admin mutations.
 */
export function revalidateTagAllWorkers(
  tagOrTags: CacheTag | readonly CacheTag[],
  options?: { paths?: readonly string[] }
): void {
  const tags = Array.isArray(tagOrTags) ? [...tagOrTags] : [tagOrTags];
  const paths = options?.paths ? [...options.paths] : [];

  for (const tag of tags) {
    try {
      revalidateTag(tag);
    } catch {
      // Non-request contexts (CLI scripts) safely ignore revalidateTag.
    }
  }
  for (const path of paths) {
    try {
      revalidatePath(path);
    } catch {
      // Safe outside request context.
    }
  }

  if (process.env.NODE_ENV !== "production") return;
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return;

  const selfPort = Number.parseInt(process.env.PORT ?? "", 10);
  const siblingPorts = MULTI_WORKER_PORTS.filter((p) => p !== selfPort);
  if (siblingPorts.length === 0) return;

  const body = JSON.stringify({ tags, paths });
  void Promise.allSettled(
    siblingPorts.map((port) =>
      fetch(`http://127.0.0.1:${port}/api/internal/revalidate`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          // i18n-exempt: internal loopback auth header
          Authorization: `Bearer ${secret}`,
        },
        body,
        signal: AbortSignal.timeout(1500),
        cache: "no-store",
      }).catch(() => null)
    )
  );
}

export function cachedRead<TArgs extends unknown[], TResult>(
  read: (...args: TArgs) => Promise<TResult>,
  keyParts: string[],
  options: { revalidate: number; tags: string[] }
): (...args: TArgs) => Promise<TResult> {
  return unstable_cache(read, keyParts, options);
}
