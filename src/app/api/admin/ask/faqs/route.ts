import { revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import { getStaffActor } from "@/lib/admin-auth";
import {
  hasJsonContentType,
  isAllowedSameOriginRequest,
} from "@/lib/ask-origin";
import {
  createAskCustomFaq,
  deleteAskCustomFaq,
  listAllAskCustomFaqsAdmin,
  normalizeFaqCategory,
  updateAskCustomFaq,
} from "@/server/services/ask-faqs";
import { TAGS } from "@/server/services/cache";

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 16_384;

function trimBounded(raw: unknown, maxLen: number): string {
  if (typeof raw !== "string") return "";
  return raw.trim().slice(0, maxLen);
}

export async function GET() {
  const actor = await getStaffActor();
  if (!actor || actor.role !== "ADMIN") {
    return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  }
  const faqs = await listAllAskCustomFaqsAdmin();
  return NextResponse.json({ ok: true, faqs });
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
  if (!actor || actor.role !== "ADMIN") {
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

  const action = typeof body.action === "string" ? body.action : "create";

  if (action === "delete") {
    const id = trimBounded(body.id, 64);
    if (!id) {
      return NextResponse.json({ ok: false, error: "invalid_id" }, { status: 400 });
    }
    const deleted = await deleteAskCustomFaq(id);
    if (!deleted) {
      return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
    }
    revalidateTag(TAGS.askFaqs);
    const faqs = await listAllAskCustomFaqsAdmin();
    return NextResponse.json({ ok: true, faqs });
  }

  if (action === "toggle") {
    const id = trimBounded(body.id, 64);
    if (!id) {
      return NextResponse.json({ ok: false, error: "invalid_id" }, { status: 400 });
    }
    const updated = await updateAskCustomFaq(id, {
      active: Boolean(body.active),
    });
    if (!updated) {
      return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
    }
    revalidateTag(TAGS.askFaqs);
    const faqs = await listAllAskCustomFaqsAdmin();
    return NextResponse.json({ ok: true, faq: updated, faqs });
  }

  const questionAr = trimBounded(body.questionAr, 220);
  const questionEn = trimBounded(body.questionEn, 220);
  const answerAr = trimBounded(body.answerAr, 4000);
  const answerEn = trimBounded(body.answerEn, 4000);

  if (!questionAr || !questionEn || !answerAr || !answerEn) {
    return NextResponse.json(
      { ok: false, error: "missing_required_fields" },
      { status: 400 }
    );
  }

  const payload = {
    category: normalizeFaqCategory(body.category),
    questionAr,
    questionEn,
    answerAr,
    answerEn,
    ctaLabelAr: trimBounded(body.ctaLabelAr, 80) || null,
    ctaLabelEn: trimBounded(body.ctaLabelEn, 80) || null,
    ctaHref: trimBounded(body.ctaHref, 180) || null,
    sortOrder: Number.isFinite(Number(body.sortOrder))
      ? Number(body.sortOrder)
      : 0,
    active: body.active === undefined ? true : Boolean(body.active),
  };

  if (action === "update") {
    const id = trimBounded(body.id, 64);
    if (!id) {
      return NextResponse.json({ ok: false, error: "invalid_id" }, { status: 400 });
    }
    const updated = await updateAskCustomFaq(id, payload);
    if (!updated) {
      return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
    }
    revalidateTag(TAGS.askFaqs);
    const faqs = await listAllAskCustomFaqsAdmin();
    return NextResponse.json({ ok: true, faq: updated, faqs });
  }

  const created = await createAskCustomFaq({
    ...payload,
    createdBy: actor.id,
  });
  revalidateTag(TAGS.askFaqs);
  const faqs = await listAllAskCustomFaqsAdmin();
  return NextResponse.json({ ok: true, faq: created, faqs }, { status: 201 });
}
