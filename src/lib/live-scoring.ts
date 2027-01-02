import type { FplAutoSub, FplManagerPicks } from "./fpl-api";
import {
  computeProvisionalBonus,
  defconThresholdForPosition,
} from "./fpl-bonus";
import {
  applySubstitution,
  checkSubstitution,
  getFormationLabel,
  type FplPositionId,
} from "./fpl-rules";
import type { FplChipCode } from "./profile";
import type {
  LiveGwBundle,
  ProjectedFixture,
} from "@/server/services/live-matchday";

export type LivePlayerMeta = {
  id: number;
  code: number;
  webName: string;
  teamId: number;
  teamCode: number;
  teamShort: string;
  positionId: FplPositionId;
  positionShort: string;
  nowCost: number;
  selectedByPercent: number;
  status: string;
  /** Calibrated expected points per full fixture for live H2H comeback engine. */
  expectedMatchPoints?: number;
};

export type PlayerFixtureBadge = {
  fixtureId: number;
  opponentTeamId: number;
  opponentShort: string;
  isHome: boolean;
  kickoffTime: string | null;
  started: boolean;
  finished: boolean;
  homeScore: number | null;
  awayScore: number | null;
  minutesPlayed: number;
};

export type LivePlayerRuntime = {
  player: LivePlayerMeta;
  minutes: number;
  officialPoints: number;
  provisionalBonus: number;
  confirmedBonus: number;
  livePoints: number;
  bps: number;
  bpsGapToBonus: number | null;
  bpsCushion: number | null;
  defconTarget: number | null;
  goals: number;
  assists: number;
  cleanSheet: boolean;
  cleanSheetsCount: number;
  goalsConceded: number;
  saves: number;
  defcon: number;
  defconEarnedCount: number;
  yellowCards: number;
  redCards: number;
  ownGoals: number;
  penaltiesSaved: number;
  penaltiesMissed: number;
  fixtureCount: number;
  startedFixtures: number;
  finishedFixtures: number;
  allFixturesFinished: boolean;
  /** True when all GW fixtures are finished OR live with lineup minutes flowing (or Blank GW). */
  allFixturesStartedPlay: boolean;
  hasInPlayFixture: boolean;
  hasRemainingFixture: boolean;
  fixtures: PlayerFixtureBadge[];
};

export type LiveSquadSlot = {
  element: number;
  positionId: FplPositionId;
  originalSlot: number;
  displaySlot: number;
  isStarterOnPitch: boolean;
  isActiveScoring: boolean;
  isCaptain: boolean;
  isViceCaptain: boolean;
  effectiveMultiplier: number;
  viceCaptainActivated: boolean;
  wasAutoSubbedIn: boolean;
  wasAutoSubbedOut: boolean;
  rawPoints: number;
  multipliedPoints: number;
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

export type EvaluatedSquadLive = {
  activeChip: FplChipCode | null;
  formation: string;
  pitchStarters: LiveSquadSlot[];
  benchSlots: LiveSquadSlot[];
  grossGwPoints: number;
  preSubsGrossGwPoints: number;
  provisionalBonusTotal: number;
  transferHitCost: number;
  netGwPoints: number;
  preSubsNetGwPoints: number;
  preGwTotalPoints: number;
  liveTotalPoints: number;
  preSubsLiveTotalPoints: number;
  benchPoints: number;
  activeCaptainId: number | null;
  originalCaptainId: number | null;
  viceCaptainId: number | null;
  viceCaptainActivated: boolean;
  appliedAutoSubs: FplAutoSub[];
  playedScoringSlots: number;
  totalScoringSlots: number;
  inPlayScoringSlots: number;
  toPlayScoringSlots: number;
  remainingFixtureAppearances: number;
  multiplierByElement: Record<number, number>;
};

export type CompactCohortSquad = {
  entry: number;
  stratumIndex: number;
  preGwTotal: number;
  preGwRank: number;
  officialTableTotal: number;
  hitCost: number;
  chip: FplChipCode | null;
  captainId: number;
  viceId: number;
  elements: number[];
};

export type PlayerEoDualStat = {
  top10kEo: number;
  nearEo: number;
  nearOwn?: number;
  nearCap?: number;
  top10kOwn?: number;
  top10kCap?: number;
  own?: number;
};

export type SpotlightImpactCard = {
  player: LivePlayerMeta;
  rawPoints: number;
  multipliedPoints: number;
  userMultiplier: number;
  eoPercent: number;
  netImpactPoints: number;
  ranksSwung: number;
};

export type EdgeRadarKind =
  | "defcon_imminent"
  | "saves_imminent"
  | "bps_chasing"
  | "bps_fragile"
  | "mins_60_cs_imminent"
  | "mins_60_imminent"
  | "defcon_earned"
  | "defcon_narrow_miss"
  | "bonus_earned"
  | "bps_narrow_miss"
  | "saves_earned";

export type EdgeRadarItem = {
  id: string;
  kind: EdgeRadarKind;
  isLiveUrgent: boolean;
  tone: "positive" | "imminent" | "missed";
  player: LivePlayerMeta;
  multiplier: number;
  currentValue: number;
  targetValue: number;
  gapValue: number;
  bonusPoints: number;
  progressPercent: number;
};

export type MatchStakeOwnedPlayer = {
  player: LivePlayerMeta;
  multiplier: number;
  eoPercent: number;
  top10kEoPercent: number;
  rawPoints: number;
  multipliedPoints: number;
  netSwingNear: number;
  netSwingTop10k: number;
  ranksSwungNear: number;
  ranksSwungTop10k: number;
  minutes: number;
  goals: number;
  assists: number;
  cleanSheet: boolean;
  bonusPoints: number;
  isOfficialBonus: boolean;
  defconEarned: boolean;
  defconCur: number;
  defconTarget: number | null;
  savesEarned: number;
  yellowCards: number;
  redCards: number;
  bpsGapToBonus: number | null;
};

export type MatchStakeBenchPlayer = {
  player: LivePlayerMeta;
  rawPoints: number;
  minutes: number;
  goals: number;
  assists: number;
  cleanSheet: boolean;
  bonusPoints: number;
};

export type MatchStakeRivalPlayer = {
  player: LivePlayerMeta;
  ownershipPercent: number;
  captainPercent: number;
  eoPercent: number;
  userMultiplier: number;
  livePoints: number;
  netSwing: number;
  ranksSwung: number;
  goals: number;
  assists: number;
  cleanSheet: boolean;
  bonusPoints: number;
  defconEarned: boolean;
  savesEarned: number;
};

export type MatchDodgedRivalPlayer = {
  player: LivePlayerMeta;
  ownershipPercent: number;
  captainPercent: number;
  eoPercent: number;
  livePoints: number;
};

export type MatchRootForHint = {
  kind: "positive" | "danger";
  labelTarget: string;
  eventType: "goal" | "cs_keep" | "cs_break";
  ranksSwing: number;
};

export type MatchTakeaway = {
  kind:
    | "cs_helped"
    | "cs_hurt"
    | "cs_wipe_helped"
    | "cs_wipe_hurt"
    | "top_boost"
    | "top_threat";
  tone: "positive" | "negative";
  labelTarget: string;
  ranksSwing: number;
};

export type MatchdayStakeCard = {
  fixtureId: number;
  homeTeamId: number;
  homeShort: string;
  homeCode: number;
  awayTeamId: number;
  awayShort: string;
  awayCode: number;
  homeScore: number | null;
  awayScore: number | null;
  started: boolean;
  finished: boolean;
  minutes: number;
  kickoffTime: string | null;
  yourMatchPoints: number;
  nearRivalsAvgPoints: number;
  top10kRivalsAvgPoints: number;
  netMatchSwing: number;
  netMatchSwingTop10k: number;
  ranksSwungNear: number;
  ranksSwungTop10k: number;
  verdict: "positive" | "negative" | "neutral";
  verdictTop10k: "positive" | "negative" | "neutral";
  ownedActive: MatchStakeOwnedPlayer[];
  ownedBench: MatchStakeBenchPlayer[];
  rivalThreats: MatchStakeRivalPlayer[];
  rivalThreatsTop10k: MatchStakeRivalPlayer[];
  dodgedRivals: MatchDodgedRivalPlayer[];
  dodgedRivalsTop10k: MatchDodgedRivalPlayer[];
  rootForHints: MatchRootForHint[];
  rootForHintsTop10k: MatchRootForHint[];
  takeaway: MatchTakeaway | null;
  takeawayTop10k: MatchTakeaway | null;
};

export type ClubRankImpactRow = {
  teamId: number;
  teamCode: number;
  teamShort: string;
  yourPoints: number;
  nearAvgPoints: number;
  top10kAvgPoints: number;
  netPointsNear: number;
  netPointsTop10k: number;
  ranksSwungNear: number;
  csStatus: "locked" | "live_intact" | "wiped" | "upcoming" | "blank";
  yourCsCoverage: number;
  nearCsEoPercent: number;
  csRankSwing: number;
};

export type EoPlayerImpactRow = {
  player: LivePlayerMeta;
  livePoints: number;
  provisionalBonus: number;
  minutes: number;
  hasInPlayFixture: boolean;
  hasRemainingFixture: boolean;
  allFixturesFinished: boolean;
  fixtures: PlayerFixtureBadge[];
  userMultiplier: number;
  eoPercent: number;
  ownershipPercent: number;
  captainPercent: number;
  /** `(userMultiplier - eoPercent / 100) * livePoints` */
  netImpactPoints: number;
  /** Estimated World Rank places gained (+) or lost (-) by this player. */
  ranksSwung: number;
  /** Points swing per single additional point scored by this player (`userMultiplier - eo`). */
  leveragePerPoint: number;
};

export type EoBreakdownResult = {
  boosters: EoPlayerImpactRow[];
  boostersRemaining?: EoPlayerImpactRow[];
  threatsScored: EoPlayerImpactRow[];
  threatsRemaining: EoPlayerImpactRow[];
  rivalBlanks: EoPlayerImpactRow[];
};

export type RivalDiffReason =
  | "unique_yours"
  | "unique_rival"
  | "captain_edge_yours"
  | "captain_edge_rival";

export type RivalDiffEntry = {
  player: LivePlayerMeta;
  livePoints: number;
  viewerMultiplier: number;
  rivalMultiplier: number;
  netMultiplierEdge: number;
  netPointsSwing: number;
  reason: RivalDiffReason;
  hasInPlayFixture: boolean;
  hasRemainingFixture: boolean;
  fixtures: PlayerFixtureBadge[];
};

export type RivalComparisonSummary = {
  liveTotalDiff: number;
  liveGwNetDiff: number;
  yourDifferentials: RivalDiffEntry[];
  rivalDifferentials: RivalDiffEntry[];
  sharedActiveCount: number;
};

export type H2HComebackProjection = {
  mode: "league" | "gw";
  currentDiff: number;
  viewerRemainingSlots: number;
  rivalRemainingSlots: number;
  expectedSwingRemaining: number;
  projectedFinalDiff: number;
  winProbabilityPct: number;
  isSettled: boolean;
};

function asPositionId(raw: number): FplPositionId {
  if (raw === 1 || raw === 2 || raw === 3 || raw === 4) return raw;
  return 3;
}

function readStat(
  stats: Record<string, number | undefined> | undefined,
  key: string
): number {
  const v = stats?.[key];
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

/**
 * Projects `LiveGwBundle` + static `LivePlayerMeta` into a fast O(1) lookup map
 * with exact per-fixture provisional bonus (`computeProvisionalBonus`) that
 * automatically yields to official bonus once FPL confirms a fixture.
 */
export function buildLivePlayerMap(
  bundle: LiveGwBundle | null,
  players: readonly LivePlayerMeta[],
  teamShortById?: ReadonlyMap<number, string>
): Map<number, LivePlayerRuntime> {
  const map = new Map<number, LivePlayerRuntime>();
  const clubShorts = new Map<number, string>(teamShortById ?? []);
  for (const p of players) {
    if (!clubShorts.has(p.teamId)) {
      clubShorts.set(p.teamId, p.teamShort);
    }
  }

  const fixtures = bundle?.fixtures ?? [];
  const elementsById = new Map(
    (bundle?.live?.elements ?? []).map((el) => [el.id, el])
  );

  // Index fixtures by teamId
  const fixturesByTeam = new Map<number, ProjectedFixture[]>();
  for (const fix of fixtures) {
    const hList = fixturesByTeam.get(fix.team_h) ?? [];
    hList.push(fix);
    fixturesByTeam.set(fix.team_h, hList);

    const aList = fixturesByTeam.get(fix.team_a) ?? [];
    aList.push(fix);
    fixturesByTeam.set(fix.team_a, aList);
  }

  // Group players by teamId for per-fixture provisional BPS calculation
  const playersByTeam = new Map<number, LivePlayerMeta[]>();
  for (const p of players) {
    const list = playersByTeam.get(p.teamId) ?? [];
    list.push(p);
    playersByTeam.set(p.teamId, list);
  }

  const provisionalBonusByPlayer = new Map<number, number>();
  const bpsGapByPlayer = new Map<number, number>();
  const bpsCushionByPlayer = new Map<number, number>();
  const fixtureHasLiveLineup = new Set<number>();

  for (const fix of fixtures) {
    const isStarted = Boolean(fix.started) || fix.finished;
    if (!isStarted) continue;

    const participants = [
      ...(playersByTeam.get(fix.team_h) ?? []),
      ...(playersByTeam.get(fix.team_a) ?? []),
    ];
    if (participants.length === 0) continue;

    let hasConfirmedFixtureBonus = false;
    const bpsCandidates: Array<{
      playerId: number;
      minutes: number;
      bps: number;
      confirmedBonus: number;
    }> = [];

    for (const p of participants) {
      const el = elementsById.get(p.id);
      if (!el) continue;
      const fixStats =
        el.fixtureMap !== undefined
          ? (el.fixtureMap[String(fix.id)] as Record<string, number | undefined> | undefined)
          : el.stats;
      const mins = readStat(fixStats, "minutes");
      const confirmedBonus = readStat(fixStats, "bonus");
      const bps = readStat(fixStats, "bps");

      if (confirmedBonus > 0) {
        hasConfirmedFixtureBonus = true;
      }
      if (mins > 0) {
        bpsCandidates.push({ playerId: p.id, minutes: mins, bps, confirmedBonus });
      }
    }

    // Mark fixture as having live lineups flowing once finished OR at least 1
    // participant has `minutes > 0` (guards against kickoff 30-60s lag where
    // `started: true` arrives before FPL populates `minutes = 1` for starters).
    if (fix.finished || bpsCandidates.length > 0) {
      fixtureHasLiveLineup.add(fix.id);
    }

    const provisionalMap = !hasConfirmedFixtureBonus
      ? computeProvisionalBonus(bpsCandidates, {
          matchFinished: fix.finished,
        })
      : new Map<number, 1 | 2 | 3>();

    if (!hasConfirmedFixtureBonus) {
      for (const [playerId, bonusPts] of provisionalMap.entries()) {
        provisionalBonusByPlayer.set(
          playerId,
          (provisionalBonusByPlayer.get(playerId) ?? 0) + bonusPts
        );
      }
    }

    // Compute exact BPS cutoff (`minWinnerBps`) & first-outside (`maxNonWinnerBps`)
    if (bpsCandidates.length > 0) {
      let minWinnerBps = Number.POSITIVE_INFINITY;
      let maxNonWinnerBps = 0;

      for (const cand of bpsCandidates) {
        const won = hasConfirmedFixtureBonus
          ? cand.confirmedBonus > 0
          : provisionalMap.has(cand.playerId);
        if (won) {
          if (cand.bps < minWinnerBps) minWinnerBps = cand.bps;
        } else if (cand.bps > maxNonWinnerBps) {
          maxNonWinnerBps = cand.bps;
        }
      }

      if (Number.isFinite(minWinnerBps)) {
        for (const cand of bpsCandidates) {
          const won = hasConfirmedFixtureBonus
            ? cand.confirmedBonus > 0
            : provisionalMap.has(cand.playerId);
          if (won) {
            const cushion = Math.max(0, cand.bps - maxNonWinnerBps);
            const prev = bpsCushionByPlayer.get(cand.playerId);
            if (prev === undefined || cushion < prev) {
              bpsCushionByPlayer.set(cand.playerId, cushion);
            }
          } else {
            const gap = Math.max(1, minWinnerBps - cand.bps);
            const prev = bpsGapByPlayer.get(cand.playerId);
            if (prev === undefined || gap < prev) {
              bpsGapByPlayer.set(cand.playerId, gap);
            }
          }
        }
      }
    }
  }

  for (const player of players) {
    const el = elementsById.get(player.id);
    const stats = el?.stats;
    const teamFixtures = fixturesByTeam.get(player.teamId) ?? [];

    const fixtureCount = teamFixtures.length;
    let startedFixtures = 0;
    let startedLineupFixtures = 0;
    let finishedFixtures = 0;

    const badges: PlayerFixtureBadge[] = teamFixtures.map((fix) => {
      const isHome = fix.team_h === player.teamId;
      const oppId = isHome ? fix.team_a : fix.team_h;
      const started = Boolean(fix.started) || fix.finished;
      if (started) startedFixtures += 1;
      if (fixtureHasLiveLineup.has(fix.id)) startedLineupFixtures += 1;
      if (fix.finished) finishedFixtures += 1;

      const fixStats =
        el?.fixtureMap !== undefined
          ? (el.fixtureMap[String(fix.id)] as Record<string, number | undefined> | undefined)
          : stats;

      return {
        fixtureId: fix.id,
        opponentTeamId: oppId,
        opponentShort: clubShorts.get(oppId) ?? "---",
        isHome,
        kickoffTime: fix.kickoff_time,
        started,
        finished: fix.finished,
        homeScore: fix.team_h_score,
        awayScore: fix.team_a_score,
        minutesPlayed: readStat(fixStats, "minutes"),
      };
    });

    const allFixturesFinished =
      fixtureCount === 0 || finishedFixtures === fixtureCount;
    const allFixturesStartedPlay =
      fixtureCount === 0 || startedLineupFixtures === fixtureCount;
    const hasInPlayFixture = startedFixtures > finishedFixtures;
    const hasRemainingFixture = finishedFixtures < fixtureCount;

    const minutes = readStat(stats, "minutes");
    const officialPoints = readStat(stats, "total_points");
    const confirmedBonus = readStat(stats, "bonus");
    const provisionalBonus = provisionalBonusByPlayer.get(player.id) ?? 0;
    const livePoints = officialPoints + provisionalBonus;
    const goals = readStat(stats, "goals_scored");
    const assists = readStat(stats, "assists");
    const saves = readStat(stats, "saves");
    const defcon = readStat(stats, "defensive_contribution");
    const yellowCards = readStat(stats, "yellow_cards");
    const redCards = readStat(stats, "red_cards");
    const ownGoals = readStat(stats, "own_goals");
    const penaltiesSaved = readStat(stats, "penalties_saved");
    const penaltiesMissed = readStat(stats, "penalties_missed");
    const bps = readStat(stats, "bps");
    const canEarnCleanSheet = player.positionId <= 3;
    const rawCleanSheets = canEarnCleanSheet
      ? readStat(stats, "clean_sheets")
      : 0;
    const computedCleanSheets = canEarnCleanSheet
      ? badges.filter((b) => {
          if (!b.started || b.minutesPlayed < 60) return false;
          const conceded = b.isHome ? (b.awayScore ?? 0) : (b.homeScore ?? 0);
          return conceded === 0;
        }).length
      : 0;
    const cleanSheetsCount =
      rawCleanSheets > 0 ? rawCleanSheets : computedCleanSheets;
    const cleanSheet = cleanSheetsCount > 0;
    const rawGoalsConceded = readStat(stats, "goals_conceded");
    const computedGoalsConceded = badges.reduce((sum, b) => {
      if (!b.started || b.minutesPlayed <= 0) return sum;
      return sum + (b.isHome ? (b.awayScore ?? 0) : (b.homeScore ?? 0));
    }, 0);
    const goalsConceded =
      rawGoalsConceded > 0 ? rawGoalsConceded : computedGoalsConceded;
    const defconTarget = defconThresholdForPosition(player.positionShort);
    let defconEarnedCount = 0;
    if (defconTarget !== null) {
      if (el?.fixtureMap && Object.keys(el.fixtureMap).length > 0) {
        for (const fixStat of Object.values(el.fixtureMap)) {
          if ((fixStat.defensive_contribution ?? 0) >= defconTarget) {
            defconEarnedCount += 1;
          }
        }
      } else if (defcon >= defconTarget) {
        defconEarnedCount = 1;
      }
    }

    map.set(player.id, {
      player,
      minutes,
      officialPoints,
      provisionalBonus,
      confirmedBonus,
      livePoints,
      bps,
      bpsGapToBonus: bpsGapByPlayer.get(player.id) ?? null,
      bpsCushion: bpsCushionByPlayer.get(player.id) ?? null,
      defconTarget,
      goals,
      assists,
      cleanSheet,
      cleanSheetsCount,
      goalsConceded,
      saves,
      defcon,
      defconEarnedCount,
      yellowCards,
      redCards,
      ownGoals,
      penaltiesSaved,
      penaltiesMissed,
      fixtureCount,
      startedFixtures,
      finishedFixtures,
      allFixturesFinished,
      allFixturesStartedPlay,
      hasInPlayFixture,
      hasRemainingFixture,
      fixtures: badges,
    });
  }

  return map;
}

type WorkingSlot = {
  element: number;
  positionId: FplPositionId;
  originalSlot: number;
  isCaptain: boolean;
  isViceCaptain: boolean;
  officialMultiplier: number;
  runtime: LivePlayerRuntime | null;
};

function isSubEligibleZeroMinutes(slot: WorkingSlot): boolean {
  if (!slot.runtime) return false;
  return slot.runtime.minutes === 0 && slot.runtime.allFixturesStartedPlay;
}

/**
 * Evaluates a 15-player FPL squad in real time:
 * - Performs DGW-safe sequential automatic bench substitutions (`12..15`) ONLY
 *   once all of an absent starter's club fixtures in the Gameweek have finished.
 * - Preserves official `automaticSubs` badges after FPL finalizes the GW.
 * - Applies `2x` Captain / `3x` Triple Captain with automatic Vice-Captain
 *   failover when the Captain finishes the GW with `0` minutes.
 * - Supports `Bench Boost` (`15` active scoring slots) and transfer hit costs.
 */
export function evaluateSquadLive(
  picks: FplManagerPicks,
  livePlayers: ReadonlyMap<number, LivePlayerRuntime>,
  preGwTotalPoints: number,
  overrideHitCost?: number
): EvaluatedSquadLive {
  const activeChip = picks.activeChip;
  const isBenchBoost = activeChip === "bboost";
  const capMultiplier = activeChip === "3xc" ? 3 : 2;
  const transferHitCost =
    overrideHitCost ?? picks.entryHistory?.eventTransfersCost ?? 0;

  const sortedPicks = [...picks.picks].sort((a, b) => a.position - b.position);

  const working: WorkingSlot[] = sortedPicks.map((pick) => {
    const runtime = livePlayers.get(pick.element) ?? null;
    const posId = runtime ? runtime.player.positionId : asPositionId(3);
    return {
      element: pick.element,
      positionId: posId,
      originalSlot: pick.position,
      isCaptain: pick.isCaptain,
      isViceCaptain: pick.isViceCaptain,
      officialMultiplier: pick.multiplier,
      runtime,
    };
  });

  const officialAutoSubs = picks.automaticSubs ?? [];
  const officialInSet = new Set(officialAutoSubs.map((s) => s.elementIn));
  const officialOutSet = new Set(officialAutoSubs.map((s) => s.elementOut));

  let starters = working.filter((s) => s.originalSlot <= 11);
  let bench = working.filter((s) => s.originalSlot > 11);
  const liveAutoSubs: FplAutoSub[] = [...officialAutoSubs];
  const subbedInIds = new Set<number>(officialInSet);
  const subbedOutIds = new Set<number>(officialOutSet);

  // Only run live auto-subs when Bench Boost is inactive AND FPL hasn't already
  // finalized swaps into `picks` via `automatic_subs`.
  if (!isBenchBoost && officialAutoSubs.length === 0) {
    const starterSnapshot = [...starters];
    for (const starterSlot of starterSnapshot) {
      if (!isSubEligibleZeroMinutes(starterSlot)) continue;

      const starterRules = starters.map((s) => ({
        id: s.element,
        positionId: s.positionId,
      }));
      const benchRules = bench.map((b) => ({
        id: b.element,
        positionId: b.positionId,
      }));

      let chosenBench: WorkingSlot | null = null;
      for (const candidate of bench) {
        if (subbedInIds.has(candidate.element)) continue;
        if (subbedOutIds.has(candidate.element)) continue;
        if (isSubEligibleZeroMinutes(candidate)) continue;

        const verdict = checkSubstitution(
          starterRules,
          benchRules,
          starterSlot.element,
          candidate.element
        );
        if (verdict.allowed) {
          chosenBench = candidate;
          break;
        }
      }

      if (!chosenBench) continue;

      const swapped = applySubstitution(
        starters.map((s) => ({ ...s, id: s.element })),
        bench.map((b) => ({ ...b, id: b.element })),
        starterSlot.element,
        chosenBench.element
      );

      if (swapped) {
        starters = swapped.starters.map((item) => ({
          element: item.element,
          positionId: item.positionId,
          originalSlot: item.originalSlot,
          isCaptain: item.isCaptain,
          isViceCaptain: item.isViceCaptain,
          officialMultiplier: item.officialMultiplier,
          runtime: item.runtime,
        }));
        bench = swapped.bench.map((item) => ({
          element: item.element,
          positionId: item.positionId,
          originalSlot: item.originalSlot,
          isCaptain: item.isCaptain,
          isViceCaptain: item.isViceCaptain,
          officialMultiplier: item.officialMultiplier,
          runtime: item.runtime,
        }));
        subbedInIds.add(chosenBench.element);
        subbedOutIds.add(starterSlot.element);
        liveAutoSubs.push({
          elementIn: chosenBench.element,
          elementOut: starterSlot.element,
        });
      }
    }
  }

  // Order pitch starters visually by FPL positional lines: GKP -> DEF -> MID -> FWD
  starters.sort(
    (a, b) => a.positionId - b.positionId || a.originalSlot - b.originalSlot
  );

  // Determine Captain vs Vice-Captain active multiplier
  const captainSlot = working.find((s) => s.isCaptain) ?? null;
  const viceSlot = working.find((s) => s.isViceCaptain) ?? null;

  const officialVicePromoted = Boolean(
    captainSlot &&
      viceSlot &&
      captainSlot.officialMultiplier === 0 &&
      viceSlot.officialMultiplier >= 2
  );

  const captainLockedOut =
    officialVicePromoted ||
    (captainSlot ? isSubEligibleZeroMinutes(captainSlot) : true);
  const viceLockedOut = viceSlot ? isSubEligibleZeroMinutes(viceSlot) : true;

  let activeCaptainId: number | null = null;
  let viceCaptainActivated = false;

  if (!captainLockedOut && captainSlot) {
    activeCaptainId = captainSlot.element;
  } else if (captainLockedOut && !viceLockedOut && viceSlot) {
    activeCaptainId = viceSlot.element;
    viceCaptainActivated = true;
  }

  const multiplierByElement: Record<number, number> = {};
  const toSquadSlot = (
    slot: WorkingSlot,
    displaySlot: number,
    isStarterOnPitch: boolean
  ): LiveSquadSlot => {
    const isActiveScoring = isStarterOnPitch || isBenchBoost;
    let effectiveMultiplier = 0;
    if (isActiveScoring) {
      effectiveMultiplier =
        slot.element === activeCaptainId ? capMultiplier : 1;
    }

    multiplierByElement[slot.element] = effectiveMultiplier;

    const rt = slot.runtime;
    const rawPoints = rt?.livePoints ?? 0;
    const multipliedPoints = rawPoints * effectiveMultiplier;

    return {
      element: slot.element,
      positionId: slot.positionId,
      originalSlot: slot.originalSlot,
      displaySlot,
      isStarterOnPitch,
      isActiveScoring,
      isCaptain: slot.isCaptain,
      isViceCaptain: slot.isViceCaptain,
      effectiveMultiplier,
      viceCaptainActivated: slot.isViceCaptain && viceCaptainActivated,
      wasAutoSubbedIn: subbedInIds.has(slot.element),
      wasAutoSubbedOut: subbedOutIds.has(slot.element),
      rawPoints,
      multipliedPoints,
      provisionalBonus: rt?.provisionalBonus ?? 0,
      confirmedBonus: rt?.confirmedBonus ?? 0,
      bps: rt?.bps ?? 0,
      bpsGapToBonus: rt?.bpsGapToBonus ?? null,
      bpsCushion: rt?.bpsCushion ?? null,
      defconTarget: rt?.defconTarget ?? null,
      cleanSheet: rt?.cleanSheet ?? false,
      minutes: rt?.minutes ?? 0,
      allFixturesFinished: rt?.allFixturesFinished ?? false,
      hasInPlayFixture: rt?.hasInPlayFixture ?? false,
      hasRemainingFixture: rt?.hasRemainingFixture ?? false,
      player: rt?.player ?? null,
      fixtures: rt?.fixtures ?? [],
      goals: rt?.goals ?? 0,
      assists: rt?.assists ?? 0,
      saves: rt?.saves ?? 0,
      defcon: rt?.defcon ?? 0,
      yellowCards: rt?.yellowCards ?? 0,
      redCards: rt?.redCards ?? 0,
    };
  };

  const pitchStarters = starters.map((s, idx) => toSquadSlot(s, idx + 1, true));
  const benchSlots = bench.map((b, idx) => toSquadSlot(b, idx + 12, false));

  const allSlots = [...pitchStarters, ...benchSlots];
  const scoringSlots = allSlots.filter((s) => s.isActiveScoring);

  // Compute Pre-Subs Gross Points (original starting XI before live OR official auto-subs, original Captain only)
  const originalCapId = working.find((s) => s.isCaptain)?.element ?? null;
  let preSubsGrossGwPoints = 0;
  for (const w of working) {
    let inOriginalScoring = isBenchBoost || w.originalSlot <= 11;
    if (!isBenchBoost && officialAutoSubs.length > 0) {
      if (officialInSet.has(w.element)) inOriginalScoring = false;
      else if (officialOutSet.has(w.element)) inOriginalScoring = true;
    }
    if (!inOriginalScoring) continue;
    const mult = w.element === originalCapId ? capMultiplier : 1;
    preSubsGrossGwPoints += (w.runtime?.livePoints ?? 0) * mult;
  }

  let grossGwPoints = 0;
  let provisionalBonusTotal = 0;
  let playedScoringSlots = 0;
  let inPlayScoringSlots = 0;
  let toPlayScoringSlots = 0;
  let remainingFixtureAppearances = 0;

  for (const slot of scoringSlots) {
    grossGwPoints += slot.multipliedPoints;
    provisionalBonusTotal += slot.provisionalBonus * slot.effectiveMultiplier;

    if (slot.minutes > 0 || slot.allFixturesFinished) {
      playedScoringSlots += 1;
    }
    if (slot.hasInPlayFixture) {
      inPlayScoringSlots += 1;
    }

    const unplayedClubMatches = slot.fixtures.filter((f) => !f.started).length;
    if (unplayedClubMatches > 0 && !slot.hasInPlayFixture && slot.minutes === 0) {
      toPlayScoringSlots += 1;
    }
    remainingFixtureAppearances +=
      unplayedClubMatches * slot.effectiveMultiplier;
  }

  const benchPoints = isBenchBoost
    ? 0
    : benchSlots.reduce((sum, b) => sum + b.rawPoints, 0);

  const netGwPoints = grossGwPoints - transferHitCost;
  const preSubsNetGwPoints = preSubsGrossGwPoints - transferHitCost;
  const liveTotalPoints = preGwTotalPoints + netGwPoints;
  const preSubsLiveTotalPoints = preGwTotalPoints + preSubsNetGwPoints;
  const formation = getFormationLabel(pitchStarters);

  return {
    activeChip,
    formation,
    pitchStarters,
    benchSlots,
    grossGwPoints,
    preSubsGrossGwPoints,
    provisionalBonusTotal,
    transferHitCost,
    netGwPoints,
    preSubsNetGwPoints,
    preGwTotalPoints,
    liveTotalPoints,
    preSubsLiveTotalPoints,
    benchPoints,
    activeCaptainId,
    originalCaptainId: captainSlot?.element ?? null,
    viceCaptainId: viceSlot?.element ?? null,
    viceCaptainActivated,
    appliedAutoSubs: liveAutoSubs,
    playedScoringSlots,
    totalScoringSlots: scoringSlots.length,
    inPlayScoringSlots,
    toPlayScoringSlots,
    remainingFixtureAppearances,
    multiplierByElement,
  };
}

/**
 * Fast inner-loop evaluator for Cohort squads producing BOTH Pre-Subs and
 * Post-Subs live totals, captain points, and active post-sub multipliers.
 */
export function evaluateCompactCohortSquad(
  squad: CompactCohortSquad,
  livePlayers: ReadonlyMap<number, LivePlayerRuntime>
): {
  preSubsNetGw: number;
  postSubsNetGw: number;
  preSubsLiveTotal: number;
  postSubsLiveTotal: number;
  captainContribution: number;
  activeMultipliers: Array<[number, number]>;
} {
  const isBenchBoost = squad.chip === "bboost";
  const capMult = squad.chip === "3xc" ? 3 : 2;

  const slots = squad.elements.map((elId, idx) => {
    const rt = livePlayers.get(elId) ?? null;
    return {
      id: elId,
      positionId: rt ? rt.player.positionId : (3 as FplPositionId),
      originalSlot: idx + 1,
      rt,
      lockedZero: rt ? rt.minutes === 0 && rt.allFixturesStartedPlay : false,
    };
  });

  // Pre-subs calculation (original XI, original captain)
  let preSubsGross = 0;
  const origScoring = isBenchBoost ? slots : slots.slice(0, 11);
  for (const s of origScoring) {
    const m = s.id === squad.captainId ? capMult : 1;
    preSubsGross += (s.rt?.livePoints ?? 0) * m;
  }

  let starters = slots.slice(0, 11);
  let bench = slots.slice(11, 15);
  const usedSubs = new Set<number>();

  if (!isBenchBoost && starters.length === 11 && bench.length > 0) {
    const initialStarters = [...starters];
    for (const s of initialStarters) {
      if (!s.lockedZero) continue;
      let chosen: (typeof slots)[number] | null = null;
      for (const b of bench) {
        if (usedSubs.has(b.id) || b.lockedZero) continue;
        if (checkSubstitution(starters, bench, s.id, b.id).allowed) {
          chosen = b;
          break;
        }
      }
      if (!chosen) continue;
      const swapped = applySubstitution(starters, bench, s.id, chosen.id);
      if (swapped) {
        starters = swapped.starters;
        bench = swapped.bench;
        usedSubs.add(chosen.id);
      }
    }
  }

  const capSlot = slots.find((x) => x.id === squad.captainId) ?? null;
  const viceSlot = slots.find((x) => x.id === squad.viceId) ?? null;

  const activeCaptainId =
    capSlot && !capSlot.lockedZero
      ? capSlot.id
      : viceSlot && !viceSlot.lockedZero
        ? viceSlot.id
        : null;

  const scoring = isBenchBoost ? slots : starters;
  let postSubsGross = 0;
  let captainContribution = 0;
  const activeMultipliers: Array<[number, number]> = [];

  for (const s of scoring) {
    const mult = s.id === activeCaptainId ? capMult : 1;
    activeMultipliers.push([s.id, mult]);
    const pts = (s.rt?.livePoints ?? 0) * mult;
    postSubsGross += pts;
    if (s.id === activeCaptainId) {
      captainContribution = pts;
    }
  }

  const preSubsNetGw = preSubsGross - squad.hitCost;
  const postSubsNetGw = postSubsGross - squad.hitCost;

  return {
    preSubsNetGw,
    postSubsNetGw,
    preSubsLiveTotal: squad.preGwTotal + preSubsNetGw,
    postSubsLiveTotal: squad.preGwTotal + postSubsNetGw,
    captainContribution,
    activeMultipliers,
  };
}

/**
 * Computes Effective Ownership (`EO%`) gain drivers & threats relative to any
 * cohort tier (`Near My Rank` or `Top 10k`).
 */
export function computeEoBreakdown(
  userEval: EvaluatedSquadLive,
  eoStatsByPlayer: ReadonlyMap<
    number,
    { eoFraction: number; ownershipFraction: number; captainFraction: number }
  >,
  livePlayers: ReadonlyMap<number, LivePlayerRuntime>
): EoBreakdownResult {
  const boosters: EoPlayerImpactRow[] = [];
  const boostersRemaining: EoPlayerImpactRow[] = [];
  const threatsScored: EoPlayerImpactRow[] = [];
  const threatsRemaining: EoPlayerImpactRow[] = [];
  const rivalBlanks: EoPlayerImpactRow[] = [];

  for (const [playerId, rt] of livePlayers.entries()) {
    const userMult = userEval.multiplierByElement[playerId] ?? 0;
    const tierStat = eoStatsByPlayer.get(playerId);
    const eoFraction =
      tierStat?.eoFraction ?? rt.player.selectedByPercent / 100;
    const ownershipFraction =
      tierStat?.ownershipFraction ?? rt.player.selectedByPercent / 100;
    const captainFraction = tierStat?.captainFraction ?? 0;

    if (userMult === 0 && eoFraction < 0.05) continue;

    const leverage = userMult - eoFraction;
    const netImpactPoints =
      Math.round(leverage * rt.livePoints * 10) / 10;
    const isRuledOut =
      rt.player.status === "i" ||
      rt.player.status === "s" ||
      rt.player.status === "u" ||
      rt.player.status === "n";
    const canStillPlay =
      (rt.hasRemainingFixture || rt.hasInPlayFixture) &&
      (!isRuledOut || (rt.hasInPlayFixture && rt.minutes > 0));

    const row: EoPlayerImpactRow = {
      player: rt.player,
      livePoints: rt.livePoints,
      provisionalBonus: rt.provisionalBonus,
      minutes: rt.minutes,
      hasInPlayFixture: rt.hasInPlayFixture,
      hasRemainingFixture: rt.hasRemainingFixture,
      allFixturesFinished: rt.allFixturesFinished,
      fixtures: rt.fixtures,
      userMultiplier: userMult,
      eoPercent: Math.round(eoFraction * 1000) / 10,
      ownershipPercent: Math.round(ownershipFraction * 1000) / 10,
      captainPercent: Math.round(captainFraction * 1000) / 10,
      netImpactPoints,
      ranksSwung: 0,
      leveragePerPoint: Math.round(leverage * 100) / 100,
    };

    if (leverage > 0.05) {
      // Only call a player a scored rank booster if they genuinely returned (`>= 4` pts)
      // or produced a meaningful net gain (`>= 2.5` pts) — never 1-pt or 2-pt blanks!
      if (
        (rt.livePoints >= 4 && netImpactPoints >= 1.0) ||
        netImpactPoints >= 2.5
      ) {
        boosters.push(row);
      } else if (leverage >= 0.08 && canStillPlay) {
        boostersRemaining.push(row);
      }
    } else if (leverage < -0.06) {
      if (
        (rt.livePoints >= 4 && netImpactPoints <= -0.8) ||
        netImpactPoints <= -2.0
      ) {
        threatsScored.push(row);
      } else if (canStillPlay) {
        threatsRemaining.push(row);
      } else if (
        rt.allFixturesFinished &&
        Math.abs(leverage) >= 0.18 &&
        rt.livePoints <= 3
      ) {
        rivalBlanks.push(row);
      }
    }
  }

  boosters.sort(
    (a, b) =>
      b.netImpactPoints - a.netImpactPoints ||
      b.livePoints - a.livePoints
  );

  boostersRemaining.sort(
    (a, b) =>
      b.leveragePerPoint - a.leveragePerPoint ||
      b.livePoints - a.livePoints
  );

  threatsScored.sort(
    (a, b) =>
      a.netImpactPoints - b.netImpactPoints ||
      Math.abs(b.leveragePerPoint) - Math.abs(a.leveragePerPoint) ||
      b.eoPercent - a.eoPercent
  );

  threatsRemaining.sort(
    (a, b) =>
      Math.abs(b.leveragePerPoint) - Math.abs(a.leveragePerPoint) ||
      b.eoPercent - a.eoPercent
  );

  rivalBlanks.sort(
    (a, b) =>
      Math.abs(b.leveragePerPoint) - Math.abs(a.leveragePerPoint) ||
      b.eoPercent - a.eoPercent
  );

  return {
    boosters: boosters.slice(0, 12),
    boostersRemaining: boostersRemaining.slice(0, 12),
    threatsScored: threatsScored.slice(0, 16),
    threatsRemaining: threatsRemaining.slice(0, 16),
    rivalBlanks: rivalBlanks.slice(0, 8),
  };
}

/**
 * Compares the viewer's active live squad against a Mini-League rival's live
 * squad, surfacing exact multiplier differentials (`2x vs 1x`, `1x vs 0x`, etc.).
 */
export function compareViewerWithRival(
  viewer: EvaluatedSquadLive,
  rival: EvaluatedSquadLive,
  livePlayers: ReadonlyMap<number, LivePlayerRuntime>
): RivalComparisonSummary {
  const allElementIds = new Set<number>([
    ...Object.keys(viewer.multiplierByElement).map(Number),
    ...Object.keys(rival.multiplierByElement).map(Number),
  ]);

  const yourDifferentials: RivalDiffEntry[] = [];
  const rivalDifferentials: RivalDiffEntry[] = [];
  let sharedActiveCount = 0;

  for (const elId of allElementIds) {
    const vMult = viewer.multiplierByElement[elId] ?? 0;
    const rMult = rival.multiplierByElement[elId] ?? 0;
    if (vMult === 0 && rMult === 0) continue;

    if (vMult === rMult) {
      sharedActiveCount += 1;
      continue;
    }

    const rt = livePlayers.get(elId);
    if (!rt) continue;

    const edge = vMult - rMult;
    const reason: RivalDiffReason =
      edge > 0
        ? rMult === 0
          ? "unique_yours"
          : "captain_edge_yours"
        : vMult === 0
          ? "unique_rival"
          : "captain_edge_rival";
    const entry: RivalDiffEntry = {
      player: rt.player,
      livePoints: rt.livePoints,
      viewerMultiplier: vMult,
      rivalMultiplier: rMult,
      netMultiplierEdge: edge,
      netPointsSwing: edge * rt.livePoints,
      reason,
      hasInPlayFixture: rt.hasInPlayFixture,
      hasRemainingFixture: rt.hasRemainingFixture,
      fixtures: rt.fixtures,
    };

    if (edge > 0) {
      yourDifferentials.push(entry);
    } else {
      rivalDifferentials.push(entry);
    }
  }

  yourDifferentials.sort(
    (a, b) =>
      b.netPointsSwing - a.netPointsSwing ||
      b.netMultiplierEdge - a.netMultiplierEdge
  );
  rivalDifferentials.sort(
    (a, b) =>
      a.netPointsSwing - b.netPointsSwing ||
      a.netMultiplierEdge - b.netMultiplierEdge
  );

  return {
    liveTotalDiff: viewer.liveTotalPoints - rival.liveTotalPoints,
    liveGwNetDiff: viewer.netGwPoints - rival.netGwPoints,
    yourDifferentials,
    rivalDifferentials,
    sharedActiveCount,
  };
}

function approxNormalCdf(z: number): number {
  const clamped = Math.max(-6, Math.min(6, z));
  const t = 1 / (1 + 0.2316419 * Math.abs(clamped));
  const d = 0.3989422804 * Math.exp((-clamped * clamped) / 2);
  const p =
    d *
    t *
    (0.31938153 +
      t *
        (-0.356563782 +
          t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return clamped >= 0 ? 1 - p : p;
}

/**
 * DoctorFPL xPts Live H2H Comeback & Win Probability Engine.
 * Evaluates unstarted & in-play differential slots between `viewer` and `rival`
 * to estimate remaining expected point swing and probability of finishing ahead
 * in either the current Gameweek duel or the overall Mini-League race.
 */
export function computeH2HComebackProjection(
  viewer: EvaluatedSquadLive,
  rival: EvaluatedSquadLive,
  mode: "league" | "gw",
  overrideCurrentDiff?: number
): H2HComebackProjection {
  const currentDiff =
    overrideCurrentDiff !== undefined
      ? overrideCurrentDiff
      : mode === "league"
        ? viewer.liveTotalPoints - rival.liveTotalPoints
        : viewer.netGwPoints - rival.netGwPoints;

  const slotByEl = new Map<number, LiveSquadSlot>();
  for (const s of [
    ...viewer.pitchStarters,
    ...viewer.benchSlots,
    ...rival.pitchStarters,
    ...rival.benchSlots,
  ]) {
    if (!slotByEl.has(s.element)) {
      slotByEl.set(s.element, s);
    }
  }

  const allIds = new Set<number>([
    ...Object.keys(viewer.multiplierByElement).map(Number),
    ...Object.keys(rival.multiplierByElement).map(Number),
  ]);

  let viewerRemainingSlots = 0;
  let rivalRemainingSlots = 0;
  let expectedSwingRemaining = 0;
  let varianceSum = 0;

  for (const elId of allIds) {
    const vMult = viewer.multiplierByElement[elId] ?? 0;
    const rMult = rival.multiplierByElement[elId] ?? 0;
    const edge = vMult - rMult;
    if (edge === 0) continue;

    const slot = slotByEl.get(elId);
    if (!slot) continue;

    let remWeight = 0;
    for (const fix of slot.fixtures) {
      if (!fix.started) {
        remWeight += 1;
      } else if (!fix.finished) {
        const remFrac = Math.max(0.1, (90 - Math.min(85, fix.minutesPlayed)) / 90);
        remWeight += remFrac * 0.65;
      }
    }

    if (remWeight <= 0) continue;

    if (edge > 0) {
      viewerRemainingSlots += Math.ceil(remWeight) * edge;
    } else {
      rivalRemainingSlots += Math.ceil(remWeight) * Math.abs(edge);
    }

    const baseXpts = slot.player?.expectedMatchPoints ?? 3.8;
    expectedSwingRemaining += baseXpts * remWeight * edge;
    // Per-player match std dev ~2.75 pts scaled by multiplier edge & remaining fraction
    const sigma = 2.75 * Math.sqrt(remWeight) * Math.abs(edge);
    varianceSum += sigma * sigma;
  }

  const isSettled = viewerRemainingSlots === 0 && rivalRemainingSlots === 0;
  const roundedSwing = Math.round(expectedSwingRemaining * 10) / 10;
  const projectedFinalDiff = Math.round((currentDiff + expectedSwingRemaining) * 10) / 10;

  let winProbabilityPct: number;
  if (isSettled) {
    winProbabilityPct = currentDiff > 0 ? 100 : currentDiff < 0 ? 0 : 50;
  } else {
    const std = Math.max(2.2, Math.sqrt(varianceSum));
    const prob = approxNormalCdf(projectedFinalDiff / std);
    winProbabilityPct = Math.max(1, Math.min(99, Math.round(prob * 100)));
  }

  return {
    mode,
    currentDiff,
    viewerRemainingSlots,
    rivalRemainingSlots,
    expectedSwingRemaining: roundedSwing,
    projectedFinalDiff,
    winProbabilityPct,
    isSettled,
  };
}

/**
 * Builds DoctorFPL's proprietary "Edge-of-Points Radar" (`One-Action Away`),
 * surfacing live threshold alerts (`9/10 DEFCON`, `2/3 Saves`, `2 BPS off bonus`,
 * `56/60 mins`) during live play AND exact earned/narrowly-missed outcomes post-match.
 */
export function buildSquadEdgeRadar(squad: EvaluatedSquadLive): EdgeRadarItem[] {
  const items: EdgeRadarItem[] = [];
  const activeSlots = [...squad.pitchStarters, ...squad.benchSlots].filter(
    (s) => s.isActiveScoring && s.player !== null
  );

  for (const slot of activeSlots) {
    const p = slot.player!;
    const mult = slot.effectiveMultiplier;

    // 1. Live 60-minute appearance (+ CS only for GKP/DEF/MID when match CS is still intact)
    const inPlayFix = slot.fixtures.find((f) => f.started && !f.finished);
    const activeInPlayMinutes = inPlayFix
      ? inPlayFix.minutesPlayed
      : slot.minutes;
    if (
      slot.hasInPlayFixture &&
      slot.redCards === 0 &&
      activeInPlayMinutes >= 45 &&
      activeInPlayMinutes < 60
    ) {
      const concededInPlay = inPlayFix
        ? inPlayFix.isHome
          ? (inPlayFix.awayScore ?? 0)
          : (inPlayFix.homeScore ?? 0)
        : 1;
      const canLockCs = p.positionId <= 3 && concededInPlay === 0;
      const rawPointsAt60 = canLockCs ? (p.positionId <= 2 ? 5 : 2) : 1;

      items.push({
        id: `m60-${p.id}`,
        kind: canLockCs ? "mins_60_cs_imminent" : "mins_60_imminent",
        isLiveUrgent: true,
        tone: "imminent",
        player: p,
        multiplier: mult,
        currentValue: activeInPlayMinutes,
        targetValue: 60,
        gapValue: 60 - activeInPlayMinutes,
        bonusPoints: rawPointsAt60 * mult,
        progressPercent: Math.round((activeInPlayMinutes / 60) * 100),
      });
    }

    // 2. DEFCON progress (`10` DEF / `12` MID-FWD)
    if (slot.defconTarget !== null && slot.defcon > 0) {
      const target = slot.defconTarget;
      const gap = target - slot.defcon;
      if (gap <= 0) {
        items.push({
          id: `defcon-won-${p.id}`,
          kind: "defcon_earned",
          isLiveUrgent: slot.hasInPlayFixture,
          tone: "positive",
          player: p,
          multiplier: mult,
          currentValue: slot.defcon,
          targetValue: target,
          gapValue: 0,
          bonusPoints: 2 * mult,
          progressPercent: 100,
        });
      } else if (slot.hasInPlayFixture && gap <= 3) {
        items.push({
          id: `defcon-near-${p.id}`,
          kind: "defcon_imminent",
          isLiveUrgent: true,
          tone: "imminent",
          player: p,
          multiplier: mult,
          currentValue: slot.defcon,
          targetValue: target,
          gapValue: gap,
          bonusPoints: 2 * mult,
          progressPercent: Math.round((slot.defcon / target) * 100),
        });
      } else if (slot.allFixturesFinished && gap <= 2) {
        items.push({
          id: `defcon-miss-${p.id}`,
          kind: "defcon_narrow_miss",
          isLiveUrgent: false,
          tone: "missed",
          player: p,
          multiplier: mult,
          currentValue: slot.defcon,
          targetValue: target,
          gapValue: gap,
          bonusPoints: 2 * mult,
          progressPercent: Math.round((slot.defcon / target) * 100),
        });
      }
    }

    // 3. Goalkeeper Saves (`+1` every 3 saves)
    if (p.positionId === 1 && slot.saves > 0) {
      const rem = slot.saves % 3;
      if (slot.hasInPlayFixture && rem === 2) {
        const nextTarget = slot.saves + 1;
        items.push({
          id: `saves-near-${p.id}`,
          kind: "saves_imminent",
          isLiveUrgent: true,
          tone: "imminent",
          player: p,
          multiplier: mult,
          currentValue: slot.saves,
          targetValue: nextTarget,
          gapValue: 1,
          bonusPoints: 1 * mult,
          progressPercent: Math.round((slot.saves / nextTarget) * 100),
        });
      } else if (slot.saves >= 3) {
        items.push({
          id: `saves-won-${p.id}`,
          kind: "saves_earned",
          isLiveUrgent: false,
          tone: "positive",
          player: p,
          multiplier: mult,
          currentValue: slot.saves,
          targetValue: Math.floor(slot.saves / 3) * 3,
          gapValue: 0,
          bonusPoints: Math.floor(slot.saves / 3) * mult,
          progressPercent: 100,
        });
      }
    }

    // 4. BPS Bonus Race (`confirmed` / `provisional` / `chasing` / `narrow miss`)
    const totalBonus = slot.confirmedBonus > 0 ? slot.confirmedBonus : slot.provisionalBonus;
    if (totalBonus > 0) {
      const fragile =
        slot.hasInPlayFixture &&
        slot.confirmedBonus === 0 &&
        slot.bpsCushion !== null &&
        slot.bpsCushion <= 3;

      items.push({
        id: `bps-in-${p.id}`,
        kind: fragile ? "bps_fragile" : "bonus_earned",
        isLiveUrgent: fragile,
        tone: fragile ? "imminent" : "positive",
        player: p,
        multiplier: mult,
        currentValue: slot.bps,
        targetValue: slot.bps,
        gapValue: slot.bpsCushion ?? 0,
        bonusPoints: totalBonus * mult,
        progressPercent: 100,
      });
    } else if (slot.bpsGapToBonus !== null && slot.minutes > 0) {
      if (slot.hasInPlayFixture && slot.bpsGapToBonus <= 6) {
        const target = slot.bps + slot.bpsGapToBonus;
        items.push({
          id: `bps-chase-${p.id}`,
          kind: "bps_chasing",
          isLiveUrgent: true,
          tone: "imminent",
          player: p,
          multiplier: mult,
          currentValue: slot.bps,
          targetValue: target,
          gapValue: slot.bpsGapToBonus,
          bonusPoints: 1 * mult,
          progressPercent: Math.round((slot.bps / Math.max(1, target)) * 100),
        });
      } else if (slot.allFixturesFinished && slot.bpsGapToBonus <= 5) {
        const target = slot.bps + slot.bpsGapToBonus;
        items.push({
          id: `bps-miss-${p.id}`,
          kind: "bps_narrow_miss",
          isLiveUrgent: false,
          tone: "missed",
          player: p,
          multiplier: mult,
          currentValue: slot.bps,
          targetValue: target,
          gapValue: slot.bpsGapToBonus,
          bonusPoints: 1 * mult,
          progressPercent: Math.round((slot.bps / Math.max(1, target)) * 100),
        });
      }
    }
  }

  const toneOrder: Record<EdgeRadarItem["tone"], number> = {
    imminent: 0,
    positive: 1,
    missed: 2,
  };

  items.sort(
    (a, b) =>
      Number(b.isLiveUrgent) - Number(a.isLiveUrgent) ||
      toneOrder[a.tone] - toneOrder[b.tone] ||
      b.bonusPoints - a.bonusPoints
  );

  return items.slice(0, 10);
}

/**
 * Builds Match Impact cards for every Premier League fixture in the Gameweek:
 * - Calibrated dual-lens (`Near-Rank` & `Top 10k`) rank swings via `whatIfCurve`
 * - Your active starters & bench players with individual rank impact & match tags
 * - Meaningful Rival Threats (`>= 5` pts or high damage) and Finished-Match Dodged Rival Blanks
 * - State-aware bottom intelligence: forward-looking Root-For stakes (`Upcoming/Live` ONLY)
 *   vs honest post-match Turning Point Takeaway (`FT` ONLY).
 */
export function buildMatchdayStakes(params: {
  fixtures: ReadonlyArray<{
    id: number;
    homeTeamId: number;
    homeShort: string;
    homeCode: number;
    awayTeamId: number;
    awayShort: string;
    awayCode: number;
    homeScore: number | null;
    awayScore: number | null;
    started: boolean;
    finished: boolean;
    minutes: number;
    kickoffTime: string | null;
  }>;
  userEval: EvaluatedSquadLive;
  playerEoMap: Record<number, PlayerEoDualStat>;
  livePlayers: ReadonlyMap<number, LivePlayerRuntime>;
  ranksPerPoint?: number;
  whatIfCurve?: readonly WhatIfCurvePoint[];
  postSubsRank?: number;
}): MatchdayStakeCard[] {
  const {
    fixtures,
    userEval,
    playerEoMap,
    livePlayers,
    ranksPerPoint = 15_000,
    whatIfCurve,
    postSubsRank,
  } = params;

  const computeRealizedSwing = (exactNetPts: number): number => {
    if (Math.abs(exactNetPts) < 0.05) return 0;
    if (whatIfCurve && whatIfCurve.length > 0 && postSubsRank !== undefined) {
      const rankWithout = lookupWhatIfCurveRank(
        userEval.liveTotalPoints - exactNetPts,
        whatIfCurve,
        postSubsRank
      );
      return rankWithout - postSubsRank;
    }
    return Math.round(exactNetPts * ranksPerPoint);
  };

  const computeHypotheticalSwing = (exactNetPts: number): number => {
    if (Math.abs(exactNetPts) < 0.05) return 0;
    if (whatIfCurve && whatIfCurve.length > 0 && postSubsRank !== undefined) {
      const rankWith = lookupWhatIfCurveRank(
        userEval.liveTotalPoints + exactNetPts,
        whatIfCurve,
        postSubsRank
      );
      return postSubsRank - rankWith;
    }
    return Math.round(exactNetPts * ranksPerPoint);
  };

  const benchIds = new Set(
    userEval.benchSlots
      .filter((slot) => !slot.isActiveScoring)
      .map((slot) => slot.element)
  );

  const byTeam = new Map<number, LivePlayerRuntime[]>();
  for (const rt of livePlayers.values()) {
    const list = byTeam.get(rt.player.teamId) ?? [];
    list.push(rt);
    byTeam.set(rt.player.teamId, list);
  }

  const cards: MatchdayStakeCard[] = fixtures.map((fix) => {
    const homePool = byTeam.get(fix.homeTeamId) ?? [];
    const awayPool = byTeam.get(fix.awayTeamId) ?? [];
    const matchPool = [...homePool, ...awayPool];

    const homeCsAlive = !fix.started || (fix.awayScore ?? 0) === 0;
    const awayCsAlive = !fix.started || (fix.homeScore ?? 0) === 0;

    let yourMatchPoints = 0;
    const ownedActive: MatchStakeOwnedPlayer[] = [];
    const ownedBench: MatchStakeBenchPlayer[] = [];

    const buildLensState = (tier: "near" | "top10k") => {
      let rivalsAvg = 0;
      let exactNetSwing = 0;
      let homeCsNetPts = 0;
      let awayCsNetPts = 0;
      let bestGoalBoost: { name: string; ptsSwing: number } | null = null;
      let worstGoalThreat: { name: string; ptsSwing: number } | null = null;
      const rivalThreats: MatchStakeRivalPlayer[] = [];
      const dodgedRivals: MatchDodgedRivalPlayer[] = [];

      for (const rt of matchPool) {
        const pid = rt.player.id;
        const mult = userEval.multiplierByElement[pid] ?? 0;
        const isBench = benchIds.has(pid);
        const eoEntry = playerEoMap[pid];
        const eoPct =
          tier === "near"
            ? (eoEntry?.nearEo ?? rt.player.selectedByPercent)
            : (eoEntry?.top10kEo ?? 0);
        const ownPct =
          tier === "near"
            ? (eoEntry?.nearOwn ?? rt.player.selectedByPercent)
            : (eoEntry?.top10kOwn ?? 0);
        const capPct =
          tier === "near"
            ? (eoEntry?.nearCap ?? 0)
            : (eoEntry?.top10kCap ?? 0);
        const eoFrac = eoPct / 100;

        const pts = !fix.started
          ? 0
          : rt.fixtureCount <= 1
            ? rt.livePoints
            : Math.round(rt.livePoints / Math.max(1, rt.fixtureCount));

        rivalsAvg += eoFrac * pts;
        const exactPlayerSwing = (mult - eoFrac) * pts;
        exactNetSwing += exactPlayerSwing;

        // Clean sheet leverage strictly measures GKP/DEF (+4 pts) for 1:1 parity with Club Impact
        if (rt.player.positionId <= 2 && (mult > 0 || eoFrac >= 0.03)) {
          if (rt.player.teamId === fix.homeTeamId) {
            homeCsNetPts += (mult - eoFrac) * 4;
          } else {
            awayCsNetPts += (mult - eoFrac) * 4;
          }
        }

        // Forward-looking goal leverage ONLY for upcoming / live matches
        if (
          !fix.finished &&
          rt.player.positionId >= 2 &&
          (mult > 0 || eoFrac >= 0.14)
        ) {
          const goalPts =
            rt.player.positionId === 2 ? 6 : rt.player.positionId === 3 ? 5 : 4;
          const goalSwing = (mult - eoFrac) * goalPts;
          if (
            goalSwing > 1.2 &&
            (!bestGoalBoost || goalSwing > bestGoalBoost.ptsSwing)
          ) {
            bestGoalBoost = { name: rt.player.webName, ptsSwing: goalSwing };
          }
          if (
            goalSwing < -0.9 &&
            (!worstGoalThreat || goalSwing < worstGoalThreat.ptsSwing)
          ) {
            worstGoalThreat = { name: rt.player.webName, ptsSwing: goalSwing };
          }
        }

        if (mult === 0 && !isBench && eoFrac >= 0.06) {
          const roundedPlayerSwing = Math.round(exactPlayerSwing * 10) / 10;
          const shouldShowRival = fix.finished
            ? ((pts >= 6 && eoFrac >= 0.06) ||
                (pts >= 5 && eoFrac >= 0.1) ||
                roundedPlayerSwing <= -1.2) &&
              roundedPlayerSwing <= -0.5
            : eoPct >= 18 || (fix.started && pts >= 5 && eoFrac >= 0.1);

          if (shouldShowRival) {
            const bonusPts =
              rt.confirmedBonus > 0 ? rt.confirmedBonus : rt.provisionalBonus;
            rivalThreats.push({
              player: rt.player,
              ownershipPercent: Math.round(ownPct * 10) / 10,
              captainPercent: Math.round(capPct * 10) / 10,
              eoPercent: Math.round(eoPct * 10) / 10,
              userMultiplier: mult,
              livePoints: pts,
              netSwing: roundedPlayerSwing,
              ranksSwung: computeRealizedSwing(exactPlayerSwing),
              goals: rt.goals,
              assists: rt.assists,
              cleanSheet: rt.cleanSheet,
              bonusPoints: bonusPts,
              defconEarned:
                rt.defconTarget !== null && rt.defcon >= rt.defconTarget,
              savesEarned:
                rt.player.positionId === 1 ? Math.floor(rt.saves / 3) : 0,
            });
          } else if (fix.finished && eoPct >= 20 && pts <= 2 && rt.minutes > 0) {
            dodgedRivals.push({
              player: rt.player,
              ownershipPercent: Math.round(ownPct * 10) / 10,
              captainPercent: Math.round(capPct * 10) / 10,
              eoPercent: Math.round(eoPct * 10) / 10,
              livePoints: pts,
            });
          }
        }
      }

      rivalThreats.sort((a, b) =>
        fix.finished
          ? a.ranksSwung - b.ranksSwung || b.livePoints - a.livePoints
          : b.eoPercent - a.eoPercent
      );
      dodgedRivals.sort((a, b) => b.eoPercent - a.eoPercent);

      // Root-For Hints ONLY on upcoming & live matches (never on finished FT matches!)
      const rootForHints: MatchRootForHint[] = [];
      if (!fix.finished) {
        const aliveCsCandidates: Array<{ club: string; pts: number }> = [];
        if (homeCsAlive) {
          aliveCsCandidates.push({ club: fix.homeShort, pts: homeCsNetPts });
        }
        if (awayCsAlive) {
          aliveCsCandidates.push({ club: fix.awayShort, pts: awayCsNetPts });
        }

        const bestCsPositive =
          aliveCsCandidates
            .filter((c) => c.pts >= 1.2)
            .sort((a, b) => b.pts - a.pts)[0] ?? null;
        const worstCsNegative =
          aliveCsCandidates
            .filter((c) => c.pts <= -1.2)
            .sort((a, b) => a.pts - b.pts)[0] ?? null;

        if (
          bestGoalBoost &&
          (!bestCsPositive || bestGoalBoost.ptsSwing >= bestCsPositive.pts)
        ) {
          rootForHints.push({
            kind: "positive",
            labelTarget: bestGoalBoost.name,
            eventType: "goal",
            ranksSwing: Math.abs(
              computeHypotheticalSwing(bestGoalBoost.ptsSwing)
            ),
          });
        } else if (bestCsPositive) {
          rootForHints.push({
            kind: "positive",
            labelTarget: bestCsPositive.club,
            eventType: "cs_keep",
            ranksSwing: Math.abs(computeHypotheticalSwing(bestCsPositive.pts)),
          });
        } else if (worstCsNegative) {
          rootForHints.push({
            kind: "positive",
            labelTarget: worstCsNegative.club,
            eventType: "cs_break",
            ranksSwing: Math.abs(
              computeHypotheticalSwing(Math.abs(worstCsNegative.pts))
            ),
          });
        }

        if (worstGoalThreat) {
          rootForHints.push({
            kind: "danger",
            labelTarget: worstGoalThreat.name,
            eventType: "goal",
            ranksSwing: -Math.abs(
              computeHypotheticalSwing(worstGoalThreat.ptsSwing)
            ),
          });
        } else if (
          worstCsNegative &&
          !rootForHints.some((h) => h.eventType === "cs_break")
        ) {
          rootForHints.push({
            kind: "positive",
            labelTarget: worstCsNegative.club,
            eventType: "cs_break",
            ranksSwing: Math.abs(
              computeHypotheticalSwing(Math.abs(worstCsNegative.pts))
            ),
          });
        }
      }

      const roundedSwing = Math.round(exactNetSwing * 10) / 10;
      const ranksSwung = fix.started ? computeRealizedSwing(exactNetSwing) : 0;
      const verdict: MatchdayStakeCard["verdict"] = !fix.started
        ? "neutral"
        : roundedSwing >= 1.0
          ? "positive"
          : roundedSwing <= -1.0
            ? "negative"
            : "neutral";

      return {
        rivalsAvg: Math.round(rivalsAvg * 10) / 10,
        roundedSwing,
        ranksSwung,
        verdict,
        homeCsNetPts,
        awayCsNetPts,
        rivalThreats: rivalThreats.slice(0, 3),
        dodgedRivals: dodgedRivals.slice(0, 2),
        rootForHints,
      };
    };

    // Collect your active starters and bench players for this match
    for (const rt of matchPool) {
      const pid = rt.player.id;
      const mult = userEval.multiplierByElement[pid] ?? 0;
      const isBench = benchIds.has(pid);
      const pts = !fix.started
        ? 0
        : rt.fixtureCount <= 1
          ? rt.livePoints
          : Math.round(rt.livePoints / Math.max(1, rt.fixtureCount));
      const bonusPts =
        rt.confirmedBonus > 0 ? rt.confirmedBonus : rt.provisionalBonus;

      if (mult > 0) {
        yourMatchPoints += pts * mult;
        const eoEntry = playerEoMap[pid];
        const nearEoPct = eoEntry?.nearEo ?? rt.player.selectedByPercent;
        const top10kEoPct = eoEntry?.top10kEo ?? 0;
        const exactNear = (mult - nearEoPct / 100) * pts;
        const exactTop10k = (mult - top10kEoPct / 100) * pts;

        ownedActive.push({
          player: rt.player,
          multiplier: mult,
          eoPercent: Math.round(nearEoPct * 10) / 10,
          top10kEoPercent: Math.round(top10kEoPct * 10) / 10,
          rawPoints: pts,
          multipliedPoints: pts * mult,
          netSwingNear: Math.round(exactNear * 10) / 10,
          netSwingTop10k: Math.round(exactTop10k * 10) / 10,
          ranksSwungNear: fix.started ? computeRealizedSwing(exactNear) : 0,
          ranksSwungTop10k: fix.started
            ? computeRealizedSwing(exactTop10k)
            : 0,
          minutes: rt.minutes,
          goals: rt.goals,
          assists: rt.assists,
          cleanSheet: rt.cleanSheet,
          bonusPoints: bonusPts,
          isOfficialBonus: rt.confirmedBonus > 0,
          defconEarned:
            rt.defconTarget !== null && rt.defcon >= rt.defconTarget,
          defconCur: rt.defcon,
          defconTarget: rt.defconTarget,
          savesEarned: rt.player.positionId === 1 ? Math.floor(rt.saves / 3) : 0,
          yellowCards: rt.yellowCards,
          redCards: rt.redCards,
          bpsGapToBonus: rt.bpsGapToBonus,
        });
      } else if (isBench) {
        ownedBench.push({
          player: rt.player,
          rawPoints: pts,
          minutes: rt.minutes,
          goals: rt.goals,
          assists: rt.assists,
          cleanSheet: rt.cleanSheet,
          bonusPoints: bonusPts,
        });
      }
    }

    ownedActive.sort(
      (a, b) =>
        b.multipliedPoints - a.multipliedPoints || b.multiplier - a.multiplier
    );
    ownedBench.sort((a, b) => b.rawPoints - a.rawPoints);

    const nearLens = buildLensState("near");
    const top10kLens = buildLensState("top10k");

    const buildTakeaway = (
      lens: ReturnType<typeof buildLensState>,
      tier: "near" | "top10k"
    ): MatchTakeaway | null => {
      if (!fix.finished) return null;

      type Candidate = MatchTakeaway & { weight: number };
      const candidates: Candidate[] = [];

      const evalClubCs = (
        clubShort: string,
        conceded: number | null,
        csNetPts: number
      ) => {
        if (Math.abs(csNetPts) < 0.9) return;
        const keptCs = (conceded ?? 0) === 0;
        if (keptCs) {
          const swing = computeRealizedSwing(csNetPts);
          if (Math.abs(swing) < 100) return;
          candidates.push({
            kind: csNetPts > 0 ? "cs_helped" : "cs_hurt",
            tone: csNetPts > 0 ? "positive" : "negative",
            labelTarget: clubShort,
            ranksSwing: swing,
            weight: Math.abs(csNetPts) * 1.05,
          });
        } else if (Math.abs(csNetPts) >= 1.4) {
          // Conceding flipped the CS outcome: if rivals had heavy CS (-), wiping helped you; if you had CS (+), wiping hurt you
          const absSwing = Math.abs(computeHypotheticalSwing(csNetPts));
          if (absSwing < 100) return;
          candidates.push({
            kind: csNetPts < 0 ? "cs_wipe_helped" : "cs_wipe_hurt",
            tone: csNetPts < 0 ? "positive" : "negative",
            labelTarget: clubShort,
            ranksSwing: csNetPts < 0 ? absSwing : -absSwing,
            weight: Math.abs(csNetPts) * 0.88,
          });
        }
      };

      evalClubCs(fix.homeShort, fix.awayScore, lens.homeCsNetPts);
      evalClubCs(fix.awayShort, fix.homeScore, lens.awayCsNetPts);

      const bestOwned = [...ownedActive]
        .map((item) => ({
          name: item.player.webName,
          net: tier === "near" ? item.netSwingNear : item.netSwingTop10k,
          ranks: tier === "near" ? item.ranksSwungNear : item.ranksSwungTop10k,
        }))
        .filter((x) => x.net >= 1.0 && x.ranks >= 100)
        .sort((a, b) => b.net - a.net)[0];

      if (bestOwned) {
        candidates.push({
          kind: "top_boost",
          tone: "positive",
          labelTarget: bestOwned.name,
          ranksSwing: bestOwned.ranks,
          weight: bestOwned.net,
        });
      }

      // Owned stars with >100% EO (e.g. non-captained Haaland) can also be the match's biggest hit
      const worstOwned = [...ownedActive]
        .map((item) => ({
          name: item.player.webName,
          net: tier === "near" ? item.netSwingNear : item.netSwingTop10k,
          ranks: tier === "near" ? item.ranksSwungNear : item.ranksSwungTop10k,
        }))
        .filter((x) => x.net <= -1.0 && x.ranks <= -100)
        .sort((a, b) => a.net - b.net)[0];

      if (worstOwned) {
        candidates.push({
          kind: "top_threat",
          tone: "negative",
          labelTarget: worstOwned.name,
          ranksSwing: worstOwned.ranks,
          weight: Math.abs(worstOwned.net),
        });
      }

      const worstRival = lens.rivalThreats[0];
      if (worstRival && worstRival.netSwing <= -0.8 && worstRival.ranksSwung <= -100) {
        candidates.push({
          kind: "top_threat",
          tone: "negative",
          labelTarget: worstRival.player.webName,
          ranksSwing: worstRival.ranksSwung,
          weight: Math.abs(worstRival.netSwing),
        });
      }

      if (candidates.length === 0) return null;

      // Prefer takeaways matching the overall match verdict when clear
      const preferredTone =
        lens.verdict === "positive"
          ? "positive"
          : lens.verdict === "negative"
            ? "negative"
            : null;

      candidates.sort((a, b) => {
        const aAlign = preferredTone && a.tone === preferredTone ? 1 : 0;
        const bAlign = preferredTone && b.tone === preferredTone ? 1 : 0;
        if (aAlign !== bAlign) return bAlign - aAlign;
        return b.weight - a.weight;
      });

      const winner = candidates[0]!;
      return {
        kind: winner.kind,
        tone: winner.tone,
        labelTarget: winner.labelTarget,
        ranksSwing: winner.ranksSwing,
      };
    };

    return {
      fixtureId: fix.id,
      homeTeamId: fix.homeTeamId,
      homeShort: fix.homeShort,
      homeCode: fix.homeCode,
      awayTeamId: fix.awayTeamId,
      awayShort: fix.awayShort,
      awayCode: fix.awayCode,
      homeScore: fix.homeScore,
      awayScore: fix.awayScore,
      started: fix.started,
      finished: fix.finished,
      minutes: fix.minutes,
      kickoffTime: fix.kickoffTime,
      yourMatchPoints,
      nearRivalsAvgPoints: nearLens.rivalsAvg,
      top10kRivalsAvgPoints: top10kLens.rivalsAvg,
      netMatchSwing: nearLens.roundedSwing,
      netMatchSwingTop10k: top10kLens.roundedSwing,
      ranksSwungNear: nearLens.ranksSwung,
      ranksSwungTop10k: top10kLens.ranksSwung,
      verdict: nearLens.verdict,
      verdictTop10k: top10kLens.verdict,
      ownedActive,
      ownedBench,
      rivalThreats: nearLens.rivalThreats,
      rivalThreatsTop10k: top10kLens.rivalThreats,
      dodgedRivals: nearLens.dodgedRivals,
      dodgedRivalsTop10k: top10kLens.dodgedRivals,
      rootForHints: nearLens.rootForHints,
      rootForHintsTop10k: top10kLens.rootForHints,
      takeaway: buildTakeaway(nearLens, "near"),
      takeawayTop10k: buildTakeaway(top10kLens, "top10k"),
    };
  });

  // Order: In-Play Live first -> Upcoming with owned players -> Finished by largest rank impact
  cards.sort((a, b) => {
    const aLive = a.started && !a.finished ? 0 : !a.started ? 1 : 2;
    const bLive = b.started && !b.finished ? 0 : !b.started ? 1 : 2;
    if (aLive !== bLive) return aLive - bLive;
    const aHasOwned = a.ownedActive.length > 0 ? 0 : 1;
    const bHasOwned = b.ownedActive.length > 0 ? 0 : 1;
    if (aHasOwned !== bHasOwned) return aHasOwned - bHasOwned;
    if (aLive === 2) {
      return (
        Math.abs(b.ranksSwungNear) - Math.abs(a.ranksSwungNear) ||
        Math.abs(b.netMatchSwing) - Math.abs(a.netMatchSwing)
      );
    }
    const ta = a.kickoffTime ? Date.parse(a.kickoffTime) : 0;
    const tb = b.kickoffTime ? Date.parse(b.kickoffTime) : 0;
    return ta - tb;
  });

  return cards;
}

/**
 * Computes per-club rank impact (`PL Team Effect on Your Rank`) AND Clean Sheet
 * Stakes Radar (`who keeping or conceding a clean sheet lifts your rank most`).
 */
export function buildClubRankImpacts(params: {
  fixtures: ReadonlyArray<{
    id: number;
    homeTeamId: number;
    homeShort: string;
    homeCode: number;
    awayTeamId: number;
    awayShort: string;
    awayCode: number;
    homeScore: number | null;
    awayScore: number | null;
    started: boolean;
    finished: boolean;
  }>;
  userEval: EvaluatedSquadLive;
  playerEoMap: Record<number, PlayerEoDualStat>;
  livePlayers: ReadonlyMap<number, LivePlayerRuntime>;
  ranksPerPoint: number;
  whatIfCurve?: readonly WhatIfCurvePoint[];
  postSubsRank?: number;
}): ClubRankImpactRow[] {
  const {
    fixtures,
    userEval,
    playerEoMap,
    livePlayers,
    ranksPerPoint,
    whatIfCurve,
    postSubsRank,
  } = params;

  const clubMeta = new Map<number, { code: number; short: string }>();
  for (const rt of livePlayers.values()) {
    if (!clubMeta.has(rt.player.teamId)) {
      clubMeta.set(rt.player.teamId, {
        code: rt.player.teamCode,
        short: rt.player.teamShort,
      });
    }
  }

  const csStatusByClub = new Map<number, ClubRankImpactRow["csStatus"]>();
  for (const fix of fixtures) {
    const evalSide = (teamId: number, conceded: number | null) => {
      const prev = csStatusByClub.get(teamId);
      let next: ClubRankImpactRow["csStatus"] = "upcoming";
      if (fix.finished) {
        next = (conceded ?? 0) === 0 ? "locked" : "wiped";
      } else if (fix.started) {
        next = (conceded ?? 0) === 0 ? "live_intact" : "wiped";
      }
      if (!prev || next === "live_intact" || next === "locked") {
        csStatusByClub.set(teamId, next);
      }
    };
    evalSide(fix.homeTeamId, fix.awayScore);
    evalSide(fix.awayTeamId, fix.homeScore);
  }

  const aggByClub = new Map<
    number,
    {
      yourPts: number;
      nearAvg: number;
      top10kAvg: number;
      yourDefCsMult: number;
      nearDefCsEo: number;
      csPtsSwing: number;
    }
  >();

  for (const teamId of clubMeta.keys()) {
    aggByClub.set(teamId, {
      yourPts: 0,
      nearAvg: 0,
      top10kAvg: 0,
      yourDefCsMult: 0,
      nearDefCsEo: 0,
      csPtsSwing: 0,
    });
  }

  for (const [pid, rt] of livePlayers.entries()) {
    const bucket = aggByClub.get(rt.player.teamId);
    if (!bucket) continue;

    const mult = userEval.multiplierByElement[pid] ?? 0;
    const eoEntry = playerEoMap[pid];
    const nearEoFrac = (eoEntry?.nearEo ?? rt.player.selectedByPercent) / 100;
    const top10kEoFrac = (eoEntry?.top10kEo ?? 0) / 100;

    bucket.yourPts += mult * rt.livePoints;
    bucket.nearAvg += nearEoFrac * rt.livePoints;
    bucket.top10kAvg += top10kEoFrac * rt.livePoints;

    // Clean Sheet coverage & rank stakes strictly measure GKP/DEF (+4 pts) so displayed counts match impact 1:1
    if (rt.player.positionId <= 2) {
      bucket.yourDefCsMult += mult;
      bucket.nearDefCsEo += nearEoFrac;
      bucket.csPtsSwing += (mult - nearEoFrac) * 4;
    }
  }

  const computeRealizedSwing = (exactNetPts: number): number => {
    if (Math.abs(exactNetPts) < 0.05) return 0;
    if (whatIfCurve && whatIfCurve.length > 0 && postSubsRank !== undefined) {
      const rankWithout = lookupWhatIfCurveRank(
        userEval.liveTotalPoints - exactNetPts,
        whatIfCurve,
        postSubsRank
      );
      return rankWithout - postSubsRank;
    }
    return Math.round(exactNetPts * ranksPerPoint);
  };

  const computeHypotheticalSwing = (exactNetPts: number): number => {
    if (Math.abs(exactNetPts) < 0.05) return 0;
    if (whatIfCurve && whatIfCurve.length > 0 && postSubsRank !== undefined) {
      const rankWith = lookupWhatIfCurveRank(
        userEval.liveTotalPoints + exactNetPts,
        whatIfCurve,
        postSubsRank
      );
      return postSubsRank - rankWith;
    }
    return Math.round(exactNetPts * ranksPerPoint);
  };

  const rows: ClubRankImpactRow[] = [];
  for (const [teamId, agg] of aggByClub.entries()) {
    const meta = clubMeta.get(teamId);
    if (!meta) continue;
    const exactNetNear = agg.yourPts - agg.nearAvg;
    const netNear = Math.round(exactNetNear * 10) / 10;
    const netTop10k = Math.round((agg.yourPts - agg.top10kAvg) * 10) / 10;
    const csStatus = csStatusByClub.get(teamId) ?? "blank";
    const isCsCurrentlyCounted =
      csStatus === "locked" || csStatus === "live_intact";
    const csRankSwing = isCsCurrentlyCounted
      ? computeRealizedSwing(agg.csPtsSwing)
      : computeHypotheticalSwing(agg.csPtsSwing);

    rows.push({
      teamId,
      teamCode: meta.code,
      teamShort: meta.short,
      yourPoints: agg.yourPts,
      nearAvgPoints: Math.round(agg.nearAvg * 10) / 10,
      top10kAvgPoints: Math.round(agg.top10kAvg * 10) / 10,
      netPointsNear: netNear,
      netPointsTop10k: netTop10k,
      ranksSwungNear: computeRealizedSwing(exactNetNear),
      csStatus,
      yourCsCoverage: agg.yourDefCsMult,
      nearCsEoPercent: Math.round(agg.nearDefCsEo * 100),
      csRankSwing,
    });
  }

  rows.sort(
    (a, b) =>
      Math.abs(b.ranksSwungNear) - Math.abs(a.ranksSwungNear) ||
      Math.abs(b.netPointsNear) - Math.abs(a.netPointsNear) ||
      Math.abs(b.csRankSwing) - Math.abs(a.csRankSwing)
  );
  return rows;
}

function defaultPositionExpectedPts(positionId: FplPositionId): number {
  switch (positionId) {
    case 1:
      return 3.6;
    case 2:
      return 3.8;
    case 3:
      return 4.2;
    case 4:
      return 4.6;
  }
}

/**
 * Estimates exact World Rank places gained (+) or lost (-) when the manager's
 * net score relative to the field shifts by `netPointsDelta` (`leverage * pts`).
 * Positive = ranks gained (green arrow); negative = ranks dropped (red arrow).
 */
export function computeRankSwingForDeltaPoints(params: {
  netPointsDelta: number;
  liveTotalPoints: number;
  postSubsRank: number;
  whatIfCurve?: readonly WhatIfCurvePoint[];
  ranksPerPoint?: number;
  totalManagers?: number;
}): number {
  const {
    netPointsDelta,
    liveTotalPoints,
    postSubsRank,
    whatIfCurve,
    ranksPerPoint = 0,
    totalManagers,
  } = params;
  if (!Number.isFinite(netPointsDelta) || Math.abs(netPointsDelta) < 0.01) {
    return 0;
  }
  if (postSubsRank > 0 && whatIfCurve && whatIfCurve.length > 0) {
    const projectedRank = lookupWhatIfCurveRank(
      liveTotalPoints + netPointsDelta,
      whatIfCurve,
      postSubsRank,
      totalManagers
    );
    return postSubsRank - projectedRank;
  }
  return Math.round(netPointsDelta * ranksPerPoint);
}

/**
 * Builds a legal 15-player FPL "Team of Threats Around Your Rank"
 * (`1-4-4-2` starting XI + `4` bench threats) rendered on DoctorFPL's own 3D Pitch.
 *
 * Uses a hybrid realized + expected remaining threat score so high-EO players
 * STILL TO PLAY or PLAYING LIVE (e.g. unowned Haaland `150% EO` or Rogers `56% EO`)
 * headline the pitch alongside already-scored threats mid-GW, while collapsing
 * cleanly to 100% realized rank loss once all fixtures finish.
 */
export function buildThreatPitchSquad(params: {
  livePlayers: ReadonlyMap<number, LivePlayerRuntime>;
  playerEoMap: Record<number, PlayerEoDualStat>;
  userEval: EvaluatedSquadLive;
  ranksPerPoint: number;
  whatIfCurve?: readonly WhatIfCurvePoint[];
  postSubsRank?: number;
  tier?: "near" | "top10k";
}): {
  squad: EvaluatedSquadLive;
  ranksLostByElement: Record<number, number>;
} {
  const {
    livePlayers,
    playerEoMap,
    userEval,
    ranksPerPoint,
    whatIfCurve,
    postSubsRank,
    tier = "near",
  } = params;

  type Candidate = {
    rt: LivePlayerRuntime;
    eoPct: number;
    netExposure: number;
    netLossPts: number;
    projectedThreatScore: number;
    ranksLost: number;
  };

  const byPos: Record<FplPositionId, Candidate[]> = {
    1: [],
    2: [],
    3: [],
    4: [],
  };

  for (const [pid, rt] of livePlayers.entries()) {
    const mult = userEval.multiplierByElement[pid] ?? 0;
    const eoStat = playerEoMap[pid];
    const eoPct =
      tier === "top10k"
        ? (eoStat?.top10kEo ?? rt.player.selectedByPercent)
        : (eoStat?.nearEo ?? rt.player.selectedByPercent);
    const eoFrac = eoPct / 100;
    const netExposure = eoFrac - mult;
    if (netExposure <= 0.03) continue;

    const netLossPts = netExposure * Math.max(0, rt.livePoints);
    let ranksLost = Math.round(netLossPts * ranksPerPoint);
    if (
      netLossPts >= 0.05 &&
      whatIfCurve &&
      whatIfCurve.length > 0 &&
      postSubsRank !== undefined
    ) {
      const rankWithoutThreat = lookupWhatIfCurveRank(
        userEval.liveTotalPoints + netLossPts,
        whatIfCurve,
        postSubsRank
      );
      ranksLost = Math.max(0, postSubsRank - rankWithoutThreat);
    }

    const availMult =
      rt.player.status === "i" ||
      rt.player.status === "s" ||
      rt.player.status === "u" ||
      rt.player.status === "n"
        ? 0
        : rt.player.status === "d"
          ? 0.55
          : 1;

    let remWeight = 0;
    for (const fix of rt.fixtures) {
      if (!fix.started) {
        remWeight += 1;
      } else if (!fix.finished) {
        if (rt.minutes === 0 && fix.minutesPlayed >= 15) {
          remWeight += 0.2;
        } else {
          remWeight += Math.max(
            0.12,
            (90 - Math.min(85, fix.minutesPlayed)) / 90
          );
        }
      }
    }

    const baseXpts =
      rt.player.expectedMatchPoints && rt.player.expectedMatchPoints > 0
        ? rt.player.expectedMatchPoints
        : defaultPositionExpectedPts(rt.player.positionId);
    const expectedRemainingPts = remWeight * availMult * baseXpts;
    const projectedThreatScore = netLossPts + netExposure * expectedRemainingPts;

    byPos[rt.player.positionId].push({
      rt,
      eoPct: Math.round(eoPct * 10) / 10,
      netExposure,
      netLossPts,
      projectedThreatScore,
      ranksLost,
    });
  }

  for (const pos of [1, 2, 3, 4] as const) {
    byPos[pos].sort(
      (a, b) =>
        b.projectedThreatScore - a.projectedThreatScore ||
        b.netExposure - a.netExposure ||
        b.eoPct - a.eoPct
    );
  }

  // Legal 1-4-4-2 XI + 4 bench threats (`2 GKP, 5 DEF, 5 MID, 3 FWD`)
  const starters: Candidate[] = [
    ...byPos[1].slice(0, 1),
    ...byPos[2].slice(0, 4),
    ...byPos[3].slice(0, 4),
    ...byPos[4].slice(0, 2),
  ];
  const bench: Candidate[] = [
    ...byPos[1].slice(1, 2),
    ...byPos[2].slice(4, 5),
    ...byPos[3].slice(4, 5),
    ...byPos[4].slice(2, 3),
  ];

  const topThreatId =
    [...starters].sort(
      (a, b) => b.projectedThreatScore - a.projectedThreatScore
    )[0]?.rt.player.id ?? null;

  const ranksLostByElement: Record<number, number> = {};
  const multiplierByElement: Record<number, number> = {};

  const toSlot = (
    c: Candidate,
    slotIdx: number,
    isStarter: boolean
  ): LiveSquadSlot => {
    const rt = c.rt;
    ranksLostByElement[rt.player.id] = c.ranksLost;
    multiplierByElement[rt.player.id] = isStarter ? 1 : 0;

    return {
      element: rt.player.id,
      positionId: rt.player.positionId,
      originalSlot: slotIdx,
      displaySlot: slotIdx,
      isStarterOnPitch: isStarter,
      isActiveScoring: isStarter,
      isCaptain: rt.player.id === topThreatId,
      isViceCaptain: false,
      effectiveMultiplier: 1,
      viceCaptainActivated: false,
      wasAutoSubbedIn: false,
      wasAutoSubbedOut: false,
      rawPoints: rt.livePoints,
      multipliedPoints: rt.livePoints,
      provisionalBonus: rt.provisionalBonus,
      confirmedBonus: rt.confirmedBonus,
      bps: rt.bps,
      bpsGapToBonus: rt.bpsGapToBonus,
      bpsCushion: rt.bpsCushion,
      defconTarget: rt.defconTarget,
      cleanSheet: rt.cleanSheet,
      minutes: rt.minutes,
      allFixturesFinished: rt.allFixturesFinished,
      hasInPlayFixture: rt.hasInPlayFixture,
      hasRemainingFixture: rt.hasRemainingFixture,
      player: rt.player,
      fixtures: rt.fixtures,
      goals: rt.goals,
      assists: rt.assists,
      saves: rt.saves,
      defcon: rt.defcon,
      yellowCards: rt.yellowCards,
      redCards: rt.redCards,
    };
  };

  const pitchStarters = starters.map((c, idx) => toSlot(c, idx + 1, true));
  const benchSlots = bench.map((c, idx) => toSlot(c, idx + 12, false));
  const gross = pitchStarters.reduce((sum, s) => sum + s.rawPoints, 0);

  return {
    squad: {
      activeChip: null,
      formation: getFormationLabel(pitchStarters),
      pitchStarters,
      benchSlots,
      grossGwPoints: gross,
      preSubsGrossGwPoints: gross,
      provisionalBonusTotal: 0,
      transferHitCost: 0,
      netGwPoints: gross,
      preSubsNetGwPoints: gross,
      preGwTotalPoints: 0,
      liveTotalPoints: gross,
      preSubsLiveTotalPoints: gross,
      benchPoints: benchSlots.reduce((sum, b) => sum + b.rawPoints, 0),
      activeCaptainId: topThreatId,
      originalCaptainId: topThreatId,
      viceCaptainId: null,
      viceCaptainActivated: false,
      appliedAutoSubs: [],
      playedScoringSlots: pitchStarters.filter((s) => s.minutes > 0).length,
      totalScoringSlots: pitchStarters.length,
      inPlayScoringSlots: 0,
      toPlayScoringSlots: 0,
      remainingFixtureAppearances: 0,
      multiplierByElement,
    },
    ranksLostByElement,
  };
}

export type WhatIfCurvePoint = {
  score: number;
  postSubsRank: number;
  preSubsRank: number;
};

/**
 * Canonical log-linear score-to-rank interpolator shared by server rank-swing
 * hydration (`live-rank.ts`), Pitch cards & Tap Popups (`live-pitch-view.tsx`),
 * and the What-If simulator (`live-whatif-panel.tsx`) so every surface agrees
 * to the exact integer rank.
 */
export function lookupWhatIfCurveRank(
  effectiveScore: number,
  curve: readonly WhatIfCurvePoint[] | undefined,
  fallbackRank: number,
  maxRank?: number
): number {
  if (!curve || curve.length === 0) return fallbackRank;
  const first = curve[0]!;
  const last = curve[curve.length - 1]!;
  const upperBound =
    typeof maxRank === "number" && Number.isFinite(maxRank) && maxRank > 0
      ? Math.round(maxRank)
      : null;
  const clampRank = (rank: number): number => {
    const floored = Math.max(1, Math.round(rank));
    return upperBound !== null ? Math.min(upperBound, floored) : floored;
  };

  if (effectiveScore <= first.score) {
    const deficit = first.score - effectiveScore;
    const second = curve[1];
    const bottomSlope =
      second && second.score > first.score
        ? Math.max(
            200,
            Math.min(
              48_000,
              Math.abs(first.postSubsRank - second.postSubsRank) /
                (second.score - first.score)
            )
          )
        : 20_000;
    return clampRank(first.postSubsRank + deficit * bottomSlope);
  }
  if (effectiveScore >= last.score) {
    const excess = effectiveScore - last.score;
    return clampRank(last.postSubsRank * Math.exp(-0.28 * excess));
  }

  for (let i = 0; i < curve.length - 1; i += 1) {
    const lo = curve[i]!;
    const hi = curve[i + 1]!;
    if (effectiveScore >= lo.score && effectiveScore <= hi.score) {
      const span = hi.score - lo.score;
      const t = span > 0 ? (effectiveScore - lo.score) / span : 0;
      if (t <= 1e-6) return clampRank(lo.postSubsRank);
      if (t >= 1 - 1e-6) return clampRank(hi.postSubsRank);
      const logR =
        Math.log(Math.max(1, lo.postSubsRank)) +
        t *
          (Math.log(Math.max(1, hi.postSubsRank)) -
            Math.log(Math.max(1, lo.postSubsRank)));
      return clampRank(Math.exp(logR));
    }
  }

  return clampRank(fallbackRank);
}

/**
 * Calibrates Horvitz-Thompson stratified cohort Overall GW Averages against
 * Official FPL's latest nightly-batch `average_entry_score` when both reflect
 * the exact same batch state (`nightlyBatchApplied === true`).
 *
 * Eliminates any subtle structural tail bias (> ±0.5 integer rounding margin)
 * while strictly refusing to apply bias when `officialAverageGross` belongs to
 * a newer batch than the cohort snapshot.
 */
export function calibrateLiveOverallAverages(params: {
  rawNet: number;
  rawPreGross: number;
  rawPostGross: number;
  cohortBatchAvgGross: number;
  nightlyBatchApplied: boolean;
  officialTableHasAutoSubs: boolean;
  officialAverageGross: number | null;
}): {
  overallAverageNet: number;
  preSubsOverallAvgGross: number;
  postSubsOverallAvgGross: number;
  appliedBias: number;
} {
  const {
    rawNet,
    rawPreGross,
    rawPostGross,
    cohortBatchAvgGross,
    nightlyBatchApplied,
    officialTableHasAutoSubs,
    officialAverageGross,
  } = params;

  let appliedBias = 0;
  if (
    nightlyBatchApplied &&
    cohortBatchAvgGross >= 5 &&
    officialAverageGross !== null &&
    officialAverageGross >= 5
  ) {
    const cohortRef = officialTableHasAutoSubs ? rawPostGross : rawPreGross;
    const rawBias = officialAverageGross - cohortBatchAvgGross;
    const liveDeltaSinceBatch = cohortRef - cohortBatchAvgGross;
    const isSameBatchAsCohort =
      Math.abs(rawBias) <= 2.5 &&
      (liveDeltaSinceBatch < 1.5 ||
        Math.abs(officialAverageGross - cohortBatchAvgGross) <
          Math.abs(officialAverageGross - cohortRef));

    // Ignore differences within ±0.5 pts (Official FPL integer rounding/floor noise).
    if (isSameBatchAsCohort && Math.abs(rawBias) > 0.5) {
      const excess = Math.sign(rawBias) * (Math.abs(rawBias) - 0.35);
      appliedBias = Math.max(-2.0, Math.min(2.0, excess));
    }
  }

  const round1 = (val: number) =>
    Math.round(Math.max(0, val + appliedBias) * 10) / 10;

  return {
    overallAverageNet: round1(rawNet),
    preSubsOverallAvgGross: round1(rawPreGross),
    postSubsOverallAvgGross: round1(rawPostGross),
    appliedBias: Math.round(appliedBias * 100) / 100,
  };
}

/**
 * Resolves live Post-Subs & Pre-Subs Overall GW Averages so the metric updates
 * continuously throughout live matchdays and between matches/days — never
 * snapping back to a stale Official FPL nightly average — and locks cleanly to
 * the final Official FPL integer ONLY after the Gameweek is completely
 * finalized (`allFinished && allBonusConfirmed && (officialGwFinalized || officialTableHasAutoSubs)`).
 */
export function resolveLiveOverallAverageDisplay(params: {
  anyFixtureStarted: boolean;
  allFinished: boolean;
  allBonusConfirmed: boolean;
  anyMatchInPlay: boolean;
  anyProvisionalBonusInGw: boolean;
  officialGwFinalized: boolean;
  officialTableHasAutoSubs: boolean;
  officialAverageGross: number | null;
  preSubsOverallAvgGross: number | null | undefined;
  postSubsOverallAvgGross: number | null | undefined;
  overallAverageNet: number;
}): {
  displayOverallAverage: number;
  preSubsDisplayOverallAverage: number;
  isOverallAverageOfficialFinal: boolean;
} {
  const {
    anyFixtureStarted,
    allFinished,
    allBonusConfirmed,
    anyMatchInPlay,
    anyProvisionalBonusInGw,
    officialGwFinalized,
    officialTableHasAutoSubs,
    officialAverageGross,
    preSubsOverallAvgGross,
    postSubsOverallAvgGross,
    overallAverageNet,
  } = params;

  if (!anyFixtureStarted) {
    return {
      displayOverallAverage: 0,
      preSubsDisplayOverallAverage: 0,
      isOverallAverageOfficialFinal: false,
    };
  }

  const hasValidPre =
    typeof preSubsOverallAvgGross === "number" &&
    Number.isFinite(preSubsOverallAvgGross);
  const hasValidPost =
    typeof postSubsOverallAvgGross === "number" &&
    Number.isFinite(postSubsOverallAvgGross);

  const livePost = hasValidPost
    ? postSubsOverallAvgGross
    : hasValidPre
      ? preSubsOverallAvgGross
      : (officialAverageGross ?? overallAverageNet);
  const livePre = hasValidPre
    ? preSubsOverallAvgGross
    : hasValidPost
      ? postSubsOverallAvgGross
      : (officialAverageGross ?? overallAverageNet);

  const isOfficialFinal = Boolean(
    allFinished &&
      allBonusConfirmed &&
      !anyMatchInPlay &&
      !anyProvisionalBonusInGw &&
      officialAverageGross !== null &&
      officialAverageGross > 0 &&
      (officialGwFinalized || officialTableHasAutoSubs)
  );

  return {
    displayOverallAverage: isOfficialFinal ? officialAverageGross! : livePost,
    preSubsDisplayOverallAverage: livePre,
    isOverallAverageOfficialFinal: isOfficialFinal,
  };
}
