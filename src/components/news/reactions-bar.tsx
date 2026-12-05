"use client";

import { useEffect, useState } from "react";
import { Share2 } from "lucide-react";
import { ReactionVectorIcon } from "@/components/news/reaction-icons";
import type { Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import {
  EDITORIAL_REACTIONS,
  type EditorialReactionType,
  type ReactionCountsMap,
} from "@/lib/content-types";
import { toastError, toastSuccess } from "@/lib/toast";
import { cn } from "@/lib/utils";

/**
 * Compact single-row social action bar:
 * - `inline-start` (Right in Arabic, Left in English): 5 expressive 3D orbs
 *   tightly grouped + compact total reaction badge.
 * - `inline-end` (Left in Arabic, Right in English): Icon-only circular Share
 *   button — guaranteed single-line (`flex-nowrap`) on narrow phones.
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

  const [total, setTotal] = useState(initialTotal);
  const [counts, setCounts] = useState<ReactionCountsMap>(initialCounts);
  const [viewerReaction, setViewerReaction] =
    useState<EditorialReactionType | null>(hydratedViewerReaction ?? null);
  const [poppedType, setPoppedType] = useState<EditorialReactionType | null>(
    null
  );
  const [isBusy, setIsBusy] = useState(false);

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
    if (isBusy) return;
    setIsBusy(true);

    const prevTotal = total;
    const prevCounts = { ...counts };
    const prevViewer = viewerReaction;

    const nextCounts = { ...counts };
    let nextTotal = total;
    let nextViewer: EditorialReactionType | null = type;

    if (viewerReaction === type) {
      nextCounts[type] = Math.max(0, nextCounts[type] - 1);
      nextTotal = Math.max(0, nextTotal - 1);
      nextViewer = null;
    } else {
      if (viewerReaction) {
        nextCounts[viewerReaction] = Math.max(
          0,
          nextCounts[viewerReaction] - 1
        );
      } else {
        nextTotal += 1;
      }
      nextCounts[type] += 1;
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

  return (
    <div className="flex flex-nowrap items-center justify-between gap-2">
      {/* Start Side: Compact 5-Orb Capsule + Total Count */}
      <div className="flex min-w-0 items-center gap-1.5">
        <div className="reaction-dock-pill inline-flex items-center gap-0.5 rounded-full px-1 py-0.5">
          {EDITORIAL_REACTIONS.map((type) => {
            const isSelected = viewerReaction === type;
            return (
              <button
                key={type}
                type="button"
                title={copy[type]}
                aria-label={copy[type]}
                aria-pressed={isSelected}
                onClick={() => handleReact(type)}
                className={cn(
                  "reaction-orb-btn inline-flex items-center justify-center rounded-full p-0.5 focus-visible:ring-2 focus-visible:ring-action focus-visible:outline-none",
                  isSelected && "reaction-orb-selected"
                )}
              >
                <ReactionVectorIcon
                  type={type}
                  className={cn(
                    "size-5.5 sm:size-6",
                    poppedType === type && "animate-reaction-pop"
                  )}
                />
              </button>
            );
          })}
        </div>

        {total > 0 ? (
          <span className="shrink-0 rounded-full bg-slate-200/75 px-2 py-0.5 text-chip-gw font-extrabold tabular-nums text-navy">
            {total}
          </span>
        ) : null}
      </div>

      {/* End Side: Icon-Only Circular Share Button */}
      <button
        type="button"
        title={dict.news.shareArticle}
        aria-label={dict.news.shareArticle}
        onClick={handleShare}
        className="inline-flex size-8.5 shrink-0 cursor-pointer items-center justify-center rounded-full border border-slate-200 bg-white text-navy shadow-2xs transition-all hover:border-action hover:text-action active:scale-95 focus-visible:ring-2 focus-visible:ring-action focus-visible:outline-none sm:size-9"
      >
        <Share2 aria-hidden="true" className="size-4" />
      </button>
    </div>
  );
}
