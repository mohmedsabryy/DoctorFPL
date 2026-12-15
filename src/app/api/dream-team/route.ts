import { NextResponse, type NextRequest } from "next/server";
import type { DreamTeamMode } from "@/lib/dream-team-types";
import { loadDreamTeamBoard } from "@/server/services/dream-team";

export const dynamic = "force-dynamic";

/**
 * Zero-DB public endpoint serving official FPL Gameweek & Season Dream Teams.
 *
 * Query params:
 * - `?mode=overall` -> Official Season Dream Team (`/api/dream-team/`)
 * - `?gw=15`        -> Official Gameweek Team of the Week (`/api/dream-team/15/`)
 * - (default)       -> Latest played/active Gameweek Team of the Week
 */
export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const rawMode = searchParams.get("mode");
  const rawGw = searchParams.get("gw");

  const mode: DreamTeamMode = rawMode === "overall" ? "overall" : "gw";
  let gameweekId: number | null = null;
  if (mode === "gw" && rawGw) {
    const parsed = Number.parseInt(rawGw, 10);
    if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 38) {
      gameweekId = parsed;
    }
  }

  const data = await loadDreamTeamBoard({ mode, gameweekId });
  if (!data) {
    return NextResponse.json(
      { ok: false, error: "dream_team_unavailable" },
      { status: 503 }
    );
  }

  const cacheHeader =
    data.mode === "gw" && !data.isProvisional
      ? "public, s-maxage=3600, stale-while-revalidate=86400"
      : "public, s-maxage=45, stale-while-revalidate=120";

  return NextResponse.json(
    { ok: true, data },
    {
      headers: {
        "cache-control": cacheHeader,
      },
    }
  );
}
