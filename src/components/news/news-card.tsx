"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, Clock, Languages } from "lucide-react";
import { DoctorFplLogoMark } from "@/components/brand-icons";
import { LocalTime } from "@/components/local-time";
import { EditorialHtmlContent } from "@/components/news/editorial-html-content";
import { ReactionsBar } from "@/components/news/reactions-bar";
import { TaggedPlayersStrip } from "@/components/news/tagged-players-strip";
import { TeamBadge } from "@/components/team-badge";
import { SmoothImage } from "@/components/ui/smooth-image";
import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type {
  EditorialCardItem,
  EditorialReactionType,
  ReactionCountsMap,
} from "@/lib/content-types";
import { splitQuickPostTextAndMedia } from "@/lib/editorial-split";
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
  const [quickExpanded, setQuickExpanded] = useState(false);

  const isBilingual = item.hasAr && item.hasEn;
  const showArabic = isBilingual
    ? preferredPostLang === "ar"
    : item.hasAr || !item.hasEn;

  const postLocale: Locale = showArabic ? "ar" : "en";
  const postCopy = getDictionary(postLocale).news;
  const contentDir = showArabic ? "rtl" : "ltr";

  const isQuickPost = item.kind === "QUICK_POST";
  const renderArticleFullInline = !isQuickPost && item.showFullInFeed;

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
  const shortText = showArabic
    ? item.shortTextAr ?? item.shortTextEn
    : item.shortTextEn ?? item.shortTextAr;
  const inlineBodyHtml = showArabic
    ? item.inlineBodyAr || item.inlineBodyEn || ""
    : item.inlineBodyEn || item.inlineBodyAr || "";

  const quickParts = useMemo(
    () =>
      isQuickPost
        ? splitQuickPostTextAndMedia(inlineBodyHtml, item.coverImageUrl)
        : null,
    [isQuickPost, inlineBodyHtml, item.coverImageUrl]
  );

  const clubName = item.team
    ? postLocale === "ar" && item.team.nameAr
      ? item.team.nameAr
      : item.team.nameEn
    : null;

  const headlineSizeClass = resolveDynamicHeadlineClass(title.length);
  const shareLabel =
    title || shortText?.slice(0, 80) || teaser.slice(0, 80) || postCopy.publishedBy;

  const showGwMeta = !isQuickPost && Boolean(item.gameweekId);

  const renderLangPill = (lightSurface: boolean) =>
    isBilingual ? (
      <div
        className={cn(
          "pointer-events-auto inline-flex shrink-0 items-center gap-0.5 rounded-full border p-0.5 shadow-sm",
          lightSurface
            ? "border-slate-200 bg-slate-50 text-navy"
            : "border-white/25 bg-navy-deep/85 text-white backdrop-blur-md"
        )}
      >
        <Languages
          aria-hidden="true"
          className={cn(
            "ms-1.5 size-3.5",
            lightSurface ? "text-action" : "text-pitch"
          )}
        />
        <button
          type="button"
          aria-label={postCopy.switchToArAria}
          onClick={() => onTogglePostLang("ar")}
          className={cn(
            "cursor-pointer rounded-full px-2 py-0.5 text-micro font-extrabold transition-colors",
            showArabic
              ? lightSurface
                ? "bg-navy text-pitch"
                : "bg-pitch text-navy-deep"
              : lightSurface
                ? "text-slate-600 hover:text-navy"
                : "text-white/80 hover:text-white"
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
            !showArabic
              ? lightSurface
                ? "bg-navy text-pitch"
                : "bg-pitch text-navy-deep"
              : lightSurface
                ? "text-slate-600 hover:text-navy"
                : "text-white/80 hover:text-white"
          )}
        >
          {postCopy.langPillEn}
        </button>
      </div>
    ) : null;

  return (
    <article
      id={item.slug}
      className="news-card-shell scroll-mt-20 overflow-hidden rounded-2xl"
    >
      {isQuickPost && quickParts ? (
        /* =====================================================================
           FACEBOOK-STYLE QUICK POST:
           - Minimal top date/time (no badges, no GW, no publisher icon)
           - Text ABOVE media, with inline "قراءة المزيد" if text is long
           - Clean full-brightness image(s) / 2-up pitches BELOW text (ZERO fade)
           ===================================================================== */
        <div dir={contentDir} className="px-4 pt-3.5 pb-3.5 sm:px-5 sm:pt-4">
          {item.publishedAt || item.team || isBilingual ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                {item.publishedAt ? (
                  <LocalTime
                    iso={item.publishedAt}
                    locale={postLocale}
                    variant="editorialDateTime"
                  />
                ) : null}

                {item.team ? (
                  <>
                    {item.publishedAt ? <span aria-hidden="true">·</span> : null}
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 py-0.5 ps-1.5 pe-2.5 text-chip-gw font-semibold text-navy">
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

              {renderLangPill(true)}
            </div>
          ) : null}

          {title ? (
            <h2
              className={cn(
                "mt-2.5 font-heading font-bold text-navy",
                headlineSizeClass
              )}
            >
              {title}
            </h2>
          ) : null}

          {quickParts.textHtml ? (
            <div className={cn(title ? "mt-2" : "mt-2.5")}>
              <div
                className={cn(
                  "editorial-prose",
                  quickParts.isExpandableText &&
                    !quickExpanded &&
                    "quick-post-clamped"
                )}
                dangerouslySetInnerHTML={{ __html: quickParts.textHtml }}
              />

              {quickParts.isExpandableText ? (
                <button
                  type="button"
                  onClick={() => setQuickExpanded((prev) => !prev)}
                  className="mt-1 inline-flex cursor-pointer items-center text-xs font-extrabold text-action transition-colors hover:text-navy focus-visible:outline-none"
                >
                  {quickExpanded
                    ? postCopy.seeLessInline
                    : postCopy.seeMoreInline}
                </button>
              ) : null}
            </div>
          ) : null}

          {quickParts.mediaHtml ? (
            <EditorialHtmlContent
              html={quickParts.mediaHtml}
              locale={postLocale}
              zoomable
              className={cn(
                "quick-post-media",
                title || quickParts.textHtml ? "mt-3" : "mt-2.5"
              )}
            />
          ) : null}
        </div>
      ) : (
        /* =====================================================================
           CLASSIC EDITORIAL ARTICLE CARD (ARTICLE | LEAK | TIP | PRESS):
           - Top dramatic media stage with bottom black fade & white headline
           - Faded 2-line teaser + "قراءة المقال كاملاً" (or full body if showFullInFeed)
           ===================================================================== */
        <>
          <div
            className={cn(
              "post-media-stage relative w-full overflow-hidden",
              item.isHeroPitchSnapshot
                ? "flex max-h-[var(--post-pitch-stage-max-h)] items-center justify-center py-2"
                : "aspect-16/10 min-h-56"
            )}
          >
            {renderArticleFullInline ? (
              <div className="relative h-full w-full">
                {item.heroImageUrl ? (
                  <SmoothImage
                    src={item.heroImageUrl}
                    alt={shareLabel}
                    tone="dark"
                    loading="lazy"
                    decoding="async"
                    wrapperClassName={
                      item.isHeroPitchSnapshot
                        ? "flex max-h-[var(--post-pitch-stage-max-h)] items-center justify-center"
                        : "h-full w-full"
                    }
                    className={cn(
                      "w-full",
                      item.isHeroPitchSnapshot
                        ? "max-h-[var(--post-pitch-stage-max-h)] object-contain"
                        : "h-full object-cover"
                    )}
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center">
                    <DoctorFplLogoMark
                      tone="light"
                      className="size-24 opacity-20"
                    />
                  </div>
                )}

                <div
                  aria-hidden="true"
                  className="post-media-fade absolute inset-0"
                />

                <div
                  dir={contentDir}
                  className="absolute inset-x-0 bottom-0 p-4 sm:p-5"
                >
                  <div className="flex flex-wrap items-center gap-1.5 text-chip-gw font-medium text-white/85 sm:text-xs">
                    {item.publishedAt ? (
                      <LocalTime
                        iso={item.publishedAt}
                        locale={postLocale}
                        variant="editorialDateTime"
                      />
                    ) : null}
                    {showGwMeta && item.gameweekId ? (
                      <>
                        {item.publishedAt ? (
                          <span aria-hidden="true">·</span>
                        ) : null}
                        <span className="font-semibold text-pitch">
                          {format(postCopy.gwBadge, { gw: item.gameweekId })}
                        </span>
                      </>
                    ) : null}
                  </div>

                  {title ? (
                    <h2
                      className={cn(
                        "mt-1 font-heading font-bold text-white drop-shadow-xs",
                        headlineSizeClass
                      )}
                    >
                      {title}
                    </h2>
                  ) : null}
                </div>
              </div>
            ) : (
              <Link
                href={articleHref}
                aria-label={shareLabel}
                className="group block h-full w-full focus-visible:outline-none"
              >
                {item.heroImageUrl ? (
                  <SmoothImage
                    src={item.heroImageUrl}
                    alt={shareLabel}
                    tone="dark"
                    loading="lazy"
                    decoding="async"
                    wrapperClassName={
                      item.isHeroPitchSnapshot
                        ? "flex max-h-[var(--post-pitch-stage-max-h)] items-center justify-center"
                        : "h-full w-full"
                    }
                    className={cn(
                      "w-full transition-transform duration-500 group-hover:scale-[1.03] motion-reduce:group-hover:scale-100",
                      item.isHeroPitchSnapshot
                        ? "max-h-[var(--post-pitch-stage-max-h)] object-contain"
                        : "h-full object-cover"
                    )}
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center">
                    <DoctorFplLogoMark
                      tone="light"
                      className="size-24 opacity-20 transition-transform duration-500 group-hover:scale-105"
                    />
                  </div>
                )}

                <div
                  aria-hidden="true"
                  className="post-media-fade absolute inset-0"
                />

                <div
                  dir={contentDir}
                  className="absolute inset-x-0 bottom-0 p-4 sm:p-5"
                >
                  <div className="flex flex-wrap items-center gap-1.5 text-chip-gw font-medium text-white/80 sm:text-xs">
                    {item.publishedAt ? (
                      <LocalTime
                        iso={item.publishedAt}
                        locale={postLocale}
                        variant="editorialDateTime"
                      />
                    ) : null}
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1">
                      <Clock aria-hidden="true" className="size-3" />
                      {format(postCopy.readingTime, {
                        mins: item.readingMinutes,
                      })}
                    </span>
                    {showGwMeta && item.gameweekId ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold text-pitch">
                          {format(postCopy.gwBadge, { gw: item.gameweekId })}
                        </span>
                      </>
                    ) : null}
                  </div>

                  {title ? (
                    <h2
                      className={cn(
                        "mt-1 font-heading font-bold text-white drop-shadow-xs transition-colors group-hover:text-pitch",
                        headlineSizeClass
                      )}
                    >
                      {title}
                    </h2>
                  ) : null}
                </div>
              </Link>
            )}

            {/* Top Overlay Row: ONLY Optional Club Pill + Optional Language Switcher */}
            {item.team || isBilingual ? (
              <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-3 sm:p-4">
                <div
                  dir={contentDir}
                  className="flex flex-wrap items-center gap-1.5"
                >
                  {item.team ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-navy-deep/85 py-0.5 ps-1.5 pe-2.5 text-chip-gw font-semibold text-white backdrop-blur-xs">
                      <TeamBadge
                        code={item.team.code}
                        shortName={item.team.shortName}
                        className="size-4"
                      />
                      <span>{clubName}</span>
                    </span>
                  ) : null}
                </div>

                {renderLangPill(false)}
              </div>
            ) : null}
          </div>

          {/* Body Below Media Stage */}
          {renderArticleFullInline ? (
            inlineBodyHtml ? (
              <div dir={contentDir} className="px-4 pt-3.5 pb-3 sm:px-5">
                <EditorialHtmlContent
                  html={inlineBodyHtml}
                  locale={postLocale}
                  zoomable
                />
              </div>
            ) : null
          ) : (
            <Link
              href={articleHref}
              dir={contentDir}
              className="group block px-4 pt-3 pb-2.5 focus-visible:outline-none sm:px-5"
            >
              {teaser ? (
                <p className="teaser-fade-mask line-clamp-2 text-sm leading-relaxed text-slate-700">
                  {teaser}
                </p>
              ) : null}

              <span
                className={cn(
                  "inline-flex items-center gap-1 text-xs font-extrabold text-action transition-colors group-hover:text-navy",
                  teaser && "mt-1.5"
                )}
              >
                <span>{postCopy.readMoreAction}</span>
                <ArrowRight
                  aria-hidden="true"
                  className="size-3.5 transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
                />
              </span>
            </Link>
          )}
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

      {/* Icon-Only Reaction Button + Top-3 Facebook Summary Cluster + Icon-Only Share */}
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
