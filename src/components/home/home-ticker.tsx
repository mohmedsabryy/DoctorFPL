"use client";

import Link from "next/link";
import { ArrowRight, Flame, Radio, Sparkles, Zap } from "lucide-react";
import { Container } from "@/components/container";
import { localePath, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import type {
  HomeAccentTone,
  HomeTickerConfig,
  HomepageDataPayload,
} from "@/lib/homepage-config";
import { cn } from "@/lib/utils";

function resolveLinkHref(locale: Locale, rawHref: string): {
  href: string;
  external: boolean;
} {
  if (/^https:\/\//i.test(rawHref)) {
    return { href: rawHref, external: true };
  }
  return { href: localePath(locale, rawHref), external: false };
}

function toneClasses(tone: HomeAccentTone): {
  bar: string;
  pill: string;
  dot: string;
} {
  switch (tone) {
    case "danger":
      return {
        bar: "border-danger/30 bg-danger/12 text-white",
        pill: "bg-danger text-white",
        dot: "bg-danger",
      };
    case "gold":
      return {
        bar: "border-gold/30 bg-gold/12 text-white",
        pill: "bg-gold text-navy-deep",
        dot: "bg-gold",
      };
    case "sky":
      return {
        bar: "border-sky/30 bg-sky/12 text-white",
        pill: "bg-sky text-navy-deep",
        dot: "bg-sky",
      };
    default:
      return {
        bar: "border-pitch/30 bg-pitch/12 text-white",
        pill: "bg-pitch text-navy-deep",
        dot: "bg-pitch",
      };
  }
}

export function HomeTicker({
  locale,
  ticker,
  autoTicker,
}: {
  locale: Locale;
  ticker: HomeTickerConfig;
  autoTicker: HomepageDataPayload["autoTicker"];
}) {
  if (!ticker.enabled) return null;

  const copy = getDictionary(locale).home.v2;

  const isCustom =
    ticker.mode === "custom" && Boolean(ticker.textAr || ticker.textEn);

  const text = isCustom
    ? locale === "ar"
      ? ticker.textAr || ticker.textEn
      : ticker.textEn || ticker.textAr
    : autoTicker
      ? locale === "ar"
        ? autoTicker.textAr
        : autoTicker.textEn
      : "";

  if (!text) return null;

  const tone: HomeAccentTone = isCustom
    ? ticker.tone
    : (autoTicker?.tone ?? "pitch");
  const rawHref = isCustom ? ticker.href : (autoTicker?.href ?? "/news");
  const ctaLabel = isCustom
    ? (locale === "ar" ? ticker.ctaLabelAr : ticker.ctaLabelEn) ||
      copy.tickerAction
    : copy.tickerAction;

  const badgeLabel = isCustom
    ? copy.tickerCustomBadge
    : autoTicker?.kind === "live"
      ? copy.tickerLiveBadge
      : autoTicker?.kind === "deadline"
        ? copy.tickerDeadlineBadge
        : copy.tickerBreakingBadge;

  const BadgeIcon = isCustom
    ? Sparkles
    : autoTicker?.kind === "live"
      ? Radio
      : autoTicker?.kind === "deadline"
        ? Zap
        : Flame;

  const styles = toneClasses(tone);
  const linkInfo = resolveLinkHref(locale, rawHref);

  const content = (
    <div className="flex items-center justify-between gap-3 py-2">
      <div className="flex min-w-0 items-center gap-2.5">
        <span
          className={cn(
            "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-micro font-extrabold tracking-wide uppercase",
            styles.pill
          )}
        >
          <BadgeIcon aria-hidden="true" className="size-3" />
          <span>{badgeLabel}</span>
        </span>
        <p className="truncate text-xs font-bold text-white/95 sm:text-sm">
          {text}
        </p>
      </div>

      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 text-xs font-extrabold text-white transition-colors group-hover:bg-white/20">
        <span className="hidden sm:inline">{ctaLabel}</span>
        <ArrowRight
          aria-hidden="true"
          className="size-3.5 transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
        />
      </span>
    </div>
  );

  return (
    <div className={cn("border-b bg-navy-deep", styles.bar)}>
      <Container>
        {linkInfo.external ? (
          <a
            href={linkInfo.href}
            target="_blank"
            rel="noopener noreferrer"
            className="group block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pitch"
          >
            {content}
          </a>
        ) : (
          <Link
            href={linkInfo.href}
            className="group block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pitch"
          >
            {content}
          </Link>
        )}
      </Container>
    </div>
  );
}
