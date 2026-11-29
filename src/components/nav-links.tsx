"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarRange, ClipboardList, Home, LayoutGrid, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import { DEFAULT_LOCALE, isLocale, localePath } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";

/**
 * Primary section navigation (Home · Planner · Fixtures · Players · FDR), housed
 * inside the centered Broadcast Nav Capsule on desktop (`variant="header"`) or
 * stacked list (`variant="drawer"`).
 */
export function NavLinks({
  variant,
  className,
  onNavigate,
}: {
  variant: "header" | "drawer";
  className?: string;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const segment = pathname.split("/")[1] ?? "";
  const locale = isLocale(segment) ? segment : DEFAULT_LOCALE;
  const dictionary = getDictionary(locale);
  const copy = dictionary.nav;

  const homeHref = localePath(locale, "/");
  const links = [
    {
      path: "/",
      label: copy.home,
      icon: Home,
      exact: true,
    },
    {
      path: "/planner",
      label: copy.planner,
      icon: ClipboardList,
      exact: false,
    },
    {
      path: "/fixtures",
      label: copy.fixtures,
      icon: CalendarRange,
      exact: false,
    },
    {
      path: "/players",
      label: copy.players,
      icon: Users,
      exact: false,
    },
    {
      path: "/fdr",
      label: copy.fdr,
      icon: LayoutGrid,
      exact: false,
    },
  ];

  return (
    <nav aria-label={copy.primaryNav} className={className}>
      <ul
        className={cn(
          variant === "header"
            ? "nav-track-desktop flex items-center gap-1 rounded-full p-1"
            : "flex flex-col gap-1.5"
        )}
      >
        {links.map((link) => {
          const href =
            link.path === "/" ? homeHref : localePath(locale, link.path);
          const active = link.exact
            ? pathname === href
            : pathname === href || pathname.startsWith(`${href}/`);
          const Icon = link.icon;

          return (
            <li key={link.path}>
              <Link
                href={href}
                onClick={onNavigate}
                aria-current={active ? "page" : undefined}
                className={cn(
                  variant === "header"
                    ? "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-xs font-bold whitespace-nowrap transition-all focus-visible:ring-2 focus-visible:ring-white/75 focus-visible:outline-none xl:px-4"
                    : "flex min-h-11 items-center gap-3 rounded-xl px-3.5 text-sm font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none",
                  variant === "header"
                    ? active
                      ? "bg-pitch text-navy-deep shadow-xs"
                      : "text-white/80 hover:bg-white/10 hover:text-white active:scale-[0.985]"
                    : active
                      ? "border border-pitch-strong/25 bg-pitch-soft text-pitch-strong"
                      : "text-navy hover:bg-muted"
                )}
              >
                <Icon
                  aria-hidden="true"
                  className={cn(
                    "size-4 shrink-0",
                    variant === "header"
                      ? active
                        ? "text-navy-deep"
                        : "text-sky-bright/85"
                      : active
                        ? "text-pitch-strong"
                        : "text-muted-foreground"
                  )}
                />
                <span>{link.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
