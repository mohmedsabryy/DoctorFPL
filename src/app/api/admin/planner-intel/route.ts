import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import { getStaffActor } from "@/lib/admin-auth";
import {
  hasJsonContentType,
  isAllowedSameOriginRequest,
} from "@/lib/ask-origin";
import { invalidateLocalOptimizerVersionCache } from "@/lib/optimizer-cache";
import {
  isMatchContextTag,
  isPlayerAvailabilityOverrideStatus,
  isProjectedSpecialGwKind,
} from "@/lib/planner-intel-types";
import { prisma } from "@/lib/prisma";
import { invalidateAskDatasetL1Cache } from "@/server/services/ask-tools";
import { TAGS } from "@/server/services/cache";
import {
  callOptimizerHealth,
  callReloadOptimizer,
} from "@/server/services/optimizer-client";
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

const execFileAsync = promisify(execFile);

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const MAX_BODY_BYTES = 16_384;
const VALID_ROT_FLAGS = new Set(["low", "medium", "high"]);

function flushIntelCaches(): void {
  revalidateTag(TAGS.content);
  revalidateTag(TAGS.bootstrap);
  revalidateTag(TAGS.fixtures);
  invalidateAskDatasetL1Cache();
  invalidateLocalOptimizerVersionCache();
}

async function listXminsOverrides() {
  const rows = await prisma.playerXminsOverride.findMany({
    orderBy: { updatedAt: "desc" },
  });
  return rows.map((r) => ({
    id: r.id,
    playerId: r.playerId,
    gameweekId: r.gameweekId,
    overrideXmins: r.overrideXmins,
    rotationFlag:
      r.rotationFlag === "low" ||
      r.rotationFlag === "medium" ||
      r.rotationFlag === "high"
        ? r.rotationFlag
        : null,
    doctorNote: r.doctorNote,
    updatedBy: r.updatedBy,
    updatedAt: r.updatedAt.toISOString(),
  }));
}

function resolveOptimizerPythonBin(): { pythonBin: string; serviceDir: string } {
  const localServiceDir = path.join(process.cwd(), "services", "fpl-optimizer");
  const envBin = process.env.OPTIMIZER_PYTHON_BIN?.trim();
  if (envBin) {
    const inferredDir = path.resolve(path.dirname(envBin), "..", "..");
    const serviceDir = existsSync(path.join(inferredDir, "app"))
      ? inferredDir
      : localServiceDir;
    return { pythonBin: envBin, serviceDir };
  }
  const unixVenv = path.join(localServiceDir, ".venv", "bin", "python");
  if (existsSync(unixVenv)) return { pythonBin: unixVenv, serviceDir: localServiceDir };
  const sharedUnixVenv = "/opt/doctorfpl/services/fpl-optimizer/.venv/bin/python";
  if (existsSync(sharedUnixVenv)) {
    return {
      pythonBin: sharedUnixVenv,
      serviceDir: "/opt/doctorfpl/services/fpl-optimizer",
    };
  }
  const winVenv = path.join(localServiceDir, ".venv", "Scripts", "python.exe");
  if (existsSync(winVenv)) return { pythonBin: winVenv, serviceDir: localServiceDir };
  return { pythonBin: "python3", serviceDir: localServiceDir };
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

  if (action === "upsert_xmins_override") {
    const playerId = Math.trunc(Number(body.playerId));
    if (!Number.isInteger(playerId) || playerId <= 0) {
      return NextResponse.json(
        { ok: false, error: "invalid_player_id" },
        { status: 400 }
      );
    }
    const rawGw = body.gameweekId;
    const gameweekId =
      rawGw === null || rawGw === undefined || rawGw === ""
        ? null
        : Math.trunc(Number(rawGw));
    if (
      gameweekId !== null &&
      (!Number.isInteger(gameweekId) || gameweekId < 1 || gameweekId > 38)
    ) {
      return NextResponse.json(
        { ok: false, error: "invalid_gameweek" },
        { status: 400 }
      );
    }
    const rawMins = body.overrideXmins;
    const overrideXmins =
      rawMins === null || rawMins === undefined || rawMins === ""
        ? null
        : Math.max(0, Math.min(90, Math.trunc(Number(rawMins))));
    const rotationFlag =
      typeof body.rotationFlag === "string" &&
      VALID_ROT_FLAGS.has(body.rotationFlag)
        ? body.rotationFlag
        : null;
    const doctorNote =
      typeof body.doctorNote === "string" && body.doctorNote.trim().length > 0
        ? body.doctorNote.trim().slice(0, 220)
        : null;

    await prisma.playerXminsOverride.upsert({
      where: { playerId },
      create: {
        playerId,
        gameweekId,
        overrideXmins,
        rotationFlag,
        doctorNote,
        updatedBy: actor.email || actor.id,
      },
      update: {
        gameweekId,
        overrideXmins,
        rotationFlag,
        doctorNote,
        updatedBy: actor.email || actor.id,
      },
    });

    // Recompute xP offline (~2s, zero external HTTP) so override_xmins / rotation_flag take effect immediately!
    let nextDataVersion: string | undefined;
    try {
      const { pythonBin, serviceDir } = resolveOptimizerPythonBin();
      const { stdout } = await execFileAsync(
        pythonBin,
        ["-m", "app.pipeline.run_pipeline", "--offline"],
        { cwd: serviceDir, timeout: 45_000, maxBuffer: 2 * 1024 * 1024 }
      );
      const lastLine = stdout.trim().split(/\r?\n/).pop() || "{}";
      const parsed = JSON.parse(lastLine) as { data_version?: string };
      nextDataVersion = parsed.data_version;
    } catch {
      // Fallback to hot reload if offline recompute is skipped/busy
    }

    await callReloadOptimizer(nextDataVersion);
    flushIntelCaches();
    const [xminsOverrides, health] = await Promise.all([
      listXminsOverrides(),
      callOptimizerHealth(),
    ]);
    return NextResponse.json({ ok: true, xminsOverrides, health });
  }

  if (action === "delete_xmins_override") {
    const playerId = Math.trunc(Number(body.playerId));
    if (!Number.isInteger(playerId) || playerId <= 0) {
      return NextResponse.json(
        { ok: false, error: "invalid_player_id" },
        { status: 400 }
      );
    }
    await prisma.playerXminsOverride.deleteMany({ where: { playerId } });
    let nextDataVersion: string | undefined;
    try {
      const { pythonBin, serviceDir } = resolveOptimizerPythonBin();
      const { stdout } = await execFileAsync(
        pythonBin,
        ["-m", "app.pipeline.run_pipeline", "--offline"],
        { cwd: serviceDir, timeout: 45_000, maxBuffer: 2 * 1024 * 1024 }
      );
      const lastLine = stdout.trim().split(/\r?\n/).pop() || "{}";
      const parsed = JSON.parse(lastLine) as { data_version?: string };
      nextDataVersion = parsed.data_version;
    } catch {
      // Fallback to hot reload
    }
    await callReloadOptimizer(nextDataVersion);
    flushIntelCaches();
    const [xminsOverrides, health] = await Promise.all([
      listXminsOverrides(),
      callOptimizerHealth(),
    ]);
    return NextResponse.json({ ok: true, xminsOverrides, health });
  }

  if (action === "recompute_xpts") {
    const { pythonBin, serviceDir } = resolveOptimizerPythonBin();
    try {
      const { stdout } = await execFileAsync(
        pythonBin,
        ["-m", "app.pipeline.run_pipeline"],
        {
          cwd: serviceDir,
          timeout: 90_000,
          maxBuffer: 2 * 1024 * 1024,
        }
      );
      const lastLine = stdout.trim().split(/\r?\n/).pop() || "{}";
      let parsed: { data_version?: string; players_count?: number } = {};
      try {
        parsed = JSON.parse(lastLine) as {
          data_version?: string;
          players_count?: number;
        };
      } catch {
        // Non-JSON log tail is fine; health check below confirms active version
      }
      await callReloadOptimizer(parsed.data_version);
      flushIntelCaches();
      const health = await callOptimizerHealth();
      return NextResponse.json({
        ok: true,
        dataVersion: parsed.data_version ?? health?.data_version,
        playersCount: parsed.players_count ?? health?.players_loaded,
        health,
      });
    } catch (err) {
      console.error("[admin/planner-intel] recompute_xpts failed:", err);
      return NextResponse.json(
        { ok: false, error: "recompute_failed" },
        { status: 500 }
      );
    }
  }

  return NextResponse.json(
    { ok: false, error: "unknown_action" },
    { status: 400 }
  );
}
