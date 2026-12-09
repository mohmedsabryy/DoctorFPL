"use client";

import { useId } from "react";
import { usePathname } from "next/navigation";
import {
  DoctorFplWordmark,
  LION_CROWN_D,
  LION_HEX_BODY_D,
} from "@/components/brand-icons";
import { DEFAULT_LOCALE, isLocale, type Locale } from "@/i18n/config";
import { getDictionary, type Dictionary } from "@/i18n/dictionaries";
import { cn } from "@/lib/utils";

const HEX_ORBIT_D =
  "M 114.1 -20.0 Q 128.0 -28.0 141.9 -20.0 L 249.2 42.0 Q 263.1 50.0 263.1 66.0 L 263.1 190.0 Q 263.1 206.0 249.2 214.0 L 141.9 276.0 Q 128.0 284.0 114.1 276.0 L 6.8 214.0 Q -7.1 206.0 -7.1 190.0 L -7.1 66.0 Q -7.1 50.0 6.8 42.0 Z";

export type LoaderScene = keyof Dictionary["loading"];

function resolveLocaleFromPathname(
  explicitLocale: Locale | undefined,
  pathname: string | null
): Locale {
  if (explicitLocale) return explicitLocale;
  const segment = pathname?.split("/")[1];
  if (segment && isLocale(segment)) return segment;
  return DEFAULT_LOCALE;
}

/**
 * Signature DoctorFPL Hex-Shield Broadcast Orbit crest.
 *
 * Combines the 60-degree football-hexagon orbit beam (Electric Pitch Mint to
 * Broadcast Cyan) with the freestanding Hex-Shield Lion and pulsing Rank-Up
 * Crown. Uses pure CSS transforms and SVG `stroke-dashoffset` for smooth
 * 60fps compositing on mobile and desktop.
 */
export function DoctorFplCrestSpinner({
  size = "lg",
  tone = "dark",
  className,
}: {
  size?: "md" | "lg";
  /** `dark` renders navy lion + emerald crown on light surfaces; `light` renders white lion + electric mint on navy surfaces. */
  tone?: "dark" | "light";
  className?: string;
}) {
  const rawId = useId();
  const safeId = rawId.replace(/[^a-zA-Z0-9_-]/g, "");
  const beamGradId = `dfpl-beam-${safeId}`;
  const glowGradId = `dfpl-glow-${safeId}`;

  const isLight = tone === "light";
  const trackStrokeWidth = size === "md" ? 10 : 8;
  const beamStrokeWidth = size === "md" ? 11.5 : 9.5;
  const glowStrokeWidth = size === "md" ? 18 : 17;

  return (
    <svg
      viewBox="-44 -44 344 344"
      fill="none"
      aria-hidden="true"
      className={cn(
        "shrink-0",
        size === "lg"
          ? "size-[var(--dfpl-loader-lg-size)]"
          : "size-[var(--dfpl-loader-md-size)]",
        className
      )}
    >
      <defs>
        <linearGradient id={beamGradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop
            offset="0%"
            stopColor="var(--color-sky-bright)"
            stopOpacity={0.18}
          />
          <stop
            offset="55%"
            stopColor="var(--color-sky-bright)"
            stopOpacity={0.95}
          />
          <stop
            offset="100%"
            stopColor="var(--color-pitch)"
            stopOpacity={1}
          />
        </linearGradient>
        <linearGradient id={glowGradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop
            offset="0%"
            stopColor="var(--color-sky-bright)"
            stopOpacity={0}
          />
          <stop
            offset="100%"
            stopColor="var(--color-pitch)"
            stopOpacity={0.42}
          />
        </linearGradient>
      </defs>

      {/* Precision 60-degree Hex-Shield base track */}
      <path
        d={HEX_ORBIT_D}
        fill={isLight ? "var(--color-navy-deep)" : "var(--color-white)"}
        fillOpacity={isLight ? 0.55 : 0.92}
        stroke={isLight ? "var(--color-white)" : "var(--color-navy)"}
        strokeOpacity={isLight ? 0.16 : 0.13}
        strokeWidth={trackStrokeWidth}
        strokeLinejoin="round"
      />

      {/* Soft trailing halo riding the orbit beam */}
      <path
        pathLength={100}
        d={HEX_ORBIT_D}
        stroke={`url(#${glowGradId})`}
        strokeWidth={glowStrokeWidth}
        strokeLinecap="round"
        strokeDasharray="28 72"
        className="dfpl-hex-beam-glow"
      />

      {/* Primary Electric Pitch Mint -> Broadcast Cyan orbit beam */}
      <path
        pathLength={100}
        d={HEX_ORBIT_D}
        stroke={`url(#${beamGradId})`}
        strokeWidth={beamStrokeWidth}
        strokeLinecap="round"
        strokeDasharray="30 70"
        className="dfpl-hex-beam"
      />

      {/* Counter-spark precision accent */}
      <path
        pathLength={100}
        d={HEX_ORBIT_D}
        stroke={isLight ? "var(--color-sky-bright)" : "var(--color-navy)"}
        strokeOpacity={isLight ? 0.45 : 0.3}
        strokeWidth={7.5}
        strokeLinecap="round"
        strokeDasharray="7 93"
        className="dfpl-hex-spark"
      />

      {/* Freestanding Hex-Shield Lion */}
      <g className="dfpl-lion-group">
        <path
          fill={isLight ? "var(--color-white)" : "var(--color-navy)"}
          d={LION_HEX_BODY_D}
        />
      </g>

      {/* Royal Crown with FPL Rank-Up Chevron pulse */}
      <g className="dfpl-crown-group">
        <path
          fill={isLight ? "var(--color-pitch)" : "var(--color-pitch-strong)"}
          fillRule="evenodd"
          d={LION_CROWN_D}
        />
      </g>
    </svg>
  );
}

/**
 * Medium broadcast loader for modals, async tabs, image exporters, and panels.
 */
export function DoctorFplSectionLoader({
  label,
  scene = "section",
  locale: explicitLocale,
  tone = "dark",
  compact = false,
  className,
}: {
  label?: string;
  scene?: LoaderScene;
  locale?: Locale;
  tone?: "dark" | "light";
  compact?: boolean;
  className?: string;
}) {
  const pathname = usePathname();
  const locale = resolveLocaleFromPathname(explicitLocale, pathname);
  const resolvedLabel = label ?? getDictionary(locale).loading[scene];
  const isLight = tone === "light";

  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className={cn(
        "flex w-full flex-col items-center justify-center gap-3 text-center",
        compact
          ? "py-8"
          : "min-h-[var(--dfpl-loader-panel-min-h)] py-10",
        className
      )}
    >
      <DoctorFplCrestSpinner size="md" tone={tone} />

      <div className="flex flex-col items-center gap-1.5">
        <div
          aria-hidden="true"
          className={cn(
            "relative w-16 overflow-hidden rounded-full",
            isLight ? "dfpl-ribbon-track-light" : "dfpl-ribbon-track-dark"
          )}
        >
          <div className="dfpl-ribbon-slide absolute inset-y-0 w-9 rounded-full" />
        </div>

        {resolvedLabel ? (
          <p
            className={cn(
              "px-4 text-xs font-semibold sm:text-sm",
              isLight ? "text-white/80" : "text-muted-foreground"
            )}
          >
            {resolvedLabel}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Full-page Clean Broadcast Stage loader (Option A).
 *
 * Used across all `loading.tsx` boundaries and `<Suspense>` streaming fallbacks
 * so visitors never see a blank white screen on navigation or reload.
 */
export function DoctorFplPageLoader({
  scene = "default",
  locale: explicitLocale,
  label,
  tone = "dark",
  transparent = false,
  compact = false,
  className,
}: {
  scene?: LoaderScene;
  locale?: Locale;
  label?: string;
  tone?: "dark" | "light";
  /** Keep background transparent when mounted inside textured layouts like `(auth)`. */
  transparent?: boolean;
  compact?: boolean;
  className?: string;
}) {
  const pathname = usePathname();
  const locale = resolveLocaleFromPathname(explicitLocale, pathname);
  const resolvedLabel = label ?? getDictionary(locale).loading[scene];
  const isLight = tone === "light";

  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className={cn(
        "flex w-full flex-1 flex-col items-center justify-center px-4 text-center",
        compact
          ? "min-h-[var(--dfpl-loader-stage-compact-h)] py-10"
          : "min-h-[var(--dfpl-loader-stage-min-h)] py-14",
        !transparent && (isLight ? "bg-navy" : "bg-canvas"),
        className
      )}
    >
      <div className="flex flex-col items-center gap-3.5">
        <DoctorFplCrestSpinner size="lg" tone={tone} />

        <div className="flex flex-col items-center gap-2">
          <DoctorFplWordmark tone={tone} size="sm" />

          <div
            aria-hidden="true"
            className={cn(
              "relative w-24 overflow-hidden rounded-full",
              isLight ? "dfpl-ribbon-track-light" : "dfpl-ribbon-track-dark"
            )}
          >
            <div className="dfpl-ribbon-slide absolute inset-y-0 w-12 rounded-full" />
          </div>

          <p
            className={cn(
              "text-xs font-semibold sm:text-sm",
              isLight ? "text-white/80" : "text-slate-600"
            )}
          >
            {resolvedLabel}
          </p>
        </div>
      </div>
    </div>
  );
}
