"use client";

import { useMemo, useState } from "react";
import { ChevronDown, ChevronUp, Languages, X } from "lucide-react";
import { fdrColour, fdrInk, isDifficulty } from "@/components/fdr/palette";
import { LocalTime } from "@/components/local-time";
import { EditorialHtmlContent } from "@/components/news/editorial-html-content";
import { ReactionsBar } from "@/components/news/reactions-bar";
import { TeamBadge } from "@/components/team-badge";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog";
import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { clubDisplayName } from "@/lib/club-name";
import type {
  EditorialReactionType,
  ReactionCountsMap,
} from "@/lib/content-types";
import type { PressConferenceItem } from "@/lib/press-conferences-types";
import { getClubManagerVisual } from "@/lib/sections-managers";
import { cn } from "@/lib/utils";

const LONG_CONFERENCE_PLAIN_LIMIT = 760;

function stripPlainLength(html: string): number {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim().length;
}

/**
 * Shared Broadcast Club Press Conference Card:
 * - Club-matched gradient header with Club Crest, Club Name, GW Fixture FDR
 *   chip(s), updated timestamp, and the 2026/27 Manager studio cutout on
 *   `inline-end` (gracefully falling back to watermark crest if a portrait file
 *   hasn't been added yet).
 * - Optional featured image above the text with 1-tap Lightbox zoom.
 * - Full sanitized HTML body supporting single photos, zero-crop 2-up pairs,
 *   bullets, and inline player cards — immediately readable while scrolling
 *   (with smooth in-place expansion only for extra-long conferences).
 */
export function PressConferenceCard({
  item,
  locale,
  preferredPostLang,
  onTogglePostLang,
  hydratedViewerReaction,
  onReactionMutated,
  previewMode = false,
}: {
  item: PressConferenceItem;
  locale: Locale;
  preferredPostLang: "ar" | "en";
  onTogglePostLang?: (nextLang: "ar" | "en") => void;
  hydratedViewerReaction?: EditorialReactionType | null;
  onReactionMutated?: (
    pressConferenceId: string,
    next: {
      total: number;
      counts: ReactionCountsMap;
      viewerReaction: EditorialReactionType | null;
    }
  ) => void;
  previewMode?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const [managerImgFailed, setManagerImgFailed] = useState(false);
  const [coverZoomOpen, setCoverZoomOpen] = useState(false);

  const isBilingual = item.hasAr && item.hasEn;
  const showArabic = isBilingual
    ? preferredPostLang === "ar"
    : item.hasAr || !item.hasEn;

  const postLocale: Locale = showArabic ? "ar" : "en";
  const postDict = getDictionary(postLocale);
  const copy = postDict.pressConferences;
  const newsCopy = postDict.news;
  const contentDir = showArabic ? "rtl" : "ltr";

  const bodyHtml = showArabic
    ? item.bodyAr || item.bodyEn || ""
    : item.bodyEn || item.bodyAr || "";

  const clubName = clubDisplayName(
    {
      name: item.team.nameEn,
      shortName: item.team.shortName,
      nameAr: item.team.nameAr,
    },
    postLocale,
    postDict
  );

  const visual = getClubManagerVisual(item.team.shortName);
  const showManagerCutout = Boolean(visual.imageSrc && !managerImgFailed);

  const isLongBody = useMemo(
    () => stripPlainLength(bodyHtml) > LONG_CONFERENCE_PLAIN_LIMIT,
    [bodyHtml]
  );

  const sharePath = `${localePath(locale, "/press-conferences")}?club=${encodeURIComponent(item.team.shortName)}`;
  const shareTitle = format(copy.shareTitle, {
    club: clubName,
    gw: item.gameweekId,
  });

  return (
    <article
      id={`club-${item.team.shortName.toLowerCase()}`}
      className="news-card-shell overflow-hidden rounded-2xl bg-white"
    >
      {/* Broadcast Club + Manager Header */}
      <header
        dir={contentDir}
        className={cn(
          "press-card-banner flex items-center text-white",
          visual.gradientClass
        )}
      >
        <div aria-hidden="true" className="press-card-banner-scrim" />

        {!showManagerCutout ? (
          <div aria-hidden="true" className="press-card-crest-watermark">
            <TeamBadge
              code={item.team.code}
              shortName={item.team.shortName}
              className="size-full object-contain"
            />
          </div>
        ) : null}

        {showManagerCutout && visual.imageSrc ? (
          /* eslint-disable-next-line @next/next/no-img-element -- local WebP manager cutout with graceful onError fallback */
          <img
            src={visual.imageSrc}
            alt={format(copy.managerAlt, { club: clubName })}
            width={220}
            height={220}
            decoding="async"
            onError={() => setManagerImgFailed(true)}
            className="press-card-manager z-10"
          />
        ) : null}

        <div className="relative z-20 flex min-w-0 flex-1 items-center gap-3 py-3.5 ps-4 pe-24 sm:gap-3.5 sm:py-4 sm:ps-5 sm:pe-28">
          <div className="press-card-crest-halo flex size-11 shrink-0 items-center justify-center rounded-full p-1.5 shadow-xs sm:size-12">
            <TeamBadge
              code={item.team.code}
              shortName={item.team.shortName}
              className="size-8 object-contain sm:size-9"
            />
          </div>

          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate font-heading text-base font-extrabold text-white sm:text-lg">
                {clubName}
              </h2>

              {isBilingual && onTogglePostLang ? (
                <button
                  type="button"
                  onClick={() =>
                    onTogglePostLang(showArabic ? "en" : "ar")
                  }
                  className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border border-white/25 bg-black/20 px-2 text-micro font-bold text-white/90 backdrop-blur-xs transition-colors hover:bg-black/35 focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
                >
                  <Languages aria-hidden="true" className="size-3" />
                  <span>
                    {showArabic ? newsCopy.langPillEn : newsCopy.langPillAr}
                  </span>
                </button>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-xs text-white/85">
              {item.fixtures.length > 0 ? (
                <span className="inline-flex flex-wrap items-center gap-1">
                  <span className="font-semibold text-white/75">
                    {copy.vsPrefix}
                  </span>
                  {item.fixtures.map((fx, idx) => {
                    const colour = isDifficulty(fx.difficulty)
                      ? fdrColour(fx.difficulty)
                      : null;
                    const ink = isDifficulty(fx.difficulty)
                      ? fdrInk(fx.difficulty)
                      : "--color-navy";
                    return (
                      <span
                        key={`${fx.opponentShort}-${idx}`}
                        dir="ltr"
                        className="inline-flex items-center rounded-md px-1.5 py-0.5 font-sans text-chip-gw font-extrabold shadow-2xs"
                        style={
                          colour
                            ? {
                                backgroundColor: `var(${colour})`,
                                color: `var(${ink})`,
                              }
                            : undefined
                        }
                      >
                        {fx.opponentShort} (
                        {fx.isHome ? copy.homeShort : copy.awayShort})
                      </span>
                    );
                  })}
                </span>
              ) : (
                <span className="inline-flex items-center rounded-md border border-white/20 bg-white/10 px-1.5 py-0.5 text-chip-gw font-bold text-white/80">
                  {copy.blankGwBadge}
                </span>
              )}

              <span aria-hidden="true" className="text-white/45">
                ·
              </span>

              <LocalTime
                iso={item.updatedAt}
                locale={postLocale}
                variant="editorialDateTime"
                className="text-micro font-medium text-white/80 sm:text-xs"
              />
            </div>
          </div>
        </div>
      </header>

      {/* Optional Featured Image Above Text */}
      {item.coverImageUrl ? (
        <div className="px-4 pt-4 sm:px-5 sm:pt-5">
          <button
            type="button"
            onClick={() => setCoverZoomOpen(true)}
            aria-label={newsCopy.zoomImageAria}
            className="block w-full cursor-zoom-in overflow-hidden rounded-xl border border-slate-200/80 bg-slate-50 focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={item.coverImageUrl}
              alt={format(copy.coverImageAlt, { club: clubName })}
              loading="lazy"
              decoding="async"
              className="press-cover-frame mx-auto h-auto w-full object-contain"
            />
          </button>
        </div>
      ) : null}

      {/* Press Conference Content */}
      <div dir={contentDir} className="px-4 py-4 sm:px-5 sm:py-5">
        {bodyHtml ? (
          <>
            <div
              className={cn(
                isLongBody && !expanded && "press-body-collapsed"
              )}
            >
              <EditorialHtmlContent
                html={bodyHtml}
                dir={contentDir}
                locale={postLocale}
                zoomable
              />
            </div>

            {isLongBody ? (
              <button
                type="button"
                onClick={() => setExpanded((prev) => !prev)}
                className="mt-3 inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-xs font-extrabold text-navy transition-colors hover:border-navy/25 hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-navy/30 focus-visible:outline-none"
              >
                <span>
                  {expanded
                    ? copy.showLessConference
                    : copy.readFullConference}
                </span>
                {expanded ? (
                  <ChevronUp aria-hidden="true" className="size-3.5" />
                ) : (
                  <ChevronDown aria-hidden="true" className="size-3.5" />
                )}
              </button>
            ) : null}
          </>
        ) : null}
      </div>

      {/* Reactions & Share Footer */}
      {!previewMode ? (
        <div className="border-t border-slate-100 px-4 py-2.5 sm:px-5">
          <ReactionsBar
            articleId={item.id}
            targetKind="pressConference"
            sharePath={sharePath}
            shareTitle={shareTitle}
            locale={locale}
            initialTotal={item.reactions.total}
            initialCounts={item.reactions.counts}
            hydratedViewerReaction={hydratedViewerReaction}
            onReactionMutated={
              onReactionMutated
                ? (next) => onReactionMutated(item.id, next)
                : undefined
            }
          />
        </div>
      ) : null}

      {/* Cover Image Lightbox */}
      {item.coverImageUrl ? (
        <Dialog open={coverZoomOpen} onOpenChange={setCoverZoomOpen}>
          <DialogContent
            showCloseButton={false}
            className="w-fit max-w-[calc(100vw-var(--dialog-inset))] gap-2 border-0 bg-transparent p-0 shadow-none sm:max-w-[calc(100vw-var(--dialog-inset))] sm:p-0"
          >
            <DialogTitle className="sr-only">
              {format(copy.coverImageAlt, { club: clubName })}
            </DialogTitle>
            <div className="flex justify-end">
              <DialogClose
                aria-label={newsCopy.closeLightboxAria}
                className="inline-flex size-10 cursor-pointer items-center justify-center rounded-full border border-white/25 bg-navy-deep/90 text-white shadow-lg backdrop-blur-xs transition-colors hover:bg-navy focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
              >
                <X aria-hidden="true" className="size-5" />
              </DialogClose>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={item.coverImageUrl}
              alt={format(copy.coverImageAlt, { club: clubName })}
              className="mx-auto max-h-[85dvh] max-w-full rounded-xl bg-navy-deep/40 object-contain shadow-2xl"
            />
          </DialogContent>
        </Dialog>
      ) : null}
    </article>
  );
}
