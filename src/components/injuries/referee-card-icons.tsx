"use client";

import { cn } from "@/lib/utils";

/**
 * Bespoke football referee card SVGs and visual disciplinary meters.
 * Strictly football-native iconography (zero medical symbols anywhere).
 */

export function YellowCardIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 18 22"
      fill="none"
      className={cn("shrink-0", className)}
    >
      <rect
        x="3.2"
        y="1.8"
        width="11.6"
        height="17.8"
        rx="2.4"
        transform="rotate(-7 9 10.7)"
        fill="var(--color-gold)"
        stroke="var(--color-gold-strong)"
        strokeWidth="1.2"
      />
      <path
        d="M5.4 4.8L11.6 4.1"
        stroke="var(--color-white)"
        strokeOpacity="0.65"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function RedCardIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 18 22"
      fill="none"
      className={cn("shrink-0", className)}
    >
      <rect
        x="3.2"
        y="1.8"
        width="11.6"
        height="17.8"
        rx="2.4"
        transform="rotate(7 9 10.7)"
        fill="var(--color-danger)"
        stroke="var(--color-fdr-5)"
        strokeWidth="1.2"
      />
      <path
        d="M6.4 4.1L12.6 4.8"
        stroke="var(--color-white)"
        strokeOpacity="0.45"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function DualRefereeCardsIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 28 24"
      fill="none"
      className={cn("shrink-0", className)}
    >
      <rect
        x="3.5"
        y="3.5"
        width="11.5"
        height="16.5"
        rx="2.3"
        transform="rotate(-11 9.2 11.7)"
        fill="var(--color-gold)"
        stroke="var(--color-gold-strong)"
        strokeWidth="1.2"
      />
      <rect
        x="12.5"
        y="2.5"
        width="11.5"
        height="16.5"
        rx="2.3"
        transform="rotate(9 18.2 10.7)"
        fill="var(--color-danger)"
        stroke="var(--color-fdr-5)"
        strokeWidth="1.2"
      />
    </svg>
  );
}

/**
 * Visual Yellow-Card Accumulation Meter:
 * - For the 5-card threshold: renders 5 crisp vertical referee-card pips
 *   (filled Championship Gold pips + pulsing crimson dashed danger slot when 4/5).
 * - For the 10-card / 15-card threshold: renders the active 5-card segment
 *   (`6..10` or `11..15`) alongside a compact served-block indicator so the
 *   meter stays ultra-scannable at any viewport width without wrapping.
 */
export function YellowCardMeter({
  yellowCards,
  activeThreshold,
  isOneAway,
  compact = false,
  className,
}: {
  yellowCards: number;
  activeThreshold: 5 | 10 | 15 | 20;
  isOneAway: boolean;
  compact?: boolean;
  className?: string;
}) {
  const segmentStart = Math.max(0, activeThreshold - 5);
  const filledInSegment = Math.max(
    0,
    Math.min(5, yellowCards - segmentStart)
  );
  const hasPriorBlock = segmentStart > 0;
  const pipBase = compact ? "inj-card-pip-sm" : "inj-card-pip";

  return (
    <div
      dir="ltr"
      aria-hidden="true"
      className={cn("inline-flex items-center gap-1", className)}
    >
      {hasPriorBlock ? (
        <span
          className={cn(
            "inline-flex items-center justify-center rounded-sm bg-slate-200/90 font-heading font-black text-slate-600 tabular-nums",
            compact ? "h-3.5 px-1 text-chip-gw" : "h-4.5 px-1.5 text-micro"
          )}
        >
          {segmentStart}+
        </span>
      ) : null}

      <div className="inline-flex items-center gap-0.5">
        {[0, 1, 2, 3, 4].map((slotIdx) => {
          const isFilled = slotIdx < filledInSegment;
          const isDangerFinal =
            isOneAway && slotIdx === 4 && filledInSegment === 4;

          return (
            <span
              key={slotIdx}
              className={cn(
                pipBase,
                "inline-flex items-center justify-center font-heading text-chip-gw font-black leading-none",
                isFilled
                  ? hasPriorBlock
                    ? "inj-card-pip-served"
                    : "inj-card-pip-filled"
                  : isDangerFinal
                    ? "inj-card-pip-danger"
                    : "inj-card-pip-empty"
              )}
            >
              {isDangerFinal ? "!" : null}
            </span>
          );
        })}
      </div>
    </div>
  );
}
