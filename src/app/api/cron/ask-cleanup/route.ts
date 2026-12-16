import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/app/api/cron/auth";
import { pruneExpiredAskThreads } from "@/server/services/ask-threads";

export const dynamic = "force-dynamic";

async function handleCleanup(request: Request) {
  if (!isCronAuthorized(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  try {
    const result = await pruneExpiredAskThreads();
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    console.error("[cron/ask-cleanup] failed", error);
    return NextResponse.json({ error: "cleanup_failed" }, { status: 500 });
  }
}

export async function GET(request: Request) {
  return handleCleanup(request);
}

export async function POST(request: Request) {
  return handleCleanup(request);
}
