import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getRedis } from "@/lib/redis";
import type { SyncJob } from "@/server/sync/runner";

export const dynamic = "force-dynamic";

/**
 * Operational health for the data layer: can we reach Postgres and Redis, and
 * when did each sync job last run and last succeed. Deliberately unauthenticated
 * (per the API contract) and uncached — a health endpoint that can lie is worse
 * than none. Returns 503 when Postgres is unreachable or Redis is erroring.
 */

const JOBS: SyncJob[] = ["bootstrap", "fixtures", "live"];

type JobHealth = {
  lastStatus: string | null;
  lastRunAt: string | null;
  lastSuccessAt: string | null;
};

async function jobHealth(job: SyncJob): Promise<JobHealth> {
  const [last, lastSuccess] = await Promise.all([
    prisma.syncRun.findFirst({
      where: { job },
      orderBy: { startedAt: "desc" },
      select: { status: true, startedAt: true },
    }),
    prisma.syncRun.findFirst({
      where: { job, status: "SUCCESS" },
      orderBy: { finishedAt: "desc" },
      select: { finishedAt: true },
    }),
  ]);

  return {
    lastStatus: last?.status ?? null,
    lastRunAt: last?.startedAt.toISOString() ?? null,
    lastSuccessAt: lastSuccess?.finishedAt?.toISOString() ?? null,
  };
}

export async function GET() {
  let postgres: "ok" | "error" = "ok";
  try {
    // i18n-exempt: SQL probe, never rendered.
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    postgres = "error";
  }

  const redis = getRedis();
  let redisStatus: "ok" | "unconfigured" | "error" = "unconfigured";
  if (redis) {
    redisStatus = "ok";
    try {
      await redis.ping();
    } catch {
      redisStatus = "error";
    }
  }

  let jobs: Record<string, JobHealth> = {};
  if (postgres === "ok") {
    const entries = await Promise.all(
      JOBS.map(async (job) => [job, await jobHealth(job)] as const)
    );
    jobs = Object.fromEntries(entries);
  }

  const ok = postgres === "ok" && redisStatus !== "error";
  return NextResponse.json(
    { ok, postgres, redis: redisStatus, jobs },
    { status: ok ? 200 : 503 }
  );
}
