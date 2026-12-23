import { revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import { getStaffActor } from "@/lib/admin-auth";
import {
  hasJsonContentType,
  isAllowedSameOriginRequest,
} from "@/lib/ask-origin";
import {
  isPlayerAvailabilityOverrideStatus,
  type PlayerAvailabilityOverrideEntry,
} from "@/lib/planner-intel-types";
import { invalidateAskDatasetL1Cache } from "@/server/services/ask-tools";
import { TAGS } from "@/server/services/cache";
import {
  loadPlannerIntelConfig,
  savePlayerAvailabilityOverrides,
} from "@/server/services/planner-intel";
import { analyzeGwPressConferencesWithGemini } from "@/server/services/press-conference-ai";

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 32_768;

function flushIntelCaches(): void {
  revalidateTag(TAGS.content);
  invalidateAskDatasetL1Cache();
}

export async function POST(request: Request) {
  if (!isAllowedSameOriginRequest(request)) {
    return NextResponse.json(
      { ok: false, error: "forbidden_origin" },
      { status: 403 }
    );
  }
  if (!hasJsonContentType(request)) {
    return NextResponse.json(
      { ok: false, error: "unsupported_media_type" },
      { status: 415 }
    );
  }

  const actor = await getStaffActor();
  if (!actor || (actor.role !== "ADMIN" && actor.role !== "EDITOR")) {
    return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  }

  let body: Record<string, unknown>;
  try {
    const raw = await request.text();
    if (Buffer.byteLength(raw, "utf8") > MAX_BODY_BYTES) {
      return NextResponse.json(
        { ok: false, error: "payload_too_large" },
        { status: 413 }
      );
    }
    body = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { ok: false, error: "bad_request" },
      { status: 400 }
    );
  }

  const action = typeof body.action === "string" ? body.action : "analyze";

  if (action === "analyze") {
    const gwId = Math.trunc(Number(body.gwId));
    if (!Number.isInteger(gwId) || gwId < 1 || gwId > 38) {
      return NextResponse.json(
        { ok: false, error: "invalid_gw" },
        { status: 400 }
      );
    }
    const analysis = await analyzeGwPressConferencesWithGemini(gwId);
    return NextResponse.json(analysis, { status: analysis.ok ? 200 : 502 });
  }

  if (action === "apply_batch") {
    const rawItems = Array.isArray(body.items) ? body.items : [];
    const nowIso = new Date().toISOString();
    const incoming: PlayerAvailabilityOverrideEntry[] = [];

    for (const raw of rawItems) {
      if (!raw || typeof raw !== "object") continue;
      const r = raw as Record<string, unknown>;
      const playerId = Math.trunc(Number(r.playerId));
      const gwId = Math.trunc(Number(r.gwId));
      if (
        !Number.isInteger(playerId) ||
        playerId <= 0 ||
        !Number.isInteger(gwId) ||
        gwId < 1 ||
        gwId > 38 ||
        !isPlayerAvailabilityOverrideStatus(r.status)
      ) {
        continue;
      }
      incoming.push({
        playerId,
        gwId,
        status: r.status,
        noteAr:
          typeof r.noteAr === "string" && r.noteAr.trim()
            ? r.noteAr.trim().slice(0, 140)
            : undefined,
        noteEn:
          typeof r.noteEn === "string" && r.noteEn.trim()
            ? r.noteEn.trim().slice(0, 140)
            : undefined,
        updatedAt: nowIso,
      });
    }

    if (incoming.length === 0) {
      return NextResponse.json(
        { ok: false, error: "empty_items" },
        { status: 400 }
      );
    }

    const current = (await loadPlannerIntelConfig()).availabilityOverrides;
    const keyOf = (e: { playerId: number; gwId: number }) =>
      `${e.playerId}:${e.gwId}`;
    const incomingKeys = new Set(incoming.map(keyOf));
    const merged = [
      ...current.filter((e) => !incomingKeys.has(keyOf(e))),
      ...incoming,
    ];

    const availabilityOverrides = await savePlayerAvailabilityOverrides(merged);
    flushIntelCaches();
    return NextResponse.json({
      ok: true,
      appliedCount: incoming.length,
      availabilityOverrides,
    });
  }

  return NextResponse.json(
    { ok: false, error: "unknown_action" },
    { status: 400 }
  );
}
