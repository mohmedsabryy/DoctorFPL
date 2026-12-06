"use client";

import Link from "next/link";
import { FdrChip } from "@/components/fdr/fdr-chip";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import { dirFor, localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type { EditorialTaggedPlayer } from "@/lib/content-types";
import { cn } from "@/lib/utils";

/**
 * Rich Horizontal FPL Player Banner Card(s) rendered beneath a post or article
 * when the Admin tags 1–4 players (`لاعبون مرتبطون بالمنشور`):
 * Matches the clean full-width broadcast banner aesthetic (`Portrait + Club Crest +
 * Name + TEAM · POS + £Price · Own% · Total Pts + Colored Next-Fixture FDR Chip`).
 */
export function TaggedPlayersStrip({
  players,
  siteLocale,
  postLocale,
}: {
  players: EditorialTaggedPlayer[];
  siteLocale: Locale;
  postLocale: Locale;
}) {
  if (players.length === 0) return null;

  const dict = getDictionary(postLocale);
  const newsCopy = dict.news;
  const fdrLabelTemplate = dict.fixtures.difficulty;
  const playersHref = localePath(siteLocale, "/players");
  const isMulti = players.length > 1;

  return (
    <div
      dir={dirFor(postLocale)}
      className={cn(
        "grid gap-2.5",
        isMulti ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1"
      )}
    >
      {players.map((p) => {
        const priceText = format(newsCopy.playerStripPrice, {
          price: (p.nowCost / 10).toFixed(1),
        });
        const ownText = format(newsCopy.playerStripOwn, {
          own: p.selectedByPercent.toFixed(1),
        });
        const ptsText = format(newsCopy.inlinePlayerPtsLabel, {
          pts: p.totalPoints,
        });
        const teamPosMeta = `${p.teamShort} · ${p.positionShort}`;

        return (
          <Link
            key={p.id}
            href={`${playersHref}?player=${p.id}`}
            className="group flex w-full items-center justify-between gap-3 rounded-2xl border border-slate-200/95 bg-slate-50/65 px-3 py-2.5 shadow-2xs transition-all hover:border-action/55 hover:bg-white hover:shadow-xs focus-visible:ring-2 focus-visible:ring-action focus-visible:outline-none"
          >
            <div className="flex min-w-0 items-center gap-3">
              <div className="relative shrink-0">
                <PlayerImage
                  code={p.code}
                  alt=""
                  size={110}
                  className="size-12 rounded-xl border border-slate-200/90 bg-white object-cover object-top"
                />
                <span className="absolute -end-1 -bottom-1 rounded-full bg-white p-0.5 shadow-xs">
                  <TeamBadge
                    code={p.teamCode}
                    shortName={p.teamShort}
                    className="size-4"
                  />
                </span>
              </div>

              <div className="min-w-0">
                <div className="flex flex-wrap items-baseline gap-1.5">
                  <span
                    dir="ltr"
                    className="truncate text-sm leading-tight font-extrabold text-navy transition-colors group-hover:text-action sm:text-base"
                  >
                    {p.webName}
                  </span>
                  <span
                    dir="ltr"
                    className="text-micro font-extrabold text-slate-500 sm:text-chip-gw"
                  >
                    {teamPosMeta}
                  </span>
                </div>

                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs font-bold tabular-nums text-slate-700">
                  <span dir="ltr" className="font-extrabold text-pitch-strong">
                    {priceText}
                  </span>
                  <span aria-hidden="true" className="text-slate-400">
                    ·
                  </span>
                  <span>{ownText}</span>
                  <span aria-hidden="true" className="text-slate-400">
                    ·
                  </span>
                  <span>{ptsText}</span>
                </div>
              </div>
            </div>

            {p.nextOpponentShort && p.nextOpponentVenue ? (
              <FdrChip
                opponent={p.nextOpponentShort}
                suffix={p.nextOpponentVenue}
                difficulty={p.nextDifficulty}
                label={format(fdrLabelTemplate, { level: p.nextDifficulty })}
                className="shrink-0"
              />
            ) : null}
          </Link>
        );
      })}
    </div>
  );
}
