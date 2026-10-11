import { revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import { TAGS } from "@/server/services/cache";
import { syncBootstrap } from "@/server/sync/bootstrap";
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
    if (summary.status === "SUCCESS") revalidateTag(TAGS.bootstrap);
    return NextResponse.json(
      { ok: summary.status !== "FAILED", summary },
      { status: summary.status === "FAILED" ? 500 : 200 }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown error";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
