import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import {
  resolveClubFromQuery,
  resolveSinglePlayerDetailed,
} from "@/lib/ask-entity-resolver";
import {
  sanitizeExternalFieldForPrompt,
  sanitizeTeamNameForPrompt,
} from "@/lib/ask-security";
import type {
  AskCaptaincyCandidate,
  AskCaptaincyGridBlock,
  AskChipCode,
  AskChipStrategyBlock,
  AskChipWindowItem,
  AskClubSetPieceEntry,
  AskComparePlayerItem,
  AskDoctorIntelBlock,
  AskDraftMode,
  AskFdrLevel,
  AskFixturePill,
  AskGwPhase,
  AskIllegalMoveReason,
  AskIntelItem,
  AskLeagueClubRow,
  AskLeagueIntelBlock,
  AskLineupAlert,
  AskLineupAuditBlock,
  AskLineupStarterItem,
  AskLinkFplPromptBlock,
  AskLiveFixtureStatus,
  AskLiveImpactBlock,
  AskLiveThreatItem,
  AskManagerBadge,
  AskPlayerCompareBlock,
  AskPlayerStub,
  AskPositionId,
  AskPriceMoverItem,
  AskPriceOutlookBlock,
  AskRotationRisk,
  AskScoutListBlock,
  AskScoutPlayerItem,
  AskScoutSortBy,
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
import { loadManagerGwPicks } from "@/lib/fpl-manager";
import { lookupWhatIfCurveRank } from "@/lib/live-scoring";
import { computeUnifiedDoctorSuggestForAsk } from "@/server/services/optimizer-ask-bridge";
import {
  computeChipWindowRadar,
  computeLeagueCaptaincyBoard,
  DEFAULT_DOCTOR_HORIZON_GWS,
  evaluateSquadGwProjection,
  extractPlannedChipsByGw,
  FPL_FINAL_GW,
  getPlayerGwHaulProb,
  getPlayerGwXpts,
  getPlayerHorizonXpts,
  getRemainingFreeTransfers,
  isIncomingScheduleTrap,
  optimizeLineupForSquad,
  resolveDoctorTransferWindow,
  resolveTransferPriceUrgency,
  scoreSquadCaptainMerit,
  simulatePlannerHorizon,
  solveSellPlayerReplacements,
  solveTargetPlayerRoutes,
} from "@/lib/planner-engine";
import type {
  DoctorSuggestReport,
  PlannerDataset,
  PlannerDraftPayload,
  PlannerManagerSeed,
  PlannerPlayer,
  PlannerPriceSignalEntry,
  ResolvedPlannerGwState,
  SavedPlannerDraftDto,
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
import { getSmartLiveBundle } from "@/server/services/live-matchday";
import { loadLiveManagerDashboard } from "@/server/services/live-rank";
import {
  getPlannerDataset,
  listUserPlannerDrafts,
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
  | "get_league_and_club_intel"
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
  get_league_and_club_intel: "checking_league_intel",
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
  managerLoadError: "not_found" | "unavailable" | null;
  managerSeed: PlannerManagerSeed | null;
  managerBadge: AskManagerBadge | null;
  draftPayload: PlannerDraftPayload | null;
  horizonMap: Map<number, ResolvedPlannerGwState> | null;
  openGwState: ResolvedPlannerGwState | null;
  ownedPlayerIds: Set<number>;
  /** Planned chips by GW extracted from active Planner horizon (for Dead-End WC / Skip FH / Prep BB). */
  plannedChipsByGw?: Partial<Record<number, FplChipCode | null>>;
  /** Whether the active squad context comes from a saved Planner Draft or official FPL picks. */
  squadMode?: "draft" | "official";
  /** Real-time match status per club in `currentGwId` during `gwPhase === "live"` (DGW-safe). */
  liveFixtureStatusByTeamId?: Partial<Record<number, AskLiveFixtureStatus>>;
  /** True when every fixture in `currentGwId` has finished (provisional or official). */
  allLiveGwFixturesFinished?: boolean;
  /** Manager's actual official locked `currentGwId` lineup & captaincy (never overridden by a next-GW Planner draft). */
  liveCurrentGwLineup?: {
    starterIds: number[];
    benchIds: number[];
    captainId: number | null;
    viceCaptainId: number | null;
    activeChip: FplChipCode | null;
  } | null;
  /** Session-scoped cache for `computeDoctorSuggest` ensuring 100% parity & zero duplicate compute. */
  doctorReportCache?: Map<string, DoctorSuggestReport>;
};

async function getOrComputeSquadDoctorReport(
  ctx: AskSessionContext,
  gwState: ResolvedPlannerGwState,
  horizonGws = DEFAULT_DOCTOR_HORIZON_GWS,
  maxHitsPerGw = 1
): Promise<DoctorSuggestReport> {
  if (!ctx.doctorReportCache) {
    ctx.doctorReportCache = new Map();
  }
  const cacheKey = `${gwState.gameweekId}:${horizonGws}:${maxHitsPerGw}`;
  const cached = ctx.doctorReportCache.get(cacheKey);
  if (cached) return cached;
  const computed = await computeUnifiedDoctorSuggestForAsk({
    gwState,
    dataset: ctx.dataset,
    horizonGws,
    plannedChipsByGw: ctx.plannedChipsByGw,
    recentTransfers: ctx.draftPayload?.recentTransfers,
    userConstraints: maxHitsPerGw === 1 ? undefined : { maxHitsPerGw },
  });
  ctx.doctorReportCache.set(cacheKey, computed);
  return computed;
}

export type AskResolvedDraftOverlay = {
  matchedDraft: SavedPlannerDraftDto | null;
  hasDraftChanges: boolean;
  useDraft: boolean;
  draftPlannedMovesCount: number;
  draftPlannedChipsCount: number;
};

/**
 * Determines whether a signed-in manager has a fresh, matching Team Planner draft
 * built specifically for the current open transfer Gameweek (`baseGw === openGwId`)
 * with active moves/chips/overrides that Ask Doctor should sync with.
 *
 * Strictly rejects older pre-deadline drafts (`baseGw < openGwId`) because once a
 * deadline passes, an older draft is anchored to an obsolete pre-deadline squad
 * snapshot and unexecuted hypothetical moves — Ask Doctor must always default to
 * the manager's newly locked official FPL squad until they open/sync Planner for
 * the new open GW.
 */
export function resolveAskPlannerDraftOverlay(params: {
  drafts: ReadonlyArray<SavedPlannerDraftDto>;
  managerId: number;
  openGwId: number;
  draftMode?: AskDraftMode;
}): AskResolvedDraftOverlay {
  const matching = params.drafts.filter(
    (d) =>
      d.payload.sourceManagerId === params.managerId &&
      d.payload.initialSquad.length === 15 &&
      d.payload.baseGw === params.openGwId
  );
  const candidate = matching.find((d) => d.isActive) ?? matching[0] ?? null;
  if (!candidate) {
    return {
      matchedDraft: null,
      hasDraftChanges: false,
      useDraft: false,
      draftPlannedMovesCount: 0,
      draftPlannedChipsCount: 0,
    };
  }

  let draftPlannedMovesCount = 0;
  let draftPlannedChipsCount = 0;
  for (const [gwStr, dec] of Object.entries(candidate.payload.decisions)) {
    const g = Number(gwStr);
    if (!Number.isFinite(g) || !dec) continue;
    if (g >= params.openGwId) {
      draftPlannedMovesCount += dec.transfers?.length ?? 0;
      if (dec.chip) draftPlannedChipsCount += 1;
    }
  }

  const hasDraftChanges =
    draftPlannedMovesCount > 0 ||
    draftPlannedChipsCount > 0 ||
    candidate.payload.bankOverride !== null ||
    candidate.payload.ftOverride !== null ||
    Boolean(candidate.payload.decisions[params.openGwId]?.lineup);

  return {
    matchedDraft: candidate,
    hasDraftChanges,
    useDraft: hasDraftChanges && params.draftMode !== "official",
    draftPlannedMovesCount,
    draftPlannedChipsCount,
  };
}

/**
 * Classifies every club's match status (`live` | `upcoming` | `finished`) in a
 * live Gameweek with Double-Gameweek safety: if a club has 2 fixtures and one
 * finished while the second is live or upcoming, the club remains `live`/`upcoming`.
 */
export function buildLiveFixtureStatusByTeamId(params: {
  fixtures: ReadonlyArray<{
    homeTeamId: number;
    awayTeamId: number;
    started: boolean | null;
    finished: boolean;
  }>;
  allTeamIds?: ReadonlyArray<number>;
}): {
  statusByTeamId: Partial<Record<number, AskLiveFixtureStatus>>;
  allFinished: boolean;
} {
  const statusByTeamId: Partial<Record<number, AskLiveFixtureStatus>> = {};

  const mergeStatus = (teamId: number, next: AskLiveFixtureStatus) => {
    const prev = statusByTeamId[teamId];
    if (!prev) {
      statusByTeamId[teamId] = next;
      return;
    }
    // Priority: live > upcoming > finished (so DGW teams with a 2nd match left stay eligible)
    if (prev === "live" || next === "live") {
      statusByTeamId[teamId] = "live";
    } else if (prev === "upcoming" || next === "upcoming") {
      statusByTeamId[teamId] = "upcoming";
    } else {
      statusByTeamId[teamId] = "finished";
    }
  };

  for (const fx of params.fixtures) {
    const fxStatus: AskLiveFixtureStatus = fx.finished
      ? "finished"
      : fx.started
        ? "live"
        : "upcoming";
    mergeStatus(fx.homeTeamId, fxStatus);
    mergeStatus(fx.awayTeamId, fxStatus);
  }

  // Blank-GW clubs with 0 fixtures in this GW have no remaining play -> treat as finished
  for (const tid of params.allTeamIds ?? []) {
    if (!statusByTeamId[tid]) {
      statusByTeamId[tid] = "finished";
    }
  }

  const allFinished =
    params.fixtures.length > 0 && params.fixtures.every((fx) => fx.finished);

  return { statusByTeamId, allFinished };
}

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
  const safe = sanitizeExternalFieldForPrompt(plain, maxLen + 20);
  if (safe.length <= maxLen) return safe;
  return `${safe.slice(0, maxLen - 1).trimEnd()}…`;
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

/** Immediately flushes the 60s Ask Doctor in-process dataset cache after Admin intel updates. */
export function invalidateAskDatasetL1Cache(): void {
  l1DatasetEntry = null;
}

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
  userId?: string | null;
  draftMode?: AskDraftMode;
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
  let plannedChipsByGw: Partial<Record<number, FplChipCode | null>> | undefined;
  let squadMode: "draft" | "official" = "official";
  let managerBadge: AskManagerBadge | null = null;
  let managerLoadError: "not_found" | "unavailable" | null = null;
  let liveFixtureStatusByTeamId:
    | Partial<Record<number, AskLiveFixtureStatus>>
    | undefined;
  let allLiveGwFixturesFinished: boolean | undefined;
  let liveCurrentGwLineup: AskSessionContext["liveCurrentGwLineup"] = null;
  const ownedPlayerIds = new Set<number>();

  // Load real-time matchday fixture statuses in parallel with manager seed during live GWs
  const liveBundlePromise =
    gwPhase === "live"
      ? getSmartLiveBundle(currentGwId)
          .then((r) => r.bundle.data)
          .catch(() => null)
      : Promise.resolve(null);

  if (validId) {
    try {
      const [loaded, userDrafts, liveBundle] = await Promise.all([
        loadManagerPlannerSeed({
          managerId: validId,
          baseGw: openGwId,
          dataset,
          origin: params.managerSource === "account" ? "linked" : "imported",
        }),
        params.userId
          ? listUserPlannerDrafts(params.userId, openGwId).catch(() => [])
          : Promise.resolve([]),
        liveBundlePromise,
      ]);
      if (gwPhase === "live") {
        const liveFxList =
          liveBundle && liveBundle.fixtures.length > 0
            ? liveBundle.fixtures.map((f) => ({
                homeTeamId: f.team_h,
                awayTeamId: f.team_a,
                started: f.started,
                finished: f.finished,
              }))
            : (dataset.fdrDataset?.fixtures ?? [])
                .filter((f) => f.gameweekId === currentGwId)
                .map((f) => ({
                  homeTeamId: f.homeTeamId,
                  awayTeamId: f.awayTeamId,
                  started: f.started,
                  finished: f.finished,
                }));
        const computed = buildLiveFixtureStatusByTeamId({
          fixtures: liveFxList,
          allTeamIds: dataset.teams.map((t) => t.id),
        });
        liveFixtureStatusByTeamId = computed.statusByTeamId;
        allLiveGwFixturesFinished =
          liveBundle?.allFinished ?? computed.allFinished;
      }
      if (loaded.ok) {
        managerSeed = loaded.seed;

        // Capture manager's ACTUAL official locked `currentGwId` lineup & captaincy
        // (independent of any next-GW Planner draft and resilient to Free Hit reversion).
        if (gwPhase === "live") {
          if (loaded.seed.sourceGw === currentGwId) {
            const curChip =
              loaded.seed.historicalChips.find((c) => c.event === currentGwId)
                ?.code ?? null;
            liveCurrentGwLineup = {
              starterIds: [...loaded.seed.initialLineup.starterIds],
              benchIds: [...loaded.seed.initialLineup.benchIds],
              captainId: loaded.seed.initialLineup.captainId,
              viceCaptainId: loaded.seed.initialLineup.viceCaptainId,
              activeChip: curChip,
            };
          } else {
            const livePicks = await loadManagerGwPicks(validId, currentGwId).catch(
              () => null
            );
            if (livePicks && livePicks.data.picks.length > 0) {
              const sortedPicks = [...livePicks.data.picks].sort(
                (a, b) => a.position - b.position
              );
              const starterIds = sortedPicks
                .filter((p) => p.position <= 11)
                .map((p) => p.element);
              const benchIds = sortedPicks
                .filter((p) => p.position > 11)
                .map((p) => p.element);
              const captainId =
                sortedPicks.find((p) => p.isCaptain)?.element ??
                starterIds[0] ??
                null;
              const viceCaptainId =
                sortedPicks.find((p) => p.isViceCaptain)?.element ??
                starterIds.find((id) => id !== captainId) ??
                null;
              const rawChip = livePicks.data.activeChip;
              const activeChip: FplChipCode | null =
                rawChip === "wildcard" ||
                rawChip === "freehit" ||
                rawChip === "bboost" ||
                rawChip === "3xc"
                  ? rawChip
                  : null;
              liveCurrentGwLineup = {
                starterIds,
                benchIds,
                captainId,
                viceCaptainId,
                activeChip,
              };
            }
          }
        }

        const overlay = resolveAskPlannerDraftOverlay({
          drafts: userDrafts,
          managerId: validId,
          openGwId,
          draftMode: params.draftMode,
        });

        let appliedDraft = false;
        if (overlay.useDraft && overlay.matchedDraft) {
          const draftHorizon = simulatePlannerHorizon(
            overlay.matchedDraft.payload,
            dataset
          );
          const draftOpen = draftHorizon.get(openGwId) ?? null;
          if (draftOpen?.isCompleteSquad) {
            draftPayload = overlay.matchedDraft.payload;
            horizonMap = draftHorizon;
            openGwState = draftOpen;
            squadMode = "draft";
            appliedDraft = true;
          }
        }

        if (!appliedDraft) {
          draftPayload = loaded.payload;
          horizonMap = simulatePlannerHorizon(loaded.payload, dataset);
          openGwState = horizonMap.get(openGwId) ?? null;
          squadMode = "official";
        }

        plannedChipsByGw = horizonMap
          ? extractPlannedChipsByGw(horizonMap)
          : undefined;

        if (openGwState && openGwState.squad.length > 0) {
          for (const node of openGwState.squad) {
            ownedPlayerIds.add(node.player.id);
          }
        } else {
          for (const member of loaded.seed.initialSquad) {
            ownedPlayerIds.add(member.id);
          }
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
          squadMode,
          hasPlannerDraft: overlay.hasDraftChanges,
          activeDraftName: overlay.hasDraftChanges
            ? (overlay.matchedDraft?.name ?? null)
            : null,
          draftPlannedMovesCount: overlay.draftPlannedMovesCount,
          draftPlannedChipsCount: overlay.draftPlannedChipsCount,
        };
      } else {
        managerLoadError =
          loaded.reason === "not_found" ? "not_found" : "unavailable";
      }
    } catch (error) {
      console.error("[ask-tools] failed to load manager seed", error);
      managerLoadError = "unavailable";
    }
  } else if (gwPhase === "live") {
    const liveBundle = await liveBundlePromise;
    const liveFxList =
      liveBundle && liveBundle.fixtures.length > 0
        ? liveBundle.fixtures.map((f) => ({
            homeTeamId: f.team_h,
            awayTeamId: f.team_a,
            started: f.started,
            finished: f.finished,
          }))
        : (dataset.fdrDataset?.fixtures ?? [])
            .filter((f) => f.gameweekId === currentGwId)
            .map((f) => ({
              homeTeamId: f.homeTeamId,
              awayTeamId: f.awayTeamId,
              started: f.started,
              finished: f.finished,
            }));
    const computed = buildLiveFixtureStatusByTeamId({
      fixtures: liveFxList,
      allTeamIds: dataset.teams.map((t) => t.id),
    });
    liveFixtureStatusByTeamId = computed.statusByTeamId;
    allLiveGwFixturesFinished = liveBundle?.allFinished ?? computed.allFinished;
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
    managerLoadError,
    managerSeed,
    managerBadge,
    draftPayload,
    horizonMap,
    openGwState,
    ownedPlayerIds,
    plannedChipsByGw,
    squadMode,
    liveFixtureStatusByTeamId,
    allLiveGwFixturesFinished,
    liveCurrentGwLineup,
  };
}

/**
 * Produces an ultra-compact (~350-token) JSON-friendly summary of the live GW
 * and the manager's 15-player squad for the LLM orchestrator prompt.
 */
export function buildCompactContextForLlm(
  ctx: AskSessionContext
): Record<string, unknown> {
  const deadlineReadableUtc = ctx.deadlineIso
    ? new Date(ctx.deadlineIso).toUTCString()
    : null;
  const base: Record<string, unknown> = {
    season: "2026/27",
    openGwId: ctx.openGwId,
    currentGwId: ctx.currentGwId,
    gwPhase: ctx.gwPhase,
    deadlineIso: ctx.deadlineIso,
    deadlineUtc: deadlineReadableUtc,
    coreFplRules: {
      maxPlayersPerClub: 3,
      maxSavedFreeTransfers: 5,
      freeHitPreservesSavedFt: true,
      half1ChipsExpireAfterGw: 19,
      defconRule: "DEF >= 10 actions => +2 pts; MID/FWD >= 12 actions => +2 pts",
      gkSavesRule: "every 3 saves => +1 pt",
      sellingPriceRule: "50% of profit rounded down per £0.2m rise",
    },
    hasLinkedSquad: Boolean(ctx.openGwState && ctx.managerSeed),
    ...(ctx.managerLoadError ? { managerLoadError: ctx.managerLoadError } : {}),
    verified2026Clubs: ctx.dataset.teams.map((t) => t.shortName),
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
      teamName: sanitizeTeamNameForPrompt(ctx.managerSeed.teamName),
      overallRank: ctx.managerSeed.overallRank,
      squadSyncedFromGw: ctx.managerSeed.sourceGw,
      squadMode: ctx.squadMode ?? "official",
      ...(ctx.plannedChipsByGw && Object.keys(ctx.plannedChipsByGw).length > 0
        ? { plannedChipsByGw: ctx.plannedChipsByGw }
        : {}),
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
  const requestedGw =
    typeof args.gwId === "number" && args.gwId >= 1 && args.gwId <= 38
      ? Math.trunc(args.gwId)
      : ctx.openGwId;
  const pastGwRequested = requestedGw < ctx.openGwId ? requestedGw : null;
  const gwId = pastGwRequested !== null ? ctx.openGwId : requestedGw;
  const gwState = ctx.horizonMap?.get(gwId) ?? ctx.openGwState;
  const scopedToSquad = Boolean(gwState && !args.includeGeneral);

  const allTimeSnap = await safeLoadAllTimeStats();
  const allTimeMatchesGw = Boolean(allTimeSnap && allTimeSnap.gameweekId === gwId);
  const allTimeCapPctById = new Map<number, number>();
  if (allTimeSnap && allTimeMatchesGw) {
    for (const entry of allTimeSnap.mostCaptained) {
      allTimeCapPctById.set(entry.id, round1(entry.percent));
    }
  }

  let safeId: number | null = null;
  let diffId: number | null = null;
  let viceId: number | null = null;
  let viceSharesFixture = false;
  let candidatePool: PlannerPlayer[] = [];
  let extraPool: PlannerPlayer[] = [];

  if (scopedToSquad && gwState) {
    // 100% Parity with Team Planner Doctor Suggest: read `captaincy` straight from the
    // unified `computeDoctorSuggest` report (which scans all 15 players with `includeBench: true`
    // and respects active Option 1 outgoing exclusions so transfers & captaincy never contradict).
    const captaincy = (await getOrComputeSquadDoctorReport(ctx, gwState)).captaincy;
    safeId = captaincy.normal?.node.player.id ?? null;
    diffId = captaincy.aggressive?.node.player.id ?? null;
    viceId = captaincy.viceCaptain?.player.id ?? null;
    viceSharesFixture = Boolean(captaincy.viceSharesFixture);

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
          scoreSquadCaptainMerit(
            b.player,
            gwId,
            b.gwXpts,
            ctx.dataset.teamFixtures[b.player.team.id]?.[gwId] ?? []
          ) -
            scoreSquadCaptainMerit(
              a.player,
              gwId,
              a.gwXpts,
              ctx.dataset.teamFixtures[a.player.team.id]?.[gwId] ?? []
            ) || b.gwXpts - a.gwXpts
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
    addById(viceId);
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
    const fixturePills: AskFixturePill[] =
      fixtures.length > 0
        ? fixtures.map((fx) => ({
            gwId,
            opponentShort: fx.opponentShort,
            isHome: fx.isHome,
            fdr: clampFdr(fx.difficulty),
          }))
        : [
            {
              gwId,
              opponentShort: "BGW",
              isHome: true,
              fdr: 5,
              isBlank: true,
            },
          ];
    const roleTag: AskCaptaincyCandidate["roleTag"] =
      p.id === safeId
        ? "safe"
        : p.id === diffId
          ? "differential"
          : p.id === viceId || (viceId === null && idx === 1)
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
      fixtures: fixturePills,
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

  const formatFixturesStr = (teamId: number): string => {
    const fxs = ctx.dataset.teamFixtures[teamId]?.[gwId] ?? [];
    if (fxs.length === 0) return "BGW";
    return fxs
      .map((f) => `${f.opponentShort} (${f.isHome ? "H" : "A"})[FDR${clampFdr(f.difficulty)}]`)
      .join(" + ");
  };

  const toLlmExtraOption = (p: PlannerPlayer) => {
    const fixtures = ctx.dataset.teamFixtures[p.team.id]?.[gwId] ?? [];
    const firstFix = fixtures[0];
    const oppHealth = firstFix
      ? ctx.dataset.clubHealthByTeamId?.[firstFix.opponentId]
      : undefined;
    const tp = p.tacticalProfile;
    return {
      name: p.webName,
      team: p.team.shortName,
      pos: p.position.shortName,
      opp: formatFixturesStr(p.team.id),
      fdr: clampFdr(firstFix?.difficulty ?? 5),
      isDoubleGw: fixtures.length > 1,
      oppRank: oppHealth?.leagueRank ?? null,
      oppDefTrend: oppHealth?.defTrend ?? null,
      oppRecent5Ga: oppHealth?.recent5Ga ?? null,
      oppNo2PlusStreak: oppHealth?.no2PlusStreak ?? null,
      gwXpts: round1(getPlayerGwXpts(p, gwId)),
      haulProbPct: Math.round(getPlayerGwHaulProb(p, gwId) * 100),
      form: round1(p.form ?? 0),
      ownPct: round1(p.selectedByPercent ?? 0),
      isPenaltyTaker: p.penaltiesOrder === 1,
      trajectory: tp?.trajectory ?? "steady",
      participationTier: tp?.participationTier ?? "rotation",
      formState: tp?.formState ?? "steady",
      seasonStarts: `${p.starts ?? 0}/${p.teamFinishedFixtures ?? 0}`,
      recent5Xg: tp?.recent5Xg ?? 0,
      recent5Goals: tp?.recent5Goals ?? 0,
    };
  };

  return {
    toolName: "get_captaincy_analysis",
    stepKey: "computing_captaincy",
    uiBlock,
    llmData: {
      gwId,
      ...(pastGwRequested !== null
        ? {
            pastGwRequested,
            note: "requested_past_finished_gw_showing_upcoming_open_gw",
          }
        : {}),
      scopedToSquad,
      ...(viceId
        ? {
            smartViceCaptain: ctx.playerById.get(viceId)?.webName ?? null,
            viceSharesFixture,
          }
        : {}),
      candidates: candidates.map((c) => {
        const rawP = ctx.playerById.get(c.playerId);
        const fxs = ctx.dataset.teamFixtures[c.teamId]?.[gwId] ?? [];
        const oppHealth = fxs[0]
          ? ctx.dataset.clubHealthByTeamId?.[fxs[0].opponentId]
          : undefined;
        const tp = rawP?.tacticalProfile;
        return {
          name: c.webName,
          team: c.teamShort,
          pos: rawP?.position.shortName ?? "",
          opp: formatFixturesStr(c.teamId),
          fdr: c.fdr,
          isDoubleGw: c.isDoubleGw,
          oppRank: oppHealth?.leagueRank ?? null,
          oppDefTrend: oppHealth?.defTrend ?? null,
          oppRecent5Ga: oppHealth?.recent5Ga ?? null,
          oppNo2PlusStreak: oppHealth?.no2PlusStreak ?? null,
          gwXpts: c.gwXpts,
          haulProbPct: Math.round(c.haulProb * 100),
          form: round1(rawP?.form ?? 0),
          ownPct: c.ownershipPct,
          roleTag: c.roleTag,
          rotationRisk: c.rotationRisk,
          isPenaltyTaker: rawP?.penaltiesOrder === 1,
          trajectory: tp?.trajectory ?? "steady",
          participationTier: tp?.participationTier ?? "rotation",
          formState: tp?.formState ?? "steady",
          seasonStarts: `${rawP?.starts ?? 0}/${rawP?.teamFinishedFixtures ?? 0}`,
          recent5Xg: tp?.recent5Xg ?? 0,
          recent5Goals: tp?.recent5Goals ?? 0,
          allTimeCapPct: c.allTimeCapPct,
          isCurrentCaptain: c.isCurrentCaptain,
          isCurrentVice: c.isCurrentVice,
        };
      }),
      otherStrongOptions: extraPool.map(toLlmExtraOption),
      ...(allTimeSnap && !allTimeMatchesGw
        ? {
            previousGwAllTimeCaptains: {
              gwId: allTimeSnap.gameweekId,
              top: allTimeSnap.mostCaptained.slice(0, 3).map((e) => ({
                name: e.webName,
                pct: round1(e.percent),
              })),
            },
          }
        : {}),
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
    moves?: Array<{ sellPlayer?: string | number; buyPlayer?: string | number }>;
    allowHit?: boolean;
    budgetOverrideTenths?: number;
    chipMode?: "none" | "wildcard" | "freehit";
    horizonGws?: number;
  },
  ctx: AskSessionContext
): Promise<AskToolResult> {
  const requestedGw =
    typeof args.gwId === "number" && args.gwId >= 1 && args.gwId <= 38
      ? Math.trunc(args.gwId)
      : ctx.openGwId;
  const gwId = requestedGw < ctx.openGwId ? ctx.openGwId : requestedGw;
  const gwState = ctx.horizonMap?.get(gwId) ?? ctx.openGwState;

  if (!gwState) {
    if (ctx.managerLoadError) {
      return {
        toolName: "get_transfer_recommendations",
        stepKey: "solving_transfers",
        uiBlock: null,
        llmData: {
          fplApiUnavailable: true,
          managerLoadError: ctx.managerLoadError,
          gwId,
          note: "linked_squad_temporarily_unavailable_from_fpl_api",
        },
      };
    }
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
  const priceBoardAsOf = priceBoardRes?.board.fetchedAtIso ?? null;
  const priceById = new Map<number, PlannerPriceSignalEntry>(
    (priceBoardRes?.board.players ?? []).map((p) => [
      p.id,
      {
        webName: p.webName,
        tonightLikelihood: p.tonightLikelihood,
        ...(priceBoardAsOf && p.projections.length > 0
          ? {
              market: {
                asOf: priceBoardAsOf,
                cost: p.nowCost,
                nights: p.projections,
              },
            }
          : {}),
      },
    ])
  );

  const squadCostById = new Map(
    gwState.squad.map((s) => [
      s.player.id,
      { purchasePrice: s.purchasePrice, nowCost: s.player.nowCost },
    ])
  );

  const computePriceUrgency = (
    outIds: number[],
    inIds: number[],
    bankAfterTenths?: number
  ): {
    urgency: AskTransferPlanItem["priceUrgency"];
    playerName: string | null;
    shortfallTenths?: number;
  } => {
    const outSellingPrices: Record<
      number,
      { purchasePrice: number; nowCost: number }
    > = {};
    for (const outId of outIds) {
      const entry = squadCostById.get(outId);
      if (entry) outSellingPrices[outId] = entry;
    }
    const resolved = resolveTransferPriceUrgency(outIds, inIds, priceById, {
      bankAfterTenths,
      outSellingPrices,
      deadlineIso: ctx.deadlineIso,
    });
    return resolved ?? { urgency: "safe_to_wait", playerName: null };
  };

  const makePlannerHref = (
    outIds: number[],
    inIds: number[],
    chip?: "wildcard" | "freehit" | null
  ) =>
    `${localePath(ctx.locale, "/planner")}?askOut=${outIds.join(",")}&askIn=${inIds.join(",")}${chip ? `&askChip=${chip}` : ""}`;

  const chipOverride: "wildcard" | "freehit" | null =
    args.chipMode === "wildcard" || args.chipMode === "freehit"
      ? args.chipMode
      : null;

  const isChipUnlimited =
    chipOverride !== null ||
    gwState.activeChip === "wildcard" ||
    gwState.activeChip === "freehit";

  // Normalize explicit user-proposed move list (supports 1 up to 15 simultaneous swaps)
  const proposedRawMoves: Array<{
    sellQuery: string | number;
    buyQuery: string | number;
  }> = [];
  if (Array.isArray(args.moves) && args.moves.length > 0) {
    for (const m of args.moves.slice(0, 15)) {
      if (m && m.sellPlayer !== undefined && m.buyPlayer !== undefined) {
        proposedRawMoves.push({
          sellQuery: m.sellPlayer,
          buyQuery: m.buyPlayer,
        });
      }
    }
  } else if (args.sellPlayer !== undefined && args.buyPlayer !== undefined) {
    proposedRawMoves.push({
      sellQuery: args.sellPlayer,
      buyQuery: args.buyPlayer,
    });
  }

  // Case A: Evaluate 1-move or 2-move user-proposed swap(s)
  if (proposedRawMoves.length > 0) {
    const resolvedPairs: Array<{ outP: PlannerPlayer; inP: PlannerPlayer }> = [];
    const unresolved: string[] = [];
    const ambiguous: Array<{
      role: "sell" | "buy";
      query: string;
      candidates: Array<{ id: number; name: string; team: string; pos: number }>;
    }> = [];

    for (const raw of proposedRawMoves) {
      const outRes = resolveSinglePlayerDetailed({
        query: raw.sellQuery,
        dataset: ctx.dataset,
        ownedPlayerIds: ctx.ownedPlayerIds,
        preferOwned: "prefer",
      });
      if (!outRes.player) {
        unresolved.push(String(raw.sellQuery));
        continue;
      }
      if (outRes.ambiguousCandidates.length >= 2) {
        ambiguous.push({
          role: "sell",
          query: String(raw.sellQuery),
          candidates: outRes.ambiguousCandidates.map((c) => ({
            id: c.playerId,
            name: c.webName,
            team: c.teamShort,
            pos: c.positionId,
          })),
        });
      }

      const inRes = resolveSinglePlayerDetailed({
        query: raw.buyQuery,
        dataset: ctx.dataset,
        ownedPlayerIds: ctx.ownedPlayerIds,
        preferOwned: "avoid",
        preferredPositionId: outRes.player.position.id as AskPositionId,
      });
      if (!inRes.player) {
        unresolved.push(String(raw.buyQuery));
        continue;
      }
      if (inRes.ambiguousCandidates.length >= 2) {
        ambiguous.push({
          role: "buy",
          query: String(raw.buyQuery),
          candidates: inRes.ambiguousCandidates.map((c) => ({
            id: c.playerId,
            name: c.webName,
            team: c.teamShort,
            pos: c.positionId,
          })),
        });
      }

      resolvedPairs.push({ outP: outRes.player, inP: inRes.player });
    }

    if (unresolved.length > 0 || resolvedPairs.length === 0) {
      return {
        toolName: "get_transfer_recommendations",
        stepKey: "solving_transfers",
        uiBlock: null,
        llmData: {
          error: "player_not_found",
          mode: "evaluate_move",
          gwId,
          unresolvedPlayers: unresolved,
          note: "do_not_guess_missing_player_clarify_or_explain_not_in_2026_pl",
        },
      };
    }

    const outIds = resolvedPairs.map((p) => p.outP.id);
    const inIds = resolvedPairs.map((p) => p.inP.id);
    const outIdSet = new Set(outIds);
    const moveItems: AskTransferMoveItem[] = [];

    let totalSellTenths = 0;
    let totalBuyTenths = 0;
    let allOutOwned = true;
    let allSamePos = true;
    let anyAlreadyOwned = false;
    let anyInHardFlagged = false;
    let anyInDoubtful = false;

    for (const pair of resolvedPairs) {
      const squadNode = gwState.squad.find((s) => s.player.id === pair.outP.id);
      if (!squadNode) allOutOwned = false;
      const sellTenths = squadNode?.sellingPrice ?? pair.outP.nowCost;
      totalSellTenths += sellTenths;
      totalBuyTenths += pair.inP.nowCost;

      if (pair.outP.position.id !== pair.inP.position.id) allSamePos = false;
      if (ctx.ownedPlayerIds.has(pair.inP.id) && !outIdSet.has(pair.inP.id)) {
        anyAlreadyOwned = true;
      }
      if (
        pair.inP.status === "i" ||
        pair.inP.status === "s" ||
        pair.inP.status === "u" ||
        (pair.inP.chanceOfPlaying !== null && pair.inP.chanceOfPlaying <= 50)
      ) {
        anyInHardFlagged = true;
      }
      if (
        pair.inP.status !== "a" ||
        (pair.inP.chanceOfPlaying !== null && pair.inP.chanceOfPlaying < 100)
      ) {
        anyInDoubtful = true;
      }

      moveItems.push({
        out: toPlayerStub(pair.outP),
        in: toPlayerStub(pair.inP),
        outSellingPriceTenths: sellTenths,
        inCostTenths: pair.inP.nowCost,
      });
    }

    // Duplicate out or in player checks
    if (new Set(outIds).size !== outIds.length || new Set(inIds).size !== inIds.length) {
      anyAlreadyOwned = true;
    }

    const bankAfterTenths = gwState.bankTenths + totalSellTenths - totalBuyTenths;
    const affordable = bankAfterTenths >= 0;

    // Post-transfer 3-per-club check across full combined move set
    const remainingClubMembers = new Map<number, string[]>();
    for (const s of gwState.squad) {
      if (outIdSet.has(s.player.id)) continue;
      const list = remainingClubMembers.get(s.player.team.id) ?? [];
      list.push(s.player.webName);
      remainingClubMembers.set(s.player.team.id, list);
    }
    const postClubMembers = new Map<number, string[]>();
    for (const [tid, list] of remainingClubMembers.entries()) {
      postClubMembers.set(tid, [...list]);
    }
    let clubCapOk = true;
    let clubCapTeam: string | null = null;
    let existingSameClubPlayers: string[] = [];
    for (const pair of resolvedPairs) {
      const members = postClubMembers.get(pair.inP.team.id) ?? [];
      members.push(pair.inP.webName);
      postClubMembers.set(pair.inP.team.id, members);
      if (members.length > 3) {
        clubCapOk = false;
        clubCapTeam = pair.inP.team.shortName;
        existingSameClubPlayers = members.slice(0, 3);
      }
    }

    const illegalReasons: AskIllegalMoveReason[] = [];
    if (!allOutOwned) illegalReasons.push("not_owned");
    if (!clubCapOk) illegalReasons.push("club_cap_exceeded");
    if (!affordable) illegalReasons.push("unaffordable");
    if (!allSamePos) illegalReasons.push("wrong_position");
    if (anyInHardFlagged) illegalReasons.push("player_unavailable");
    if (anyAlreadyOwned) illegalReasons.push("already_owned");

    const isFreeHitEval =
      chipOverride === "freehit" || gwState.activeChip === "freehit";
    const { evalGwList } = resolveDoctorTransferWindow({
      gw: gwId,
      isFreeHit: isFreeHitEval,
      horizonGws: args.horizonGws ?? DEFAULT_DOCTOR_HORIZON_GWS,
      plannedChipsByGw: ctx.plannedChipsByGw,
    });
    const horizonGws = evalGwList.length;

    // Attach per-move contribution deltas so multi-move bundles clearly surface winners & drags
    for (let i = 0; i < resolvedPairs.length; i += 1) {
      const pair = resolvedPairs[i]!;
      const item = moveItems[i]!;
      item.moveGwDelta = round1(
        getPlayerGwXpts(pair.inP, gwId) - getPlayerGwXpts(pair.outP, gwId)
      );
      let pairHorizonDelta = 0;
      for (const g of evalGwList) {
        pairHorizonDelta +=
          getPlayerGwXpts(pair.inP, g) - getPlayerGwXpts(pair.outP, g);
      }
      item.moveHorizonDelta = round1(pairHorizonDelta);
    }

    const directGwGain = round1(
      moveItems.reduce((acc, m) => acc + (m.moveGwDelta ?? 0), 0)
    );
    const directHorizonGain = round1(
      moveItems.reduce((acc, m) => acc + (m.moveHorizonDelta ?? 0), 0)
    );

    // Compute TRUE Auto-Sub Expected XI xPts gain when move is structurally valid on the 15-man squad
    const canSimulateXi =
      allOutOwned && allSamePos && !anyAlreadyOwned && gwState.squad.length === 15;
    let gwXptsGain = directGwGain;
    let horizonXptsGain = directHorizonGain;
    if (canSimulateXi) {
      const prePlayers = gwState.squad.map((s) => s.player);
      const replacementByOutId = new Map(
        resolvedPairs.map((p) => [p.outP.id, p.inP])
      );
      const postPlayers = prePlayers.map((p) => replacementByOutId.get(p.id) ?? p);
      const chipInCurrentGw = chipOverride ?? gwState.activeChip ?? null;
      gwXptsGain = round1(
        evaluateSquadGwProjection(
          postPlayers,
          ctx.dataset.teamFixtures,
          gwId,
          chipInCurrentGw,
          gwId
        ).xiXpts -
          evaluateSquadGwProjection(
            prePlayers,
            ctx.dataset.teamFixtures,
            gwId,
            chipInCurrentGw,
            gwId
          ).xiXpts
      );
      let hGain = 0;
      for (const g of evalGwList) {
        const chipInG =
          g === gwId ? chipInCurrentGw : (ctx.plannedChipsByGw?.[g] ?? null);
        hGain +=
          evaluateSquadGwProjection(
            postPlayers,
            ctx.dataset.teamFixtures,
            g,
            chipInG,
            gwId
          ).xiXpts -
          evaluateSquadGwProjection(
            prePlayers,
            ctx.dataset.teamFixtures,
            g,
            chipInG,
            gwId
          ).xiXpts;
      }
      horizonXptsGain = round1(hGain);
    }

    const remFt = getRemainingFreeTransfers(gwState);
    const moveCount = resolvedPairs.length;
    const hitCost = isChipUnlimited
      ? 0
      : Math.max(0, moveCount - remFt) * 4;
    const netGain = round1(horizonXptsGain - hitCost);
    const urgencyInfo = computePriceUrgency(outIds, inIds, bankAfterTenths);

    const plan: AskTransferPlanItem = {
      rank: 1,
      moves: moveItems,
      gwXptsGain,
      horizonXptsGain,
      horizonGws,
      hitCost,
      netGain,
      bankAfterTenths,
      priceUrgency: urgencyInfo.urgency,
      priceUrgencyPlayer: urgencyInfo.playerName,
      plannerHref: makePlannerHref(outIds, inIds, chipOverride),
    };

    const atMaxFreeTransfers = remFt >= 5;
    const anyOutUnavailable = resolvedPairs.some(
      (p) =>
        p.outP.status === "i" ||
        p.outP.status === "s" ||
        p.outP.status === "u" ||
        p.outP.chanceOfPlaying === 0
    );

    const hitMinNetThreshold = Math.max(2.0, (hitCost / 4) * 1.5);
    const verdict: AskTransferPlanBlock["verdict"] =
      illegalReasons.length > 0
        ? "roll"
        : isFreeHitEval
          ? gwXptsGain >= 4.0
            ? "make_move"
            : "roll"
          : chipOverride === "wildcard" || gwState.activeChip === "wildcard"
            ? horizonXptsGain >= (moveCount >= 4 ? 8.0 : 3.5)
              ? "make_move"
              : "roll"
            : hitCost > 0
              ? args.allowHit === false
                ? "roll"
                : netGain >= hitMinNetThreshold
                  ? "hit_worth_it"
                  : "roll"
              : atMaxFreeTransfers
                ? netGain >= 0.3
                  ? "make_move"
                  : "roll"
                : anyOutUnavailable
                  ? netGain >= 0.5
                    ? "make_move"
                    : "roll"
                  : netGain >= 1.5
                    ? "make_move"
                    : "roll";

    const uiBlock: AskTransferPlanBlock = {
      kind: "transfer_plan",
      gwId,
      horizonGws,
      freeTransfers: remFt,
      bankTenths: gwState.bankTenths,
      verdict,
      mode: "evaluate",
      ...(chipOverride ? { chipOverride } : {}),
      ...(illegalReasons.length > 0 ? { illegalReasons } : {}),
      plans: [plan],
    };

    const primaryOut = resolvedPairs[0]!.outP;
    const primaryIn = resolvedPairs[0]!.inP;

    return {
      toolName: "get_transfer_recommendations",
      stepKey: "solving_transfers",
      uiBlock,
      llmData: {
        mode: "evaluate_move",
        gwId,
        horizonGws,
        chipOverride,
        movesCount: resolvedPairs.length,
        moves: resolvedPairs.map((pair, idx) => ({
          outPlayer: pair.outP.webName,
          outTeam: pair.outP.team.shortName,
          outPos: pair.outP.position.shortName,
          outStatus: pair.outP.status,
          outChance: pair.outP.chanceOfPlaying,
          outNews: pair.outP.news
            ? sanitizeExternalFieldForPrompt(pair.outP.news, 120)
            : null,
          outSellingPrice: round1(moveItems[idx]!.outSellingPriceTenths / 10),
          inPlayer: pair.inP.webName,
          inTeam: pair.inP.team.shortName,
          inPos: pair.inP.position.shortName,
          inStatus: pair.inP.status,
          inChance: pair.inP.chanceOfPlaying,
          inNews: pair.inP.news
            ? sanitizeExternalFieldForPrompt(pair.inP.news, 120)
            : null,
          inPrice: round1(moveItems[idx]!.inCostTenths / 10),
          moveGwDelta: moveItems[idx]!.moveGwDelta ?? 0,
          moveHorizonDelta: moveItems[idx]!.moveHorizonDelta ?? 0,
        })),
        // Primary single-move summary fields preserved for prompt/test parity
        outPlayer: primaryOut.webName,
        outPlayerTeam: primaryOut.team.shortName,
        outPlayerPos: primaryOut.position.shortName,
        outPlayerStatus: primaryOut.status,
        outPlayerChance: primaryOut.chanceOfPlaying,
        outPlayerNews: primaryOut.news
          ? sanitizeExternalFieldForPrompt(primaryOut.news, 120)
          : null,
        inPlayer: primaryIn.webName,
        inPlayerTeam: primaryIn.team.shortName,
        inPlayerPos: primaryIn.position.shortName,
        inPlayerStatus: primaryIn.status,
        inPlayerChance: primaryIn.chanceOfPlaying,
        inPlayerNews: primaryIn.news ?? null,
        inPlayerFlagged: anyInDoubtful,
        inPlayerHardFlagged: anyInHardFlagged,
        outOwned: allOutOwned,
        alreadyOwned: anyAlreadyOwned,
        samePosition: allSamePos,
        affordable,
        clubCapOk,
        illegalMove: illegalReasons.length > 0,
        illegalReasons,
        existingSameClubPlayers,
        clubUnlockRequired: !clubCapOk,
        clubCapTeam,
        ...(ambiguous.length > 0 ? { ambiguousPlayers: ambiguous } : {}),
        bankAfter: round1(bankAfterTenths / 10),
        freeTransfers: remFt,
        atMaxFreeTransfers,
        activeChip: gwState.activeChip,
        hitCost,
        gwXptsGain,
        horizon5XptsGain: horizonXptsGain,
        directGwGain,
        directHorizonGain,
        net5GwGainAfterHit: netGain,
        priceUrgency: urgencyInfo.urgency,
        priceUrgencyPlayer: urgencyInfo.playerName,
        priceShortfallTenths: urgencyInfo.shortfallTenths ?? 0,
        outPriceTonightLikelihood: priceById.get(primaryOut.id)?.tonightLikelihood ?? 0,
        inPriceTonightLikelihood: priceById.get(primaryIn.id)?.tonightLikelihood ?? 0,
        verdict,
      },
    };
  }

  // Case B: Find best fit replacements for a specific outgoing player ("أبيع فان هيكي ولا لأ وأجيب مين؟")
  if (args.sellPlayer !== undefined && args.buyPlayer === undefined) {
    const outRes = resolveSinglePlayerDetailed({
      query: args.sellPlayer,
      dataset: ctx.dataset,
      ownedPlayerIds: ctx.ownedPlayerIds,
      preferOwned: "prefer",
    });
    const outP = outRes.player;

    if (!outP) {
      return {
        toolName: "get_transfer_recommendations",
        stepKey: "solving_transfers",
        uiBlock: null,
        llmData: {
          error: "player_not_found",
          mode: "replace_player",
          gwId,
          unresolvedPlayers: [String(args.sellPlayer)],
          note: "sell_player_not_found_in_2026_pl_do_not_guess",
        },
      };
    }

    // Custom hypothetical budget override (e.g. "لو عندي 7.5 مليون مكان فان هيكي؟")
    const customBudget =
      typeof args.budgetOverrideTenths === "number" &&
      Number.isFinite(args.budgetOverrideTenths) &&
      args.budgetOverrideTenths >= 35 &&
      args.budgetOverrideTenths <= 180
        ? Math.round(args.budgetOverrideTenths)
        : null;

    if (customBudget !== null) {
      const scoutedCustom = await toolScoutPlayers(
        {
          positionId: outP.position.id as AskPositionId,
          maxPriceTenths: customBudget,
          sortBy: "horizon_xpts",
          excludeOwned: true,
          limit: 5,
        },
        ctx
      );
      return {
        ...scoutedCustom,
        llmData: {
          ...scoutedCustom.llmData,
          mode: "replace_player_custom_budget",
          sellPlayer: outP.webName,
          budgetOverride: round1(customBudget / 10),
        },
      };
    }

    const solved = solveSellPlayerReplacements({
      sellPlayerId: outP.id,
      gwState,
      dataset: ctx.dataset,
      horizonGws: args.horizonGws ?? DEFAULT_DOCTOR_HORIZON_GWS,
      plannedChipsByGw: ctx.plannedChipsByGw,
    });

    if (solved) {
      const hitDisallowed = args.allowHit === false;
      const filteredFeatured = hitDisallowed
        ? solved.featured.filter((opt) => opt.plan.extraHitCost === 0)
        : solved.featured;
      const effectiveVerdict: AskTransferPlanBlock["verdict"] =
        hitDisallowed && solved.verdict === "hit_worth_it"
          ? "roll"
          : solved.verdict;

      const plans: AskTransferPlanItem[] = filteredFeatured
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
            ...(() => {
              const u = computePriceUrgency(outIds, inIds, opt.plan.bankAfterTenths);
              return { priceUrgency: u.urgency, priceUrgencyPlayer: u.playerName };
            })(),
            plannerHref: makePlannerHref(outIds, inIds),
          };
        });

      const uiBlock: AskTransferPlanBlock | null =
        plans.length > 0
          ? {
              kind: "transfer_plan",
              gwId,
              horizonGws: solved.horizonGwsCount,
              freeTransfers: solved.ftRemaining,
              bankTenths: gwState.bankTenths,
              verdict: effectiveVerdict,
              mode: "recommend",
              plans,
            }
          : null;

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

      const outGwFixtures = ctx.dataset.teamFixtures[outP.team.id]?.[gwId] ?? [];
      const firstOutFx = outGwFixtures[0] ?? null;
      const outGwOpponent = firstOutFx
        ? `${firstOutFx.opponentShort} (${firstOutFx.isHome ? "H" : "A"})`
        : "BGW";
      const outIsEasyHome = Boolean(
        firstOutFx && firstOutFx.isHome && firstOutFx.difficulty <= 2
      );
      const outGwXptsVal = round1(getPlayerGwXpts(outP, gwId));
      const outHorizonXptsVal = round1(
        getPlayerHorizonXpts(outP, gwId, solved.horizonGwsCount)
      );
      const yellowResetGw = gwId <= 19 ? 19 : 32;
      const gwsUntilYellowReset = Math.max(0, yellowResetGw - gwId);

      // Best fit outfield bench cover if `outP` gets booked / misses a match
      const fitOutfieldBench = [...gwState.bench]
        .filter(
          (b) =>
            b.player.id !== outP.id &&
            b.player.position.id >= 2 &&
            b.player.status === "a" &&
            (b.player.chanceOfPlaying === null || b.player.chanceOfPlaying >= 100) &&
            b.gwXpts >= 2.5
        )
        .sort((a, b) => b.gwXpts - a.gwXpts)[0];

      // Top-10K check: can a significantly WEAKER teammate in the same position legally
      // fund the #1 replacement so the manager keeps an easy-home starter like Tavernier?
      const topReplacement = filteredFeatured[0]?.inPlayer ?? null;
      let weakerSamePosTeammate: {
        id: number;
        name: string;
        team: string;
        sellingPrice: number;
        gwXpts: number;
        horizonXpts: number;
        gwOpp: string;
      } | null = null;
      if (topReplacement) {
        const clubCountsNow = new Map<number, number>();
        for (const s of gwState.squad) {
          clubCountsNow.set(
            s.player.team.id,
            (clubCountsNow.get(s.player.team.id) ?? 0) + 1
          );
        }
        const weakerCandidates = gwState.squad
          .filter((s) => {
            if (s.player.id === outP.id) return false;
            if (s.player.position.id !== outP.position.id) return false;
            // Must legally afford `topReplacement` & respect 3/3 club cap
            if (gwState.bankTenths + s.sellingPrice < topReplacement.nowCost) {
              return false;
            }
            const clubAfter =
              (clubCountsNow.get(topReplacement.team.id) ?? 0) -
              (s.player.team.id === topReplacement.team.id ? 1 : 0) +
              1;
            if (clubAfter > 3) return false;
            const sGwXp = getPlayerGwXpts(s.player, gwId);
            const sHXp = getPlayerHorizonXpts(
              s.player,
              gwId,
              solved.horizonGwsCount
            );
            return (
              sGwXp <= outGwXptsVal - 0.8 || sHXp <= outHorizonXptsVal - 2.0
            );
          })
          .sort((a, b) => {
            const scoreA =
              getPlayerGwXpts(a.player, gwId) +
              getPlayerHorizonXpts(a.player, gwId, solved.horizonGwsCount) * 0.35;
            const scoreB =
              getPlayerGwXpts(b.player, gwId) +
              getPlayerHorizonXpts(b.player, gwId, solved.horizonGwsCount) * 0.35;
            return scoreA - scoreB;
          });
        const weakest = weakerCandidates[0];
        if (weakest) {
          const wFx = ctx.dataset.teamFixtures[weakest.player.team.id]?.[gwId]?.[0];
          weakerSamePosTeammate = {
            id: weakest.player.id,
            name: weakest.player.webName,
            team: weakest.player.team.shortName,
            sellingPrice: round1(weakest.sellingPrice / 10),
            gwXpts: round1(getPlayerGwXpts(weakest.player, gwId)),
            horizonXpts: round1(
              getPlayerHorizonXpts(
                weakest.player,
                gwId,
                solved.horizonGwsCount
              )
            ),
            gwOpp: wFx
              ? `${wFx.opponentShort} (${wFx.isHome ? "H" : "A"})`
              : "BGW",
          };
        }
      }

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
          verdict: effectiveVerdict,
          ...(hitDisallowed && solved.ftRemaining === 0
            ? { hitBlockedByUserPreference: true }
            : {}),
          sellPlayer: {
            name: outP.webName,
            team: outP.team.shortName,
            pos: outP.position.shortName,
            sellingPrice: round1(solved.outNode.sellingPrice / 10),
            gwXpts: outGwXptsVal,
            horizonXpts: outHorizonXptsVal,
            status: outP.status,
            chance: outP.chanceOfPlaying,
            news: outP.news
              ? sanitizeExternalFieldForPrompt(outP.news, 120)
              : null,
            isStarter: gwState.starters.some((s) => s.player.id === outP.id),
            tonightPriceLikelihood:
              priceById.get(outP.id)?.tonightLikelihood ?? 0,
            yellowCards: outP.yellowCards ?? 0,
            onSuspensionTightrope: Boolean(
              outP.tacticalProfile?.onSuspensionTightrope
            ),
            yellowResetGw,
            gwsUntilYellowReset,
            outGwOpponent,
            outIsEasyHome,
            benchCoverPlayer: fitOutfieldBench
              ? {
                  name: fitOutfieldBench.player.webName,
                  gwXpts: round1(fitOutfieldBench.gwXpts),
                }
              : null,
            weakerSamePosTeammate,
          },
          featuredReplacements: filteredFeatured.map(toLlmReplacement),
          otherStrongReplacements: solved.otherOptions.map(toLlmReplacement),
          blockedByClubCap,
        },
      };
    }

    // Outgoing player not owned in linked squad: explicitly notify LLM + scout fit same-position options
    const fallbackBudget = outP.nowCost + Math.max(0, gwState.bankTenths);
    const scouted = await toolScoutPlayers(
      {
        positionId: outP.position.id as AskPositionId,
        maxPriceTenths: fallbackBudget,
        sortBy: "horizon_xpts",
        excludeOwned: true,
        limit: 5,
      },
      ctx
    );
    return {
      ...scouted,
      llmData: {
        ...scouted.llmData,
        note: "requested_sell_player_not_in_linked_squad_showing_same_position_alternatives",
        notOwnedPlayer: outP.webName,
      },
    };
  }

  // Case C: Solve how to bring in a specific target player ("أجيب هالاند إزاي؟")
  if (args.buyPlayer !== undefined || args.mode === "buy_target") {
    const targetRes =
      args.buyPlayer !== undefined
        ? resolveSinglePlayerDetailed({
            query: args.buyPlayer,
            dataset: ctx.dataset,
            ownedPlayerIds: ctx.ownedPlayerIds,
            preferOwned: "avoid",
          })
        : { player: null, ambiguousCandidates: [] };
    const target = targetRes.player;

    if (!target) {
      return {
        toolName: "get_transfer_recommendations",
        stepKey: "solving_transfers",
        uiBlock: null,
        llmData: {
          error: "player_not_found",
          mode: "buy_target",
          gwId,
          unresolvedPlayers:
            args.buyPlayer !== undefined ? [String(args.buyPlayer)] : [],
          note: "target_player_not_found_in_2026_pl_do_not_guess",
        },
      };
    }

    const solved = solveTargetPlayerRoutes({
      targetPlayerId: target.id,
      gwState,
      dataset: ctx.dataset,
      horizonGws: args.horizonGws ?? DEFAULT_DOCTOR_HORIZON_GWS,
      plannedChipsByGw: ctx.plannedChipsByGw,
    });

    if (solved) {
      const hitDisallowed = args.allowHit === false;
      const filteredRoutes = hitDisallowed
        ? solved.routes.filter((r) => r.extraHitCost === 0)
        : solved.routes;

      const plans: AskTransferPlanItem[] = filteredRoutes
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
            ...(() => {
              const u = computePriceUrgency(outIds, inIds, route.bankAfterTenths);
              return { priceUrgency: u.urgency, priceUrgencyPlayer: u.playerName };
            })(),
            plannerHref: makePlannerHref(outIds, inIds),
          };
        });

      const existingClubPlayers = gwState.squad
        .filter((s) => s.player.team.id === target.team.id)
        .map((s) => s.player.webName);

      // Never render a broken empty TransferPlanCard when alreadyOwned or 0 routes exist
      const uiBlock: AskTransferPlanBlock | null =
        plans.length > 0
          ? {
              kind: "transfer_plan",
              gwId,
              horizonGws: plans[0]?.horizonGws ?? 5,
              freeTransfers: getRemainingFreeTransfers(gwState),
              bankTenths: gwState.bankTenths,
              verdict: "target_route",
              mode: "recommend",
              plans,
            }
          : null;

      return {
        toolName: "get_transfer_recommendations",
        stepKey: "solving_transfers",
        uiBlock,
        llmData: {
          mode: "buy_target",
          gwId,
          targetPlayer: target.webName,
          targetTeam: target.team.shortName,
          targetPos: target.position.shortName,
          targetPrice: round1(target.nowCost / 10),
          targetGwXpts: round1(solved.targetGwXpts),
          targetHorizonXpts: round1(solved.targetHorizonXpts),
          alreadyOwned: solved.alreadyOwned,
          isTargetFlagged: solved.isTargetFlagged,
          isTargetBlankGw: solved.isTargetBlankGw,
          clubCapBlockedDirect: solved.clubCapBlockedDirect,
          existingSameClubPlayers:
            existingClubPlayers.length >= 3 ? existingClubPlayers : [],
          minDirectDeficit: round1(solved.minDirectDeficitTenths / 10),
          minDirectDeficitTenths: solved.minDirectDeficitTenths,
          maxDirectSellPlayerName: solved.maxDirectSellPlayerName ?? null,
          maxDirectSellTenths: solved.maxDirectSellTenths ?? 0,
          bankTenths: gwState.bankTenths,
          ...(targetRes.ambiguousCandidates.length >= 2
            ? {
                ambiguousTargetCandidates: targetRes.ambiguousCandidates.map(
                  (c) => ({
                    id: c.playerId,
                    name: c.webName,
                    team: c.teamShort,
                    pos: c.positionId,
                  })
                ),
              }
            : {}),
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

  // Case D: Best overall transfer plans for the user's squad via HiGHS Multi-GW MILP Doctor Suggest
  const hitDisallowed = args.allowHit === false;
  const report = await getOrComputeSquadDoctorReport(
    ctx,
    gwState,
    args.horizonGws ?? DEFAULT_DOCTOR_HORIZON_GWS,
    hitDisallowed ? 0 : 1
  );
  const filteredCombos = hitDisallowed
    ? report.comboPlans.filter((c) => c.extraHitCost === 0)
    : report.comboPlans;

  const plans: AskTransferPlanItem[] = filteredCombos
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
        ...(() => {
          const u = computePriceUrgency(outIds, inIds, combo.bankAfterTenths);
          return { priceUrgency: u.urgency, priceUrgencyPlayer: u.playerName };
        })(),
        plannerHref: makePlannerHref(outIds, inIds),
      };
    });

  let verdict: AskTransferPlanBlock["verdict"] =
    report.verdictKind === "balance_budget"
      ? "balance_budget"
      : report.verdictKind === "crisis_chip"
        ? "crisis_chip"
        : report.verdictKind === "keep_squad"
          ? "keep_squad"
          : report.verdictKind === "roll_ft" || report.verdictKind === "avoid_hit"
            ? "roll"
            : report.verdictKind === "take_hit"
              ? "hit_worth_it"
              : "make_move";
  if (hitDisallowed && verdict === "hit_worth_it") {
    verdict = plans.length > 0 ? "make_move" : "roll";
  }

  const recommendedChipCode: "wildcard" | "freehit" | null =
    report.recommendedChipCode === "wildcard" ||
    report.recommendedChipCode === "freehit"
      ? report.recommendedChipCode
      : null;

  const rollTipSerialized = report.rollIntoNextGwTip
    ? {
        nextGw: report.rollIntoNextGwTip.nextGw,
        nextGwFreeTransfers: report.rollIntoNextGwTip.nextGwFreeTransfers,
        moves: report.rollIntoNextGwTip.legs.map(
          (l) => `${l.outPlayer.webName} → ${l.inPlayer.webName}`
        ),
        nextGwHorizonGain: round1(report.rollIntoNextGwTip.nextGwHorizonGain),
        edgeOverActingNow: round1(report.rollIntoNextGwTip.edgeOverActingNow),
        hasDgwTarget: report.rollIntoNextGwTip.hasDgwTarget,
      }
    : null;

  const uiBlock: AskTransferPlanBlock = {
    kind: "transfer_plan",
    gwId,
    horizonGws: report.horizonGwsCount,
    freeTransfers: report.ftRemaining,
    bankTenths: gwState.bankTenths,
    verdict,
    mode: "recommend",
    ...(verdict === "crisis_chip" && recommendedChipCode
      ? {
          recommendedChipCode,
          recommendedChipReason: report.recommendedChipReason ?? null,
          crisisCount: report.crisisCount,
        }
      : {}),
    ...(report.plannedChipContext
      ? { plannedChipContext: report.plannedChipContext }
      : {}),
    ...(rollTipSerialized
      ? {
          rollIntoNextGwTip: {
            nextGw: rollTipSerialized.nextGw,
            nextGwFreeTransfers: rollTipSerialized.nextGwFreeTransfers,
            moves: rollTipSerialized.moves,
            nextGwHorizonGain: rollTipSerialized.nextGwHorizonGain,
            hasDgwTarget: rollTipSerialized.hasDgwTarget,
          },
        }
      : {}),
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
      recommendedChipCode,
      recommendedChipReason: report.recommendedChipReason ?? null,
      collisionStartersCount: report.collisionStartersCount ?? 0,
      allowHitRequested: args.allowHit ?? null,
      ...(args.allowHit === true && verdict === "roll"
        ? { hitVerdictNote: "even_with_hit_allowed_no_minus4_plan_justifies_the_cost" }
        : {}),
      ftRemaining: report.ftRemaining,
      atMaxFreeTransfers: report.ftRemaining >= 5,
      nextGwFtIfRoll: report.nextGwFtIfRoll,
      bank: round1(gwState.bankTenths / 10),
      crisisCount: report.crisisCount,
      plannedChipContext: report.plannedChipContext ?? null,
      rollIntoNextGwTip: rollTipSerialized,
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
      ...(report.chipRebuildPlan
        ? {
            chipRebuildPlan: {
              chip: report.chipRebuildPlan.chip,
              movesCount: report.chipRebuildPlan.movesCount,
              keptCount: report.chipRebuildPlan.keptCount,
              gwXiGain: round1(report.chipRebuildPlan.gwXiNetGain),
              horizonXiGain: round1(report.chipRebuildPlan.horizonXiNetGain),
              horizonGws: report.chipRebuildPlan.horizonGwsCount,
              bankAfter: round1(report.chipRebuildPlan.bankAfterTenths / 10),
              benchCost: round1(report.chipRebuildPlan.benchCostTenths / 10),
              headlineSwaps: report.chipRebuildPlan.moves.slice(0, 6).map((m) => {
                const outName = ctx.playerById.get(m.outId)?.webName ?? String(m.outId);
                const inName = ctx.playerById.get(m.inId)?.webName ?? String(m.inId);
                return `${outName} -> ${inName}`;
              }),
            },
          }
        : {}),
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
      ...(report.squadXray
        ? {
            squadXray: {
              squadIsHealthyToRoll: report.squadXray.squadIsHealthyToRoll,
              urgentCount: report.squadXray.urgentCount,
              sellCandidateCount: report.squadXray.sellCandidateCount,
              sellPriority: report.squadXray.players
                .filter(
                  (r) =>
                    r.verdict === "urgent_sell" ||
                    r.verdict === "sell_candidate" ||
                    r.verdict === "watch"
                )
                .slice(0, 5)
                .map((r) => ({
                  player: r.node.player.webName,
                  team: r.node.player.team.shortName,
                  verdict: r.verdict,
                  levelScore: r.levelScore,
                  reason: r.primaryReason,
                  topReplacement: r.replacements[0]
                    ? `${r.replacements[0].player.webName} (${r.replacements[0].player.team.shortName}, ${r.replacements[0].bucket})`
                    : null,
                })),
              protectedHolds: report.squadXray.players
                .filter((r) => r.protectedFromCasualSell)
                .slice(0, 6)
                .map((r) => `${r.node.player.webName} (${r.primaryReason})`),
            },
          }
        : {}),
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
  const unresolvedPlayers: string[] = [];
  const ambiguousPlayers: Array<{
    query: string;
    candidates: Array<{ id: number; name: string; team: string; pos: number }>;
  }> = [];

  for (const query of (args.players ?? []).slice(0, 4)) {
    const res = resolveSinglePlayerDetailed({
      query,
      dataset: ctx.dataset,
      ownedPlayerIds: ctx.ownedPlayerIds,
      preferOwned: "neutral",
    });
    if (!res.player) {
      unresolvedPlayers.push(String(query));
      continue;
    }
    if (res.ambiguousCandidates.length >= 2) {
      ambiguousPlayers.push({
        query: String(query),
        candidates: res.ambiguousCandidates.map((c) => ({
          id: c.playerId,
          name: c.webName,
          team: c.teamShort,
          pos: c.positionId,
        })),
      });
    }
    if (!seen.has(res.player.id)) {
      seen.add(res.player.id);
      resolved.push(res.player);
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
      ? `${localePath(ctx.locale, "/players")}?compare=${items.map((i) => i.playerId).join(",")}`
      : items.length === 1
        ? `${localePath(ctx.locale, "/players")}?player=${items[0]!.playerId}`
        : null;

  const uiBlock: AskPlayerCompareBlock | null =
    items.length >= 1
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
      ...(unresolvedPlayers.length > 0 ? { unresolvedPlayers } : {}),
      ...(ambiguousPlayers.length > 0 ? { ambiguousPlayers } : {}),
      players: items.map((p) => {
        const rawP = ctx.playerById.get(p.playerId);
        const clubMembers = fullClubsByTeamId.get(p.teamId) ?? [];
        const clubCapBlocked =
          clubMembers.length >= 3 && !ctx.ownedPlayerIds.has(p.playerId);
        return {
          name: p.webName,
          team: p.teamShort,
          pos: p.positionId,
          price: round1(p.priceTenths / 10),
          costChangeSeason: round1((rawP?.costChangeStart ?? 0) / 10),
          ownPct: p.ownershipPct,
          seasonPoints: p.seasonPoints,
          lastGwPoints: rawP?.eventPoints ?? 0,
          last5GwPoints: rawP?.formSpark ?? [],
          form: p.form,
          goals: rawP?.goalsScored ?? 0,
          assists: rawP?.assists ?? 0,
          cleanSheets: rawP?.cleanSheets ?? 0,
          saves: rawP?.saves ?? 0,
          bonus: rawP?.bonus ?? 0,
          bps: rawP?.bps ?? 0,
          minutes: rawP?.minutes ?? 0,
          starts: rawP?.starts ?? 0,
          yellowCards: rawP?.yellowCards ?? 0,
          redCards: rawP?.redCards ?? 0,
          xgTotal: round2(rawP?.expectedGoals ?? 0),
          xaTotal: round2(rawP?.expectedAssists ?? 0),
          xgiTotal: round2(rawP?.expectedGoalInvolvements ?? 0),
          participationTier: rawP?.tacticalProfile?.participationTier ?? "rotation",
          formState: rawP?.tacticalProfile?.formState ?? "steady",
          seasonStartPct: rawP?.tacticalProfile?.seasonStartPct ?? 0,
          avgStartMins: rawP?.tacticalProfile?.avgStartMins ?? 0,
          recent5Starts: rawP?.tacticalProfile?.recent5Starts ?? 0,
          recent5Xg: rawP?.tacticalProfile?.recent5Xg ?? 0,
          recent5Xa: rawP?.tacticalProfile?.recent5Xa ?? 0,
          recent5Goals: rawP?.tacticalProfile?.recent5Goals ?? 0,
          recent5Assists: rawP?.tacticalProfile?.recent5Assists ?? 0,
          seasonXgiDelta: rawP?.tacticalProfile?.seasonXgiDelta ?? 0,
          penaltiesOrder: rawP?.penaltiesOrder ?? null,
          cornersOrder: rawP?.cornersOrder ?? null,
          freekicksOrder: rawP?.freekicksOrder ?? null,
          transfersInGw: rawP?.transfersInEvent ?? 0,
          transfersOutGw: rawP?.transfersOutEvent ?? 0,
          gwXpts: p.gwXpts,
          horizonXpts: p.horizonXpts,
          haulProbPct: Math.round(p.haulProb * 100),
          xgiPer90: p.xgiPer90,
          defconPer90: p.defconPer90,
          rotationRisk: p.rotationRisk,
          status: p.status,
          chanceOfPlaying: p.chanceOfPlaying,
          news: rawP?.news
            ? sanitizeExternalFieldForPrompt(rawP.news, 120)
            : null,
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

// ── Tool 4: Scout Players, Market Leaderboards & Differentials ──────────────

const FACTUAL_LEADERBOARD_SORTS = new Set<AskScoutSortBy>([
  "price_desc",
  "price_asc",
  "total_points",
  "event_points",
  "goals",
  "assists",
  "xgi",
  "ownership_desc",
  "transfers_in",
  "transfers_out",
  "clean_sheets",
  "saves",
  "bonus",
  "cost_change_season",
]);

function normalizeScoutSortBy(raw: unknown): AskScoutSortBy {
  const s = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (s === "value") return "value_per_million";
  const valid: ReadonlySet<string> = new Set<AskScoutSortBy>([
    "gw_xpts",
    "horizon_xpts",
    "haul_prob",
    "form",
    "defcon",
    "differential",
    "value_per_million",
    "price_desc",
    "price_asc",
    "total_points",
    "event_points",
    "goals",
    "assists",
    "xgi",
    "ownership_desc",
    "transfers_in",
    "transfers_out",
    "clean_sheets",
    "saves",
    "bonus",
    "cost_change_season",
  ]);
  return valid.has(s) ? (s as AskScoutSortBy) : "horizon_xpts";
}

async function toolScoutPlayers(
  args: {
    mode?: "recommend" | "leaderboard" | null;
    positionId?: AskPositionId | null;
    maxPriceTenths?: number | null;
    minPriceTenths?: number | null;
    club?: string | number | null;
    teamId?: number | null;
    maxOwnershipPct?: number | null;
    sortBy?: AskScoutSortBy | string;
    horizonGws?: number;
    excludeOwned?: boolean;
    excludeClubCapBlocked?: boolean;
    limit?: number;
  },
  ctx: AskSessionContext
): Promise<AskToolResult> {
  const gwId = ctx.openGwId;
  const horizonGws = Math.max(
    1,
    Math.min(8, Math.trunc(Number(args.horizonGws ?? 5) || 5))
  );
  const sortBy = normalizeScoutSortBy(args.sortBy);
  const isFactualLeaderboard =
    args.mode === "leaderboard" ||
    (args.mode !== "recommend" && FACTUAL_LEADERBOARD_SORTS.has(sortBy));
  const effectiveMode: "recommend" | "leaderboard" = isFactualLeaderboard
    ? "leaderboard"
    : "recommend";

  const limit = Math.max(
    3,
    Math.min(isFactualLeaderboard ? 8 : 6, Math.trunc(Number(args.limit ?? 5) || 5))
  );
  const effectiveMaxOwn =
    args.maxOwnershipPct ?? (sortBy === "differential" ? 10 : null);

  const clubQuery = args.club ?? args.teamId;
  const resolvedClub = resolveClubFromQuery(clubQuery, ctx.dataset);
  if (clubQuery !== undefined && clubQuery !== null && !resolvedClub) {
    return {
      toolName: "scout_players",
      stepKey: "scouting_market",
      uiBlock: null,
      llmData: {
        error: "club_not_found",
        requestedClub: String(clubQuery),
        verified2026Clubs: ctx.dataset.teams.map((t) => t.shortName),
      },
    };
  }
  const effectiveTeamId = resolvedClub?.id ?? null;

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

  // Only exclude 3/3 club-capped players in `recommend` mode (buying targets).
  // In `leaderboard` mode ("most expensive", "top scorers", "most owned"), NEVER delete real leaders!
  const shouldExcludeClubCap =
    !isFactualLeaderboard &&
    (args.excludeClubCapBlocked ??
      (Boolean(ctx.openGwState) && effectiveTeamId === null));

  const baseMatches = ctx.dataset.players.filter((p) => {
    if (isFactualLeaderboard) {
      // Exclude permanently unavailable/loaned-out players with zero season contribution,
      // while KEEPING active & injured stars (e.g. Saka £9.4m status="i") on factual leaderboards!
      if (p.status === "u" && p.totalPoints <= 0 && p.minutes <= 0) return false;
      if (sortBy === "saves" && (p.saves ?? 0) <= 0) return false;
      if (sortBy === "goals" && (p.goalsScored ?? 0) <= 0) return false;
      if (sortBy === "assists" && (p.assists ?? 0) <= 0) return false;
      if (sortBy === "clean_sheets" && (p.cleanSheets ?? 0) <= 0) return false;
      if (sortBy === "cost_change_season" && (p.costChangeStart ?? 0) <= 0) return false;
    } else {
      if (p.status === "i" || p.status === "s" || p.status === "u") return false;
      if (p.chanceOfPlaying !== null && p.chanceOfPlaying < 75) return false;
      if (p.tacticalProfile?.trajectory === "dropped_risk") return false;
      if (
        p.tacticalProfile?.participationTier === "fringe" ||
        p.tacticalProfile?.participationTier === "impact_sub"
      ) {
        return false;
      }
      if (getPlayerGwXpts(p, gwId) <= 0.4 && getPlayerHorizonXpts(p, gwId, horizonGws) <= 2) {
        return false;
      }
    }
    if (args.positionId && p.position.id !== args.positionId) return false;
    if (args.maxPriceTenths && p.nowCost > args.maxPriceTenths) return false;
    if (args.minPriceTenths && p.nowCost < args.minPriceTenths) return false;
    if (effectiveTeamId && p.team.id !== effectiveTeamId) return false;
    if (
      effectiveMaxOwn !== null &&
      (p.selectedByPercent ?? 0) > effectiveMaxOwn
    ) {
      return false;
    }
    if (args.excludeOwned && ctx.ownedPlayerIds.has(p.id)) return false;
    return true;
  });

  const scoreForSort = (p: PlannerPlayer): number => {
    const gwXp = getPlayerGwXpts(p, gwId);
    const hXp = getPlayerHorizonXpts(p, gwId, horizonGws);
    const own = p.selectedByPercent ?? 0;
    switch (sortBy) {
      case "price_desc":
        return p.nowCost;
      case "price_asc":
        return -p.nowCost;
      case "total_points":
        return p.totalPoints;
      case "event_points":
        return p.eventPoints ?? 0;
      case "goals":
        return p.goalsScored ?? 0;
      case "assists":
        return p.assists ?? 0;
      case "xgi":
        return p.expectedGoalInvolvements ?? 0;
      case "ownership_desc":
        return own;
      case "transfers_in":
        return p.transfersInEvent ?? 0;
      case "transfers_out":
        return p.transfersOutEvent ?? 0;
      case "clean_sheets":
        return p.cleanSheets ?? 0;
      case "saves":
        return p.saves ?? 0;
      case "bonus":
        return p.bonus ?? 0;
      case "cost_change_season":
        return p.costChangeStart ?? 0;
      case "gw_xpts":
        return gwXp;
      case "haul_prob":
        return getPlayerGwHaulProb(p, gwId) * 10 + gwXp * 0.25;
      case "form":
        return (p.form ?? 0) + hXp * 0.1;
      case "defcon":
        return (p.tacticalProfile?.calibratedDefcon90 ?? 0) + hXp * 0.2;
      case "differential":
        // Pure xPts 6.0 horizon projection: ownership is a clean tier filter (never an artificial
        // -12% score penalty), and consistency/minutes/set-piece skill are already calibrated inside hXp.
        return hXp;
      case "value_per_million":
      case "value":
        return hXp / Math.max(40, p.nowCost);
      case "horizon_xpts":
      default:
        return hXp;
    }
  };

  const compareScoutCandidates = (a: PlannerPlayer, b: PlannerPlayer): number => {
    const scoreDiff = scoreForSort(b) - scoreForSort(a);
    if (sortBy === "differential" && Math.abs(scoreDiff) < 0.05) {
      const consDiff =
        (b.tacticalProfile?.threatConsistency ?? 0) -
        (a.tacticalProfile?.threatConsistency ?? 0);
      if (Math.abs(consDiff) >= 0.02) return consDiff;
      const gwDiff = getPlayerGwXpts(b, gwId) - getPlayerGwXpts(a, gwId);
      if (Math.abs(gwDiff) >= 0.05) return gwDiff;
      const haulDiff =
        getPlayerGwHaulProb(b, gwId) - getPlayerGwHaulProb(a, gwId);
      if (Math.abs(haulDiff) >= 0.01) return haulDiff;
      return b.totalPoints - a.totalPoints;
    }
    return (
      scoreDiff ||
      b.totalPoints - a.totalPoints ||
      (b.selectedByPercent ?? 0) - (a.selectedByPercent ?? 0)
    );
  };

  baseMatches.sort(compareScoutCandidates);

  // For league-wide differential scouting, separate proven low-owned regulars with clean schedules
  // from speculative punts / rotation risks / schedule traps, gracefully backfilling only when narrow
  // user filters leave fewer than `limit` proven candidates.
  let prioritizedMatches = baseMatches;
  if (!isFactualLeaderboard && sortBy === "differential") {
    const proven: PlannerPlayer[] = [];
    const fallback: PlannerPlayer[] = [];
    for (const p of baseMatches) {
      if (!args.positionId && p.position.id === 1) {
        fallback.push(p);
        continue;
      }
      const tp = p.tacticalProfile;
      const isScheduleTrap = isIncomingScheduleTrap({
        player: p,
        gw: gwId,
        isFreeHit: false,
        teamFixtures: ctx.dataset.teamFixtures,
        clubHealthByTeamId: ctx.dataset.clubHealthByTeamId,
        plannedChipsByGw: ctx.plannedChipsByGw,
      });
      const isProvenDiff =
        tp?.participationTier !== "rotation" &&
        tp?.marketRole !== "punt" &&
        !isScheduleTrap;
      if (isProvenDiff) {
        proven.push(p);
      } else {
        fallback.push(p);
      }
    }
    prioritizedMatches =
      proven.length >= limit ? proven : [...proven, ...fallback];
  }

  const excludedByClubCap: Array<{
    name: string;
    team: string;
    price: number;
    horizonXpts: number;
    existingClubPlayers: string[];
  }> = [];

  const filtered = shouldExcludeClubCap
    ? prioritizedMatches.filter((p) => {
        const clubMembers = scoutFullClubs.get(p.team.id);
        if (clubMembers && clubMembers.length >= 3 && !ctx.ownedPlayerIds.has(p.id)) {
          if (excludedByClubCap.length < 3) {
            excludedByClubCap.push({
              name: p.webName,
              team: p.team.shortName,
              price: round1(p.nowCost / 10),
              horizonXpts: round1(getPlayerHorizonXpts(p, gwId, horizonGws)),
              existingClubPlayers: clubMembers,
            });
          }
          return false;
        }
        return true;
      })
    : prioritizedMatches;

  let picked: PlannerPlayer[];
  if (!isFactualLeaderboard && effectiveTeamId === null && limit >= 4) {
    // Prevent 3+ players from the same club (or 3+ defenders on mixed differential lists)
    // from crowding out balanced league-wide recommendations.
    const clubSeen = new Map<number, number>();
    let defSeen = 0;
    const capDefenders = sortBy === "differential" && !args.positionId;
    const diversified: PlannerPlayer[] = [];
    const overflow: PlannerPlayer[] = [];
    for (const p of filtered) {
      const c = clubSeen.get(p.team.id) ?? 0;
      const defBlocked = capDefenders && p.position.id === 2 && defSeen >= 2;
      if (c < 2 && !defBlocked && diversified.length < limit) {
        clubSeen.set(p.team.id, c + 1);
        if (p.position.id === 2) defSeen += 1;
        diversified.push(p);
      } else {
        overflow.push(p);
      }
    }
    picked =
      diversified.length >= limit
        ? diversified
        : [...diversified, ...overflow].slice(0, limit);
  } else {
    picked = filtered.slice(0, limit);
  }

  // When scouting strict <=10% true differentials, surface the top 1..2 emerging-template picks
  // sitting in 10%..15% so the Doctor stays transparently aware of the broader FPL market.
  const risingTemplateWatch: Array<{
    name: string;
    team: string;
    price: number;
    ownPct: number;
    horizonXpts: number;
    marketRole: string;
  }> = [];
  if (
    !isFactualLeaderboard &&
    sortBy === "differential" &&
    effectiveMaxOwn !== null &&
    effectiveMaxOwn <= 10 &&
    effectiveTeamId === null
  ) {
    const midOwnPool = ctx.dataset.players
      .filter((p) => {
        const own = p.selectedByPercent ?? 0;
        if (own <= effectiveMaxOwn || own > 15) return false;
        if (p.status === "i" || p.status === "s" || p.status === "u") return false;
        if (p.chanceOfPlaying !== null && p.chanceOfPlaying < 75) return false;
        if (!args.positionId && p.position.id === 1) return false;
        if (args.positionId && p.position.id !== args.positionId) return false;
        if (args.maxPriceTenths && p.nowCost > args.maxPriceTenths) return false;
        if (args.minPriceTenths && p.nowCost < args.minPriceTenths) return false;
        if (args.excludeOwned && ctx.ownedPlayerIds.has(p.id)) return false;
        if (shouldExcludeClubCap) {
          const members = scoutFullClubs.get(p.team.id);
          if (members && members.length >= 3 && !ctx.ownedPlayerIds.has(p.id)) {
            return false;
          }
        }
        const tp = p.tacticalProfile;
        if (
          tp?.trajectory === "dropped_risk" ||
          tp?.participationTier === "fringe" ||
          tp?.participationTier === "impact_sub" ||
          tp?.participationTier === "rotation"
        ) {
          return false;
        }
        return true;
      })
      .sort(compareScoutCandidates)
      .slice(0, 2);

    for (const mp of midOwnPool) {
      risingTemplateWatch.push({
        name: mp.webName,
        team: mp.team.shortName,
        price: round1(mp.nowCost / 10),
        ownPct: round1(mp.selectedByPercent ?? 0),
        horizonXpts: round1(getPlayerHorizonXpts(mp, gwId, horizonGws)),
        marketRole: mp.tacticalProfile?.marketRole ?? "rising_template",
      });
    }
  }

  const items: AskScoutPlayerItem[] = picked.map((p) => {
    const clubMembers = scoutFullClubs.get(p.team.id) ?? [];
    const clubCapBlocked =
      !isFactualLeaderboard &&
      clubMembers.length >= 3 &&
      !ctx.ownedPlayerIds.has(p.id);
    return {
      ...toPlayerStub(p),
      gwXpts: round1(getPlayerGwXpts(p, gwId)),
      horizonXpts: round1(getPlayerHorizonXpts(p, gwId, horizonGws)),
      haulProb: round2(getPlayerGwHaulProb(p, gwId)),
      form: round1(p.form ?? 0),
      defconPer90: round1(p.tacticalProfile?.calibratedDefcon90 ?? 0),
      tacticalTags: extractTacticalTags(p),
      ...(clubCapBlocked ? { clubCapBlocked: true } : {}),
      nextFixtures: buildNextFixtures(ctx.dataset, p.team.id, gwId, 3),
      goals: p.goalsScored ?? 0,
      assists: p.assists ?? 0,
      cleanSheets: p.cleanSheets ?? 0,
      saves: p.saves ?? 0,
      bonus: p.bonus ?? 0,
      eventPoints: p.eventPoints ?? 0,
      xgi: round2(p.expectedGoalInvolvements ?? 0),
      transfersInEvent: p.transfersInEvent ?? 0,
      transfersOutEvent: p.transfersOutEvent ?? 0,
      costChangeStart: p.costChangeStart ?? 0,
      minutes: p.minutes,
      penaltiesOrder: p.penaltiesOrder ?? null,
    };
  });

  const uiBlock: AskScoutListBlock | null =
    items.length > 0
      ? {
          kind: "scout_list",
          gwId,
          horizonGws,
          sortBy,
          mode: effectiveMode,
          positionId: args.positionId ?? null,
          maxPriceTenths: args.maxPriceTenths ?? null,
          minPriceTenths: args.minPriceTenths ?? null,
          clubShort: resolvedClub?.shortName ?? null,
          players: items,
        }
      : null;

  return {
    toolName: "scout_players",
    stepKey: "scouting_market",
    uiBlock,
    llmData: {
      gwId,
      horizonGws,
      mode: effectiveMode,
      sortBy,
      club: resolvedClub?.shortName ?? null,
      positionId: args.positionId ?? null,
      minPrice: args.minPriceTenths ? round1(args.minPriceTenths / 10) : null,
      maxPrice: args.maxPriceTenths ? round1(args.maxPriceTenths / 10) : null,
      maxOwnershipPct: effectiveMaxOwn,
      ...(excludedByClubCap.length > 0 ? { excludedByClubCap } : {}),
      ...(risingTemplateWatch.length > 0 ? { risingTemplateWatch } : {}),
      players: items.map((p) => {
        const clubMembers = scoutFullClubs.get(p.teamId) ?? [];
        const clubCapBlocked =
          clubMembers.length >= 3 && !ctx.ownedPlayerIds.has(p.playerId);
        const rawPlayer = ctx.playerById.get(p.playerId);
        return {
          name: p.webName,
          team: p.teamShort,
          pos: p.positionId,
          price: round1(p.priceTenths / 10),
          costChangeSeason: round1((p.costChangeStart ?? 0) / 10),
          ownPct: p.ownershipPct,
          seasonPoints: p.seasonPoints,
          lastGwPoints: p.eventPoints ?? 0,
          goals: p.goals ?? 0,
          assists: p.assists ?? 0,
          cleanSheets: p.cleanSheets ?? 0,
          saves: p.saves ?? 0,
          bonus: p.bonus ?? 0,
          xgi: p.xgi ?? 0,
          minutes: p.minutes ?? 0,
          starts: rawPlayer?.starts ?? 0,
          participationTier:
            rawPlayer?.tacticalProfile?.participationTier ?? "rotation",
          formState: rawPlayer?.tacticalProfile?.formState ?? "steady",
          threatConsistency:
            rawPlayer?.tacticalProfile?.threatConsistency ?? 0.4,
          marketRole:
            rawPlayer?.tacticalProfile?.marketRole ?? "differential",
          recent5Xg: rawPlayer?.tacticalProfile?.recent5Xg ?? 0,
          recent5Goals: rawPlayer?.tacticalProfile?.recent5Goals ?? 0,
          transfersInGw: p.transfersInEvent ?? 0,
          transfersOutGw: p.transfersOutEvent ?? 0,
          status: p.status,
          chanceOfPlaying: p.chanceOfPlaying,
          gwXpts: p.gwXpts,
          horizonXpts: p.horizonXpts,
          valuePerMillion: round2(p.horizonXpts / Math.max(4, p.priceTenths / 10)),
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
  const requestedGw =
    typeof args.gwId === "number" && args.gwId >= 1 && args.gwId <= 38
      ? Math.trunc(args.gwId)
      : ctx.openGwId;
  const gwId = requestedGw < ctx.openGwId ? ctx.openGwId : requestedGw;
  const gwState = ctx.horizonMap?.get(gwId) ?? ctx.openGwState;

  if (!gwState || !ctx.managerSeed) {
    if (ctx.managerLoadError) {
      return {
        toolName: "get_team_audit_and_best_xi",
        stepKey: "auditing_lineup",
        uiBlock: null,
        llmData: {
          fplApiUnavailable: true,
          managerLoadError: ctx.managerLoadError,
          gwId,
        },
      };
    }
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
    ctx.dataset.teamFixtures,
    ctx.dataset.clubHealthByTeamId
  );

  const starterIdSet = new Set(optimal.starterIds);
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

  // 100% Parity with Team Planner Auto-Pick: `optimizeLineupForSquad` already scores
  // Captain via shared `scoreNormalCaptainMetrics` (EO Shield) and Vice-Captain via
  // shared `scoreSquadCaptainMerit` on the optimal XI.
  const captain =
    (optimal.captainId ? ctx.playerById.get(optimal.captainId) : null) ??
    starterPlayers[0]!;
  const vice =
    (optimal.viceCaptainId && optimal.viceCaptainId !== captain.id
      ? ctx.playerById.get(optimal.viceCaptainId)
      : null) ??
    starterPlayers.find((p) => p.id !== captain.id) ??
    captain;

  const starterItems: AskLineupStarterItem[] = [...starterPlayers]
    .sort(
      (a, b) =>
        a.position.id - b.position.id ||
        getPlayerGwXpts(b, gwId) - getPlayerGwXpts(a, gwId)
    )
    .map((p) => {
      const fxs = ctx.dataset.teamFixtures[p.team.id]?.[gwId] ?? [];
      const firstFix = fxs[0];
      return {
        ...toPlayerStub(p),
        gwXpts: round1(getPlayerGwXpts(p, gwId)),
        opponentShort: firstFix?.opponentShort ?? "BGW",
        isHome: firstFix?.isHome ?? true,
        fdr: clampFdr(firstFix?.difficulty ?? 5),
        isDoubleGw: fxs.length > 1,
      };
    });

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
    const isStarter = starterIdSet.has(p.id);
    const inj = injuryById.get(p.id);
    const localizedNews =
      (ctx.locale === "ar" ? inj?.newsAr : inj?.news) ??
      inj?.news ??
      p.news ??
      p.status;

    if (p.status === "i" || p.status === "s" || p.status === "u") {
      alerts.push({
        severity: isStarter ? "danger" : "warn",
        code: isStarter ? "injured_starter" : "injured_bench",
        playerId: p.id,
        playerName: p.webName,
        detailValue: localizedNews,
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

  const alertRank = (code: AskLineupAlert["code"]): number => {
    switch (code) {
      case "injured_starter":
        return 1;
      case "doubtful_starter":
        return 2;
      case "price_drop_risk":
        return 3;
      case "yellow_tightrope":
        return 4;
      case "injured_bench":
        return 5;
      case "rotation_risk":
        return 6;
      case "idle_bank":
        return 7;
    }
  };
  alerts.sort((a, b) => alertRank(a.code) - alertRank(b.code));

  const uiBlock: AskLineupAuditBlock = {
    kind: "lineup_audit",
    gwId,
    expertRatingPct: round1(gwState.expertRating),
    formation,
    projectedXiXpts,
    captain: toPlayerStub(captain),
    vice: toPlayerStub(vice),
    starters: starterItems,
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

function summarizeUpcomingSpecialGws(
  dataset: PlannerDataset,
  startGw: number
): {
  upcomingDgws: Array<{ gw: number; clubs: string[] }>;
  upcomingBgws: Array<{ gw: number; clubs: string[] }>;
} {
  const upcomingDgws: Array<{ gw: number; clubs: string[] }> = [];
  const upcomingBgws: Array<{ gw: number; clubs: string[] }> = [];
  const teamShortById = new Map(dataset.teams.map((t) => [t.id, t.shortName]));

  for (let gw = startGw; gw <= FPL_FINAL_GW; gw++) {
    const dgwClubs: string[] = [];
    const bgwClubs: string[] = [];
    for (const team of dataset.teams) {
      const fxs = dataset.teamFixtures[team.id]?.[gw] ?? [];
      if (fxs.length >= 2) dgwClubs.push(teamShortById.get(team.id) ?? team.shortName);
      else if (fxs.length === 0) bgwClubs.push(teamShortById.get(team.id) ?? team.shortName);
    }
    if (dgwClubs.length > 0) upcomingDgws.push({ gw, clubs: dgwClubs });
    if (bgwClubs.length > 0) upcomingBgws.push({ gw, clubs: bgwClubs });
  }
  return {
    upcomingDgws: upcomingDgws.slice(0, 6),
    upcomingBgws: upcomingBgws.slice(0, 6),
  };
}

async function toolGetChipStrategy(
  args: { chip?: AskChipCode | null },
  ctx: AskSessionContext
): Promise<AskToolResult> {
  const gwId = ctx.openGwId;
  const specialGws = summarizeUpcomingSpecialGws(ctx.dataset, gwId);

  if (!ctx.horizonMap || !ctx.openGwState) {
    if (ctx.managerLoadError) {
      return {
        toolName: "get_chip_strategy",
        stepKey: "evaluating_chips",
        uiBlock: null,
        llmData: {
          fplApiUnavailable: true,
          managerLoadError: ctx.managerLoadError,
          currentGwId: gwId,
          requestedChip: args.chip ?? null,
          half1ExpiryGw: gwId <= 19 ? 19 : null,
          ...specialGws,
        },
      };
    }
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
        half1ExpiryGw: gwId <= 19 ? 19 : null,
        gwsLeftInHalf1: gwId <= 19 ? 19 - gwId + 1 : 0,
        ...specialGws,
      },
    };
  }

  const radar = computeChipWindowRadar(
    ctx.horizonMap,
    gwId,
    ctx.dataset.optimalXiXptsByGw,
    ctx.dataset.teamFixtures,
    ctx.dataset.clubHealthByTeamId,
    ctx.dataset.projectedSchedule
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
    const isAvailableInCurrentHalf =
      avail?.status === "available" ||
      avail?.status === "active" ||
      avail?.status === "used_plan";
    // Mirror Team Planner Chip Radar 100%: when a Half-1 chip is already `used_official`
    // during GW 1..19, surface the Half-2 window (`tip.half === 2`) instead of marking it dead!
    const usedInHalf1 = Boolean(
      gwId <= 19 && avail?.status === "used_official" && tip?.half === 2
    );
    const isAvailable = isAvailableInCurrentHalf || usedInHalf1;

    let status: AskChipWindowItem["status"] = "hold";
    if (tip?.scheduled) {
      status = "scheduled";
    } else if (!isAvailable) {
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
      available: isAvailable || Boolean(tip?.scheduled),
      recommendedGw: tip?.gameweekId ?? null,
      score: tip ? round1(tip.gainPts) : 0,
      status,
      blockedReason: tip?.blockedReason ?? null,
      highlightPlayerName: tip?.playerWebName ?? null,
      highlightGainPts: tip ? round1(tip.gainPts) : null,
      half: tip?.half ?? (gwId <= 19 ? 1 : 2),
      usedInHalf1,
      isDgwChip: Boolean(tip?.isDgwChip),
      fixtureLabel: tip?.fixtureLabel ?? null,
      wcReason: tip?.wcReason ?? null,
      dgwTargetGw: tip?.dgwTargetGw ?? null,
      horizonEndGw: tip?.horizonEndGw ?? null,
      crisisCount: tip?.crisisCount ?? null,
      fhReason: tip?.fhReason ?? null,
      dgwTeamsCount: tip?.dgwTeamsCount ?? null,
      hardOrBlankCount: tip?.hardOrBlankCount ?? null,
      playingBenchCount: tip?.playingBenchCount ?? null,
      nonPlayingBenchCount: tip?.nonPlayingBenchCount ?? null,
      requiresPrecedingWc: Boolean(tip?.requiresPrecedingWc),
    };
  });

  const uiBlock: AskChipStrategyBlock = {
    kind: "chip_strategy",
    currentGwId: gwId,
    chips,
    ...(radar.projectedAdvisories && radar.projectedAdvisories.length > 0
      ? { projectedAdvisories: radar.projectedAdvisories }
      : {}),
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
      projectedAdvisories: radar.projectedAdvisories ?? [],
      bestBenchBoostGw: radar.bestBenchBoostGw,
      bestTripleCaptainGw: radar.bestTripleCaptainGw
        ? {
            gw: radar.bestTripleCaptainGw.gameweekId,
            player: radar.bestTripleCaptainGw.player.webName,
            fixture: radar.tips.find((t) => t.code === "3xc")?.fixtureLabel ?? null,
            extraGain: round1(radar.bestTripleCaptainGw.extraTcGain),
          }
        : null,
      ...specialGws,
      chips,
    },
  };
}

// ── Tool 7: Price Change Outlook & 50% Profit Shield ────────────────────────

async function toolGetPriceChangeOutlook(
  args: {
    players?: Array<string | number>;
    scope?: "my_squad" | "top_movers";
    direction?: "risers" | "fallers" | "both";
  },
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
  const unresolvedPlayers: string[] = [];
  for (const q of args.players ?? []) {
    const res = resolveSinglePlayerDetailed({
      query: q,
      dataset: ctx.dataset,
      ownedPlayerIds: ctx.ownedPlayerIds,
      preferOwned: "neutral",
    });
    if (res.player) {
      if (!requestedIds.includes(res.player.id)) requestedIds.push(res.player.id);
    } else {
      unresolvedPlayers.push(String(q));
    }
  }

  const toMoverItem = (
    item: (typeof board.players)[number]
  ): AskPriceMoverItem | null => {
    const p = ctx.playerById.get(item.id);
    if (!p) return null;
    const sh = shieldByPlayerId.get(item.id);
    return {
      ...toPlayerStub(p),
      progressPct: round1(item.priceChangePercent),
      tonightLikelihood: item.tonightLikelihood,
      direction:
        item.priceChangePercent > 0
          ? "rise"
          : item.priceChangePercent < 0
            ? "fall"
            : "stable",
      shieldStatus:
        sh?.shieldStatus === "danger_drop" ||
        sh?.shieldStatus === "profit_unlock" ||
        sh?.shieldStatus === "locked"
          ? sh.shieldStatus
          : sh?.shieldStatus === "cushion_safe"
            ? "safe_buffer"
            : null,
      sellingPriceTenths: sh?.sellingPrice ?? null,
    };
  };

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

  const squadMoversRaw =
    shieldRes && shieldRes.ok
      ? shieldRes.shield.players
          .map((s) => ({ shield: s, price: priceById.get(s.playerId) }))
          .filter(
            (x): x is { shield: typeof x.shield; price: NonNullable<typeof x.price> } => {
              if (!x.price) return false;
              if (
                x.shield.shieldStatus === "danger_drop" ||
                x.shield.shieldStatus === "profit_unlock"
              ) {
                return true;
              }
              return (
                x.shield.shieldStatus === "cushion_safe" &&
                (x.price.tonightLikelihood <= -2 ||
                  x.price.priceChangePercent <= -65)
              );
            }
          )
          .sort((a, b) => {
            const rankStatus = (st: string) =>
              st === "danger_drop" ? 0 : st === "profit_unlock" ? 1 : 2;
            return (
              rankStatus(a.shield.shieldStatus) -
                rankStatus(b.shield.shieldStatus) ||
              Math.abs(b.price.priceChangePercent) -
                Math.abs(a.price.priceChangePercent)
            );
          })
      : [];

  const squadAtRisk = squadMoversRaw.map(({ shield: s, price: pr }) => ({
    playerId: pr.id,
    name: pr.webName,
    team: pr.teamShort,
    currentPriceTenths: pr.nowCost,
    sellingPriceTenths: s.sellingPrice,
    shieldStatus: s.shieldStatus,
    progressPct: round1(pr.priceChangePercent),
    tonightLikelihood: pr.tonightLikelihood,
    dropCushionTenths: s.dropCushionTenths,
    sellingDeltaIfDropsOne: s.sellingDeltaIfDropsOne,
  }));

  // Emit dedicated PriceOutlookCard matching the exact user intent (players / my_squad / risers / fallers / both)
  const riserItems = topRisers
    .map(toMoverItem)
    .filter((x): x is AskPriceMoverItem => Boolean(x));
  const fallerItems = topFallers
    .map(toMoverItem)
    .filter((x): x is AskPriceMoverItem => Boolean(x));

  let blockScope: AskPriceOutlookBlock["scope"] = "both";
  let focusPlayers: AskPriceMoverItem[] = [];

  if (requestedIds.length > 0) {
    blockScope = "players";
    focusPlayers = requestedIds
      .map((id) => priceById.get(id))
      .filter((p): p is NonNullable<typeof p> => Boolean(p))
      .map(toMoverItem)
      .filter((x): x is AskPriceMoverItem => Boolean(x));
  } else if (args.scope === "my_squad") {
    blockScope = "my_squad";
    focusPlayers = squadMoversRaw
      .map((x) => toMoverItem(x.price))
      .filter((x): x is AskPriceMoverItem => Boolean(x))
      .slice(0, 6);
  } else if (args.direction === "risers") {
    blockScope = "risers";
  } else if (args.direction === "fallers") {
    blockScope = "fallers";
  }

  const squadSafeTonight =
    args.scope === "my_squad" &&
    requestedIds.length === 0 &&
    focusPlayers.length === 0;

  if (squadSafeTonight) {
    blockScope = "both";
  }

  const hasBlockContent =
    focusPlayers.length > 0 ||
    (blockScope !== "players" &&
      (riserItems.length > 0 || fallerItems.length > 0));

  const uiBlock: AskPriceOutlookBlock | null = hasBlockContent
    ? {
        kind: "price_outlook",
        scope: blockScope,
        nextDeadlineIso: board.nextDeadlineIso,
        risers: blockScope === "fallers" ? [] : riserItems.slice(0, 4),
        fallers: blockScope === "risers" ? [] : fallerItems.slice(0, 4),
        focusPlayers,
        pricesHref: localePath(ctx.locale, "/price-changes"),
      }
    : null;

  return {
    toolName: "get_price_change_outlook",
    stepKey: "checking_prices",
    uiBlock,
    llmData: {
      nextPriceDeadlineIso: board.nextDeadlineIso,
      likelyRisersTonight: board.summary.likelyRisersTonight,
      likelyFallersTonight: board.summary.likelyFallersTonight,
      squadSafeTonight,
      ...(unresolvedPlayers.length > 0 ? { unresolvedPlayers } : {}),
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
  args: { club?: string | number | null; teamId?: number | null; horizonGws?: number; mode?: FdrMode },
  ctx: AskSessionContext
): Promise<AskToolResult> {
  const mode: FdrMode =
    args.mode === "attack" || args.mode === "defence" ? args.mode : "overall";
  const horizonCount = Math.max(
    3,
    Math.min(10, Math.trunc(Number(args.horizonGws ?? 5) || 5))
  );

  const clubQuery = args.club ?? args.teamId;
  const resolvedClub = resolveClubFromQuery(clubQuery, ctx.dataset);
  if (clubQuery !== undefined && clubQuery !== null && !resolvedClub) {
    return {
      toolName: "get_fixtures_and_fdr",
      stepKey: "checking_fixtures",
      uiBlock: null,
      llmData: {
        error: "club_not_found",
        requestedClub: String(clubQuery),
        verified2026Clubs: ctx.dataset.teams.map((t) => t.shortName),
      },
    };
  }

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

  const targetRow = resolvedClub
    ? rows.find((r) => r.team.id === resolvedClub.id) ?? null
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

// ── Tool 8B: Premier League Table, Attack/Defence & Set-Piece Takers ────────

async function toolGetLeagueAndClubIntel(
  args: {
    mode?: "standings" | "attack_defense" | "set_pieces";
    club?: string | number | null;
    limit?: number;
  },
  ctx: AskSessionContext
): Promise<AskToolResult> {
  const mode: AskLeagueIntelBlock["mode"] =
    args.mode === "attack_defense" || args.mode === "set_pieces"
      ? args.mode
      : "standings";

  const resolvedClub = resolveClubFromQuery(args.club, ctx.dataset);
  if (args.club !== undefined && args.club !== null && !resolvedClub) {
    return {
      toolName: "get_league_and_club_intel",
      stepKey: "checking_league_intel",
      uiBlock: null,
      llmData: {
        error: "club_not_found",
        requestedClub: String(args.club),
        verified2026Clubs: ctx.dataset.teams.map((t) => t.shortName),
      },
    };
  }

  const healthMap = ctx.dataset.clubHealthByTeamId ?? {};
  const allClubRows: AskLeagueClubRow[] = ctx.dataset.teams
    .map((team) => {
      const h = healthMap[team.id];
      return {
        teamId: team.id,
        teamCode: team.code,
        teamShort: team.shortName,
        teamName: team.name,
        leagueRank: h?.leagueRank ?? 20,
        played: h?.played ?? 0,
        points: h?.seasonPoints ?? 0,
        recent5Gf: h?.recent5Gf ?? 0,
        recent5Ga: h?.recent5Ga ?? 0,
        attackStrengthRatio: round2(h?.attackStrengthRatio ?? 1),
        defenceLeakinessRatio: round2(h?.defenceLeakinessRatio ?? 1),
      };
    })
    .sort((a, b) => a.leagueRank - b.leagueRank || b.points - a.points);

  if (mode === "set_pieces") {
    const targetTeams = resolvedClub
      ? [resolvedClub]
      : ctx.dataset.teams
          .slice()
          .sort(
            (a, b) =>
              (healthMap[a.id]?.leagueRank ?? 20) -
              (healthMap[b.id]?.leagueRank ?? 20)
          );

    const buildClubSetPieces = (
      team: (typeof ctx.dataset.teams)[number]
    ): AskClubSetPieceEntry => {
      const roster = ctx.dataset.players.filter(
        (p) => p.team.id === team.id && p.status !== "u"
      );
      const sortByOrder = (
        key: "penaltiesOrder" | "cornersOrder" | "freekicksOrder"
      ) =>
        roster
          .filter((p) => typeof p[key] === "number" && (p[key] ?? 0) > 0)
          .sort(
            (a, b) =>
              (a[key] ?? 99) - (b[key] ?? 99) ||
              b.minutes - a.minutes ||
              b.totalPoints - a.totalPoints
          );

      return {
        teamShort: team.shortName,
        teamCode: team.code,
        penalties: sortByOrder("penaltiesOrder")
          .slice(0, 3)
          .map((p) => ({
            playerId: p.id,
            webName: p.webName,
            order: p.penaltiesOrder!,
            status: p.status,
          })),
        corners: sortByOrder("cornersOrder")
          .slice(0, 2)
          .map((p) => ({
            playerId: p.id,
            webName: p.webName,
            order: p.cornersOrder!,
          })),
        freekicks: sortByOrder("freekicksOrder")
          .slice(0, 2)
          .map((p) => ({
            playerId: p.id,
            webName: p.webName,
            order: p.freekicksOrder!,
          })),
      };
    };

    const allEntries = targetTeams.map(buildClubSetPieces);
    const cardEntries = resolvedClub ? allEntries : allEntries.slice(0, 6);

    const uiBlock: AskLeagueIntelBlock | null =
      cardEntries.length > 0
        ? {
            kind: "league_intel",
            mode: "set_pieces",
            focusClubShort: resolvedClub?.shortName ?? null,
            clubs: [],
            setPieces: cardEntries,
          }
        : null;

    return {
      toolName: "get_league_and_club_intel",
      stepKey: "checking_league_intel",
      uiBlock,
      llmData: {
        mode: "set_pieces",
        focusClub: resolvedClub?.shortName ?? null,
        clubs: allEntries.map((e) => ({
          club: e.teamShort,
          penalties: e.penalties.map((p) =>
            p.status !== "a" ? `#${p.order} ${p.webName} (${p.status})` : `#${p.order} ${p.webName}`
          ),
          corners: e.corners.map((p) => `#${p.order} ${p.webName}`),
          freekicks: e.freekicks.map((p) => `#${p.order} ${p.webName}`),
        })),
      },
    };
  }

  if (mode === "attack_defense") {
    const strongestAttack = [...allClubRows]
      .sort((a, b) => b.attackStrengthRatio - a.attackStrengthRatio || b.recent5Gf - a.recent5Gf)
      .slice(0, 5);
    const weakestAttack = [...allClubRows]
      .sort((a, b) => a.attackStrengthRatio - b.attackStrengthRatio || a.recent5Gf - b.recent5Gf)
      .slice(0, 5);
    const strongestDefence = [...allClubRows]
      .sort((a, b) => a.defenceLeakinessRatio - b.defenceLeakinessRatio || a.recent5Ga - b.recent5Ga)
      .slice(0, 5);
    const leakiestDefence = [...allClubRows]
      .sort((a, b) => b.defenceLeakinessRatio - a.defenceLeakinessRatio || b.recent5Ga - a.recent5Ga)
      .slice(0, 5);

    const focusRow = resolvedClub
      ? allClubRows.find((r) => r.teamId === resolvedClub.id) ?? null
      : null;

    const cardClubs = focusRow ? [focusRow] : strongestAttack.slice(0, 5);
    const uiBlock: AskLeagueIntelBlock | null =
      cardClubs.length > 0
        ? {
            kind: "league_intel",
            mode: "attack_defense",
            focusClubShort: resolvedClub?.shortName ?? null,
            clubs: cardClubs,
            setPieces: [],
          }
        : null;

    return {
      toolName: "get_league_and_club_intel",
      stepKey: "checking_league_intel",
      uiBlock,
      llmData: {
        mode: "attack_defense",
        focusClub: focusRow,
        strongestAttack: strongestAttack.map((c) => ({
          club: c.teamShort,
          rank: c.leagueRank,
          attackRatio: c.attackStrengthRatio,
          last5Gf: c.recent5Gf,
        })),
        weakestAttack: weakestAttack.map((c) => ({
          club: c.teamShort,
          rank: c.leagueRank,
          attackRatio: c.attackStrengthRatio,
          last5Gf: c.recent5Gf,
        })),
        strongestDefence: strongestDefence.map((c) => ({
          club: c.teamShort,
          rank: c.leagueRank,
          leakinessRatio: c.defenceLeakinessRatio,
          last5Ga: c.recent5Ga,
        })),
        leakiestDefence: leakiestDefence.map((c) => ({
          club: c.teamShort,
          rank: c.leagueRank,
          leakinessRatio: c.defenceLeakinessRatio,
          last5Ga: c.recent5Ga,
        })),
      },
    };
  }

  // Standings mode
  const limit = Math.max(5, Math.min(20, Math.trunc(Number(args.limit ?? 6) || 6)));
  const focusIdx = resolvedClub
    ? allClubRows.findIndex((r) => r.teamId === resolvedClub.id)
    : -1;
  const cardClubs =
    focusIdx >= 0
      ? allClubRows.slice(
          Math.max(0, focusIdx - 2),
          Math.min(allClubRows.length, focusIdx + 3)
        )
      : allClubRows.slice(0, Math.min(6, limit));

  const uiBlock: AskLeagueIntelBlock | null =
    cardClubs.length > 0
      ? {
          kind: "league_intel",
          mode: "standings",
          focusClubShort: resolvedClub?.shortName ?? null,
          clubs: cardClubs,
          setPieces: [],
        }
      : null;

  return {
    toolName: "get_league_and_club_intel",
    stepKey: "checking_league_intel",
    uiBlock,
    llmData: {
      mode: "standings",
      focusClub: focusIdx >= 0 ? allClubRows[focusIdx] : null,
      table: allClubRows.map((c) => {
        const h = healthMap[c.teamId];
        return {
          rank: c.leagueRank,
          club: c.teamShort,
          name: c.teamName,
          played: c.played,
          pts: c.points,
          seasonGf: h?.seasonGf ?? 0,
          seasonGa: h?.seasonGa ?? 0,
          cleanSheets: h?.cleanSheets ?? 0,
          no2PlusStreak: h?.no2PlusStreak ?? 0,
          defTrend: h?.defTrend ?? "steady",
          attTrend: h?.attTrend ?? "steady",
          last5Gf: c.recent5Gf,
          last5Ga: c.recent5Ga,
        };
      }),
    },
  };
}

// ── Tool 9: Doctor Intel (Press Conferences + Lineups + Doctor Notes + Leaks)

async function toolGetDoctorIntel(
  args: {
    players?: Array<string | number>;
    club?: string | number | null;
    teamId?: number | null;
    topic?:
      | "all"
      | "injuries"
      | "suspensions"
      | "press"
      | "press_conferences"
      | "lineups"
      | "editorial";
    query?: string;
    gwId?: number | null;
    backgroundOnly?: boolean;
  },
  ctx: AskSessionContext
): Promise<AskToolResult> {
  const matchedPlayers: PlannerPlayer[] = [];
  const unresolvedPlayers: string[] = [];
  for (const q of args.players ?? []) {
    const res = resolveSinglePlayerDetailed({
      query: q,
      dataset: ctx.dataset,
      ownedPlayerIds: ctx.ownedPlayerIds,
      preferOwned: "neutral",
    });
    if (res.player) {
      if (!matchedPlayers.some((mp) => mp.id === res.player!.id)) {
        matchedPlayers.push(res.player);
      }
    } else {
      unresolvedPlayers.push(String(q));
    }
  }

  const clubQuery = args.club ?? args.teamId;
  const resolvedClub = resolveClubFromQuery(clubQuery, ctx.dataset);
  const targetTeamIds = new Set<number>();
  if (resolvedClub) targetTeamIds.add(resolvedClub.id);
  for (const p of matchedPlayers) targetTeamIds.add(p.team.id);

  const topic =
    args.topic === "press_conferences" ? "press" : (args.topic ?? "all");
  const normQuery = normalizeSearchToken(args.query ?? "");
  const queryMentionsInjuries =
    topic === "injuries" ||
    /(?:اصاب|مصاب|غائب|جاهز|injur|doubt|out|unavailable)/i.test(normQuery);
  const queryMentionsSuspensions =
    topic === "suspensions" ||
    /(?:انذار|إنذار|موقوف|ايقاف|إيقاف|بطاق|yellow|card|suspend|ban|tightrope)/i.test(
      normQuery
    );

  // Keep `isScoped = true` whenever the caller passed ANY player, club, or non-generic query —
  // even if the player was unresolved (e.g. departed star Salah) so unrelated clubs NEVER leak!
  const isScoped =
    (Array.isArray(args.players) && args.players.length > 0) ||
    (clubQuery !== undefined && clubQuery !== null) ||
    (Boolean(normQuery) && !queryMentionsInjuries && !queryMentionsSuspensions);

  const targetPressGw =
    typeof args.gwId === "number" && args.gwId >= 1 && args.gwId <= 38
      ? Math.trunc(args.gwId)
      : ctx.openGwId;

  const [pressHub, lineupsHub, editorialFeed, injuriesRes] = await Promise.all([
    queryPublicPressConferences().catch(() => null),
    queryPublicLineupsByGw(targetPressGw).catch(() => null),
    queryPublicEditorialFeed().catch(() => []),
    loadInjuriesBoard().catch(() => null),
  ]);

  const cardsCopy = getDictionary(ctx.locale).ask.cards;
  const injuryItems: AskIntelItem[] = [];
  const noteItems: AskIntelItem[] = [];
  const lineupItems: AskIntelItem[] = [];
  const pressItems: AskIntelItem[] = [];
  const editorialItems: AskIntelItem[] = [];

  const checkedPlayerStatuses: Array<{
    name: string;
    team: string;
    status: string;
    chanceOfPlaying: number | null;
    isFitAndAvailable: boolean;
    yellowCards: number | null;
    activeThreshold: number | null;
    riskTier: string | null;
    news: string | null;
  }> = [];

  const clubOrLeagueInjuries: Array<{
    name: string;
    team: string;
    pos: string;
    ownPct: number;
    status: string;
    chanceOfPlaying: number | null;
    category: string;
    news: string | null;
    expectedReturnGw: number | null;
  }> = [];

  const suspensionTightrope: Array<{
    name: string;
    team: string;
    ownPct: number;
    yellowCards: number;
    threshold: number;
    riskTier: string;
  }> = [];

  const lineupFacts: Array<{
    player: string;
    team: string;
    formation: string;
    role: "predicted_starter" | "potential_bench" | "not_in_predicted_xi";
    startProb: number | null;
    lastMins: number | null;
  }> = [];

  const predictedClubLineups: Array<{
    club: string;
    gwId: number;
    formation: string;
    starters: Array<{ name: string; pos: string; startProb: number | null }>;
    potentialBench: Array<{ name: string; startProb: number | null }>;
    doctorNote: string | null;
  }> = [];

  // 1. Official Injury / Suspension / Yellow Card Intel (player-scoped, club-wide, OR league-wide!)
  if (injuriesRes) {
    const injById = new Map(injuriesRes.board.players.map((p) => [p.id, p]));

    if (matchedPlayers.length > 0) {
      // 1A. Specific player check (including explicit confirmation when 100% FIT so LLM rejects false injury claims!)
      for (const p of matchedPlayers) {
        const inj = injById.get(p.id);
        const isFit =
          p.status === "a" &&
          (p.chanceOfPlaying === null || p.chanceOfPlaying >= 100) &&
          !p.news;
        checkedPlayerStatuses.push({
          name: p.webName,
          team: p.team.shortName,
          status: p.status,
          chanceOfPlaying: p.chanceOfPlaying,
          isFitAndAvailable: isFit,
          yellowCards: inj?.yellowCards ?? null,
          activeThreshold: inj?.activeThreshold ?? null,
          riskTier: inj?.riskTier ?? null,
          news:
            (ctx.locale === "ar" ? inj?.newsAr : inj?.news) ??
            inj?.news ??
            p.news ??
            null,
        });

        if (inj && (inj.status !== "a" || inj.riskTier === "one_away" || inj.news)) {
          const snippetText =
            (ctx.locale === "ar" ? inj.newsAr : inj.news) ??
            inj.news ??
            `${inj.yellowCards}/${inj.activeThreshold}`;
          injuryItems.push({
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
    } else if (resolvedClub) {
      // 1B. Club-wide injury & suspension watch ("مين مصاب في أرسنال؟")
      const clubPlayers = injuriesRes.board.players
        .filter((ip) => ip.teamId === resolvedClub.id)
        .sort((a, b) => (b.selectedByPercent ?? 0) - (a.selectedByPercent ?? 0));

      const clubFlagged = clubPlayers.filter(
        (ip) => ip.status !== "a" || Boolean(ip.news)
      );
      const clubTightrope = clubPlayers.filter(
        (ip) => ip.riskTier === "one_away" || ip.status === "s"
      );

      for (const ip of clubFlagged.slice(0, 6)) {
        clubOrLeagueInjuries.push({
          name: ip.webName,
          team: ip.teamShort,
          pos: ip.positionShort,
          ownPct: round1(ip.selectedByPercent ?? 0),
          status: ip.status,
          chanceOfPlaying: ip.chanceOfPlaying,
          category: ip.category,
          news:
            sanitizeExternalFieldForPrompt(
              (ctx.locale === "ar" ? ip.newsAr : ip.news) ?? ip.news,
              140
            ) || null,
          expectedReturnGw: ip.expectedReturnGw ?? null,
        });
      }
      for (const ip of clubTightrope.slice(0, 5)) {
        suspensionTightrope.push({
          name: ip.webName,
          team: ip.teamShort,
          ownPct: round1(ip.selectedByPercent ?? 0),
          yellowCards: ip.yellowCards,
          threshold: ip.activeThreshold,
          riskTier: ip.riskTier,
        });
      }

      const cardCandidates =
        topic === "suspensions" || queryMentionsSuspensions
          ? clubTightrope.length > 0
            ? clubTightrope
            : clubFlagged
          : clubFlagged.length > 0
            ? clubFlagged
            : clubTightrope;

      for (const ip of cardCandidates.slice(0, 4)) {
        const snippetText =
          (ctx.locale === "ar" ? ip.newsAr : ip.news) ??
          ip.news ??
          `${ip.yellowCards}/${ip.activeThreshold}`;
        injuryItems.push({
          source: "injury",
          title: `${ip.webName} (${ip.teamShort})`,
          snippet: snippetText,
          clubShort: ip.teamShort,
          clubCode: ip.teamCode,
          gwId: ip.expectedReturnGw ?? ctx.openGwId,
          updatedAtIso: ip.newsAddedIso,
          href: `${localePath(ctx.locale, "/injuries")}?club=${ip.teamShort}`,
          credibility: ip.category,
        });
      }
    } else if (!isScoped && (queryMentionsInjuries || queryMentionsSuspensions)) {
      // 1C. League-wide injury / yellow-card tightrope query ("مين أهم المصابين أو المهددين بالإيقاف؟")
      const sortedAll = [...injuriesRes.board.players].sort(
        (a, b) => (b.selectedByPercent ?? 0) - (a.selectedByPercent ?? 0)
      );
      const topInjured = sortedAll
        .filter((ip) => ip.status !== "a" && (ip.selectedByPercent ?? 0) >= 1.5)
        .slice(0, 8);
      const topTightrope = sortedAll
        .filter((ip) => ip.riskTier === "one_away" || ip.status === "s")
        .slice(0, 8);

      for (const ip of topInjured) {
        clubOrLeagueInjuries.push({
          name: ip.webName,
          team: ip.teamShort,
          pos: ip.positionShort,
          ownPct: round1(ip.selectedByPercent ?? 0),
          status: ip.status,
          chanceOfPlaying: ip.chanceOfPlaying,
          category: ip.category,
          news:
            sanitizeExternalFieldForPrompt(
              (ctx.locale === "ar" ? ip.newsAr : ip.news) ?? ip.news,
              140
            ) || null,
          expectedReturnGw: ip.expectedReturnGw ?? null,
        });
      }
      for (const ip of topTightrope) {
        suspensionTightrope.push({
          name: ip.webName,
          team: ip.teamShort,
          ownPct: round1(ip.selectedByPercent ?? 0),
          yellowCards: ip.yellowCards,
          threshold: ip.activeThreshold,
          riskTier: ip.riskTier,
        });
      }

      const cardPool =
        topic === "suspensions" || (queryMentionsSuspensions && !queryMentionsInjuries)
          ? topTightrope
          : topInjured;
      for (const ip of cardPool.slice(0, 5)) {
        const snippetText =
          (ctx.locale === "ar" ? ip.newsAr : ip.news) ??
          ip.news ??
          `${ip.yellowCards}/${ip.activeThreshold}`;
        injuryItems.push({
          source: "injury",
          title: `${ip.webName} (${ip.teamShort})`,
          snippet: snippetText,
          clubShort: ip.teamShort,
          clubCode: ip.teamCode,
          gwId: ip.expectedReturnGw ?? ctx.openGwId,
          updatedAtIso: ip.newsAddedIso,
          href: localePath(ctx.locale, "/injuries"),
          credibility: ip.category,
        });
      }
    }
  }

  // 2. Predicted Lineups + Exclusive Doctor's Notes
  if (lineupsHub && (!isScoped || targetTeamIds.size > 0 || Boolean(normQuery))) {
    const ownedTeamIds = new Set<number>();
    if (ctx.openGwState) {
      for (const s of ctx.openGwState.squad) {
        ownedTeamIds.add(s.player.team.id);
      }
    }

    const matchingClubs = lineupsHub.clubLineups.filter((club) => {
      if (targetTeamIds.size > 0) return targetTeamIds.has(club.team.id);
      if (normQuery) {
        const noteHay = normalizeSearchToken(
          `${club.team.shortName} ${club.lineup.notesAr ?? ""} ${club.lineup.notesEn ?? ""}`
        );
        return noteHay.includes(normQuery);
      }
      if (topic === "lineups") {
        return club.lineup.players.length > 0;
      }
      return Boolean(club.lineup.notesAr || club.lineup.notesEn);
    });

    const orderedClubs =
      topic === "lineups" && !isScoped
        ? [...matchingClubs].sort((a, b) => {
            const ownDiff =
              (ownedTeamIds.has(b.team.id) ? 1 : 0) -
              (ownedTeamIds.has(a.team.id) ? 1 : 0);
            if (ownDiff !== 0) return ownDiff;
            const noteDiff =
              (b.lineup.notesAr || b.lineup.notesEn ? 1 : 0) -
              (a.lineup.notesAr || a.lineup.notesEn ? 1 : 0);
            if (noteDiff !== 0) return noteDiff;
            const rankA =
              ctx.dataset.clubHealthByTeamId?.[a.team.id]?.leagueRank ?? 20;
            const rankB =
              ctx.dataset.clubHealthByTeamId?.[b.team.id]?.leagueRank ?? 20;
            return rankA - rankB;
          })
        : matchingClubs;

    const clubSliceLimit = topic === "lineups" && !isScoped ? 6 : 3;

    for (const club of orderedClubs.slice(0, clubSliceLimit)) {
      const doctorNote =
        ctx.locale === "ar"
          ? club.lineup.notesAr || club.lineup.notesEn
          : club.lineup.notesEn || club.lineup.notesAr;

      if (doctorNote) {
        noteItems.push({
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

          lineupItems.push({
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
      } else if (
        (resolvedClub && club.team.id === resolvedClub.id) ||
        (topic === "lineups" && !isScoped)
      ) {
        // Club-level or league-wide predicted XI query ("التشكيلات المتوقعة للجولة")
        const sortedStarters = [...club.lineup.players]
          .sort((a, b) => a.slot - b.slot)
          .map((s) => ({
            name: s.player.webName,
            pos: s.player.positionShort,
            startProb: s.startProbability ?? null,
          }));
        const potBench = club.potentialStarters.slice(0, 5).map((s) => ({
          name: s.player.webName,
          startProb: s.startProbability,
        }));
        predictedClubLineups.push({
          club: club.team.shortName,
          gwId: club.lineup.gameweekId,
          formation: club.lineup.formation,
          starters: sortedStarters,
          potentialBench: potBench,
          doctorNote: doctorNote ? stripHtmlClean(doctorNote, 260) : null,
        });
        if (sortedStarters.length > 0) {
          lineupItems.push({
            source: "predicted_lineup",
            title: `${club.team.shortName} (${club.lineup.formation}) · GW${club.lineup.gameweekId}`,
            snippet: sortedStarters.map((s) => s.name).join(" · "),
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
  if (pressHub && (!isScoped || targetTeamIds.size > 0 || Boolean(normQuery))) {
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

    const pressSliceLimit = topic === "press" && !isScoped ? 6 : 3;

    for (const pc of matchedPress.slice(0, pressSliceLimit)) {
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
      pressItems.push({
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

  // 4. Doctor Content / Leaks / Quick Posts (strictly matching when scoped)
  if (editorialFeed.length > 0 && (!isScoped || matchedPlayers.length > 0 || targetTeamIds.size > 0 || Boolean(normQuery))) {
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
      if (topic === "editorial") {
        return true;
      }
      return post.kind === "LEAK" || post.isPinned;
    });

    const editorialSliceLimit = topic === "editorial" && !isScoped ? 6 : 2;

    for (const post of matchedPosts.slice(0, editorialSliceLimit)) {
      const title =
        ctx.locale === "ar"
          ? post.titleAr || post.titleEn || post.slug
          : post.titleEn || post.titleAr || post.slug;
      const body =
        ctx.locale === "ar"
          ? post.shortTextAr || post.excerptAr || post.inlineBodyAr
          : post.shortTextEn || post.excerptEn || post.inlineBodyEn;
      editorialItems.push({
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

  // Strict topic isolation when explicitly requested; balanced interleave for "all".
  const isInjuryOrCardFocus =
    topic === "injuries" ||
    topic === "suspensions" ||
    (injuryItems.length > 0 && (queryMentionsInjuries || queryMentionsSuspensions));
  const balancedItems: AskIntelItem[] =
    topic === "press"
      ? pressItems.slice(0, 6)
      : topic === "lineups"
        ? [...lineupItems.slice(0, 5), ...noteItems.slice(0, 2)].slice(0, 6)
        : topic === "editorial"
          ? editorialItems.slice(0, 6)
          : isInjuryOrCardFocus
            ? [
                ...injuryItems.slice(0, 5),
                ...noteItems.slice(0, 1),
                ...pressItems.slice(0, 1),
              ].slice(0, 6)
            : [
                ...injuryItems.slice(0, 2),
                ...noteItems.slice(0, 2),
                ...pressItems.slice(0, 2),
                ...lineupItems.slice(0, 2),
                ...editorialItems.slice(0, 2),
              ].slice(0, 6);

  const uiBlock: AskDoctorIntelBlock | null =
    !args.backgroundOnly && balancedItems.length > 0
      ? {
          kind: "doctor_intel",
          items: balancedItems,
        }
      : null;

  return {
    toolName: "get_doctor_intel",
    stepKey: "reading_doctor_intel",
    uiBlock,
    llmData: {
      gwId: ctx.openGwId,
      targetPressGw,
      topic,
      pressConferencesGw: pressHub?.gameweekId ?? null,
      publishedLineupsCount: lineupsHub?.publishedTeamCount ?? 0,
      ...(unresolvedPlayers.length > 0 ? { unresolvedPlayers } : {}),
      ...(checkedPlayerStatuses.length > 0 ? { checkedPlayerStatuses } : {}),
      ...(clubOrLeagueInjuries.length > 0 ? { clubOrLeagueInjuries } : {}),
      ...(suspensionTightrope.length > 0 ? { suspensionTightrope } : {}),
      ...(predictedClubLineups.length > 0 ? { predictedClubLineups } : {}),
      itemsFound: balancedItems.length,
      lineupFacts,
      items: balancedItems,
    },
  };
}

// ── Tool 10: Live Rank, Threats, What-If & All-Time Consensus ───────────────

async function toolGetLiveRankAndAllTime(
  args: {
    mode?: "summary" | "threats" | "what_if" | "all_time";
    player?: string | number;
    whatIfEvent?: "goal" | "assist" | "clean_sheet" | "bonus3" | "yellow_card" | "red_card";
    whatIfCount?: number;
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
  let whatIfPlayerNotFound: string | null = null;
  let whatIfOwnedMult: number | null = null;
  let whatIfIsBenched = false;
  let whatIfMatchFinished = false;
  if (mode === "what_if" && args.player !== undefined) {
    const targetRes = resolveSinglePlayerDetailed({
      query: args.player,
      dataset: ctx.dataset,
      ownedPlayerIds: ctx.ownedPlayerIds,
      preferOwned: "neutral",
    });
    const target = targetRes.player;
    if (!target) {
      whatIfPlayerNotFound = String(args.player);
    } else {
      whatIfMatchFinished =
        ctx.gwPhase === "live" &&
        ctx.liveFixtureStatusByTeamId?.[target.team.id] === "finished";
      const event = args.whatIfEvent ?? "goal";
      const rawCount =
        typeof args.whatIfCount === "number" && Number.isFinite(args.whatIfCount)
          ? Math.max(1, Math.min(3, Math.trunc(args.whatIfCount)))
          : 1;
      const effectiveCount =
        event === "goal" || event === "assist" ? rawCount : 1;
      const singleEventPts =
        event === "goal"
          ? target.position.id === 1
            ? 10
            : target.position.id === 2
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
              : event === "yellow_card"
                ? -1
                : event === "red_card"
                  ? -3
                  : 3;
      const rawEventPts = singleEventPts * effectiveCount;

      const ownedMult = d.squad.multiplierByElement[target.id] ?? 0;
      whatIfOwnedMult = ownedMult;
      whatIfIsBenched = ownedMult === 0 && ctx.ownedPlayerIds.has(target.id);
      const nearEo = d.rank.playerEoMap?.[target.id]?.nearEo ?? 0;
      const netEffectiveDelta = round2((ownedMult - nearEo / 100) * rawEventPts);
      // `d.rank.whatIfCurve` is indexed by cumulative season `liveTotalPoints`
      // (matching `/live` What-If & live-rank curve generation), never single-GW points.
      const projectedEffectiveScore =
        d.squad.liveTotalPoints + netEffectiveDelta;
      const projectedRank = lookupWhatIfCurveRank(
        projectedEffectiveScore,
        d.rank.whatIfCurve,
        d.rank.postSubsRank,
        d.rank.totalManagers
      );
      const rankSwing = d.rank.postSubsRank - projectedRank;

      whatIfSummary = {
        playerName: target.webName,
        eventLabel: effectiveCount > 1 ? `${effectiveCount}x ${event}` : event,
        pointsDelta: netEffectiveDelta,
        projectedRank,
        rankSwing,
      };
    }
  }

  const showAllTimeOnCard = mode === "summary";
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
    allTimeTopCaptains: showAllTimeOnCard ? allTimeTopCaptains : [],
    liveHref: localePath(ctx.locale, "/live"),
  };

  return {
    toolName: "get_live_rank_and_alltime",
    stepKey: "checking_live_rank",
    uiBlock,
    llmData: {
      gwId: d.gameweekId,
      gwPhase: ctx.gwPhase,
      isLiveGw: ctx.gwPhase === "live",
      liveGwFinished: d.gameweekId < ctx.openGwId && ctx.gwPhase !== "live",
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
      ...(whatIfPlayerNotFound ? { whatIfPlayerNotFound } : {}),
      ...(whatIfOwnedMult !== null
        ? {
            whatIfOwnedMultiplier: whatIfOwnedMult,
            whatIfIsBenched,
            whatIfMatchFinished,
          }
        : {}),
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
    case "get_league_and_club_intel":
      return toolGetLeagueAndClubIntel(
        args as Parameters<typeof toolGetLeagueAndClubIntel>[0],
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
