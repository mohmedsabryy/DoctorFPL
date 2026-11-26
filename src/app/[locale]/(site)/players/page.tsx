import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  CloudOff,
  Flame,
  SearchX,
  Trophy,
  Users,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { Container } from "@/components/container";
import { DataFreshness } from "@/components/data-freshness";
import { Pagination } from "@/components/players/pagination";
import { PlayerCards } from "@/components/players/player-cards";
import { PlayerDialog } from "@/components/players/player-dialog";
import { PlayerFilters } from "@/components/players/player-filters";
import { PlayerSearch } from "@/components/players/player-search";
import { PlayerTable } from "@/components/players/player-table";
import { PresetLinks } from "@/components/players/preset-links";
import { DEFAULT_LOCALE, isLocale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { alternatesFor } from "@/i18n/metadata";
import {
  clearPlayerFilters,
  parsePlayersQuery,
  playersHref,
  selectPlayerBoard,
  withSearch,
} from "@/lib/players-query";
import {
  getPlayerBoard,
  getPlayerDetail,
  getPlayerHistory,
} from "@/server/services/players";

export const revalidate = 1800;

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

function PlayersEmpty({
  icon: Icon,
  title,
  body,
  action,
  href,
}: {
  icon: LucideIcon;
  title: string;
  body: string;
  action?: string;
  href?: string;
}) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-card py-16 text-center shadow-2xs">
      <Icon aria-hidden="true" className="size-9 text-muted-foreground/50" />
      <h2 className="font-heading text-2xl font-extrabold text-navy">
        {title}
      </h2>
      <p className="max-w-md text-sm leading-relaxed text-muted-foreground">
        {body}
      </p>
      {action && href ? (
        <Link
          href={href}
          className="mt-1 rounded-lg bg-navy px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-navy-light focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          {action}
        </Link>
      ) : null}
    </div>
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
  const copy = dictionary.players;
  const query = parsePlayersQuery(await searchParams);
  const playerId = query.player;

  const [board, detail, history] = await Promise.all([
    getPlayerBoard(),
    playerId !== null ? getPlayerDetail(playerId) : Promise.resolve(null),
    playerId !== null ? getPlayerHistory(playerId) : Promise.resolve(null),
  ]);

  const rows = board.data ?? [];
  const selection = selectPlayerBoard(rows, query, locale);
  const unavailable =
    board.data === null || board.meta.source === "none";
  const playerRow =
    playerId !== null
      ? (rows.find((row) => row.id === playerId) ?? null)
      : null;
  const playerDetail = detail?.data ?? null;
  const playerHistory = history?.data ?? null;
  const listHref = playersHref(locale, { ...query, player: null });

  const countLabel = query.q
    ? format(copy.search.results, {
        count: selection.total,
        query: query.q,
      })
    : format(copy.resultCount, { count: selection.total });

  const hint =
    query.preset === "best-fixtures"
      ? copy.presets.bestFixturesHint
      : query.preset === "differentials"
        ? copy.presets.differentialsHint
        : null;

  const hasRows = selection.rows.length > 0;
  const teams = Array.from(
    new Map(rows.map((row) => [row.team.id, row.team])).values()
  ).sort((a, b) => a.name.localeCompare(b.name));

  // Live Scouting KPI Strip from the loaded mirror
  const highestPoints = rows.reduce(
    (max, r) => (r.totalPoints > max ? r.totalPoints : max),
    0
  );
  const hotFormCount = rows.filter((r) => r.badgeKinds.includes("hot-form")).length;
  const differentialCount = rows.filter((r) =>
    r.badgeKinds.includes("differential")
  ).length;

  const kpis = [
    {
      icon: Users,
      label: copy.kpi.matching,
      value: String(selection.total),
      tone: "bg-sky/12 text-sky-strong",
    },
    {
      icon: Trophy,
      label: copy.kpi.topPoints,
      value: String(highestPoints),
      tone: "bg-gold-soft text-gold-strong",
    },
    {
      icon: Flame,
      label: copy.kpi.hotCount,
      value: String(hotFormCount),
      tone: "bg-danger/10 text-danger",
    },
    {
      icon: Zap,
      label: copy.kpi.differentialsCount,
      value: String(differentialCount),
      tone: "bg-pitch-soft text-pitch-strong",
    },
  ];

  return (
    <div>
      {/* Broadcast Scouting Hero */}
      <section className="bg-hero-arena border-b border-white/10 text-white">
        <Container className="py-7 md:py-10">
          <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
            <div className="min-w-0">
              <div className="flex items-center gap-3">
                <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl border border-pitch/35 bg-pitch/15 text-pitch">
                  <Users aria-hidden="true" className="size-5" />
                </span>
                <h1 className="font-heading text-display font-extrabold tracking-tight text-white">
                  {copy.title}
                </h1>
              </div>
              <p className="mt-2.5 max-w-2xl text-sm leading-relaxed text-white/75">
                {copy.subtitle}
              </p>
            </div>

            <PlayerSearch
              locale={locale}
              query={query}
              className="w-full lg:w-[var(--players-search-width)]"
            />
          </div>
        </Container>
      </section>

      <Container className="py-6 md:py-8">
        {/* Live Scouting KPI Strip */}
        {!unavailable && rows.length > 0 ? (
          <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
            {kpis.map((kpi) => {
              const Icon = kpi.icon;
              return (
                <div
                  key={kpi.label}
                  className="flex items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3 shadow-2xs"
                >
                  <span
                    className={`inline-flex size-10 shrink-0 items-center justify-center rounded-xl ${kpi.tone}`}
                  >
                    <Icon aria-hidden="true" className="size-5" />
                  </span>
                  <div className="min-w-0">
                    <span
                      dir="ltr"
                      className="block font-heading text-2xl font-extrabold leading-none tabular-nums text-navy"
                    >
                      {kpi.value}
                    </span>
                    <span className="mt-1 block truncate text-xs font-medium text-muted-foreground">
                      {kpi.label}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}

        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <PresetLinks locale={locale} query={query} />
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <span className="font-bold text-navy">{countLabel}</span>
              <DataFreshness meta={board.meta} locale={locale} />
            </div>
          </div>

          <PlayerFilters locale={locale} query={query} teams={teams} />

          {hint ? (
            <p className="text-xs font-medium text-muted-foreground">{hint}</p>
          ) : null}
        </div>

        <div className="mt-5">
          {unavailable ? (
            <PlayersEmpty
              icon={CloudOff}
              title={dictionary.common.unavailableHeading}
              body={dictionary.common.unavailableBody}
            />
          ) : !hasRows ? (
            query.q ? (
              <PlayersEmpty
                icon={SearchX}
                title={copy.search.noResultsHeading}
                body={format(copy.search.noResultsBody, {
                  query: query.q,
                })}
                action={copy.search.clear}
                href={playersHref(locale, withSearch(query, ""))}
              />
            ) : query.preset === "differentials" ? (
              <PlayersEmpty
                icon={Users}
                title={copy.presets.differentialsEmptyHeading}
                body={copy.presets.differentialsEmptyBody}
                action={copy.empty.action}
                href={playersHref(locale, clearPlayerFilters(query))}
              />
            ) : (
              <PlayersEmpty
                icon={Users}
                title={copy.empty.heading}
                body={copy.empty.body}
                action={copy.empty.action}
                href={playersHref(locale, clearPlayerFilters(query))}
              />
            )
          ) : (
            <>
              <PlayerCards
                rows={selection.rows}
                query={query}
                locale={locale}
                showOnDesktop={query.view === "cards"}
              />
              {query.view === "table" ? (
                <PlayerTable
                  rows={selection.rows}
                  query={query}
                  locale={locale}
                />
              ) : null}
              <Pagination
                selection={selection}
                query={query}
                locale={locale}
                className="mt-6"
              />
            </>
          )}
        </div>

        <PlayerDialog
          open={playerRow !== null && playerDetail !== null}
          player={playerRow}
          detail={playerDetail}
          history={playerHistory}
          locale={locale}
          listHref={listHref}
        />
      </Container>
    </div>
  );
}
