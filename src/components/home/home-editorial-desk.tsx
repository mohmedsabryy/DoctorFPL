"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { DoctorFplLogoMark } from "@/components/brand-icons";
import { Container } from "@/components/container";
import { TeamBadge } from "@/components/team-badge";
import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { clubCompactName, clubDisplayName } from "@/lib/club-name";
import type {
  HomeFdrSwingClub,
  HomePlStandingRow,
  HomePressPreviewItem,
  HomeQuickPostItem,
  HomeSideStoryItem,
} from "@/lib/homepage-config";
import { cn } from "@/lib/utils";

type ArticleFilterKey = "all" | "articles" | "press" | "quick";

type UnifiedEditorialItem = {
  id: string;
  href: string;
  filterBucket: Exclude<ArticleFilterKey, "all">;
  title: string;
  excerpt: string | null;
  imageUrl: string | null;
  managerCode: string | null;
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

function PressManagerThumb({
  managerCode,
  teamCode,
  teamShort,
  compact = false,
}: {
  managerCode: string;
  teamCode: number | null;
  teamShort: string;
  compact?: boolean;
}) {
  const [failed, setFailed] = useState(false);

  return (
    <div className="relative flex size-full items-end justify-center overflow-hidden bg-slate-100">
      {!failed ? (
        /* eslint-disable-next-line @next/next/no-img-element -- local 2026/27 PL manager portrait */
        <img
          src={`/images/managers/${managerCode}.webp`}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
          className="h-[92%] w-auto object-contain object-bottom select-none"
        />
      ) : (
        <div className="flex size-full items-center justify-center">
          <TeamBadge
            code={teamCode}
            shortName={teamShort}
            className={compact ? "size-8" : "size-12"}
          />
        </div>
      )}
    </div>
  );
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

export function HomeEditorialDesk({
  locale,
  latestStories,
  pressItems,
  quickPosts,
  fdrClubs,
  plStandings,
}: {
  locale: Locale;
  latestStories: HomeSideStoryItem[];
  pressItems: HomePressPreviewItem[];
  quickPosts: HomeQuickPostItem[];
  fdrClubs: HomeFdrSwingClub[];
  plStandings: HomePlStandingRow[];
}) {
  const dict = getDictionary(locale);
  const v5 = dict.home.v5;
  const v2 = dict.home.v2;

  const [activeFilter, setActiveFilter] = useState<ArticleFilterKey>("all");
  const [showAllTable, setShowAllTable] = useState(false);
  const [showAllFdr, setShowAllFdr] = useState(false);

  const { articleItems, pressOnlyItems, quickOnlyItems } = useMemo(() => {
    const articlesAndTips: UnifiedEditorialItem[] = latestStories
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
        managerCode: null,
        teamCode: item.teamCode,
        teamShort: item.teamShort,
        sourceLabel: v5.articleAuthorDefault,
        publishedAt: item.publishedAt,
        readingMinutes: item.readingMinutes > 0 ? item.readingMinutes : null,
      }));

    const pressStoryItems: UnifiedEditorialItem[] = latestStories
      .filter((item) => item.kind === "PRESS_CONFERENCE")
      .map((item) => ({
        id: `story-${item.id}`,
        href: `/news/${item.slug}`,
        filterBucket: "press",
        title:
          locale === "ar"
            ? item.titleAr || item.titleEn
            : item.titleEn || item.titleAr,
        excerpt:
          locale === "ar"
            ? item.excerptAr || item.excerptEn
            : item.excerptEn || item.excerptAr,
        imageUrl: item.imageUrl,
        managerCode: null,
        teamCode: item.teamCode,
        teamShort: item.teamShort,
        sourceLabel: v5.pressMetaAuthor,
        publishedAt: item.publishedAt,
        readingMinutes: item.readingMinutes > 0 ? item.readingMinutes : null,
      }));

    const pressCards: UnifiedEditorialItem[] = pressItems.map((p) => {
      const clubName = clubDisplayName(
        {
          name: p.teamNameEn,
          shortName: p.teamShort,
          nameAr: p.teamNameAr,
        },
        locale,
        dict
      );
      return {
        id: `press-${p.id}`,
        href: `/press-conferences?club=${encodeURIComponent(p.teamShort)}`,
        filterBucket: "press",
        title: format(v5.pressTitleTemplate, {
          club: clubName,
          gw: p.gameweekId,
        }),
        excerpt:
          locale === "ar"
            ? p.excerptAr || p.excerptEn
            : p.excerptEn || p.excerptAr,
        imageUrl: null,
        managerCode: p.teamShort.toLowerCase(),
        teamCode: p.teamCode,
        teamShort: p.teamShort,
        sourceLabel: v5.pressMetaAuthor,
        publishedAt: p.publishedAt,
        readingMinutes: null,
      };
    });

    const quickList: UnifiedEditorialItem[] = quickPosts.map((q) => ({
      id: `quick-${q.id}`,
      href: `/news/${q.slug}`,
      filterBucket: "quick",
      title:
        locale === "ar" ? q.textAr || q.textEn : q.textEn || q.textAr,
      excerpt: null,
      imageUrl: q.imageUrl,
      managerCode: null,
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
      articleItems: [...articlesAndTips].sort(sortByDate),
      pressOnlyItems: [...pressStoryItems, ...pressCards].sort(sortByDate),
      quickOnlyItems: [...quickList].sort(sortByDate),
    };
  }, [latestStories, quickPosts, pressItems, locale, dict, v5]);

  const filteredItems = useMemo(() => {
    if (activeFilter === "articles") return articleItems.slice(0, 8);
    if (activeFilter === "press") return pressOnlyItems.slice(0, 8);
    if (activeFilter === "quick") return quickOnlyItems.slice(0, 8);

    // Default "All" feed: always lead with real published Articles first so a
    // batch of press conferences never buries the main Gameweek article.
    const primaryArticles = articleItems.slice(0, 5);
    const remainingSlots = Math.max(0, 8 - primaryArticles.length);
    const mixedPress = pressOnlyItems.slice(0, Math.min(3, remainingSlots));
    const combined = [...primaryArticles, ...mixedPress];
    if (combined.length < 8) {
      const extraArticles = articleItems.slice(
        primaryArticles.length,
        primaryArticles.length + (8 - combined.length)
      );
      combined.push(...extraArticles);
    }
    if (combined.length < 8) {
      const extraPress = pressOnlyItems.slice(
        mixedPress.length,
        mixedPress.length + (8 - combined.length)
      );
      combined.push(...extraPress);
    }
    return combined.length > 0 ? combined.slice(0, 8) : quickOnlyItems.slice(0, 8);
  }, [articleItems, pressOnlyItems, quickOnlyItems, activeFilter]);

  const leadItem = filteredItems[0] ?? null;
  const listItems = filteredItems.slice(1, 8);

  const fdrGwHeaders = useMemo(() => {
    const first = fdrClubs[0];
    if (!first) return [];
    return first.fixtures.slice(0, 3).map((fx) => fx.gw);
  }, [fdrClubs]);

  const visibleStandings = showAllTable
    ? plStandings.slice(0, 20)
    : plStandings.slice(0, 10);

  const visibleFdrClubs = showAllFdr
    ? fdrClubs.slice(0, 12)
    : fdrClubs.slice(0, 6);

  const filterOptions: Array<{ key: ArticleFilterKey; label: string }> = [
    { key: "all", label: v5.filterAll },
    { key: "articles", label: v5.filterArticles },
    { key: "press", label: v5.filterPress },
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
    <section className="bg-slate-50 py-7 sm:py-9">
      <Container>
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12 lg:gap-7">
          {/* ============================================================= */}
          {/* MAIN COLUMN: FotMob-Inspired Calm News & Articles List        */}
          {/* ============================================================= */}
          <div className="min-w-0 lg:col-span-7">
            <div className="home-v5-surface rounded-2xl p-4 sm:p-5">
              {/* Calm Header + Monochrome Filter Pills */}
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5">
                <h2 className="home-display-title text-base text-slate-900 sm:text-lg">
                  {v5.articlesTitle}
                </h2>

                <Link
                  href={localePath(
                    locale,
                    activeFilter === "press" ? "/press-conferences" : "/news"
                  )}
                  className="text-xs font-semibold text-slate-600 transition-colors hover:text-slate-900"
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
                  {/* Balanced Lead Story: Compact 16:9 on Mobile, Sleek Horizontal Feature on Desktop */}
                  <Link
                    href={localePath(locale, leadItem.href)}
                    className="group flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4 focus-visible:ring-2 focus-visible:ring-navy focus-visible:outline-none"
                  >
                    <div className="aspect-[16/9] w-full shrink-0 overflow-hidden rounded-xl bg-slate-100 sm:aspect-[16/10] sm:w-60 md:w-68">
                      {leadItem.imageUrl ? (
                        /* eslint-disable-next-line @next/next/no-img-element -- lead article cover image */
                        <img
                          src={leadItem.imageUrl}
                          alt=""
                          loading="lazy"
                          decoding="async"
                          className="size-full object-cover object-top transition-transform duration-300 group-hover:scale-[1.02]"
                        />
                      ) : leadItem.managerCode && leadItem.teamShort ? (
                        <PressManagerThumb
                          managerCode={leadItem.managerCode}
                          teamCode={leadItem.teamCode}
                          teamShort={leadItem.teamShort}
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
                        <p className="mt-2 line-clamp-2 hidden text-xs leading-relaxed text-slate-600 sm:block">
                          {leadItem.excerpt}
                        </p>
                      ) : null}

                      <p className="mt-2 text-xs text-slate-500">
                        {formatMetaLine(leadItem)}
                      </p>
                    </div>
                  </Link>

                  {/* FotMob Hairline-Divided Compact Story Rows */}
                  {listItems.length > 0 ? (
                    <div className="mt-4 divide-y divide-slate-100 border-t border-slate-100">
                      {listItems.map((item) => (
                        <Link
                          key={item.id}
                          href={localePath(locale, item.href)}
                          className="group flex items-center gap-3.5 py-3 first:pt-3.5 last:pb-0.5 focus-visible:ring-2 focus-visible:ring-navy focus-visible:outline-none"
                        >
                          <div className="h-15 w-22 shrink-0 overflow-hidden rounded-lg bg-slate-100 sm:h-16 sm:w-24">
                            {item.imageUrl ? (
                              /* eslint-disable-next-line @next/next/no-img-element -- compact editorial thumbnail */
                              <img
                                src={item.imageUrl}
                                alt=""
                                loading="lazy"
                                decoding="async"
                                className="size-full object-cover object-top transition-transform duration-300 group-hover:scale-[1.03]"
                              />
                            ) : item.managerCode && item.teamShort ? (
                              <PressManagerThumb
                                managerCode={item.managerCode}
                                teamCode={item.teamCode}
                                teamShort={item.teamShort}
                                compact
                              />
                            ) : (
                              <EditorialFallbackThumb
                                teamCode={item.teamCode}
                                teamShort={item.teamShort}
                                compact
                              />
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            <h3 className="line-clamp-2 text-sm leading-snug font-semibold text-slate-900 transition-colors group-hover:text-navy">
                              {item.title}
                            </h3>
                            <p className="mt-1 text-xs text-slate-500">
                              {formatMetaLine(item)}
                            </p>
                          </div>
                        </Link>
                      ))}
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
          </div>

          {/* ============================================================= */}
          {/* SIDE COLUMN: FotMob PL Standings Table + Calm FDR Table       */}
          {/* ============================================================= */}
          <aside className="flex min-w-0 flex-col gap-6 lg:col-span-5">
            {/* Card 1: FotMob-Style Premier League Standings Table */}
            <div className="home-v5-surface rounded-2xl p-4 sm:p-5">
              <div className="flex items-start justify-between gap-2 pb-3.5">
                <div>
                  <h2 className="home-display-title text-base text-slate-900 sm:text-lg">
                    {v5.tableCardTitle}
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {v5.tableSubTitle}
                  </p>
                </div>
                <Link
                  href={localePath(locale, "/fixtures")}
                  className="text-xs font-semibold text-slate-600 transition-colors hover:text-slate-900"
                >
                  {v5.tableFixturesLink}
                </Link>
              </div>

              <div className="home-v5-pl-grid items-center gap-1.5 border-b border-slate-100 pb-2 text-micro font-medium text-slate-500">
                <span className="text-center">{v5.tableColPos}</span>
                <span />
                <span className="text-center">{v5.tableColPlayed}</span>
                <span className="text-center">{v5.tableColGd}</span>
                <span className="text-center">{v5.tableColPts}</span>
              </div>

              <div className="divide-y divide-slate-100/80">
                {visibleStandings.map((row) => {
                  const clubName = clubDisplayName(
                    {
                      name: row.nameEn,
                      shortName: row.shortName,
                      nameAr: row.nameAr,
                      shortNameAr: row.shortNameAr,
                    },
                    locale,
                    dict
                  );
                  const zoneClass =
                    row.rank <= 4
                      ? "home-v5-pl-ucl"
                      : row.rank === 5
                        ? "home-v5-pl-uel"
                        : row.rank >= 18
                          ? "home-v5-pl-rel"
                          : "";
                  const gdText =
                    row.goalDiff > 0
                      ? `+${row.goalDiff}`
                      : String(row.goalDiff);

                  return (
                    <div
                      key={row.teamId}
                      className="home-v5-pl-grid relative items-center gap-1.5 py-2 text-xs tabular-nums"
                    >
                      {zoneClass ? (
                        <span
                          aria-hidden="true"
                          className={cn(
                            "absolute start-0 top-1.5 bottom-1.5 w-0.5 rounded-full",
                            zoneClass
                          )}
                        />
                      ) : null}

                      <span className="text-center text-micro font-semibold text-slate-500">
                        {row.rank}
                      </span>

                      <div className="flex min-w-0 items-center gap-2">
                        <TeamBadge
                          code={row.teamCode}
                          shortName={row.shortName}
                          className="size-4.5 shrink-0"
                        />
                        <span className="truncate font-medium text-slate-900">
                          {clubName}
                        </span>
                      </div>

                      <span className="text-center text-slate-600">
                        {row.played}
                      </span>
                      <span dir="ltr" className="text-center text-slate-600">
                        {gdText}
                      </span>
                      <span className="text-center font-bold text-slate-900">
                        {row.points}
                      </span>
                    </div>
                  );
                })}
              </div>

              {plStandings.length > 10 ? (
                <button
                  type="button"
                  onClick={() => setShowAllTable((v) => !v)}
                  className="mt-3 w-full cursor-pointer rounded-xl bg-slate-50 py-2 text-center text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100"
                >
                  {showAllTable ? v5.tableShowLess : v5.tableShowMore}
                </button>
              ) : null}
            </div>

            {/* Card 2: Calm Fixture Difficulty Table (FDR — Next 3 Gameweeks) */}
            {fdrClubs.length > 0 ? (
              <div className="home-v5-surface rounded-2xl p-4 sm:p-5">
                <div className="flex items-center justify-between gap-2 pb-3.5">
                  <h2 className="home-display-title text-base text-slate-900 sm:text-lg">
                    {v5.fdrCardTitle}
                  </h2>
                  <Link
                    href={localePath(locale, "/fdr")}
                    className="text-xs font-semibold text-slate-600 transition-colors hover:text-slate-900"
                  >
                    {v5.fdrFullLink}
                  </Link>
                </div>

                <div className="home-v5-fdr-grid items-center gap-1.5 border-b border-slate-100 pb-2 text-micro font-medium text-slate-500">
                  <span>{v5.fdrColClub}</span>
                  {fdrGwHeaders.map((gw) => (
                    <span
                      key={gw}
                      className="truncate text-center tabular-nums"
                    >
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

                {fdrClubs.length > 6 ? (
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
          </aside>
        </div>
      </Container>
    </section>
  );
}
