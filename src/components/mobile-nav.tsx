"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ChevronRight,
  ClipboardList,
  Home,
  LayoutGrid,
  Newspaper,
  TrendingUp,
  X,
} from "lucide-react";
import { DEFAULT_LOCALE, isLocale, localePath } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { cn } from "@/lib/utils";

/**
 * Effortless Mobile Navigation (`< lg`):
 * - Clean 5-slot thumb dock (`Home · Planner · Doctor Content · Fixtures · Sections`).
 * - Zero overlapping badges or visual clutter.
 * - Tapping `Sections` slides up a clean thumb-zone Bottom Sheet right above the
 *   dock (`Press Conferences · Players · FDR · Profile`).
 */
export function MobileBottomNav({
  user,
}: {
  user: {
    name: string;
    email: string;
    image: string | null;
    isStaff?: boolean;
  } | null;
}) {
  const pathname = usePathname();
  const [sheetOpen, setSheetOpen] = useState(false);

  const segment = pathname.split("/")[1] ?? "";
  const locale = isLocale(segment) ? segment : DEFAULT_LOCALE;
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

  const isSheetRouteActive =
    pathname === fixturesHref ||
    pathname.startsWith(`${fixturesHref}/`) ||
    pathname === pressHref ||
    pathname.startsWith(`${pressHref}/`) ||
    pathname === playersHref ||
    pathname.startsWith(`${playersHref}/`) ||
    pathname === fdrHref ||
    pathname.startsWith(`${fdrHref}/`) ||
    pathname === priceChangesHref ||
    pathname.startsWith(`${priceChangesHref}/`) ||
    pathname === profileHref ||
    pathname.startsWith(`${profileHref}/`);

  const primaryTabs = [
    {
      key: "home",
      href: homeHref,
      label: copy.home,
      active: pathname === homeHref,
      icon: Home,
    },
    {
      key: "live",
      href: liveHref,
      label: copy.live,
      active: pathname === liveHref || pathname.startsWith(`${liveHref}/`),
      icon: TrendingUp,
    },
    {
      key: "planner",
      href: plannerHref,
      label: copy.planner,
      active:
        pathname === plannerHref || pathname.startsWith(`${plannerHref}/`),
      icon: ClipboardList,
    },
    {
      key: "doctor-content",
      href: newsHref,
      label: copy.doctorContent,
      active: pathname === newsHref || pathname.startsWith(`${newsHref}/`),
      icon: Newspaper,
    },
  ];

  const sectionRows = [
    {
      key: "fixtures",
      href: fixturesHref,
      label: copy.fixtures,
      active:
        pathname === fixturesHref || pathname.startsWith(`${fixturesHref}/`),
    },
    {
      key: "press",
      href: pressHref,
      label: copy.pressConferences,
      active: pathname === pressHref || pathname.startsWith(`${pressHref}/`),
    },
    {
      key: "players",
      href: playersHref,
      label: copy.players,
      active:
        pathname === playersHref || pathname.startsWith(`${playersHref}/`),
    },
    {
      key: "fdr",
      href: fdrHref,
      label: copy.fdrFull,
      active: pathname === fdrHref || pathname.startsWith(`${fdrHref}/`),
    },
    {
      key: "price-changes",
      href: priceChangesHref,
      label: copy.priceChangesFull,
      active:
        pathname === priceChangesHref ||
        pathname.startsWith(`${priceChangesHref}/`),
    },
    {
      key: "profile",
      href: profileHref,
      label: copy.profile,
      active:
        pathname === profileHref || pathname.startsWith(`${profileHref}/`),
    },
  ];

  const upcomingNames = `${copy.expertsFull} · ${copy.celebrities} · ${copy.predictedLineups}`;

  return (
    <>
      {/* Backdrop Scrim */}
      <div
        aria-hidden="true"
        onClick={() => setSheetOpen(false)}
        className={cn(
          "fixed inset-0 z-40 bg-navy-deep/55 transition-opacity duration-200 lg:hidden",
          sheetOpen ? "opacity-100" : "pointer-events-none opacity-0"
        )}
      />

      {/* Thumb-Friendly Bottom Sheet (Anchored Right Above Bottom Bar) */}
      <div
        data-open={sheetOpen ? "true" : "false"}
        aria-label={copy.moreMenuTitle}
        className="mobile-sections-sheet fixed inset-x-0 bottom-[var(--mobile-nav-height)] z-40 rounded-t-2xl border-t border-slate-200 bg-white px-4 pt-3.5 pb-4 shadow-2xl lg:hidden"
      >
        <div className="mb-2.5 flex items-center justify-between px-1">
          <span className="text-sm font-bold text-navy">
            {copy.moreMenuTitle}
          </span>
          <button
            type="button"
            onClick={() => setSheetOpen(false)}
            aria-label={copy.closeDrawerAria}
            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-full bg-slate-100 text-slate-600 hover:bg-slate-200"
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        </div>

        <div className="divide-y divide-slate-100 rounded-xl border border-slate-200/80 bg-slate-50/50">
          {sectionRows.map((row) => (
            <Link
              key={row.key}
              href={row.href}
              onClick={() => setSheetOpen(false)}
              className={cn(
                "flex min-h-11.5 items-center justify-between px-3.5 py-2.5 text-sm font-semibold transition-colors",
                row.active
                  ? "bg-pitch-soft font-bold text-pitch-strong"
                  : "text-navy hover:bg-white"
              )}
            >
              <span>{row.label}</span>
              <ChevronRight
                aria-hidden="true"
                className="size-4 text-slate-400 rtl:rotate-180"
              />
            </Link>
          ))}

          {user?.isStaff ? (
            <Link
              href="/ar/admin"
              onClick={() => setSheetOpen(false)}
              className="flex min-h-11.5 items-center justify-between px-3.5 py-2.5 text-sm font-bold text-pitch-strong hover:bg-white"
            >
              <span>{copy.admin}</span>
              <ChevronRight
                aria-hidden="true"
                className="size-4 text-pitch-strong rtl:rotate-180"
              />
            </Link>
          ) : null}
        </div>

        {/* Quiet, understated upcoming line (Zero loud badges) */}
        <p className="mt-3 px-1 text-center text-micro font-medium text-muted-foreground">
          {copy.soonBadge}: {upcomingNames}
        </p>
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

          {/* 5th Tab: Clean Sections Sheet Toggle */}
          <li className="flex min-w-0">
            <button
              type="button"
              onClick={() => setSheetOpen((prev) => !prev)}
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
