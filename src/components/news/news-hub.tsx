"use client";

import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { Newspaper, Search, X } from "lucide-react";
import { AdSlot, areAdsRenderable } from "@/components/ad-slot";
import { useLocaleContext } from "@/components/locale-provider";
import { NewsCard } from "@/components/news/news-card";
import { Button } from "@/components/ui/button";
import type { Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import type {
  EditorialCardItem,
  EditorialReactionType,
  ReactionCountsMap,
} from "@/lib/content-types";
import { cn } from "@/lib/utils";

export const CONTENT_LANG_STORAGE_KEY = "doctorfpl_content_lang";

/**
 * Doctor Content (`محتوى الدكتور`):
 * Unified editorial timeline combining Articles, Leaks, and Tips in one
 * uncluttered vertical feed, each post distinguished by its subtle tag.
 */
export function NewsHub({
  locale: propLocale,
  items,
  topBanner,
}: {
  locale: Locale;
  items: EditorialCardItem[];
  topBanner?: ReactNode;
}) {
  const { locale: ctxLocale, switchSeq } = useLocaleContext();
  const locale = ctxLocale ?? propLocale;
  const copy = getDictionary(locale).news;
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const adsActive = areAdsRenderable();

  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [preferredPostLang, setPreferredPostLang] = useState<"ar" | "en">(
    locale
  );
  const [syncedSwitchSeq, setSyncedSwitchSeq] = useState(switchSeq);

  if (switchSeq !== syncedSwitchSeq) {
    setSyncedSwitchSeq(switchSeq);
    setPreferredPostLang(locale);
  }

  const [liveReactionsByPost, setLiveReactionsByPost] = useState<
    Record<
      string,
      {
        total: number;
        counts: ReactionCountsMap;
        viewerReaction: EditorialReactionType | null;
      }
    >
  >({});

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(CONTENT_LANG_STORAGE_KEY);
      if (saved === "ar" || saved === "en") {
        setPreferredPostLang(saved);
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
  }, [locale, switchSeq]);

  const handleTogglePostLang = (nextLang: "ar" | "en") => {
    setPreferredPostLang(nextLang);
    try {
      window.localStorage.setItem(CONTENT_LANG_STORAGE_KEY, nextLang);
    } catch {
      // Ignore storage errors
    }
  };

  useEffect(() => {
    if (items.length === 0) return;
    let cancelled = false;
    const idsParam = items
      .slice(0, 50)
      .map((i) => i.id)
      .join(",");

    fetch(`/api/reactions?articleIds=${encodeURIComponent(idsParam)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            ok?: boolean;
            summaries?: Record<
              string,
              {
                total: number;
                counts: ReactionCountsMap;
                viewerReaction: EditorialReactionType | null;
              }
            >;
          } | null
        ) => {
          if (cancelled || !data?.ok || !data.summaries) return;
          setLiveReactionsByPost(data.summaries);
        }
      )
      .catch(() => {
        // Non-fatal
      });

    return () => {
      cancelled = true;
    };
  }, [items]);

  const handleToggleSearch = () => {
    setSearchOpen((prev) => {
      const next = !prev;
      if (next) {
        setTimeout(() => searchInputRef.current?.focus(), 60);
      } else {
        setSearch("");
      }
      return next;
    });
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;

    return items.filter((item) => {
      const hay = [
        item.titleAr ?? "",
        item.titleEn ?? "",
        item.excerptAr ?? "",
        item.excerptEn ?? "",
        item.team?.nameAr ?? "",
        item.team?.nameEn ?? "",
        item.team?.shortName ?? "",
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [items, search]);

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Clean Uncluttered Header */}
      <div className="bg-hero-arena py-5 text-white sm:py-6">
        <div className="mx-auto max-w-2xl px-4 sm:px-6">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <h1 className="font-heading text-xl font-bold text-white sm:text-2xl md:text-3xl">
                {copy.title}
              </h1>
              <p className="mt-1 text-xs leading-relaxed text-white/70 sm:text-sm">
                {copy.subtitle}
              </p>
            </div>

            <button
              type="button"
              aria-label={copy.searchToggleAria}
              aria-expanded={searchOpen}
              onClick={handleToggleSearch}
              className={cn(
                "inline-flex size-9.5 shrink-0 cursor-pointer items-center justify-center rounded-full border transition-all active:scale-95 focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none",
                searchOpen
                  ? "border-pitch bg-pitch text-navy-deep shadow-xs"
                  : "border-white/20 bg-white/10 text-white hover:border-white/40 hover:bg-white/16"
              )}
            >
              {searchOpen ? (
                <X aria-hidden="true" className="size-4" />
              ) : (
                <Search aria-hidden="true" className="size-4" />
              )}
            </button>
          </div>

          <div
            data-state={searchOpen ? "open" : "closed"}
            className="fixture-accordion"
          >
            <div className="fixture-accordion-inner">
              <div className="pt-3.5">
                <div className="relative flex items-center">
                  <Search
                    aria-hidden="true"
                    className="pointer-events-none absolute start-3.5 size-4 text-sky-bright"
                  />
                  <input
                    ref={searchInputRef}
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={copy.searchPlaceholder}
                    className="h-10 w-full rounded-xl border border-white/20 bg-navy-deep/85 ps-10 pe-9 text-xs font-medium text-white placeholder:text-white/50 focus-visible:border-pitch focus-visible:outline-none sm:text-sm"
                  />
                  {search ? (
                    <button
                      type="button"
                      aria-label={copy.clearSearch}
                      onClick={() => setSearch("")}
                      className="absolute end-3 cursor-pointer text-white/65 hover:text-white"
                    >
                      <X aria-hidden="true" className="size-4" />
                    </button>
                  ) : null}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Centered Timeline Feed (`max-w-2xl`) */}
      <div className="mx-auto max-w-2xl space-y-4 px-3.5 pb-12 sm:space-y-5 sm:px-6">
        {topBanner}
        {filtered.length === 0 ? (
          <div className="news-card-shell rounded-2xl p-10 text-center">
            <div className="mx-auto flex size-11 items-center justify-center rounded-xl bg-slate-100 text-navy">
              <Newspaper aria-hidden="true" className="size-5" />
            </div>
            <h2 className="mt-3.5 font-heading text-base font-bold text-navy sm:text-lg">
              {copy.emptyHeading}
            </h2>
            <p className="mx-auto mt-1.5 max-w-md text-sm text-muted-foreground">
              {copy.emptyBody}
            </p>
            {search ? (
              <div className="mt-4">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setSearch("");
                    setSearchOpen(false);
                  }}
                  className="rounded-xl"
                >
                  {copy.resetFiltersAction}
                </Button>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="space-y-5">
            {filtered.map((item, idx) => {
              const liveState = liveReactionsByPost[item.id];
              const hydratedItem: EditorialCardItem = liveState
                ? {
                    ...item,
                    reactions: {
                      total: liveState.total,
                      counts: liveState.counts,
                    },
                  }
                : item;

              return (
                <div key={item.id} className="space-y-5">
                  <NewsCard
                    item={hydratedItem}
                    locale={locale}
                    preferredPostLang={preferredPostLang}
                    onTogglePostLang={handleTogglePostLang}
                    hydratedViewerReaction={
                      liveState ? liveState.viewerReaction : null
                    }
                    onReactionMutated={(articleId, next) =>
                      setLiveReactionsByPost((prev) => ({
                        ...prev,
                        [articleId]: next,
                      }))
                    }
                  />
                  {adsActive && (idx + 1) % 5 === 0 ? (
                    <AdSlot
                      desktop="leaderboard"
                      mobile="mobile-large"
                      label={copy.adSlotLabel}
                    />
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
