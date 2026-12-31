"use client";

import { useState } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import { Popover as PopoverPrimitive } from "radix-ui";
import { DreamTeamStarBadge } from "@/components/dream-team/dream-team-badge";
import {
  ExclusiveCategoryTiles,
  ExclusiveTeamsArtwork,
} from "@/components/exclusive/exclusive-nav-cards";
import { TeamBadge } from "@/components/team-badge";
import { dirFor, localePath, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { getPlayerImage, playerImageChain } from "@/lib/player-image";
import { type SectionManagerEntry } from "@/lib/sections-managers";
import { cn } from "@/lib/utils";
import type { SectionsPreviewData } from "@/server/services/sections-preview";

export const FALLBACK_MARQUEE = {
  home: { code: 43, shortName: "MCI" }, // i18n-exempt: Premier League club code
  away: { code: 8, shortName: "CHE" }, // i18n-exempt: Premier League club code
};

/** Verified 2026/27 PL outfield star codes used only if live preview is empty. */
export const FALLBACK_STAR_POOL = [
  223094, 465730, 201658, 226597, 494595, 244850, 219168, 469142, 177815,
] as const;

export const FDR_MINI_TILES = [
  { level: 2, cls: "bg-fdr-2 text-navy-deep" },
  { level: 3, cls: "bg-fdr-3 text-navy" },
  { level: 4, cls: "bg-fdr-4 text-white" },
  { level: 1, cls: "bg-fdr-1 text-white" },
  { level: 2, cls: "bg-fdr-2 text-navy-deep" },
  { level: 5, cls: "bg-fdr-5 text-white" },
] as const;

export const SECONDARY_SECTION_PATHS = [
  "/fixtures",
  "/press-conferences",
  "/lineups",
  "/players",
  "/fdr",
  "/expected-data",
  "/price-changes",
  "/injuries",
  "/studio",
  "/dream-team",
  "/gw-quirks",
  "/exclusive-teams",
] as const;

export function matchesSectionRoute(routePath: string, basePath: string): boolean {
  return routePath === basePath || routePath.startsWith(`${basePath}/`);
}

export function isSecondarySectionRoute(routePath: string): boolean {
  return SECONDARY_SECTION_PATHS.some((basePath) =>
    matchesSectionRoute(routePath, basePath)
  );
}

/**
 * Picks 3 distinct indices from `poolSize`, ensuring the center hero (`[0]`)
 * rotates away from `prevCenter` so every refresh reveals a fresh star trio.
 */
export function pickRandomPlayerTrio(
  poolSize: number,
  prevCenter: number
): [number, number, number] {
  if (poolSize <= 3) {
    return [0, Math.min(1, poolSize - 1), Math.min(2, poolSize - 1)];
  }
  const indices = Array.from({ length: poolSize }, (_, i) => i);
  for (let i = 0; i < 3; i++) {
    const j = i + Math.floor(Math.random() * (poolSize - i));
    const tmp = indices[i];
    indices[i] = indices[j];
    indices[j] = tmp;
  }
  if (indices[0] === prevCenter) {
    const swapIdx = 1 + Math.floor(Math.random() * 2);
    const tmp = indices[0];
    indices[0] = indices[swapIdx];
    indices[swapIdx] = tmp;
  }
  return [indices[0], indices[1], indices[2]];
}

/**
 * Lightweight cutout image with graceful CDN size fallback (`500 -> 110 -> 40`)
 * for the overlapping 3-star Players broadcast card.
 */
export function SectionPlayerCutout({
  code,
  className,
}: {
  code: number;
  className: string;
}) {
  const chain = playerImageChain(500);
  const [state, setState] = useState({ code, step: 0 });
  if (state.code !== code) {
    setState({ code, step: 0 });
  }
  const activeSize = chain[state.step];
  const src = activeSize ? getPlayerImage(code, activeSize) : null;
  if (!src) return null;

  return (
    // eslint-disable-next-line @next/next/no-img-element -- Premier League static CDN cutout with onError size fallback.
    <img
      src={src}
      alt=""
      width={180}
      height={180}
      decoding="async"
      onError={() => setState({ code, step: state.step + 1 })}
      className={className}
    />
  );
}

/**
 * Opposing tilted Yellow (`4/5`) + Red referee cards vector artwork shared by
 * both Mobile Sections sheet and Desktop horizontal cards.
 */
export function RefereeCardsArtwork({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 88 56" fill="none" className={className}>
      {/* Yellow Card (Left Tilt) */}
      <g transform="rotate(-13 32 28)">
        <rect
          x="18"
          y="7"
          width="28"
          height="40"
          rx="5"
          fill="var(--color-gold)"
          stroke="var(--color-gold-strong)"
          strokeWidth="1.6"
        />
        <line
          x1="24"
          y1="14"
          x2="40"
          y2="14"
          stroke="var(--color-white)"
          strokeOpacity="0.65"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <text
          x="32"
          y="34"
          textAnchor="middle"
          fill="var(--color-navy-deep)"
          fontSize="11"
          fontWeight="900"
        >
          {"4/5" /* i18n-exempt: universal card threshold ratio */}
        </text>
      </g>
      {/* Red Card (Right Tilt) */}
      <g transform="rotate(12 56 28)">
        <rect
          x="42"
          y="6"
          width="28"
          height="40"
          rx="5"
          fill="var(--color-danger)"
          stroke="var(--color-fdr-5)"
          strokeWidth="1.6"
        />
        <line
          x1="48"
          y1="13"
          x2="64"
          y2="13"
          stroke="var(--color-white)"
          strokeOpacity="0.45"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <circle
          cx="56"
          cy="29"
          r="5.5"
          stroke="var(--color-white)"
          strokeOpacity="0.9"
          strokeWidth="1.8"
        />
        <line
          x1="52.3"
          y1="32.7"
          x2="59.7"
          y2="25.3"
          stroke="var(--color-white)"
          strokeOpacity="0.9"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      </g>
    </svg>
  );
}

/**
 * Mini tactical pitch artwork (`4-2-3-1` glowing Electric Mint formation nodes)
 * for the Predicted Lineups broadcast card across Desktop & Mobile Sections.
 */
export function TacticalFormationArtwork({
  className,
}: {
  className?: string;
}) {
  return (
    <svg viewBox="0 0 88 56" fill="none" className={className}>
      {/* Pitch outline & center line */}
      <rect
        x="6"
        y="4"
        width="76"
        height="48"
        rx="6"
        stroke="var(--color-white)"
        strokeOpacity="0.32"
        strokeWidth="1.4"
      />
      <line
        x1="44"
        y1="4"
        x2="44"
        y2="52"
        stroke="var(--color-white)"
        strokeOpacity="0.22"
        strokeWidth="1.1"
      />
      <circle
        cx="44"
        cy="28"
        r="8.5"
        stroke="var(--color-white)"
        strokeOpacity="0.22"
        strokeWidth="1.1"
      />
      {/* 4-2-3-1 horizontal formation nodes (GK -> DEF -> DM -> AM -> ST) */}
      <circle cx="13" cy="28" r="2.7" fill="var(--color-sky-bright)" />
      <circle cx="26" cy="12" r="2.5" fill="var(--color-pitch)" />
      <circle cx="26" cy="22.5" r="2.5" fill="var(--color-pitch)" />
      <circle cx="26" cy="33.5" r="2.5" fill="var(--color-pitch)" />
      <circle cx="26" cy="44" r="2.5" fill="var(--color-pitch)" />
      <circle cx="40" cy="21" r="2.5" fill="var(--color-white)" />
      <circle cx="40" cy="35" r="2.5" fill="var(--color-white)" />
      <circle cx="56" cy="14" r="2.5" fill="var(--color-pitch)" />
      <circle cx="56" cy="28" r="2.5" fill="var(--color-pitch)" />
      <circle cx="56" cy="42" r="2.5" fill="var(--color-pitch)" />
      <circle cx="72" cy="28" r="2.9" fill="var(--color-gold)" />
    </svg>
  );
}

/**
 * Custom layered FPL player card + broadcast color-palette studio mark for the
 * Doctor Studio broadcast card across Desktop & Mobile Sections.
 */
export function StudioCardArtwork({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 88 56" fill="none" className={className}>
      {/* Back tilted cyan-mint frame card */}
      <g transform="rotate(-11 32 30)">
        <rect
          x="14"
          y="9"
          width="32"
          height="40"
          rx="6"
          fill="var(--color-fpl-banner-cyan)"
          fillOpacity="0.22"
          stroke="var(--color-fpl-banner-cyan)"
          strokeOpacity="0.65"
          strokeWidth="1.5"
        />
        <rect
          x="14"
          y="37"
          width="32"
          height="12"
          rx="3"
          fill="var(--color-navy-deep)"
          fillOpacity="0.72"
        />
      </g>
      {/* Front hero FPL player card */}
      <g transform="rotate(7 54 29)">
        <rect
          x="36"
          y="5"
          width="35"
          height="46"
          rx="6.5"
          fill="var(--color-white)"
          fillOpacity="0.2"
          stroke="var(--color-white)"
          strokeOpacity="0.88"
          strokeWidth="1.6"
        />
        {/* Crisp stylized player silhouette inside card */}
        <circle
          cx="53.5"
          cy="18.5"
          r="5.2"
          fill="var(--color-white)"
          fillOpacity="0.92"
        />
        <path
          d="M44 33C44.8 27.6 48.6 25 53.5 25C58.4 25 62.2 27.6 63 33H44Z"
          fill="var(--color-white)"
          fillOpacity="0.88"
        />
        {/* DoctorFPL Navy + Electric Mint nameplate + white stat strip */}
        <rect
          x="36.8"
          y="33"
          width="33.4"
          height="9"
          fill="var(--color-navy)"
        />
        <rect
          x="36.8"
          y="33"
          width="33.4"
          height="1.6"
          fill="var(--color-pitch)"
        />
        <rect
          x="36.8"
          y="42"
          width="33.4"
          height="8.2"
          rx="2.5"
          fill="var(--color-white)"
        />
        {/* Electric Mint accent dot */}
        <circle cx="64.5" cy="11.5" r="3" fill="var(--color-pitch)" />
      </g>
    </svg>
  );
}

/**
 * Crisp graduated horizontal probability bars vector artwork representing
 * Expected Data (Clean Sheet %, xG, Goalscorer Odds) on Desktop & Mobile nav cards.
 */
export function ExpectedDataArtwork({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 88 56" fill="none" className={className} aria-hidden="true">
      <rect
        x="10"
        y="9"
        width="68"
        height="38"
        rx="8"
        fill="var(--color-navy-deep)"
        fillOpacity="0.65"
        stroke="var(--color-white)"
        strokeOpacity="0.2"
        strokeWidth="1.2"
      />
      {/* Bar 1 (High probability - Pitch Mint) */}
      <rect x="17" y="16" width="54" height="5.5" rx="2.75" fill="var(--color-white)" fillOpacity="0.14" />
      <rect x="17" y="16" width="44" height="5.5" rx="2.75" fill="var(--color-pitch)" />
      {/* Bar 2 (Strong probability - Broadcast Sky) */}
      <rect x="17" y="25.5" width="54" height="5.5" rx="2.75" fill="var(--color-white)" fillOpacity="0.14" />
      <rect x="17" y="25.5" width="33" height="5.5" rx="2.75" fill="var(--color-sky-bright)" />
      {/* Bar 3 (Moderate probability - Gold) */}
      <rect x="17" y="35" width="54" height="5.5" rx="2.75" fill="var(--color-white)" fillOpacity="0.14" />
      <rect x="17" y="35" width="22" height="5.5" rx="2.75" fill="var(--color-gold)" />
    </svg>
  );
}

/**
 * Bespoke 3-pill broadcast emblem for GW Quirks (`TWAT` crimson down-arrow ·
 * `Highest Bench` gold bar · `No Transfers` electric-mint lock) shared across
 * Desktop Strip, Desktop Popover, and Mobile Sections Sheet.
 */
export function GwQuirksArtwork({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 88 56" fill="none" className={className} aria-hidden="true">
      {/* Main Crimson TWAT Down-Arrow Medallion */}
      <circle
        cx="44"
        cy="28"
        r="19"
        fill="var(--color-danger)"
        fillOpacity="0.24"
        stroke="var(--color-danger)"
        strokeWidth="2"
      />
      <circle cx="44" cy="28" r="13" fill="var(--color-danger)" />
      <path
        d="M44 21.5V34.5M44 34.5L39 29.5M44 34.5L49 29.5"
        stroke="var(--color-white)"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Left Gold Bench Sparkle Pill */}
      <rect
        x="8"
        y="18"
        width="14"
        height="20"
        rx="4"
        fill="var(--color-gold)"
        fillOpacity="0.24"
        stroke="var(--color-gold)"
        strokeWidth="1.5"
      />
      <line
        x1="12"
        y1="25"
        x2="18"
        y2="25"
        stroke="var(--color-gold)"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <line
        x1="12"
        y1="31"
        x2="18"
        y2="31"
        stroke="var(--color-gold)"
        strokeWidth="2"
        strokeLinecap="round"
      />
      {/* Right Mint Zero-Transfer Shield Pill */}
      <rect
        x="66"
        y="18"
        width="14"
        height="20"
        rx="4"
        fill="var(--color-pitch)"
        fillOpacity="0.22"
        stroke="var(--color-pitch)"
        strokeWidth="1.5"
      />
      <circle
        cx="73"
        cy="28"
        r="3.2"
        stroke="var(--color-pitch)"
        strokeWidth="2"
      />
    </svg>
  );
}

/**
 * Dream Team star-in-circle emblem framed with subtle orbital broadcast rings
 * for both Mobile 3x3 Sections Sheet and Desktop Horizontal Strip / Popover.
 */
export function DreamTeamCardArtwork({ className }: { className?: string }) {
  return (
    <div className={cn("relative flex items-center justify-center", className)}>
      <svg
        aria-hidden="true"
        viewBox="0 0 80 56"
        fill="none"
        className="pointer-events-none absolute inset-0 size-full opacity-35"
      >
        <circle
          cx="40"
          cy="28"
          r="25"
          stroke="var(--color-dream-star-fill)"
          strokeOpacity="0.45"
          strokeWidth="1.2"
          strokeDasharray="4 4"
        />
        <circle
          cx="40"
          cy="28"
          r="19"
          stroke="var(--color-white)"
          strokeOpacity="0.24"
          strokeWidth="1"
        />
      </svg>
      <DreamTeamStarBadge className="relative z-10 size-10.5 drop-shadow-md" />
    </div>
  );
}

/**
 * Compact Split-Horizontal Broadcast Cards for Desktop (`lg+`):
 * - `layout="strip"`: Balanced horizontal broadcast dock beneath the header.
 * - `layout="popover"`: Spacious 3x3 grid inside the scroll-triggered Sections panel.
 */
export function HorizontalSectionsCards({
  locale,
  routePath,
  layout,
  sectionsPreview,
  activeManager,
  playerCodes,
  onNavigate,
}: {
  locale: Locale;
  routePath: string;
  layout: "strip" | "popover";
  sectionsPreview: SectionsPreviewData | null;
  activeManager: SectionManagerEntry;
  playerCodes: readonly [number, number, number];
  onNavigate?: () => void;
}) {
  const copy = getDictionary(locale).nav;
  const exCopy = getDictionary(locale).exclusiveTeams;
  const [exclusiveOpen, setExclusiveOpen] = useState(false);
  const marquee = sectionsPreview?.marqueeFixture ?? FALLBACK_MARQUEE;
  const [centerStarCode, leftFlankCode, rightFlankCode] = playerCodes;

  const isPopover = layout === "popover";
  const fixturesActive = matchesSectionRoute(routePath, "/fixtures");
  const pressActive = matchesSectionRoute(routePath, "/press-conferences");
  const lineupsActive = matchesSectionRoute(routePath, "/lineups");
  const playersActive = matchesSectionRoute(routePath, "/players");
  const fdrActive = matchesSectionRoute(routePath, "/fdr");
  const expectedDataActive = matchesSectionRoute(routePath, "/expected-data");
  const pricesActive = matchesSectionRoute(routePath, "/price-changes");
  const injuriesActive = matchesSectionRoute(routePath, "/injuries");
  const studioActive = matchesSectionRoute(routePath, "/studio");
  const dreamTeamActive = matchesSectionRoute(routePath, "/dream-team");
  const gwQuirksActive = matchesSectionRoute(routePath, "/gw-quirks");
  const exclusiveActive = matchesSectionRoute(routePath, "/exclusive-teams");

  const titleClass = cn(
    "sections-tile-title relative z-20 block text-start font-bold leading-tight text-white",
    isPopover
      ? "max-w-[60%] ps-3.5 text-xs"
      : "max-w-[66%] ps-2 text-micro xl:max-w-[66%] xl:ps-2 xl:text-chip-gw"
  );

  return (
    <div
      className={cn(
        "grid",
        isPopover
          ? "grid-cols-3 gap-2.5"
          : "grid-cols-6 gap-1.5 xl:grid-cols-12 xl:gap-1.5"
      )}
    >
      {/* 1. Fixtures — Split Marquee Clash Crests + VS */}
      <Link
        href={localePath(locale, "/fixtures")}
        data-active={fixturesActive ? "true" : "false"}
        data-layout={layout}
        aria-current={fixturesActive ? "page" : undefined}
        onClick={onNavigate}
        className="sections-hcard sections-card-fixtures group focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 120 72"
          fill="none"
          className="pointer-events-none absolute inset-y-0 end-0 h-full w-24 opacity-15"
        >
          <line
            x1="64"
            y1="0"
            x2="64"
            y2="72"
            stroke="currentColor"
            strokeWidth="1.25"
            className="text-white"
          />
          <circle
            cx="64"
            cy="36"
            r="20"
            stroke="currentColor"
            strokeWidth="1.25"
            className="text-white"
          />
          <circle
            cx="64"
            cy="36"
            r="2"
            fill="currentColor"
            className="text-pitch"
          />
        </svg>

        <div
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-y-0 z-10 flex items-center",
            isPopover ? "end-2.5" : "end-1.5 xl:end-2"
          )}
        >
          <div
            dir="ltr"
            className={cn("flex items-center", isPopover ? "gap-1" : "gap-0.5")}
          >
            <TeamBadge
              code={marquee.home.code}
              shortName={marquee.home.shortName}
              className={cn(
                "sections-fixture-crest -rotate-12 transition-transform duration-200 group-hover:-rotate-6",
                isPopover ? "size-7.5" : "size-5.5 xl:size-6.5"
              )}
            />
            <span className="inline-flex h-4 items-center justify-center rounded-full border border-white/25 bg-navy-deep/90 px-1 font-heading text-chip-gw font-black text-pitch shadow-sm">
              {"VS" /* i18n-exempt: universal sports match separator */}
            </span>
            <TeamBadge
              code={marquee.away.code}
              shortName={marquee.away.shortName}
              className={cn(
                "sections-fixture-crest rotate-12 transition-transform duration-200 group-hover:rotate-6",
                isPopover ? "size-7.5" : "size-5.5 xl:size-6.5"
              )}
            />
          </div>
        </div>

        <div aria-hidden="true" className="sections-hcard-scrim" />
        <span className={titleClass}>{copy.fixtures}</span>
      </Link>

      {/* 2. Press Conferences — Random 2026/27 PL Manager Cutout on Club Gradient */}
      <Link
        href={localePath(locale, "/press-conferences")}
        data-active={pressActive ? "true" : "false"}
        data-layout={layout}
        aria-current={pressActive ? "page" : undefined}
        onClick={onNavigate}
        className={cn(
          "sections-hcard group focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none",
          activeManager.gradientClass
        )}
      >
        <div
          aria-hidden="true"
          className={cn(
            "sections-hmgr-crest-wrap",
            isPopover && "sections-hmgr-crest-wrap-lg"
          )}
        >
          <TeamBadge
            code={activeManager.clubCode}
            shortName=""
            className={cn(
              "sections-mgr-crest",
              isPopover ? "size-5.5" : "size-4.5"
            )}
          />
        </div>

        {/* eslint-disable-next-line @next/next/no-img-element -- locally optimized WebP cutout under public/images/managers/. */}
        <img
          src={activeManager.imageSrc}
          alt=""
          width={280}
          height={280}
          decoding="async"
          className={cn(
            "sections-hmgr-photo transition-transform duration-200 group-hover:scale-105",
            isPopover && "sections-hmgr-photo-lg"
          )}
        />

        <div aria-hidden="true" className="sections-hcard-scrim" />
        <span className={titleClass}>{copy.pressConferences}</span>
      </Link>

      {/* 3. Players — Rotating 3-Star Cutout Trio */}
      <Link
        href={localePath(locale, "/players")}
        data-active={playersActive ? "true" : "false"}
        data-layout={layout}
        aria-current={playersActive ? "page" : undefined}
        onClick={onNavigate}
        className="sections-hcard sections-card-players group focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 120 120"
          fill="none"
          className="pointer-events-none absolute -top-2 end-1 size-18 opacity-15"
        >
          <polygon
            points="60,12 102,36 102,84 60,108 18,84 18,36"
            stroke="currentColor"
            strokeWidth="1.5"
            className="text-pitch"
          />
          <polygon
            points="60,28 88,44 88,76 60,92 32,76 32,44"
            stroke="currentColor"
            strokeWidth="1.2"
            className="text-white"
          />
        </svg>

        <div
          aria-hidden="true"
          className={cn(
            "sections-hplayers-stage",
            isPopover && "sections-hplayers-stage-lg"
          )}
        >
          <SectionPlayerCutout
            code={leftFlankCode}
            className="sections-hplayer-flank-start z-0"
          />
          <SectionPlayerCutout
            code={rightFlankCode}
            className="sections-hplayer-flank-end z-0"
          />
          <SectionPlayerCutout
            code={centerStarCode}
            className="sections-hplayer-center z-10 transition-transform duration-200 group-hover:scale-105"
          />
        </div>

        <div aria-hidden="true" className="sections-hcard-scrim" />
        <span className={titleClass}>{copy.players}</span>
      </Link>

      {/* 4. Fixture Difficulty (FDR) — Angled Official 3x2 Mini Matrix */}
      <Link
        href={localePath(locale, "/fdr")}
        data-active={fdrActive ? "true" : "false"}
        data-layout={layout}
        aria-current={fdrActive ? "page" : undefined}
        onClick={onNavigate}
        className="sections-hcard sections-card-fdr group focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
      >
        <div
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-y-0 z-10 flex items-center",
            isPopover ? "end-2.5" : "end-1.5 xl:end-2.5"
          )}
        >
          <div
            dir="ltr"
            className={cn(
              "sections-fdr-mini grid -rotate-3 grid-cols-3 rounded-lg transition-transform duration-200 group-hover:rotate-0 rtl:rotate-3 rtl:group-hover:rotate-0",
              isPopover
                ? "w-19 gap-1 p-1.5"
                : "w-14.5 gap-0.5 p-1 xl:w-16.5 xl:gap-1"
            )}
          >
            {FDR_MINI_TILES.map((tile, idx) => (
              <span
                key={idx}
                className={cn(
                  "flex items-center justify-center rounded-xs font-heading text-chip-gw font-black tabular-nums",
                  isPopover ? "h-4.5" : "h-3.5 xl:h-4",
                  tile.cls
                )}
              >
                {tile.level}
              </span>
            ))}
          </div>
        </div>

        <div aria-hidden="true" className="sections-hcard-scrim" />
        <span className={titleClass}>{copy.fdrCard}</span>
      </Link>

      {/* 5. Price Changes — Market Sparkline + Riser/Faller Capsules */}
      <Link
        href={localePath(locale, "/price-changes")}
        data-active={pricesActive ? "true" : "false"}
        data-layout={layout}
        aria-current={pricesActive ? "page" : undefined}
        onClick={onNavigate}
        className="sections-hcard sections-card-prices group focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 180 64"
          fill="none"
          className="pointer-events-none absolute inset-0 size-full opacity-28 rtl:-scale-x-100"
        >
          <path
            d="M12 54 L56 44 L88 48 L128 24 L152 28 L170 12"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="text-pitch"
          />
          <circle
            cx="170"
            cy="12"
            r="3"
            fill="currentColor"
            className="text-pitch"
          />
        </svg>

        <div
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-y-0 z-10 flex flex-col items-end justify-center gap-1",
            isPopover ? "end-2.5 gap-1.5" : "end-1.5 xl:end-2.5"
          )}
        >
          <span
            dir="ltr"
            className="inline-flex items-center gap-0.5 rounded-full bg-pitch px-1.5 py-0.5 font-heading text-chip-gw font-black tabular-nums text-navy-deep shadow-md -rotate-2 transition-transform duration-200 group-hover:rotate-0 rtl:rotate-2"
          >
            <svg viewBox="0 0 10 10" className="size-1.5 fill-current">
              <path d="M5 1.5L9 8H1L5 1.5Z" />
            </svg>
            {"+£0.1" /* i18n-exempt: universal FPL price tick */}
          </span>
          <span
            dir="ltr"
            className="inline-flex items-center gap-0.5 rounded-full bg-danger px-1.5 py-0.5 font-heading text-chip-gw font-black tabular-nums text-white shadow-md rotate-2 transition-transform duration-200 group-hover:rotate-0 rtl:-rotate-2"
          >
            <svg viewBox="0 0 10 10" className="size-1.5 fill-current">
              <path d="M5 8.5L1 2H9L5 8.5Z" />
            </svg>
            {"-£0.1" /* i18n-exempt: universal FPL price tick */}
          </span>
        </div>

        <div aria-hidden="true" className="sections-hcard-scrim" />
        <span className={titleClass}>{copy.priceChangesFull}</span>
      </Link>

      {/* 6. Injuries & Cards — Opposing Tilted Yellow & Red Referee Cards */}
      <Link
        href={localePath(locale, "/injuries")}
        data-active={injuriesActive ? "true" : "false"}
        data-layout={layout}
        aria-current={injuriesActive ? "page" : undefined}
        onClick={onNavigate}
        className="sections-hcard sections-card-injuries group focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
      >
        <div
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-y-0 z-10 flex items-center",
            isPopover ? "end-2" : "end-1 xl:end-2"
          )}
        >
          <div dir="ltr" className="flex items-center">
            <RefereeCardsArtwork
              className={cn(
                "transition-transform duration-200 group-hover:scale-105",
                isPopover ? "h-12 w-18" : "h-9.5 w-14 xl:h-10.5 xl:w-15.5"
              )}
            />
          </div>
        </div>

        <div aria-hidden="true" className="sections-hcard-scrim" />
        <span className={titleClass}>{copy.injuriesFull}</span>
      </Link>

      {/* 7. Predicted Lineups — Mini Tactical 4-2-3-1 Pitch Board */}
      <Link
        href={localePath(locale, "/lineups")}
        data-active={lineupsActive ? "true" : "false"}
        data-layout={layout}
        aria-current={lineupsActive ? "page" : undefined}
        onClick={onNavigate}
        className="sections-hcard sections-card-lineups group focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
      >
        <div
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-y-0 z-10 flex items-center",
            isPopover ? "end-2" : "end-1 xl:end-1.5"
          )}
        >
          <TacticalFormationArtwork
            className={cn(
              "transition-transform duration-200 group-hover:scale-105",
              isPopover ? "h-11 w-18" : "h-9.5 w-14 xl:h-10 xl:w-15"
            )}
          />
        </div>

        <div aria-hidden="true" className="sections-hcard-scrim" />
        <span className={titleClass}>{copy.predictedLineups}</span>
      </Link>

      {/* 8. Doctor Studio — Layered FPL Player Card Graphics Creator */}
      <Link
        href={localePath(locale, "/studio")}
        data-active={studioActive ? "true" : "false"}
        data-layout={layout}
        aria-current={studioActive ? "page" : undefined}
        onClick={onNavigate}
        className="sections-hcard sections-card-studio group focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
      >
        <div
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-y-0 z-10 flex items-center",
            isPopover ? "end-1.5" : "end-0.5 xl:end-1"
          )}
        >
          <StudioCardArtwork
            className={cn(
              "transition-transform duration-200 group-hover:scale-105",
              isPopover ? "h-11 w-17" : "h-9.5 w-14 xl:h-10 xl:w-15"
            )}
          />
        </div>

        <div aria-hidden="true" className="sections-hcard-scrim" />
        <span className={titleClass}>{copy.doctorStudio}</span>
      </Link>

      {/* 9. Dream Team — Official FPL Team of the Week Star Emblem */}
      <Link
        href={localePath(locale, "/dream-team")}
        data-active={dreamTeamActive ? "true" : "false"}
        data-layout={layout}
        aria-current={dreamTeamActive ? "page" : undefined}
        onClick={onNavigate}
        className="sections-hcard sections-card-dream-team group focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
      >
        <div
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-y-0 z-10 flex items-center",
            isPopover ? "end-2.5" : "end-1 xl:end-1.5"
          )}
        >
          <DreamTeamStarBadge
            className={cn(
              "transition-transform duration-200 group-hover:scale-110",
              isPopover ? "size-11" : "size-8.5 xl:size-9"
            )}
          />
        </div>

        <div aria-hidden="true" className="sections-hcard-scrim" />
        <span className={titleClass}>{copy.dreamTeam}</span>
      </Link>

      {/* 10. Expected Data — Desktop Strip Only (Popover renders 3-col featured bar above 3x3) */}
      {!isPopover ? (
        <Link
          href={localePath(locale, "/expected-data")}
          data-active={expectedDataActive ? "true" : "false"}
          data-layout={layout}
          aria-current={expectedDataActive ? "page" : undefined}
          onClick={onNavigate}
          className="sections-hcard sections-card-expected group focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 end-1 z-10 flex items-center xl:end-1.5"
          >
            <ExpectedDataArtwork className="h-9 w-13.5 transition-transform duration-200 group-hover:scale-105 xl:h-9.5 xl:w-14.5" />
          </div>

          <div aria-hidden="true" className="sections-hcard-scrim" />
          <span className={titleClass}>{copy.expectedData}</span>
        </Link>
      ) : null}

      {/* 11. GW Quirks (طرائف الجولة) — Desktop Strip Only (Popover renders 3-col featured bar above 3x3) */}
      {!isPopover ? (
        <Link
          href={localePath(locale, "/gw-quirks")}
          data-active={gwQuirksActive ? "true" : "false"}
          data-layout={layout}
          aria-current={gwQuirksActive ? "page" : undefined}
          onClick={onNavigate}
          className="sections-hcard sections-card-quirks group focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 end-1 z-10 flex items-center xl:end-1.5"
          >
            <GwQuirksArtwork className="h-9 w-13.5 transition-transform duration-200 group-hover:scale-105 xl:h-9.5 xl:w-14.5" />
          </div>

          <div aria-hidden="true" className="sections-hcard-scrim" />
          <span className={titleClass}>{copy.gwQuirks}</span>
        </Link>
      ) : null}

      {/* 11. Exclusive Teams — Desktop Strip Popover Opening a 1x4 Horizontal Row */}
      {!isPopover ? (
        <PopoverPrimitive.Root
          open={exclusiveOpen}
          onOpenChange={setExclusiveOpen}
        >
          <PopoverPrimitive.Trigger asChild>
            <button
              type="button"
              data-active={exclusiveActive || exclusiveOpen ? "true" : "false"}
              data-layout={layout}
              aria-expanded={exclusiveOpen}
              className="sections-hcard sections-card-exclusive group cursor-pointer focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 end-0.5 z-10 flex items-center"
              >
                <ExclusiveTeamsArtwork className="h-8.5 w-11 transition-transform duration-200 group-hover:scale-105 xl:h-9 xl:w-11.5" />
              </div>

              <div aria-hidden="true" className="sections-hcard-scrim" />
              <span className={titleClass}>{copy.exclusiveTeams}</span>
            </button>
          </PopoverPrimitive.Trigger>

          <PopoverPrimitive.Portal>
            <PopoverPrimitive.Content
              align="end"
              side="bottom"
              sideOffset={10}
              collisionPadding={16}
              dir={dirFor(locale)}
              className="desktop-sections-popover exclusive-row-popover z-50 rounded-2xl p-3.5 focus:outline-none"
            >
              <div className="mb-2.5 flex items-center justify-between px-0.5">
                <div className="flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="h-4 w-1 rounded-full bg-gold"
                  />
                  <span className="text-sm font-extrabold text-navy-deep">
                    {exCopy.title}
                  </span>
                </div>
                <PopoverPrimitive.Close asChild>
                  <button
                    type="button"
                    aria-label={copy.closeDrawerAria}
                    className="inline-flex size-7 cursor-pointer items-center justify-center rounded-full bg-slate-100 text-slate-600 transition-colors hover:bg-slate-200 hover:text-navy"
                  >
                    <X aria-hidden="true" className="size-3.5" />
                  </button>
                </PopoverPrimitive.Close>
              </div>

              <ExclusiveCategoryTiles
                locale={locale}
                routePath={routePath}
                layout="row4"
                onNavigate={() => {
                  setExclusiveOpen(false);
                  onNavigate?.();
                }}
              />
            </PopoverPrimitive.Content>
          </PopoverPrimitive.Portal>
        </PopoverPrimitive.Root>
      ) : null}
    </div>
  );
}
