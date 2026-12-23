import type { Locale } from "@/i18n/config";
import type { ProjectedChipAdvisory } from "@/lib/planner-intel-types";

export const ASK_GUEST_DAILY_LIMIT = 3;
export const ASK_GUEST_IP_DAILY_LIMIT = 8;
export const ASK_GUEST_IP_BURST_SECONDS = 2;
export const ASK_USER_DAILY_LIMIT = 10;
export const ASK_USER_IP_DAILY_LIMIT = 40;
export const ASK_STAFF_DAILY_LIMIT = 100;
export const ASK_GLOBAL_MINUTE_LIMIT = 90;
export const ASK_GLOBAL_DAILY_LIMIT = 3000;
export const ASK_GLOBAL_WARN_PCT = 75;
export const ASK_GLOBAL_PAUSE_PCT = 90;
export const ASK_THREAD_RETENTION_DAYS = 30;
export const ASK_GUEST_HISTORY_TTL_SECONDS = 60 * 60 * 2;
export const ASK_VISITOR_COOKIE = "doctorfpl_ask_vid";
export const ASK_BURST_SECONDS = 3;
export const ASK_INFLIGHT_TTL_SECONDS = 55;
export const ASK_MAX_REQUEST_BODY_BYTES = 16_384;
export const ASK_MAX_MESSAGE_CHARS = 500;
export const ASK_MAX_HISTORY_TURNS = 8;
export const ASK_MAX_THREAD_TITLE_CHARS = 72;

export type AskQuotaTier = "guest" | "user" | "staff";

export type AskGlobalControlMode = "auto" | "paused" | "force_open";

export type AskExperienceMode = "guided" | "ai";

export type AskServiceStatus = {
  experienceMode: AskExperienceMode;
  paused: boolean;
  reason: "quota_threshold" | "manual_pause" | null;
  mode: AskGlobalControlMode;
  usedToday: number;
  dailyLimit: number;
  usagePct: number;
  warnPct: number;
  pausePct: number;
  resetAtIso: string;
};

export type AskQuotaStatus = {
  allowed: boolean;
  tier: AskQuotaTier;
  used: number;
  limit: number;
  remaining: number;
  resetAtIso: string;
  retryAfterSeconds: number | null;
  reason: "ok" | "daily_limit" | "burst_limit" | "global_limit" | "service_paused";
};

export type AskPositionId = 1 | 2 | 3 | 4;
export type AskChipCode = "WC" | "FH" | "BB" | "TC";
export type AskFdrLevel = 1 | 2 | 3 | 4 | 5;
export type AskRotationRisk = "nailed" | "low" | "medium" | "high" | "out";
export type AskGwPhase = "pre_deadline" | "live" | "finished";
export type AskDraftMode = "auto" | "draft" | "official";
export type AskLiveFixtureStatus = "live" | "upcoming" | "finished";

export type AskFixturePill = {
  gwId: number;
  opponentShort: string;
  isHome: boolean;
  fdr: AskFdrLevel;
  isBlank?: boolean;
};

export type AskPlayerStub = {
  playerId: number;
  code: number;
  webName: string;
  teamId: number;
  teamShort: string;
  teamCode: number;
  positionId: AskPositionId;
  priceTenths: number;
  ownershipPct: number;
  seasonPoints: number;
  status: string;
  chanceOfPlaying: number | null;
};

export type AskCaptaincyCandidate = AskPlayerStub & {
  gwXpts: number;
  haulProb: number;
  opponentShort: string;
  isHome: boolean;
  fdr: AskFdrLevel;
  isDoubleGw: boolean;
  /** Full GW fixtures list (surfaces both opponents on Double Gameweeks). */
  fixtures?: AskFixturePill[];
  roleTag: "safe" | "differential" | "vice" | "option";
  rotationRisk: AskRotationRisk;
  allTimeCapPct: number | null;
  isOwned: boolean;
  isCurrentCaptain: boolean;
  isCurrentVice: boolean;
};

export type AskCaptaincyGridBlock = {
  kind: "captaincy_grid";
  gwId: number;
  scopedToSquad: boolean;
  candidates: AskCaptaincyCandidate[];
};

export type AskTransferMoveItem = {
  out: AskPlayerStub;
  in: AskPlayerStub;
  outSellingPriceTenths: number;
  inCostTenths: number;
  /** Optional individual move delta over the bundle horizon (multi-move evaluator). */
  moveHorizonDelta?: number;
  moveGwDelta?: number;
};

export type AskTransferPlanItem = {
  rank: 1 | 2;
  moves: AskTransferMoveItem[];
  gwXptsGain: number;
  horizonXptsGain: number;
  horizonGws: number;
  hitCost: number;
  netGain: number;
  bankAfterTenths: number;
  priceUrgency: "buy_tonight" | "sell_tonight" | "safe_to_wait" | null;
  /** Exact player name triggering `buy_tonight` or `sell_tonight` urgency (critical for 2-move combos). */
  priceUrgencyPlayer?: string | null;
  plannerHref: string;
};

export type AskIllegalMoveReason =
  | "club_cap_exceeded"
  | "unaffordable"
  | "wrong_position"
  | "player_unavailable"
  | "already_owned"
  | "not_owned";

export type AskTransferPlanBlock = {
  kind: "transfer_plan";
  gwId: number;
  horizonGws: number;
  freeTransfers: number;
  bankTenths: number;
  verdict:
    | "make_move"
    | "keep_squad"
    | "roll"
    | "hit_worth_it"
    | "target_route"
    | "crisis_chip"
    | "balance_budget";
  /** Optional presentation mode (`evaluate` for user-proposed swap checks vs `recommend` for engine plans). */
  mode?: "recommend" | "evaluate";
  /** Populated in `evaluate` mode when the proposed swap violates FPL rules or targets an unavailable player. */
  illegalReasons?: AskIllegalMoveReason[];
  /** Optional simulated chip override (`wildcard` | `freehit`) when evaluating a multi-move bundle. */
  chipOverride?: "wildcard" | "freehit" | null;
  /** Populated when `verdict === "crisis_chip"` so Ask Doctor matches Team Planner's WC/FH crisis call 100%. */
  recommendedChipCode?: "wildcard" | "freehit" | null;
  /** Specific trigger behind `crisis_chip` (`injuries_crisis`, `blank_wave`, `squad_collision`, `gw_bottleneck`, `horizon_decay`). */
  recommendedChipReason?:
    | "injuries_crisis"
    | "blank_wave"
    | "squad_collision"
    | "gw_bottleneck"
    | "horizon_decay"
    | null;
  /** Count of flagged/blank/colliding/decaying squad players triggering `crisis_chip`. */
  crisisCount?: number;
  /** Active planned-chip context from Team Planner draft (dead-end WC / skip FH / prep BB). */
  plannedChipContext?: {
    kind: "dead_end_wc" | "skip_fh" | "prep_bb";
    chipGw: number;
  } | null;
  /** Multi-GW `Roll -> 2 Free Transfers` lookahead tip when holding 1..4 FT. */
  rollIntoNextGwTip?: {
    nextGw: number;
    nextGwFreeTransfers: number;
    moves: string[];
    nextGwHorizonGain: number;
    hasDgwTarget: boolean;
  } | null;
  plans: AskTransferPlanItem[];
};

export type AskComparePlayerItem = AskPlayerStub & {
  gwXpts: number;
  horizonXpts: number;
  haulProb: number;
  form: number;
  xgiPer90: number;
  defconPer90: number;
  rotationRisk: AskRotationRisk;
  tacticalTags: string[];
  nextFixtures: AskFixturePill[];
};

export type AskPlayerCompareBlock = {
  kind: "player_compare";
  gwId: number;
  horizonGws: number;
  players: AskComparePlayerItem[];
  compareHref: string | null;
};

export type AskScoutSortBy =
  | "gw_xpts"
  | "horizon_xpts"
  | "haul_prob"
  | "form"
  | "defcon"
  | "differential"
  | "value_per_million"
  | "value"
  | "price_desc"
  | "price_asc"
  | "total_points"
  | "event_points"
  | "goals"
  | "assists"
  | "xgi"
  | "ownership_desc"
  | "transfers_in"
  | "transfers_out"
  | "clean_sheets"
  | "saves"
  | "bonus"
  | "cost_change_season";

export type AskScoutPlayerItem = AskPlayerStub & {
  gwXpts: number;
  horizonXpts: number;
  haulProb: number;
  form: number;
  defconPer90: number;
  tacticalTags: string[];
  clubCapBlocked?: boolean;
  nextFixtures: AskFixturePill[];
  /** Optional rich factual stats for contextual leaderboard cards. */
  goals?: number;
  assists?: number;
  cleanSheets?: number;
  saves?: number;
  bonus?: number;
  eventPoints?: number;
  xgi?: number;
  transfersInEvent?: number;
  transfersOutEvent?: number;
  costChangeStart?: number;
  minutes?: number;
  penaltiesOrder?: number | null;
};

export type AskScoutListBlock = {
  kind: "scout_list";
  gwId: number;
  horizonGws: number;
  sortBy: AskScoutSortBy;
  /** `recommend` excludes injured/3-per-club targets; `leaderboard` ranks the true live PL pool. */
  mode?: "recommend" | "leaderboard";
  positionId: AskPositionId | null;
  maxPriceTenths: number | null;
  minPriceTenths?: number | null;
  clubShort?: string | null;
  players: AskScoutPlayerItem[];
};

export type AskLeagueClubRow = {
  teamId: number;
  teamCode: number;
  teamShort: string;
  teamName: string;
  leagueRank: number;
  played: number;
  points: number;
  recent5Gf: number;
  recent5Ga: number;
  attackStrengthRatio: number;
  defenceLeakinessRatio: number;
};

export type AskClubSetPieceEntry = {
  teamShort: string;
  teamCode: number;
  penalties: Array<{
    playerId: number;
    webName: string;
    order: number;
    status: string;
  }>;
  corners: Array<{ playerId: number; webName: string; order: number }>;
  freekicks: Array<{ playerId: number; webName: string; order: number }>;
};

export type AskLeagueIntelBlock = {
  kind: "league_intel";
  mode: "standings" | "attack_defense" | "set_pieces";
  focusClubShort: string | null;
  clubs: AskLeagueClubRow[];
  setPieces: AskClubSetPieceEntry[];
};

export type AskLineupAlert = {
  severity: "danger" | "warn" | "info";
  code:
    | "injured_starter"
    | "injured_bench"
    | "doubtful_starter"
    | "yellow_tightrope"
    | "price_drop_risk"
    | "idle_bank"
    | "rotation_risk";
  playerId?: number;
  playerName?: string;
  detailValue?: string;
};

export type AskLineupStarterItem = AskPlayerStub & {
  gwXpts: number;
  opponentShort: string;
  isHome: boolean;
  fdr: AskFdrLevel;
  isDoubleGw?: boolean;
};

export type AskLineupAuditBlock = {
  kind: "lineup_audit";
  gwId: number;
  expertRatingPct: number;
  formation: string;
  projectedXiXpts: number;
  captain: AskPlayerStub;
  vice: AskPlayerStub;
  /** Optimal 11 starters ordered GKP -> DEF -> MID -> FWD for instant visual verification. */
  starters?: AskLineupStarterItem[];
  benchOrder: AskPlayerStub[];
  alerts: AskLineupAlert[];
  plannerHref: string;
};

export type AskChipWindowItem = {
  chip: AskChipCode;
  available: boolean;
  recommendedGw: number | null;
  score: number;
  status: "fire_now" | "target_window" | "hold" | "blocked" | "used" | "scheduled";
  blockedReason: string | null;
  highlightPlayerName: string | null;
  highlightGainPts: number | null;
  /** Chip season half (`1` = GW1..19, `2` = GW20..38) matching Team Planner Chip Radar 100%. */
  half?: 1 | 2;
  /** True when the Half-1 chip was already played and this card previews the Half-2 window. */
  usedInHalf1?: boolean;
  isDgwChip?: boolean;
  fixtureLabel?: string | null;
  wcReason?: "crisis" | "dgw_setup" | "swing" | null;
  dgwTargetGw?: number | null;
  horizonEndGw?: number | null;
  crisisCount?: number | null;
  fhReason?: "blank_wave" | "dgw_surge" | "fixture_bottleneck" | null;
  dgwTeamsCount?: number | null;
  hardOrBlankCount?: number | null;
  playingBenchCount?: number | null;
  nonPlayingBenchCount?: number | null;
  requiresPrecedingWc?: boolean;
};

export type AskChipStrategyBlock = {
  kind: "chip_strategy";
  currentGwId: number;
  chips: AskChipWindowItem[];
  /** Unconfirmed admin-curated projected DGW/BGW advisories matching Team Planner Chip Radar. */
  projectedAdvisories?: ProjectedChipAdvisory[];
};

export type AskIntelItem = {
  source:
    | "press_conference"
    | "predicted_lineup"
    | "doctor_note"
    | "editorial"
    | "injury";
  title: string;
  snippet: string;
  clubShort: string | null;
  clubCode: number | null;
  gwId: number | null;
  updatedAtIso: string | null;
  href: string;
  credibility: string | null;
};

export type AskDoctorIntelBlock = {
  kind: "doctor_intel";
  items: AskIntelItem[];
};

export type AskLiveThreatItem = AskPlayerStub & {
  livePoints: number;
  eoPct: number;
  rankSwing: number;
};

export type AskLiveImpactBlock = {
  kind: "live_impact";
  gwId: number;
  mode: "summary" | "threats" | "what_if" | "all_time";
  livePoints: number | null;
  safetyScore: number | null;
  liveRank: number | null;
  rankDelta: number | null;
  arrow: "green" | "red" | "flat" | null;
  threats: AskLiveThreatItem[];
  whatIfSummary: {
    playerName: string;
    eventLabel: string;
    pointsDelta: number;
    projectedRank: number;
    rankSwing: number;
  } | null;
  allTimeTopCaptains: Array<{
    playerId: number;
    webName: string;
    teamShort: string;
    pct: number;
  }>;
  liveHref: string;
};

export type AskPriceMoverItem = AskPlayerStub & {
  progressPct: number;
  tonightLikelihood: number;
  direction: "rise" | "fall" | "stable";
  shieldStatus?: "danger_drop" | "profit_unlock" | "safe_buffer" | "locked" | null;
  sellingPriceTenths?: number | null;
};

export type AskPriceOutlookBlock = {
  kind: "price_outlook";
  scope: "my_squad" | "risers" | "fallers" | "players" | "both";
  nextDeadlineIso: string | null;
  risers: AskPriceMoverItem[];
  fallers: AskPriceMoverItem[];
  focusPlayers: AskPriceMoverItem[];
  pricesHref: string;
};

export type AskLinkFplPromptBlock = {
  kind: "link_fpl_prompt";
  reason: "squad_needed" | "live_needed";
};

export type AskGuidedCategoryKey =
  | "my_team"
  | "market"
  | "fixtures_clubs"
  | "intel"
  | "exclusive"
  | "site_guide";

export type AskFaqCategoryEnum =
  | "MY_TEAM"
  | "MARKET"
  | "FIXTURES_CLUBS"
  | "INTEL"
  | "EXCLUSIVE"
  | "SITE_GUIDE";

export type AskCustomFaqDto = {
  id: string;
  category: AskFaqCategoryEnum;
  questionAr: string;
  questionEn: string;
  answerAr: string;
  answerEn: string;
  ctaLabelAr: string | null;
  ctaLabelEn: string | null;
  ctaHref: string | null;
  sortOrder: number;
  active: boolean;
  updatedAt: string;
};

export type AskExclusiveCategorySlug =
  | "footballers"
  | "all-time"
  | "arab-creators"
  | "fpl-creators";

export type AskExclusiveStarDigest = {
  slug: string;
  categorySlug: AskExclusiveCategorySlug;
  nameAr: string;
  nameEn: string;
  photoUrl: string | null;
  avatarKey: string;
  clubCode: number | null;
  allTimeRank: number | null;
  privacyShield: boolean;
  gwId: number | null;
  gwPoints: number | null;
  transferCost: number;
  totalPoints: number | null;
  /** Compact formatted overall rank matching the star's profile page (`1.20M`, `75K`, `4.2K`). Strictly null when `privacyShield === true`. */
  overallRankCompact: string | null;
  /** Compact formatted GW rank delta (`12K`, `4.2K`). Strictly null when `privacyShield === true` or delta is 0. */
  rankDeltaCompact: string | null;
  /** Rank movement arrow vs previous GW (`up` = green, `down` = red). Strictly null when `privacyShield === true`. */
  rankArrow: "up" | "down" | null;
  /** @deprecated Legacy raw overall rank kept optional only for cached turns; new payloads strictly send `overallRankCompact`. */
  overallRank?: number | null;
  activeChip: AskChipCode | null;
  captainName: string | null;
  captainPoints: number | null;
  captainCode: number | null;
  viceName: string | null;
  transfersSummary: Array<{ outName: string; inName: string }>;
  isLive: boolean;
  href: string;
};

export type AskExclusiveSnapshotBlock = {
  kind: "exclusive_snapshot";
  mode: "star_spotlight" | "category_board" | "all_time_consensus";
  gwId: number | null;
  categorySlug: AskExclusiveCategorySlug;
  isLive: boolean;
  spotlight: AskExclusiveStarDigest | null;
  stars: AskExclusiveStarDigest[];
  consensus: {
    managersCount: number;
    mostCaptained: Array<{
      webName: string;
      code: number;
      teamCode: number;
      percent: number;
    }>;
    mostSelected: Array<{
      webName: string;
      code: number;
      teamCode: number;
      percent: number;
    }>;
    mostTransferredIn: Array<{
      webName: string;
      code: number;
      teamCode: number;
      percent: number;
    }>;
    mostTransferredOut: Array<{
      webName: string;
      code: number;
      teamCode: number;
      percent: number;
    }>;
    chipsUsage: Array<{ chip: AskChipCode; usedPercent: number }>;
  } | null;
  exploreHref: string;
};

export type AskFixtureCardItem = {
  id: number;
  gwId?: number | null;
  kickoffIso: string | null;
  homeShort: string;
  homeCode: number;
  awayShort: string;
  awayCode: number;
  homeScore: number | null;
  awayScore: number | null;
  started: boolean;
  finished: boolean;
  homeFdr: AskFdrLevel;
  awayFdr: AskFdrLevel;
};

export type AskFixturesSummaryBlock = {
  kind: "fixtures_summary";
  gwId: number;
  deadlineIso: string | null;
  focusClubShort: string | null;
  fixtures: AskFixtureCardItem[];
  fixturesHref: string;
};

export type AskDreamTeamPlayerDigest = {
  id: number;
  code: number;
  webName: string;
  teamShort: string;
  teamCode: number;
  positionId: AskPositionId;
  points: number;
  isTopPlayer: boolean;
  priceTenths: number;
};

export type AskDreamTeamBlock = {
  kind: "dream_team_card";
  mode: "gw" | "overall";
  gwId: number | null;
  formation: string;
  totalPoints: number;
  averageGwScore: number | null;
  highestGwScore: number | null;
  isProvisional: boolean;
  players: AskDreamTeamPlayerDigest[];
  dreamTeamHref: string;
};

export type AskSiteGuideAction = {
  labelAr: string;
  labelEn: string;
  href: string;
  primary?: boolean;
};

export type AskFdrSwingRow = {
  tier: "easy" | "hard";
  teamShort: string;
  teamName: string;
  teamCode: number;
  avgDifficulty: number;
  fixtures: AskFixturePill[];
};

export type AskSiteGuideBlock = {
  kind: "site_guide_card";
  badgeKey: AskGuidedCategoryKey;
  titleAr: string;
  titleEn: string;
  highlightsAr: string[];
  highlightsEn: string[];
  fdrRows?: AskFdrSwingRow[];
  actions: AskSiteGuideAction[];
};

export type AskSpecialGwClubDigest = {
  teamId: number;
  teamCode: number;
  teamShort: string;
  fixtureCount: number;
};

export type AskSpecialGwItem = {
  gwId: number;
  kind: "dgw" | "bgw" | "mixed";
  dgwClubs: AskSpecialGwClubDigest[];
  bgwClubs: AskSpecialGwClubDigest[];
  ownedDgwPlayers: string[];
  ownedBgwPlayers: string[];
  chipHint: "TC" | "BB" | "FH" | null;
  /** True for unconfirmed admin-curated projected windows before official FPL scheduling. */
  isProjected?: boolean;
  probabilityPct?: number;
  noteAr?: string;
  noteEn?: string;
};

export type AskSpecialGwsBlock = {
  kind: "special_gws";
  fromGw: number;
  toGw: number;
  linked: boolean;
  items: AskSpecialGwItem[];
  plannerHref: string;
};

export type AskUiBlock =
  | AskCaptaincyGridBlock
  | AskTransferPlanBlock
  | AskPlayerCompareBlock
  | AskScoutListBlock
  | AskLineupAuditBlock
  | AskChipStrategyBlock
  | AskDoctorIntelBlock
  | AskLiveImpactBlock
  | AskPriceOutlookBlock
  | AskLeagueIntelBlock
  | AskLinkFplPromptBlock
  | AskExclusiveSnapshotBlock
  | AskFixturesSummaryBlock
  | AskSpecialGwsBlock
  | AskDreamTeamBlock
  | AskSiteGuideBlock;

export type AskGuidedPickerKind =
  | "my_squad_player"
  | "evaluate_transfer"
  | "buy_target_player"
  | "start_vs_bench"
  | "scout_filter"
  | "single_player"
  | "compare_two_players"
  | "live_what_if_player"
  | "club"
  | "exclusive_star"
  | "leaderboard_metric"
  | "exclusive_category"
  | "dream_team_mode";

export type AskGuidedQuestionItem = {
  id: string;
  /** Optional unique key identifying a dynamically diagnosed squad signal (for clean deduplication). */
  signalKey?: string;
  category: AskGuidedCategoryKey;
  labelAr: string;
  labelEn: string;
  subtitleAr?: string;
  subtitleEn?: string;
  requiresSquad?: boolean;
  personalizedBadge?: boolean;
  urgent?: boolean;
  isCustomFaq?: boolean;
  pickerKind?: AskGuidedPickerKind;
  params?: Record<string, string | number>;
};

export type AskGuidedClubOption = {
  id: number;
  code: number;
  shortName: string;
  name: string;
  /** Pre-normalized bilingual Arabic + English search tokens. */
  searchText?: string;
};

export type AskGuidedPlayerOption = {
  id: number;
  code: number;
  webName: string;
  teamShort: string;
  teamCode: number;
  positionId: AskPositionId;
  priceTenths: number;
  /** Squad member's actual FPL selling price in tenths (when owned). */
  sellingPriceTenths?: number;
  ownershipPct: number;
  status: string;
  isOwned?: boolean;
  /** Real-time match status in the active live GW (`live` | `upcoming` | `finished`). */
  liveFixtureStatus?: AskLiveFixtureStatus;
  /** Pre-normalized bilingual Arabic + English + phonetic aliases search tokens. */
  searchText?: string;
};

export type AskGuidedExclusiveStarOption = {
  slug: string;
  categorySlug: AskExclusiveCategorySlug;
  nameAr: string;
  nameEn: string;
  allTimeRank: number | null;
  latestGwPoints: number | null;
  clubCode: number | null;
  photoUrl: string | null;
  avatarKey: string;
};

export type AskGuidedBootstrapData = {
  featured: AskGuidedQuestionItem[];
  questions: AskGuidedQuestionItem[];
  mySquadPlayers: AskGuidedPlayerOption[];
  /** Actual official locked squad for the active live GW (independent of any next-GW Planner draft). */
  liveSquadPlayers?: AskGuidedPlayerOption[];
  plClubs: AskGuidedClubOption[];
  topPlayersPool: AskGuidedPlayerOption[];
  exclusiveStars: AskGuidedExclusiveStarOption[];
};

export type AskGuidedFollowUpAction = {
  questionId: string;
  labelAr: string;
  labelEn: string;
  params?: Record<string, string | number>;
  /** Optional interactive picker to open instead of executing immediately. */
  pickerKind?: AskGuidedPickerKind;
};

export type AskGuidedAnswerPayload = {
  questionId: string;
  questionTextAr: string;
  questionTextEn: string;
  answerAr: string;
  answerEn: string;
  blocks: AskUiBlock[];
  followUps: AskGuidedFollowUpAction[];
  gwId: number;
  personalized: boolean;
};

export type AskToolStepKey =
  | "checking_squad"
  | "computing_captaincy"
  | "solving_transfers"
  | "comparing_players"
  | "scouting_market"
  | "auditing_lineup"
  | "evaluating_chips"
  | "checking_prices"
  | "checking_fixtures"
  | "checking_league_intel"
  | "reading_doctor_intel"
  | "checking_live_rank";

export type AskStreamEvent =
  | { type: "status"; step: AskToolStepKey }
  | { type: "block"; block: AskUiBlock }
  | { type: "replace_blocks"; blocks: AskUiBlock[] }
  | { type: "delta"; text: string }
  | { type: "final_text"; text: string }
  | { type: "followups"; prompts: string[] }
  | {
      type: "thread";
      threadId: string;
      messageId: string | null;
      title: string;
    }
  | { type: "quota"; quota: AskQuotaStatus }
  | { type: "done" }
  | {
      type: "error";
      code:
        | "quota_exceeded"
        | "burst_limited"
        | "service_paused"
        | "invalid_input"
        | "upstream_unavailable"
        | "internal_error";
      quota?: AskQuotaStatus;
      serviceStatus?: AskServiceStatus;
    };

export type AskThreadSummary = {
  id: string;
  title: string;
  locale: Locale;
  fplManagerId: number | null;
  lastActiveAt: string;
  createdAt: string;
};

export type AskMessageDto = {
  id: string;
  role: "user" | "assistant";
  content: string;
  blocks: AskUiBlock[];
  followUps: string[];
  toolsUsed: string[];
  locale: Locale;
  createdAt: string;
  feedbackHelpful: boolean | null;
};

export type AskManagerBadge = {
  managerId: number;
  teamName: string;
  managerName: string;
  overallRank: number | null;
  bankTenths: number | null;
  freeTransfers: number | null;
  gwId: number;
  source: "account" | "guest";
  /** Whether Ask Doctor is reading the user's active Team Planner draft or official FPL squad. */
  squadMode?: "draft" | "official";
  /** True when the signed-in user has a matching saved Team Planner draft with active moves/chips. */
  hasPlannerDraft?: boolean;
  /** Name of the matching Team Planner draft (for toggle tooltip/accessibility). */
  activeDraftName?: string | null;
  /** Count of planned transfer moves in the open GW and future GWs inside the matching draft. */
  draftPlannedMovesCount?: number;
  /** Count of planned chips in the open GW and future GWs inside the matching draft. */
  draftPlannedChipsCount?: number;
};

export type AskStarterPrompt = {
  id: string;
  label: string;
  prompt: string;
  category: "captaincy" | "transfer" | "audit" | "intel" | "live" | "chips";
};

export type AskUserAvatarProfile = {
  name: string;
  email?: string | null;
  image: string | null;
};

export type AskBootstrapPayload = {
  gwId: number;
  gwPhase: AskGwPhase;
  deadlineIso: string | null;
  signedIn: boolean;
  isStaff?: boolean;
  user?: AskUserAvatarProfile | null;
  quota: AskQuotaStatus;
  serviceStatus: AskServiceStatus;
  manager: AskManagerBadge | null;
  starters: AskStarterPrompt[];
  threads: AskThreadSummary[];
  guided?: AskGuidedBootstrapData;
};

export type AskChatHistoryTurn = {
  role: "user" | "assistant";
  content: string;
  /** Compact server-generated digest of UI cards rendered on this assistant turn for multi-turn recall. */
  cardSummary?: string;
};

export type AskChatRequest = {
  message: string;
  locale: Locale;
  threadId?: string | null;
  fplManagerId?: number | null;
  draftMode?: AskDraftMode;
  /** Opaque client-generated UUID scoping server-side Redis guest history per chat session. */
  guestSessionId?: string | null;
  /** Deprecated: ignored by server (guest history is strictly stored server-side). */
  guestHistory?: AskChatHistoryTurn[];
};

const VALID_BLOCK_KINDS = new Set<AskUiBlock["kind"]>([
  "captaincy_grid",
  "transfer_plan",
  "player_compare",
  "scout_list",
  "lineup_audit",
  "chip_strategy",
  "doctor_intel",
  "live_impact",
  "price_outlook",
  "league_intel",
  "link_fpl_prompt",
  "exclusive_snapshot",
  "fixtures_summary",
  "special_gws",
  "dream_team_card",
  "site_guide_card",
]);

export function isAskUiBlock(value: unknown): value is AskUiBlock {
  if (!value || typeof value !== "object") return false;
  const candidate = value as { kind?: unknown };
  return (
    typeof candidate.kind === "string" &&
    VALID_BLOCK_KINDS.has(candidate.kind as AskUiBlock["kind"])
  );
}

export function parseAskUiBlocks(raw: unknown): AskUiBlock[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isAskUiBlock);
}

export function parseAskFollowUps(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
    .slice(0, 4);
}
