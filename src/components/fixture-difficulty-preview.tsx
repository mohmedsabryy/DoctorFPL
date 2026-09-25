import { cn } from "@/lib/utils";
import type { FixtureDifficulty, FixtureRow } from "@/lib/fixture-difficulty-sample";

/**
 * The product's signature element: real fixture difficulty, rendered in the
 * official FDR palette. Colours are looked up through complete class names
 * rather than interpolated, because Tailwind only emits classes it can see as
 * literal strings.
 *
 * Foreground choice is measured, not aesthetic (see docs/02d-design-tokens.md §7):
 *   FDR-1 white 8.45 · FDR-2 navy 11.89 · FDR-3 navy 13.28 · FDR-4 white 3.82 ·
 *   FDR-5 white 10.57
 * FDR-4 is the one official value that cannot reach 4.5:1 with any in-palette
 * foreground — white is its best available pairing. The opponent code always
 * carries the meaning, so colour is never the sole indicator.
 */
const FDR_CELL: Record<FixtureDifficulty, string> = {
  1: "bg-fdr-1 text-white",
  2: "bg-fdr-2 text-navy",
  3: "bg-fdr-3 text-navy",
  4: "bg-fdr-4 text-white",
  5: "bg-fdr-5 text-white",
};

const FDR_SWATCH: Record<FixtureDifficulty, string> = {
  1: "bg-fdr-1",
  2: "bg-fdr-2",
  3: "bg-fdr-3",
  4: "bg-fdr-4",
  5: "bg-fdr-5",
};

const ORDER: FixtureDifficulty[] = [1, 2, 3, 4, 5];

export function FixtureDifficultyPreview({
  gameweeks,
  rows,
}: {
  gameweeks: number[];
  rows: FixtureRow[];
}) {
  return (
    <div className="flex flex-col gap-3">
      <table className="w-full border-separate border-spacing-1 text-xs">
        <caption className="text-start text-xs font-medium text-white/60">
          Fixture difficulty — next three gameweeks
        </caption>

        <thead>
          <tr>
            <th scope="col">
              <span className="sr-only">Team</span>
            </th>
            {gameweeks.map((gameweek) => (
              <th
                key={gameweek}
                scope="col"
                className="pb-1 text-center text-xs font-medium text-white/60"
              >
                GW{gameweek}
              </th>
            ))}
          </tr>
        </thead>

        <tbody>
          {rows.map((row) => (
            <tr key={row.team}>
              <th
                scope="row"
                className="pe-2 text-start font-heading text-sm font-bold tracking-wide text-white"
              >
                {row.team}
              </th>
              {row.fixtures.map((fixture, index) => (
                <td
                  key={`${row.team}-${gameweeks[index] ?? index}`}
                  className={cn(
                    "rounded-sm px-1 py-1.5 text-center font-heading font-bold tracking-wide",
                    FDR_CELL[fixture.difficulty]
                  )}
                >
                  {fixture.opponent}
                  <span className="ms-0.5 opacity-70">
                    {fixture.home ? "H" : "A"}
                  </span>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>

      <div className="flex items-center gap-2">
        <span className="text-xs text-white/60">Easy</span>
        <div className="flex flex-1 gap-0.5">
          {ORDER.map((difficulty) => (
            <span
              key={difficulty}
              className={cn("h-1.5 flex-1 rounded-full", FDR_SWATCH[difficulty])}
            />
          ))}
        </div>
        <span className="text-xs text-white/60">Hard</span>
      </div>
    </div>
  );
}
