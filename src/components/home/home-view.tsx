"use client";

import { MotionConfig } from "motion/react";
import { Container } from "@/components/container";
import {
  HomeArticlesCard,
  HomeMatchdayCard,
} from "@/components/home/home-editorial-desk";
import { HomeManagerIdBar } from "@/components/home/home-manager-id-bar";
import { HomePressWidget } from "@/components/home/home-press-widget";
import { HomeToolHero } from "@/components/home/home-tool-hero";
import { useActiveLocale } from "@/components/locale-provider";
import { TelegramChannelBanner } from "@/components/social/telegram-channel-banner";
import type { Locale } from "@/i18n/config";
import type { HomeInitialPayload } from "@/lib/homepage-config";

/**
 * DoctorFPL Homepage (Above-the-Fold & Core Editorial Desk):
 * 1. Slimmer Grouped Deadline + Facebook 214K+ Strip, Vibrant FPL Zigzag
 *    3-Star Broadcast Banner & Balanced Typewriter Hero (`HomeToolHero`)
 * 2. Unified 2-Column Split Overlap Content Grid (`-mt-9 sm:-mt-10`):
 *    - Start Column (7 cols — Right in AR, Left in EN):
 *      Floating White FPL ID Card -> Compact Telegram Banner -> News & Articles
 *    - End Column (5 cols — Left in AR, Right in EN, pulled right up to the top!):
 *      Elevated 2-Tab GW Fixtures | FDR Card -> Club-Colored Press Conferences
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
  const displayGw =
    payload.matchdayGwId ?? payload.deadlineGw?.id ?? payload.upcomingGwId ?? 1;
  const hasTelegram = Boolean(
    payload.social.telegramChannelArUrl || payload.social.telegramChannelEnUrl
  );

  return (
    <MotionConfig reducedMotion="user">
      <div className="bg-slate-50 pb-7 sm:pb-9">
        {/* 1. Hero: Grouped Deadline + Facebook 214K+, FPL Zigzag 3-Star Banner & Typewriter */}
        <HomeToolHero
          locale={locale}
          deadlineGw={payload.deadlineGw}
          exclusiveTotal={payload.exclusiveTotal}
          heroStars={payload.heroStars}
        />

        {/* 2. Unified 12-Col Overlap Grid: Start (ID + Telegram + Articles) | End (Fixtures/FDR + Press) */}
        <section className="relative z-20 -mt-9 sm:-mt-10">
          <Container>
            <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12 lg:gap-7">
              {/* START COLUMN (7 cols): FPL ID -> Telegram -> News & Articles */}
              <div className="flex min-w-0 flex-col gap-4 sm:gap-5 lg:col-span-7">
                <HomeManagerIdBar
                  locale={locale}
                  initialManagerId={initialManagerId}
                />

                {hasTelegram ? (
                  <TelegramChannelBanner
                    locale={locale}
                    variant="news"
                    arChannelUrl={payload.social.telegramChannelArUrl}
                    enChannelUrl={payload.social.telegramChannelEnUrl}
                  />
                ) : null}

                <HomeArticlesCard
                  locale={locale}
                  latestStories={payload.latestStories}
                  quickPosts={payload.quickPosts}
                />
              </div>

              {/* END COLUMN (5 cols — Pulled Up Beside ID & Telegram on Desktop!): Fixtures/FDR -> Press */}
              <aside className="flex min-w-0 flex-col gap-5 lg:col-span-5">
                <HomeMatchdayCard
                  locale={locale}
                  displayGw={displayGw}
                  gwFixtures={payload.gwFixtures}
                  fdrClubs={payload.fdrClubs}
                  elevated
                />

                {payload.pressItems.length > 0 ? (
                  <HomePressWidget
                    locale={locale}
                    pressItems={payload.pressItems}
                    displayGw={displayGw}
                  />
                ) : null}
              </aside>
            </div>
          </Container>
        </section>
      </div>
    </MotionConfig>
  );
}
