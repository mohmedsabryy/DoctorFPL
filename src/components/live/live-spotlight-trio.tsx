"use client";

import { memo } from "react";
import Link from "next/link";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import { localePath, type Locale } from "@/i18n/config";
import { getDictionary, type Dictionary } from "@/i18n/dictionaries";
import type { SpotlightImpactCard } from "@/lib/live-scoring";
import { cn } from "@/lib/utils";
import { formatCompactRankSymbol } from "./live-format";

export type SpotlightTripletData = {
  star: SpotlightImpactCard | null;
  flop: SpotlightImpactCard | null;
  killer: SpotlightImpactCard | null;
};

function TrioBroadcastCard({
  role,
  title,
  emptyText,
  card,
  locale,
  copy,
  pitchCopy,
}: {
  role: "hero" | "letdown" | "crusher";
  title: string;
  emptyText: string;
  card: SpotlightImpactCard | null;
  locale: Locale;
  copy: Dictionary["live"];
  pitchCopy: Dictionary["home"]["pitch"];
}) {
  const surfaceClass =
    role === "hero"
      ? "live-trio-card-hero"
      : role === "letdown"
        ? "live-trio-card-letdown"
        : "live-trio-card-crusher";

  const titleColorClass =
    role === "hero"
      ? "text-pitch-strong"
      : role === "letdown"
        ? "text-gold-strong"
        : "text-danger";

  if (!card) {
    return (
      <div
        className={cn(
          "flex min-w-0 flex-col items-center justify-between rounded-2xl px-1.5 py-2.5 text-center sm:p-3",
          surfaceClass
        )}
      >
        <span
          className={cn(
            "block w-full text-center text-[length:var(--text-live-trio-title)] leading-tight font-extrabold whitespace-nowrap sm:text-xs",
            titleColorClass
          )}
        >
          {title}
        </span>
        <p className="my-7 text-[length:var(--text-live-micro)] font-semibold text-slate-500">
          {emptyText}
        </p>
      </div>
    );
  }

  const fullName = card.player.webName.trim();
  const nameLen = fullName.length;
  const nameClass =
    nameLen <= 10
      ? "text-[length:var(--text-live-trio-name)] whitespace-nowrap sm:text-sm"
      : nameLen <= 14
        ? "text-[length:var(--text-live-trio-name-md)] tracking-tight whitespace-nowrap sm:text-sm"
        : "text-[length:var(--text-live-trio-name-sm)] tracking-tight break-words sm:text-xs";

  const shownPts =
    role === "crusher" || card.userMultiplier <= 1
      ? card.rawPoints
      : card.multipliedPoints;

  const hasRankSwing = Math.abs(card.ranksSwung) >= 10;
  const isRankUp = card.ranksSwung > 0;
  const compactRank = hasRankSwing
    ? formatCompactRankSymbol(card.ranksSwung)
    : null;

  const signedNetPts =
    card.netImpactPoints > 0
      ? `+${card.netImpactPoints.toFixed(1)}`
      : card.netImpactPoints.toFixed(1);

  return (
    <Link
      href={`${localePath(locale, "/players")}?player=${card.player.id}`}
      className={cn(
        "group flex min-w-0 flex-col items-center justify-between rounded-2xl px-1.5 pt-2.5 pb-2 text-center transition-transform hover:-translate-y-0.5 sm:p-3",
        surfaceClass
      )}
    >
      {/* Zone 1: Clean Icon-Free Role Header */}
      <span
        className={cn(
          "block w-full text-center text-[length:var(--text-live-trio-title)] leading-tight font-extrabold whitespace-nowrap sm:text-xs",
          titleColorClass
        )}
      >
        {title}
      </span>

      {/* Zone 2: Studio Cutout Portrait Stage + Full Unclipped Player Name */}
      <div className="mt-2 flex w-full min-w-0 flex-col items-center">
        <div className="live-trio-portrait-stage relative flex size-[var(--live-trio-avatar-mobile)] items-end justify-center overflow-hidden rounded-xl sm:size-[var(--live-trio-avatar-sm)]">
          <PlayerImage
            code={card.player.code}
            alt={fullName}
            size={110}
            className="planner-portrait-zoom size-full object-contain object-top drop-shadow-xs"
          />
          <TeamBadge
            code={card.player.teamCode}
            shortName={card.player.teamShort}
            className="absolute start-0.5 bottom-0.5 z-10 size-4 rounded-full bg-white p-0.5 shadow-xs sm:start-1 sm:bottom-1 sm:size-4.5"
          />
          {card.userMultiplier >= 2 && role !== "crusher" ? (
            <span
              dir="ltr"
              className={cn(
                "absolute end-0.5 top-0.5 z-10 inline-flex h-4 min-w-4 items-center justify-center rounded-full border px-1 font-heading text-[length:var(--text-badge-micro)] leading-none font-black shadow-2xs sm:end-1 sm:top-1",
                card.userMultiplier === 3
                  ? "border-pitch bg-pitch text-navy-deep"
                  : "border-gold bg-navy text-gold"
              )}
            >
              {card.userMultiplier === 3
                ? copy.tripleCapShort
                : pitchCopy.captainShort}
            </span>
          ) : null}
        </div>

        <p
          dir="ltr"
          className={cn(
            "mt-1.5 w-full text-center font-sans leading-tight font-extrabold text-navy",
            nameClass
          )}
        >
          {fullName}
        </p>
      </div>

      {/* Zone 3: Structured 2-Column Divided Data Strip (Pts | EO) */}
      <div className="mt-2 grid w-full grid-cols-2 rounded-lg border border-slate-200/80 bg-slate-50/85 py-1 tabular-nums sm:py-1.5">
        <div className="flex min-w-0 flex-col items-center justify-center px-1">
          <span className="text-[length:var(--text-live-trio-stat-label)] leading-none font-bold text-slate-500 sm:text-[length:var(--text-live-micro)]">
            {copy.trioStatPts}
          </span>
          <span
            dir="ltr"
            className="mt-0.5 font-heading text-[length:var(--text-live-trio-stat-val)] leading-none font-black text-navy sm:text-sm"
          >
            {shownPts}
          </span>
        </div>
        <div className="flex min-w-0 flex-col items-center justify-center border-s border-slate-200/80 px-1">
          <span className="text-[length:var(--text-live-trio-stat-label)] leading-none font-bold text-slate-500 sm:text-[length:var(--text-live-micro)]">
            {copy.trioStatEo}
          </span>
          <span
            dir="ltr"
            className="mt-0.5 font-heading text-[length:var(--text-live-trio-stat-val)] leading-none font-black text-navy sm:text-sm"
          >
            {Math.round(card.eoPercent)}%
          </span>
        </div>
      </div>

      {/* Zone 4: Unified Rank Swing Footer Capsule (Matches Pitch 1:1) */}
      <div className="mt-1.5 w-full">
        {compactRank ? (
          <div
            dir="ltr"
            className={cn(
              "flex w-full items-center justify-center rounded-lg px-1 py-1 font-heading text-[length:var(--text-live-sub)] leading-none font-black whitespace-nowrap tabular-nums shadow-2xs sm:py-1.5 sm:text-xs",
              isRankUp ? "live-pitch-impact-up" : "live-pitch-impact-down"
            )}
          >
            <span>{isRankUp ? `▲ +${compactRank}` : `▼ -${compactRank}`}</span>
          </div>
        ) : (
          <div
            dir="ltr"
            className="flex w-full items-center justify-center rounded-lg bg-slate-100 px-1 py-1 font-heading text-[length:var(--text-live-sub)] leading-none font-extrabold text-slate-700 tabular-nums sm:py-1.5 sm:text-xs"
          >
            {signedNetPts}
          </div>
        )}
      </div>
    </Link>
  );
}

export const LiveSpotlightTrio = memo(function LiveSpotlightTrio({
  triplet,
  locale,
}: {
  triplet: SpotlightTripletData;
  locale: Locale;
}) {
  const dict = getDictionary(locale);
  const copy = dict.live;
  const pitchCopy = dict.home.pitch;

  return (
    <section className="grid grid-cols-3 gap-1.5 sm:gap-3">
      <TrioBroadcastCard
        role="hero"
        title={copy.trioHeroTitle}
        emptyText={copy.trioEmptyHero}
        card={triplet.star}
        locale={locale}
        copy={copy}
        pitchCopy={pitchCopy}
      />
      <TrioBroadcastCard
        role="letdown"
        title={copy.trioLetdownTitle}
        emptyText={copy.trioEmptyLetdown}
        card={triplet.flop}
        locale={locale}
        copy={copy}
        pitchCopy={pitchCopy}
      />
      <TrioBroadcastCard
        role="crusher"
        title={copy.trioCrusherTitle}
        emptyText={copy.trioEmptyCrusher}
        card={triplet.killer}
        locale={locale}
        copy={copy}
        pitchCopy={pitchCopy}
      />
    </section>
  );
});
