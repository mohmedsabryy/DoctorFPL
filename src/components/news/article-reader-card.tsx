"use client";

import { useEffect, useState, type MouseEvent } from "react";
import Link from "next/link";
import { ChevronRight, Clock, Languages } from "lucide-react";
import { AdSlot } from "@/components/ad-slot";
import { DoctorFplLogoMark } from "@/components/brand-icons";
import { LocalTime } from "@/components/local-time";
import { ImageLightboxDialog } from "@/components/news/image-lightbox-dialog";
import { CONTENT_LANG_STORAGE_KEY } from "@/components/news/news-hub";
import { ReactionsBar } from "@/components/news/reactions-bar";
import { TaggedPlayersStrip } from "@/components/news/tagged-players-strip";
import { TeamBadge } from "@/components/team-badge";
import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type {
  EditorialCardItem,
  EditorialCredibility,
  EditorialDetailItem,
  EditorialKind,
} from "@/lib/content-types";
import { cn } from "@/lib/utils";

const KIND_BADGE_STYLE: Record<EditorialKind, string> = {
  LEAK: "bg-danger/10 text-danger border-danger/25",
  PRESS_CONFERENCE: "bg-sky-soft text-sky-strong border-sky-strong/20",
  TIP: "bg-pitch-soft text-pitch-strong border-pitch-strong/25",
  ARTICLE: "bg-slate-100 text-navy border-slate-200",
};

const CREDIBILITY_STYLE: Record<EditorialCredibility, string> = {
  CONFIRMED: "leak-badge-confirmed",
  STRONG: "leak-badge-strong",
  RUMOUR: "leak-badge-rumour",
  SPECULATION: "bg-slate-100 text-slate-700 border border-slate-300",
};

/**
 * Editorial Article Reader (`The Athletic` / `Sky Sports` 2-Column Layout):
 * - Main Column (`~720px`): Clean breadcrumb + H1 headline + post-locale metadata +
 *   tap-to-zoom `16:10` cover image + `IBM Plex Sans Arabic` prose (with tap-to-zoom
 *   on all inline photos & side-by-side pitch snapshots) + `TaggedPlayersStrip` +
 *   `ReactionsBar`.
 * - Sticky Side Rail (`320px` on `lg+`): Reserved `300x600` sticky `<AdSlot>`
 *   + compact thumbnail "Read Next" list.
 */
export function ArticleReaderCard({
  locale,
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
  const siteCopy = getDictionary(locale).news;
  const isBilingual = post.hasAr && post.hasEn;

  const [preferredLang, setPreferredLang] = useState<"ar" | "en">(locale);
  const [zoomedImage, setZoomedImage] = useState<{
    src: string;
    alt: string;
  } | null>(null);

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

  const hasSideRail =
    related.length > 0 || process.env.NEXT_PUBLIC_ADS_ENABLED === "true";

  const handleOpenCoverZoom = () => {
    if (post.coverImageUrl) {
      setZoomedImage({ src: post.coverImageUrl, alt: title });
    }
  };

  const handleProseClick = (e: MouseEvent<HTMLDivElement>) => {
    const target = e.target;
    if (target instanceof HTMLImageElement && target.src) {
      // Skip zoom if image is wrapped in an explicit external link
      if (target.closest("a")) return;
      setZoomedImage({
        src: target.currentSrc || target.src,
        alt: target.alt || title,
      });
    }
  };

  const handleCloseLightbox = () => {
    setZoomedImage(null);
  };

  return (
    <div
      className={cn(
        hasSideRail
          ? "grid grid-cols-1 gap-7 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start lg:gap-8"
          : "mx-auto max-w-3xl"
      )}
    >
      {/* Column 1: Clean Journalistic Article Surface */}
      <article className="min-w-0 sm:rounded-2xl sm:border sm:border-slate-200/80 sm:bg-white sm:p-7 md:p-9">
        {/* 1. Minimal Top Breadcrumb + Optional Post Language Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <nav className="inline-flex items-center gap-1 font-medium">
            <Link
              href={parentHref}
              className="text-action transition-colors hover:text-navy hover:underline"
            >
              {parentLabel}
            </Link>
            <ChevronRight
              aria-hidden="true"
              className="size-3.5 text-slate-400 rtl:rotate-180"
            />
            <span className="text-slate-600">{postCopy.kinds[post.kind]}</span>
          </nav>

          {isBilingual ? (
            <div className="inline-flex items-center gap-0.5 rounded-full border border-slate-200 bg-slate-50 p-0.5">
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

        {/* 2. Authoritative Headline First */}
        {title ? (
          <h1
            dir={bodyDir}
            className="mt-3 font-heading text-xl leading-snug font-bold text-navy sm:text-2xl md:text-3xl"
          >
            {title}
          </h1>
        ) : null}

        {/* 3. Calm Single-Line Metadata Strip (Synced with postLocale) */}
        <div
          dir={bodyDir}
          className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground"
        >
          <span
            className={cn(
              "inline-flex items-center rounded-md border px-2 py-0.5 text-micro font-semibold",
              KIND_BADGE_STYLE[post.kind]
            )}
          >
            {postCopy.kinds[post.kind]}
          </span>

          {isLeakPost && post.credibility ? (
            <span
              className={cn(
                "inline-flex items-center rounded-md px-2 py-0.5 text-micro font-semibold",
                CREDIBILITY_STYLE[post.credibility]
              )}
            >
              {postCopy.credibility[post.credibility]}
            </span>
          ) : null}

          {post.team ? (
            <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 py-0.5 ps-1.5 pe-2 text-micro font-semibold text-navy">
              <TeamBadge
                code={post.team.code}
                shortName={post.team.shortName}
                className="size-3.5"
              />
              <span>{clubName}</span>
            </span>
          ) : null}

          {post.gameweekId ? (
            <span className="font-semibold text-slate-700">
              {format(postCopy.gwBadge, { gw: post.gameweekId })}
            </span>
          ) : null}

          {post.publishedAt ? (
            <>
              <span aria-hidden="true">·</span>
              <LocalTime
                iso={post.publishedAt}
                locale={postLocale}
                variant="editorialDate"
              />
            </>
          ) : null}

          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1">
            <Clock aria-hidden="true" className="size-3.5" />
            {format(postCopy.readingTime, { mins: post.readingMinutes })}
          </span>
        </div>

        {/* 4. Full Unclipped 16:10 Cover Image (Tap to Zoom) */}
        {post.coverImageUrl ? (
          <button
            type="button"
            aria-label={postCopy.zoomImageAria}
            onClick={handleOpenCoverZoom}
            className="mt-5 block aspect-16/10 w-full cursor-zoom-in overflow-hidden rounded-xl bg-navy-deep focus-visible:ring-2 focus-visible:ring-action focus-visible:outline-none"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={post.coverImageUrl}
              alt={title}
              className="h-full w-full object-cover"
            />
          </button>
        ) : null}

        {/* 5. Effortless Editorial Prose (Tap any inline image or side-by-side pitch to zoom!) */}
        <div
          dir={bodyDir}
          onClick={handleProseClick}
          className="editorial-prose editorial-prose-zoomable mt-6"
          dangerouslySetInnerHTML={{ __html: activeBodyHtml }}
        />

        {/* Reserved In-Article Ad Slot */}
        <div className="mt-6">
          <AdSlot
            desktop="rectangle"
            mobile="mobile-large"
            label={postCopy.adSlotLabel}
          />
        </div>

        {/* Optional Tagged FPL Players Strip */}
        {post.taggedPlayers.length > 0 ? (
          <div className="mt-6 rounded-2xl border border-slate-200/80 bg-slate-50/55 p-3.5 sm:p-4">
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

        {/* 6. Tight Single-Row Reactions & Share */}
        <div className="mt-7 border-t border-slate-200/80 pt-4">
          <ReactionsBar
            articleId={post.id}
            sharePath={shareHref}
            shareTitle={title || postCopy.publishedBy}
            locale={postLocale}
            initialTotal={post.reactions.total}
            initialCounts={post.reactions.counts}
          />
        </div>
      </article>

      {/* Column 2: Sticky Ad & Compact "Read Next" Rail */}
      {hasSideRail ? (
        <aside className="space-y-5 lg:sticky lg:top-20">
          <AdSlot
            desktop="half-page"
            mobile="mobile-large"
            label={siteCopy.adSlotLabel}
          />

          {related.length > 0 ? (
            <div className="rounded-2xl border border-slate-200/85 bg-white p-4 sm:p-5">
              <h2 className="font-heading text-base font-bold text-navy">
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
                  const itemTitle = itemShowAr
                    ? item.titleAr ||
                      item.shortTextAr?.slice(0, 80) ||
                      item.titleEn ||
                      ""
                    : item.titleEn ||
                      item.shortTextEn?.slice(0, 80) ||
                      item.titleAr ||
                      "";
                  const itemDir = itemShowAr ? "rtl" : "ltr";

                  return (
                    <Link
                      key={item.id}
                      href={localePath(locale, `/news/${item.slug}`)}
                      className="group flex items-start gap-3 py-3 first:pt-0 last:pb-0 focus-visible:outline-none"
                    >
                      <div className="post-media-stage relative aspect-16/10 w-22 shrink-0 overflow-hidden rounded-lg">
                        {item.heroImageUrl ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={item.heroImageUrl}
                            alt={itemTitle}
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
                        <div className="flex items-center gap-1.5 text-micro text-muted-foreground">
                          <span className="font-semibold text-action">
                            {itemCopy.kinds[item.kind]}
                          </span>
                          {item.publishedAt ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <LocalTime
                                iso={item.publishedAt}
                                locale={itemLocale}
                                variant="editorialDate"
                              />
                            </>
                          ) : null}
                        </div>
                        <h3 className="mt-0.5 line-clamp-2 text-xs leading-snug font-semibold text-navy transition-colors group-hover:text-action sm:text-sm">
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

      {/* Full-Screen Tap-to-Zoom Lightbox for Cover & Any Inline Article/Pitch Image */}
      <ImageLightboxDialog
        src={zoomedImage?.src ?? null}
        alt={zoomedImage?.alt ?? title}
        locale={postLocale}
        onClose={handleCloseLightbox}
      />
    </div>
  );
}
