import { NextResponse, type NextRequest } from "next/server";
import { isLocale, type Locale } from "@/i18n/config";
import { renderLiveAlertCardResponse } from "@/server/services/live-alert-card-image";
import {
  buildSampleLiveAlertCardData,
  type LiveAlertPreviewScenario,
} from "@/server/services/live-alert-preview";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Generates a live high-res DoctorFPL Option B Live Match Alert PNG card for
 * Admin Studio preview (`GET /api/social/live-alert-card?locale=ar|en&scenario=goal_up|cs_down`).
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams;
  const rawLocale = sp.get("locale") ?? "ar";
  const locale: Locale = isLocale(rawLocale) ? rawLocale : "ar";
  const scenario: LiveAlertPreviewScenario =
    sp.get("scenario") === "cs_down" ? "cs_down" : "goal_up";

  try {
    const data = await buildSampleLiveAlertCardData(locale, scenario);
    const imgResponse = await renderLiveAlertCardResponse(data);
    const bytes = await imgResponse.arrayBuffer();

    return new NextResponse(bytes, {
      status: 200,
      headers: {
        "content-type": "image/png",
        "cache-control": "public, s-maxage=120, stale-while-revalidate=300",
      },
    });
  } catch (error) {
    console.error("[live-alert-card] PNG generation failed:", error);
    return NextResponse.json(
      // i18n-exempt: machine-facing JSON error envelope.
      { ok: false, error: "live_alert_card_failed" },
      { status: 500 }
    );
  }
}
