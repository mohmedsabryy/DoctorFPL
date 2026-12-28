import { NextResponse } from "next/server";
import { canPublishContent, getStaffActor } from "@/lib/admin-auth";
import { hasJsonContentType, isAllowedSameOriginRequest } from "@/lib/ask-origin";
import {
  deleteShareCard,
  listShareCards,
  upsertShareCard,
  validateShareImageUrl,
  validateShareTargetUrl,
} from "@/server/services/share-cards";

export const dynamic = "force-dynamic";

export async function GET() {
  const actor = await getStaffActor();
  if (!actor || !canPublishContent(actor.role)) {
    return NextResponse.json(
      // i18n-exempt: machine-facing error code.
      { ok: false, error: "Forbidden" },
      { status: 403 }
    );
  }

  const cards = await listShareCards(80);
  return NextResponse.json(
    { ok: true, cards },
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}

export async function POST(request: Request) {
  if (!isAllowedSameOriginRequest(request)) {
    return NextResponse.json(
      // i18n-exempt: machine-facing error code.
      { ok: false, error: "Forbidden origin" },
      { status: 403 }
    );
  }
  if (!hasJsonContentType(request)) {
    return NextResponse.json(
      // i18n-exempt: machine-facing error code.
      { ok: false, error: "Unsupported media type" },
      { status: 415 }
    );
  }

  const actor = await getStaffActor();
  if (!actor || !canPublishContent(actor.role)) {
    return NextResponse.json(
      // i18n-exempt: machine-facing error code.
      { ok: false, error: "Forbidden" },
      { status: 403 }
    );
  }

  let body: {
    id?: unknown;
    slug?: unknown;
    title?: unknown;
    description?: unknown;
    imageUrl?: unknown;
    targetUrl?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json(
      // i18n-exempt: machine-facing error code.
      { ok: false, error: "Invalid JSON" },
      { status: 400 }
    );
  }

  const title = typeof body.title === "string" ? body.title.trim() : "";
  if (!title) {
    return NextResponse.json(
      // i18n-exempt: machine-facing error code.
      { ok: false, error: "MISSING_TITLE" },
      { status: 400 }
    );
  }

  const imageUrl =
    typeof body.imageUrl === "string"
      ? validateShareImageUrl(body.imageUrl)
      : null;
  if (!imageUrl) {
    return NextResponse.json(
      // i18n-exempt: machine-facing error code.
      { ok: false, error: "MISSING_IMAGE" },
      { status: 400 }
    );
  }

  const targetUrl =
    typeof body.targetUrl === "string"
      ? validateShareTargetUrl(body.targetUrl)
      : null;
  if (!targetUrl) {
    return NextResponse.json(
      // i18n-exempt: machine-facing error code.
      { ok: false, error: "INVALID_TARGET" },
      { status: 400 }
    );
  }

  const id = typeof body.id === "string" && body.id.trim() ? body.id.trim() : null;
  const slug = typeof body.slug === "string" ? body.slug : null;
  const description = typeof body.description === "string" ? body.description : null;

  try {
    const card = await upsertShareCard({
      id,
      slug,
      title,
      description,
      imageUrl,
      targetUrl,
      createdById: actor.id,
    });
    return NextResponse.json(
      { ok: true, card },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (error) {
    console.error("[api/admin/share-cards] upsert failed:", error);
    return NextResponse.json(
      // i18n-exempt: machine-facing error code.
      { ok: false, error: "SAVE_FAILED" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  if (!isAllowedSameOriginRequest(request)) {
    return NextResponse.json(
      // i18n-exempt: machine-facing error code.
      { ok: false, error: "Forbidden origin" },
      { status: 403 }
    );
  }

  const actor = await getStaffActor();
  if (!actor || !canPublishContent(actor.role)) {
    return NextResponse.json(
      // i18n-exempt: machine-facing error code.
      { ok: false, error: "Forbidden" },
      { status: 403 }
    );
  }

  const url = new URL(request.url);
  const id = url.searchParams.get("id")?.trim() ?? "";
  if (!id) {
    return NextResponse.json(
      // i18n-exempt: machine-facing error code.
      { ok: false, error: "Missing id" },
      { status: 400 }
    );
  }

  const deleted = await deleteShareCard(id);
  return NextResponse.json(
    { ok: deleted },
    {
      status: deleted ? 200 : 404,
      headers: { "Cache-Control": "no-store, max-age=0" },
    }
  );
}
