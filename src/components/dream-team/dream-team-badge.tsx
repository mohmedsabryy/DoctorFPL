import { useId } from "react";
import { cn } from "@/lib/utils";

/**
 * Exact 5-pointed Team-of-the-Week star contour centered inside a 64x64 emblem
 * box (matched 1:1 to the user's reference emblem). Exported so both React SVG
 * badges and the 2x Retina Canvas2D PNG exporter draw the identical silhouette.
 */
export const DREAM_TEAM_STAR_PATH_D =
  // i18n-exempt: geometric SVG path
  "M31.6 16.5 Q32.4 15.3 33.1 16.6 Q35.1 21.4 37.2 25.5 Q42.5 26.4 47.5 27.1 Q48.5 27.3 47.9 28.2 Q44.4 32.1 40.9 35.2 Q41.8 40.3 42.4 45.4 Q42.5 46.4 41.5 46.0 Q37.2 43.9 33.2 42.1 Q28.3 44.0 23.7 46.1 Q22.6 46.6 22.9 45.4 Q24.0 40.5 24.3 35.5 Q20.7 31.8 17.5 28.6 Q16.7 27.8 17.8 27.5 Q22.6 26.8 26.9 25.9 Q29.5 21.5 31.6 16.5 Z";

/**
 * DoctorFPL Dream Team Star-in-Circle Vector Emblem:
 * DoctorFPL Royal Broadcast Navy circle cradling the exact reference mint-teal
 * 5-pointed star. Pure SVG backed by `globals.css` design tokens.
 */
export function DreamTeamStarBadge({
  className,
  showOuterRing = true,
}: {
  className?: string;
  showOuterRing?: boolean;
}) {
  const uid = useId().replace(/:/g, "");
  const bgId = `dt_circle_${uid}`;

  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn("shrink-0", className)}
    >
      <defs>
        <radialGradient id={bgId} cx="35%" cy="28%" r="72%">
          <stop offset="0%" stopColor="var(--color-navy-light)" />
          <stop offset="56%" stopColor="var(--color-navy)" />
          <stop offset="100%" stopColor="var(--color-navy-deep)" />
        </radialGradient>
      </defs>

      {/* DoctorFPL Royal Broadcast Navy Circular Badge */}
      <circle cx="32" cy="32" r="30" fill={`url(#${bgId})`} />

      {showOuterRing ? (
        <circle
          cx="32"
          cy="32"
          r="29"
          stroke="var(--color-dream-star-fill)"
          strokeOpacity="0.28"
          strokeWidth="1.4"
        />
      ) : null}

      {/* Exact Reference Star Depth Bevel + Bright Turquoise-Mint Fill */}
      <path
        d={DREAM_TEAM_STAR_PATH_D}
        transform="translate(0.6 0.65)"
        fill="var(--color-dream-star-edge)"
      />
      <path d={DREAM_TEAM_STAR_PATH_D} fill="var(--color-dream-star-fill)" />
    </svg>
  );
}
