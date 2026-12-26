"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { ViewerSquadState } from "@/app/api/fixtures/live/route";
import { DoctorFplLogoMark } from "@/components/brand-icons";
import { LocalTime } from "@/components/local-time";
import { TeamBadge } from "@/components/team-badge";
import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { clubCompactName } from "@/lib/club-name";
import type { FplFixture } from "@/lib/fpl-types";
import type {
  HomeFdrSwingClub,
  HomeFixtureCardItem,
  HomeQuickPostItem,
  HomeSideStoryItem,
} from "@/lib/homepage-config";
import { cn } from "@/lib/utils";

type ArticleFilterKey = "all" | "articles" | "quick";
type MatchRailTab = "fixtures" | "fdr";

type UnifiedEditorialItem = {
  id: string;
  href: string;
  filterBucket: Exclude<ArticleFilterKey, "all">;
  title: string;
  excerpt: string | null;
  imageUrl: string | null;
  teamCode: number | null;
  teamShort: string | null;
  sourceLabel: string;
  publishedAt: string | null;
  readingMinutes: number | null;
};

function softFdrClass(difficulty: number, isBlank: boolean): string {
  if (isBlank) return "home-fdr-soft-3";
  switch (difficulty) {
    case 1:
      return "home-fdr-soft-1";
    case 2:
      return "home-fdr-soft-2";
    case 4:
      return "home-fdr-soft-4";
    case 5:
      return "home-fdr-soft-5";
    default:
      return "home-fdr-soft-3";
  }
}

function formatShortDate(iso: string | null, locale: Locale): string {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  try {
    return new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-GB", {
      month: "short",
      day: "numeric",
    }).format(new Date(ms));
  } catch {
    return "";
  }
}

function EditorialFallbackThumb({
  teamCode,
  teamShort,
  compact = false,
}: {
  teamCode: number | null;
  teamShort: string | null;
  compact?: boolean;
}) {
  return (
    <div className="flex size-full items-center justify-center bg-home-hero-surface text-white">
      {teamCode && teamShort ? (
        <TeamBadge
          code={teamCode}
          shortName={teamShort}
          className={compact ? "size-7" : "size-12"}
        />
      ) : (
        <DoctorFplLogoMark
          tone="light"
          className={compact ? "size-6 opacity-80" : "size-10 opacity-80"}
        />
      )}
    </div>
  );
}

/**
 * Editorial News & Articles Card (Articles + Quick Posts ONLY — Zero Pressers).
 * Features a balanced horizontal lead story and cohesive 2-column secondary
 * article tiles on desktop / clean horizontal rows on mobile.
 */
export function HomeArticlesCard({
  locale,
  latestStories,
  quickPosts,
}: {
  locale: Locale;
  latestStories: HomeSideStoryItem[];
  quickPosts: HomeQuickPostItem[];
}) {
  const dict = getDictionary(locale);
  const v5 = dict.home.v5;
  const v2 = dict.home.v2;

  const [activeFilter, setActiveFilter] = useState<ArticleFilterKey>("all");

  const { articleItems, quickOnlyItems } = useMemo(() => {
    const articlesOnly: UnifiedEditorialItem[] = latestStories
      .filter(
        (item) => item.kind !== "QUICK_POST" && item.kind !== "PRESS_CONFERENCE"
      )
      .map((item) => ({
        id: `story-${item.id}`,
        href: `/news/${item.slug}`,
        filterBucket: "articles",
        title:
          locale === "ar"
            ? item.titleAr || item.titleEn
            : item.titleEn || item.titleAr,
        excerpt:
          locale === "ar"
            ? item.excerptAr || item.excerptEn
            : item.excerptEn || item.excerptAr,
        imageUrl: item.imageUrl,
        teamCode: item.teamCode,
        teamShort: item.teamShort,
        sourceLabel: v5.articleAuthorDefault,
        publishedAt: item.publishedAt,
        readingMinutes: item.readingMinutes > 0 ? item.readingMinutes : null,
      }));

    const seenIds = new Set(articlesOnly.map((a) => a.id));

    const quickList: UnifiedEditorialItem[] = quickPosts
      .filter((q) => !seenIds.has(`story-${q.id}`))
      .map((q) => ({
        id: `quick-${q.id}`,
        href: `/news/${q.slug}`,
        filterBucket: "quick",
        title: locale === "ar" ? q.textAr || q.textEn : q.textEn || q.textAr,
        excerpt: null,
        imageUrl: q.imageUrl,
        teamCode: q.team?.code ?? null,
        teamShort: q.team?.shortName ?? null,
        sourceLabel: v5.articleAuthorDefault,
        publishedAt: q.publishedAt,
        readingMinutes: null,
      }));

    const sortByDate = (a: UnifiedEditorialItem, b: UnifiedEditorialItem) => {
      const ta = a.publishedAt ? Date.parse(a.publishedAt) : 0;
      const tb = b.publishedAt ? Date.parse(b.publishedAt) : 0;
      return tb - ta;
    };

    return {
      articleItems: [...articlesOnly].sort(sortByDate),
      quickOnlyItems: [...quickList].sort(sortByDate),
    };
  }, [latestStories, quickPosts, locale, v5]);

  const filteredItems = useMemo(() => {
    if (activeFilter === "articles") return articleItems.slice(0, 5);
    if (activeFilter === "quick") return quickOnlyItems.slice(0, 5);
    return [...articleItems, ...quickOnlyItems].slice(0, 5);
  }, [articleItems, quickOnlyItems, activeFilter]);

  const leadItem = filteredItems[0] ?? null;
  const secondaryItems = filteredItems.slice(1, 5);

  const filterOptions: Array<{ key: ArticleFilterKey; label: string }> = [
    { key: "all", label: v5.filterAll },
    { key: "articles", label: v5.filterArticles },
    { key: "quick", label: v5.filterQuick },
  ];

  const formatMetaLine = (item: UnifiedEditorialItem): string => {
    const parts: string[] = [item.sourceLabel];
    const dateText = formatShortDate(item.publishedAt, locale);
    if (dateText) parts.push(dateText);
    if (item.readingMinutes !== null) {
      parts.push(format(v2.editorialReadMin, { min: item.readingMinutes }));
    }
    return parts.join(" · ");
  };

  return (
    <div className="home-v5-surface rounded-2xl p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5">
        <h2 className="home-display-title text-base text-slate-900 sm:text-lg">
          {v5.articlesTitle}
        </h2>

        <Link
          href={localePath(locale, "/news")}
          className="text-xs font-semibold text-sky-strong transition-colors hover:text-navy"
        >
          {v5.articlesViewAll}
        </Link>
      </div>

      <div className="home-no-scrollbar mb-4 flex items-center gap-1.5 overflow-x-auto pb-0.5">
        {filterOptions.map((opt) => {
          const active = activeFilter === opt.key;
          return (
            <button
              key={opt.key}
              type="button"
              onClick={() => setActiveFilter(opt.key)}
              aria-pressed={active}
              className={cn(
                "shrink-0 cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-navy focus-visible:outline-none",
                active
                  ? "bg-slate-900 text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900"
              )}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      {leadItem ? (
        <div>
          {/* Lead Editorial Feature */}
          <Link
            href={localePath(locale, leadItem.href)}
            className="group flex flex-col gap-3 rounded-xl sm:flex-row sm:items-center sm:gap-4 focus-visible:ring-2 focus-visible:ring-navy focus-visible:outline-none"
          >
            <div className="aspect-[16/9] w-full shrink-0 overflow-hidden rounded-xl border border-slate-100 bg-slate-100 sm:aspect-[16/10] sm:w-56 md:w-60">
              {leadItem.imageUrl ? (
                /* eslint-disable-next-line @next/next/no-img-element -- lead article cover image */
                <img
                  src={leadItem.imageUrl}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  className="size-full object-cover object-top transition-transform duration-300 group-hover:scale-[1.02]"
                />
              ) : (
                <EditorialFallbackThumb
                  teamCode={leadItem.teamCode}
                  teamShort={leadItem.teamShort}
                />
              )}
            </div>

            <div className="min-w-0 flex-1">
              <h3 className="line-clamp-2 text-base leading-snug font-bold text-slate-900 transition-colors group-hover:text-navy sm:text-lg">
                {leadItem.title}
              </h3>

              {leadItem.excerpt ? (
                <p className="mt-1.5 line-clamp-2 hidden text-xs leading-relaxed text-slate-600 sm:block">
                  {leadItem.excerpt}
                </p>
              ) : null}

              <p className="mt-2 text-xs text-slate-500">
                {formatMetaLine(leadItem)}
              </p>
            </div>
          </Link>

          {/* Cohesive Secondary Articles: 2x2 Balanced Grid on Desktop, Clean Hairline Rows on Mobile */}
          {secondaryItems.length > 0 ? (
            <div className="mt-4 border-t border-slate-100 pt-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-3.5">
                {secondaryItems.map((item) => (
                  <Link
                    key={item.id}
                    href={localePath(locale, item.href)}
                    className="group flex items-center gap-3 rounded-xl border border-slate-100 bg-slate-50/50 p-2.5 transition-colors hover:border-slate-200 hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-navy focus-visible:outline-none"
                  >
                    <div className="h-15 w-20 shrink-0 overflow-hidden rounded-lg border border-slate-200/70 bg-slate-100">
                      {item.imageUrl ? (
                        /* eslint-disable-next-line @next/next/no-img-element -- secondary article thumbnail */
                        <img
                          src={item.imageUrl}
                          alt=""
                          loading="lazy"
                          decoding="async"
                          className="size-full object-cover object-top transition-transform duration-300 group-hover:scale-[1.04]"
                        />
                      ) : (
                        <EditorialFallbackThumb
                          teamCode={item.teamCode}
                          teamShort={item.teamShort}
                          compact
                        />
                      )}
                    </div>

                    <div className="flex min-w-0 flex-1 flex-col justify-between">
                      <h3 className="line-clamp-2 text-xs leading-snug font-bold text-slate-900 transition-colors group-hover:text-navy sm:text-sm">
                        {item.title}
                      </h3>
                      <p className="mt-1.5 truncate text-micro text-slate-500">
                        {formatMetaLine(item)}
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="rounded-xl bg-slate-50 p-8 text-center">
          <p className="text-sm font-medium text-slate-600">
            {v5.articlesEmpty}
          </p>
        </div>
      )}
    </div>
  );
}

type HomeFixturesLiveApiPayload = {
  data?: {
    fixtures?: FplFixture[];
    players?: Array<{ id: number; teamId: number }>;
    viewer?: ViewerSquadState;
  };
};

function formatOwnedPlayersLabel(
  count: number,
  locale: Locale,
  v5: ReturnType<typeof getDictionary>["home"]["v5"]
): string {
  if (count === 1) return v5.fixturesOwnedOne;
  if (locale === "ar") {
    if (count === 2) return v5.fixturesOwnedTwo;
    if (count >= 3 && count <= 10) {
      return format(v5.fixturesOwnedFew, { count });
    }
    return format(v5.fixturesOwnedMany, { count });
  }
  return format(v5.fixturesOwnedMany, { count });
}

/**
 * 2-Tab Gameweek Fixtures | Fixture Difficulty (FDR) Card:
 * - Automatically displays the active unfinished GW (with live scores, pulsing
 *   LIVE indicator, 25s polling during live play, and "You have X players →"
 *   curiosity badges linking straight into `/fixtures?gw=&match=`).
 */
export function HomeMatchdayCard({
  locale,
  displayGw,
  gwFixtures,
  fdrClubs,
  elevated = false,
}: {
  locale: Locale;
  displayGw: number;
  gwFixtures: HomeFixtureCardItem[];
  fdrClubs: HomeFdrSwingClub[];
  elevated?: boolean;
}) {
  const dict = getDictionary(locale);
  const v5 = dict.home.v5;
  const v2 = dict.home.v2;

  const [matchTab, setMatchTab] = useState<MatchRailTab>("fixtures");
  const [showAllFixtures, setShowAllFixtures] = useState(false);
  const [showAllFdr, setShowAllFdr] = useState(false);
  const [liveFixtures, setLiveFixtures] = useState<FplFixture[] | null>(null);
  const [ownedByTeamId, setOwnedByTeamId] = useState<Map<number, number>>(
    () => new Map()
  );

  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    const loadFull = async () => {
      try {
        const res = await fetch(`/api/fixtures/live?gw=${displayGw}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!res.ok) return;
        const json = (await res.json()) as HomeFixturesLiveApiPayload;
        if (!active) return;

        if (Array.isArray(json.data?.fixtures)) {
          setLiveFixtures(json.data.fixtures);
        }

        const picks =
          json.data?.viewer?.state === "linked"
            ? (json.data.viewer.picks?.picks ?? [])
            : [];
        const players = json.data?.players ?? [];
        if (picks.length > 0 && players.length > 0) {
          const teamByPlayer = new Map<number, number>();
          for (const p of players) {
            teamByPlayer.set(p.id, p.teamId);
          }
          const counts = new Map<number, number>();
          for (const pk of picks) {
            const tid = teamByPlayer.get(pk.element);
            if (tid !== undefined) {
              counts.set(tid, (counts.get(tid) ?? 0) + 1);
            }
          }
          setOwnedByTeamId(counts);
        }
      } catch {
        // Silent fallback keeps SSR fixture scores intact
      }
    };

    void loadFull();

    return () => {
      active = false;
      controller.abort();
    };
  }, [displayGw]);

  const mergedFixtures = useMemo(() => {
    if (!liveFixtures || liveFixtures.length === 0) return gwFixtures;
    const byId = new Map(liveFixtures.map((f) => [f.id, f]));
    return gwFixtures.map((fx) => {
      const live = byId.get(fx.id);
      if (!live) return fx;
      return {
        ...fx,
        started: Boolean(live.started),
        finished: Boolean(live.finished),
        homeScore: live.team_h_score ?? fx.homeScore,
        awayScore: live.team_a_score ?? fx.awayScore,
      };
    });
  }, [gwFixtures, liveFixtures]);

  const hasAnyLiveMatch = useMemo(
    () => mergedFixtures.some((fx) => fx.started && !fx.finished),
    [mergedFixtures]
  );

  // Lightweight 25s live score polling while a match is actively in play
  useEffect(() => {
    if (!hasAnyLiveMatch) return;
    let active = true;
    const poll = async () => {
      if (typeof document !== "undefined" && document.hidden) return;
      try {
        const res = await fetch(`/api/fixtures/live?gw=${displayGw}&lite=1`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const json = (await res.json()) as HomeFixturesLiveApiPayload;
        if (active && Array.isArray(json.data?.fixtures)) {
          setLiveFixtures(json.data.fixtures);
        }
      } catch {
        // Preserve previous scores on transient network errors
      }
    };
    const timer = window.setInterval(() => void poll(), 25_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [displayGw, hasAnyLiveMatch]);

  const visibleFixtures = showAllFixtures
    ? mergedFixtures
    : mergedFixtures.slice(0, 7);

  const hasAnyOwnedPlayers = useMemo(
    () =>
      mergedFixtures.some((fx) => {
        const homeOwned =
          fx.home.id !== undefined ? (ownedByTeamId.get(fx.home.id) ?? 0) : 0;
        const awayOwned =
          fx.away.id !== undefined ? (ownedByTeamId.get(fx.away.id) ?? 0) : 0;
        return homeOwned + awayOwned > 0;
      }),
    [mergedFixtures, ownedByTeamId]
  );

  const fdrGwHeaders = useMemo(() => {
    const first = fdrClubs[0];
    if (!first) return [];
    return first.fixtures.slice(0, 3).map((fx) => fx.gw);
  }, [fdrClubs]);

  const visibleFdrClubs = showAllFdr
    ? fdrClubs.slice(0, 12)
    : fdrClubs.slice(0, 7);

  return (
    <div
      className={cn(
        "rounded-2xl p-4 sm:p-5",
        elevated ? "home-v7-id-bridge" : "home-v5-surface"
      )}
    >
      {/* Crisp 2-Tab Switcher Side by Side */}
      <div
        role="tablist"
        aria-label={format(v5.matchTabFixtures, { gw: displayGw })}
        className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={matchTab === "fixtures"}
          onClick={() => setMatchTab("fixtures")}
          className={cn(
            "inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-bold transition-colors focus-visible:ring-2 focus-visible:ring-navy focus-visible:outline-none",
            matchTab === "fixtures"
              ? "bg-navy text-white shadow-xs"
              : "text-slate-600 hover:text-slate-900"
          )}
        >
          {hasAnyLiveMatch ? (
            <span
              aria-hidden="true"
              className="relative flex size-2 shrink-0"
            >
              <span className="absolute inline-flex size-full animate-live-pulse rounded-full bg-danger motion-reduce:hidden" />
              <span className="relative inline-flex size-2 rounded-full bg-danger" />
            </span>
          ) : null}
          <span>{format(v5.matchTabFixtures, { gw: displayGw })}</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={matchTab === "fdr"}
          onClick={() => setMatchTab("fdr")}
          className={cn(
            "cursor-pointer rounded-lg px-2.5 py-2 text-xs font-bold transition-colors focus-visible:ring-2 focus-visible:ring-navy focus-visible:outline-none",
            matchTab === "fdr"
              ? "bg-navy text-white shadow-xs"
              : "text-slate-600 hover:text-slate-900"
          )}
        >
          {v5.matchTabFdr}
        </button>
      </div>

      {/* TAB 1: Gameweek Fixtures */}
      {matchTab === "fixtures" ? (
        <div className="mt-3.5">
          <div className="flex items-center justify-end pb-1.5">
            <Link
              href={localePath(locale, `/fixtures?gw=${displayGw}`)}
              className="text-xs font-semibold text-sky-strong transition-colors hover:text-navy"
            >
              {v5.fixturesFullLink}
            </Link>
          </div>

          {visibleFixtures.length > 0 ? (
            <div className="divide-y divide-slate-100">
              {visibleFixtures.map((fx) => {
                const homeLabel = clubCompactName(
                  {
                    name: fx.home.nameEn ?? fx.home.shortName,
                    shortName: fx.home.shortName,
                    nameAr: null,
                    shortNameAr: fx.home.shortNameAr,
                  },
                  locale,
                  dict
                );
                const awayLabel = clubCompactName(
                  {
                    name: fx.away.nameEn ?? fx.away.shortName,
                    shortName: fx.away.shortName,
                    nameAr: null,
                    shortNameAr: fx.away.shortNameAr,
                  },
                  locale,
                  dict
                );
                const isLive = fx.started && !fx.finished;
                const hasScore =
                  (fx.started || fx.finished) &&
                  (fx.homeScore !== null || isLive) &&
                  (fx.awayScore !== null || isLive);
                const ownedCount =
                  (fx.home.id !== undefined
                    ? (ownedByTeamId.get(fx.home.id) ?? 0)
                    : 0) +
                  (fx.away.id !== undefined
                    ? (ownedByTeamId.get(fx.away.id) ?? 0)
                    : 0);

                return (
                  <Link
                    key={fx.id}
                    href={localePath(
                      locale,
                      `/fixtures?gw=${displayGw}&match=${fx.id}`
                    )}
                    className={cn(
                      "group items-center py-2.5 transition-colors hover:bg-slate-50/80",
                      hasAnyOwnedPlayers
                        ? "home-v6-fixture-grid-owned gap-1 sm:gap-1.5"
                        : "home-v6-fixture-grid gap-2"
                    )}
                  >
                    <div
                      className={cn(
                        "flex min-w-0 items-center justify-end",
                        hasAnyOwnedPlayers ? "gap-1 sm:gap-1.5" : "gap-2"
                      )}
                    >
                      <span
                        className={cn(
                          "truncate font-semibold text-slate-900",
                          hasAnyOwnedPlayers
                            ? "text-micro sm:text-xs"
                            : "text-xs"
                        )}
                      >
                        {homeLabel}
                      </span>
                      <TeamBadge
                        code={fx.home.code}
                        shortName={fx.home.shortName}
                        className="size-5 shrink-0"
                      />
                    </div>

                    <div className="flex flex-col items-center justify-center">
                      {hasScore ? (
                        <>
                          <span
                            className={cn(
                              "inline-flex items-center justify-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-extrabold tabular-nums",
                              isLive
                                ? "border border-danger/35 bg-danger/12 text-danger"
                                : "bg-navy text-white"
                            )}
                          >
                            <span className="min-w-2.5 text-center">
                              {fx.homeScore ?? 0}
                            </span>
                            <span
                              aria-hidden="true"
                              className={cn(
                                "h-2.5 w-px",
                                isLive ? "bg-danger/35" : "bg-white/25"
                              )}
                            />
                            <span className="min-w-2.5 text-center">
                              {fx.awayScore ?? 0}
                            </span>
                          </span>
                          <span
                            className={cn(
                              "mt-0.5 inline-flex items-center gap-1 text-chart-axis leading-none font-extrabold",
                              isLive ? "text-danger" : "text-slate-500"
                            )}
                          >
                            {isLive ? (
                              <span
                                aria-hidden="true"
                                className="size-1.5 animate-live-pulse rounded-full bg-danger motion-reduce:hidden"
                              />
                            ) : null}
                            <span>
                              {isLive
                                ? v5.fixturesLiveBadge
                                : v5.fixturesFtBadge}
                            </span>
                          </span>
                        </>
                      ) : fx.kickoffTime ? (
                        <LocalTime
                          iso={fx.kickoffTime}
                          locale={locale}
                          variant="time"
                          className="rounded-md bg-slate-100 px-1.5 py-1 text-micro font-bold whitespace-nowrap tabular-nums text-slate-700"
                        />
                      ) : (
                        <span className="text-micro text-slate-400">
                          {"—" /* i18n-exempt: neutral TBD dash */}
                        </span>
                      )}
                    </div>

                    <div
                      className={cn(
                        "flex min-w-0 items-center justify-start",
                        hasAnyOwnedPlayers ? "gap-1 sm:gap-1.5" : "gap-2"
                      )}
                    >
                      <TeamBadge
                        code={fx.away.code}
                        shortName={fx.away.shortName}
                        className="size-5 shrink-0"
                      />
                      <span
                        className={cn(
                          "truncate font-semibold text-slate-900",
                          hasAnyOwnedPlayers
                            ? "text-micro sm:text-xs"
                            : "text-xs"
                        )}
                      >
                        {awayLabel}
                      </span>
                    </div>

                    {hasAnyOwnedPlayers ? (
                      <div className="flex min-w-0 items-center justify-end">
                        {ownedCount > 0 ? (
                          <span className="home-fixture-owned-pill inline-flex max-w-full items-center gap-0.5 rounded-full px-1.5 py-0.5 text-chart-axis leading-none font-bold whitespace-nowrap">
                            <span className="truncate">
                              {formatOwnedPlayersLabel(ownedCount, locale, v5)}
                            </span>
                            <ArrowRight
                              aria-hidden="true"
                              className="size-2.5 shrink-0 transition-transform duration-150 group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
                            />
                          </span>
                        ) : null}
                      </div>
                    ) : null}
                  </Link>
                );
              })}
            </div>
          ) : (
            <p className="py-8 text-center text-xs text-slate-500">
              {v5.fixturesEmpty}
            </p>
          )}

          {mergedFixtures.length > 7 ? (
            <button
              type="button"
              onClick={() => setShowAllFixtures((v) => !v)}
              className="mt-3 w-full cursor-pointer rounded-xl bg-slate-50 py-2 text-center text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100"
            >
              {showAllFixtures
                ? v5.fixturesShowLess
                : format(v5.fixturesShowMore, {
                    count: mergedFixtures.length,
                  })}
            </button>
          ) : null}
        </div>
      ) : null}

      {/* TAB 2: Fixture Difficulty (FDR — Next 3 Gameweeks) */}
      {matchTab === "fdr" ? (
        <div className="mt-3.5">
          <div className="flex items-center justify-end pb-1.5">
            <Link
              href={localePath(locale, "/fdr")}
              className="text-xs font-semibold text-sky-strong transition-colors hover:text-navy"
            >
              {v5.fdrFullLink}
            </Link>
          </div>

          <div className="home-v5-fdr-grid items-center gap-1.5 border-b border-slate-100 pb-2 text-micro font-medium text-slate-500">
            <span>{v5.fdrColClub}</span>
            {fdrGwHeaders.map((gw) => (
              <span key={gw} className="truncate text-center tabular-nums">
                {format(v5.fdrColGwLabel, { gw })}
              </span>
            ))}
          </div>

          <div className="divide-y divide-slate-100/80">
            {visibleFdrClubs.map((club) => {
              const clubLabel = clubCompactName(
                {
                  name: club.nameEn,
                  shortName: club.shortName,
                  nameAr: club.nameAr,
                  shortNameAr: club.shortNameAr,
                },
                locale,
                dict
              );
              return (
                <div
                  key={club.teamId}
                  className="home-v5-fdr-grid items-center gap-1.5 py-2"
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    <TeamBadge
                      code={club.code}
                      shortName={club.shortName}
                      className="size-4.5 shrink-0"
                    />
                    <span className="truncate text-xs font-medium text-slate-900">
                      {clubLabel}
                    </span>
                  </div>

                  {club.fixtures.slice(0, 3).map((fx) => (
                    <span
                      key={`${club.teamId}-${fx.gw}`}
                      dir="ltr"
                      className={cn(
                        "inline-flex items-center justify-center rounded-md px-1 py-1 text-center text-micro font-bold tabular-nums",
                        softFdrClass(fx.difficulty, fx.isBlank)
                      )}
                    >
                      {fx.isBlank
                        ? v2.bgwShort
                        : `${fx.opponentShort} (${fx.isHome ? v5.venueHome : v5.venueAway})`}
                    </span>
                  ))}
                </div>
              );
            })}
          </div>

          {fdrClubs.length > 7 ? (
            <button
              type="button"
              onClick={() => setShowAllFdr((v) => !v)}
              className="mt-3 w-full cursor-pointer rounded-xl bg-slate-50 py-2 text-center text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100"
            >
              {showAllFdr ? v5.fdrShowLess : v5.fdrShowMore}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
