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
  X,
} from "lucide-react";
import { AskUiBlockView } from "@/components/ask/ask-cards";
import { AskDoctorIcon } from "@/components/ask/ask-emblem";
import { AskFplIdDialog } from "@/components/ask/ask-fpl-id-dialog";
import { AskMarkdown } from "@/components/ask/ask-markdown";
import { trackEvent } from "@/lib/analytics";
import { Container } from "@/components/container";
import { ExclusiveStarAvatar } from "@/components/exclusive/exclusive-avatar";
import { useActiveLocale } from "@/components/locale-provider";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import { UserAvatar } from "@/components/user-avatar";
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
import {
  type AskBootstrapPayload,
  type AskDraftMode,
  type AskExclusiveCategorySlug,
  type AskGuidedAnswerPayload,
  type AskGuidedBootstrapData,
  type AskGuidedCategoryKey,
  type AskGuidedFollowUpAction,
  type AskGuidedPickerKind,
  type AskGuidedPlayerOption,
  type AskGuidedQuestionItem,
  type AskManagerBadge,
  type AskScoutSortBy,
} from "@/lib/ask-types";
import { LIVE_MANAGER_COOKIE } from "@/lib/live-tick-types";
import { normalizeSearchToken } from "@/lib/player-names";
import { cn } from "@/lib/utils";

const GUEST_MANAGER_STORAGE_KEY = "doctorfpl:live:guestManagerId";
const MANAGER_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

function matchesNormalizedQuery(haystack: string, rawQuery: string): boolean {
  const normQ = normalizeSearchToken(rawQuery);
  if (!normQ) return true;
  const words = normQ.split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  return words.every((w) => haystack.includes(w));
}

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

const MIN_THINKING_MS = 520;

type StreamToken = {
  piece: string;
  pauseMs: number;
};

/**
 * Splits a Markdown reply into BiDi- and delimiter-safe word chunks so
 * streaming word-by-word never flashes raw `**` asterisks, disconnects Arabic
 * letters, splits numeric/venue tokens like `HUL (H)`, or leaves an empty
 * bullet point on screen.
 */
function tokenizeStreamText(raw: string): StreamToken[] {
  const normalized = raw.replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];

  const lines = normalized.split("\n");
  const tokens: StreamToken[] = [];
  let pendingNewlines = "";

  const pushPiece = (rawPiece: string, needsSpaceBefore: boolean) => {
    const trimmedEnd = rawPiece.trimEnd();
    let pauseMs = 0;
    if (/[.؟?!:]$/.test(trimmedEnd)) {
      pauseMs = 55;
    } else if (/[،,;]$/.test(trimmedEnd)) {
      pauseMs = 28;
    }
    const prefix = pendingNewlines
      ? pendingNewlines
      : needsSpaceBefore
        ? " "
        : "";
    pendingNewlines = "";
    tokens.push({ piece: `${prefix}${rawPiece}`, pauseMs });
  };

  const inlineRe = /(\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`]+`|\S+)/g;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      if (tokens.length > 0 && pendingNewlines.length < 2) {
        pendingNewlines = "\n\n";
      }
      continue;
    }

    if (tokens.length > 0 && !pendingNewlines) {
      pendingNewlines = "\n";
    }

    let listPrefix = "";
    let body = line;
    const listMatch = line.match(/^((?:[*•●]|-)\s+|\d+[.)]\s+)(.*)$/);
    if (listMatch?.[1] && listMatch[2]) {
      listPrefix = listMatch[1];
      body = listMatch[2].trim();
    }

    const rawMatches = Array.from(body.matchAll(inlineRe), (m) => m[0]);
    const atomicUnits: string[] = [];

    for (let i = 0; i < rawMatches.length; i += 1) {
      const part = rawMatches[i]!;
      const next = rawMatches[i + 1];

      // Keep club + venue pairs like `HUL (H)` or `COV (A)` together in one beat
      if (
        next &&
        /^\([HA]\)[.,،؟?!]?$/.test(next) &&
        !part.startsWith("**") &&
        !part.startsWith("`")
      ) {
        atomicUnits.push(`${part} ${next}`);
        i += 1;
        continue;
      }

      if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
        const words = part.slice(2, -2).trim().split(/\s+/).filter(Boolean);
        for (const w of words) {
          atomicUnits.push(`**${w}**`);
        }
        continue;
      }

      if (
        part.startsWith("*") &&
        part.endsWith("*") &&
        !part.startsWith("**") &&
        part.length > 2
      ) {
        const words = part.slice(1, -1).trim().split(/\s+/).filter(Boolean);
        for (const w of words) {
          atomicUnits.push(`*${w}*`);
        }
        continue;
      }

      atomicUnits.push(part);
    }

    atomicUnits.forEach((unit, uIdx) => {
      const withList = uIdx === 0 && listPrefix ? `${listPrefix}${unit}` : unit;
      pushPiece(withList, uIdx > 0);
    });
  }

  return tokens;
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function buildQuestionSignature(
  questionId: string,
  params?: Record<string, string | number>
): string {
  const entries = Object.entries(params ?? {}).sort(([a], [b]) =>
    a.localeCompare(b)
  );
  return `${questionId}:${JSON.stringify(entries)}`;
}

type GuidedTurnPhase = "thinking" | "streaming" | "done" | "error";

type GuidedTurn = {
  id: string;
  signature: string;
  questionTextAr: string;
  questionTextEn: string;
  answer: AskGuidedAnswerPayload | null;
  phase: GuidedTurnPhase;
  streamTokens: StreamToken[];
  revealedCount: number;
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
  const [draftMode, setDraftMode] = useState<AskDraftMode>("auto");
  const [switchingDraftMode, setSwitchingDraftMode] = useState(false);
  const [activeCategory, setActiveCategory] = useState<CategoryTab>(
    initialBootstrap.manager ? "my_team" : "market"
  );
  const [turns, setTurns] = useState<GuidedTurn[]>([]);
  const [catalogOpen, setCatalogOpen] = useState<boolean>(true);
  const [fplDialogOpen, setFplDialogOpen] = useState(false);
  const [smartQuery, setSmartQuery] = useState("");

  // Interactive Picker Dialog State
  const [activePicker, setActivePicker] = useState<{
    kind: AskGuidedPickerKind;
    question: AskGuidedQuestionItem;
  } | null>(null);
  const [pickerSearch, setPickerSearch] = useState("");
  const [compareSelection, setCompareSelection] = useState<number[]>([]);
  const [evalSellPlayer, setEvalSellPlayer] =
    useState<AskGuidedPlayerOption | null>(null);
  const [evalStagedMoves, setEvalStagedMoves] = useState<
    Array<{ out: AskGuidedPlayerOption; inP: AskGuidedPlayerOption }>
  >([]);
  const [evalChipMode, setEvalChipMode] = useState<
    "none" | "wildcard" | "freehit"
  >("none");
  const [evalAddingStep, setEvalAddingStep] = useState<boolean>(true);
  const [scoutPos, setScoutPos] = useState<0 | 1 | 2 | 3 | 4>(0);
  const [scoutMaxPrice, setScoutMaxPrice] = useState<number>(0);
  const [scoutMetric, setScoutMetric] = useState<
    "horizon_xpts" | "gw_xpts" | "differential" | "value_per_million" | "defcon"
  >("horizon_xpts");
  const [starCatFilter, setStarCatFilter] = useState<
    "all" | AskExclusiveCategorySlug
  >("all");
  const [whatIfEvent, setWhatIfEvent] = useState<
    "goal" | "assist" | "clean_sheet" | "yellow_card" | "red_card"
  >("goal");
  const [whatIfTab, setWhatIfTab] = useState<"squad" | "rivals">("squad");

  const latestTurnRef = useRef<HTMLElement | null>(null);
  const catalogRef = useRef<HTMLElement | null>(null);
  const hydratedGuestRef = useRef(false);
  const activeTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(
    new Map()
  );
  const mountedRef = useRef(true);
  const prevLocaleRef = useRef<Locale>(locale);

  const manager: AskManagerBadge | null = bootstrap.manager;
  const hasConversation = turns.length > 0;

  const clearTurnTimer = useCallback((turnId: string) => {
    const existing = activeTimersRef.current.get(turnId);
    if (existing !== undefined) {
      clearTimeout(existing);
      activeTimersRef.current.delete(turnId);
    }
  }, []);

  const clearAllTimers = useCallback(() => {
    for (const timer of activeTimersRef.current.values()) {
      clearTimeout(timer);
    }
    activeTimersRef.current.clear();
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearAllTimers();
    };
  }, [clearAllTimers]);

  // If the user switches AR <-> EN mid-stream, immediately finish any active
  // typewriter turn cleanly so the new language renders in full without drift.
  useEffect(() => {
    if (prevLocaleRef.current === locale) return;
    prevLocaleRef.current = locale;
    clearAllTimers();
    setTurns((prev) =>
      prev.map((t) =>
        t.phase === "streaming" && t.answer
          ? { ...t, phase: "done", revealedCount: t.streamTokens.length }
          : t
      )
    );
  }, [clearAllTimers, locale]);

  const completeTurnImmediately = useCallback(
    (turnId: string) => {
      clearTurnTimer(turnId);
      setTurns((prev) =>
        prev.map((t) =>
          t.id === turnId && t.answer
            ? { ...t, phase: "done", revealedCount: t.streamTokens.length }
            : t
        )
      );
    },
    [clearTurnTimer]
  );

  const startStreamingTurn = useCallback(
    (turnId: string, tokens: StreamToken[]) => {
      if (!mountedRef.current) return;
      if (tokens.length === 0 || prefersReducedMotion()) {
        setTurns((prev) =>
          prev.map((t) =>
            t.id === turnId
              ? { ...t, phase: "done", revealedCount: tokens.length }
              : t
          )
        );
        return;
      }

      // Target ~0.95s–1.65s total streaming time regardless of answer length
      // so replies feel lively and natural without ever feeling slow.
      const baseStepMs = Math.max(
        18,
        Math.min(40, Math.round(1180 / Math.max(tokens.length, 1)))
      );

      let index = 0;
      const step = () => {
        if (!mountedRef.current) return;
        index += 1;
        const done = index >= tokens.length;

        setTurns((prev) =>
          prev.map((t) =>
            t.id === turnId
              ? {
                  ...t,
                  phase: done ? "done" : "streaming",
                  revealedCount: index,
                }
              : t
          )
        );

        if (done) {
          activeTimersRef.current.delete(turnId);
          return;
        }

        const currentToken = tokens[index - 1];
        const delay = baseStepMs + (currentToken?.pauseMs ?? 0);
        const handle = setTimeout(step, delay);
        activeTimersRef.current.set(turnId, handle);
      };

      const initialHandle = setTimeout(step, 30);
      activeTimersRef.current.set(turnId, initialHandle);
    },
    []
  );

  const reloadBootstrap = useCallback(
    async (
      fplIdOverride?: number | null,
      nextDraftMode?: AskDraftMode
    ): Promise<boolean> => {
      try {
        const effectiveDraftMode = nextDraftMode ?? draftMode;
        const qs = new URLSearchParams({ locale });
        if (typeof fplIdOverride === "number" && fplIdOverride > 0) {
          qs.set("fplId", String(fplIdOverride));
        }
        if (effectiveDraftMode !== "auto") {
          qs.set("draftMode", effectiveDraftMode);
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
    [locale, draftMode]
  );

  const handleSelectDraftMode = useCallback(
    async (nextMode: "draft" | "official") => {
      if (!manager?.hasPlannerDraft || switchingDraftMode) return;
      const currentMode = manager.squadMode === "draft" ? "draft" : "official";
      if (currentMode === nextMode) return;
      setSwitchingDraftMode(true);
      setDraftMode(nextMode);
      await reloadBootstrap(manager.managerId, nextMode);
      setSwitchingDraftMode(false);
    },
    [manager, switchingDraftMode, reloadBootstrap]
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
      setDraftMode("auto");
      const ok = await reloadBootstrap(managerId, "auto");
      if (ok) {
        setActivePicker(null);
      }
      return ok;
    },
    [reloadBootstrap]
  );

  const handleClearGuestManager = useCallback(async () => {
    clearGuestManagerIdStorage();
    setDraftMode("auto");
    await reloadBootstrap(null, "auto");
  }, [reloadBootstrap]);

  const handleResetConversation = useCallback(() => {
    clearAllTimers();
    setTurns([]);
    setActivePicker(null);
    setCatalogOpen(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [clearAllTimers]);

  const executeQuestion = useCallback(
    async (payload: {
      questionId: string;
      labelAr: string;
      labelEn: string;
      params?: Record<string, string | number>;
      preserveLabel?: boolean;
    }) => {
      const turnId = `t_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const signature = buildQuestionSignature(
        payload.questionId,
        payload.params
      );
      const startedAt = performance.now();
      clearAllTimers();
      setActivePicker(null);
      setPickerSearch("");
      setSmartQuery("");
      setCompareSelection([]);
      setEvalSellPlayer(null);
      setEvalStagedMoves([]);
      setEvalChipMode("none");
      setEvalAddingStep(true);
      setCatalogOpen(false);

      setTurns((prev) => [
        // Finish any prior streaming turn cleanly before appending the new one
        ...prev.map((t) =>
          t.phase === "streaming" && t.answer
            ? { ...t, phase: "done" as const, revealedCount: t.streamTokens.length }
            : t
        ),
        {
          id: turnId,
          signature,
          questionTextAr: payload.labelAr,
          questionTextEn: payload.labelEn,
          answer: null,
          phase: "thinking",
          streamTokens: [],
          revealedCount: 0,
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
        trackEvent("ask_doctor_submit", {
          mode: "guided",
          questionId: payload.questionId,
          locale,
        });
        const res = await fetch("/api/ask/guided", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            questionId: payload.questionId,
            params: payload.params ?? {},
            locale,
            fplManagerId: manager?.managerId ?? null,
            draftMode,
          }),
        });

        if (!res.ok) {
          throw new Error("guided_request_failed");
        }

        const data = (await res.json()) as AskGuidedAnswerPayload;
        const activeLocaleText =
          locale === "ar" ? data.answerAr : data.answerEn;
        const tokens = tokenizeStreamText(activeLocaleText);
        const reduceMotion = prefersReducedMotion();
        const elapsed = performance.now() - startedAt;
        const waitMs = reduceMotion
          ? 0
          : Math.max(0, MIN_THINKING_MS - elapsed);

        const beginReveal = () => {
          if (!mountedRef.current) return;
          setTurns((prev) =>
            prev.map((t) =>
              t.id === turnId
                ? {
                    ...t,
                    questionTextAr: payload.preserveLabel
                      ? t.questionTextAr
                      : data.questionTextAr || t.questionTextAr,
                    questionTextEn: payload.preserveLabel
                      ? t.questionTextEn
                      : data.questionTextEn || t.questionTextEn,
                    answer: data,
                    phase:
                      reduceMotion || tokens.length === 0
                        ? "done"
                        : "streaming",
                    streamTokens: tokens,
                    revealedCount:
                      reduceMotion || tokens.length === 0 ? tokens.length : 0,
                  }
                : t
            )
          );

          if (!reduceMotion && tokens.length > 0) {
            startStreamingTurn(turnId, tokens);
          }
        };

        if (waitMs > 0) {
          const thinkHandle = setTimeout(() => {
            activeTimersRef.current.delete(turnId);
            beginReveal();
          }, waitMs);
          activeTimersRef.current.set(turnId, thinkHandle);
        } else {
          beginReveal();
        }
      } catch {
        if (!mountedRef.current) return;
        setTurns((prev) =>
          prev.map((t) => (t.id === turnId ? { ...t, phase: "error" } : t))
        );
      }
    },
    [clearAllTimers, draftMode, locale, manager?.managerId, startStreamingTurn]
  );

  const openPickerModal = useCallback(
    (kind: AskGuidedPickerKind, question: AskGuidedQuestionItem) => {
      setPickerSearch("");
      setCompareSelection([]);
      setEvalSellPlayer(null);
      setEvalStagedMoves([]);
      setEvalChipMode("none");
      setEvalAddingStep(true);
      setStarCatFilter("all");
      setWhatIfEvent("goal");
      setWhatIfTab("squad");
      setActivePicker({ kind, question });
    },
    []
  );

  const handleQuestionTap = useCallback(
    (q: AskGuidedQuestionItem) => {
      if (q.pickerKind) {
        openPickerModal(q.pickerKind, q);
        return;
      }
      void executeQuestion({
        questionId: q.id,
        labelAr: q.labelAr,
        labelEn: q.labelEn,
        params: q.params,
        preserveLabel: Boolean(q.signalKey),
      });
    },
    [executeQuestion, openPickerModal]
  );

  const handleFollowUpTap = useCallback(
    (f: AskGuidedFollowUpAction) => {
      if (f.pickerKind) {
        openPickerModal(f.pickerKind, {
          id: f.questionId,
          category: "my_team",
          labelAr: f.labelAr,
          labelEn: f.labelEn,
          pickerKind: f.pickerKind,
          params: f.params,
        });
        return;
      }
      void executeQuestion({
        questionId: f.questionId,
        labelAr: f.labelAr,
        labelEn: f.labelEn,
        params: f.params,
      });
    },
    [executeQuestion, openPickerModal]
  );

  const askedSignatures = useMemo(
    () => new Set(turns.map((t) => t.signature)),
    [turns]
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

  // Avoid duplicating any featured diagnostic signal card directly below in the
  // empty-state directory; once the user starts chatting, reveal all items cleanly.
  const directoryQuestions = useMemo(() => {
    if (hasConversation) return guided.questions;
    const featuredSignalKeys = new Set(
      guided.featured
        .map((f) => f.signalKey)
        .filter((k): k is string => Boolean(k))
    );
    const featuredUrgentIds = new Set(
      guided.featured
        .filter((f) => f.urgent && !f.signalKey)
        .map((f) => f.id)
    );
    return guided.questions.filter((q) => {
      if (q.signalKey && featuredSignalKeys.has(q.signalKey)) return false;
      if (q.urgent && !q.signalKey && featuredUrgentIds.has(q.id)) return false;
      return true;
    });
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

  const clubSearchByShort = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of guided.plClubs) {
      map.set(
        c.shortName.toUpperCase(),
        c.searchText ?? normalizeSearchToken(`${c.shortName} ${c.name}`)
      );
    }
    return map;
  }, [guided.plClubs]);

  const playerMatches = useCallback(
    (p: AskGuidedPlayerOption, query: string): boolean => {
      const base =
        p.searchText ?? normalizeSearchToken(`${p.webName} ${p.teamShort}`);
      const clubExtra = clubSearchByShort.get(p.teamShort.toUpperCase()) ?? "";
      return matchesNormalizedQuery(`${base} ${clubExtra}`, query);
    },
    [clubSearchByShort]
  );

  const filteredComparePool = useMemo(() => {
    const q = pickerSearch.trim();
    if (!q) return guided.topPlayersPool.slice(0, 36);
    return guided.topPlayersPool
      .filter((p) => playerMatches(p, q))
      .slice(0, 36);
  }, [guided.topPlayersPool, pickerSearch, playerMatches]);

  const filteredSinglePlayerPool = useMemo(() => {
    const q = pickerSearch.trim();
    if (!q) return guided.topPlayersPool.slice(0, 40);
    return guided.topPlayersPool
      .filter((p) => playerMatches(p, q))
      .slice(0, 40);
  }, [guided.topPlayersPool, pickerSearch, playerMatches]);

  const filteredWhatIfPool = useMemo(() => {
    const squadSource =
      guided.liveSquadPlayers && guided.liveSquadPlayers.length > 0
        ? guided.liveSquadPlayers
        : guided.mySquadPlayers;
    const base = whatIfTab === "squad" ? squadSource : guided.topPlayersPool;
    const statusRank = (status: AskGuidedPlayerOption["liveFixtureStatus"]) =>
      status === "live" ? 0 : status === "upcoming" ? 1 : status === "finished" ? 2 : 1;
    const sorted =
      bootstrap.gwPhase === "live"
        ? [...base].sort(
            (a, b) =>
              statusRank(a.liveFixtureStatus) - statusRank(b.liveFixtureStatus)
          )
        : base;
    const q = pickerSearch.trim();
    if (!q) return sorted.slice(0, 36);
    return sorted.filter((p) => playerMatches(p, q)).slice(0, 36);
  }, [
    bootstrap.gwPhase,
    guided.liveSquadPlayers,
    guided.mySquadPlayers,
    guided.topPlayersPool,
    pickerSearch,
    playerMatches,
    whatIfTab,
  ]);

  const filteredClubPool = useMemo(() => {
    const q = pickerSearch.trim();
    if (!q) return guided.plClubs;
    return guided.plClubs.filter((c) =>
      matchesNormalizedQuery(
        c.searchText ?? normalizeSearchToken(`${c.shortName} ${c.name}`),
        q
      )
    );
  }, [guided.plClubs, pickerSearch]);

  const filteredBuyTargetPool = useMemo(() => {
    const q = pickerSearch.trim();
    return guided.topPlayersPool
      .filter((p) => {
        if (p.isOwned) return false;
        if (!q) return true;
        return playerMatches(p, q);
      })
      .slice(0, 36);
  }, [guided.topPlayersPool, pickerSearch, playerMatches]);

  const evalStagedOutIds = useMemo(
    () => new Set(evalStagedMoves.map((m) => m.out.id)),
    [evalStagedMoves]
  );

  const evalStagedInIds = useMemo(
    () => new Set(evalStagedMoves.map((m) => m.inP.id)),
    [evalStagedMoves]
  );

  const evalRemainingSquad = useMemo(
    () => guided.mySquadPlayers.filter((p) => !evalStagedOutIds.has(p.id)),
    [evalStagedOutIds, guided.mySquadPlayers]
  );

  const evalLiveBankTenths = useMemo(() => {
    let bank = manager?.bankTenths ?? 0;
    for (const m of evalStagedMoves) {
      bank += (m.out.sellingPriceTenths ?? m.out.priceTenths) - m.inP.priceTenths;
    }
    return bank;
  }, [evalStagedMoves, manager?.bankTenths]);

  const evalLiveClubViolation = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of evalRemainingSquad) {
      const k = p.teamShort.toUpperCase();
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    for (const m of evalStagedMoves) {
      const k = m.inP.teamShort.toUpperCase();
      const next = (counts.get(k) ?? 0) + 1;
      counts.set(k, next);
      if (next > 3) return k;
    }
    return null;
  }, [evalRemainingSquad, evalStagedMoves]);

  const evalLiveHitCost = useMemo(() => {
    if (evalChipMode !== "none") return 0;
    const ft = manager?.freeTransfers ?? 1;
    return Math.max(0, evalStagedMoves.length - ft) * 4;
  }, [evalChipMode, evalStagedMoves.length, manager?.freeTransfers]);

  const evalAvailableBudgetTenths = useMemo(() => {
    if (!evalSellPlayer) return evalLiveBankTenths;
    const sellPrice =
      evalSellPlayer.sellingPriceTenths ?? evalSellPlayer.priceTenths;
    return evalLiveBankTenths + sellPrice;
  }, [evalLiveBankTenths, evalSellPlayer]);

  const filteredEvalIncomingPool = useMemo(() => {
    if (!evalSellPlayer) return [];
    const q = pickerSearch.trim();
    return guided.topPlayersPool
      .filter((p) => {
        if (p.positionId !== evalSellPlayer.positionId) return false;
        if (p.id === evalSellPlayer.id) return false;
        if (p.isOwned && !evalStagedOutIds.has(p.id)) return false;
        if (evalStagedInIds.has(p.id)) return false;
        if (!q) return true;
        return playerMatches(p, q);
      })
      .sort((a, b) => {
        const aAff = a.priceTenths <= evalAvailableBudgetTenths ? 1 : 0;
        const bAff = b.priceTenths <= evalAvailableBudgetTenths ? 1 : 0;
        return bAff - aAff;
      })
      .slice(0, 40);
  }, [
    evalAvailableBudgetTenths,
    evalSellPlayer,
    evalStagedInIds,
    evalStagedOutIds,
    guided.topPlayersPool,
    pickerSearch,
    playerMatches,
  ]);

  const filteredExclusiveStars = useMemo(() => {
    const q = pickerSearch.trim();
    return guided.exclusiveStars.filter((s) => {
      if (starCatFilter !== "all" && s.categorySlug !== starCatFilter) {
        return false;
      }
      if (!q) return true;
      return matchesNormalizedQuery(
        normalizeSearchToken(`${s.nameAr} ${s.nameEn} ${s.slug}`),
        q
      );
    });
  }, [guided.exclusiveStars, pickerSearch, starCatFilter]);

  const smartResults = useMemo(() => {
    const q = smartQuery.trim();
    if (!q) return null;
    const questions = guided.questions
      .filter((item) =>
        matchesNormalizedQuery(
          normalizeSearchToken(
            `${item.labelAr} ${item.labelEn} ${item.subtitleAr ?? ""} ${item.subtitleEn ?? ""}`
          ),
          q
        )
      )
      .slice(0, 4);
    const players = guided.topPlayersPool
      .filter((p) => playerMatches(p, q))
      .slice(0, 6);
    const clubs = guided.plClubs
      .filter((c) =>
        matchesNormalizedQuery(
          c.searchText ?? normalizeSearchToken(`${c.shortName} ${c.name}`),
          q
        )
      )
      .slice(0, 4);
    const stars = guided.exclusiveStars
      .filter((s) =>
        matchesNormalizedQuery(
          normalizeSearchToken(`${s.nameAr} ${s.nameEn} ${s.slug}`),
          q
        )
      )
      .slice(0, 4);
    return {
      questions,
      players,
      clubs,
      stars,
      total:
        questions.length + players.length + clubs.length + stars.length,
    };
  }, [
    guided.exclusiveStars,
    guided.plClubs,
    guided.questions,
    guided.topPlayersPool,
    playerMatches,
    smartQuery,
  ]);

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
      case "evaluate_transfer":
        return evalSellPlayer
          ? format(pCopy.evalTransferStep2Title, {
              player: evalSellPlayer.webName,
            })
          : pCopy.evalMultiTitle;
      case "buy_target_player":
        return pCopy.buyTargetTitle;
      case "start_vs_bench":
        return format(pCopy.startBenchTitle, { gw: bootstrap.gwId });
      case "scout_filter":
        return pCopy.scoutFilterTitle;
      case "compare_two_players":
        return pCopy.compareTitle;
      case "single_player":
        return pCopy.singlePlayerTitle;
      case "live_what_if_player":
        return pCopy.whatIfTitle;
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
  }, [activePicker, bootstrap.gwId, evalSellPlayer, gCopy.pickers]);

  const renderDirectoryRow = (
    q: AskGuidedQuestionItem,
    idx: number,
    total: number
  ) => {
    const label = locale === "ar" ? q.labelAr : q.labelEn;
    const sub = locale === "ar" ? q.subtitleAr : q.subtitleEn;
    const lastRowStart = total - (total % 2 === 0 ? 2 : 1);
    const hasBottomBorder = idx < lastRowStart;
    const isStartColumn = idx % 2 === 0;

    return (
      <button
        key={`${q.id}-${q.urgent ? "u" : "n"}-${idx}`}
        type="button"
        onClick={() => handleQuestionTap(q)}
        className={cn(
          "group flex w-full items-center justify-between gap-3 px-4 py-3 text-start transition-colors hover:bg-canvas/75 active:bg-canvas",
          hasBottomBorder ? "sm:border-b sm:border-border/60" : "",
          isStartColumn ? "sm:border-e sm:border-border/60" : ""
        )}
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
          <div className="mx-auto max-w-4xl">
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

            {/* Slim Team Context Strip */}
            {manager ? (
              <div className="mt-2.5 space-y-1.5">
                <div className="rounded-xl border border-white/14 bg-white/8 px-3 py-2 text-xs text-white/95">
                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
                    <div className="order-1 flex min-w-0 flex-1 items-center gap-2 sm:flex-none">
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
                    </div>

                    <div className="order-3 w-full sm:order-2 sm:me-auto sm:w-auto">
                      <div className="inline-flex items-center gap-1 whitespace-nowrap rounded-md bg-white/10 px-2 py-0.5 text-micro font-bold text-pitch tabular-nums">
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
                      className="order-2 inline-flex h-7 shrink-0 cursor-pointer items-center whitespace-nowrap rounded-lg bg-white/10 px-2.5 text-micro font-bold text-pitch transition-colors hover:bg-white/18 active:scale-[0.98] sm:order-3"
                    >
                      {askCopy.teamBarChange}
                    </button>
                  </div>

                  {manager.hasPlannerDraft ? (
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2">
                      <span className="text-micro font-semibold text-white/70">
                        {askCopy.teamBarModeLabel}
                      </span>
                      <div
                        role="group"
                        aria-label={askCopy.teamBarModeLabel}
                        className="inline-flex items-center rounded-full border border-white/15 bg-navy-deep/45 p-0.5"
                      >
                        <button
                          type="button"
                          disabled={switchingDraftMode}
                          aria-pressed={manager.squadMode !== "draft"}
                          onClick={() => void handleSelectDraftMode("official")}
                          className={cn(
                            "inline-flex h-6 cursor-pointer items-center whitespace-nowrap rounded-full px-2.5 text-micro font-extrabold transition-all disabled:opacity-60",
                            manager.squadMode !== "draft"
                              ? "bg-pitch text-navy-deep shadow-xs"
                              : "text-white/80 hover:text-white"
                          )}
                        >
                          {askCopy.teamBarModeOfficial}
                        </button>
                        <button
                          type="button"
                          disabled={switchingDraftMode}
                          aria-pressed={manager.squadMode === "draft"}
                          title={format(askCopy.teamBarDraftSwitchToDraft, {
                            name: manager.activeDraftName ?? "",
                          })}
                          onClick={() => void handleSelectDraftMode("draft")}
                          className={cn(
                            "inline-flex h-6 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full px-2.5 text-micro font-extrabold transition-all disabled:opacity-60",
                            manager.squadMode === "draft"
                              ? "bg-pitch text-navy-deep shadow-xs"
                              : "text-white/80 hover:text-white"
                          )}
                        >
                          <SlidersHorizontal
                            aria-hidden="true"
                            className="size-3 shrink-0"
                          />
                          <span>{askCopy.teamBarModeDraft}</span>
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>

                {bootstrap.gwPhase === "pre_deadline" &&
                manager.squadMode !== "draft" ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-micro text-white/75">
                    <span className="min-w-0 flex-1 leading-snug">
                      {askCopy.teamBarPreDeadlineHint}
                    </span>
                    <Link
                      href={localePath(locale, "/planner")}
                      className="shrink-0 whitespace-nowrap font-extrabold text-pitch hover:underline"
                    >
                      {askCopy.teamBarPreDeadlineCta}
                    </Link>
                  </div>
                ) : null}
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

      {/* Main Centered Broadcast Workspace — Sized to leave balanced ad gutters */}
      <Container className="mt-4">
        <div className="mx-auto w-full max-w-4xl space-y-4">
          {/* Instant $0-AI Bilingual Smart Command Search (Questions · Players · Clubs · Stars) */}
          <div className="ask-card-surface overflow-hidden rounded-2xl">
            <div className="relative flex items-center">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute start-3.5 top-1/2 size-4 -translate-y-1/2 text-pitch-strong"
              />
              <Input
                value={smartQuery}
                onChange={(e) => setSmartQuery(e.target.value)}
                onKeyDown={(e) => {
                  // i18n-exempt: DOM KeyboardEvent.key identifier
                  if (e.key === "Escape") setSmartQuery("");
                }}
                placeholder={gCopy.smartSearchPlaceholder}
                aria-label={gCopy.smartSearchPlaceholder}
                className="h-11 border-0 bg-transparent ps-10 pe-10 text-sm font-semibold text-navy shadow-none placeholder:text-muted-foreground/80 focus-visible:ring-0"
              />
              {smartQuery.trim().length > 0 ? (
                <button
                  type="button"
                  onClick={() => setSmartQuery("")}
                  aria-label={gCopy.smartSearchClear}
                  className="absolute end-2.5 top-1/2 inline-flex size-7 -translate-y-1/2 items-center justify-center rounded-full bg-canvas text-muted-foreground transition-colors hover:bg-navy/10 hover:text-navy"
                >
                  <X aria-hidden="true" className="size-3.5" />
                </button>
              ) : null}
            </div>

            {smartResults ? (
              <div className="ask-thin-scroll max-h-96 divide-y divide-border/70 overflow-y-auto border-t border-border/70 bg-white">
                {smartResults.total === 0 ? (
                  <p className="px-4 py-5 text-center text-xs font-semibold text-muted-foreground">
                    {gCopy.smartSearchEmpty}
                  </p>
                ) : (
                  <>
                    {smartResults.questions.length > 0 ? (
                      <div>
                        <p className="bg-canvas/75 px-4 py-1.5 text-micro font-extrabold text-muted-foreground">
                          {gCopy.smartSearchQuestionsGroup}
                        </p>
                        <div className="divide-y divide-border/50">
                          {smartResults.questions.map((q, qIdx) => (
                            <button
                              key={`sq-${q.id}-${qIdx}`}
                              type="button"
                              onClick={() => {
                                setSmartQuery("");
                                handleQuestionTap(q);
                              }}
                              className="group flex w-full items-center justify-between gap-3 px-4 py-2.5 text-start transition-colors hover:bg-canvas/75"
                            >
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-xs font-extrabold text-navy sm:text-sm">
                                  {locale === "ar" ? q.labelAr : q.labelEn}
                                </p>
                                {(locale === "ar"
                                  ? q.subtitleAr
                                  : q.subtitleEn) ? (
                                  <p className="truncate text-micro text-muted-foreground">
                                    {locale === "ar"
                                      ? q.subtitleAr
                                      : q.subtitleEn}
                                  </p>
                                ) : null}
                              </div>
                              <ChevronRight
                                aria-hidden="true"
                                className="size-4 shrink-0 text-pitch-strong transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
                              />
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : null}

                    {smartResults.players.length > 0 ? (
                      <div>
                        <p className="bg-canvas/75 px-4 py-1.5 text-micro font-extrabold text-muted-foreground">
                          {gCopy.smartSearchPlayersGroup}
                        </p>
                        <div className="divide-y divide-border/50">
                          {smartResults.players.map((p) => (
                            <div
                              key={`sp-${p.id}`}
                              className="flex items-center justify-between gap-2 px-3.5 py-2 hover:bg-canvas/60"
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  void executeQuestion({
                                    questionId: "player_dossier",
                                    labelAr: format(
                                      getDictionary("ar").ask.guided.verdicts
                                        .fuPlayerDossier,
                                      { player: p.webName }
                                    ),
                                    labelEn: format(
                                      getDictionary("en").ask.guided.verdicts
                                        .fuPlayerDossier,
                                      { player: p.webName }
                                    ),
                                    params: { playerId: p.id },
                                  })
                                }
                                className="flex min-w-0 flex-1 items-center gap-2.5 text-start"
                              >
                                <TeamBadge
                                  code={p.teamCode}
                                  shortName={p.teamShort}
                                  className="size-5 shrink-0"
                                />
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <p className="truncate text-xs font-extrabold text-navy sm:text-sm">
                                      <bdi dir="ltr">{p.webName}</bdi>
                                    </p>
                                    {p.isOwned ? (
                                      <span className="shrink-0 rounded-full bg-pitch-soft px-1.5 py-0.5 text-micro font-bold text-pitch-strong">
                                        {gCopy.personalizedTag}
                                      </span>
                                    ) : null}
                                  </div>
                                  <p className="truncate text-micro font-semibold text-muted-foreground tabular-nums">
                                    <bdi dir="ltr">
                                      {p.teamShort} · {formatBank(p.priceTenths)}{" "}
                                      · {p.ownershipPct.toFixed(1)}%
                                    </bdi>
                                  </p>
                                </div>
                              </button>

                              <div className="flex shrink-0 items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    void executeQuestion({
                                      questionId: "player_dossier",
                                      labelAr: format(
                                        getDictionary("ar").ask.guided.verdicts
                                          .fuPlayerDossier,
                                        { player: p.webName }
                                      ),
                                      labelEn: format(
                                        getDictionary("en").ask.guided.verdicts
                                          .fuPlayerDossier,
                                        { player: p.webName }
                                      ),
                                      params: { playerId: p.id },
                                    })
                                  }
                                  className="h-7 whitespace-nowrap rounded-lg bg-navy px-2.5 text-micro font-extrabold text-white transition-colors hover:bg-navy-deep"
                                >
                                  {gCopy.smartSearchActionDossier}
                                </button>
                                {manager ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void executeQuestion(
                                        p.isOwned
                                          ? {
                                              questionId: "replace_my_player",
                                              labelAr: format(
                                                getDictionary("ar").ask.guided
                                                  .questions.urgentReplaceLabel,
                                                { player: p.webName }
                                              ),
                                              labelEn: format(
                                                getDictionary("en").ask.guided
                                                  .questions.urgentReplaceLabel,
                                                { player: p.webName }
                                              ),
                                              params: { playerId: p.id },
                                            }
                                          : {
                                              questionId: "buy_player_route",
                                              labelAr: format(
                                                getDictionary("ar").ask.guided
                                                  .questions
                                                  .sigMissingStarLabel,
                                                { star: p.webName }
                                              ),
                                              labelEn: format(
                                                getDictionary("en").ask.guided
                                                  .questions
                                                  .sigMissingStarLabel,
                                                { star: p.webName }
                                              ),
                                              params: { playerId: p.id },
                                            }
                                      )
                                    }
                                    className="h-7 whitespace-nowrap rounded-lg bg-pitch-soft px-2.5 text-micro font-extrabold text-pitch-strong transition-colors hover:bg-pitch/25"
                                  >
                                    {p.isOwned
                                      ? gCopy.smartSearchActionReplace
                                      : gCopy.smartSearchActionBuy}
                                  </button>
                                ) : null}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : null}

                    {smartResults.clubs.length > 0 ? (
                      <div>
                        <p className="bg-canvas/75 px-4 py-1.5 text-micro font-extrabold text-muted-foreground">
                          {gCopy.smartSearchClubsGroup}
                        </p>
                        <div className="grid grid-cols-2 divide-y divide-border/50">
                          {smartResults.clubs.map((club) => (
                            <button
                              key={`sc-${club.id}`}
                              type="button"
                              onClick={() =>
                                void executeQuestion({
                                  questionId: "club_dossier",
                                  labelAr: `${getDictionary("ar").ask.guided.questions.clubDossierLabel} · ${club.name}`,
                                  labelEn: `${getDictionary("en").ask.guided.questions.clubDossierLabel} · ${club.name}`,
                                  params: { club: club.shortName },
                                })
                              }
                              className="flex items-center gap-2.5 px-3.5 py-2 text-start transition-colors hover:bg-canvas/75"
                            >
                              <TeamBadge
                                code={club.code}
                                shortName={club.shortName}
                                className="size-5 shrink-0"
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
                      </div>
                    ) : null}

                    {smartResults.stars.length > 0 ? (
                      <div>
                        <p className="bg-canvas/75 px-4 py-1.5 text-micro font-extrabold text-muted-foreground">
                          {gCopy.smartSearchStarsGroup}
                        </p>
                        <div className="divide-y divide-border/50">
                          {smartResults.stars.map((star) => {
                            const displayName =
                              locale === "ar" ? star.nameAr : star.nameEn;
                            return (
                              <button
                                key={`ss-${star.slug}`}
                                type="button"
                                onClick={() =>
                                  void executeQuestion({
                                    questionId: "exclusive_star_lookup",
                                    labelAr: star.nameAr,
                                    labelEn: star.nameEn,
                                    params: { slug: star.slug },
                                  })
                                }
                                className="flex w-full items-center justify-between gap-2.5 px-3.5 py-2 text-start transition-colors hover:bg-canvas/75"
                              >
                                <div className="flex min-w-0 items-center gap-2">
                                  <ExclusiveStarAvatar
                                    photoUrl={star.photoUrl}
                                    avatarKey={star.avatarKey}
                                    alt={displayName}
                                    shape="circle"
                                    className="size-7 shrink-0"
                                  />
                                  <span className="truncate text-xs font-extrabold text-navy">
                                    {displayName}
                                  </span>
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
                    ) : null}
                  </>
                )}
              </div>
            ) : null}
          </div>

          {/* Active Conversation Thread */}
          {hasConversation ? (
            <section className="space-y-6">
              {turns.map((turn, turnIdx) => {
                const isLatest = turnIdx === turns.length - 1;
                const qText =
                  locale === "ar" ? turn.questionTextAr : turn.questionTextEn;
                const fullAnswerText = turn.answer
                  ? locale === "ar"
                    ? turn.answer.answerAr
                    : turn.answer.answerEn
                  : "";
                const isStreamingTurn = turn.phase === "streaming";
                const displayedAnswerText = isStreamingTurn
                  ? turn.streamTokens
                      .slice(0, turn.revealedCount)
                      .map((tok) => tok.piece)
                      .join("")
                  : fullAnswerText;
                const showRichCards =
                  turn.phase === "done" && Boolean(turn.answer);

                return (
                  <article
                    key={turn.id}
                    ref={isLatest ? latestTurnRef : undefined}
                    className={cn(
                      "scroll-mt-24 space-y-4",
                      turnIdx > 0 ? "border-t border-border/75 pt-6" : ""
                    )}
                  >
                    {/* User Speaker Turn — Unmistakably YOU with Real Account Avatar */}
                    <div className="flex flex-col items-end gap-1.5">
                      <div className="flex items-center gap-2 px-1">
                        <span className="text-xs font-bold text-muted-foreground">
                          {gCopy.speakerYou}
                        </span>
                        {bootstrap.user ? (
                          <UserAvatar
                            image={bootstrap.user.image}
                            name={bootstrap.user.name}
                            email={bootstrap.user.email ?? undefined}
                            className="size-6 bg-navy text-micro ring-2 ring-white shadow-2xs"
                          />
                        ) : (
                          <span className="inline-flex size-6 items-center justify-center rounded-full bg-navy/12 text-navy ring-2 ring-white">
                            <User aria-hidden="true" className="size-3.5" />
                          </span>
                        )}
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

                      {turn.phase === "thinking" ? (
                        <div
                          role="status"
                          aria-live="polite"
                          className="ask-card-surface inline-flex items-center gap-1.5 rounded-2xl rounded-ss-sm border-s-4 border-s-pitch-strong px-4 py-3.5"
                        >
                          <span aria-hidden="true" className="ask-typing-dot" />
                          <span aria-hidden="true" className="ask-typing-dot" />
                          <span aria-hidden="true" className="ask-typing-dot" />
                          <span className="sr-only">{gCopy.typingAnswer}</span>
                        </div>
                      ) : turn.phase === "error" || !turn.answer ? (
                        <div className="rounded-2xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-xs font-bold text-destructive">
                          {gCopy.errorAnswer}
                        </div>
                      ) : (
                        <>
                          {/* Doctor Verdict Prose (Progressive Word-by-Word Reveal; tap to finish instantly) */}
                          <div
                            onClick={
                              isStreamingTurn
                                ? () => completeTurnImmediately(turn.id)
                                : undefined
                            }
                            className={cn(
                              "ask-card-surface rounded-2xl rounded-ss-sm border-s-4 border-s-pitch-strong px-4 py-3",
                              isStreamingTurn ? "cursor-pointer" : ""
                            )}
                          >
                            {displayedAnswerText ? (
                              <AskMarkdown
                                content={displayedAnswerText}
                                locale={locale}
                                isStreaming={isStreamingTurn}
                                showCursor={isStreamingTurn}
                                className="text-sm leading-relaxed text-slate-800 sm:text-sm sm:leading-relaxed"
                              />
                            ) : (
                              <div className="inline-flex items-center gap-1.5 py-1">
                                <span
                                  aria-hidden="true"
                                  className="ask-typing-dot"
                                />
                                <span
                                  aria-hidden="true"
                                  className="ask-typing-dot"
                                />
                                <span
                                  aria-hidden="true"
                                  className="ask-typing-dot"
                                />
                              </div>
                            )}
                          </div>

                          {/* Full-Width Verified Broadcast Cards (Choreographed after prose finishes) */}
                          {showRichCards && turn.answer
                            ? turn.answer.blocks.map((block, idx) => (
                                <AskUiBlockView
                                  key={`${turn.id}-blk-${idx}`}
                                  block={block}
                                  locale={locale}
                                  onApplyManagerId={handleApplyManagerId}
                                />
                              ))
                            : null}

                          {/* Clean Uniform Follow-Up Suggestions (Latest Turn Only, In-Session Deduplicated) */}
                          {showRichCards &&
                          isLatest &&
                          turn.answer &&
                          turn.answer.followUps.length > 0 ? (() => {
                            const visibleFollowUps = turn.answer.followUps.filter(
                              (f) =>
                                Boolean(f.pickerKind) ||
                                !askedSignatures.has(
                                  buildQuestionSignature(f.questionId, f.params)
                                )
                            );
                            if (visibleFollowUps.length === 0) return null;
                            return (
                              <div className="ask-card-surface ask-followup-enter overflow-hidden rounded-2xl">
                                <div className="border-b border-border/70 bg-canvas/80 px-4 py-2">
                                  <p className="text-micro font-extrabold text-muted-foreground">
                                    {gCopy.followUpsTitle}
                                  </p>
                                </div>
                                <div className="grid grid-cols-1 divide-y divide-border/60 sm:grid-cols-2 sm:divide-y-0">
                                  {visibleFollowUps.map((f, fIdx) => {
                                    const fuTotal = visibleFollowUps.length;
                                    const fuLastRowStart =
                                      fuTotal - (fuTotal % 2 === 0 ? 2 : 1);
                                    return (
                                      <button
                                        key={`${turn.id}-fu-${fIdx}`}
                                        type="button"
                                        onClick={() => handleFollowUpTap(f)}
                                        className={cn(
                                          "group flex w-full items-center justify-between gap-3 px-4 py-2.5 text-start text-xs font-extrabold text-navy transition-colors hover:bg-canvas/75 active:bg-canvas",
                                          fIdx < fuLastRowStart
                                            ? "sm:border-b sm:border-border/60"
                                            : "",
                                          fIdx % 2 === 0
                                            ? "sm:border-e sm:border-border/60"
                                            : ""
                                        )}
                                      >
                                        <span className="min-w-0 truncate">
                                          {locale === "ar"
                                            ? f.labelAr
                                            : f.labelEn}
                                        </span>
                                        <ChevronRight
                                          aria-hidden="true"
                                          className="size-4 shrink-0 text-pitch-strong transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
                                        />
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          })() : null}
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
            <section className="space-y-2.5">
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
                        "group flex items-center justify-between gap-3 rounded-2xl border px-3.5 py-3 text-start transition-all duration-150 hover:-translate-y-0.5 active:translate-y-0",
                        q.urgent
                          ? "border-destructive/35 border-s-4 border-s-destructive bg-destructive/4 hover:border-destructive/60"
                          : "ask-starter-chip"
                      )}
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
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

          {/* Categorized Question Directory — Single-Row Tabs + Clean 2-Column Matrix */}
          {catalogOpen ? (
            <section
              ref={catalogRef}
              className="ask-card-surface scroll-mt-24 overflow-hidden rounded-2xl"
            >
              <div className="border-b border-border/75 bg-canvas/55 px-3.5 pt-3.5 pb-3 sm:px-4">
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <h2 className="font-sans text-sm font-extrabold text-navy sm:text-base">
                    {gCopy.browseHeading}
                  </h2>
                  <span className="rounded-full bg-white px-2.5 py-0.5 text-micro font-bold text-muted-foreground ring-1 ring-border/75 tabular-nums">
                    {format(gCopy.questionsCount, {
                      count: visibleQuestions.length,
                    })}
                  </span>
                </div>

                {/* Unified Single-Row Broadcast Category Bar (swipe on <lg, edge-to-edge 1 row on lg+) */}
                <div className="ask-cat-rail ask-no-scrollbar flex items-center gap-1 overflow-x-auto rounded-xl p-1 lg:overflow-visible">
                  {categoryTabs.map((tab) => {
                    const active = activeCategory === tab.key;
                    return (
                      <button
                        key={tab.key}
                        type="button"
                        onClick={() => setActiveCategory(tab.key)}
                        className={cn(
                          "inline-flex h-10 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-xs font-extrabold transition-all active:scale-[0.985] lg:h-9 lg:flex-auto lg:px-2",
                          active
                            ? "bg-navy text-white shadow-xs"
                            : "text-navy/85 hover:bg-white hover:text-navy"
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

              {/* Clean Grouped or Category-Scoped 2-Column Question Directory */}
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
                      <div className="grid grid-cols-1 divide-y divide-border/60 sm:grid-cols-2 sm:divide-y-0">
                        {group.items.map((q, idx) =>
                          renderDirectoryRow(q, idx, group.items.length)
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="grid grid-cols-1 divide-y divide-border/60 sm:grid-cols-2 sm:divide-y-0">
                  {visibleQuestions.map((q, idx) =>
                    renderDirectoryRow(q, idx, visibleQuestions.length)
                  )}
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
                ? format(gCopy.pickers.compareHintThree, {
                    count: compareSelection.length,
                  })
                : activePicker?.kind === "start_vs_bench"
                  ? format(gCopy.pickers.compareHint, {
                      count: compareSelection.length,
                    })
                  : activePicker?.kind === "evaluate_transfer"
                    ? evalSellPlayer
                      ? format(gCopy.pickers.evalTransferBudgetHint, {
                          budget:
                            evalAvailableBudgetTenths < 0
                              ? `-${formatBank(Math.abs(evalAvailableBudgetTenths))}`
                              : formatBank(evalAvailableBudgetTenths),
                        })
                      : gCopy.pickers.evalMultiSubtitle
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

              {/* Picker 1B: Evaluate 1..15 Transfers + Wildcard / Free Hit Workbench */}
              {activePicker.kind === "evaluate_transfer" ? (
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
                  <div className="space-y-3">
                    {/* Live Multi-Transfer Telemetry & Chip Mode Strip */}
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/80 bg-canvas/75 px-3 py-2">
                      <div className="flex items-center gap-3 text-micro font-extrabold tabular-nums">
                        <div className="flex items-center gap-1">
                          <span className="text-muted-foreground">
                            {gCopy.pickers.evalLiveBank}:
                          </span>
                          <bdi
                            dir="ltr"
                            className={cn(
                              evalLiveBankTenths < 0
                                ? "text-destructive"
                                : "text-pitch-strong"
                            )}
                          >
                            {evalLiveBankTenths < 0
                              ? `-${formatBank(Math.abs(evalLiveBankTenths))}`
                              : formatBank(evalLiveBankTenths)}
                          </bdi>
                        </div>
                        <div className="flex items-center gap-1">
                          <span className="text-muted-foreground">
                            {gCopy.pickers.evalLiveHit}:
                          </span>
                          <span
                            className={cn(
                              evalChipMode !== "none"
                                ? "text-navy"
                                : evalLiveHitCost > 0
                                  ? "text-destructive"
                                  : "text-pitch-strong"
                            )}
                          >
                            {evalChipMode === "wildcard"
                              ? gCopy.pickers.evalChipWc
                              : evalChipMode === "freehit"
                                ? gCopy.pickers.evalChipFh
                                : evalLiveHitCost > 0
                                  ? format(cardsCopy.transferHitBadge, {
                                      hit: evalLiveHitCost,
                                    })
                                  : cardsCopy.transferFreeBadge}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 rounded-lg bg-white p-0.5 ring-1 ring-border/70">
                        {(
                          [
                            { key: "none" as const, label: gCopy.pickers.evalChipNone },
                            { key: "wildcard" as const, label: gCopy.pickers.evalChipWc },
                            { key: "freehit" as const, label: gCopy.pickers.evalChipFh },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.key}
                            type="button"
                            onClick={() => setEvalChipMode(opt.key)}
                            className={cn(
                              "h-6 whitespace-nowrap rounded-md px-2 text-micro font-extrabold transition-colors",
                              evalChipMode === opt.key
                                ? "bg-navy text-white"
                                : "text-navy/75 hover:bg-canvas"
                            )}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Staged Moves List + Instant Evaluate & Add-More Controls */}
                    {evalStagedMoves.length > 0 ? (
                      <div className="space-y-2 rounded-xl border border-pitch-strong/30 bg-pitch-soft/20 p-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-micro font-extrabold text-navy">
                            {evalStagedMoves.length === 1
                              ? gCopy.pickers.evalStagedSingle
                              : format(gCopy.pickers.evalStagedCount, {
                                  count: evalStagedMoves.length,
                                })}
                          </span>
                          {evalStagedMoves.length >= 15 ? (
                            <span className="text-micro font-bold text-muted-foreground">
                              {gCopy.pickers.evalMaxMovesReached}
                            </span>
                          ) : null}
                        </div>

                        <div className="ask-thin-scroll max-h-32 space-y-1.5 overflow-y-auto pe-0.5">
                          {evalStagedMoves.map((mv, idx) => (
                            <div
                              key={`staged-${mv.out.id}-${mv.inP.id}`}
                              className="flex items-center justify-between gap-2 rounded-lg bg-white px-2.5 py-1.5 text-xs ring-1 ring-border/70"
                            >
                              <div className="flex min-w-0 items-center gap-1.5 font-extrabold text-navy">
                                <span className="text-micro text-muted-foreground tabular-nums">
                                  {idx + 1}.
                                </span>
                                <bdi
                                  dir="ltr"
                                  className="truncate text-destructive"
                                >
                                  {mv.out.webName}
                                </bdi>
                                <span
                                  aria-hidden="true"
                                  className="text-muted-foreground"
                                >
                                  →
                                </span>
                                <bdi
                                  dir="ltr"
                                  className="truncate text-pitch-strong"
                                >
                                  {mv.inP.webName}
                                </bdi>
                              </div>
                              <button
                                type="button"
                                aria-label={gCopy.pickers.evalRemoveMove}
                                onClick={() => {
                                  const next = evalStagedMoves.filter(
                                    (_, i) => i !== idx
                                  );
                                  setEvalStagedMoves(next);
                                  if (next.length === 0) {
                                    setEvalAddingStep(true);
                                  }
                                }}
                                className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                              >
                                <X aria-hidden="true" className="size-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>

                        {evalLiveBankTenths < 0 ? (
                          <p className="rounded-lg bg-destructive/10 px-2.5 py-1.5 text-micro font-bold text-destructive">
                            {format(gCopy.pickers.evalOverBudgetLiveNote, {
                              deficit: formatBank(Math.abs(evalLiveBankTenths)),
                            })}
                          </p>
                        ) : null}

                        {evalLiveClubViolation ? (
                          <p className="rounded-lg bg-destructive/10 px-2.5 py-1.5 text-micro font-bold text-destructive">
                            {format(gCopy.pickers.evalClubCapLiveWarn, {
                              club: evalLiveClubViolation,
                            })}
                          </p>
                        ) : null}

                        <div className="flex flex-wrap items-center gap-2 pt-0.5">
                          <Button
                            type="button"
                            onClick={() => {
                              const arV = getDictionary("ar").ask.guided.verdicts;
                              const enV = getDictionary("en").ask.guided.verdicts;
                              const chipAr =
                                evalChipMode === "wildcard"
                                  ? arV.evalBundleChipTagWc
                                  : evalChipMode === "freehit"
                                    ? arV.evalBundleChipTagFh
                                    : "";
                              const chipEn =
                                evalChipMode === "wildcard"
                                  ? enV.evalBundleChipTagWc
                                  : evalChipMode === "freehit"
                                    ? enV.evalBundleChipTagFh
                                    : "";
                              const summary =
                                evalStagedMoves.length <= 2
                                  ? evalStagedMoves
                                      .map((m) => `${m.out.webName} → ${m.inP.webName}`)
                                      .join(" + ")
                                  : null;
                              void executeQuestion({
                                questionId: "evaluate_my_transfer",
                                labelAr: summary
                                  ? `${summary}${chipAr}`
                                  : `${format(arV.evalBundleLabel, { count: evalStagedMoves.length })}${chipAr}`,
                                labelEn: summary
                                  ? `${summary}${chipEn}`
                                  : `${format(enV.evalBundleLabel, { count: evalStagedMoves.length })}${chipEn}`,
                                params: {
                                  sellIds: evalStagedMoves
                                    .map((m) => m.out.id)
                                    .join(","),
                                  buyIds: evalStagedMoves
                                    .map((m) => m.inP.id)
                                    .join(","),
                                  ...(evalChipMode !== "none"
                                    ? { chipMode: evalChipMode }
                                    : {}),
                                },
                              });
                            }}
                            className="btn-tactile-pitch h-9 flex-1 rounded-xl px-3.5 text-xs font-extrabold"
                          >
                            {evalStagedMoves.length === 1
                              ? gCopy.pickers.evalSubmitSingle
                              : format(gCopy.pickers.evalSubmitBundle, {
                                  count: evalStagedMoves.length,
                                })}
                          </Button>
                          {!evalAddingStep &&
                          evalStagedMoves.length < 15 &&
                          evalRemainingSquad.length > 0 ? (
                            <Button
                              type="button"
                              variant="outline"
                              onClick={() => {
                                setEvalSellPlayer(null);
                                setPickerSearch("");
                                setEvalAddingStep(true);
                              }}
                              className="h-9 shrink-0 rounded-xl bg-white px-3 text-xs font-extrabold text-navy hover:bg-canvas"
                            >
                              {gCopy.pickers.evalAddAnotherMove}
                            </Button>
                          ) : null}
                        </div>
                      </div>
                    ) : null}

                    {/* Step 1 or Step 2 Player Selection when adding a swap */}
                    {evalAddingStep ? (
                      !evalSellPlayer ? (
                        evalRemainingSquad.length === 0 ? (
                          <p className="py-3 text-center text-xs font-semibold text-muted-foreground">
                            {gCopy.pickers.evalNoMoreSquad}
                          </p>
                        ) : (
                          <div className="space-y-1.5">
                            <p className="text-micro font-extrabold text-muted-foreground">
                              {gCopy.pickers.evalTransferStep1Title}
                            </p>
                            <div className="ask-thin-scroll grid max-h-60 grid-cols-2 gap-2 overflow-y-auto pe-1 sm:grid-cols-3">
                              {evalRemainingSquad.map((p) => (
                                <button
                                  key={p.id}
                                  type="button"
                                  onClick={() => {
                                    setEvalSellPlayer(p);
                                    setPickerSearch("");
                                  }}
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
                                        {p.teamShort} ·{" "}
                                        {formatBank(
                                          p.sellingPriceTenths ?? p.priceTenths
                                        )}
                                      </bdi>
                                    </p>
                                  </div>
                                </button>
                              ))}
                            </div>
                          </div>
                        )
                      ) : (
                        <div className="space-y-2.5">
                          <div className="flex items-center justify-between gap-2 rounded-xl border border-pitch-strong/30 bg-pitch-soft/35 px-3 py-2">
                            <div className="flex min-w-0 items-center gap-2">
                              <PlayerImage
                                code={evalSellPlayer.code}
                                alt={evalSellPlayer.webName}
                                size={110}
                                className="h-8 w-6 shrink-0 rounded-md object-cover object-top"
                              />
                              <div className="min-w-0">
                                <p className="truncate text-xs font-extrabold text-navy">
                                  <bdi dir="ltr">{evalSellPlayer.webName}</bdi>
                                </p>
                                <p className="text-micro font-bold text-pitch-strong tabular-nums">
                                  <bdi dir="ltr">
                                    {evalAvailableBudgetTenths < 0
                                      ? `-${formatBank(Math.abs(evalAvailableBudgetTenths))}`
                                      : formatBank(evalAvailableBudgetTenths)}
                                  </bdi>
                                </p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setEvalSellPlayer(null);
                                setPickerSearch("");
                              }}
                              className="shrink-0 rounded-lg bg-white px-2.5 py-1 text-micro font-extrabold text-navy ring-1 ring-border hover:bg-canvas"
                            >
                              {gCopy.pickers.evalTransferBack}
                            </button>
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

                          {filteredEvalIncomingPool.length === 0 ? (
                            <p className="py-4 text-center text-xs font-semibold text-muted-foreground">
                              {gCopy.pickers.noPlayersMatch}
                            </p>
                          ) : (
                            <div className="ask-thin-scroll grid max-h-56 grid-cols-2 gap-2 overflow-y-auto pe-1">
                              {filteredEvalIncomingPool.map((p) => {
                                const overBudget =
                                  p.priceTenths > evalAvailableBudgetTenths;
                                return (
                                  <button
                                    key={p.id}
                                    type="button"
                                    onClick={() => {
                                      setEvalStagedMoves((prev) => [
                                        ...prev,
                                        { out: evalSellPlayer, inP: p },
                                      ]);
                                      setEvalSellPlayer(null);
                                      setPickerSearch("");
                                      setEvalAddingStep(false);
                                    }}
                                    className={cn(
                                      "flex min-h-12 items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-start transition-all active:translate-y-px",
                                      overBudget
                                        ? "border-border/60 bg-canvas/35 opacity-80 hover:border-destructive/50"
                                        : "border-border/80 bg-canvas/55 hover:border-pitch-strong hover:bg-pitch/10"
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
                                        <p className="truncate text-micro font-bold text-muted-foreground tabular-nums">
                                          <bdi dir="ltr">
                                            {p.teamShort} ·{" "}
                                            {formatBank(p.priceTenths)}
                                          </bdi>
                                        </p>
                                      </div>
                                    </div>
                                    {overBudget ? (
                                      <span className="shrink-0 whitespace-nowrap rounded-md bg-destructive/10 px-1.5 py-0.5 text-micro font-bold text-destructive">
                                        {gCopy.pickers.evalTransferOverBudget}
                                      </span>
                                    ) : null}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )
                    ) : null}
                  </div>
                )
              ) : null}

              {/* Picker 1C: Buy Target Player Funding Routes */}
              {activePicker.kind === "buy_target_player" ? (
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
                  <div className="space-y-3">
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
                    {filteredBuyTargetPool.length === 0 ? (
                      <p className="py-4 text-center text-xs font-semibold text-muted-foreground">
                        {gCopy.pickers.noPlayersMatch}
                      </p>
                    ) : (
                      <div className="ask-thin-scroll grid max-h-72 grid-cols-2 gap-2 overflow-y-auto pe-1">
                        {filteredBuyTargetPool.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() =>
                              void executeQuestion({
                                questionId: "buy_player_route",
                                labelAr: format(
                                  getDictionary("ar").ask.guided.questions
                                    .sigMissingStarLabel,
                                  { star: p.webName }
                                ),
                                labelEn: format(
                                  getDictionary("en").ask.guided.questions
                                    .sigMissingStarLabel,
                                  { star: p.webName }
                                ),
                                params: { playerId: p.id },
                              })
                            }
                            className="flex min-h-11 items-center gap-2 rounded-xl border border-border/80 bg-canvas/55 px-2.5 py-2 text-start transition-all hover:border-pitch-strong hover:bg-pitch/10 active:translate-y-px"
                          >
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
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )
              ) : null}

              {/* Picker 1D: Start vs Bench (Pick 2 Players From Own Squad) */}
              {activePicker.kind === "start_vs_bench" ? (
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
                  <div className="space-y-3">
                    <div className="ask-thin-scroll grid max-h-72 grid-cols-2 gap-2 overflow-y-auto pe-1 sm:grid-cols-3">
                      {guided.mySquadPlayers.map((p) => {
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
                              "flex min-h-12 items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-start transition-all",
                              selected
                                ? "border-pitch-strong bg-pitch/15 ring-1 ring-pitch-strong"
                                : "border-border/80 bg-canvas/55 hover:border-navy/40"
                            )}
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <PlayerImage
                                code={p.code}
                                alt={p.webName}
                                size={110}
                                className="h-8 w-6 shrink-0 rounded-md object-cover object-top"
                              />
                              <div className="min-w-0">
                                <p className="truncate text-xs font-extrabold text-navy">
                                  <bdi dir="ltr">{p.webName}</bdi>
                                </p>
                                <p className="truncate text-micro font-bold text-muted-foreground">
                                  <bdi dir="ltr">{p.teamShort}</bdi>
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

                    <Button
                      type="button"
                      disabled={compareSelection.length !== 2}
                      onClick={() => {
                        if (compareSelection.length !== 2) return;
                        const pA = guided.mySquadPlayers.find(
                          (p) => p.id === compareSelection[0]
                        );
                        const pB = guided.mySquadPlayers.find(
                          (p) => p.id === compareSelection[1]
                        );
                        void executeQuestion({
                          questionId: "start_vs_bench",
                          labelAr: format(
                            getDictionary("ar").ask.guided.verdicts
                              .fuStartBenchPair,
                            {
                              a: pA?.webName ?? "",
                              b: pB?.webName ?? "",
                              gw: bootstrap.gwId,
                            }
                          ),
                          labelEn: format(
                            getDictionary("en").ask.guided.verdicts
                              .fuStartBenchPair,
                            {
                              a: pA?.webName ?? "",
                              b: pB?.webName ?? "",
                              gw: bootstrap.gwId,
                            }
                          ),
                          params: {
                            playerA: compareSelection[0],
                            playerB: compareSelection[1],
                          },
                        });
                      }}
                      className="btn-tactile-pitch h-10 w-full rounded-xl text-xs font-extrabold disabled:opacity-50"
                    >
                      {gCopy.pickers.startBenchConfirm}
                    </Button>
                  </div>
                )
              ) : null}

              {/* Picker 1E: Scout by Position, Max Budget & Priority */}
              {activePicker.kind === "scout_filter" ? (
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <p className="text-micro font-extrabold text-muted-foreground">
                      {gCopy.pickers.scoutPosLabel}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {(
                        [
                          { val: 0 as const, label: gCopy.pickers.scoutPosAll },
                          { val: 1 as const, label: cardsCopy.posGkp },
                          { val: 2 as const, label: cardsCopy.posDef },
                          { val: 3 as const, label: cardsCopy.posMid },
                          { val: 4 as const, label: cardsCopy.posFwd },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={`pos-${opt.val}`}
                          type="button"
                          onClick={() => setScoutPos(opt.val)}
                          className={cn(
                            "h-9 rounded-xl px-3 text-xs font-extrabold transition-all",
                            scoutPos === opt.val
                              ? "bg-navy text-white shadow-xs"
                              : "bg-canvas text-navy hover:bg-navy/10"
                          )}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <p className="text-micro font-extrabold text-muted-foreground">
                      {gCopy.pickers.scoutBudgetLabel}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {[0, 50, 65, 80, 100].map((val) => (
                        <button
                          key={`price-${val}`}
                          type="button"
                          onClick={() => setScoutMaxPrice(val)}
                          className={cn(
                            "h-9 rounded-xl px-3 text-xs font-extrabold tabular-nums transition-all",
                            scoutMaxPrice === val
                              ? "bg-navy text-white shadow-xs"
                              : "bg-canvas text-navy hover:bg-navy/10"
                          )}
                        >
                          <bdi dir={val > 0 ? "ltr" : undefined}>
                            {val === 0
                              ? gCopy.pickers.scoutBudgetAny
                              : `≤ ${formatBank(val)}`}
                          </bdi>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <p className="text-micro font-extrabold text-muted-foreground">
                      {gCopy.pickers.scoutMetricLabel}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {(
                        [
                          {
                            val: "horizon_xpts" as const,
                            label: gCopy.pickers.scoutMetricHorizon,
                          },
                          {
                            val: "gw_xpts" as const,
                            label: gCopy.pickers.scoutMetricGw,
                          },
                          {
                            val: "differential" as const,
                            label: gCopy.pickers.scoutMetricDiff,
                          },
                          {
                            val: "value_per_million" as const,
                            label: gCopy.pickers.scoutMetricValue,
                          },
                          {
                            val: "defcon" as const,
                            label: gCopy.pickers.scoutMetricDefcon,
                          },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={`metric-${opt.val}`}
                          type="button"
                          onClick={() => setScoutMetric(opt.val)}
                          className={cn(
                            "h-9 rounded-xl px-3 text-xs font-extrabold transition-all",
                            scoutMetric === opt.val
                              ? "bg-navy text-white shadow-xs"
                              : "bg-canvas text-navy hover:bg-navy/10"
                          )}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <Button
                    type="button"
                    onClick={() => {
                      const params: Record<string, string | number> = {
                        sortBy: scoutMetric,
                      };
                      if (scoutPos > 0) params.positionId = scoutPos;
                      if (scoutMaxPrice > 0) {
                        params.maxPriceTenths = scoutMaxPrice;
                      }
                      void executeQuestion({
                        questionId: "scout_by_filter",
                        labelAr:
                          getDictionary("ar").ask.guided.questions
                            .scoutFilterLabel,
                        labelEn:
                          getDictionary("en").ask.guided.questions
                            .scoutFilterLabel,
                        params,
                      });
                    }}
                    className="btn-tactile-pitch h-10 w-full rounded-xl text-xs font-extrabold"
                  >
                    {gCopy.pickers.scoutFilterConfirm}
                  </Button>
                </div>
              ) : null}

              {/* Picker 2: Compare Any 2 or 3 Premier League Players */}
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
                      disabled={
                        compareSelection.length < 2 ||
                        compareSelection.length > 3
                      }
                      onClick={() => {
                        if (
                          compareSelection.length < 2 ||
                          compareSelection.length > 3
                        ) {
                          return;
                        }
                        const picked = compareSelection
                          .map((id) =>
                            guided.topPlayersPool.find((p) => p.id === id)
                          )
                          .filter(
                            (p): p is AskGuidedPlayerOption => Boolean(p)
                          );
                        if (picked.length < 2) return;
                        const labelText = picked
                          .map((p) => p.webName)
                          .join(" vs ");
                        const params: Record<string, string | number> = {
                          playerA: picked[0]!.id,
                          playerB: picked[1]!.id,
                        };
                        if (picked[2]) params.playerC = picked[2].id;
                        void executeQuestion({
                          questionId: "compare_two_players",
                          labelAr: labelText,
                          labelEn: labelText,
                          params,
                        });
                      }}
                      className="btn-tactile-pitch h-10 shrink-0 rounded-xl px-4 text-xs font-extrabold disabled:opacity-50"
                    >
                      {gCopy.pickers.confirmCompare}
                    </Button>
                  </div>

                  {filteredComparePool.length === 0 ? (
                    <p className="py-4 text-center text-xs font-semibold text-muted-foreground">
                      {gCopy.pickers.noPlayersMatch}
                    </p>
                  ) : (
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
                                if (prev.length >= 3) {
                                  return [prev[1]!, prev[2]!, p.id];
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
                  )}
                </div>
              ) : null}

              {/* Picker 2B: Single-Player Dossier (Full PL Pool · AR/EN Search) */}
              {activePicker.kind === "single_player" ? (
                <div className="space-y-3">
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
                  {filteredSinglePlayerPool.length === 0 ? (
                    <p className="py-4 text-center text-xs font-semibold text-muted-foreground">
                      {gCopy.pickers.noPlayersMatch}
                    </p>
                  ) : (
                    <div className="ask-thin-scroll grid max-h-72 grid-cols-2 gap-2 overflow-y-auto pe-1">
                      {filteredSinglePlayerPool.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() =>
                            void executeQuestion({
                              questionId: "player_dossier",
                              labelAr: format(
                                getDictionary("ar").ask.guided.verdicts
                                  .fuPlayerDossier,
                                { player: p.webName }
                              ),
                              labelEn: format(
                                getDictionary("en").ask.guided.verdicts
                                  .fuPlayerDossier,
                                { player: p.webName }
                              ),
                              params: { playerId: p.id },
                            })
                          }
                          className="flex min-h-11 items-center justify-between gap-2 rounded-xl border border-border/80 bg-canvas/55 px-2.5 py-2 text-start transition-all hover:border-pitch-strong hover:bg-pitch/10 active:translate-y-px"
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
                          {p.isOwned ? (
                            <span className="shrink-0 rounded-full bg-pitch-soft px-1.5 py-0.5 text-micro font-bold text-pitch-strong">
                              {gCopy.personalizedTag}
                            </span>
                          ) : null}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ) : null}

              {/* Picker 2C: Custom Live What-If Player & Event Simulator */}
              {activePicker.kind === "live_what_if_player" ? (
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
                  <div className="space-y-3">
                    <div className="space-y-1.5">
                      <p className="text-micro font-extrabold text-muted-foreground">
                        {gCopy.pickers.whatIfEventLabel}
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {(
                          [
                            {
                              val: "goal" as const,
                              label: gCopy.pickers.whatIfEventGoal,
                            },
                            {
                              val: "assist" as const,
                              label: gCopy.pickers.whatIfEventAssist,
                            },
                            {
                              val: "clean_sheet" as const,
                              label: gCopy.pickers.whatIfEventCs,
                            },
                            {
                              val: "yellow_card" as const,
                              label: gCopy.pickers.whatIfEventYellow,
                            },
                            {
                              val: "red_card" as const,
                              label: gCopy.pickers.whatIfEventRed,
                            },
                          ] as const
                        ).map((ev) => (
                          <button
                            key={ev.val}
                            type="button"
                            onClick={() => setWhatIfEvent(ev.val)}
                            className={cn(
                              "h-8 rounded-xl px-2.5 text-xs font-extrabold transition-all",
                              whatIfEvent === ev.val
                                ? "bg-navy text-white shadow-xs"
                                : "bg-canvas text-navy hover:bg-navy/10"
                            )}
                          >
                            {ev.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {(
                        [
                          {
                            key: "squad" as const,
                            label: gCopy.pickers.whatIfSquadTab,
                          },
                          {
                            key: "rivals" as const,
                            label: gCopy.pickers.whatIfRivalsTab,
                          },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.key}
                          type="button"
                          onClick={() => {
                            setWhatIfTab(tab.key);
                            setPickerSearch("");
                          }}
                          className={cn(
                            "h-8 flex-1 rounded-xl px-3 text-xs font-extrabold transition-colors",
                            whatIfTab === tab.key
                              ? "bg-pitch-soft text-pitch-strong ring-1 ring-pitch-strong/30"
                              : "bg-canvas text-navy/80 hover:bg-navy/10"
                          )}
                        >
                          {tab.label}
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

                    {filteredWhatIfPool.length === 0 ? (
                      <p className="py-4 text-center text-xs font-semibold text-muted-foreground">
                        {gCopy.pickers.noPlayersMatch}
                      </p>
                    ) : (
                      <div className="ask-thin-scroll grid max-h-60 grid-cols-2 gap-2 overflow-y-auto pe-1">
                        {filteredWhatIfPool.map((p) => {
                          const arPick = getDictionary("ar").ask.guided.pickers;
                          const enPick = getDictionary("en").ask.guided.pickers;
                          const evAr =
                            whatIfEvent === "assist"
                              ? arPick.whatIfEventAssist
                              : whatIfEvent === "clean_sheet"
                                ? arPick.whatIfEventCs
                                : whatIfEvent === "yellow_card"
                                  ? arPick.whatIfEventYellow
                                  : whatIfEvent === "red_card"
                                    ? arPick.whatIfEventRed
                                    : arPick.whatIfEventGoal;
                          const evEn =
                            whatIfEvent === "assist"
                              ? enPick.whatIfEventAssist
                              : whatIfEvent === "clean_sheet"
                                ? enPick.whatIfEventCs
                                : whatIfEvent === "yellow_card"
                                  ? enPick.whatIfEventYellow
                                  : whatIfEvent === "red_card"
                                    ? enPick.whatIfEventRed
                                    : enPick.whatIfEventGoal;
                          const isLiveNow = p.liveFixtureStatus === "live";
                          const isFinishedMatch =
                            p.liveFixtureStatus === "finished";
                          return (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() =>
                                void executeQuestion({
                                  questionId: "live_what_if",
                                  labelAr:
                                    whatIfEvent === "goal"
                                      ? format(
                                          isLiveNow
                                            ? getDictionary("ar").ask.guided
                                                .questions.sigLiveWhatIfLabel
                                            : getDictionary("ar").ask.guided
                                                .questions
                                                .sigLiveWhatIfUpcomingLabel,
                                          { player: p.webName }
                                        )
                                      : format(
                                          getDictionary("ar").ask.guided.answers
                                            .liveWhatIfEventQuestion,
                                          { player: p.webName, event: evAr }
                                        ),
                                  labelEn:
                                    whatIfEvent === "goal"
                                      ? format(
                                          isLiveNow
                                            ? getDictionary("en").ask.guided
                                                .questions.sigLiveWhatIfLabel
                                            : getDictionary("en").ask.guided
                                                .questions
                                                .sigLiveWhatIfUpcomingLabel,
                                          { player: p.webName }
                                        )
                                      : format(
                                          getDictionary("en").ask.guided.answers
                                            .liveWhatIfEventQuestion,
                                          { player: p.webName, event: evEn }
                                        ),
                                  params: {
                                    playerId: p.id,
                                    event: whatIfEvent,
                                  },
                                })
                              }
                              className={cn(
                                "flex min-h-11 items-center gap-2 rounded-xl border border-border/80 bg-canvas/55 px-2.5 py-2 text-start transition-all hover:border-pitch-strong hover:bg-pitch/10 active:translate-y-px",
                                isFinishedMatch ? "opacity-60" : ""
                              )}
                            >
                              <TeamBadge
                                code={p.teamCode}
                                shortName={p.teamShort}
                                className="size-5 shrink-0"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-1">
                                  <p className="truncate text-xs font-extrabold text-navy">
                                    <bdi dir="ltr">{p.webName}</bdi>
                                  </p>
                                  {p.liveFixtureStatus ? (
                                    <span
                                      className={cn(
                                        "shrink-0 rounded-full px-1.5 py-0.5 text-micro font-extrabold leading-none",
                                        p.liveFixtureStatus === "live"
                                          ? "bg-pitch text-navy-deep"
                                          : p.liveFixtureStatus === "upcoming"
                                            ? "bg-sky/15 text-sky-strong"
                                            : "bg-muted text-muted-foreground"
                                      )}
                                    >
                                      {p.liveFixtureStatus === "live"
                                        ? gCopy.pickers.whatIfStatusLive
                                        : p.liveFixtureStatus === "upcoming"
                                          ? gCopy.pickers.whatIfStatusUpcoming
                                          : gCopy.pickers.whatIfStatusFinished}
                                    </span>
                                  ) : null}
                                </div>
                                <p className="truncate text-micro text-muted-foreground tabular-nums">
                                  <bdi dir="ltr">
                                    {p.teamShort} · {formatBank(p.priceTenths)}
                                  </bdi>
                                </p>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )
              ) : null}

              {/* Picker 3: Any Premier League Club */}
              {activePicker.kind === "club" ? (
                <div className="space-y-3">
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
                  {filteredClubPool.length === 0 ? (
                    <p className="py-4 text-center text-xs font-semibold text-muted-foreground">
                      {gCopy.pickers.noPlayersMatch}
                    </p>
                  ) : (
                    <div className="ask-thin-scroll grid max-h-72 grid-cols-2 gap-2 overflow-y-auto pe-1 sm:grid-cols-3">
                      {filteredClubPool.map((club) => (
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
                  )}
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
