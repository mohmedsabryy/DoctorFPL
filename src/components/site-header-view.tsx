"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown, LayoutGrid, LogIn, X } from "lucide-react";
import { Popover as PopoverPrimitive } from "radix-ui";
import { AccountMenu } from "@/components/account-menu";
import { AskDoctorIcon } from "@/components/ask/ask-emblem";
import {
  DoctorFplLogoMark,
  DoctorFplWordmark,
} from "@/components/brand-icons";
import { Container } from "@/components/container";
import {
  ExclusiveCategoryTiles,
  ExclusiveTeamsArtwork,
} from "@/components/exclusive/exclusive-nav-cards";
import { LanguageSwitcher } from "@/components/language-switcher";
import { useActiveLocale } from "@/components/locale-provider";
import { NavLinks } from "@/components/nav-links";
import {
  ExpectedDataArtwork,
  FALLBACK_STAR_POOL,
  HorizontalSectionsCards,
  isSecondarySectionRoute,
  pickRandomPlayerTrio,
} from "@/components/sections-cards";
import { dirFor, isLocale, localePath, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { SECTION_MANAGERS } from "@/lib/sections-managers";
import { cn } from "@/lib/utils";
import type { SectionsPreviewData } from "@/server/services/sections-preview";

export type HeaderUserSummary = {
  name: string;
  email: string;
  image: string | null;
  isStaff: boolean;
};

function stripLocaleSegment(pathname: string): string {
  const parts = pathname.split("/");
  if (parts.length > 1 && isLocale(parts[1])) {
    const rest = parts.slice(2).join("/");
    return rest ? `/${rest}` : "/";
  }
  return pathname || "/";
}

export function SiteHeaderView({
  initialLocale,
  minimal,
  userSummary,
  sectionsPreview = null,
}: {
  initialLocale: Locale;
  minimal: boolean;
  userSummary: HeaderUserSummary | null;
  sectionsPreview?: SectionsPreviewData | null;
}) {
  const locale = useActiveLocale(initialLocale);
  const dictionary = getDictionary(locale);
  const pathname = usePathname();
  const routePath = stripLocaleSegment(pathname);
  const secondaryActive = isSecondarySectionRoute(routePath);
  const askActive = routePath === "/ask" || routePath.startsWith("/ask/");

  const headerRef = useRef<HTMLElement | null>(null);
  const stripRef = useRef<HTMLElement | null>(null);
  const initializedRef = useRef(false);

  const [scrolledPastStrip, setScrolledPastStrip] = useState(false);
  const [sectionsPopoverOpen, setSectionsPopoverOpen] = useState(false);
  const [exclusiveRowOpen, setExclusiveRowOpen] = useState(false);
  const [managerIndex, setManagerIndex] = useState(0);
  const [playerTrio, setPlayerTrio] = useState<[number, number, number]>([
    0, 1, 2,
  ]);

  const starPool = useMemo<readonly number[]>(() => {
    if (sectionsPreview && sectionsPreview.featuredPlayers.length >= 3) {
      return sectionsPreview.featuredPlayers.map((p) => p.code);
    }
    return FALLBACK_STAR_POOL;
  }, [sectionsPreview]);

  // Randomize once on mount after hydration so desktop artwork feels alive
  // without causing SSR mismatches or distracting swaps while browsing.
  useEffect(() => {
    if (minimal || initializedRef.current) return;
    initializedRef.current = true;
    setManagerIndex(Math.floor(Math.random() * SECTION_MANAGERS.length));
    setPlayerTrio(pickRandomPlayerTrio(starPool.length, -1));
  }, [minimal, starPool.length]);

  // Close the scroll-triggered popover whenever the route changes.
  useEffect(() => {
    setSectionsPopoverOpen(false);
    setExclusiveRowOpen(false);
  }, [pathname]);

  // Reveal the compact Sections button in the sticky desktop header once the
  // non-sticky horizontal sections strip scrolls out of view.
  useEffect(() => {
    if (minimal) return;
    let rafId = 0;

    const evaluate = () => {
      rafId = 0;
      const stripEl = stripRef.current;
      const headerEl = headerRef.current;
      if (!stripEl || !headerEl || stripEl.offsetHeight === 0) {
        setScrolledPastStrip(false);
        setSectionsPopoverOpen(false);
        return;
      }
      const headerBottom = headerEl.getBoundingClientRect().bottom;
      const stripBottom = stripEl.getBoundingClientRect().bottom;
      setScrolledPastStrip(stripBottom <= headerBottom + 2);
    };

    const schedule = () => {
      if (rafId !== 0) return;
      rafId = window.requestAnimationFrame(evaluate);
    };

    evaluate();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule, { passive: true });

    return () => {
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [minimal, pathname]);

  const activeManager = SECTION_MANAGERS[managerIndex] ?? SECTION_MANAGERS[0];
  const playerCodes: readonly [number, number, number] = [
    starPool[playerTrio[0]] ?? FALLBACK_STAR_POOL[0],
    starPool[playerTrio[1]] ?? FALLBACK_STAR_POOL[1],
    starPool[playerTrio[2]] ?? FALLBACK_STAR_POOL[2],
  ];

  const upcomingItems = [
    dictionary.nav.expertsFull,
  ];

  const showScrollSections = scrolledPastStrip || sectionsPopoverOpen;

  return (
    <>
      <header ref={headerRef} className="bg-site-header sticky top-0 z-40">
        <Container
          className={cn(
            "flex h-[var(--header-mobile-height)] items-center justify-between gap-3 lg:h-[var(--header-height)]",
            !minimal &&
              "lg:grid lg:grid-cols-[auto_1fr_auto] lg:items-center lg:gap-4 xl:gap-6"
          )}
        >
          {/* Zone 1: Brand Lockup */}
          <div className="flex shrink-0 items-center">
            <Link
              href={localePath(locale, "/")}
              aria-label={dictionary.common.siteName}
              className="group inline-flex shrink-0 items-center gap-2 rounded-lg py-1 whitespace-nowrap text-white focus-visible:ring-2 focus-visible:ring-white/75 focus-visible:outline-none"
            >
              <DoctorFplLogoMark
                tone="light"
                className="size-7.5 shrink-0 transition-transform duration-200 group-hover:scale-105 motion-reduce:group-hover:scale-100 lg:size-8.5"
              />
              <span className="inline-flex lg:hidden">
                <DoctorFplWordmark tone="light" size="sm" />
              </span>
              <span className="hidden lg:inline-flex">
                <DoctorFplWordmark tone="light" size="md" />
              </span>
            </Link>
          </div>

          {/* Zone 2: Centered 4-Pillar Icon Nav + Scroll-Revealed Sections Trigger (Desktop lg+) */}
          {minimal ? null : (
            <div className="hidden min-w-0 items-center justify-center lg:flex">
              <NavLinks variant="header" className="shrink-0" />

              <div
                data-visible={showScrollSections ? "true" : "false"}
                aria-hidden={!showScrollSections}
                className="desktop-scroll-sections-slot flex items-center"
              >
                <span
                  aria-hidden="true"
                  className="ms-2 me-2 h-5 w-px shrink-0 bg-white/15"
                />

                <PopoverPrimitive.Root
                  open={sectionsPopoverOpen}
                  onOpenChange={setSectionsPopoverOpen}
                >
                  <PopoverPrimitive.Trigger asChild>
                    <button
                      type="button"
                      tabIndex={showScrollSections ? 0 : -1}
                      aria-label={dictionary.nav.openDrawerAria}
                      className={cn(
                        "group inline-flex h-9.5 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 text-xs whitespace-nowrap transition-all duration-150 focus-visible:ring-2 focus-visible:ring-white/75 focus-visible:outline-none active:scale-[0.98] xl:px-3 xl:text-sm",
                        secondaryActive || sectionsPopoverOpen
                          ? "nav-pill-active border-pitch bg-pitch font-bold text-navy-deep"
                          : "btn-header-sections border-white/20 font-semibold text-white hover:border-pitch/65"
                      )}
                    >
                      <LayoutGrid
                        aria-hidden="true"
                        className={cn(
                          "size-4 shrink-0 transition-colors",
                          secondaryActive || sectionsPopoverOpen
                            ? "text-navy-deep"
                            : "text-pitch"
                        )}
                      />
                      <span>{dictionary.nav.more}</span>
                      <ChevronDown
                        aria-hidden="true"
                        className={cn(
                          "size-3.5 shrink-0 opacity-75 transition-transform duration-200",
                          sectionsPopoverOpen && "rotate-180"
                        )}
                      />
                    </button>
                  </PopoverPrimitive.Trigger>

                  <PopoverPrimitive.Portal>
                    <PopoverPrimitive.Content
                      align="center"
                      side="bottom"
                      sideOffset={14}
                      collisionPadding={16}
                      dir={dirFor(locale)}
                      className="desktop-sections-popover z-50 w-[var(--sections-popover-w)] rounded-2xl p-4 focus:outline-none"
                    >
                      <div className="mb-3 flex items-center justify-between px-0.5">
                        <div className="flex items-center gap-2">
                          <span
                            aria-hidden="true"
                            className="h-4 w-1 rounded-full bg-pitch-strong"
                          />
                          <span className="text-sm font-bold text-navy">
                            {dictionary.nav.moreMenuTitle}
                          </span>
                        </div>

                        <PopoverPrimitive.Close asChild>
                          <button
                            type="button"
                            aria-label={dictionary.nav.closeDrawerAria}
                            className="inline-flex size-7.5 cursor-pointer items-center justify-center rounded-full bg-slate-100 text-slate-600 transition-colors hover:bg-slate-200 hover:text-navy active:scale-95 focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
                          >
                            <X aria-hidden="true" className="size-4" />
                          </button>
                        </PopoverPrimitive.Close>
                      </div>

                      {/* 50/50 Top Split: Exclusive Teams + Expected Data */}
                      <div className="mb-3">
                        <div className="grid grid-cols-2 gap-2.5">
                          <button
                            type="button"
                            onClick={() => setExclusiveRowOpen((v) => !v)}
                            aria-expanded={exclusiveRowOpen}
                            className="sections-card-exclusive flex h-12 w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-3 text-white shadow-xs transition-all hover:brightness-110 active:scale-[0.99]"
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <ExclusiveTeamsArtwork className="h-8 w-11 shrink-0" />
                              <span className="text-xs font-extrabold leading-tight text-white sm:text-sm">
                                {dictionary.nav.exclusiveTeams}
                              </span>
                            </div>
                            <ChevronDown
                              aria-hidden="true"
                              className={cn(
                                "size-4 shrink-0 text-gold transition-transform duration-200",
                                exclusiveRowOpen && "rotate-180"
                              )}
                            />
                          </button>

                          <Link
                            href={localePath(locale, "/expected-data")}
                            onClick={() => setSectionsPopoverOpen(false)}
                            className="sections-card-expected flex h-12 w-full items-center justify-between gap-2 rounded-xl px-3 text-white shadow-xs transition-all hover:brightness-110 active:scale-[0.99] focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <ExpectedDataArtwork className="h-8 w-11 shrink-0" />
                              <span className="text-xs font-extrabold leading-tight text-white sm:text-sm">
                                {dictionary.nav.expectedData}
                              </span>
                            </div>
                            <span
                              aria-hidden="true"
                              className="size-2 shrink-0 rounded-full bg-pitch"
                            />
                          </Link>
                        </div>

                        {exclusiveRowOpen ? (
                          <div className="mt-2.5">
                            <ExclusiveCategoryTiles
                              locale={locale}
                              routePath={routePath}
                              layout="row4"
                              onNavigate={() => {
                                setExclusiveRowOpen(false);
                                setSectionsPopoverOpen(false);
                              }}
                            />
                          </div>
                        ) : null}
                      </div>

                      <HorizontalSectionsCards
                        locale={locale}
                        routePath={routePath}
                        layout="popover"
                        sectionsPreview={sectionsPreview}
                        activeManager={activeManager}
                        playerCodes={playerCodes}
                        onNavigate={() => setSectionsPopoverOpen(false)}
                      />

                      <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5 border-t border-slate-100 pt-2.5">
                        <span className="text-micro font-bold text-pitch-strong">
                          {dictionary.nav.soonBadge}:
                        </span>
                        {upcomingItems.map((item) => (
                          <span
                            key={item}
                            className="rounded-full border border-slate-200/90 bg-slate-100/90 px-2.5 py-0.5 text-micro font-medium text-slate-600"
                          >
                            {item}
                          </span>
                        ))}
                      </div>
                    </PopoverPrimitive.Content>
                  </PopoverPrimitive.Portal>
                </PopoverPrimitive.Root>
              </div>
            </div>
          )}

          {/* Zone 3: Ask Doctor CTA + Language Pill + Clean Account Trigger */}
          <div
            data-slot="header-actions"
            className="flex shrink-0 items-center gap-1.5 sm:gap-2"
          >
            {minimal ? null : (
              <Link
                href={localePath(locale, "/ask")}
                data-active={askActive ? "true" : "false"}
                aria-current={askActive ? "page" : undefined}
                className="ask-header-cta inline-flex h-8.5 shrink-0 items-center gap-1 rounded-lg px-2 text-micro font-extrabold whitespace-nowrap text-white focus-visible:ring-2 focus-visible:ring-white/75 focus-visible:outline-none active:scale-[0.98] sm:gap-1.5 sm:px-2.5 sm:text-xs xl:px-3"
              >
                <AskDoctorIcon
                  inverted={askActive}
                  className="size-3.5 shrink-0"
                />
                <span>{dictionary.nav.askDoctor}</span>
              </Link>
            )}

            <LanguageSwitcher
              locale={locale}
              label={dictionary.common.language}
              compact
            />

            {minimal ? null : userSummary ? (
              <AccountMenu
                locale={locale}
                user={userSummary}
                labels={{
                  accountMenu: dictionary.nav.accountMenu,
                  profile: dictionary.nav.profile,
                  admin: dictionary.nav.admin,
                  signOut: dictionary.nav.signOut,
                  signOutConfirmTitle: dictionary.nav.signOutConfirmTitle,
                  cancel: dictionary.common.cancel,
                }}
              />
            ) : (
              <Link
                href={localePath(locale, "/signin")}
                aria-label={dictionary.nav.signIn}
                className="btn-lang-toggle inline-flex h-8.5 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-white focus-visible:ring-2 focus-visible:ring-white/75 focus-visible:outline-none"
              >
                <LogIn
                  aria-hidden="true"
                  className="size-3.5 shrink-0 rtl:-scale-x-100"
                />
                <span className="hidden sm:inline">
                  {dictionary.nav.signInShort}
                </span>
              </Link>
            )}
          </div>
        </Container>
        <div aria-hidden="true" className="bg-header-strip h-0.5 w-full" />
      </header>

      {/* Non-Sticky Desktop Broadcast Horizontal Sections Strip (Scrolls away naturally) */}
      {minimal ? null : (
        <nav
          ref={stripRef}
          aria-label={dictionary.nav.secondaryNav}
          data-slot="desktop-sections-strip"
          className="desktop-sections-strip hidden lg:block"
        >
          <Container className="py-2.5">
            <HorizontalSectionsCards
              locale={locale}
              routePath={routePath}
              layout="strip"
              sectionsPreview={sectionsPreview}
              activeManager={activeManager}
              playerCodes={playerCodes}
            />
          </Container>
        </nav>
      )}
    </>
  );
}
