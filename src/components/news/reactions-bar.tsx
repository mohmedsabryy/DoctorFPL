"use client";

import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type TouchEvent,
} from "react";
import { Copy, Share2 } from "lucide-react";
import {
  ReactionOutlineLikeIcon,
  ReactionSummaryCluster,
  ReactionVectorIcon,
} from "@/components/news/reaction-icons";
import {
  FacebookSocialIcon,
  TelegramSocialIcon,
  WhatsAppSocialIcon,
  XSocialIcon,
} from "@/components/social-icons";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import {
  EDITORIAL_REACTIONS,
  type EditorialReactionType,
  type ReactionCountsMap,
} from "@/lib/content-types";
import { toastError, toastSuccess } from "@/lib/toast";
import { cn } from "@/lib/utils";

const VALID_REACTION_LOOKUP = new Set<string>(EDITORIAL_REACTIONS);

function parseReactionAttribute(
  raw: string | null | undefined
): EditorialReactionType | null {
  if (raw && VALID_REACTION_LOOKUP.has(raw)) {
    return raw as EditorialReactionType;
  }
  return null;
}

/**
 * Icon-Only Facebook-Style Reaction & Share Bar:
 * - Circular Icon-Only Reaction Button (NO text label — outline Like when idle,
 *   selected 3D Facebook reaction icon when reacted).
 * - Long-press on mobile (`320ms` + slide-and-release scrub or tap) & mouse
 *   hover on desktop pop open the dark Facebook 7-reaction capsule tray.
 * - Top-3 overlapping emojis + count right beside the button.
 * - Circular Icon-Only Share button on `inline-end`.
 */
export function ReactionsBar({
  articleId,
  targetKind = "article",
  sharePath,
  shareTitle,
  locale,
  initialTotal,
  initialCounts,
  hydratedViewerReaction,
  onReactionMutated,
}: {
  articleId: string;
  targetKind?: "article" | "pressConference";
  sharePath: string;
  shareTitle: string;
  locale: Locale;
  initialTotal: number;
  initialCounts: ReactionCountsMap;
  hydratedViewerReaction?: EditorialReactionType | null;
  onReactionMutated?: (next: {
    total: number;
    counts: ReactionCountsMap;
    viewerReaction: EditorialReactionType | null;
  }) => void;
}) {
  const dict = getDictionary(locale);
  const copy = dict.news.reactions;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const hoverOpenTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hoverCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touchStartPosRef = useRef<{ x: number; y: number } | null>(null);
  const didLongPressRef = useRef(false);
  const suppressNextClickRef = useRef(false);
  const scrubbedTypeRef = useRef<EditorialReactionType | null>(null);

  const [total, setTotal] = useState(initialTotal);
  const [counts, setCounts] = useState<ReactionCountsMap>(initialCounts);
  const [viewerReaction, setViewerReaction] =
    useState<EditorialReactionType | null>(hydratedViewerReaction ?? null);
  const [poppedType, setPoppedType] = useState<EditorialReactionType | null>(
    null
  );
  const [pickerOpen, setPickerOpen] = useState(false);
  const [hoveredType, setHoveredType] =
    useState<EditorialReactionType | null>(null);
  const [breakdownOpen, setBreakdownOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [isBusy, setIsBusy] = useState(false);

  const clearTimers = () => {
    if (hoverOpenTimerRef.current) {
      clearTimeout(hoverOpenTimerRef.current);
      hoverOpenTimerRef.current = null;
    }
    if (hoverCloseTimerRef.current) {
      clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = null;
    }
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  useEffect(() => clearTimers, []);

  useEffect(() => {
    if (!pickerOpen && !breakdownOpen && !shareOpen) return;

    const handlePointerDownOutside = (e: Event) => {
      const node = containerRef.current;
      if (node && e.target instanceof Node && !node.contains(e.target)) {
        setPickerOpen(false);
        setHoveredType(null);
        setBreakdownOpen(false);
        setShareOpen(false);
      }
    };

    const handleEscape = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") {
        setPickerOpen(false);
        setHoveredType(null);
        setBreakdownOpen(false);
        setShareOpen(false);
      }
    };

    document.addEventListener("pointerdown", handlePointerDownOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDownOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [pickerOpen, breakdownOpen, shareOpen]);

  useEffect(() => {
    if (hydratedViewerReaction !== undefined) {
      setViewerReaction(hydratedViewerReaction);
    }
  }, [hydratedViewerReaction]);

  useEffect(() => {
    setTotal(initialTotal);
    setCounts(initialCounts);
  }, [initialTotal, initialCounts]);

  useEffect(() => {
    if (hydratedViewerReaction !== undefined) return;
    let cancelled = false;
    const queryKey =
      targetKind === "pressConference" ? "pressConferenceId" : "articleId";
    fetch(`/api/reactions?${queryKey}=${encodeURIComponent(articleId)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            ok?: boolean;
            summary?: {
              total: number;
              counts: ReactionCountsMap;
              viewerReaction: EditorialReactionType | null;
            };
          } | null
        ) => {
          if (cancelled || !data?.ok || !data.summary) return;
          setTotal(data.summary.total);
          setCounts(data.summary.counts);
          setViewerReaction(data.summary.viewerReaction);
        }
      )
      .catch(() => {
        // Non-fatal
      });

    return () => {
      cancelled = true;
    };
  }, [articleId, hydratedViewerReaction, targetKind]);

  const handleReact = async (type: EditorialReactionType) => {
    setPickerOpen(false);
    setHoveredType(null);
    setBreakdownOpen(false);

    if (isBusy) return;
    setIsBusy(true);

    const prevTotal = total;
    const prevCounts = { ...counts };
    const prevViewer = viewerReaction;

    const nextCounts: ReactionCountsMap = { ...counts };
    let nextTotal = total;
    let nextViewer: EditorialReactionType | null = type;

    if (viewerReaction === type) {
      nextCounts[type] = Math.max(0, (nextCounts[type] ?? 0) - 1);
      nextTotal = Math.max(0, nextTotal - 1);
      nextViewer = null;
    } else {
      if (viewerReaction) {
        nextCounts[viewerReaction] = Math.max(
          0,
          (nextCounts[viewerReaction] ?? 0) - 1
        );
      } else {
        nextTotal += 1;
      }
      nextCounts[type] = (nextCounts[type] ?? 0) + 1;
      setPoppedType(type);
      setTimeout(() => setPoppedType(null), 480);
    }

    setCounts(nextCounts);
    setTotal(nextTotal);
    setViewerReaction(nextViewer);
    onReactionMutated?.({
      total: nextTotal,
      counts: nextCounts,
      viewerReaction: nextViewer,
    });

    try {
      const payload =
        targetKind === "pressConference"
          ? { pressConferenceId: articleId, type }
          : { articleId, type };
      const res = await fetch("/api/reactions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        summary?: {
          total: number;
          counts: ReactionCountsMap;
          viewerReaction: EditorialReactionType | null;
        };
      };

      if (!res.ok || !json.ok || !json.summary) {
        setTotal(prevTotal);
        setCounts(prevCounts);
        setViewerReaction(prevViewer);
        onReactionMutated?.({
          total: prevTotal,
          counts: prevCounts,
          viewerReaction: prevViewer,
        });
        toastError("reaction-error", copy.errorToast);
        return;
      }

      setTotal(json.summary.total);
      setCounts(json.summary.counts);
      setViewerReaction(json.summary.viewerReaction);
      onReactionMutated?.(json.summary);
    } catch {
      setTotal(prevTotal);
      setCounts(prevCounts);
      setViewerReaction(prevViewer);
      onReactionMutated?.({
        total: prevTotal,
        counts: prevCounts,
        viewerReaction: prevViewer,
      });
      toastError("reaction-error", copy.errorToast);
    } finally {
      setIsBusy(false);
    }
  };

  // Desktop mouse hover intent handlers
  const handleMouseZoneEnter = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse") return;
    if (hoverCloseTimerRef.current) {
      clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = null;
    }
    if (pickerOpen) return;
    hoverOpenTimerRef.current = setTimeout(() => {
      setBreakdownOpen(false);
      setPickerOpen(true);
    }, 150);
  };

  const handleMouseZoneLeave = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse") return;
    if (hoverOpenTimerRef.current) {
      clearTimeout(hoverOpenTimerRef.current);
      hoverOpenTimerRef.current = null;
    }
    hoverCloseTimerRef.current = setTimeout(() => {
      setPickerOpen(false);
      setHoveredType(null);
    }, 240);
  };

  // Mobile long-press (`320ms`) + slide-to-scrub gesture handlers
  const handleTriggerTouchStart = (e: TouchEvent<HTMLButtonElement>) => {
    const touch = e.touches[0];
    if (!touch) return;
    touchStartPosRef.current = { x: touch.clientX, y: touch.clientY };
    didLongPressRef.current = false;
    scrubbedTypeRef.current = null;

    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = setTimeout(() => {
      didLongPressRef.current = true;
      setBreakdownOpen(false);
      setPickerOpen(true);
      if (typeof navigator !== "undefined" && "vibrate" in navigator) {
        try {
          navigator.vibrate(12);
        } catch {
          // Ignore vibration permission restrictions
        }
      }
    }, 320);
  };

  const handleTriggerTouchMove = (e: TouchEvent<HTMLButtonElement>) => {
    const touch = e.touches[0];
    if (!touch) return;

    if (!didLongPressRef.current) {
      const origin = touchStartPosRef.current;
      if (
        origin &&
        (Math.abs(touch.clientX - origin.x) > 10 ||
          Math.abs(touch.clientY - origin.y) > 10)
      ) {
        if (longPressTimerRef.current) {
          clearTimeout(longPressTimerRef.current);
          longPressTimerRef.current = null;
        }
      }
      return;
    }

    const el = document.elementFromPoint(touch.clientX, touch.clientY);
    const orbBtn = el?.closest("[data-reaction-type]");
    const matched = parseReactionAttribute(
      orbBtn?.getAttribute("data-reaction-type")
    );
    scrubbedTypeRef.current = matched;
    setHoveredType(matched);
  };

  const handleTriggerTouchEnd = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    touchStartPosRef.current = null;

    if (didLongPressRef.current) {
      suppressNextClickRef.current = true;
      const chosen = scrubbedTypeRef.current;
      didLongPressRef.current = false;
      scrubbedTypeRef.current = null;
      if (chosen) {
        void handleReact(chosen);
      }
    }
  };

  const handlePrimaryClick = () => {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      return;
    }
    if (viewerReaction) {
      void handleReact(viewerReaction);
    } else {
      void handleReact("LIKE");
    }
  };

  const handlePrimaryKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "ArrowUp") {
      e.preventDefault();
      setPickerOpen(true);
    }
  };

  const resolveShareFullUrl = () =>
    typeof window !== "undefined"
      ? new URL(sharePath, window.location.origin).toString()
      : sharePath;

  const handleCopyShareLink = async () => {
    setShareOpen(false);
    const fullUrl = resolveShareFullUrl();
    try {
      await navigator.clipboard.writeText(fullUrl);
      toastSuccess("article-link-copied", dict.news.linkCopiedToast);
    } catch {
      // Non-fatal
    }
  };

  const handleNativeShare = async () => {
    setShareOpen(false);
    const fullUrl = resolveShareFullUrl();
    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({ title: shareTitle, url: fullUrl });
        return;
      } catch {
        // User dismissed native share sheet
      }
    }
    await handleCopyShareLink();
  };

  const shareCopy = dict.news.telegramAlert;
  const openSocialShareTarget = (
    platform: "whatsapp" | "telegram" | "facebook" | "x"
  ) => {
    setShareOpen(false);
    const fullUrl = resolveShareFullUrl();
    const encUrl = encodeURIComponent(fullUrl);
    const encTitle = encodeURIComponent(shareTitle);
    const targetUrl =
      platform === "whatsapp"
        ? `https://wa.me/?text=${encodeURIComponent(`${shareTitle} ${fullUrl}`)}`
        : platform === "telegram"
          ? `https://t.me/share/url?url=${encUrl}&text=${encTitle}`
          : platform === "facebook"
            ? `https://www.facebook.com/sharer/sharer.php?u=${encUrl}`
            : `https://twitter.com/intent/tweet?url=${encUrl}&text=${encTitle}`;
    window.open(targetUrl, "_blank", "noopener,noreferrer");
  };

  const activeBreakdownTypes = EDITORIAL_REACTIONS.filter(
    (t) => (counts[t] ?? 0) > 0
  ).sort((a, b) => (counts[b] ?? 0) - (counts[a] ?? 0));

  const primaryAriaLabel = viewerReaction
    ? format(copy.removeReactionAria, { reaction: copy[viewerReaction] })
    : copy.defaultAction;

  return (
    <div
      ref={containerRef}
      className="relative flex flex-nowrap items-center justify-between gap-2 select-none"
    >
      {/* Start Side: Icon-Only Reaction Button + Top-3 Facebook Summary Cluster */}
      <div className="flex min-w-0 items-center gap-2">
        <div
          onPointerEnter={handleMouseZoneEnter}
          onPointerLeave={handleMouseZoneLeave}
          className="relative inline-flex"
        >
          {/* Floating Dark Facebook-Style 7-Orb Reaction Capsule */}
          {pickerOpen ? (
            <div
              role="toolbar"
              aria-label={copy.pickerAria}
              className="reaction-tray-popover absolute start-0 bottom-full z-30 mb-2 flex items-center gap-1 rounded-full px-2 py-1.5 sm:gap-1.5 sm:px-2.5"
            >
              {EDITORIAL_REACTIONS.map((type) => {
                const isSelected = viewerReaction === type;
                const isHovered = hoveredType === type;
                return (
                  <button
                    key={type}
                    type="button"
                    data-reaction-type={type}
                    data-hovered={isHovered ? "true" : "false"}
                    title={copy[type]}
                    aria-label={copy[type]}
                    aria-pressed={isSelected}
                    onPointerEnter={(e) => {
                      if (e.pointerType === "mouse") setHoveredType(type);
                    }}
                    onPointerLeave={(e) => {
                      if (e.pointerType === "mouse") setHoveredType(null);
                    }}
                    onClick={() => void handleReact(type)}
                    className="reaction-picker-orb inline-flex cursor-pointer items-center justify-center rounded-full p-0.5 focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
                  >
                    <ReactionVectorIcon
                      type={type}
                      className="size-8 sm:size-9"
                    />
                  </button>
                );
              })}
            </div>
          ) : null}

          <button
            type="button"
            title={primaryAriaLabel}
            aria-label={primaryAriaLabel}
            aria-pressed={Boolean(viewerReaction)}
            aria-expanded={pickerOpen}
            onContextMenu={(e) => e.preventDefault()}
            onTouchStart={handleTriggerTouchStart}
            onTouchMove={handleTriggerTouchMove}
            onTouchEnd={handleTriggerTouchEnd}
            onTouchCancel={handleTriggerTouchEnd}
            onClick={handlePrimaryClick}
            onKeyDown={handlePrimaryKeyDown}
            className={cn(
              "inline-flex size-8.5 shrink-0 cursor-pointer items-center justify-center rounded-full transition-all active:scale-95 focus-visible:ring-2 focus-visible:ring-action focus-visible:outline-none sm:size-9",
              viewerReaction
                ? "bg-transparent p-0"
                : "border border-slate-200 bg-white text-navy shadow-2xs hover:border-action hover:text-action",
              pickerOpen && "touch-none"
            )}
          >
            {viewerReaction ? (
              <ReactionVectorIcon
                type={viewerReaction}
                className={cn(
                  "size-7 sm:size-7.5",
                  poppedType === viewerReaction && "animate-reaction-pop"
                )}
              />
            ) : (
              <ReactionOutlineLikeIcon className="size-4" />
            )}
          </button>
        </div>

        {/* Top-3 Overlapping Reactions + Count (Exact Facebook Style) */}
        {total > 0 ? (
          <div className="relative inline-flex items-center">
            <ReactionSummaryCluster
              total={total}
              counts={counts}
              ariaLabel={format(copy.summaryAria, { count: total })}
              onClick={() => {
                setPickerOpen(false);
                setBreakdownOpen((prev) => !prev);
              }}
            />

            {breakdownOpen && activeBreakdownTypes.length > 0 ? (
              <div className="reaction-breakdown-popover absolute start-0 bottom-full z-30 mb-2 flex items-center gap-2.5 rounded-2xl px-3 py-2">
                {activeBreakdownTypes.map((type) => (
                  <span
                    key={type}
                    className="inline-flex items-center gap-1 text-xs font-extrabold tabular-nums text-navy"
                  >
                    <ReactionVectorIcon type={type} className="size-4.5" />
                    <span>{counts[type]}</span>
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* End Side: Icon-Only Circular Share Button + Multi-Platform Share Popover */}
      <div className="relative inline-flex">
        {shareOpen ? (
          <div
            role="menu"
            aria-label={shareCopy.shareMenuTitle}
            className="reaction-breakdown-popover absolute end-0 bottom-full z-30 mb-2 flex w-44 flex-col gap-0.5 rounded-2xl p-1.5"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => openSocialShareTarget("whatsapp")}
              className="flex cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-bold text-navy transition-colors hover:bg-slate-100"
            >
              <WhatsAppSocialIcon className="size-4 text-pitch-strong" />
              <span>{shareCopy.shareWhatsApp}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => openSocialShareTarget("telegram")}
              className="flex cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-bold text-navy transition-colors hover:bg-slate-100"
            >
              <TelegramSocialIcon className="size-4 text-sky-strong" />
              <span>{shareCopy.shareTelegram}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => openSocialShareTarget("facebook")}
              className="flex cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-bold text-navy transition-colors hover:bg-slate-100"
            >
              <FacebookSocialIcon className="size-4 text-action" />
              <span>{shareCopy.shareFacebook}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => openSocialShareTarget("x")}
              className="flex cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-bold text-navy transition-colors hover:bg-slate-100"
            >
              <XSocialIcon className="size-3.5 text-navy" />
              <span>{shareCopy.shareX}</span>
            </button>
            <div className="my-0.5 h-px bg-slate-200/80" />
            <button
              type="button"
              role="menuitem"
              onClick={() => void handleCopyShareLink()}
              className="flex cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-bold text-navy transition-colors hover:bg-slate-100"
            >
              <Copy aria-hidden="true" className="size-3.5 text-slate-600" />
              <span>{shareCopy.shareCopyLink}</span>
            </button>
            {typeof navigator !== "undefined" && "share" in navigator ? (
              <button
                type="button"
                role="menuitem"
                onClick={() => void handleNativeShare()}
                className="flex cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-bold text-navy transition-colors hover:bg-slate-100"
              >
                <Share2 aria-hidden="true" className="size-3.5 text-slate-600" />
                <span>{shareCopy.shareNative}</span>
              </button>
            ) : null}
          </div>
        ) : null}

        <button
          type="button"
          title={dict.news.shareArticle}
          aria-label={dict.news.shareArticle}
          aria-expanded={shareOpen}
          onClick={() => {
            setPickerOpen(false);
            setBreakdownOpen(false);
            setShareOpen((prev) => !prev);
          }}
          className="inline-flex size-8.5 shrink-0 cursor-pointer items-center justify-center rounded-full border border-slate-200 bg-white text-navy shadow-2xs transition-all hover:border-action hover:text-action active:scale-95 focus-visible:ring-2 focus-visible:ring-action focus-visible:outline-none sm:size-9"
        >
          <Share2 aria-hidden="true" className="size-4" />
        </button>
      </div>
    </div>
  );
}
