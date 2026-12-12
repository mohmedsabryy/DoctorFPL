import { after, NextResponse } from "next/server";
import { triggerBackgroundLiveRefresh } from "@/server/services/live-matchday";
import {
  buildLiveTickSnapshot,
  triggerBackgroundFullCohortBuild,
  triggerBackgroundPopularTransfersWarm,
} from "@/server/services/live-rank";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Globally shareable Live Rank Tick (`GET /api/live/tick?gw={gw}`).
 *
 * Identical for every manager in the world for a given Gameweek, so it is
 * CDN-cacheable (`s-maxage=15, stale-while-revalidate=30`) with ETag `304`
 * support and ZERO per-IP Redis rate-limit commands.
 *
 * Acts both as the Phase 1 zero-cost CDN tick endpoint and as the automatic
 * zero-downtime fallback whenever `NEXT_PUBLIC_LIVE_CDN_URL` (Cloudflare R2 +
 * Hetzner Engine) is unset or stale.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const rawGw = url.searchParams.get("gw");
  const forceFresh = url.searchParams.get("refresh") === "1";

  const requestedGw =
    rawGw !== null && rawGw.trim() !== "" ? Number(rawGw) : null;
  if (
    requestedGw !== null &&
    (!Number.isInteger(requestedGw) || requestedGw <= 0)
  ) {
    return NextResponse.json(
      // i18n-exempt: machine-facing JSON error envelope.
      { error: { code: "BAD_REQUEST", message: "Invalid gameweek" } },
      { status: 400, headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  }

  const res = await buildLiveTickSnapshot(requestedGw, { forceFresh });
  if (!res.ok) {
    if (res.reason === "gameweek_updating") {
      return NextResponse.json(
        { updating: { gameweekId: res.gameweekId } },
        { status: 200, headers: { "Cache-Control": "no-store, max-age=0" } }
      );
    }
    return NextResponse.json(
      // i18n-exempt: machine-facing JSON error envelope.
      { error: { code: "UNAVAILABLE", message: "Live tick unavailable" } },
      { status: 503, headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  }

  const { tick } = res;
  const activeGw = tick.gw;
  if (
    res.needsLiveRefresh ||
    res.needsFullCohortBuild ||
    res.needsPopularTransfersWarm
  ) {
    after(async () => {
      await Promise.allSettled([
        res.needsLiveRefresh
          ? triggerBackgroundLiveRefresh(activeGw)
          : Promise.resolve(),
        res.needsFullCohortBuild
          ? triggerBackgroundFullCohortBuild(activeGw)
          : Promise.resolve(),
        res.needsPopularTransfersWarm
          ? triggerBackgroundPopularTransfersWarm(activeGw)
          : Promise.resolve(),
      ]);
    });
  }

  const etag = `"gw${tick.gw}-${tick.updatedAt}-${tick.cohortSize}"`;
  const isImmutable = tick.allFinished && tick.allBonusConfirmed;
  const cacheControl = forceFresh
    ? "no-store, max-age=0"
    : isImmutable
      ? "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400"
      : "public, max-age=15, s-maxage=15, stale-while-revalidate=30";

  const ifNoneMatch = request.headers.get("if-none-match")?.trim();
  if (!forceFresh && ifNoneMatch === etag) {
    return new NextResponse(null, {
      status: 304,
      headers: {
        ETag: etag,
        "Cache-Control": cacheControl,
      },
    });
  }

  return NextResponse.json(tick, {
    status: 200,
    headers: {
      ETag: etag,
      "Cache-Control": cacheControl,
    },
  });
}
