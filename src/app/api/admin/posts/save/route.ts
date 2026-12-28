import { NextResponse } from "next/server";
import {
  saveEditorialPostAction,
  type SaveEditorialPostInput,
} from "@/actions/admin-content";
import { hasJsonContentType, isAllowedSameOriginRequest } from "@/lib/ask-origin";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Stable REST endpoint for saving & publishing admin articles/quick-posts.
 *
 * Unlike Next.js Server Actions (whose action hash IDs rotate on every new
 * production build, causing `Failed to find Server Action` crashes whenever an
 * admin writes for 1–2 hours across a deploy), this URL stays permanent across
 * all deployments so admins never hit stale-deployment errors or lose work.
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

  let body: SaveEditorialPostInput;
  try {
    body = (await request.json()) as SaveEditorialPostInput;
  } catch {
    return NextResponse.json(
      // i18n-exempt: machine-facing error code.
      { ok: false, error: "Invalid JSON payload" },
      { status: 400 }
    );
  }

  try {
    const result = await saveEditorialPostAction(body);
    return NextResponse.json(result, {
      status: result.ok ? 200 : 400,
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  } catch (error) {
    console.error("[api/admin/posts/save] unexpected error:", error);
    return NextResponse.json(
      // i18n-exempt: machine-facing fallback; UI displays localized toast.
      { ok: false, error: "SAVE_FAILED" },
      { status: 500, headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  }
}
