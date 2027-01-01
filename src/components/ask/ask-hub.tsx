"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import Link from "next/link";
import { trackEvent } from "@/lib/analytics";
import {
  ArrowUp,
  CalendarDays,
  Check,
  Copy,
  History,
  LayoutGrid,
  LogIn,
  MessageSquarePlus,
  Radio,
  RotateCcw,
  Settings,
  ShieldAlert,
  Square,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { AskUiBlockView } from "@/components/ask/ask-cards";
import { AskDoctorEmblem, AskDoctorIcon } from "@/components/ask/ask-emblem";
import { AskFplIdDialog } from "@/components/ask/ask-fpl-id-dialog";
import { AskMarkdown, resolveAskTextDirection } from "@/components/ask/ask-markdown";
import { Container } from "@/components/container";
import { useActiveLocale } from "@/components/locale-provider";
import { UserAvatar } from "@/components/user-avatar";
import { Button } from "@/components/ui/button";
import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import {
  ASK_MAX_MESSAGE_CHARS,
  type AskBootstrapPayload,
  type AskManagerBadge,
  type AskMessageDto,
  type AskQuotaStatus,
  type AskServiceStatus,
  type AskStarterPrompt,
  type AskStreamEvent,
  type AskThreadSummary,
  type AskToolStepKey,
  type AskUiBlock,
} from "@/lib/ask-types";
import { LIVE_MANAGER_COOKIE } from "@/lib/live-tick-types";
import { cn } from "@/lib/utils";

const GUEST_MANAGER_STORAGE_KEY = "doctorfpl:live:guestManagerId";
const MANAGER_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;
const numFmt = new Intl.NumberFormat("en-US");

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

function makeGuestSessionId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID().replace(/-/g, "");
  }
  return `gs_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

type LocalChatMessage = {
  localId: string;
  serverId: string | null;
  role: "user" | "assistant";
  content: string;
  blocks: AskUiBlock[];
  followUps: string[];
  activeStep: AskToolStepKey | null;
  isStreaming: boolean;
  isError: boolean;
  errorKind?: "generic" | "global_busy";
  feedbackHelpful: boolean | null;
};

function dtoToLocalMessage(msg: AskMessageDto): LocalChatMessage {
  return {
    localId: msg.id,
    serverId: msg.id,
    role: msg.role,
    content: msg.content,
    blocks: msg.blocks,
    followUps: msg.followUps,
    activeStep: null,
    isStreaming: false,
    isError: false,
    feedbackHelpful: msg.feedbackHelpful,
  };
}

export function AskHub({
  initialLocale,
  initialBootstrap,
}: {
  initialLocale: Locale;
  initialBootstrap: AskBootstrapPayload;
}) {
  const locale = useActiveLocale(initialLocale);
  const copy = getDictionary(locale).ask;

  const [quota, setQuota] = useState<AskQuotaStatus>(initialBootstrap.quota);
  const [serviceStatus, setServiceStatus] = useState<AskServiceStatus>(
    initialBootstrap.serviceStatus
  );
  const [manager, setManager] = useState<AskManagerBadge | null>(
    initialBootstrap.manager
  );
  const [starters, setStarters] = useState<AskStarterPrompt[]>(
    initialBootstrap.starters
  );
  const [threads, setThreads] = useState<AskThreadSummary[]>(
    initialBootstrap.threads
  );
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<LocalChatMessage[]>([]);
  const [inputValue, setInputValue] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [burstWarning, setBurstWarning] = useState(false);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [fplDialogOpen, setFplDialogOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [loadingThreadId, setLoadingThreadId] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const endAnchorRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const prevLocaleRef = useRef<Locale>(locale);
  const hydratedGuestRef = useRef(false);
  const guestSessionIdRef = useRef<string>(makeGuestSessionId());

  const fetchBootstrap = useCallback(
    async (targetLocale: Locale, fplId?: number | null): Promise<boolean> => {
      const qs = new URLSearchParams({ locale: targetLocale });
      if (fplId && fplId > 0) qs.set("fplId", String(fplId));
      const res = await fetch(`/api/ask/bootstrap?${qs.toString()}`, {
        cache: "no-store",
      });
      if (!res.ok) return false;
      const data = (await res.json()) as AskBootstrapPayload;
      setQuota(data.quota);
      if (data.serviceStatus) setServiceStatus(data.serviceStatus);
      setStarters(data.starters);
      if (data.threads.length > 0 || initialBootstrap.signedIn) {
        setThreads(data.threads);
      }
      if (fplId) {
        if (!data.manager || data.manager.managerId !== fplId) {
          return false;
        }
        setManager(data.manager);
      } else {
        setManager(data.manager);
      }
      return true;
    },
    [initialBootstrap.signedIn]
  );

  // Sync guest FPL ID from localStorage if user previously linked on /live or /injuries
  useEffect(() => {
    if (hydratedGuestRef.current) return;
    hydratedGuestRef.current = true;
    if (manager) return;
    const stored = readStoredGuestManagerId();
    if (stored) {
      void fetchBootstrap(locale, stored);
    }
  }, [fetchBootstrap, locale, manager]);

  // Refresh localized starters cleanly when user flips AR <-> EN in-place
  useEffect(() => {
    if (prevLocaleRef.current === locale) return;
    prevLocaleRef.current = locale;
    void fetchBootstrap(locale, manager?.managerId ?? null);
  }, [fetchBootstrap, locale, manager?.managerId]);

  // Auto-resize composer textarea cleanly
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 136)}px`;
  }, [inputValue]);

  // Keep latest message visible while streaming
  useEffect(() => {
    if (messages.length === 0) return;
    endAnchorRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, isStreaming]);

  const handleNewChat = useCallback(() => {
    abortRef.current?.abort();
    setIsStreaming(false);
    setActiveThreadId(null);
    setMessages([]);
    setLastFailedPrompt(null);
    setBurstWarning(false);
    setHistoryOpen(false);
    guestSessionIdRef.current = makeGuestSessionId();
    textareaRef.current?.focus();
  }, []);

  const handleApplyManagerId = useCallback(
    async (managerId: number): Promise<boolean> => {
      const prevId = manager?.managerId ?? null;
      const ok = await fetchBootstrap(locale, managerId);
      if (ok) {
        persistGuestManagerId(managerId);
        // Switching to a different team inside an active chat starts a clean thread
        // so the model never mixes players from two different squads.
        if (prevId !== null && prevId !== managerId && messages.length > 0) {
          handleNewChat();
        }
      }
      return ok;
    },
    [fetchBootstrap, handleNewChat, locale, manager?.managerId, messages.length]
  );

  const handleClearManagerId = useCallback(async () => {
    clearGuestManagerIdStorage();
    setManager(null);
    if (messages.length > 0) {
      handleNewChat();
    }
    await fetchBootstrap(locale, null);
  }, [fetchBootstrap, handleNewChat, locale, messages.length]);

  const handleSelectThread = useCallback(async (threadId: string) => {
    abortRef.current?.abort();
    setIsStreaming(false);
    setLoadingThreadId(threadId);
    setHistoryOpen(false);
    try {
      const res = await fetch(`/api/ask/threads/${encodeURIComponent(threadId)}`, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        thread: AskThreadSummary;
        messages: AskMessageDto[];
      };
      setActiveThreadId(data.thread.id);
      setMessages(data.messages.map(dtoToLocalMessage));
      setLastFailedPrompt(null);
    } finally {
      setLoadingThreadId(null);
    }
  }, []);

  const handleDeleteThread = useCallback(
    async (threadId: string) => {
      const res = await fetch(
        `/api/ask/threads/${encodeURIComponent(threadId)}`,
        { method: "DELETE" }
      );
      if (!res.ok) return;
      setThreads((prev) => prev.filter((t) => t.id !== threadId));
      if (activeThreadId === threadId) {
        setActiveThreadId(null);
        setMessages([]);
      }
    },
    [activeThreadId]
  );

  const handleFeedback = useCallback(
    async (localId: string, serverId: string | null, helpful: boolean) => {
      setMessages((prev) =>
        prev.map((m) =>
          m.localId === localId ? { ...m, feedbackHelpful: helpful } : m
        )
      );
      if (!serverId || !initialBootstrap.signedIn) return;
      await fetch("/api/ask/feedback", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ messageId: serverId, helpful }),
      }).catch(() => {});
    },
    [initialBootstrap.signedIn]
  );

  const handleCopyText = useCallback(async (localId: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(localId);
      window.setTimeout(() => {
        setCopiedId((curr) => (curr === localId ? null : curr));
      }, 1600);
    } catch {
      // Safe fallback
    }
  }, []);

  const handleStopStreaming = useCallback(() => {
    abortRef.current?.abort();
    setIsStreaming(false);
    setMessages((prev) =>
      prev.map((m) =>
        m.isStreaming ? { ...m, isStreaming: false, activeStep: null } : m
      )
    );
  }, []);

  const sendMessage = useCallback(
    async (rawText: string, options?: { replaceFailedTail?: boolean }) => {
      const text = rawText.trim();
      if (!text || isStreaming) return;
      if (quota.remaining <= 0 && quota.reason === "daily_limit") return;

      setBurstWarning(false);
      setLastFailedPrompt(null);
      setInputValue("");

      const userLocalId = `u_${Date.now()}`;
      const assistantLocalId = `a_${Date.now() + 1}`;

      setMessages((prev) => {
        const base =
          options?.replaceFailedTail && prev.length >= 2 && prev.at(-1)?.isError
            ? prev.slice(0, -2)
            : prev;
        return [
          ...base,
          {
            localId: userLocalId,
            serverId: null,
            role: "user",
            content: text,
            blocks: [],
            followUps: [],
            activeStep: null,
            isStreaming: false,
            isError: false,
            feedbackHelpful: null,
          },
          {
            localId: assistantLocalId,
            serverId: null,
            role: "assistant",
            content: "",
            blocks: [],
            followUps: [],
            activeStep: manager ? "checking_squad" : null,
            isStreaming: true,
            isError: false,
            feedbackHelpful: null,
          },
        ];
      });

      setIsStreaming(true);
      const controller = new AbortController();
      abortRef.current = controller;

      try {
        trackEvent("ask_doctor_submit", {
          mode: "chat",
          locale,
        });
        const res = await fetch("/api/ask/chat", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            message: text.slice(0, ASK_MAX_MESSAGE_CHARS),
            locale,
            threadId: activeThreadId,
            fplManagerId: manager?.managerId ?? null,
            guestSessionId: !initialBootstrap.signedIn
              ? guestSessionIdRef.current
              : null,
          }),
          signal: controller.signal,
        });

        if (res.status === 429) {
          const errData = (await res.json().catch(() => null)) as {
            error?: string;
            quota?: AskQuotaStatus;
          } | null;
          if (errData?.quota) setQuota(errData.quota);
          setMessages((prev) =>
            prev.filter(
              (m) =>
                m.localId !== userLocalId && m.localId !== assistantLocalId
            )
          );
          if (errData?.error === "burst_limit") {
            setBurstWarning(true);
            setInputValue(text);
          }
          setIsStreaming(false);
          return;
        }

        if (res.status === 503) {
          const errData = (await res.json().catch(() => null)) as {
            error?: string;
            quota?: AskQuotaStatus;
            serviceStatus?: AskServiceStatus;
          } | null;
          if (errData?.error === "service_paused" && errData.serviceStatus) {
            setServiceStatus(errData.serviceStatus);
            setMessages((prev) =>
              prev.filter(
                (m) =>
                  m.localId !== userLocalId && m.localId !== assistantLocalId
              )
            );
            setIsStreaming(false);
            return;
          }
          if (errData?.quota) setQuota({ ...errData.quota, allowed: true, reason: "ok" });
          setLastFailedPrompt(text);
          setMessages((prev) =>
            prev.map((m) =>
              m.localId === assistantLocalId
                ? {
                    ...m,
                    isStreaming: false,
                    isError: true,
                    errorKind: "global_busy",
                    activeStep: null,
                  }
                : m
            )
          );
          setIsStreaming(false);
          return;
        }

        if (!res.ok || !res.body) {
          throw new Error("chat_request_failed");
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        const applyEvent = (event: AskStreamEvent) => {
          switch (event.type) {
            case "status":
              setMessages((prev) =>
                prev.map((m) =>
                  m.localId === assistantLocalId
                    ? { ...m, activeStep: event.step }
                    : m
                )
              );
              break;
            case "block":
              setMessages((prev) =>
                prev.map((m) =>
                  m.localId === assistantLocalId
                    ? { ...m, blocks: [...m.blocks, event.block] }
                    : m
                )
              );
              break;
            case "replace_blocks":
              setMessages((prev) =>
                prev.map((m) =>
                  m.localId === assistantLocalId
                    ? { ...m, blocks: event.blocks }
                    : m
                )
              );
              break;
            case "delta":
              setMessages((prev) =>
                prev.map((m) =>
                  m.localId === assistantLocalId
                    ? {
                        ...m,
                        activeStep: null,
                        content: m.content + event.text,
                      }
                    : m
                )
              );
              break;
            case "final_text":
              setMessages((prev) =>
                prev.map((m) =>
                  m.localId === assistantLocalId
                    ? { ...m, content: event.text }
                    : m
                )
              );
              break;
            case "followups":
              setMessages((prev) =>
                prev.map((m) =>
                  m.localId === assistantLocalId
                    ? { ...m, followUps: event.prompts }
                    : m
                )
              );
              break;
            case "thread":
              setActiveThreadId(event.threadId);
              setMessages((prev) =>
                prev.map((m) =>
                  m.localId === assistantLocalId
                    ? { ...m, serverId: event.messageId }
                    : m
                )
              );
              setThreads((prev) => {
                const nowIso = new Date().toISOString();
                const exists = prev.some((t) => t.id === event.threadId);
                if (exists) {
                  return [
                    {
                      ...prev.find((t) => t.id === event.threadId)!,
                      lastActiveAt: nowIso,
                    },
                    ...prev.filter((t) => t.id !== event.threadId),
                  ];
                }
                return [
                  {
                    id: event.threadId,
                    title: event.title,
                    locale,
                    fplManagerId: manager?.managerId ?? null,
                    lastActiveAt: nowIso,
                    createdAt: nowIso,
                  },
                  ...prev,
                ];
              });
              break;
            case "quota":
              setQuota(event.quota);
              break;
            case "error":
              if (event.quota) setQuota(event.quota);
              setLastFailedPrompt(text);
              setMessages((prev) =>
                prev.map((m) =>
                  m.localId === assistantLocalId
                    ? {
                        ...m,
                        isStreaming: false,
                        isError: true,
                        errorKind: "generic",
                        activeStep: null,
                      }
                    : m
                )
              );
              break;
            case "done":
              setMessages((prev) =>
                prev.map((m) =>
                  m.localId === assistantLocalId
                    ? { ...m, isStreaming: false, activeStep: null }
                    : m
                )
              );
              break;
          }
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          let sepIdx = buffer.indexOf("\n\n");
          while (sepIdx !== -1) {
            const rawFrame = buffer.slice(0, sepIdx).trim();
            buffer = buffer.slice(sepIdx + 2);
            sepIdx = buffer.indexOf("\n\n");

            if (!rawFrame.startsWith("data:")) continue;
            const jsonStr = rawFrame.slice(5).trim();
            if (!jsonStr) continue;
            try {
              const ev = JSON.parse(jsonStr) as AskStreamEvent;
              applyEvent(ev);
            } catch {
              // Ignore malformed SSE chunk
            }
          }
        }
      } catch (err) {
        if ((err as { name?: string })?.name !== "AbortError") {
          setLastFailedPrompt(text);
          setMessages((prev) =>
            prev.map((m) =>
              m.localId === assistantLocalId
                ? {
                    ...m,
                    isStreaming: false,
                    isError: true,
                    errorKind: "generic",
                    activeStep: null,
                  }
                : m
            )
          );
        }
      } finally {
        setIsStreaming(false);
        setMessages((prev) =>
          prev.map((m) =>
            m.isStreaming ? { ...m, isStreaming: false, activeStep: null } : m
          )
        );
      }
    },
    [
      activeThreadId,
      initialBootstrap.signedIn,
      isStreaming,
      locale,
      manager,
      quota.reason,
      quota.remaining,
    ]
  );

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendMessage(inputValue);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void sendMessage(inputValue);
    }
  };

  const isServicePaused = serviceStatus.paused;
  const isDailyExhausted = !quota.allowed && quota.reason === "daily_limit";
  const signInHref = `${localePath(locale, "/signin")}?next=${encodeURIComponent(
    localePath(locale, "/ask")
  )}`;

  const historyListContent = (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-border/70 px-3.5 py-3">
        <div>
          <h2 className="text-xs font-extrabold text-navy">
            {copy.historyTitle}
          </h2>
          <p className="text-micro text-muted-foreground">
            {copy.historyRetention}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setHistoryOpen(false)}
          aria-label={copy.closeHistoryLabel}
          className="inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-navy lg:hidden"
        >
          <X aria-hidden="true" className="size-4" />
        </button>
      </div>

      <div className="ask-thin-scroll flex-1 overflow-y-auto p-2.5">
        <Button
          type="button"
          variant="outline"
          onClick={handleNewChat}
          className="mb-2.5 h-9 w-full justify-start gap-2 rounded-xl border-dashed border-navy/25 text-xs font-bold text-navy hover:bg-pitch-soft/40"
        >
          <MessageSquarePlus aria-hidden="true" className="size-4 text-pitch-strong" />
          <span>{copy.newChat}</span>
        </Button>

        {!initialBootstrap.signedIn ? (
          <div className="rounded-xl border border-border/80 bg-canvas p-3 text-xs leading-relaxed text-muted-foreground">
            <p>{copy.historyGuestHint}</p>
            <Link
              href={signInHref}
              className="mt-2.5 inline-flex items-center gap-1.5 font-bold text-pitch-strong hover:underline"
            >
              <LogIn aria-hidden="true" className="size-3.5" />
              <span>{copy.quotaGuestCta}</span>
            </Link>
          </div>
        ) : threads.length === 0 ? (
          <p className="px-2 py-6 text-center text-xs text-muted-foreground">
            {copy.historyEmpty}
          </p>
        ) : (
          <ul className="space-y-1">
            {threads.map((thread) => {
              const active = thread.id === activeThreadId;
              return (
                <li key={thread.id} className="group flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => void handleSelectThread(thread.id)}
                    disabled={loadingThreadId === thread.id}
                    className={cn(
                      "min-w-0 flex-1 rounded-xl px-2.5 py-2 text-start text-xs font-semibold transition-colors",
                      active
                        ? "bg-navy text-white"
                        : "text-slate-700 hover:bg-muted hover:text-navy"
                    )}
                  >
                    <span className="block truncate">{thread.title}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteThread(thread.id)}
                    aria-label={copy.deleteThreadLabel}
                    className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg text-muted-foreground opacity-70 transition-opacity hover:bg-destructive/10 hover:text-destructive group-hover:opacity-100"
                  >
                    <Trash2 aria-hidden="true" className="size-3.5" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex min-h-[calc(100dvh-var(--header-height)-var(--mobile-nav-height))] flex-col bg-canvas lg:min-h-[calc(100dvh-var(--header-height))]">
      {/* Compact Broadcast Header Strip — strictly 1 row (+ slim team bar below) */}
      <section className="bg-hero-arena border-b border-white/10 py-2.5 sm:py-3.5">
        <Container>
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5 sm:gap-2.5">
              <div className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-white/10 text-white sm:size-9 sm:rounded-xl">
                <AskDoctorIcon className="size-4 sm:size-5" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 sm:gap-2">
                  <h1 className="truncate font-sans text-sm font-extrabold text-white sm:text-xl">
                    {copy.title}
                  </h1>
                  <span className="ask-beta-pill shrink-0 rounded-full px-1.5 py-0.5 text-micro font-black sm:px-2">
                    {copy.betaBadge}
                  </span>
                </div>
                <p className="hidden truncate text-xs text-white/75 md:block">
                  {copy.subtitle}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              {/* Quota Counter OR Paused Pill */}
              <span
                className={cn(
                  "inline-flex h-7 items-center whitespace-nowrap rounded-full border px-2 text-micro font-bold tabular-nums sm:h-8 sm:px-2.5",
                  isServicePaused || isDailyExhausted
                    ? "border-destructive/50 bg-destructive/20 text-white"
                    : "border-white/15 bg-white/10 text-white/90"
                )}
              >
                {isServicePaused
                  ? copy.pausedBadge
                  : quota.tier === "staff"
                    ? copy.quotaStaffBadge
                    : format(copy.quotaBadge, {
                        remaining: quota.remaining,
                        limit: quota.limit,
                      })}
              </span>

              {/* History Button (Mobile/Tablet — hidden while paused) */}
              {!isServicePaused ? (
                <button
                  type="button"
                  onClick={() => setHistoryOpen((v) => !v)}
                  aria-label={copy.historyButton}
                  title={copy.historyButton}
                  className="inline-flex size-7 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-white/15 bg-white/10 text-micro font-bold text-white transition-colors hover:bg-white/20 sm:h-8 sm:w-auto sm:px-2.5 sm:text-xs lg:hidden"
                >
                  <History aria-hidden="true" className="size-3.5 shrink-0" />
                  <span className="hidden sm:inline">{copy.historyButton}</span>
                </button>
              ) : null}

              {/* New Chat Button (compact icon on narrow mobile, full pill on sm+) */}
              {!isServicePaused && messages.length > 0 ? (
                <button
                  type="button"
                  onClick={handleNewChat}
                  aria-label={copy.newChat}
                  title={copy.newChat}
                  className="inline-flex size-7 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-pitch text-xs font-extrabold text-navy-deep transition-transform hover:bg-pitch-hover active:scale-[0.98] sm:h-8 sm:w-auto sm:px-3"
                >
                  <MessageSquarePlus aria-hidden="true" className="size-3.5 shrink-0" />
                  <span className="hidden sm:inline">{copy.newChat}</span>
                </button>
              ) : null}
            </div>
          </div>

          {/* Slim Single-Row Team Context Strip (Hidden while service is paused) */}
          {!isServicePaused ? (
            manager ? (
              <div className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-white/12 bg-white/8 px-2.5 py-1.5 text-xs text-white/90 sm:px-3">
                <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2">
                  <UserCheck
                    aria-hidden="true"
                    className="size-3.5 shrink-0 text-pitch"
                  />
                  <span
                    dir="ltr"
                    className="min-w-0 truncate text-xs font-extrabold text-white"
                  >
                    {manager.teamName}
                  </span>
                  <div className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md bg-white/10 px-1.5 py-0.5 text-micro font-bold text-pitch tabular-nums sm:gap-1.5 sm:px-2">
                    <span>{format(copy.teamBarGw, { gw: manager.gwId })}</span>
                    <span aria-hidden="true" className="opacity-45">
                      ·
                    </span>
                    <span>
                      {(manager.freeTransfers ?? 1) === 1
                        ? copy.teamBarFtSingle
                        : format(copy.teamBarFtPlural, {
                            ft: manager.freeTransfers ?? 1,
                          })}
                    </span>
                    <span aria-hidden="true" className="opacity-45">
                      ·
                    </span>
                    <bdi dir="ltr">{formatBank(manager.bankTenths ?? 0)}</bdi>
                  </div>
                  {manager.overallRank ? (
                    <span className="hidden shrink-0 whitespace-nowrap text-micro text-white/75 tabular-nums sm:inline">
                      {format(copy.teamBarRank, {
                        rank: numFmt.format(manager.overallRank),
                      })}
                    </span>
                  ) : null}
                </div>
                <button
                  type="button"
                  onClick={() => setFplDialogOpen(true)}
                  className="shrink-0 whitespace-nowrap text-micro font-bold text-pitch hover:underline"
                >
                  {copy.teamBarChange}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setFplDialogOpen(true)}
                className="mt-2 flex w-full items-center justify-between gap-2 rounded-xl border border-pitch/35 bg-pitch/12 px-2.5 py-1.5 text-start text-xs text-white/90 transition-colors hover:bg-pitch/20 sm:px-3"
              >
                <span className="flex min-w-0 items-center gap-1.5 font-semibold">
                  <UserPlus
                    aria-hidden="true"
                    className="size-3.5 shrink-0 text-pitch"
                  />
                  <span className="truncate">{copy.teamBarUnlinked}</span>
                </span>
                <span className="shrink-0 whitespace-nowrap rounded-full bg-pitch px-2 py-0.5 text-micro font-extrabold text-navy-deep">
                  {copy.teamBarUnlinkedShort}
                </span>
              </button>
            )
          ) : null}
        </Container>
      </section>

      {/* Auto-Pause / Capacity Shield View — hides ALL question inputs when >= 90% or manually paused */}
      {isServicePaused ? (
        <Container className="flex flex-1 items-center justify-center py-8 sm:py-12">
          <div className="ask-card-surface mx-auto w-full max-w-2xl rounded-3xl p-6 text-center sm:p-8">
            <div className="flex justify-center">
              <AskDoctorEmblem className="size-16 sm:size-18" />
            </div>

            <div className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-destructive/25 bg-destructive/8 px-3 py-1 text-micro font-extrabold text-destructive">
              <ShieldAlert aria-hidden="true" className="size-3.5" />
              <span>{copy.pausedPill}</span>
            </div>

            <h2 className="mt-3 font-sans text-xl font-black text-navy sm:text-2xl">
              {serviceStatus.reason === "manual_pause"
                ? copy.pausedManualTitle
                : copy.pausedQuotaTitle}
            </h2>

            <p className="mx-auto mt-2 max-w-lg text-xs leading-relaxed text-muted-foreground sm:text-sm">
              {serviceStatus.reason === "manual_pause"
                ? copy.pausedManualBody
                : copy.pausedQuotaBody}
            </p>

            <p className="mt-2 text-micro font-bold text-navy/75">
              {copy.pausedResetHint}
            </p>

            <div className="mt-6 border-t border-border/70 pt-5">
              <p className="text-micro font-extrabold text-muted-foreground">
                {copy.pausedExploreTitle}
              </p>
              <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <Link
                  href={localePath(locale, "/planner")}
                  className="ask-starter-chip flex flex-col items-center justify-center gap-1.5 rounded-2xl px-3 py-3 text-xs font-extrabold text-navy"
                >
                  <LayoutGrid
                    aria-hidden="true"
                    className="size-4 text-pitch-strong"
                  />
                  <span>{copy.pausedLinkPlanner}</span>
                </Link>
                <Link
                  href={localePath(locale, "/live")}
                  className="ask-starter-chip flex flex-col items-center justify-center gap-1.5 rounded-2xl px-3 py-3 text-xs font-extrabold text-navy"
                >
                  <Radio
                    aria-hidden="true"
                    className="size-4 text-pitch-strong"
                  />
                  <span>{copy.pausedLinkLive}</span>
                </Link>
                <Link
                  href={localePath(locale, "/players")}
                  className="ask-starter-chip flex flex-col items-center justify-center gap-1.5 rounded-2xl px-3 py-3 text-xs font-extrabold text-navy"
                >
                  <Users
                    aria-hidden="true"
                    className="size-4 text-pitch-strong"
                  />
                  <span>{copy.pausedLinkPlayers}</span>
                </Link>
                <Link
                  href={localePath(locale, "/fixtures")}
                  className="ask-starter-chip flex flex-col items-center justify-center gap-1.5 rounded-2xl px-3 py-3 text-xs font-extrabold text-navy"
                >
                  <CalendarDays
                    aria-hidden="true"
                    className="size-4 text-pitch-strong"
                  />
                  <span>{copy.pausedLinkFixtures}</span>
                </Link>
              </div>
            </div>

            {initialBootstrap.isStaff ? (
              <div className="mt-5">
                <Link
                  href={localePath("ar", "/admin/ask")}
                  className="btn-tactile-navy inline-flex h-10 items-center gap-2 rounded-xl px-4 text-xs font-extrabold"
                >
                  <Settings aria-hidden="true" className="size-4" />
                  <span>{copy.pausedAdminCta}</span>
                </Link>
              </div>
            ) : null}
          </div>
        </Container>
      ) : (
        /* Main Split Workspace: Desktop 30-Day Rail + Broadcast Chat Stage */
        <Container className="flex min-h-0 flex-1 py-4 sm:py-5">
        <div className="flex min-h-0 w-full flex-1 gap-5">
          {/* Desktop Persistent History Rail */}
          <aside className="ask-history-rail hidden w-[var(--ask-sidebar-w)] shrink-0 overflow-hidden rounded-2xl border border-border/80 bg-white shadow-2xs lg:sticky lg:top-20 lg:flex lg:flex-col">
            {historyListContent}
          </aside>

          {/* Center Chat Column */}
          <main className="flex min-w-0 flex-1 flex-col">
            <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col">
              {/* Empty Welcome State */}
              {messages.length === 0 ? (
                <div className="flex flex-1 flex-col items-center justify-center py-6 sm:py-10">
                  <AskDoctorEmblem className="size-16 sm:size-18" />
                  <h2 className="mt-4 text-center font-sans text-xl font-black text-navy sm:text-2xl">
                    {copy.emptyHeading}
                  </h2>
                  <p className="mt-1.5 max-w-lg text-center text-xs leading-relaxed text-muted-foreground sm:text-sm">
                    {copy.emptySubheading}
                  </p>

                  {/* 4 Dynamic Context-Aware Starter Chips */}
                  <div className="mt-6 grid w-full grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {starters.map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        disabled={isDailyExhausted || isStreaming}
                        onClick={() => void sendMessage(st.prompt)}
                        className="ask-starter-chip flex min-h-12 flex-col items-start justify-center rounded-2xl px-4 py-3 text-start disabled:cursor-not-allowed disabled:opacity-55"
                      >
                        <span className="text-xs font-extrabold text-navy sm:text-sm">
                          {st.label}
                        </span>
                        <span className="mt-0.5 line-clamp-1 text-micro text-muted-foreground">
                          {st.prompt}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                /* Conversation Stream */
                <div className="flex-1 space-y-5 pb-10">
                  {messages.map((msg, idx) => {
                    const isLatestAssistant =
                      msg.role === "assistant" && idx === messages.length - 1;

                    if (msg.role === "user") {
                      const bubbleDir = resolveAskTextDirection(
                        msg.content,
                        locale
                      );
                      return (
                        <div
                          key={msg.localId}
                          className="flex flex-col items-end gap-1.5"
                        >
                          {initialBootstrap.user ? (
                            <div className="flex items-center gap-1.5 px-1">
                              <span className="text-micro font-bold text-muted-foreground">
                                {copy.guided.speakerYou}
                              </span>
                              <UserAvatar
                                image={initialBootstrap.user.image}
                                name={initialBootstrap.user.name}
                                email={initialBootstrap.user.email ?? undefined}
                                className="size-5 bg-navy text-micro ring-2 ring-white shadow-2xs"
                              />
                            </div>
                          ) : null}
                          <div
                            dir={bubbleDir}
                            className="ask-user-bubble max-w-[85%] rounded-2xl rounded-ee-sm px-4 py-2.5 text-start text-sm font-semibold leading-relaxed sm:max-w-[78%] sm:text-base"
                          >
                            {msg.content}
                          </div>
                        </div>
                      );
                    }

                    return (
                      <article
                        key={msg.localId}
                        className="space-y-3"
                      >
                        {/* Live Tool-Step Progress or Bouncing Typing Dots */}
                        {msg.activeStep ? (
                          <div className="inline-flex items-center gap-2 rounded-full border border-pitch-strong/30 bg-white px-3 py-1.5 text-xs font-bold text-navy shadow-2xs">
                            <span
                              aria-hidden="true"
                              className="ask-status-dot size-2 rounded-full bg-pitch-strong"
                            />
                            <span>{copy.steps[msg.activeStep]}</span>
                          </div>
                        ) : msg.isStreaming && !msg.content ? (
                          <div
                            role="status"
                            aria-live="polite"
                            className="ask-card-surface inline-flex items-center gap-1.5 rounded-2xl rounded-ss-sm border-s-4 border-s-pitch-strong px-4 py-3.5"
                          >
                            <span aria-hidden="true" className="ask-typing-dot" />
                            <span aria-hidden="true" className="ask-typing-dot" />
                            <span aria-hidden="true" className="ask-typing-dot" />
                            <span className="sr-only">
                              {copy.guided.typingAnswer}
                            </span>
                          </div>
                        ) : null}

                        {/* Server-Verified Generative UI Cards */}
                        {msg.blocks.length > 0 ? (
                          <div className="space-y-3">
                            {msg.blocks.map((blk, bIdx) => (
                              <AskUiBlockView
                                key={`${msg.localId}-blk-${bIdx}`}
                                block={blk}
                                locale={locale}
                                onApplyManagerId={handleApplyManagerId}
                              />
                            ))}
                          </div>
                        ) : null}

                        {/* Streamed Tactical Verdict Prose */}
                        {msg.content ? (
                          <div className="ask-card-surface rounded-2xl p-4 sm:p-5">
                            <AskMarkdown
                              content={msg.content}
                              locale={locale}
                              isStreaming={msg.isStreaming}
                              showCursor={msg.isStreaming}
                            />

                            {/* Subtle Utility Row (Copy + Feedback) */}
                            {!msg.isStreaming && !msg.isError ? (
                              <div className="mt-3 flex items-center justify-between gap-2 border-t border-border/60 pt-2.5">
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleCopyText(
                                        msg.localId,
                                        msg.content
                                      )
                                    }
                                    className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-micro font-bold text-muted-foreground transition-colors hover:bg-muted hover:text-navy"
                                  >
                                    {copiedId === msg.localId ? (
                                      <>
                                        <Check
                                          aria-hidden="true"
                                          className="size-3.5 text-pitch-strong"
                                        />
                                        <span className="text-pitch-strong">
                                          {copy.copiedLabel}
                                        </span>
                                      </>
                                    ) : (
                                      <>
                                        <Copy
                                          aria-hidden="true"
                                          className="size-3.5"
                                        />
                                        <span>{copy.copyLabel}</span>
                                      </>
                                    )}
                                  </button>
                                </div>

                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleFeedback(
                                        msg.localId,
                                        msg.serverId,
                                        true
                                      )
                                    }
                                    aria-label={copy.helpfulLabel}
                                    className={cn(
                                      "inline-flex size-8 items-center justify-center rounded-lg transition-colors",
                                      msg.feedbackHelpful === true
                                        ? "bg-pitch-soft text-pitch-strong"
                                        : "text-muted-foreground hover:bg-muted hover:text-navy"
                                    )}
                                  >
                                    <ThumbsUp
                                      aria-hidden="true"
                                      className="size-3.5"
                                    />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleFeedback(
                                        msg.localId,
                                        msg.serverId,
                                        false
                                      )
                                    }
                                    aria-label={copy.notHelpfulLabel}
                                    className={cn(
                                      "inline-flex size-8 items-center justify-center rounded-lg transition-colors",
                                      msg.feedbackHelpful === false
                                        ? "bg-destructive/12 text-destructive"
                                        : "text-muted-foreground hover:bg-muted hover:text-navy"
                                    )}
                                  >
                                    <ThumbsDown
                                      aria-hidden="true"
                                      className="size-3.5"
                                    />
                                  </button>
                                </div>
                              </div>
                            ) : null}
                          </div>
                        ) : null}

                        {/* Error Banner + Clean In-Place Retry (shown even if partial stream interrupted) */}
                        {msg.isError ? (
                          <div className="rounded-2xl border border-destructive/30 bg-destructive/6 p-4">
                            <p className="text-xs font-semibold text-destructive sm:text-sm">
                              {msg.errorKind === "global_busy"
                                ? copy.globalBusyError
                                : copy.errorGeneric}
                            </p>
                            {lastFailedPrompt ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() =>
                                  void sendMessage(lastFailedPrompt, {
                                    replaceFailedTail: true,
                                  })
                                }
                                className="mt-2.5 h-8 gap-1.5 rounded-lg text-xs font-bold"
                              >
                                <RotateCcw
                                  aria-hidden="true"
                                  className="size-3.5"
                                />
                                <span>{copy.retryAction}</span>
                              </Button>
                            ) : null}
                          </div>
                        ) : null}

                        {/* Contextual Follow-Up Chips under Latest Assistant Message */}
                        {isLatestAssistant &&
                        !msg.isStreaming &&
                        !isDailyExhausted &&
                        msg.followUps.length > 0 ? (
                          <div className="space-y-1.5 pt-0.5">
                            <p className="text-micro font-bold text-muted-foreground">
                              {copy.followUpsTitle}
                            </p>
                            <div className="flex flex-wrap gap-2">
                              {msg.followUps.map((prompt, fIdx) => (
                                <button
                                  key={`${msg.localId}-fu-${fIdx}`}
                                  type="button"
                                  onClick={() => void sendMessage(prompt)}
                                  className="ask-starter-chip rounded-full px-3.5 py-1.5 text-xs font-bold text-navy"
                                >
                                  {prompt}
                                </button>
                              ))}
                            </div>
                          </div>
                        ) : null}
                      </article>
                    );
                  })}
                  <div ref={endAnchorRef} />
                </div>
              )}

              {/* Daily Limit Upgrade / Reset Banner */}
              {isDailyExhausted ? (
                <div className="mb-3 rounded-2xl border border-navy/15 bg-navy p-4 text-white shadow-sm">
                  <h3 className="text-sm font-extrabold">
                    {initialBootstrap.signedIn
                      ? copy.quotaUserTitle
                      : copy.quotaGuestTitle}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-white/80">
                    {initialBootstrap.signedIn
                      ? copy.quotaUserBody
                      : copy.quotaGuestBody}
                  </p>
                  {!initialBootstrap.signedIn ? (
                    <Link
                      href={signInHref}
                      className="btn-tactile-pitch mt-3 inline-flex h-9 items-center gap-1.5 rounded-xl px-4 text-xs font-extrabold"
                    >
                      <LogIn aria-hidden="true" className="size-3.5" />
                      <span>{copy.quotaGuestCta}</span>
                    </Link>
                  ) : null}
                </div>
              ) : null}

              {burstWarning ? (
                <p className="mb-2 text-center text-xs font-semibold text-destructive">
                  {copy.burstLimitMsg}
                </p>
              ) : null}

              {/* Sticky Bottom Broadcast Composer (full-bleed solid backdrop on mobile) */}
              <div className="ask-composer-sticky sticky z-20 -mx-4 px-4 pt-2 sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0">
                <form
                  onSubmit={handleFormSubmit}
                  className="ask-composer-dock flex items-end gap-2 rounded-2xl p-2"
                >
                  <textarea
                    ref={textareaRef}
                    rows={1}
                    maxLength={ASK_MAX_MESSAGE_CHARS}
                    value={inputValue}
                    onChange={(e) => setInputValue(e.target.value)}
                    onKeyDown={handleKeyDown}
                    disabled={isDailyExhausted}
                    placeholder={copy.placeholder}
                    className="max-h-[var(--ask-composer-max-h)] min-h-10 w-full resize-none bg-transparent px-2.5 py-2 text-sm text-navy placeholder:text-muted-foreground focus:outline-none disabled:cursor-not-allowed disabled:opacity-55 sm:text-base"
                  />

                  {isStreaming ? (
                    <button
                      type="button"
                      onClick={handleStopStreaming}
                      aria-label={copy.stopLabel}
                      className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-destructive text-white transition-transform hover:opacity-90 active:scale-95"
                    >
                      <Square aria-hidden="true" className="size-4 fill-current" />
                    </button>
                  ) : (
                    <button
                      type="submit"
                      disabled={isDailyExhausted || !inputValue.trim()}
                      aria-label={copy.sendLabel}
                      className="btn-tactile-pitch inline-flex size-10 shrink-0 items-center justify-center rounded-xl disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <ArrowUp aria-hidden="true" className="size-5" />
                    </button>
                  )}
                </form>

                <p className="mt-1.5 text-center text-micro text-muted-foreground">
                  {copy.disclaimer}
                </p>
              </div>
            </div>
          </main>
        </div>
      </Container>
      )}

      {/* Mobile Slide-Over History Sheet */}
      {!isServicePaused && historyOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            aria-hidden="true"
            onClick={() => setHistoryOpen(false)}
            className="absolute inset-0 bg-navy-deep/55 backdrop-blur-xs"
          />
          <div className="absolute inset-y-0 start-0 w-[84%] max-w-xs bg-white shadow-2xl">
            {historyListContent}
          </div>
        </div>
      ) : null}

      {/* Open-Access FPL Team ID Modal */}
      <AskFplIdDialog
        locale={locale}
        open={fplDialogOpen}
        onOpenChange={setFplDialogOpen}
        currentManagerId={manager?.managerId ?? null}
        canClear={manager?.source !== "account"}
        onApplyManagerId={handleApplyManagerId}
        onClearManagerId={handleClearManagerId}
      />
    </div>
  );
}
