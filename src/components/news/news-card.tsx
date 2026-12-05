"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Clock, Languages, Maximize2 } from "lucide-react";
import { DoctorFplLogoMark } from "@/components/brand-icons";
import { LocalTime } from "@/components/local-time";
import { ImageLightboxDialog } from "@/components/news/image-lightbox-dialog";
import { ReactionsBar } from "@/components/news/reactions-bar";
import { TaggedPlayersStrip } from "@/components/news/tagged-players-strip";
import { TeamBadge } from "@/components/team-badge";
import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type {
  EditorialCardItem,
  EditorialCredibility,
  EditorialKind,
  EditorialReactionType,
  ReactionCountsMap,
} from "@/lib/content-types";
import { cn } from "@/lib/utils";

const KIND_PILL_STYLE: Record<EditorialKind, string> = {
  LEAK: "bg-danger text-white",
  PRESS_CONFERENCE: "bg-sky text-white",
  TIP: "bg-pitch text-navy-deep",
  ARTICLE: "bg-white/92 text-navy-deep",
};

const KIND_TEXT_POST_STYLE: Record<EditorialKind, string> = {
  LEAK: "bg-danger/10 text-danger border-danger/25",
  PRESS_CONFERENCE: "bg-sky-soft text-sky-strong border-sky-strong/20",
  TIP: "bg-pitch-soft text-pitch-strong border-pitch-strong/25",
  ARTICLE: "bg-slate-100 text-navy border-slate-200",
};

const CREDIBILITY_PILL_STYLE: Record<EditorialCredibility, string> = {
  CONFIRMED: "bg-pitch text-navy-deep",
  STRONG: "bg-sky-bright text-navy-deep",
  RUMOUR: "bg-gold text-navy-deep",
  SPECULATION: "bg-white/85 text-navy-deep",
};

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
  const [lightboxOpen, setLightboxOpen] = useState(false);

  const isBilingual = item.hasAr && item.hasEn;
  const showArabic = isBilingual
    ? preferredPostLang === "ar"
    : item.hasAr || !item.hasEn;

  // All internal card metadata (badges, date, GW, reading time, CTA) syncs with the post's active reading language
  const postLocale: Locale = showArabic ? "ar" : "en";
  const postCopy = getDictionary(postLocale).news;
  const contentDir = showArabic ? "rtl" : "ltr";

  const href = localePath(locale, `/news/${item.slug}`);

  const title = showArabic
    ? item.titleAr?.trim() || item.titleEn?.trim() || ""
    : item.titleEn?.trim() || item.titleAr?.trim() || "";
  const teaser = showArabic
    ? item.excerptAr || item.excerptEn || ""
    : item.excerptEn || item.excerptAr || "";

  const isShortPost = showArabic ? item.isShortPostAr : item.isShortPostEn;
  const shortText = showArabic
    ? item.shortTextAr ?? item.shortTextEn
    : item.shortTextEn ?? item.shortTextAr;

  const clubName = item.team
    ? postLocale === "ar" && item.team.nameAr
      ? item.team.nameAr
      : item.team.nameEn
    : null;

  const isLeakItem = item.kind === "LEAK";
  const headlineSizeClass = resolveDynamicHeadlineClass(title.length);
  const shareLabel = title || shortText?.slice(0, 80) || postCopy.publishedBy;
  const hasHeroImage = Boolean(item.heroImageUrl);

  const handleOpenLightbox = () => {
    if (item.heroImageUrl) setLightboxOpen(true);
  };
  const handleCloseLightbox = () => {
    setLightboxOpen(false);
  };

  const langSwitcherPill = isBilingual ? (
    <div
      className={cn(
        "pointer-events-auto inline-flex items-center gap-0.5 rounded-full border p-0.5 shadow-sm",
        isShortPost && !hasHeroImage
          ? "border-slate-200 bg-slate-50 text-navy"
          : "border-white/25 bg-navy-deep/85 text-white backdrop-blur-md"
      )}
    >
      <Languages
        aria-hidden="true"
        className={cn(
          "ms-1.5 size-3.5",
          isShortPost && !hasHeroImage ? "text-action" : "text-pitch"
        )}
      />
      <button
        type="button"
        aria-label={postCopy.switchToArAria}
        onClick={() => onTogglePostLang("ar")}
        className={cn(
          "cursor-pointer rounded-full px-2 py-0.5 text-micro font-extrabold transition-colors",
          showArabic
            ? isShortPost && !hasHeroImage
              ? "bg-navy text-pitch"
              : "bg-pitch text-navy-deep"
            : isShortPost && !hasHeroImage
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
            ? isShortPost && !hasHeroImage
              ? "bg-navy text-pitch"
              : "bg-pitch text-navy-deep"
            : isShortPost && !hasHeroImage
              ? "text-slate-600 hover:text-navy"
              : "text-white/80 hover:text-white"
        )}
      >
        {postCopy.langPillEn}
      </button>
    </div>
  ) : null;

  return (
    <article className="news-card-shell overflow-hidden rounded-2xl">
      {/* CASE A: Text-Only Short Quick Post (Zero empty placeholder stage) */}
      {isShortPost && !hasHeroImage ? (
        <div dir={contentDir} className="px-4 pt-4 pb-3 sm:px-5 sm:pt-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
              <span
                className={cn(
                  "inline-flex items-center rounded-full border px-2.5 py-0.5 text-chip-gw font-bold",
                  KIND_TEXT_POST_STYLE[item.kind]
                )}
              >
                {postCopy.kinds[item.kind]}
              </span>

              {isLeakItem && item.credibility ? (
                <span
                  className={cn(
                    "inline-flex items-center rounded-full px-2.5 py-0.5 text-chip-gw font-bold",
                    CREDIBILITY_PILL_STYLE[item.credibility]
                  )}
                >
                  {postCopy.credibility[item.credibility]}
                </span>
              ) : null}

              {item.team ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 py-0.5 ps-1.5 pe-2.5 text-chip-gw font-semibold text-navy">
                  <TeamBadge
                    code={item.team.code}
                    shortName={item.team.shortName}
                    className="size-3.5"
                  />
                  <span>{clubName}</span>
                </span>
              ) : null}

              {item.publishedAt ? (
                <>
                  <span aria-hidden="true">·</span>
                  <LocalTime
                    iso={item.publishedAt}
                    locale={postLocale}
                    variant="editorialDate"
                  />
                </>
              ) : null}

              {item.gameweekId ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-bold text-pitch-strong">
                    {format(postCopy.gwBadge, { gw: item.gameweekId })}
                  </span>
                </>
              ) : null}
            </div>

            {langSwitcherPill}
          </div>

          {title ? (
            <h2
              className={cn(
                "mt-3 font-heading font-bold text-navy",
                headlineSizeClass
              )}
            >
              {title}
            </h2>
          ) : null}

          {shortText ? (
            <p
              className={cn(
                "whitespace-pre-line text-sm leading-relaxed text-slate-800 sm:text-base",
                title ? "mt-2" : "mt-3 font-medium text-navy"
              )}
            >
              {shortText}
            </p>
          ) : null}
        </div>
      ) : (
        /* CASE B: Post or Article with Media Stage */
        <>
          <div
            className={cn(
              "post-media-stage relative w-full overflow-hidden",
              item.isHeroPitchSnapshot
                ? "flex max-h-[var(--post-pitch-stage-max-h)] items-center justify-center py-2"
                : "aspect-16/10 min-h-56"
            )}
          >
            {isShortPost && item.heroImageUrl ? (
              /* Short Post Media Stage: Tap to Zoom Lightbox (No redundant article redirect) */
              <button
                type="button"
                aria-label={postCopy.zoomImageAria}
                onClick={handleOpenLightbox}
                className="group relative block h-full w-full cursor-zoom-in text-start focus-visible:outline-none"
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

                <div
                  aria-hidden="true"
                  className="post-media-fade absolute inset-0"
                />

                <span
                  aria-hidden="true"
                  className="absolute end-3 bottom-3 z-10 inline-flex size-8 items-center justify-center rounded-full border border-white/25 bg-navy-deep/80 text-white opacity-85 shadow-sm backdrop-blur-xs transition-opacity group-hover:opacity-100"
                >
                  <Maximize2 className="size-3.5" />
                </span>

                <div
                  dir={contentDir}
                  className="absolute inset-x-0 bottom-0 p-4 pe-12 sm:p-5 sm:pe-14"
                >
                  <div className="flex flex-wrap items-center gap-1.5 text-chip-gw font-medium text-white/85 sm:text-xs">
                    {item.publishedAt ? (
                      <LocalTime
                        iso={item.publishedAt}
                        locale={postLocale}
                        variant="editorialDate"
                      />
                    ) : null}
                    {item.gameweekId ? (
                      <>
                        {item.publishedAt ? <span aria-hidden="true">·</span> : null}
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
              </button>
            ) : (
              /* Full Article Media Stage: Links to /news/[slug] */
              <Link
                href={href}
                aria-label={shareLabel}
                className="group block h-full w-full focus-visible:outline-none"
              >
                {item.heroImageUrl ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={item.heroImageUrl}
                    alt={shareLabel}
                    loading="lazy"
                    decoding="async"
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
                        variant="editorialDate"
                      />
                    ) : null}
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1">
                      <Clock aria-hidden="true" className="size-3" />
                      {format(postCopy.readingTime, {
                        mins: item.readingMinutes,
                      })}
                    </span>
                    {item.gameweekId ? (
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

            {/* Top Subtle Badge Row (Synced with postLocale) */}
            <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-3 sm:p-4">
              <div
                dir={contentDir}
                className="flex flex-wrap items-center gap-1.5"
              >
                <span
                  className={cn(
                    "inline-flex items-center rounded-full px-2.5 py-0.5 text-chip-gw font-bold shadow-xs",
                    KIND_PILL_STYLE[item.kind]
                  )}
                >
                  {postCopy.kinds[item.kind]}
                </span>

                {isLeakItem && item.credibility ? (
                  <span
                    className={cn(
                      "inline-flex items-center rounded-full px-2.5 py-0.5 text-chip-gw font-bold shadow-xs",
                      CREDIBILITY_PILL_STYLE[item.credibility]
                    )}
                  >
                    {postCopy.credibility[item.credibility]}
                  </span>
                ) : null}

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

              {langSwitcherPill}
            </div>
          </div>

          {/* Body Area Below Media Stage: Full Unclipped Text for Short Posts vs Faded Teaser + CTA for Articles */}
          {isShortPost ? (
            shortText ? (
              <div dir={contentDir} className="px-4 pt-3 pb-2.5 sm:px-5">
                <p className="whitespace-pre-line text-sm leading-relaxed text-slate-800 sm:text-base">
                  {shortText}
                </p>
              </div>
            ) : null
          ) : (
            <Link
              href={href}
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

      {/* Tight Single-Row Reactions (Start) + Icon-Only Share (End) */}
      <div className="border-t border-slate-200/75 bg-slate-50/55 px-3.5 py-2 sm:px-5 sm:py-2.5">
        <ReactionsBar
          articleId={item.id}
          sharePath={href}
          shareTitle={shareLabel}
          locale={postLocale}
          initialTotal={item.reactions.total}
          initialCounts={item.reactions.counts}
          hydratedViewerReaction={hydratedViewerReaction}
          onReactionMutated={(next) => onReactionMutated?.(item.id, next)}
        />
      </div>

      {/* Full-Screen Tap-to-Zoom Image Lightbox */}
      <ImageLightboxDialog
        src={lightboxOpen ? item.heroImageUrl : null}
        alt={shareLabel}
        locale={postLocale}
        onClose={handleCloseLightbox}
      />
    </article>
  );
}
