import { after, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { clientIp } from "@/lib/client-ip";
import type { FplManagerPicks } from "@/lib/fpl-api";
import { loadManagerGwPicks } from "@/lib/fpl-manager";
import { prisma } from "@/lib/prisma";
import { allowPublicRead } from "@/lib/rate-limit";
import {
  getSmartLiveBundle,
  triggerBackgroundLiveRefresh,
} from "@/server/services/live-matchday";
import { playerIndexForTeams } from "@/server/services/players";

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

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, max-age=0",
} as const;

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
    { status, headers: { ...NO_STORE_HEADERS, ...headers } }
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
  const isLite = url.searchParams.get("lite") === "1";
  const forceFresh = url.searchParams.get("refresh") === "1";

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

  // Lite mode (25s background poll & manual score refresh): reads ONLY Redis
  // (`0` Postgres queries — skips auth session & static player index).
  if (isLite) {
    const { bundle, needsBackgroundRefresh } = await getSmartLiveBundle(
      gameweek,
      { forceFresh }
    );

    if (needsBackgroundRefresh) {
      after(async () => {
        await triggerBackgroundLiveRefresh(gameweek);
      });
    }

    return NextResponse.json(
      {
        data: {
          live: bundle.data?.live ?? null,
          fixtures: bundle.data?.fixtures ?? [],
        },
        meta: bundle.meta,
      },
      { headers: NO_STORE_HEADERS }
    );
  }

  // Initial mount / full hydrate: loads Redis live bundle + cached team players + viewer squad
  const [{ bundle, needsBackgroundRefresh }, viewer] = await Promise.all([
    getSmartLiveBundle(gameweek, { forceFresh }),
    resolveViewerSquad(request, gameweek),
  ]);

  if (needsBackgroundRefresh) {
    after(async () => {
      await triggerBackgroundLiveRefresh(gameweek);
    });
  }

  const teamIds = bundle.data?.teamIds ?? [];
  const players = await playerIndexForTeams(teamIds);
  const playerList = players.data ?? [];

  return NextResponse.json(
    {
      data: {
        live: bundle.data?.live ?? null,
        fixtures: bundle.data?.fixtures ?? [],
        players: playerList,
        viewer,
      },
      meta: bundle.meta,
    },
    { headers: NO_STORE_HEADERS }
  );
}
