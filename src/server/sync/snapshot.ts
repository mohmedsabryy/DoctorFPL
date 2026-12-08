import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { pruneSnapshots } from "./runner";

const REFERENCE_KEEP = 2;
const LIVE_KEEP = 2;

function isLiveEndpoint(endpoint: string): boolean {
  return endpoint.startsWith("event/");
}

/**
 * Writes the last-known-good payload and rolls retention in the same call.
 *
 * Retention is PER ENDPOINT (30 Sep review): reference endpoints keep their
 * last 2 rows, and live rows (`event/{gw}/live`) keep their last 2 PER
 * GAMEWEEK, so every finished gameweek keeps its fallback for the match
 * panel. Before this, live rows shared one global pool of 12 which the most
 * recent matchday consumed entirely — GW1-GW4 ended up with no snapshot at
 * all and their panels rendered empty. A snapshot is ~0.6 MB of JSONB, so a
 * full season lands in the tens of MB — a deliberate trade for correctness.
 */
export async function writeSnapshot(
  endpoint: string,
  payload: unknown
): Promise<void> {
  await prisma.rawFplSnapshot.create({
    data: { endpoint, payload: payload as Prisma.InputJsonValue },
    select: { id: true },
  });

  await pruneSnapshots(
    { endpoint },
    isLiveEndpoint(endpoint) ? LIVE_KEEP : REFERENCE_KEEP
  );
}
