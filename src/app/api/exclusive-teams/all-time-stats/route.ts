import { NextResponse } from "next/server";
import { getAllTimeStatsSnapshot } from "@/server/services/exclusive-teams";

export const dynamic = "force-dynamic";

/**
 * Public read-only aggregate stats endpoint for All-Time Managers (`/exclusive-teams/all-time`).
 * Supports `?gw=1..38` (Selected Gameweek stats) or `?mode=season` (Full Season stats).
 *
 * SECURITY: Purely aggregated player/chip percentages — zero secret manager IDs.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const modeParam = url.searchParams.get("mode");
  const rawGw = url.searchParams.get("gw");

  if (modeParam === "season") {
    const data = await getAllTimeStatsSnapshot("season", null);
    if (!data) {
      return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
    }
    return NextResponse.json(
      { ok: true, data },
      {
        status: 200,
        headers: {
          "Cache-Control": "public, s-maxage=300, stale-while-revalidate=1800",
        },
      }
    );
  }

  const gwId = rawGw ? Number.parseInt(rawGw, 10) : NaN;
  if (!Number.isInteger(gwId) || gwId < 1 || gwId > 38) {
    return NextResponse.json(
      { ok: false, error: "invalid_gw" },
      { status: 400 }
    );
  }

  const data = await getAllTimeStatsSnapshot("gw", gwId);
  if (!data) {
    return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
  }

  return NextResponse.json(
    { ok: true, data },
    {
      status: 200,
      headers: {
        "Cache-Control": "public, s-maxage=300, stale-while-revalidate=1800",
      },
    }
  );
}
