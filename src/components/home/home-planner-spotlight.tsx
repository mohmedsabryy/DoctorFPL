"use client";

import Link from "next/link";
import {
  ArrowRight,
  Bot,
  ClipboardList,
  Crown,
  Layers,
  ScanSearch,
  Sparkles,
  Zap,
} from "lucide-react";
import { FdrChip } from "@/components/fdr/fdr-chip";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type {
  HomePlannerCardConfig,
  HomePlannerHighlightPlayer,
} from "@/lib/homepage-config";

function MiniPitchNode({
  player,
  locale,
  isCaptain,
  captainMark,
  xptsUnit,
}: {
  player: HomePlannerHighlightPlayer;
  locale: Locale;
  isCaptain: boolean;
  captainMark: string;
  xptsUnit: string;
}) {
  const name =
    locale === "ar" ? (player.webNameAr ?? player.webName) : player.webName;

  return (
    <div className="flex flex-col items-center text-center">
      <div className="relative">
        <PlayerImage
          code={player.code}
          alt=""
          size={110}
          className="size-11 rounded-full bg-navy-deep/70 object-cover ring-2 ring-white/35 shadow-md sm:size-12"
        />
        {isCaptain ? (
          <span className="absolute -top-1 -end-1 inline-flex size-5 items-center justify-center rounded-full bg-gold font-heading text-micro font-extrabold text-navy-deep ring-2 ring-navy-deep">
            {captainMark}
          </span>
        ) : null}
      </div>
      <div className="mt-1 max-w-20 rounded-md bg-navy-deep/90 px-1.5 py-0.5 shadow-xs">
        <p className="truncate text-micro font-extrabold text-white">{name}</p>
        <p
          dir="ltr"
          className="text-micro font-extrabold tabular-nums text-pitch"
        >
          {format(xptsUnit, { xpts: player.gwXpts.toFixed(1) })}
        </p>
      </div>
    </div>
  );
}

export function HomePlannerSpotlight({
  locale,
  config,
  captain,
  differential,
  topXi,
  targetGwId,
}: {
  locale: Locale;
  config: HomePlannerCardConfig;
  captain: HomePlannerHighlightPlayer | null;
  differential: HomePlannerHighlightPlayer | null;
  topXi: HomePlannerHighlightPlayer[];
  targetGwId: number | null;
}) {
  const dict = getDictionary(locale);
  const copy = dict.home.v2;
  const playersCopy = dict.players;

  const badgeText =
    (locale === "ar" ? config.badgeAr : config.badgeEn) || copy.plannerBadge;

  const gks = topXi.filter((p) => p.positionId === 1).slice(0, 1);
  const defs = topXi.filter((p) => p.positionId === 2).slice(0, 3);
  const mids = topXi.filter((p) => p.positionId === 3).slice(0, 3);
  const fwds = topXi.filter((p) => p.positionId === 4).slice(0, 2);

  const difficultyLabel = (level: number) =>
    format(playersCopy.fixtures.difficulty, { level });

  return (
    <section
      aria-labelledby="home-planner-heading"
      className="home-section-enter"
    >
      <div className="home-planner-surface relative overflow-hidden rounded-3xl p-5 text-white sm:p-7 lg:p-8">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-center">
          {/* Left/Start Content Column: Planner & Doctor Suggest Value Prop + Top Signals */}
          <div className="flex flex-col justify-between gap-5 lg:col-span-6">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-pitch/35 bg-pitch/15 px-3 py-1 text-xs font-extrabold text-pitch">
                  <Sparkles aria-hidden="true" className="size-3.5" />
                  <span>{badgeText}</span>
                </span>
                {targetGwId ? (
                  <span className="rounded-full border border-white/15 bg-white/8 px-2.5 py-1 text-xs font-bold text-white/85">
                    {format(copy.gwBadgeShort, { gw: targetGwId })}
                  </span>
                ) : null}
              </div>

              <h2
                id="home-planner-heading"
                className="mt-3.5 font-heading text-2xl font-extrabold tracking-tight text-white sm:text-3xl"
              >
                {copy.plannerTitle}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-white/75">
                {copy.plannerSubtitle}
              </p>

              {/* 3 Compact Capability Pills */}
              <div className="mt-4 flex flex-wrap gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-xl border border-white/12 bg-white/7 px-3 py-1.5 text-xs font-bold text-white/90">
                  <ScanSearch aria-hidden="true" className="size-3.5 text-pitch" />
                  <span>{copy.plannerPillXray}</span>
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-xl border border-white/12 bg-white/7 px-3 py-1.5 text-xs font-bold text-white/90">
                  <Layers aria-hidden="true" className="size-3.5 text-sky-bright" />
                  <span>{copy.plannerPillHorizon}</span>
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-xl border border-white/12 bg-white/7 px-3 py-1.5 text-xs font-bold text-white/90">
                  <ClipboardList aria-hidden="true" className="size-3.5 text-gold" />
                  <span>{copy.plannerPillChips}</span>
                </span>
              </div>
            </div>

            {/* Live Doctor Signals: Top Captain xPts & Top Differential */}
            {captain || differential ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {captain ? (
                  <Link
                    href={localePath(locale, `/planner`)}
                    className="group flex items-center justify-between gap-3 rounded-2xl border border-gold/25 bg-white/7 p-3 transition-colors hover:border-gold/55 hover:bg-white/10"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <PlayerImage
                        code={captain.code}
                        alt=""
                        size={110}
                        className="size-11 shrink-0 rounded-xl bg-navy-deep/80 ring-1 ring-gold/40"
                      />
                      <div className="min-w-0">
                        <span className="inline-flex items-center gap-1 text-micro font-extrabold text-gold uppercase">
                          <Crown aria-hidden="true" className="size-3" />
                          <span>{copy.plannerCaptainLabel}</span>
                        </span>
                        <p className="truncate text-sm font-extrabold text-white">
                          {locale === "ar"
                            ? (captain.webNameAr ?? captain.webName)
                            : captain.webName}
                        </p>
                        <div className="mt-0.5 flex items-center gap-1.5 text-micro text-white/70">
                          <TeamBadge
                            code={captain.teamCode}
                            shortName={captain.teamShort}
                            className="size-3.5"
                          />
                          {captain.nextOpponentShort ? (
                            <FdrChip
                              opponent={captain.nextOpponentShort}
                              suffix={captain.nextOpponentVenue ?? "H"} // i18n-exempt: FPL venue code
                              difficulty={captain.nextDifficulty}
                              label={difficultyLabel(
                                captain.nextDifficulty ?? 3
                              )}
                              className="px-1.5 py-0 text-micro"
                            />
                          ) : null}
                        </div>
                      </div>
                    </div>
                    <div className="shrink-0 text-end">
                      <span
                        dir="ltr"
                        className="block font-heading text-lg font-extrabold tabular-nums text-pitch"
                      >
                        {captain.gwXpts.toFixed(1)}
                      </span>
                      <span className="block text-micro font-bold text-white/60">
                        {copy.xptsShortLabel}
                      </span>
                    </div>
                  </Link>
                ) : null}

                {differential ? (
                  <Link
                    href={localePath(locale, `/planner`)}
                    className="group flex items-center justify-between gap-3 rounded-2xl border border-sky/25 bg-white/7 p-3 transition-colors hover:border-sky/55 hover:bg-white/10"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <PlayerImage
                        code={differential.code}
                        alt=""
                        size={110}
                        className="size-11 shrink-0 rounded-xl bg-navy-deep/80 ring-1 ring-sky/40"
                      />
                      <div className="min-w-0">
                        <span className="inline-flex items-center gap-1 text-micro font-extrabold text-sky-bright uppercase">
                          <Zap aria-hidden="true" className="size-3" />
                          <span>{copy.plannerDiffLabel}</span>
                        </span>
                        <p className="truncate text-sm font-extrabold text-white">
                          {locale === "ar"
                            ? (differential.webNameAr ?? differential.webName)
                            : differential.webName}
                        </p>
                        <div className="mt-0.5 flex items-center gap-1.5 text-micro text-white/70">
                          <TeamBadge
                            code={differential.teamCode}
                            shortName={differential.teamShort}
                            className="size-3.5"
                          />
                          <span dir="ltr" className="font-bold tabular-nums">
                            {differential.selectedByPercent.toFixed(1)}%
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className="shrink-0 text-end">
                      <span
                        dir="ltr"
                        className="block font-heading text-lg font-extrabold tabular-nums text-sky-bright"
                      >
                        {differential.gwXpts.toFixed(1)}
                      </span>
                      <span className="block text-micro font-bold text-white/60">
                        {copy.xptsShortLabel}
                      </span>
                    </div>
                  </Link>
                ) : null}
              </div>
            ) : null}

            {/* Primary & Secondary Tactile CTAs */}
            <div className="flex flex-wrap items-center gap-3">
              <Link
                href={localePath(locale, "/planner")}
                className="btn-tactile-pitch inline-flex min-h-11 items-center gap-2 rounded-xl px-5 text-sm font-extrabold"
              >
                <ClipboardList aria-hidden="true" className="size-4" />
                <span>{copy.plannerPrimaryCta}</span>
                <ArrowRight
                  aria-hidden="true"
                  className="size-4 rtl:rotate-180"
                />
              </Link>

              <Link
                href={localePath(locale, "/ask")}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 text-sm font-bold text-white transition-colors hover:bg-white/18"
              >
                <Bot aria-hidden="true" className="size-4 text-sky-bright" />
                <span>{copy.plannerAskCta}</span>
              </Link>
            </div>
          </div>

          {/* Right/End Visual Column: Interactive Tactical Pitch Showcase */}
          <div className="lg:col-span-6">
            <Link
              href={localePath(locale, "/planner")}
              className="home-mini-pitch-turf group relative block overflow-hidden rounded-2xl p-4 sm:p-5"
            >
              {/* Pitch SVG Markings */}
              <svg
                aria-hidden="true"
                viewBox="0 0 400 280"
                className="pointer-events-none absolute inset-0 size-full opacity-25"
                fill="none"
              >
                <rect
                  x="14"
                  y="14"
                  width="372"
                  height="252"
                  rx="10"
                  stroke="currentColor"
                  strokeWidth="1.5"
                />
                <line
                  x1="14"
                  y1="140"
                  x2="386"
                  y2="140"
                  stroke="currentColor"
                  strokeWidth="1.5"
                />
                <circle
                  cx="200"
                  cy="140"
                  r="38"
                  stroke="currentColor"
                  strokeWidth="1.5"
                />
                <rect
                  x="118"
                  y="14"
                  width="164"
                  height="46"
                  stroke="currentColor"
                  strokeWidth="1.5"
                />
                <rect
                  x="118"
                  y="220"
                  width="164"
                  height="46"
                  stroke="currentColor"
                  strokeWidth="1.5"
                />
              </svg>

              {/* Top Pitch Label */}
              <div className="relative z-10 mb-3 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-navy-deep/80 px-2.5 py-1 text-micro font-extrabold text-pitch backdrop-blur-xs">
                  <Sparkles aria-hidden="true" className="size-3" />
                  <span>{copy.plannerPitchHeader}</span>
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-navy-deep/75 px-2.5 py-1 text-micro font-bold text-white/90 transition-colors group-hover:bg-pitch group-hover:text-navy-deep">
                  <span>{copy.plannerPitchAction}</span>
                  <ArrowRight
                    aria-hidden="true"
                    className="size-3 rtl:rotate-180"
                  />
                </span>
              </div>

              {/* 4 Tactical Rows (GK / DEF / MID / FWD) */}
              <div className="relative z-10 flex flex-col gap-3 py-1">
                {gks.length > 0 ? (
                  <div className="flex items-center justify-center">
                    {gks.map((p) => (
                      <MiniPitchNode
                        key={p.id}
                        player={p}
                        locale={locale}
                        isCaptain={captain?.id === p.id}
                        captainMark={copy.captainLetter}
                        xptsUnit={copy.xptsValueUnit}
                      />
                    ))}
                  </div>
                ) : null}

                {defs.length > 0 ? (
                  <div className="grid grid-cols-3 gap-2">
                    {defs.map((p) => (
                      <MiniPitchNode
                        key={p.id}
                        player={p}
                        locale={locale}
                        isCaptain={captain?.id === p.id}
                        captainMark={copy.captainLetter}
                        xptsUnit={copy.xptsValueUnit}
                      />
                    ))}
                  </div>
                ) : null}

                {mids.length > 0 ? (
                  <div className="grid grid-cols-3 gap-2">
                    {mids.map((p) => (
                      <MiniPitchNode
                        key={p.id}
                        player={p}
                        locale={locale}
                        isCaptain={captain?.id === p.id}
                        captainMark={copy.captainLetter}
                        xptsUnit={copy.xptsValueUnit}
                      />
                    ))}
                  </div>
                ) : null}

                {fwds.length > 0 ? (
                  <div className="flex items-center justify-center gap-8 sm:gap-12">
                    {fwds.map((p) => (
                      <MiniPitchNode
                        key={p.id}
                        player={p}
                        locale={locale}
                        isCaptain={captain?.id === p.id}
                        captainMark={copy.captainLetter}
                        xptsUnit={copy.xptsValueUnit}
                      />
                    ))}
                  </div>
                ) : null}
              </div>
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
