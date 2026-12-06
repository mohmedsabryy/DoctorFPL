import { NextResponse } from "next/server";
import { getStaffActor } from "@/lib/admin-auth";
import { translateEditorialArabicToEnglish } from "@/lib/fpl-translator";

export async function POST(request: Request) {
  const actor = await getStaffActor();
  if (!actor) {
    return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  }

  let payload: { titleAr?: string | null; bodyAr?: string | null };
  try {
    payload = (await request.json()) as {
      titleAr?: string | null;
      bodyAr?: string | null;
    };
  } catch {
    return NextResponse.json({ ok: false, error: "bad_request" }, { status: 400 });
  }

  const rawTitle = payload.titleAr?.trim() ?? "";
  const rawBody = payload.bodyAr?.trim() ?? "";
  if (!rawTitle && !rawBody) {
    return NextResponse.json({ ok: false, error: "empty" }, { status: 400 });
  }

  try {
    const translated = await translateEditorialArabicToEnglish({
      titleAr: rawTitle,
      bodyAr: rawBody,
    });
    return NextResponse.json({
      ok: true,
      titleEn: translated.titleEn,
      bodyEn: translated.bodyEn,
      provider: translated.provider,
    });
  } catch (err) {
    console.error("[admin-translate] failed:", err);
    return NextResponse.json(
      { ok: false, error: "translation_failed" },
      { status: 502 }
    );
  }
}
