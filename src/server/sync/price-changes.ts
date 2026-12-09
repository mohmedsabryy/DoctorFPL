import { prisma } from "@/lib/prisma";
import { runInWaves } from "./waves";

export type DetectedPriceChangeInput = {
  playerId: number;
  oldCost: number;
  newCost: number;
};

/**
 * Records genuine nightly £0.1m+ price movements detected between our Postgres
 * `players` mirror and a fresher official FPL `bootstrap-static` payload.
 *
 * Uses UTC `YYYY-MM-DD` (`@@unique([playerId, changeDate])`) because official
 * FPL price changes execute at `00:00:00Z` daily, ensuring idempotency even if
 * multiple cron or SWR refreshes run during the day.
 */
export async function recordDetectedPriceChanges(
  changes: ReadonlyArray<DetectedPriceChangeInput>,
  gameweekId: number | null,
  recordedAt = new Date()
): Promise<number> {
  const valid = changes.filter(
    (c) =>
      Number.isInteger(c.playerId) &&
      c.playerId > 0 &&
      Number.isInteger(c.oldCost) &&
      Number.isInteger(c.newCost) &&
      c.oldCost > 0 &&
      c.newCost > 0 &&
      c.oldCost !== c.newCost
  );
  if (valid.length === 0) return 0;

  const changeDate = recordedAt.toISOString().slice(0, 10);

  await runInWaves(valid, 40, (item) => {
    const delta = item.newCost - item.oldCost;
    return prisma.priceChangeEvent.upsert({
      where: {
        playerId_changeDate: {
          playerId: item.playerId,
          changeDate,
        },
      },
      create: {
        playerId: item.playerId,
        gameweekId,
        changeDate,
        oldCost: item.oldCost,
        newCost: item.newCost,
        delta,
        recordedAt,
      },
      update: {
        newCost: item.newCost,
        delta: item.newCost - item.oldCost,
        gameweekId,
        recordedAt,
      },
      select: { id: true },
    });
  });

  return valid.length;
}
