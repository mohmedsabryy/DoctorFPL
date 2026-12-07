"use client";

import Link from "next/link";
import { Crown, Flame, TrendingDown } from "lucide-react";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary, type Dictionary } from "@/i18n/dictionaries";
import type { SpotlightImpactCard } from "@/lib/live-scoring";
import { formatPitchDisplayName } from "@/lib/pitch-squad";
import { cn } from "@/lib/utils";
import { formatPointsText, splitCompactRankParts } from "./live-format";

export type SpotlightTripletData = {
  star: SpotlightImpactCard | null;
  flop: SpotlightImpactCard | null;
  killer: SpotlightImpactCard | null;
};

function SmallChevron({ up }: { up: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 12 12"
      fill="none"
      className="size-2.5 shrink-0"
    >
      {up ? (
        <polygon
          points="2,8.2 3.4,9.6 6,7 8.6,9.6 10,8.2 6,4.2"
          className="fill-current"
        />
      ) : (
        <polygon
          points="2,3.8 3.4,2.4 6,5 8.6,2.4 10,3.8 6,7.8"
          className="fill-current"
        />
      )}
    </svg>
  );
}

function TrioPedestalCard({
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

  const Icon =
    role === "hero" ? Crown : role === "letdown" ? TrendingDown : Flame;

  if (!card) {
    return (
      <div
        className={cn(
          "flex flex-col items-center justify-between rounded-2xl p-2.5 text-center sm:p-3",
          surfaceClass
        )}
      >
        <div
          className={cn(
            "inline-flex items-center justify-center gap-1 text-[length:var(--text-live-trio-title)] font-extrabold sm:text-xs",
            titleColorClass
          )}
        >
          <Icon aria-hidden="true" className="size-3 shrink-0" />
          <span className="truncate">{title}</span>
        </div>
        <p className="my-6 text-[length:var(--text-live-micro)] font-semibold text-slate-500">
          {emptyText}
        </p>
      </div>
    );
  }

  const { label: displayName, sizeTier } = formatPitchDisplayName(
    card.player.webName,
    "en"
  );
  const nameClass =
    sizeTier === "normal"
      ? "text-xs sm:text-sm"
      : sizeTier === "medium"
        ? "text-[length:var(--text-live-sub)] sm:text-xs"
        : "text-[length:var(--text-live-micro)] sm:text-xs";

  const shownPts =
    role === "crusher" || card.userMultiplier <= 1
      ? card.rawPoints
      : card.multipliedPoints;

  const hasRankSwing = Math.abs(card.ranksSwung) >= 200;
  const isRankUp = card.ranksSwung > 0;
  const rankParts = splitCompactRankParts(card.ranksSwung, copy);

  const signedNetPts =
    card.netImpactPoints > 0
      ? `+${card.netImpactPoints.toFixed(1)}`
      : card.netImpactPoints.toFixed(1);

  return (
    <Link
      href={`${localePath(locale, "/players")}?player=${card.player.id}`}
      className={cn(
        "group flex min-w-0 flex-col items-center justify-between rounded-2xl p-2 text-center transition-transform hover:-translate-y-0.5 sm:p-3",
        surfaceClass
      )}
    >
      {/* Top Role Title */}
      <div
        className={cn(
          "inline-flex max-w-full items-center justify-center gap-1 text-[length:var(--text-live-trio-title)] leading-tight font-extrabold sm:text-xs",
          titleColorClass
        )}
      >
        <Icon aria-hidden="true" className="size-3 shrink-0 sm:size-3.5" />
        <span className="truncate">{title}</span>
      </div>

      {/* HD Player Portrait Pedestal + Club Crest + Captain Armband */}
      <div className="relative mx-auto mt-2 flex size-[var(--live-trio-avatar-mobile)] items-end justify-center overflow-hidden rounded-2xl bg-navy-deep shadow-xs ring-1 ring-navy/10 sm:size-[var(--live-trio-avatar-sm)]">
        <PlayerImage
          code={card.player.code}
          alt={card.player.webName}
          size={110}
          className="planner-portrait-zoom size-full object-contain object-top drop-shadow-sm"
        />
        <TeamBadge
          code={card.player.teamCode}
          shortName={card.player.teamShort}
          className="absolute start-1 bottom-1 z-10 size-4 rounded-full bg-white/95 p-0.5 shadow-2xs sm:size-4.5"
        />
        {card.userMultiplier >= 2 && role !== "crusher" ? (
          <span
            dir="ltr"
            className={cn(
              "absolute end-1 top-1 z-10 inline-flex h-4 min-w-4 items-center justify-center rounded-full border px-1 font-heading text-[length:var(--text-badge-micro)] leading-none font-black shadow-2xs",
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

      {/* Un-Truncated Player Name + Points & EO Context */}
      <div className="mt-1.5 w-full min-w-0 space-y-0.5">
        <p
          dir="ltr"
          className={cn(
            "truncate font-sans leading-tight font-extrabold text-navy",
            nameClass
          )}
        >
          {displayName}
        </p>

        <p className="flex flex-wrap items-center justify-center gap-1 text-[length:var(--text-live-trio-sub)] leading-tight font-bold text-slate-600 tabular-nums sm:text-[length:var(--text-live-sub)]">
          <span className="font-extrabold text-navy">
            {formatPointsText(shownPts, copy)}
          </span>
          <span className="text-slate-300">·</span>
          <span>
            {format(copy.trioEoShort, { eo: Math.round(card.eoPercent) })}
          </span>
        </p>
      </div>

      {/* Bottom Hero Rank Places Capsule */}
      <div className="mt-2 w-full">
        {hasRankSwing ? (
          <div
            className={cn(
              "flex w-full items-center justify-center gap-1 rounded-xl px-1.5 py-1 text-[length:var(--text-live-sub)] leading-none font-black tabular-nums shadow-2xs sm:py-1.5 sm:text-xs",
              isRankUp ? "live-pitch-impact-up" : "live-pitch-impact-down"
            )}
          >
            <SmallChevron up={isRankUp} />
            <span dir="ltr" className="inline-block">
              {isRankUp ? `+${rankParts.numStr}` : `-${rankParts.numStr}`}
            </span>
            {rankParts.unitStr ? <span>{rankParts.unitStr}</span> : null}
          </div>
        ) : (
          <div
            dir="ltr"
            className="flex w-full items-center justify-center rounded-xl bg-slate-100 px-1.5 py-1 text-[length:var(--text-live-sub)] leading-none font-extrabold text-slate-700 tabular-nums sm:py-1.5 sm:text-xs"
          >
            {signedNetPts}
          </div>
        )}
      </div>
    </Link>
  );
}

export function LiveSpotlightTrio({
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
    <section className="grid grid-cols-3 gap-2 sm:gap-3">
      <TrioPedestalCard
        role="hero"
        title={copy.trioHeroTitle}
        emptyText={copy.trioEmptyHero}
        card={triplet.star}
        locale={locale}
        copy={copy}
        pitchCopy={pitchCopy}
      />
      <TrioPedestalCard
        role="letdown"
        title={copy.trioLetdownTitle}
        emptyText={copy.trioEmptyLetdown}
        card={triplet.flop}
        locale={locale}
        copy={copy}
        pitchCopy={pitchCopy}
      />
      <TrioPedestalCard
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
}
