import { after, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { clientIp } from "@/lib/client-ip";
import { isValidManagerId } from "@/lib/fpl-api";
import { prisma } from "@/lib/prisma";
import { allowPublicRead } from "@/lib/rate-limit";
import { triggerBackgroundLiveRefresh } from "@/server/services/live-matchday";
import {
  checkGameweekUpdatingState,
  checkLiveBundleUnchanged,
  loadLiveManagerDashboard,
  triggerBackgroundFullCohortBuild,
  triggerBackgroundNearBucketWarm,
  triggerBackgroundPopularTransfersWarm,
} from "@/server/services/live-rank";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, max-age=0",
} as const;

type ErrorCode =
  | "BAD_REQUEST"
  | "NOT_FOUND"
  | "UNAVAILABLE"
  | "UNLINKED"
  | "RATE_LIMITED";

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

async function resolveSessionViewer(request: Request): Promise<{
  isSignedIn: boolean;
  linkedManagerId: number | null;
}> {
  const cookieHeader = request.headers.get("cookie") ?? "";
  if (!cookieHeader.includes("better-auth")) {
    return { isSignedIn: false, linkedManagerId: null };
  }

  try {
    const session = await auth.api.getSession({ headers: request.headers });
    if (!session?.user) {
      return { isSignedIn: false, linkedManagerId: null };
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

    return { isSignedIn: true, linkedManagerId: managerId };
  } catch {
    return { isSignedIn: false, linkedManagerId: null };
  }
}

export async function GET(request: Request) {
  const ip = clientIp(request);
  if (ip && !(await allowPublicRead(ip))) {
    // i18n-exempt: machine-facing error envelope, never rendered in UI.
    return errorResponse("RATE_LIMITED", "Too many requests", 429, {
      "Retry-After": String(60),
    });
  }

  const url = new URL(request.url);
  const rawId = url.searchParams.get("id");
  const rawGw = url.searchParams.get("gw");
  const forceFresh = url.searchParams.get("refresh") === "1";
  const isLitePoll = url.searchParams.get("lite") === "1";
  const sinceIso = url.searchParams.get("since")?.trim() || null;

  // Skip session + DB user lookup on silent polls & explicit public `?id=` lookups when `lite=1`
  const hasExplicitId = rawId !== null && rawId.trim() !== "";
  const viewer =
    isLitePoll && hasExplicitId
      ? { isSignedIn: false, linkedManagerId: null }
      : await resolveSessionViewer(request);

  let targetManagerId: number | null = null;
  if (hasExplicitId) {
    const parsed = Number(rawId);
    if (!isValidManagerId(parsed)) {
      // i18n-exempt: machine-facing error envelope, never rendered in UI.
      return errorResponse("BAD_REQUEST", "Invalid FPL Manager ID", 400);
    }
    targetManagerId = parsed;
  } else {
    targetManagerId = viewer.linkedManagerId;
  }

  const requestedGw =
    rawGw !== null && rawGw.trim() !== "" ? Number(rawGw) : null;
  if (
    requestedGw !== null &&
    (!Number.isInteger(requestedGw) || requestedGw <= 0)
  ) {
    // i18n-exempt: machine-facing error envelope, never rendered in UI.
    return errorResponse("BAD_REQUEST", "Invalid gameweek", 400);
  }

  // Post-deadline `"The game is being updated"` guard (applies even to guests!)
  const gwUpdateState = await checkGameweekUpdatingState(requestedGw);
  if (gwUpdateState.isUpdating && gwUpdateState.gameweekId !== null) {
    return NextResponse.json(
      {
        updating: { gameweekId: gwUpdateState.gameweekId },
        meta: { updatedAt: new Date().toISOString(), stale: false, source: "fpl" },
      },
      { headers: NO_STORE_HEADERS }
    );
  }

  if (!targetManagerId) {
    // i18n-exempt: machine-facing error envelope, never rendered in UI.
    return errorResponse("UNLINKED", "No manager ID provided", 404);
  }

  // Zero-work 2ms short-circuit for silent polls when the live bundle timestamp is unchanged
  if (isLitePoll && sinceIso && !forceFresh) {
    const check = await checkLiveBundleUnchanged(requestedGw, sinceIso);
    if (check.unchanged && check.gameweekId !== null) {
      if (check.needsLiveRefresh) {
        const refreshGw = check.gameweekId;
        after(async () => {
          await triggerBackgroundLiveRefresh(refreshGw);
        });
      }
      return NextResponse.json(
        { unchanged: true, meta: check.meta },
        { headers: NO_STORE_HEADERS }
      );
    }
  }

  const loaded = await loadLiveManagerDashboard(targetManagerId, requestedGw, {
    forceFresh,
    lean: true,
    deferColdSecondaryBuilds: true,
  });

  if (!loaded.ok) {
    if (loaded.reason === "gameweek_updating") {
      return NextResponse.json(
        {
          updating: { gameweekId: loaded.gameweekId },
          meta: { updatedAt: new Date().toISOString(), stale: false, source: "fpl" },
        },
        { headers: NO_STORE_HEADERS }
      );
    }
    if (loaded.reason === "not_found") {
      // i18n-exempt: machine-facing error envelope, never rendered in UI.
      return errorResponse("NOT_FOUND", "Manager not found", 404);
    }
    if (loaded.reason === "invalid_id") {
      // i18n-exempt: machine-facing error envelope, never rendered in UI.
      return errorResponse("BAD_REQUEST", "Invalid manager ID", 400);
    }
    // i18n-exempt: machine-facing error envelope, never rendered in UI.
    return errorResponse("UNAVAILABLE", "FPL service unavailable", 503);
  }

  const activeGw = loaded.data.gameweekId;
  if (
    loaded.needsLiveRefresh ||
    loaded.needsFullCohortBuild ||
    loaded.needsNightlyCohortRebuild ||
    loaded.needsPopularTransfersWarm ||
    loaded.pendingNearBucketWarm !== null
  ) {
    const nearWarm = loaded.pendingNearBucketWarm;
    after(async () => {
      await Promise.allSettled([
        loaded.needsLiveRefresh
          ? triggerBackgroundLiveRefresh(activeGw)
          : Promise.resolve(),
        loaded.needsFullCohortBuild || loaded.needsNightlyCohortRebuild
          ? triggerBackgroundFullCohortBuild(activeGw, {
              forceRebuild: loaded.needsNightlyCohortRebuild,
            })
          : Promise.resolve(),
        loaded.needsPopularTransfersWarm
          ? triggerBackgroundPopularTransfersWarm(activeGw)
          : Promise.resolve(),
        nearWarm ? triggerBackgroundNearBucketWarm(nearWarm) : Promise.resolve(),
      ]);
    });
  }

  return NextResponse.json(
    {
      data: loaded.data,
      viewer: isLitePoll
        ? undefined
        : {
            isSignedIn: viewer.isSignedIn,
            linkedManagerId: viewer.linkedManagerId,
            isViewingLinkedTeam: viewer.linkedManagerId === targetManagerId,
          },
      meta: loaded.data.meta,
    },
    { headers: NO_STORE_HEADERS }
  );
}
