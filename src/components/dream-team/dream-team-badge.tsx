import { useId } from "react";
import { cn } from "@/lib/utils";

/**
 * Geometric 5-pointed rounded star path centered inside a 64x64 emblem box.
 * Exported so both React SVG badges and the 2x Retina Canvas2D PNG exporter
 * render the exact same Dream Team Star emblem 1:1.
 */
export const DREAM_TEAM_STAR_PATH_D =
  // i18n-exempt: geometric SVG path
  "M32 13.4C33.1 13.4 34 14.1 34.4 15.1L38.3 23.6L47.6 24.8C49.6 25.1 50.4 27.6 48.9 29L42.1 35.4L43.8 44.6C44.2 46.6 42.1 48.1 40.3 47.2L32 42.7L23.7 47.2C21.9 48.1 19.8 46.6 20.2 44.6L21.9 35.4L15.1 29C13.6 27.6 14.4 25.1 16.4 24.8L25.7 23.6L29.6 15.1C30 14.1 30.9 13.4 32 13.4Z";

/**
 * Signature FPL-inspired Dream Team Star-in-Circle Vector Emblem:
 * deep FPL Plum circle cradling a luminous Electric Mint 5-pointed star.
 * Pure SVG backed by `globals.css` design tokens — crisp at every resolution.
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
  const starId = `dt_star_${uid}`;

  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn("shrink-0", className)}
    >
      <defs>
        <radialGradient id={bgId} cx="35%" cy="28%" r="72%">
          <stop offset="0%" stopColor="var(--color-studio-pl-plum-mid)" />
          <stop offset="58%" stopColor="var(--color-studio-pl-plum)" />
          <stop offset="100%" stopColor="var(--color-studio-pl-plum-dark)" />
        </radialGradient>
        <linearGradient id={starId} x1="20%" y1="14%" x2="82%" y2="88%">
          <stop offset="0%" stopColor="var(--color-fpl-banner-cyan)" />
          <stop offset="46%" stopColor="var(--color-studio-fpl-mint)" />
          <stop offset="100%" stopColor="var(--color-pitch)" />
        </linearGradient>
      </defs>

      {/* Deep Plum Circular Badge */}
      <circle cx="32" cy="32" r="30" fill={`url(#${bgId})`} />

      {showOuterRing ? (
        <circle
          cx="32"
          cy="32"
          r="29"
          stroke="var(--color-studio-fpl-mint)"
          strokeOpacity="0.34"
          strokeWidth="1.6"
        />
      ) : null}

      {/* Subtle Ambient Mint Halo Behind Star */}
      <circle
        cx="32"
        cy="32"
        r="19"
        fill="var(--color-studio-fpl-mint)"
        fillOpacity="0.14"
      />

      {/* Crisp Offset Depth Shadow + Vibrant Mint Star */}
      <path
        d={DREAM_TEAM_STAR_PATH_D}
        transform="translate(0 1.4)"
        fill="var(--color-navy-deep)"
        fillOpacity="0.35"
      />
      <path d={DREAM_TEAM_STAR_PATH_D} fill={`url(#${starId})`} />
      <path
        d={DREAM_TEAM_STAR_PATH_D}
        stroke="var(--color-white)"
        strokeOpacity="0.38"
        strokeWidth="1.1"
        strokeLinejoin="round"
      />
    </svg>
  );
}
