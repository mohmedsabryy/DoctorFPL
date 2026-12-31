import { NextResponse } from "next/server";
import { importManagerForPlannerAction } from "@/actions/planner";
import { hasJsonContentType, isAllowedSameOriginRequest } from "@/lib/ask-origin";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * Deploy-proof REST endpoint for importing / syncing an FPL manager into `/planner`.
 *
 * Unlike Next.js Server Actions (whose action hash IDs rotate on every new
 * production build, causing `Failed to find Server Action` errors for managers
 * who keep `/planner` open across deploys), this URL stays permanent across all
 * deployments.
 */
export async function POST(request: Request) {
  if (!isAllowedSameOriginRequest(request)) {
    return NextResponse.json(
      // i18n-exempt: machine-facing error code.
      { ok: false, error: "FORBIDDEN_ORIGIN" },
      { status: 403, headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  }
  if (!hasJsonContentType(request)) {
    return NextResponse.json(
      // i18n-exempt: machine-facing error code.
      { ok: false, error: "UNSUPPORTED_MEDIA_TYPE" },
      { status: 415, headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  }

  let body: { managerId?: unknown; forceRefresh?: unknown };
  try {
    body = (await request.json()) as {
      managerId?: unknown;
      forceRefresh?: unknown;
    };
  } catch {
    return NextResponse.json(
      // i18n-exempt: machine-facing error code.
      { ok: false, error: "INVALID_JSON" },
      { status: 400, headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  }

  const managerId = Number(body.managerId);
  const forceRefresh = body.forceRefresh === true;

  try {
    const result = await importManagerForPlannerAction(managerId, forceRefresh);
    return NextResponse.json(result, {
      status: result.ok ? 200 : 400,
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  } catch (error) {
    console.error("[api/planner/import] unexpected error:", error);
    return NextResponse.json(
      // i18n-exempt: machine-facing fallback; client displays localized message.
      { ok: false, error: "IMPORT_FAILED" },
      { status: 500, headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  }
}
