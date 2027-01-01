import { NextResponse } from "next/server";
import { fetchBootstrap } from "@/lib/fpl-api";
import { prisma } from "@/lib/prisma";
import { revalidateTagAllWorkers, TAGS } from "@/server/services/cache";
import { callReloadOptimizer } from "@/server/services/optimizer-client";
import {
  dispatchOfficialPriceChangesBroadcast,
  dispatchPreMidnightPriceWarningBroadcast,
} from "@/server/services/social-notifications";
import { playerRow } from "@/server/sync/mappers";
import {
  recordDetectedPriceChanges,
  type DetectedPriceChangeInput,
} from "@/server/sync/price-changes";
import { runInWaves } from "@/server/sync/waves";
import { isCronAuthorized } from "../auth";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Lightweight, high-speed Price Change Watcher Cron (`/api/cron/price-changes`).
 *
 * Scheduled via QStash right around the daily 00:00 UTC price update window
 * (`2,6,12,20,35 0 * * *`) plus pre-midnight warning checks (`0 21,22 * * *`):
 * 1. Fetches live `bootstrap-static` and compares `now_cost` against Postgres.
 * 2. On any detected price change, updates ONLY those changed players, logs
 *    `PriceChangeEvent` rows, invalidates bootstrap cache, AND fires the
 *    instant Telegram Channels + PNG Card + Personal Bot broadcast.
 * 3. Outside midnight, checks if we are inside the Pre-Midnight Warning lead
 *    window and dispatches the 95%+ warning broadcast (idempotently once/day).
 */
export async function GET(request: Request) {
  if (!isCronAuthorized(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  try {
    const bootRes = await fetchBootstrap();
    let detectedCount = 0;

    if (bootRes.ok) {
      const dbPlayers = await prisma.player.findMany({
        select: { id: true, nowCost: true },
      });
      const costById = new Map(dbPlayers.map((p) => [p.id, p.nowCost]));
      const activeEvent =
        bootRes.data.events.find((e) => e.is_current) ??
        bootRes.data.events.find((e) => e.is_next) ??
        null;

      const detected: DetectedPriceChangeInput[] = [];
      const changedElements = [];

      for (const el of bootRes.data.elements) {
        const curCost = costById.get(el.id);
        if (typeof curCost === "number" && curCost > 0 && curCost !== el.now_cost) {
          detected.push({
            playerId: el.id,
            oldCost: curCost,
            newCost: el.now_cost,
          });
          changedElements.push(el);
        }
      }

      if (detected.length > 0) {
        await runInWaves(changedElements, 40, (el) => {
          const row = playerRow(el);
          return prisma.player.upsert({
            where: { id: row.id },
            create: row,
            update: row,
            select: { id: true },
          });
        });

        detectedCount = await recordDetectedPriceChanges(
          detected,
          activeEvent?.id ?? null
        );
        revalidateTagAllWorkers([TAGS.bootstrap, TAGS.homepage]);
        await callReloadOptimizer().catch(() => null);
      }
    }

    const [officialResult, predictResult] = await Promise.all([
      dispatchOfficialPriceChangesBroadcast(),
      dispatchPreMidnightPriceWarningBroadcast(),
    ]);

    return NextResponse.json({
      ok: true,
      detectedCount,
      official: officialResult,
      predictions: predictResult,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown_error";
    console.error("[cron/price-changes] failed:", error);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
