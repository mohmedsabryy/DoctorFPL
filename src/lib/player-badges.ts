/**
 * The objective player labels shown in the list and the dossier.
 *
 * There is deliberately no score, weighting or verdict here. Every predicate
 * reads a value FPL already gives us, and every boundary is explicit so the
 * check script can pin it.
 */

export const NAILED_MIN_SHARE = 0.7;
export const DIFFERENTIAL_MAX_OWNERSHIP = 5;
export const DIFFERENTIAL_MIN_FORM = 4.5;
export const DIFFERENTIAL_MAX_NEXT3_AVERAGE = 3;
export const DIFFERENTIAL_EASY_FDR = 2;
export const HOT_FORM_MIN = 7;
export const MINUTES_PER_FIXTURE = 90;

export type AvailabilityKind =
  | "injured"
  | "suspended"
  | "unavailable"
  | "doubtful";

export type PlayerBadgeKind =
  | "availability"
  | "hot-form"
  | "differential"
  | "nailed";

export type BadgeInput = {
  minutes: number;
  teamFinishedFixtures: number;
  status: string;
  selectedByPercent: number | null;
  form: number | null;
};

export type PlayerBadgeSummary = {
  kinds: PlayerBadgeKind[];
  availability: AvailabilityKind | null;
};

export type PriceChangeDirection = "up" | "down" | "none";

/**
 * FPL status codes: a = available, d = doubtful, i = injured, s = suspended,
 * u = unavailable. An unknown non-available code is treated as unavailable
 * rather than silently as fit.
 */
export function availabilityKind(status: string): AvailabilityKind | null {
  switch (status) {
    case "a":
      return null;
    case "i":
      return "injured";
    case "s":
      return "suspended";
    case "u":
      return "unavailable";
    case "d":
      return "doubtful";
    default:
      return "unavailable";
  }
}

/**
 * 70% of the minutes the team has actually played, where each finished
 * fixture is 90 minutes. A blank gameweek does not lower the denominator and
 * a double gameweek raises it, because both are counted from the fixture
 * table rather than from the gameweek number.
 */
export function isNailed(
  minutes: number,
  teamFinishedFixtures: number
): boolean {
  if (teamFinishedFixtures <= 0) return false;
  return (
    minutes >= NAILED_MIN_SHARE * teamFinishedFixtures * MINUTES_PER_FIXTURE
  );
}

export function isDifferential(selectedByPercent: number | null): boolean {
  return (
    selectedByPercent !== null &&
    selectedByPercent < DIFFERENTIAL_MAX_OWNERSHIP
  );
}

export function isHotForm(form: number | null): boolean {
  return form !== null && form >= HOT_FORM_MIN;
}

/**
 * The stable "watchlist" flag: a low-owned, available starter in form.
 *
 * Fixtures are deliberately NOT part of this predicate. The badge should
 * survive a difficult run of games; the Differentials preset adds the
 * favourable-fixture layer for the current week.
 */
export function isDifferentialBadge(input: BadgeInput): boolean {
  return (
    availabilityKind(input.status) === null &&
    isDifferential(input.selectedByPercent) &&
    isNailed(input.minutes, input.teamFinishedFixtures) &&
    input.form !== null &&
    input.form >= DIFFERENTIAL_MIN_FORM
  );
}

/** All applicable labels, in the order the list and dossier render them. */
export function playerBadgeSummary(input: BadgeInput): PlayerBadgeSummary {
  const availability = availabilityKind(input.status);
  const kinds: PlayerBadgeKind[] = [];

  if (availability) kinds.push("availability");
  if (isHotForm(input.form)) kinds.push("hot-form");
  if (isDifferentialBadge(input)) kinds.push("differential");
  if (isNailed(input.minutes, input.teamFinishedFixtures)) kinds.push("nailed");

  return { kinds, availability };
}

/**
 * The table keeps a maximum of two labels and a `+n`; the dossier shows all.
 * Truncation preserves priority order, so an injury can never be hidden by a
 * secondary label.
 */
export function visibleBadgeKinds(
  kinds: PlayerBadgeKind[],
  limit = 2
): { visible: PlayerBadgeKind[]; hidden: number } {
  const safeLimit = Math.max(0, Math.trunc(limit));
  const visible = kinds.slice(0, safeLimit);
  return { visible, hidden: kinds.length - visible.length };
}

export function priceChangeDirection(
  costChangeEvent: number
): PriceChangeDirection {
  if (costChangeEvent > 0) return "up";
  if (costChangeEvent < 0) return "down";
  return "none";
}
