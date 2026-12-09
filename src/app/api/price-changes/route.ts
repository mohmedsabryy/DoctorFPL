import { after, NextResponse } from "next/server";
import { clientIp } from "@/lib/client-ip";
import { allowPublicRead } from "@/lib/rate-limit";
import {
  loadPriceChangesBoard,
  triggerBackgroundPriceChangesRefresh,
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
  const forceRefresh = url.searchParams.get("refresh") === "1";

  const { board, needsRefresh } = await loadPriceChangesBoard({
    forceRefresh,
  });

  if (needsRefresh && !forceRefresh) {
    after(async () => {
      await triggerBackgroundPriceChangesRefresh();
    });
  }

  return NextResponse.json(
    { data: board },
    {
      headers: {
        "Cache-Control": forceRefresh
          ? "no-store"
          : "public, s-maxage=60, stale-while-revalidate=300",
      },
    }
  );
}
