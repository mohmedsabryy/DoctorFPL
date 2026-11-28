import { FdrChip } from "@/components/fdr/fdr-chip";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type { NextFixture } from "@/lib/player-types";
import { cn } from "@/lib/utils";

/**
 * Official FPL 3-Fixture Strip (`ARS (H)` · `EVE (A)` · `SUN (H)`).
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
    <ul
      className={cn(
        "inline-flex flex-nowrap items-center justify-center gap-1",
        className
      )}
    >
      {shown.map((fixture) => (
        <li key={fixture.fixtureId} className="shrink-0">
          <FdrChip
            opponent={fixture.opponent.shortName}
            suffix={
              fixture.isHome
                ? copy.fixtures.homeBadge
                : copy.fixtures.awayBadge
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
