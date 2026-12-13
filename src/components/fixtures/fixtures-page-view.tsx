"use client";

import { Clock } from "lucide-react";
import { Container } from "@/components/container";
import { EmptyState } from "@/components/empty-state";
import { FixturesBoard } from "@/components/fixtures/fixtures-board";
import {
  GameweekSelect,
  GameweekStepButton,
} from "@/components/fixtures/gameweek-switcher";
import { useActiveLocale } from "@/components/locale-provider";
import { LocalTime } from "@/components/local-time";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type { PublicPredictedLineup } from "@/lib/lineups-types";
import type { FixtureListItem } from "@/server/services/fixtures";

export function FixturesPageView({
  initialLocale,
  gameweek,
  gameweekIds,
  deadlineTime,
  fixtureRows,
  predictedLineupsByTeam,
  initialMatchId,
  unavailable,
}: {
  initialLocale: Locale;
  gameweek: number | null;
  gameweekIds: number[];
  deadlineTime: string | null;
  fixtureRows: FixtureListItem[];
  predictedLineupsByTeam: Record<number, PublicPredictedLineup>;
  initialMatchId: number | null;
  unavailable: boolean;
}) {
  const locale = useActiveLocale(initialLocale);
  const dictionary = getDictionary(locale);
  const copy = dictionary.fixtures;

  const deadlineParts = copy.deadline.split("{time}");
  const hasFixtures = fixtureRows.length > 0;
  const activeGwLabel =
    gameweek !== null ? format(copy.gameweek, { gw: gameweek }) : null;

  return (
    <div>
      {/* Clean Broadcast Stadium Banner — aligned with Manager Profile rhythm */}
      <section className="bg-hero-arena border-b border-white/10 text-white">
        <Container className="py-3.5 md:py-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <h1 className="font-heading text-2xl font-extrabold tracking-tight text-white sm:text-3xl md:text-display">
                {copy.title}
              </h1>

              {deadlineTime ? (
                <p className="text-chip-name mt-1 inline-flex items-center gap-1.5 font-medium text-white/80 sm:text-xs">
                  <Clock
                    aria-hidden="true"
                    className="size-3.5 shrink-0 text-pitch"
                  />
                  <span>
                    {deadlineParts[0]}
                    <LocalTime
                      iso={deadlineTime}
                      locale={locale}
                      variant="weekdayDateTime"
                      className="font-bold text-white"
                    />
                    {deadlineParts[1] ?? ""}
                  </span>
                </p>
              ) : null}
            </div>

            {gameweek !== null && activeGwLabel !== null ? (
              <div className="gw-switcher-shell flex w-full items-center justify-between gap-1.5 rounded-2xl p-1 sm:w-auto">
                <GameweekStepButton
                  locale={locale}
                  gameweekId={gameweek}
                  gameweekIds={gameweekIds}
                  direction="previous"
                  label={copy.previousGameweek}
                />
                <GameweekSelect
                  locale={locale}
                  gameweekId={gameweek}
                  gameweekIds={gameweekIds}
                  label={copy.selectGameweek}
                  activeLabel={activeGwLabel}
                  gameweekTemplate={copy.gameweek}
                />
                <GameweekStepButton
                  locale={locale}
                  gameweekId={gameweek}
                  gameweekIds={gameweekIds}
                  direction="next"
                  label={copy.nextGameweek}
                />
              </div>
            ) : null}
          </div>
        </Container>
      </section>

      <Container className="py-5 md:py-8">
        {unavailable ? (
          <EmptyState
            title={dictionary.common.unavailableHeading}
            description={dictionary.common.unavailableBody}
          />
        ) : !hasFixtures || gameweek === null ? (
          <EmptyState
            title={copy.noFixturesHeading}
            description={copy.noFixturesBody}
          />
        ) : (
          <FixturesBoard
            fixtures={fixtureRows}
            gameweekId={gameweek}
            locale={locale}
            predictedLineupsByTeam={predictedLineupsByTeam}
            initialMatchId={initialMatchId}
          />
        )}
      </Container>
    </div>
  );
}
