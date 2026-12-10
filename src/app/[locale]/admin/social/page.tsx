import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SocialHubManager } from "@/components/admin/social-hub-manager";
import { isLocale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { getStaffActor } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import {
  getTelegramBotInfo,
  getTelegramWebhookStatus,
} from "@/lib/telegram";
import {
  formatOfficialPriceChangesMessage,
  formatPreMidnightPriceWarningMessage,
  type PriceMoverTelegramItem,
  type PricePredictionTelegramItem,
} from "@/lib/telegram-formatters";
import { loadPriceChangesBoard } from "@/server/services/price-changes";
import { querySocialSettings } from "@/server/services/social-settings";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: `${getDictionary("ar").social.adminHub.title} — DoctorFPL`,
    robots: { index: false, follow: false },
  };
}

export default async function AdminSocialHubPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: raw } = await params;
  if (!isLocale(raw)) notFound();

  const actor = await getStaffActor();
  if (!actor || actor.role !== "ADMIN") {
    return (
      <div className="mx-auto max-w-2xl px-4 py-12 text-center">
        <p className="text-sm font-bold text-navy">
          {getDictionary("ar").admin.forbiddenBody}
        </p>
      </div>
    );
  }

  const [settings, botInfo, webhookStatus, subscriberRows, recentLogs, boardRes] =
    await Promise.all([
      querySocialSettings(),
      getTelegramBotInfo(),
      getTelegramWebhookStatus(),
      prisma.telegramLink.findMany({
        where: { active: true },
        select: {
          user: {
            select: {
              locale: true,
              preferences: { select: { locale: true } },
            },
          },
        },
      }),
      prisma.socialBroadcastLog.findMany({
        orderBy: { createdAt: "desc" },
        take: 25,
        select: {
          id: true,
          type: true,
          target: true,
          locale: true,
          title: true,
          summary: true,
          sentCount: true,
          failedCount: true,
          status: true,
          error: true,
          createdAt: true,
        },
      }),
      loadPriceChangesBoard().catch(() => null),
    ]);

  let arSubscribers = 0;
  let enSubscribers = 0;
  for (const row of subscriberRows) {
    const loc = row.user.preferences?.locale ?? row.user.locale;
    if (loc === "EN") enSubscribers += 1;
    else arSubscribers += 1;
  }

  // Build ready-to-copy Facebook captions for official + predictions in AR & EN
  const captions = {
    officialAr: "",
    officialEn: "",
    predictionsAr: "",
    predictionsEn: "",
  };

  if (boardRes?.board) {
    const board = boardRes.board;
    const playerById = new Map(board.players.map((p) => [p.id, p]));
    const latestDate =
      board.historyDates[0] ?? new Date().toISOString().slice(0, 10);

    const officialRisers: PriceMoverTelegramItem[] = [];
    const officialFallers: PriceMoverTelegramItem[] = [];

    const dateEvents = board.historyEvents.filter(
      (e) => e.changeDate === latestDate
    );
    if (dateEvents.length > 0) {
      for (const ev of dateEvents) {
        const p = playerById.get(ev.playerId);
        if (!p) continue;
        const item: PriceMoverTelegramItem = {
          playerId: p.id,
          webName: p.webName,
          teamShort: p.teamShort,
          positionShort: p.positionShort,
          oldCost: ev.oldCost,
          newCost: ev.newCost,
          delta: ev.delta,
          selectedByPercent: p.selectedByPercent,
        };
        if (ev.delta > 0) officialRisers.push(item);
        else if (ev.delta < 0) officialFallers.push(item);
      }
    } else {
      for (const p of board.players) {
        if (p.costChangeEvent === 0) continue;
        const item: PriceMoverTelegramItem = {
          playerId: p.id,
          webName: p.webName,
          teamShort: p.teamShort,
          positionShort: p.positionShort,
          oldCost: p.nowCost - p.costChangeEvent,
          newCost: p.nowCost,
          delta: p.costChangeEvent,
          selectedByPercent: p.selectedByPercent,
        };
        if (p.costChangeEvent > 0) officialRisers.push(item);
        else officialFallers.push(item);
      }
    }

    officialRisers.sort(
      (a, b) => (b.selectedByPercent ?? 0) - (a.selectedByPercent ?? 0)
    );
    officialFallers.sort(
      (a, b) => (b.selectedByPercent ?? 0) - (a.selectedByPercent ?? 0)
    );

    const predRisers: PricePredictionTelegramItem[] = board.players
      .filter((p) => !p.lockedUntilIso && p.priceChangePercent > 0)
      .sort((a, b) => b.priceChangePercent - a.priceChangePercent)
      .slice(0, 8)
      .map((p) => ({
        playerId: p.id,
        webName: p.webName,
        teamShort: p.teamShort,
        nowCost: p.nowCost,
        priceChangePercent: p.priceChangePercent,
        tonightLikelihood: p.tonightLikelihood,
        selectedByPercent: p.selectedByPercent,
      }));

    const predFallers: PricePredictionTelegramItem[] = board.players
      .filter((p) => !p.lockedUntilIso && p.priceChangePercent < 0)
      .sort((a, b) => a.priceChangePercent - b.priceChangePercent)
      .slice(0, 8)
      .map((p) => ({
        playerId: p.id,
        webName: p.webName,
        teamShort: p.teamShort,
        nowCost: p.nowCost,
        priceChangePercent: p.priceChangePercent,
        tonightLikelihood: p.tonightLikelihood,
        selectedByPercent: p.selectedByPercent,
      }));

    captions.officialAr = formatOfficialPriceChangesMessage({
      locale: "ar",
      gameweekId: board.activeGw,
      changeDate: latestDate,
      risers: officialRisers,
      fallers: officialFallers,
    }).plainText;

    captions.officialEn = formatOfficialPriceChangesMessage({
      locale: "en",
      gameweekId: board.activeGw,
      changeDate: latestDate,
      risers: officialRisers,
      fallers: officialFallers,
    }).plainText;

    captions.predictionsAr = formatPreMidnightPriceWarningMessage({
      locale: "ar",
      gameweekId: board.activeGw,
      leadHours: settings.preMidnightLeadHours,
      risers: predRisers,
      fallers: predFallers,
    }).plainText;

    captions.predictionsEn = formatPreMidnightPriceWarningMessage({
      locale: "en",
      gameweekId: board.activeGw,
      leadHours: settings.preMidnightLeadHours,
      risers: predRisers,
      fallers: predFallers,
    }).plainText;
  }

  return (
    <SocialHubManager
      initialSettings={settings}
      botUsername={botInfo?.username ?? "doctorfantasy_bot"}
      webhookStatus={webhookStatus}
      subscriberStats={{
        total: arSubscribers + enSubscribers,
        ar: arSubscribers,
        en: enSubscribers,
      }}
      captions={captions}
      logs={recentLogs.map((l) => ({
        ...l,
        createdAt: l.createdAt.toISOString(),
      }))}
    />
  );
}
