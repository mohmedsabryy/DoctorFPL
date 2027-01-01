import { NextResponse } from "next/server";
import { runDeadlineLeakRadar } from "@/server/services/leak-radar";
import { isCronAuthorized } from "../auth";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Triple-Signal Deadline Leak Radar cron (`/api/cron/leak-radar`).
 * Runs safely every 5 minutes via Hetzner crontab:
 *  - Instant `<15ms` zero-credit no-op outside the 48h pre-deadline window.
 *  - Strictly read-only against `Expected Data` (`MARKET_ODDS_SNAPSHOT_KEY`).
 *  - Delivers high-signal alerts privately to `ADMIN_ERROR_TELEGRAM_CHAT_ID`.
 */
export async function GET(request: Request) {
  if (!isCronAuthorized(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  try {
    const url = new URL(request.url);
    const force = url.searchParams.get("force") === "1";
    const dryRun = url.searchParams.get("dryRun") === "1";
    const testMessage = url.searchParams.get("test") === "1";

    const summary = await runDeadlineLeakRadar({
      force,
      dryRun,
      testMessage,
    });

    return NextResponse.json({ ok: true, summary }, { status: 200 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown_error";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
