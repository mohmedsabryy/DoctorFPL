import { NextResponse } from "next/server";
import { hasJsonContentType, isAllowedSameOriginRequest } from "@/lib/ask-origin";
import { clientIp } from "@/lib/client-ip";
import { allowOptimizerXi } from "@/lib/rate-limit";
import {
  callOptimizeXi,
  OptimizerHttpError,
} from "@/server/services/optimizer-client";

export const dynamic = "force-dynamic";

type OptimizeXiBody = {
  squad_player_ids?: unknown;
  gw?: unknown;
  chip_mode?: unknown;
};

const VALID_XI_CHIPS = new Set(["none", "bench_boost", "triple_captain"]);

export async function POST(request: Request) {
  if (!isAllowedSameOriginRequest(request)) {
    return NextResponse.json({ ok: false, error: "forbidden_origin" }, { status: 403 });
  }
  if (!hasJsonContentType(request)) {
    return NextResponse.json({ ok: false, error: "unsupported_media_type" }, { status: 415 });
  }

  const ip = clientIp(request);
  if (ip) {
    const rl = await allowOptimizerXi(ip);
    if (!rl.allowed) {
      return NextResponse.json(
        { ok: false, error: "rate_limited", retryAfter: rl.retryAfter ?? 30 },
        {
          status: 429,
          headers: { "Retry-After": String(rl.retryAfter ?? 30) },
        }
      );
    }
  }

  const body = (await request.json().catch(() => null)) as OptimizeXiBody | null;
  if (!body || !Array.isArray(body.squad_player_ids)) {
    return NextResponse.json({ ok: false, error: "invalid_squad" }, { status: 400 });
  }

  const ids: number[] = [];
  for (const item of body.squad_player_ids) {
    const n = Number(item);
    if (Number.isInteger(n) && n > 0 && !ids.includes(n)) {
      ids.push(n);
    }
  }
  if (ids.length !== 15) {
    return NextResponse.json(
      { ok: false, error: "squad_must_contain_15_unique_players" },
      { status: 400 }
    );
  }

  const rawGw = body.gw !== undefined && body.gw !== null ? Number(body.gw) : undefined;
  const gw =
    rawGw !== undefined && Number.isInteger(rawGw) && rawGw >= 1 && rawGw <= 38
      ? rawGw
      : undefined;

  const chipMode =
    typeof body.chip_mode === "string" && VALID_XI_CHIPS.has(body.chip_mode)
      ? (body.chip_mode as "none" | "bench_boost" | "triple_captain")
      : "none";

  try {
    const result = await callOptimizeXi({
      squadPlayerIds: ids,
      gw,
      chipMode,
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof OptimizerHttpError && error.status === 400) {
      return NextResponse.json(
        { ok: false, error: error.detail || "invalid_request" },
        { status: 400 }
      );
    }
    console.error("[api/planner/optimize-xi] Python optimizer unavailable:", error);
    return NextResponse.json(
      { ok: false, error: "optimizer_unavailable" },
      { status: 503 }
    );
  }
}
