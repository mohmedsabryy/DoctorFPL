"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Mic, Search, X } from "lucide-react";
import { useLocaleContext } from "@/components/locale-provider";
import { CONTENT_LANG_STORAGE_KEY } from "@/components/news/news-hub";
import { PressConferenceCard } from "@/components/news/press-conference-card";
import { TeamBadge } from "@/components/team-badge";
import { Button } from "@/components/ui/button";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { clubDisplayName } from "@/lib/club-name";
import type {
  EditorialClubBadge,
  EditorialReactionType,
  ReactionCountsMap,
} from "@/lib/content-types";
import { normalizeSearchToken } from "@/lib/player-names";
import type {
  PressConferenceItem,
  PressConferencesHubData,
} from "@/lib/press-conferences-types";
import { cn } from "@/lib/utils";

function stripHtmlForSearch(html: string | null): string {
  if (!html) return "";
  return html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
}

/**
 * Public Premier League Press Conferences Hub (`/press-conferences`):
 * - Automatically displays the upcoming open GW once even 1 club is published,
 *   staying on the previous GW with content until then (no user GW picker)
 * - Clean full-width mobile hero header + collapsible bilingual search
 * - 1-tap club crest filter bar synced with `?club=`
 * - Readable-immediately club press conference cards with manager portraits,
 *   GW fixture FDR chips, optional featured image, inline photos/2-up pairs,
 *   reactions, and share links.
 */
export function PressConferencesHub({
  locale: propLocale,
  data,
  initialClubShort = null,
}: {
  locale: Locale;
  data: PressConferencesHubData;
  initialClubShort?: string | null;
}) {
  const { locale: ctxLocale, switchSeq } = useLocaleContext();
  const locale = ctxLocale ?? propLocale;
  const dict = getDictionary(locale);
  const arDict = getDictionary("ar");
  const enDict = getDictionary("en");
  const copy = dict.pressConferences;

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const initialClubId = useMemo(() => {
    if (!initialClubShort) return null;
    const norm = initialClubShort.trim().toUpperCase();
    const match = data.items.find(
      (i) => i.team.shortName.toUpperCase() === norm
    );
    return match?.team.id ?? null;
  }, [data.items, initialClubShort]);

  const [selectedClubId, setSelectedClubId] = useState<number | null>(
    initialClubId
  );
  const [syncedGwId, setSyncedGwId] = useState(data.gameweekId);
  if (syncedGwId !== data.gameweekId) {
    setSyncedGwId(data.gameweekId);
    setSelectedClubId(initialClubId);
  }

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

  const [liveReactionsById, setLiveReactionsById] = useState<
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
    if (data.items.length === 0) return;
    let cancelled = false;
    const idsParam = data.items
      .slice(0, 30)
      .map((i) => i.id)
      .join(",");

    fetch(`/api/reactions?pressConferenceIds=${encodeURIComponent(idsParam)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          payload: {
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
          if (cancelled || !payload?.ok || !payload.summaries) return;
          setLiveReactionsById(payload.summaries);
        }
      )
      .catch(() => {
        // Non-fatal
      });

    return () => {
      cancelled = true;
    };
  }, [data.items]);

  const activeClubs = useMemo(() => {
    const byId = new Map<number, EditorialClubBadge>();
    for (const item of data.items) {
      if (!byId.has(item.team.id)) {
        byId.set(item.team.id, item.team);
      }
    }
    return [...byId.values()];
  }, [data.items]);

  const handleSelectClub = (clubId: number | null) => {
    setSelectedClubId(clubId);
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    url.searchParams.delete("gw");
    if (clubId !== null) {
      const club = activeClubs.find((c) => c.id === clubId);
      if (club) url.searchParams.set("club", club.shortName);
    } else {
      url.searchParams.delete("club");
    }
    window.history.replaceState(null, "", url);
  };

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

  const searchIndexById = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of data.items) {
      const teamSource = {
        name: item.team.nameEn,
        shortName: item.team.shortName,
        nameAr: item.team.nameAr,
      };
      const hay = normalizeSearchToken(
        [
          clubDisplayName(teamSource, "ar", arDict),
          clubDisplayName(teamSource, "en", enDict),
          item.team.nameEn,
          item.team.shortName,
          stripHtmlForSearch(item.bodyAr),
          stripHtmlForSearch(item.bodyEn),
        ].join(" ")
      );
      map.set(item.id, hay);
    }
    return map;
  }, [data.items, arDict, enDict]);

  const filtered = useMemo(() => {
    const q = normalizeSearchToken(search);
    return data.items.filter((item) => {
      if (selectedClubId !== null && item.team.id !== selectedClubId) {
        return false;
      }
      if (!q) return true;
      return (searchIndexById.get(item.id) ?? "").includes(q);
    });
  }, [data.items, selectedClubId, search, searchIndexById]);

  const hasActiveFilters = selectedClubId !== null || Boolean(search.trim());

  return (
    <div className="space-y-5">
      {/* Broadcast Hero Header */}
      <div className="bg-hero-arena py-4 text-white sm:py-6">
        <div className="mx-auto max-w-2xl px-4 sm:px-6">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
              <h1 className="truncate font-heading text-xl font-bold text-white sm:text-2xl md:text-3xl">
                {copy.title}
              </h1>
              <span className="inline-flex shrink-0 items-center rounded-full border border-pitch/35 bg-pitch/15 px-2.5 py-0.5 text-xs font-extrabold whitespace-nowrap text-pitch tabular-nums sm:px-3 sm:py-1">
                <span className="sm:hidden">
                  {format(copy.gwBadgeLabel, { gw: data.gameweekId })}
                </span>
                <span className="hidden sm:inline">
                  {format(copy.gameweekLabel, { gw: data.gameweekId })}
                </span>
              </span>
            </div>

            {/* Search Toggle */}
            <button
              type="button"
              aria-label={copy.searchToggleAria}
              aria-expanded={searchOpen}
              onClick={handleToggleSearch}
              className={cn(
                "inline-flex size-9.5 shrink-0 cursor-pointer items-center justify-center rounded-full border transition-all active:scale-95 focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none sm:size-10",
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

          <p className="mt-2 text-xs leading-relaxed text-white/75 sm:text-sm">
            {copy.subtitle}
          </p>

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

      {/* Main Content Feed */}
      <div className="mx-auto max-w-2xl space-y-4 px-3.5 pb-12 sm:px-6">
        {/* Club Crest Quick Filter Strip */}
        {activeClubs.length > 1 ? (
          <div className="inj-no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => handleSelectClub(null)}
              className={cn(
                "inline-flex h-9 shrink-0 cursor-pointer items-center rounded-full border px-3 text-xs font-bold whitespace-nowrap transition-colors",
                selectedClubId === null
                  ? "border-navy bg-navy text-white shadow-2xs"
                  : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
              )}
            >
              {format(copy.allClubsCount, { count: data.items.length })}
            </button>

            {activeClubs.map((club) => {
              const selected = selectedClubId === club.id;
              const clubLabel = clubDisplayName(
                {
                  name: club.nameEn,
                  shortName: club.shortName,
                  nameAr: club.nameAr,
                },
                locale,
                dict
              );
              return (
                <button
                  key={club.id}
                  type="button"
                  onClick={() => handleSelectClub(selected ? null : club.id)}
                  className={cn(
                    "inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border ps-2 pe-3 text-xs font-bold whitespace-nowrap transition-colors",
                    selected
                      ? "border-navy bg-navy text-white shadow-2xs"
                      : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                  )}
                >
                  <TeamBadge
                    code={club.code}
                    shortName={club.shortName}
                    className="size-4.5 object-contain"
                  />
                  <span>{clubLabel}</span>
                </button>
              );
            })}
          </div>
        ) : null}

        {filtered.length === 0 ? (
          <div className="news-card-shell rounded-2xl bg-white p-10 text-center">
            <div className="mx-auto flex size-11 items-center justify-center rounded-xl bg-slate-100 text-navy">
              <Mic aria-hidden="true" className="size-5" />
            </div>
            <h2 className="mt-3.5 font-heading text-base font-bold text-navy sm:text-lg">
              {hasActiveFilters
                ? copy.emptySearchHeading
                : format(copy.emptyGwHeading, { gw: data.gameweekId })}
            </h2>
            <p className="mx-auto mt-1.5 max-w-md text-sm text-muted-foreground">
              {hasActiveFilters ? copy.emptySearchBody : copy.emptyBody}
            </p>
            {hasActiveFilters ? (
              <div className="mt-4">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    handleSelectClub(null);
                    setSearch("");
                    setSearchOpen(false);
                  }}
                  className="rounded-xl font-bold"
                >
                  {copy.resetFilters}
                </Button>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="space-y-5">
            {filtered.map((item) => {
              const liveState = liveReactionsById[item.id];
              const hydratedItem: PressConferenceItem = liveState
                ? {
                    ...item,
                    reactions: {
                      total: liveState.total,
                      counts: liveState.counts,
                    },
                  }
                : item;

              return (
                <PressConferenceCard
                  key={item.id}
                  item={hydratedItem}
                  locale={locale}
                  preferredPostLang={preferredPostLang}
                  onTogglePostLang={handleTogglePostLang}
                  hydratedViewerReaction={
                    liveState ? liveState.viewerReaction : null
                  }
                  onReactionMutated={(pressId, next) =>
                    setLiveReactionsById((prev) => ({
                      ...prev,
                      [pressId]: next,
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
