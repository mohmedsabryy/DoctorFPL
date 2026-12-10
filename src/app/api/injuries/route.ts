import { NextResponse } from "next/server";
import { after } from "next/server";
import { clientIp } from "@/lib/client-ip";
import { allowPublicRead } from "@/lib/rate-limit";
import {
  loadInjuriesBoard,
  triggerBackgroundInjuriesRefresh,
} from "@/server/services/injuries";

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

  const { board, needsRefresh } = await loadInjuriesBoard({ forceRefresh });

  if (needsRefresh && !forceRefresh) {
    after(async () => {
      await triggerBackgroundInjuriesRefresh();
    });
  }

  return NextResponse.json(
    { data: board },
    {
      headers: {
        "Cache-Control": forceRefresh
          ? "no-store"
          : "public, s-maxage=120, stale-while-revalidate=600",
      },
    }
  );
}
