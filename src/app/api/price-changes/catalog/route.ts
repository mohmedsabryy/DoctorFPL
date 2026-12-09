import { NextResponse } from "next/server";
import { clientIp } from "@/lib/client-ip";
import { allowPublicRead } from "@/lib/rate-limit";
import { getPlayerBoard } from "@/server/services/players";

export const revalidate = 1800;

/**
 * Lazy-loaded catalog endpoint so `/price-changes` stays ultra-lean on initial
 * SSR while opening full `PlayerDialog` dossiers and `PlayerCompareDialog`
 * head-to-head radar comparisons on demand.
 */
export async function GET(request: Request) {
  const ip = clientIp(request);
  if (ip && !(await allowPublicRead(ip))) {
    return NextResponse.json(
      // i18n-exempt: machine API error
      { error: { code: "RATE_LIMITED", message: "too many requests" } },
      { status: 429, headers: { "Retry-After": "60" } }
    );
  }

  const url = new URL(request.url);
  const rawPlayerId = url.searchParams.get("playerId");
  const board = await getPlayerBoard();
  const rows = board.data ?? [];

  if (rawPlayerId && /^\d+$/.test(rawPlayerId)) {
    const targetId = Number(rawPlayerId);
    const player = rows.find((p) => p.id === targetId) ?? null;
    if (!player) {
      return NextResponse.json(
        // i18n-exempt: machine API error
        { error: { code: "NOT_FOUND", message: "player not found" } },
        { status: 404 }
      );
    }
    return NextResponse.json(
      { data: player },
      {
        headers: {
          "Cache-Control": "public, s-maxage=1800, stale-while-revalidate=3600",
        },
      }
    );
  }

  return NextResponse.json(
    { data: rows },
    {
      headers: {
        "Cache-Control": "public, s-maxage=1800, stale-while-revalidate=3600",
      },
    }
  );
}
