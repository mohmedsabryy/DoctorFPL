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
 * 1. Slimmer Deadline + Facebook 214K+ Strip & Partial Typewriter Hero (`HomeToolHero`)
 * 2. Floating 30% White FPL Team ID Bridge Card (`HomeManagerIdBar`)
 * 3. Branded Telegram Channel & Personal Bot Banner (`TelegramChannelBanner`)
 * 4. News & Articles (zero pressers) beside 2-Tab GW Fixtures | FDR (`HomeEditorialDesk`)
 * 5. Standalone Club-Colored Interactive Press Conferences (`HomePressWidget`)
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
        {/* 1. Slimmer Deadline + Facebook 214K+ Strip, 3-Star Broadcast Banner & Typewriter Hero */}
        <HomeToolHero
          locale={locale}
          deadlineGw={payload.deadlineGw}
          exclusiveTotal={payload.exclusiveTotal}
          heroStars={payload.heroStars}
        />

        {/* 2. Floating 30% White FPL Team ID Bridge Card */}
        <HomeManagerIdBar
          locale={locale}
          initialManagerId={initialManagerId}
        />

        {/* 3. High-Visibility Telegram Channel & Personal Bot Banner */}
        {hasTelegram ? (
          <section className="bg-slate-50 pt-4 sm:pt-5">
            <Container>
              <TelegramChannelBanner
                locale={locale}
                variant="news"
                horizontalOnDesktop
                arChannelUrl={payload.social.telegramChannelArUrl}
                enChannelUrl={payload.social.telegramChannelEnUrl}
              />
            </Container>
          </section>
        ) : null}

        {/* 4. News & Articles (Zero Pressers) + 2-Tab Fixtures | FDR */}
        <HomeEditorialDesk
          locale={locale}
          displayGw={displayGw}
          latestStories={payload.latestStories}
          quickPosts={payload.quickPosts}
          gwFixtures={payload.gwFixtures}
          fdrClubs={payload.fdrClubs}
        />

        {/* 5. Standalone Club-Colored Interactive Press Conferences */}
        {payload.pressItems.length > 0 ? (
          <section className="bg-slate-50 pt-6">
            <Container>
              <HomePressWidget
                locale={locale}
                pressItems={payload.pressItems}
                displayGw={displayGw}
              />
            </Container>
          </section>
        ) : null}
      </div>
    </MotionConfig>
  );
}
