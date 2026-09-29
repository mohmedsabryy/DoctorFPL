import type { FplFetchResult } from "@/lib/fpl-api";

const RETRY_DELAY_MS = 2000;

/**
 * One retry for transient FPL failures.
 *
 * The unofficial CDN occasionally refuses a request during short bursts
 * (observed: three `unavailable` results across two sync-check runs, while
 * curl showed steady 200s minutes later). A single retry two seconds later
 * rides that out without hammering a genuinely down API — and the 15-minute
 * schedule remains the retry of last resort. `not_found` and `invalid_id` are
 * never retried: those are answers, not failures.
 */
export async function fetchWithRetry<T>(
  fetcher: () => Promise<FplFetchResult<T>>,
  attempts = 2
): Promise<FplFetchResult<T>> {
  let result = await fetcher();

  for (let attempt = 2; attempt <= attempts; attempt += 1) {
    if (result.ok || result.reason !== "unavailable") return result;
    await new Promise((resolve) =>
      setTimeout(resolve, RETRY_DELAY_MS * (attempt - 1))
    );
    result = await fetcher();
  }

  return result;
}
