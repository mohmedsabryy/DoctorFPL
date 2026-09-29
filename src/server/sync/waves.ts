/**
 * Runs `write` over `items` in waves of `size` concurrent operations.
 *
 * Why not one `$transaction` per chunk: Neon's per-statement round-trip from
 * this region is ~300ms, so a 100-statement sequential transaction takes ~35s
 * and a full bootstrap measured 3.8 minutes — unusable on a 15-minute
 * schedule. The upserts are idempotent and independent (FK order is handled by
 * the callers), so concurrent waves are safe. A failed run leaves a partial
 * mirror that the next run heals, which is exactly what the FAILED SyncRun row
 * is for.
 */
export async function runInWaves<T>(
  items: T[],
  size: number,
  write: (item: T) => Promise<unknown>
): Promise<void> {
  for (let start = 0; start < items.length; start += size) {
    await Promise.all(items.slice(start, start + size).map(write));
  }
}
