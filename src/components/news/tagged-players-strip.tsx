"use client";

import Link from "next/link";
import { FdrChip } from "@/components/fdr/fdr-chip";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import { dirFor, localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type { EditorialTaggedPlayer } from "@/lib/content-types";

/**
 * Compact FPL Decision Strip rendered beneath a post or article when the Admin
 * tags 1–4 players: shows studio portrait, club crest, live price, ownership %,
 * and official color-coded next fixture FDR chip at a glance.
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

  return (
    <div
      dir={dirFor(postLocale)}
      className="flex flex-wrap items-center gap-2"
    >
      {players.map((p) => {
        const priceText = format(newsCopy.playerStripPrice, {
          price: (p.nowCost / 10).toFixed(1),
        });
        const ownText = format(newsCopy.playerStripOwn, {
          own: p.selectedByPercent.toFixed(1),
        });

        return (
          <Link
            key={p.id}
            href={`${playersHref}?player=${p.id}`}
            className="group inline-flex max-w-full items-center gap-2 rounded-xl border border-slate-200/90 bg-white px-2.5 py-1.5 shadow-2xs transition-all hover:border-action/60 hover:bg-sky-soft/25 focus-visible:ring-2 focus-visible:ring-action focus-visible:outline-none"
          >
            <div className="relative shrink-0">
              <PlayerImage
                code={p.code}
                alt=""
                size={40}
                className="size-8 rounded-lg bg-slate-100 object-cover ring-1 ring-slate-200/80"
              />
              <span className="absolute -end-1 -bottom-1 rounded-full bg-white p-0.5 shadow-2xs">
                <TeamBadge
                  code={p.teamCode}
                  shortName={p.teamShort}
                  className="size-3.5"
                />
              </span>
            </div>

            <div className="min-w-0">
              <p
                dir="ltr"
                className="truncate text-xs leading-tight font-extrabold text-navy transition-colors group-hover:text-action"
              >
                {p.webName}
              </p>
              <p className="mt-0.5 flex items-center gap-1 text-micro font-semibold tabular-nums text-slate-600">
                <span dir="ltr" className="font-bold text-pitch-strong">
                  {priceText}
                </span>
                <span aria-hidden="true">·</span>
                <span>{ownText}</span>
              </p>
            </div>

            {p.nextOpponentShort && p.nextOpponentVenue ? (
              <FdrChip
                opponent={p.nextOpponentShort}
                suffix={p.nextOpponentVenue}
                difficulty={p.nextDifficulty}
                label={format(fdrLabelTemplate, { level: p.nextDifficulty })}
                className="ms-0.5 shrink-0"
              />
            ) : null}
          </Link>
        );
      })}
    </div>
  );
}
