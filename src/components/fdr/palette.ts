import type { DataColour, DataInk } from "@/components/ui/badge";

/**
 * The official FDR ramp as data-palette tokens (docs/02d §7).
 *
 * Colours go through DataBadge's closed token union rather than class names,
 * so no literal can enter and an invented token is a build error. Foregrounds
 * are the measured pairings: FDR-4 is the one official stop that cannot reach
 * 4.5:1 against any in-palette ink — white is its best available pairing, and
 * the printed value always carries the meaning, so colour is never the only
 * signal.
 *
 * The FDR grid (Gate 4) reads this same module.
 */

export type FixtureDifficulty = 1 | 2 | 3 | 4 | 5;

const COLOUR: Record<FixtureDifficulty, DataColour> = {
  1: "--color-fdr-1",
  2: "--color-fdr-2",
  3: "--color-fdr-3",
  4: "--color-fdr-4",
  5: "--color-fdr-5",
};

const INK: Record<FixtureDifficulty, DataInk> = {
  1: "--color-white",
  2: "--color-navy",
  3: "--color-navy",
  4: "--color-white",
  5: "--color-white",
};

export function isDifficulty(
  value: number | null | undefined
): value is FixtureDifficulty {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= 5
  );
}

export function fdrColour(value: number): DataColour | null {
  return isDifficulty(value) ? COLOUR[value] : null;
}

export function fdrInk(value: number): DataInk {
  return isDifficulty(value) ? INK[value] : "--color-white";
}
