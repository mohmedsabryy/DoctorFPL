import { NextResponse } from "next/server";
import { getDictionary } from "@/i18n/dictionaries";
import { getStaffActor } from "@/lib/admin-auth";
import {
  hasJsonContentType,
  isAllowedSameOriginRequest,
} from "@/lib/ask-origin";
import {
  translateEditorialArabicToEnglish,
  translatePlainArabicToEnglish,
} from "@/lib/fpl-translator";
import { redactSecretsFromLog } from "@/lib/gemini-keys";
import { consumeRateLimit } from "@/lib/rate-limit";
import { actionLocale } from "@/lib/session";

const MAX_TRANSLATE_BODY_BYTES = 131_072;

export async function POST(request: Request) {
  if (!isAllowedSameOriginRequest(request)) {
    return NextResponse.json({ ok: false, error: "forbidden_origin" }, { status: 403 });
  }
  if (!hasJsonContentType(request)) {
    return NextResponse.json({ ok: false, error: "unsupported_media_type" }, { status: 415 });
  }

  const actor = await getStaffActor();
  if (!actor) {
    return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  }

  const [minLimit, dayLimit] = await Promise.all([
    consumeRateLimit(`admin-translate:min:${actor.id}`, { window: 60, max: 20 }),
    consumeRateLimit(`admin-translate:day:${actor.id}`, {
      window: 24 * 60 * 60,
      max: 120,
    }),
  ]);
  if (!minLimit.allowed || !dayLimit.allowed) {
    return NextResponse.json({ ok: false, error: "rate_limited" }, { status: 429 });
  }

  const contentLen = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLen) && contentLen > MAX_TRANSLATE_BODY_BYTES) {
    return NextResponse.json({ ok: false, error: "payload_too_large" }, { status: 413 });
  }

  let payload: {
    titleAr?: string | null;
    bodyAr?: string | null;
    plainTextAr?: string | null;
  };
  try {
    const raw = await request.text();
    if (Buffer.byteLength(raw, "utf8") > MAX_TRANSLATE_BODY_BYTES) {
      return NextResponse.json({ ok: false, error: "payload_too_large" }, { status: 413 });
    }
    payload = JSON.parse(raw) as {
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
        requireGemini: false,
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
      requireGemini: false,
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

    console.error(
      "[admin-translate] Gemini failed:",
      redactSecretsFromLog(err instanceof Error ? err.message : String(err))
    );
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
