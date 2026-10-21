import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { PlayerImage } from "@/components/player-image";
import { FixtureStrip } from "@/components/players/fixture-strip";
import { FormSparkline } from "@/components/players/form-sparkline";
import { PlayerBadges } from "@/components/players/player-badges";
import { PriceValue } from "@/components/players/price-value";
import { TeamBadge } from "@/components/team-badge";
import type { Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import type { PlayerBoardItem } from "@/lib/player-types";
import {
  playersHref,
  type PlayersQuery,
} from "@/lib/players-query";

/**
 * The mobile ledger: a hybrid row, not a tall card.
 *
 * Identity stays horizontal (photo, name, points, permanent chevron); the
 * stats sit in a three-column strip below, and the three FDR squares close
 * the card. The whole surface is the link.
 */
export function PlayerCards({
  rows,
  query,
  locale,
}: {
  rows: PlayerBoardItem[];
  query: PlayersQuery;
  locale: Locale;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.players;
  const notAvailable = dictionary.common.notAvailable;

  if (rows.length === 0) return null;

  return (
    <ul className="flex flex-col gap-3 lg:hidden">
      {rows.map((row) => {
        const playerName =
          locale === "ar"
            ? (row.webNameAr ?? row.webName)
            : row.webName;
        const teamShort =
          locale === "ar"
            ? (row.team.shortNameAr ?? row.team.shortName)
            : row.team.shortName;
        const form =
          row.form === null ? notAvailable : row.form.toFixed(1);
        const ownership =
          row.selectedByPercent === null
            ? notAvailable
            : `${row.selectedByPercent.toFixed(1)}%`;

        return (
          <li key={row.id}>
            <Link
              href={playersHref(locale, {
                ...query,
                player: row.id,
              })}
              scroll={false}
              className="block rounded-xl border border-border bg-card p-3 transition-colors active:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <div className="flex items-start gap-3">
                <PlayerImage
                  code={row.code}
                  alt=""
                  size={110}
                  className="h-14 w-14 rounded-md object-cover object-top"
                />

                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p
                        dir="auto"
                        className="truncate text-sm font-semibold text-navy"
                      >
                        {playerName}
                      </p>
                      <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                        <TeamBadge
                          code={row.team.code}
                          shortName={teamShort}
                          className="size-5"
                        />
                        <span dir="ltr">{teamShort}</span>
                        <span aria-hidden="true">·</span>
                        <span dir="ltr">{row.position.shortName}</span>
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <span className="font-heading text-2xl font-extrabold tabular-nums text-navy">
                        {row.totalPoints}
                      </span>
                      <ChevronRight
                        aria-hidden="true"
                        className="size-4 text-muted-foreground/60 rtl:rotate-180"
                      />
                    </div>
                  </div>

                  <PlayerBadges
                    kinds={row.badgeKinds}
                    availability={row.availability}
                    chanceOfPlaying={row.chanceOfPlaying}
                    locale={locale}
                    className="mt-1.5"
                  />
                </div>
              </div>

              <div className="mt-3 grid grid-cols-3 gap-2 border-t border-border pt-2">
                <div className="flex flex-col gap-0.5">
                  <PriceValue
                    cost={row.nowCost}
                    change={row.costChangeEvent}
                    locale={locale}
                    className="text-sm font-semibold text-navy"
                  />
                  <span className="text-xs text-muted-foreground">
                    {copy.columns.price}
                  </span>
                </div>

                <div className="flex flex-col gap-0.5">
                  <span className="flex items-center gap-1 text-sm font-semibold text-navy">
                    <span className="tabular-nums">{form}</span>
                    <FormSparkline
                      values={row.formSpark}
                      locale={locale}
                    />
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {copy.columns.form}
                  </span>
                </div>

                <div className="flex flex-col gap-0.5">
                  <span
                    dir="ltr"
                    className="text-sm font-semibold text-navy"
                  >
                    {ownership}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {copy.dialog.overview.stats.ownership}
                  </span>
                </div>
              </div>

              <div className="mt-3 flex items-center gap-2">
                <span className="text-xs text-muted-foreground">
                  {copy.columns.fixtures}
                </span>
                <FixtureStrip
                  fixtures={row.nextFixtures}
                  locale={locale}
                  limit={3}
                />
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
