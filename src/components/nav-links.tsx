"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ClipboardList, Home, Newspaper, TrendingUp } from "lucide-react";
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
 * Primary 4-pillar navigation matching the mobile bottom dock (`Home · Live Rank
 * · Planner · Doctor Content`) with matching icons for instant cross-device
 * symmetry and zero header crowding.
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
    { key: "home", path: "/", label: copy.home, exact: true, icon: Home },
    {
      key: "live",
      path: "/live",
      label: copy.live,
      exact: false,
      icon: TrendingUp,
    },
    {
      key: "planner",
      path: "/planner",
      label: copy.planner,
      exact: false,
      icon: ClipboardList,
    },
    {
      key: "doctor-content",
      path: "/news",
      label: copy.doctorContent,
      exact: false,
      icon: Newspaper,
    },
  ];

  return (
    <nav aria-label={copy.primaryNav} className={className}>
      <ul
        className={cn(
          variant === "header"
            ? "flex items-center gap-1 xl:gap-1.5"
            : "flex flex-col gap-1"
        )}
      >
        {items.map((item) => {
          const Icon = item.icon;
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
                    ? "group inline-flex h-9.5 shrink-0 items-center gap-1.5 rounded-xl px-2.5 text-xs whitespace-nowrap transition-all duration-150 focus-visible:ring-2 focus-visible:ring-white/75 focus-visible:outline-none active:scale-[0.98] xl:gap-2 xl:px-3.5 xl:text-sm"
                    : "flex min-h-11 items-center gap-2.5 rounded-xl px-3.5 text-sm font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none",
                  variant === "header"
                    ? active
                      ? "nav-pill-active bg-pitch font-bold text-navy-deep"
                      : "font-semibold text-white/85 hover:bg-white/10 hover:text-white"
                    : active
                      ? "bg-pitch-soft font-bold text-pitch-strong"
                      : "text-navy hover:bg-muted"
                )}
              >
                <Icon
                  aria-hidden="true"
                  className={cn(
                    "size-4 shrink-0 transition-colors",
                    variant === "header"
                      ? active
                        ? "text-navy-deep"
                        : "text-white/65 group-hover:text-pitch"
                      : active
                        ? "text-pitch-strong"
                        : "text-navy/65"
                  )}
                />
                <span>{item.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
