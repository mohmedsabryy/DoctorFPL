"use client";

import { useId } from "react";
import {
  EDITORIAL_REACTIONS,
  type EditorialReactionType,
  type ReactionCountsMap,
} from "@/lib/content-types";
import { cn } from "@/lib/utils";

/**
 * Clean outline thumbs-up icon for the un-reacted default `أعجبني` / `Like` state.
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
 * Rich multi-stop 3D expressive vector reaction orbs
 * (`Like · Love · Haha · Fire · Wow · Sad`).
 * Uses `useId()` per instance so radial/linear gradient IDs never collide when
 * multiple timeline cards are rendered on the same page.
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
      const bgId = `rk-like-bg-${uid}`;
      const shineId = `rk-like-sh-${uid}`;
      return (
        <svg
          viewBox="0 0 32 32"
          fill="none"
          aria-hidden="true"
          className={cn("size-7 shrink-0", className)}
        >
          <defs>
            <radialGradient id={bgId} cx="35%" cy="22%" r="78%">
              <stop offset="0%" stopColor="var(--color-react-like-top)" />
              <stop offset="55%" stopColor="var(--color-react-like-mid)" />
              <stop offset="100%" stopColor="var(--color-react-like-bot)" />
            </radialGradient>
            <linearGradient id={shineId} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop
                offset="0%"
                stopColor="var(--color-white)"
                stopOpacity="0.42"
              />
              <stop
                offset="100%"
                stopColor="var(--color-white)"
                stopOpacity="0"
              />
            </linearGradient>
          </defs>
          <circle cx="16" cy="16" r="15" fill={`url(#${bgId})`} />
          <ellipse
            cx="16"
            cy="8.2"
            rx="9.5"
            ry="4.6"
            fill={`url(#${shineId})`}
          />
          <path
            d="M9.2 14.6h2.4c.44 0 .8.36.8.8v7.4c0 .44-.36.8-.8.8H9.2a1.2 1.2 0 0 1-1.2-1.2v-6.6c0-.66.54-1.2 1.2-1.2Zm4.5 7.95V14.3l2.48-4.72c.34-.65 1.08-.98 1.8-.78.78.22 1.27.98 1.15 1.78l-.43 2.82h3.58c1.28 0 2.22 1.18 1.93 2.43l-1.16 5.05a2.1 2.1 0 0 1-2.05 1.62H14.5a.8.8 0 0 1-.8-.95Z"
            fill="var(--color-white)"
          />
        </svg>
      );
    }

    case "LOVE": {
      const bgId = `rk-love-bg-${uid}`;
      const shineId = `rk-love-sh-${uid}`;
      return (
        <svg
          viewBox="0 0 32 32"
          fill="none"
          aria-hidden="true"
          className={cn("size-7 shrink-0", className)}
        >
          <defs>
            <radialGradient id={bgId} cx="35%" cy="22%" r="78%">
              <stop offset="0%" stopColor="var(--color-react-love-top)" />
              <stop offset="56%" stopColor="var(--color-react-love-mid)" />
              <stop offset="100%" stopColor="var(--color-react-love-bot)" />
            </radialGradient>
            <linearGradient id={shineId} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop
                offset="0%"
                stopColor="var(--color-white)"
                stopOpacity="0.4"
              />
              <stop
                offset="100%"
                stopColor="var(--color-white)"
                stopOpacity="0"
              />
            </linearGradient>
          </defs>
          <circle cx="16" cy="16" r="15" fill={`url(#${bgId})`} />
          <ellipse
            cx="16"
            cy="8.2"
            rx="9.5"
            ry="4.6"
            fill={`url(#${shineId})`}
          />
          <path
            d="M16 23.8s-6.8-4.22-8.28-8.18c-1.1-2.96.58-6.02 3.68-6.32 1.88-.18 3.55.78 4.6 2.22 1.05-1.44 2.72-2.4 4.6-2.22 3.1.3 4.78 3.36 3.68 6.32-1.48 3.96-8.28 8.18-8.28 8.18Z"
            fill="var(--color-white)"
          />
        </svg>
      );
    }

    case "HAHA": {
      const bgId = `rk-haha-bg-${uid}`;
      return (
        <svg
          viewBox="0 0 32 32"
          fill="none"
          aria-hidden="true"
          className={cn("size-7 shrink-0", className)}
        >
          <defs>
            <radialGradient id={bgId} cx="38%" cy="24%" r="76%">
              <stop offset="0%" stopColor="var(--color-react-face-top)" />
              <stop offset="62%" stopColor="var(--color-react-face-mid)" />
              <stop offset="100%" stopColor="var(--color-react-face-bot)" />
            </radialGradient>
          </defs>
          <circle cx="16" cy="16" r="15" fill={`url(#${bgId})`} />
          {/* Squinting laughing chevron eyes */}
          <path
            d="M8.8 11.2 12.6 13l-3.8 1.8M23.2 11.2 19.4 13l3.8 1.8"
            stroke="var(--color-react-feature)"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {/* Wide open joyful laugh mouth */}
          <path
            d="M8.5 16.6h15c0 4.8-3.36 8.3-7.5 8.3s-7.5-3.5-7.5-8.3Z"
            fill="var(--color-react-feature)"
          />
          {/* Crisp top teeth band */}
          <path
            d="M9.1 16.6h13.8c-.2 1.45-.55 2.15-1.1 2.15H10.2c-.55 0-.9-.7-1.1-2.15Z"
            fill="var(--color-white)"
          />
          {/* Warm tongue arc */}
          <path
            d="M11.6 22.9c1.1-1.45 2.65-2.15 4.4-2.15s3.3.7 4.4 2.15A7.2 7.2 0 0 1 16 24.9a7.2 7.2 0 0 1-4.4-2Z"
            fill="var(--color-react-tongue)"
          />
        </svg>
      );
    }

    case "FIRE": {
      const bgId = `rk-fire-bg-${uid}`;
      const coreId = `rk-fire-core-${uid}`;
      return (
        <svg
          viewBox="0 0 32 32"
          fill="none"
          aria-hidden="true"
          className={cn("size-7 shrink-0", className)}
        >
          <defs>
            <radialGradient id={bgId} cx="50%" cy="24%" r="78%">
              <stop offset="0%" stopColor="var(--color-react-fire-top)" />
              <stop offset="58%" stopColor="var(--color-react-fire-mid)" />
              <stop offset="100%" stopColor="var(--color-react-fire-bot)" />
            </radialGradient>
            <linearGradient id={coreId} x1="50%" y1="0%" x2="50%" y2="100%">
              <stop offset="0%" stopColor="var(--color-white)" />
              <stop offset="55%" stopColor="var(--color-react-fire-core)" />
              <stop offset="100%" stopColor="var(--color-gold)" />
            </linearGradient>
          </defs>
          <circle cx="16" cy="16" r="15" fill={`url(#${bgId})`} />
          <path
            d="M16.7 6.2c.42 3.05-1.02 5.05-2.62 6.68-1.66 1.68-3.08 3.42-3.08 5.92a5.1 5.1 0 0 0 10.2 0c0-2.06-.92-3.84-2.16-5.12.22 1.52-.62 2.66-1.82 2.66-1.15 0-1.92-.92-1.76-2.22.16-1.42 1.24-2.62 1.98-3.95.68-1.22.74-2.62-.74-3.97Z"
            fill={`url(#${coreId})`}
          />
        </svg>
      );
    }

    case "WOW": {
      const bgId = `rk-wow-bg-${uid}`;
      return (
        <svg
          viewBox="0 0 32 32"
          fill="none"
          aria-hidden="true"
          className={cn("size-7 shrink-0", className)}
        >
          <defs>
            <radialGradient id={bgId} cx="38%" cy="24%" r="76%">
              <stop offset="0%" stopColor="var(--color-react-face-top)" />
              <stop offset="62%" stopColor="var(--color-react-face-mid)" />
              <stop offset="100%" stopColor="var(--color-react-face-bot)" />
            </radialGradient>
          </defs>
          <circle cx="16" cy="16" r="15" fill={`url(#${bgId})`} />
          {/* Surprised arched eyebrows */}
          <path
            d="M9.3 10.2c1.1-1.2 2.9-1.2 4 0M18.7 10.2c1.1-1.2 2.9-1.2 4 0"
            stroke="var(--color-react-feature)"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
          {/* Eyes */}
          <ellipse
            cx="11.3"
            cy="13.8"
            rx="1.75"
            ry="2.25"
            fill="var(--color-react-feature)"
          />
          <ellipse
            cx="20.7"
            cy="13.8"
            rx="1.75"
            ry="2.25"
            fill="var(--color-react-feature)"
          />
          <circle cx="10.8" cy="13" r="0.55" fill="var(--color-white)" />
          <circle cx="20.2" cy="13" r="0.55" fill="var(--color-white)" />
          {/* 3D Open "O" Mouth */}
          <ellipse
            cx="16"
            cy="21.2"
            rx="3.4"
            ry="4.4"
            fill="var(--color-react-feature)"
          />
          <ellipse
            cx="16"
            cy="23.4"
            rx="2.1"
            ry="1.45"
            fill="var(--color-react-tongue)"
          />
        </svg>
      );
    }

    case "SAD": {
      const bgId = `rk-sad-bg-${uid}`;
      const tearId = `rk-sad-tear-${uid}`;
      return (
        <svg
          viewBox="0 0 32 32"
          fill="none"
          aria-hidden="true"
          className={cn("size-7 shrink-0", className)}
        >
          <defs>
            <radialGradient id={bgId} cx="38%" cy="24%" r="76%">
              <stop offset="0%" stopColor="var(--color-react-face-top)" />
              <stop offset="62%" stopColor="var(--color-react-face-mid)" />
              <stop offset="100%" stopColor="var(--color-react-face-bot)" />
            </radialGradient>
            <linearGradient id={tearId} x1="50%" y1="0%" x2="50%" y2="100%">
              <stop offset="0%" stopColor="var(--color-react-tear-top)" />
              <stop offset="100%" stopColor="var(--color-react-tear-bot)" />
            </linearGradient>
          </defs>
          <circle cx="16" cy="16" r="15" fill={`url(#${bgId})`} />
          {/* Sympathetic angled eyebrows */}
          <path
            d="M8.8 11.8c1.3-.3 2.8-.95 3.9-1.85M23.2 11.8c-1.3-.3-2.8-.95-3.9-1.85"
            stroke="var(--color-react-feature)"
            strokeWidth="1.65"
            strokeLinecap="round"
          />
          {/* Eyes */}
          <ellipse
            cx="11.4"
            cy="14.8"
            rx="1.65"
            ry="2.05"
            fill="var(--color-react-feature)"
          />
          <ellipse
            cx="20.6"
            cy="14.8"
            rx="1.65"
            ry="2.05"
            fill="var(--color-react-feature)"
          />
          <circle cx="10.9" cy="14.1" r="0.5" fill="var(--color-white)" />
          <circle cx="20.1" cy="14.1" r="0.5" fill="var(--color-white)" />
          {/* Sad upturned-center arc mouth */}
          <path
            d="M11.8 22.8c1.3-2.1 7.1-2.1 8.4 0"
            stroke="var(--color-react-feature)"
            strokeWidth="1.9"
            strokeLinecap="round"
          />
          {/* Glossy 3D Teardrop */}
          <path
            d="M22.8 16.8c1.15 1.85 2.15 3.28 2.15 4.45a2.15 2.15 0 1 1-4.3 0c0-1.17 1-2.6 2.15-4.45Z"
            fill={`url(#${tearId})`}
          />
          <circle
            cx="22.1"
            cy="20.7"
            r="0.55"
            fill="var(--color-white)"
            fillOpacity="0.8"
          />
        </svg>
      );
    }
  }
}

/**
 * Overlapping top-3 3D reaction stack + total number, matching Facebook's
 * reaction summary counter.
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
              "relative inline-flex rounded-full ring-2 ring-white",
              idx > 0 && "-ms-1.5"
            )}
          >
            <ReactionVectorIcon type={type} className="size-4.5" />
          </span>
        ))}
      </span>
      <span className="text-xs font-extrabold tabular-nums text-slate-700">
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
          "inline-flex cursor-pointer items-center gap-1.5 rounded-full px-2 py-1 transition-colors hover:bg-slate-200/65 focus-visible:ring-2 focus-visible:ring-action focus-visible:outline-none",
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
