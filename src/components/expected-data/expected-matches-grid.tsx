"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import type { Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { clubCompactName, clubDisplayName } from "@/lib/club-name";
import { SITE_TIME_ZONE } from "@/lib/datetime";
import type { ExpectedMatchCard } from "@/lib/expected-data-types";
import { cn } from "@/lib/utils";

function formatKickoff(iso: string | null, locale: Locale): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return "";
  try {
    return new Intl.DateTimeFormat(locale === "ar" ? "ar" : "en-GB", {
      weekday: "short",
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: SITE_TIME_ZONE,
      numberingSystem: "latn",
    }).format(date);
  } catch {
    return "";
  }
}

export function ExpectedMatchesGrid({
  matches,
  locale,
}: {
  matches: ReadonlyArray<ExpectedMatchCard>;
  locale: Locale;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.expectedData.matches;
  const [expandedId, setExpandedId] = useState<number | null>(null);

  if (matches.length === 0) {
    return (
      <div className="exp-surface-card rounded-2xl p-8 text-center text-sm text-muted-foreground">
        {copy.emptyGw}
      </div>
    );
  }

  return (
    <div className="exp-panel-enter grid grid-cols-1 gap-4 lg:grid-cols-2">
      {matches.map((match) => {
        const isOpen = expandedId === match.fixtureId;
        const hasScorers =
          match.topHomeScorers.length > 0 || match.topAwayScorers.length > 0;
        const kickoffLabel = formatKickoff(match.kickoffTime, locale);

        const homeName = clubDisplayName(match.homeTeam, locale, dictionary);
        const awayName = clubDisplayName(match.awayTeam, locale, dictionary);
        const homeCompact = clubCompactName(match.homeTeam, locale, dictionary);
        const awayCompact = clubCompactName(match.awayTeam, locale, dictionary);

        const xgTotal = Math.max(
          0.1,
          match.homeExpectedGoals + match.awayExpectedGoals
        );
        const homeXgShare = Math.round((match.homeExpectedGoals / xgTotal) * 100);
        const awayXgShare = 100 - homeXgShare;

        const homeCsPct = Math.round(match.homeCleanSheetProb * 100);
        const awayCsPct = Math.round(match.awayCleanSheetProb * 100);
        const csSum = Math.max(1, homeCsPct + awayCsPct);
        const homeCsShare = Math.round((homeCsPct / csSum) * 100);
        const awayCsShare = 100 - homeCsShare;

        const over25Pct = Math.round(match.over25Prob * 100);
        const bttsPct = Math.round(match.bttsProb * 100);

        return (
          <article
            key={match.fixtureId}
            className="exp-surface-card flex flex-col rounded-2xl p-4 sm:p-5"
          >
            {/* Kickoff Timestamp */}
            {kickoffLabel ? (
              <div className="text-center text-chip-gw font-semibold text-muted-foreground">
                {kickoffLabel}
              </div>
            ) : null}

            {/* Teams Header: Home (start) vs Away (end) */}
            <div className="mt-2.5 grid grid-cols-11 items-center gap-2">
              <div className="col-span-5 flex min-w-0 items-center gap-2">
                <TeamBadge
                  code={match.homeTeam.code}
                  shortName={match.homeTeam.shortName}
                  className="size-9 shrink-0"
                />
                <span className="font-sans text-sm font-bold leading-tight text-navy-deep sm:text-base">
                  {homeName}
                </span>
              </div>

              <div className="col-span-1 text-center font-sans text-xs font-extrabold text-slate-400">
                {"VS" /* i18n-exempt: universal fixture separator */}
              </div>

              <div className="col-span-5 flex min-w-0 flex-row-reverse items-center gap-2">
                <TeamBadge
                  code={match.awayTeam.code}
                  shortName={match.awayTeam.shortName}
                  className="size-9 shrink-0"
                />
                <span className="text-end font-sans text-sm font-bold leading-tight text-navy-deep sm:text-base">
                  {awayName}
                </span>
              </div>
            </div>

            {/* 3-Way Win / Draw / Loss Bar Using Actual Club Names */}
            <div className="mt-4">
              <div className="mb-1.5 grid grid-cols-3 items-center gap-1 font-sans text-chip-gw font-bold tabular-nums sm:text-xs">
                <span className="text-start text-navy">
                  <span className="sm:hidden">{homeCompact}</span>
                  <span className="hidden sm:inline">{homeName}</span>{" "}
                  {match.homeWinPct}%
                </span>
                <span className="text-center text-slate-500">
                  {copy.draw} {match.drawPct}%
                </span>
                <span className="text-end text-sky-strong">
                  <span className="sm:hidden">{awayCompact}</span>
                  <span className="hidden sm:inline">{awayName}</span>{" "}
                  {match.awayWinPct}%
                </span>
              </div>

              <div
                aria-label={`${match.homeWinPct}% / ${match.drawPct}% / ${match.awayWinPct}%`}
                className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-100"
              >
                <div
                  className="exp-seg-home h-full transition-all"
                  style={{ width: `${match.homeWinPct}%` }}
                />
                <div
                  className="exp-seg-draw h-full border-x border-white/85 transition-all"
                  style={{ width: `${match.drawPct}%` }}
                />
                <div
                  className="exp-seg-away h-full transition-all"
                  style={{ width: `${match.awayWinPct}%` }}
                />
              </div>
            </div>

            {/* Head-to-Head Stat Rows with Club Crests Directly Next to Each Value (100% RTL-Safe) */}
            <div className="mt-4 space-y-3 rounded-xl border border-border/70 bg-slate-50/75 p-3">
              {/* Row 1: Expected Goals (xG) */}
              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <TeamBadge
                      code={match.homeTeam.code}
                      shortName={match.homeTeam.shortName}
                      className="size-5 shrink-0"
                    />
                    <span className="font-sans text-sm font-black tabular-nums text-navy-deep">
                      {match.homeExpectedGoals.toFixed(2)}
                    </span>
                  </div>

                  <span className="font-sans text-xs font-bold text-muted-foreground">
                    {copy.expectedGoals}
                  </span>

                  <div className="flex items-center gap-1.5">
                    <span className="font-sans text-sm font-black tabular-nums text-sky-strong">
                      {match.awayExpectedGoals.toFixed(2)}
                    </span>
                    <TeamBadge
                      code={match.awayTeam.code}
                      shortName={match.awayTeam.shortName}
                      className="size-5 shrink-0"
                    />
                  </div>
                </div>

                <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80">
                  <div
                    className="exp-h2h-home-bar h-full border-e border-white"
                    style={{ width: `${homeXgShare}%` }}
                  />
                  <div
                    className="exp-h2h-away-bar h-full"
                    style={{ width: `${awayXgShare}%` }}
                  />
                </div>
              </div>

              {/* Row 2: Clean Sheet % */}
              <div className="border-t border-border/60 pt-2.5">
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <TeamBadge
                      code={match.homeTeam.code}
                      shortName={match.homeTeam.shortName}
                      className="size-5 shrink-0"
                    />
                    <span className="font-sans text-sm font-black tabular-nums text-pitch-strong">
                      {homeCsPct}%
                    </span>
                  </div>

                  <span className="text-chip-gw font-bold text-muted-foreground">
                    {copy.cleanSheet}
                  </span>

                  <div className="flex items-center gap-1.5">
                    <span className="font-sans text-sm font-black tabular-nums text-sky-strong">
                      {awayCsPct}%
                    </span>
                    <TeamBadge
                      code={match.awayTeam.code}
                      shortName={match.awayTeam.shortName}
                      className="size-5 shrink-0"
                    />
                  </div>
                </div>

                <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80">
                  <div
                    className="exp-h2h-cs-home h-full border-e border-white"
                    style={{ width: `${homeCsShare}%` }}
                  />
                  <div
                    className="exp-h2h-cs-away h-full"
                    style={{ width: `${awayCsShare}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Clean 2-Column Match Totals Strip (Over 2.5 Match Goals & BTTS) */}
            <div className="mt-3 grid grid-cols-2 gap-2.5">
              <div className="rounded-xl border border-border/70 bg-white px-3 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-muted-foreground">
                    {copy.over25}
                  </span>
                  <span className="font-sans text-sm font-black tabular-nums text-navy-deep">
                    {over25Pct}%
                  </span>
                </div>
                <div className="exp-mini-track mt-1.5">
                  <div
                    className="exp-bar-fill exp-bar-strong"
                    style={{ width: `${over25Pct}%` }}
                  />
                </div>
              </div>

              <div className="rounded-xl border border-border/70 bg-white px-3 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-muted-foreground">
                    {copy.btts}
                  </span>
                  <span className="font-sans text-sm font-black tabular-nums text-navy-deep">
                    {bttsPct}%
                  </span>
                </div>
                <div className="exp-mini-track mt-1.5">
                  <div
                    className="exp-bar-fill exp-bar-elite"
                    style={{ width: `${bttsPct}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Progressive Disclosure Toggle for Top Scorers (only when props exist) */}
            {hasScorers ? (
              <div className="mt-3 border-t border-border/60 pt-2.5">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() =>
                    setExpandedId((curr) =>
                      curr === match.fixtureId ? null : match.fixtureId
                    )
                  }
                  className="flex min-h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-slate-50 px-3 py-1.5 text-xs font-extrabold text-navy transition-colors hover:bg-slate-100"
                >
                  <span>
                    {isOpen ? copy.hideScorersToggle : copy.likelyScorersToggle}
                  </span>
                  <ChevronDown
                    aria-hidden="true"
                    className={cn(
                      "size-3.5 transition-transform duration-200",
                      isOpen && "rotate-180"
                    )}
                  />
                </button>

                <div
                  className="exp-accordion"
                  data-open={isOpen ? "true" : "false"}
                >
                  <div className="exp-accordion-inner">
                    <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {[
                        {
                          team: match.homeTeam,
                          list: match.topHomeScorers,
                        },
                        {
                          team: match.awayTeam,
                          list: match.topAwayScorers,
                        },
                      ].map((side) => (
                        <div key={side.team.id} className="space-y-1.5">
                          <div className="flex items-center gap-1.5 text-xs font-bold text-muted-foreground">
                            <TeamBadge
                              code={side.team.code}
                              shortName={side.team.shortName}
                              className="size-4.5"
                            />
                            <span className="font-sans font-bold">
                              {clubDisplayName(side.team, locale, dictionary)}
                            </span>
                          </div>
                          <ul className="space-y-1">
                            {side.list.map((sc) => (
                              <li
                                key={sc.playerId}
                                className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5"
                              >
                                <div className="flex min-w-0 items-center gap-2">
                                  <PlayerImage
                                    code={sc.code}
                                    alt=""
                                    size={40}
                                    className="size-6 rounded-full"
                                  />
                                  <span className="truncate font-sans text-xs font-bold text-navy-deep">
                                    {locale === "ar"
                                      ? sc.webNameAr || sc.webName
                                      : sc.webName}
                                  </span>
                                </div>
                                <span className="shrink-0 font-sans text-xs font-extrabold tabular-nums text-pitch-strong">
                                  {Math.round(sc.anytimeGoalProb * 100)}%
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            ) : null}
          </article>
        );
      })}
    </div>
  );
}
