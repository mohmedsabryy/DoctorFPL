import type {
  PlannerDataset,
  PlannerPlayer,
  PlayerPriceSignal,
  PlayerRotationRiskLevel,
  PlayerTacticalProfile,
  PlayerTrajectoryKind,
} from "./planner-types";
import type {
  NextFixture,
  PlayerPositionRef,
  PlayerXptsBreakdown,
} from "./player-types";

/**
 * Lossless wire & server-cache codec for `PlannerDataset`.
 *
 * Eliminates 675× per-player duplication of club fixtures, club/position objects,
 * zero-valued GW projections, uniform rotation-risk strings, and verbose tactical
 * profile keys so the cached payload stays well under Next.js's 2 MB cache limit
 * and cuts mobile RSC download & JSON parse size roughly in half.
 */

const TRAJECTORIES: ReadonlyArray<PlayerTrajectoryKind> = [
  "rising",
  "due_haul",
  "returning_star",
  "steady",
  "cooling",
  "dropped_risk",
];

const TRAJECTORY_CODE: Record<PlayerTrajectoryKind, number> = {
  rising: 0,
  due_haul: 1,
  returning_star: 2,
  steady: 3,
  cooling: 4,
  dropped_risk: 5,
};

const PRICE_SIGNALS: ReadonlyArray<PlayerPriceSignal> = [
  "rising_soon",
  "falling_soon",
  "stable",
];

const PRICE_SIGNAL_CODE: Record<PlayerPriceSignal, number> = {
  rising_soon: 0,
  falling_soon: 1,
  stable: 2,
};

const RISK_LEVELS: ReadonlyArray<PlayerRotationRiskLevel> = [
  "low",
  "medium",
  "high",
];

const RISK_CODE: Record<PlayerRotationRiskLevel, 0 | 1 | 2> = {
  low: 0,
  medium: 1,
  high: 2,
};

type CompactBreakdownTuple = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

type CompactTacticalTuple = [
  0 | 1,
  number,
  0 | 1,
  number,
  0 | 1,
  number,
  number,
  number,
  0 | 1,
  number,
];

export type CompactPlannerPlayer = Omit<
  PlannerPlayer,
  | "team"
  | "position"
  | "nextFixtures"
  | "xPtsBreakdown"
  | "xptsByGw"
  | "haulProbByGw"
  | "tacticalProfile"
  | "rotationRiskByGw"
> & {
  teamId: number;
  positionId: number;
  xpts: Record<number, number>;
  haul?: Record<number, number>;
  bd?: CompactBreakdownTuple | null;
  tp?: CompactTacticalTuple;
  rotDef: 0 | 1 | 2;
  rotDiff?: Record<number, 0 | 1 | 2>;
};

export type CompactPlannerDataset = Omit<PlannerDataset, "players"> & {
  openGwId: number;
  horizonGws: number[];
  positions: PlayerPositionRef[];
  teamNextFixtures: Record<number, NextFixture[]>;
  teamBreakdownOpps: Record<number, string[]>;
  players: CompactPlannerPlayer[];
};

function encodeTacticalProfile(
  profile: PlayerTacticalProfile | undefined
): CompactTacticalTuple | undefined {
  if (!profile) return undefined;
  return [
    profile.isOopAttacker ? 1 : 0,
    profile.oopIndex,
    profile.isDefconMonster ? 1 : 0,
    profile.calibratedDefcon90,
    profile.isClubTalisman ? 1 : 0,
    profile.clubXgiShare,
    TRAJECTORY_CODE[profile.trajectory] ?? 3,
    profile.recentEwmaXgi90,
    profile.onSuspensionTightrope ? 1 : 0,
    PRICE_SIGNAL_CODE[profile.priceSignal] ?? 2,
  ];
}

function decodeTacticalProfile(
  tuple: CompactTacticalTuple | undefined
): PlayerTacticalProfile | undefined {
  if (!tuple) return undefined;
  return {
    isOopAttacker: tuple[0] === 1,
    oopIndex: tuple[1],
    isDefconMonster: tuple[2] === 1,
    calibratedDefcon90: tuple[3],
    isClubTalisman: tuple[4] === 1,
    clubXgiShare: tuple[5],
    trajectory: TRAJECTORIES[tuple[6]] ?? "steady",
    recentEwmaXgi90: tuple[7],
    onSuspensionTightrope: tuple[8] === 1,
    priceSignal: PRICE_SIGNALS[tuple[9]] ?? "stable",
  };
}

export function dehydratePlannerDataset(
  dataset: PlannerDataset
): CompactPlannerDataset {
  const horizonGws = Object.keys(dataset.optimalXiXptsByGw)
    .map(Number)
    .filter((gw) => Number.isFinite(gw))
    .sort((a, b) => a - b);
  const openGwId = horizonGws[0] ?? 1;

  const positionsMap = new Map<number, PlayerPositionRef>();
  const teamNextFixtures: Record<number, NextFixture[]> = {};
  const teamBreakdownOpps: Record<number, string[]> = {};

  const compactPlayers: CompactPlannerPlayer[] = dataset.players.map(
    (player) => {
      const {
        team,
        position,
        nextFixtures,
        xPtsBreakdown,
        xptsByGw,
        haulProbByGw,
        tacticalProfile,
        rotationRiskByGw,
        ...rest
      } = player;

      if (!positionsMap.has(position.id)) {
        positionsMap.set(position.id, position);
      }
      if (!teamNextFixtures[team.id]) {
        teamNextFixtures[team.id] = nextFixtures;
      }
      if (xPtsBreakdown && !teamBreakdownOpps[team.id]) {
        teamBreakdownOpps[team.id] = xPtsBreakdown.opponents;
      }

      const xpts: Record<number, number> = {};
      for (const gw of horizonGws) {
        const val = xptsByGw[gw] ?? 0;
        if (val !== 0) {
          xpts[gw] = val;
        }
      }

      let haul: Record<number, number> | undefined;
      if (haulProbByGw) {
        for (const gw of horizonGws) {
          const val = haulProbByGw[gw] ?? 0;
          if (val !== 0) {
            if (!haul) haul = {};
            haul[gw] = val;
          }
        }
      }

      let bd: CompactBreakdownTuple | null | undefined;
      if (xPtsBreakdown === null) {
        bd = null;
      } else if (xPtsBreakdown) {
        const hp = xPtsBreakdown.haulProb ?? 0;
        const isAllZero =
          xPtsBreakdown.total === 0 &&
          xPtsBreakdown.appearance === 0 &&
          xPtsBreakdown.attack === 0 &&
          xPtsBreakdown.cleanSheet === 0 &&
          xPtsBreakdown.defconOrSaves === 0 &&
          xPtsBreakdown.bonusNet === 0 &&
          hp === 0;
        if (!isAllZero) {
          bd = [
            xPtsBreakdown.total,
            xPtsBreakdown.appearance,
            xPtsBreakdown.attack,
            xPtsBreakdown.cleanSheet,
            xPtsBreakdown.defconOrSaves,
            xPtsBreakdown.bonusNet,
            hp,
          ];
        }
      }

      const counts: [number, number, number] = [0, 0, 0];
      for (const gw of horizonGws) {
        const code = RISK_CODE[rotationRiskByGw?.[gw] ?? "high"];
        counts[code] += 1;
      }
      const rotDef: 0 | 1 | 2 =
        counts[0] >= counts[1] && counts[0] >= counts[2]
          ? 0
          : counts[1] >= counts[2]
            ? 1
            : 2;

      let rotDiff: Record<number, 0 | 1 | 2> | undefined;
      for (const gw of horizonGws) {
        const code = RISK_CODE[rotationRiskByGw?.[gw] ?? "high"];
        if (code !== rotDef) {
          if (!rotDiff) rotDiff = {};
          rotDiff[gw] = code;
        }
      }

      const compact: CompactPlannerPlayer = {
        ...rest,
        teamId: team.id,
        positionId: position.id,
        xpts,
        rotDef,
      };
      if (haul) compact.haul = haul;
      if (bd !== undefined) compact.bd = bd;
      const tp = encodeTacticalProfile(tacticalProfile);
      if (tp) compact.tp = tp;
      if (rotDiff) compact.rotDiff = rotDiff;
      return compact;
    }
  );

  return {
    openGwId,
    horizonGws,
    positions: Array.from(positionsMap.values()).sort((a, b) => a.id - b.id),
    teamNextFixtures,
    teamBreakdownOpps,
    teams: dataset.teams,
    gameweeks: dataset.gameweeks,
    teamFixtures: dataset.teamFixtures,
    optimalXiXptsByGw: dataset.optimalXiXptsByGw,
    clubHealthByTeamId: dataset.clubHealthByTeamId,
    fdrDataset: dataset.fdrDataset,
    players: compactPlayers,
  };
}

export function hydratePlannerDataset(
  wire: CompactPlannerDataset
): PlannerDataset {
  const teamById = new Map(wire.teams.map((t) => [t.id, t]));
  const posById = new Map(wire.positions.map((pos) => [pos.id, pos]));
  const fallbackTeam = wire.teams[0]!;
  const fallbackPos = wire.positions[0]!;
  const horizonGws = wire.horizonGws;

  const players: PlannerPlayer[] = wire.players.map((cp) => {
    const { teamId, positionId, xpts, haul, bd, tp, rotDef, rotDiff, ...rest } =
      cp;
    const team = teamById.get(teamId) ?? fallbackTeam;
    const position = posById.get(positionId) ?? fallbackPos;
    const nextFixtures = wire.teamNextFixtures[teamId] ?? [];
    const oppList = wire.teamBreakdownOpps[teamId] ?? [];

    const xptsByGw: Record<number, number> = {};
    const haulProbByGw: Record<number, number> = {};
    const rotationRiskByGw: Record<number, PlayerRotationRiskLevel> = {};
    for (const gw of horizonGws) {
      xptsByGw[gw] = xpts[gw] ?? 0;
      haulProbByGw[gw] = haul?.[gw] ?? 0;
      const code = rotDiff?.[gw] ?? rotDef;
      rotationRiskByGw[gw] = RISK_LEVELS[code] ?? "high";
    }

    let xPtsBreakdown: PlayerXptsBreakdown | null;
    if (bd === null) {
      xPtsBreakdown = null;
    } else if (bd) {
      xPtsBreakdown = {
        gameweekId: wire.openGwId,
        opponents: oppList,
        total: bd[0],
        appearance: bd[1],
        attack: bd[2],
        cleanSheet: bd[3],
        defconOrSaves: bd[4],
        bonusNet: bd[5],
        haulProb: bd[6],
      };
    } else {
      xPtsBreakdown = {
        gameweekId: wire.openGwId,
        opponents: oppList,
        total: 0,
        appearance: 0,
        attack: 0,
        cleanSheet: 0,
        defconOrSaves: 0,
        bonusNet: 0,
        haulProb: 0,
      };
    }

    return {
      ...rest,
      team,
      position,
      nextFixtures,
      xPtsBreakdown,
      xptsByGw,
      haulProbByGw,
      tacticalProfile: decodeTacticalProfile(tp),
      rotationRiskByGw,
    };
  });

  return {
    players,
    teams: wire.teams,
    gameweeks: wire.gameweeks,
    teamFixtures: wire.teamFixtures,
    optimalXiXptsByGw: wire.optimalXiXptsByGw,
    clubHealthByTeamId: wire.clubHealthByTeamId,
    fdrDataset: wire.fdrDataset,
  };
}
