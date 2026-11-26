"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarRange, Home, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import { DEFAULT_LOCALE, isLocale, localePath } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";

/**
 * Primary section navigation (Home · Fixtures · Players), shared by the
 * desktop header and the mobile/tablet drawer.
 *
 * Active items render as luminous pitch-accented pills on the dark header and
 * structured accent bars inside the mobile drawer.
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
      label: dictionary.common.siteName,
      icon: Home,
      exact: true,
      drawerOnly: true,
    },
    {
      path: "/fixtures",
      label: copy.fixtures,
      icon: CalendarRange,
      exact: false,
      drawerOnly: false,
    },
    {
      path: "/players",
      label: copy.players,
      icon: Users,
      exact: false,
      drawerOnly: false,
    },
  ];

  const visible =
    variant === "header"
      ? links.filter((item) => !item.drawerOnly)
      : links;

  return (
    <ul
      className={cn(
        variant === "header"
          ? "flex items-center gap-1.5"
          : "flex flex-col gap-1.5",
        className
      )}
    >
      {visible.map((link) => {
        const href = link.path === "/" ? homeHref : localePath(locale, link.path);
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
                  ? "inline-flex items-center gap-2 rounded-full border px-4 py-1.5 text-sm font-semibold transition-all focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
                  : "flex min-h-11 items-center gap-3 rounded-xl px-3.5 text-sm font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none",
                variant === "header"
                  ? active
                    ? "border-pitch/40 bg-pitch/15 text-pitch shadow-2xs"
                    : "border-transparent text-white/85 hover:border-white/15 hover:bg-white/10 hover:text-white"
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
                      ? "text-pitch"
                      : "text-sky-bright/80"
                    : active
                      ? "text-pitch-strong"
                      : "text-muted-foreground"
                )}
              />
              <span>{link.label}</span>
              {variant === "header" && active ? (
                <span
                  aria-hidden="true"
                  className="size-1.5 rounded-full bg-pitch"
                />
              ) : null}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
