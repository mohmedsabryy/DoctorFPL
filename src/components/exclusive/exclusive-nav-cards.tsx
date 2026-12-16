"use client";

import Link from "next/link";
import { localePath, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import type { ExclusiveCategoryKey } from "@/lib/exclusive-teams-types";
import { cn } from "@/lib/utils";

/**
 * Master DoctorFPL "Exclusive Teams" emblem artwork (Gold-Crown Shield + Layered
 * Pitch Squad Star) used on the Desktop Strip & Mobile Sections entry trigger.
 */
export function ExclusiveTeamsArtwork({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 88 56" fill="none" aria-hidden="true" className={className}>
      {/* Subtle Stadium Radar Arcs */}
      <circle
        cx="44"
        cy="30"
        r="22"
        stroke="var(--color-gold)"
        strokeOpacity="0.28"
        strokeWidth="1.2"
        strokeDasharray="3 3"
      />
      {/* Left Wing Card */}
      <g transform="rotate(-12 24 31)">
        <rect
          x="12"
          y="15"
          width="21"
          height="28"
          rx="4.5"
          fill="var(--color-navy-surface)"
          stroke="var(--color-pitch)"
          strokeOpacity="0.6"
          strokeWidth="1.3"
        />
        <circle cx="22.5" cy="24" r="3.4" fill="var(--color-white)" opacity="0.85" />
        <path
          d="M16.5 34C17.2 30.2 19.5 28.8 22.5 28.8C25.5 28.8 27.8 30.2 28.5 34H16.5Z"
          fill="var(--color-white)"
          opacity="0.72"
        />
      </g>
      {/* Right Wing Card */}
      <g transform="rotate(12 64 31)">
        <rect
          x="55"
          y="15"
          width="21"
          height="28"
          rx="4.5"
          fill="var(--color-navy-surface)"
          stroke="var(--color-sky-bright)"
          strokeOpacity="0.6"
          strokeWidth="1.3"
        />
        <circle cx="65.5" cy="24" r="3.4" fill="var(--color-white)" opacity="0.85" />
        <path
          d="M59.5 34C60.2 30.2 62.5 28.8 65.5 28.8C68.5 28.8 70.8 30.2 71.5 34H59.5Z"
          fill="var(--color-white)"
          opacity="0.72"
        />
      </g>
      {/* Center Championship Gold Crowned Shield Card */}
      <rect
        x="30.5"
        y="11"
        width="27"
        height="36"
        rx="6"
        fill="var(--color-navy-deep)"
        stroke="var(--color-gold)"
        strokeWidth="1.7"
      />
      {/* Gold Crown */}
      <path
        d="M36 9.5L39 5.5L44 8.2L49 5.5L52 9.5H36Z"
        fill="var(--color-gold)"
      />
      <circle cx="44" cy="22.5" r="4.3" fill="var(--color-white)" />
      <path
        d="M36.5 35C37.4 30.2 40.3 28.2 44 28.2C47.7 28.2 50.6 30.2 51.5 35H36.5Z"
        fill="var(--color-pitch)"
      />
      <rect x="33.5" y="38.5" width="21" height="4.5" rx="2" fill="var(--color-gold)" />
    </svg>
  );
}

/** Category 1: Footballers — Pro Match Jersey + Pitch Arcs */
export function FootballersArtwork({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 88 56" fill="none" aria-hidden="true" className={className}>
      <path
        d="M6 48C22 36 66 36 82 48"
        stroke="var(--color-pitch)"
        strokeOpacity="0.3"
        strokeWidth="1.4"
      />
      {/* Pro Kit Silhouette */}
      <path
        d="M31 11L20 18L24.5 27L30 24.5V46H58V24.5L63.5 27L68 18L57 11L50.5 14.5C47 16.5 41 16.5 37.5 14.5L31 11Z"
        fill="var(--color-navy-deep)"
        stroke="var(--color-pitch)"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      {/* Vertical Kit Stripes */}
      <rect x="36" y="16" width="4" height="29" fill="var(--color-pitch)" opacity="0.28" />
      <rect x="48" y="16" width="4" height="29" fill="var(--color-pitch)" opacity="0.28" />
      {/* Kit Number 10 */}
      <text
        x="44"
        y="35"
        textAnchor="middle"
        fill="var(--color-white)"
        fontSize="14"
        fontWeight="900"
      >
        {"10" /* i18n-exempt: iconic football shirt number */}
      </text>
      {/* Football Badge Accent */}
      <circle cx="67" cy="40" r="7" fill="var(--color-pitch)" />
      <polygon
        points="67,35.6 70.6,38.2 69.2,42.5 64.8,42.5 63.4,38.2"
        fill="var(--color-navy-deep)"
      />
    </svg>
  );
}

/** Category 2: Top of All Time — Championship Gold #1 Laurel Shield & Podium */
export function AllTimeLegendsArtwork({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 88 56" fill="none" aria-hidden="true" className={className}>
      {/* Ascending Podium Bars */}
      <rect x="16" y="34" width="14" height="14" rx="3" fill="var(--color-white)" opacity="0.2" />
      <rect x="58" y="38" width="14" height="10" rx="3" fill="var(--color-white)" opacity="0.16" />
      {/* Center Championship Gold Shield */}
      <path
        d="M44 7L60 13.5V27.5C60 37.8 53 45.2 44 49C35 45.2 28 37.8 28 27.5V13.5L44 7Z"
        fill="var(--color-navy-deep)"
        stroke="var(--color-gold)"
        strokeWidth="1.8"
      />
      <path
        d="M37 15.5L40 11.5L44 14L48 11.5L51 15.5H37Z"
        fill="var(--color-gold)"
      />
      <text
        x="44"
        y="34.5"
        textAnchor="middle"
        fill="var(--color-gold)"
        fontSize="15"
        fontWeight="900"
      >
        {"#1" /* i18n-exempt: universal rank #1 mark */}
      </text>
    </svg>
  );
}

/** Category 3: Arab Creators — Studio Broadcast Mic + Signal Arcs */
export function ArabCreatorsArtwork({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 88 56" fill="none" aria-hidden="true" className={className}>
      {/* Broadcast Signal Arcs */}
      <path
        d="M27 17C22 22 22 32 27 37"
        stroke="var(--color-pitch)"
        strokeOpacity="0.55"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
      <path
        d="M61 17C66 22 66 32 61 37"
        stroke="var(--color-pitch)"
        strokeOpacity="0.55"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
      <path
        d="M21 12C13 20 13 34 21 42"
        stroke="var(--color-sky-bright)"
        strokeOpacity="0.35"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      <path
        d="M67 12C75 20 75 34 67 42"
        stroke="var(--color-sky-bright)"
        strokeOpacity="0.35"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      {/* Broadcast Studio Condenser Mic */}
      <rect
        x="36"
        y="9"
        width="16"
        height="24"
        rx="8"
        fill="var(--color-navy-deep)"
        stroke="var(--color-white)"
        strokeWidth="1.6"
      />
      <line x1="40" y1="16" x2="48" y2="16" stroke="var(--color-pitch)" strokeWidth="1.5" strokeLinecap="round" />
      <line x1="40" y1="21" x2="48" y2="21" stroke="var(--color-pitch)" strokeWidth="1.5" strokeLinecap="round" />
      <line x1="40" y1="26" x2="48" y2="26" stroke="var(--color-pitch)" strokeWidth="1.5" strokeLinecap="round" />
      <path
        d="M31 26C31 33.2 36.8 39 44 39C51.2 39 57 33.2 57 26"
        stroke="var(--color-white)"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <line x1="44" y1="39" x2="44" y2="46" stroke="var(--color-white)" strokeWidth="1.8" strokeLinecap="round" />
      <line x1="36" y1="46" x2="52" y2="46" stroke="var(--color-pitch)" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

/** Category 4: FPL Creators — Global Meridian Broadcast Play Orb */
export function FplCreatorsArtwork({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 88 56" fill="none" aria-hidden="true" className={className}>
      {/* Global Meridian Sphere */}
      <circle
        cx="44"
        cy="28"
        r="19"
        fill="var(--color-navy-deep)"
        stroke="var(--color-sky-bright)"
        strokeWidth="1.6"
      />
      <ellipse
        cx="44"
        cy="28"
        rx="9.5"
        ry="19"
        stroke="var(--color-white)"
        strokeOpacity="0.28"
        strokeWidth="1.2"
      />
      <line
        x1="25"
        y1="28"
        x2="63"
        y2="28"
        stroke="var(--color-white)"
        strokeOpacity="0.28"
        strokeWidth="1.2"
      />
      {/* Play / Stream Triangle Core */}
      <polygon
        points="40,20 53,28 40,36"
        fill="var(--color-pitch)"
      />
      {/* Live Orbit Dot */}
      <circle cx="64" cy="14" r="3.2" fill="var(--color-gold)" />
      <circle cx="24" cy="41" r="2.4" fill="var(--color-sky-bright)" />
    </svg>
  );
}

export function ExclusiveCategoryArtwork({
  category,
  className,
}: {
  category: ExclusiveCategoryKey;
  className?: string;
}) {
  switch (category) {
    case "FOOTBALLERS":
      return <FootballersArtwork className={className} />;
    case "ALL_TIME":
      return <AllTimeLegendsArtwork className={className} />;
    case "ARAB_CREATORS":
      return <ArabCreatorsArtwork className={className} />;
    case "FPL_CREATORS":
      return <FplCreatorsArtwork className={className} />;
  }
}

/**
 * Reusable 4-Category Exclusive Teams selector cards:
 * - `layout="grid2x2"` -> Crisp 2x2 broadcast poster grid inside Mobile Sections sub-panel.
 * - `layout="row4"` -> Sleek 1x4 single horizontal broadcast row on Desktop!
 */
export function ExclusiveCategoryTiles({
  locale,
  routePath,
  layout,
  onNavigate,
}: {
  locale: Locale;
  routePath: string;
  layout: "grid2x2" | "row4";
  onNavigate?: () => void;
}) {
  const copy = getDictionary(locale).exclusiveTeams;
  const isRow = layout === "row4";

  const cards: Array<{
    key: ExclusiveCategoryKey;
    href: string;
    label: string;
    subtitle: string;
    cardClass: string;
    active: boolean;
  }> = [
    {
      key: "FOOTBALLERS",
      href: "/exclusive-teams/footballers",
      label: copy.categories.footballers,
      subtitle: copy.categoryShortDesc.footballers,
      cardClass: "exclusive-nav-footballers",
      active: routePath.startsWith("/exclusive-teams/footballers"),
    },
    {
      key: "ALL_TIME",
      href: "/exclusive-teams/all-time",
      label: copy.categories.allTime,
      subtitle: copy.categoryShortDesc.allTime,
      cardClass: "exclusive-nav-all-time",
      active: routePath.startsWith("/exclusive-teams/all-time"),
    },
    {
      key: "ARAB_CREATORS",
      href: "/exclusive-teams/arab-creators",
      label: copy.categories.arabCreators,
      subtitle: copy.categoryShortDesc.arabCreators,
      cardClass: "exclusive-nav-arab-creators",
      active: routePath.startsWith("/exclusive-teams/arab-creators"),
    },
    {
      key: "FPL_CREATORS",
      href: "/exclusive-teams/fpl-creators",
      label: copy.categories.fplCreators,
      subtitle: copy.categoryShortDesc.fplCreators,
      cardClass: "exclusive-nav-fpl-creators",
      active: routePath.startsWith("/exclusive-teams/fpl-creators"),
    },
  ];

  return (
    <div
      className={cn(
        "grid",
        isRow ? "grid-cols-4 gap-2.5" : "grid-cols-2 gap-2.5"
      )}
    >
      {cards.map((card) => (
        <Link
          key={card.key}
          href={localePath(locale, card.href)}
          data-active={card.active ? "true" : "false"}
          onClick={onNavigate}
          className={cn(
            "exclusive-nav-tile group relative overflow-hidden rounded-2xl transition-all duration-200 focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none active:scale-[0.98]",
            isRow
              ? "flex min-h-20 items-center justify-between gap-2 px-3.5 py-2.5"
              : "flex min-h-30 flex-col items-center justify-between p-3 text-center",
            card.cardClass
          )}
        >
          {isRow ? (
            <>
              <div className="relative z-10 min-w-0 flex-1 text-start">
                <span className="block text-xs font-extrabold leading-snug text-white">
                  {card.label}
                </span>
                <span className="mt-0.5 block text-chip-gw font-medium leading-tight text-white/75">
                  {card.subtitle}
                </span>
              </div>
              <ExclusiveCategoryArtwork
                category={card.key}
                className="relative z-10 h-11 w-14 shrink-0 transition-transform duration-200 group-hover:scale-105"
              />
            </>
          ) : (
            <>
              <ExclusiveCategoryArtwork
                category={card.key}
                className="relative z-10 h-13 w-20 transition-transform duration-200 group-hover:scale-105"
              />
              <div className="relative z-10 w-full">
                <span className="block text-xs font-extrabold leading-snug text-white">
                  {card.label}
                </span>
                <span className="mt-0.5 block text-chip-gw font-medium leading-tight text-white/75">
                  {card.subtitle}
                </span>
              </div>
            </>
          )}
        </Link>
      ))}
    </div>
  );
}
