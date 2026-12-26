import { Suspense } from "react";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import {
  HomeClosingShowcaseSection,
  HomeClosingShowcaseSkeleton,
} from "@/components/home/home-closing-showcase";
import {
  HomeDataPulseSection,
  HomeDataPulseSkeleton,
} from "@/components/home/home-data-pulse";
import {
  HomePreDeadlineWatchSection,
  HomePreDeadlineWatchSkeleton,
} from "@/components/home/home-predeadline-watch";
import { HomeView } from "@/components/home/home-view";
import { DoctorFplPageLoader } from "@/components/ui/doctor-fpl-loader";
import { DEFAULT_LOCALE, isLocale, type Locale } from "@/i18n/config";
import { alternatesFor } from "@/i18n/metadata";
import { isValidManagerId } from "@/lib/fpl-api";
import type { HomePressPreviewItem } from "@/lib/homepage-config";
import { LIVE_MANAGER_COOKIE } from "@/lib/live-tick-types";
import { prisma } from "@/lib/prisma";
import {
  buildHomeNavigationStructuredData,
  serializeJsonLd,
} from "@/lib/seo-schema";
import { getSession } from "@/lib/session";
import { resolvePublicSiteBaseUrl } from "@/lib/telegram-formatters";
import {
  loadHomeClosingPayload,
  loadHomeDataPulsePayload,
  loadHomeInitialPayload,
  loadHomePreDeadlinePayload,
} from "@/server/services/homepage";

export const dynamic = "force-dynamic";

type LocaleParams = { params: Promise<{ locale: string }> };

export async function generateMetadata({
  params,
}: LocaleParams): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  return { alternates: alternatesFor("/", locale) };
}

async function HomeDataPulseStream({ locale }: { locale: Locale }) {
  const pulseData = await loadHomeDataPulsePayload();
  return <HomeDataPulseSection initialLocale={locale} data={pulseData} />;
}

async function HomePreDeadlineStream({
  locale,
  pressItems,
  displayGw,
}: {
  locale: Locale;
  pressItems: HomePressPreviewItem[];
  displayGw: number;
}) {
  const preDeadlineData = await loadHomePreDeadlinePayload();
  return (
    <HomePreDeadlineWatchSection
      initialLocale={locale}
      data={preDeadlineData}
      pressItems={pressItems}
      displayGw={displayGw}
    />
  );
}

async function HomeClosingShowcaseStream({ locale }: { locale: Locale }) {
  const closingData = await loadHomeClosingPayload();
  return (
    <HomeClosingShowcaseSection initialLocale={locale} data={closingData} />
  );
}

async function HomeStreamedContent({ locale }: { locale: Locale }) {
  const [session, payload, cookieStore] = await Promise.all([
    getSession().catch(() => null),
    loadHomeInitialPayload(),
    cookies(),
  ]);

  let linkedManagerId: number | null = null;
  if (session?.user?.id) {
    const rawFromSession =
      "fplManagerId" in session.user &&
      typeof session.user.fplManagerId === "number"
        ? session.user.fplManagerId
        : null;
    if (rawFromSession) {
      linkedManagerId = rawFromSession;
    } else {
      const dbUser = await prisma.user
        .findUnique({
          where: { id: session.user.id },
          select: { fplManagerId: true },
        })
        .catch(() => null);
      linkedManagerId = dbUser?.fplManagerId ?? null;
    }
  }

  const rawCookieId = cookieStore.get(LIVE_MANAGER_COOKIE)?.value?.trim() ?? "";
  const cookieManagerId =
    /^\d+$/.test(rawCookieId) && isValidManagerId(Number(rawCookieId))
      ? Number(rawCookieId)
      : null;

  const displayGw =
    payload.matchdayGwId ?? payload.deadlineGw?.id ?? payload.upcomingGwId ?? 1;

  return (
    <div className="bg-slate-50">
      <HomeView
        initialLocale={locale}
        payload={payload}
        initialManagerId={linkedManagerId ?? cookieManagerId}
      />
      <Suspense fallback={<HomeDataPulseSkeleton />}>
        <HomeDataPulseStream locale={locale} />
      </Suspense>
      <Suspense fallback={<HomePreDeadlineWatchSkeleton />}>
        <HomePreDeadlineStream
          locale={locale}
          pressItems={payload.pressItems}
          displayGw={displayGw}
        />
      </Suspense>
      <Suspense fallback={<HomeClosingShowcaseSkeleton />}>
        <HomeClosingShowcaseStream locale={locale} />
      </Suspense>
    </div>
  );
}

export default async function HomePage({ params }: LocaleParams) {
  const { locale: raw } = await params;
  if (!isLocale(raw)) notFound();
  const locale = raw;

  const navStructuredData = serializeJsonLd(
    buildHomeNavigationStructuredData(locale, resolvePublicSiteBaseUrl())
  );

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: navStructuredData }}
      />
      <Suspense fallback={<DoctorFplPageLoader locale={locale} scene="home" />}>
        <HomeStreamedContent locale={locale} />
      </Suspense>
    </>
  );
}
