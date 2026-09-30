import { NextResponse } from "next/server";
import { clientIp } from "@/lib/client-ip";
import type { FplEventLive, FplFixtures } from "@/lib/fpl-types";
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

  // Trimmed to what the match panel renders (30 Sep review): the raw live
  // event is ~562 KB (full stat objects + explain arrays), and the panel
  // reads ten stats per player and a handful of fixture fields. The caches
  // keep the full payloads; only this response is projected.
  return NextResponse.json({
    data: {
      live: projectLive(live.data),
      fixtures: projectFixtures(fixtures.data ?? []),
      players: players.data ?? [],
    },
    meta: live.meta,
  });
}

const PANEL_STAT_KEYS = [
  "minutes",
  "total_points",
  "bps",
  "bonus",
  "goals_scored",
  "assists",
  "yellow_cards",
  "red_cards",
  "saves",
  "defensive_contribution",
] as const;

function projectLive(live: FplEventLive | null) {
  if (live === null) return null;
  return {
    elements: live.elements.map((element) => {
      const stats = element.stats as unknown as Record<string, unknown>;
      const projected: Record<string, number> = {};
      for (const key of PANEL_STAT_KEYS) {
        const value = stats[key];
        projected[key] = typeof value === "number" ? value : 0;
      }
      return { id: element.id, stats: projected };
    }),
  };
}

function projectFixtures(fixtures: FplFixtures) {
  return fixtures.map((fixture) => ({
    id: fixture.id,
    event: fixture.event,
    kickoff_time: fixture.kickoff_time,
    team_h: fixture.team_h,
    team_a: fixture.team_a,
    team_h_score: fixture.team_h_score,
    team_a_score: fixture.team_a_score,
    started: fixture.started,
    finished: fixture.finished,
  }));
}
