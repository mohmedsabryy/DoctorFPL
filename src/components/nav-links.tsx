"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { DEFAULT_LOCALE, isLocale, localePath } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";

/**
 * The primary section links (Fixtures · Players · FDR · Injuries), shared by
 * the desktop header and the mobile/tablet drawer.
 *
 * Client-side because both consumers need `usePathname` for `aria-current`,
 * and the locale comes from the pathname the same way the other chrome reads
 * it — no server parent has to pass it down. Two visual variants because the
 * header sits on navy and the drawer on the card surface; a single class list
 * would be wrong on one of them.
 */
export function NavLinks({
  variant,
  className,
}: {
  variant: "header" | "drawer";
  className?: string;
}) {
  const pathname = usePathname();
  const segment = pathname.split("/")[1] ?? "";
  const locale = isLocale(segment) ? segment : DEFAULT_LOCALE;
  const copy = getDictionary(locale).nav;

  const links = [
    { path: "/fixtures", label: copy.fixtures },
    { path: "/players", label: copy.players },
    { path: "/fdr", label: copy.fdr },
    { path: "/injuries", label: copy.injuries },
  ];

  return (
    <ul
      className={cn(
        variant === "header" ? "flex items-center gap-1" : "flex flex-col gap-1",
        className
      )}
    >
      {links.map((link) => {
        const href = localePath(locale, link.path);
        const active = pathname === href || pathname.startsWith(`${href}/`);

        return (
          <li key={link.path}>
            <Link
              href={href}
              aria-current={active ? "page" : undefined}
              className={cn(
                variant === "header"
                  ? "rounded-md px-2.5 py-1.5 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
                  : "flex min-h-11 items-center rounded-md px-2 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none",
                variant === "header"
                  ? active
                    ? "text-sky"
                    : "text-white/85 hover:bg-white/10 hover:text-white"
                  : active
                    ? "bg-accent text-navy"
                    : "text-navy hover:bg-accent"
              )}
            >
              {link.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
