import { cache, Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { after } from "next/server";
import { Clock } from "lucide-react";
import { Container } from "@/components/container";
import { EmptyState } from "@/components/empty-state";
import { LocalTime } from "@/components/local-time";
import { FixturesBoard } from "@/components/fixtures/fixtures-board";
import {
  GameweekSelect,
  GameweekStepButton,
} from "@/components/fixtures/gameweek-switcher";
import { DoctorFplPageLoader } from "@/components/ui/doctor-fpl-loader";
import { DEFAULT_LOCALE, isLocale } from "@/i18n/config";
import { format, getDictionary, type Dictionary } from "@/i18n/dictionaries";
import { alternatesFor } from "@/i18n/metadata";
import { clubDisplayName } from "@/lib/club-name";
import type { Locale } from "@/i18n/config";
import {
  getGameweekContext,
  listGameweeks,
  listGameweekFixtures,
  resolveDefaultGameweekId,
  type FixtureListItem,
} from "@/server/services/fixtures";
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
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: listName,
    itemListElement: fixtures.map((fixture, index) => {
      const homeName = clubDisplayName(fixture.home, locale, dictionary);
      const awayName = clubDisplayName(fixture.away, locale, dictionary);
      return {
        "@type": "ListItem",
        position: index + 1,
        item: {
          "@type": "SportsEvent",
          name: format(dictionary.fixtures.eventName, {
            home: homeName,
            away: awayName,
          }),
          ...(fixture.kickoffTime ? { startDate: fixture.kickoffTime } : {}),
          homeTeam: { "@type": "SportsTeam", name: homeName },
          awayTeam: { "@type": "SportsTeam", name: awayName },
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
  const [context, gameweeks, fixtures] = await Promise.all([
    getGameweekContext(),
    listGameweeks(),
    gameweek === null
      ? Promise.resolve(null)
      : listGameweekFixtures(gameweek),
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

  const deadlineParts = copy.deadline.split("{time}");

  const unavailable =
    fixtures === null || fixtures.data === null || fixtures.meta.source === "none";
  const hasFixtures = fixtureRows.length > 0;
  const activeGwLabel =
    gameweek !== null ? format(copy.gameweek, { gw: gameweek }) : null;

  return (
    <div>
      {/* Clean Broadcast Stadium Banner — aligned with Manager Profile rhythm */}
      <section className="bg-hero-arena border-b border-white/10 text-white">
        <Container className="py-3.5 md:py-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <h1 className="font-heading text-2xl font-extrabold tracking-tight text-white sm:text-3xl md:text-display">
                {copy.title}
              </h1>

              {deadline ? (
                <p className="text-chip-name mt-1 inline-flex items-center gap-1.5 font-medium text-white/80 sm:text-xs">
                  <Clock
                    aria-hidden="true"
                    className="size-3.5 shrink-0 text-pitch"
                  />
                  <span>
                    {deadlineParts[0]}
                    <LocalTime
                      iso={deadline.deadlineTime}
                      locale={locale}
                      variant="weekdayDateTime"
                      className="font-bold text-white"
                    />
                    {deadlineParts[1] ?? ""}
                  </span>
                </p>
              ) : null}
            </div>

            {gameweek !== null && activeGwLabel !== null ? (
              <div className="gw-switcher-shell flex w-full items-center justify-between gap-1.5 rounded-2xl p-1 sm:w-auto">
                <GameweekStepButton
                  locale={locale}
                  gameweekId={gameweek}
                  gameweekIds={gameweekIds}
                  direction="previous"
                  label={copy.previousGameweek}
                />
                <GameweekSelect
                  locale={locale}
                  gameweekId={gameweek}
                  gameweekIds={gameweekIds}
                  label={copy.selectGameweek}
                  activeLabel={activeGwLabel}
                  gameweekTemplate={copy.gameweek}
                />
                <GameweekStepButton
                  locale={locale}
                  gameweekId={gameweek}
                  gameweekIds={gameweekIds}
                  direction="next"
                  label={copy.nextGameweek}
                />
              </div>
            ) : null}
          </div>
        </Container>
      </section>

      <Container className="py-5 md:py-8">
        {unavailable ? (
          <EmptyState
            title={dictionary.common.unavailableHeading}
            description={dictionary.common.unavailableBody}
          />
        ) : !hasFixtures || gameweek === null ? (
          <EmptyState
            title={copy.noFixturesHeading}
            description={copy.noFixturesBody}
          />
        ) : (
          <>
            <FixturesBoard
              fixtures={fixtureRows}
              gameweekId={gameweek}
              locale={locale}
              initialMatchId={initialMatchId}
            />

            <script
              type="application/ld+json"
              dangerouslySetInnerHTML={{
                __html: JSON.stringify(
                  buildJsonLd(
                    fixtureRows,
                    format(copy.gameweek, { gw: gameweek }),
                    locale,
                    dictionary
                  )
                ).replace(/</g, "\\u003c"),
              }}
            />
          </>
        )}
      </Container>
    </div>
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
