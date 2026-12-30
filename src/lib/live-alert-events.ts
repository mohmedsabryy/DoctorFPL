import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type { FplPositionId } from "./fpl-rules";
import {
  lookupWhatIfCurveRank,
  type LivePlayerRuntime,
  type LiveSquadSlot,
} from "./live-scoring";
import {
  escapeTelegramHtml,
  resolvePublicSiteBaseUrl,
} from "./telegram-formatters";
import type { LiveManagerDashboardData } from "@/server/services/live-rank";

export type LiveAlertEventKind =
  | "goal"
  | "assist"
  | "penalty_saved"
  | "penalty_missed"
  | "red_card"
  | "own_goal"
  | "cs_lost"
  | "defcon"
  | "bonus_confirmed"
  | "var_goal_cancelled"
  | "var_assist_cancelled";

export type LiveAlertPlayerSnapshot = {
  playerId: number;
  code: number;
  webName: string;
  teamId: number;
  teamCode: number;
  teamShort: string;
  positionId: FplPositionId;
  minutes: number;
  goals: number;
  assists: number;
  penaltiesSaved: number;
  penaltiesMissed: number;
  redCards: number;
  ownGoals: number;
  csLostFixturesCount: number;
  defconEarnedCount: number;
  confirmedBonus: number;
  hasAnyFinishedFixture: boolean;
  allFixturesFinished: boolean;
};

export type LivePlayerEvent = {
  kind: LiveAlertEventKind;
  playerId: number;
  code: number;
  webName: string;
  teamId: number;
  teamCode: number;
  teamShort: string;
  positionId: FplPositionId;
  count: number;
  rawPointsDelta: number;
  detectedAtMs: number;
};

export type ManagerSquadLiveEvent = LivePlayerEvent & {
  multiplier: number;
  isCaptain: boolean;
  isTripleCaptain: boolean;
  effectivePointsDelta: number;
};

export type LiveAlertMatchContext = {
  homeShort: string;
  awayShort: string;
  minute: number | null;
  finished: boolean;
};

export type LiveAlertCardData = {
  locale: Locale;
  mode: "event" | "pulse";
  gameweekId: number;
  isLive: boolean;
  teamName: string;
  managerId: number;
  /** Primary event spotlight (null when invoked via manual `/live` pulse). */
  heroEvent: {
    kind: LiveAlertEventKind;
    playerCode: number;
    playerName: string;
    teamCode: number;
    teamShort: string;
    multiplier: number;
    effectivePointsDelta: number;
    extraEventsCount: number;
    match?: LiveAlertMatchContext | null;
  } | null;
  /** Top-performing active squad player (or Captain) featured on `/live` pulse cards. */
  pulseStar?: {
    playerCode: number;
    playerName: string;
    teamCode: number;
    teamShort: string;
    multiplier: number;
    gwPoints: number;
    match?: LiveAlertMatchContext | null;
  } | null;
  verdictTone: "up" | "down" | "neutral";
  safetyScore: number;
  safetyDelta: number;
  gwPoints: number;
  playedCount: number;
  totalCount: number;
  remainingCount: number;
  /** Option B High-Suspense: signed live rank swing only (exact rank revealed on site). */
  rankDelta: number | null;
  rankDeltaPercent: number | null;
  overallAverage: number | null;
  top10kAverage: number | null;
};

export function goalPointsForPosition(positionId: FplPositionId): number {
  if (positionId === 1) return 10;
  if (positionId === 2) return 6;
  if (positionId === 3) return 5;
  return 4;
}

/**
 * Extracts a compact, diff-friendly stat snapshot from the live player runtime map.
 */
export function buildLiveAlertSnapshotMap(
  runtimeByPlayer: ReadonlyMap<number, LivePlayerRuntime>
): Map<number, LiveAlertPlayerSnapshot> {
  const out = new Map<number, LiveAlertPlayerSnapshot>();

  for (const [playerId, rt] of runtimeByPlayer) {
    let csLostFixturesCount = 0;
    let hasAnyFinishedFixture = false;

    for (const fx of rt.fixtures) {
      if (fx.finished) hasAnyFinishedFixture = true;
      if (rt.player.positionId === 1 || rt.player.positionId === 2) {
        const oppGoals = fx.isHome ? (fx.awayScore ?? 0) : (fx.homeScore ?? 0);
        if (fx.minutesPlayed > 0 && oppGoals >= 1) {
          csLostFixturesCount += 1;
        }
      }
    }

    // Fallback for single-fixture edge cases where per-fixture minutes aren't
    // populated yet but `goalsConceded` & `minutes` are positive.
    if (
      (rt.player.positionId === 1 || rt.player.positionId === 2) &&
      csLostFixturesCount === 0 &&
      rt.minutes > 0 &&
      rt.goalsConceded >= 1
    ) {
      csLostFixturesCount = 1;
    }

    out.set(playerId, {
      playerId,
      code: rt.player.code,
      webName: rt.player.webName,
      teamId: rt.player.teamId,
      teamCode: rt.player.teamCode,
      teamShort: rt.player.teamShort,
      positionId: rt.player.positionId,
      minutes: rt.minutes,
      goals: rt.goals,
      assists: rt.assists,
      penaltiesSaved: rt.penaltiesSaved,
      penaltiesMissed: rt.penaltiesMissed,
      redCards: rt.redCards,
      ownGoals: rt.ownGoals,
      csLostFixturesCount,
      defconEarnedCount: rt.defconEarnedCount,
      confirmedBonus: rt.confirmedBonus,
      hasAnyFinishedFixture,
      allFixturesFinished: rt.allFixturesFinished,
    });
  }

  return out;
}

/**
 * Computes strictly the HIGH-IMPACT matchday events between two consecutive
 * live ticks. Ignores noisy ticks (appearance minutes, yellow cards, volatile
 * live provisional bonus, and 2nd/3rd+ conceded goals after CS is already lost).
 */
export function diffLivePlayerSnapshots(
  prevMap: ReadonlyMap<number, LiveAlertPlayerSnapshot>,
  nextMap: ReadonlyMap<number, LiveAlertPlayerSnapshot>,
  nowMs = Date.now()
): LivePlayerEvent[] {
  const events: LivePlayerEvent[] = [];

  for (const [playerId, next] of nextMap) {
    const prev = prevMap.get(playerId);
    if (!prev) continue;

    const base = {
      playerId,
      code: next.code,
      webName: next.webName,
      teamId: next.teamId,
      teamCode: next.teamCode,
      teamShort: next.teamShort,
      positionId: next.positionId,
      detectedAtMs: nowMs,
    };

    if (next.goals > prev.goals) {
      const count = next.goals - prev.goals;
      events.push({
        ...base,
        kind: "goal",
        count,
        rawPointsDelta: goalPointsForPosition(next.positionId) * count,
      });
    } else if (next.goals < prev.goals) {
      const count = prev.goals - next.goals;
      events.push({
        ...base,
        kind: "var_goal_cancelled",
        count,
        rawPointsDelta: -goalPointsForPosition(next.positionId) * count,
      });
    }

    if (next.assists > prev.assists) {
      const count = next.assists - prev.assists;
      events.push({
        ...base,
        kind: "assist",
        count,
        rawPointsDelta: 3 * count,
      });
    } else if (next.assists < prev.assists) {
      const count = prev.assists - next.assists;
      events.push({
        ...base,
        kind: "var_assist_cancelled",
        count,
        rawPointsDelta: -3 * count,
      });
    }

    if (next.penaltiesSaved > prev.penaltiesSaved) {
      const count = next.penaltiesSaved - prev.penaltiesSaved;
      events.push({
        ...base,
        kind: "penalty_saved",
        count,
        rawPointsDelta: 5 * count,
      });
    }

    if (next.penaltiesMissed > prev.penaltiesMissed) {
      const count = next.penaltiesMissed - prev.penaltiesMissed;
      events.push({
        ...base,
        kind: "penalty_missed",
        count,
        rawPointsDelta: -2 * count,
      });
    }

    if (next.redCards > prev.redCards) {
      const count = next.redCards - prev.redCards;
      events.push({
        ...base,
        kind: "red_card",
        count,
        rawPointsDelta: -3 * count,
      });
    }

    if (next.ownGoals > prev.ownGoals) {
      const count = next.ownGoals - prev.ownGoals;
      events.push({
        ...base,
        kind: "own_goal",
        count,
        rawPointsDelta: -2 * count,
      });
    }

    if (
      (next.positionId === 1 || next.positionId === 2) &&
      next.csLostFixturesCount > prev.csLostFixturesCount
    ) {
      const count = next.csLostFixturesCount - prev.csLostFixturesCount;
      events.push({
        ...base,
        kind: "cs_lost",
        count,
        rawPointsDelta: -4 * count,
      });
    }

    if (next.defconEarnedCount > prev.defconEarnedCount) {
      const count = next.defconEarnedCount - prev.defconEarnedCount;
      events.push({
        ...base,
        kind: "defcon",
        count,
        rawPointsDelta: 2 * count,
      });
    }

    if (
      next.confirmedBonus > prev.confirmedBonus &&
      (next.hasAnyFinishedFixture || next.allFixturesFinished)
    ) {
      const delta = next.confirmedBonus - prev.confirmedBonus;
      events.push({
        ...base,
        kind: "bonus_confirmed",
        count: delta,
        rawPointsDelta: delta,
      });
    }
  }

  return events;
}

/**
 * Coalesces a subscriber's pending event queue accumulated inside the 40-second
 * debounce window:
 * - Cancels out fast VAR reversals (`goal` + `var_goal_cancelled` for the same
 *   player inside the window vanish completely -> zero false alerts!).
 * - Combines duplicate `(playerId, kind)` entries cleanly.
 * - Sorts highest-impact events first (Captain goals -> Goals -> Pen Saves ->
 *   Assists -> Red Cards -> Pen Miss -> CS Lost -> DEFCON -> Bonus -> VAR).
 */
export function coalescePendingEvents(
  rawEvents: ReadonlyArray<LivePlayerEvent>
): LivePlayerEvent[] {
  const byKey = new Map<string, LivePlayerEvent>();

  for (const ev of rawEvents) {
    const key = `${ev.playerId}:${ev.kind}`;
    const existing = byKey.get(key);
    if (existing) {
      existing.count += ev.count;
      existing.rawPointsDelta += ev.rawPointsDelta;
      existing.detectedAtMs = Math.max(existing.detectedAtMs, ev.detectedAtMs);
    } else {
      byKey.set(key, { ...ev });
    }
  }

  // Cancel opposing VAR pairs for the same player inside the same debounce window
  const cancelPairs: Array<[LiveAlertEventKind, LiveAlertEventKind]> = [
    ["goal", "var_goal_cancelled"],
    ["assist", "var_assist_cancelled"],
  ];

  const playerIds = new Set(Array.from(byKey.values()).map((e) => e.playerId));
  for (const pid of playerIds) {
    for (const [posKind, negKind] of cancelPairs) {
      const posKey = `${pid}:${posKind}`;
      const negKey = `${pid}:${negKind}`;
      const posEv = byKey.get(posKey);
      const negEv = byKey.get(negKey);
      if (!posEv || !negEv) continue;

      const cancelCount = Math.min(posEv.count, negEv.count);
      const perUnitPos = posEv.count > 0 ? posEv.rawPointsDelta / posEv.count : 0;
      const perUnitNeg = negEv.count > 0 ? negEv.rawPointsDelta / negEv.count : 0;

      posEv.count -= cancelCount;
      posEv.rawPointsDelta = Math.round(posEv.count * perUnitPos);
      negEv.count -= cancelCount;
      negEv.rawPointsDelta = Math.round(negEv.count * perUnitNeg);

      if (posEv.count <= 0) byKey.delete(posKey);
      if (negEv.count <= 0) byKey.delete(negKey);
    }
  }

  return Array.from(byKey.values());
}

const EVENT_PRIORITY: Record<LiveAlertEventKind, number> = {
  goal: 100,
  penalty_saved: 95,
  red_card: 90,
  assist: 85,
  penalty_missed: 80,
  own_goal: 75,
  cs_lost: 65,
  defcon: 60,
  bonus_confirmed: 55,
  var_goal_cancelled: 50,
  var_assist_cancelled: 45,
};

/**
 * Filters coalesced match events strictly to a manager's ACTIVE SCORING slots
 * (`effectiveMultiplier > 0`: Starting XI, active Auto-Subs, or all 15 on BB).
 * Non-scoring benchwarmers are ignored to eliminate notification noise.
 */
export function filterEventsForManagerSquad(
  events: ReadonlyArray<LivePlayerEvent>,
  dashboard: LiveManagerDashboardData
): ManagerSquadLiveEvent[] {
  const slotByElement = new Map<number, LiveSquadSlot>();
  for (const slot of dashboard.squad.pitchStarters) {
    slotByElement.set(slot.element, slot);
  }
  for (const slot of dashboard.squad.benchSlots) {
    slotByElement.set(slot.element, slot);
  }

  const matched: ManagerSquadLiveEvent[] = [];
  for (const ev of events) {
    const slot = slotByElement.get(ev.playerId);
    if (!slot || !slot.isActiveScoring || slot.effectiveMultiplier <= 0) {
      continue;
    }

    const mult = slot.effectiveMultiplier;
    matched.push({
      ...ev,
      multiplier: mult,
      isCaptain: mult >= 2,
      isTripleCaptain: mult >= 3,
      effectivePointsDelta: ev.rawPointsDelta * mult,
    });
  }

  matched.sort((a, b) => {
    const scoreA = EVENT_PRIORITY[a.kind] + (a.isCaptain ? 12 : 0) + Math.abs(a.effectivePointsDelta);
    const scoreB = EVENT_PRIORITY[b.kind] + (b.isCaptain ? 12 : 0) + Math.abs(b.effectivePointsDelta);
    return scoreB - scoreA;
  });

  return matched;
}

export function formatSignedInt(value: number): string {
  const rounded = Math.round(value);
  if (rounded > 0) return `+${rounded.toLocaleString("en-US")}`;
  if (rounded < 0) return `-${Math.abs(rounded).toLocaleString("en-US")}`;
  return "0";
}

export function formatCompactRankSwing(delta: number): string {
  const abs = Math.abs(Math.round(delta));
  const prefix = delta > 0 ? "▲ +" : delta < 0 ? "▼ -" : "";
  if (abs >= 1_000_000) {
    return `${prefix}${(abs / 1_000_000).toFixed(2).replace(/\.?0+$/, "")}M`;
  }
  if (abs >= 10_000) {
    return `${prefix}${(abs / 1_000).toFixed(1).replace(/\.0$/, "")}k`;
  }
  if (abs >= 1_000) {
    return `${prefix}${abs.toLocaleString("en-US")}`;
  }
  return `${prefix}${abs}`;
}

export function formatFullRankSwing(delta: number): string {
  const abs = Math.abs(Math.round(delta));
  if (delta > 0) return `▲ +${abs.toLocaleString("en-US")}`;
  if (delta < 0) return `▼ -${abs.toLocaleString("en-US")}`;
  return "0";
}

export function isPositiveAlertEvent(kind: LiveAlertEventKind): boolean {
  return (
    kind === "goal" ||
    kind === "assist" ||
    kind === "penalty_saved" ||
    kind === "defcon" ||
    kind === "bonus_confirmed"
  );
}

function resolveTeamMatchContext(
  fixtures: LiveManagerDashboardData["fixtures"],
  teamId: number
): LiveAlertMatchContext | null {
  const matching = fixtures.filter(
    (f) => f.homeTeamId === teamId || f.awayTeamId === teamId
  );
  if (matching.length === 0) return null;
  const active =
    matching.find((f) => f.started && !f.finished) ??
    matching.find((f) => f.started) ??
    matching[0];
  if (!active) return null;
  return {
    homeShort: active.homeShort,
    awayShort: active.awayShort,
    minute: active.minutes > 0 ? active.minutes : null,
    finished: active.finished,
  };
}

/**
 * Builds the Option B High-Suspense Broadcast Card payload from a live dashboard
 * and optional triggering squad events.
 */
export function buildLiveAlertCardData({
  locale,
  dashboard,
  events,
}: {
  locale: Locale;
  dashboard: LiveManagerDashboardData;
  events: ReadonlyArray<ManagerSquadLiveEvent>;
}): LiveAlertCardData {
  const primary = events[0] ?? null;
  const safetyScore = dashboard.rank.safetyScore;
  const safetyDelta = dashboard.rank.safetyDelta;
  const overallRankDelta = dashboard.rank.rankDelta;

  const verdictTone: "up" | "down" | "neutral" =
    safetyDelta > 0 || (safetyDelta === 0 && (overallRankDelta ?? 0) > 0)
      ? "up"
      : safetyDelta < 0 || (safetyDelta === 0 && (overallRankDelta ?? 0) < 0)
        ? "down"
        : "neutral";

  const eventRankImpact =
    events.length > 0 ? computeEventsRankImpact(events, dashboard) : null;
  const displayRankDelta = eventRankImpact
    ? eventRankImpact.rankDelta
    : overallRankDelta;
  const displayRankDeltaPercent = eventRankImpact
    ? eventRankImpact.rankDeltaPercent
    : dashboard.rank.rankDeltaPercent;

  const hasLiveFixture = dashboard.fixtures.some((f) => f.started && !f.finished);
  const isLive = hasLiveFixture || !dashboard.allMatchesFinished;

  // Resolve top GW star (or Captain) so `/live` pulse cards still showcase a hero player!
  let pulseStar: LiveAlertCardData["pulseStar"] = null;
  if (!primary) {
    const scoringSlots = [
      ...dashboard.squad.pitchStarters,
      ...dashboard.squad.benchSlots,
    ].filter((s) => s.isActiveScoring && s.player);

    scoringSlots.sort((a, b) => {
      if (b.multipliedPoints !== a.multipliedPoints) {
        return b.multipliedPoints - a.multipliedPoints;
      }
      if (b.effectiveMultiplier !== a.effectiveMultiplier) {
        return b.effectiveMultiplier - a.effectiveMultiplier;
      }
      return b.rawPoints - a.rawPoints;
    });

    const bestSlot = scoringSlots[0] ?? null;
    if (bestSlot?.player) {
      pulseStar = {
        playerCode: bestSlot.player.code,
        playerName: bestSlot.player.webName,
        teamCode: bestSlot.player.teamCode,
        teamShort: bestSlot.player.teamShort,
        multiplier: bestSlot.effectiveMultiplier,
        gwPoints: bestSlot.multipliedPoints,
        match: resolveTeamMatchContext(
          dashboard.fixtures,
          bestSlot.player.teamId
        ),
      };
    } else if (
      dashboard.rank.captainComparison.yourCaptainName &&
      dashboard.rank.captainComparison.yourCaptainCode
    ) {
      pulseStar = {
        playerCode: dashboard.rank.captainComparison.yourCaptainCode,
        playerName: dashboard.rank.captainComparison.yourCaptainName,
        teamCode: 0,
        teamShort: "",
        multiplier: 2,
        gwPoints: dashboard.rank.captainComparison.yourCaptainPoints,
        match: null,
      };
    }
  }

  return {
    locale,
    mode: primary ? "event" : "pulse",
    gameweekId: dashboard.gameweekId,
    isLive,
    teamName: dashboard.manager.teamName || dashboard.manager.managerName,
    managerId: dashboard.manager.id,
    heroEvent: primary
      ? {
          kind: primary.kind,
          playerCode: primary.code,
          playerName: primary.webName,
          teamCode: primary.teamCode,
          teamShort: primary.teamShort,
          multiplier: primary.multiplier,
          effectivePointsDelta: primary.effectivePointsDelta,
          extraEventsCount: Math.max(0, events.length - 1),
          match: resolveTeamMatchContext(dashboard.fixtures, primary.teamId),
        }
      : null,
    pulseStar,
    verdictTone,
    safetyScore,
    safetyDelta,
    gwPoints: dashboard.squad.netGwPoints,
    playedCount: dashboard.squad.playedScoringSlots,
    totalCount: dashboard.squad.totalScoringSlots,
    remainingCount: dashboard.squad.toPlayScoringSlots,
    rankDelta: displayRankDelta,
    rankDeltaPercent: displayRankDeltaPercent,
    overallAverage:
      dashboard.rank.displayOverallAverage ??
      dashboard.rank.overallAverageGross ??
      dashboard.rank.overallAverageNet,
    top10kAverage: dashboard.rank.top10kAverageNet,
  };
}

/**
 * Computes a squad event's net rank-relative points impact against the
 * manager's near-rank cohort (`rawPointsDelta * (multiplier - eoFraction)`).
 *
 * For example, owning Haaland (1x) without captaincy when near-rank EO is 165%
 * yields `4 * (1 - 1.65) = -2.6` net points — a goal that actually drops rank.
 */
export function computeEventNetImpactPoints(
  ev: ManagerSquadLiveEvent,
  dashboard: LiveManagerDashboardData
): number | null {
  const eoRow = dashboard.rank.playerEoMap?.[ev.playerId];
  const eoPercent = eoRow?.nearEo ?? eoRow?.top10kEo ?? null;
  if (typeof eoPercent !== "number" || !Number.isFinite(eoPercent)) {
    return null;
  }
  const eoFraction = eoPercent / 100;
  return ev.rawPointsDelta * (ev.multiplier - eoFraction);
}

/**
 * Computes the exact EO-adjusted rank impact attributable specifically to the
 * triggering squad event(s) (NOT the cumulative Gameweek rank swing since
 * pre-GW), using the live `whatIfCurve` around the manager's current score.
 *
 * Sign convention matches `rankDelta`:
 *  - Positive (`> 0`): the event pushed the manager UP in rank (green arrow).
 *  - Negative (`< 0`): the event dropped the manager DOWN in rank (red arrow).
 */
export function computeEventsRankImpact(
  events: ReadonlyArray<ManagerSquadLiveEvent>,
  dashboard: LiveManagerDashboardData
): { rankDelta: number; rankDeltaPercent: number | null } | null {
  if (events.length === 0) return null;

  let totalNetPoints = 0;
  for (const ev of events) {
    const eoNet = computeEventNetImpactPoints(ev, dashboard);
    totalNetPoints += eoNet ?? ev.effectivePointsDelta;
  }

  if (Math.abs(totalNetPoints) < 1e-6) {
    return { rankDelta: 0, rankDeltaPercent: 0 };
  }

  const liveRank = Math.max(
    1,
    Math.round(
      dashboard.rank.postSubsRank || dashboard.rank.estimatedLiveRank || 1
    )
  );
  const totalManagers = Math.max(
    1,
    Math.round(dashboard.rank.totalManagers || 1)
  );
  const curve = dashboard.rank.whatIfCurve;

  let rankBeforeEvent: number;
  if (curve && curve.length >= 2) {
    const centerScore = dashboard.squad.liveTotalPoints;
    rankBeforeEvent = lookupWhatIfCurveRank(
      centerScore - totalNetPoints,
      curve,
      liveRank,
      totalManagers
    );
  } else {
    const rpp = Math.max(1, dashboard.rank.ranksPerPoint || 1);
    rankBeforeEvent = Math.max(
      1,
      Math.min(totalManagers, Math.round(liveRank + totalNetPoints * rpp))
    );
  }

  const eventRankDelta = Math.round(rankBeforeEvent - liveRank);
  const rawPct =
    rankBeforeEvent > 0 ? (eventRankDelta / rankBeforeEvent) * 100 : null;
  const roundedPct =
    rawPct !== null && Number.isFinite(rawPct)
      ? Number(rawPct.toFixed(1)) || 0
      : null;

  return {
    rankDelta: eventRankDelta,
    rankDeltaPercent: roundedPct,
  };
}

const RANK_DROP_EO_THRESHOLD = -0.1;

function resolveSingleEventHeadline(
  locale: Locale,
  ev: ManagerSquadLiveEvent,
  rankHurtByEo: boolean
): string {
  const tg = getDictionary(locale).social.tg;
  const player = ev.webName;

  switch (ev.kind) {
    case "goal":
      if (rankHurtByEo) {
        if (ev.isTripleCaptain) {
          return format(tg.liveAlertGoalRankDropTripleCaptain, { player });
        }
        if (ev.isCaptain) {
          return format(tg.liveAlertGoalRankDropCaptain, { player });
        }
        return format(tg.liveAlertGoalRankDropSingle, { player });
      }
      if (ev.isTripleCaptain) {
        return format(tg.liveAlertGoalTripleCaptain, { player });
      }
      if (ev.isCaptain) {
        return format(tg.liveAlertGoalCaptain, { player });
      }
      return format(tg.liveAlertGoalSingle, { player });
    case "assist":
      if (rankHurtByEo) {
        if (ev.isCaptain) {
          return format(tg.liveAlertAssistRankDropCaptain, { player });
        }
        return format(tg.liveAlertAssistRankDropSingle, { player });
      }
      if (ev.isCaptain) {
        return format(tg.liveAlertAssistCaptain, { player });
      }
      return format(tg.liveAlertAssistSingle, { player });
    case "penalty_saved":
      return format(
        rankHurtByEo ? tg.liveAlertPenSaveRankDrop : tg.liveAlertPenSave,
        { player }
      );
    case "penalty_missed":
      return format(tg.liveAlertPenMiss, { player });
    case "red_card":
      return format(tg.liveAlertRedCard, { player });
    case "own_goal":
      return format(tg.liveAlertOwnGoal, { player });
    case "cs_lost":
      return format(tg.liveAlertCsLost, { player });
    case "defcon":
      return format(
        rankHurtByEo ? tg.liveAlertDefconRankDrop : tg.liveAlertDefcon,
        { player }
      );
    case "bonus_confirmed":
      return format(
        rankHurtByEo ? tg.liveAlertBonusRankDrop : tg.liveAlertBonusConfirmed,
        { player }
      );
    case "var_goal_cancelled":
    case "var_assist_cancelled":
      return format(tg.liveAlertVarCancelled, { player });
  }
}

export function resolveEventShortLabel(
  locale: Locale,
  kind: LiveAlertEventKind
): string {
  const tg = getDictionary(locale).social.tg;
  switch (kind) {
    case "goal":
      return tg.liveAlertEventGoal;
    case "assist":
      return tg.liveAlertEventAssist;
    case "penalty_saved":
      return tg.liveAlertEventPenSave;
    case "penalty_missed":
      return tg.liveAlertEventPenMiss;
    case "red_card":
      return tg.liveAlertEventRedCard;
    case "own_goal":
      return tg.liveAlertEventOwnGoal;
    case "cs_lost":
      return tg.liveAlertEventCsLost;
    case "defcon":
      return tg.liveAlertEventDefcon;
    case "bonus_confirmed":
      return tg.liveAlertEventBonus;
    case "var_goal_cancelled":
    case "var_assist_cancelled":
      return tg.liveAlertEventVar;
  }
}

function resolveEventSuspenseFooter(
  locale: Locale,
  kind: LiveAlertEventKind | null,
  options?: { rankHurtByEo?: boolean; isOverallRankDown?: boolean }
): string {
  const tg = getDictionary(locale).social.tg;
  const rankHurtByEo = Boolean(options?.rankHurtByEo);
  const isOverallRankDown = Boolean(options?.isOverallRankDown);

  switch (kind) {
    case "goal":
      return rankHurtByEo
        ? tg.liveAlertRankDropGoalFooter
        : tg.liveAlertSuspenseGoalFooter;
    case "assist":
      return rankHurtByEo
        ? tg.liveAlertRankDropAssistFooter
        : tg.liveAlertSuspenseAssistFooter;
    case "penalty_saved":
    case "defcon":
    case "bonus_confirmed":
      return rankHurtByEo
        ? tg.liveAlertRankDropPositiveFooter
        : tg.liveAlertSuspensePositiveFooter;
    case "penalty_missed":
    case "red_card":
    case "own_goal":
    case "cs_lost":
    case "var_goal_cancelled":
    case "var_assist_cancelled":
      return isOverallRankDown
        ? tg.liveAlertSuspenseNegativeDropFooter
        : tg.liveAlertSuspenseNegativeFooter;
    default:
      return tg.liveAlertSuspenseFooter;
  }
}

function formatHeadlineLinesHtml(headline: string): string {
  return headline
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => `<b>${escapeTelegramHtml(line)}</b>`)
    .join("\n\n");
}

/**
 * Formats the concise, high-suspense Arabic or English Telegram HTML caption
 * matching the Doctor Fantasy brand voice (never repeating stats already
 * displayed inside the attached broadcast PNG card) + deep-link CTA button
 * straight to `/{locale}/live?id={managerId}`.
 *
 * Adapts tone dynamically to rank impact:
 * - Positive event that hurts rank via high Effective Ownership (e.g. owning
 *   Haaland 1x uncaptained when near-rank EO > 100%) drops celebratory emojis
 *   and surfaces the rank-drop curiosity hook.
 * - Negative events, negative bursts, and red-arrow `/live` pulses omit joy.
 */
export function formatLiveMatchAlertTelegram({
  locale,
  dashboard,
  events,
}: {
  locale: Locale;
  dashboard: LiveManagerDashboardData;
  events: ReadonlyArray<ManagerSquadLiveEvent>;
}): {
  html: string;
  button: { text: string; url: string };
  card: LiveAlertCardData;
} {
  const dict = getDictionary(locale);
  const tg = dict.social.tg;
  const baseUrl = resolvePublicSiteBaseUrl();
  const liveUrl = `${baseUrl}${localePath(locale, `/live?id=${dashboard.manager.id}`)}`;
  const card = buildLiveAlertCardData({ locale, dashboard, events });
  const isOverallRankDown =
    events.length > 0 && card.rankDelta !== null
      ? card.rankDelta < 0
      : card.verdictTone === "down" ||
        (dashboard.rank.rankDelta !== null && dashboard.rank.rankDelta < 0);

  const blocks: string[] = [];

  if (events.length === 0) {
    const titleTemplate =
      card.verdictTone === "down"
        ? tg.cmdLiveTitleDown
        : card.verdictTone === "neutral"
          ? tg.cmdLiveTitleNeutral
          : tg.cmdLiveTitle;
    const pulseTitle = format(titleTemplate, {
      team: card.teamName,
      gw: dashboard.gameweekId,
    });
    blocks.push(`<b>${escapeTelegramHtml(pulseTitle)}</b>`);
    blocks.push(escapeTelegramHtml(tg.cmdLiveFooter));
  } else if (events.length === 1) {
    const ev = events[0]!;
    const netImpact = computeEventNetImpactPoints(ev, dashboard);
    const rankHurtByEo =
      isPositiveAlertEvent(ev.kind) &&
      netImpact !== null &&
      netImpact < RANK_DROP_EO_THRESHOLD;

    const headline = resolveSingleEventHeadline(locale, ev, rankHurtByEo);
    blocks.push(formatHeadlineLinesHtml(headline));
    blocks.push(
      escapeTelegramHtml(
        resolveEventSuspenseFooter(locale, ev.kind, {
          rankHurtByEo,
          isOverallRankDown,
        })
      )
    );
  } else {
    let totalEffectivePts = 0;
    let totalNetImpact = 0;
    let eoMeasuredCount = 0;
    let hasPositive = false;
    let hasNegative = false;

    for (const ev of events) {
      totalEffectivePts += ev.effectivePointsDelta;
      if (isPositiveAlertEvent(ev.kind)) hasPositive = true;
      else hasNegative = true;
      const imp = computeEventNetImpactPoints(ev, dashboard);
      if (imp !== null) {
        totalNetImpact += imp;
        eoMeasuredCount += 1;
      }
    }

    const burstHurtByEo =
      totalEffectivePts > 0 &&
      eoMeasuredCount > 0 &&
      totalNetImpact < RANK_DROP_EO_THRESHOLD;
    const burstIsNegative = totalEffectivePts < 0 || (!hasPositive && hasNegative);
    const burstIsMixed = hasPositive && hasNegative && !burstIsNegative && !burstHurtByEo;

    const burstTitle = burstIsNegative
      ? tg.liveAlertBurstTitleNegative
      : burstHurtByEo || burstIsMixed
        ? tg.liveAlertBurstTitleNeutral
        : tg.liveAlertBurstTitle;

    const burstFooter = burstHurtByEo
      ? tg.liveAlertRankDropBurstFooter
      : burstIsNegative
        ? isOverallRankDown
          ? tg.liveAlertSuspenseNegativeDropFooter
          : tg.liveAlertSuspenseNegativeFooter
        : tg.liveAlertSuspenseFooter;

    const lines = events.slice(0, 4).map((ev) => {
      const label = resolveEventShortLabel(locale, ev.kind);
      const ptsText = formatSignedInt(ev.effectivePointsDelta);
      const capBadge = ev.isTripleCaptain
        ? " (3×C)"
        : ev.isCaptain
          ? " (C)"
          : "";
      return `• ${escapeTelegramHtml(label)} — <b>${escapeTelegramHtml(ev.webName)}${capBadge}</b> (${escapeTelegramHtml(ptsText)})`;
    });
    blocks.push(
      [`<b>${escapeTelegramHtml(burstTitle)}</b>`, ...lines].join("\n")
    );
    blocks.push(escapeTelegramHtml(burstFooter));
  }

  return {
    html: blocks.join("\n\n"),
    button: {
      text: tg.liveAlertRevealBtn,
      url: liveUrl,
    },
    card,
  };
}
