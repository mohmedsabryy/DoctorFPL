import { NextResponse } from "next/server";
import { checkAndDispatchDeadlineReminders } from "@/server/services/social-notifications";
import { isCronAuthorized } from "../auth";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Scheduled Gameweek Deadline Reminders Cron (`/api/cron/deadlines`).
 *
 * Uses a Redis-cached next-GW deadline schedule so out-of-window invocations
 * return in ~5ms with ZERO Postgres queries, and fires every user-chosen tier
 * (`T24H`, `T6H`, `T2H`, `T1H`, `T30M`, `T10M`) and public channel tier
 * strictly once per gameweek.
 */
export async function GET(request: Request) {
  if (!isCronAuthorized(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  try {
    const summary = await checkAndDispatchDeadlineReminders();
    return NextResponse.json(summary, { status: summary.ok ? 200 : 500 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown_error";
    console.error("[cron/deadlines] failed:", error);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
