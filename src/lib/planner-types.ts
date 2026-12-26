import type { FixtureDifficulty } from "@/components/fdr/palette";
import type { FdrDataset } from "./fdr-model";
import type { FplPositionId } from "./fpl-rules";
import type {
  ProjectedChipAdvisory,
  ProjectedSpecialGwEntry,
} from "./planner-intel-types";
import type { PlayerBoardItem, PlayerTeamRef } from "./player-types";
import type { FplChipCode } from "./profile";

/**
 * Serializable domain contracts for the Multi-Gameweek Team Planner (`/planner`).
 *
 * Designed so cached server reads hydrate instant O(1) client simulation across
 * all upcoming Gameweeks (`baseGw..38`), unlimited `SavedSquad` database rows,
 * and `localStorage` guest persistence.
 */

export type PlannerGwFixtureTile = {
  fixtureId: number;
  gameweekId: number;
  opponentId: number;
  opponentCode: number;
  opponentShort: string;
  isHome: boolean;
  difficulty: FixtureDifficulty;
  kickoffTime: string | null;
  /** Vig-removed bookmaker clean sheet probability (`0..1`) from cached Odds API snapshot. */
  cleanSheetProb?: number;
  /** Dixon-Coles market-implied expected goals for this club in this fixture. */
  teamExpectedGoals?: number;
  /** Vig-removed bookmaker match win probability (`0..1`). */
  winProb?: number;
  /** Number of bookmakers contributing to this fixture's odds consensus. */
  bookmakersCount?: number;
};

export type PlannerPlayerMarketOdds = {
  /** Vig-removed fair anytime goalscorer probability (`0..1`) assuming start. */
  ags: number;
  /** Vig-removed fair anytime assist probability (`0..1`) when available. */
  aa?: number;
};

export type PlannerMarketOddsMeta = {
  updatedAt: string | null;
  maxBookmakers: number;
  hasPinnacle: boolean;
};

export type PlayerTrajectoryKind =
  | "rising"
  | "due_haul"
  | "returning_star"
  | "steady"
  | "cooling"
  | "dropped_risk";

export type PlayerPriceSignal = "rising_soon" | "falling_soon" | "stable";

export type PlayerMatchRoleKind = "start" | "sub" | "bench";
export type PlayerRotationRiskLevel = "low" | "medium" | "high";

export type PlayerParticipationTier =
  | "ironman"
  | "nailed"
  | "rotation"
  | "impact_sub"
  | "fringe";

export type PlayerFormState =
  | "surging"
  | "overdue"
  | "steady"
  | "overperforming"
  | "cold";

export type PlayerMarketRole =
  | "template"
  | "rising_template"
  | "differential"
  | "punt";

export type ClubDefenceTrend = "fortress" | "improving" | "steady" | "leaking";
export type ClubAttackTrend = "surging" | "steady" | "blunt";

export type PlayerTacticalProfile = {
  /** True for defenders operating in an attacking winger / inverted wing-back role (`De Cuyper`). */
  isOopAttacker: boolean;
  /** Continuous `0..1` attacking threat & creativity index for defenders. */
  oopIndex: number;
  /** True for high-volume defensive contribution machines (`Muharemović`). */
  isDefconMonster: boolean;
  /** Calibrated expected DEFCON actions per 90 mins. */
  calibratedDefcon90: number;
  /** True when the player commands a dominant share of club xGI & set pieces (`Bruno`). */
  isClubTalisman: boolean;
  /** Share of club's total season xGI (`0..1`). */
  clubXgiShare: number;
  /** EWMA time-series trajectory learned from `GW 1..current` match logs. */
  trajectory: PlayerTrajectoryKind;
  /** EWMA recent xGI per 90. */
  recentEwmaXgi90: number;
  /** True when 1 yellow card away from a PL suspension (`4` before GW19 or `9` before GW32). */
  onSuspensionTightrope: boolean;
  /** Official FPL price-rise / price-drop momentum signal. */
  priceSignal: PlayerPriceSignal;
  /** Season + recent participation security tier (`ironman` .. `fringe`). */
  participationTier?: PlayerParticipationTier;
  /** Underlying chance-creation vs actual returns state (`surging`, `overdue`, `overperforming`, `cold`). */
  formState?: PlayerFormState;
  /** Season starts as percentage (`0..100`) of eligible club fixtures. */
  seasonStartPct?: number;
  /** Expected minutes played when starting (`0..90`). */
  avgStartMins?: number;
  /** Starts in the club's last `<= 5` finished PL matches (`0..5`). */
  recent5Starts?: number;
  /** Minutes played in the club's last `<= 5` finished PL matches. */
  recent5Mins?: number;
  /** Opta `xG` accumulated over the last `<= 5` finished PL gameweeks. */
  recent5Xg?: number;
  /** Opta `xA` accumulated over the last `<= 5` finished PL gameweeks. */
  recent5Xa?: number;
  /** Goals scored over the last `<= 5` finished PL gameweeks. */
  recent5Goals?: number;
  /** Assists recorded over the last `<= 5` finished PL gameweeks. */
  recent5Assists?: number;
  /** Full-season `xGI - (G + A)`: positive = unlucky/overdue, negative = overperforming. */
  seasonXgiDelta?: number;
  /** Last-5-GW `xGI - (G + A)`: positive = recent bad luck with high chance volume. */
  recent5XgiDelta?: number;
  /** Bayesian-shrunk match-by-match threat/return consistency rate (`0..1`). */
  threatConsistency?: number;
  /** Live FPL ecosystem market role (`template` | `rising_template` | `differential` | `punt`). */
  marketRole?: PlayerMarketRole;
};

export type PlannerPlayer = PlayerBoardItem & {
  costChangeStart: number;
  /** Pre-computed expected FPL points (`DoctorFPL xPts`) keyed by Gameweek ID. */
  xptsByGw: Record<number, number>;
  /** Pre-computed `10+` point explosive haul probability (`0..1`) keyed by Gameweek ID. */
  haulProbByGw?: Record<number, number>;
  /** Pre-computed `[P(>=8), P(>=15)]` ceiling probabilities across the 6-GW decision window. */
  tailsByGw?: Record<number, [number, number]>;
  /** Pre-computed per-fixture minutes forecast `[start%, 60%, 90%, sub%, expMins]` across the 6-GW window. */
  minutesByGw?: Record<number, import("./player-types").FixtureMinutes[]>;
  /** Data-driven tactical role & trajectory profile learned from per-GW match stats. */
  tacticalProfile?: PlayerTacticalProfile;
  /** First Gameweek ID (`baseGw..38`) in which a suspended/injured player is projected eligible (`null` if unknown/departed). */
  returnFromGw?: number | null;
  /** Finished PL fixtures since `team_join_date` for mid-season overseas signings (defaults to `teamFinishedFixtures`). */
  eligibleClubFixtures?: number;
  /** Chronological last `<= 5` finished club match roles (`start` >= 60m, `sub` 1..59m, `bench` 0m). */
  recent5Roles?: ReadonlyArray<PlayerMatchRoleKind>;
  /** Smart per-Gameweek rotation risk verdict (`low` | `medium` | `high`). */
  rotationRiskByGw?: Record<number, PlayerRotationRiskLevel>;
};

export type PlannerGameweekDto = {
  id: number;
  name: string;
  deadlineTime: string;
  finished: boolean;
  dataChecked: boolean;
  isCurrent: boolean;
  isNext: boolean;
};

export type PlannerClubHealth = {
  /** Current 1..20 Premier League table position derived from live finished fixtures. */
  leagueRank: number;
  played: number;
  seasonPoints: number;
  seasonPpg: number;
  recent5Played: number;
  recent5Points: number;
  recent5Gf: number;
  recent5Ga: number;
  /** True defensive leakiness ratio (`> 1.1` = leaky opponent defence; `< 0.82` = iron fortress). */
  defenceLeakinessRatio: number;
  /** True attacking firepower ratio (`> 1.1` = potent attack; `< 0.85` = blunt attack). */
  attackStrengthRatio: number;
  /** Full-season goals scored & conceded. */
  seasonGf?: number;
  seasonGa?: number;
  /** Full-season clean sheets & matches conceding `2+` goals. */
  cleanSheets?: number;
  conceded2PlusCount?: number;
  /** Consecutive recent finished PL matches conceding `< 2` goals. */
  no2PlusStreak?: number;
  /** Last-5 clean sheets & last-5 matches conceding `2+` goals. */
  recent5CleanSheets?: number;
  recent5Conceded2Plus?: number;
  /** Opponent-adjusted recent-6 defensive multiplier (`< 0.88` tightening, `> 1.14` leaking). */
  recentDefMomentum?: number;
  /** Opponent-adjusted recent-6 attacking multiplier (`> 1.14` surging, `< 0.86` blunt). */
  recentAttMomentum?: number;
  /** Live self-adapting defensive status label. */
  defTrend?: ClubDefenceTrend;
  /** Live self-adapting attacking status label. */
  attTrend?: ClubAttackTrend;
  /** Empirical Bayes probability (`0..1`) of conceding `2+` goals in an average PL match. */
  conceded2PlusRate?: number;
};

export type PlannerDataset = {
  players: PlannerPlayer[];
  teams: PlayerTeamRef[];
  gameweeks: PlannerGameweekDto[];
  /** Club schedule map: `teamFixtures[teamId][gwId]` -> array of 0, 1, or 2+ fixtures. */
  teamFixtures: Record<number, Record<number, PlannerGwFixtureTile[]>>;
  /** Optimal single-GW Starting XI xPts benchmark per Gameweek (`0..100` Squad Rating). */
  optimalXiXptsByGw: Record<number, number>;
  /** Live Premier League table standing & 5-match momentum profile keyed by `teamId`. */
  clubHealthByTeamId?: Record<number, PlannerClubHealth>;
  /** Embedded 20-club / 380-fixture schedule dataset for below-pitch GW Fixtures & FDR Matrix tabs. */
  fdrDataset?: FdrDataset;
  /** Admin-curated Projected DGW/BGW advisory windows before official FPL scheduling. */
  projectedSchedule?: ProjectedSpecialGwEntry[];
  /** Cached bookmaker player props (`[gwId][playerId]`) from The Odds API (`0` extra API calls). */
  marketPlayerOddsByGw?: Record<number, Record<number, PlannerPlayerMarketOdds>>;
  /** Cached Odds API snapshot freshness & bookmaker consensus metadata. */
  marketOddsMeta?: PlannerMarketOddsMeta;
};

export type PlannerSquadMember = {
  id: number;
  /** Price in tenths (£0.1m) at which the manager acquired this player. */
  purchasePrice: number;
};

export type PlannerLineupPlan = {
  /** Up to 11 starter player IDs. */
  starterIds: number[];
  /** Up to 4 bench player IDs: `[benchGk, sub1, sub2, sub3]`. */
  benchIds: number[];
  captainId: number | null;
  viceCaptainId: number | null;
};

export type PlannerTransferMove = {
  outId: number;
  inId: number;
};

export type PlannerGwDecision = {
  /** Explicit squad overrides / transfers executed in this Gameweek. */
  transfers: PlannerTransferMove[];
  /** Active chip in this Gameweek (`wildcard`, `freehit`, `bboost`, `3xc`, or `null`). */
  chip: FplChipCode | null;
  /** Optional explicit lineup override for this Gameweek. */
  lineup: PlannerLineupPlan | null;
};

export type PlannerHistoricalChip = {
  code: FplChipCode;
  event: number;
};

export type PlannerDraftOrigin = "linked" | "imported" | "scratch";

export type PlannerRecentTransfer = PlannerTransferMove & {
  event: number;
  soldFor: number;
};

export type PlannerDraftPayload = {
  version: 1;
  origin: PlannerDraftOrigin;
  sourceManagerId: number | null;
  sourceTeamName: string | null;
  /** Last public permanent squad GW (can predate a Free Hit GW). */
  sourceGw?: number;
  /** Last <=3 GWs of permanent official transfers for anti-whipsaw discipline. */
  recentTransfers?: PlannerRecentTransfer[];
  baseGw: number;
  /** Starting bank balance entering `baseGw` in tenths (£0.1m). */
  initialBank: number;
  /** Reconstructed Free Transfers entering `baseGw` (`1..5`). */
  initialFreeTransfers: number;
  /** Optional user override when early unrevealed transfers were made on FPL.com. */
  bankOverride: number | null;
  ftOverride: number | null;
  /** 15 squad members (or `0..15` while building from scratch in `baseGw`). */
  initialSquad: PlannerSquadMember[];
  /** Starting XI, bench order, captain, and vice-captain entering `baseGw`. */
  initialLineup: PlannerLineupPlan;
  /** Chips already consumed in official FPL Gameweeks prior to `baseGw`. */
  historicalChips: PlannerHistoricalChip[];
  /** Per-Gameweek decisions keyed by Gameweek number string (`"13"`, `"14"`, ...). */
  decisions: Record<string, PlannerGwDecision>;
};

export type SavedPlannerDraftDto = {
  id: string;
  name: string;
  formation: string;
  isActive: boolean;
  updatedAt: string;
  payload: PlannerDraftPayload;
};

export type PlannerManagerSeed = {
  managerId: number;
  managerName: string;
  teamName: string;
  overallRank: number | null;
  overallPoints: number | null;
  baseGw: number;
  sourceGw: number;
  initialBank: number;
  initialFreeTransfers: number;
  initialSquad: PlannerSquadMember[];
  initialLineup: PlannerLineupPlan;
  historicalChips: PlannerHistoricalChip[];
};

export type PlannerChipHalf = 1 | 2;

export type PlannerChipAvailability = {
  code: FplChipCode;
  half: PlannerChipHalf;
  status:
    | "active"
    | "available"
    | "used_official"
    | "used_plan"
    | "blocked_consecutive_fh"
    | "blocked_other_chip"
    | "blocked_incomplete_squad";
  usedInGw: number | null;
  expiresAfterGw: number | null;
};

export type PlannerNextGwSlot = {
  gameweekId: number;
  fixtures: PlannerGwFixtureTile[];
};

export type ExpertRatingInsight =
  | { kind: "optimal_ready" }
  | { kind: "incomplete_squad"; picked: number }
  | { kind: "over_budget"; deficit: string }
  | { kind: "captain_flagged" }
  | { kind: "suboptimal_captain"; bestPlayer: string; gainPts: number }
  | { kind: "bench_points_left"; deltaPts: number }
  | { kind: "flagged_starters"; count: number }
  | { kind: "defensive_double_tough"; clubShort: string }
  | { kind: "club_schedule_trap"; clubShort: string }
  | { kind: "thin_bench" }
  | { kind: "idle_bank"; bank: string }
  | { kind: "negative_hit"; cost: number };

export type ExpertRatingBreakdown = {
  /** Overall 1-decimal percentage (`0.0..99.4`). */
  overallPct: number;
  /** Pillar 1 (`0..100`): Starting XI firepower & tactical club matchup fit. */
  lineupScore: number;
  /** Pillar 2 (`0..100`): Captaincy & Vice-Captaincy ceiling efficiency. */
  captaincyScore: number;
  /** Pillar 3 (`0..100`): Upcoming 3-GW club schedule, swings & Blank/DGW readiness. */
  fixtureHorizonScore: number;
  /** Pillar 4 (`0..100`): Starter minutes nailedness, fitness & bench auto-sub cover. */
  availabilityBenchScore: number;
  /** Pillar 5 (`0..100`): Budget utilization & 3-GW transfer hit discipline. */
  efficiencyScore: number;
  /** Up to 2 prioritized actionable takeaways for the popover breakdown. */
  insights: ExpertRatingInsight[];
};

export type ResolvedSquadPlayer = {
  player: PlannerPlayer;
  purchasePrice: number;
  sellingPrice: number;
  nowCost: number;
  gwXpts: number;
  next3Xpts: number;
  gwFixtures: PlannerGwFixtureTile[];
  next3Fixtures: PlannerGwFixtureTile[];
  /** Exact 3 consecutive Gameweeks (`gw, gw+1, gw+2`) preserving Blanks & DGWs. */
  next3GwSlots: PlannerNextGwSlot[];
  isTransferredInThisGw: boolean;
  isFlaggedOut: boolean;
  isDoubtful: boolean;
};

export type ResolvedGwTransferPair = {
  outPlayer: PlannerPlayer;
  inPlayer: PlannerPlayer;
  outSellingPrice: number;
  inCost: number;
  priceDelta: number;
  gwXptsDelta: number;
  horizon3XptsDelta: number;
};

export type ResolvedPitchSlot =
  | { kind: "player"; node: ResolvedSquadPlayer }
  | { kind: "empty"; token: number; posId: FplPositionId };

export type ResolvedPlannerGwState = {
  gameweekId: number;
  half: PlannerChipHalf;
  isCompleteSquad: boolean;
  squad: ResolvedSquadPlayer[];
  starters: ResolvedSquadPlayer[];
  bench: ResolvedSquadPlayer[];
  /** Exact 11 starting XI slots preserving empty `+ POS` placeholders in-place. */
  starterSlots: ResolvedPitchSlot[];
  /** Exact 4 bench slots preserving empty `+ POS` placeholders in-place. */
  benchSlots: ResolvedPitchSlot[];
  emptySlotsByPos: Record<FplPositionId, number>;
  captainId: number | null;
  viceCaptainId: number | null;
  formationLabel: string;
  activeChip: FplChipCode | null;
  chips: Record<FplChipCode, PlannerChipAvailability>;
  freeTransfersAvailable: number;
  freeTransfersNextGw: number;
  transfersCount: number;
  freeTransfersUsed: number;
  extraTransfersCount: number;
  hitCost: number;
  transferPairs: ResolvedGwTransferPair[];
  /** Bank balance entering this Gameweek before this Gameweek's transfers. */
  preGwBankTenths: number;
  /** Bank balance remaining after this Gameweek's transfers (can be `< 0` while drafting). */
  bankTenths: number;
  /** Sum of 15-player selling values in tenths. */
  squadSellingValueTenths: number;
  /** Sum of 15-player current market prices in tenths. */
  squadNowValueTenths: number;
  /** Raw projected Gameweek xPts (including Captain 2x / TC 3x / Bench Boost). */
  rawGwXpts: number;
  /** Net projected Gameweek xPts (`rawGwXpts - hitCost`). */
  netGwXpts: number;
  /** Bench 4-player combined xPts for this Gameweek. */
  benchXpts: number;
  /** Net 3-GW horizon gain from this Gameweek's transfers after subtracting `hitCost`. */
  horizonTransferNetXpts: number;
  /** `0..100` integer Squad Rating alias kept for compatibility. */
  squadRating: number;
  /** Strict multi-factor DoctorFPL Expert Rating percentage & 5-pillar breakdown. */
  expertRating: number;
  expertBreakdown: ExpertRatingBreakdown;
  /** Validation flags for starting XI / budget / club limits. */
  warnings: {
    overBudget: boolean;
    incompleteSquad: boolean;
    flaggedStartersCount: number;
    blankStartersCount: number;
    flaggedCaptain: boolean;
  };
};

export type SmartUpgradeReasonKind =
  | "fix_injury"
  | "fix_non_playing"
  | "fix_blank"
  | "captain_upgrade"
  | "dgw_target"
  | "odds_goal_threat"
  | "odds_clean_sheet"
  | "oop_attacker"
  | "defcon_floor"
  | "talisman_edge"
  | "leaky_opponent_def"
  | "rising_trend"
  | "due_haul"
  | "funding_enabler"
  | "club_slot_unlock"
  | "nailed_upgrade"
  | "fixture_swing"
  | "starter_upgrade";

export type SmartTransferSuggestion = {
  outPlayer: ResolvedSquadPlayer;
  inPlayer: PlannerPlayer;
  outSellingPrice: number;
  inCost: number;
  bankAfterTenths: number;
  outNext3Xpts: number;
  inNext3Xpts: number;
  gwXptsGain: number;
  horizon3XptsGain: number;
  net3GwGainAfterHit: number;
  inGwFixtures: PlannerGwFixtureTile[];
  inNext3Fixtures: PlannerGwFixtureTile[];
  reasonKind: SmartUpgradeReasonKind;
};

export type DoctorTransferLeg = {
  outPlayer: ResolvedSquadPlayer;
  inPlayer: PlannerPlayer;
  outSellingPrice: number;
  inCost: number;
  priceDeltaTenths: number;
  outGwXpts: number;
  inGwXpts: number;
  outHorizonXpts: number;
  inHorizonXpts: number;
  outHorizonSlots: PlannerNextGwSlot[];
  inHorizonSlots: PlannerNextGwSlot[];
  reasonKind: SmartUpgradeReasonKind;
  /** Direct cached Odds API proof metrics for the target GW (when available). */
  inAnytimeGoalPct?: number | null;
  inCleanSheetPct?: number | null;
  inTeamXg?: number | null;
  outCleanSheetPct?: number | null;
  oddsBacked?: boolean;
};

export type DoctorComboPlanKind =
  | "primary_optimal"
  | "funding_combo"
  | "save_ft_single"
  | "tactical_alt";

export type DoctorComboPlan = {
  id: string;
  planKind: DoctorComboPlanKind;
  legs: DoctorTransferLeg[];
  movesCount: number;
  extraHitCost: number;
  bankAfterTenths: number;
  /** Immediate GW Best-XI net gain after extraHitCost (including captaincy & bench). */
  gwXiNetGain: number;
  /** Multi-GW Best-XI net gain after extraHitCost. */
  horizonXiNetGain: number;
  horizonGwsCount: number;
  freeTransfersNextGw: number;
};

export type DoctorVerdictKind =
  | "balance_budget"
  | "chip_active"
  | "crisis_chip"
  | "max_ft_use"
  | "keep_squad"
  | "roll_ft"
  | "use_ft"
  | "take_hit"
  | "avoid_hit";

export type DoctorBenchCoverTip = {
  starterOut: ResolvedSquadPlayer;
  benchIn: ResolvedSquadPlayer;
  gwGain: number;
};

export type DoctorHoldShieldTip = {
  playerNode: ResolvedSquadPlayer;
  lockedProfitTenths: number;
  currentFixtures?: PlannerGwFixtureTile[];
  futureSlots: PlannerNextGwSlot[];
  futureXpts: number;
  /** Bookmaker clean sheet % or anytime goal % in the upcoming green turn (if available). */
  nextCleanSheetPct?: number | null;
  nextAnytimeGoalPct?: number | null;
};

export type DoctorCaptainReasonKind =
  | "dgw_standout"
  | "odds_goal_machine"
  | "home_banker"
  | "highest_xpts"
  | "template_shield"
  | "oop_dual_ceiling"
  | "talisman_monopoly"
  | "leaky_defence_exploit"
  | "rising_form_surge"
  | "defcon_plus_attack"
  | "low_own_explosive"
  | "set_piece_punt"
  | "green_fixture_punt"
  | "lowest_own_attacker";

export type DoctorCaptainPick = {
  mode: "normal" | "aggressive";
  node: ResolvedSquadPlayer;
  ownershipPct: number;
  gwXpts: number;
  haulProbPct: number;
  captainTotalPts: number;
  captainMultiplier: 2 | 3;
  fixtures: PlannerGwFixtureTile[];
  reasonKind: DoctorCaptainReasonKind;
  isCurrentCaptain: boolean;
  /** True when an aggressive pick genuinely meets low-ownership differential criteria (`< 20%`). */
  isTrueDifferential?: boolean;
  /** Cached Odds API anytime goalscorer probability (`0..100`) for this GW. */
  anytimeGoalPct?: number | null;
  /** Cached Odds API club expected goals for this GW. */
  teamXg?: number | null;
  /** Cached Odds API clean sheet probability (`0..100`) for this GW. */
  cleanSheetPct?: number | null;
};

export type DoctorCaptaincyAdvice = {
  normal: DoctorCaptainPick | null;
  aggressive: DoctorCaptainPick | null;
  /** Smart Vice-Captain that avoids sharing the same fixture with the Safe Captain. */
  viceCaptain?: ResolvedSquadPlayer | null;
  /** True only when every viable Vice-Captain shares the Captain's fixture. */
  viceSharesFixture?: boolean;
};

export type DoctorRouteTimingKind =
  | "execute_free_now"
  | "hit_worth_it_now"
  | "roll_for_next_gw"
  | "multi_gw_or_wc";

export type DoctorTargetRouteKind =
  | "direct_1"
  | "funding_2"
  | "club_unlock_2"
  | "keep_stars_2"
  | "deep_3";

export type DoctorTargetRoute = {
  id: string;
  routeKind: DoctorTargetRouteKind;
  legs: DoctorTransferLeg[];
  movesCount: number;
  extraHitCost: number;
  bankAfterTenths: number;
  gwXiNetGain: number;
  horizonXiNetGain: number;
  horizonGwsCount: number;
  timingKind: DoctorRouteTimingKind;
};

export type DoctorTargetSolverResult = {
  targetPlayer: PlannerPlayer;
  targetGwXpts: number;
  targetHorizonXpts: number;
  targetHorizonSlots: PlannerNextGwSlot[];
  alreadyOwned: boolean;
  isTargetFlagged: boolean;
  isTargetBlankGw: boolean;
  clubCapBlockedDirect: boolean;
  minDirectDeficitTenths: number;
  /** Priciest legally sellable same-position squad player (for transparent deficit math). */
  maxDirectSellPlayerName?: string | null;
  maxDirectSellTenths?: number;
  routes: DoctorTargetRoute[];
};

export type DoctorPlannedChipContext = {
  kind: "dead_end_wc" | "skip_fh" | "prep_bb";
  chipGw: number;
};

export type DoctorStrategyStyle = "safe" | "balanced" | "differential";

export type DoctorUserConstraints = {
  /** Squad player IDs the manager locks against selling. */
  lockedPlayerIds?: ReadonlyArray<number>;
  /** Market player IDs the manager excludes from buying. */
  excludedPlayerIds?: ReadonlyArray<number>;
  /** Risk appetite: `safe` (EO shield), `balanced` (optimal EV), `differential` (upside). */
  style?: DoctorStrategyStyle;
  /** Maximum paid `-4` hits allowed per Gameweek (`0` = no hits; default `1`). */
  maxHitsPerGw?: number;
};

export type DoctorMilpGwMove = {
  outPlayer: PlannerPlayer;
  inPlayer: PlannerPlayer;
  outSellingPrice: number;
  inCost: number;
  gwXptsGain: number;
  horizonXptsGain: number;
};

export type DoctorMilpGwStep = {
  gameweekId: number;
  freeTransfersBefore: number;
  freeTransfersAfter: number;
  hitsTaken: number;
  bankAfterTenths: number;
  projectedXiXpts: number;
  captainId: number | null;
  captainName: string | null;
  moves: DoctorMilpGwMove[];
};

export type DoctorMilpSummary = {
  solver: "highs_milp";
  status: "Optimal" | "Feasible";
  solveMs: number;
  horizonGws: number[];
  style: DoctorStrategyStyle;
  totalHorizonXiNetGain: number;
  immediateGwNetGain: number;
  roadmap: DoctorMilpGwStep[];
};

export type DoctorRollReasonKind =
  | "unlock_combo"
  | "better_entry"
  | "preserve_for_wc";

export type DoctorRollNextGwTip = {
  nextGw: number;
  nextGwFreeTransfers: number;
  legs: Array<{
    outPlayer: PlannerPlayer;
    inPlayer: PlannerPlayer;
  }>;
  nextGwHorizonGain: number;
  edgeOverActingNow: number;
  hasDgwTarget: boolean;
  rollReasonKind?: DoctorRollReasonKind;
};

export type DoctorChipRebuildPlan = {
  chip: "wildcard" | "freehit";
  moves: PlannerTransferMove[];
  movesCount: number;
  keptCount: number;
  bankAfterTenths: number;
  benchCostTenths: number;
  gwXiNetGain: number;
  horizonXiNetGain: number;
  horizonGwsCount: number;
  /** Top headline incoming/outgoing swaps (ordered by impact) for concise display. */
  topChanges: Array<{
    outPlayer: PlannerPlayer;
    inPlayer: PlannerPlayer;
    gwDelta: number;
    horizonDelta: number;
  }>;
};

export type DoctorChipCrisisReason =
  | "injuries_crisis"
  | "blank_wave"
  | "squad_collision"
  | "gw_bottleneck"
  | "horizon_decay";

export type SquadXrayVerdict =
  | "core_lock"
  | "hold_now"
  | "watch"
  | "sell_candidate"
  | "urgent_sell";

export type SquadXraySlotRole =
  | "franchise_core"
  | "key_starter"
  | "performing_starter"
  | "weak_link"
  | "urgent_fire"
  | "bench_cover"
  | "bench_fodder";

export type SquadXrayReasonCode =
  | "injured_or_suspended"
  | "blank_gw"
  | "dropped_or_fringe"
  | "rotation_risk"
  | "cold_and_tough_run"
  | "cold_form"
  | "tough_run_ahead"
  | "franchise_anchor"
  | "blazing_form"
  | "easy_fixture_now"
  | "easy_run_ahead"
  | "dgw_ahead"
  | "strong_value_starter"
  | "reliable_gk"
  | "bench_fodder_hold"
  | "fixture_turn_watch"
  | "solid_bench_cover";

export type SquadXrayReplacementBucket = "safest" | "upside" | "value";

export type SquadXrayReplacementOption = {
  bucket: SquadXrayReplacementBucket;
  player: PlannerPlayer;
  costTenths: number;
  priceDeltaTenths: number;
  gwXpts: number;
  horizonXpts: number;
  gwGain: number;
  horizonGain: number;
  horizonSlots: PlannerNextGwSlot[];
  cleanEntryNow: boolean;
  waitUntilGw: number | null;
};

export type SquadXrayNearBudgetTarget = {
  player: PlannerPlayer;
  deficitTenths: number;
  horizonGain: number;
};

export type SquadXrayPlayerReport = {
  node: ResolvedSquadPlayer;
  isStarter: boolean;
  sellScore: number;
  levelScore: number;
  verdict: SquadXrayVerdict;
  slotRole: SquadXraySlotRole;
  primaryReason: SquadXrayReasonCode;
  protectedFromCasualSell: boolean;
  recommendedMilpSellFriction: number;
  gwMatchupDifficulty: number;
  next3MatchupDifficulty: number;
  hasNearDgw: boolean;
  hasEasyFixtureNow: boolean;
  hasEasyRunNext: boolean;
  horizonSlots: PlannerNextGwSlot[];
  replacements: SquadXrayReplacementOption[];
  nearBudgetTarget?: SquadXrayNearBudgetTarget | null;
};

export type SquadXraySummary = {
  gameweekId: number;
  horizonGws: number[];
  players: SquadXrayPlayerReport[];
  urgentCount: number;
  sellCandidateCount: number;
  watchCount: number;
  holdCount: number;
  coreCount: number;
  squadIsHealthyToRoll: boolean;
  topSellIds: number[];
};

export type DoctorSuggestReport = {
  /** Exact evaluated Gameweek IDs in the active decision window (respecting planned FH/WC). */
  horizonGameweeks?: readonly number[];
  /** Active strategy risk style used to produce this report. */
  style?: DoctorStrategyStyle;
  verdictKind: DoctorVerdictKind;
  ftRemaining: number;
  nextGwFtIfRoll: number;
  recommendedChipCode: FplChipCode | null;
  /** Specific tactical trigger behind a `crisis_chip` recommendation (FH/WC). */
  recommendedChipReason?: DoctorChipCrisisReason | null;
  /** Number of Starting XI players facing each other head-to-head in this GW. */
  collisionStartersCount?: number;
  crisisCount: number;
  horizonGwsCount: number;
  benchCoverTip: DoctorBenchCoverTip | null;
  holdShieldTip: DoctorHoldShieldTip | null;
  /** Surfaces active multi-GW planned-chip awareness (Dead-End before WC, Skip FH GW, or Prep BB). */
  plannedChipContext?: DoctorPlannedChipContext | null;
  /** Multi-GW lookahead: rolling FT this GW unlocks a stronger free 2-move combo next GW. */
  rollIntoNextGwTip?: DoctorRollNextGwTip | null;
  /** Full-squad optimizer blueprint when Wildcard or Free Hit is active in this Gameweek. */
  chipRebuildPlan?: DoctorChipRebuildPlan | null;
  /** True Multi-GW HiGHS MILP trajectory & exact mathematical proof (when computed server-side). */
  milpSummary?: DoctorMilpSummary | null;
  /** Full 15-player Squad X-Ray triage report (verdicts, levels, sell priority & entry-timed replacements). */
  squadXray?: SquadXraySummary | null;
  /** Non-null when cached bookmaker Odds API probabilities directly inform this Gameweek's decision. */
  oddsCoverageGw?: number | null;
  /** Unused Half-1 chips nearing expiry before GW 19 deadline (when <= 3 GWs remain). */
  expiringHalf1Chips?: FplChipCode[];
  captaincy: DoctorCaptaincyAdvice;
  comboPlans: DoctorComboPlan[];
  singleAlternatives: DoctorTransferLeg[];
  popularTargets: PlannerPlayer[];
};

export type ChipTipItem = {
  code: FplChipCode;
  half: PlannerChipHalf;
  gameweekId: number;
  gainPts: number;
  /** True when this chip is already explicitly scheduled in the user's draft. */
  scheduled?: boolean;
  /** Context metadata used to render a concise visual reason without verbose prose. */
  playerWebName?: string;
  fixtureLabel?: string;
  playingBenchCount?: number;
  nonPlayingBenchCount?: number;
  blockedReason?: "bench_not_ready";
  hardOrBlankCount?: number;
  horizonEndGw?: number;
  wcReason?: "crisis" | "dgw_setup" | "swing";
  crisisCount?: number;
  dgwTargetGw?: number;
  isDgwChip?: boolean;
  fhReason?: "blank_wave" | "dgw_surge" | "fixture_bottleneck";
  dgwTeamsCount?: number;
  requiresPrecedingWc?: boolean;
};

export type PlannerPriceUrgencyKind =
  | "buy_tonight"
  | "sell_tonight"
  | "safe_to_wait";

export type PlannerPriceSignalEntry = {
  webName: string;
  tonightLikelihood: number;
  /** Optional fresh multi-night price projection snapshot for exact budget-shortfall checks. */
  market?: {
    asOf: string;
    cost: number;
    nights: import("./price-changes-types").PriceNightProjection[];
  };
};

export type PlannerPriceSignalMap = Record<number, PlannerPriceSignalEntry>;

export type PlannerPriceUrgencyResult = {
  urgency: PlannerPriceUrgencyKind;
  playerName: string | null;
  /** Exact shortfall in tenths (£0.1m) if projected overnight moves break the plan's budget. */
  shortfallTenths?: number;
};

export type ChipRadarRecommendation = {
  tips: ChipTipItem[];
  bestBenchBoostGw: { gameweekId: number; benchXpts: number } | null;
  bestTripleCaptainGw: {
    gameweekId: number;
    player: PlannerPlayer;
    playerXpts: number;
    extraTcGain: number;
  } | null;
  expiringHalf1Chips: FplChipCode[];
  gwsLeftInHalf1: number;
  /** Advisory projected DGW/BGW windows in the active chip half (unconfirmed, distinct from official). */
  projectedAdvisories?: ProjectedChipAdvisory[];
};
