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

import { cn } from "@/lib/utils";

/**
 * DoctorFPL Homepage (Above-the-Fold & Core Editorial Desk):
 * 1. Slimmer Grouped Deadline + Facebook 214K+ Strip, Mobile 3-Star Banner /
 *    Desktop Frameless 3-Star Stadium Stage & Balanced Typewriter (`HomeToolHero`)
 * 2. Responsive 12-Col Overlap Grid (`-mt-9 sm:-mt-10`):
 *    - Mobile (`< lg`): 100% preserved vertical stack:
 *      FPL ID -> Telegram -> News & Articles -> Fixtures/FDR -> Press Conferences
 *    - Desktop (`>= lg`): Balanced equal-height rows (`lg:items-stretch lg:gap-6`):
 *      - Row 1 (Utility Bridge): FPL ID (`7 cols`) + Telegram (`5 cols`)
 *      - Row 2 (Live Desk): News & Articles (`7 cols`) + GW Fixtures | FDR (`5 cols`)
 *      (Press Conferences moves cleanly into Chapter 3 Pre-Deadline Radar on Desktop)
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
      <div className="bg-slate-50 pb-7 sm:pb-9 lg:pb-10">
        {/* 1. Hero: Deadline + Facebook 214K+, Typewriter & Frameless Desktop 3-Star Stage */}
        <HomeToolHero
          locale={locale}
          deadlineGw={payload.deadlineGw}
          exclusiveTotal={payload.exclusiveTotal}
          heroStars={payload.heroStars}
        />

        {/* 2. Unified 12-Col Grid: Identical Mobile Stack | Equal-Height Desktop Rows */}
        <section className="relative z-20 -mt-9 sm:-mt-10">
          <Container>
            <div className="grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-12 lg:items-stretch lg:gap-6">
              {/* Row 1 Start (7 cols): Floating FPL Team ID Command Card */}
              <div
                className={cn(
                  "min-w-0",
                  hasTelegram ? "lg:col-span-7" : "lg:col-span-12"
                )}
              >
                <HomeManagerIdBar
                  locale={locale}
                  initialManagerId={initialManagerId}
                />
              </div>

              {/* Row 1 End (5 cols): Proportionate Telegram Channel & Bot Card */}
              {hasTelegram ? (
                <div className="min-w-0 lg:col-span-5">
                  <TelegramChannelBanner
                    locale={locale}
                    variant="news"
                    arChannelUrl={payload.social.telegramChannelArUrl}
                    enChannelUrl={payload.social.telegramChannelEnUrl}
                    className="home-desktop-telegram-bridge lg:flex lg:h-full lg:flex-col lg:justify-center lg:px-5 lg:py-4"
                  />
                </div>
              ) : null}

              {/* Row 2 Start (7 cols): News & Articles */}
              <div className="min-w-0 lg:col-span-7">
                <HomeArticlesCard
                  locale={locale}
                  latestStories={payload.latestStories}
                  quickPosts={payload.quickPosts}
                />
              </div>

              {/* Row 2 End (5 cols): 2-Tab GW Fixtures | FDR */}
              <div className="min-w-0 lg:col-span-5">
                <HomeMatchdayCard
                  locale={locale}
                  displayGw={displayGw}
                  gwFixtures={payload.gwFixtures}
                  fdrClubs={payload.fdrClubs}
                  elevated
                />
              </div>

              {/* Mobile-Only Press Conferences (Desktop pairs it in Chapter 3 Pre-Deadline Radar) */}
              {payload.pressItems.length > 0 ? (
                <div className="min-w-0 lg:hidden">
                  <HomePressWidget
                    locale={locale}
                    pressItems={payload.pressItems}
                    displayGw={displayGw}
                  />
                </div>
              ) : null}
            </div>
          </Container>
        </section>
      </div>
    </MotionConfig>
  );
}
