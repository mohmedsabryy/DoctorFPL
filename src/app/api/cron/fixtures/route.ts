import { NextResponse } from "next/server";
import { revalidateTagAllWorkers, TAGS } from "@/server/services/cache";
import { syncFixtures } from "@/server/sync/fixtures";
import { runSyncJob } from "@/server/sync/runner";
import { isCronAuthorized } from "../auth";

export const dynamic = "force-dynamic";

/**
 * Neon-bound writes measured 16-34s; same ceiling rationale as the bootstrap
 * route (Vercel clamps this to the plan's maximum).
 */
export const maxDuration = 300;

export async function GET(request: Request) {
  if (!isCronAuthorized(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  try {
    const summary = await runSyncJob("fixtures", syncFixtures);
    if (summary.status === "SUCCESS") {
      revalidateTagAllWorkers([TAGS.fixtures, TAGS.homepage]);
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
