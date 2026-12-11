import { after, NextResponse } from "next/server";
import { clientIp } from "@/lib/client-ip";
import { isValidManagerId } from "@/lib/fpl-api";
import { dehydrateMiniLeaguePayload } from "@/lib/live-wire";
import { allowPublicRead } from "@/lib/rate-limit";
import { triggerBackgroundLiveRefresh } from "@/server/services/live-matchday";
import { loadLiveMiniLeagueStandings } from "@/server/services/live-rank";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, max-age=0",
} as const;

type ErrorCode = "BAD_REQUEST" | "NOT_FOUND" | "UNAVAILABLE" | "RATE_LIMITED";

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

export async function GET(request: Request) {
  const ip = clientIp(request);
  if (ip && !(await allowPublicRead(ip))) {
    // i18n-exempt: machine-facing error envelope, never rendered in UI.
    return errorResponse("RATE_LIMITED", "Too many requests", 429, {
      "Retry-After": String(60),
    });
  }

  const url = new URL(request.url);
  const leagueId = Number(url.searchParams.get("leagueId") ?? "");
  const gameweekId = Number(url.searchParams.get("gw") ?? "");
  const rawViewerId = url.searchParams.get("viewerId");
  const rawPage = url.searchParams.get("page");
  const rawSort = url.searchParams.get("sort");
  const forceFresh = url.searchParams.get("refresh") === "1";
  const sort: "overall" | "gw" = rawSort === "gw" ? "gw" : "overall";

  if (!Number.isInteger(leagueId) || leagueId <= 0) {
    // i18n-exempt: machine-facing error envelope, never rendered in UI.
    return errorResponse("BAD_REQUEST", "leagueId must be a positive integer", 400);
  }
  if (!Number.isInteger(gameweekId) || gameweekId <= 0) {
    // i18n-exempt: machine-facing error envelope, never rendered in UI.
    return errorResponse("BAD_REQUEST", "gw must be a positive integer", 400);
  }

  const page =
    rawPage !== null && rawPage.trim() !== "" ? Number(rawPage) : 1;
  if (!Number.isInteger(page) || page <= 0 || page > 50_000) {
    // i18n-exempt: machine-facing error envelope, never rendered in UI.
    return errorResponse("BAD_REQUEST", "Invalid page", 400);
  }

  const viewerManagerId =
    rawViewerId !== null && rawViewerId.trim() !== ""
      ? Number(rawViewerId)
      : null;
  if (viewerManagerId !== null && !isValidManagerId(viewerManagerId)) {
    // i18n-exempt: machine-facing error envelope, never rendered in UI.
    return errorResponse("BAD_REQUEST", "Invalid viewerId", 400);
  }

  const loaded = await loadLiveMiniLeagueStandings({
    leagueId,
    gameweekId,
    viewerManagerId,
    page,
    sort,
    forceFresh,
  });

  if (!loaded.ok) {
    if (loaded.reason === "not_found") {
      // i18n-exempt: machine-facing error envelope, never rendered in UI.
      return errorResponse("NOT_FOUND", "League not found", 404);
    }
    if (loaded.reason === "invalid_id") {
      // i18n-exempt: machine-facing error envelope, never rendered in UI.
      return errorResponse("BAD_REQUEST", "Invalid league ID", 400);
    }
    // i18n-exempt: machine-facing error envelope, never rendered in UI.
    return errorResponse("UNAVAILABLE", "FPL service unavailable", 503);
  }

  if (loaded.needsLiveRefresh) {
    after(async () => {
      await triggerBackgroundLiveRefresh(gameweekId);
    });
  }

  const compact = url.searchParams.get("wire") === "1";

  return NextResponse.json(
    {
      data: compact ? dehydrateMiniLeaguePayload(loaded.data) : loaded.data,
      meta: loaded.data.meta,
    },
    { headers: NO_STORE_HEADERS }
  );
}
