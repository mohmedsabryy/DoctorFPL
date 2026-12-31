import type {
  ExclusiveChipCode,
  ExclusivePitchPlayer,
} from "./exclusive-teams-types";
import type { TeamRevealFormation } from "./studio-team-types";

export const GW_QUIRKS_SCHEMA_VERSION = 1 as const;

export const DEFAULT_GW_QUIRKS_COHORT_SIZE = 10_000;
export const DEFAULT_GW_QUIRKS_MAX_HIT_COST = 12;

export type GwQuirkCategoryKey =
  | "worst_team"
  | "highest_bench"
  | "no_transfers";

export const GW_QUIRK_CATEGORIES: readonly GwQuirkCategoryKey[] = [
  "worst_team",
  "highest_bench",
  "no_transfers",
] as const;

export function isGwQuirkCategoryKey(
  value: string | null | undefined
): value is GwQuirkCategoryKey {
  return (
    value === "worst_team" ||
    value === "highest_bench" ||
    value === "no_transfers"
  );
}

export type GwQuirkWinner = {
  category: GwQuirkCategoryKey;
  managerId: number;
  managerName: string;
  teamName: string;
  countryName: string | null;
  countryIso: string | null;
  gameweekId: number;
  /** Official gross Gameweek points (post auto-subs). */
  gwPoints: number;
  /** Official net Gameweek points (`gwPoints - transferCost`). */
  netGwPoints: number;
  /** Official points left unused on the bench (post auto-subs). */
  pointsOnBench: number;
  /** Official cumulative overall points after this Gameweek. */
  totalPoints: number;
  /** Official Overall Rank after this Gameweek. */
  overallRank: number | null;
  /** Official Overall Rank before this Gameweek started. */
  preGwRank: number | null;
  /** `preGwRank - overallRank` (positive = green arrow up, negative = red arrow down). */
  rankDelta: number | null;
  /** Official Gameweek Rank (`entry_history.rank`). */
  gwRank: number | null;
  /** Transfers made in this Gameweek. */
  transfersCount: number;
  /** Transfer hit cost in points for this Gameweek (e.g. 0, 4, 8, 12). */
  transferCost: number;
  /** Total transfers made across the entire season up to this Gameweek. */
  totalSeasonTransfers: number;
  /** Total chips used across the entire season up to this Gameweek. */
  totalSeasonChips: number;
  /** Active chip played in this Gameweek, if any. */
  activeChip: ExclusiveChipCode | null;
  /** Pure squad value in tenths of a million (`1032` -> `£103.2m`). */
  teamValueTenths: number;
  /** Bank balance in tenths of a million. */
  bankTenths: number;
  formation: TeamRevealFormation;
  starters: ExclusivePitchPlayer[];
  bench: ExclusivePitchPlayer[];
};

export type GwQuirksSnapshotV1 = {
  schemaVersion: typeof GW_QUIRKS_SCHEMA_VERSION;
  gameweekId: number;
  computedAt: string;
  /** Pre-GW rank cohort size used for Worst Team & Highest Bench (default 10,000). */
  cohortSize: number;
  /** Maximum transfer hit cost allowed for Worst Team to filter deliberate hit trolls (default 12). */
  maxWorstTeamHitCost: number;
  worstTeam: GwQuirkWinner | null;
  highestBench: GwQuirkWinner | null;
  noTransfers: GwQuirkWinner | null;
};

export type GwQuirksIndexV1 = {
  latestGameweekId: number;
  availableGameweeks: number[];
  updatedAt: string;
};

export type GwQuirksPagePayload = {
  snapshot: GwQuirksSnapshotV1 | null;
  availableGameweeks: number[];
  latestGameweekId: number | null;
  activeGameweekId: number | null;
};

export function isValidGwQuirksSnapshot(
  value: unknown
): value is GwQuirksSnapshotV1 {
  if (!value || typeof value !== "object") return false;
  const obj = value as Record<string, unknown>;
  return (
    obj.schemaVersion === GW_QUIRKS_SCHEMA_VERSION &&
    typeof obj.gameweekId === "number" &&
    Number.isInteger(obj.gameweekId) &&
    obj.gameweekId >= 1 &&
    obj.gameweekId <= 38 &&
    typeof obj.computedAt === "string"
  );
}

export function getWinnerForCategory(
  snapshot: GwQuirksSnapshotV1 | null,
  category: GwQuirkCategoryKey
): GwQuirkWinner | null {
  if (!snapshot) return null;
  switch (category) {
    case "worst_team":
      return snapshot.worstTeam;
    case "highest_bench":
      return snapshot.highestBench;
    case "no_transfers":
      return snapshot.noTransfers;
  }
}
