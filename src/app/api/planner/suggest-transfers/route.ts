import { NextResponse } from "next/server";
import { hasJsonContentType, isAllowedSameOriginRequest } from "@/lib/ask-origin";
import { clientIp } from "@/lib/client-ip";
import type {
  OptimizerChipCode,
  OptimizerChipMode,
  OptimizerSquadSlotIn,
} from "@/lib/optimizer-types";
import { allowOptimizerSuggest } from "@/lib/rate-limit";
import {
  callDoctorSuggestBundle,
  OptimizerHttpError,
} from "@/server/services/optimizer-client";

export const dynamic = "force-dynamic";

type SuggestTransfersBody = {
  squad?: unknown;
  bank?: unknown;
  free_transfers?: unknown;
  available_chips?: unknown;
  gw?: unknown;
  chip_mode?: unknown;
  locked_player_ids?: unknown;
  excluded_player_ids?: unknown;
};

const VALID_CHIPS = new Set<OptimizerChipCode>([
  "wildcard",
  "free_hit",
  "bench_boost",
  "triple_captain",
]);
const VALID_CHIP_MODES = new Set<OptimizerChipMode>([
  "none",
  "wildcard",
  "free_hit",
  "bench_boost",
  "triple_captain",
]);

function sanitizeIdList(raw: unknown, maxLen = 25): number[] {
  if (!Array.isArray(raw)) return [];
  const out: number[] = [];
  for (const item of raw) {
    const n = Number(item);
    if (Number.isInteger(n) && n > 0 && !out.includes(n)) {
      out.push(n);
      if (out.length >= maxLen) break;
    }
  }
  return out;
}

export async function POST(request: Request) {
  if (!isAllowedSameOriginRequest(request)) {
    return NextResponse.json({ ok: false, error: "forbidden_origin" }, { status: 403 });
  }
  if (!hasJsonContentType(request)) {
    return NextResponse.json({ ok: false, error: "unsupported_media_type" }, { status: 415 });
  }

  const ip = clientIp(request);
  if (ip) {
    const rl = await allowOptimizerSuggest(ip);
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

  const body = (await request.json().catch(() => null)) as SuggestTransfersBody | null;
  if (!body || !Array.isArray(body.squad)) {
    return NextResponse.json({ ok: false, error: "invalid_squad" }, { status: 400 });
  }

  const squad: OptimizerSquadSlotIn[] = [];
  const seen = new Set<number>();
  for (const item of body.squad) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const pid = Number(rec.player_id);
    const sp = Number(rec.selling_price);
    if (
      Number.isInteger(pid) &&
      pid > 0 &&
      !seen.has(pid) &&
      Number.isInteger(sp) &&
      sp >= 30 &&
      sp <= 200
    ) {
      seen.add(pid);
      squad.push({ player_id: pid, selling_price: sp });
    }
  }
  if (squad.length !== 15) {
    return NextResponse.json(
      { ok: false, error: "squad_must_contain_15_unique_players" },
      { status: 400 }
    );
  }

  const bankRaw = Number(body.bank);
  const bank =
    Number.isInteger(bankRaw) && bankRaw >= -200 && bankRaw <= 500
      ? bankRaw
      : Math.max(-200, Math.min(500, Math.round(Number.isFinite(bankRaw) ? bankRaw : 0)));

  const ftRaw = Number(body.free_transfers);
  const freeTransfers =
    Number.isInteger(ftRaw) && ftRaw >= 0 && ftRaw <= 5
      ? ftRaw
      : Math.max(0, Math.min(5, Math.round(Number.isFinite(ftRaw) ? ftRaw : 1)));

  const availableChips: OptimizerChipCode[] = [];
  if (Array.isArray(body.available_chips)) {
    for (const c of body.available_chips) {
      if (
        typeof c === "string" &&
        VALID_CHIPS.has(c as OptimizerChipCode) &&
        !availableChips.includes(c as OptimizerChipCode)
      ) {
        availableChips.push(c as OptimizerChipCode);
      }
    }
  }

  const rawGw = body.gw !== undefined && body.gw !== null ? Number(body.gw) : undefined;
  const gw =
    rawGw !== undefined && Number.isInteger(rawGw) && rawGw >= 1 && rawGw <= 38
      ? rawGw
      : undefined;

  const chipMode: OptimizerChipMode =
    typeof body.chip_mode === "string" &&
    VALID_CHIP_MODES.has(body.chip_mode as OptimizerChipMode)
      ? (body.chip_mode as OptimizerChipMode)
      : "none";

  const lockedPlayerIds = sanitizeIdList(body.locked_player_ids, 15);
  const excludedPlayerIds = sanitizeIdList(body.excluded_player_ids, 30);

  try {
    const bundle = await callDoctorSuggestBundle({
      squad,
      bank,
      freeTransfers,
      availableChips,
      gw,
      chipMode,
      lockedPlayerIds,
      excludedPlayerIds,
    });
    return NextResponse.json(bundle);
  } catch (error) {
    if (error instanceof OptimizerHttpError && error.status === 400) {
      const detail = error.detail || "invalid_request";
      console.warn("[api/planner/suggest-transfers] Optimizer rejected request (400):", detail);
      const detailLower = detail.toLowerCase();
      const isStaleData =
        detailLower.includes("selling_price") ||
        detailLower.includes("player_ids") ||
        detailLower.includes("gw_outside_suggest_window");
      return NextResponse.json(
        {
          ok: false,
          error: isStaleData ? "stale_squad_data" : detail,
          detail,
        },
        { status: 400 }
      );
    }
    console.error("[api/planner/suggest-transfers] Python optimizer unavailable:", error);
    return NextResponse.json(
      { ok: false, error: "optimizer_unavailable" },
      { status: 503 }
    );
  }
}
