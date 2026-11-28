import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { fetchManagerEntry, type FplManagerSummary } from "@/lib/fpl-api";
import { CACHE_KEYS, CACHE_TTL_SECONDS, cacheGet, cacheSet } from "@/lib/fpl-cache";
import { loadManagerGwPicks } from "@/lib/fpl-manager";
import type { ViewerPlayersSquad } from "@/lib/player-types";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

async function loadCachedManagerSummary(
  managerId: number
): Promise<FplManagerSummary | null> {
  const cached = await cacheGet<FplManagerSummary>(CACHE_KEYS.entry(managerId));
  if (cached) return cached.value;

  const fetched = await fetchManagerEntry(managerId);
  if (!fetched.ok) return null;

  await cacheSet(
    CACHE_KEYS.entry(managerId),
    fetched.manager,
    CACHE_TTL_SECONDS.entry
  );
  return fetched.manager;
}

export async function GET(request: Request) {
  const cookieHeader = request.headers.get("cookie") ?? "";
  if (!cookieHeader.includes("better-auth")) {
    const guest: ViewerPlayersSquad = {
      state: "guest",
      managerId: null,
      teamName: null,
      bankTenths: 0,
      squadIds: [],
      captainId: null,
    };
    return NextResponse.json({ data: guest });
  }

  try {
    const session = await auth.api.getSession({ headers: request.headers });
    if (!session?.user) {
      const guest: ViewerPlayersSquad = {
        state: "guest",
        managerId: null,
        teamName: null,
        bankTenths: 0,
        squadIds: [],
        captainId: null,
      };
      return NextResponse.json({ data: guest });
    }

    let managerId =
      "fplManagerId" in session.user &&
      typeof session.user.fplManagerId === "number"
        ? session.user.fplManagerId
        : null;

    if (!managerId) {
      const dbUser = await prisma.user.findUnique({
        where: { id: session.user.id },
        select: { fplManagerId: true },
      });
      managerId = dbUser?.fplManagerId ?? null;
    }

    if (!managerId) {
      const unlinked: ViewerPlayersSquad = {
        state: "unlinked",
        managerId: null,
        teamName: null,
        bankTenths: 0,
        squadIds: [],
        captainId: null,
      };
      return NextResponse.json({ data: unlinked });
    }

    const currentGwRow =
      (await prisma.gameweek.findFirst({
        where: { isCurrent: true },
        select: { id: true },
      })) ??
      (await prisma.gameweek.findFirst({
        where: { isNext: true },
        select: { id: true },
      })) ??
      (await prisma.gameweek.findFirst({
        orderBy: { id: "desc" },
        select: { id: true },
      }));

    const targetGw = currentGwRow?.id ?? 1;

    const [summary, picksResult] = await Promise.all([
      loadCachedManagerSummary(managerId),
      loadManagerGwPicks(managerId, targetGw),
    ]);

    const picks = picksResult?.data.picks ?? [];
    const squadIds = picks.map((pick) => pick.element);
    const captainId = picks.find((pick) => pick.isCaptain)?.element ?? null;

    const linked: ViewerPlayersSquad = {
      state: "linked",
      managerId,
      teamName: summary?.teamName || null,
      bankTenths: typeof summary?.bank === "number" ? summary.bank : 0,
      squadIds,
      captainId,
    };

    return NextResponse.json({ data: linked });
  } catch {
    const guest: ViewerPlayersSquad = {
      state: "guest",
      managerId: null,
      teamName: null,
      bankTenths: 0,
      squadIds: [],
      captainId: null,
    };
    return NextResponse.json({ data: guest });
  }
}
