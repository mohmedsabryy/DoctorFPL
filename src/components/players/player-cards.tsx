import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { PlayerImage } from "@/components/player-image";
import { FixtureStrip } from "@/components/players/fixture-strip";
import { FormSparkline } from "@/components/players/form-sparkline";
import { PlayerBadges } from "@/components/players/player-badges";
import { PositionBadge } from "@/components/players/position-badge";
import { PriceValue } from "@/components/players/price-value";
import { TeamBadge } from "@/components/team-badge";
import type { Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import type { PlayerBoardItem } from "@/lib/player-types";
import {
  playersHref,
  type PlayersQuery,
} from "@/lib/players-query";
import { cn } from "@/lib/utils";

/**
 * FPL Kit Trading Cards Grid.
 *
 * When `showOnDesktop` is true (`?view=cards`), renders a responsive 1->2->3->4
 * column scouting deck across all viewports. When false (`?view=table`), serves
 * mobile and tablet (`lg:hidden`) while the Pro Stats Table takes desktop.
 */
export function PlayerCards({
  rows,
  query,
  locale,
  showOnDesktop = false,
}: {
  rows: PlayerBoardItem[];
  query: PlayersQuery;
  locale: Locale;
  showOnDesktop?: boolean;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.players;
  const notAvailable = dictionary.common.notAvailable;

  if (rows.length === 0) return null;

  return (
    <ul
      className={cn(
        "grid grid-cols-1 gap-4 sm:grid-cols-2",
        showOnDesktop ? "lg:grid-cols-3 xl:grid-cols-4" : "lg:hidden"
      )}
    >
      {rows.map((row) => {
        const playerName =
          locale === "ar" ? (row.webNameAr ?? row.webName) : row.webName;
        const teamShort =
          locale === "ar"
            ? (row.team.shortNameAr ?? row.team.shortName)
            : row.team.shortName;
        const form = row.form === null ? notAvailable : row.form.toFixed(1);
        const ownership =
          row.selectedByPercent === null
            ? notAvailable
            : `${row.selectedByPercent.toFixed(1)}%`;

        return (
          <li key={row.id} className="flex">
            <Link
              href={playersHref(locale, {
                ...query,
                player: row.id,
              })}
              scroll={false}
              className="group flex w-full flex-col justify-between overflow-hidden rounded-2xl border border-border bg-card shadow-xs transition-all hover:-translate-y-0.5 hover:border-sky-strong/45 hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none motion-reduce:hover:translate-y-0"
            >
              {/* Stadium Pitch Header with Official Kit Portrait */}
              <div>
                <div className="bg-pitch-card relative px-4 pt-3.5 pb-0 text-white">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-xs font-bold text-white/90">
                      <TeamBadge
                        code={row.team.code}
                        shortName={teamShort}
                        className="size-4"
                      />
                      <span dir="ltr">{teamShort}</span>
                    </span>

                    <div className="flex items-center gap-1.5">
                      <span className="rounded-lg bg-pitch px-2.5 py-0.5 font-heading text-lg font-extrabold leading-tight tabular-nums text-navy shadow-2xs">
                        {row.totalPoints}
                      </span>
                    </div>
                  </div>

                  <div className="mt-2 flex items-end gap-3">
                    <div className="shrink-0 overflow-hidden rounded-t-xl bg-white/8 px-1.5 pt-1.5">
                      <PlayerImage
                        code={row.code}
                        alt=""
                        size={110}
                        className="h-24 w-20 object-contain object-bottom transition-transform duration-200 group-hover:scale-105 motion-reduce:group-hover:scale-100"
                      />
                    </div>

                    <div className="min-w-0 flex-1 pb-3">
                      <PositionBadge
                        positionId={row.position.id}
                        label={row.position.shortName}
                      />
                      <p
                        dir="auto"
                        className="mt-1.5 truncate font-heading text-xl font-extrabold leading-tight text-white"
                      >
                        {playerName}
                      </p>
                      <span className="mt-0.5 inline-flex items-center gap-0.5 text-xs font-medium text-sky-bright">
                        {copy.card.viewDossier}
                        <ChevronRight
                          aria-hidden="true"
                          className="size-3.5 transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
                        />
                      </span>
                    </div>
                  </div>
                </div>

                {/* Tactile Status Badges */}
                <div className="px-4 pt-3">
                  <PlayerBadges
                    kinds={row.badgeKinds}
                    availability={row.availability}
                    chanceOfPlaying={row.chanceOfPlaying}
                    locale={locale}
                  />
                </div>
              </div>

              {/* Metrics & Official FDR Strip */}
              <div className="flex flex-col gap-3 p-4 pt-3">
                <div className="grid grid-cols-3 divide-x divide-border rounded-xl border border-border bg-muted/40 py-2 text-center rtl:divide-x-reverse">
                  <div className="flex flex-col items-center gap-0.5 px-1">
                    <PriceValue
                      cost={row.nowCost}
                      change={row.costChangeEvent}
                      locale={locale}
                      className="font-heading text-sm font-extrabold text-navy"
                    />
                    <span className="text-xs text-muted-foreground">
                      {copy.columns.price}
                    </span>
                  </div>

                  <div className="flex flex-col items-center gap-0.5 px-1">
                    <span className="inline-flex items-center gap-1 font-heading text-sm font-extrabold text-navy">
                      <span className="tabular-nums">{form}</span>
                      <FormSparkline values={row.formSpark} locale={locale} />
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {copy.columns.form}
                    </span>
                  </div>

                  <div className="flex flex-col items-center gap-0.5 px-1">
                    <span
                      dir="ltr"
                      className="font-heading text-sm font-extrabold tabular-nums text-navy"
                    >
                      {ownership}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {copy.dialog.overview.stats.ownership}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-border pt-2.5">
                  <span className="shrink-0 text-xs font-semibold text-muted-foreground">
                    {copy.card.nextFixtures}
                  </span>
                  <FixtureStrip
                    fixtures={row.nextFixtures}
                    locale={locale}
                    limit={3}
                  />
                </div>
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
