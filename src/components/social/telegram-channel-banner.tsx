"use client";

import Link from "next/link";
import { BellRing, ExternalLink } from "lucide-react";
import { useActiveLocale } from "@/components/locale-provider";
import { TelegramSocialIcon } from "@/components/social-icons";
import { localePath, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { cn } from "@/lib/utils";

/**
 * Compact, balanced Telegram Channel CTA banner for high-intent FPL pages
 * (`/news` & `/price-changes`). Automatically hides itself if no public
 * Telegram channel URL is configured in `/admin/social`.
 */
export function TelegramChannelBanner({
  locale: propLocale,
  variant,
  horizontalOnDesktop = false,
  primaryChannelUrl,
  secondaryChannelUrl,
  arChannelUrl,
  enChannelUrl,
  className,
}: {
  locale: Locale;
  variant: "prices" | "news";
  horizontalOnDesktop?: boolean;
  primaryChannelUrl?: string | null;
  secondaryChannelUrl?: string | null;
  arChannelUrl?: string | null;
  enChannelUrl?: string | null;
  className?: string;
}) {
  const locale = useActiveLocale(propLocale);

  const hasExplicitLocaleUrls =
    arChannelUrl !== undefined || enChannelUrl !== undefined;

  let resolvedPrimary: string | null = primaryChannelUrl ?? null;
  let resolvedSecondary: string | null = secondaryChannelUrl ?? null;

  if (hasExplicitLocaleUrls) {
    const ar = arChannelUrl || null;
    const en = enChannelUrl || null;
    if (locale === "ar") {
      resolvedPrimary = ar ?? en;
      resolvedSecondary = ar && en ? en : null;
    } else {
      resolvedPrimary = en ?? ar;
      resolvedSecondary = ar && en ? ar : null;
    }
  }

  if (!resolvedPrimary) return null;

  const copy = getDictionary(locale).social;
  const isNews = variant === "news";
  const isRowDesktop = !isNews || horizontalOnDesktop;
  const title = isNews ? copy.bannerNewsTitle : copy.bannerPricesTitle;
  const sub = isNews ? copy.bannerNewsSub : copy.bannerPricesSub;

  return (
    <div
      className={cn(
        "bg-pitch-card overflow-hidden rounded-2xl border border-white/12 px-3.5 py-2.5 text-white shadow-sm sm:px-4 sm:py-3",
        className
      )}
    >
      <div
        className={cn(
          "flex flex-col gap-2.5",
          isRowDesktop &&
            "lg:flex-row lg:items-center lg:justify-between lg:gap-4"
        )}
      >
        <div className="flex min-w-0 items-start gap-2.5 sm:items-center sm:gap-3">
          <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-sky-bright/30 bg-sky-bright/15 text-sky-bright sm:size-9">
            <TelegramSocialIcon className="size-4 sm:size-4.5" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
              <p className="text-xs font-extrabold leading-tight text-white sm:text-sm">
                {title}
              </p>
              {resolvedSecondary ? (
                <a
                  href={resolvedSecondary}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={cn(
                    "inline-flex shrink-0 items-center gap-1 rounded-full border border-white/15 bg-white/8 px-2 py-0.5 text-chart-axis font-bold whitespace-nowrap text-white/85 transition-colors hover:border-pitch/50 hover:bg-white/14 hover:text-pitch focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none",
                    isRowDesktop && "lg:hidden"
                  )}
                >
                  <span>{copy.bannerOtherChannel}</span>
                  <ExternalLink
                    aria-hidden="true"
                    className="size-2.5 shrink-0 opacity-75 rtl:-scale-x-100"
                  />
                </a>
              ) : null}
            </div>
            <p className="mt-0.5 text-chip-name leading-snug text-white/75">
              {sub}
            </p>
          </div>
        </div>

        <div
          className={cn(
            "grid grid-cols-2 gap-2",
            isRowDesktop && "lg:flex lg:shrink-0 lg:items-center lg:gap-2"
          )}
        >
          <a
            href={resolvedPrimary}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(
              "btn-tactile-pitch inline-flex h-9.5 w-full items-center justify-center gap-1.5 rounded-lg px-2.5 text-chip-name font-extrabold whitespace-nowrap text-navy-deep transition-transform active:translate-y-px active:scale-[0.985] focus-visible:ring-2 focus-visible:ring-pitch focus-visible:ring-offset-2 focus-visible:ring-offset-navy focus-visible:outline-none sm:px-3.5 sm:text-xs",
              isRowDesktop && "lg:w-auto"
            )}
          >
            <TelegramSocialIcon className="size-3.5 shrink-0" />
            <span>{copy.bannerJoinCta}</span>
            <ExternalLink
              aria-hidden="true"
              className="size-3 shrink-0 opacity-75 rtl:-scale-x-100"
            />
          </a>

          <Link
            href={localePath(locale, "/profile")}
            className={cn(
              "inline-flex h-9.5 w-full items-center justify-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-2.5 text-chip-name font-bold whitespace-nowrap text-white transition-all hover:border-white/35 hover:bg-white/16 active:translate-y-px active:scale-[0.985] focus-visible:ring-2 focus-visible:ring-pitch focus-visible:ring-offset-2 focus-visible:ring-offset-navy focus-visible:outline-none sm:px-3.5 sm:text-xs",
              isRowDesktop && "lg:w-auto"
            )}
          >
            <BellRing aria-hidden="true" className="size-3.5 shrink-0 text-pitch" />
            <span>{copy.bannerBotCta}</span>
          </Link>

          {isRowDesktop && resolvedSecondary ? (
            <a
              href={resolvedSecondary}
              target="_blank"
              rel="noopener noreferrer"
              className="hidden h-9.5 shrink-0 items-center gap-1 rounded-lg border border-white/15 bg-white/8 px-3 text-xs font-bold whitespace-nowrap text-white/85 transition-colors hover:border-pitch/50 hover:bg-white/14 hover:text-pitch focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none lg:inline-flex"
            >
              <span>{copy.bannerOtherChannel}</span>
              <ExternalLink
                aria-hidden="true"
                className="size-3 shrink-0 opacity-75 rtl:-scale-x-100"
              />
            </a>
          ) : null}
        </div>
      </div>
    </div>
  );
}
