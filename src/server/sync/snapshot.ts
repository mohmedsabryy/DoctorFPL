import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { pruneSnapshots } from "./runner";

const REFERENCE_KEEP = 2;
const LIVE_KEEP = 12;

function isLiveEndpoint(endpoint: string): boolean {
  return endpoint.startsWith("event/");
}

/**
 * Writes the last-known-good payload and rolls retention in the same call.
 *
 * Reference endpoints keep their last 2 rows. Live rows (`event/{gw}/live`)
 * share one pool of the last 12 across gameweeks — a per-gameweek pool would
 * accumulate hundreds of MB of JSONB over a season on a free-tier database.
 */
export async function writeSnapshot(
  endpoint: string,
  payload: unknown
): Promise<void> {
  await prisma.rawFplSnapshot.create({
    data: { endpoint, payload: payload as Prisma.InputJsonValue },
  });

  await pruneSnapshots(
    isLiveEndpoint(endpoint) ? { endpoint: { startsWith: "event/" } } : { endpoint },
    isLiveEndpoint(endpoint) ? LIVE_KEEP : REFERENCE_KEEP
  );
}
