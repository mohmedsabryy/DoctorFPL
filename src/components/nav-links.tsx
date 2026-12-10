"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useActiveLocale } from "@/components/locale-provider";
import { DEFAULT_LOCALE, isLocale, localePath } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { cn } from "@/lib/utils";

function stripLocaleSegment(pathname: string): string {
  const parts = pathname.split("/");
  if (parts.length > 1 && isLocale(parts[1])) {
    const rest = parts.slice(2).join("/");
    return rest ? `/${rest}` : "/";
  }
  return pathname || "/";
}

/**
 * Clean, icon-free editorial & sports typography navigation (`PremierLeague.com` /
 * `The Athletic` pattern):
 * `Home · Planner · Doctor Content · Press Conferences · Fixtures · Players · FDR`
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
  const pathLocale = isLocale(segment) ? segment : DEFAULT_LOCALE;
  const locale = useActiveLocale(pathLocale);
  const routePath = stripLocaleSegment(pathname);
  const copy = getDictionary(locale).nav;

  const homeHref = localePath(locale, "/");

  const items = [
    { key: "home", path: "/", label: copy.home, exact: true },
    { key: "live", path: "/live", label: copy.live, exact: false },
    { key: "planner", path: "/planner", label: copy.planner, exact: false },
    {
      key: "doctor-content",
      path: "/news",
      label: copy.doctorContent,
      exact: false,
    },
    {
      key: "press",
      path: "/press-conferences",
      label: copy.pressConferences,
      exact: false,
    },
    { key: "fixtures", path: "/fixtures", label: copy.fixtures, exact: false },
    { key: "players", path: "/players", label: copy.players, exact: false },
    { key: "fdr", path: "/fdr", label: copy.fdr, exact: false },
    {
      key: "price-changes",
      path: "/price-changes",
      label: copy.priceChanges,
      exact: false,
    },
    {
      key: "injuries",
      path: "/injuries",
      label: copy.injuries,
      exact: false,
    },
  ];

  return (
    <nav aria-label={copy.primaryNav} className={className}>
      <ul
        className={cn(
          variant === "header"
            ? "flex items-center gap-0.5 xl:gap-1"
            : "flex flex-col gap-1"
        )}
      >
        {items.map((item) => {
          const href =
            item.path === "/" ? homeHref : localePath(locale, item.path);
          const active = item.exact
            ? routePath === item.path
            : routePath === item.path || routePath.startsWith(`${item.path}/`);

          return (
            <li key={item.key}>
              <Link
                href={href}
                onClick={onNavigate}
                aria-current={active ? "page" : undefined}
                className={cn(
                  variant === "header"
                    ? "inline-flex h-9 shrink-0 items-center rounded-lg px-2 text-xs font-semibold whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-white/75 focus-visible:outline-none xl:px-2.5"
                    : "flex min-h-11 items-center rounded-xl px-3.5 text-sm font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none",
                  variant === "header"
                    ? active
                      ? "bg-pitch font-bold text-navy-deep"
                      : "text-white/80 hover:bg-white/10 hover:text-white"
                    : active
                      ? "bg-pitch-soft font-bold text-pitch-strong"
                      : "text-navy hover:bg-muted"
                )}
              >
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
