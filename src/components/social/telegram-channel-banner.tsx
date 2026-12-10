"use client";

import Link from "next/link";
import { BellRing, ExternalLink } from "lucide-react";
import { useActiveLocale } from "@/components/locale-provider";
import { TelegramSocialIcon } from "@/components/social-icons";
import { localePath, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { cn } from "@/lib/utils";

/**
 * Compact, clutter-free Telegram Channel CTA banner for high-intent FPL pages
 * (`/price-changes` & `/news`). Automatically hides itself if no public
 * Telegram channel URL is configured in `/admin/social`.
 */
export function TelegramChannelBanner({
  locale: propLocale,
  variant,
  primaryChannelUrl,
  secondaryChannelUrl,
  arChannelUrl,
  enChannelUrl,
  className,
}: {
  locale: Locale;
  variant: "prices" | "news";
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
  const title =
    variant === "prices" ? copy.bannerPricesTitle : copy.bannerNewsTitle;
  const sub = variant === "prices" ? copy.bannerPricesSub : copy.bannerNewsSub;

  return (
    <div
      className={cn(
        "bg-pitch-card overflow-hidden rounded-2xl border border-white/12 px-4 py-3 text-white shadow-sm sm:px-5 sm:py-3.5",
        className
      )}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl border border-sky-bright/30 bg-sky-bright/15 text-sky-bright">
            <TelegramSocialIcon className="size-5" />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-extrabold leading-snug text-white">
              {title}
            </p>
            <p className="mt-0.5 text-xs leading-relaxed text-white/75">
              {sub}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <a
            href={resolvedPrimary}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-tactile-pitch inline-flex h-9.5 items-center gap-1.5 rounded-xl px-3.5 text-xs font-extrabold whitespace-nowrap text-navy-deep"
          >
            <TelegramSocialIcon className="size-3.5" />
            <span>{copy.bannerJoinCta}</span>
            <ExternalLink aria-hidden="true" className="size-3 opacity-75" />
          </a>

          <Link
            href={localePath(locale, "/profile")}
            className="inline-flex h-9.5 items-center gap-1.5 rounded-xl border border-white/20 bg-white/8 px-3 text-xs font-bold whitespace-nowrap text-white transition-colors hover:bg-white/15"
          >
            <BellRing aria-hidden="true" className="size-3.5 text-pitch" />
            <span>{copy.bannerBotCta}</span>
          </Link>

          {resolvedSecondary ? (
            <a
              href={resolvedSecondary}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs font-bold text-white/75 underline decoration-white/30 underline-offset-4 transition-colors hover:text-pitch"
            >
              {copy.bannerOtherChannel}
            </a>
          ) : null}
        </div>
      </div>
    </div>
  );
}
