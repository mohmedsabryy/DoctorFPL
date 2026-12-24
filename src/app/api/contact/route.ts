import { NextResponse, type NextRequest } from "next/server";
import {
  hasJsonContentType,
  isAllowedSameOriginRequest,
} from "@/lib/ask-origin";
import { sendEmail } from "@/lib/email";
import { contactSubmissionEmail } from "@/lib/email-templates";
import { consumeRateLimit } from "@/lib/rate-limit";

const ALLOWED_TOPICS = new Set([
  "support",
  "bug",
  "feature",
  "partnership",
  "privacy",
]);

function resolveClientIp(request: NextRequest): string {
  const trustCf =
    process.env.TRUST_CLOUDFLARE_PROXY?.trim().toLowerCase() === "true";
  if (trustCf) {
    const cf = request.headers.get("cf-connecting-ip")?.trim();
    if (cf) return cf;
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "unknown";
}

export async function POST(request: NextRequest) {
  if (!isAllowedSameOriginRequest(request) || !hasJsonContentType(request)) {
    return NextResponse.json({ ok: false }, { status: 403 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  // Honeypot anti-spam: silently accept bots without sending email.
  if (typeof body.website === "string" && body.website.trim().length > 0) {
    return NextResponse.json({ ok: true });
  }

  const name = typeof body.name === "string" ? body.name.trim() : "";
  const email =
    typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const rawTopic = typeof body.topic === "string" ? body.topic.trim() : "";
  const topic = ALLOWED_TOPICS.has(rawTopic) ? rawTopic : "support";
  const message = typeof body.message === "string" ? body.message.trim() : "";
  const locale = body.locale === "en" ? "en" : "ar";

  if (
    name.length < 2 ||
    name.length > 100 ||
    email.length > 160 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    message.length < 10 ||
    message.length > 3000
  ) {
    return NextResponse.json({ ok: false, error: "invalid_input" }, { status: 400 });
  }

  const ip = resolveClientIp(request);
  const limit = await consumeRateLimit(`contact:ip:${ip}`, {
    window: 15 * 60,
    max: 5,
  });
  if (!limit.allowed) {
    return NextResponse.json(
      { ok: false, error: "rate_limited" },
      { status: 429 }
    );
  }

  const inbox = process.env.CONTACT_INBOX_EMAIL?.trim();
  if (!inbox) {
    console.error("[contact] CONTACT_INBOX_EMAIL is not configured");
    return NextResponse.json(
      { ok: false, error: "contact_not_configured" },
      { status: 503 }
    );
  }

  const rendered = contactSubmissionEmail({
    name,
    email,
    topic,
    locale,
    message,
  });

  const result = await sendEmail({
    to: inbox,
    replyTo: email,
    ...rendered,
  });

  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: "send_failed" },
      { status: 502 }
    );
  }

  return NextResponse.json({ ok: true });
}
