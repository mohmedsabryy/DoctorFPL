"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ChevronRight,
  ClipboardList,
  Home,
  LayoutGrid,
  Newspaper,
  ShieldCheck,
  TrendingUp,
  X,
} from "lucide-react";
import { DoctorFplLogoMark } from "@/components/brand-icons";
import { useActiveLocale } from "@/components/locale-provider";
import { TeamBadge } from "@/components/team-badge";
import { DEFAULT_LOCALE, isLocale, localePath } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { getPlayerImage, playerImageChain } from "@/lib/player-image";
import {
  pickNextRandomManagerIndex,
  SECTION_MANAGERS,
} from "@/lib/sections-managers";
import { cn } from "@/lib/utils";
import type { SectionsPreviewData } from "@/server/services/sections-preview";

function stripLocaleSegment(pathname: string): string {
  const parts = pathname.split("/");
  if (parts.length > 1 && isLocale(parts[1])) {
    const rest = parts.slice(2).join("/");
    return rest ? `/${rest}` : "/";
  }
  return pathname || "/";
}

const FALLBACK_MARQUEE = {
  home: { code: 43, shortName: "MCI" }, // i18n-exempt: Premier League club code
  away: { code: 8, shortName: "CHE" }, // i18n-exempt: Premier League club code
};

/** Verified 2026/27 PL outfield star codes used only if live preview is empty. */
const FALLBACK_STAR_POOL = [
  223094, 465730, 201658, 226597, 494595, 244850, 219168, 469142, 177815,
] as const;

const FDR_MINI_TILES = [
  { level: 2, cls: "bg-fdr-2 text-navy-deep" },
  { level: 3, cls: "bg-fdr-3 text-navy" },
  { level: 4, cls: "bg-fdr-4 text-white" },
  { level: 1, cls: "bg-fdr-1 text-white" },
  { level: 2, cls: "bg-fdr-2 text-navy-deep" },
  { level: 5, cls: "bg-fdr-5 text-white" },
] as const;

/**
 * Picks 3 distinct indices from `poolSize`, ensuring the center hero (`[0]`)
 * rotates away from `prevCenter` so every open reveals a fresh star trio.
 */
function pickRandomPlayerTrio(
  poolSize: number,
  prevCenter: number
): [number, number, number] {
  if (poolSize <= 3) {
    return [0, Math.min(1, poolSize - 1), Math.min(2, poolSize - 1)];
  }
  const indices = Array.from({ length: poolSize }, (_, i) => i);
  // Fisher-Yates partial shuffle for 3 distinct indices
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
function SectionPlayerCutout({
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

function getInitials(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "DF"; // i18n-exempt: brand monogram fallback
  const parts = trimmed.split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ""}${parts[1][0] ?? ""}`.toUpperCase();
  }
  return trimmed.slice(0, 2).toUpperCase();
}

/**
 * Effortless Mobile Navigation (`< lg`):
 * - Clean 5-slot thumb dock (`Home · Live Rank · Planner · Doctor Content · Sections`).
 * - Tapping `Sections` slides up a crisp White Broadcast Card Grid (`3` cards
 *   per row) with centered sports visuals, live marquee crests, rotating 3-star
 *   player cutouts, and rotating official Premier League managers on club gradients.
 */
export function MobileBottomNav({
  user,
  sectionsPreview = null,
}: {
  user: {
    name: string;
    email: string;
    image: string | null;
    isStaff?: boolean;
  } | null;
  sectionsPreview?: SectionsPreviewData | null;
}) {
  const pathname = usePathname();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [managerIndex, setManagerIndex] = useState(0);
  const [playerTrio, setPlayerTrio] = useState<[number, number, number]>([
    0, 1, 2,
  ]);
  const initializedRef = useRef(false);

  const segment = pathname.split("/")[1] ?? "";
  const pathLocale = isLocale(segment) ? segment : DEFAULT_LOCALE;
  const locale = useActiveLocale(pathLocale);
  const routePath = stripLocaleSegment(pathname);
  const copy = getDictionary(locale).nav;

  const starPool = useMemo<readonly number[]>(() => {
    if (sectionsPreview && sectionsPreview.featuredPlayers.length >= 3) {
      return sectionsPreview.featuredPlayers.map((p) => p.code);
    }
    return FALLBACK_STAR_POOL;
  }, [sectionsPreview]);

  useEffect(() => {
    setSheetOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!sheetOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSheetOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [sheetOpen]);

  // Pre-roll a fresh random manager and fresh 3-star player trio on initial mount
  // and after the sheet slides closed so every open feels alive with zero flash.
  useEffect(() => {
    if (sheetOpen) return;
    if (!initializedRef.current) {
      initializedRef.current = true;
      setManagerIndex(Math.floor(Math.random() * SECTION_MANAGERS.length));
      setPlayerTrio(pickRandomPlayerTrio(starPool.length, -1));
      return;
    }
    const timer = window.setTimeout(() => {
      setManagerIndex((curr) => pickNextRandomManagerIndex(curr));
      setPlayerTrio((curr) => pickRandomPlayerTrio(starPool.length, curr[0]));
    }, 280);
    return () => window.clearTimeout(timer);
  }, [sheetOpen, starPool.length]);

  const handleToggleSheet = () => {
    setSheetOpen((prev) => !prev);
  };

  const homeHref = localePath(locale, "/");
  const liveHref = localePath(locale, "/live");
  const plannerHref = localePath(locale, "/planner");
  const newsHref = localePath(locale, "/news");
  const pressHref = localePath(locale, "/press-conferences");
  const fixturesHref = localePath(locale, "/fixtures");
  const playersHref = localePath(locale, "/players");
  const fdrHref = localePath(locale, "/fdr");
  const priceChangesHref = localePath(locale, "/price-changes");
  const injuriesHref = localePath(locale, "/injuries");
  const profileHref = localePath(locale, "/profile");

  const matchesRoute = (basePath: string) =>
    routePath === basePath || routePath.startsWith(`${basePath}/`);

  const fixturesActive = matchesRoute("/fixtures");
  const pressActive = matchesRoute("/press-conferences");
  const playersActive = matchesRoute("/players");
  const fdrActive = matchesRoute("/fdr");
  const pricesActive = matchesRoute("/price-changes");
  const injuriesActive = matchesRoute("/injuries");
  const profileActive = matchesRoute("/profile");

  const isSheetRouteActive =
    fixturesActive ||
    pressActive ||
    playersActive ||
    fdrActive ||
    pricesActive ||
    injuriesActive ||
    profileActive;

  const primaryTabs = [
    {
      key: "home",
      href: homeHref,
      label: copy.home,
      active: routePath === "/",
      icon: Home,
    },
    {
      key: "live",
      href: liveHref,
      label: copy.live,
      active: matchesRoute("/live"),
      icon: TrendingUp,
    },
    {
      key: "planner",
      href: plannerHref,
      label: copy.planner,
      active: matchesRoute("/planner"),
      icon: ClipboardList,
    },
    {
      key: "doctor-content",
      href: newsHref,
      label: copy.doctorContent,
      active: matchesRoute("/news"),
      icon: Newspaper,
    },
  ];

  const activeManager = SECTION_MANAGERS[managerIndex] ?? SECTION_MANAGERS[0];
  const marquee = sectionsPreview?.marqueeFixture ?? FALLBACK_MARQUEE;

  const centerStarCode = starPool[playerTrio[0]] ?? FALLBACK_STAR_POOL[0];
  const leftFlankCode = starPool[playerTrio[1]] ?? FALLBACK_STAR_POOL[1];
  const rightFlankCode = starPool[playerTrio[2]] ?? FALLBACK_STAR_POOL[2];

  const upcomingItems = [
    copy.expertsFull,
    copy.celebrities,
    copy.predictedLineups,
  ];

  return (
    <>
      {/* Backdrop Scrim */}
      <div
        aria-hidden="true"
        onClick={() => setSheetOpen(false)}
        className={cn(
          "fixed inset-0 z-40 bg-navy-deep/55 backdrop-blur-xs transition-opacity duration-200 lg:hidden",
          sheetOpen ? "opacity-100" : "pointer-events-none opacity-0"
        )}
      />

      {/* Crisp White 3-Column Broadcast Sections Sheet (Anchored Above Bottom Dock) */}
      <div
        data-open={sheetOpen ? "true" : "false"}
        role="dialog"
        aria-modal={sheetOpen ? "true" : undefined}
        aria-hidden={!sheetOpen}
        aria-label={copy.moreMenuTitle}
        className="mobile-sections-sheet fixed inset-x-0 bottom-[var(--mobile-nav-height)] z-40 overflow-y-auto rounded-t-3xl px-3.5 pt-2.5 pb-4 lg:hidden"
      >
        {/* Subtle Native Grab Pill */}
        <div
          aria-hidden="true"
          className="mx-auto mb-2.5 h-1 w-10 rounded-full bg-slate-300"
        />

        {/* Sheet Header */}
        <div className="mb-3 flex items-center justify-between px-0.5">
          <div className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="h-4 w-1 rounded-full bg-pitch-strong"
            />
            <span className="text-sm font-bold text-navy">
              {copy.moreMenuTitle}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setSheetOpen(false)}
            aria-label={copy.closeDrawerAria}
            className="inline-flex size-7.5 cursor-pointer items-center justify-center rounded-full bg-slate-100 text-slate-600 transition-colors hover:bg-slate-200 hover:text-navy active:scale-95"
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        </div>

        {/* Compact 3-Column Broadcast Poster Card Grid */}
        <div className="grid grid-cols-3 gap-2">
          {/* 1. Fixtures — Centered Marquee Clash Twin Tilted Crests + VS */}
          <Link
            href={fixturesHref}
            data-active={fixturesActive ? "true" : "false"}
            onClick={() => setSheetOpen(false)}
            className="sections-tile sections-card-fixtures group focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
          >
            {/* Subtle Pitch Halfway-Line & Center-Circle Watermark */}
            <svg
              aria-hidden="true"
              viewBox="0 0 120 110"
              fill="none"
              className="pointer-events-none absolute inset-0 size-full opacity-15"
            >
              <line
                x1="60"
                y1="0"
                x2="60"
                y2="110"
                stroke="currentColor"
                strokeWidth="1.25"
                className="text-white"
              />
              <circle
                cx="60"
                cy="44"
                r="22"
                stroke="currentColor"
                strokeWidth="1.25"
                className="text-white"
              />
              <circle
                cx="60"
                cy="44"
                r="2"
                fill="currentColor"
                className="text-pitch"
              />
            </svg>

            {/* Centered Marquee GW Match Crests with Opposing Tilt & VS Capsule */}
            <div
              aria-hidden="true"
              dir="ltr"
              className="pointer-events-none absolute inset-x-0 top-4 flex items-center justify-center gap-1"
            >
              <TeamBadge
                code={marquee.home.code}
                shortName={marquee.home.shortName}
                className="sections-fixture-crest size-8 -rotate-12 transition-transform duration-200 group-hover:-rotate-6"
              />
              <span className="inline-flex h-4.5 items-center justify-center rounded-full border border-white/25 bg-navy-deep/90 px-1.5 font-heading text-chip-gw font-black text-pitch shadow-sm">
                {"VS" /* i18n-exempt: universal sports match separator */}
              </span>
              <TeamBadge
                code={marquee.away.code}
                shortName={marquee.away.shortName}
                className="sections-fixture-crest size-8 rotate-12 transition-transform duration-200 group-hover:rotate-6"
              />
            </div>

            <div aria-hidden="true" className="sections-tile-scrim" />
            <span className="sections-tile-title absolute inset-x-1.5 bottom-2 z-20 text-center text-micro font-bold leading-tight text-white">
              {copy.fixtures}
            </span>
          </Link>

          {/* 2. Press Conferences — Centered Random PL Manager on Club Gradient */}
          <Link
            href={pressHref}
            data-active={pressActive ? "true" : "false"}
            onClick={() => setSheetOpen(false)}
            className={cn(
              "sections-tile group focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none",
              activeManager.gradientClass
            )}
          >
            {/* Luminous Club Crest Badge Behind Manager (Visible on All 18 Club Colors) */}
            <div aria-hidden="true" className="sections-mgr-crest-wrap">
              <TeamBadge
                code={activeManager.clubCode}
                shortName=""
                className="sections-mgr-crest size-6.5"
              />
            </div>

            {/* Centered Official 2026/27 PL Manager Transparent Cutout */}
            {/* eslint-disable-next-line @next/next/no-img-element -- locally optimized WebP cutout under public/images/managers/. */}
            <img
              src={activeManager.imageSrc}
              alt=""
              width={280}
              height={280}
              decoding="async"
              className="sections-mgr-photo transition-transform duration-200 group-hover:scale-105"
            />

            <div aria-hidden="true" className="sections-tile-scrim" />
            <span className="sections-tile-title absolute inset-x-1.5 bottom-2 z-20 text-center text-micro font-bold leading-tight text-white">
              {copy.pressConferences}
            </span>
          </Link>

          {/* 3. Players — Centered Rotating 3-Star Cutout Combination */}
          <Link
            href={playersHref}
            data-active={playersActive ? "true" : "false"}
            onClick={() => setSheetOpen(false)}
            className="sections-tile sections-card-players group focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
          >
            {/* Subtle Centered Hexagonal Stat-Radar Watermark */}
            <svg
              aria-hidden="true"
              viewBox="0 0 120 120"
              fill="none"
              className="pointer-events-none absolute inset-x-0 -top-2 mx-auto size-22 opacity-15"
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

            {/* Centered 3-Player Overlapping Cutout Trio (Enlarged Flanks + Hero) */}
            <div aria-hidden="true" className="sections-players-stage">
              <SectionPlayerCutout
                code={leftFlankCode}
                className="sections-player-flank-start z-10"
              />
              <SectionPlayerCutout
                code={rightFlankCode}
                className="sections-player-flank-end z-10"
              />
              <SectionPlayerCutout
                code={centerStarCode}
                className="sections-player-center z-20 transition-transform duration-200 group-hover:scale-105"
              />
            </div>

            <div aria-hidden="true" className="sections-tile-scrim z-20" />
            <span className="sections-tile-title absolute inset-x-1.5 bottom-2 z-30 text-center text-micro font-bold leading-tight text-white">
              {copy.players}
            </span>
          </Link>

          {/* 4. Fixture Difficulty (FDR) — Centered Angled Official Mini Matrix */}
          <Link
            href={fdrHref}
            data-active={fdrActive ? "true" : "false"}
            onClick={() => setSheetOpen(false)}
            className="sections-tile sections-card-fdr group focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
          >
            {/* Centered Miniature Official FPL FDR Color Matrix */}
            <div
              aria-hidden="true"
              dir="ltr"
              className="sections-fdr-mini pointer-events-none absolute inset-x-0 top-2.5 mx-auto grid w-21 -rotate-3 grid-cols-3 gap-1 rounded-xl p-1.5 transition-transform duration-200 group-hover:rotate-0 rtl:rotate-3 rtl:group-hover:rotate-0"
            >
              {FDR_MINI_TILES.map((tile, idx) => (
                <span
                  key={idx}
                  className={cn(
                    "flex h-4.5 items-center justify-center rounded-sm font-heading text-chip-gw font-black tabular-nums",
                    tile.cls
                  )}
                >
                  {tile.level}
                </span>
              ))}
            </div>

            <div aria-hidden="true" className="sections-tile-scrim" />
            <span className="sections-tile-title absolute inset-x-1.5 bottom-2 z-20 text-center text-micro font-bold leading-tight text-white">
              {copy.fdrCard}
            </span>
          </Link>

          {/* 5. Price Changes — Centered Market Curve + Riser/Faller Capsules */}
          <Link
            href={priceChangesHref}
            data-active={pricesActive ? "true" : "false"}
            onClick={() => setSheetOpen(false)}
            className="sections-tile sections-card-prices group focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
          >
            {/* Rising Broadcast Sparkline */}
            <svg
              aria-hidden="true"
              viewBox="0 0 120 110"
              fill="none"
              className="pointer-events-none absolute inset-0 size-full opacity-30"
            >
              <path
                d="M6 90 L34 72 L56 78 L84 44 L102 50 L114 22"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="text-pitch"
              />
              <circle
                cx="114"
                cy="22"
                r="3.2"
                fill="currentColor"
                className="text-pitch"
              />
            </svg>

            {/* Centered Floating Riser & Faller Broadcast Pills */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-2.5 flex flex-col items-center gap-1.5"
            >
              <span
                dir="ltr"
                className="inline-flex items-center gap-1 rounded-full bg-pitch px-2 py-0.5 font-heading text-chip-gw font-black tabular-nums text-navy-deep shadow-md -rotate-3 transition-transform duration-200 group-hover:rotate-0 rtl:rotate-3"
              >
                <svg viewBox="0 0 10 10" className="size-2 fill-current">
                  <path d="M5 1.5L9 8H1L5 1.5Z" />
                </svg>
                {"+£0.1" /* i18n-exempt: universal FPL price tick */}
              </span>
              <span
                dir="ltr"
                className="inline-flex items-center gap-1 rounded-full bg-danger px-2 py-0.5 font-heading text-chip-gw font-black tabular-nums text-white shadow-md rotate-3 transition-transform duration-200 group-hover:rotate-0 rtl:-rotate-3"
              >
                <svg viewBox="0 0 10 10" className="size-2 fill-current">
                  <path d="M5 8.5L1 2H9L5 8.5Z" />
                </svg>
                {"-£0.1" /* i18n-exempt: universal FPL price tick */}
              </span>
            </div>

            <div aria-hidden="true" className="sections-tile-scrim" />
            <span className="sections-tile-title absolute inset-x-1.5 bottom-2 z-20 text-center text-micro font-bold leading-tight text-white">
              {copy.priceChangesFull}
            </span>
          </Link>

          {/* 6. Injuries & Cards — Centered Opposing Tilted Yellow & Red Referee Cards */}
          <Link
            href={injuriesHref}
            data-active={injuriesActive ? "true" : "false"}
            onClick={() => setSheetOpen(false)}
            className="sections-tile sections-card-injuries group focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
          >
            {/* Centered Opposing Tilted Referee Cards Artwork */}
            <div
              aria-hidden="true"
              dir="ltr"
              className="pointer-events-none absolute inset-x-0 top-2.5 flex items-center justify-center"
            >
              <svg
                viewBox="0 0 88 56"
                fill="none"
                className="h-12 w-20 transition-transform duration-200 group-hover:scale-105"
              >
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
            </div>

            <div aria-hidden="true" className="sections-tile-scrim" />
            <span className="sections-tile-title absolute inset-x-1.5 bottom-2 z-20 text-center text-micro font-bold leading-tight text-white">
              {copy.injuriesFull}
            </span>
          </Link>

          {/* 7. Manager Profile — Centered Avatar / Brand Passport Medallion */}
          <Link
            href={profileHref}
            data-active={profileActive ? "true" : "false"}
            onClick={() => setSheetOpen(false)}
            className="sections-tile sections-card-profile group focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
          >
            {/* Subtle Centered DoctorFPL Lion Crest Watermark */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-1 flex justify-center opacity-15"
            >
              <DoctorFplLogoMark tone="light" className="size-16" />
            </div>

            {/* Centered Personal Avatar or Brand Passport Medallion */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-2.5 mx-auto flex size-11 items-center justify-center overflow-hidden rounded-full border border-white/25 bg-navy-deep/75 ring-2 ring-pitch/75 shadow-lg transition-transform duration-200 group-hover:scale-105"
            >
              {user?.image ? (
                // eslint-disable-next-line @next/next/no-img-element -- OAuth user avatar already loaded in header.
                <img
                  src={user.image}
                  alt=""
                  width={44}
                  height={44}
                  referrerPolicy="no-referrer"
                  className="size-full object-cover"
                />
              ) : user ? (
                <span className="font-heading text-xs font-black text-white">
                  {getInitials(user.name)}
                </span>
              ) : (
                <DoctorFplLogoMark tone="light" className="size-7" />
              )}
            </div>

            <div aria-hidden="true" className="sections-tile-scrim" />
            <span className="sections-tile-title absolute inset-x-1.5 bottom-2 z-20 text-center text-micro font-bold leading-tight text-white">
              {copy.profile}
            </span>
          </Link>
        </div>

        {/* Staff-Only Admin Studio Full-Width Command Bar (Preserves 3-Col Symmetry) */}
        {user?.isStaff ? (
          <Link
            href="/ar/admin"
            onClick={() => setSheetOpen(false)}
            className="sections-admin-bar mt-2.5 flex min-h-10.5 items-center justify-between rounded-xl px-3.5 py-2 text-xs font-bold text-pitch-strong transition-transform active:scale-[0.985]"
          >
            <span className="flex items-center gap-2">
              <ShieldCheck aria-hidden="true" className="size-4 shrink-0" />
              <span>{copy.admin}</span>
            </span>
            <ChevronRight
              aria-hidden="true"
              className="size-4 text-pitch-strong rtl:rotate-180"
            />
          </Link>
        ) : null}

        {/* Refined Compact Upcoming Strip */}
        <div className="mt-2.5 flex flex-wrap items-center justify-center gap-1.5">
          <span className="text-micro font-bold text-pitch-strong">
            {copy.soonBadge}:
          </span>
          {upcomingItems.map((item) => (
            <span
              key={item}
              className="rounded-full border border-slate-200/90 bg-slate-100/90 px-2 py-0.5 text-micro font-medium text-slate-600"
            >
              {item}
            </span>
          ))}
        </div>
      </div>

      {/* Fixed 5-Tab Mobile Bottom Dock */}
      <nav
        aria-label={copy.primaryNav}
        data-slot="mobile-bottom-nav"
        className="mobile-bottom-dock fixed inset-x-0 bottom-0 z-50 lg:hidden"
      >
        <ul className="mx-auto grid h-[var(--mobile-nav-height)] max-w-lg grid-cols-5 items-stretch px-1">
          {primaryTabs.map((tab) => {
            const Icon = tab.icon;
            return (
              <li key={tab.key} className="flex min-w-0">
                <Link
                  href={tab.href}
                  aria-current={tab.active ? "page" : undefined}
                  className={cn(
                    "relative flex min-h-11 flex-1 flex-col items-center justify-center gap-1 px-1 text-center transition-colors active:opacity-80 focus-visible:ring-2 focus-visible:ring-white/75 focus-visible:outline-none",
                    tab.active
                      ? "text-pitch"
                      : "text-white/65 hover:text-white/90"
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "absolute top-0 h-0.5 w-7 rounded-full transition-opacity",
                      tab.active ? "bg-pitch opacity-100" : "opacity-0"
                    )}
                  />
                  <Icon aria-hidden="true" className="size-5 shrink-0" />
                  <span
                    className={cn(
                      "max-w-full truncate text-chip-gw leading-none",
                      tab.active ? "font-bold" : "font-medium"
                    )}
                  >
                    {tab.label}
                  </span>
                </Link>
              </li>
            );
          })}

          {/* 5th Tab: Broadcast Visual Sections Sheet Toggle */}
          <li className="flex min-w-0">
            <button
              type="button"
              onClick={handleToggleSheet}
              aria-expanded={sheetOpen}
              className={cn(
                "relative flex min-h-11 flex-1 cursor-pointer flex-col items-center justify-center gap-1 px-1 text-center transition-colors active:opacity-80 focus-visible:ring-2 focus-visible:ring-white/75 focus-visible:outline-none",
                isSheetRouteActive || sheetOpen
                  ? "text-pitch"
                  : "text-white/65 hover:text-white/90"
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "absolute top-0 h-0.5 w-7 rounded-full transition-opacity",
                  isSheetRouteActive || sheetOpen
                    ? "bg-pitch opacity-100"
                    : "opacity-0"
                )}
              />
              <LayoutGrid aria-hidden="true" className="size-5 shrink-0" />
              <span
                className={cn(
                  "max-w-full truncate text-chip-gw leading-none",
                  isSheetRouteActive || sheetOpen ? "font-bold" : "font-medium"
                )}
              >
                {copy.more}
              </span>
            </button>
          </li>
        </ul>
      </nav>
    </>
  );
}
