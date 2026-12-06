"use client";

import { useId } from "react";
import {
  EDITORIAL_REACTIONS,
  type EditorialReactionType,
  type ReactionCountsMap,
} from "@/lib/content-types";
import { cn } from "@/lib/utils";

/**
 * Clean outline thumbs-up icon for the un-reacted circular reaction trigger.
 */
export function ReactionOutlineLikeIcon({
  className,
}: {
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={cn("size-4.5 shrink-0", className)}
    >
      <path d="M7 10v12" />
      <path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z" />
    </svg>
  );
}

/**
 * Facebook-authentic 3D vector reaction icons:
 * `LIKE · LOVE · FIRE · HAHA · WOW · SAD · ANGRY`.
 * Uses `useId()` per instance so SVG `<defs>` IDs never collide across cards.
 */
export function ReactionVectorIcon({
  type,
  className,
}: {
  type: EditorialReactionType;
  className?: string;
}) {
  const uid = useId().replace(/:/g, "");

  switch (type) {
    case "LIKE": {
      const bgId = `fb-like-${uid}`;
      return (
        <svg
          viewBox="0 0 32 32"
          fill="none"
          aria-hidden="true"
          className={cn("size-7 shrink-0", className)}
        >
          <defs>
            <linearGradient id={bgId} x1="50%" y1="0%" x2="50%" y2="100%">
              <stop offset="0%" stopColor="var(--color-react-like-top)" />
              <stop offset="55%" stopColor="var(--color-react-like-mid)" />
              <stop offset="100%" stopColor="var(--color-react-like-bot)" />
            </linearGradient>
          </defs>
          <circle cx="16" cy="16" r="15" fill={`url(#${bgId})`} />
          {/* Rounded separated cuff */}
          <rect
            x="7.3"
            y="14.2"
            width="3.6"
            height="9.2"
            rx="1.35"
            fill="var(--color-white)"
          />
          {/* Smooth Facebook thumbs-up hand */}
          <path
            d="M12.6 14.45 15.15 9.2c.36-.72 1.15-1.08 1.92-.85.85.25 1.38 1.08 1.24 1.95l-.46 2.95h3.88c1.38 0 2.38 1.26 2.07 2.6l-1.22 5.25a2.25 2.25 0 0 1-2.2 1.75h-6.88a.9.9 0 0 1-.9-.9v-7.5Z"
            fill="var(--color-white)"
          />
        </svg>
      );
    }

    case "LOVE": {
      const bgId = `fb-love-${uid}`;
      return (
        <svg
          viewBox="0 0 32 32"
          fill="none"
          aria-hidden="true"
          className={cn("size-7 shrink-0", className)}
        >
          <defs>
            <linearGradient id={bgId} x1="50%" y1="0%" x2="50%" y2="100%">
              <stop offset="0%" stopColor="var(--color-react-love-top)" />
              <stop offset="55%" stopColor="var(--color-react-love-mid)" />
              <stop offset="100%" stopColor="var(--color-react-love-bot)" />
            </linearGradient>
          </defs>
          <circle cx="16" cy="16" r="15" fill={`url(#${bgId})`} />
          <path
            d="M16 24.1c-.48 0-7.8-4.65-7.8-10.35 0-3.05 2.36-5.15 4.95-5.15 1.52 0 2.44.8 2.85 1.68.41-.88 1.33-1.68 2.85-1.68 2.59 0 4.95 2.1 4.95 5.15 0 5.7-7.32 10.35-7.8 10.35Z"
            fill="var(--color-white)"
          />
        </svg>
      );
    }

    case "FIRE": {
      const bgId = `fb-fire-${uid}`;
      const coreId = `fb-fire-core-${uid}`;
      return (
        <svg
          viewBox="0 0 32 32"
          fill="none"
          aria-hidden="true"
          className={cn("size-7 shrink-0", className)}
        >
          <defs>
            <linearGradient id={bgId} x1="50%" y1="0%" x2="50%" y2="100%">
              <stop offset="0%" stopColor="var(--color-react-fire-top)" />
              <stop offset="55%" stopColor="var(--color-react-fire-mid)" />
              <stop offset="100%" stopColor="var(--color-react-fire-bot)" />
            </linearGradient>
            <linearGradient id={coreId} x1="50%" y1="0%" x2="50%" y2="100%">
              <stop offset="0%" stopColor="var(--color-white)" />
              <stop offset="52%" stopColor="var(--color-react-fire-core)" />
              <stop offset="100%" stopColor="var(--color-gold)" />
            </linearGradient>
          </defs>
          <circle cx="16" cy="16" r="15" fill={`url(#${bgId})`} />
          <path
            d="M16.75 6.1c.44 3.1-1.02 5.1-2.64 6.74-1.68 1.7-3.11 3.45-3.11 5.96a5.15 5.15 0 0 0 10.3 0c0-2.08-.93-3.88-2.18-5.16.22 1.54-.63 2.68-1.84 2.68-1.16 0-1.94-.92-1.78-2.24.16-1.44 1.25-2.64 2-3.98.68-1.22.74-2.64-.75-4Z"
            fill={`url(#${coreId})`}
          />
        </svg>
      );
    }

    case "HAHA": {
      const bgId = `fb-haha-bg-${uid}`;
      const mouthClipId = `fb-haha-mouth-${uid}`;
      return (
        <svg
          viewBox="0 0 32 32"
          fill="none"
          aria-hidden="true"
          className={cn("size-7 shrink-0", className)}
        >
          <defs>
            <radialGradient id={bgId} cx="50%" cy="28%" r="76%">
              <stop offset="0%" stopColor="var(--color-react-face-top)" />
              <stop offset="58%" stopColor="var(--color-react-face-mid)" />
              <stop offset="100%" stopColor="var(--color-react-face-bot)" />
            </radialGradient>
            <clipPath id={mouthClipId}>
              <path d="M7.6 16.7Q16 17.35 24.4 16.7C24.05 23.25 20.4 26.4 16 26.4c-4.4 0-8.05-3.15-8.4-9.7Z" />
            </clipPath>
          </defs>
          <circle cx="16" cy="16" r="15" fill={`url(#${bgId})`} />
          {/* Squinting happy > < eyes */}
          <path
            d="M8.1 10.8 12.6 12.95 8.3 14.9M23.9 10.8l-4.5 2.15 4.3 1.95"
            stroke="var(--color-react-feature)"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {/* Deep espresso mouth + clipped coral-pink tongue (exact Facebook Haha) */}
          <path
            d="M7.6 16.7Q16 17.35 24.4 16.7C24.05 23.25 20.4 26.4 16 26.4c-4.4 0-8.05-3.15-8.4-9.7Z"
            fill="var(--color-react-feature)"
          />
          <ellipse
            cx="16"
            cy="24.55"
            rx="6.25"
            ry="4.15"
            fill="var(--color-react-tongue)"
            clipPath={`url(#${mouthClipId})`}
          />
        </svg>
      );
    }

    case "WOW": {
      const bgId = `fb-wow-${uid}`;
      return (
        <svg
          viewBox="0 0 32 32"
          fill="none"
          aria-hidden="true"
          className={cn("size-7 shrink-0", className)}
        >
          <defs>
            <radialGradient id={bgId} cx="50%" cy="28%" r="76%">
              <stop offset="0%" stopColor="var(--color-react-face-top)" />
              <stop offset="58%" stopColor="var(--color-react-face-mid)" />
              <stop offset="100%" stopColor="var(--color-react-face-bot)" />
            </radialGradient>
          </defs>
          <circle cx="16" cy="16" r="15" fill={`url(#${bgId})`} />
          {/* Arched surprised eyebrows */}
          <path
            d="M8.8 8.7q2.2-1.85 4.4-.15M18.8 8.55q2.2-1.7 4.4.15"
            stroke="var(--color-react-feature)"
            strokeWidth="1.65"
            strokeLinecap="round"
          />
          {/* Dark oval eyes */}
          <ellipse
            cx="11.1"
            cy="12.8"
            rx="1.8"
            ry="2.35"
            fill="var(--color-react-feature)"
          />
          <ellipse
            cx="20.9"
            cy="12.8"
            rx="1.8"
            ry="2.35"
            fill="var(--color-react-feature)"
          />
          {/* Pure vertical oval mouth (exact Facebook Wow) */}
          <ellipse
            cx="16"
            cy="21.35"
            rx="3.45"
            ry="4.65"
            fill="var(--color-react-feature)"
          />
        </svg>
      );
    }

    case "SAD": {
      const bgId = `fb-sad-${uid}`;
      const tearId = `fb-sad-tear-${uid}`;
      return (
        <svg
          viewBox="0 0 32 32"
          fill="none"
          aria-hidden="true"
          className={cn("size-7 shrink-0", className)}
        >
          <defs>
            <radialGradient id={bgId} cx="50%" cy="28%" r="76%">
              <stop offset="0%" stopColor="var(--color-react-face-top)" />
              <stop offset="58%" stopColor="var(--color-react-face-mid)" />
              <stop offset="100%" stopColor="var(--color-react-face-bot)" />
            </radialGradient>
            <linearGradient id={tearId} x1="50%" y1="0%" x2="50%" y2="100%">
              <stop offset="0%" stopColor="var(--color-react-tear-top)" />
              <stop offset="100%" stopColor="var(--color-react-tear-bot)" />
            </linearGradient>
          </defs>
          <circle cx="16" cy="16" r="15" fill={`url(#${bgId})`} />
          {/* Worried downward outer brows */}
          <path
            d="M7.8 13.5q2.4-2.15 5.3-1.75M24.2 13.5q-2.4-2.15-5.3-1.75"
            stroke="var(--color-react-feature)"
            strokeWidth="1.65"
            strokeLinecap="round"
          />
          {/* Lower-set sad eyes */}
          <ellipse
            cx="11"
            cy="16.4"
            rx="1.85"
            ry="2.1"
            fill="var(--color-react-feature)"
          />
          <ellipse
            cx="21"
            cy="16.4"
            rx="1.85"
            ry="2.1"
            fill="var(--color-react-feature)"
          />
          {/* Small sad downward frown */}
          <path
            d="M12.7 23.6q3.3-2.35 6.6 0"
            stroke="var(--color-react-feature)"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          {/* Glossy cyan teardrop under outer eye */}
          <path
            d="M8.9 18.1c1.15 1.85 2.1 3.2 2.1 4.35a2.1 2.1 0 1 1-4.2 0c0-1.15.95-2.5 2.1-4.35Z"
            fill={`url(#${tearId})`}
          />
          <circle
            cx="8.25"
            cy="22"
            r="0.5"
            fill="var(--color-white)"
            fillOpacity="0.8"
          />
        </svg>
      );
    }

    case "ANGRY": {
      const bgId = `fb-angry-${uid}`;
      return (
        <svg
          viewBox="0 0 32 32"
          fill="none"
          aria-hidden="true"
          className={cn("size-7 shrink-0", className)}
        >
          <defs>
            <linearGradient id={bgId} x1="50%" y1="0%" x2="50%" y2="100%">
              <stop offset="0%" stopColor="var(--color-react-angry-top)" />
              <stop offset="52%" stopColor="var(--color-react-angry-mid)" />
              <stop offset="100%" stopColor="var(--color-react-angry-bot)" />
            </linearGradient>
          </defs>
          <circle cx="16" cy="16" r="15" fill={`url(#${bgId})`} />
          {/* Plunging V-angled furrowed brows */}
          <path
            d="M7.4 13.7q3.8 1.15 7.1 2.85M24.6 13.7q-3.8 1.15-7.1 2.85"
            stroke="var(--color-react-feature)"
            strokeWidth="2.05"
            strokeLinecap="round"
          />
          {/* Intense eyes tucked beneath brows */}
          <ellipse
            cx="11.2"
            cy="17.65"
            rx="1.85"
            ry="1.75"
            fill="var(--color-react-feature)"
          />
          <ellipse
            cx="20.8"
            cy="17.65"
            rx="1.85"
            ry="1.75"
            fill="var(--color-react-feature)"
          />
          {/* Tight angry frown */}
          <path
            d="M12.3 23.5q3.7-1.8 7.4 0"
            stroke="var(--color-react-feature)"
            strokeWidth="1.9"
            strokeLinecap="round"
          />
        </svg>
      );
    }
  }
}

/**
 * Facebook-style top-3 reaction summary cluster:
 * Gentle edge kiss + crisp thin cutout ring so every emoji's full
 * face stays clearly visible without eating half the adjacent icon.
 */
export function ReactionSummaryCluster({
  total,
  counts,
  ariaLabel,
  onClick,
  className,
}: {
  total: number;
  counts: ReactionCountsMap;
  ariaLabel?: string;
  onClick?: () => void;
  className?: string;
}) {
  if (total <= 0) return null;

  const activeTypes = EDITORIAL_REACTIONS.filter((t) => (counts[t] ?? 0) > 0)
    .sort((a, b) => (counts[b] ?? 0) - (counts[a] ?? 0))
    .slice(0, 3);

  const inner = (
    <>
      <span className="flex items-center">
        {activeTypes.map((type, idx) => (
          <span
            key={type}
            style={{ zIndex: 3 - idx }}
            className={cn(
              "reaction-cluster-item relative",
              idx > 0 && "reaction-cluster-overlap"
            )}
          >
            <ReactionVectorIcon type={type} className="size-4.5" />
          </span>
        ))}
      </span>
      <span className="text-xs font-semibold tabular-nums text-slate-600">
        {total}
      </span>
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        aria-label={ariaLabel}
        onClick={onClick}
        className={cn(
          "inline-flex cursor-pointer items-center gap-1.5 rounded-full px-1.5 py-0.5 transition-colors hover:bg-slate-200/60 focus-visible:ring-2 focus-visible:ring-action focus-visible:outline-none",
          className
        )}
      >
        {inner}
      </button>
    );
  }

  return (
    <div className={cn("inline-flex items-center gap-1.5", className)}>
      {inner}
    </div>
  );
}
