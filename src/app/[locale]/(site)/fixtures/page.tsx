import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CalendarRange } from "lucide-react";
import { Container } from "@/components/container";
import { EmptyState } from "@/components/empty-state";
import { LocalTime } from "@/components/local-time";
import { FixturesBoard } from "@/components/fixtures/fixtures-board";
import { GameweekStepButton } from "@/components/fixtures/gameweek-switcher";
import { DEFAULT_LOCALE, isLocale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { alternatesFor } from "@/i18n/metadata";
import { formatGameweekRange } from "@/lib/datetime";
import {
  getGameweekContext,
  listGameweeks,
  listGameweekFixtures,
  type FixtureListItem,
} from "@/server/services/fixtures";

/**
 * The fixture list is a dynamic route: `?gw=` is page state and searchParams
 * always makes the route dynamic, so route-level revalidate is intent only —
 * the 60s freshness actually comes from the tagged service caches (see
 * src/server/services/cache.ts).
 */
export const revalidate = 60;

type PageProps = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/**
 * Which gameweek the request is for: the ?gw= value when it names a real
 * gameweek, otherwise the current one, otherwise the next. An out-of-range
 * number is ignored rather than rendered as an empty page — a URL is not a
 * user error worth an error state.
 */
async function resolveGameweek(
  value: string | string[] | undefined
): Promise<number | null> {
  const gameweeks = await listGameweeks();
  const known = gameweeks.data ?? [];
  const requested = Number(Array.isArray(value) ? value[0] : value);

  if (Number.isInteger(requested) && known.some((row) => row.id === requested)) {
    return requested;
  }

  const context = await getGameweekContext();
  return context.data?.current?.id ?? context.data?.next?.id ?? null;
}

export async function generateMetadata({
  params,
  searchParams,
}: PageProps): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  const dictionary = getDictionary(locale);
  const query = await searchParams;
  const gameweek = await resolveGameweek(query.gw);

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
    // ?gw= keeps its own canonical: each gameweek is genuinely different
    // content, and the language alternates must point at the same gameweek.
    alternates: alternatesFor(`/fixtures?gw=${gameweek}`, locale),
  };
}

function buildJsonLd(
  fixtures: FixtureListItem[],
  listName: string,
  eventName: (fixture: FixtureListItem) => string
) {
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: listName,
    itemListElement: fixtures.map((fixture, index) => ({
      "@type": "ListItem",
      position: index + 1,
      item: {
        "@type": "SportsEvent",
        name: eventName(fixture),
        ...(fixture.kickoffTime ? { startDate: fixture.kickoffTime } : {}),
        homeTeam: { "@type": "SportsTeam", name: fixture.home.name },
        awayTeam: { "@type": "SportsTeam", name: fixture.away.name },
      },
    })),
  };
}

export default async function FixturesPage({ params, searchParams }: PageProps) {
  const { locale: raw } = await params;
  if (!isLocale(raw)) notFound();
  const locale = raw;

  const dictionary = getDictionary(locale);
  const copy = dictionary.fixtures;
  const query = await searchParams;

  const gameweek = await resolveGameweek(query.gw);
  const [context, gameweeks, fixtures] = await Promise.all([
    getGameweekContext(),
    listGameweeks(),
    gameweek === null
      ? Promise.resolve(null)
      : listGameweekFixtures(gameweek),
  ]);

  const gameweekIds = (gameweeks.data ?? []).map((row) => row.id);

  // ?match= expands that fixture's panel inline on load. Validated against
  // the rendered gameweek, so a stale or foreign id is ignored, never an
  // error.
  const matchParam = Array.isArray(query.match) ? query.match[0] : query.match;
  const requestedMatch = Number(matchParam);
  const initialMatchId =
    matchParam !== undefined &&
    Number.isInteger(requestedMatch) &&
    requestedMatch > 0 &&
    (fixtures?.data ?? []).some((row) => row.id === requestedMatch)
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

  // The gameweek's date range ("18–20 September 2026") for the header line.
  const kickoffs = (fixtures?.data ?? []).flatMap((row) =>
    row.kickoffTime ? [row.kickoffTime] : []
  );
  const kickoffRange =
    kickoffs.length > 0
      ? formatGameweekRange(
          kickoffs[0],
          kickoffs.length > 1 ? kickoffs[kickoffs.length - 1] : null,
          locale
        )
      : null;

  // The deadline template's {time} slot receives a client-upgraded LocalTime.
  const deadlineParts = copy.deadline.split("{time}");

  const unavailable =
    fixtures === null || fixtures.data === null || fixtures.meta.source === "none";
  const hasFixtures =
    fixtures?.data !== null && (fixtures?.data?.length ?? 0) > 0;

  return (
    <Container className="py-8 md:py-10">
      {/* Centred header (30 Sep review): the title on a sky bar, the gameweek
          line flanked by the step buttons, then the deadline. */}
      <div className="mt-2 flex flex-col items-center gap-3 text-center">
        <div className="w-full rounded-md border border-white/20 bg-navy px-4 py-3">
          <div className="flex items-center justify-center gap-2 sm:gap-3">
            <CalendarRange
              aria-hidden="true"
              className="size-7 shrink-0 text-white sm:size-8"
            />
            <h1 className="font-heading text-display font-extrabold tracking-tight text-white">
              {copy.title}
            </h1>
          </div>
        </div>

        {gameweek !== null ? (
          <div className="flex items-center gap-2">
            <GameweekStepButton
              locale={locale}
              gameweekId={gameweek}
              gameweekIds={gameweekIds}
              direction="previous"
              label={copy.previousGameweek}
            />
            <p className="text-sm text-muted-foreground sm:text-base">
              <span>{format(copy.gameweek, { gw: gameweek })}</span>
              {kickoffRange ? (
                <>
                  <span aria-hidden="true"> · </span>
                  <span>{kickoffRange}</span>
                </>
              ) : null}
            </p>
            <GameweekStepButton
              locale={locale}
              gameweekId={gameweek}
              gameweekIds={gameweekIds}
              direction="next"
              label={copy.nextGameweek}
            />
          </div>
        ) : null}

        {deadline ? (
          <p className="text-xs text-muted-foreground sm:text-sm">
            {deadlineParts[0]}
            <LocalTime
              iso={deadline.deadlineTime}
              locale={locale}
              variant="datetime"
            />
            {deadlineParts[1] ?? ""}
          </p>
        ) : null}

      </div>

      {/* Thin divider between the header block and the fixture list. */}
      <hr className="mt-6 border-sky/20" />

      <div className="mt-6">
        {hasFixtures && gameweek !== null && fixtures?.data ? (
          <FixturesBoard
            fixtures={fixtures.data}
            gameweekId={gameweek}
            locale={locale}
            initialMatchId={initialMatchId}
          />
        ) : (
          <EmptyState
            title={
              unavailable
                ? dictionary.common.unavailableHeading
                : copy.noFixturesHeading
            }
            description={
              unavailable
                ? dictionary.common.unavailableBody
                : copy.noFixturesBody
            }
          />
        )}
      </div>

      {hasFixtures && fixtures?.data ? (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(
              buildJsonLd(
                fixtures.data,
                format(copy.gameweek, { gw: gameweek ?? "" }),
                (fixture) =>
                  format(copy.eventName, {
                    home: fixture.home.name,
                    away: fixture.away.name,
                  })
              )
            ).replace(/</g, "\\u003c"),
          }}
        />
      ) : null}
    </Container>
  );
}
