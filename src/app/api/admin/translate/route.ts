import { NextResponse } from "next/server";
import { getDictionary } from "@/i18n/dictionaries";
import { getStaffActor } from "@/lib/admin-auth";
import {
  translateEditorialArabicToEnglish,
  translatePlainArabicToEnglish,
} from "@/lib/fpl-translator";
import { actionLocale } from "@/lib/session";

export async function POST(request: Request) {
  const actor = await getStaffActor();
  if (!actor) {
    return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  }

  let payload: {
    titleAr?: string | null;
    bodyAr?: string | null;
    plainTextAr?: string | null;
  };
  try {
    payload = (await request.json()) as {
      titleAr?: string | null;
      bodyAr?: string | null;
      plainTextAr?: string | null;
    };
  } catch {
    return NextResponse.json({ ok: false, error: "bad_request" }, { status: 400 });
  }

  const rawPlain = payload.plainTextAr?.trim() ?? "";
  const rawTitle = payload.titleAr?.trim() ?? "";
  const rawBody = payload.bodyAr?.trim() ?? "";
  if (!rawPlain && !rawTitle && !rawBody) {
    return NextResponse.json({ ok: false, error: "empty" }, { status: 400 });
  }

  try {
    if (rawPlain) {
      const translated = await translatePlainArabicToEnglish({
        textAr: payload.plainTextAr ?? "",
        requireGemini: true,
      });
      return NextResponse.json({
        ok: true,
        textEn: translated.textEn,
        provider: translated.provider,
      });
    }

    const translated = await translateEditorialArabicToEnglish({
      titleAr: rawTitle,
      bodyAr: rawBody,
      requireGemini: true,
    });
    return NextResponse.json({
      ok: true,
      titleEn: translated.titleEn,
      bodyEn: translated.bodyEn,
      provider: translated.provider,
    });
  } catch (err) {
    const locale = await actionLocale();
    const copy = getDictionary(locale).admin.editor;
    const errCode = err instanceof Error ? err.message : "translation_failed";

    if (errCode === "GEMINI_KEY_MISSING") {
      return NextResponse.json(
        {
          ok: false,
          error: "gemini_key_missing",
          message: copy.autoTranslateMissingKeyError,
        },
        { status: 503 }
      );
    }

    if (errCode === "GEMINI_KEY_INVALID") {
      return NextResponse.json(
        {
          ok: false,
          error: "gemini_key_invalid",
          message: copy.autoTranslateInvalidKeyError,
        },
        { status: 502 }
      );
    }

    console.error("[admin-translate] Gemini failed:", err);
    return NextResponse.json(
      {
        ok: false,
        error: "translation_failed",
        message: copy.autoTranslateFailedError,
      },
      { status: 502 }
    );
  }
}
