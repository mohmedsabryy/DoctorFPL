"use client";

import { Container } from "@/components/container";
import { HomeHeroCarousel } from "@/components/home/home-hero-carousel";
import { HomeInsiderHub } from "@/components/home/home-insider-hub";
import { HomeIntelligenceBento } from "@/components/home/home-intelligence-bento";
import { HomeLiveRankWidget } from "@/components/home/home-live-rank-widget";
import { HomeMatchdayStrip } from "@/components/home/home-matchday-strip";
import { HomePlannerSpotlight } from "@/components/home/home-planner-spotlight";
import { HomeTicker } from "@/components/home/home-ticker";
import { HomeToolkitHub } from "@/components/home/home-toolkit-hub";
import { useActiveLocale } from "@/components/locale-provider";
import type { Locale } from "@/i18n/config";
import {
  resolveOrderedHomeSections,
  type HomeSectionId,
  type HomepageDataPayload,
} from "@/lib/homepage-config";
import { cn } from "@/lib/utils";

export function HomeView({
  initialLocale,
  payload,
  initialManagerId,
}: {
  initialLocale: Locale;
  payload: HomepageDataPayload;
  initialManagerId: number | null;
}) {
  const locale = useActiveLocale(initialLocale);
  const { config } = payload;
  const orderedSections = resolveOrderedHomeSections(
    config,
    payload.isLiveMatchday
  );

  const showHero = orderedSections.includes("hero");
  const bodySections = orderedSections.filter((id) => id !== "hero");

  const renderBodySection = (id: HomeSectionId) => {
    switch (id) {
      case "planner":
        return (
          <HomePlannerSpotlight
            key="planner"
            locale={locale}
            config={config.plannerCard}
            captain={payload.plannerHighlight.captain}
            differential={payload.plannerHighlight.differential}
            topXi={payload.plannerHighlight.topXi}
            targetGwId={payload.plannerHighlight.targetGwId}
          />
        );
      case "matchday":
        return (
          <HomeMatchdayStrip
            key="matchday"
            locale={locale}
            activeGwId={payload.activeGwId}
            fixtures={payload.fixtures}
            fdrClubs={payload.fdrClubs}
            defaultTab={config.matchday.defaultTab}
            fdrHorizon={config.matchday.fdrHorizon}
          />
        );
      case "intelligence":
        return (
          <HomeIntelligenceBento
            key="intelligence"
            locale={locale}
            config={config.intelligence}
            expectedData={payload.expectedData}
            priceChanges={payload.priceChanges}
            playersRadar={payload.playersRadar}
          />
        );
      case "insider":
        return (
          <HomeInsiderHub
            key="insider"
            locale={locale}
            config={config.insider}
            insider={payload.insider}
          />
        );
      case "toolkit":
        return (
          <HomeToolkitHub
            key="toolkit"
            locale={locale}
            config={config.toolkit}
            social={payload.social}
          />
        );
      default:
        return null;
    }
  };

  return (
    <div>
      {/* Optional Live / Admin-Controlled Top Ticker */}
      <HomeTicker
        locale={locale}
        ticker={config.ticker}
        autoTicker={payload.autoTicker}
      />

      {/* Zone 1: Above-the-Fold Broadcast Hero (Carousel + Deadline & Live Rank Dock) */}
      {showHero ? (
        <section className="bg-hero-arena relative overflow-hidden border-b border-white/10 text-white">
          <Container className="py-5 sm:py-7 lg:py-8">
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-stretch">
              <div
                className={cn(
                  config.liveWidget.enabled || payload.deadlineGw
                    ? "lg:col-span-7 xl:col-span-8"
                    : "lg:col-span-12"
                )}
              >
                <HomeHeroCarousel
                  locale={locale}
                  slides={payload.carouselSlides}
                  autoPlaySeconds={config.carousel.autoPlaySeconds}
                />
              </div>

              {config.liveWidget.enabled || payload.deadlineGw ? (
                <div className="lg:col-span-5 xl:col-span-4">
                  <HomeLiveRankWidget
                    locale={locale}
                    deadlineGw={payload.deadlineGw}
                    liveGlobal={payload.liveGlobal}
                    widgetConfig={config.liveWidget}
                    initialManagerId={initialManagerId}
                  />
                </div>
              ) : null}
            </div>
          </Container>
        </section>
      ) : null}

      {/* Dynamic Ordered Body Sections */}
      {bodySections.length > 0 ? (
        <Container className="flex flex-col gap-10 py-8 md:gap-12 md:py-12">
          {bodySections.map((sectionId) => renderBodySection(sectionId))}
        </Container>
      ) : null}
    </div>
  );
}
