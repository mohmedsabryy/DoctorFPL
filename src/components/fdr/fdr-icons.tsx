import { cn } from "@/lib/utils";

/**
 * Bespoke football vector icons for the 3 FDR lenses:
 * - `FdrOverallPitchIcon`: Tactical pitch markings (All positions)
 * - `FdrAttackTargetIcon`: Top-corner goal net target (MID & FWD scoring ease)
 * - `FdrDefenceShieldIcon`: Clean-sheet crest shield (GKP & DEF solidity)
 */

export function FdrOverallPitchIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 18 18"
      fill="none"
      aria-hidden="true"
      className={cn("size-4 shrink-0", className)}
    >
      <rect
        x="1.75"
        y="3"
        width="14.5"
        height="12"
        rx="2"
        stroke="currentColor"
        strokeWidth="1.6"
      />
      <line
        x1="9"
        y1="3"
        x2="9"
        y2="15"
        stroke="currentColor"
        strokeWidth="1.35"
      />
      <circle
        cx="9"
        cy="9"
        r="2.15"
        stroke="currentColor"
        strokeWidth="1.35"
      />
      <path
        d="M1.75 6.5H4.1V11.5H1.75M16.25 6.5H13.9V11.5H16.25"
        stroke="currentColor"
        strokeWidth="1.25"
      />
    </svg>
  );
}

export function FdrAttackTargetIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 18 18"
      fill="none"
      aria-hidden="true"
      className={cn("size-4 shrink-0", className)}
    >
      <circle
        cx="9"
        cy="9"
        r="6.25"
        stroke="currentColor"
        strokeWidth="1.6"
      />
      <circle
        cx="9"
        cy="9"
        r="2.4"
        fill="currentColor"
        fillOpacity="0.22"
        stroke="currentColor"
        strokeWidth="1.4"
      />
      <path
        d="M9 1.5V4.1M9 13.9V16.5M1.5 9H4.1M13.9 9H16.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function FdrDefenceShieldIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 18 18"
      fill="none"
      aria-hidden="true"
      className={cn("size-4 shrink-0", className)}
    >
      <path
        d="M9 1.85L15 4.2V8.75C15 12.45 12.45 15.2 9 16.35C5.55 15.2 3 12.45 3 8.75V4.2L9 1.85Z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path
        d="M6.4 9.05L8.2 10.85L11.75 7.2"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
