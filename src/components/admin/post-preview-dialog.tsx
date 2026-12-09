"use client";

import { useMemo, useState } from "react";
import { Clock, Languages } from "lucide-react";
import { LocalTime } from "@/components/local-time";
import { EditorialHtmlContent } from "@/components/news/editorial-html-content";
import { NewsCard } from "@/components/news/news-card";
import { TaggedPlayersStrip } from "@/components/news/tagged-players-strip";
import { TeamBadge } from "@/components/team-badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import {
  emptyReactionCounts,
  type EditorialCardItem,
  type EditorialClubBadge,
  type EditorialKind,
  type EditorialTaggedPlayer,
} from "@/lib/content-types";
import { getPlayerImage } from "@/lib/player-image";
import { getTeamBadge } from "@/lib/team-badge";
import { cn } from "@/lib/utils";
import type { PitchBuilderPlayerOption } from "@/server/services/content";

function escapePreviewAttr(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function stripTagsToPlain(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractFirstImgMetaClient(
  html: string
): { url: string; isPitch: boolean } | null {
  const withoutPlayerCards = html.replace(
    /<div\b[^>]*\bdata-player-card=["']true["'][^>]*>[\s\S]*?<\/div>/gi,
    ""
  );
  const tagMatch = withoutPlayerCards.match(/<img\b[^>]*>/i);
  if (!tagMatch) return null;
  const srcMatch = tagMatch[0].match(/\bsrc=["']([^"']+)["']/i);
  const url = srcMatch?.[1]?.trim();
  if (!url) return null;
  return {
    url,
    isPitch: /data-pitch-snapshot=["']true["']/i.test(tagMatch[0]),
  };
}

function hydratePreviewPlayerCards(
  html: string,
  playerById: Map<number, PitchBuilderPlayerOption>,
  targetLocale: Locale
): string {
  if (!html || !/data-player-card=["']true["']/i.test(html)) return html;
  const dict = getDictionary(targetLocale);
  const newsCopy = dict.news;
  const isAr = targetLocale === "ar";
  const plannerHref = escapePreviewAttr(localePath(targetLocale, "/planner"));

  return html.replace(
    /<div\b[^>]*\bdata-player-card=["']true["'][^>]*>[\s\S]*?<\/div>/gi,
    (block) => {
      const idMatch = block.match(/\bdata-player-id=["'](\d{1,7})["']/i);
      const pid = idMatch ? Number.parseInt(idMatch[1]!, 10) : 0;
      const p = playerById.get(pid);
      if (!p) return "";

      const displayName = escapePreviewAttr(
        isAr && p.webNameAr ? p.webNameAr : p.webName
      );
      const photoUrl = escapePreviewAttr(getPlayerImage(p.code, 110) ?? "");
      const badgeUrl = escapePreviewAttr(getTeamBadge(p.teamCode) ?? "");
      const priceText = escapePreviewAttr(
        format(newsCopy.playerStripPrice, {
          price: (p.nowCost / 10).toFixed(1),
        })
      );
      const ptsText = escapePreviewAttr(
        format(newsCopy.inlinePlayerPtsLabel, {
          pts: p.totalPoints,
        })
      );
      const fxHtml = p.nextOpponentLabel
        ? `<span data-inline-fdr="${p.nextDifficulty}" dir="ltr">${escapePreviewAttr(p.nextOpponentLabel)}</span>`
        : "";

      return `<a href="${plannerHref}" data-inline-player-banner="true"><span data-ipb-avatar="true"><img src="${photoUrl}" alt="${displayName}" loading="lazy" decoding="async" /><img src="${badgeUrl}" alt="${escapePreviewAttr(p.teamShort)}" data-ipb-crest="true" loading="lazy" decoding="async" /></span><span data-ipb-info="true"><span data-ipb-top="true"><strong>${displayName}</strong><span data-ipb-pos="true" dir="ltr">${escapePreviewAttr(p.teamShort)} · ${escapePreviewAttr(p.positionShort)}</span></span><span data-ipb-stats="true"><span data-ipb-price="true" dir="ltr">${priceText}</span><span>·</span><span>${ptsText}</span></span></span>${fxHtml}</a>`;
    }
  );
}

export function PostPreviewDialog({
  open,
  onOpenChange,
  kind,
  showFullInFeed,
  gameweekId,
  team,
  coverImageUrl,
  titleAr,
  bodyAr,
  titleEn,
  bodyEn,
  players,
  taggedPlayerIds,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kind: EditorialKind;
  showFullInFeed: boolean;
  gameweekId: number | null;
  team: EditorialClubBadge | null;
  coverImageUrl: string | null;
  titleAr: string;
  bodyAr: string;
  titleEn: string;
  bodyEn: string;
  players: PitchBuilderPlayerOption[];
  taggedPlayerIds: number[];
}) {
  const dictAr = getDictionary("ar");
  const copy = dictAr.admin.editor;

  const [previewTab, setPreviewTab] = useState<"card" | "reader">("card");
  const [previewLang, setPreviewLang] = useState<"ar" | "en">("ar");

  const playerById = useMemo(
    () => new Map(players.map((p) => [p.id, p])),
    [players]
  );

  const hydratedAr = useMemo(
    () => hydratePreviewPlayerCards(bodyAr, playerById, "ar"),
    [bodyAr, playerById]
  );
  const hydratedEn = useMemo(
    () => hydratePreviewPlayerCards(bodyEn, playerById, "en"),
    [bodyEn, playerById]
  );

  const taggedPlayers = useMemo<EditorialTaggedPlayer[]>(() => {
    return taggedPlayerIds
      .map((id) => playerById.get(id))
      .filter((p): p is PitchBuilderPlayerOption => Boolean(p))
      .map((p) => {
        const oppMatch = p.nextOpponentLabel?.match(
          /^([A-Z]{2,4})\s*\((H|A)\)$/
        );
        return {
          id: p.id,
          code: p.code,
          webName: p.webName,
          webNameAr: p.webNameAr,
          teamCode: p.teamCode,
          teamShort: p.teamShort,
          positionShort: p.positionShort,
          nowCost: p.nowCost,
          totalPoints: p.totalPoints,
          selectedByPercent: p.selectedByPercent,
          nextOpponentShort: oppMatch ? oppMatch[1]! : p.nextOpponentLabel,
          nextOpponentVenue:
            oppMatch && (oppMatch[2] === "H" || oppMatch[2] === "A")
              ? oppMatch[2]
              : null,
          nextDifficulty: p.nextDifficulty,
        };
      });
  }, [taggedPlayerIds, playerById]);

  const plainAr = useMemo(() => stripTagsToPlain(bodyAr), [bodyAr]);
  const plainEn = useMemo(() => stripTagsToPlain(bodyEn), [bodyEn]);
  const hasAr = Boolean(
    titleAr.trim() || plainAr || /<img\b|data-player-card=/i.test(bodyAr)
  );
  const hasEn = Boolean(
    titleEn.trim() || plainEn || /<img\b|data-player-card=/i.test(bodyEn)
  );

  const firstImgMeta = useMemo(
    () =>
      extractFirstImgMetaClient(bodyAr) ?? extractFirstImgMetaClient(bodyEn),
    [bodyAr, bodyEn]
  );

  const wordCount = (plainAr || plainEn).split(/\s+/).filter(Boolean).length;
  const readingMinutes = Math.max(1, Math.round(wordCount / 185));
  const nowIso = useMemo(() => new Date().toISOString(), []);

  const previewCardItem = useMemo<EditorialCardItem>(
    () => ({
      id: "preview",
      slug: "preview",
      kind,
      status: "PUBLISHED",
      credibility: null,
      isPinned: false,
      showFullInFeed: kind === "QUICK_POST" ? true : showFullInFeed,
      gameweekId,
      team,
      titleAr: titleAr.trim() || null,
      titleEn: titleEn.trim() || null,
      excerptAr: plainAr ? plainAr.slice(0, 185) : null,
      excerptEn: plainEn ? plainEn.slice(0, 185) : null,
      coverImageUrl,
      heroImageUrl: coverImageUrl ?? firstImgMeta?.url ?? null,
      isHeroPitchSnapshot: !coverImageUrl && Boolean(firstImgMeta?.isPitch),
      isShortPostAr: !coverImageUrl && plainAr.length <= 280,
      isShortPostEn: !coverImageUrl && plainEn.length <= 280,
      shortTextAr: plainAr || null,
      shortTextEn: plainEn || null,
      inlineBodyAr: hydratedAr || null,
      inlineBodyEn: hydratedEn || null,
      taggedPlayers,
      publishedAt: nowIso,
      updatedAt: nowIso,
      readingMinutes,
      hasAr: hasAr || !hasEn,
      hasEn,
      reactions: {
        total: 14,
        counts: {
          ...emptyReactionCounts(),
          LIKE: 8,
          FIRE: 4,
          LOVE: 2,
        },
      },
    }),
    [
      coverImageUrl,
      firstImgMeta,
      gameweekId,
      hasAr,
      hasEn,
      hydratedAr,
      hydratedEn,
      kind,
      nowIso,
      plainAr,
      plainEn,
      readingMinutes,
      showFullInFeed,
      taggedPlayers,
      team,
      titleAr,
      titleEn,
    ]
  );

  const isQuickPost = kind === "QUICK_POST";
  const showCardTab = isQuickPost || previewTab === "card";
  const isCardTabSelected = previewTab === "card";
  const isReaderTabSelected = previewTab === "reader";
  const isArPreview = previewLang === "ar";
  const isEnPreview = previewLang === "en";

  const activeLocale: Locale = isArPreview ? "ar" : "en";
  const readerNewsCopy = getDictionary(activeLocale).news;
  const readerDir = isArPreview ? "rtl" : "ltr";
  const readerTitle = isArPreview
    ? titleAr.trim() || titleEn.trim()
    : titleEn.trim() || titleAr.trim();
  const readerBodyHtml = isArPreview
    ? hydratedAr || hydratedEn
    : hydratedEn || hydratedAr;
  const teamLabel = team
    ? isArPreview && team.nameAr
      ? team.nameAr
      : team.nameEn
    : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="grid-cols-1 max-h-[92dvh] gap-3 overflow-x-hidden overflow-y-auto bg-canvas p-3 sm:p-5 sm:max-w-2xl">
        <DialogHeader className="pe-7 text-start">
          <DialogTitle className="font-heading text-base font-extrabold text-navy sm:text-lg">
            {copy.previewModalTitle}
          </DialogTitle>
        </DialogHeader>

        {/* Preview Mode & Language Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-2">
          {!isQuickPost ? (
            <div className="fdr-segmented-track inline-flex rounded-xl p-1">
              <button
                type="button"
                onClick={() => setPreviewTab("card")}
                className={cn(
                  "cursor-pointer rounded-lg px-3 py-1.5 text-xs font-extrabold transition-all",
                  isCardTabSelected ? "fdr-pill-active" : "text-slate-700"
                )}
              >
                {copy.previewTabCard}
              </button>
              <button
                type="button"
                onClick={() => setPreviewTab("reader")}
                className={cn(
                  "cursor-pointer rounded-lg px-3 py-1.5 text-xs font-extrabold transition-all",
                  isReaderTabSelected ? "fdr-pill-active" : "text-slate-700"
                )}
              >
                {copy.previewTabReader}
              </button>
            </div>
          ) : (
            <span className="px-2 text-xs font-extrabold text-navy">
              {copy.modeQuickPost}
            </span>
          )}

          <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1">
            <Languages
              aria-hidden="true"
              className="ms-1.5 size-3.5 text-action"
            />
            <button
              type="button"
              onClick={() => setPreviewLang("ar")}
              className={cn(
                "cursor-pointer rounded-lg px-2.5 py-1 text-xs font-extrabold transition-all",
                isArPreview ? "bg-navy text-pitch" : "text-slate-700"
              )}
            >
              {dictAr.news.langPillAr}
            </button>
            <button
              type="button"
              onClick={() => setPreviewLang("en")}
              className={cn(
                "cursor-pointer rounded-lg px-2.5 py-1 text-xs font-extrabold transition-all",
                isEnPreview ? "bg-navy text-pitch" : "text-slate-700"
              )}
            >
              {dictAr.news.langPillEn}
            </button>
          </div>
        </div>

        {/* Preview Stage */}
        {showCardTab ? (
          <div className="mx-auto w-full max-w-xl">
            <NewsCard
              item={previewCardItem}
              locale={activeLocale}
              preferredPostLang={previewLang}
              onTogglePostLang={setPreviewLang}
            />
          </div>
        ) : (
          <article
            dir={readerDir}
            className="mx-auto w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200/95 bg-white p-4 shadow-xs sm:p-6"
          >
            {readerTitle ? (
              <h2 className="font-heading text-xl leading-snug font-extrabold text-navy sm:text-2xl">
                {readerTitle}
              </h2>
            ) : null}

            <div className="mt-3 flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 rounded-xl border border-slate-200/85 bg-slate-50/90 px-2.5 py-2 text-chip-gw text-slate-600 sm:px-3.5 sm:text-xs">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                {team && teamLabel ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2 py-0.5 text-micro font-extrabold text-navy shadow-2xs sm:text-chip-gw">
                    <TeamBadge
                      code={team.code}
                      shortName={team.shortName}
                      className="size-3.5"
                    />
                    <span>{teamLabel}</span>
                  </span>
                ) : null}
                {gameweekId !== null ? (
                  <span className="rounded-md bg-pitch-soft px-1.5 py-0.5 text-micro font-extrabold text-pitch-strong sm:px-2 sm:text-chip-gw">
                    {format(readerNewsCopy.gwBadge, { gw: gameweekId })}
                  </span>
                ) : null}
                <LocalTime
                  iso={nowIso}
                  locale={activeLocale}
                  variant="editorialDateTime"
                  className="font-semibold text-slate-600"
                />
              </div>

              <span className="inline-flex shrink-0 items-center gap-1 font-bold text-slate-500">
                <Clock
                  aria-hidden="true"
                  className="size-3 text-slate-400 sm:size-3.5"
                />
                <span>
                  {format(readerNewsCopy.readingTime, {
                    mins: readingMinutes,
                  })}
                </span>
              </span>
            </div>

            {coverImageUrl ? (
              <div className="mt-5 overflow-hidden rounded-2xl border border-slate-200 bg-slate-100">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={coverImageUrl}
                  alt={readerTitle}
                  className="max-h-96 w-full object-cover"
                />
              </div>
            ) : null}

            {readerBodyHtml ? (
              <EditorialHtmlContent
                html={readerBodyHtml}
                dir={readerDir}
                locale={activeLocale}
                className="mt-6"
              />
            ) : null}

            {taggedPlayers.length > 0 ? (
              <div className="mt-6 border-t border-slate-200/80 pt-5">
                <TaggedPlayersStrip
                  players={taggedPlayers}
                  siteLocale={activeLocale}
                  postLocale={activeLocale}
                />
              </div>
            ) : null}
          </article>
        )}
      </DialogContent>
    </Dialog>
  );
}
