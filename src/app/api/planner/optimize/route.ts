import { NextResponse } from "next/server";
import { solveMultiGwMilp } from "@/lib/milp-solver";
import {
  extractPlannedChipsByGw,
  parsePlannerDraftPayload,
  simulatePlannerHorizon,
} from "@/lib/planner-engine";
import type {
  DoctorStrategyStyle,
  DoctorUserConstraints,
} from "@/lib/planner-types";
import { getPlannerDataset } from "@/server/services/planner";

export const dynamic = "force-dynamic";

type OptimizeRequestBody = {
  draft?: unknown;
  targetGw?: number;
  isFreeSetupGw?: boolean;
  constraints?: {
    lockedPlayerIds?: number[];
    excludedPlayerIds?: number[];
    style?: DoctorStrategyStyle;
    maxHitsPerGw?: number;
  };
};

function sanitizeIdList(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  const out: number[] = [];
  for (const item of raw) {
    const n = Number(item);
    if (Number.isInteger(n) && n > 0 && !out.includes(n)) {
      out.push(n);
      if (out.length >= 25) break;
    }
  }
  return out;
}

/**
 * True Multi-GW HiGHS MILP Transfer Optimizer Endpoint (`POST /api/planner/optimize`).
 *
 * Accepts the client's current Planner draft + optional user flexibility constraints
 * (`lockedPlayerIds`, `excludedPlayerIds`, `style`, `maxHitsPerGw`), solves the exact
 * 5-GW MILP against the cached Market-Odds-calibrated `PlannerDataset` in ~60-150ms,
 * and returns a compact serialized roadmap (player IDs + metrics) so client hydration
 * adds near-zero payload overhead.
 */
export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as OptimizeRequestBody | null;
    if (!body || !body.draft) {
      return NextResponse.json({ ok: false, error: "missing_draft" }, { status: 400 });
    }

    const { data: dataset } = await getPlannerDataset();
    if (!dataset) {
      return NextResponse.json({ ok: false, error: "dataset_unavailable" }, { status: 503 });
    }
    const defaultBaseGw = dataset.gameweeks.find((g) => g.isNext)?.id ?? 1;
    const draft = parsePlannerDraftPayload(body.draft, defaultBaseGw);
    if (!draft) {
      return NextResponse.json({ ok: false, error: "invalid_draft" }, { status: 400 });
    }

    const horizonMap = simulatePlannerHorizon(draft, dataset);
    const targetGw =
      typeof body.targetGw === "number" &&
      Number.isInteger(body.targetGw) &&
      horizonMap.has(body.targetGw)
        ? body.targetGw
        : draft.baseGw;
    const gwState = horizonMap.get(targetGw);
    if (!gwState || !gwState.isCompleteSquad) {
      return NextResponse.json({ ok: false, error: "incomplete_squad" }, { status: 400 });
    }

    const plannedChipsByGw = extractPlannedChipsByGw(horizonMap);
    const rawStyle = body.constraints?.style;
    const style: DoctorStrategyStyle =
      rawStyle === "safe" || rawStyle === "differential" ? rawStyle : "balanced";
    const userConstraints: DoctorUserConstraints = {
      lockedPlayerIds: sanitizeIdList(body.constraints?.lockedPlayerIds),
      excludedPlayerIds: sanitizeIdList(body.constraints?.excludedPlayerIds),
      style,
      maxHitsPerGw:
        typeof body.constraints?.maxHitsPerGw === "number"
          ? Math.max(0, Math.min(2, Math.trunc(body.constraints.maxHitsPerGw)))
          : 1,
    };

    const milp = await solveMultiGwMilp({
      gwState,
      dataset,
      isFreeSetupGw: Boolean(body.isFreeSetupGw),
      plannedChipsByGw,
      recentTransfers: draft.recentTransfers,
      userConstraints,
    });

    if (!milp) {
      return NextResponse.json({ ok: false, error: "no_feasible_plan" }, { status: 200 });
    }

    // Compact wire format (IDs only; client already holds full `PlannerDataset` players!)
    return NextResponse.json({
      ok: true,
      milp: {
        solver: milp.solver,
        status: milp.status,
        solveMs: milp.solveMs,
        horizonGws: milp.horizonGws,
        style: milp.style,
        totalHorizonXiNetGain: milp.totalHorizonXiNetGain,
        immediateGwNetGain: milp.immediateGwNetGain,
        roadmap: milp.roadmap.map((step) => ({
          gameweekId: step.gameweekId,
          freeTransfersBefore: step.freeTransfersBefore,
          freeTransfersAfter: step.freeTransfersAfter,
          hitsTaken: step.hitsTaken,
          bankAfterTenths: step.bankAfterTenths,
          projectedXiXpts: step.projectedXiXpts,
          captainId: step.captainId,
          captainName: step.captainName,
          moves: step.moves.map((m) => ({
            outId: m.outPlayer.id,
            inId: m.inPlayer.id,
            outSellingPrice: m.outSellingPrice,
            inCost: m.inCost,
            gwXptsGain: m.gwXptsGain,
            horizonXptsGain: m.horizonXptsGain,
          })),
        })),
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "milp_error";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
