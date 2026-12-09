import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  Activity,
  ArrowRight,
  Award,
  CalendarRange,
  Flame,
  Grid3x3,
  Layers,
  TrendingUp,
  UserCheck,
  Users,
  Zap,
} from "lucide-react";
import { Container } from "@/components/container";
import { DeadlineCountdown } from "@/components/deadline-countdown";
import { FdrChip } from "@/components/fdr/fdr-chip";
import { LocalTime } from "@/components/local-time";
import { FplPitch } from "@/components/pitch/fpl-pitch";
import { PlayerImage } from "@/components/player-image";
import { PositionBadge } from "@/components/players/position-badge";
import { PriceValue } from "@/components/players/price-value";
import { TeamBadge } from "@/components/team-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DoctorFplPageLoader } from "@/components/ui/doctor-fpl-loader";
import { DEFAULT_LOCALE, isLocale, localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { alternatesFor } from "@/i18n/metadata";
import { buildShowcaseSquad } from "@/lib/pitch-squad";
import { isDifferentialBadge } from "@/lib/player-badges";
import type { PlayerBoardItem } from "@/lib/player-types";
import { getSession } from "@/lib/session";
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

function RadarPlayerRow({
  row,
  locale,
  href,
  metricPrimary,
  metricSecondary,
  difficultyLabel,
}: {
  row: PlayerBoardItem;
  locale: "ar" | "en";
  href: string;
  metricPrimary: string;
  metricSecondary?: string;
  difficultyLabel: (level: number) => string;
}) {
  const playerName =
    locale === "ar" ? (row.webNameAr ?? row.webName) : row.webName;
  const teamShort =
    locale === "ar" ? (row.team.shortNameAr ?? row.team.shortName) : row.team.shortName;
  const nextFix = row.nextFixtures[0] ?? null;

  return (
    <li>
      <Link
        href={href}
        className="group flex items-center justify-between gap-2.5 rounded-xl border border-transparent px-2.5 py-2 transition-colors hover:border-border hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <PlayerImage
            code={row.code}
            alt=""
            size={40}
            className="rounded-lg ring-1 ring-border"
          />
          <div className="min-w-0">
            <p
              dir="auto"
              className="truncate text-sm font-bold text-navy group-hover:text-sky-strong"
            >
              {playerName}
            </p>
            <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
              <TeamBadge
                code={row.team.code}
                shortName={teamShort}
                className="size-4"
              />
              <span dir="ltr" className="font-semibold">
                {teamShort}
              </span>
              <PositionBadge
                positionId={row.position.id}
                label={row.position.shortName}
                className="px-1.5 py-0"
              />
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {nextFix ? (
            <FdrChip
              opponent={nextFix.opponent.shortName}
              suffix={nextFix.isHome ? "H" : "A"} // i18n-exempt: FPL venue code
              difficulty={nextFix.difficulty}
              label={difficultyLabel(nextFix.difficulty ?? 0)}
              className="hidden sm:inline-flex"
            />
          ) : null}

          <div className="text-end">
            <span
              dir="auto"
              className="block font-heading text-base font-extrabold tabular-nums text-navy"
            >
              {metricPrimary}
            </span>
            {metricSecondary ? (
              <span
                dir="auto"
                className="block text-xs font-medium tabular-nums text-muted-foreground"
              >
                {metricSecondary}
              </span>
            ) : null}
          </div>
        </div>
      </Link>
    </li>
  );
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

  const dictionary = getDictionary(locale);
  const copy = dictionary.home;
  const playersCopy = dictionary.players;
  const fixturesCopy = dictionary.fixtures;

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

  const difficultyLabel = (level: number) =>
    format(playersCopy.fixtures.difficulty, { level });

  const pitchSquad = buildShowcaseSquad(allPlayers);

  return (
    <div>
      {/* 1. Kinetic Broadcast Hero + Interactive FPL Pitch */}
      <section className="bg-hero-arena relative overflow-hidden border-b border-white/10 text-white">
        <Container className="py-8 md:py-12">
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-center">
            <div className="lg:col-span-5">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-pitch/35 bg-pitch/15 px-3.5 py-1 font-heading text-xs font-extrabold tracking-wider text-pitch uppercase">
                <span aria-hidden="true" className="size-1.5 rounded-full bg-pitch" />
                {copy.badge}
              </span>

              <h1 className="mt-4 font-heading text-display font-extrabold tracking-tight text-white">
                {copy.heroTitle}
              </h1>

              <p className="mt-3 text-sm leading-relaxed text-white/80 sm:text-base">
                {copy.tagline}
              </p>

              {deadlineGw ? (
                <div className="mt-5">
                  <DeadlineCountdown
                    deadlineIso={deadlineGw.deadlineTime}
                    gameweek={deadlineGw.id}
                    locale={locale}
                    variant="compact"
                  />
                </div>
              ) : null}

              <div className="mt-6 flex flex-wrap items-center gap-3">
                <Button
                  asChild
                  variant="pitch"
                  size="lg"
                  className="min-h-11 px-5 shadow-md"
                >
                  <Link href={localePath(locale, "/players")}>
                    <Users aria-hidden="true" className="size-4" />
                    {copy.playersAction}
                  </Link>
                </Button>

                <Button
                  asChild
                  variant="outline"
                  size="lg"
                  className="min-h-11 border-white/25 bg-white/10 px-5 font-bold text-white hover:bg-white/20 hover:text-white focus-visible:ring-white/70"
                >
                  <Link href={localePath(locale, "/fixtures")}>
                    <CalendarRange aria-hidden="true" className="size-4" />
                    {copy.fixturesAction}
                  </Link>
                </Button>

                {session ? (
                  <Button
                    asChild
                    variant="ghost"
                    size="lg"
                    className="min-h-11 px-3 font-semibold text-sky-bright hover:bg-white/10 hover:text-white"
                  >
                    <Link href={localePath(locale, "/profile")}>
                      <UserCheck aria-hidden="true" className="size-4" />
                      {copy.profileAction}
                    </Link>
                  </Button>
                ) : (
                  <Button
                    asChild
                    variant="ghost"
                    size="lg"
                    className="min-h-11 px-3 font-semibold text-sky-bright hover:bg-white/10 hover:text-white"
                  >
                    <Link href={localePath(locale, "/signup")}>
                      {copy.createAccount}
                      <ArrowRight
                        aria-hidden="true"
                        className="size-4 rtl:rotate-180"
                      />
                    </Link>
                  </Button>
                )}
              </div>
            </div>

            <div className="-mx-2 sm:mx-0 lg:col-span-7">
              <FplPitch
                locale={locale}
                variant="full"
                squad={pitchSquad}
              />
            </div>
          </div>
        </Container>
      </section>

      <Container className="flex flex-col gap-10 py-8 md:py-12">
        {/* 2. Live Gameweek Matchday Strip */}
        {activeGwId !== null && gwFixtures.length > 0 ? (
          <section aria-labelledby="home-matchday-heading">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex size-8 items-center justify-center rounded-lg bg-navy text-pitch">
                  <CalendarRange aria-hidden="true" className="size-4" />
                </span>
                <h2
                  id="home-matchday-heading"
                  className="font-heading text-xl font-extrabold tracking-tight text-navy"
                >
                  {format(copy.matchdayTitle, { gw: activeGwId })}
                </h2>
              </div>

              <Link
                href={localePath(locale, `/fixtures?gw=${activeGwId}`)}
                className="inline-flex items-center gap-1 text-sm font-bold text-sky-strong hover:text-navy"
              >
                {copy.viewAllFixtures}
                <ArrowRight
                  aria-hidden="true"
                  className="size-4 rtl:rotate-180"
                />
              </Link>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {gwFixtures.map((fixture) => {
                const hasResult = fixture.finished || Boolean(fixture.started);
                return (
                  <Link
                    key={fixture.id}
                    href={localePath(
                      locale,
                      `/fixtures?gw=${activeGwId}&match=${fixture.id}`
                    )}
                    className="group flex flex-col justify-between gap-3 rounded-2xl border border-border bg-card p-3.5 shadow-2xs transition-all hover:border-sky-strong/40 hover:shadow-sm focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <TeamBadge
                          code={fixture.home.code}
                          shortName={fixture.home.shortName}
                          className="size-6"
                        />
                        <span
                          dir="ltr"
                          className="font-heading text-sm font-extrabold text-navy"
                        >
                          {fixture.home.shortName}
                        </span>
                      </div>
                      {hasResult ? (
                        <span
                          dir="ltr"
                          className="font-heading text-base font-extrabold tabular-nums text-navy"
                        >
                          {fixture.homeScore ?? 0}
                        </span>
                      ) : null}
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <TeamBadge
                          code={fixture.away.code}
                          shortName={fixture.away.shortName}
                          className="size-6"
                        />
                        <span
                          dir="ltr"
                          className="font-heading text-sm font-extrabold text-navy"
                        >
                          {fixture.away.shortName}
                        </span>
                      </div>
                      {hasResult ? (
                        <span
                          dir="ltr"
                          className="font-heading text-base font-extrabold tabular-nums text-navy"
                        >
                          {fixture.awayScore ?? 0}
                        </span>
                      ) : null}
                    </div>

                    <div className="flex items-center justify-between border-t border-border pt-2 text-xs">
                      {fixture.finished ? (
                        <span className="font-bold text-muted-foreground">
                          {fixturesCopy.fullTime}
                        </span>
                      ) : fixture.started ? (
                        <span className="font-bold text-danger">
                          {fixturesCopy.live}
                        </span>
                      ) : fixture.kickoffTime ? (
                        <LocalTime
                          iso={fixture.kickoffTime}
                          locale={locale}
                          variant="datetime"
                          className="font-semibold text-muted-foreground"
                        />
                      ) : (
                        <span className="text-muted-foreground">
                          {fixturesCopy.tbc}
                        </span>
                      )}

                      <ArrowRight
                        aria-hidden="true"
                        className="size-3.5 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-sky-strong rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
                      />
                    </div>
                  </Link>
                );
              })}
            </div>
          </section>
        ) : null}

        {/* 3. Live Scouting Radar Bento (3 Data Columns) */}
        {allPlayers.length > 0 ? (
          <section aria-labelledby="home-radar-heading">
            <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="font-heading text-xs font-extrabold tracking-wider text-pitch-strong uppercase">
                  {copy.scoutingSectionBadge}
                </p>
                <h2
                  id="home-radar-heading"
                  className="mt-1 font-heading text-2xl font-extrabold tracking-tight text-navy sm:text-3xl"
                >
                  {copy.scoutingSectionTitle}
                </h2>
              </div>

              <Link
                href={localePath(locale, "/players")}
                className="inline-flex items-center gap-1.5 text-sm font-bold text-sky-strong hover:text-navy"
              >
                {copy.playersAction}
                <ArrowRight
                  aria-hidden="true"
                  className="size-4 rtl:rotate-180"
                />
              </Link>
            </div>

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
              {/* Radar 1: Hot Form */}
              <div className="flex flex-col justify-between rounded-2xl border border-border bg-card p-5 shadow-xs">
                <div>
                  <div className="flex items-center justify-between gap-2 border-b border-border pb-3.5">
                    <div className="flex items-center gap-2.5">
                      <span className="inline-flex size-9 items-center justify-center rounded-xl bg-danger/10 text-danger">
                        <Flame aria-hidden="true" className="size-5" />
                      </span>
                      <div>
                        <h3 className="font-heading text-lg font-extrabold text-navy">
                          {copy.hotFormTitle}
                        </h3>
                        <p className="text-xs text-muted-foreground">
                          {copy.hotFormSubtitle}
                        </p>
                      </div>
                    </div>
                  </div>

                  <ul className="mt-3 flex flex-col gap-1">
                    {hotFormPlayers.map((row) => (
                      <RadarPlayerRow
                        key={row.id}
                        row={row}
                        locale={locale}
                        href={localePath(
                          locale,
                          `/players?sort=form&player=${row.id}`
                        )}
                        metricPrimary={format(copy.formShort, {
                          form: (row.form ?? 0).toFixed(1),
                        })}
                        metricSecondary={format(copy.pointsShort, {
                          pts: row.totalPoints,
                        })}
                        difficultyLabel={difficultyLabel}
                      />
                    ))}
                  </ul>
                </div>
              </div>

              {/* Radar 2: Differential Gems */}
              <div className="flex flex-col justify-between rounded-2xl border border-border bg-card p-5 shadow-xs">
                <div>
                  <div className="flex items-center justify-between gap-2 border-b border-border pb-3.5">
                    <div className="flex items-center gap-2.5">
                      <span className="inline-flex size-9 items-center justify-center rounded-xl bg-sky/12 text-sky-strong">
                        <Zap aria-hidden="true" className="size-5" />
                      </span>
                      <div>
                        <h3 className="font-heading text-lg font-extrabold text-navy">
                          {copy.differentialsTitle}
                        </h3>
                        <p className="text-xs text-muted-foreground">
                          {copy.differentialsSubtitle}
                        </p>
                      </div>
                    </div>
                  </div>

                  <ul className="mt-3 flex flex-col gap-1">
                    {differentialPlayers.map((row) => (
                      <RadarPlayerRow
                        key={row.id}
                        row={row}
                        locale={locale}
                        href={localePath(
                          locale,
                          `/players?preset=differentials&player=${row.id}`
                        )}
                        metricPrimary={format(copy.ownedShort, {
                          owned: (row.selectedByPercent ?? 0).toFixed(1),
                        })}
                        metricSecondary={format(copy.formShort, {
                          form: (row.form ?? 0).toFixed(1),
                        })}
                        difficultyLabel={difficultyLabel}
                      />
                    ))}
                  </ul>
                </div>
              </div>

              {/* Radar 3: Market & Points Leaders */}
              <div className="flex flex-col justify-between rounded-2xl border border-border bg-card p-5 shadow-xs">
                <div>
                  <div className="flex items-center justify-between gap-2 border-b border-border pb-3.5">
                    <div className="flex items-center gap-2.5">
                      <span className="inline-flex size-9 items-center justify-center rounded-xl bg-pitch-soft text-pitch-strong">
                        <TrendingUp aria-hidden="true" className="size-5" />
                      </span>
                      <div>
                        <h3 className="font-heading text-lg font-extrabold text-navy">
                          {copy.priceMoversTitle}
                        </h3>
                        <p className="text-xs text-muted-foreground">
                          {copy.priceMoversSubtitle}
                        </p>
                      </div>
                    </div>
                  </div>

                  <ul className="mt-3 flex flex-col gap-1">
                    {marketPlayers.map((row) => {
                      const playerName =
                        locale === "ar"
                          ? (row.webNameAr ?? row.webName)
                          : row.webName;
                      const teamShort =
                        locale === "ar"
                          ? (row.team.shortNameAr ?? row.team.shortName)
                          : row.team.shortName;

                      return (
                        <li key={row.id}>
                          <Link
                            href={localePath(
                              locale,
                              `/players?preset=top-scorers&player=${row.id}`
                            )}
                            className="group flex items-center justify-between gap-2.5 rounded-xl border border-transparent px-2.5 py-2 transition-colors hover:border-border hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <PlayerImage
                                code={row.code}
                                alt=""
                                size={40}
                                className="rounded-lg ring-1 ring-border"
                              />
                              <div className="min-w-0">
                                <p
                                  dir="auto"
                                  className="truncate text-sm font-bold text-navy group-hover:text-sky-strong"
                                >
                                  {playerName}
                                </p>
                                <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                                  <TeamBadge
                                    code={row.team.code}
                                    shortName={teamShort}
                                    className="size-4"
                                  />
                                  <span dir="ltr" className="font-semibold">
                                    {teamShort}
                                  </span>
                                  <PositionBadge
                                    positionId={row.position.id}
                                    label={row.position.shortName}
                                    className="px-1.5 py-0"
                                  />
                                </div>
                              </div>
                            </div>

                            <div className="text-end">
                              <PriceValue
                                cost={row.nowCost}
                                change={row.costChangeEvent}
                                locale={locale}
                                className="justify-end font-heading text-base font-extrabold text-navy"
                              />
                              <span
                                dir="auto"
                                className="block text-xs font-medium tabular-nums text-muted-foreground"
                              >
                                {format(copy.pointsShort, {
                                  pts: row.totalPoints,
                                })}
                              </span>
                            </div>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              </div>
            </div>
          </section>
        ) : null}

        {/* 4. Compact Upcoming Tools Roadmap Strip (zero duplicate links) */}
        <section aria-labelledby="home-toolkit-heading">
          <div className="rounded-2xl border border-border bg-card p-5 shadow-xs sm:p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3.5">
              <div>
                <p className="font-heading text-xs font-extrabold tracking-wider text-sky-strong uppercase">
                  {copy.roadmapSectionBadge}
                </p>
                <h2
                  id="home-toolkit-heading"
                  className="mt-0.5 font-heading text-xl font-extrabold tracking-tight text-navy sm:text-2xl"
                >
                  {copy.roadmapSectionTitle}
                </h2>
              </div>
              <Badge variant="gold">{copy.comingSoonBadge}</Badge>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[
                {
                  icon: Grid3x3,
                  title: copy.fdrPreviewTitle,
                  body: copy.fdrPreviewBody,
                },
                {
                  icon: Activity,
                  title: copy.injuriesPreviewTitle,
                  body: copy.injuriesPreviewBody,
                },
                {
                  icon: Layers,
                  title: copy.plannerPreviewTitle,
                  body: copy.plannerPreviewBody,
                },
                {
                  icon: Award,
                  title: copy.expertsPreviewTitle,
                  body: copy.expertsPreviewBody,
                },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.title}
                    className="flex items-start gap-3 rounded-xl border border-border bg-muted/35 p-3.5"
                  >
                    <Icon
                      aria-hidden="true"
                      className="mt-0.5 size-5 shrink-0 text-sky-strong"
                    />
                    <div className="min-w-0">
                      <h3 className="font-heading text-sm font-extrabold text-navy">
                        {item.title}
                      </h3>
                      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                        {item.body}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </Container>
    </div>
  );
}

export default async function HomePage({ params }: LocaleParams) {
  const { locale: raw } = await params;
  if (!isLocale(raw)) notFound();
  const locale = raw;

  return (
    <Suspense fallback={<DoctorFplPageLoader locale={locale} scene="home" />}>
      <HomeStreamedContent locale={locale} />
    </Suspense>
  );
}
