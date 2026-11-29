"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarRange, Home, LayoutGrid, UserRound, Users } from "lucide-react";
import { UserAvatar } from "@/components/user-avatar";
import { DEFAULT_LOCALE, isLocale, localePath } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { cn } from "@/lib/utils";

/**
 * FotMob-grade Mobile Bottom Tab Bar (`< lg`).
 *
 * Keeps the 5 core manager destinations (Home · Fixtures · Players · FDR · Profile)
 * one effortless thumb-tap away at all times without opening a drawer, while
 * freeing the top bar to hold the DoctorFPL Lion lockup, 1-tap Language Toggle,
 * and quick Account/Auth control.
 */
export function MobileBottomNav({
  user,
}: {
  user: { name: string; email: string; image: string | null } | null;
}) {
  const pathname = usePathname();
  const segment = pathname.split("/")[1] ?? "";
  const locale = isLocale(segment) ? segment : DEFAULT_LOCALE;
  const dictionary = getDictionary(locale);
  const copy = dictionary.nav;

  const homeHref = localePath(locale, "/");
  const fixturesHref = localePath(locale, "/fixtures");
  const playersHref = localePath(locale, "/players");
  const fdrHref = localePath(locale, "/fdr");
  const profileHref = localePath(locale, user ? "/profile" : "/signin");
  const profilePathBase = localePath(locale, "/profile");
  const signInPathBase = localePath(locale, "/signin");

  const tabs = [
    {
      key: "home",
      href: homeHref,
      label: copy.home,
      active: pathname === homeHref,
      icon: Home,
      isProfile: false,
    },
    {
      key: "fixtures",
      href: fixturesHref,
      label: copy.fixtures,
      active:
        pathname === fixturesHref || pathname.startsWith(`${fixturesHref}/`),
      icon: CalendarRange,
      isProfile: false,
    },
    {
      key: "players",
      href: playersHref,
      label: copy.players,
      active:
        pathname === playersHref || pathname.startsWith(`${playersHref}/`),
      icon: Users,
      isProfile: false,
    },
    {
      key: "fdr",
      href: fdrHref,
      label: copy.fdr,
      active: pathname === fdrHref || pathname.startsWith(`${fdrHref}/`),
      icon: LayoutGrid,
      isProfile: false,
    },
    {
      key: "profile",
      href: profileHref,
      label: user ? copy.profileShort : copy.signInShort,
      active:
        pathname === profilePathBase ||
        pathname.startsWith(`${profilePathBase}/`) ||
        pathname === signInPathBase,
      icon: UserRound,
      isProfile: true,
    },
  ];

  return (
    <nav
      aria-label={copy.primaryNav}
      data-slot="mobile-bottom-nav"
      className="mobile-bottom-dock fixed inset-x-0 bottom-0 z-40 lg:hidden"
    >
      <ul className="mx-auto grid h-[var(--mobile-nav-height)] max-w-lg grid-cols-5 items-stretch px-1">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          return (
            <li key={tab.key} className="flex min-w-0">
              <Link
                href={tab.href}
                aria-current={tab.active ? "page" : undefined}
                className={cn(
                  "relative flex min-h-11 flex-1 flex-col items-center justify-center gap-1 rounded-xl px-1 text-center transition-colors active:opacity-80 focus-visible:ring-2 focus-visible:ring-white/75 focus-visible:outline-none",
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
                {tab.isProfile && user ? (
                  <UserAvatar
                    image={user.image}
                    name={user.name}
                    email={user.email}
                    className={cn(
                      "size-5 text-chip-gw ring-1 transition-all",
                      tab.active
                        ? "bg-navy-light ring-pitch"
                        : "bg-navy-light ring-white/30"
                    )}
                  />
                ) : (
                  <Icon
                    aria-hidden="true"
                    className={cn(
                      "size-5 shrink-0 transition-transform",
                      tab.active ? "text-pitch" : "text-current"
                    )}
                  />
                )}
                <span
                  className={cn(
                    "max-w-full truncate text-chip-gw leading-none",
                    tab.active ? "font-extrabold" : "font-semibold"
                  )}
                >
                  {tab.label}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
