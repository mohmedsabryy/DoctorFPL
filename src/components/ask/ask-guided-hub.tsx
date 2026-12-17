"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  BookOpen,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Crown,
  LayoutGrid,
  Newspaper,
  RotateCcw,
  Search,
  Settings,
  SlidersHorizontal,
  TrendingUp,
  UserCheck,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { AskUiBlockView } from "@/components/ask/ask-cards";
import { AskDoctorEmblem, AskDoctorIcon } from "@/components/ask/ask-emblem";
import { AskFplIdDialog } from "@/components/ask/ask-fpl-id-dialog";
import { ExclusiveStarAvatar } from "@/components/exclusive/exclusive-avatar";
import { Container } from "@/components/container";
import { useActiveLocale } from "@/components/locale-provider";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type {
  AskBootstrapPayload,
  AskExclusiveCategorySlug,
  AskGuidedAnswerPayload,
  AskGuidedBootstrapData,
  AskGuidedCategoryKey,
  AskGuidedFollowUpAction,
  AskGuidedPickerKind,
  AskGuidedQuestionItem,
  AskManagerBadge,
  AskScoutSortBy,
} from "@/lib/ask-types";
import { LIVE_MANAGER_COOKIE } from "@/lib/live-tick-types";
import { cn } from "@/lib/utils";

const GUEST_MANAGER_STORAGE_KEY = "doctorfpl:live:guestManagerId";
const MANAGER_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

function formatBank(tenths: number): string {
  return `£${(tenths / 10).toFixed(1)}m`;
}

function persistGuestManagerId(managerId: number): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(GUEST_MANAGER_STORAGE_KEY, String(managerId));
  } catch {
    // Safe no-op.
  }
  try {
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    // i18n-exempt: HTTP browser cookie attribute header, never rendered.
    document.cookie = `${LIVE_MANAGER_COOKIE}=${managerId}; Path=/; Max-Age=${MANAGER_COOKIE_MAX_AGE}; SameSite=Lax${secure}`;
  } catch {
    // Safe no-op.
  }
}

function clearGuestManagerIdStorage(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(GUEST_MANAGER_STORAGE_KEY);
  } catch {
    // Safe no-op.
  }
  try {
    // i18n-exempt: HTTP browser cookie expiration header, never rendered.
    document.cookie = `${LIVE_MANAGER_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`;
  } catch {
    // Safe no-op.
  }
}

function readStoredGuestManagerId(): number | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(GUEST_MANAGER_STORAGE_KEY);
    if (raw) {
      const n = Number(raw);
      if (Number.isInteger(n) && n > 0) return n;
    }
  } catch {
    // Safe no-op.
  }
  return null;
}

type GuidedTurn = {
  id: string;
  questionTextAr: string;
  questionTextEn: string;
  answer: AskGuidedAnswerPayload | null;
  loading: boolean;
  error: boolean;
};

type CategoryTab = "all" | AskGuidedCategoryKey;

const LEADERBOARD_METRICS: Array<{
  sortBy: AskScoutSortBy;
  labelKey:
    | "metricTotalPoints"
    | "metricEventPoints"
    | "metricPriceDesc"
    | "metricGoals"
    | "metricAssists"
    | "metricXgi"
    | "metricCleanSheets"
    | "metricTransfersIn"
    | "metricOwnership"
    | "metricValue";
}> = [
  { sortBy: "total_points", labelKey: "metricTotalPoints" },
  { sortBy: "event_points", labelKey: "metricEventPoints" },
  { sortBy: "price_desc", labelKey: "metricPriceDesc" },
  { sortBy: "goals", labelKey: "metricGoals" },
  { sortBy: "assists", labelKey: "metricAssists" },
  { sortBy: "xgi", labelKey: "metricXgi" },
  { sortBy: "clean_sheets", labelKey: "metricCleanSheets" },
  { sortBy: "transfers_in", labelKey: "metricTransfersIn" },
  { sortBy: "ownership_desc", labelKey: "metricOwnership" },
  { sortBy: "value_per_million", labelKey: "metricValue" },
];

const EXCLUSIVE_CATEGORY_OPTIONS: Array<{
  slug: AskExclusiveCategorySlug;
  labelKey:
    | "catAllTime"
    | "catFootballers"
    | "catArabCreators"
    | "catFplCreators";
}> = [
  { slug: "all-time", labelKey: "catAllTime" },
  { slug: "footballers", labelKey: "catFootballers" },
  { slug: "arab-creators", labelKey: "catArabCreators" },
  { slug: "fpl-creators", labelKey: "catFplCreators" },
];

function CategoryIcon({
  category,
  className,
}: {
  category: CategoryTab;
  className?: string;
}) {
  switch (category) {
    case "my_team":
      return <Users aria-hidden="true" className={className} />;
    case "market":
      return <TrendingUp aria-hidden="true" className={className} />;
    case "fixtures_clubs":
      return <CalendarDays aria-hidden="true" className={className} />;
    case "intel":
      return <Newspaper aria-hidden="true" className={className} />;
    case "exclusive":
      return <Crown aria-hidden="true" className={className} />;
    case "site_guide":
      return <BookOpen aria-hidden="true" className={className} />;
    case "all":
    default:
      return <LayoutGrid aria-hidden="true" className={className} />;
  }
}

export function AskGuidedHub({
  initialLocale,
  initialBootstrap,
  initialGuided,
}: {
  initialLocale: Locale;
  initialBootstrap: AskBootstrapPayload;
  initialGuided: AskGuidedBootstrapData;
}) {
  const locale = useActiveLocale(initialLocale);
  const dict = getDictionary(locale);
  const askCopy = dict.ask;
  const gCopy = askCopy.guided;
  const cardsCopy = askCopy.cards;

  const [bootstrap, setBootstrap] = useState<AskBootstrapPayload>(initialBootstrap);
  const [guided, setGuided] = useState<AskGuidedBootstrapData>(initialGuided);
  const [activeCategory, setActiveCategory] = useState<CategoryTab>("all");
  const [turns, setTurns] = useState<GuidedTurn[]>([]);
  const [catalogOpen, setCatalogOpen] = useState<boolean>(true);
  const [fplDialogOpen, setFplDialogOpen] = useState(false);

  // Interactive Picker State
  const [activePicker, setActivePicker] = useState<{
    kind: AskGuidedPickerKind;
    question: AskGuidedQuestionItem;
  } | null>(null);
  const [pickerSearch, setPickerSearch] = useState("");
  const [compareSelection, setCompareSelection] = useState<number[]>([]);
  const [starCatFilter, setStarCatFilter] = useState<
    "all" | AskExclusiveCategorySlug
  >("all");

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const hydratedGuestRef = useRef(false);

  const manager: AskManagerBadge | null = bootstrap.manager;
  const hasConversation = turns.length > 0;

  const reloadBootstrap = useCallback(
    async (fplIdOverride?: number | null): Promise<boolean> => {
      try {
        const qs = new URLSearchParams({ locale });
        if (typeof fplIdOverride === "number" && fplIdOverride > 0) {
          qs.set("fplId", String(fplIdOverride));
        }
        const res = await fetch(`/api/ask/bootstrap?${qs.toString()}`, {
          cache: "no-store",
        });
        if (!res.ok) return false;
        const data = (await res.json()) as AskBootstrapPayload;
        setBootstrap(data);
        if (data.guided) {
          setGuided(data.guided);
        }
        return Boolean(
          fplIdOverride === undefined ||
            fplIdOverride === null ||
            data.manager?.managerId === fplIdOverride
        );
      } catch {
        return false;
      }
    },
    [locale]
  );

  // Hydrate guest FPL ID from localStorage on first visit if cookie wasn't set yet
  useEffect(() => {
    if (hydratedGuestRef.current || manager) return;
    hydratedGuestRef.current = true;
    const stored = readStoredGuestManagerId();
    if (stored) {
      persistGuestManagerId(stored);
      void reloadBootstrap(stored);
    }
  }, [manager, reloadBootstrap]);

  const handleApplyManagerId = useCallback(
    async (managerId: number): Promise<boolean> => {
      persistGuestManagerId(managerId);
      const ok = await reloadBootstrap(managerId);
      if (ok) {
        setActivePicker(null);
      }
      return ok;
    },
    [reloadBootstrap]
  );

  const handleClearGuestManager = useCallback(async () => {
    clearGuestManagerIdStorage();
    await reloadBootstrap(null);
  }, [reloadBootstrap]);

  const executeQuestion = useCallback(
    async (payload: {
      questionId: string;
      labelAr: string;
      labelEn: string;
      params?: Record<string, string | number>;
    }) => {
      const turnId = `t_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      setActivePicker(null);
      setPickerSearch("");
      setCompareSelection([]);
      setCatalogOpen(false);

      setTurns((prev) => [
        ...prev,
        {
          id: turnId,
          questionTextAr: payload.labelAr,
          questionTextEn: payload.labelEn,
          answer: null,
          loading: true,
          error: false,
        },
      ]);

      requestAnimationFrame(() => {
        bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
      });

      try {
        const res = await fetch("/api/ask/guided", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            questionId: payload.questionId,
            params: payload.params ?? {},
            locale,
            fplManagerId: manager?.managerId ?? null,
          }),
        });

        if (!res.ok) {
          throw new Error("guided_request_failed");
        }

        const data = (await res.json()) as AskGuidedAnswerPayload;
        setTurns((prev) =>
          prev.map((t) =>
            t.id === turnId
              ? {
                  ...t,
                  questionTextAr: data.questionTextAr || t.questionTextAr,
                  questionTextEn: data.questionTextEn || t.questionTextEn,
                  answer: data,
                  loading: false,
                  error: false,
                }
              : t
          )
        );
      } catch {
        setTurns((prev) =>
          prev.map((t) =>
            t.id === turnId ? { ...t, loading: false, error: true } : t
          )
        );
      }

      requestAnimationFrame(() => {
        bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
      });
    },
    [locale, manager?.managerId]
  );

  const handleQuestionTap = useCallback(
    (q: AskGuidedQuestionItem) => {
      if (q.pickerKind) {
        setPickerSearch("");
        setCompareSelection([]);
        setStarCatFilter("all");
        setActivePicker({ kind: q.pickerKind, question: q });
        return;
      }
      void executeQuestion({
        questionId: q.id,
        labelAr: q.labelAr,
        labelEn: q.labelEn,
        params: q.params,
      });
    },
    [executeQuestion]
  );

  const handleFollowUpTap = useCallback(
    (f: AskGuidedFollowUpAction) => {
      void executeQuestion({
        questionId: f.questionId,
        labelAr: f.labelAr,
        labelEn: f.labelEn,
        params: f.params,
      });
    },
    [executeQuestion]
  );

  const visibleQuestions = useMemo(() => {
    if (activeCategory === "all") return guided.questions;
    return guided.questions.filter((q) => q.category === activeCategory);
  }, [activeCategory, guided.questions]);

  const filteredComparePool = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    if (!q) return guided.topPlayersPool.slice(0, 36);
    return guided.topPlayersPool
      .filter(
        (p) =>
          p.webName.toLowerCase().includes(q) ||
          p.teamShort.toLowerCase().includes(q)
      )
      .slice(0, 36);
  }, [guided.topPlayersPool, pickerSearch]);

  const filteredExclusiveStars = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    return guided.exclusiveStars.filter((s) => {
      if (starCatFilter !== "all" && s.categorySlug !== starCatFilter) {
        return false;
      }
      if (!q) return true;
      return (
        s.nameAr.toLowerCase().includes(q) ||
        s.nameEn.toLowerCase().includes(q) ||
        s.slug.toLowerCase().includes(q)
      );
    });
  }, [guided.exclusiveStars, pickerSearch, starCatFilter]);

  const categoryTabs: Array<{ key: CategoryTab; label: string }> = [
    { key: "all", label: gCopy.categories.all },
    { key: "my_team", label: gCopy.categories.my_team },
    { key: "market", label: gCopy.categories.market },
    { key: "fixtures_clubs", label: gCopy.categories.fixtures_clubs },
    { key: "intel", label: gCopy.categories.intel },
    { key: "exclusive", label: gCopy.categories.exclusive },
    { key: "site_guide", label: gCopy.categories.site_guide },
  ];

  const renderInteractivePicker = () => {
    if (!activePicker) return null;
    const { kind, question } = activePicker;
    const pCopy = gCopy.pickers;

    return (
      <section className="rounded-2xl border-2 border-pitch/60 bg-white p-4 shadow-md">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <SlidersHorizontal
              aria-hidden="true"
              className="size-4 shrink-0 text-pitch-strong"
            />
            <h3 className="font-sans text-sm font-extrabold text-navy">
              {kind === "my_squad_player"
                ? pCopy.mySquadTitle
                : kind === "compare_two_players"
                  ? pCopy.compareTitle
                  : kind === "club"
                    ? pCopy.clubTitle
                    : kind === "exclusive_star"
                      ? pCopy.exclusiveStarTitle
                      : kind === "exclusive_category"
                        ? pCopy.exclusiveCatTitle
                        : kind === "dream_team_mode"
                          ? pCopy.dreamTeamTitle
                          : pCopy.leaderboardTitle}
            </h3>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setActivePicker(null)}
            className="h-8 rounded-lg px-2 text-xs text-muted-foreground hover:text-navy"
          >
            <X aria-hidden="true" className="size-4" />
            <span>{pCopy.cancel}</span>
          </Button>
        </div>

        {/* Picker 1: My 15-Man Squad Player */}
        {kind === "my_squad_player" ? (
          guided.mySquadPlayers.length === 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/80 bg-canvas/70 p-3.5">
              <p className="text-xs font-semibold text-navy">
                {pCopy.mySquadEmpty}
              </p>
              <Button
                type="button"
                size="sm"
                onClick={() => setFplDialogOpen(true)}
                className="btn-tactile-pitch h-9 rounded-xl px-3.5 text-xs font-extrabold"
              >
                <UserPlus aria-hidden="true" className="size-3.5" />
                <span>{gCopy.linkTeamBannerCta}</span>
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-5">
              {guided.mySquadPlayers.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() =>
                    void executeQuestion({
                      questionId: "replace_my_player",
                      labelAr: format(
                        getDictionary("ar").ask.guided.questions
                          .urgentReplaceLabel,
                        { player: p.webName }
                      ),
                      labelEn: format(
                        getDictionary("en").ask.guided.questions
                          .urgentReplaceLabel,
                        { player: p.webName }
                      ),
                      params: { playerId: p.id },
                    })
                  }
                  className="flex min-h-12 items-center gap-2 rounded-xl border border-border/80 bg-canvas/55 px-2.5 py-2 text-start transition-all hover:border-pitch-strong hover:bg-pitch/10 active:translate-y-px"
                >
                  <PlayerImage
                    code={p.code}
                    alt={p.webName}
                    size={110}
                    className="h-9 w-7 shrink-0 rounded-md object-cover object-top"
                  />
                  <div className="min-w-0">
                    <p className="truncate text-xs font-extrabold text-navy">
                      {p.webName}
                    </p>
                    <p
                      dir="ltr"
                      className="text-micro font-bold text-muted-foreground tabular-nums"
                    >
                      {p.teamShort} · {formatBank(p.priceTenths)}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )
        ) : null}

        {/* Picker 2: Compare Any 2 Premier League Players */}
        {kind === "compare_two_players" ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  value={pickerSearch}
                  onChange={(e) => setPickerSearch(e.target.value)}
                  placeholder={pCopy.searchPlaceholder}
                  className="h-10 rounded-xl ps-9 text-xs"
                />
              </div>
              <Button
                type="button"
                disabled={compareSelection.length !== 2}
                onClick={() => {
                  if (compareSelection.length !== 2) return;
                  const pA = guided.topPlayersPool.find(
                    (p) => p.id === compareSelection[0]
                  );
                  const pB = guided.topPlayersPool.find(
                    (p) => p.id === compareSelection[1]
                  );
                  const pairText = `${pA?.webName ?? ""} vs ${pB?.webName ?? ""}`;
                  void executeQuestion({
                    questionId: "compare_two_players",
                    labelAr: pairText,
                    labelEn: pairText,
                    params: {
                      playerA: compareSelection[0],
                      playerB: compareSelection[1],
                    },
                  });
                }}
                className="btn-tactile-pitch h-10 rounded-xl px-4 text-xs font-extrabold disabled:opacity-50"
              >
                {pCopy.confirmCompare}
              </Button>
            </div>

            <p className="text-micro font-bold text-muted-foreground">
              {format(pCopy.compareHint, { count: compareSelection.length })}
            </p>

            <div className="grid max-h-64 grid-cols-2 gap-2 overflow-y-auto pe-1 sm:grid-cols-3 md:grid-cols-4">
              {filteredComparePool.map((p) => {
                const selected = compareSelection.includes(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setCompareSelection((prev) => {
                        if (prev.includes(p.id)) {
                          return prev.filter((id) => id !== p.id);
                        }
                        if (prev.length >= 2) {
                          return [prev[1], p.id];
                        }
                        return [...prev, p.id];
                      });
                    }}
                    className={cn(
                      "flex min-h-11 items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-start transition-all",
                      selected
                        ? "border-pitch-strong bg-pitch/15 ring-1 ring-pitch-strong"
                        : "border-border/75 bg-canvas/50 hover:border-navy/40"
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <TeamBadge
                        code={p.teamCode}
                        shortName={p.teamShort}
                        className="size-5 shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-extrabold text-navy">
                          {p.webName}
                        </p>
                        <p
                          dir="ltr"
                          className="text-micro text-muted-foreground tabular-nums"
                        >
                          {p.teamShort} · {formatBank(p.priceTenths)}
                        </p>
                      </div>
                    </div>
                    {selected ? (
                      <Check
                        aria-hidden="true"
                        className="size-4 shrink-0 text-pitch-strong"
                      />
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* Picker 3: Any Premier League Club */}
        {kind === "club" ? (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-5">
            {guided.plClubs.map((club) => (
              <button
                key={club.id}
                type="button"
                onClick={() =>
                  void executeQuestion({
                    questionId: "club_dossier",
                    labelAr: `${question.labelAr} · ${club.name}`,
                    labelEn: `${question.labelEn} · ${club.name}`,
                    params: { club: club.shortName },
                  })
                }
                className="flex min-h-11 items-center gap-2 rounded-xl border border-border/80 bg-canvas/55 px-3 py-2 text-start transition-all hover:border-pitch-strong hover:bg-pitch/10 active:translate-y-px"
              >
                <TeamBadge
                  code={club.code}
                  shortName={club.shortName}
                  className="size-6 shrink-0"
                />
                <div className="min-w-0">
                  <p className="truncate text-xs font-extrabold text-navy">
                    {club.shortName}
                  </p>
                  <p className="truncate text-micro text-muted-foreground">
                    {club.name}
                  </p>
                </div>
              </button>
            ))}
          </div>
        ) : null}

        {/* Picker 4: Any Exclusive Teams Star */}
        {kind === "exclusive_star" ? (
          guided.exclusiveStars.length === 0 ? (
            <p className="text-xs font-semibold text-muted-foreground">
              {pCopy.exclusiveStarEmpty}
            </p>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setStarCatFilter("all")}
                  className={cn(
                    "min-h-8 rounded-full px-3 text-micro font-extrabold transition-colors",
                    starCatFilter === "all"
                      ? "bg-navy text-white"
                      : "bg-canvas text-navy hover:bg-navy/10"
                  )}
                >
                  {gCopy.categories.all}
                </button>
                {EXCLUSIVE_CATEGORY_OPTIONS.map((opt) => (
                  <button
                    key={opt.slug}
                    type="button"
                    onClick={() => setStarCatFilter(opt.slug)}
                    className={cn(
                      "min-h-8 rounded-full px-3 text-micro font-extrabold transition-colors",
                      starCatFilter === opt.slug
                        ? "bg-navy text-white"
                        : "bg-canvas text-navy hover:bg-navy/10"
                    )}
                  >
                    {pCopy[opt.labelKey]}
                  </button>
                ))}
              </div>

              <div className="relative">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  value={pickerSearch}
                  onChange={(e) => setPickerSearch(e.target.value)}
                  placeholder={pCopy.searchPlaceholder}
                  className="h-10 rounded-xl ps-9 text-xs"
                />
              </div>

              <div className="grid max-h-64 grid-cols-1 gap-2 overflow-y-auto pe-1 sm:grid-cols-2 md:grid-cols-3">
                {filteredExclusiveStars.map((star) => {
                  const displayName =
                    locale === "ar" ? star.nameAr : star.nameEn;
                  return (
                    <button
                      key={star.slug}
                      type="button"
                      onClick={() =>
                        void executeQuestion({
                          questionId: "exclusive_star_lookup",
                          labelAr: star.nameAr,
                          labelEn: star.nameEn,
                          params: { slug: star.slug },
                        })
                      }
                      className="flex min-h-12 items-center justify-between gap-2 rounded-xl border border-border/80 bg-canvas/55 px-3 py-2 text-start transition-all hover:border-pitch-strong hover:bg-pitch/10 active:translate-y-px"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <ExclusiveStarAvatar
                          photoUrl={star.photoUrl}
                          avatarKey={star.avatarKey}
                          alt={displayName}
                          shape="circle"
                          className="size-8 shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-xs font-extrabold text-navy">
                            {displayName}
                          </p>
                          {star.allTimeRank !== null ? (
                            <p className="text-micro font-bold text-muted-foreground">
                              {format(cardsCopy.exclusiveAllTimeRank, {
                                rank: star.allTimeRank,
                              })}
                            </p>
                          ) : null}
                        </div>
                      </div>
                      {star.latestGwPoints !== null ? (
                        <span
                          dir="ltr"
                          className="shrink-0 rounded-lg bg-navy/10 px-2 py-0.5 font-heading text-xs font-black text-navy tabular-nums"
                        >
                          {star.latestGwPoints}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          )
        ) : null}

        {/* Picker 5: Exclusive Category Board */}
        {kind === "exclusive_category" ? (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {EXCLUSIVE_CATEGORY_OPTIONS.map((opt) => (
              <button
                key={opt.slug}
                type="button"
                onClick={() =>
                  void executeQuestion({
                    questionId: "exclusive_category_board",
                    labelAr: `${question.labelAr} · ${getDictionary("ar").ask.guided.pickers[opt.labelKey]}`,
                    labelEn: `${question.labelEn} · ${getDictionary("en").ask.guided.pickers[opt.labelKey]}`,
                    params: { category: opt.slug },
                  })
                }
                className="flex min-h-12 items-center justify-between gap-2 rounded-xl border border-border/80 bg-canvas/55 px-3.5 py-2.5 text-start text-xs font-extrabold text-navy transition-all hover:border-pitch-strong hover:bg-pitch/10 active:translate-y-px"
              >
                <span>{pCopy[opt.labelKey]}</span>
                <ChevronRight
                  aria-hidden="true"
                  className="size-4 shrink-0 text-muted-foreground rtl:rotate-180"
                />
              </button>
            ))}
          </div>
        ) : null}

        {/* Picker 6: League Stat Leaderboards */}
        {kind === "leaderboard_metric" ? (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-5">
            {LEADERBOARD_METRICS.map((m) => (
              <button
                key={m.sortBy}
                type="button"
                onClick={() =>
                  void executeQuestion({
                    questionId: "market_leaderboard",
                    labelAr: getDictionary("ar").ask.guided.pickers[m.labelKey],
                    labelEn: getDictionary("en").ask.guided.pickers[m.labelKey],
                    params: { sortBy: m.sortBy },
                  })
                }
                className="flex min-h-11 items-center justify-between gap-1.5 rounded-xl border border-border/80 bg-canvas/55 px-3 py-2 text-start text-xs font-extrabold text-navy transition-all hover:border-pitch-strong hover:bg-pitch/10 active:translate-y-px"
              >
                <span className="truncate">{pCopy[m.labelKey]}</span>
                <ChevronRight
                  aria-hidden="true"
                  className="size-3.5 shrink-0 text-muted-foreground rtl:rotate-180"
                />
              </button>
            ))}
          </div>
        ) : null}

        {/* Picker 7: Dream Team Mode */}
        {kind === "dream_team_mode" ? (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={() =>
                void executeQuestion({
                  questionId: "dream_team",
                  labelAr: format(
                    getDictionary("ar").ask.guided.pickers.dreamModeGw,
                    { gw: bootstrap.gwId }
                  ),
                  labelEn: format(
                    getDictionary("en").ask.guided.pickers.dreamModeGw,
                    { gw: bootstrap.gwId }
                  ),
                  params: { mode: "gw" },
                })
              }
              className="flex min-h-12 items-center justify-between gap-2 rounded-xl border border-border/80 bg-canvas/55 px-4 py-3 text-start text-xs font-extrabold text-navy transition-all hover:border-pitch-strong hover:bg-pitch/10"
            >
              <span>
                {format(pCopy.dreamModeGw, { gw: bootstrap.gwId })}
              </span>
              <ChevronRight
                aria-hidden="true"
                className="size-4 text-muted-foreground rtl:rotate-180"
              />
            </button>
            <button
              type="button"
              onClick={() =>
                void executeQuestion({
                  questionId: "dream_team",
                  labelAr:
                    getDictionary("ar").ask.guided.pickers.dreamModeSeason,
                  labelEn:
                    getDictionary("en").ask.guided.pickers.dreamModeSeason,
                  params: { mode: "overall" },
                })
              }
              className="flex min-h-12 items-center justify-between gap-2 rounded-xl border border-border/80 bg-canvas/55 px-4 py-3 text-start text-xs font-extrabold text-navy transition-all hover:border-pitch-strong hover:bg-pitch/10"
            >
              <span>{pCopy.dreamModeSeason}</span>
              <ChevronRight
                aria-hidden="true"
                className="size-4 text-muted-foreground rtl:rotate-180"
              />
            </button>
          </div>
        ) : null}
      </section>
    );
  };

  return (
    <div className="min-h-screen bg-canvas pb-20">
      {/* Compact Royal Broadcast Header */}
      <section className="bg-hero-arena border-b border-white/10 text-white">
        <Container className="py-4 sm:py-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <AskDoctorEmblem className="size-10 shrink-0 sm:size-11" />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="font-sans text-lg font-extrabold tracking-tight text-white sm:text-xl">
                    {askCopy.title}
                  </h1>
                  <span className="rounded-full bg-pitch/20 px-2.5 py-0.5 text-micro font-extrabold text-pitch">
                    {gCopy.heroBadge}
                  </span>
                </div>
                <p className="mt-0.5 truncate text-xs text-white/75">
                  {manager
                    ? format(gCopy.heroSubtitleLinked, {
                        team: manager.teamName,
                      })
                    : gCopy.heroSubtitleGuest}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {bootstrap.isStaff ? (
                <Link
                  href={localePath("ar", "/admin/ask")}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 text-xs font-bold text-white transition-colors hover:bg-white/15"
                >
                  <Settings aria-hidden="true" className="size-3.5 text-pitch" />
                  <span>{dict.nav.admin}</span>
                </Link>
              ) : null}

              {manager ? (
                <button
                  type="button"
                  onClick={() => setFplDialogOpen(true)}
                  className="inline-flex min-h-9 items-center gap-2 rounded-xl border border-pitch/35 bg-white/10 px-3 text-xs font-bold text-white transition-colors hover:bg-white/15"
                >
                  <UserCheck
                    aria-hidden="true"
                    className="size-3.5 shrink-0 text-pitch"
                  />
                  <span className="max-w-36 truncate">{manager.teamName}</span>
                  <div className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md bg-white/10 px-1.5 py-0.5 text-micro font-bold text-pitch tabular-nums">
                    <span>{format(askCopy.teamBarGw, { gw: bootstrap.gwId })}</span>
                    {manager.freeTransfers !== null ? (
                      <>
                        <span aria-hidden="true" className="opacity-45">
                          ·
                        </span>
                        <span>
                          {manager.freeTransfers === 1
                            ? askCopy.teamBarFtSingle
                            : format(askCopy.teamBarFtPlural, {
                                ft: manager.freeTransfers,
                              })}
                        </span>
                      </>
                    ) : null}
                    {manager.bankTenths !== null ? (
                      <>
                        <span aria-hidden="true" className="opacity-45">
                          ·
                        </span>
                        <bdi dir="ltr">{formatBank(manager.bankTenths)}</bdi>
                      </>
                    ) : null}
                  </div>
                </button>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setFplDialogOpen(true)}
                  className="btn-tactile-pitch min-h-9 rounded-xl px-3.5 text-xs font-extrabold"
                >
                  <UserPlus aria-hidden="true" className="size-3.5" />
                  <span>{gCopy.linkTeamBannerCta}</span>
                </Button>
              )}
            </div>
          </div>
        </Container>
      </section>

      <Container className="mt-5 space-y-5">
        {/* Conversation Feed (when user has asked at least one question) */}
        {hasConversation ? (
          <section className="space-y-4">
            {turns.map((turn) => {
              const qText =
                locale === "ar" ? turn.questionTextAr : turn.questionTextEn;
              const aText = turn.answer
                ? locale === "ar"
                  ? turn.answer.answerAr
                  : turn.answer.answerEn
                : "";
              return (
                <div key={turn.id} className="space-y-3">
                  {/* User Selected Question Bubble */}
                  <div className="flex justify-end">
                    <div className="max-w-xl rounded-2xl rounded-se-sm bg-navy px-4 py-2.5 text-sm font-bold text-white shadow-xs">
                      {qText}
                    </div>
                  </div>

                  {/* Doctor Instant Answer Bubble + Cards */}
                  <div className="flex items-start gap-2.5">
                    <div className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-navy text-pitch shadow-2xs">
                      <AskDoctorIcon className="size-4" />
                    </div>
                    <div className="min-w-0 flex-1 space-y-3">
                      {turn.loading ? (
                        <div className="flex items-center gap-2.5 rounded-2xl border border-border/80 bg-white px-4 py-3 text-xs font-bold text-navy shadow-2xs">
                          <span className="size-2 animate-pulse rounded-full bg-pitch" />
                          <span>{gCopy.loadingAnswer}</span>
                        </div>
                      ) : turn.error || !turn.answer ? (
                        <div className="rounded-2xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-xs font-bold text-destructive">
                          {gCopy.errorAnswer}
                        </div>
                      ) : (
                        <>
                          <div className="rounded-2xl rounded-ss-sm border border-border/80 bg-white px-4 py-3 text-sm leading-relaxed text-navy shadow-2xs">
                            <p className="whitespace-pre-line">{aText}</p>
                          </div>

                          {turn.answer.blocks.map((block, idx) => (
                            <AskUiBlockView
                              key={`${turn.id}-blk-${idx}`}
                              block={block}
                              locale={locale}
                              onApplyManagerId={handleApplyManagerId}
                            />
                          ))}

                          {turn.answer.followUps.length > 0 ? (
                            <div className="space-y-1.5 pt-1">
                              <p className="text-micro font-extrabold text-muted-foreground">
                                {gCopy.followUpsTitle}
                              </p>
                              <div className="flex flex-wrap gap-2">
                                {turn.answer.followUps.map((f, fIdx) => (
                                  <button
                                    key={`${turn.id}-fu-${fIdx}`}
                                    type="button"
                                    onClick={() => handleFollowUpTap(f)}
                                    className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-navy/20 bg-white px-3.5 py-1.5 text-xs font-bold text-navy shadow-2xs transition-all hover:border-pitch-strong hover:bg-pitch/10 active:translate-y-px"
                                  >
                                    <span>
                                      {locale === "ar" ? f.labelAr : f.labelEn}
                                    </span>
                                    <ChevronRight
                                      aria-hidden="true"
                                      className="size-3.5 shrink-0 text-pitch-strong rtl:rotate-180"
                                    />
                                  </button>
                                ))}
                              </div>
                            </div>
                          ) : null}
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
            <div ref={bottomRef} />
          </section>
        ) : (
          /* Initial Featured Smart Picks (Empty State) */
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-sans text-sm font-extrabold text-navy sm:text-base">
                {gCopy.featuredHeading}
              </h2>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {guided.featured.map((q, idx) => {
                const label = locale === "ar" ? q.labelAr : q.labelEn;
                const sub = locale === "ar" ? q.subtitleAr : q.subtitleEn;
                return (
                  <button
                    key={`feat-${q.id}-${idx}`}
                    type="button"
                    onClick={() => handleQuestionTap(q)}
                    className={cn(
                      "group flex min-h-16 items-center justify-between gap-3 rounded-2xl border p-4 text-start shadow-xs transition-all hover:-translate-y-0.5 active:translate-y-0",
                      q.urgent
                        ? "border-destructive/40 bg-destructive/5 hover:border-destructive"
                        : "border-navy/15 bg-white hover:border-pitch-strong hover:shadow-sm"
                    )}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {q.urgent ? (
                          <span className="rounded-full bg-destructive px-2 py-0.5 text-micro font-extrabold text-white">
                            {gCopy.urgentTag}
                          </span>
                        ) : q.personalizedBadge ? (
                          <span className="rounded-full bg-pitch/20 px-2 py-0.5 text-micro font-extrabold text-navy">
                            {gCopy.personalizedTag}
                          </span>
                        ) : null}
                        <p className="font-sans text-sm font-extrabold text-navy">
                          {label}
                        </p>
                      </div>
                      {sub ? (
                        <p className="line-clamp-2 text-xs text-muted-foreground">
                          {sub}
                        </p>
                      ) : null}
                    </div>
                    <ChevronRight
                      aria-hidden="true"
                      className="size-5 shrink-0 text-pitch-strong transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
                    />
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Active Inline Picker Panel (if user clicked a picker question) */}
        {renderInteractivePicker()}

        {/* Action Bar when Conversation Active */}
        {hasConversation ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-navy/15 bg-white px-4 py-2.5 shadow-xs">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setCatalogOpen((prev) => !prev)}
              className="h-10 gap-2 rounded-xl bg-navy px-4 text-xs font-extrabold text-white hover:bg-navy-light hover:text-white"
            >
              <LayoutGrid aria-hidden="true" className="size-4 text-pitch" />
              <span>
                {catalogOpen ? gCopy.browseToggleClose : gCopy.browseToggleOpen}
              </span>
              {catalogOpen ? (
                <ChevronUp aria-hidden="true" className="size-4" />
              ) : (
                <ChevronDown aria-hidden="true" className="size-4" />
              )}
            </Button>

            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setTurns([]);
                setActivePicker(null);
                setCatalogOpen(true);
              }}
              className="h-10 gap-1.5 rounded-xl px-3.5 text-xs font-bold text-navy"
            >
              <RotateCcw aria-hidden="true" className="size-3.5" />
              <span>{gCopy.clearConversation}</span>
            </Button>
          </div>
        ) : null}

        {/* Full-Site Categorized Question Browser */}
        {catalogOpen ? (
          <section className="space-y-3.5 rounded-2xl border border-border/80 bg-white p-4 shadow-xs sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-sans text-sm font-extrabold text-navy sm:text-base">
                {gCopy.browseHeading}
              </h2>
            </div>

            {/* Horizontal Tactile Category Pills */}
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {categoryTabs.map((tab) => {
                const active = activeCategory === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setActiveCategory(tab.key)}
                    className={cn(
                      "inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl px-3.5 text-xs font-extrabold transition-all active:scale-[0.985]",
                      active
                        ? "bg-navy text-white shadow-xs"
                        : "border border-border/80 bg-canvas/70 text-navy hover:bg-navy/5"
                    )}
                  >
                    <CategoryIcon
                      category={tab.key}
                      className={cn(
                        "size-3.5 shrink-0",
                        active ? "text-pitch" : "text-muted-foreground"
                      )}
                    />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Question Grid */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {visibleQuestions.map((q, idx) => {
                const label = locale === "ar" ? q.labelAr : q.labelEn;
                const sub = locale === "ar" ? q.subtitleAr : q.subtitleEn;
                return (
                  <button
                    key={`${q.id}-${idx}`}
                    type="button"
                    onClick={() => handleQuestionTap(q)}
                    className="group flex min-h-14 items-center justify-between gap-3 rounded-xl border border-border/80 bg-canvas/45 px-3.5 py-3 text-start transition-all hover:border-pitch-strong hover:bg-white hover:shadow-2xs active:translate-y-px"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="text-xs font-extrabold text-navy sm:text-sm">
                          {label}
                        </p>
                        {q.urgent ? (
                          <span className="rounded-full bg-destructive px-2 py-0.5 text-micro font-extrabold text-white">
                            {gCopy.urgentTag}
                          </span>
                        ) : null}
                        {!q.urgent && q.personalizedBadge ? (
                          <span className="rounded-full bg-pitch/20 px-2 py-0.5 text-micro font-extrabold text-navy">
                            {gCopy.personalizedTag}
                          </span>
                        ) : null}
                        {q.pickerKind ? (
                          <span className="rounded-full bg-navy/10 px-2 py-0.5 text-micro font-bold text-navy">
                            {gCopy.interactiveTag}
                          </span>
                        ) : null}
                        {q.isCustomFaq ? (
                          <span className="rounded-full bg-gold/25 px-2 py-0.5 text-micro font-extrabold text-navy">
                            {gCopy.customTag}
                          </span>
                        ) : null}
                      </div>
                      {sub ? (
                        <p className="line-clamp-1 text-micro text-muted-foreground">
                          {sub}
                        </p>
                      ) : null}
                    </div>

                    <ChevronRight
                      aria-hidden="true"
                      className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-pitch-strong rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
                    />
                  </button>
                );
              })}
            </div>
          </section>
        ) : null}
      </Container>

      {/* Link / Switch FPL ID Modal */}
      <AskFplIdDialog
        open={fplDialogOpen}
        onOpenChange={setFplDialogOpen}
        locale={locale}
        currentManagerId={manager?.managerId ?? null}
        canClear={manager?.source === "guest"}
        onApplyManagerId={handleApplyManagerId}
        onClearManagerId={handleClearGuestManager}
      />
    </div>
  );
}
