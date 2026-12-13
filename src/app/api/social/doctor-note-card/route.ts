import { NextResponse, type NextRequest } from "next/server";
import type { Locale } from "@/i18n/config";
import { getStaffActor } from "@/lib/admin-auth";
import { renderDoctorNoteCardBuffer } from "@/server/services/doctor-note-card-image";
import {
  buildSampleDoctorNotePayload,
  isDoctorNoteKind,
} from "@/server/services/doctor-note-preview";

export const dynamic = "force-dynamic";

/**
 * Staff-authenticated preview route for all 9 Doctor Squad Note Broadcast Cards
 * (`/api/social/doctor-note-card?locale=ar|en&kind=blank_streak|...`).
 */
export async function GET(request: NextRequest) {
  const actor = await getStaffActor();
  if (!actor || actor.role !== "ADMIN") {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const sp = request.nextUrl.searchParams;
  const locale: Locale = sp.get("locale") === "en" ? "en" : "ar";
  const rawKind = sp.get("kind");
  const kind = isDoctorNoteKind(rawKind) ? rawKind : "blank_streak";

  try {
    const { card } = await buildSampleDoctorNotePayload(locale, kind);
    const png = await renderDoctorNoteCardBuffer(card);
    return new NextResponse(new Uint8Array(png), {
      status: 200,
      headers: {
        "content-type": "image/png",
        "cache-control": "private, no-store",
      },
    });
  } catch (error) {
    console.error("[api/social/doctor-note-card] render error:", error);
    return NextResponse.json({ error: "render_failed" }, { status: 500 });
  }
}
