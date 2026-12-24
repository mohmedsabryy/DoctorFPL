import { revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import { invalidateAskDatasetL1Cache } from "@/server/services/ask-tools";
import { TAGS } from "@/server/services/cache";
import { syncMarketOddsAndElo } from "@/server/sync/odds";
import { runSyncJob } from "@/server/sync/runner";
import { isCronAuthorized } from "../auth";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * Deadline-driven Market Odds + ClubElo sync cron (`/api/cron/odds`).
 * Safe to invoke every 2 hours via QStash/Vercel Cron: the Dynamic Pacing Governor
 * turns out-of-window invocations into instant 0-credit no-ops.
 */
export async function GET(request: Request) {
  if (!isCronAuthorized(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  try {
    const url = new URL(request.url);
    const forceMatch = url.searchParams.get("forceMatch") === "1";
    const includeAssists = url.searchParams.get("includeAssists") === "1";
    const forcePropsGwRaw = url.searchParams.get("forcePropsGw");
    const forcePropsGwId =
      forcePropsGwRaw && /^\d+$/.test(forcePropsGwRaw)
        ? Number(forcePropsGwRaw)
        : null;

    const summary = await runSyncJob("odds", () =>
      syncMarketOddsAndElo({ forceMatch, forcePropsGwId, includeAssists })
    );

    if (
      summary.status === "SUCCESS" &&
      ((summary.counts.matchFixturesUpdated ?? 0) > 0 ||
        (summary.counts.propPlayersUpdated ?? 0) > 0 ||
        (summary.counts.eloClubs ?? 0) > 0)
    ) {
      revalidateTag(TAGS.fixtures);
      revalidateTag(TAGS.bootstrap);
      invalidateAskDatasetL1Cache();
    }

    return NextResponse.json(
      { ok: summary.status !== "FAILED", summary },
      { status: summary.status === "FAILED" ? 500 : 200 }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown error";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
