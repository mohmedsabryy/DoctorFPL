"use client";

import { MotionConfig } from "motion/react";
import { Container } from "@/components/container";
import { HomeEditorialDesk } from "@/components/home/home-editorial-desk";
import { HomeManagerIdBar } from "@/components/home/home-manager-id-bar";
import { HomePressWidget } from "@/components/home/home-press-widget";
import { HomeToolHero } from "@/components/home/home-tool-hero";
import { useActiveLocale } from "@/components/locale-provider";
import { TelegramChannelBanner } from "@/components/social/telegram-channel-banner";
import type { Locale } from "@/i18n/config";
import type { HomeInitialPayload } from "@/lib/homepage-config";

/**
 * DoctorFPL Homepage:
 * 1. Clean 70% Deep-Navy Split Hero (`HomeToolHero`) with Branded Deadline
 *    Strip (`Get Notified`) and sleek Facebook 214K+ community badge.
 * 2. Floating 30% White FPL Team ID Bridge Card (`HomeManagerIdBar`).
 * 3. News & Articles (zero pressers) beside 2-Tab GW Fixtures | FDR (`HomeEditorialDesk`).
 * 4. Standalone Club-Colored Press Conferences Widget (`HomePressWidget`) +
 *    Branded Telegram Channel & Bot Banner (`TelegramChannelBanner`).
 */
export function HomeView({
  initialLocale,
  payload,
  initialManagerId,
}: {
  initialLocale: Locale;
  payload: HomeInitialPayload;
  initialManagerId: number | null;
}) {
  const locale = useActiveLocale(initialLocale);
  const displayGw = payload.deadlineGw?.id ?? payload.upcomingGwId ?? 1;
  const hasTelegram = Boolean(
    payload.social.telegramChannelArUrl || payload.social.telegramChannelEnUrl
  );

  return (
    <MotionConfig reducedMotion="user">
      <div className="bg-slate-50 pb-10">
        {/* 1. Clean 70% Navy Split Hero: Deadline Strip + Facebook 214K+ + Copy */}
        <HomeToolHero
          locale={locale}
          deadlineGw={payload.deadlineGw}
          telegramBotUrl={payload.social.telegramBotUrl}
        />

        {/* 2. Floating 30% White FPL Team ID Bridge Card */}
        <HomeManagerIdBar
          locale={locale}
          initialManagerId={initialManagerId}
        />

        {/* 3. News & Articles (Zero Pressers) + 2-Tab Fixtures | FDR */}
        <HomeEditorialDesk
          locale={locale}
          displayGw={displayGw}
          latestStories={payload.latestStories}
          quickPosts={payload.quickPosts}
          gwFixtures={payload.gwFixtures}
          fdrClubs={payload.fdrClubs}
        />

        {/* 4. Standalone Club-Colored Press Conferences + Telegram Channel & Bot */}
        {payload.pressItems.length > 0 || hasTelegram ? (
          <section className="bg-slate-50 pt-6">
            <Container>
              <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12 lg:gap-7">
                {payload.pressItems.length > 0 ? (
                  <div
                    className={
                      hasTelegram
                        ? "min-w-0 lg:col-span-7"
                        : "min-w-0 lg:col-span-12"
                    }
                  >
                    <HomePressWidget
                      locale={locale}
                      pressItems={payload.pressItems}
                      displayGw={displayGw}
                    />
                  </div>
                ) : null}

                {hasTelegram ? (
                  <div
                    className={
                      payload.pressItems.length > 0
                        ? "min-w-0 lg:col-span-5"
                        : "min-w-0 lg:col-span-12"
                    }
                  >
                    <TelegramChannelBanner
                      locale={locale}
                      variant="news"
                      arChannelUrl={payload.social.telegramChannelArUrl}
                      enChannelUrl={payload.social.telegramChannelEnUrl}
                    />
                  </div>
                ) : null}
              </div>
            </Container>
          </section>
        ) : null}
      </div>
    </MotionConfig>
  );
}
