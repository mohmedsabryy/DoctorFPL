import { NextResponse } from "next/server";
import { clientIp } from "@/lib/client-ip";
import { allowPublicRead } from "@/lib/rate-limit";
import { getLivePlayerHistory } from "@/server/services/players";

export const revalidate = 1800;

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id: rawId } = await context.params;
  const playerId = Number(rawId);

  if (!Number.isInteger(playerId) || playerId <= 0) {
    return NextResponse.json(
      // i18n-exempt: machine API error
      { error: { code: "BAD_REQUEST", message: "invalid player id" } },
      { status: 400 }
    );
  }

  const ip = clientIp(request);
  if (ip && !(await allowPublicRead(ip))) {
    return NextResponse.json(
      // i18n-exempt: machine API error
      { error: { code: "RATE_LIMITED", message: "too many requests" } },
      { status: 429, headers: { "Retry-After": "60" } }
    );
  }

  const history = await getLivePlayerHistory(playerId);
  return NextResponse.json({ data: history });
}
