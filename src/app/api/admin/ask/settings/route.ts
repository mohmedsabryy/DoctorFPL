import { NextResponse } from "next/server";
import { getStaffActor } from "@/lib/admin-auth";
import { sendAdminAskTestAlert } from "@/lib/ask-alerts";
import {
  hasJsonContentType,
  isAllowedSameOriginRequest,
} from "@/lib/ask-origin";
import {
  getAskGlobalSettings,
  getAskServiceStatus,
  saveAskGlobalSettings,
} from "@/lib/ask-quota";
import type { AskExperienceMode, AskGlobalControlMode } from "@/lib/ask-types";
import {
  getGeminiKeyPoolStatus,
  resetGeminiKeyHealth,
} from "@/lib/gemini-keys";

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 4096;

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
  if (!actor || actor.role !== "ADMIN") {
    return NextResponse.json(
      { ok: false, error: "forbidden" },
      { status: 403 }
    );
  }

  let body: {
    action?: unknown;
    experienceMode?: unknown;
    mode?: unknown;
    dailyLimit?: unknown;
    warnPct?: unknown;
    pausePct?: unknown;
  };
  try {
    const raw = await request.text();
    if (Buffer.byteLength(raw, "utf8") > MAX_BODY_BYTES) {
      return NextResponse.json(
        { ok: false, error: "payload_too_large" },
        { status: 413 }
      );
    }
    body = JSON.parse(raw) as typeof body;
  } catch {
    return NextResponse.json(
      { ok: false, error: "bad_request" },
      { status: 400 }
    );
  }

  if (body.action === "test_alert") {
    const status = await getAskServiceStatus(new Date(), true);
    const keyPool = getGeminiKeyPoolStatus();
    const healthyKeys = keyPool.filter((k) => k.status === "healthy").length;
    const res = await sendAdminAskTestAlert({
      usedToday: status.usedToday,
      dailyLimit: status.dailyLimit,
      usagePct: status.usagePct,
      pausePct: status.pausePct,
      healthyKeys,
      totalKeys: keyPool.length,
    });
    return NextResponse.json(res, { status: res.ok ? 200 : 502 });
  }

  if (body.action === "reset_key_health") {
    resetGeminiKeyHealth();
    return NextResponse.json({
      ok: true,
      keyPool: getGeminiKeyPoolStatus(),
    });
  }

  if (body.action === "update_settings") {
    const patch: {
      experienceMode?: AskExperienceMode;
      mode?: AskGlobalControlMode;
      dailyLimit?: number;
      warnPct?: number;
      pausePct?: number;
    } = {};

    if (body.experienceMode === "guided" || body.experienceMode === "ai") {
      patch.experienceMode = body.experienceMode;
    }
    if (
      body.mode === "auto" ||
      body.mode === "paused" ||
      body.mode === "force_open"
    ) {
      patch.mode = body.mode;
    }
    if (body.dailyLimit !== undefined) {
      const n = Number(body.dailyLimit);
      if (Number.isFinite(n)) patch.dailyLimit = n;
    }
    if (body.warnPct !== undefined) {
      const n = Number(body.warnPct);
      if (Number.isFinite(n)) patch.warnPct = n;
    }
    if (body.pausePct !== undefined) {
      const n = Number(body.pausePct);
      if (Number.isFinite(n)) patch.pausePct = n;
    }

    const settings = await saveAskGlobalSettings(patch);
    const serviceStatus = await getAskServiceStatus(new Date(), true);
    const keyPool = getGeminiKeyPoolStatus();

    return NextResponse.json({
      ok: true,
      settings,
      serviceStatus,
      keyPool,
    });
  }

  const [settings, serviceStatus] = await Promise.all([
    getAskGlobalSettings(true),
    getAskServiceStatus(new Date(), true),
  ]);
  return NextResponse.json({
    ok: true,
    settings,
    serviceStatus,
    keyPool: getGeminiKeyPoolStatus(),
  });
}
