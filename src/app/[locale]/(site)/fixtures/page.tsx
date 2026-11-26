import { cache } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarRange, Clock } from "lucide-react";
import { Container } from "@/components/container";
import { EmptyState } from "@/components/empty-state";
import { LocalTime } from "@/components/local-time";
import { FixturesBoard } from "@/components/fixtures/fixtures-board";
import {
  GameweekSelect,
  GameweekStepButton,
} from "@/components/fixtures/gameweek-switcher";
import { DEFAULT_LOCALE, isLocale, localePath } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { alternatesFor } from "@/i18n/metadata";
import { cn } from "@/lib/utils";
import {
  getGameweekContext,
  listGameweeks,
  listGameweekFixtures,
  type FixtureListItem,
} from "@/server/services/fixtures";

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

    const context = await getGameweekContext();
    const base = context.data?.current?.id ?? context.data?.next?.id ?? null;
    if (base === null) return null;

    for (const candidate of known.filter((row) => row.id >= base)) {
      const fixtures = await listGameweekFixtures(candidate.id);
      if ((fixtures.data ?? []).some((fixture) => !fixture.finished)) {
        return candidate.id;
      }
    }

    return base;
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

function nearbyGameweeks(gameweekIds: number[], active: number): number[] {
  const index = gameweekIds.indexOf(active);
  if (index === -1) return gameweekIds.slice(0, 7);
  const start = Math.max(0, Math.min(index - 3, gameweekIds.length - 7));
  return gameweekIds.slice(start, start + 7);
}

export default async function FixturesPage({ params, searchParams }: PageProps) {
  const { locale: raw } = await params;
  if (!isLocale(raw)) notFound();
  const locale = raw;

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

  const finishedCount = fixtureRows.filter((f) => f.finished).length;
  const liveCount = fixtureRows.filter((f) => Boolean(f.started) && !f.finished).length;
  const upcomingCount = fixtureRows.length - finishedCount - liveCount;
  const quickGws =
    gameweek !== null ? nearbyGameweeks(gameweekIds, gameweek) : [];

  return (
    <div>
      {/* Broadcast Matchday Hero */}
      <section className="bg-hero-arena border-b border-white/10 text-white">
        <Container className="py-7 md:py-10">
          <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-3">
                <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl border border-pitch/35 bg-pitch/15 text-pitch">
                  <CalendarRange aria-hidden="true" className="size-5" />
                </span>
                <h1 className="font-heading text-display font-extrabold tracking-tight text-white">
                  {copy.title}
                </h1>
                {gameweek !== null ? (
                  <span className="rounded-full border border-pitch/40 bg-pitch/15 px-3.5 py-1 font-heading text-sm font-extrabold text-pitch">
                    {format(copy.gameweek, { gw: gameweek })}
                  </span>
                ) : null}
              </div>

              <p className="mt-2.5 max-w-2xl text-sm leading-relaxed text-white/75">
                {copy.heroSubtitle}
              </p>

              <div className="mt-4 flex flex-wrap items-center gap-2">
                {deadline ? (
                  <p className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-navy-deep/75 px-3.5 py-1.5 text-xs font-medium text-white/90 sm:text-sm">
                    <Clock
                      aria-hidden="true"
                      className="size-4 shrink-0 text-pitch"
                    />
                    <span>
                      {deadlineParts[0]}
                      <LocalTime
                        iso={deadline.deadlineTime}
                        locale={locale}
                        variant="datetime"
                        className="font-bold text-white"
                      />
                      {deadlineParts[1] ?? ""}
                    </span>
                  </p>
                ) : null}

                {hasFixtures ? (
                  <>
                    <span className="rounded-xl border border-white/15 bg-white/8 px-3 py-1.5 text-xs font-semibold text-white/85">
                      {format(copy.summaryTotal, { count: fixtureRows.length })}
                    </span>
                    {liveCount > 0 ? (
                      <span className="rounded-xl border border-danger/45 bg-danger/20 px-3 py-1.5 text-xs font-bold text-white">
                        {format(copy.summaryLive, { count: liveCount })}
                      </span>
                    ) : null}
                    {finishedCount > 0 ? (
                      <span className="rounded-xl border border-white/15 bg-white/8 px-3 py-1.5 text-xs font-medium text-white/75">
                        {format(copy.summaryFinished, { count: finishedCount })}
                      </span>
                    ) : null}
                    {upcomingCount > 0 ? (
                      <span className="rounded-xl border border-sky-bright/30 bg-sky-bright/12 px-3 py-1.5 text-xs font-semibold text-sky-bright">
                        {format(copy.summaryUpcoming, { count: upcomingCount })}
                      </span>
                    ) : null}
                  </>
                ) : null}
              </div>
            </div>

            {gameweek !== null ? (
              <div className="flex flex-col gap-2.5 lg:items-end">
                <div className="flex flex-wrap items-center gap-2">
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
                    optionTemplate={copy.gameweekOption}
                  />
                  <GameweekStepButton
                    locale={locale}
                    gameweekId={gameweek}
                    gameweekIds={gameweekIds}
                    direction="next"
                    label={copy.nextGameweek}
                  />
                </div>

                {/* Quick Gameweek Pill Ribbon (uses compact GW {gw} so full "Gameweek {gw}" stays unique to the active header badge) */}
                {quickGws.length > 1 ? (
                  <nav
                    aria-label={copy.selectGameweek}
                    className="flex items-center gap-1 overflow-x-auto rounded-xl border border-white/12 bg-navy-deep/70 p-1"
                  >
                    {quickGws.map((gwId) => {
                      const active = gwId === gameweek;
                      return (
                        <Link
                          key={gwId}
                          href={localePath(locale, `/fixtures?gw=${gwId}`)}
                          aria-current={active ? "page" : undefined}
                          className={cn(
                            "inline-flex min-h-8 items-center justify-center rounded-lg px-2.5 font-heading text-xs font-extrabold whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none",
                            active
                              ? "bg-pitch text-navy shadow-2xs"
                              : "text-white/75 hover:bg-white/10 hover:text-white"
                          )}
                        >
                          {format(copy.gameweekOption, { gw: gwId })}
                        </Link>
                      );
                    })}
                  </nav>
                ) : null}
              </div>
            ) : null}
          </div>
        </Container>
      </section>

      <Container className="py-6 md:py-10">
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
                    (fixture) =>
                      format(copy.eventName, {
                        home: fixture.home.name,
                        away: fixture.away.name,
                      })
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
