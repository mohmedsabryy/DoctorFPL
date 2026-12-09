import { NextResponse } from "next/server";
import { clientIp } from "@/lib/client-ip";
import { isValidManagerId } from "@/lib/fpl-api";
import { allowPublicRead } from "@/lib/rate-limit";
import {
  loadManagerSquadPriceShield,
  loadPriceChangesBoard,
} from "@/server/services/price-changes";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const ip = clientIp(request);
  if (ip && !(await allowPublicRead(ip))) {
    return NextResponse.json(
      // i18n-exempt: machine API error
      { error: { code: "RATE_LIMITED", message: "too many requests" } },
      { status: 429, headers: { "Retry-After": "60" } }
    );
  }

  const url = new URL(request.url);
  const rawId = url.searchParams.get("managerId")?.trim() ?? "";
  const forceRefresh = url.searchParams.get("refresh") === "1";
  const parsedId = /^\d+$/.test(rawId) ? Number(rawId) : Number.NaN;

  if (!isValidManagerId(parsedId)) {
    return NextResponse.json(
      // i18n-exempt: machine API error
      { error: { code: "INVALID_ID", message: "invalid manager id" } },
      { status: 400 }
    );
  }

  const { board } = await loadPriceChangesBoard();
  const result = await loadManagerSquadPriceShield(parsedId, board.players, {
    forceRefresh,
    activeGw: board.activeGw,
  });

  if (!result.ok) {
    const status = result.reason === "not_found" ? 404 : 503;
    return NextResponse.json(
      // i18n-exempt: machine API error
      { error: { code: result.reason.toUpperCase(), message: result.reason } },
      { status }
    );
  }

  return NextResponse.json(
    { data: result.shield },
    {
      headers: {
        "Cache-Control": "private, max-age=60",
      },
    }
  );
}
