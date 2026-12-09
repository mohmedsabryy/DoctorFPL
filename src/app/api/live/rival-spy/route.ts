import { NextResponse } from "next/server";
import { clientIp } from "@/lib/client-ip";
import { isValidManagerId } from "@/lib/fpl-api";
import { allowPublicRead } from "@/lib/rate-limit";
import { loadRivalSpyData } from "@/server/services/live-rank";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, max-age=0",
} as const;

export async function GET(request: Request) {
  const ip = clientIp(request);
  if (ip && !(await allowPublicRead(ip))) {
    return NextResponse.json(
      // i18n-exempt: machine-facing JSON error envelope.
      { error: { code: "RATE_LIMITED", message: "Too many requests" } },
      { status: 429, headers: { ...NO_STORE_HEADERS, "Retry-After": "60" } }
    );
  }

  const url = new URL(request.url);
  const rawId = url.searchParams.get("id");
  const rawGw = url.searchParams.get("gw");

  const managerId = Number(rawId);
  const gameweekId = Number(rawGw);

  if (!isValidManagerId(managerId) || !Number.isInteger(gameweekId) || gameweekId <= 0) {
    return NextResponse.json(
      // i18n-exempt: machine-facing JSON error envelope.
      { error: { code: "BAD_REQUEST", message: "Invalid id or gw" } },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const spy = await loadRivalSpyData(managerId, gameweekId);
  if (!spy) {
    return NextResponse.json(
      // i18n-exempt: machine-facing JSON error envelope.
      { error: { code: "UNAVAILABLE", message: "Could not load rival data" } },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    { data: spy },
    {
      status: 200,
      headers: {
        "Cache-Control": "private, max-age=120, stale-while-revalidate=300",
      },
    }
  );
}
