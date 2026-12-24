import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { HomeView } from "@/components/home/home-view";
import { DoctorFplPageLoader } from "@/components/ui/doctor-fpl-loader";
import { DEFAULT_LOCALE, isLocale, type Locale } from "@/i18n/config";
import { alternatesFor } from "@/i18n/metadata";
import { buildShowcaseSquad } from "@/lib/pitch-squad";
import { isDifferentialBadge } from "@/lib/player-badges";
import {
  buildHomeNavigationStructuredData,
  serializeJsonLd,
} from "@/lib/seo-schema";
import { getSession } from "@/lib/session";
import { resolvePublicSiteBaseUrl } from "@/lib/telegram-formatters";
import {
  getGameweekContext,
  listGameweekFixtures,
} from "@/server/services/fixtures";
import { getPlayerBoard } from "@/server/services/players";

export const revalidate = 300;

type LocaleParams = { params: Promise<{ locale: string }> };

export async function generateMetadata({
  params,
}: LocaleParams): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  return { alternates: alternatesFor("/", locale) };
}

async function HomeStreamedContent({ locale }: { locale: Locale }) {
  const [session, gwContext, board] = await Promise.all([
    getSession(),
    getGameweekContext(),
    getPlayerBoard(),
  ]);

  const deadlineGw = gwContext.data?.next ?? gwContext.data?.current ?? null;
  const activeGwId =
    gwContext.data?.current && !gwContext.data.current.finished
      ? gwContext.data.current.id
      : (gwContext.data?.next?.id ?? gwContext.data?.current?.id ?? null);

  const gwFixturesResult =
    activeGwId !== null ? await listGameweekFixtures(activeGwId) : null;
  const gwFixtures = (gwFixturesResult?.data ?? []).slice(0, 5);

  const allPlayers = board.data ?? [];
  const availablePlayers = allPlayers.filter((row) => row.status === "a");

  const hotFormPlayers = [...availablePlayers]
    .filter((row) => (row.form ?? 0) > 0)
    .sort((a, b) => (b.form ?? 0) - (a.form ?? 0) || b.totalPoints - a.totalPoints)
    .slice(0, 4);

  const differentialPlayers = [...availablePlayers]
    .filter((row) => isDifferentialBadge(row))
    .sort((a, b) => (b.form ?? 0) - (a.form ?? 0) || b.totalPoints - a.totalPoints)
    .slice(0, 4);

  const risers = [...availablePlayers]
    .filter((row) => row.costChangeEvent > 0)
    .sort(
      (a, b) =>
        b.costChangeEvent - a.costChangeEvent || b.totalPoints - a.totalPoints
    );
  const marketPlayers =
    risers.length >= 4
      ? risers.slice(0, 4)
      : [...availablePlayers]
          .sort((a, b) => b.totalPoints - a.totalPoints)
          .slice(0, 4);

  const pitchSquad = buildShowcaseSquad(allPlayers);

  return (
    <HomeView
      initialLocale={locale}
      isSignedIn={Boolean(session)}
      deadlineGw={
        deadlineGw
          ? { id: deadlineGw.id, deadlineTime: deadlineGw.deadlineTime }
          : null
      }
      activeGwId={activeGwId}
      gwFixtures={gwFixtures}
      hasPlayers={allPlayers.length > 0}
      hotFormPlayers={hotFormPlayers}
      differentialPlayers={differentialPlayers}
      marketPlayers={marketPlayers}
      pitchSquad={pitchSquad}
    />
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
