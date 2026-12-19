import { revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import { getStaffActor } from "@/lib/admin-auth";
import {
  hasJsonContentType,
  isAllowedSameOriginRequest,
} from "@/lib/ask-origin";
import {
  isMatchContextTag,
  isPlayerAvailabilityOverrideStatus,
  isProjectedSpecialGwKind,
} from "@/lib/planner-intel-types";
import { invalidateAskDatasetL1Cache } from "@/server/services/ask-tools";
import { TAGS } from "@/server/services/cache";
import {
  clearExpiredAvailabilityOverrides,
  deleteMatchContextEntry,
  deletePlayerAvailabilityOverride,
  deleteProjectedScheduleEntry,
  loadPlannerIntelConfig,
  upsertMatchContextEntry,
  upsertPlayerAvailabilityOverride,
  upsertProjectedScheduleEntry,
} from "@/server/services/planner-intel";

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 16_384;

function flushIntelCaches(): void {
  revalidateTag(TAGS.content);
  invalidateAskDatasetL1Cache();
}

export async function GET() {
  const actor = await getStaffActor();
  if (!actor || (actor.role !== "ADMIN" && actor.role !== "EDITOR")) {
    return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  }
  const config = await loadPlannerIntelConfig();
  return NextResponse.json({ ok: true, ...config });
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

  const action = typeof body.action === "string" ? body.action : "";

  if (action === "upsert_override") {
    const playerId = Math.trunc(Number(body.playerId));
    const gwId = Math.trunc(Number(body.gwId));
    if (
      !Number.isInteger(playerId) ||
      playerId <= 0 ||
      !Number.isInteger(gwId) ||
      gwId < 1 ||
      gwId > 38 ||
      !isPlayerAvailabilityOverrideStatus(body.status)
    ) {
      return NextResponse.json(
        { ok: false, error: "invalid_override" },
        { status: 400 }
      );
    }
    const availabilityOverrides = await upsertPlayerAvailabilityOverride({
      playerId,
      gwId,
      status: body.status,
      noteAr: typeof body.noteAr === "string" ? body.noteAr : undefined,
      noteEn: typeof body.noteEn === "string" ? body.noteEn : undefined,
    });
    flushIntelCaches();
    return NextResponse.json({ ok: true, availabilityOverrides });
  }

  if (action === "delete_override") {
    const playerId = Math.trunc(Number(body.playerId));
    const gwId = Math.trunc(Number(body.gwId));
    if (
      !Number.isInteger(playerId) ||
      playerId <= 0 ||
      !Number.isInteger(gwId) ||
      gwId < 1 ||
      gwId > 38
    ) {
      return NextResponse.json(
        { ok: false, error: "invalid_override" },
        { status: 400 }
      );
    }
    const availabilityOverrides = await deletePlayerAvailabilityOverride(
      playerId,
      gwId
    );
    flushIntelCaches();
    return NextResponse.json({ ok: true, availabilityOverrides });
  }

  if (action === "clear_expired") {
    const openGwId = Math.trunc(Number(body.openGwId));
    if (!Number.isInteger(openGwId) || openGwId < 1 || openGwId > 38) {
      return NextResponse.json(
        { ok: false, error: "invalid_gw" },
        { status: 400 }
      );
    }
    const availabilityOverrides =
      await clearExpiredAvailabilityOverrides(openGwId);
    flushIntelCaches();
    return NextResponse.json({ ok: true, availabilityOverrides });
  }

  if (action === "upsert_projected") {
    const gwId = Math.trunc(Number(body.gwId));
    const probabilityPct = Math.round(Number(body.probabilityPct));
    if (
      !Number.isInteger(gwId) ||
      gwId < 1 ||
      gwId > 38 ||
      !isProjectedSpecialGwKind(body.kind) ||
      !Number.isFinite(probabilityPct)
    ) {
      return NextResponse.json(
        { ok: false, error: "invalid_projected" },
        { status: 400 }
      );
    }
    const teamIds = Array.isArray(body.teamIds)
      ? body.teamIds
          .map((v) => Math.trunc(Number(v)))
          .filter((n) => Number.isInteger(n) && n > 0)
      : [];
    const projectedSchedule = await upsertProjectedScheduleEntry({
      gwId,
      kind: body.kind,
      probabilityPct,
      teamIds,
      noteAr: typeof body.noteAr === "string" ? body.noteAr : "",
      noteEn: typeof body.noteEn === "string" ? body.noteEn : "",
    });
    flushIntelCaches();
    return NextResponse.json({ ok: true, projectedSchedule });
  }

  if (action === "delete_projected") {
    const gwId = Math.trunc(Number(body.gwId));
    if (!Number.isInteger(gwId) || gwId < 1 || gwId > 38) {
      return NextResponse.json(
        { ok: false, error: "invalid_gw" },
        { status: 400 }
      );
    }
    const projectedSchedule = await deleteProjectedScheduleEntry(gwId);
    flushIntelCaches();
    return NextResponse.json({ ok: true, projectedSchedule });
  }

  if (action === "upsert_match_context") {
    const teamId = Math.trunc(Number(body.teamId));
    const gwId = Math.trunc(Number(body.gwId));
    if (
      !Number.isInteger(teamId) ||
      teamId <= 0 ||
      !Number.isInteger(gwId) ||
      gwId < 1 ||
      gwId > 38 ||
      !isMatchContextTag(body.tag)
    ) {
      return NextResponse.json(
        { ok: false, error: "invalid_match_context" },
        { status: 400 }
      );
    }
    const matchContexts = await upsertMatchContextEntry({
      teamId,
      gwId,
      tag: body.tag,
      noteAr: typeof body.noteAr === "string" ? body.noteAr : undefined,
      noteEn: typeof body.noteEn === "string" ? body.noteEn : undefined,
    });
    flushIntelCaches();
    return NextResponse.json({ ok: true, matchContexts });
  }

  if (action === "delete_match_context") {
    const teamId = Math.trunc(Number(body.teamId));
    const gwId = Math.trunc(Number(body.gwId));
    if (
      !Number.isInteger(teamId) ||
      teamId <= 0 ||
      !Number.isInteger(gwId) ||
      gwId < 1 ||
      gwId > 38
    ) {
      return NextResponse.json(
        { ok: false, error: "invalid_match_context" },
        { status: 400 }
      );
    }
    const matchContexts = await deleteMatchContextEntry(teamId, gwId);
    flushIntelCaches();
    return NextResponse.json({ ok: true, matchContexts });
  }

  return NextResponse.json(
    { ok: false, error: "unknown_action" },
    { status: 400 }
  );
}
