import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getRedis } from "@/lib/redis";

export type SyncJob = "bootstrap" | "fixtures" | "live" | "odds";

export type SyncCounts = Record<string, number>;

export type SyncSummary =
  | { job: SyncJob; status: "SUCCESS"; counts: SyncCounts }
  | { job: SyncJob; status: "FAILED"; error: string }
  | { job: SyncJob; status: "SKIPPED"; reason: string };

const LOCK_TTL_SECONDS = 120;
const ERROR_MAX_LENGTH = 2000;

function describeError(error: unknown): string {
  const message =
    error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  return message.slice(0, ERROR_MAX_LENGTH);
}

/**
 * Single-flight guard.
 *
 * Two overlapping runs of the same job would double the FPL calls and race the
 * mirror; the loser is skipped, not queued — the next scheduled run covers it.
 * No Redis (local work) means no lock: a dev workstation never runs
 * overlapping crons, and the job must not require Redis to function.
 */
async function acquireLock(
  job: SyncJob
): Promise<(() => Promise<void>) | null> {
  const redis = getRedis();
  if (!redis) return async () => {};

  const key = `sync:lock:${job}`;
  try {
    const acquired = await redis.set(key, "1", {
      nx: true,
      ex: LOCK_TTL_SECONDS,
    });
    if (acquired === null) return null;
  } catch (error) {
    console.error(`[sync] lock ${job} failed, running without it`, error);
    return async () => {};
  }

  return async () => {
    try {
      await redis.del(key);
    } catch (error) {
      // The TTL releases the lock even when this delete fails.
      console.error(`[sync] unlock ${job} failed`, error);
    }
  };
}

/**
 * One SyncRun row per real run: RUNNING -> SUCCESS | FAILED. A skipped run
 * (lock held) records nothing — SyncRun is an operational signal, not noise.
 * Work failures are reported in the summary, never thrown: the cron route must
 * always be able to answer with a status.
 */
export async function runSyncJob(
  job: SyncJob,
  work: () => Promise<SyncCounts>
): Promise<SyncSummary> {
  const release = await acquireLock(job);
  if (!release) return { job, status: "SKIPPED", reason: "already running" };

  const run = await prisma.syncRun.create({
    data: { job },
    select: { id: true },
  });

  try {
    const counts = await work();
    await prisma.syncRun.update({
      where: { id: run.id },
      data: { status: "SUCCESS", finishedAt: new Date() },
      select: { id: true },
    });
    return { job, status: "SUCCESS", counts };
  } catch (error) {
    const message = describeError(error);
    await prisma.syncRun.update({
      where: { id: run.id },
      data: { status: "FAILED", finishedAt: new Date(), error: message },
      select: { id: true },
    });
    return { job, status: "FAILED", error: message };
  } finally {
    await release();
  }
}

/** Deletes everything beyond the newest `keep` rows matching `where`. */
export async function pruneSnapshots(
  where: Prisma.RawFplSnapshotWhereInput,
  keep: number
): Promise<number> {
  const stale = await prisma.rawFplSnapshot.findMany({
    where,
    orderBy: { fetchedAt: "desc" },
    skip: keep,
    select: { id: true },
  });
  if (stale.length === 0) return 0;

  const { count } = await prisma.rawFplSnapshot.deleteMany({
    where: { id: { in: stale.map((row) => row.id) } },
  });
  return count;
}
