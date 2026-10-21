import { FdrChip } from "@/components/fdr/fdr-chip";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type { NextFixture } from "@/lib/player-types";
import { cn } from "@/lib/utils";

/**
 * Up to three fixture-difficulty squares for one player row.
 *
 * The array is already in gameweek/date order, so the strip does not sort or
 * reverse it: the first fixture sits first in the reading direction, which in
 * Arabic puts it on the right. The opponent codes stay LTR inside the chips.
 */

export function FixtureStrip({
  fixtures,
  locale,
  limit = 3,
  className,
}: {
  fixtures: NextFixture[];
  locale: Locale;
  limit?: number;
  className?: string;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.players;
  const shown = fixtures.slice(0, Math.max(0, limit));

  if (shown.length === 0) {
    return (
      <span className={cn("text-xs text-muted-foreground", className)}>
        {dictionary.common.notAvailable}
      </span>
    );
  }

  return (
    <ul className={cn("flex flex-wrap items-center gap-1", className)}>
      {shown.map((fixture) => (
        <li key={fixture.fixtureId}>
          <FdrChip
            opponent={fixture.opponent.shortName}
            suffix={
              fixture.isHome
                ? copy.fixtures.homeShort
                : copy.fixtures.awayShort
            }
            difficulty={fixture.difficulty}
            label={format(copy.fixtures.difficulty, {
              level: fixture.difficulty ?? "?",
            })}
          />
        </li>
      ))}
    </ul>
  );
}
