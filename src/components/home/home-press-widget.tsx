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
}: {
  teamShort: string;
  teamCode: number;
}) {
  const [failed, setFailed] = useState(false);
  const visual = getClubManagerVisual(teamShort);

  return (
    <div
      className={cn(
        "flex size-12 items-end justify-center overflow-hidden rounded-full shadow-xs ring-1 ring-black/10 sm:size-13",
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
 * Standalone Interactive Manager Press Conferences Widget:
 * Each club renders in its official club-identity gradient (avatar circle AND
 * active summary card header) with zero title truncation on narrow mobile screens.
 */
export function HomePressWidget({
  locale,
  pressItems,
  displayGw,
}: {
  locale: Locale;
  pressItems: HomePressPreviewItem[];
  displayGw: number;
}) {
  const dict = getDictionary(locale);
  const v5 = dict.home.v5;
  const [selectedIndex, setSelectedIndex] = useState(0);

  if (pressItems.length === 0) return null;

  const active = pressItems[selectedIndex] ?? pressItems[0]!;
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
    <div className="home-v5-surface rounded-2xl p-4 sm:p-5">
      {/* Header Row — Zero Text Overflow or Ellipsis on 360px+ Mobile */}
      <div className="flex items-start justify-between gap-2 sm:items-center">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-navy text-white">
            <Mic aria-hidden="true" className="size-4" />
          </span>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h2 className="home-display-title text-sm leading-tight text-slate-900 sm:text-lg">
              {v5.pressTitle}
            </h2>
            <span className="shrink-0 rounded-full bg-sky/12 px-2 py-0.5 text-chart-axis font-bold text-sky-strong">
              {format(v5.pressGwPill, { gw: gwLabel })}
            </span>
          </div>
        </div>

        <Link
          href={localePath(locale, "/press-conferences")}
          className="group inline-flex shrink-0 items-center gap-1 pt-1 text-xs font-bold whitespace-nowrap text-sky-strong transition-colors hover:text-navy sm:pt-0"
        >
          <span>{v5.pressViewAll}</span>
          <ArrowRight
            aria-hidden="true"
            className="size-3.5 transition-transform duration-150 group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
          />
        </Link>
      </div>

      {/* Horizontal Circular Manager Selector Strip (Club-Colored Circles) */}
      <div
        role="tablist"
        aria-label={v5.pressTitle}
        className="home-no-scrollbar mt-4 flex items-center gap-2 overflow-x-auto pb-1"
      >
        {pressItems.slice(0, 8).map((item, idx) => {
          const isSelected = idx === selectedIndex;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => setSelectedIndex(idx)}
              className={cn(
                "home-v6-press-pill flex shrink-0 cursor-pointer flex-col items-center gap-1.5 rounded-2xl px-2.5 py-2 focus-visible:ring-2 focus-visible:ring-navy focus-visible:outline-none",
                isSelected && "home-v6-press-pill-active"
              )}
            >
              <ManagerAvatarCircle
                teamShort={item.teamShort}
                teamCode={item.teamCode}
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
      </div>

      {/* Active Manager Press Summary Card (Official Club Gradient Header) */}
      <div className="mt-3.5 overflow-hidden rounded-2xl border border-slate-200/90 bg-slate-50/70">
        <div
          className={cn(
            "flex items-center justify-between gap-2 px-4 py-2.5 text-white",
            activeVisual.gradientClass
          )}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <TeamBadge
              code={active.teamCode}
              shortName={active.teamShort}
              className="size-6 shrink-0"
            />
            <span className="truncate text-sm font-bold text-white">
              {activeClubName}
            </span>
          </div>

          {active.nextOpponentShort ? (
            <span
              dir="ltr"
              className="shrink-0 rounded-lg bg-white px-2.5 py-1 text-micro font-extrabold tabular-nums text-navy shadow-xs"
            >
              {active.nextOpponentShort} (
              {active.nextIsHome ? v5.venueHome : v5.venueAway})
            </span>
          ) : null}
        </div>

        <div className="p-4">
          <p className="line-clamp-3 text-xs leading-relaxed text-slate-700 sm:text-sm">
            {activeExcerpt}
          </p>

          <Link
            href={localePath(
              locale,
              `/press-conferences?club=${encodeURIComponent(active.teamShort)}`
            )}
            className="group mt-3.5 inline-flex items-center gap-1.5 text-xs font-bold text-sky-strong transition-colors hover:text-navy sm:text-sm"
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
  );
}
