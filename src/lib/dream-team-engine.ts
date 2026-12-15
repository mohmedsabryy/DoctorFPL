import type {
  DreamTeamPlayerItem,
  DreamTeamPlayerStats,
} from "@/lib/dream-team-types";
import {
  TEAM_REVEAL_FORMATION_COUNTS,
  TEAM_REVEAL_FORMATIONS,
  type TeamRevealFormation,
} from "@/lib/studio-team-types";

export type DreamTeamLineGroups = {
  gkp: DreamTeamPlayerItem[];
  def: DreamTeamPlayerItem[];
  mid: DreamTeamPlayerItem[];
  fwd: DreamTeamPlayerItem[];
};

export type DreamTeamCandidate = {
  id: number;
  positionId: 1 | 2 | 3 | 4;
  points: number;
  bps: number;
  minutes: number;
};

/**
 * Resolves the exact legal FPL formation string (e.g. `3-4-3`, `4-5-1`, `5-2-3`)
 * from a list of 11 Dream Team starters. Falls back safely to `3-4-3` only if
 * an upstream payload is malformed.
 */
export function resolveDreamTeamFormation(
  players: readonly Pick<DreamTeamPlayerItem, "positionId">[]
): TeamRevealFormation {
  let def = 0;
  let mid = 0;
  let fwd = 0;
  for (const p of players) {
    if (p.positionId === 2) def += 1;
    else if (p.positionId === 3) mid += 1;
    else if (p.positionId === 4) fwd += 1;
  }

  const candidate = `${def}-${mid}-${fwd}` as TeamRevealFormation;
  if (candidate in TEAM_REVEAL_FORMATION_COUNTS) {
    return candidate;
  }
  return "3-4-3";
}

/**
 * Orders the 11 Dream Team players canonically (`GKP -> DEF -> MID -> FWD`),
 * preserving official slot ordering and descending points within each line.
 */
export function sortDreamTeamLineup(
  players: readonly DreamTeamPlayerItem[]
): DreamTeamPlayerItem[] {
  return [...players].sort((a, b) => {
    if (a.positionId !== b.positionId) return a.positionId - b.positionId;
    if (a.slotPosition !== b.slotPosition) return a.slotPosition - b.slotPosition;
    if (b.points !== a.points) return b.points - a.points;
    if (b.stats.bps !== a.stats.bps) return b.stats.bps - a.stats.bps;
    return a.id - b.id;
  });
}

/**
 * Splits an ordered Dream Team XI into its 4 tactical pitch rows.
 */
export function groupDreamTeamByLines(
  players: readonly DreamTeamPlayerItem[]
): DreamTeamLineGroups {
  const ordered = sortDreamTeamLineup(players);
  const gkp: DreamTeamPlayerItem[] = [];
  const def: DreamTeamPlayerItem[] = [];
  const mid: DreamTeamPlayerItem[] = [];
  const fwd: DreamTeamPlayerItem[] = [];

  for (const p of ordered) {
    if (p.positionId === 1) gkp.push(p);
    else if (p.positionId === 2) def.push(p);
    else if (p.positionId === 3) mid.push(p);
    else fwd.push(p);
  }

  return { gkp, def, mid, fwd };
}

/**
 * Official FPL Dream Team optimization algorithm (verified against live FPL
 * `/api/dream-team/{gw}/` across GW 1..15):
 * - Evaluates all 8 legal FPL starting formations (`1 GKP`, `3-5 DEF`, `2-5 MID`, `1-3 FWD`).
 * - No 3-players-per-club cap (verified via GW 7 featuring 4 Brighton players).
 * - No budget cap.
 * - Ties broken strictly by highest BPS, then highest minutes, then lower ID.
 *
 * Used strictly as a resilient fallback when a live GW's `/dream-team/{gw}/`
 * endpoint has not been published yet during active matches.
 */
export function computeOfficialDreamTeamFallback(
  candidates: readonly DreamTeamCandidate[]
): {
  formation: TeamRevealFormation;
  selected: DreamTeamCandidate[];
  topPlayer: DreamTeamCandidate | null;
  totalPoints: number;
} {
  const compareCandidates = (a: DreamTeamCandidate, b: DreamTeamCandidate) => {
    if (b.points !== a.points) return b.points - a.points;
    if (b.bps !== a.bps) return b.bps - a.bps;
    if (b.minutes !== a.minutes) return b.minutes - a.minutes;
    return a.id - b.id;
  };

  const byPos: Record<1 | 2 | 3 | 4, DreamTeamCandidate[]> = {
    1: [],
    2: [],
    3: [],
    4: [],
  };

  for (const c of candidates) {
    byPos[c.positionId].push(c);
  }
  byPos[1].sort(compareCandidates);
  byPos[2].sort(compareCandidates);
  byPos[3].sort(compareCandidates);
  byPos[4].sort(compareCandidates);

  let bestFormation: TeamRevealFormation = "3-4-3";
  let bestTeam: DreamTeamCandidate[] = [];
  let bestPoints = -Infinity;
  let bestBps = -Infinity;

  for (const formation of TEAM_REVEAL_FORMATIONS) {
    const counts = TEAM_REVEAL_FORMATION_COUNTS[formation];
    if (
      byPos[1].length < 1 ||
      byPos[2].length < counts.def ||
      byPos[3].length < counts.mid ||
      byPos[4].length < counts.fwd
    ) {
      continue;
    }

    const xi: DreamTeamCandidate[] = [
      byPos[1][0],
      ...byPos[2].slice(0, counts.def),
      ...byPos[3].slice(0, counts.mid),
      ...byPos[4].slice(0, counts.fwd),
    ];

    let sumPts = 0;
    let sumBps = 0;
    for (const p of xi) {
      sumPts += p.points;
      sumBps += p.bps;
    }

    if (
      sumPts > bestPoints ||
      (sumPts === bestPoints && sumBps > bestBps)
    ) {
      bestPoints = sumPts;
      bestBps = sumBps;
      bestFormation = formation;
      bestTeam = xi;
    }
  }

  const topPlayer =
    bestTeam.length > 0
      ? [...bestTeam].sort(compareCandidates)[0] ?? null
      : null;

  return {
    formation: bestFormation,
    selected: bestTeam,
    topPlayer,
    totalPoints: bestPoints === -Infinity ? 0 : bestPoints,
  };
}

/**
 * Computes clean zero-stats placeholder when upstream live stats are unavailable.
 */
export function emptyDreamTeamStats(): DreamTeamPlayerStats {
  return {
    minutes: 0,
    goals: 0,
    assists: 0,
    cleanSheets: 0,
    goalsConceded: 0,
    saves: 0,
    bonus: 0,
    bps: 0,
    defcon: 0,
    yellowCards: 0,
    redCards: 0,
    ownGoals: 0,
    penaltiesSaved: 0,
    penaltiesMissed: 0,
    expectedGoals: 0,
    expectedAssists: 0,
  };
}

/**
 * Formats a player's short name cleanly for pitch cards without awkward leading
 * ellipsis (`Fernandez-Pardo` stays readable at tight card widths).
 */
export function formatDreamTeamCardName(webName: string): string {
  const trimmed = webName.trim();
  if (trimmed.length <= 15) return trimmed;
  // Compact hyphenated long surnames only if they exceed 15 chars
  if (trimmed.includes("-")) {
    const parts = trimmed.split("-").filter(Boolean);
    if (parts.length === 2 && parts[0].length > 3) {
      return `${parts[0][0]}.${parts[1]}`;
    }
  }
  return trimmed;
}
