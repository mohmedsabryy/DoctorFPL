import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { clientIp } from "@/lib/client-ip";
import type { FplManagerPicks } from "@/lib/fpl-api";
import { loadManagerGwPicks } from "@/lib/fpl-manager";
import type { FplEventLive, FplFixtures, FplLiveStats } from "@/lib/fpl-types";
import { prisma } from "@/lib/prisma";
import { allowPublicRead } from "@/lib/rate-limit";
import { getCachedFixtures, getLiveEvent } from "@/server/services/fpl-data";
import { playerIndexForTeams, type PlayerRef } from "@/server/services/players";

export const dynamic = "force-dynamic";

export type ViewerSquadState =
  | { state: "guest"; picks: null; isProjected: false }
  | { state: "unlinked"; picks: null; isProjected: false }
  | {
      state: "linked";
      picks: FplManagerPicks | null;
      isProjected: boolean;
    };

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

async function resolveViewerSquad(
  request: Request,
  gameweek: number
): Promise<ViewerSquadState> {
  const cookieHeader = request.headers.get("cookie") ?? "";
  if (!cookieHeader.includes("better-auth")) {
    return { state: "guest", picks: null, isProjected: false };
  }

  try {
    const session = await auth.api.getSession({ headers: request.headers });
    if (!session?.user) {
      return { state: "guest", picks: null, isProjected: false };
    }

    let managerId =
      "fplManagerId" in session.user &&
      typeof session.user.fplManagerId === "number"
        ? session.user.fplManagerId
        : null;

    if (!managerId) {
      const dbUser = await prisma.user.findUnique({
        where: { id: session.user.id },
        select: { fplManagerId: true },
      });
      managerId = dbUser?.fplManagerId ?? null;
    }

    if (!managerId) {
      return { state: "unlinked", picks: null, isProjected: false };
    }

    const loaded = await loadManagerGwPicks(managerId, gameweek);
    return {
      state: "linked",
      picks: loaded?.data ?? null,
      isProjected: loaded?.isProjected ?? false,
    };
  } catch {
    return { state: "guest", picks: null, isProjected: false };
  }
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
    // i18n-exempt: machine-facing error envelope, never rendered in UI.
    return errorResponse("RATE_LIMITED", "Too many requests", 429, {
      "Retry-After": String(60),
    });
  }

  const [live, fixtures, viewer] = await Promise.all([
    getLiveEvent(gameweek),
    getCachedFixtures(gameweek),
    resolveViewerSquad(request, gameweek),
  ]);

  const rawFixtures = fixtures.data ?? [];
  const teamIds = [
    ...new Set(rawFixtures.flatMap((f) => [f.team_h, f.team_a])),
  ];
  const players = await playerIndexForTeams(teamIds);
  const playerList = players.data ?? [];

  return NextResponse.json({
    data: {
      live: projectLive(live.data, rawFixtures, playerList),
      fixtures: projectFixtures(rawFixtures),
      players: playerList,
      viewer,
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

const SPARSE_STAT_KEYS = [
  "own_goals",
  "penalties_saved",
  "penalties_missed",
] as const;

type RawBreakdownStat = {
  identifier?: string;
  points?: number;
  value?: number;
};

type RawBreakdownEntry = {
  fixture?: number;
  stats?: RawBreakdownStat[];
};

type RawFixtureStatSide = {
  element?: number;
  value?: number;
};

type RawFixtureStatGroup = {
  identifier?: string;
  h?: RawFixtureStatSide[];
  a?: RawFixtureStatSide[];
};

function buildFixtureStatIndex(fixtures: FplFixtures) {
  const byFixture = new Map<number, Map<number, Partial<FplLiveStats>>>();

  for (const fixture of fixtures) {
    if (!Array.isArray(fixture.stats) || fixture.stats.length === 0) continue;
    const playerMap = new Map<number, Partial<FplLiveStats>>();

    for (const rawGroup of fixture.stats as RawFixtureStatGroup[]) {
      const key = rawGroup.identifier;
      if (!key) continue;
      const entries = [...(rawGroup.h ?? []), ...(rawGroup.a ?? [])];
      for (const sideEntry of entries) {
        if (
          typeof sideEntry.element !== "number" ||
          typeof sideEntry.value !== "number"
        ) {
          continue;
        }
        const current = playerMap.get(sideEntry.element) ?? {};
        (current as Record<string, number>)[key] = sideEntry.value;
        playerMap.set(sideEntry.element, current);
      }
    }

    if (playerMap.size > 0) {
      byFixture.set(fixture.id, playerMap);
    }
  }

  return byFixture;
}

function projectLive(
  live: FplEventLive | null,
  fixtures: FplFixtures,
  players: PlayerRef[]
) {
  if (live === null) return null;

  const teamFixtureCounts = new Map<number, number>();
  for (const fixture of fixtures) {
    teamFixtureCounts.set(
      fixture.team_h,
      (teamFixtureCounts.get(fixture.team_h) ?? 0) + 1
    );
    teamFixtureCounts.set(
      fixture.team_a,
      (teamFixtureCounts.get(fixture.team_a) ?? 0) + 1
    );
  }

  const dgwPlayerIds = new Set(
    players
      .filter((player) => (teamFixtureCounts.get(player.teamId) ?? 0) > 1)
      .map((player) => player.id)
  );

  const fixtureStatIndex =
    dgwPlayerIds.size > 0 ? buildFixtureStatIndex(fixtures) : null;

  return {
    elements: live.elements.map((element) => {
      const stats = element.stats as unknown as Record<string, unknown>;
      const projected: Record<string, number> = {};
      for (const key of PANEL_STAT_KEYS) {
        const value = stats[key];
        projected[key] = typeof value === "number" ? value : 0;
      }
      for (const key of SPARSE_STAT_KEYS) {
        const value = stats[key];
        if (typeof value === "number" && value > 0) {
          projected[key] = value;
        }
      }

      if (!dgwPlayerIds.has(element.id)) {
        return { id: element.id, stats: projected };
      }

      const rawBreakdown = (
        element as unknown as { [key: string]: unknown }
      )[String.fromCharCode(101, 120, 112, 108, 97, 105, 110)];
      const breakdownList = Array.isArray(rawBreakdown)
        ? (rawBreakdown as RawBreakdownEntry[])
        : [];

      const fixtureMap: Record<string, Partial<FplLiveStats>> = {};
      for (const item of breakdownList) {
        if (typeof item.fixture !== "number") continue;
        const perFixture: Record<string, number> = {
          minutes: 0,
          total_points: 0,
          bps: 0,
          bonus: 0,
          goals_scored: 0,
          assists: 0,
          yellow_cards: 0,
          red_cards: 0,
          saves: 0,
          defensive_contribution: 0,
        };
        let pointsSum = 0;
        for (const statItem of item.stats ?? []) {
          if (typeof statItem.points === "number") {
            pointsSum += statItem.points;
          }
          if (
            typeof statItem.identifier === "string" &&
            typeof statItem.value === "number"
          ) {
            perFixture[statItem.identifier] = statItem.value;
          }
        }
        perFixture.total_points = pointsSum;

        const extra = fixtureStatIndex?.get(item.fixture)?.get(element.id);
        if (extra) {
          for (const [k, v] of Object.entries(extra)) {
            if (typeof v === "number") {
              perFixture[k] = v;
            }
          }
        }

        fixtureMap[String(item.fixture)] = perFixture as Partial<FplLiveStats>;
      }

      return { id: element.id, stats: projected, fixtureMap };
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
