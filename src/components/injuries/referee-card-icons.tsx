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
 * Honest, immediately scannable Yellow-Card Visual Meter:
 * - 1..5 yellow cards (phase 5 or newly hit 5): renders 5 vertical gold pips
 *   (with a pulsing crimson dashed `!` on the 5th slot when 1 card away).
 * - 6+ yellow cards (tracking toward 10/15): renders 5 solid filled gold pips
 *   plus `+N` overflow badge (or pulsing `!` when at 9/10 / 14/15) so players
 *   with 5+ yellows ALWAYS look visibly booked — never empty grey boxes.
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
  const pipBase = compact ? "inj-card-pip-sm" : "inj-card-pip";

  // 5-yellow window OR players sitting right on 5 yellows (e.g. just banned at 5)
  if (yellowCards <= 5 && (activeThreshold === 5 || yellowCards === 5)) {
    const filled = Math.max(0, Math.min(5, yellowCards));
    return (
      <div
        dir="ltr"
        aria-hidden="true"
        className={cn("inline-flex items-center gap-0.5", className)}
      >
        {[0, 1, 2, 3, 4].map((idx) => {
          const isFilled = idx < filled;
          const isDangerFinal = isOneAway && idx === 4 && filled === 4;
          return (
            <span
              key={idx}
              className={cn(
                pipBase,
                "inline-flex items-center justify-center font-heading text-chip-gw font-black leading-none",
                isFilled
                  ? "inj-card-pip-filled"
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
    );
  }

  // 6+ yellows or post-Match-19 10-card / 15-card phase: show clear gold progress
  const segmentStart = Math.max(0, activeThreshold - 5);
  const filledInSegment = Math.max(0, Math.min(5, yellowCards - segmentStart));

  return (
    <div
      dir="ltr"
      aria-hidden="true"
      className={cn("inline-flex items-center gap-1", className)}
    >
      {segmentStart > 0 && yellowCards >= segmentStart ? (
        <span
          className={cn(
            "inj-card-pip-filled inline-flex items-center justify-center rounded-sm font-heading font-black text-navy-deep tabular-nums",
            compact ? "h-3.5 px-1 text-chip-gw" : "h-4.5 px-1.5 text-micro"
          )}
        >
          {segmentStart}
        </span>
      ) : null}

      <div className="inline-flex items-center gap-0.5">
        {[0, 1, 2, 3, 4].map((idx) => {
          const isFilled = idx < filledInSegment;
          const isDangerFinal =
            isOneAway && idx === 4 && filledInSegment === 4;
          return (
            <span
              key={idx}
              className={cn(
                pipBase,
                "inline-flex items-center justify-center font-heading text-chip-gw font-black leading-none",
                isFilled
                  ? "inj-card-pip-filled"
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
