import { cn } from "@/lib/utils";

const MINI_HEX_D =
  "M 10.8 2.4 Q 12 1.7 13.2 2.4 L 20.0 6.3 Q 21.2 7.0 21.2 8.4 L 21.2 15.6 Q 21.2 17.0 20.0 17.7 L 13.2 21.6 Q 12 22.3 10.8 21.6 L 4.0 17.7 Q 2.8 17.0 2.8 15.6 L 2.8 8.4 Q 2.8 7.0 4.0 6.3 Z";

const MINI_CHEVRON_D = "M 12 8.2 L 15.6 14.3 L 12 12.7 L 8.4 14.3 Z";

/**
 * Signature compact DoctorFPL inline busy indicator.
 *
 * Renders the 60-degree Hex-Shield broadcast orbit paired with the centered
 * FPL Rank-Up Chevron so even compact button and toolbar loaders carry the
 * DoctorFPL identity cleanly in `currentColor`.
 *
 * Under `prefers-reduced-motion`, continuous orbit shifts to a gentle opacity
 * pulse via CSS tokens so the busy state stays unmistakable.
 */
export function Spinner({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={cn("size-4 shrink-0", className)}
    >
      <path
        d={MINI_HEX_D}
        stroke="currentColor"
        strokeOpacity={0.24}
        strokeWidth={2.1}
        strokeLinejoin="round"
      />
      <path
        pathLength={100}
        d={MINI_HEX_D}
        stroke="currentColor"
        strokeWidth={2.35}
        strokeLinecap="round"
        strokeDasharray="36 64"
        className="dfpl-mini-beam"
      />
      <path
        d={MINI_CHEVRON_D}
        fill="currentColor"
        className="dfpl-mini-chevron"
      />
    </svg>
  );
}
