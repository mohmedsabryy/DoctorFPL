import { after, NextResponse } from "next/server";
import { clientIp } from "@/lib/client-ip";
import { dehydrateWhatIfCatalog } from "@/lib/live-wire";
import { allowPublicRead } from "@/lib/rate-limit";
import { triggerBackgroundLiveRefresh } from "@/server/services/live-matchday";
import { loadLiveWhatIfCatalog } from "@/server/services/live-rank";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const ip = clientIp(request);
  if (ip && !(await allowPublicRead(ip))) {
    return NextResponse.json(
      // i18n-exempt: machine-facing JSON error envelope.
      { error: { code: "RATE_LIMITED", message: "Too many requests" } },
      {
        status: 429,
        headers: { "Cache-Control": "no-store, max-age=0", "Retry-After": "60" },
      }
    );
  }

  const url = new URL(request.url);
  const rawGw = url.searchParams.get("gw");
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

  const loaded = await loadLiveWhatIfCatalog(requestedGw);
  if (!loaded.ok) {
    return NextResponse.json(
      // i18n-exempt: machine-facing JSON error envelope.
      { error: { code: "UNAVAILABLE", message: "Catalog unavailable" } },
      { status: 503, headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  }

  if (loaded.needsLiveRefresh) {
    const activeGw = loaded.gameweekId;
    after(async () => {
      await triggerBackgroundLiveRefresh(activeGw);
    });
  }

  const wire = dehydrateWhatIfCatalog({
    gameweekId: loaded.gameweekId,
    allPlayers: loaded.allPlayers,
    whatIfLiveStats: loaded.whatIfLiveStats,
    updatedAt: loaded.meta.updatedAt,
  });

  const isImmutable = loaded.allMatchesFinished && loaded.allBonusConfirmed;
  const cacheControl = isImmutable
    ? "public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400"
    : "public, max-age=15, s-maxage=20, stale-while-revalidate=60";

  return NextResponse.json(
    { data: wire, meta: loaded.meta },
    { status: 200, headers: { "Cache-Control": cacheControl } }
  );
}
