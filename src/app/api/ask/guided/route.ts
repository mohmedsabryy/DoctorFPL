import { NextResponse } from "next/server";
import { DEFAULT_LOCALE, isLocale } from "@/i18n/config";
import {
  hasJsonContentType,
  isAllowedSameOriginRequest,
} from "@/lib/ask-origin";
import { resolveAskActor } from "@/lib/ask-request";
import { recordAskSecurityMetric } from "@/lib/ask-security";
import { ASK_VISITOR_COOKIE, type AskDraftMode } from "@/lib/ask-types";
import { clientIp } from "@/lib/client-ip";
import { isValidManagerId } from "@/lib/fpl-api";
import { allowAskBootstrapLookup } from "@/lib/rate-limit";
import { answerAskGuidedQuestion } from "@/server/services/ask-guided";
import { loadAskSessionContext } from "@/server/services/ask-tools";

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 4096;
const VALID_QUESTION_ID_RE = /^[a-z0-9_:-]{2,64}$/i;

function sanitizeParams(
  raw: unknown
): Record<string, string | number> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, string | number> = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= 8) break;
    if (!/^[a-zA-Z0-9_]{1,32}$/.test(k)) continue;
    if (typeof v === "number" && Number.isFinite(v)) {
      out[k] = v;
      count++;
    } else if (typeof v === "string") {
      const trimmed = v.trim();
      if (trimmed.length > 0 && trimmed.length <= 160) {
        out[k] = trimmed;
        count++;
      }
    }
  }
  return out;
}

/**
 * Zero-AI Guided Ask Doctor Endpoint (`POST /api/ask/guided`).
 *
 * Strictly deterministic: invokes DoctorFPL server calculators, cached live FPL
 * data, Exclusive Teams zero-leak views, Dream Team, Fixtures, and Admin Custom
 * FAQs — NEVER invokes Gemini or consumes AI quota.
 */
export async function POST(request: Request) {
  if (!isAllowedSameOriginRequest(request)) {
    void recordAskSecurityMetric("blockedOriginCsrf");
    return NextResponse.json({ error: "forbidden_origin" }, { status: 403 });
  }
  if (!hasJsonContentType(request)) {
    return NextResponse.json({ error: "invalid_input" }, { status: 415 });
  }

  let body: {
    questionId?: unknown;
    params?: unknown;
    locale?: unknown;
    fplManagerId?: unknown;
    draftMode?: unknown;
  };
  try {
    const raw = await request.text();
    if (Buffer.byteLength(raw, "utf8") > MAX_BODY_BYTES) {
      return NextResponse.json({ error: "invalid_input" }, { status: 413 });
    }
    body = JSON.parse(raw) as typeof body;
  } catch {
    return NextResponse.json({ error: "invalid_input" }, { status: 400 });
  }

  const questionId =
    typeof body.questionId === "string" ? body.questionId.trim() : "";
  if (!questionId || !VALID_QUESTION_ID_RE.test(questionId)) {
    return NextResponse.json({ error: "invalid_input" }, { status: 400 });
  }

  const locale = isLocale(body.locale) ? body.locale : DEFAULT_LOCALE;
  const overrideFplId =
    typeof body.fplManagerId === "number" && isValidManagerId(body.fplManagerId)
      ? body.fplManagerId
      : undefined;
  const draftMode: AskDraftMode =
    body.draftMode === "draft" || body.draftMode === "official"
      ? body.draftMode
      : "auto";

  const actor = await resolveAskActor(request, overrideFplId);

  // Guard against anonymous scraping of arbitrary FPL IDs via override/cookie
  if (actor.fplManagerId !== null && actor.managerSource !== "account") {
    const callerKey = actor.userId
      ? `u:${actor.userId}`
      : `g:${clientIp(request) ?? actor.visitorId}`;
    const allowed = await allowAskBootstrapLookup(
      callerKey,
      actor.fplManagerId
    );
    if (!allowed) {
      void recordAskSecurityMetric("blockedBootstrapScrape");
      return NextResponse.json({ error: "rate_limited" }, { status: 429 });
    }
  }

  try {
    const ctx = await loadAskSessionContext({
      locale,
      fplManagerId: actor.fplManagerId,
      managerSource: actor.managerSource,
      userId: actor.userId,
      draftMode,
    });

    const answer = await answerAskGuidedQuestion({
      questionId,
      params: sanitizeParams(body.params),
      ctx,
    });

    const response = NextResponse.json(answer);
    if (actor.needsVisitorCookie) {
      response.cookies.set(ASK_VISITOR_COOKIE, actor.visitorId, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 60 * 60 * 24 * 365,
      });
    }
    return response;
  } catch (error) {
    console.error("[ask/guided] error answering guided question", error);
    return NextResponse.json({ error: "internal_error" }, { status: 500 });
  }
}
