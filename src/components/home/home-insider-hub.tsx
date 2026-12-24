"use client";

import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Mic,
  Sparkles,
  Users,
} from "lucide-react";
import { ExclusiveStarAvatar } from "@/components/exclusive/exclusive-avatar";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type {
  HomeInsiderConfig,
  HomepageDataPayload,
} from "@/lib/homepage-config";
import { cn } from "@/lib/utils";

export function HomeInsiderHub({
  locale,
  config,
  insider,
}: {
  locale: Locale;
  config: HomeInsiderConfig;
  insider: HomepageDataPayload["insider"];
}) {
  const dict = getDictionary(locale);
  const copy = dict.home.v2;
  const exclCopy = dict.exclusiveTeams;

  const hasExclusive = insider.exclusiveStars.length > 0;
  const hasIntel =
    config.showLineups || config.showPress || config.showInjuries;

  if (!hasExclusive && !hasIntel) return null;

  const categoryLabel = (cat: string) => {
    switch (cat) {
      case "ALL_TIME":
        return exclCopy.categories.allTime;
      case "FOOTBALLERS":
        return exclCopy.categories.footballers;
      case "ARAB_CREATORS":
        return exclCopy.categories.arabCreators;
      default:
        return exclCopy.categories.fplCreators;
    }
  };

  const categoryQuickLinks = [
    {
      key: "ALL_TIME",
      slug: "all-time",
      count: insider.exclusiveCounts.ALL_TIME,
    },
    {
      key: "ARAB_CREATORS",
      slug: "arab-creators",
      count: insider.exclusiveCounts.ARAB_CREATORS,
    },
    {
      key: "FOOTBALLERS",
      slug: "footballers",
      count: insider.exclusiveCounts.FOOTBALLERS,
    },
    {
      key: "FPL_CREATORS",
      slug: "fpl-creators",
      count: insider.exclusiveCounts.FPL_CREATORS,
    },
  ] as const;

  return (
    <section
      aria-labelledby="home-insider-heading"
      className="home-section-enter"
    >
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Column 1 (7 cols): Exclusive Teams Showcase */}
        {hasExclusive ? (
          <div
            className={cn(
              "home-bento-card flex flex-col justify-between rounded-3xl p-5 sm:p-6",
              hasIntel ? "lg:col-span-7" : "lg:col-span-12"
            )}
          >
            <div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="inline-flex size-10 items-center justify-center rounded-xl bg-navy text-gold shadow-xs">
                    <Sparkles aria-hidden="true" className="size-5" />
                  </span>
                  <div>
                    <h2
                      id="home-insider-heading"
                      className="font-heading text-lg font-extrabold tracking-tight text-navy sm:text-xl"
                    >
                      {copy.exclusiveTitle}
                    </h2>
                    <p className="text-xs font-semibold text-muted-foreground">
                      {format(copy.exclusiveSubtitle, {
                        count: insider.exclusiveTotal,
                      })}
                    </p>
                  </div>
                </div>

                <Link
                  href={localePath(locale, "/exclusive-teams")}
                  className="inline-flex items-center gap-1 text-xs font-extrabold text-sky-strong hover:text-navy sm:text-sm"
                >
                  <span>{copy.exclusiveViewAll}</span>
                  <ArrowRight
                    aria-hidden="true"
                    className="size-4 rtl:rotate-180"
                  />
                </Link>
              </div>

              {/* 4 Spotlight Stars Grid */}
              <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {insider.exclusiveStars.map((star) => {
                  const name = locale === "ar" ? star.nameAr : star.nameEn;
                  return (
                    <Link
                      key={star.slug}
                      href={localePath(
                        locale,
                        `/exclusive-teams/${star.categorySlug}/${star.slug}`
                      )}
                      className="group flex flex-col items-center rounded-2xl border border-border bg-muted/35 p-3 text-center transition-all hover:-translate-y-0.5 hover:border-sky-strong/40 hover:bg-card hover:shadow-sm"
                    >
                      <ExclusiveStarAvatar
                        photoUrl={star.photoUrl}
                        avatarKey={star.avatarKey}
                        alt={name}
                        shape="circle"
                        className="size-14 ring-2 ring-border transition-transform group-hover:scale-105 sm:size-16"
                      />
                      <p className="mt-2.5 line-clamp-1 text-xs font-extrabold text-navy group-hover:text-sky-strong sm:text-sm">
                        {name}
                      </p>
                      <p className="mt-0.5 line-clamp-1 text-micro font-semibold text-muted-foreground">
                        {categoryLabel(star.category)}
                      </p>
                      {star.gwPoints !== null ? (
                        <span
                          dir="ltr"
                          className="mt-2 inline-flex items-center rounded-full bg-navy px-2.5 py-0.5 font-heading text-micro font-extrabold tabular-nums text-pitch"
                        >
                          {format(dict.home.pointsShort, {
                            pts: star.gwPoints,
                          })}
                        </span>
                      ) : null}
                    </Link>
                  );
                })}
              </div>
            </div>

            {/* 4 Category Quick-Jump Pills */}
            <div className="mt-5 grid grid-cols-2 gap-2 border-t border-border pt-4 sm:grid-cols-4">
              {categoryQuickLinks.map((cat) => (
                <Link
                  key={cat.key}
                  href={localePath(locale, `/exclusive-teams/${cat.slug}`)}
                  className="flex items-center justify-between gap-1.5 rounded-xl border border-border bg-muted/40 px-2.5 py-2 text-xs font-bold text-navy transition-colors hover:border-navy/30 hover:bg-muted"
                >
                  <span className="truncate">{categoryLabel(cat.key)}</span>
                  <span
                    dir="ltr"
                    className="shrink-0 rounded-md bg-navy/8 px-1.5 py-0.5 text-micro font-extrabold tabular-nums text-navy"
                  >
                    {cat.count}
                  </span>
                </Link>
              ))}
            </div>
          </div>
        ) : null}

        {/* Column 2 (5 cols): Pre-Deadline Matchday Intel Stack */}
        {hasIntel ? (
          <div
            className={cn(
              "flex flex-col justify-between gap-3.5",
              hasExclusive ? "lg:col-span-5" : "lg:col-span-12"
            )}
          >
            {/* Card A: Predicted Lineups */}
            {config.showLineups ? (
              <Link
                href={localePath(locale, "/lineups")}
                className="home-bento-card group flex items-center justify-between gap-4 rounded-2xl p-4 sm:p-5"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-xl bg-pitch-soft text-pitch-strong">
                      <Users aria-hidden="true" className="size-4" />
                    </span>
                    <h3 className="font-heading text-base font-extrabold text-navy group-hover:text-sky-strong">
                      {copy.intelLineupsTitle}
                    </h3>
                  </div>
                  <p className="mt-1.5 text-xs font-semibold text-muted-foreground">
                    {insider.lineups.publishedCount > 0 &&
                    insider.lineups.gameweekId
                      ? format(copy.intelLineupsReady, {
                          published: insider.lineups.publishedCount,
                          total: insider.lineups.totalClubs,
                          gw: insider.lineups.gameweekId,
                        })
                      : copy.intelLineupsFallback}
                  </p>
                  {insider.lineups.clubCodes.length > 0 ? (
                    <div className="mt-2.5 flex items-center gap-1.5">
                      {insider.lineups.clubCodes.map((c) => (
                        <TeamBadge
                          key={c.shortName}
                          code={c.code}
                          shortName={c.shortName}
                          className="size-5"
                        />
                      ))}
                    </div>
                  ) : null}
                </div>

                <ArrowRight
                  aria-hidden="true"
                  className="size-5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-sky-strong rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
                />
              </Link>
            ) : null}

            {/* Card B: Press Conferences */}
            {config.showPress ? (
              <Link
                href={localePath(locale, "/press-conferences")}
                className="home-bento-card group flex items-center justify-between gap-4 rounded-2xl p-4 sm:p-5"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-xl bg-sky/12 text-sky-strong">
                      <Mic aria-hidden="true" className="size-4" />
                    </span>
                    <h3 className="font-heading text-base font-extrabold text-navy group-hover:text-sky-strong">
                      {copy.intelPressTitle}
                    </h3>
                  </div>
                  <p className="mt-1.5 text-xs font-semibold text-muted-foreground">
                    {insider.press.publishedCount > 0 &&
                    insider.press.gameweekId
                      ? format(copy.intelPressCount, {
                          count: insider.press.publishedCount,
                          gw: insider.press.gameweekId,
                        })
                      : copy.intelPressFallback}
                  </p>
                  {insider.press.latest.length > 0 ? (
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                      {insider.press.latest.map((item) => (
                        <span
                          key={item.id}
                          className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/60 px-2 py-0.5 text-micro font-bold text-navy"
                        >
                          <TeamBadge
                            code={item.teamCode}
                            shortName={item.teamShort}
                            className="size-3.5"
                          />
                          <span>
                            {locale === "ar"
                              ? (item.teamNameAr ?? item.teamShort)
                              : item.teamShort}
                          </span>
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>

                <ArrowRight
                  aria-hidden="true"
                  className="size-5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-sky-strong rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
                />
              </Link>
            ) : null}

            {/* Card C: Injuries & Bans Watch */}
            {config.showInjuries ? (
              <Link
                href={localePath(locale, "/injuries")}
                className="home-bento-card group flex flex-col gap-3 rounded-2xl p-4 sm:p-5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-xl bg-danger/10 text-danger">
                      <AlertTriangle aria-hidden="true" className="size-4" />
                    </span>
                    <div>
                      <h3 className="font-heading text-base font-extrabold text-navy group-hover:text-sky-strong">
                        {copy.intelInjuriesTitle}
                      </h3>
                      <p className="text-micro font-bold text-muted-foreground">
                        {format(copy.intelInjuriesCount, {
                          count: insider.injuries.flaggedCount,
                        })}
                      </p>
                    </div>
                  </div>
                  <ArrowRight
                    aria-hidden="true"
                    className="size-5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-sky-strong rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
                  />
                </div>

                {insider.injuries.highlights.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {insider.injuries.highlights.map((p) => {
                      const name =
                        locale === "ar" ? (p.webNameAr ?? p.webName) : p.webName;
                      const pct = p.chanceOfPlaying;
                      return (
                        <span
                          key={p.id}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-muted/45 pe-2.5 ps-1 py-1 text-xs font-bold text-navy"
                        >
                          <PlayerImage
                            code={p.code}
                            alt=""
                            size={40}
                            className="size-6 rounded-lg"
                          />
                          <span className="max-w-24 truncate">{name}</span>
                          <span
                            dir="ltr"
                            className={cn(
                              "rounded-md px-1.5 py-0.5 text-micro font-extrabold tabular-nums",
                              pct === 0
                                ? "bg-danger/15 text-danger"
                                : "bg-gold/20 text-gold-strong"
                            )}
                          >
                            {pct !== null ? `${pct}%` : copy.injuryOutShort}
                          </span>
                        </span>
                      );
                    })}
                  </div>
                ) : null}
              </Link>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}
