import { NextResponse } from "next/server";
import { clientIp } from "@/lib/client-ip";
import { isValidManagerId } from "@/lib/fpl-api";
import { allowPublicRead } from "@/lib/rate-limit";
import { loadManagerStaticBundle } from "@/server/services/live-rank";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Immutable per-manager Gameweek static bundle (`GET /api/live/manager-static?id={id}&gw={gw}`).
 *
 * Fetched ONCE per manager per Gameweek/session and cached in browser
 * `sessionStorage`, Redis (`7d` for picks), and CDN (`s-maxage=3600`) so live
 * matchday ticks run 100% locally in the browser via `LiveTickSnapshotV1`.
 */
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
  const rawId = url.searchParams.get("id");
  const rawGw = url.searchParams.get("gw");
  const forceFresh = url.searchParams.get("refresh") === "1";

  const managerId = Number(rawId);
  if (!isValidManagerId(managerId)) {
    return NextResponse.json(
      // i18n-exempt: machine-facing JSON error envelope.
      { error: { code: "BAD_REQUEST", message: "Invalid FPL Manager ID" } },
      { status: 400, headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  }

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

  const loaded = await loadManagerStaticBundle(managerId, requestedGw, {
    forceFresh,
  });

  if (!loaded.ok) {
    if (loaded.reason === "gameweek_updating") {
      return NextResponse.json(
        { updating: { gameweekId: loaded.gameweekId } },
        { status: 200, headers: { "Cache-Control": "no-store, max-age=0" } }
      );
    }
    const status =
      loaded.reason === "not_found"
        ? 404
        : loaded.reason === "invalid_id"
          ? 400
          : 503;
    return NextResponse.json(
      // i18n-exempt: machine-facing JSON error envelope.
      { error: { code: loaded.reason.toUpperCase(), message: "Manager static unavailable" } },
      { status, headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  }

  const isIncompleteBundle = loaded.bundle.history === null;
  const cacheControl =
    forceFresh || isIncompleteBundle
      ? "no-store, max-age=0"
      : "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400";

  return NextResponse.json(
    {
      data: loaded.bundle,
      gameweeks: loaded.gameweeks,
    },
    {
      status: 200,
      headers: {
        "Cache-Control": cacheControl,
      },
    }
  );
}
