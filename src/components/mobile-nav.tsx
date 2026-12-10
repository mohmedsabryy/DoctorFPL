"use client";

import { useEffect, useRef, useState } from "react";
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

const FALLBACK_STAR_CODES = [223094, 226597, 494595] as const;

const FDR_MINI_TILES = [
  { level: 2, cls: "bg-fdr-2 text-navy-deep" },
  { level: 3, cls: "bg-fdr-3 text-navy" },
  { level: 4, cls: "bg-fdr-4 text-white" },
  { level: 1, cls: "bg-fdr-1 text-white" },
  { level: 2, cls: "bg-fdr-2 text-navy-deep" },
  { level: 5, cls: "bg-fdr-5 text-white" },
] as const;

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
      loading="lazy"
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
 * - Tapping `Sections` slides up a Broadcast Visual Card Grid anchored directly
 *   above the dock with bespoke sports artwork, live marquee crests, overlapping
 *   star cutouts, and rotating official Premier League managers on club gradients.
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
  const initializedRef = useRef(false);

  const segment = pathname.split("/")[1] ?? "";
  const pathLocale = isLocale(segment) ? segment : DEFAULT_LOCALE;
  const locale = useActiveLocale(pathLocale);
  const routePath = stripLocaleSegment(pathname);
  const copy = getDictionary(locale).nav;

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

  // Pre-roll a fresh random manager on initial client mount and after the sheet
  // finishes sliding closed so every open reveals a new club instantaneously.
  useEffect(() => {
    if (sheetOpen) return;
    if (!initializedRef.current) {
      initializedRef.current = true;
      setManagerIndex(Math.floor(Math.random() * SECTION_MANAGERS.length));
      return;
    }
    const timer = window.setTimeout(() => {
      setManagerIndex((curr) => pickNextRandomManagerIndex(curr));
    }, 280);
    return () => window.clearTimeout(timer);
  }, [sheetOpen]);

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
  const profileHref = localePath(locale, "/profile");

  const matchesRoute = (basePath: string) =>
    routePath === basePath || routePath.startsWith(`${basePath}/`);

  const fixturesActive = matchesRoute("/fixtures");
  const pressActive = matchesRoute("/press-conferences");
  const playersActive = matchesRoute("/players");
  const fdrActive = matchesRoute("/fdr");
  const pricesActive = matchesRoute("/price-changes");
  const profileActive = matchesRoute("/profile");

  const isSheetRouteActive =
    fixturesActive ||
    pressActive ||
    playersActive ||
    fdrActive ||
    pricesActive ||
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

  const starCodes: readonly number[] =
    sectionsPreview && sectionsPreview.featuredPlayers.length >= 3
      ? sectionsPreview.featuredPlayers.slice(0, 3).map((p) => p.code)
      : FALLBACK_STAR_CODES;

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
          "fixed inset-0 z-40 bg-navy-deep/65 backdrop-blur-xs transition-opacity duration-200 lg:hidden",
          sheetOpen ? "opacity-100" : "pointer-events-none opacity-0"
        )}
      />

      {/* Broadcast Visual Sections Grid Sheet (Anchored Above Bottom Dock) */}
      <div
        data-open={sheetOpen ? "true" : "false"}
        role="dialog"
        aria-modal={sheetOpen ? "true" : undefined}
        aria-hidden={!sheetOpen}
        aria-label={copy.moreMenuTitle}
        className="mobile-sections-sheet fixed inset-x-0 bottom-[var(--mobile-nav-height)] z-40 overflow-y-auto rounded-t-3xl px-4 pt-2.5 pb-4 lg:hidden"
      >
        {/* Subtle Native Grab Pill */}
        <div
          aria-hidden="true"
          className="mx-auto mb-2.5 h-1 w-10 rounded-full bg-white/25"
        />

        {/* Sheet Header */}
        <div className="mb-3 flex items-center justify-between px-0.5">
          <div className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="h-4 w-1 rounded-full bg-pitch"
            />
            <span className="text-sm font-bold text-white">
              {copy.moreMenuTitle}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setSheetOpen(false)}
            aria-label={copy.closeDrawerAria}
            className="inline-flex size-7.5 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-white/10 text-white/80 transition-colors hover:bg-white/20 hover:text-white active:scale-95"
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        </div>

        {/* Balanced 2x3 Broadcast Poster Card Grid */}
        <div className="grid grid-cols-2 gap-2.5">
          {/* 1. Fixtures — Marquee Clash Twin Tilted Crests + VS */}
          <Link
            href={fixturesHref}
            data-active={fixturesActive ? "true" : "false"}
            onClick={() => setSheetOpen(false)}
            className="sections-tile sections-card-fixtures group focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
          >
            {/* Subtle Pitch Halfway-Line & Center-Circle Watermark */}
            <svg
              aria-hidden="true"
              viewBox="0 0 180 110"
              fill="none"
              className="pointer-events-none absolute inset-0 size-full opacity-15"
            >
              <line
                x1="90"
                y1="0"
                x2="90"
                y2="110"
                stroke="currentColor"
                strokeWidth="1.25"
                className="text-white"
              />
              <circle
                cx="90"
                cy="55"
                r="26"
                stroke="currentColor"
                strokeWidth="1.25"
                className="text-white"
              />
              <circle cx="90" cy="55" r="2.5" fill="currentColor" className="text-pitch" />
            </svg>

            {/* Marquee GW Match Crests with Opposing Tilt & VS Capsule */}
            <div
              aria-hidden="true"
              dir="ltr"
              className="pointer-events-none absolute top-2.5 end-2.5 flex items-center gap-1"
            >
              <TeamBadge
                code={marquee.home.code}
                shortName={marquee.home.shortName}
                className="sections-fixture-crest size-9.5 -rotate-12 transition-transform duration-200 group-hover:-rotate-6"
              />
              <span className="inline-flex h-5 items-center justify-center rounded-full border border-white/25 bg-navy-deep/85 px-1.5 font-heading text-chip-gw font-black text-pitch shadow-sm">
                {"VS" /* i18n-exempt: universal sports match separator */}
              </span>
              <TeamBadge
                code={marquee.away.code}
                shortName={marquee.away.shortName}
                className="sections-fixture-crest size-9.5 rotate-12 transition-transform duration-200 group-hover:rotate-6"
              />
            </div>

            <div aria-hidden="true" className="sections-tile-scrim" />
            {fixturesActive ? (
              <span
                aria-hidden="true"
                className="absolute top-2.5 start-2.5 size-2 rounded-full bg-pitch shadow-sm"
              />
            ) : null}
            <span className="sections-tile-title absolute bottom-2.5 start-3 z-20 max-w-[82%] text-start text-sm font-bold leading-tight text-white">
              {copy.fixtures}
            </span>
          </Link>

          {/* 2. Press Conferences — Random PL Manager on Authentic Club Gradient */}
          <Link
            href={pressHref}
            data-active={pressActive ? "true" : "false"}
            onClick={() => setSheetOpen(false)}
            className={cn(
              "sections-tile group focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none",
              activeManager.gradientClass
            )}
          >
            {/* Subtle Club Crest Watermark Behind Manager */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-2 start-2.5 opacity-20"
            >
              <TeamBadge
                code={activeManager.clubCode}
                shortName=""
                className="size-8"
              />
            </div>

            {/* Official 2026/27 PL Manager Transparent Cutout */}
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
            {pressActive ? (
              <span
                aria-hidden="true"
                className="absolute top-2.5 start-2.5 size-2 rounded-full bg-pitch shadow-sm"
              />
            ) : null}
            <span className="sections-tile-title absolute bottom-2.5 start-3 z-20 max-w-[60%] text-start text-xs font-bold leading-snug text-white sm:text-sm">
              {copy.pressConferences}
            </span>
          </Link>

          {/* 3. Players — 3 Overlapping 2026/27 Star Cutouts */}
          <Link
            href={playersHref}
            data-active={playersActive ? "true" : "false"}
            onClick={() => setSheetOpen(false)}
            className="sections-tile sections-card-players group focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
          >
            {/* Subtle Hexagonal Stat-Radar Watermark */}
            <svg
              aria-hidden="true"
              viewBox="0 0 120 120"
              fill="none"
              className="pointer-events-none absolute -top-3 start-0 size-24 opacity-15"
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

            {/* 3-Player Overlapping Cutout Trio (2 Flanks + Front Hero Center) */}
            <div aria-hidden="true" className="sections-players-stage">
              <SectionPlayerCutout
                code={starCodes[1] ?? FALLBACK_STAR_CODES[1]}
                className="sections-player-flank-start z-10"
              />
              <SectionPlayerCutout
                code={starCodes[2] ?? FALLBACK_STAR_CODES[2]}
                className="sections-player-flank-end z-10"
              />
              <SectionPlayerCutout
                code={starCodes[0] ?? FALLBACK_STAR_CODES[0]}
                className="sections-player-center z-20 transition-transform duration-200 group-hover:scale-105"
              />
            </div>

            <div aria-hidden="true" className="sections-tile-scrim z-20" />
            {playersActive ? (
              <span
                aria-hidden="true"
                className="absolute top-2.5 start-2.5 z-30 size-2 rounded-full bg-pitch shadow-sm"
              />
            ) : null}
            <span className="sections-tile-title absolute bottom-2.5 start-3 z-30 max-w-[65%] text-start text-sm font-bold leading-tight text-white">
              {copy.players}
            </span>
          </Link>

          {/* 4. Fixture Difficulty (FDR) — Angled Official 4-Color Mini Matrix */}
          <Link
            href={fdrHref}
            data-active={fdrActive ? "true" : "false"}
            onClick={() => setSheetOpen(false)}
            className="sections-tile sections-card-fdr group focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
          >
            {/* Tilted Miniature Official FPL FDR Color Matrix */}
            <div
              aria-hidden="true"
              dir="ltr"
              className="sections-fdr-mini pointer-events-none absolute top-2 end-2.5 grid w-24 -rotate-6 grid-cols-3 gap-1 rounded-xl p-1.5 transition-transform duration-200 group-hover:-rotate-3 rtl:rotate-6 rtl:group-hover:rotate-3"
            >
              {FDR_MINI_TILES.map((tile, idx) => (
                <span
                  key={idx}
                  className={cn(
                    "flex h-5 items-center justify-center rounded-md font-heading text-chip-gw font-black tabular-nums",
                    tile.cls
                  )}
                >
                  {tile.level}
                </span>
              ))}
            </div>

            <div aria-hidden="true" className="sections-tile-scrim" />
            {fdrActive ? (
              <span
                aria-hidden="true"
                className="absolute top-2.5 start-2.5 size-2 rounded-full bg-pitch shadow-sm"
              />
            ) : null}
            <span className="sections-tile-title absolute bottom-2.5 start-3 z-20 max-w-[82%] text-start text-xs font-bold leading-snug text-white sm:text-sm">
              {copy.fdrCard}
            </span>
          </Link>

          {/* 5. Price Changes — Market Curve + Riser/Faller Capsules */}
          <Link
            href={priceChangesHref}
            data-active={pricesActive ? "true" : "false"}
            onClick={() => setSheetOpen(false)}
            className="sections-tile sections-card-prices group focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
          >
            {/* Rising Broadcast Sparkline */}
            <svg
              aria-hidden="true"
              viewBox="0 0 180 110"
              fill="none"
              className="pointer-events-none absolute inset-0 size-full opacity-35"
            >
              <path
                d="M8 94 L46 76 L78 82 L116 48 L146 54 L172 22"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="text-pitch"
              />
              <circle cx="172" cy="22" r="4" fill="currentColor" className="text-pitch" />
            </svg>

            {/* Floating Riser & Faller Broadcast Pills */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-2.5 end-2.5 flex flex-col items-end gap-1.5"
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
            {pricesActive ? (
              <span
                aria-hidden="true"
                className="absolute top-2.5 start-2.5 size-2 rounded-full bg-pitch shadow-sm"
              />
            ) : null}
            <span className="sections-tile-title absolute bottom-2.5 start-3 z-20 max-w-[78%] text-start text-xs font-bold leading-snug text-white sm:text-sm">
              {copy.priceChangesFull}
            </span>
          </Link>

          {/* 6. Manager Profile — Personal Avatar / Brand Passport Medallion */}
          <Link
            href={profileHref}
            data-active={profileActive ? "true" : "false"}
            onClick={() => setSheetOpen(false)}
            className="sections-tile sections-card-profile group focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
          >
            {/* Subtle DoctorFPL Lion Crest Watermark */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-2 start-1.5 opacity-15"
            >
              <DoctorFplLogoMark tone="light" className="size-16" />
            </div>

            {/* Personal Avatar or Brand Passport Medallion */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-2.5 end-3 flex size-11 items-center justify-center overflow-hidden rounded-full border border-white/25 bg-navy-deep/75 ring-2 ring-pitch/70 shadow-lg transition-transform duration-200 group-hover:scale-105"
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
            {profileActive ? (
              <span
                aria-hidden="true"
                className="absolute top-2.5 start-2.5 size-2 rounded-full bg-pitch shadow-sm"
              />
            ) : null}
            <span className="sections-tile-title absolute bottom-2.5 start-3 z-20 max-w-[78%] text-start text-xs font-bold leading-snug text-white sm:text-sm">
              {copy.profile}
            </span>
          </Link>
        </div>

        {/* Staff-Only Admin Studio Full-Width Command Bar (Preserves 2x3 Grid Symmetry) */}
        {user?.isStaff ? (
          <Link
            href="/ar/admin"
            onClick={() => setSheetOpen(false)}
            className="sections-admin-bar mt-2.5 flex min-h-11 items-center justify-between rounded-xl px-3.5 py-2 text-sm font-bold text-pitch transition-transform active:scale-[0.985]"
          >
            <span className="flex items-center gap-2">
              <ShieldCheck aria-hidden="true" className="size-4 shrink-0" />
              <span>{copy.admin}</span>
            </span>
            <ChevronRight
              aria-hidden="true"
              className="size-4 text-pitch rtl:rotate-180"
            />
          </Link>
        ) : null}

        {/* Refined Compact Upcoming Strip */}
        <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5">
          <span className="text-micro font-bold text-pitch/85">
            {copy.soonBadge}:
          </span>
          {upcomingItems.map((item) => (
            <span
              key={item}
              className="rounded-full border border-white/10 bg-white/6 px-2 py-0.5 text-micro font-medium text-white/65"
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
