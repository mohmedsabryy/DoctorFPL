import { NextResponse } from "next/server";
import { checkAndDispatchDeadlineReminders } from "@/server/services/social-notifications";
import { runLiveJob } from "@/server/sync/live";
import { isCronAuthorized } from "../auth";

export const dynamic = "force-dynamic";

/**
 * QStash triggers this every minute. QStash schedules max out at 1-minute
 * resolution, so 30-second freshness comes from polling twice per trigger:
 * poll, wait 30s, poll — which fits inside the 60s function ceiling.
 */
export const maxDuration = 60;

const SECOND_POLL_DELAY_MS = 30_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function GET(request: Request) {
  if (!isCronAuthorized(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  try {
    // Ultra-fast Redis-throttled deadline check (every 2 mins, 0 DB queries
    // outside the 24.5h pre-deadline window) for exact T10M / T30M precision.
    const deadlinePromise = checkAndDispatchDeadlineReminders({
      throttleSeconds: 110,
    }).catch(() => null);

    const first = await runLiveJob();

    if (first.status === "SKIPPED") {
      await deadlinePromise;
      return NextResponse.json({ ok: true, polls: 1, summary: first });
    }

    // A failed first poll still gets the second attempt: the dual poll IS the
    // retry window, and one CDN rejection must not skip it. Only when both
    // polls fail does the trigger report an error.
    await sleep(SECOND_POLL_DELAY_MS);
    const second = await runLiveJob();
    await deadlinePromise;

    return NextResponse.json(
      { ok: second.status !== "FAILED", polls: 2, summary: second },
      { status: second.status === "FAILED" ? 500 : 200 }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown error";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
