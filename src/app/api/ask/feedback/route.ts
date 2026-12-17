import { NextResponse } from "next/server";
import {
  hasJsonContentType,
  isAllowedSameOriginRequest,
} from "@/lib/ask-origin";
import { recordAskSecurityMetric, sanitizeUntrustedText } from "@/lib/ask-security";
import { allowAskFeedback } from "@/lib/rate-limit";
import { getSession } from "@/lib/session";
import { saveAskFeedback } from "@/server/services/ask-threads";

export const dynamic = "force-dynamic";

const MAX_FEEDBACK_BODY_BYTES = 4096;
const VALID_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;

export async function POST(request: Request) {
  if (!isAllowedSameOriginRequest(request)) {
    void recordAskSecurityMetric("blockedOriginCsrf");
    return NextResponse.json({ error: "forbidden_origin" }, { status: 403 });
  }
  if (!hasJsonContentType(request)) {
    return NextResponse.json({ error: "invalid_input" }, { status: 415 });
  }

  const session = await getSession().catch(() => null);
  const userId = session?.user?.id;
  if (!userId) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const allowed = await allowAskFeedback(userId);
  if (!allowed) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  const contentLen = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLen) && contentLen > MAX_FEEDBACK_BODY_BYTES) {
    return NextResponse.json({ error: "invalid_input" }, { status: 413 });
  }

  let body: { messageId?: unknown; helpful?: unknown; note?: unknown };
  try {
    const raw = await request.text();
    if (Buffer.byteLength(raw, "utf8") > MAX_FEEDBACK_BODY_BYTES) {
      return NextResponse.json({ error: "invalid_input" }, { status: 413 });
    }
    body = JSON.parse(raw) as {
      messageId?: unknown;
      helpful?: unknown;
      note?: unknown;
    };
  } catch {
    return NextResponse.json({ error: "invalid_input" }, { status: 400 });
  }

  if (
    typeof body.messageId !== "string" ||
    !VALID_ID_RE.test(body.messageId.trim()) ||
    typeof body.helpful !== "boolean"
  ) {
    return NextResponse.json({ error: "invalid_input" }, { status: 400 });
  }

  const cleanNote =
    typeof body.note === "string"
      ? sanitizeUntrustedText(body.note, 400) || null
      : null;

  const res = await saveAskFeedback({
    messageId: body.messageId.trim(),
    userId,
    helpful: body.helpful,
    note: cleanNote,
  });

  if (!res.ok) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  return NextResponse.json({ ok: true });
}
