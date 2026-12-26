"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Mic } from "lucide-react";
import { TeamBadge } from "@/components/team-badge";
import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { clubDisplayName } from "@/lib/club-name";
import type { HomePressPreviewItem } from "@/lib/homepage-config";
import { getClubManagerVisual } from "@/lib/sections-managers";
import { cn } from "@/lib/utils";

function ManagerAvatarCircle({
  teamShort,
  teamCode,
  compact = false,
}: {
  teamShort: string;
  teamCode: number;
  compact?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const visual = getClubManagerVisual(teamShort);

  return (
    <div
      className={cn(
        "flex items-end justify-center overflow-hidden rounded-full shadow-xs ring-1 ring-black/10",
        compact ? "size-11" : "size-11 sm:size-13",
        visual.gradientClass
      )}
    >
      {!failed && visual.imageSrc ? (
        /* eslint-disable-next-line @next/next/no-img-element -- local 2026/27 PL manager portrait on official club gradient */
        <img
          src={visual.imageSrc}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
          className="h-[92%] w-auto object-contain object-bottom select-none"
        />
      ) : (
        <div className="flex size-full items-center justify-center">
          <TeamBadge code={teamCode} shortName={teamShort} className="size-7" />
        </div>
      )}
    </div>
  );
}

/**
 * Curated Interactive Manager Press Conferences Widget:
 * - Distinct broadcast sky-navy header separating it clearly from adjacent cards.
 * - Features the 4 latest managers + a 5th `+16` circular teaser linking directly
 *   into `/press-conferences` to drive deeper exploration without clutter.
 */
export function HomePressWidget({
  locale,
  pressItems,
  displayGw,
  desktopSplit = false,
}: {
  locale: Locale;
  pressItems: HomePressPreviewItem[];
  displayGw: number;
  desktopSplit?: boolean;
}) {
  const dict = getDictionary(locale);
  const v5 = dict.home.v5;
  const featured = pressItems.slice(0, desktopSplit ? 5 : 4);
  const remainingClubs = Math.max(1, 20 - featured.length);
  const [selectedIndex, setSelectedIndex] = useState(0);

  if (featured.length === 0) return null;

  const active = featured[selectedIndex] ?? featured[0]!;
  const activeVisual = getClubManagerVisual(active.teamShort);
  const activeClubName = clubDisplayName(
    {
      name: active.teamNameEn,
      shortName: active.teamShort,
      nameAr: active.teamNameAr,
    },
    locale,
    dict
  );
  const activeExcerpt =
    (locale === "ar"
      ? active.excerptAr || active.excerptEn
      : active.excerptEn || active.excerptAr) || v5.pressEmptyExcerpt;
  const gwLabel = active.gameweekId || displayGw;

  return (
    <div className="home-v5-surface overflow-hidden rounded-2xl">
      {/* Colored Broadcast Header Bar */}
      <div className="home-card-hdr-press flex items-center justify-between gap-2 px-4 py-3 text-white sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-white/12 text-sky-bright ring-1 ring-white/15">
            <Mic aria-hidden="true" className="size-4" />
          </span>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h2 className="home-display-title text-sm leading-tight text-white sm:text-base">
              {v5.pressTitle}
            </h2>
            <span className="shrink-0 rounded-full bg-sky/20 px-2 py-0.5 text-chart-axis font-bold tabular-nums text-sky-bright">
              {format(v5.pressGwPill, { gw: gwLabel })}
            </span>
          </div>
        </div>

        <Link
          href={localePath(locale, "/press-conferences")}
          className="group inline-flex shrink-0 items-center gap-1 text-xs font-bold whitespace-nowrap text-sky-bright transition-colors hover:text-white"
        >
          <span>{v5.pressViewAll}</span>
          <ArrowRight
            aria-hidden="true"
            className="size-3.5 transition-transform duration-150 group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
          />
        </Link>
      </div>

      {/* Card Body */}
      <div
        className={cn(
          "p-4 sm:p-5",
          desktopSplit &&
            "lg:grid lg:grid-cols-12 lg:items-stretch lg:gap-4 lg:p-4"
        )}
      >
        {/* Manager Circles + "+N More" Curiosity Portal */}
        <div
          role="tablist"
          aria-label={v5.pressTitle}
          className={cn(
            desktopSplit
              ? "grid grid-cols-3 content-center gap-1.5 lg:col-span-5"
              : "grid grid-cols-5 gap-1 pb-1 sm:flex sm:items-center sm:gap-2"
          )}
        >
          {featured.map((item, idx) => {
            const isSelected = idx === selectedIndex;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setSelectedIndex(idx)}
                className={cn(
                  "home-v6-press-pill flex cursor-pointer flex-col items-center gap-1 rounded-2xl px-1 py-1.5 focus-visible:ring-2 focus-visible:ring-navy focus-visible:outline-none",
                  !desktopSplit && "sm:shrink-0 sm:gap-1.5 sm:px-2",
                  isSelected && "home-v6-press-pill-active"
                )}
              >
                <ManagerAvatarCircle
                  teamShort={item.teamShort}
                  teamCode={item.teamCode}
                  compact={desktopSplit}
                />
                <span
                  dir="ltr"
                  className={cn(
                    "text-micro font-bold tracking-wide",
                    isSelected ? "text-navy" : "text-slate-500"
                  )}
                >
                  {item.teamShort}
                </span>
              </button>
            );
          })}

          <Link
            href={localePath(locale, "/press-conferences")}
            className={cn(
              "flex flex-col items-center gap-1 rounded-2xl px-1 py-1.5 focus-visible:ring-2 focus-visible:ring-navy focus-visible:outline-none",
              !desktopSplit && "sm:shrink-0 sm:gap-1.5 sm:px-2"
            )}
          >
            <span
              dir="ltr"
              className={cn(
                "home-more-press-circle flex items-center justify-center rounded-full text-xs font-extrabold tabular-nums",
                desktopSplit ? "size-11" : "size-11 sm:size-13"
              )}
            >
              {format(v5.pressMoreCount, { count: remainingClubs })}
            </span>
            <span className="text-micro font-bold text-sky-strong">
              {v5.pressMoreLabel}
            </span>
          </Link>
        </div>

        {/* Active Manager Press Summary Teaser Card */}
        <div
          className={cn(
            "overflow-hidden rounded-2xl border border-slate-200/90 bg-slate-50/70",
            desktopSplit
              ? "flex flex-col lg:col-span-7"
              : "mt-3.5"
          )}
        >
          <div
            className={cn(
              "flex items-center justify-between gap-2 px-4 py-2 text-white",
              activeVisual.gradientClass
            )}
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <TeamBadge
                code={active.teamCode}
                shortName={active.teamShort}
                className="size-5.5 shrink-0"
              />
              <span className="truncate text-sm font-bold text-white">
                {activeClubName}
              </span>
            </div>

            {active.nextOpponentShort ? (
              <span
                dir="ltr"
                className="shrink-0 rounded-lg bg-white px-2.5 py-0.5 text-micro font-extrabold tabular-nums text-navy shadow-xs"
              >
                {`${active.nextOpponentShort} (${active.nextIsHome ? v5.venueHome : v5.venueAway})`}
              </span>
            ) : null}
          </div>

          <div
            className={cn(
              "p-3.5 sm:p-4",
              desktopSplit && "flex flex-1 flex-col justify-between lg:p-3.5"
            )}
          >
            <p
              className={cn(
                "text-xs leading-relaxed text-slate-700 sm:text-sm",
                desktopSplit ? "line-clamp-3" : "line-clamp-2"
              )}
            >
              {activeExcerpt}
            </p>

            <Link
              href={localePath(
                locale,
                `/press-conferences?club=${encodeURIComponent(active.teamShort)}`
              )}
              className="group mt-3 inline-flex items-center gap-1.5 text-xs font-bold text-sky-strong transition-colors hover:text-navy sm:text-sm"
            >
              <span>{format(v5.pressReadClub, { club: activeClubName })}</span>
              <ArrowRight
                aria-hidden="true"
                className="size-3.5 transition-transform duration-150 group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
              />
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
