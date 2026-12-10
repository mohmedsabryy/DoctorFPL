import type { FplPositionId } from "./fpl-rules";
import type {
  EvaluatedSquadLive,
  LivePlayerMeta,
  LiveSquadSlot,
  PlayerFixtureBadge,
} from "./live-scoring";
import type {
  LiveMiniLeaguePayload,
  LiveMiniLeagueStandingItem,
  WhatIfPlayerLiveStats,
} from "@/server/services/live-rank";

/**
 * Lossless wire codecs for `/live` secondary payloads:
 *
 * 1. `WhatIfCatalogWire`: tuple-encodes all ~680 Premier League players and
 *    active live event stats for Tab 4 (`What-If?`), shrinking the catalog
 *    from ~227 KB to ~45 KB and removing it completely from initial SSR HTML
 *    and 25-second background polls.
 * 2. `MiniLeagueWire`: deduplicates per-player runtime stats & fixtures across
 *    up to 50 mini-league managers so every manager's 15-player squad shrinks
 *    from ~15 KB to ~0.4 KB (~92-95% smaller) with 100% lossless hydration.
 */

const POS_SHORT_BY_ID: Record<FplPositionId, string> = {
  1: "GKP",
  2: "DEF",
  3: "MID",
  4: "FWD",
};

type CompactPlayerTuple = [
  number, // 0: id
  number, // 1: code
  string, // 2: webName
  number, // 3: teamId
  FplPositionId, // 4: positionId
  number, // 5: nowCost
  number, // 6: selectedByPercent
  string, // 7: status
];

type CompactWhatIfStatsTuple = [
  number, // 0: pts
  number, // 1: mins
  number, // 2: g
  number, // 3: a
  number, // 4: cs
  number, // 5: gc
  number, // 6: sv
  number, // 7: def
  number, // 8: bon
  number, // 9: yc
  number, // 10: rc
  number, // 11: og
  number, // 12: ps
  number, // 13: pm
  number, // 14: fc
  number, // 15: flags (1=fin, 2=started)
];

export type CompactWhatIfCatalogWire = {
  v: 1;
  gw: number;
  teams: Record<number, [number, string]>;
  players: CompactPlayerTuple[];
  stats: Record<number, CompactWhatIfStatsTuple>;
  updatedAt: string | null;
};

export function dehydrateWhatIfCatalog(input: {
  gameweekId: number;
  allPlayers: readonly LivePlayerMeta[];
  whatIfLiveStats: Record<number, WhatIfPlayerLiveStats>;
  updatedAt: string | null;
}): CompactWhatIfCatalogWire {
  const teams: Record<number, [number, string]> = {};
  const players: CompactPlayerTuple[] = [];

  for (const p of input.allPlayers) {
    if (!teams[p.teamId]) {
      teams[p.teamId] = [p.teamCode, p.teamShort];
    }
    players.push([
      p.id,
      p.code,
      p.webName,
      p.teamId,
      p.positionId,
      p.nowCost,
      p.selectedByPercent,
      p.status,
    ]);
  }

  const stats: Record<number, CompactWhatIfStatsTuple> = {};
  for (const [pidStr, st] of Object.entries(input.whatIfLiveStats)) {
    const flags = (st.fin ? 1 : 0) | (st.started ? 2 : 0);
    stats[Number(pidStr)] = [
      st.pts,
      st.mins,
      st.g,
      st.a,
      st.cs,
      st.gc,
      st.sv,
      st.def,
      st.bon,
      st.yc,
      st.rc,
      st.og,
      st.ps,
      st.pm,
      st.fc,
      flags,
    ];
  }

  return {
    v: 1,
    gw: input.gameweekId,
    teams,
    players,
    stats,
    updatedAt: input.updatedAt,
  };
}

export function hydrateWhatIfCatalog(wire: CompactWhatIfCatalogWire): {
  gameweekId: number;
  allPlayers: LivePlayerMeta[];
  whatIfLiveStats: Record<number, WhatIfPlayerLiveStats>;
  updatedAt: string | null;
} {
  const allPlayers: LivePlayerMeta[] = wire.players.map((row) => {
    const team = wire.teams[row[3]];
    const posId = row[4];
    return {
      id: row[0],
      code: row[1],
      webName: row[2],
      teamId: row[3],
      teamCode: team?.[0] ?? 0,
      teamShort: team?.[1] ?? "---",
      positionId: posId,
      positionShort: POS_SHORT_BY_ID[posId] ?? "MID",
      nowCost: row[5],
      selectedByPercent: row[6],
      status: row[7],
    };
  });

  const whatIfLiveStats: Record<number, WhatIfPlayerLiveStats> = {};
  for (const [pidStr, row] of Object.entries(wire.stats)) {
    const flags = row[15];
    whatIfLiveStats[Number(pidStr)] = {
      pts: row[0],
      mins: row[1],
      g: row[2],
      a: row[3],
      cs: row[4],
      gc: row[5],
      sv: row[6],
      def: row[7],
      bon: row[8],
      yc: row[9],
      rc: row[10],
      og: row[11],
      ps: row[12],
      pm: row[13],
      fc: row[14],
      fin: Boolean(flags & 1),
      started: Boolean(flags & 2),
    };
  }

  return {
    gameweekId: wire.gw,
    allPlayers,
    whatIfLiveStats,
    updatedAt: wire.updatedAt,
  };
}

// ---------------------------------------------------------------------------
// Mini-League Lossless Wire Codec (~90-95% reduction for 50-row leagues)
// ---------------------------------------------------------------------------

type SharedSlotRuntime = {
  positionId: FplPositionId;
  rawPoints: number;
  provisionalBonus: number;
  confirmedBonus: number;
  bps: number;
  bpsGapToBonus: number | null;
  bpsCushion: number | null;
  defconTarget: number | null;
  cleanSheet: boolean;
  minutes: number;
  allFixturesFinished: boolean;
  hasInPlayFixture: boolean;
  hasRemainingFixture: boolean;
  player: LivePlayerMeta | null;
  fixtures: PlayerFixtureBadge[];
  goals: number;
  assists: number;
  saves: number;
  defcon: number;
  yellowCards: number;
  redCards: number;
};

// [element, originalSlot, displaySlot, effectiveMultiplier, flags]
// flags: 1=isStarterOnPitch, 2=isActiveScoring, 4=isCaptain, 8=isViceCaptain,
//        16=viceCaptainActivated, 32=wasAutoSubbedIn, 64=wasAutoSubbedOut
type CompactSlotRef = [number, number, number, number, number];

type CompactEvaluatedSquad = Omit<
  EvaluatedSquadLive,
  "pitchStarters" | "benchSlots"
> & {
  s: CompactSlotRef[];
  b: CompactSlotRef[];
};

type CompactStandingItem = Omit<LiveMiniLeagueStandingItem, "squad"> & {
  squad: CompactEvaluatedSquad | null;
};

export type CompactMiniLeagueWire = Omit<
  LiveMiniLeaguePayload,
  | "standings"
  | "pinnedViewerRow"
  | "leagueLeader"
  | "chaseAboveRow"
  | "highlightRivals"
> & {
  v: 2;
  slotPool: Record<number, SharedSlotRuntime>;
  standings: CompactStandingItem[];
  pinnedViewerRow: CompactStandingItem | null;
  leagueLeader: CompactStandingItem | null;
  chaseAboveRow: CompactStandingItem | null;
  highlightRivals: CompactStandingItem[];
};

function encodeSlotRef(
  slot: LiveSquadSlot,
  slotPool: Record<number, SharedSlotRuntime>
): CompactSlotRef {
  if (!slotPool[slot.element]) {
    slotPool[slot.element] = {
      positionId: slot.positionId,
      rawPoints: slot.rawPoints,
      provisionalBonus: slot.provisionalBonus,
      confirmedBonus: slot.confirmedBonus,
      bps: slot.bps,
      bpsGapToBonus: slot.bpsGapToBonus,
      bpsCushion: slot.bpsCushion,
      defconTarget: slot.defconTarget,
      cleanSheet: slot.cleanSheet,
      minutes: slot.minutes,
      allFixturesFinished: slot.allFixturesFinished,
      hasInPlayFixture: slot.hasInPlayFixture,
      hasRemainingFixture: slot.hasRemainingFixture,
      player: slot.player,
      fixtures: slot.fixtures,
      goals: slot.goals,
      assists: slot.assists,
      saves: slot.saves,
      defcon: slot.defcon,
      yellowCards: slot.yellowCards,
      redCards: slot.redCards,
    };
  }
  const flags =
    (slot.isStarterOnPitch ? 1 : 0) |
    (slot.isActiveScoring ? 2 : 0) |
    (slot.isCaptain ? 4 : 0) |
    (slot.isViceCaptain ? 8 : 0) |
    (slot.viceCaptainActivated ? 16 : 0) |
    (slot.wasAutoSubbedIn ? 32 : 0) |
    (slot.wasAutoSubbedOut ? 64 : 0);
  return [
    slot.element,
    slot.originalSlot,
    slot.displaySlot,
    slot.effectiveMultiplier,
    flags,
  ];
}

function decodeSlotRef(
  ref: CompactSlotRef,
  slotPool: Record<number, SharedSlotRuntime>
): LiveSquadSlot {
  const [element, originalSlot, displaySlot, effectiveMultiplier, flags] = ref;
  const shared = slotPool[element];
  const rawPoints = shared?.rawPoints ?? 0;
  return {
    element,
    positionId: shared?.positionId ?? 3,
    originalSlot,
    displaySlot,
    isStarterOnPitch: Boolean(flags & 1),
    isActiveScoring: Boolean(flags & 2),
    isCaptain: Boolean(flags & 4),
    isViceCaptain: Boolean(flags & 8),
    effectiveMultiplier,
    viceCaptainActivated: Boolean(flags & 16),
    wasAutoSubbedIn: Boolean(flags & 32),
    wasAutoSubbedOut: Boolean(flags & 64),
    rawPoints,
    multipliedPoints: rawPoints * effectiveMultiplier,
    provisionalBonus: shared?.provisionalBonus ?? 0,
    confirmedBonus: shared?.confirmedBonus ?? 0,
    bps: shared?.bps ?? 0,
    bpsGapToBonus: shared?.bpsGapToBonus ?? null,
    bpsCushion: shared?.bpsCushion ?? null,
    defconTarget: shared?.defconTarget ?? null,
    cleanSheet: shared?.cleanSheet ?? false,
    minutes: shared?.minutes ?? 0,
    allFixturesFinished: shared?.allFixturesFinished ?? false,
    hasInPlayFixture: shared?.hasInPlayFixture ?? false,
    hasRemainingFixture: shared?.hasRemainingFixture ?? false,
    player: shared?.player ?? null,
    fixtures: shared?.fixtures ?? [],
    goals: shared?.goals ?? 0,
    assists: shared?.assists ?? 0,
    saves: shared?.saves ?? 0,
    defcon: shared?.defcon ?? 0,
    yellowCards: shared?.yellowCards ?? 0,
    redCards: shared?.redCards ?? 0,
  };
}

function compactStanding(
  item: LiveMiniLeagueStandingItem,
  slotPool: Record<number, SharedSlotRuntime>
): CompactStandingItem {
  if (!item.squad) {
    return { ...item, squad: null };
  }
  const { pitchStarters, benchSlots, ...restSquad } = item.squad;
  return {
    ...item,
    squad: {
      ...restSquad,
      s: pitchStarters.map((slot) => encodeSlotRef(slot, slotPool)),
      b: benchSlots.map((slot) => encodeSlotRef(slot, slotPool)),
    },
  };
}

function expandStanding(
  item: CompactStandingItem,
  slotPool: Record<number, SharedSlotRuntime>
): LiveMiniLeagueStandingItem {
  if (!item.squad) {
    return { ...item, squad: null };
  }
  const { s, b, ...restSquad } = item.squad;
  return {
    ...item,
    squad: {
      ...restSquad,
      pitchStarters: s.map((ref) => decodeSlotRef(ref, slotPool)),
      benchSlots: b.map((ref) => decodeSlotRef(ref, slotPool)),
    },
  };
}

export function dehydrateMiniLeaguePayload(
  payload: LiveMiniLeaguePayload
): CompactMiniLeagueWire {
  const slotPool: Record<number, SharedSlotRuntime> = {};
  return {
    v: 2,
    gameweekId: payload.gameweekId,
    league: payload.league,
    standings: payload.standings.map((item) => compactStanding(item, slotPool)),
    pinnedViewerRow: payload.pinnedViewerRow
      ? compactStanding(payload.pinnedViewerRow, slotPool)
      : null,
    leagueLeader: payload.leagueLeader
      ? compactStanding(payload.leagueLeader, slotPool)
      : null,
    chaseAboveRow: payload.chaseAboveRow
      ? compactStanding(payload.chaseAboveRow, slotPool)
      : null,
    highlightRivals: payload.highlightRivals.map((item) =>
      compactStanding(item, slotPool)
    ),
    insights: payload.insights,
    meta: payload.meta,
    slotPool,
  };
}

export function hydrateMiniLeaguePayload(
  wire: CompactMiniLeagueWire | LiveMiniLeaguePayload
): LiveMiniLeaguePayload {
  if (!("v" in wire) || !("slotPool" in wire)) {
    return wire;
  }
  return {
    gameweekId: wire.gameweekId,
    league: wire.league,
    standings: wire.standings.map((item) => expandStanding(item, wire.slotPool)),
    pinnedViewerRow: wire.pinnedViewerRow
      ? expandStanding(wire.pinnedViewerRow, wire.slotPool)
      : null,
    leagueLeader: wire.leagueLeader
      ? expandStanding(wire.leagueLeader, wire.slotPool)
      : null,
    chaseAboveRow: wire.chaseAboveRow
      ? expandStanding(wire.chaseAboveRow, wire.slotPool)
      : null,
    highlightRivals: (wire.highlightRivals ?? []).map((item) =>
      expandStanding(item, wire.slotPool)
    ),
    insights: wire.insights,
    meta: wire.meta,
  };
}
