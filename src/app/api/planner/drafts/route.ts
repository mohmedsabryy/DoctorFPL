import { NextResponse } from "next/server";
import {
  deletePlannerDraftAction,
  duplicatePlannerDraftAction,
  renamePlannerDraftAction,
  savePlannerDraftAction,
  setActivePlannerDraftAction,
  syncGuestDraftsAction,
} from "@/actions/planner";
import { hasJsonContentType, isAllowedSameOriginRequest } from "@/lib/ask-origin";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

type PlannerDraftApiBody =
  | {
      op: "save";
      id: string | null;
      name: string;
      formation: string;
      payload: unknown;
      makeActive?: boolean;
    }
  | { op: "rename"; id: string; name: string }
  | { op: "duplicate"; id: string }
  | { op: "delete"; id: string }
  | { op: "setActive"; id: string }
  | {
      op: "syncGuest";
      guestItems: ReadonlyArray<{
        name: string;
        formation: string;
        payload: unknown;
      }>;
    };

/**
 * Deploy-proof REST endpoint for `/planner` draft CRUD (save, rename,
 * duplicate, delete, set active, and guest-to-account migration).
 *
 * Replaces rotating Next.js Server Action hashes so managers with long-lived
 * `/planner` tabs never hit `Failed to find Server Action` across deploys.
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

  let body: PlannerDraftApiBody;
  try {
    body = (await request.json()) as PlannerDraftApiBody;
  } catch {
    return NextResponse.json(
      // i18n-exempt: machine-facing error code.
      { ok: false, error: "INVALID_JSON" },
      { status: 400, headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  }

  if (!body || typeof body !== "object" || typeof body.op !== "string") {
    return NextResponse.json(
      // i18n-exempt: machine-facing error code.
      { ok: false, error: "MISSING_OPERATION" },
      { status: 400, headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  }

  try {
    let result: { ok: boolean; error?: string };
    switch (body.op) {
      case "save":
        result = await savePlannerDraftAction({
          id: typeof body.id === "string" ? body.id : null,
          name: typeof body.name === "string" ? body.name : "",
          formation: typeof body.formation === "string" ? body.formation : "3-4-3",
          payload: body.payload,
          makeActive: body.makeActive !== false,
        });
        break;
      case "rename":
        result = await renamePlannerDraftAction(
          typeof body.id === "string" ? body.id : "",
          typeof body.name === "string" ? body.name : ""
        );
        break;
      case "duplicate":
        result = await duplicatePlannerDraftAction(
          typeof body.id === "string" ? body.id : ""
        );
        break;
      case "delete":
        result = await deletePlannerDraftAction(
          typeof body.id === "string" ? body.id : ""
        );
        break;
      case "setActive":
        result = await setActivePlannerDraftAction(
          typeof body.id === "string" ? body.id : ""
        );
        break;
      case "syncGuest":
        result = await syncGuestDraftsAction(
          Array.isArray(body.guestItems) ? body.guestItems : []
        );
        break;
      default:
        return NextResponse.json(
          // i18n-exempt: machine-facing error code.
          { ok: false, error: "UNKNOWN_OPERATION" },
          { status: 400, headers: { "Cache-Control": "no-store, max-age=0" } }
        );
    }

    return NextResponse.json(result, {
      status: result.ok ? 200 : 400,
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  } catch (error) {
    console.error("[api/planner/drafts] unexpected error:", error);
    return NextResponse.json(
      // i18n-exempt: machine-facing fallback; client displays localized message.
      { ok: false, error: "DRAFT_OP_FAILED" },
      { status: 500, headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  }
}
