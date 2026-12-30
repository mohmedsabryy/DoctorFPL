import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { after } from "next/server";
import { Container } from "@/components/container";
import { EmptyState } from "@/components/empty-state";
import { PlayersHub } from "@/components/players/players-hub";
import { ToolJsonLd } from "@/components/seo/tool-json-ld";
import { DoctorFplPageLoader } from "@/components/ui/doctor-fpl-loader";
import { DEFAULT_LOCALE, isLocale, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { alternatesFor } from "@/i18n/metadata";
import { formatPlayerClubName } from "@/lib/player-names";
import { parsePlayersQuery } from "@/lib/players-query";
import {
  getLivePlayerHistory,
  getPlayerBoard,
  getTeamUpcomingFixtures,
} from "@/server/services/players";
import { triggerPlayersBackgroundSync } from "@/server/services/players-sync";

export const revalidate = 300;

type PageProps = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  const dictionary = getDictionary(locale);

  return {
    title: dictionary.metadata.titles.players,
    description: dictionary.metadata.descriptions.players,
    alternates: alternatesFor("/players", locale),
  };
}

async function PlayersStreamedContent({
  locale,
  searchParams,
}: {
  locale: Locale;
  searchParams: PageProps["searchParams"];
}) {
  const dictionary = getDictionary(locale);
  const query = parsePlayersQuery(await searchParams);
  const playerId = query.player;

  const [board, teamFixtures, initialHistory] = await Promise.all([
    getPlayerBoard(),
    getTeamUpcomingFixtures(),
    playerId !== null ? getLivePlayerHistory(playerId) : Promise.resolve(null),
  ]);

  if (board.meta.stale) {
    after(async () => {
      await triggerPlayersBackgroundSync();
    });
  }

  const rows = board.data ?? [];
  const unavailable = board.data === null || board.meta.source === "none";

  if (unavailable || rows.length === 0) {
    return (
      <div>
        <section className="bg-hero-arena border-b border-white/10 text-white">
          <Container className="py-4 md:py-6">
            <h1 className="font-heading text-2xl font-extrabold tracking-tight text-white sm:text-3xl md:text-display">
              {dictionary.players.title}
            </h1>
          </Container>
        </section>

        <Container className="py-6 md:py-8">
          <EmptyState
            title={dictionary.common.unavailableHeading}
            description={dictionary.common.unavailableBody}
          />
        </Container>
      </div>
    );
  }

  const collator = new Intl.Collator("en", { sensitivity: "base" });
  const teams = Array.from(
    new Map(rows.map((row) => [row.team.id, row.team])).values()
  ).sort((a, b) =>
    collator.compare(formatPlayerClubName(a), formatPlayerClubName(b))
  );

  return (
    <PlayersHub
      rows={rows}
      teams={teams}
      teamFixtures={teamFixtures}
      initialQuery={query}
      initialHistory={initialHistory}
      meta={board.meta}
      locale={locale}
    />
  );
}

export default async function PlayersPage({
  params,
  searchParams,
}: PageProps) {
  const { locale: raw } = await params;
  if (!isLocale(raw)) notFound();
  const locale = raw;
  const dictionary = getDictionary(locale);

  return (
    <>
      <ToolJsonLd
        locale={locale}
        path="/players"
        name={dictionary.metadata.titles.players}
        description={dictionary.metadata.descriptions.players}
        breadcrumbName={dictionary.nav.players}
      />
      <Suspense fallback={<DoctorFplPageLoader locale={locale} scene="players" />}>
        <PlayersStreamedContent locale={locale} searchParams={searchParams} />
      </Suspense>
    </>
  );
}
