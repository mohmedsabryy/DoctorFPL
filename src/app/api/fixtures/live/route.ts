import { NextResponse } from "next/server";
import { clientIp } from "@/lib/client-ip";
import { allowPublicRead } from "@/lib/rate-limit";
import { getCachedFixtures, getLiveEvent } from "@/server/services/fpl-data";
import { playerIndexForTeams } from "@/server/services/players";

export const dynamic = "force-dynamic";

/**
 * The live panel's data source — the first public API route.
 *
 * It composes three already-cached pieces: the live payload (Redis → snapshot),
 * the fixtures payload that carries the scoreline (re-warmed every 30s by the
 * live job inside match windows) and a compact player index for the teams in
 * that gameweek. Nothing here calls the FPL API — a user request must never be
 * the reason the unofficial API is hit.
 *
 * Rate-limited per client IP (docs/02b §9). When no IP header exists the limit
 * is skipped rather than shared — see src/lib/client-ip.ts.
 */

type ErrorCode = "BAD_REQUEST" | "RATE_LIMITED";

function errorResponse(
  code: ErrorCode,
  message: string,
  status: number,
  headers?: HeadersInit
) {
  return NextResponse.json(
    {
      error: { code, message, details: null },
      meta: { updatedAt: null, stale: true, source: "none" },
    },
    { status, headers }
  );
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const rawGameweek = url.searchParams.get("gw");
  const gameweek = rawGameweek === null ? Number.NaN : Number(rawGameweek);

  if (!Number.isInteger(gameweek) || gameweek <= 0) {
    return errorResponse(
      "BAD_REQUEST",
      "gw must be a positive integer",
      400
    );
  }

  const ip = clientIp(request);
  if (ip && !(await allowPublicRead(ip))) {
    // API error-envelope message (docs/02b §2) — the widget shows its own
    // dictionary copy instead.
    // i18n-exempt: machine-facing error envelope, never rendered in UI.
    return errorResponse("RATE_LIMITED", "Too many requests", 429, {
      "Retry-After": String(60),
    });
  }

  const [live, fixtures] = await Promise.all([
    getLiveEvent(gameweek),
    getCachedFixtures(gameweek),
  ]);

  const teamIds = [
    ...new Set((fixtures.data ?? []).flatMap((f) => [f.team_h, f.team_a])),
  ];
  const players = await playerIndexForTeams(teamIds);

  return NextResponse.json({
    data: {
      live: live.data,
      fixtures: fixtures.data ?? [],
      players: players.data ?? [],
    },
    meta: live.meta,
  });
}
