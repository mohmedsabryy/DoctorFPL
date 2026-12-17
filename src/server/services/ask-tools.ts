import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { resolveSinglePlayerId } from "@/lib/ask-entity-resolver";
import type {
  AskCaptaincyCandidate,
  AskCaptaincyGridBlock,
  AskChipCode,
  AskChipStrategyBlock,
  AskChipWindowItem,
  AskComparePlayerItem,
  AskDoctorIntelBlock,
  AskFdrLevel,
  AskFixturePill,
  AskGwPhase,
  AskIllegalMoveReason,
  AskIntelItem,
  AskLineupAlert,
  AskLineupAuditBlock,
  AskLinkFplPromptBlock,
  AskLiveImpactBlock,
  AskLiveThreatItem,
  AskManagerBadge,
  AskPlayerCompareBlock,
  AskPlayerStub,
  AskPositionId,
  AskRotationRisk,
  AskScoutListBlock,
  AskScoutPlayerItem,
  AskToolStepKey,
  AskTransferMoveItem,
  AskTransferPlanBlock,
  AskTransferPlanItem,
  AskUiBlock,
} from "@/lib/ask-types";
import {
  buildFdrMatrixRows,
  resolveUpcomingOpenGameweekId,
  resolveWindowGameweeks,
  type FdrMode,
} from "@/lib/fdr-model";
import { isValidManagerId } from "@/lib/fpl-api";
import { lookupWhatIfCurveRank } from "@/lib/live-scoring";
import {
  computeCaptaincyAdvice,
  computeChipWindowRadar,
  computeDoctorSuggest,
  computeLeagueCaptaincyBoard,
  FPL_FINAL_GW,
  getPlayerGwHaulProb,
  getPlayerGwXpts,
  getPlayerHorizonXpts,
  optimizeLineupForSquad,
  simulatePlannerHorizon,
  solveSellPlayerReplacements,
  solveTargetPlayerRoutes,
} from "@/lib/planner-engine";
import type {
  PlannerDataset,
  PlannerDraftPayload,
  PlannerManagerSeed,
  PlannerPlayer,
  ResolvedPlannerGwState,
} from "@/lib/planner-types";
import { normalizeSearchToken } from "@/lib/player-names";
import type { FplChipCode } from "@/lib/profile";
import {
  PL_2026_MANAGERS_BY_CLUB,
  resolveClubManagerMeta,
} from "@/lib/studio-managers";
import { queryPublicEditorialFeed } from "@/server/services/content";
import { queryFdrDataset } from "@/server/services/fdr";
import { loadInjuriesBoard } from "@/server/services/injuries";
import { queryPublicLineupsByGw } from "@/server/services/lineups";
import { loadLiveManagerDashboard } from "@/server/services/live-rank";
import {
  getPlannerDataset,
  loadManagerPlannerSeed,
  queryPlannerDataset,
} from "@/server/services/planner";
import { queryPublicPressConferences } from "@/server/services/press-conferences";
import {
  loadManagerSquadPriceShield,
  loadPriceChangesBoard,
} from "@/server/services/price-changes";

export type AskToolName =
  | "get_captaincy_analysis"
  | "get_transfer_recommendations"
  | "compare_players"
  | "scout_players"
  | "get_team_audit_and_best_xi"
  | "get_chip_strategy"
  | "get_price_change_outlook"
  | "get_fixtures_and_fdr"
  | "get_doctor_intel"
  | "get_live_rank_and_alltime";

export const ASK_TOOL_STEP_BY_NAME: Record<AskToolName, AskToolStepKey> = {
  get_captaincy_analysis: "computing_captaincy",
  get_transfer_recommendations: "solving_transfers",
  compare_players: "comparing_players",
  scout_players: "scouting_market",
  get_team_audit_and_best_xi: "auditing_lineup",
  get_chip_strategy: "evaluating_chips",
  get_price_change_outlook: "checking_prices",
  get_fixtures_and_fdr: "checking_fixtures",
  get_doctor_intel: "reading_doctor_intel",
  get_live_rank_and_alltime: "checking_live_rank",
};

export type AskSessionContext = {
  locale: Locale;
  dataset: PlannerDataset;
  playerById: Map<number, PlannerPlayer>;
  openGwId: number;
  currentGwId: number;
  gwPhase: AskGwPhase;
  deadlineIso: string | null;
  fplManagerId: number | null;
  managerSource: "account" | "guest" | null;
  managerSeed: PlannerManagerSeed | null;
  managerBadge: AskManagerBadge | null;
  draftPayload: PlannerDraftPayload | null;
  horizonMap: Map<number, ResolvedPlannerGwState> | null;
  openGwState: ResolvedPlannerGwState | null;
  ownedPlayerIds: Set<number>;
};

export type AskToolResult = {
  toolName: AskToolName;
  stepKey: AskToolStepKey;
  llmData: Record<string, unknown>;
  uiBlock: AskUiBlock | null;
};

function round1(val: number): number {
  return Number.isFinite(val) ? Math.round(val * 10) / 10 : 0;
}

function round2(val: number): number {
  return Number.isFinite(val) ? Math.round(val * 100) / 100 : 0;
}

function clampFdr(val: number | null | undefined): AskFdrLevel {
  const n = Math.round(Number(val ?? 3));
  if (n <= 1) return 1;
  if (n >= 5) return 5;
  return n as AskFdrLevel;
}

function mapChipToShort(code: FplChipCode): AskChipCode {
  switch (code) {
    case "wildcard":
      return "WC";
    case "freehit":
      return "FH";
    case "bboost":
      return "BB";
    case "3xc":
      return "TC";
  }
}

function toPlayerStub(player: PlannerPlayer): AskPlayerStub {
  return {
    playerId: player.id,
    code: player.code,
    webName: player.webName,
    teamId: player.team.id,
    teamShort: player.team.shortName,
    teamCode: player.team.code,
    positionId: player.position.id as AskPositionId,
    priceTenths: player.nowCost,
    ownershipPct: round1(player.selectedByPercent ?? 0),
    seasonPoints: player.totalPoints,
    status: player.status,
    chanceOfPlaying: player.chanceOfPlaying,
  };
}

function mapRotationRisk(
  player: PlannerPlayer,
  gwId: number
): AskRotationRisk {
  if (
    player.status === "i" ||
    player.status === "s" ||
    player.status === "u" ||
    player.chanceOfPlaying === 0
  ) {
    return "out";
  }
  const level = player.rotationRiskByGw?.[gwId];
  if (level === "high") return "high";
  if (level === "medium") return "medium";
  if (level === "low") {
    return (player.starts ?? 0) >= 8 && (player.chanceOfPlaying ?? 100) >= 100
      ? "nailed"
      : "low";
  }
  return (player.chanceOfPlaying ?? 100) < 75 ? "medium" : "low";
}

function extractTacticalTags(player: PlannerPlayer): string[] {
  const tp = player.tacticalProfile;
  if (!tp) return [];
  const tags: string[] = [];
  if (tp.isOopAttacker) tags.push("oop");
  if (tp.isDefconMonster) tags.push("defcon");
  if (tp.isClubTalisman) tags.push("talisman");
  if (tp.trajectory === "due_haul") tags.push("due_haul");
  if (tp.trajectory === "rising") tags.push("rising");
  if (tp.trajectory === "returning_star") tags.push("returning");
  if (tp.trajectory === "dropped_risk") tags.push("dropped_risk");
  if (tp.onSuspensionTightrope) tags.push("tightrope");
  if (tp.priceSignal === "rising_soon") tags.push("price_rise");
  if (tp.priceSignal === "falling_soon") tags.push("price_drop");
  return tags.slice(0, 4);
}

function buildNextFixtures(
  dataset: PlannerDataset,
  teamId: number,
  startGw: number,
  horizonGws: number
): AskFixturePill[] {
  const pills: AskFixturePill[] = [];
  const endGw = Math.min(FPL_FINAL_GW, startGw + horizonGws - 1);
  for (let gw = startGw; gw <= endGw; gw++) {
    const tiles = dataset.teamFixtures[teamId]?.[gw] ?? [];
    if (tiles.length === 0) {
      pills.push({
        gwId: gw,
        opponentShort: "BGW",
        isHome: true,
        fdr: 5,
        isBlank: true,
      });
    } else {
      for (const tile of tiles) {
        pills.push({
          gwId: gw,
          opponentShort: tile.opponentShort,
          isHome: tile.isHome,
          fdr: clampFdr(tile.difficulty),
        });
      }
    }
  }
  return pills;
}

function stripHtmlClean(html: string | null | undefined, maxLen = 260): string {
  if (!html) return "";
  const plain = html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
  if (plain.length <= maxLen) return plain;
  return `${plain.slice(0, maxLen - 1).trimEnd()}…`;
}

function resolveGwPhase(dataset: PlannerDataset): {
  openGwId: number;
  currentGwId: number;
  gwPhase: AskGwPhase;
  deadlineIso: string | null;
} {
  const nowMs = Date.now();
  const currentGw =
    dataset.gameweeks.find((g) => g.isCurrent) ??
    dataset.gameweeks.find((g) => !g.finished) ??
    dataset.gameweeks[0];
  const openGwId = resolveUpcomingOpenGameweekId(
    dataset.gameweeks.map((g) => ({
      ...g,
    })),
    nowMs
  );
  const openGw = dataset.gameweeks.find((g) => g.id === openGwId) ?? currentGw;
  const currentGwId = currentGw?.id ?? openGwId;

  let gwPhase: AskGwPhase = "pre_deadline";
  if (currentGw) {
    const curDeadlineMs = Date.parse(currentGw.deadlineTime);
    if (Number.isFinite(curDeadlineMs) && curDeadlineMs <= nowMs) {
      if (!currentGw.finished || !currentGw.dataChecked) {
        gwPhase = "live";
      } else {
        gwPhase = "pre_deadline";
      }
    }
  }

  return {
    openGwId,
    currentGwId,
    gwPhase,
    deadlineIso: openGw?.deadlineTime ?? null,
  };
}

const L1_DATASET_TTL_MS = 60_000;
let l1DatasetEntry: { data: PlannerDataset; expiresAt: number } | null = null;
let l1DatasetInFlight: Promise<PlannerDataset> | null = null;

async function loadCachedOrRawPlannerDataset(): Promise<PlannerDataset> {
  const now = Date.now();
  if (l1DatasetEntry && l1DatasetEntry.expiresAt > now) {
    return l1DatasetEntry.data;
  }
  if (l1DatasetInFlight) {
    return l1DatasetInFlight;
  }

  l1DatasetInFlight = (async () => {
    try {
      const cached = await getPlannerDataset();
      if (cached.data) {
        l1DatasetEntry = { data: cached.data, expiresAt: Date.now() + L1_DATASET_TTL_MS };
        return cached.data;
      }
    } catch {
      // Fallback outside Next.js request context (e.g. CLI verification scripts).
    }
    const raw = await queryPlannerDataset();
    if (!raw.data) {
      throw new Error("planner_dataset_unavailable");
    }
    l1DatasetEntry = { data: raw.data, expiresAt: Date.now() + L1_DATASET_TTL_MS };
    return raw.data;
  })().finally(() => {
    l1DatasetInFlight = null;
  });

  return l1DatasetInFlight;
}

async function safeLoadAllTimeStats() {
  try {
    const mod = await import("@/server/services/exclusive-teams");
    return await mod.getAllTimeStatsSnapshot("gw", null);
  } catch {
    return null;
  }
}

/**
 * Loads the unified Ask Doctor session context (cached dataset + optional manager
 * squad/bank/FT/chips reconstructed via Planner engine).
 */
export async function loadAskSessionContext(params: {
  locale: Locale;
  fplManagerId?: number | null;
  managerSource?: "account" | "guest" | null;
}): Promise<AskSessionContext> {
  const dataset = await loadCachedOrRawPlannerDataset();
  const playerById = new Map(dataset.players.map((p) => [p.id, p]));
  const { openGwId, currentGwId, gwPhase, deadlineIso } =
    resolveGwPhase(dataset);

  const validId =
    params.fplManagerId && isValidManagerId(params.fplManagerId)
      ? params.fplManagerId
      : null;

  let managerSeed: PlannerManagerSeed | null = null;
  let draftPayload: PlannerDraftPayload | null = null;
  let horizonMap: Map<number, ResolvedPlannerGwState> | null = null;
  let openGwState: ResolvedPlannerGwState | null = null;
  let managerBadge: AskManagerBadge | null = null;
  const ownedPlayerIds = new Set<number>();

  if (validId) {
    try {
      const loaded = await loadManagerPlannerSeed({
        managerId: validId,
        baseGw: openGwId,
        dataset,
        origin: params.managerSource === "account" ? "linked" : "imported",
      });
      if (loaded.ok) {
        managerSeed = loaded.seed;
        draftPayload = loaded.payload;
        horizonMap = simulatePlannerHorizon(loaded.payload, dataset);
        openGwState = horizonMap.get(openGwId) ?? null;

        for (const member of loaded.seed.initialSquad) {
          ownedPlayerIds.add(member.id);
        }

        managerBadge = {
          managerId: loaded.seed.managerId,
          teamName: loaded.seed.teamName,
          managerName: loaded.seed.managerName,
          overallRank: loaded.seed.overallRank,
          bankTenths: openGwState?.bankTenths ?? loaded.seed.initialBank,
          freeTransfers:
            openGwState?.freeTransfersAvailable ??
            loaded.seed.initialFreeTransfers,
          gwId: openGwId,
          source: params.managerSource ?? "guest",
        };
      }
    } catch (error) {
      console.error("[ask-tools] failed to load manager seed", error);
    }
  }

  return {
    locale: params.locale,
    dataset,
    playerById,
    openGwId,
    currentGwId,
    gwPhase,
    deadlineIso,
    fplManagerId: validId,
    managerSource: validId ? (params.managerSource ?? "guest") : null,
    managerSeed,
    managerBadge,
    draftPayload,
    horizonMap,
    openGwState,
    ownedPlayerIds,
  };
}

/**
 * Produces an ultra-compact (~350-token) JSON-friendly summary of the live GW
 * and the manager's 15-player squad for the LLM orchestrator prompt.
 */
export function buildCompactContextForLlm(
  ctx: AskSessionContext
): Record<string, unknown> {
  const base: Record<string, unknown> = {
    season: "2026/27",
    openGwId: ctx.openGwId,
    currentGwId: ctx.currentGwId,
    gwPhase: ctx.gwPhase,
    deadlineIso: ctx.deadlineIso,
    hasLinkedSquad: Boolean(ctx.openGwState && ctx.managerSeed),
    verified2026ManagersByClub: Object.fromEntries(
      Object.entries(PL_2026_MANAGERS_BY_CLUB).map(([code, m]) => [
        code,
        ctx.locale === "ar" ? `${m.fullName} (${m.nameAr})` : m.fullName,
      ])
    ),
  };

  if (ctx.openGwState && ctx.managerSeed) {
    const gwState = ctx.openGwState;
    const availableChips = (
      ["wildcard", "freehit", "bboost", "3xc"] as const
    )
      .filter((code) => gwState.chips[code]?.status === "available")
      .map(mapChipToShort);

    const playersByClub = new Map<string, string[]>();
    for (const node of gwState.squad) {
      const code = node.player.team.shortName;
      const list = playersByClub.get(code) ?? [];
      list.push(node.player.webName);
      playersByClub.set(code, list);
    }
    const clubsAtMaxLimit = Array.from(playersByClub.entries())
      .filter(([, names]) => names.length >= 3)
      .map(([team, players]) => ({
        team,
        count: players.length,
        players,
      }));

    base.manager = {
      id: ctx.managerSeed.managerId,
      teamName: ctx.managerSeed.teamName,
      overallRank: ctx.managerSeed.overallRank,
      bank: round1(gwState.bankTenths / 10),
      freeTransfers: gwState.freeTransfersAvailable,
      availableChips,
      expertRatingPct: round1(gwState.expertRating),
      captainId: gwState.captainId,
      viceCaptainId: gwState.viceCaptainId,
      clubsAtMaxLimit,
      squad: gwState.squad.map((node) => ({
        id: node.player.id,
        name: node.player.webName,
        team: node.player.team.shortName,
        pos: node.player.position.shortName,
        sell: round1(node.sellingPrice / 10),
        now: round1(node.nowCost / 10),
        gwXp: round1(node.gwXpts),
        status: node.player.status,
        starter: gwState.starters.some((s) => s.player.id === node.player.id),
      })),
    };
  }

  return base;
}

// ── Tool 1: Captaincy Analysis ──────────────────────────────────────────────

async function toolGetCaptaincyAnalysis(
  args: { gwId?: number; includeGeneral?: boolean },
  ctx: AskSessionContext
): Promise<AskToolResult> {
  const gwId =
    typeof args.gwId === "number" && args.gwId >= 1 && args.gwId <= 38
      ? Math.trunc(args.gwId)
      : ctx.openGwId;
  const gwState = ctx.horizonMap?.get(gwId) ?? ctx.openGwState;
  const scopedToSquad = Boolean(gwState && !args.includeGeneral);

  const allTimeSnap = await safeLoadAllTimeStats();
  const allTimeCapPctById = new Map<number, number>();
  if (allTimeSnap) {
    for (const entry of allTimeSnap.mostCaptained) {
      allTimeCapPctById.set(entry.id, round1(entry.percent));
    }
  }

  let safeId: number | null = null;
  let diffId: number | null = null;
  let candidatePool: PlannerPlayer[] = [];
  let extraPool: PlannerPlayer[] = [];

  if (scopedToSquad && gwState) {
    // Evaluate all 15 fit squad players (including bench options carried over from last GW)
    // so high-xP attackers like Tavernier/Evanilson aren't hidden behind stale bench order.
    const captaincy = computeCaptaincyAdvice(
      gwState,
      ctx.dataset.clubHealthByTeamId,
      new Set(),
      { includeBench: true }
    );
    safeId = captaincy.normal?.node.player.id ?? null;
    diffId = captaincy.aggressive?.node.player.id ?? null;

    const squadCaptainMerit = (p: PlannerPlayer, gwXpts: number): number => {
      const haul = getPlayerGwHaulProb(p, gwId);
      const formVal = p.form ?? 0;
      const fxs = ctx.dataset.teamFixtures[p.team.id]?.[gwId] ?? [];
      const isDgw = fxs.length >= 2;
      const eliteOopDef =
        p.position.id === 2 &&
        (isDgw ||
          (Boolean(p.tacticalProfile?.isOopAttacker) &&
            haul >= 0.22 &&
            formVal >= 4.0 &&
            gwXpts >= 6.0));
      const posBonus =
        p.position.id >= 3 ? 0.65 : eliteOopDef ? -0.1 : -1.05;
      const formBonus = formVal >= 5.0 ? 0.2 : 0;
      const homeBonus = isDgw ? 0.35 : fxs[0]?.isHome ? 0.18 : -0.15;
      const hardAwayPen =
        !isDgw && !fxs[0]?.isHome && (fxs[0]?.difficulty ?? 3) >= 4 ? -0.6 : 0;
      return (
        gwXpts * 1.45 +
        haul * 10 +
        posBonus +
        formBonus +
        homeBonus +
        hardAwayPen
      );
    };

    const squadSorted = [...gwState.squad]
      .filter(
        (s) =>
          s.player.position.id !== 1 &&
          !s.isFlaggedOut &&
          !s.isDoubtful &&
          s.gwFixtures.length > 0 &&
          s.gwXpts > 0
      )
      .sort(
        (a, b) =>
          squadCaptainMerit(b.player, b.gwXpts) -
            squadCaptainMerit(a.player, a.gwXpts) || b.gwXpts - a.gwXpts
      )
      .map((s) => s.player);

    const picked: PlannerPlayer[] = [];
    const seen = new Set<number>();
    const addById = (id: number | null) => {
      if (!id || seen.has(id)) return;
      const p = ctx.playerById.get(id);
      if (p) {
        seen.add(p.id);
        picked.push(p);
      }
    };
    addById(safeId);
    addById(diffId);
    for (const p of squadSorted) {
      if (picked.length >= 4) break;
      if (!seen.has(p.id)) {
        seen.add(p.id);
        picked.push(p);
      }
    }
    candidatePool = picked;
    extraPool = squadSorted
      .filter((p) => !seen.has(p.id) && p.position.id >= 3)
      .slice(0, 2);
  } else {
    const leagueBoard = computeLeagueCaptaincyBoard({
      dataset: ctx.dataset,
      gwId,
    });
    candidatePool = leagueBoard.featured;
    extraPool = leagueBoard.extraOptions;
    safeId = leagueBoard.safeId;
    diffId = leagueBoard.diffId;
  }

  const candidates: AskCaptaincyCandidate[] = candidatePool.map((p, idx) => {
    const fixtures = ctx.dataset.teamFixtures[p.team.id]?.[gwId] ?? [];
    const firstFix = fixtures[0];
    const roleTag: AskCaptaincyCandidate["roleTag"] =
      p.id === safeId
        ? "safe"
        : p.id === diffId
          ? "differential"
          : idx === 1
            ? "vice"
            : "option";

    return {
      ...toPlayerStub(p),
      gwXpts: round1(getPlayerGwXpts(p, gwId)),
      haulProb: round2(getPlayerGwHaulProb(p, gwId)),
      opponentShort: firstFix?.opponentShort ?? "BGW",
      isHome: firstFix?.isHome ?? true,
      fdr: clampFdr(firstFix?.difficulty ?? 5),
      isDoubleGw: fixtures.length > 1,
      roleTag,
      rotationRisk: mapRotationRisk(p, gwId),
      allTimeCapPct: allTimeCapPctById.get(p.id) ?? null,
      isOwned: ctx.ownedPlayerIds.has(p.id),
      isCurrentCaptain: gwState?.captainId === p.id,
      isCurrentVice: gwState?.viceCaptainId === p.id,
    };
  });

  const uiBlock: AskCaptaincyGridBlock = {
    kind: "captaincy_grid",
    gwId,
    scopedToSquad,
    candidates,
  };

  const toLlmExtraOption = (p: PlannerPlayer) => {
    const fixtures = ctx.dataset.teamFixtures[p.team.id]?.[gwId] ?? [];
    const firstFix = fixtures[0];
    return {
      name: p.webName,
      team: p.team.shortName,
      pos: p.position.shortName,
      opp: firstFix
        ? `${firstFix.opponentShort} (${firstFix.isHome ? "H" : "A"})`
        : "BGW",
      fdr: clampFdr(firstFix?.difficulty ?? 5),
      isDoubleGw: fixtures.length > 1,
      gwXpts: round1(getPlayerGwXpts(p, gwId)),
      haulProbPct: Math.round(getPlayerGwHaulProb(p, gwId) * 100),
      form: round1(p.form ?? 0),
      ownPct: round1(p.selectedByPercent ?? 0),
      isPenaltyTaker: p.penaltiesOrder === 1,
      trajectory: p.tacticalProfile?.trajectory ?? "steady",
    };
  };

  return {
    toolName: "get_captaincy_analysis",
    stepKey: "computing_captaincy",
    uiBlock,
    llmData: {
      gwId,
      scopedToSquad,
      candidates: candidates.map((c) => {
        const rawP = ctx.playerById.get(c.playerId);
        return {
          name: c.webName,
          team: c.teamShort,
          pos: rawP?.position.shortName ?? "",
          opp: `${c.opponentShort} (${c.isHome ? "H" : "A"})`,
          fdr: c.fdr,
          isDoubleGw: c.isDoubleGw,
          gwXpts: c.gwXpts,
          haulProbPct: Math.round(c.haulProb * 100),
          form: round1(rawP?.form ?? 0),
          ownPct: c.ownershipPct,
          roleTag: c.roleTag,
          rotationRisk: c.rotationRisk,
          isPenaltyTaker: rawP?.penaltiesOrder === 1,
          trajectory: rawP?.tacticalProfile?.trajectory ?? "steady",
          allTimeCapPct: c.allTimeCapPct,
          isCurrentCaptain: c.isCurrentCaptain,
          isCurrentVice: c.isCurrentVice,
        };
      }),
      otherStrongOptions: extraPool.map(toLlmExtraOption),
    },
  };
}

// ── Tool 2: Transfer Recommendations & Target Routes ────────────────────────

async function toolGetTransferRecommendations(
  args: {
    gwId?: number;
    mode?: "best_moves" | "replace_player" | "buy_target" | "evaluate_move";
    sellPlayer?: string | number;
    buyPlayer?: string | number;
    allowHit?: boolean;
  },
  ctx: AskSessionContext
): Promise<AskToolResult> {
  const gwId =
    typeof args.gwId === "number" && args.gwId >= 1 && args.gwId <= 38
      ? Math.trunc(args.gwId)
      : ctx.openGwId;
  const gwState = ctx.horizonMap?.get(gwId) ?? ctx.openGwState;

  if (!gwState) {
    const promptBlock: AskLinkFplPromptBlock = {
      kind: "link_fpl_prompt",
      reason: "squad_needed",
    };
    return {
      toolName: "get_transfer_recommendations",
      stepKey: "solving_transfers",
      uiBlock: promptBlock,
      llmData: {
        needsFplId: true,
        gwId,
        note: "user_has_no_linked_squad",
      },
    };
  }

  const priceBoardRes = await loadPriceChangesBoard().catch(() => null);
  const priceById = new Map(
    (priceBoardRes?.board.players ?? []).map((p) => [p.id, p])
  );

  const computePriceUrgency = (
    outIds: number[],
    inIds: number[]
  ): AskTransferPlanItem["priceUrgency"] => {
    for (const id of inIds) {
      const item = priceById.get(id);
      if (item && item.tonightLikelihood >= 3) return "buy_tonight";
    }
    for (const id of outIds) {
      const item = priceById.get(id);
      if (item && item.tonightLikelihood <= -3) return "sell_tonight";
    }
    return "safe_to_wait";
  };

  const makePlannerHref = (outIds: number[], inIds: number[]) =>
    `${localePath(ctx.locale, "/planner")}?askOut=${outIds.join(",")}&askIn=${inIds.join(",")}`;

  // Case A: Evaluate a specific user-proposed move (sellPlayer -> buyPlayer)
  if (args.sellPlayer !== undefined && args.buyPlayer !== undefined) {
    const outP = resolveSinglePlayerId({
      query: args.sellPlayer,
      dataset: ctx.dataset,
      ownedPlayerIds: ctx.ownedPlayerIds,
    });
    const inP = resolveSinglePlayerId({
      query: args.buyPlayer,
      dataset: ctx.dataset,
      ownedPlayerIds: ctx.ownedPlayerIds,
    });

    if (outP && inP) {
      const squadNode = gwState.squad.find((s) => s.player.id === outP.id);
      const sellTenths = squadNode?.sellingPrice ?? outP.nowCost;
      const inCostTenths = inP.nowCost;
      const bankAfterTenths = gwState.bankTenths + sellTenths - inCostTenths;
      const affordable = bankAfterTenths >= 0;
      const samePos = outP.position.id === inP.position.id;
      const alreadyOwned = ctx.ownedPlayerIds.has(inP.id);
      const existingSameClubNodes = gwState.squad.filter(
        (s) => s.player.team.id === inP.team.id && s.player.id !== outP.id
      );
      const clubCount = existingSameClubNodes.length;
      const clubCapOk = clubCount < 3;

      const horizonGws = 5;
      const gwXptsGain = round1(
        getPlayerGwXpts(inP, gwId) - getPlayerGwXpts(outP, gwId)
      );
      const horizonXptsGain = round1(
        getPlayerHorizonXpts(inP, gwId, horizonGws) -
          getPlayerHorizonXpts(outP, gwId, horizonGws)
      );
      const hitCost = gwState.freeTransfersAvailable > 0 ? 0 : 4;
      const netGain = round1(horizonXptsGain - hitCost);
      const urgency = computePriceUrgency([outP.id], [inP.id]);

      const plan: AskTransferPlanItem = {
        rank: 1,
        moves: [
          {
            out: toPlayerStub(outP),
            in: toPlayerStub(inP),
            outSellingPriceTenths: sellTenths,
            inCostTenths,
          },
        ],
        gwXptsGain,
        horizonXptsGain,
        horizonGws,
        hitCost,
        netGain,
        bankAfterTenths,
        priceUrgency: urgency,
        plannerHref: makePlannerHref([outP.id], [inP.id]),
      };

      const inPlayerHardFlagged =
        inP.status === "i" ||
        inP.status === "s" ||
        inP.status === "u" ||
        (inP.chanceOfPlaying !== null && inP.chanceOfPlaying <= 50);
      const inPlayerDoubtful =
        inP.status !== "a" ||
        (inP.chanceOfPlaying !== null && inP.chanceOfPlaying < 100);

      const illegalReasons: AskIllegalMoveReason[] = [];
      if (!clubCapOk) illegalReasons.push("club_cap_exceeded");
      if (!affordable) illegalReasons.push("unaffordable");
      if (!samePos) illegalReasons.push("wrong_position");
      if (inPlayerHardFlagged) illegalReasons.push("player_unavailable");
      if (alreadyOwned) illegalReasons.push("already_owned");

      const verdict: AskTransferPlanBlock["verdict"] =
        illegalReasons.length > 0
          ? "roll"
          : hitCost > 0
            ? netGain >= 2.0
              ? "hit_worth_it"
              : "roll"
            : netGain >= 1.5
              ? "make_move"
              : "roll";

      const uiBlock: AskTransferPlanBlock = {
        kind: "transfer_plan",
        gwId,
        horizonGws,
        freeTransfers: gwState.freeTransfersAvailable,
        bankTenths: gwState.bankTenths,
        verdict,
        mode: "evaluate",
        ...(illegalReasons.length > 0 ? { illegalReasons } : {}),
        plans: [plan],
      };

      return {
        toolName: "get_transfer_recommendations",
        stepKey: "solving_transfers",
        uiBlock,
        llmData: {
          mode: "evaluate_move",
          gwId,
          outPlayer: outP.webName,
          outPlayerTeam: outP.team.shortName,
          outPlayerPos: outP.position.shortName,
          outPlayerStatus: outP.status,
          outPlayerChance: outP.chanceOfPlaying,
          outPlayerNews: outP.news ?? null,
          inPlayer: inP.webName,
          inPlayerTeam: inP.team.shortName,
          inPlayerPos: inP.position.shortName,
          inPlayerStatus: inP.status,
          inPlayerChance: inP.chanceOfPlaying,
          inPlayerNews: inP.news ?? null,
          inPlayerFlagged: inPlayerDoubtful,
          inPlayerHardFlagged,
          outOwned: Boolean(squadNode),
          alreadyOwned,
          samePosition: samePos,
          affordable,
          clubCapOk,
          illegalMove: illegalReasons.length > 0,
          illegalReasons,
          existingSameClubPlayers: !clubCapOk
            ? existingSameClubNodes.map((s) => s.player.webName)
            : [],
          clubUnlockRequired: !clubCapOk,
          clubCapTeam: !clubCapOk ? inP.team.shortName : null,
          outSellingPrice: round1(sellTenths / 10),
          inPrice: round1(inCostTenths / 10),
          bankAfter: round1(bankAfterTenths / 10),
          freeTransfers: gwState.freeTransfersAvailable,
          hitCost,
          gwXptsGain,
          horizon5XptsGain: horizonXptsGain,
          net5GwGainAfterHit: netGain,
          priceUrgency: urgency,
          outPriceTonightLikelihood: priceById.get(outP.id)?.tonightLikelihood ?? 0,
          inPriceTonightLikelihood: priceById.get(inP.id)?.tonightLikelihood ?? 0,
          verdict,
        },
      };
    }
  }

  // Case B: Find best fit replacements for a specific outgoing player ("أبيع فان هيكي ولا لأ وأجيب مين؟")
  if (
    args.sellPlayer !== undefined &&
    args.buyPlayer === undefined
  ) {
    const outP = resolveSinglePlayerId({
      query: args.sellPlayer,
      dataset: ctx.dataset,
      ownedPlayerIds: ctx.ownedPlayerIds,
    });

    if (outP) {
      const solved = solveSellPlayerReplacements({
        sellPlayerId: outP.id,
        gwState,
        dataset: ctx.dataset,
      });

      if (solved) {
        const plans: AskTransferPlanItem[] = solved.featured
          .slice(0, 2)
          .map((opt, idx) => {
            const outIds = opt.plan.legs.map((l) => l.outPlayer.player.id);
            const inIds = opt.plan.legs.map((l) => l.inPlayer.id);
            return {
              rank: (idx + 1) as 1 | 2,
              moves: opt.plan.legs.map((leg): AskTransferMoveItem => ({
                out: toPlayerStub(leg.outPlayer.player),
                in: toPlayerStub(leg.inPlayer),
                outSellingPriceTenths: leg.outSellingPrice,
                inCostTenths: leg.inCost,
              })),
              gwXptsGain: round1(opt.plan.gwXiNetGain),
              horizonXptsGain: round1(
                opt.plan.horizonXiNetGain + opt.plan.extraHitCost
              ),
              horizonGws: opt.plan.horizonGwsCount,
              hitCost: opt.plan.extraHitCost,
              netGain: round1(opt.plan.horizonXiNetGain),
              bankAfterTenths: opt.plan.bankAfterTenths,
              priceUrgency: computePriceUrgency(outIds, inIds),
              plannerHref: makePlannerHref(outIds, inIds),
            };
          });

        const uiBlock: AskTransferPlanBlock = {
          kind: "transfer_plan",
          gwId,
          horizonGws: solved.horizonGwsCount,
          freeTransfers: solved.ftRemaining,
          bankTenths: gwState.bankTenths,
          verdict: solved.verdict,
          mode: "recommend",
          plans,
        };

        const toLlmReplacement = (opt: (typeof solved.featured)[number]) => ({
          inPlayer: opt.inPlayer.webName,
          inTeam: opt.inPlayer.team.shortName,
          inPrice: round1(opt.inPlayer.nowCost / 10),
          inForm: round1(opt.inPlayer.form ?? 0),
          inSeasonPoints: opt.inPlayer.totalPoints,
          inOwnPct: round1(opt.inPlayer.selectedByPercent ?? 0),
          inGwXpts: round1(getPlayerGwXpts(opt.inPlayer, gwId)),
          inHorizonXpts: round1(
            getPlayerHorizonXpts(opt.inPlayer, gwId, solved.horizonGwsCount)
          ),
          xiGwGain: round1(opt.plan.gwXiNetGain),
          xiHorizonNetGain: round1(opt.plan.horizonXiNetGain),
          directGwGain: opt.directGwGain,
          directHorizonGain: opt.directHorizonGain,
          hitCost: opt.plan.extraHitCost,
          bankAfter: round1(opt.plan.bankAfterTenths / 10),
          next3Fixtures: buildNextFixtures(
            ctx.dataset,
            opt.inPlayer.team.id,
            gwId,
            3
          ).map((f) => `${f.opponentShort}(${f.isHome ? "H" : "A"})[FDR${f.fdr}]`),
        });

        // Surface notable fit same-position targets excluded ONLY by the 3-per-club limit
        // (e.g. Hill from BOU when manager already owns 3 BOU players) so the LLM understands
        // and can accurately explain why they were excluded if asked in a follow-up.
        const clubMembersByTeamId = new Map<number, string[]>();
        for (const s of gwState.squad) {
          if (s.player.id === outP.id) continue;
          const list = clubMembersByTeamId.get(s.player.team.id) ?? [];
          list.push(s.player.webName);
          clubMembersByTeamId.set(s.player.team.id, list);
        }
        const blockedTeamIds = new Set<number>(
          Array.from(clubMembersByTeamId.entries())
            .filter(([, names]) => names.length >= 3)
            .map(([tid]) => tid)
        );
        const blockedByClubCap =
          blockedTeamIds.size > 0
            ? ctx.dataset.players
                .filter(
                  (p) =>
                    blockedTeamIds.has(p.team.id) &&
                    p.position.id === outP.position.id &&
                    !ctx.ownedPlayerIds.has(p.id) &&
                    p.nowCost <= solved.maxBudgetTenths &&
                    p.status === "a" &&
                    (p.chanceOfPlaying === null || p.chanceOfPlaying >= 100) &&
                    p.tacticalProfile?.trajectory !== "dropped_risk" &&
                    getPlayerHorizonXpts(p, gwId, solved.horizonGwsCount) > 10
                )
                .sort(
                  (a, b) =>
                    getPlayerHorizonXpts(b, gwId, solved.horizonGwsCount) -
                    getPlayerHorizonXpts(a, gwId, solved.horizonGwsCount)
                )
                .slice(0, 2)
                .map((p) => ({
                  name: p.webName,
                  team: p.team.shortName,
                  price: round1(p.nowCost / 10),
                  gwXpts: round1(getPlayerGwXpts(p, gwId)),
                  horizonXpts: round1(
                    getPlayerHorizonXpts(p, gwId, solved.horizonGwsCount)
                  ),
                  reason: "club_cap_3_per_club",
                  existingClubPlayers: clubMembersByTeamId.get(p.team.id) ?? [],
                }))
            : [];

        return {
          toolName: "get_transfer_recommendations",
          stepKey: "solving_transfers",
          uiBlock,
          llmData: {
            mode: "replace_player",
            gwId,
            horizonGws: solved.horizonGwsCount,
            freeTransfers: solved.ftRemaining,
            maxBudget: round1(solved.maxBudgetTenths / 10),
            verdict: solved.verdict,
            sellPlayer: {
              name: outP.webName,
              team: outP.team.shortName,
              pos: outP.position.shortName,
              sellingPrice: round1(solved.outNode.sellingPrice / 10),
              gwXpts: round1(getPlayerGwXpts(outP, gwId)),
              horizonXpts: round1(
                getPlayerHorizonXpts(outP, gwId, solved.horizonGwsCount)
              ),
              status: outP.status,
              chance: outP.chanceOfPlaying,
              news: outP.news ?? null,
              isStarter: gwState.starters.some((s) => s.player.id === outP.id),
              tonightPriceLikelihood:
                priceById.get(outP.id)?.tonightLikelihood ?? 0,
            },
            featuredReplacements: solved.featured.map(toLlmReplacement),
            otherStrongReplacements: solved.otherOptions.map(toLlmReplacement),
            blockedByClubCap,
          },
        };
      }

      // Outgoing player not owned in linked squad: scout fit same-position alternatives within budget
      const fallbackBudget = outP.nowCost + Math.max(0, gwState.bankTenths);
      return toolScoutPlayers(
        {
          positionId: outP.position.id as AskPositionId,
          maxPriceTenths: fallbackBudget,
          sortBy: "horizon_xpts",
          excludeOwned: true,
          limit: 5,
        },
        ctx
      );
    }
  }

  // Case B: Solve how to bring in a specific target player ("أجيب هالاند إزاي؟")
  if (args.buyPlayer !== undefined || args.mode === "buy_target") {
    const target =
      args.buyPlayer !== undefined
        ? resolveSinglePlayerId({
            query: args.buyPlayer,
            dataset: ctx.dataset,
            ownedPlayerIds: ctx.ownedPlayerIds,
          })
        : null;

    if (target) {
      const solved = solveTargetPlayerRoutes({
        targetPlayerId: target.id,
        gwState,
        dataset: ctx.dataset,
      });

      if (solved) {
        const plans: AskTransferPlanItem[] = solved.routes
          .slice(0, 2)
          .map((route, idx) => {
            const outIds = route.legs.map((l) => l.outPlayer.player.id);
            const inIds = route.legs.map((l) => l.inPlayer.id);
            return {
              rank: (idx + 1) as 1 | 2,
              moves: route.legs.map((leg): AskTransferMoveItem => ({
                out: toPlayerStub(leg.outPlayer.player),
                in: toPlayerStub(leg.inPlayer),
                outSellingPriceTenths: leg.outSellingPrice,
                inCostTenths: leg.inCost,
              })),
              gwXptsGain: round1(route.gwXiNetGain),
              horizonXptsGain: round1(
                route.horizonXiNetGain + route.extraHitCost
              ),
              horizonGws: route.horizonGwsCount,
              hitCost: route.extraHitCost,
              netGain: round1(route.horizonXiNetGain),
              bankAfterTenths: route.bankAfterTenths,
              priceUrgency: computePriceUrgency(outIds, inIds),
              plannerHref: makePlannerHref(outIds, inIds),
            };
          });

        const uiBlock: AskTransferPlanBlock = {
          kind: "transfer_plan",
          gwId,
          horizonGws: plans[0]?.horizonGws ?? 5,
          freeTransfers: gwState.freeTransfersAvailable,
          bankTenths: gwState.bankTenths,
          verdict: "target_route",
          mode: "recommend",
          plans,
        };

        return {
          toolName: "get_transfer_recommendations",
          stepKey: "solving_transfers",
          uiBlock,
          llmData: {
            mode: "buy_target",
            gwId,
            targetPlayer: target.webName,
            targetPrice: round1(target.nowCost / 10),
            targetGwXpts: round1(solved.targetGwXpts),
            targetHorizonXpts: round1(solved.targetHorizonXpts),
            alreadyOwned: solved.alreadyOwned,
            isTargetFlagged: solved.isTargetFlagged,
            isTargetBlankGw: solved.isTargetBlankGw,
            clubCapBlockedDirect: solved.clubCapBlockedDirect,
            minDirectDeficit: round1(solved.minDirectDeficitTenths / 10),
            routesCount: plans.length,
            routes: plans.map((p) => ({
              moves: p.moves.map((m) => `${m.out.webName} -> ${m.in.webName}`),
              hitCost: p.hitCost,
              netGain: p.netGain,
              bankAfter: round1(p.bankAfterTenths / 10),
              priceUrgency: p.priceUrgency,
            })),
          },
        };
      }
    }
  }

  // Case C: Best overall transfer plans for the user's squad via computeDoctorSuggest
  const report = computeDoctorSuggest({ gwState, dataset: ctx.dataset });
  const plans: AskTransferPlanItem[] = report.comboPlans
    .slice(0, 2)
    .map((combo, idx) => {
      const outIds = combo.legs.map((l) => l.outPlayer.player.id);
      const inIds = combo.legs.map((l) => l.inPlayer.id);
      return {
        rank: (idx + 1) as 1 | 2,
        moves: combo.legs.map((leg): AskTransferMoveItem => ({
          out: toPlayerStub(leg.outPlayer.player),
          in: toPlayerStub(leg.inPlayer),
          outSellingPriceTenths: leg.outSellingPrice,
          inCostTenths: leg.inCost,
        })),
        gwXptsGain: round1(combo.gwXiNetGain),
        horizonXptsGain: round1(combo.horizonXiNetGain + combo.extraHitCost),
        horizonGws: combo.horizonGwsCount,
        hitCost: combo.extraHitCost,
        netGain: round1(combo.horizonXiNetGain),
        bankAfterTenths: combo.bankAfterTenths,
        priceUrgency: computePriceUrgency(outIds, inIds),
        plannerHref: makePlannerHref(outIds, inIds),
      };
    });

  const verdict: AskTransferPlanBlock["verdict"] =
    report.verdictKind === "roll_ft" || report.verdictKind === "avoid_hit"
      ? "roll"
      : report.verdictKind === "take_hit"
        ? "hit_worth_it"
        : "make_move";

  const uiBlock: AskTransferPlanBlock = {
    kind: "transfer_plan",
    gwId,
    horizonGws: report.horizonGwsCount,
    freeTransfers: report.ftRemaining,
    bankTenths: gwState.bankTenths,
    verdict,
    mode: "recommend",
    plans,
  };

  return {
    toolName: "get_transfer_recommendations",
    stepKey: "solving_transfers",
    uiBlock,
    llmData: {
      mode: "best_moves",
      gwId,
      verdictKind: report.verdictKind,
      ftRemaining: report.ftRemaining,
      nextGwFtIfRoll: report.nextGwFtIfRoll,
      bank: round1(gwState.bankTenths / 10),
      crisisCount: report.crisisCount,
      benchCoverTip: report.benchCoverTip
        ? {
            starterOut: report.benchCoverTip.starterOut.player.webName,
            benchIn: report.benchCoverTip.benchIn.player.webName,
            gwGain: round1(report.benchCoverTip.gwGain),
          }
        : null,
      holdShieldTip: report.holdShieldTip
        ? {
            player: report.holdShieldTip.playerNode.player.webName,
            lockedProfit: round1(report.holdShieldTip.lockedProfitTenths / 10),
            futureXpts: round1(report.holdShieldTip.futureXpts),
          }
        : null,
      plans: plans.map((p) => ({
        moves: p.moves.map((m) => `${m.out.webName} -> ${m.in.webName}`),
        gwGain: p.gwXptsGain,
        horizonGain: p.horizonXptsGain,
        horizonGws: p.horizonGws,
        hitCost: p.hitCost,
        netGain: p.netGain,
        bankAfter: round1(p.bankAfterTenths / 10),
        priceUrgency: p.priceUrgency,
      })),
    },
  };
}

// ── Tool 3: Compare Players ─────────────────────────────────────────────────

async function toolComparePlayers(
  args: { players: Array<string | number>; horizonGws?: number },
  ctx: AskSessionContext
): Promise<AskToolResult> {
  const horizonGws = Math.max(
    1,
    Math.min(8, Math.trunc(Number(args.horizonGws ?? 5) || 5))
  );
  const resolved: PlannerPlayer[] = [];
  const seen = new Set<number>();

  for (const query of (args.players ?? []).slice(0, 4)) {
    const p = resolveSinglePlayerId({
      query,
      dataset: ctx.dataset,
      ownedPlayerIds: ctx.ownedPlayerIds,
    });
    if (p && !seen.has(p.id)) {
      seen.add(p.id);
      resolved.push(p);
    }
  }

  const items: AskComparePlayerItem[] = resolved.map((p) => ({
    ...toPlayerStub(p),
    gwXpts: round1(getPlayerGwXpts(p, ctx.openGwId)),
    horizonXpts: round1(getPlayerHorizonXpts(p, ctx.openGwId, horizonGws)),
    haulProb: round2(getPlayerGwHaulProb(p, ctx.openGwId)),
    form: round1(p.form ?? 0),
    xgiPer90: round2(
      p.minutes >= 90
        ? ((p.expectedGoalInvolvements ?? 0) / p.minutes) * 90
        : (p.tacticalProfile?.recentEwmaXgi90 ?? 0)
    ),
    defconPer90: round1(p.tacticalProfile?.calibratedDefcon90 ?? 0),
    rotationRisk: mapRotationRisk(p, ctx.openGwId),
    tacticalTags: extractTacticalTags(p),
    nextFixtures: buildNextFixtures(
      ctx.dataset,
      p.team.id,
      ctx.openGwId,
      Math.min(5, horizonGws)
    ),
  }));

  const compareHref =
    items.length >= 2
      ? `${localePath(ctx.locale, "/players")}?compare=${items[0]!.playerId},${items[1]!.playerId}`
      : null;

  const uiBlock: AskPlayerCompareBlock | null =
    items.length >= 2
      ? {
          kind: "player_compare",
          gwId: ctx.openGwId,
          horizonGws,
          players: items,
          compareHref,
        }
      : null;

  const fullClubsByTeamId = new Map<number, string[]>();
  if (ctx.openGwState) {
    const grouped = new Map<number, string[]>();
    for (const s of ctx.openGwState.squad) {
      const list = grouped.get(s.player.team.id) ?? [];
      list.push(s.player.webName);
      grouped.set(s.player.team.id, list);
    }
    for (const [tid, names] of grouped.entries()) {
      if (names.length >= 3) fullClubsByTeamId.set(tid, names);
    }
  }

  return {
    toolName: "compare_players",
    stepKey: "comparing_players",
    uiBlock,
    llmData: {
      gwId: ctx.openGwId,
      horizonGws,
      foundCount: items.length,
      players: items.map((p) => {
        const clubMembers = fullClubsByTeamId.get(p.teamId) ?? [];
        const clubCapBlocked =
          clubMembers.length >= 3 && !ctx.ownedPlayerIds.has(p.playerId);
        return {
          name: p.webName,
          team: p.teamShort,
          pos: p.positionId,
          price: round1(p.priceTenths / 10),
          ownPct: p.ownershipPct,
          seasonPoints: p.seasonPoints,
          form: p.form,
          gwXpts: p.gwXpts,
          horizonXpts: p.horizonXpts,
          haulProbPct: Math.round(p.haulProb * 100),
          xgiPer90: p.xgiPer90,
          defconPer90: p.defconPer90,
          rotationRisk: p.rotationRisk,
          status: p.status,
          tags: p.tacticalTags,
          clubCapBlocked,
          ...(clubCapBlocked ? { existingClubPlayers: clubMembers } : {}),
          nextFixtures: p.nextFixtures.map(
            (f) => `GW${f.gwId}:${f.opponentShort}(${f.isHome ? "H" : "A"})[FDR${f.fdr}]`
          ),
        };
      }),
    },
  };
}

// ── Tool 4: Scout Players & Differentials ───────────────────────────────────

async function toolScoutPlayers(
  args: {
    positionId?: AskPositionId | null;
    maxPriceTenths?: number | null;
    minPriceTenths?: number | null;
    teamId?: number | null;
    maxOwnershipPct?: number | null;
    sortBy?: AskScoutListBlock["sortBy"];
    horizonGws?: number;
    excludeOwned?: boolean;
    limit?: number;
  },
  ctx: AskSessionContext
): Promise<AskToolResult> {
  const gwId = ctx.openGwId;
  const horizonGws = Math.max(
    1,
    Math.min(8, Math.trunc(Number(args.horizonGws ?? 5) || 5))
  );
  const sortBy = args.sortBy ?? "horizon_xpts";
  const limit = Math.max(3, Math.min(6, Math.trunc(Number(args.limit ?? 5) || 5)));
  const effectiveMaxOwn =
    args.maxOwnershipPct ?? (sortBy === "differential" ? 15 : null);

  const filtered = ctx.dataset.players.filter((p) => {
    if (p.status === "i" || p.status === "s" || p.status === "u") return false;
    if (p.chanceOfPlaying !== null && p.chanceOfPlaying < 50) return false;
    if (args.positionId && p.position.id !== args.positionId) return false;
    if (args.maxPriceTenths && p.nowCost > args.maxPriceTenths) return false;
    if (args.minPriceTenths && p.nowCost < args.minPriceTenths) return false;
    if (args.teamId && p.team.id !== args.teamId) return false;
    if (
      effectiveMaxOwn !== null &&
      (p.selectedByPercent ?? 0) > effectiveMaxOwn
    ) {
      return false;
    }
    if (args.excludeOwned && ctx.ownedPlayerIds.has(p.id)) return false;
    if (getPlayerGwXpts(p, gwId) <= 0.4 && getPlayerHorizonXpts(p, gwId, horizonGws) <= 2) {
      return false;
    }
    return true;
  });

  const scoreForSort = (p: PlannerPlayer): number => {
    const gwXp = getPlayerGwXpts(p, gwId);
    const hXp = getPlayerHorizonXpts(p, gwId, horizonGws);
    const own = p.selectedByPercent ?? 0;
    switch (sortBy) {
      case "gw_xpts":
        return gwXp;
      case "haul_prob":
        return getPlayerGwHaulProb(p, gwId) * 10 + gwXp * 0.25;
      case "form":
        return (p.form ?? 0) + hXp * 0.1;
      case "defcon":
        return (p.tacticalProfile?.calibratedDefcon90 ?? 0) + hXp * 0.2;
      case "differential":
        return hXp * (1 - Math.min(0.6, own / 100));
      case "value":
        return hXp / Math.max(40, p.nowCost);
      case "horizon_xpts":
      default:
        return hXp;
    }
  };

  filtered.sort((a, b) => scoreForSort(b) - scoreForSort(a));
  const picked = filtered.slice(0, limit);

  const items: AskScoutPlayerItem[] = picked.map((p) => ({
    ...toPlayerStub(p),
    gwXpts: round1(getPlayerGwXpts(p, gwId)),
    horizonXpts: round1(getPlayerHorizonXpts(p, gwId, horizonGws)),
    haulProb: round2(getPlayerGwHaulProb(p, gwId)),
    form: round1(p.form ?? 0),
    defconPer90: round1(p.tacticalProfile?.calibratedDefcon90 ?? 0),
    tacticalTags: extractTacticalTags(p),
    nextFixtures: buildNextFixtures(ctx.dataset, p.team.id, gwId, 3),
  }));

  const uiBlock: AskScoutListBlock = {
    kind: "scout_list",
    gwId,
    horizonGws,
    sortBy,
    positionId: args.positionId ?? null,
    maxPriceTenths: args.maxPriceTenths ?? null,
    players: items,
  };

  const scoutFullClubs = new Map<number, string[]>();
  if (ctx.openGwState) {
    const grouped = new Map<number, string[]>();
    for (const s of ctx.openGwState.squad) {
      const list = grouped.get(s.player.team.id) ?? [];
      list.push(s.player.webName);
      grouped.set(s.player.team.id, list);
    }
    for (const [tid, names] of grouped.entries()) {
      if (names.length >= 3) scoutFullClubs.set(tid, names);
    }
  }

  return {
    toolName: "scout_players",
    stepKey: "scouting_market",
    uiBlock,
    llmData: {
      gwId,
      horizonGws,
      sortBy,
      positionId: args.positionId ?? null,
      maxPrice: args.maxPriceTenths ? round1(args.maxPriceTenths / 10) : null,
      maxOwnershipPct: effectiveMaxOwn,
      players: items.map((p) => {
        const clubMembers = scoutFullClubs.get(p.teamId) ?? [];
        const clubCapBlocked =
          clubMembers.length >= 3 && !ctx.ownedPlayerIds.has(p.playerId);
        return {
          name: p.webName,
          team: p.teamShort,
          pos: p.positionId,
          price: round1(p.priceTenths / 10),
          ownPct: p.ownershipPct,
          gwXpts: p.gwXpts,
          horizonXpts: p.horizonXpts,
          haulProbPct: Math.round(p.haulProb * 100),
          defconPer90: p.defconPer90,
          tags: p.tacticalTags,
          clubCapBlocked,
          ...(clubCapBlocked ? { existingClubPlayers: clubMembers } : {}),
          next3: p.nextFixtures.map((f) => `${f.opponentShort}(${f.isHome ? "H" : "A"})`),
        };
      }),
    },
  };
}

// ── Tool 5: Team Audit & Best XI ────────────────────────────────────────────

async function toolGetTeamAuditAndBestXi(
  args: { gwId?: number },
  ctx: AskSessionContext
): Promise<AskToolResult> {
  const gwId =
    typeof args.gwId === "number" && args.gwId >= 1 && args.gwId <= 38
      ? Math.trunc(args.gwId)
      : ctx.openGwId;
  const gwState = ctx.horizonMap?.get(gwId) ?? ctx.openGwState;

  if (!gwState || !ctx.managerSeed) {
    const promptBlock: AskLinkFplPromptBlock = {
      kind: "link_fpl_prompt",
      reason: "squad_needed",
    };
    return {
      toolName: "get_team_audit_and_best_xi",
      stepKey: "auditing_lineup",
      uiBlock: promptBlock,
      llmData: { needsFplId: true, gwId },
    };
  }

  const members = gwState.squad.map((s) => ({
    id: s.player.id,
    purchasePrice: s.purchasePrice,
  }));
  const optimal = optimizeLineupForSquad(
    members,
    ctx.playerById,
    gwId,
    ctx.dataset.teamFixtures
  );

  const starterPlayers = optimal.starterIds
    .map((id) => ctx.playerById.get(id))
    .filter((p): p is PlannerPlayer => Boolean(p));
  const benchPlayers = optimal.benchIds
    .map((id) => ctx.playerById.get(id))
    .filter((p): p is PlannerPlayer => Boolean(p));

  const defC = starterPlayers.filter((p) => p.position.id === 2).length;
  const midC = starterPlayers.filter((p) => p.position.id === 3).length;
  const fwdC = starterPlayers.filter((p) => p.position.id === 4).length;
  const formation = `${defC}-${midC}-${fwdC}`;

  const captain =
    (optimal.captainId ? ctx.playerById.get(optimal.captainId) : null) ??
    starterPlayers[0]!;
  const vice =
    (optimal.viceCaptainId ? ctx.playerById.get(optimal.viceCaptainId) : null) ??
    starterPlayers[1] ??
    captain;

  const projectedXiXpts = round1(
    starterPlayers.reduce(
      (sum, p) =>
        sum + getPlayerGwXpts(p, gwId) * (p.id === captain.id ? 2 : 1),
      0
    )
  );

  const [injuriesRes, priceBoardRes] = await Promise.all([
    loadInjuriesBoard().catch(() => null),
    loadPriceChangesBoard().catch(() => null),
  ]);

  const injuryById = new Map(
    (injuriesRes?.board.players ?? []).map((p) => [p.id, p])
  );
  const priceById = new Map(
    (priceBoardRes?.board.players ?? []).map((p) => [p.id, p])
  );

  const alerts: AskLineupAlert[] = [];
  for (const node of gwState.squad) {
    const p = node.player;
    const isStarter = optimal.starterIds.includes(p.id);
    if (p.status === "i" || p.status === "s" || p.status === "u") {
      alerts.push({
        severity: "danger",
        code: "injured_starter",
        playerId: p.id,
        playerName: p.webName,
        detailValue: p.news ?? p.status,
      });
    } else if (isStarter && p.chanceOfPlaying !== null && p.chanceOfPlaying < 100) {
      alerts.push({
        severity: "warn",
        code: "doubtful_starter",
        playerId: p.id,
        playerName: p.webName,
        detailValue: `${p.chanceOfPlaying}%`,
      });
    }

    const inj = injuryById.get(p.id);
    if (inj && inj.riskTier === "one_away") {
      alerts.push({
        severity: "warn",
        code: "yellow_tightrope",
        playerId: p.id,
        playerName: p.webName,
        detailValue: `${inj.yellowCards}/${inj.activeThreshold}`,
      });
    }

    const pr = priceById.get(p.id);
    if (pr && pr.tonightLikelihood <= -3) {
      alerts.push({
        severity: "warn",
        code: "price_drop_risk",
        playerId: p.id,
        playerName: p.webName,
        detailValue: `${Math.round(pr.priceChangePercent)}%`,
      });
    }
  }

  if (gwState.bankTenths >= 22) {
    alerts.push({
      severity: "info",
      code: "idle_bank",
      detailValue: `£${round1(gwState.bankTenths / 10).toFixed(1)}m`,
    });
  }

  const uiBlock: AskLineupAuditBlock = {
    kind: "lineup_audit",
    gwId,
    expertRatingPct: round1(gwState.expertRating),
    formation,
    projectedXiXpts,
    captain: toPlayerStub(captain),
    vice: toPlayerStub(vice),
    benchOrder: benchPlayers.map(toPlayerStub),
    alerts: alerts.slice(0, 6),
    plannerHref: localePath(ctx.locale, "/planner"),
  };

  return {
    toolName: "get_team_audit_and_best_xi",
    stepKey: "auditing_lineup",
    uiBlock,
    llmData: {
      gwId,
      expertRatingPct: round1(gwState.expertRating),
      pillars: {
        lineup: Math.round(gwState.expertBreakdown.lineupScore),
        captaincy: Math.round(gwState.expertBreakdown.captaincyScore),
        fixtures: Math.round(gwState.expertBreakdown.fixtureHorizonScore),
        availability: Math.round(
          gwState.expertBreakdown.availabilityBenchScore
        ),
        efficiency: Math.round(gwState.expertBreakdown.efficiencyScore),
      },
      optimalFormation: formation,
      projectedXiXpts,
      optimalCaptain: captain.webName,
      optimalVice: vice.webName,
      starters: starterPlayers.map((p) => ({
        name: p.webName,
        gwXp: round1(getPlayerGwXpts(p, gwId)),
      })),
      benchOrder: benchPlayers.map((p) => ({
        name: p.webName,
        gwXp: round1(getPlayerGwXpts(p, gwId)),
      })),
      alerts,
    },
  };
}

// ── Tool 6: Chip Strategy Engine 3.0 ────────────────────────────────────────

async function toolGetChipStrategy(
  args: { chip?: AskChipCode | null },
  ctx: AskSessionContext
): Promise<AskToolResult> {
  const gwId = ctx.openGwId;

  if (!ctx.horizonMap || !ctx.openGwState) {
    const promptBlock: AskLinkFplPromptBlock = {
      kind: "link_fpl_prompt",
      reason: "squad_needed",
    };
    return {
      toolName: "get_chip_strategy",
      stepKey: "evaluating_chips",
      uiBlock: promptBlock,
      llmData: {
        needsFplId: true,
        currentGwId: gwId,
        requestedChip: args.chip ?? null,
      },
    };
  }

  const radar = computeChipWindowRadar(
    ctx.horizonMap,
    gwId,
    ctx.dataset.optimalXiXptsByGw,
    ctx.dataset.teamFixtures,
    ctx.dataset.clubHealthByTeamId
  );

  const chipOrder: readonly FplChipCode[] = [
    "wildcard",
    "freehit",
    "bboost",
    "3xc",
  ];

  const chips: AskChipWindowItem[] = chipOrder.map((code) => {
    const avail = ctx.openGwState!.chips[code];
    const tip = radar.tips.find((t) => t.code === code) ?? null;
    const isAvailable =
      avail?.status === "available" || avail?.status === "active";

    let status: AskChipWindowItem["status"] = "hold";
    if (!isAvailable) {
      status = "used";
    } else if (tip?.blockedReason) {
      status = "blocked";
    } else if (tip && tip.gameweekId === gwId && tip.gainPts >= 4) {
      status = "fire_now";
    } else if (tip) {
      status = "target_window";
    }

    return {
      chip: mapChipToShort(code),
      available: isAvailable,
      recommendedGw: tip?.gameweekId ?? null,
      score: tip ? round1(tip.gainPts) : 0,
      status,
      blockedReason: tip?.blockedReason ?? null,
      highlightPlayerName: tip?.playerWebName ?? null,
      highlightGainPts: tip ? round1(tip.gainPts) : null,
    };
  });

  const uiBlock: AskChipStrategyBlock = {
    kind: "chip_strategy",
    currentGwId: gwId,
    chips,
  };

  return {
    toolName: "get_chip_strategy",
    stepKey: "evaluating_chips",
    uiBlock,
    llmData: {
      currentGwId: gwId,
      requestedChip: args.chip ?? null,
      gwsLeftInHalf1: radar.gwsLeftInHalf1,
      expiringHalf1Chips: radar.expiringHalf1Chips.map(mapChipToShort),
      bestBenchBoostGw: radar.bestBenchBoostGw,
      bestTripleCaptainGw: radar.bestTripleCaptainGw
        ? {
            gw: radar.bestTripleCaptainGw.gameweekId,
            player: radar.bestTripleCaptainGw.player.webName,
            extraGain: round1(radar.bestTripleCaptainGw.extraTcGain),
          }
        : null,
      chips,
    },
  };
}

// ── Tool 7: Price Change Outlook & 50% Profit Shield ────────────────────────

async function toolGetPriceChangeOutlook(
  args: { players?: Array<string | number>; scope?: "my_squad" | "top_movers" },
  ctx: AskSessionContext
): Promise<AskToolResult> {
  const { board } = await loadPriceChangesBoard();
  const priceById = new Map(board.players.map((p) => [p.id, p]));

  const shieldRes = ctx.fplManagerId
    ? await loadManagerSquadPriceShield(ctx.fplManagerId, board.players, {
        activeGw: board.activeGw,
      }).catch(() => null)
    : null;
  const shieldByPlayerId = new Map(
    (shieldRes && shieldRes.ok ? shieldRes.shield.players : []).map((s) => [
      s.playerId,
      s,
    ])
  );

  // Specific player lookup
  const requestedIds: number[] = [];
  for (const q of args.players ?? []) {
    const p = resolveSinglePlayerId({
      query: q,
      dataset: ctx.dataset,
      ownedPlayerIds: ctx.ownedPlayerIds,
    });
    if (p) requestedIds.push(p.id);
  }

  const targetPlayers = requestedIds
    .map((id) => priceById.get(id))
    .filter((p): p is NonNullable<typeof p> => Boolean(p))
    .map((item) => {
      const sh = shieldByPlayerId.get(item.id);
      return {
        name: item.webName,
        team: item.teamShort,
        price: round1(item.nowCost / 10),
        progressPct: round1(item.priceChangePercent),
        tonightLikelihood: item.tonightLikelihood,
        timingBucket: item.timingBucket,
        verdict: item.verdict,
        ownedShield: sh
          ? {
              sellingPrice: round1(sh.sellingPrice / 10),
              dropCushionTenths: sh.dropCushionTenths,
              sellingDeltaIfDropsOne: sh.sellingDeltaIfDropsOne,
              shieldStatus: sh.shieldStatus,
            }
          : null,
      };
    });

  const topRisers = [...board.players]
    .filter((p) => p.priceChangePercent > 0)
    .sort((a, b) => b.priceChangePercent - a.priceChangePercent)
    .slice(0, 5);
  const topFallers = [...board.players]
    .filter((p) => p.priceChangePercent < 0)
    .sort((a, b) => a.priceChangePercent - b.priceChangePercent)
    .slice(0, 5);

  const squadAtRisk =
    shieldRes && shieldRes.ok
      ? shieldRes.shield.players
          .filter(
            (s) =>
              s.shieldStatus === "danger_drop" ||
              s.shieldStatus === "profit_unlock"
          )
          .map((s) => {
            const pr = priceById.get(s.playerId);
            return {
              name: pr?.webName ?? String(s.playerId),
              shieldStatus: s.shieldStatus,
              progressPct: round1(pr?.priceChangePercent ?? 0),
              tonightLikelihood: pr?.tonightLikelihood ?? 0,
              sellingDeltaIfDropsOne: s.sellingDeltaIfDropsOne,
            };
          })
      : [];

  // Emit visual scout list of top tonight risers when user asks general market movers
  let uiBlock: AskScoutListBlock | null = null;
  if (args.scope === "top_movers" || requestedIds.length === 0) {
    const visualPlayers: AskScoutPlayerItem[] = topRisers
      .map((r) => ctx.playerById.get(r.id))
      .filter((p): p is PlannerPlayer => Boolean(p))
      .slice(0, 5)
      .map((p) => ({
        ...toPlayerStub(p),
        gwXpts: round1(getPlayerGwXpts(p, ctx.openGwId)),
        horizonXpts: round1(getPlayerHorizonXpts(p, ctx.openGwId, 5)),
        haulProb: round2(getPlayerGwHaulProb(p, ctx.openGwId)),
        form: round1(p.form ?? 0),
        defconPer90: round1(p.tacticalProfile?.calibratedDefcon90 ?? 0),
        tacticalTags: extractTacticalTags(p),
        nextFixtures: buildNextFixtures(ctx.dataset, p.team.id, ctx.openGwId, 3),
      }));

    if (visualPlayers.length > 0) {
      uiBlock = {
        kind: "scout_list",
        gwId: ctx.openGwId,
        horizonGws: 5,
        sortBy: "gw_xpts",
        positionId: null,
        maxPriceTenths: null,
        players: visualPlayers,
      };
    }
  }

  return {
    toolName: "get_price_change_outlook",
    stepKey: "checking_prices",
    uiBlock,
    llmData: {
      nextPriceDeadlineIso: board.nextDeadlineIso,
      likelyRisersTonight: board.summary.likelyRisersTonight,
      likelyFallersTonight: board.summary.likelyFallersTonight,
      requestedPlayers: targetPlayers,
      squadMovers: squadAtRisk,
      topRisers: topRisers.map((p) => ({
        name: p.webName,
        team: p.teamShort,
        price: round1(p.nowCost / 10),
        pct: round1(p.priceChangePercent),
        likelihood: p.tonightLikelihood,
        verdict: p.verdict,
      })),
      topFallers: topFallers.map((p) => ({
        name: p.webName,
        team: p.teamShort,
        price: round1(p.nowCost / 10),
        pct: round1(p.priceChangePercent),
        likelihood: p.tonightLikelihood,
      })),
    },
  };
}

// ── Tool 8: Fixtures & Calibrated FDR ───────────────────────────────────────

async function toolGetFixturesAndFdr(
  args: { teamId?: number | null; horizonGws?: number; mode?: FdrMode },
  ctx: AskSessionContext
): Promise<AskToolResult> {
  const mode: FdrMode =
    args.mode === "attack" || args.mode === "defence" ? args.mode : "overall";
  const horizonCount = Math.max(
    3,
    Math.min(10, Math.trunc(Number(args.horizonGws ?? 5) || 5))
  );

  const fdrDataset =
    ctx.dataset.fdrDataset ?? (await queryFdrDataset()).data;
  if (!fdrDataset) {
    return {
      toolName: "get_fixtures_and_fdr",
      stepKey: "checking_fixtures",
      uiBlock: null,
      llmData: { unavailable: true },
    };
  }
  const endGw = Math.min(FPL_FINAL_GW, ctx.openGwId + horizonCount - 1);
  const windowGws = resolveWindowGameweeks(
    fdrDataset.gameweeks,
    ctx.openGwId,
    "custom",
    endGw
  );

  const rows = buildFdrMatrixRows({
    dataset: fdrDataset,
    windowGameweeks: windowGws,
    mode,
    sort: "easiest",
  });

  const formatRow = (row: (typeof rows)[number]) => ({
    team: row.team.shortName,
    teamName: row.team.name,
    avgDifficulty: round2(row.averageDifficulty),
    fixtures: row.cells.map((cell) =>
      cell.fixtures.length === 0
        ? `GW${cell.gameweekId}:BGW`
        : cell.fixtures
            .map(
              (m) =>
                `GW${cell.gameweekId}:${m.opponent.shortName}(${m.isHome ? "H" : "A"})[FDR${m.ratings[mode]}]`
            )
            .join("+")
    ),
  });

  const targetRow = args.teamId
    ? rows.find((r) => r.team.id === args.teamId) ?? null
    : null;

  return {
    toolName: "get_fixtures_and_fdr",
    stepKey: "checking_fixtures",
    uiBlock: null,
    llmData: {
      fromGw: ctx.openGwId,
      toGw: endGw,
      mode,
      targetClub: targetRow ? formatRow(targetRow) : null,
      easiestClubs: rows.slice(0, 6).map(formatRow),
      hardestClubs: rows.slice(-4).reverse().map(formatRow),
    },
  };
}

// ── Tool 9: Doctor Intel (Press Conferences + Lineups + Doctor Notes + Leaks)

async function toolGetDoctorIntel(
  args: {
    players?: Array<string | number>;
    teamId?: number | null;
    query?: string;
    gwId?: number | null;
    backgroundOnly?: boolean;
  },
  ctx: AskSessionContext
): Promise<AskToolResult> {
  const matchedPlayers: PlannerPlayer[] = [];
  for (const q of args.players ?? []) {
    const p = resolveSinglePlayerId({
      query: q,
      dataset: ctx.dataset,
      ownedPlayerIds: ctx.ownedPlayerIds,
    });
    if (p) matchedPlayers.push(p);
  }

  const targetTeamIds = new Set<number>();
  if (args.teamId) targetTeamIds.add(args.teamId);
  for (const p of matchedPlayers) targetTeamIds.add(p.team.id);

  const normQuery = normalizeSearchToken(args.query ?? "");
  const isScoped =
    matchedPlayers.length > 0 || targetTeamIds.size > 0 || Boolean(normQuery);
  const targetPressGw =
    typeof args.gwId === "number" && args.gwId >= 1 && args.gwId <= 38
      ? Math.trunc(args.gwId)
      : ctx.openGwId;

  const [pressHub, lineupsHub, editorialFeed, injuriesRes] = await Promise.all([
    queryPublicPressConferences().catch(() => null),
    queryPublicLineupsByGw(ctx.openGwId).catch(() => null),
    queryPublicEditorialFeed().catch(() => []),
    loadInjuriesBoard().catch(() => null),
  ]);

  const cardsCopy = getDictionary(ctx.locale).ask.cards;
  const items: AskIntelItem[] = [];
  const lineupFacts: Array<{
    player: string;
    team: string;
    formation: string;
    role: "predicted_starter" | "potential_bench" | "not_in_predicted_xi";
    startProb: number | null;
    lastMins: number | null;
  }> = [];

  // 1. Official Injury / Suspension / Yellow Card Intel for asked players
  if (injuriesRes && matchedPlayers.length > 0) {
    const injById = new Map(injuriesRes.board.players.map((p) => [p.id, p]));
    for (const p of matchedPlayers) {
      const inj = injById.get(p.id);
      if (!inj) continue;
      if (inj.status !== "a" || inj.riskTier === "one_away" || inj.news) {
        const snippetText =
          (ctx.locale === "ar" ? inj.newsAr : inj.news) ??
          inj.news ??
          `${inj.yellowCards}/${inj.activeThreshold}`;
        items.push({
          source: "injury",
          title: `${p.webName} (${p.team.shortName})`,
          snippet: snippetText,
          clubShort: p.team.shortName,
          clubCode: p.team.code,
          gwId: inj.expectedReturnGw ?? ctx.openGwId,
          updatedAtIso: inj.newsAddedIso,
          href: localePath(ctx.locale, "/injuries"),
          credibility: inj.category,
        });
      }
    }
  }

  // 2. Predicted Lineups + Exclusive Doctor's Notes
  if (lineupsHub) {
    const matchingClubs = lineupsHub.clubLineups.filter((club) => {
      if (targetTeamIds.size > 0) return targetTeamIds.has(club.team.id);
      if (normQuery) {
        const noteHay = normalizeSearchToken(
          `${club.team.shortName} ${club.lineup.notesAr ?? ""} ${club.lineup.notesEn ?? ""}`
        );
        return noteHay.includes(normQuery);
      }
      return Boolean(club.lineup.notesAr || club.lineup.notesEn);
    });

    for (const club of matchingClubs.slice(0, 3)) {
      const doctorNote =
        ctx.locale === "ar"
          ? club.lineup.notesAr || club.lineup.notesEn
          : club.lineup.notesEn || club.lineup.notesAr;

      if (doctorNote) {
        items.push({
          source: "doctor_note",
          title: `${club.team.shortName} · GW${club.lineup.gameweekId}`,
          snippet: stripHtmlClean(doctorNote, 260),
          clubShort: club.team.shortName,
          clubCode: club.team.code,
          gwId: club.lineup.gameweekId,
          updatedAtIso: club.lineup.updatedAt,
          href: `${localePath(ctx.locale, "/lineups")}?club=${club.team.shortName}`,
          credibility: "CONFIRMED",
        });
      }

      if (matchedPlayers.length > 0) {
        for (const p of matchedPlayers) {
          if (p.team.id !== club.team.id) continue;
          const slot = club.lineup.players.find((s) => s.player.id === p.id);
          const benchPot = club.potentialStarters.find(
            (s) => s.player.id === p.id
          );
          const prob = slot?.startProbability ?? benchPot?.startProbability ?? null;
          const mins = slot?.lastMatchMinutes ?? benchPot?.lastMatchMinutes ?? null;
          const role = slot
            ? ("predicted_starter" as const)
            : benchPot
              ? ("potential_bench" as const)
              : ("not_in_predicted_xi" as const);

          lineupFacts.push({
            player: p.webName,
            team: club.team.shortName,
            formation: club.lineup.formation,
            role,
            startProb: prob,
            lastMins: mins,
          });

          const humanSnippet = slot
            ? format(cardsCopy.intelLineupStarter, {
                prob: prob ?? 85,
                mins: mins ?? 0,
              })
            : benchPot
              ? format(cardsCopy.intelLineupBench, {
                  prob: prob ?? 35,
                  mins: mins ?? 0,
                })
              : format(cardsCopy.intelLineupOut, {
                  formation: club.lineup.formation,
                });

          items.push({
            source: "predicted_lineup",
            title: `${p.webName} (${club.team.shortName} ${club.lineup.formation})`,
            snippet: humanSnippet,
            clubShort: club.team.shortName,
            clubCode: club.team.code,
            gwId: club.lineup.gameweekId,
            updatedAtIso: club.lineup.updatedAt,
            href: `${localePath(ctx.locale, "/lineups")}?club=${club.team.shortName}`,
            credibility: null,
          });
        }
      }
    }
  }

  // 3. Press Conferences (strictly active/requested GW; NEVER fall back to unrelated clubs)
  if (pressHub) {
    const activeGwPress = pressHub.items.filter(
      (pc) => pc.gameweekId === targetPressGw
    );
    const matchedPress = isScoped
      ? activeGwPress.filter((pc) => {
          if (targetTeamIds.size > 0 && targetTeamIds.has(pc.team.id)) {
            return true;
          }
          if (!normQuery) return false;
          const haystack = normalizeSearchToken(
            `${pc.team.shortName} ${pc.team.nameEn} ${pc.team.nameAr ?? ""} ${stripHtmlClean(pc.bodyAr, 600)} ${stripHtmlClean(pc.bodyEn, 600)}`
          );
          return haystack.includes(normQuery);
        })
      : activeGwPress;

    for (const pc of matchedPress.slice(0, 3)) {
      const body =
        ctx.locale === "ar"
          ? pc.bodyAr || pc.bodyEn
          : pc.bodyEn || pc.bodyAr;
      const mgr = resolveClubManagerMeta(pc.team.shortName);
      const mgrLabel = mgr
        ? ctx.locale === "ar"
          ? mgr.nameAr
          : mgr.fullName
        : null;
      items.push({
        source: "press_conference",
        title: mgrLabel
          ? `${pc.team.shortName} (${mgrLabel}) · GW${pc.gameweekId}`
          : `${pc.team.shortName} · GW${pc.gameweekId}`,
        snippet: stripHtmlClean(body, 280),
        clubShort: pc.team.shortName,
        clubCode: pc.team.code,
        gwId: pc.gameweekId,
        updatedAtIso: pc.updatedAt,
        href: `${localePath(ctx.locale, "/press-conferences")}?club=${pc.team.shortName}`,
        credibility: null,
      });
    }
  }

  // 4. Doctor Content / Leaks / Quick Posts (strictly matching when scoped; NEVER leak unrelated pinned posts)
  if (editorialFeed.length > 0) {
    const matchedPosts = editorialFeed.filter((post) => {
      if (isScoped) {
        if (
          matchedPlayers.some((mp) =>
            post.taggedPlayers.some((tp) => tp.id === mp.id)
          )
        ) {
          return true;
        }
        if (post.team && targetTeamIds.has(post.team.id)) return true;
        if (normQuery) {
          const hay = normalizeSearchToken(
            `${post.titleAr ?? ""} ${post.titleEn ?? ""} ${post.excerptAr ?? ""} ${post.excerptEn ?? ""}`
          );
          return hay.includes(normQuery);
        }
        return false;
      }
      return post.kind === "LEAK" || post.isPinned;
    });

    for (const post of matchedPosts.slice(0, 2)) {
      const title =
        ctx.locale === "ar"
          ? post.titleAr || post.titleEn || post.slug
          : post.titleEn || post.titleAr || post.slug;
      const body =
        ctx.locale === "ar"
          ? post.shortTextAr || post.excerptAr || post.inlineBodyAr
          : post.shortTextEn || post.excerptEn || post.inlineBodyEn;
      items.push({
        source: "editorial",
        title,
        snippet: stripHtmlClean(body, 240),
        clubShort: post.team?.shortName ?? null,
        clubCode: post.team?.code ?? null,
        gwId: post.gameweekId,
        updatedAtIso: post.publishedAt ?? post.updatedAt,
        href: localePath(ctx.locale, `/news/${post.slug}`),
        credibility: post.credibility,
      });
    }
  }

  const trimmedItems = items.slice(0, 5);
  const uiBlock: AskDoctorIntelBlock | null =
    !args.backgroundOnly && trimmedItems.length > 0
      ? {
          kind: "doctor_intel",
          items: trimmedItems,
        }
      : null;

  return {
    toolName: "get_doctor_intel",
    stepKey: "reading_doctor_intel",
    uiBlock,
    llmData: {
      gwId: ctx.openGwId,
      targetPressGw,
      pressConferencesGw: pressHub?.gameweekId ?? null,
      publishedLineupsCount: lineupsHub?.publishedTeamCount ?? 0,
      itemsFound: trimmedItems.length,
      lineupFacts,
      items: trimmedItems,
    },
  };
}

// ── Tool 10: Live Rank, Threats, What-If & All-Time Consensus ───────────────

async function toolGetLiveRankAndAllTime(
  args: {
    mode?: "summary" | "threats" | "what_if" | "all_time";
    player?: string | number;
    whatIfEvent?: "goal" | "assist" | "clean_sheet" | "bonus3";
  },
  ctx: AskSessionContext
): Promise<AskToolResult> {
  const mode = args.mode ?? (ctx.fplManagerId ? "summary" : "all_time");

  const allTimeSnap = await safeLoadAllTimeStats();
  const allTimeTopCaptains = (allTimeSnap?.mostCaptained ?? [])
    .slice(0, 4)
    .map((entry) => {
      const p = ctx.playerById.get(entry.id);
      return {
        playerId: entry.id,
        webName: entry.webName,
        teamShort: p?.team.shortName ?? "",
        pct: round1(entry.percent),
      };
    });

  if (mode === "all_time") {
    const uiBlock: AskLiveImpactBlock = {
      kind: "live_impact",
      gwId: allTimeSnap?.gameweekId ?? ctx.currentGwId,
      mode: "all_time",
      livePoints: null,
      safetyScore: null,
      liveRank: null,
      rankDelta: null,
      arrow: null,
      threats: [],
      whatIfSummary: null,
      allTimeTopCaptains,
      liveHref: localePath(ctx.locale, "/exclusive-teams/all-time"),
    };
    return {
      toolName: "get_live_rank_and_alltime",
      stepKey: "checking_live_rank",
      uiBlock,
      llmData: {
        mode: "all_time",
        gwId: allTimeSnap?.gameweekId ?? ctx.currentGwId,
        managersCount: allTimeSnap?.managersCount ?? 0,
        mostCaptained: allTimeTopCaptains,
        mostSelected: (allTimeSnap?.mostSelected ?? []).slice(0, 5).map((e) => ({
          name: e.webName,
          pct: round1(e.percent),
        })),
        mostTransferredIn: (allTimeSnap?.mostTransferredIn ?? [])
          .slice(0, 5)
          .map((e) => ({ name: e.webName, pct: round1(e.percent) })),
        mostTransferredOut: (allTimeSnap?.mostTransferredOut ?? [])
          .slice(0, 5)
          .map((e) => ({ name: e.webName, pct: round1(e.percent) })),
        chipsUsage: allTimeSnap?.chipsUsage ?? [],
      },
    };
  }

  if (!ctx.fplManagerId) {
    const promptBlock: AskLinkFplPromptBlock = {
      kind: "link_fpl_prompt",
      reason: "live_needed",
    };
    return {
      toolName: "get_live_rank_and_alltime",
      stepKey: "checking_live_rank",
      uiBlock: promptBlock,
      llmData: {
        needsFplId: true,
        mode,
        allTimeTopCaptains,
      },
    };
  }

  const liveRes = await loadLiveManagerDashboard(ctx.fplManagerId, null, {
    lean: true,
    deferColdSecondaryBuilds: true,
  }).catch(() => null);

  if (!liveRes || !liveRes.ok) {
    return {
      toolName: "get_live_rank_and_alltime",
      stepKey: "checking_live_rank",
      uiBlock: null,
      llmData: {
        liveUnavailable: true,
        allTimeTopCaptains,
      },
    };
  }

  const d = liveRes.data;
  const rankDelta = d.rank.rankDelta;
  const arrow: AskLiveImpactBlock["arrow"] =
    rankDelta === null ? null : rankDelta > 0 ? "green" : rankDelta < 0 ? "red" : "flat";

  // Top threats harming rank
  const threatEntries: AskLiveThreatItem[] = [];
  for (const [elStr, lostRanks] of Object.entries(
    d.rank.threatRanksLostNear ?? {}
  )) {
    const elId = Number(elStr);
    if (!Number.isInteger(elId) || lostRanks <= 0) continue;
    const p = ctx.playerById.get(elId);
    if (!p) continue;
    const eo = d.rank.playerEoMap?.[elId]?.nearEo ?? 0;
    const threatSlot = d.rank.threatSquadNear?.pitchStarters.find(
      (s) => s.player?.id === elId
    );
    threatEntries.push({
      ...toPlayerStub(p),
      livePoints: threatSlot?.rawPoints ?? 0,
      eoPct: round1(eo),
      rankSwing: -Math.round(lostRanks),
    });
  }
  threatEntries.sort((a, b) => a.rankSwing - b.rankSwing);
  const topThreats = threatEntries.slice(0, 4);

  // Optional What-If calculation via exact calibrated whatIfCurve
  let whatIfSummary: AskLiveImpactBlock["whatIfSummary"] = null;
  if (mode === "what_if" && args.player !== undefined) {
    const target = resolveSinglePlayerId({
      query: args.player,
      dataset: ctx.dataset,
      ownedPlayerIds: ctx.ownedPlayerIds,
    });
    if (target) {
      const event = args.whatIfEvent ?? "goal";
      const rawEventPts =
        event === "goal"
          ? target.position.id === 1 || target.position.id === 2
            ? 6
            : target.position.id === 3
              ? 5
              : 4
          : event === "assist"
            ? 3
            : event === "clean_sheet"
              ? target.position.id === 1 || target.position.id === 2
                ? 4
                : target.position.id === 3
                  ? 1
                  : 0
              : 3;

      const ownedMult = d.squad.multiplierByElement[target.id] ?? 0;
      const nearEo = d.rank.playerEoMap?.[target.id]?.nearEo ?? 0;
      const netEffectiveDelta = round2((ownedMult - nearEo / 100) * rawEventPts);
      const projectedEffectiveScore = d.squad.netGwPoints + netEffectiveDelta;
      const projectedRank = lookupWhatIfCurveRank(
        projectedEffectiveScore,
        d.rank.whatIfCurve,
        d.rank.postSubsRank
      );
      const rankSwing = d.rank.postSubsRank - projectedRank;

      whatIfSummary = {
        playerName: target.webName,
        eventLabel: event,
        pointsDelta: netEffectiveDelta,
        projectedRank,
        rankSwing,
      };
    }
  }

  const uiBlock: AskLiveImpactBlock = {
    kind: "live_impact",
    gwId: d.gameweekId,
    mode,
    livePoints: d.squad.netGwPoints,
    safetyScore: d.rank.safetyScore,
    liveRank: d.rank.postSubsRank,
    rankDelta,
    arrow,
    threats: topThreats,
    whatIfSummary,
    allTimeTopCaptains,
    liveHref: localePath(ctx.locale, "/live"),
  };

  return {
    toolName: "get_live_rank_and_alltime",
    stepKey: "checking_live_rank",
    uiBlock,
    llmData: {
      gwId: d.gameweekId,
      mode,
      livePoints: d.squad.netGwPoints,
      hitCost: d.squad.transferHitCost,
      safetyScore: d.rank.safetyScore,
      safetyDelta: d.rank.safetyDelta,
      liveRank: d.rank.postSubsRank,
      preGwRank: d.rank.preGwRank,
      rankDelta,
      arrow,
      overallAvg: d.rank.displayOverallAverage ?? d.rank.overallAverageNet,
      top10kAvg: d.rank.top10kAverageNet,
      playedSlots: `${d.squad.playedScoringSlots}/${d.squad.totalScoringSlots}`,
      starPlayer: d.rank.starPlayer?.player.webName ?? null,
      killerPlayer: d.rank.killerPlayer?.player.webName ?? null,
      topThreats: topThreats.map((t) => ({
        name: t.webName,
        pts: t.livePoints,
        eoPct: t.eoPct,
        rankSwing: t.rankSwing,
      })),
      whatIfSummary,
      allTimeTopCaptains,
    },
  };
}

/** Canonical dispatcher invoked by the Stage 3 Gemini Orchestrator & verification tests. */
export async function executeAskTool(
  toolName: AskToolName,
  args: Record<string, unknown>,
  ctx: AskSessionContext
): Promise<AskToolResult> {
  switch (toolName) {
    case "get_captaincy_analysis":
      return toolGetCaptaincyAnalysis(
        args as Parameters<typeof toolGetCaptaincyAnalysis>[0],
        ctx
      );
    case "get_transfer_recommendations":
      return toolGetTransferRecommendations(
        args as Parameters<typeof toolGetTransferRecommendations>[0],
        ctx
      );
    case "compare_players":
      return toolComparePlayers(
        args as Parameters<typeof toolComparePlayers>[0],
        ctx
      );
    case "scout_players":
      return toolScoutPlayers(
        args as Parameters<typeof toolScoutPlayers>[0],
        ctx
      );
    case "get_team_audit_and_best_xi":
      return toolGetTeamAuditAndBestXi(
        args as Parameters<typeof toolGetTeamAuditAndBestXi>[0],
        ctx
      );
    case "get_chip_strategy":
      return toolGetChipStrategy(
        args as Parameters<typeof toolGetChipStrategy>[0],
        ctx
      );
    case "get_price_change_outlook":
      return toolGetPriceChangeOutlook(
        args as Parameters<typeof toolGetPriceChangeOutlook>[0],
        ctx
      );
    case "get_fixtures_and_fdr":
      return toolGetFixturesAndFdr(
        args as Parameters<typeof toolGetFixturesAndFdr>[0],
        ctx
      );
    case "get_doctor_intel":
      return toolGetDoctorIntel(
        args as Parameters<typeof toolGetDoctorIntel>[0],
        ctx
      );
    case "get_live_rank_and_alltime":
      return toolGetLiveRankAndAllTime(
        args as Parameters<typeof toolGetLiveRankAndAllTime>[0],
        ctx
      );
  }
}
