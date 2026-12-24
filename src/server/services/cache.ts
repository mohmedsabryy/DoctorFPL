import { unstable_cache } from "next/cache";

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

export function cachedRead<TArgs extends unknown[], TResult>(
  read: (...args: TArgs) => Promise<TResult>,
  keyParts: string[],
  options: { revalidate: number; tags: string[] }
): (...args: TArgs) => Promise<TResult> {
  return unstable_cache(read, keyParts, options);
}
