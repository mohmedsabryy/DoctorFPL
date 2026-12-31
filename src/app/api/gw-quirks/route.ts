import { NextResponse, type NextRequest } from "next/server";
import { loadGwQuirksPagePayload } from "@/server/services/gw-quirks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const rawGw = request.nextUrl.searchParams.get("gw");
  let requestedGwId: number | null = null;
  if (rawGw) {
    const parsed = Number.parseInt(rawGw, 10);
    if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 38) {
      requestedGwId = parsed;
    }
  }

  const payload = await loadGwQuirksPagePayload(requestedGwId);
  return NextResponse.json(payload, {
    status: 200,
    headers: {
      "Cache-Control": "public, max-age=60, s-maxage=120, stale-while-revalidate=600",
    },
  });
}
