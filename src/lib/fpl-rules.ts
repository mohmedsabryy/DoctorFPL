/**
 * Official Fantasy Premier League (FPL) squad & starting lineup rules.
 *
 * Single source of truth used by both the interactive Hero Pitch showcase
 * and the upcoming Squad Planner so illegal formations or club over-allocations
 * can never occur anywhere in DoctorFPL.
 */

export type FplPositionId = 1 | 2 | 3 | 4;

export const FPL_MAX_PER_CLUB = 3;
export const FPL_SQUAD_SIZE = 15;
export const FPL_STARTING_SIZE = 11;
export const FPL_BENCH_SIZE = 4;

/** Exact positional quota in a 15-player FPL squad. */
export const FPL_SQUAD_QUOTA: Record<FplPositionId, number> = {
  1: 2, // GKP
  2: 5, // DEF
  3: 5, // MID
  4: 3, // FWD
};

/** Strict positional min/max bounds for the 11 starters. */
export const FPL_STARTING_BOUNDS: Record<
  FplPositionId,
  { min: number; max: number }
> = {
  1: { min: 1, max: 1 },
  2: { min: 3, max: 5 },
  3: { min: 2, max: 5 },
  4: { min: 1, max: 3 },
};

/** The 8 legal starting formations in Fantasy Premier League. */
export const VALID_FPL_FORMATIONS = [
  "3-4-3",
  "3-5-2",
  "4-4-2",
  "4-3-3",
  "4-5-1",
  "5-3-2",
  "5-4-1",
  "5-2-3",
] as const;

export type ValidFplFormation = (typeof VALID_FPL_FORMATIONS)[number];

export type RuleSlot = {
  id: number;
  positionId: FplPositionId;
  teamId?: number;
  gwPoints?: number;
  isFlaggedOut?: boolean;
};

export type SubstitutionBlockReason =
  | "ok"
  | "gk_only"
  | "min_def"
  | "max_def"
  | "min_mid"
  | "max_mid"
  | "min_fwd"
  | "max_fwd"
  | "not_found";

export function countPositions(
  players: ReadonlyArray<{ positionId: FplPositionId }>
): Record<FplPositionId, number> {
  const counts: Record<FplPositionId, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
  for (const player of players) {
    counts[player.positionId] += 1;
  }
  return counts;
}

export function isValidStartingXi(
  starters: ReadonlyArray<{ positionId: FplPositionId }>
): boolean {
  if (starters.length !== FPL_STARTING_SIZE) return false;
  const counts = countPositions(starters);
  return ([1, 2, 3, 4] as const).every((pos) => {
    const { min, max } = FPL_STARTING_BOUNDS[pos];
    return counts[pos] >= min && counts[pos] <= max;
  });
}

export function isValidFullSquad(
  squad: ReadonlyArray<{ positionId: FplPositionId; teamId: number }>
): boolean {
  if (squad.length !== FPL_SQUAD_SIZE) return false;
  const counts = countPositions(squad);
  const quotaOk = ([1, 2, 3, 4] as const).every(
    (pos) => counts[pos] === FPL_SQUAD_QUOTA[pos]
  );
  return quotaOk && isValidClubLimit(squad);
}

export function getFormationLabel(
  starters: ReadonlyArray<{ positionId: FplPositionId }>
): string {
  const counts = countPositions(starters);
  return `${counts[2]}-${counts[3]}-${counts[4]}`;
}

export function isValidClubLimit(
  squad: ReadonlyArray<{ teamId: number }>
): boolean {
  const perClub = new Map<number, number>();
  for (const player of squad) {
    const next = (perClub.get(player.teamId) ?? 0) + 1;
    if (next > FPL_MAX_PER_CLUB) return false;
    perClub.set(player.teamId, next);
  }
  return true;
}

/**
 * Checks whether swapping one starter and one bench player preserves all
 * official FPL formation rules (GK <-> GK only, 3-5 DEF, 2-5 MID, 1-3 FWD).
 */
export function checkSubstitution<T extends RuleSlot>(
  starters: ReadonlyArray<T>,
  bench: ReadonlyArray<T>,
  starterId: number,
  benchId: number
): { allowed: boolean; reason: SubstitutionBlockReason } {
  const starter = starters.find((p) => p.id === starterId);
  const sub = bench.find((p) => p.id === benchId);
  if (!starter || !sub) {
    return { allowed: false, reason: "not_found" };
  }

  if (starter.positionId === 1 || sub.positionId === 1) {
    if (starter.positionId === 1 && sub.positionId === 1) {
      return { allowed: true, reason: "ok" };
    }
    return { allowed: false, reason: "gk_only" };
  }

  if (starter.positionId === sub.positionId) {
    return { allowed: true, reason: "ok" };
  }

  const nextCounts = countPositions(starters);
  nextCounts[starter.positionId] -= 1;
  nextCounts[sub.positionId] += 1;

  if (nextCounts[2] < FPL_STARTING_BOUNDS[2].min) {
    return { allowed: false, reason: "min_def" };
  }
  if (nextCounts[2] > FPL_STARTING_BOUNDS[2].max) {
    return { allowed: false, reason: "max_def" };
  }
  if (nextCounts[3] < FPL_STARTING_BOUNDS[3].min) {
    return { allowed: false, reason: "min_mid" };
  }
  if (nextCounts[3] > FPL_STARTING_BOUNDS[3].max) {
    return { allowed: false, reason: "max_mid" };
  }
  if (nextCounts[4] < FPL_STARTING_BOUNDS[4].min) {
    return { allowed: false, reason: "min_fwd" };
  }
  if (nextCounts[4] > FPL_STARTING_BOUNDS[4].max) {
    return { allowed: false, reason: "max_fwd" };
  }

  return { allowed: true, reason: "ok" };
}

/**
 * Finds the highest-priority legal substitute on the bench for a starter who
 * recorded 0 minutes / is flagged out, following official FPL Auto-Sub order.
 */
export function findAutoSubReplacement<T extends RuleSlot>(
  starters: ReadonlyArray<T>,
  bench: ReadonlyArray<T>,
  outStarterId: number
): T | null {
  const outStarter = starters.find((p) => p.id === outStarterId);
  if (!outStarter) return null;

  if (outStarter.positionId === 1) {
    const benchGk = bench.find((p) => p.positionId === 1);
    if (benchGk && !benchGk.isFlaggedOut) return benchGk;
    return null;
  }

  for (const candidate of bench) {
    if (candidate.positionId === 1) continue;
    if (candidate.isFlaggedOut) continue;
    if (checkSubstitution(starters, bench, outStarterId, candidate.id).allowed) {
      return candidate;
    }
  }

  return null;
}

/**
 * Executes a legal substitution, returning updated starters and bench arrays.
 * Preserves positional ordering on the pitch and exact slot position on the bench.
 */
export function applySubstitution<T extends RuleSlot>(
  starters: ReadonlyArray<T>,
  bench: ReadonlyArray<T>,
  starterId: number,
  benchId: number
): { starters: T[]; bench: T[] } | null {
  const verdict = checkSubstitution(starters, bench, starterId, benchId);
  if (!verdict.allowed) return null;

  const starterIdx = starters.findIndex((p) => p.id === starterId);
  const benchIdx = bench.findIndex((p) => p.id === benchId);
  if (starterIdx === -1 || benchIdx === -1) return null;

  const starter = starters[starterIdx]!;
  const sub = bench[benchIdx]!;

  const nextStarters = starters.map((item, idx) =>
    idx === starterIdx ? sub : item
  );
  const nextBench = bench.map((item, idx) =>
    idx === benchIdx ? starter : item
  );

  return { starters: nextStarters, bench: nextBench };
}

/**
 * Reassigns captaincy within the starting XI; if the target was Vice-Captain,
 * swaps Captain and Vice-Captain automatically so C and V remain distinct.
 */
export function swapCaptaincy<T extends { id: number }>(
  starters: ReadonlyArray<T>,
  captainId: number,
  viceCaptainId: number,
  nextCaptainId: number
): { captainId: number; viceCaptainId: number } {
  const isStarter = starters.some((p) => p.id === nextCaptainId);
  if (!isStarter) {
    return { captainId, viceCaptainId };
  }
  if (nextCaptainId === captainId) {
    return { captainId, viceCaptainId };
  }
  if (nextCaptainId === viceCaptainId) {
    return { captainId: nextCaptainId, viceCaptainId: captainId };
  }
  return { captainId: nextCaptainId, viceCaptainId };
}

/**
 * Reassigns Vice-Captain within the starting XI; if the target was Captain,
 * swaps Captain and Vice-Captain automatically so C and V remain distinct.
 */
export function swapViceCaptaincy<T extends { id: number }>(
  starters: ReadonlyArray<T>,
  captainId: number,
  viceCaptainId: number,
  nextViceCaptainId: number
): { captainId: number; viceCaptainId: number } {
  const isStarter = starters.some((p) => p.id === nextViceCaptainId);
  if (!isStarter) {
    return { captainId, viceCaptainId };
  }
  if (nextViceCaptainId === viceCaptainId) {
    return { captainId, viceCaptainId };
  }
  if (nextViceCaptainId === captainId) {
    return { captainId: viceCaptainId, viceCaptainId: nextViceCaptainId };
  }
  return { captainId, viceCaptainId: nextViceCaptainId };
}

/**
 * Calculates active starting XI Gameweek points, applying 2x multiplier to the
 * Captain — or falling back to Vice-Captain if the Captain is flagged out / 0 mins.
 */
export function calculateTeamGwPoints<T extends RuleSlot>(
  starters: ReadonlyArray<T>,
  captainId: number,
  viceCaptainId: number
): { total: number; activeDoubledId: number | null } {
  const captain = starters.find((p) => p.id === captainId);
  const vice = starters.find((p) => p.id === viceCaptainId);

  const captainPlayed =
    captain !== undefined && !captain.isFlaggedOut && (captain.gwPoints ?? 0) > 0;
  const vicePlayed =
    vice !== undefined && !vice.isFlaggedOut && (vice.gwPoints ?? 0) > 0;

  const activeDoubledId = captainPlayed
    ? captain.id
    : vicePlayed
      ? vice.id
      : null;

  let total = 0;
  for (const player of starters) {
    const pts = player.isFlaggedOut ? 0 : (player.gwPoints ?? 0);
    total += player.id === activeDoubledId ? pts * 2 : pts;
  }

  return { total, activeDoubledId };
}
