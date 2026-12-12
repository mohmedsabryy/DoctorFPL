import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/app/api/cron/auth";
import { format, getDictionary } from "@/i18n/dictionaries";
import { prisma } from "@/lib/prisma";
import { recordSocialBroadcastLog } from "@/server/services/social-notifications";
import { querySocialSettings } from "@/server/services/social-settings";

export const dynamic = "force-dynamic";

export type LiveAlertSubscriberDto = {
  userId: string;
  chatId: string;
  fplManagerId: number;
  locale: "ar" | "en";
};

/**
 * Internal shared-secret endpoint (`Authorization: Bearer $CRON_SECRET`) used
 * by the standalone Hetzner CX22 Live Rank Engine (`engine/src/live-alerts-worker.ts`)
 * so Hetzner stays 100% zero-Postgres while receiving active Personal Bot
 * subscribers who have linked their FPL Manager ID and enabled Live Match Alerts.
 */
export async function GET(request: Request) {
  if (!isCronAuthorized(request)) {
    return NextResponse.json(
      // i18n-exempt: machine-facing JSON error envelope.
      { ok: false, error: "unauthorized" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    const settings = await querySocialSettings();
    const enabled =
      settings.enableBotPersonalAlerts && settings.enableBotLiveAlerts;

    if (!enabled) {
      return NextResponse.json(
        { ok: true, enabled: false, subscribers: [] as LiveAlertSubscriberDto[] },
        { status: 200, headers: { "Cache-Control": "no-store" } }
      );
    }

    const rows = await prisma.telegramLink.findMany({
      where: {
        active: true,
        user: {
          fplManagerId: { not: null },
          OR: [
            { preferences: { is: null } },
            { preferences: { is: { notifyLiveMatchAlerts: true } } },
          ],
        },
      },
      select: {
        userId: true,
        chatId: true,
        user: {
          select: {
            fplManagerId: true,
            locale: true,
            preferences: {
              select: { locale: true },
            },
          },
        },
      },
    });

    const subscribers: LiveAlertSubscriberDto[] = [];
    for (const row of rows) {
      const fplId = row.user.fplManagerId;
      if (!fplId || fplId <= 0) continue;
      const rawLocale = row.user.preferences?.locale ?? row.user.locale;
      subscribers.push({
        userId: row.userId,
        chatId: row.chatId.toString(),
        fplManagerId: fplId,
        locale: rawLocale === "EN" ? "en" : "ar",
      });
    }

    return NextResponse.json(
      { ok: true, enabled: true, subscribers },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("[internal/live-alert-subscribers] GET failed:", error);
    return NextResponse.json(
      // i18n-exempt: machine-facing JSON error envelope.
      { ok: false, error: "subscriber_query_failed" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}

/**
 * Feedback webhook from the Hetzner Live Alert Worker to:
 * 1. Deactivate Telegram links that returned HTTP `403` (user blocked bot).
 * 2. Record periodic delivery summaries in `SocialBroadcastLog` for `/admin/social`.
 */
export async function POST(request: Request) {
  if (!isCronAuthorized(request)) {
    return NextResponse.json(
      // i18n-exempt: machine-facing JSON error envelope.
      { ok: false, error: "unauthorized" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    const body = (await request.json().catch(() => ({}))) as {
      blockedUserIds?: unknown;
      audit?: {
        gameweekId?: number;
        sentCount?: number;
        failedCount?: number;
        title?: string;
        summary?: string;
      };
    };

    const blockedIds = Array.isArray(body.blockedUserIds)
      ? body.blockedUserIds.filter(
          (id): id is string => typeof id === "string" && id.trim().length > 0
        )
      : [];

    if (blockedIds.length > 0) {
      await prisma.telegramLink.updateMany({
        where: { userId: { in: blockedIds } },
        data: { active: false },
      });
    }

    if (
      body.audit &&
      typeof body.audit.sentCount === "number" &&
      (body.audit.sentCount > 0 || (body.audit.failedCount ?? 0) > 0)
    ) {
      const arDict = getDictionary("ar");
      const fallbackTitle = `${format(arDict.social.cardGwBadge, { gw: body.audit.gameweekId ?? 0 })} • ${arDict.social.adminHub.logTypeLiveAlert}`;
      await recordSocialBroadcastLog({
        type: "LIVE_MATCH_ALERT",
        target: "BOT_USERS",
        locale: "ar",
        title: body.audit.title ?? fallbackTitle,
        summary: body.audit.summary ?? null,
        sentCount: body.audit.sentCount,
        failedCount: body.audit.failedCount ?? 0,
      });
    }

    return NextResponse.json(
      { ok: true, deactivated: blockedIds.length },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("[internal/live-alert-subscribers] POST failed:", error);
    return NextResponse.json(
      // i18n-exempt: machine-facing JSON error envelope.
      { ok: false, error: "feedback_failed" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
