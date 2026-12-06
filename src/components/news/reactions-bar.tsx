"use client";

import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type TouchEvent,
} from "react";
import { Share2 } from "lucide-react";
import {
  ReactionOutlineLikeIcon,
  ReactionSummaryCluster,
  ReactionVectorIcon,
} from "@/components/news/reaction-icons";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import {
  EDITORIAL_REACTIONS,
  type EditorialReactionType,
  type ReactionCountsMap,
} from "@/lib/content-types";
import { toastError, toastSuccess } from "@/lib/toast";
import { cn } from "@/lib/utils";

const ACTIVE_BUTTON_CLASS: Record<EditorialReactionType, string> = {
  LIKE: "reaction-active-like",
  LOVE: "reaction-active-love",
  HAHA: "reaction-active-amber",
  FIRE: "reaction-active-fire",
  WOW: "reaction-active-amber",
  SAD: "reaction-active-amber",
};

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
 * Facebook-Style Tactile Reaction & Share Bar:
 * - Single primary `أعجبني` / `Like` button:
 *   - 1-tap toggles `LIKE` (or clears the active reaction if already reacted).
 *   - Mobile long-press (`320ms`) pops open the 6-orb Reaction Tray above the
 *     button, supporting both drag-and-release finger scrub AND lift-then-tap.
 *   - Desktop mouse hover (`150ms` intent) pops open the 6-orb Reaction Tray.
 *   - Once chosen, the button transforms into the selected reaction's 3D icon
 *     and localized label (`أحببته`, `أضحكني`, `نار`, `واو`, `أحزنني`).
 * - Top-3 overlapping emojis + total counter right beside the button, clickable
 *   to view per-reaction counts.
 * - Balanced `مشاركة` / `Share` pill button on `inline-end`.
 */
export function ReactionsBar({
  articleId,
  sharePath,
  shareTitle,
  locale,
  initialTotal,
  initialCounts,
  hydratedViewerReaction,
  onReactionMutated,
}: {
  articleId: string;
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
    if (!pickerOpen && !breakdownOpen) return;

    const handlePointerDownOutside = (e: Event) => {
      const node = containerRef.current;
      if (node && e.target instanceof Node && !node.contains(e.target)) {
        setPickerOpen(false);
        setHoveredType(null);
        setBreakdownOpen(false);
      }
    };

    const handleEscape = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") {
        setPickerOpen(false);
        setHoveredType(null);
        setBreakdownOpen(false);
      }
    };

    document.addEventListener("pointerdown", handlePointerDownOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDownOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [pickerOpen, breakdownOpen]);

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
    fetch(`/api/reactions?articleId=${encodeURIComponent(articleId)}`)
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
  }, [articleId, hydratedViewerReaction]);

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
      const res = await fetch("/api/reactions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ articleId, type }),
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

  const handleShare = async () => {
    const fullUrl =
      typeof window !== "undefined"
        ? new URL(sharePath, window.location.origin).toString()
        : sharePath;

    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({ title: shareTitle, url: fullUrl });
        return;
      } catch {
        // User dismissed native share sheet
      }
    }

    try {
      await navigator.clipboard.writeText(fullUrl);
      toastSuccess("article-link-copied", dict.news.linkCopiedToast);
    } catch {
      // Non-fatal
    }
  };

  const activeBreakdownTypes = EDITORIAL_REACTIONS.filter(
    (t) => (counts[t] ?? 0) > 0
  ).sort((a, b) => (counts[b] ?? 0) - (counts[a] ?? 0));

  const primaryLabel = viewerReaction
    ? copy[viewerReaction]
    : copy.defaultAction;
  const primaryAriaLabel = viewerReaction
    ? format(copy.removeReactionAria, { reaction: copy[viewerReaction] })
    : copy.defaultAction;

  return (
    <div
      ref={containerRef}
      className="relative flex flex-nowrap items-center justify-between gap-2 select-none"
    >
      {/* Start Side: Primary Like/Reaction Trigger + Top-3 Summary Cluster */}
      <div className="flex min-w-0 items-center gap-1.5">
        <div
          onPointerEnter={handleMouseZoneEnter}
          onPointerLeave={handleMouseZoneLeave}
          className="relative inline-flex"
        >
          {/* Floating Facebook-Style 6-Orb Reaction Tray */}
          {pickerOpen ? (
            <div
              role="toolbar"
              aria-label={copy.pickerAria}
              className="reaction-tray-popover absolute start-0 bottom-full z-30 mb-2 flex items-center gap-1 rounded-full px-2 py-1.5"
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
                    className={cn(
                      "reaction-picker-orb inline-flex cursor-pointer items-center justify-center rounded-full p-0.5 focus-visible:ring-2 focus-visible:ring-action focus-visible:outline-none",
                      isSelected && "ring-2 ring-action"
                    )}
                  >
                    {isHovered ? (
                      <span className="pointer-events-none absolute -top-6 rounded-full bg-navy-deep px-2 py-0.5 text-micro font-bold whitespace-nowrap text-white shadow-xs">
                        {copy[type]}
                      </span>
                    ) : null}
                    <ReactionVectorIcon
                      type={type}
                      className="size-8 sm:size-8.5"
                    />
                  </button>
                );
              })}
            </div>
          ) : null}

          <button
            type="button"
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
              "reaction-trigger-btn inline-flex h-8.5 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-extrabold whitespace-nowrap focus-visible:ring-2 focus-visible:ring-action focus-visible:outline-none sm:h-9 sm:px-3.5",
              viewerReaction && ACTIVE_BUTTON_CLASS[viewerReaction],
              pickerOpen && "touch-none"
            )}
          >
            {viewerReaction ? (
              <ReactionVectorIcon
                type={viewerReaction}
                className={cn(
                  "size-5",
                  poppedType === viewerReaction && "animate-reaction-pop"
                )}
              />
            ) : (
              <ReactionOutlineLikeIcon className="size-4" />
            )}
            <span>{primaryLabel}</span>
          </button>
        </div>

        {/* Top-3 Overlapping Emojis + Total Counter */}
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

      {/* End Side: Balanced Tactile Share Pill */}
      <button
        type="button"
        title={dict.news.shareArticle}
        aria-label={dict.news.shareArticle}
        onClick={handleShare}
        className="reaction-trigger-btn inline-flex h-8.5 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-extrabold whitespace-nowrap focus-visible:ring-2 focus-visible:ring-action focus-visible:outline-none sm:h-9 sm:px-3.5"
      >
        <Share2 aria-hidden="true" className="size-3.5" />
        <span>{dict.news.shareArticle}</span>
      </button>
    </div>
  );
}
