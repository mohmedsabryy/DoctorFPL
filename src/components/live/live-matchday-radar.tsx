"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronDown, Compass, Radar } from "lucide-react";
import { LocalTime } from "@/components/local-time";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary, type Dictionary } from "@/i18n/dictionaries";
import type { EdgeRadarItem, MatchdayStakeCard } from "@/lib/live-scoring";
import { cn } from "@/lib/utils";

function formatRadarLine(item: EdgeRadarItem, copy: Dictionary["live"]): string {
  switch (item.kind) {
    case "defcon_imminent":
      return format(copy.radarDefconImminent, {
        gap: item.gapValue,
        pts: item.bonusPoints,
        cur: item.currentValue,
        target: item.targetValue,
      });
    case "saves_imminent":
      return format(copy.radarSavesImminent, {
        pts: item.bonusPoints,
        cur: item.currentValue,
        target: item.targetValue,
      });
    case "bps_chasing":
      return format(copy.radarBpsChasing, { gap: item.gapValue });
    case "bps_fragile":
      return format(copy.radarBpsFragile, {
        pts: item.bonusPoints,
        gap: item.gapValue,
      });
    case "mins_60_imminent":
      return format(copy.radarMins60Imminent, { gap: item.gapValue });
    case "defcon_earned":
      return format(copy.radarDefconEarned, {
        pts: item.bonusPoints,
        cur: item.currentValue,
        target: item.targetValue,
      });
    case "defcon_narrow_miss":
      return format(copy.radarDefconMiss, {
        cur: item.currentValue,
        target: item.targetValue,
        gap: item.gapValue,
      });
    case "bonus_earned":
      return format(copy.radarBonusEarned, {
        pts: item.bonusPoints,
        cur: item.currentValue,
      });
    case "bps_narrow_miss":
      return format(copy.radarBpsMiss, {
        gap: item.gapValue,
        cur: item.currentValue,
      });
    case "saves_earned":
      return format(copy.radarSavesEarned, {
        pts: item.bonusPoints,
        cur: item.currentValue,
      });
  }
}

function StakeMatchCard({
  card,
  locale,
  copy,
}: {
  card: MatchdayStakeCard;
  locale: Locale;
  copy: Dictionary["live"];
}) {
  const isLive = card.started && !card.finished;
  const swingText =
    card.netMatchSwing > 0
      ? `+${card.netMatchSwing.toFixed(1)}`
      : card.netMatchSwing.toFixed(1);

  const homeCsText =
    card.homeCsSwing > 0
      ? `+${card.homeCsSwing.toFixed(1)}`
      : card.homeCsSwing.toFixed(1);
  const awayCsText =
    card.awayCsSwing > 0
      ? `+${card.awayCsSwing.toFixed(1)}`
      : card.awayCsSwing.toFixed(1);

  return (
    <div
      className={cn(
        "rounded-2xl border bg-white p-3 shadow-2xs transition-colors",
        isLive ? "border-pitch/60 ring-1 ring-pitch/30" : "border-slate-200/90"
      )}
    >
      {/* Top Scoreline + Net Match Swing */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
        <div
          dir="ltr"
          className="flex min-w-0 items-center gap-2 text-xs font-extrabold text-navy tabular-nums"
        >
          <span className="inline-flex items-center gap-1">
            <TeamBadge
              code={card.homeCode}
              shortName={card.homeShort}
              className="size-4 shrink-0"
            />
            <span>{card.homeShort}</span>
          </span>

          {card.started ? (
            <span
              className={cn(
                "rounded-md px-2 py-0.5 text-xs font-black",
                isLive ? "bg-pitch text-navy-deep" : "bg-slate-100 text-navy"
              )}
            >
              {card.homeScore ?? 0} - {card.awayScore ?? 0}
            </span>
          ) : card.kickoffTime ? (
            <LocalTime
              iso={card.kickoffTime}
              locale={locale}
              variant="time"
              className="rounded-md bg-slate-100 px-1.5 py-0.5 text-micro font-bold text-slate-600"
            />
          ) : null}

          <span className="inline-flex items-center gap-1">
            <span>{card.awayShort}</span>
            <TeamBadge
              code={card.awayCode}
              shortName={card.awayShort}
              className="size-4 shrink-0"
            />
          </span>
        </div>

        {/* Net Swing or Clean Sheet Stake */}
        {card.started ? (
          <span
            dir="ltr"
            className={cn(
              "shrink-0 rounded-lg px-2 py-0.5 text-micro font-extrabold tabular-nums",
              card.netMatchSwing > 0.1
                ? "live-arrow-up-light"
                : card.netMatchSwing < -0.1
                  ? "live-arrow-down-light"
                  : "bg-slate-100 text-slate-600"
            )}
          >
            {swingText}
          </span>
        ) : (
          <div
            dir="ltr"
            className="flex items-center gap-1 text-[length:var(--text-badge-micro)] font-bold text-slate-600 tabular-nums"
          >
            <span>
              {format(copy.stakesCsLabel, {
                club: card.homeShort,
                pts: homeCsText,
              })}
            </span>
            <span>·</span>
            <span>
              {format(copy.stakesCsLabel, {
                club: card.awayShort,
                pts: awayCsText,
              })}
            </span>
          </div>
        )}
      </div>

      {/* Owned Starters vs Rival Threats */}
      <div className="mt-2 space-y-1.5 text-micro">
        <div className="flex flex-wrap items-center gap-1">
          <span className="font-bold text-pitch-strong">
            {copy.stakesYoursLabel}
          </span>
          {card.ownedActive.length === 0 ? (
            <span className="text-muted-foreground">{copy.stakesNoneOwned}</span>
          ) : (
            card.ownedActive.map((item) => (
              <span
                key={item.player.id}
                dir="ltr"
                className="inline-flex items-center gap-1 rounded-md bg-pitch-soft px-1.5 py-0.5 font-bold text-navy tabular-nums"
              >
                <span>{item.player.webName}</span>
                {item.multiplier >= 2 ? (
                  <span className="text-pitch-strong">{item.multiplier}×</span>
                ) : null}
                {card.started ? (
                  <span className="text-slate-600">({item.livePoints})</span>
                ) : null}
              </span>
            ))
          )}
        </div>

        {card.rivalThreats.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1">
            <span className="font-bold text-danger">
              {copy.stakesRivalsLabel}
            </span>
            {card.rivalThreats.map((item) => (
              <span
                key={item.player.id}
                dir="ltr"
                className="inline-flex items-center gap-1 rounded-md bg-danger/8 px-1.5 py-0.5 font-semibold text-slate-700 tabular-nums"
              >
                <span>{item.player.webName}</span>
                <span className="text-danger">{Math.round(item.eoPercent)}%</span>
                {card.started && item.livePoints > 0 ? (
                  <span className="font-bold text-navy">({item.livePoints})</span>
                ) : null}
              </span>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function LiveMatchdayRadar({
  edgeRadar,
  matchdayStakes,
  locale,
}: {
  edgeRadar: readonly EdgeRadarItem[];
  matchdayStakes: readonly MatchdayStakeCard[];
  locale: Locale;
}) {
  const copy = getDictionary(locale).live;
  const [showAllMatches, setShowAllMatches] = useState(false);

  const visibleMatches = showAllMatches
    ? matchdayStakes
    : matchdayStakes.slice(0, 4);

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {/* Card 1: One-Action Away & Bonus Radar */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="flex items-start gap-2.5 border-b border-slate-100 bg-navy-deep px-4 py-3 text-white">
          <Radar aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-pitch" />
          <div className="min-w-0">
            <h2 className="text-xs font-extrabold text-white sm:text-sm">
              {copy.radarSectionTitle}
            </h2>
            <p className="mt-0.5 text-micro text-white/70">
              {copy.radarSectionSub}
            </p>
          </div>
        </div>

        {edgeRadar.length === 0 ? (
          <p className="px-4 py-8 text-center text-xs font-medium text-muted-foreground">
            {copy.radarEmpty}
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {edgeRadar.map((item) => (
              <Link
                key={item.id}
                href={`${localePath(locale, "/players")}?player=${item.player.id}`}
                className="flex items-center justify-between gap-3 px-3.5 py-2.5 transition-colors hover:bg-slate-50"
              >
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <div className="relative flex size-[var(--live-eo-avatar)] shrink-0 items-end justify-center overflow-hidden rounded-full border border-slate-200 bg-slate-100">
                    <PlayerImage
                      code={item.player.code}
                      alt={item.player.webName}
                      size={110}
                      className="size-full object-contain object-bottom"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <TeamBadge
                        code={item.player.teamCode}
                        shortName={item.player.teamShort}
                        className="size-3.5 shrink-0"
                      />
                      <span
                        dir="ltr"
                        className="text-[length:var(--text-live-player-name)] font-extrabold text-navy sm:text-xs"
                      >
                        {item.player.webName}
                      </span>
                      {item.multiplier >= 2 ? (
                        <span
                          dir="ltr"
                          className="rounded bg-navy px-1 py-0.5 text-[length:var(--text-badge-micro)] font-black text-pitch"
                        >
                          {item.multiplier}×
                        </span>
                      ) : null}
                      {item.isLiveUrgent ? (
                        <span className="rounded-full bg-pitch px-1.5 py-0.5 text-[length:var(--text-badge-micro)] font-black text-navy-deep">
                          {copy.radarLivePill}
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-0.5 text-micro font-medium text-slate-600">
                      {formatRadarLine(item, copy)}
                    </p>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className={cn(
                          "h-full rounded-full transition-all",
                          item.tone === "positive"
                            ? "bg-pitch"
                            : item.tone === "imminent"
                              ? "bg-sky-bright"
                              : "bg-slate-400"
                        )}
                        style={{ width: `${item.progressPercent}%` }}
                      />
                    </div>
                  </div>
                </div>

                <span
                  dir="ltr"
                  className={cn(
                    "shrink-0 rounded-lg px-2 py-1 text-micro font-extrabold tabular-nums",
                    item.tone === "positive"
                      ? "live-arrow-up-light"
                      : item.tone === "imminent"
                        ? "bg-sky-soft text-sky-strong"
                        : "bg-slate-100 text-slate-600"
                  )}
                >
                  {item.tone === "positive"
                    ? `+${item.bonusPoints}`
                    : `${item.currentValue}/${item.targetValue}`}
                </span>
              </Link>
            ))}
          </div>
        )}
      </section>

      {/* Card 2: Matchday Stakes Compass */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="flex items-start gap-2.5 border-b border-slate-100 bg-slate-50 px-4 py-3">
          <Compass
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0 text-navy"
          />
          <div className="min-w-0">
            <h2 className="text-xs font-extrabold text-navy sm:text-sm">
              {copy.stakesSectionTitle}
            </h2>
            <p className="mt-0.5 text-micro text-slate-600">
              {copy.stakesSectionSub}
            </p>
          </div>
        </div>

        <div className="space-y-2.5 p-3">
          {visibleMatches.map((card) => (
            <StakeMatchCard
              key={card.fixtureId}
              card={card}
              locale={locale}
              copy={copy}
            />
          ))}

          {matchdayStakes.length > 4 ? (
            <button
              type="button"
              onClick={() => setShowAllMatches((prev) => !prev)}
              className="flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-navy transition-colors hover:bg-slate-100"
            >
              <span>
                {showAllMatches
                  ? copy.stakesShowLessBtn
                  : format(copy.stakesShowAllBtn, {
                      count: matchdayStakes.length,
                    })}
              </span>
              <ChevronDown
                aria-hidden="true"
                className={cn(
                  "size-3.5 transition-transform",
                  showAllMatches && "rotate-180"
                )}
              />
            </button>
          ) : null}
        </div>
      </section>
    </div>
  );
}
