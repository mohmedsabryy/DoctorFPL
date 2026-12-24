import { cache, Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { after } from "next/server";
import { FixturesPageView } from "@/components/fixtures/fixtures-page-view";
import { DoctorFplPageLoader } from "@/components/ui/doctor-fpl-loader";
import { DEFAULT_LOCALE, isLocale } from "@/i18n/config";
import { format, getDictionary, type Dictionary } from "@/i18n/dictionaries";
import { alternatesFor } from "@/i18n/metadata";
import { clubDisplayName } from "@/lib/club-name";
import type { Locale } from "@/i18n/config";
import {
  computeFixtureEndDate,
  resolveClubStadiumLocation,
  serializeJsonLd,
} from "@/lib/seo-schema";
import { resolvePublicSiteBaseUrl } from "@/lib/telegram-formatters";
import {
  getGameweekContext,
  listGameweeks,
  listGameweekFixtures,
  resolveDefaultGameweekId,
  type FixtureListItem,
} from "@/server/services/fixtures";
import { getPublishedLineupsMapForGw } from "@/server/services/lineups";
import { syncGameweekFlagsInBackground } from "@/server/services/live-matchday";

export const revalidate = 60;

type PageProps = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const resolveGameweek = cache(
  async (requestedRaw: string | undefined): Promise<number | null> => {
    const gameweeks = await listGameweeks();
    const known = gameweeks.data ?? [];
    const requested = Number(requestedRaw);

    if (
      Number.isInteger(requested) &&
      known.some((row) => row.id === requested)
    ) {
      return requested;
    }

    return resolveDefaultGameweekId(known);
  }
);

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export async function generateMetadata({
  params,
  searchParams,
}: PageProps): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  const dictionary = getDictionary(locale);
  const query = await searchParams;
  const gameweek = await resolveGameweek(firstParam(query.gw));

  if (gameweek === null) {
    return {
      title: dictionary.metadata.title,
      description: dictionary.metadata.description,
      alternates: alternatesFor("/fixtures", locale),
    };
  }

  return {
    title: format(dictionary.metadata.titles.fixtures, { gw: gameweek }),
    description: format(dictionary.metadata.descriptions.fixtures, {
      gw: gameweek,
    }),
    alternates: alternatesFor(`/fixtures?gw=${gameweek}`, locale),
  };
}

function buildJsonLd(
  fixtures: FixtureListItem[],
  listName: string,
  locale: Locale,
  dictionary: Dictionary
) {
  const origin = resolvePublicSiteBaseUrl().replace(/\/+$/, "");
  const ogImageUrl = `${origin}/api/og?locale=${locale}`;

  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: listName,
    itemListElement: fixtures.map((fixture, index) => {
      const homeName = clubDisplayName(fixture.home, locale, dictionary);
      const awayName = clubDisplayName(fixture.away, locale, dictionary);
      const eventName = format(dictionary.fixtures.eventName, {
        home: homeName,
        away: awayName,
      });
      const endDate = computeFixtureEndDate(fixture.kickoffTime);
      const homeTeam = { "@type": "SportsTeam", name: homeName };
      const awayTeam = { "@type": "SportsTeam", name: awayName };

      return {
        "@type": "ListItem",
        position: index + 1,
        item: {
          "@type": "SportsEvent",
          name: eventName,
          description: `${eventName} — ${listName}`,
          eventAttendanceMode:
            "https://schema.org/OfflineEventAttendanceMode",
          eventStatus: fixture.kickoffTime
            ? "https://schema.org/EventScheduled"
            : "https://schema.org/EventPostponed",
          ...(fixture.kickoffTime ? { startDate: fixture.kickoffTime } : {}),
          ...(endDate ? { endDate } : {}),
          location: resolveClubStadiumLocation(
            fixture.home.shortName,
            homeName
          ),
          image: [ogImageUrl],
          homeTeam,
          awayTeam,
          performer: [homeTeam, awayTeam],
          organizer: {
            "@type": "SportsOrganization",
            name: "Premier League", // i18n-exempt: Schema.org SportsOrganization proper name
            url: "https://www.premierleague.com",
          },
        },
      };
    }),
  };
}

async function FixturesStreamedContent({
  locale,
  searchParams,
}: {
  locale: Locale;
  searchParams: PageProps["searchParams"];
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.fixtures;
  const query = await searchParams;

  const gameweek = await resolveGameweek(firstParam(query.gw));
  const [context, gameweeks, fixtures, predictedLineupsByTeam] =
    await Promise.all([
      getGameweekContext(),
      listGameweeks(),
      gameweek === null
        ? Promise.resolve(null)
        : listGameweekFixtures(gameweek),
      gameweek === null
        ? Promise.resolve({})
        : getPublishedLineupsMapForGw(gameweek),
    ]);

  // Keep `finished` / `dataChecked` / `isCurrent` flags fresh in background (max 1x / 10m)
  if (gameweeks.meta.stale) {
    after(async () => {
      await syncGameweekFlagsInBackground();
    });
  }

  const gameweekIds = (gameweeks.data ?? []).map((row) => row.id);
  const fixtureRows = fixtures?.data ?? [];

  const matchParam = Array.isArray(query.match) ? query.match[0] : query.match;
  const requestedMatch = Number(matchParam);
  const initialMatchId =
    matchParam !== undefined &&
    Number.isInteger(requestedMatch) &&
    requestedMatch > 0 &&
    fixtureRows.some((row) => row.id === requestedMatch)
      ? requestedMatch
      : null;

  const deadline =
    gameweek === null
      ? null
      : gameweek === context.data?.current?.id
        ? context.data.current
        : gameweek === context.data?.next?.id
          ? context.data.next
          : null;

  const unavailable =
    fixtures === null || fixtures.data === null || fixtures.meta.source === "none";
  const hasFixtures = fixtureRows.length > 0;

  return (
    <>
      <FixturesPageView
        initialLocale={locale}
        gameweek={gameweek}
        gameweekIds={gameweekIds}
        deadlineTime={deadline?.deadlineTime ?? null}
        fixtureRows={fixtureRows}
        predictedLineupsByTeam={predictedLineupsByTeam}
        initialMatchId={initialMatchId}
        unavailable={unavailable}
      />
      {!unavailable && hasFixtures && gameweek !== null ? (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: serializeJsonLd(
              buildJsonLd(
                fixtureRows,
                format(copy.gameweek, { gw: gameweek }),
                locale,
                dictionary
              )
            ),
          }}
        />
      ) : null}
    </>
  );
}

export default async function FixturesPage({
  params,
  searchParams,
}: PageProps) {
  const { locale: raw } = await params;
  if (!isLocale(raw)) notFound();
  const locale = raw;

  return (
    <Suspense
      fallback={<DoctorFplPageLoader locale={locale} scene="fixtures" />}
    >
      <FixturesStreamedContent locale={locale} searchParams={searchParams} />
    </Suspense>
  );
}
