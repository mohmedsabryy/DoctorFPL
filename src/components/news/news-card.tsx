"use client";

import Link from "next/link";
import { ArrowRight, Languages, Pin } from "lucide-react";
import { LocalTime } from "@/components/local-time";
import { ReactionsBar } from "@/components/news/reactions-bar";
import { TaggedPlayersStrip } from "@/components/news/tagged-players-strip";
import { TeamBadge } from "@/components/team-badge";
import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type {
  EditorialCardItem,
  EditorialReactionType,
  ReactionCountsMap,
} from "@/lib/content-types";
import { cn } from "@/lib/utils";

function resolveDynamicHeadlineClass(length: number): string {
  if (length > 88) {
    return "text-base leading-snug sm:text-lg";
  }
  if (length > 52) {
    return "text-lg leading-snug sm:text-xl";
  }
  return "text-xl leading-snug sm:text-2xl";
}

export function NewsCard({
  item,
  locale,
  preferredPostLang,
  onTogglePostLang,
  hydratedViewerReaction,
  onReactionMutated,
}: {
  item: EditorialCardItem;
  locale: Locale;
  preferredPostLang: "ar" | "en";
  onTogglePostLang: (nextLang: "ar" | "en") => void;
  hydratedViewerReaction?: EditorialReactionType | null;
  onReactionMutated?: (
    articleId: string,
    next: {
      total: number;
      counts: ReactionCountsMap;
      viewerReaction: EditorialReactionType | null;
    }
  ) => void;
}) {
  const isBilingual = item.hasAr && item.hasEn;
  const showArabic = isBilingual
    ? preferredPostLang === "ar"
    : item.hasAr || !item.hasEn;

  const postLocale: Locale = showArabic ? "ar" : "en";
  const postCopy = getDictionary(postLocale).news;
  const contentDir = showArabic ? "rtl" : "ltr";

  const isQuickPost = item.kind === "QUICK_POST";
  const renderInlineFull = isQuickPost || item.showFullInFeed;

  const articleHref = localePath(locale, `/news/${item.slug}`);
  const shareHref = isQuickPost
    ? `${localePath(locale, "/news")}#${item.slug}`
    : articleHref;

  const title = showArabic
    ? item.titleAr?.trim() || item.titleEn?.trim() || ""
    : item.titleEn?.trim() || item.titleAr?.trim() || "";
  const teaser = showArabic
    ? item.excerptAr || item.excerptEn || ""
    : item.excerptEn || item.excerptAr || "";
  const inlineBodyHtml = showArabic
    ? item.inlineBodyAr || item.inlineBodyEn || ""
    : item.inlineBodyEn || item.inlineBodyAr || "";

  const clubName = item.team
    ? postLocale === "ar" && item.team.nameAr
      ? item.team.nameAr
      : item.team.nameEn
    : null;

  const headlineSizeClass = resolveDynamicHeadlineClass(title.length);
  const shareLabel =
    title ||
    (showArabic ? item.shortTextAr : item.shortTextEn)?.slice(0, 80) ||
    teaser.slice(0, 80) ||
    postCopy.publishedBy;

  const showStandaloneCoverInFullMode = Boolean(
    item.coverImageUrl &&
      (!inlineBodyHtml || !inlineBodyHtml.includes(item.coverImageUrl))
  );

  const langSwitcherPill = isBilingual ? (
    <div className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-slate-200 bg-slate-50 p-0.5 text-navy">
      <Languages aria-hidden="true" className="ms-1.5 size-3.5 text-action" />
      <button
        type="button"
        aria-label={postCopy.switchToArAria}
        onClick={() => onTogglePostLang("ar")}
        className={cn(
          "cursor-pointer rounded-full px-2 py-0.5 text-micro font-extrabold transition-colors",
          showArabic ? "bg-navy text-pitch" : "text-slate-600 hover:text-navy"
        )}
      >
        {postCopy.langPillAr}
      </button>
      <button
        type="button"
        aria-label={postCopy.switchToEnAria}
        onClick={() => onTogglePostLang("en")}
        className={cn(
          "cursor-pointer rounded-full px-2 py-0.5 text-micro font-extrabold transition-colors",
          !showArabic ? "bg-navy text-pitch" : "text-slate-600 hover:text-navy"
        )}
      >
        {postCopy.langPillEn}
      </button>
    </div>
  ) : null;

  const showGwMeta = !isQuickPost && Boolean(item.gameweekId);
  const hasAnyMeta =
    Boolean(item.publishedAt) ||
    Boolean(item.team) ||
    showGwMeta ||
    item.isPinned ||
    isBilingual;

  const metadataRow = hasAnyMeta ? (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
        {item.isPinned ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-gold-soft px-2 py-0.5 text-micro font-extrabold text-gold-strong">
            <Pin aria-hidden="true" className="size-3" />
            <span>{postCopy.pinnedBadge}</span>
          </span>
        ) : null}

        {item.publishedAt ? (
          <LocalTime
            iso={item.publishedAt}
            locale={postLocale}
            variant="datetime"
            className="font-medium text-slate-500"
          />
        ) : null}

        {showGwMeta && item.gameweekId ? (
          <>
            {item.publishedAt ? <span aria-hidden="true">·</span> : null}
            <span className="font-bold text-pitch-strong">
              {format(postCopy.gwBadge, { gw: item.gameweekId })}
            </span>
          </>
        ) : null}

        {item.team ? (
          <>
            {item.publishedAt || showGwMeta ? (
              <span aria-hidden="true">·</span>
            ) : null}
            <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 py-0.5 ps-1.5 pe-2.5 text-micro font-semibold text-navy">
              <TeamBadge
                code={item.team.code}
                shortName={item.team.shortName}
                className="size-3.5"
              />
              <span>{clubName}</span>
            </span>
          </>
        ) : null}
      </div>

      {langSwitcherPill}
    </div>
  ) : null;

  return (
    <article
      id={item.slug}
      className="news-card-shell scroll-mt-20 overflow-hidden rounded-2xl"
    >
      {renderInlineFull ? (
        /* MODE 1: Quick Post or Full-In-Feed Post — Clean, badge-free, 100% inline */
        <div dir={contentDir} className="px-4 pt-4 pb-3.5 sm:px-5 sm:pt-5">
          {metadataRow}

          {title ? (
            <h2
              className={cn(
                "font-heading font-bold text-navy",
                hasAnyMeta && "mt-2.5",
                headlineSizeClass
              )}
            >
              {title}
            </h2>
          ) : null}

          {showStandaloneCoverInFullMode && item.coverImageUrl ? (
            <div className="mt-3 overflow-hidden rounded-xl border border-slate-200/80 bg-slate-50">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={item.coverImageUrl}
                alt={shareLabel}
                loading="lazy"
                decoding="async"
                className="block h-auto w-full object-cover"
              />
            </div>
          ) : null}

          {inlineBodyHtml ? (
            <div
              className={cn(
                "editorial-prose",
                title || showStandaloneCoverInFullMode || hasAnyMeta
                  ? "mt-3"
                  : ""
              )}
              dangerouslySetInnerHTML={{ __html: inlineBodyHtml }}
            />
          ) : null}
        </div>
      ) : (
        /* MODE 2: Standard Editorial Article — Clean uncovered image + crisp card body */
        <>
          {item.heroImageUrl ? (
            <Link
              href={articleHref}
              aria-label={shareLabel}
              className={cn(
                "group relative block w-full overflow-hidden border-b border-slate-100 focus-visible:outline-none",
                item.isHeroPitchSnapshot
                  ? "post-media-stage flex max-h-[var(--post-pitch-stage-max-h)] items-center justify-center py-2"
                  : "aspect-16/10 bg-slate-100"
              )}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={item.heroImageUrl}
                alt={shareLabel}
                loading="lazy"
                decoding="async"
                className={cn(
                  "w-full transition-transform duration-500 group-hover:scale-[1.02] motion-reduce:group-hover:scale-100",
                  item.isHeroPitchSnapshot
                    ? "max-h-[var(--post-pitch-stage-max-h)] object-contain"
                    : "h-full object-cover"
                )}
              />
            </Link>
          ) : null}

          <div dir={contentDir} className="px-4 pt-3.5 pb-3 sm:px-5 sm:pt-4">
            {metadataRow}

            <Link
              href={articleHref}
              className="group block focus-visible:outline-none"
            >
              {title ? (
                <h2
                  className={cn(
                    "font-heading font-bold text-navy transition-colors group-hover:text-action",
                    hasAnyMeta && "mt-2",
                    headlineSizeClass
                  )}
                >
                  {title}
                </h2>
              ) : null}

              {teaser ? (
                <p
                  className={cn(
                    "line-clamp-2 text-sm leading-relaxed text-slate-700",
                    title ? "mt-1.5" : "mt-2"
                  )}
                >
                  {teaser}
                </p>
              ) : null}

              <span className="mt-2 inline-flex items-center gap-1 text-xs font-extrabold text-action transition-colors group-hover:text-navy">
                <span>{postCopy.readMoreAction}</span>
                <ArrowRight
                  aria-hidden="true"
                  className="size-3.5 transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
                />
              </span>
            </Link>
          </div>
        </>
      )}

      {/* Optional Tagged FPL Players Quick Strip */}
      {item.taggedPlayers.length > 0 ? (
        <div className="border-t border-slate-100 bg-slate-50/35 px-3.5 py-2.5 sm:px-5">
          <TaggedPlayersStrip
            players={item.taggedPlayers}
            siteLocale={locale}
            postLocale={postLocale}
          />
        </div>
      ) : null}

      {/* Facebook-Style Reaction Button + Top-3 Counter + Share */}
      <div className="border-t border-slate-200/75 bg-slate-50/55 px-3.5 py-2 sm:px-5 sm:py-2.5">
        <ReactionsBar
          articleId={item.id}
          sharePath={shareHref}
          shareTitle={shareLabel}
          locale={postLocale}
          initialTotal={item.reactions.total}
          initialCounts={item.reactions.counts}
          hydratedViewerReaction={hydratedViewerReaction}
          onReactionMutated={(next) => onReactionMutated?.(item.id, next)}
        />
      </div>
    </article>
  );
}
