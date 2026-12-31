"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Clock, Languages } from "lucide-react";
import { AdSlot, areAdsRenderable } from "@/components/ad-slot";
import { DoctorFplLogoMark } from "@/components/brand-icons";
import { useLocaleContext } from "@/components/locale-provider";
import { LocalTime } from "@/components/local-time";
import { EditorialHtmlContent } from "@/components/news/editorial-html-content";
import { CONTENT_LANG_STORAGE_KEY } from "@/components/news/news-hub";
import { ReactionsBar } from "@/components/news/reactions-bar";
import { TaggedPlayersStrip } from "@/components/news/tagged-players-strip";
import { TeamBadge } from "@/components/team-badge";
import { SmoothImage } from "@/components/ui/smooth-image";
import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type {
  EditorialCardItem,
  EditorialCredibility,
  EditorialDetailItem,
} from "@/lib/content-types";
import { splitEditorialHtmlForMidAd } from "@/lib/editorial-split";
import { cn } from "@/lib/utils";

const CREDIBILITY_STYLE: Record<EditorialCredibility, string> = {
  CONFIRMED: "leak-badge-confirmed",
  STRONG: "leak-badge-strong",
  RUMOUR: "leak-badge-rumour",
  SPECULATION: "bg-slate-100 text-slate-700 border border-slate-300",
};

/**
 * Editorial Article Reader (2-Column Broadcast Layout):
 * - Top GPU-composited Reading Progress Bar docked along the sticky SiteHeader.
 * - Framed white Editorial Card on Daylight Canvas across mobile & desktop:
 *   1. Distinct Header Zone (Back pill + Lang toggle + H1 + structured single-bar metadata)
 *   2. Framed 16:10 Cover Image + structured `.editorial-prose` with clear H2/H3 section bars
 *   3. Distinct Footer Zone (`TaggedPlayersStrip` + Facebook `ReactionsBar`)
 * - Standalone `Read Next` card separated cleanly on the canvas.
 */
export function ArticleReaderCard({
  locale: propLocale,
  post,
  safeBodyAr,
  safeBodyEn,
  related,
}: {
  locale: Locale;
  post: EditorialDetailItem;
  safeBodyAr: string;
  safeBodyEn: string;
  related: EditorialCardItem[];
}) {
  const { locale: ctxLocale, switchSeq } = useLocaleContext();
  const locale = ctxLocale ?? propLocale;
  const siteCopy = getDictionary(locale).news;
  const isBilingual = post.hasAr && post.hasEn;

  const articleRef = useRef<HTMLElement | null>(null);
  const progressFillRef = useRef<HTMLDivElement | null>(null);

  const [preferredLang, setPreferredLang] = useState<"ar" | "en">(locale);
  const [syncedSwitchSeq, setSyncedSwitchSeq] = useState(switchSeq);

  if (switchSeq !== syncedSwitchSeq) {
    setSyncedSwitchSeq(switchSeq);
    setPreferredLang(locale);
  }

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(CONTENT_LANG_STORAGE_KEY);
      if (saved === "ar" || saved === "en") {
        setPreferredLang(saved);
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  useEffect(() => {
    if (switchSeq === 0) return;
    try {
      window.localStorage.setItem(CONTENT_LANG_STORAGE_KEY, locale);
    } catch {
      // Ignore storage errors
    }
    const nextTitle =
      locale === "ar"
        ? post.titleAr ||
          post.shortTextAr?.slice(0, 70) ||
          post.titleEn ||
          post.shortTextEn?.slice(0, 70) ||
          post.slug
        : post.titleEn ||
          post.shortTextEn?.slice(0, 70) ||
          post.titleAr ||
          post.shortTextAr?.slice(0, 70) ||
          post.slug;
    document.title = `${nextTitle} — DoctorFPL`;
  }, [locale, post, switchSeq]);

  // Zero-rerender 60fps reading progress bar synced to `<article>` bounds
  useEffect(() => {
    let rafId = 0;

    const updateProgress = () => {
      const el = articleRef.current;
      const bar = progressFillRef.current;
      if (!el || !bar) return;

      const rect = el.getBoundingClientRect();
      const viewportH = window.innerHeight || 1;
      const scrollableDistance = rect.height - viewportH * 0.65;

      let ratio = 0;
      if (scrollableDistance <= 0) {
        ratio = rect.top <= viewportH * 0.25 ? 1 : 0;
      } else {
        const consumed = -rect.top + viewportH * 0.2;
        ratio = Math.min(1, Math.max(0, consumed / scrollableDistance));
      }

      bar.style.transform = `scaleX(${ratio.toFixed(4)})`;
    };

    const onScrollOrResize = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        updateProgress();
      });
    };

    updateProgress();
    window.addEventListener("scroll", onScrollOrResize, { passive: true });
    window.addEventListener("resize", onScrollOrResize, { passive: true });

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", onScrollOrResize);
      window.removeEventListener("resize", onScrollOrResize);
    };
  }, [preferredLang]);

  const handleSelectLang = (nextLang: "ar" | "en") => {
    setPreferredLang(nextLang);
    try {
      window.localStorage.setItem(CONTENT_LANG_STORAGE_KEY, nextLang);
    } catch {
      // Ignore storage errors
    }
  };

  const showArabic = isBilingual
    ? preferredLang === "ar"
    : post.hasAr || !post.hasEn;

  const postLocale: Locale = showArabic ? "ar" : "en";
  const postCopy = getDictionary(postLocale).news;

  const title = showArabic
    ? post.titleAr || post.titleEn || ""
    : post.titleEn || post.titleAr || "";
  const activeBodyHtml = showArabic
    ? safeBodyAr || safeBodyEn
    : safeBodyEn || safeBodyAr;
  const bodyDir = showArabic ? "rtl" : "ltr";

  const splitProse = useMemo(
    () => splitEditorialHtmlForMidAd(activeBodyHtml, 5, 3),
    [activeBodyHtml]
  );

  const clubName = post.team
    ? postLocale === "ar" && post.team.nameAr
      ? post.team.nameAr
      : post.team.nameEn
    : null;

  const isPressPost = post.kind === "PRESS_CONFERENCE";
  const isLeakPost = post.kind === "LEAK";
  const parentHref = localePath(
    locale,
    isPressPost ? "/press-conferences" : "/news"
  );
  const parentLabel = isPressPost ? siteCopy.backToPress : siteCopy.backToHub;
  const shareHref = localePath(locale, `/news/${post.slug}`);

  const adsActive = areAdsRenderable();
  const hasSideRail = related.length > 0 || adsActive;

  return (
    <>
      {/* Sticky Top Reading Progress Bar (Docked smoothly along the bottom of SiteHeader) */}
      <div
        aria-hidden="true"
        className="reading-progress-track pointer-events-none fixed inset-x-0 top-[var(--header-mobile-height)] z-40 h-[var(--reading-progress-h)] lg:top-[var(--header-height)]"
      >
        <div
          ref={progressFillRef}
          className="reading-progress-fill h-full w-full will-change-transform"
        />
      </div>

      <div
        className={cn(
          hasSideRail
            ? "grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start lg:gap-8"
            : "mx-auto max-w-3xl"
        )}
      >
        {/* Column 1: Framed Editorial Card + Optional Post-Article Ad */}
        <div className="min-w-0 space-y-5">
          <article
            ref={articleRef}
            className="news-card-shell min-w-0 overflow-hidden rounded-2xl bg-white"
          >
            {/* ZONE 1: Distinct Editorial Header Band */}
            <header className="border-b border-slate-200/85 bg-slate-50/60 px-4 pt-4 pb-4 sm:px-7 sm:pt-6 sm:pb-5 md:px-9">
              {/* Top Utility Row: Back Pill + Optional Language Switcher */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Link
                  href={parentHref}
                  className="inline-flex items-center gap-1.5 rounded-full border border-slate-200/90 bg-white px-3 py-1 text-xs font-bold text-navy shadow-2xs transition-colors hover:border-action hover:text-action"
                >
                  <ArrowLeft
                    aria-hidden="true"
                    className="size-3.5 text-action rtl:rotate-180"
                  />
                  <span>{parentLabel}</span>
                </Link>

                {isBilingual ? (
                  <div className="inline-flex items-center gap-0.5 rounded-full border border-slate-200 bg-white p-0.5 shadow-2xs">
                    <Languages
                      aria-hidden="true"
                      className="ms-1.5 size-3.5 text-action"
                    />
                    <button
                      type="button"
                      aria-label={postCopy.switchToArAria}
                      onClick={() => handleSelectLang("ar")}
                      className={cn(
                        "cursor-pointer rounded-full px-2 py-0.5 text-micro font-bold transition-colors",
                        showArabic
                          ? "bg-navy text-pitch"
                          : "text-slate-600 hover:text-navy"
                      )}
                    >
                      {postCopy.langPillAr}
                    </button>
                    <button
                      type="button"
                      aria-label={postCopy.switchToEnAria}
                      onClick={() => handleSelectLang("en")}
                      className={cn(
                        "cursor-pointer rounded-full px-2 py-0.5 text-micro font-bold transition-colors",
                        !showArabic
                          ? "bg-navy text-pitch"
                          : "text-slate-600 hover:text-navy"
                      )}
                    >
                      {postCopy.langPillEn}
                    </button>
                  </div>
                ) : null}
              </div>

              {/* Authoritative Headline */}
              {title ? (
                <h1
                  dir={bodyDir}
                  className="mt-3.5 font-heading text-xl leading-snug font-extrabold text-navy sm:text-2xl md:text-3xl"
                >
                  {title}
                </h1>
              ) : null}

              {/* Structured Single-Row Metadata Bar (Club · GW · Date/Time · Reading Time) */}
              <div
                dir={bodyDir}
                className="mt-3.5 flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-xl border border-slate-200/80 bg-white px-2.5 py-2 text-chip-gw text-slate-600 shadow-2xs sm:gap-x-2.5 sm:px-3 sm:text-xs"
              >
                {isLeakPost && post.credibility ? (
                  <span
                    className={cn(
                      "inline-flex items-center rounded-md px-1.5 py-0.5 text-micro font-bold whitespace-nowrap",
                      CREDIBILITY_STYLE[post.credibility]
                    )}
                  >
                    {postCopy.credibility[post.credibility]}
                  </span>
                ) : null}

                {post.team ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 py-0.5 ps-1.5 pe-2 text-micro font-bold whitespace-nowrap text-navy">
                    <TeamBadge
                      code={post.team.code}
                      shortName={post.team.shortName}
                      className="size-3.5"
                    />
                    <span>{clubName}</span>
                  </span>
                ) : null}

                {post.gameweekId ? (
                  <span className="inline-flex items-center rounded-md bg-pitch-soft px-1.5 py-0.5 text-micro font-extrabold whitespace-nowrap text-pitch-strong">
                    {format(postCopy.gwBadge, { gw: post.gameweekId })}
                  </span>
                ) : null}

                {post.publishedAt ? (
                  <LocalTime
                    iso={post.publishedAt}
                    locale={postLocale}
                    variant="editorialDateTime"
                    className="font-medium whitespace-nowrap text-slate-600"
                  />
                ) : null}

                <span
                  aria-hidden="true"
                  className="h-3 w-px shrink-0 bg-slate-200"
                />

                <span className="inline-flex items-center gap-1 font-semibold whitespace-nowrap text-navy">
                  <Clock aria-hidden="true" className="size-3 text-action" />
                  <span>
                    {format(postCopy.readingTime, {
                      mins: post.readingMinutes,
                    })}
                  </span>
                </span>
              </div>
            </header>

            {/* ZONE 2: Cover Image & Structured Reading Body */}
            <div className="px-4 pt-5 pb-5 sm:px-7 sm:pt-6 sm:pb-7 md:px-9">
              {post.coverImageUrl ? (
                <div className="mb-6 aspect-16/10 w-full overflow-hidden rounded-xl border border-slate-200/85 bg-slate-100 shadow-xs">
                  <SmoothImage
                    src={post.coverImageUrl}
                    alt={title}
                    tone="light"
                    decoding="async"
                    className="h-full w-full object-cover"
                  />
                </div>
              ) : null}

              <EditorialHtmlContent
                html={splitProse.before}
                dir={bodyDir}
                locale={postLocale}
                zoomable
              />

              {splitProse.after ? (
                <>
                  {adsActive ? (
                    <div className="my-6">
                      <AdSlot
                        desktop="leaderboard"
                        mobile="mobile-large"
                        label={postCopy.adSlotLabel}
                      />
                    </div>
                  ) : null}
                  <EditorialHtmlContent
                    html={splitProse.after}
                    dir={bodyDir}
                    locale={postLocale}
                    zoomable
                    className="mt-4"
                  />
                </>
              ) : null}
            </div>

            {/* ZONE 3: Optional Tagged FPL Players Strip */}
            {post.taggedPlayers.length > 0 ? (
              <div className="border-t border-slate-200/75 bg-slate-50/45 px-4 py-3.5 sm:px-7 md:px-9">
                <p
                  dir={bodyDir}
                  className="mb-2.5 text-xs font-extrabold text-navy"
                >
                  {postCopy.taggedPlayersHeading}
                </p>
                <TaggedPlayersStrip
                  players={post.taggedPlayers}
                  siteLocale={locale}
                  postLocale={postLocale}
                />
              </div>
            ) : null}

            {/* ZONE 4: Framed Reactions & Share Bar */}
            <footer className="border-t border-slate-200/85 bg-slate-50/65 px-4 py-3 sm:px-7 sm:py-3.5 md:px-9">
              <ReactionsBar
                articleId={post.id}
                sharePath={shareHref}
                shareTitle={title || postCopy.publishedBy}
                locale={postLocale}
                initialTotal={post.reactions.total}
                initialCounts={post.reactions.counts}
              />
            </footer>
          </article>

          {adsActive ? (
            <AdSlot
              desktop="rectangle"
              mobile="mobile-large"
              label={postCopy.adSlotLabel}
            />
          ) : null}
        </div>

        {/* Column 2: Desktop Sticky Ad & Standalone "Read Next" Card */}
        {hasSideRail ? (
          <aside className="space-y-5 lg:sticky lg:top-20">
            {adsActive ? (
              <div className="hidden lg:block">
                <AdSlot
                  desktop="half-page"
                  mobile="mobile-large"
                  label={siteCopy.adSlotLabel}
                />
              </div>
            ) : null}

            {related.length > 0 ? (
              <div className="news-card-shell rounded-2xl bg-white p-4 sm:p-5">
                <h2 className="font-heading text-base font-extrabold text-navy">
                  {siteCopy.readNextHeading}
                </h2>

                <div className="mt-3.5 divide-y divide-slate-100">
                  {related.map((item) => {
                    const itemShowAr =
                      item.hasAr && item.hasEn
                        ? preferredLang === "ar"
                        : item.hasAr || !item.hasEn;
                    const itemLocale: Locale = itemShowAr ? "ar" : "en";
                    const itemCopy = getDictionary(itemLocale).news;
                    const fallbackLabel = item.gameweekId
                      ? format(itemCopy.readNextFallbackGw, {
                          gw: item.gameweekId,
                        })
                      : itemCopy.readNextFallback;

                    const itemTitle = itemShowAr
                      ? item.titleAr ||
                        item.shortTextAr?.slice(0, 80) ||
                        item.excerptAr?.slice(0, 80) ||
                        item.titleEn ||
                        fallbackLabel
                      : item.titleEn ||
                        item.shortTextEn?.slice(0, 80) ||
                        item.excerptEn?.slice(0, 80) ||
                        item.titleAr ||
                        fallbackLabel;
                    const itemDir = itemShowAr ? "rtl" : "ltr";

                    return (
                      <Link
                        key={item.id}
                        href={localePath(locale, `/news/${item.slug}`)}
                        className="group flex items-start gap-3 py-3 first:pt-0 last:pb-0 focus-visible:outline-none"
                      >
                        <div className="post-media-stage relative aspect-16/10 w-22 shrink-0 overflow-hidden rounded-lg">
                          {item.heroImageUrl ? (
                            <SmoothImage
                              src={item.heroImageUrl}
                              alt={itemTitle}
                              tone="dark"
                              loading="lazy"
                              decoding="async"
                              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center">
                              <DoctorFplLogoMark
                                tone="light"
                                className="size-7 opacity-30"
                              />
                            </div>
                          )}
                        </div>

                        <div dir={itemDir} className="min-w-0 flex-1">
                          {item.publishedAt ? (
                            <div className="flex items-center gap-1.5 text-micro text-muted-foreground">
                              <LocalTime
                                iso={item.publishedAt}
                                locale={itemLocale}
                                variant="editorialDate"
                              />
                              {item.gameweekId ? (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-semibold text-pitch-strong">
                                    {format(itemCopy.gwBadge, {
                                      gw: item.gameweekId,
                                    })}
                                  </span>
                                </>
                              ) : null}
                            </div>
                          ) : null}
                          <h3 className="mt-0.5 line-clamp-2 text-xs leading-snug font-bold text-navy transition-colors group-hover:text-action sm:text-sm">
                            {itemTitle}
                          </h3>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </aside>
        ) : null}
      </div>
    </>
  );
}
