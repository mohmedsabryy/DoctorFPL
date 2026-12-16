import { NextResponse } from "next/server";
import { getExclusiveStarGwView } from "@/server/services/exclusive-teams";

export const dynamic = "force-dynamic";

/**
 * Public read-only Gameweek switcher endpoint for Exclusive Star teams.
 *
 * SECURITY:
 * - Lookup strictly by public `slug` (never numeric manager IDs).
 * - Returns strictly `ExclusiveStarGwView` (zero secret manager IDs, zero raw
 *   FPL team/manager name, and Privacy-Shielded `overallRank` = null when enabled).
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ slug: string }> }
) {
  const { slug } = await context.params;
  if (!slug || slug.length > 80) {
    return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
  }

  const url = new URL(request.url);
  const rawGw = url.searchParams.get("gw");
  const gwId = rawGw ? Number.parseInt(rawGw, 10) : NaN;
  if (!Number.isInteger(gwId) || gwId < 1 || gwId > 38) {
    return NextResponse.json(
      { ok: false, error: "invalid_gw" },
      { status: 400 }
    );
  }

  try {
    const data = await getExclusiveStarGwView(slug, gwId);
    if (!data) {
      return NextResponse.json(
        { ok: false, error: "not_found" },
        { status: 404 }
      );
    }

    const cacheHeader = data.isFinalized
      ? "public, s-maxage=3600, stale-while-revalidate=86400"
      : "public, s-maxage=30, stale-while-revalidate=60";

    return NextResponse.json(
      { ok: true, data },
      {
        status: 200,
        headers: {
          "Cache-Control": cacheHeader,
        },
      }
    );
  } catch {
    return NextResponse.json(
      { ok: false, error: "unavailable" },
      { status: 500 }
    );
  }
}
