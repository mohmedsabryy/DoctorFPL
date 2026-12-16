import { NextResponse } from "next/server";
import { syncAllExclusiveStars } from "@/server/sync/exclusive-teams";
import { isCronAuthorized } from "../auth";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Automated post-deadline & finalization sync for Exclusive Teams (`/api/cron/exclusive-teams`).
 * Strictly server-side; never exposes any `fplManagerId` in responses or logs.
 */
export async function GET(request: Request) {
  if (!isCronAuthorized(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const url = new URL(request.url);
  const force = url.searchParams.get("force") === "1";

  try {
    const summary = await syncAllExclusiveStars({ force });
    return NextResponse.json(summary, { status: summary.ok ? 200 : 500 });
  } catch {
    return NextResponse.json(
      { ok: false, error: "sync_failed" },
      { status: 500 }
    );
  }
}
