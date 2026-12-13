import type {
  FormationRowSpec,
  FormationSlotSpec,
  RealFormationId,
  RealFormationSpec,
  TacticalLineKind,
  TacticalRoleCode,
} from "@/lib/lineups-types";

type RowDef = {
  lineKind: TacticalLineKind;
  roles: readonly TacticalRoleCode[];
};

/**
 * All 12 real Premier League tactical shapes.
 * Because the goalkeeper stands at the TOP attacking DOWNWARD, real football
 * geometry places the team's RIGHT flank (`RB`, `RCB`, `RCM`, `RW`, `RST`) on
 * the viewer's LEFT and the team's LEFT flank (`LB`, `LCB`, `LCM`, `LW`, `LST`)
 * on the viewer's RIGHT.
 */
const RAW_FORMATIONS: ReadonlyArray<{
  id: RealFormationId;
  shape: readonly number[];
  rows: readonly RowDef[];
}> = [
  {
    id: "4-2-3-1",
    shape: [4, 2, 3, 1],
    rows: [
      { lineKind: "gk", roles: ["GK"] },
      { lineKind: "def", roles: ["RB", "RCB", "LCB", "LB"] },
      { lineKind: "dm", roles: ["RDM", "LDM"] },
      { lineKind: "am", roles: ["RW", "CAM", "LW"] },
      { lineKind: "fwd", roles: ["ST"] },
    ],
  },
  {
    id: "4-3-3",
    shape: [4, 3, 3],
    rows: [
      { lineKind: "gk", roles: ["GK"] },
      { lineKind: "def", roles: ["RB", "RCB", "LCB", "LB"] },
      { lineKind: "mid", roles: ["RCM", "CDM", "LCM"] },
      { lineKind: "fwd", roles: ["RW", "ST", "LW"] },
    ],
  },
  {
    id: "3-4-2-1",
    shape: [3, 4, 2, 1],
    rows: [
      { lineKind: "gk", roles: ["GK"] },
      { lineKind: "def", roles: ["RCB", "CB", "LCB"] },
      { lineKind: "mid", roles: ["RWB", "RCM", "LCM", "LWB"] },
      { lineKind: "am", roles: ["RAM", "LAM"] },
      { lineKind: "fwd", roles: ["ST"] },
    ],
  },
  {
    id: "3-5-2",
    shape: [3, 5, 2],
    rows: [
      { lineKind: "gk", roles: ["GK"] },
      { lineKind: "def", roles: ["RCB", "CB", "LCB"] },
      { lineKind: "mid", roles: ["RWB", "RCM", "CDM", "LCM", "LWB"] },
      { lineKind: "fwd", roles: ["RST", "LST"] },
    ],
  },
  {
    id: "3-4-3",
    shape: [3, 4, 3],
    rows: [
      { lineKind: "gk", roles: ["GK"] },
      { lineKind: "def", roles: ["RCB", "CB", "LCB"] },
      { lineKind: "mid", roles: ["RWB", "RCM", "LCM", "LWB"] },
      { lineKind: "fwd", roles: ["RW", "ST", "LW"] },
    ],
  },
  {
    id: "4-3-2-1",
    shape: [4, 3, 2, 1],
    rows: [
      { lineKind: "gk", roles: ["GK"] },
      { lineKind: "def", roles: ["RB", "RCB", "LCB", "LB"] },
      { lineKind: "mid", roles: ["RCM", "CDM", "LCM"] },
      { lineKind: "am", roles: ["RAM", "LAM"] },
      { lineKind: "fwd", roles: ["ST"] },
    ],
  },
  {
    id: "4-4-2",
    shape: [4, 4, 2],
    rows: [
      { lineKind: "gk", roles: ["GK"] },
      { lineKind: "def", roles: ["RB", "RCB", "LCB", "LB"] },
      { lineKind: "mid", roles: ["RM", "RCM", "LCM", "LM"] },
      { lineKind: "fwd", roles: ["RST", "LST"] },
    ],
  },
  {
    id: "4-1-4-1",
    shape: [4, 1, 4, 1],
    rows: [
      { lineKind: "gk", roles: ["GK"] },
      { lineKind: "def", roles: ["RB", "RCB", "LCB", "LB"] },
      { lineKind: "dm", roles: ["CDM"] },
      { lineKind: "am", roles: ["RW", "RCM", "LCM", "LW"] },
      { lineKind: "fwd", roles: ["ST"] },
    ],
  },
  {
    id: "4-4-1-1",
    shape: [4, 4, 1, 1],
    rows: [
      { lineKind: "gk", roles: ["GK"] },
      { lineKind: "def", roles: ["RB", "RCB", "LCB", "LB"] },
      { lineKind: "mid", roles: ["RM", "RCM", "LCM", "LM"] },
      { lineKind: "am", roles: ["CAM"] },
      { lineKind: "fwd", roles: ["ST"] },
    ],
  },
  {
    id: "5-3-2",
    shape: [5, 3, 2],
    rows: [
      { lineKind: "gk", roles: ["GK"] },
      { lineKind: "def", roles: ["RWB", "RCB", "CB", "LCB", "LWB"] },
      { lineKind: "mid", roles: ["RCM", "CDM", "LCM"] },
      { lineKind: "fwd", roles: ["RST", "LST"] },
    ],
  },
  {
    id: "5-4-1",
    shape: [5, 4, 1],
    rows: [
      { lineKind: "gk", roles: ["GK"] },
      { lineKind: "def", roles: ["RWB", "RCB", "CB", "LCB", "LWB"] },
      { lineKind: "mid", roles: ["RM", "RCM", "LCM", "LM"] },
      { lineKind: "fwd", roles: ["ST"] },
    ],
  },
  {
    id: "4-1-2-1-2",
    shape: [4, 1, 2, 1, 2],
    rows: [
      { lineKind: "gk", roles: ["GK"] },
      { lineKind: "def", roles: ["RB", "RCB", "LCB", "LB"] },
      { lineKind: "dm", roles: ["CDM"] },
      { lineKind: "mid", roles: ["RCM", "LCM"] },
      { lineKind: "am", roles: ["CAM"] },
      { lineKind: "fwd", roles: ["RST", "LST"] },
    ],
  },
];

function computeHorizontalCoords(count: number): number[] {
  if (count <= 1) return [0.5];
  if (count === 2) return [0.32, 0.68];
  if (count === 3) return [0.2, 0.5, 0.8];
  if (count === 4) return [0.13, 0.377, 0.623, 0.87];
  // 5 players across a wide line
  return [0.1, 0.3, 0.5, 0.7, 0.9];
}

function computeVerticalCoord(rowIndex: number, rowCount: number): number {
  if (rowCount <= 1) return 0.5;
  const topY = 0.09;
  const bottomY = 0.9;
  const ratio = rowIndex / (rowCount - 1);
  return Number((topY + ratio * (bottomY - topY)).toFixed(3));
}

function buildFormationSpec(
  raw: (typeof RAW_FORMATIONS)[number]
): RealFormationSpec {
  const rowCount = raw.rows.length;
  const rows: FormationRowSpec[] = [];
  const slots: FormationSlotSpec[] = [];
  let cursor = 0;

  raw.rows.forEach((rowDef, rowIndex) => {
    const xs = computeHorizontalCoords(rowDef.roles.length);
    const y = computeVerticalCoord(rowIndex, rowCount);
    const rowSlots: FormationSlotSpec[] = rowDef.roles.map((role, colIndex) => {
      const slotSpec: FormationSlotSpec = {
        slot: cursor++,
        role,
        lineKind: rowDef.lineKind,
        rowIndex,
        x: Number((xs[colIndex] ?? 0.5).toFixed(3)),
        y,
      };
      slots.push(slotSpec);
      return slotSpec;
    });

    rows.push({
      rowIndex,
      lineKind: rowDef.lineKind,
      slots: rowSlots,
    });
  });

  return {
    id: raw.id,
    shape: raw.shape,
    rowCount,
    rows,
    slots,
  };
}

export const REAL_FORMATIONS: readonly RealFormationSpec[] =
  RAW_FORMATIONS.map(buildFormationSpec);

export const REAL_FORMATION_IDS: readonly RealFormationId[] =
  REAL_FORMATIONS.map((f) => f.id);

const FORMATION_MAP = new Map<RealFormationId, RealFormationSpec>(
  REAL_FORMATIONS.map((f) => [f.id, f])
);

export const DEFAULT_REAL_FORMATION: RealFormationId = "4-2-3-1";

export function isRealFormationId(
  value: string | null | undefined
): value is RealFormationId {
  if (!value) return false;
  return FORMATION_MAP.has(value as RealFormationId);
}

export function normalizeRealFormation(
  value: string | null | undefined
): RealFormationId {
  if (value && isRealFormationId(value)) return value;
  return DEFAULT_REAL_FORMATION;
}

export function getRealFormationSpec(
  formation: string | null | undefined
): RealFormationSpec {
  const id = normalizeRealFormation(formation);
  return FORMATION_MAP.get(id) ?? REAL_FORMATIONS[0];
}

/**
 * Curated 2026/27 Premier League baseline formations used ONLY as the first-time
 * default before an Admin picks a club's shape (and always editable in 1 tap).
 */
const DEFAULT_CLUB_FORMATIONS: Readonly<Record<string, RealFormationId>> = {
  ARS: "4-3-3",
  AVL: "4-2-3-1",
  BHA: "4-2-3-1",
  BOU: "4-2-3-1",
  BRE: "4-2-3-1",
  CHE: "4-2-3-1",
  COV: "4-2-3-1",
  CRY: "3-4-2-1",
  EVE: "4-2-3-1",
  FUL: "4-2-3-1",
  HUL: "4-2-3-1",
  IPS: "4-2-3-1",
  LEE: "4-2-3-1",
  LIV: "4-2-3-1",
  MCI: "4-1-4-1",
  MUN: "3-4-2-1",
  NEW: "4-3-3",
  NFO: "4-2-3-1",
  SUN: "4-2-3-1",
  TOT: "4-3-3",
};

export function getDefaultClubFormation(
  clubShortName: string | null | undefined
): RealFormationId {
  const key = clubShortName?.trim().toUpperCase() ?? "";
  return DEFAULT_CLUB_FORMATIONS[key] ?? DEFAULT_REAL_FORMATION;
}
