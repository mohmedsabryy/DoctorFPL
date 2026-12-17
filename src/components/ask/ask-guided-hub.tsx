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
  MessageSquarePlus,
  Newspaper,
  RotateCcw,
  Search,
  Settings,
  SlidersHorizontal,
  TrendingUp,
  User,
  UserCheck,
  UserPlus,
  Users,
} from "lucide-react";
import { AskUiBlockView } from "@/components/ask/ask-cards";
import { AskDoctorIcon } from "@/components/ask/ask-emblem";
import { AskFplIdDialog } from "@/components/ask/ask-fpl-id-dialog";
import { AskMarkdown } from "@/components/ask/ask-markdown";
import { Container } from "@/components/container";
import { ExclusiveStarAvatar } from "@/components/exclusive/exclusive-avatar";
import { useActiveLocale } from "@/components/locale-provider";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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

type CategoryTab = AskGuidedCategoryKey | "all";

const CATEGORY_ORDER: AskGuidedCategoryKey[] = [
  "my_team",
  "market",
  "fixtures_clubs",
  "intel",
  "exclusive",
  "site_guide",
];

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
  const [activeCategory, setActiveCategory] = useState<CategoryTab>(
    initialBootstrap.manager ? "my_team" : "market"
  );
  const [turns, setTurns] = useState<GuidedTurn[]>([]);
  const [catalogOpen, setCatalogOpen] = useState<boolean>(true);
  const [fplDialogOpen, setFplDialogOpen] = useState(false);

  // Interactive Picker Dialog State
  const [activePicker, setActivePicker] = useState<{
    kind: AskGuidedPickerKind;
    question: AskGuidedQuestionItem;
  } | null>(null);
  const [pickerSearch, setPickerSearch] = useState("");
  const [compareSelection, setCompareSelection] = useState<number[]>([]);
  const [starCatFilter, setStarCatFilter] = useState<
    "all" | AskExclusiveCategorySlug
  >("all");

  const latestTurnRef = useRef<HTMLElement | null>(null);
  const catalogRef = useRef<HTMLElement | null>(null);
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

  const handleResetConversation = useCallback(() => {
    setTurns([]);
    setActivePicker(null);
    setCatalogOpen(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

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

      // Scroll cleanly to the START of the newly added turn so the user always sees
      // their own question bubble AND Doctor FPL's reply header right in frame.
      requestAnimationFrame(() => {
        latestTurnRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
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

  const handleToggleCatalog = useCallback(() => {
    setCatalogOpen((prev) => {
      const next = !prev;
      if (next) {
        requestAnimationFrame(() => {
          catalogRef.current?.scrollIntoView({
            behavior: "smooth",
            block: "start",
          });
        });
      }
      return next;
    });
  }, []);

  // Avoid duplicating an urgent card that is already featured at the top of the empty state.
  const directoryQuestions = useMemo(() => {
    const featuredUrgentIds = new Set(
      !hasConversation
        ? guided.featured.filter((f) => f.urgent).map((f) => f.id)
        : []
    );
    return guided.questions.filter(
      (q) => !(q.urgent && featuredUrgentIds.has(q.id))
    );
  }, [guided.featured, guided.questions, hasConversation]);

  const visibleQuestions = useMemo(() => {
    if (activeCategory === "all") return directoryQuestions;
    return directoryQuestions.filter((q) => q.category === activeCategory);
  }, [activeCategory, directoryQuestions]);

  const groupedAllQuestions = useMemo(() => {
    return CATEGORY_ORDER.map((cat) => ({
      category: cat,
      items: directoryQuestions.filter((q) => q.category === cat),
    })).filter((g) => g.items.length > 0);
  }, [directoryQuestions]);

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
    { key: "my_team", label: gCopy.categories.my_team },
    { key: "market", label: gCopy.categories.market },
    { key: "fixtures_clubs", label: gCopy.categories.fixtures_clubs },
    { key: "intel", label: gCopy.categories.intel },
    { key: "exclusive", label: gCopy.categories.exclusive },
    { key: "site_guide", label: gCopy.categories.site_guide },
    { key: "all", label: gCopy.categories.all },
  ];

  const pickerTitle = useMemo(() => {
    if (!activePicker) return "";
    const pCopy = gCopy.pickers;
    switch (activePicker.kind) {
      case "my_squad_player":
        return pCopy.mySquadTitle;
      case "compare_two_players":
        return pCopy.compareTitle;
      case "club":
        return pCopy.clubTitle;
      case "exclusive_star":
        return pCopy.exclusiveStarTitle;
      case "exclusive_category":
        return pCopy.exclusiveCatTitle;
      case "dream_team_mode":
        return pCopy.dreamTeamTitle;
      case "leaderboard_metric":
      default:
        return pCopy.leaderboardTitle;
    }
  }, [activePicker, gCopy.pickers]);

  const renderDirectoryRow = (q: AskGuidedQuestionItem, idx: number) => {
    const label = locale === "ar" ? q.labelAr : q.labelEn;
    const sub = locale === "ar" ? q.subtitleAr : q.subtitleEn;

    return (
      <button
        key={`${q.id}-${q.urgent ? "u" : "n"}-${idx}`}
        type="button"
        onClick={() => handleQuestionTap(q)}
        className="group flex w-full items-center justify-between gap-3 px-4 py-3 text-start transition-colors hover:bg-canvas/75 active:bg-canvas"
      >
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="font-sans text-xs font-extrabold leading-snug text-navy sm:text-sm">
            {label}
          </p>
          {sub ? (
            <p className="line-clamp-1 text-micro text-muted-foreground">
              {sub}
            </p>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {q.urgent ? (
            <span className="whitespace-nowrap rounded-full bg-destructive px-2 py-0.5 text-micro font-extrabold text-white">
              {gCopy.urgentTag}
            </span>
          ) : q.isCustomFaq ? (
            <span className="whitespace-nowrap rounded-full bg-gold/25 px-2 py-0.5 text-micro font-extrabold text-navy">
              {gCopy.customTag}
            </span>
          ) : q.pickerKind ? (
            <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg bg-navy/8 px-2 py-0.5 text-micro font-bold text-navy">
              <SlidersHorizontal aria-hidden="true" className="size-3" />
              <span>{gCopy.interactiveTag}</span>
            </span>
          ) : null}
          <ChevronRight
            aria-hidden="true"
            className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-pitch-strong rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
          />
        </div>
      </button>
    );
  };

  return (
    <div className="min-h-screen bg-canvas pb-20">
      {/* Compact Broadcast Header — Strictly 1 Title Row + 1 Slim Team Strip */}
      <section className="bg-hero-arena border-b border-white/10 py-3 text-white sm:py-3.5">
        <Container>
          <div className="mx-auto max-w-3xl">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-white/10 text-white sm:size-9">
                  <AskDoctorIcon className="size-4 sm:size-5" />
                </div>
                <div className="min-w-0">
                  <h1 className="truncate font-sans text-base font-extrabold text-white sm:text-xl">
                    {askCopy.title}
                  </h1>
                  <p className="hidden truncate text-xs text-white/75 md:block">
                    {gCopy.heroSubtitleClean}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
                {hasConversation ? (
                  <button
                    type="button"
                    onClick={handleResetConversation}
                    className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full bg-pitch px-3 text-xs font-extrabold text-navy-deep transition-transform hover:bg-pitch-hover active:scale-[0.98]"
                  >
                    <MessageSquarePlus
                      aria-hidden="true"
                      className="size-3.5 shrink-0"
                    />
                    <span>{gCopy.clearConversation}</span>
                  </button>
                ) : null}

                {bootstrap.isStaff ? (
                  <Link
                    href={localePath("ar", "/admin/ask")}
                    aria-label={dict.nav.admin}
                    title={dict.nav.admin}
                    className="inline-flex size-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-white/18 bg-white/10 text-xs font-bold text-white transition-colors hover:bg-white/18 sm:w-auto sm:px-3"
                  >
                    <Settings
                      aria-hidden="true"
                      className="size-3.5 shrink-0 text-pitch"
                    />
                    <span className="hidden sm:inline">{dict.nav.admin}</span>
                  </Link>
                ) : null}
              </div>
            </div>

            {/* Slim Single-Row Team Context Strip */}
            {manager ? (
              <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-white/14 bg-white/8 px-3 py-2 text-xs text-white/95">
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <UserCheck
                    aria-hidden="true"
                    className="size-3.5 shrink-0 text-pitch"
                  />
                  <bdi
                    dir="ltr"
                    className="min-w-0 truncate text-xs font-extrabold text-white"
                  >
                    {manager.teamName}
                  </bdi>
                  <div className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md bg-white/10 px-2 py-0.5 text-micro font-bold text-pitch tabular-nums">
                    <span>
                      {format(askCopy.teamBarGw, { gw: bootstrap.gwId })}
                    </span>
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
                </div>
                <button
                  type="button"
                  onClick={() => setFplDialogOpen(true)}
                  className="shrink-0 whitespace-nowrap text-micro font-bold text-pitch hover:underline"
                >
                  {askCopy.teamBarChange}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setFplDialogOpen(true)}
                className="mt-2.5 flex w-full items-center justify-between gap-2 rounded-xl border border-pitch/35 bg-pitch/12 px-3 py-2 text-start text-xs text-white/95 transition-colors hover:bg-pitch/20"
              >
                <span className="flex min-w-0 items-center gap-2 font-semibold">
                  <UserPlus
                    aria-hidden="true"
                    className="size-3.5 shrink-0 text-pitch"
                  />
                  <span className="truncate">{askCopy.teamBarUnlinked}</span>
                </span>
                <span className="shrink-0 whitespace-nowrap rounded-full bg-pitch px-2.5 py-0.5 text-micro font-extrabold text-navy-deep">
                  {askCopy.teamBarUnlinkedShort}
                </span>
              </button>
            )}
          </div>
        </Container>
      </section>

      {/* Main Centered Broadcast Workspace */}
      <Container className="mt-5">
        <div className="mx-auto w-full max-w-3xl space-y-5">
          {/* Active Conversation Thread */}
          {hasConversation ? (
            <section className="space-y-6">
              {turns.map((turn, turnIdx) => {
                const isLatest = turnIdx === turns.length - 1;
                const qText =
                  locale === "ar" ? turn.questionTextAr : turn.questionTextEn;
                const aText = turn.answer
                  ? locale === "ar"
                    ? turn.answer.answerAr
                    : turn.answer.answerEn
                  : "";

                return (
                  <article
                    key={turn.id}
                    ref={isLatest ? latestTurnRef : undefined}
                    className={cn(
                      "scroll-mt-24 space-y-4",
                      turnIdx > 0 ? "border-t border-border/75 pt-6" : ""
                    )}
                  >
                    {/* User Speaker Turn — Unmistakably YOU */}
                    <div className="flex flex-col items-end gap-1.5">
                      <div className="flex items-center gap-1.5 px-1">
                        <span className="text-micro font-bold text-muted-foreground">
                          {gCopy.speakerYou}
                        </span>
                        <span className="inline-flex size-5 items-center justify-center rounded-full bg-navy/12 text-navy">
                          <User aria-hidden="true" className="size-3" />
                        </span>
                      </div>
                      <div className="ask-user-bubble max-w-[88%] rounded-2xl rounded-ee-sm px-4 py-2.5 text-start shadow-xs sm:max-w-[78%]">
                        <AskMarkdown
                          content={qText}
                          locale={locale}
                          className="space-y-0 text-sm font-bold leading-snug text-white sm:text-sm [&_*]:text-white"
                        />
                      </div>
                    </div>

                    {/* Doctor Speaker Turn — Full-Width Broadcast Reply */}
                    <div className="space-y-3">
                      <div className="flex items-center gap-2">
                        <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-navy text-pitch shadow-2xs">
                          <AskDoctorIcon className="size-4" />
                        </span>
                        <span className="text-xs font-extrabold text-navy">
                          {gCopy.speakerDoctor}
                        </span>
                        {turn.answer?.personalized ? (
                          <span className="rounded-full bg-pitch-soft px-2 py-0.5 text-micro font-bold text-pitch-strong">
                            {gCopy.speakerInstantTag}
                          </span>
                        ) : null}
                      </div>

                      {turn.loading ? (
                        <div className="ask-card-surface flex items-center gap-2.5 rounded-2xl px-4 py-3.5 text-xs font-bold text-navy">
                          <span className="ask-status-dot size-2 rounded-full bg-pitch-strong" />
                          <span>{gCopy.loadingAnswer}</span>
                        </div>
                      ) : turn.error || !turn.answer ? (
                        <div className="rounded-2xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-xs font-bold text-destructive">
                          {gCopy.errorAnswer}
                        </div>
                      ) : (
                        <>
                          {/* Doctor Verdict Prose */}
                          <div className="ask-card-surface rounded-2xl rounded-ss-sm border-s-4 border-s-pitch-strong px-4 py-3">
                            <AskMarkdown
                              content={aText}
                              locale={locale}
                              className="text-sm leading-relaxed text-slate-800 sm:text-sm sm:leading-relaxed"
                            />
                          </div>

                          {/* Full-Width Verified Broadcast Cards */}
                          {turn.answer.blocks.map((block, idx) => (
                            <AskUiBlockView
                              key={`${turn.id}-blk-${idx}`}
                              block={block}
                              locale={locale}
                              onApplyManagerId={handleApplyManagerId}
                            />
                          ))}

                          {/* Clean Uniform Follow-Up Suggestions (Latest Turn Only) */}
                          {isLatest && turn.answer.followUps.length > 0 ? (
                            <div className="ask-card-surface overflow-hidden rounded-2xl">
                              <div className="border-b border-border/70 bg-canvas/80 px-4 py-2">
                                <p className="text-micro font-extrabold text-muted-foreground">
                                  {gCopy.followUpsTitle}
                                </p>
                              </div>
                              <div className="divide-y divide-border/60">
                                {turn.answer.followUps.map((f, fIdx) => (
                                  <button
                                    key={`${turn.id}-fu-${fIdx}`}
                                    type="button"
                                    onClick={() => handleFollowUpTap(f)}
                                    className="group flex w-full items-center justify-between gap-3 px-4 py-2.5 text-start text-xs font-extrabold text-navy transition-colors hover:bg-canvas/75 active:bg-canvas"
                                  >
                                    <span className="min-w-0 truncate">
                                      {locale === "ar" ? f.labelAr : f.labelEn}
                                    </span>
                                    <ChevronRight
                                      aria-hidden="true"
                                      className="size-4 shrink-0 text-pitch-strong transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
                                    />
                                  </button>
                                ))}
                              </div>
                            </div>
                          ) : null}
                        </>
                      )}
                    </div>
                  </article>
                );
              })}

              {/* Conversation Action Dock */}
              <div className="flex items-center gap-2.5 pt-1">
                <Button
                  type="button"
                  onClick={handleToggleCatalog}
                  className="btn-tactile-navy h-11 flex-1 gap-2 rounded-xl px-4 text-xs font-extrabold text-white sm:flex-none"
                >
                  <LayoutGrid aria-hidden="true" className="size-4 text-pitch" />
                  <span>
                    {catalogOpen
                      ? gCopy.browseToggleClose
                      : gCopy.browseToggleOpen}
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
                  onClick={handleResetConversation}
                  className="h-11 shrink-0 gap-1.5 rounded-xl bg-white px-4 text-xs font-bold text-navy hover:bg-canvas"
                >
                  <RotateCcw aria-hidden="true" className="size-3.5" />
                  <span>{gCopy.clearConversation}</span>
                </Button>
              </div>
            </section>
          ) : (
            /* Empty State: 4 Priority Quick-Start Cards */
            <section className="space-y-3">
              <h2 className="font-sans text-sm font-extrabold text-navy sm:text-base">
                {gCopy.featuredHeading}
              </h2>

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
                        "group flex items-center justify-between gap-3 rounded-2xl border p-3.5 text-start transition-all duration-150 hover:-translate-y-0.5 active:translate-y-0 sm:p-4",
                        q.urgent
                          ? "border-destructive/35 border-s-4 border-s-destructive bg-destructive/4 hover:border-destructive/60"
                          : "ask-starter-chip"
                      )}
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        {q.urgent ? (
                          <div className="inline-flex items-center gap-1.5 text-micro font-extrabold text-destructive">
                            <span
                              aria-hidden="true"
                              className="size-1.5 rounded-full bg-destructive"
                            />
                            <span>{gCopy.urgentTag}</span>
                          </div>
                        ) : null}
                        <p className="font-sans text-sm font-extrabold leading-snug text-navy">
                          {label}
                        </p>
                        {sub ? (
                          <p className="line-clamp-1 text-xs text-muted-foreground">
                            {sub}
                          </p>
                        ) : null}
                      </div>
                      <ChevronRight
                        aria-hidden="true"
                        className={cn(
                          "size-4 shrink-0 transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5",
                          q.urgent ? "text-destructive" : "text-pitch-strong"
                        )}
                      />
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* Categorized Question Directory (Clean Divided Panel — Zero Badge Soup) */}
          {catalogOpen ? (
            <section
              ref={catalogRef}
              className="ask-card-surface scroll-mt-24 overflow-hidden rounded-2xl"
            >
              <div className="border-b border-border/75 bg-canvas/55 px-4 pt-3.5 pb-3">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h2 className="font-sans text-sm font-extrabold text-navy sm:text-base">
                    {gCopy.browseHeading}
                  </h2>
                  <span className="rounded-full bg-white px-2.5 py-0.5 text-micro font-bold text-muted-foreground ring-1 ring-border/75 tabular-nums">
                    {format(gCopy.questionsCount, {
                      count: visibleQuestions.length,
                    })}
                  </span>
                </div>

                {/* Scrollbar-Free Tactile Category Pills */}
                <div className="ask-no-scrollbar flex gap-1.5 overflow-x-auto sm:flex-wrap sm:overflow-visible">
                  {categoryTabs.map((tab) => {
                    const active = activeCategory === tab.key;
                    return (
                      <button
                        key={tab.key}
                        type="button"
                        onClick={() => setActiveCategory(tab.key)}
                        className={cn(
                          "inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-xs font-extrabold transition-all active:scale-[0.985]",
                          active
                            ? "bg-navy text-white shadow-xs"
                            : "border border-border/80 bg-white text-navy hover:bg-navy/5"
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
              </div>

              {/* Clean Grouped or Category-Scoped List */}
              {activeCategory === "all" ? (
                <div>
                  {groupedAllQuestions.map((group) => (
                    <div key={group.category}>
                      <div className="flex items-center gap-2 border-y border-border/60 bg-canvas/60 px-4 py-2 first:border-t-0">
                        <CategoryIcon
                          category={group.category}
                          className="size-3.5 shrink-0 text-pitch-strong"
                        />
                        <span className="text-micro font-extrabold text-navy">
                          {gCopy.categories[group.category]}
                        </span>
                      </div>
                      <div className="divide-y divide-border/60">
                        {group.items.map((q, idx) => renderDirectoryRow(q, idx))}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="divide-y divide-border/60">
                  {visibleQuestions.map((q, idx) => renderDirectoryRow(q, idx))}
                </div>
              )}
            </section>
          ) : null}
        </div>
      </Container>

      {/* Interactive Picker Modal Dialog */}
      <Dialog
        open={Boolean(activePicker)}
        onOpenChange={(open) => {
          if (!open) setActivePicker(null);
        }}
      >
        <DialogContent className="grid-cols-1 overflow-x-hidden sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-start justify-center gap-2 leading-snug text-navy sm:justify-start">
              <SlidersHorizontal
                aria-hidden="true"
                className="mt-0.5 size-4 shrink-0 text-pitch-strong"
              />
              <span>{pickerTitle}</span>
            </DialogTitle>
            <DialogDescription>
              {activePicker?.kind === "compare_two_players"
                ? format(gCopy.pickers.compareHint, {
                    count: compareSelection.length,
                  })
                : gCopy.pickerSelectHint}
            </DialogDescription>
          </DialogHeader>

          {activePicker ? (
            <div className="space-y-3">
              {/* Picker 1: My 15-Man Squad Player */}
              {activePicker.kind === "my_squad_player" ? (
                guided.mySquadPlayers.length === 0 ? (
                  <div className="flex flex-col items-start gap-3 rounded-xl border border-border/80 bg-canvas/70 p-4">
                    <p className="text-xs font-semibold text-navy">
                      {gCopy.pickers.mySquadEmpty}
                    </p>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => {
                        setActivePicker(null);
                        setFplDialogOpen(true);
                      }}
                      className="btn-tactile-pitch h-9 rounded-xl px-3.5 text-xs font-extrabold"
                    >
                      <UserPlus aria-hidden="true" className="size-3.5" />
                      <span>{gCopy.linkTeamBannerCta}</span>
                    </Button>
                  </div>
                ) : (
                  <div className="ask-thin-scroll grid max-h-80 grid-cols-2 gap-2 overflow-y-auto pe-1 sm:grid-cols-3">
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
                            <bdi dir="ltr">{p.webName}</bdi>
                          </p>
                          <p className="truncate text-micro font-bold text-muted-foreground tabular-nums">
                            <bdi dir="ltr">
                              {p.teamShort} · {formatBank(p.priceTenths)}
                            </bdi>
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                )
              ) : null}

              {/* Picker 2: Compare Any 2 Premier League Players */}
              {activePicker.kind === "compare_two_players" ? (
                <div className="space-y-3">
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <div className="relative flex-1">
                      <Search
                        aria-hidden="true"
                        className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                      />
                      <Input
                        value={pickerSearch}
                        onChange={(e) => setPickerSearch(e.target.value)}
                        placeholder={gCopy.pickers.searchPlaceholder}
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
                      className="btn-tactile-pitch h-10 shrink-0 rounded-xl px-4 text-xs font-extrabold disabled:opacity-50"
                    >
                      {gCopy.pickers.confirmCompare}
                    </Button>
                  </div>

                  <div className="ask-thin-scroll grid max-h-72 grid-cols-2 gap-2 overflow-y-auto pe-1">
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
                                <bdi dir="ltr">{p.webName}</bdi>
                              </p>
                              <p className="truncate text-micro text-muted-foreground tabular-nums">
                                <bdi dir="ltr">
                                  {p.teamShort} · {formatBank(p.priceTenths)}
                                </bdi>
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
              {activePicker.kind === "club" ? (
                <div className="ask-thin-scroll grid max-h-80 grid-cols-2 gap-2 overflow-y-auto pe-1 sm:grid-cols-3">
                  {guided.plClubs.map((club) => (
                    <button
                      key={club.id}
                      type="button"
                      onClick={() =>
                        void executeQuestion({
                          questionId: "club_dossier",
                          labelAr: `${activePicker.question.labelAr} · ${club.name}`,
                          labelEn: `${activePicker.question.labelEn} · ${club.name}`,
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
                          <bdi dir="ltr">{club.shortName}</bdi>
                        </p>
                        <p className="truncate text-micro text-muted-foreground">
                          <bdi dir="ltr">{club.name}</bdi>
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              ) : null}

              {/* Picker 4: Any Exclusive Teams Star */}
              {activePicker.kind === "exclusive_star" ? (
                guided.exclusiveStars.length === 0 ? (
                  <p className="text-xs font-semibold text-muted-foreground">
                    {gCopy.pickers.exclusiveStarEmpty}
                  </p>
                ) : (
                  <div className="space-y-3">
                    <div className="ask-no-scrollbar flex items-center gap-1.5 overflow-x-auto">
                      <button
                        type="button"
                        onClick={() => setStarCatFilter("all")}
                        className={cn(
                          "h-8 shrink-0 whitespace-nowrap rounded-full px-3 text-micro font-extrabold transition-colors",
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
                            "h-8 shrink-0 whitespace-nowrap rounded-full px-3 text-micro font-extrabold transition-colors",
                            starCatFilter === opt.slug
                              ? "bg-navy text-white"
                              : "bg-canvas text-navy hover:bg-navy/10"
                          )}
                        >
                          {gCopy.pickers[opt.labelKey]}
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
                        placeholder={gCopy.pickers.searchPlaceholder}
                        className="h-10 rounded-xl ps-9 text-xs"
                      />
                    </div>

                    <div className="ask-thin-scroll grid max-h-64 grid-cols-1 gap-2 overflow-y-auto pe-1 sm:grid-cols-2">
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
              {activePicker.kind === "exclusive_category" ? (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {EXCLUSIVE_CATEGORY_OPTIONS.map((opt) => (
                    <button
                      key={opt.slug}
                      type="button"
                      onClick={() =>
                        void executeQuestion({
                          questionId: "exclusive_category_board",
                          labelAr: `${activePicker.question.labelAr} · ${getDictionary("ar").ask.guided.pickers[opt.labelKey]}`,
                          labelEn: `${activePicker.question.labelEn} · ${getDictionary("en").ask.guided.pickers[opt.labelKey]}`,
                          params: { category: opt.slug },
                        })
                      }
                      className="flex min-h-12 items-center justify-between gap-2 rounded-xl border border-border/80 bg-canvas/55 px-3.5 py-2.5 text-start text-xs font-extrabold text-navy transition-all hover:border-pitch-strong hover:bg-pitch/10 active:translate-y-px"
                    >
                      <span>{gCopy.pickers[opt.labelKey]}</span>
                      <ChevronRight
                        aria-hidden="true"
                        className="size-4 shrink-0 text-muted-foreground rtl:rotate-180"
                      />
                    </button>
                  ))}
                </div>
              ) : null}

              {/* Picker 6: League Stat Leaderboards */}
              {activePicker.kind === "leaderboard_metric" ? (
                <div className="ask-thin-scroll grid max-h-80 grid-cols-1 gap-2 overflow-y-auto pe-1 sm:grid-cols-2">
                  {LEADERBOARD_METRICS.map((m) => (
                    <button
                      key={m.sortBy}
                      type="button"
                      onClick={() =>
                        void executeQuestion({
                          questionId: "market_leaderboard",
                          labelAr:
                            getDictionary("ar").ask.guided.pickers[m.labelKey],
                          labelEn:
                            getDictionary("en").ask.guided.pickers[m.labelKey],
                          params: { sortBy: m.sortBy },
                        })
                      }
                      className="flex min-h-11 items-center justify-between gap-2 rounded-xl border border-border/80 bg-canvas/55 px-3.5 py-2 text-start text-xs font-extrabold text-navy transition-all hover:border-pitch-strong hover:bg-pitch/10 active:translate-y-px"
                    >
                      <span className="truncate">
                        {gCopy.pickers[m.labelKey]}
                      </span>
                      <ChevronRight
                        aria-hidden="true"
                        className="size-3.5 shrink-0 text-muted-foreground rtl:rotate-180"
                      />
                    </button>
                  ))}
                </div>
              ) : null}

              {/* Picker 7: Dream Team Mode */}
              {activePicker.kind === "dream_team_mode" ? (
                <div className="grid grid-cols-1 gap-2">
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
                      {format(gCopy.pickers.dreamModeGw, {
                        gw: bootstrap.gwId,
                      })}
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
                          getDictionary("ar").ask.guided.pickers
                            .dreamModeSeason,
                        labelEn:
                          getDictionary("en").ask.guided.pickers
                            .dreamModeSeason,
                        params: { mode: "overall" },
                      })
                    }
                    className="flex min-h-12 items-center justify-between gap-2 rounded-xl border border-border/80 bg-canvas/55 px-4 py-3 text-start text-xs font-extrabold text-navy transition-all hover:border-pitch-strong hover:bg-pitch/10"
                  >
                    <span>{gCopy.pickers.dreamModeSeason}</span>
                    <ChevronRight
                      aria-hidden="true"
                      className="size-4 text-muted-foreground rtl:rotate-180"
                    />
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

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
