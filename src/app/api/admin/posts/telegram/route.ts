import { NextResponse } from "next/server";
import { pushEditorialTelegramAction } from "@/actions/admin-content";
import { hasJsonContentType, isAllowedSameOriginRequest } from "@/lib/ask-origin";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Stable REST endpoint for manually pushing an editorial post to Telegram.
 * Avoids Next.js Server Action hash mismatches across deployments.
 */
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

  let postId = "";
  try {
    const body = (await request.json()) as { postId?: unknown };
    if (typeof body?.postId === "string") {
      postId = body.postId.trim();
    }
  } catch {
    return NextResponse.json(
      // i18n-exempt: machine-facing error code.
      { ok: false, error: "Invalid JSON payload" },
      { status: 400 }
    );
  }

  if (!postId) {
    return NextResponse.json(
      // i18n-exempt: machine-facing error code.
      { ok: false, error: "Missing postId" },
      { status: 400 }
    );
  }

  try {
    const result = await pushEditorialTelegramAction(postId);
    return NextResponse.json(result, {
      status: result.ok ? 200 : 400,
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  } catch (error) {
    console.error("[api/admin/posts/telegram] unexpected error:", error);
    return NextResponse.json(
      // i18n-exempt: machine-facing fallback; UI displays localized toast.
      { ok: false, error: "TELEGRAM_PUSH_FAILED" },
      { status: 500, headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  }
}
