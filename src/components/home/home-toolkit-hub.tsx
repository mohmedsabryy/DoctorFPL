"use client";

import Link from "next/link";
import {
  ArrowRight,
  Bot,
  Palette,
  Send,
  Sparkles,
} from "lucide-react";
import { localePath, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import type {
  HomeToolkitConfig,
  HomepageDataPayload,
} from "@/lib/homepage-config";
import { cn } from "@/lib/utils";

export function HomeToolkitHub({
  locale,
  config,
  social,
}: {
  locale: Locale;
  config: HomeToolkitConfig;
  social: HomepageDataPayload["social"];
}) {
  const copy = getDictionary(locale).home.v2;
  const visibleCount =
    Number(config.showStudio) +
    Number(config.showAsk) +
    Number(config.showTelegram);

  if (visibleCount === 0) return null;

  const fallbackPrompts = [
    { id: "captain", text: copy.defaultPromptCaptain },
    { id: "transfers", text: copy.defaultPromptTransfers },
    { id: "differentials", text: copy.defaultPromptDifferentials },
  ];
  const promptItems =
    config.askPrompts.length > 0
      ? config.askPrompts.map((p) => ({
          id: p.id,
          text: locale === "ar" ? p.labelAr : p.labelEn,
        }))
      : fallbackPrompts;

  const channelUrl =
    locale === "ar"
      ? (social.telegramChannelArUrl ?? social.telegramChannelEnUrl)
      : (social.telegramChannelEnUrl ?? social.telegramChannelArUrl);

  const telegramHref = channelUrl ?? social.telegramBotUrl;

  return (
    <section
      aria-labelledby="home-toolkit-heading"
      className="home-section-enter"
    >
      <div className="mb-5">
        <p className="font-heading text-xs font-extrabold tracking-wider text-sky-strong uppercase">
          {copy.toolkitBadge}
        </p>
        <h2
          id="home-toolkit-heading"
          className="mt-1 font-heading text-2xl font-extrabold tracking-tight text-navy sm:text-3xl"
        >
          {copy.toolkitTitle}
        </h2>
      </div>

      <div
        className={cn(
          "grid grid-cols-1 gap-5",
          visibleCount === 3
            ? "lg:grid-cols-3"
            : visibleCount === 2
              ? "lg:grid-cols-2"
              : "lg:grid-cols-1"
        )}
      >
        {/* Card 1: Doctor Studio Visual Showcase */}
        {config.showStudio ? (
          <div className="home-toolkit-dark-card flex flex-col justify-between gap-5 rounded-3xl p-5 text-white sm:p-6">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex size-10 items-center justify-center rounded-xl bg-pitch/18 text-pitch">
                  <Palette aria-hidden="true" className="size-5" />
                </span>
                <span className="rounded-full border border-pitch/30 bg-pitch/15 px-2.5 py-0.5 text-micro font-extrabold text-pitch">
                  {copy.studioBadge}
                </span>
              </div>

              <h3 className="mt-4 font-heading text-xl font-extrabold text-white">
                {copy.studioTitle}
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-white/75 sm:text-sm">
                {copy.studioSubtitle}
              </p>

              {/* Visual Tool Chips representing the 4 real Doctor Studio tools */}
              <div className="mt-4 grid grid-cols-2 gap-2">
                <Link
                  href={localePath(locale, "/studio?tool=form")}
                  className="rounded-xl border border-white/12 bg-white/7 px-3 py-2 text-xs font-bold text-white/90 transition-colors hover:border-pitch/50 hover:bg-white/12"
                >
                  {copy.studioToolForm}
                </Link>
                <Link
                  href={localePath(locale, "/studio?tool=compare")}
                  className="rounded-xl border border-white/12 bg-white/7 px-3 py-2 text-xs font-bold text-white/90 transition-colors hover:border-pitch/50 hover:bg-white/12"
                >
                  {copy.studioToolCompare}
                </Link>
                <Link
                  href={localePath(locale, "/studio?tool=team")}
                  className="rounded-xl border border-white/12 bg-white/7 px-3 py-2 text-xs font-bold text-white/90 transition-colors hover:border-pitch/50 hover:bg-white/12"
                >
                  {copy.studioToolTeam}
                </Link>
                <Link
                  href={localePath(locale, "/studio?tool=card")}
                  className="rounded-xl border border-white/12 bg-white/7 px-3 py-2 text-xs font-bold text-white/90 transition-colors hover:border-pitch/50 hover:bg-white/12"
                >
                  {copy.studioToolCard}
                </Link>
              </div>
            </div>

            <Link
              href={localePath(locale, "/studio")}
              className="btn-tactile-pitch inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-extrabold"
            >
              <span>{copy.studioCta}</span>
              <ArrowRight
                aria-hidden="true"
                className="size-4 rtl:rotate-180"
              />
            </Link>
          </div>
        ) : null}

        {/* Card 2: Ask Doctor Interactive Prompts */}
        {config.showAsk ? (
          <div className="home-bento-card flex flex-col justify-between gap-5 rounded-3xl p-5 sm:p-6">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex size-10 items-center justify-center rounded-xl bg-sky/12 text-sky-strong">
                  <Bot aria-hidden="true" className="size-5" />
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border border-sky/25 bg-sky/10 px-2.5 py-0.5 text-micro font-extrabold text-sky-strong">
                  <Sparkles aria-hidden="true" className="size-3" />
                  <span>{copy.askBadge}</span>
                </span>
              </div>

              <h3 className="mt-4 font-heading text-xl font-extrabold text-navy">
                {copy.askTitle}
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground sm:text-sm">
                {copy.askSubtitle}
              </p>

              {/* Clickable Starter Chips */}
              <div className="mt-4 flex flex-col gap-2">
                {promptItems.map((prompt) => {
                  return (
                    <Link
                      key={prompt.id}
                      href={localePath(locale, "/ask")}
                      className="group flex items-center justify-between gap-2 rounded-xl border border-border bg-muted/45 px-3.5 py-2.5 text-xs font-bold text-navy transition-all hover:border-sky-strong/45 hover:bg-sky/8"
                    >
                      <span className="truncate">{prompt.text}</span>
                      <ArrowRight
                        aria-hidden="true"
                        className="size-3.5 shrink-0 text-sky-strong transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
                      />
                    </Link>
                  );
                })}
              </div>
            </div>

            <Link
              href={localePath(locale, "/ask")}
              className="btn-tactile-navy inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-extrabold"
            >
              <span>{copy.askCta}</span>
              <ArrowRight
                aria-hidden="true"
                className="size-4 rtl:rotate-180"
              />
            </Link>
          </div>
        ) : null}

        {/* Card 3: Telegram Live Alerts & Broadcast Channel */}
        {config.showTelegram ? (
          <div className="home-bento-card flex flex-col justify-between gap-5 rounded-3xl p-5 sm:p-6">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex size-10 items-center justify-center rounded-xl bg-navy text-sky-bright">
                  <Send aria-hidden="true" className="size-5" />
                </span>
                <span className="rounded-full border border-pitch/30 bg-pitch-soft px-2.5 py-0.5 text-micro font-extrabold text-pitch-strong">
                  {copy.telegramBadge}
                </span>
              </div>

              <h3 className="mt-4 font-heading text-xl font-extrabold text-navy">
                {copy.telegramTitle}
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground sm:text-sm">
                {copy.telegramSubtitle}
              </p>

              <ul className="mt-4 space-y-2 text-xs font-bold text-navy">
                <li className="flex items-center gap-2">
                  <span className="size-2 shrink-0 rounded-full bg-pitch-strong" />
                  <span>{copy.telegramFeatGoals}</span>
                </li>
                <li className="flex items-center gap-2">
                  <span className="size-2 shrink-0 rounded-full bg-sky-strong" />
                  <span>{copy.telegramFeatPrices}</span>
                </li>
                <li className="flex items-center gap-2">
                  <span className="size-2 shrink-0 rounded-full bg-gold-strong" />
                  <span>{copy.telegramFeatDeadline}</span>
                </li>
              </ul>
            </div>

            <div className="flex flex-wrap gap-2">
              {telegramHref ? (
                <a
                  href={telegramHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-tactile-navy inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl px-4 text-sm font-extrabold"
                >
                  <Send aria-hidden="true" className="size-4 text-sky-bright" />
                  <span>{copy.telegramJoinChannel}</span>
                </a>
              ) : (
                <Link
                  href={localePath(locale, "/profile")}
                  className="btn-tactile-navy inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl px-4 text-sm font-extrabold"
                >
                  <Send aria-hidden="true" className="size-4 text-sky-bright" />
                  <span>{copy.telegramConnectBot}</span>
                </Link>
              )}

              <Link
                href={localePath(locale, "/profile")}
                className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-muted/50 px-3.5 text-xs font-extrabold text-navy transition-colors hover:bg-muted"
              >
                {copy.telegramManageAlerts}
              </Link>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
