import { NextResponse } from "next/server";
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
    const first = await runLiveJob();

    if (first.status === "SKIPPED") {
      return NextResponse.json({ ok: true, polls: 1, summary: first });
    }
    if (first.status === "FAILED") {
      return NextResponse.json(
        { ok: false, polls: 1, summary: first },
        { status: 500 }
      );
    }

    await sleep(SECOND_POLL_DELAY_MS);
    const second = await runLiveJob();

    return NextResponse.json(
      { ok: second.status !== "FAILED", polls: 2, summary: second },
      { status: second.status === "FAILED" ? 500 : 200 }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown error";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
