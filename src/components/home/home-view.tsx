"use client";

import { MotionConfig } from "motion/react";
import { HomeEditorialDesk } from "@/components/home/home-editorial-desk";
import { HomeToolHero } from "@/components/home/home-tool-hero";
import { useActiveLocale } from "@/components/locale-provider";
import type { Locale } from "@/i18n/config";
import type { HomeInitialPayload } from "@/lib/homepage-config";

/**
 * DoctorFPL Homepage:
 * 1. Asymmetric Command Hero (`HomeToolHero`):
 *    Calm deep-navy command bar (60/40 desktop, clean 2x2 chips on mobile)
 *    with integrated Gameweek deadline pill, FPL Team ID quick launch
 *    (`Team Planner` + `Live Rank`), 4 tool shortcuts, and a single balanced
 *    4-row `Gameweek Numbers` card.
 * 2. FotMob-Inspired Lower Desk (`HomeEditorialDesk`):
 *    Calm minimal-color layout pairing the editorial News & Articles feed
 *    (horizontal lead story + hairline-divided rows, quick posts in their own
 *    tab) beside the Premier League Standings Table and Fixture Difficulty (FDR).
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

  return (
    <MotionConfig reducedMotion="user">
      <div className="bg-slate-50">
        <HomeToolHero
          locale={locale}
          deadlineGw={payload.deadlineGw}
          upcomingGwId={payload.upcomingGwId}
          exclusiveTotal={payload.exclusiveTotal}
          heroNumbers={payload.heroNumbers}
          initialManagerId={initialManagerId}
        />

        <HomeEditorialDesk
          locale={locale}
          latestStories={payload.latestStories}
          pressItems={payload.pressItems}
          quickPosts={payload.quickPosts}
          fdrClubs={payload.fdrClubs}
          plStandings={payload.plStandings}
        />
      </div>
    </MotionConfig>
  );
}
