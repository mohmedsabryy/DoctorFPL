import { NextResponse } from "next/server";
import { revalidateTagAllWorkers, TAGS } from "@/server/services/cache";
import { pruneExpiredAskThreads } from "@/server/services/ask-threads";
import { checkAndDispatchDoctorNotes } from "@/server/services/doctor-notes-dispatch";
import { callReloadOptimizer } from "@/server/services/optimizer-client";
import { syncBootstrap } from "@/server/sync/bootstrap";
import { syncAllExclusiveStars } from "@/server/sync/exclusive-teams";
import { runSyncJob } from "@/server/sync/runner";
import { isCronAuthorized } from "../auth";

export const dynamic = "force-dynamic";

/**
 * Neon-bound writes measured 65-90s, so the function needs a ceiling above
 * that (Vercel clamps this to the plan's maximum — see the deploy checklist).
 */
export const maxDuration = 300;

export async function GET(request: Request) {
  if (!isCronAuthorized(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  try {
    const summary = await runSyncJob("bootstrap", syncBootstrap);
    if (summary.status === "SUCCESS") {
      revalidateTagAllWorkers([TAGS.bootstrap, TAGS.homepage]);
      await callReloadOptimizer().catch(() => null);
    }
    const notesSummary = await checkAndDispatchDoctorNotes().catch((err) => ({
      ok: false,
      error: err instanceof Error ? err.message : "notes_error",
    }));
    const exclusiveSummary = await syncAllExclusiveStars().catch(() => ({
      ok: false,
      skipped: true,
      reason: "exclusive_sync_error",
    }));
    const askCleanupSummary = await pruneExpiredAskThreads().catch(() => ({
      deletedThreads: 0,
      skipped: true,
    }));
    return NextResponse.json(
      {
        ok: summary.status !== "FAILED",
        summary,
        doctorNotes: notesSummary,
        exclusiveTeams: exclusiveSummary,
        askCleanup: askCleanupSummary,
      },
      { status: summary.status === "FAILED" ? 500 : 200 }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown error";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
