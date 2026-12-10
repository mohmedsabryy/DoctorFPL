"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Mic, Search, X } from "lucide-react";
import { useLocaleContext } from "@/components/locale-provider";
import { NewsCard } from "@/components/news/news-card";
import { CONTENT_LANG_STORAGE_KEY } from "@/components/news/news-hub";
import { TeamBadge } from "@/components/team-badge";
import { Button } from "@/components/ui/button";
import type { Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import type {
  EditorialCardItem,
  EditorialClubBadge,
  EditorialReactionType,
  ReactionCountsMap,
} from "@/lib/content-types";
import { cn } from "@/lib/utils";

/**
 * Standalone Premier League Press Conferences Hub (`/press-conferences`):
 * Dedicated solely to manager press conferences & injury briefings, with 1-tap
 * club filtering across clubs that have published updates.
 */
export function PressConferencesHub({
  locale: propLocale,
  items,
}: {
  locale: Locale;
  items: EditorialCardItem[];
}) {
  const { locale: ctxLocale, switchSeq } = useLocaleContext();
  const locale = ctxLocale ?? propLocale;
  const dict = getDictionary(locale);
  const copy = dict.pressConferences;
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const [selectedClubId, setSelectedClubId] = useState<number | null>(null);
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

  const activeClubs = useMemo(() => {
    const byId = new Map<number, EditorialClubBadge>();
    for (const item of items) {
      if (item.team && !byId.has(item.team.id)) {
        byId.set(item.team.id, item.team);
      }
    }
    return [...byId.values()];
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
    return items.filter((item) => {
      if (selectedClubId !== null && item.team?.id !== selectedClubId) {
        return false;
      }
      if (!q) return true;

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
  }, [items, selectedClubId, search]);

  const hasActiveFilters = selectedClubId !== null || Boolean(search);

  return (
    <div className="space-y-5">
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
                      aria-label={dict.news.clearSearch}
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

      <div className="mx-auto max-w-2xl space-y-4 px-3.5 pb-12 sm:px-6">
        {/* Club Filter Strip (Only shown when press conferences span 2+ clubs) */}
        {activeClubs.length > 1 ? (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setSelectedClubId(null)}
              className={cn(
                "inline-flex h-8.5 shrink-0 cursor-pointer items-center rounded-full border px-3 text-xs font-semibold whitespace-nowrap transition-colors",
                selectedClubId === null
                  ? "border-navy bg-navy text-white"
                  : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
              )}
            >
              {copy.allClubs}
            </button>

            {activeClubs.map((club) => {
              const selected = selectedClubId === club.id;
              const clubLabel =
                locale === "ar" && club.nameAr ? club.nameAr : club.nameEn;
              return (
                <button
                  key={club.id}
                  type="button"
                  onClick={() =>
                    setSelectedClubId(selected ? null : club.id)
                  }
                  className={cn(
                    "inline-flex h-8.5 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border ps-2 pe-3 text-xs font-semibold whitespace-nowrap transition-colors",
                    selected
                      ? "border-navy bg-navy text-white"
                      : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                  )}
                >
                  <TeamBadge
                    code={club.code}
                    shortName={club.shortName}
                    className="size-4"
                  />
                  <span>{clubLabel}</span>
                </button>
              );
            })}
          </div>
        ) : null}

        {filtered.length === 0 ? (
          <div className="news-card-shell rounded-2xl p-10 text-center">
            <div className="mx-auto flex size-11 items-center justify-center rounded-xl bg-slate-100 text-navy">
              <Mic aria-hidden="true" className="size-5" />
            </div>
            <h2 className="mt-3.5 font-heading text-base font-bold text-navy sm:text-lg">
              {copy.emptyHeading}
            </h2>
            <p className="mx-auto mt-1.5 max-w-md text-sm text-muted-foreground">
              {copy.emptyBody}
            </p>
            {hasActiveFilters ? (
              <div className="mt-4">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setSelectedClubId(null);
                    setSearch("");
                    setSearchOpen(false);
                  }}
                  className="rounded-xl"
                >
                  {copy.resetFilters}
                </Button>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="space-y-5">
            {filtered.map((item) => {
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
                <NewsCard
                  key={item.id}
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
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
