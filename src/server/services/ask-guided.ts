import { format, getDictionary } from "@/i18n/dictionaries";
import {
  CLUB_SYNONYMS,
  EXTRA_PLAYER_ALIASES,
} from "@/lib/ask-entity-resolver";
import {
  type AskChipCode,
  type AskDoctorIntelBlock,
  type AskDreamTeamBlock,
  type AskExclusiveCategorySlug,
  type AskExclusiveSnapshotBlock,
  type AskExclusiveStarDigest,
  type AskFdrLevel,
  type AskFdrSwingRow,
  type AskFixtureCardItem,
  type AskFixturePill,
  type AskFixturesSummaryBlock,
  type AskGuidedAnswerPayload,
  type AskGuidedBootstrapData,
  type AskGuidedClubOption,
  type AskGuidedExclusiveStarOption,
  type AskGuidedFollowUpAction,
  type AskGuidedPlayerOption,
  type AskGuidedQuestionItem,
  type AskLiveImpactBlock,
  type AskPositionId,
  type AskScoutSortBy,
  type AskSiteGuideBlock,
  type AskSpecialGwClubDigest,
  type AskSpecialGwItem,
  type AskSpecialGwsBlock,
  type AskUiBlock,
} from "@/lib/ask-types";
import {
  categoryFromSlug,
  EXCLUSIVE_CATEGORIES,
  formatExclusiveCompactDelta,
  formatExclusiveCompactRank,
  type ExclusiveCategoryKey,
  type ExclusiveStarCardItem,
  type ExclusiveStarDetailData,
} from "@/lib/exclusive-teams-types";
import {
  buildFdrMatrixRows,
  resolveWindowGameweeks,
} from "@/lib/fdr-model";
import { normalizeSearchToken, playerArabicFallback } from "@/lib/player-names";
import { DEFAULT_DOCTOR_HORIZON_GWS, FPL_FINAL_GW } from "@/lib/planner-engine";
import {
  faqCategoryToGuidedKey,
  getActiveAskCustomFaqById,
  getActiveAskCustomFaqs,
} from "@/server/services/ask-faqs";
import {
  composeAllTimeConsensusOrCompareReply,
  composeBestTransferReply,
  composeBuyRouteReply,
  composeCaptaincyReply,
  composeChipsReply,
  composeCompareOrStartBenchReply,
  composeDoctorIntelReply,
  composeEvaluateTransferReply,
  composeLineupAuditReply,
  composeLiveRankReply,
  composePlayerDossierReply,
  composePriceOutlookReply,
  composeReplacePlayerReply,
  composeScoutReply,
} from "@/server/services/ask-guided-composer";
import {
  diagnoseSquadSignals,
  selectFeaturedGuidedQuestions,
  selectLiveWhatIfSpotlightPlayer,
} from "@/server/services/ask-squad-signals";
import { buildClubDossierSummary } from "@/server/services/ask-tactical-insights";
import {
  executeAskTool,
  type AskSessionContext,
} from "@/server/services/ask-tools";
import { loadDreamTeamBoard } from "@/server/services/dream-team";
import { queryFdrDataset } from "@/server/services/fdr";
import { queryGameweekFixtures } from "@/server/services/fixtures";
import { loadInjuriesBoard } from "@/server/services/injuries";
import { loadPriceChangesBoard } from "@/server/services/price-changes";

async function loadExclusiveService() {
  try {
    return await import("@/server/services/exclusive-teams");
  } catch {
    return null;
  }
}

const arGuided = () => getDictionary("ar").ask.guided;
const enGuided = () => getDictionary("en").ask.guided;

const numFmt = new Intl.NumberFormat("en-US");

function clampFdr(val: number | null | undefined): AskFdrLevel {
  if (val === 1 || val === 2 || val === 3 || val === 4 || val === 5) return val;
  return 3;
}

function toPosId(val: number): AskPositionId {
  if (val === 1 || val === 2 || val === 3 || val === 4) return val;
  return 3;
}

function formatBank(tenths: number): string {
  return `£${(tenths / 10).toFixed(1)}m`;
}

function categoryLabelPair(slug: AskExclusiveCategorySlug): {
  ar: string;
  en: string;
} {
  const arP = arGuided().pickers;
  const enP = enGuided().pickers;
  switch (slug) {
    case "footballers":
      return { ar: arP.catFootballers, en: enP.catFootballers };
    case "arab-creators":
      return { ar: arP.catArabCreators, en: enP.catArabCreators };
    case "fpl-creators":
      return { ar: arP.catFplCreators, en: enP.catFplCreators };
    case "all-time":
    default:
      return { ar: arP.catAllTime, en: enP.catAllTime };
  }
}

function metricLabelPair(sortBy: AskScoutSortBy): { ar: string; en: string } {
  const arP = arGuided().pickers;
  const enP = enGuided().pickers;
  switch (sortBy) {
    case "event_points":
      return { ar: arP.metricEventPoints, en: enP.metricEventPoints };
    case "price_desc":
      return { ar: arP.metricPriceDesc, en: enP.metricPriceDesc };
    case "goals":
      return { ar: arP.metricGoals, en: enP.metricGoals };
    case "assists":
      return { ar: arP.metricAssists, en: enP.metricAssists };
    case "xgi":
      return { ar: arP.metricXgi, en: enP.metricXgi };
    case "clean_sheets":
      return { ar: arP.metricCleanSheets, en: enP.metricCleanSheets };
    case "transfers_in":
      return { ar: arP.metricTransfersIn, en: enP.metricTransfersIn };
    case "ownership_desc":
      return { ar: arP.metricOwnership, en: enP.metricOwnership };
    case "value_per_million":
      return { ar: arP.metricValue, en: enP.metricValue };
    case "total_points":
    default:
      return { ar: arP.metricTotalPoints, en: enP.metricTotalPoints };
  }
}

function buildCompactExclusiveRankFields(
  privacyShield: boolean,
  overallRank: number | null,
  rankDelta: number | null
): {
  overallRankCompact: string | null;
  rankDeltaCompact: string | null;
  rankArrow: "up" | "down" | null;
} {
  if (privacyShield || overallRank === null) {
    return {
      overallRankCompact: null,
      rankDeltaCompact: null,
      rankArrow: null,
    };
  }
  const hasDelta = rankDelta !== null && rankDelta !== 0;
  return {
    overallRankCompact: formatExclusiveCompactRank(overallRank),
    rankDeltaCompact: hasDelta ? formatExclusiveCompactDelta(rankDelta) : null,
    rankArrow: hasDelta ? (rankDelta > 0 ? "up" : "down") : null,
  };
}

function starCardToDigest(star: ExclusiveStarCardItem): AskExclusiveStarDigest {
  const rankFields = buildCompactExclusiveRankFields(
    star.privacyShield,
    star.overallRank,
    star.rankDelta
  );
  return {
    slug: star.slug,
    categorySlug: star.categorySlug,
    nameAr: star.nameAr,
    nameEn: star.nameEn,
    photoUrl: star.photoUrl,
    avatarKey: star.avatarKey,
    clubCode: star.clubCode,
    allTimeRank: star.allTimeRank,
    privacyShield: star.privacyShield,
    gwId: star.latestGwId,
    gwPoints: star.latestGwPoints,
    transferCost: star.latestTransferCost,
    totalPoints: star.totalPoints,
    ...rankFields,
    activeChip: (star.latestActiveChip as AskChipCode | null) ?? null,
    captainName: star.latestCaptain?.webName ?? null,
    captainPoints: star.latestCaptain?.points ?? null,
    captainCode: star.latestCaptain?.code ?? null,
    viceName: null,
    transfersSummary: [],
    isLive: star.isLiveGw,
    href: `/exclusive-teams/${star.categorySlug}/${star.slug}`,
  };
}

function starDetailToDigest(
  detail: ExclusiveStarDetailData
): AskExclusiveStarDigest {
  const star = detail.star;
  const gw = detail.activeGw;
  const rankFields = buildCompactExclusiveRankFields(
    star.privacyShield,
    gw?.overallRank ?? null,
    gw?.rankDelta ?? null
  );
  return {
    slug: star.slug,
    categorySlug: star.categorySlug,
    nameAr: star.nameAr,
    nameEn: star.nameEn,
    photoUrl: star.photoUrl,
    avatarKey: star.avatarKey,
    clubCode: star.clubCode,
    allTimeRank: star.allTimeRank,
    privacyShield: star.privacyShield,
    gwId: gw?.gameweekId ?? null,
    gwPoints: gw?.gwPoints ?? null,
    transferCost: gw?.transferCost ?? 0,
    totalPoints: gw?.totalPoints ?? null,
    ...rankFields,
    activeChip: (gw?.activeChip as AskChipCode | null) ?? null,
    captainName: gw?.captain?.webName ?? null,
    captainPoints: gw?.captain?.displayPoints ?? null,
    captainCode: gw?.captain?.code ?? null,
    viceName: gw?.vice?.webName ?? null,
    transfersSummary: (gw?.transfers ?? []).slice(0, 4).map((t) => ({
      outName: t.outPlayer.webName,
      inName: t.inPlayer.webName,
    })),
    isLive: gw?.isLive ?? false,
    href: `/exclusive-teams/${star.categorySlug}/${star.slug}`,
  };
}

/**
 * Loads all active Exclusive Team stars across the 4 curated categories using
 * the zero-leak read service (`getExclusiveCategoryBoard`). Never exposes IDs.
 */
async function loadAllExclusiveStarOptions(): Promise<
  AskGuidedExclusiveStarOption[]
> {
  const exclusiveSvc = await loadExclusiveService();
  if (!exclusiveSvc) return [];
  const boards = await Promise.all(
    EXCLUSIVE_CATEGORIES.map((cat) =>
      exclusiveSvc.getExclusiveCategoryBoard(cat.key).catch(() => null)
    )
  );
  const out: AskGuidedExclusiveStarOption[] = [];
  for (const board of boards) {
    if (!board) continue;
    for (const s of board.stars) {
      out.push({
        slug: s.slug,
        categorySlug: s.categorySlug,
        nameAr: s.nameAr,
        nameEn: s.nameEn,
        allTimeRank: s.allTimeRank,
        latestGwPoints: s.latestGwPoints,
        clubCode: s.clubCode,
        photoUrl: s.photoUrl,
        avatarKey: s.avatarKey,
      });
    }
  }
  return out;
}

function buildClubSearchText(team: {
  shortName: string;
  name: string;
  nameAr?: string | null;
}): string {
  const tokens = new Set<string>();
  const add = (raw: string | null | undefined) => {
    if (!raw) return;
    const norm = normalizeSearchToken(raw);
    if (norm.length > 0) tokens.add(norm);
  };
  add(team.shortName);
  add(team.name);
  add(team.nameAr);
  for (const syn of CLUB_SYNONYMS[team.shortName.toUpperCase()] ?? []) {
    add(syn);
  }
  return Array.from(tokens).join(" ");
}

function buildPlayerAliasIndex(): {
  byWebAndTeam: Map<string, string[]>;
  byWebGlobal: Map<string, string[]>;
} {
  const byWebAndTeam = new Map<string, string[]>();
  const byWebGlobal = new Map<string, string[]>();
  for (const spec of EXTRA_PLAYER_ALIASES) {
    const key = normalizeSearchToken(spec.targetWebKey);
    const aliasNorm = normalizeSearchToken(spec.alias);
    if (!key || !aliasNorm) continue;
    if (spec.teamShort) {
      const composite = `${key}|${spec.teamShort.toUpperCase()}`;
      const list = byWebAndTeam.get(composite) ?? [];
      list.push(aliasNorm);
      byWebAndTeam.set(composite, list);
    } else {
      const list = byWebGlobal.get(key) ?? [];
      list.push(aliasNorm);
      byWebGlobal.set(key, list);
    }
  }
  return { byWebAndTeam, byWebGlobal };
}

function buildPlayerSearchText(
  p: {
    webName: string;
    webNameAr?: string | null;
    firstName?: string;
    secondName?: string;
    team: { shortName: string; name: string; nameAr?: string | null };
  },
  aliasIndex: ReturnType<typeof buildPlayerAliasIndex>
): string {
  const tokens = new Set<string>();
  const add = (raw: string | null | undefined) => {
    if (!raw) return;
    const norm = normalizeSearchToken(raw);
    if (norm.length > 0) tokens.add(norm);
  };
  add(p.webName);
  add(p.firstName);
  add(p.secondName);
  add(playerArabicFallback(p.webName, p.webNameAr));
  add(p.team.shortName);
  add(p.team.name);
  add(p.team.nameAr);

  const webKey = normalizeSearchToken(p.webName);
  const teamShort = p.team.shortName.toUpperCase();
  for (const a of aliasIndex.byWebAndTeam.get(`${webKey}|${teamShort}`) ?? []) {
    tokens.add(a);
  }
  for (const a of aliasIndex.byWebGlobal.get(webKey) ?? []) {
    tokens.add(a);
  }
  return Array.from(tokens).join(" ");
}

/**
 * Builds the zero-AI Guided Ask Doctor bootstrap payload:
 * - 4 contextual Featured Smart Picks (squad urgency / GW phase / All-Time #1)
 * - Complete full-site curated question catalog across all 6 sections
 * - All active Admin Custom Q&As merged seamlessly into their assigned category
 * - Full bilingual picker datasets (user's 15 players, all 20 PL clubs, ALL ~679
 *   PL players with normalized AR/EN searchText, and all Exclusive Teams stars)
 */
export async function buildAskGuidedBootstrap(
  ctx: AskSessionContext
): Promise<AskGuidedBootstrapData> {
  const arQ = arGuided().questions;
  const enQ = enGuided().questions;
  const gw = ctx.gwPhase === "live" ? ctx.currentGwId : ctx.openGwId;
  const linked = Boolean(ctx.openGwState);

  const [customFaqs, exclusiveStars, priceBoard, injuriesBoard] =
    await Promise.all([
      getActiveAskCustomFaqs().catch(() => []),
      loadAllExclusiveStarOptions(),
      linked ? loadPriceChangesBoard().catch(() => null) : Promise.resolve(null),
      linked ? loadInjuriesBoard().catch(() => null) : Promise.resolve(null),
    ]);

  // ── Run Deterministic Squad Diagnostic Brain (unique per linked account)
  const diagnosedSignals = linked
    ? diagnoseSquadSignals({
        ctx,
        pricePlayers: priceBoard?.board.players ?? [],
        injuryPlayers: injuriesBoard?.board.players ?? [],
      })
    : [];

  // Map non-parameterized core IDs upgraded by a personalized squad signal
  // so the `my_team` directory shows the tailored version without duplicates.
  const upgradedCoreById = new Map<string, AskGuidedQuestionItem>();
  const extraSquadSignals: AskGuidedQuestionItem[] = [];
  for (const sig of diagnosedSignals) {
    const isCoreDirectUpgrade =
      !sig.item.params &&
      (sig.item.id === "my_captain" ||
        sig.item.id === "my_best_transfer" ||
        sig.item.id === "my_chips" ||
        sig.item.id === "my_price_shield" ||
        sig.item.id === "my_live_rank");
    if (isCoreDirectUpgrade && !upgradedCoreById.has(sig.item.id)) {
      upgradedCoreById.set(sig.item.id, sig.item);
    } else {
      extraSquadSignals.push(sig.item);
    }
  }

  // ── Full-site curated question list ──────────────────────────────────────
  const questions: AskGuidedQuestionItem[] = [];

  // Prepend bespoke squad-specific diagnostic signals (injured starter, missing
  // mega-captain route, start-vs-bench dilemma, tough-fixture starter, 3/3 club, live what-if/threats)
  for (const item of extraSquadSignals.slice(0, 6)) {
    questions.push(item);
  }

  // Category 1: My Team (personalized signal overrides when active, clean defaults otherwise)
  questions.push(
    upgradedCoreById.get("my_captain") ?? {
      id: "my_captain",
      category: "my_team",
      labelAr: format(arQ.myCaptainLabel, { gw: ctx.openGwId }),
      labelEn: format(enQ.myCaptainLabel, { gw: ctx.openGwId }),
      subtitleAr: linked ? arQ.myCaptainSubLinked : arQ.myCaptainSubGuest,
      subtitleEn: linked ? enQ.myCaptainSubLinked : enQ.myCaptainSubGuest,
      personalizedBadge: linked,
    },
    {
      id: "my_lineup_audit",
      category: "my_team",
      labelAr: format(arQ.myLineupLabel, { gw: ctx.openGwId }),
      labelEn: format(enQ.myLineupLabel, { gw: ctx.openGwId }),
      subtitleAr: arQ.myLineupSub,
      subtitleEn: enQ.myLineupSub,
      requiresSquad: true,
      personalizedBadge: linked,
    },
    upgradedCoreById.get("my_best_transfer") ?? {
      id: "my_best_transfer",
      category: "my_team",
      labelAr: format(arQ.myTransferLabel, { gw: ctx.openGwId }),
      labelEn: format(enQ.myTransferLabel, { gw: ctx.openGwId }),
      subtitleAr: arQ.myTransferSub,
      subtitleEn: enQ.myTransferSub,
      requiresSquad: true,
      personalizedBadge: linked,
    },
    {
      id: "replace_my_player",
      category: "my_team",
      labelAr: arQ.replaceMyPlayerLabel,
      labelEn: enQ.replaceMyPlayerLabel,
      subtitleAr: arQ.replaceMyPlayerSub,
      subtitleEn: enQ.replaceMyPlayerSub,
      requiresSquad: true,
      personalizedBadge: linked,
      pickerKind: "my_squad_player",
    },
    {
      id: "evaluate_my_transfer",
      category: "my_team",
      labelAr: arQ.evaluateTransferLabel,
      labelEn: enQ.evaluateTransferLabel,
      subtitleAr: arQ.evaluateTransferSub,
      subtitleEn: enQ.evaluateTransferSub,
      requiresSquad: true,
      personalizedBadge: linked,
      pickerKind: "evaluate_transfer",
    },
    {
      id: "buy_player_route",
      category: "my_team",
      labelAr: arQ.buyTargetLabel,
      labelEn: enQ.buyTargetLabel,
      subtitleAr: arQ.buyTargetSub,
      subtitleEn: enQ.buyTargetSub,
      requiresSquad: true,
      personalizedBadge: linked,
      pickerKind: "buy_target_player",
    },
    {
      id: "start_vs_bench",
      category: "my_team",
      labelAr: arQ.startVsBenchLabel,
      labelEn: enQ.startVsBenchLabel,
      subtitleAr: format(arQ.startVsBenchSub, { gw: ctx.openGwId }),
      subtitleEn: format(enQ.startVsBenchSub, { gw: ctx.openGwId }),
      requiresSquad: true,
      personalizedBadge: linked,
      pickerKind: "start_vs_bench",
    },
    upgradedCoreById.get("my_live_rank") ?? {
      id: "my_live_rank",
      category: "my_team",
      labelAr: arQ.myLiveRankLabel,
      labelEn: enQ.myLiveRankLabel,
      subtitleAr: arQ.myLiveRankSub,
      subtitleEn: enQ.myLiveRankSub,
      requiresSquad: true,
      personalizedBadge: linked,
    },
    {
      id: "live_what_if",
      category: "my_team",
      labelAr: arQ.liveWhatIfCustomLabel,
      labelEn: enQ.liveWhatIfCustomLabel,
      subtitleAr: arQ.liveWhatIfCustomSub,
      subtitleEn: enQ.liveWhatIfCustomSub,
      requiresSquad: true,
      personalizedBadge: linked,
      pickerKind: "live_what_if_player",
    },
    upgradedCoreById.get("my_chips") ?? {
      id: "my_chips",
      category: "my_team",
      labelAr: arQ.myChipsLabel,
      labelEn: enQ.myChipsLabel,
      subtitleAr: arQ.myChipsSub,
      subtitleEn: enQ.myChipsSub,
      personalizedBadge: linked,
    },
    upgradedCoreById.get("my_price_shield") ?? {
      id: "my_price_shield",
      category: "my_team",
      labelAr: arQ.myPriceShieldLabel,
      labelEn: enQ.myPriceShieldLabel,
      subtitleAr: linked ? arQ.myPriceShieldSubLinked : arQ.myPriceShieldSubGuest,
      subtitleEn: linked ? enQ.myPriceShieldSubLinked : enQ.myPriceShieldSubGuest,
      personalizedBadge: linked,
    }
  );

  // Category 2: Players & Market
  questions.push(
    {
      id: "player_dossier",
      category: "market",
      labelAr: arQ.playerDossierLabel,
      labelEn: enQ.playerDossierLabel,
      subtitleAr: arQ.playerDossierSub,
      subtitleEn: enQ.playerDossierSub,
      pickerKind: "single_player",
    },
    {
      id: "scout_by_filter",
      category: "market",
      labelAr: arQ.scoutFilterLabel,
      labelEn: enQ.scoutFilterLabel,
      subtitleAr: arQ.scoutFilterSub,
      subtitleEn: enQ.scoutFilterSub,
      pickerKind: "scout_filter",
    },
    {
      id: "scout_differentials",
      category: "market",
      labelAr: arQ.scoutDiffsLabel,
      labelEn: enQ.scoutDiffsLabel,
      subtitleAr: arQ.scoutDiffsSub,
      subtitleEn: enQ.scoutDiffsSub,
    },
    {
      id: "scout_xpts",
      category: "market",
      labelAr: arQ.scoutXptsLabel,
      labelEn: enQ.scoutXptsLabel,
      subtitleAr: arQ.scoutXptsSub,
      subtitleEn: enQ.scoutXptsSub,
    },
    {
      id: "market_leaderboard",
      category: "market",
      labelAr: arQ.marketLeaderboardLabel,
      labelEn: enQ.marketLeaderboardLabel,
      subtitleAr: arQ.marketLeaderboardSub,
      subtitleEn: enQ.marketLeaderboardSub,
      pickerKind: "leaderboard_metric",
    },
    {
      id: "compare_two_players",
      category: "market",
      labelAr: arQ.comparePlayersLabel,
      labelEn: enQ.comparePlayersLabel,
      subtitleAr: arQ.comparePlayersSub,
      subtitleEn: enQ.comparePlayersSub,
      pickerKind: "compare_two_players",
    },
    {
      id: "price_changes_tonight",
      category: "market",
      labelAr: arQ.priceChangesLabel,
      labelEn: enQ.priceChangesLabel,
      subtitleAr: arQ.priceChangesSub,
      subtitleEn: enQ.priceChangesSub,
    },
    {
      id: "dream_team",
      category: "market",
      labelAr: arQ.dreamTeamLabel,
      labelEn: enQ.dreamTeamLabel,
      subtitleAr: arQ.dreamTeamSub,
      subtitleEn: enQ.dreamTeamSub,
      pickerKind: "dream_team_mode",
    }
  );

  // Category 3: Fixtures & Clubs
  questions.push(
    {
      id: "gw_fixtures_deadline",
      category: "fixtures_clubs",
      labelAr: format(
        ctx.gwPhase === "live" ? arQ.gwFixturesLiveLabel : arQ.gwFixturesLabel,
        { gw }
      ),
      labelEn: format(
        ctx.gwPhase === "live" ? enQ.gwFixturesLiveLabel : enQ.gwFixturesLabel,
        { gw }
      ),
      subtitleAr:
        ctx.gwPhase === "live"
          ? format(arQ.gwFixturesLiveSub, { gw })
          : arQ.gwFixturesSub,
      subtitleEn:
        ctx.gwPhase === "live"
          ? format(enQ.gwFixturesLiveSub, { gw })
          : enQ.gwFixturesSub,
    },
    {
      id: "dgw_bgw_radar",
      category: "fixtures_clubs",
      labelAr: arQ.dgwBgwRadarLabel,
      labelEn: enQ.dgwBgwRadarLabel,
      subtitleAr: arQ.dgwBgwRadarSub,
      subtitleEn: enQ.dgwBgwRadarSub,
    },
    {
      id: "fdr_swings",
      category: "fixtures_clubs",
      labelAr: arQ.fdrSwingsLabel,
      labelEn: enQ.fdrSwingsLabel,
      subtitleAr: arQ.fdrSwingsSub,
      subtitleEn: enQ.fdrSwingsSub,
    },
    {
      id: "club_dossier",
      category: "fixtures_clubs",
      labelAr: arQ.clubDossierLabel,
      labelEn: enQ.clubDossierLabel,
      subtitleAr: arQ.clubDossierSub,
      subtitleEn: enQ.clubDossierSub,
      pickerKind: "club",
    },
    {
      id: "pl_standings",
      category: "fixtures_clubs",
      labelAr: arQ.plStandingsLabel,
      labelEn: enQ.plStandingsLabel,
      subtitleAr: arQ.plStandingsSub,
      subtitleEn: enQ.plStandingsSub,
    },
    {
      id: "set_pieces",
      category: "fixtures_clubs",
      labelAr: arQ.setPiecesLabel,
      labelEn: enQ.setPiecesLabel,
      subtitleAr: arQ.setPiecesSub,
      subtitleEn: enQ.setPiecesSub,
    }
  );

  // Category 4: Doctor Intel & News
  questions.push(
    {
      id: "injuries_cards",
      category: "intel",
      labelAr: arQ.injuriesCardsLabel,
      labelEn: enQ.injuriesCardsLabel,
      subtitleAr: arQ.injuriesCardsSub,
      subtitleEn: enQ.injuriesCardsSub,
    },
    {
      id: "press_conferences",
      category: "intel",
      labelAr: arQ.pressConfsLabel,
      labelEn: enQ.pressConfsLabel,
      subtitleAr: format(arQ.pressConfsSub, { gw: ctx.openGwId }),
      subtitleEn: format(enQ.pressConfsSub, { gw: ctx.openGwId }),
    },
    {
      id: "predicted_lineups",
      category: "intel",
      labelAr: format(arQ.predictedLineupsLabel, { gw: ctx.openGwId }),
      labelEn: format(enQ.predictedLineupsLabel, { gw: ctx.openGwId }),
      subtitleAr: arQ.predictedLineupsSub,
      subtitleEn: enQ.predictedLineupsSub,
    },
    {
      id: "doctor_articles",
      category: "intel",
      labelAr: arQ.doctorArticlesLabel,
      labelEn: enQ.doctorArticlesLabel,
      subtitleAr: arQ.doctorArticlesSub,
      subtitleEn: enQ.doctorArticlesSub,
    }
  );

  // Category 5: Exclusive Teams & Top of All Time
  questions.push(
    {
      id: "all_time_number_one",
      category: "exclusive",
      labelAr: arQ.allTimeOneLabel,
      labelEn: enQ.allTimeOneLabel,
      subtitleAr: arQ.allTimeOneSub,
      subtitleEn: enQ.allTimeOneSub,
    },
    {
      id: "all_time_consensus",
      category: "exclusive",
      labelAr: arQ.allTimeConsensusLabel,
      labelEn: enQ.allTimeConsensusLabel,
      subtitleAr: format(arQ.allTimeConsensusSub, { gw }),
      subtitleEn: format(enQ.allTimeConsensusSub, { gw }),
    },
    {
      id: "squad_vs_all_time",
      category: "exclusive",
      labelAr: arQ.squadVsAllTimeLabel,
      labelEn: enQ.squadVsAllTimeLabel,
      subtitleAr: arQ.squadVsAllTimeSub,
      subtitleEn: enQ.squadVsAllTimeSub,
      requiresSquad: true,
      personalizedBadge: linked,
    },
    {
      id: "exclusive_category_board",
      category: "exclusive",
      labelAr: arQ.exclusiveBoardLabel,
      labelEn: enQ.exclusiveBoardLabel,
      subtitleAr: arQ.exclusiveBoardSub,
      subtitleEn: enQ.exclusiveBoardSub,
      pickerKind: "exclusive_category",
    },
    {
      id: "exclusive_star_lookup",
      category: "exclusive",
      labelAr: arQ.exclusiveStarLabel,
      labelEn: enQ.exclusiveStarLabel,
      subtitleAr: arQ.exclusiveStarSub,
      subtitleEn: enQ.exclusiveStarSub,
      pickerKind: "exclusive_star",
    }
  );

  // Category 6: Site Guide (Built-in + Admin Custom Q&As)
  for (const faq of customFaqs) {
    questions.push({
      id: `custom_faq:${faq.id}`,
      category: faqCategoryToGuidedKey(faq.category),
      labelAr: faq.questionAr,
      labelEn: faq.questionEn,
      isCustomFaq: true,
      params: { faqId: faq.id },
    });
  }

  questions.push(
    {
      id: "guide_getting_started",
      category: "site_guide",
      labelAr: arQ.guideGettingStartedLabel,
      labelEn: enQ.guideGettingStartedLabel,
      subtitleAr: arQ.guideGettingStartedSub,
      subtitleEn: enQ.guideGettingStartedSub,
    },
    {
      id: "guide_planner",
      category: "site_guide",
      labelAr: arQ.guidePlannerLabel,
      labelEn: enQ.guidePlannerLabel,
      subtitleAr: arQ.guidePlannerSub,
      subtitleEn: enQ.guidePlannerSub,
    },
    {
      id: "guide_live_rank",
      category: "site_guide",
      labelAr: arQ.guideLiveRankLabel,
      labelEn: enQ.guideLiveRankLabel,
      subtitleAr: arQ.guideLiveRankSub,
      subtitleEn: enQ.guideLiveRankSub,
    },
    {
      id: "guide_telegram",
      category: "site_guide",
      labelAr: arQ.guideTelegramLabel,
      labelEn: enQ.guideTelegramLabel,
      subtitleAr: arQ.guideTelegramSub,
      subtitleEn: enQ.guideTelegramSub,
    },
    {
      id: "guide_exclusive",
      category: "site_guide",
      labelAr: arQ.guideExclusiveLabel,
      labelEn: enQ.guideExclusiveLabel,
      subtitleAr: arQ.guideExclusiveSub,
      subtitleEn: enQ.guideExclusiveSub,
    },
    {
      id: "guide_tools",
      category: "site_guide",
      labelAr: arQ.guideToolsLabel,
      labelEn: enQ.guideToolsLabel,
      subtitleAr: arQ.guideToolsSub,
      subtitleEn: enQ.guideToolsSub,
    },
    {
      id: "guide_rules",
      category: "site_guide",
      labelAr: arQ.guideRulesLabel,
      labelEn: enQ.guideRulesLabel,
      subtitleAr: arQ.guideRulesSub,
      subtitleEn: enQ.guideRulesSub,
    }
  );

  // ── 4 Contextual Featured Smart Picks (Unique per squad & GW phase)
  const featured = selectFeaturedGuidedQuestions({
    ctx,
    signals: diagnosedSignals,
    catalogQuestions: questions,
  });

  // ── Interactive Picker Datasets (Full PL Pool + Bilingual AR/EN Search) ──
  const aliasIndex = buildPlayerAliasIndex();
  const liveStatusByTeam =
    ctx.gwPhase === "live" ? ctx.liveFixtureStatusByTeamId : undefined;

  const mySquadPlayers: AskGuidedPlayerOption[] = ctx.openGwState
    ? [...ctx.openGwState.starters, ...ctx.openGwState.bench].map((node) => ({
        id: node.player.id,
        code: node.player.code,
        webName: node.player.webName,
        teamShort: node.player.team.shortName,
        teamCode: node.player.team.code,
        positionId: toPosId(node.player.position.id),
        priceTenths: node.player.nowCost,
        sellingPriceTenths: node.sellingPrice,
        ownershipPct: node.player.selectedByPercent ?? 0,
        status: node.player.status,
        isOwned: true,
        ...(liveStatusByTeam
          ? { liveFixtureStatus: liveStatusByTeam[node.player.team.id] }
          : {}),
        searchText: buildPlayerSearchText(node.player, aliasIndex),
      }))
    : [];

  // Build actual locked `currentGwId` squad options for live What-If picker
  // (independent of any next-GW Planner draft moves/lineup).
  let liveSquadPlayers: AskGuidedPlayerOption[] | undefined;
  if (ctx.gwPhase === "live" && ctx.liveCurrentGwLineup) {
    const orderedIds = [
      ...ctx.liveCurrentGwLineup.starterIds,
      ...ctx.liveCurrentGwLineup.benchIds,
    ];
    const seenLiveIds = new Set<number>();
    const list: AskGuidedPlayerOption[] = [];
    for (const id of orderedIds) {
      if (seenLiveIds.has(id)) continue;
      seenLiveIds.add(id);
      const p = ctx.playerById.get(id);
      if (!p) continue;
      list.push({
        id: p.id,
        code: p.code,
        webName: p.webName,
        teamShort: p.team.shortName,
        teamCode: p.team.code,
        positionId: toPosId(p.position.id),
        priceTenths: p.nowCost,
        ownershipPct: p.selectedByPercent ?? 0,
        status: p.status,
        isOwned: true,
        ...(liveStatusByTeam
          ? { liveFixtureStatus: liveStatusByTeam[p.team.id] }
          : {}),
        searchText: buildPlayerSearchText(p, aliasIndex),
      });
    }
    if (list.length > 0) {
      liveSquadPlayers = list;
    }
  }

  const plClubs: AskGuidedClubOption[] = [...ctx.dataset.teams]
    .sort((a, b) => a.shortName.localeCompare(b.shortName))
    .map((t) => ({
      id: t.id,
      code: t.code,
      shortName: t.shortName,
      name: t.name,
      searchText: buildClubSearchText(t),
    }));

  const topPlayersPool: AskGuidedPlayerOption[] = [...ctx.dataset.players]
    .sort(
      (a, b) =>
        (ctx.ownedPlayerIds.has(b.id) ? 1 : 0) -
          (ctx.ownedPlayerIds.has(a.id) ? 1 : 0) ||
        b.totalPoints - a.totalPoints ||
        (b.selectedByPercent ?? 0) - (a.selectedByPercent ?? 0)
    )
    .map((p) => ({
      id: p.id,
      code: p.code,
      webName: p.webName,
      teamShort: p.team.shortName,
      teamCode: p.team.code,
      positionId: toPosId(p.position.id),
      priceTenths: p.nowCost,
      ownershipPct: p.selectedByPercent ?? 0,
      status: p.status,
      isOwned: ctx.ownedPlayerIds.has(p.id),
      ...(liveStatusByTeam
        ? { liveFixtureStatus: liveStatusByTeam[p.team.id] }
        : {}),
      searchText: buildPlayerSearchText(p, aliasIndex),
    }));

  return {
    featured: featured.slice(0, 4),
    questions,
    mySquadPlayers,
    ...(liveSquadPlayers ? { liveSquadPlayers } : {}),
    plClubs,
    topPlayersPool,
    exclusiveStars,
  };
}

// ── Built-In Site Guide Builders ────────────────────────────────────────────

function buildSiteGuideAnswer(
  guideKey:
    | "guide_getting_started"
    | "guide_planner"
    | "guide_live_rank"
    | "guide_telegram"
    | "guide_exclusive"
    | "guide_tools"
    | "guide_rules",
  gwId: number
): AskGuidedAnswerPayload {
  const arG = arGuided();
  const enG = enGuided();

  const followUps: AskGuidedFollowUpAction[] = [
    {
      questionId: "my_captain",
      labelAr: format(arG.questions.myCaptainLabel, { gw: gwId }),
      labelEn: format(enG.questions.myCaptainLabel, { gw: gwId }),
    },
    {
      questionId: "all_time_number_one",
      labelAr: arG.questions.allTimeOneLabel,
      labelEn: enG.questions.allTimeOneLabel,
    },
    {
      questionId: "guide_telegram",
      labelAr: arG.questions.guideTelegramLabel,
      labelEn: enG.questions.guideTelegramLabel,
    },
  ].filter((f) => f.questionId !== guideKey);

  const makeGuide = (spec: {
    qAr: string;
    qEn: string;
    titleAr: string;
    titleEn: string;
    bodyAr: string;
    bodyEn: string;
    hAr: string[];
    hEn: string[];
    actions: AskSiteGuideBlock["actions"];
  }): AskGuidedAnswerPayload => ({
    questionId: guideKey,
    questionTextAr: spec.qAr,
    questionTextEn: spec.qEn,
    answerAr: spec.bodyAr,
    answerEn: spec.bodyEn,
    blocks: [
      {
        kind: "site_guide_card",
        badgeKey: "site_guide",
        titleAr: spec.titleAr,
        titleEn: spec.titleEn,
        highlightsAr: spec.hAr,
        highlightsEn: spec.hEn,
        actions: spec.actions,
      },
    ],
    followUps: followUps.slice(0, 3),
    gwId,
    personalized: false,
  });

  switch (guideKey) {
    case "guide_getting_started":
      return makeGuide({
        qAr: arG.questions.guideGettingStartedLabel,
        qEn: enG.questions.guideGettingStartedLabel,
        titleAr: arG.guides.gettingStartedTitle,
        titleEn: enG.guides.gettingStartedTitle,
        bodyAr: arG.guides.gettingStartedBody,
        bodyEn: enG.guides.gettingStartedBody,
        hAr: [
          arG.guides.gettingStartedH1,
          arG.guides.gettingStartedH2,
          arG.guides.gettingStartedH3,
        ],
        hEn: [
          enG.guides.gettingStartedH1,
          enG.guides.gettingStartedH2,
          enG.guides.gettingStartedH3,
        ],
        actions: [
          {
            labelAr: arG.guides.gettingStartedCta1,
            labelEn: enG.guides.gettingStartedCta1,
            href: "/profile",
            primary: true,
          },
          {
            labelAr: arG.guides.gettingStartedCta2,
            labelEn: enG.guides.gettingStartedCta2,
            href: "/live",
          },
        ],
      });
    case "guide_planner":
      return makeGuide({
        qAr: arG.questions.guidePlannerLabel,
        qEn: enG.questions.guidePlannerLabel,
        titleAr: arG.guides.plannerTitle,
        titleEn: enG.guides.plannerTitle,
        bodyAr: arG.guides.plannerBody,
        bodyEn: enG.guides.plannerBody,
        hAr: [arG.guides.plannerH1, arG.guides.plannerH2, arG.guides.plannerH3],
        hEn: [enG.guides.plannerH1, enG.guides.plannerH2, enG.guides.plannerH3],
        actions: [
          {
            labelAr: arG.guides.plannerCta1,
            labelEn: enG.guides.plannerCta1,
            href: "/planner",
            primary: true,
          },
        ],
      });
    case "guide_live_rank":
      return makeGuide({
        qAr: arG.questions.guideLiveRankLabel,
        qEn: enG.questions.guideLiveRankLabel,
        titleAr: arG.guides.liveRankTitle,
        titleEn: enG.guides.liveRankTitle,
        bodyAr: arG.guides.liveRankBody,
        bodyEn: enG.guides.liveRankBody,
        hAr: [arG.guides.liveRankH1, arG.guides.liveRankH2],
        hEn: [enG.guides.liveRankH1, enG.guides.liveRankH2],
        actions: [
          {
            labelAr: arG.guides.liveRankCta1,
            labelEn: enG.guides.liveRankCta1,
            href: "/live",
            primary: true,
          },
          {
            labelAr: arG.guides.liveRankCta2,
            labelEn: enG.guides.liveRankCta2,
            href: "/fixtures",
          },
        ],
      });
    case "guide_telegram":
      return makeGuide({
        qAr: arG.questions.guideTelegramLabel,
        qEn: enG.questions.guideTelegramLabel,
        titleAr: arG.guides.telegramTitle,
        titleEn: enG.guides.telegramTitle,
        bodyAr: arG.guides.telegramBody,
        bodyEn: enG.guides.telegramBody,
        hAr: [
          arG.guides.telegramH1,
          arG.guides.telegramH2,
          arG.guides.telegramH3,
        ],
        hEn: [
          enG.guides.telegramH1,
          enG.guides.telegramH2,
          enG.guides.telegramH3,
        ],
        actions: [
          {
            labelAr: arG.guides.telegramCta1,
            labelEn: enG.guides.telegramCta1,
            href: "/profile",
            primary: true,
          },
        ],
      });
    case "guide_exclusive":
      return makeGuide({
        qAr: arG.questions.guideExclusiveLabel,
        qEn: enG.questions.guideExclusiveLabel,
        titleAr: arG.guides.exclusiveTitle,
        titleEn: enG.guides.exclusiveTitle,
        bodyAr: arG.guides.exclusiveBody,
        bodyEn: enG.guides.exclusiveBody,
        hAr: [
          arG.guides.exclusiveH1,
          arG.guides.exclusiveH2,
          arG.guides.exclusiveH3,
        ],
        hEn: [
          enG.guides.exclusiveH1,
          enG.guides.exclusiveH2,
          enG.guides.exclusiveH3,
        ],
        actions: [
          {
            labelAr: arG.guides.exclusiveCta1,
            labelEn: enG.guides.exclusiveCta1,
            href: "/exclusive-teams",
            primary: true,
          },
          {
            labelAr: arG.guides.exclusiveCta2,
            labelEn: enG.guides.exclusiveCta2,
            href: "/exclusive-teams/all-time",
          },
        ],
      });
    case "guide_tools":
      return makeGuide({
        qAr: arG.questions.guideToolsLabel,
        qEn: enG.questions.guideToolsLabel,
        titleAr: arG.guides.toolsTitle,
        titleEn: enG.guides.toolsTitle,
        bodyAr: arG.guides.toolsBody,
        bodyEn: enG.guides.toolsBody,
        hAr: [arG.guides.toolsH1, arG.guides.toolsH2, arG.guides.toolsH3],
        hEn: [enG.guides.toolsH1, enG.guides.toolsH2, enG.guides.toolsH3],
        actions: [
          {
            labelAr: arG.guides.toolsCta1,
            labelEn: enG.guides.toolsCta1,
            href: "/players",
            primary: true,
          },
          {
            labelAr: arG.guides.toolsCta2,
            labelEn: enG.guides.toolsCta2,
            href: "/price-changes",
          },
        ],
      });
    case "guide_rules":
    default:
      return makeGuide({
        qAr: arG.questions.guideRulesLabel,
        qEn: enG.questions.guideRulesLabel,
        titleAr: arG.guides.rulesTitle,
        titleEn: enG.guides.rulesTitle,
        bodyAr: arG.guides.rulesBody,
        bodyEn: enG.guides.rulesBody,
        hAr: [arG.guides.rulesH1, arG.guides.rulesH2, arG.guides.rulesH3],
        hEn: [enG.guides.rulesH1, enG.guides.rulesH2, enG.guides.rulesH3],
        actions: [
          {
            labelAr: arG.guides.rulesCta1,
            labelEn: enG.guides.rulesCta1,
            href: "/planner",
            primary: true,
          },
        ],
      });
  }
}

// ── Main Deterministic Zero-AI Question Solver ──────────────────────────────

export async function answerAskGuidedQuestion(input: {
  questionId: string;
  params?: Record<string, string | number>;
  ctx: AskSessionContext;
}): Promise<AskGuidedAnswerPayload> {
  const { questionId, params = {}, ctx } = input;
  const arG = arGuided();
  const enG = enGuided();
  const linked = Boolean(ctx.openGwState);
  const activeGw = ctx.gwPhase === "live" ? ctx.currentGwId : ctx.openGwId;

  // ── 0) Custom Admin FAQ ──────────────────────────────────────────────────
  if (questionId.startsWith("custom_faq:")) {
    const faqId =
      typeof params.faqId === "string"
        ? params.faqId
        : questionId.slice("custom_faq:".length);
    const faq = await getActiveAskCustomFaqById(faqId);
    if (!faq) {
      return buildSiteGuideAnswer("guide_getting_started", ctx.openGwId);
    }
    const actions: AskSiteGuideBlock["actions"] = faq.ctaHref
      ? [
          {
            labelAr: faq.ctaLabelAr || arG.guides.gettingStartedCta1,
            labelEn: faq.ctaLabelEn || enG.guides.gettingStartedCta1,
            href: faq.ctaHref,
            primary: true,
          },
        ]
      : [];
    const block: AskSiteGuideBlock = {
      kind: "site_guide_card",
      badgeKey: faqCategoryToGuidedKey(faq.category),
      titleAr: faq.questionAr,
      titleEn: faq.questionEn,
      highlightsAr: [],
      highlightsEn: [],
      actions,
    };
    return {
      questionId,
      questionTextAr: faq.questionAr,
      questionTextEn: faq.questionEn,
      answerAr: faq.answerAr,
      answerEn: faq.answerEn,
      blocks: actions.length > 0 ? [block] : [],
      followUps: [
        {
          questionId: "my_captain",
          labelAr: format(arG.questions.myCaptainLabel, { gw: ctx.openGwId }),
          labelEn: format(enG.questions.myCaptainLabel, { gw: ctx.openGwId }),
        },
        {
          questionId: "all_time_number_one",
          labelAr: arG.questions.allTimeOneLabel,
          labelEn: enG.questions.allTimeOneLabel,
        },
      ],
      gwId: ctx.openGwId,
      personalized: false,
    };
  }

  // ── 1) Built-in Site Guides ──────────────────────────────────────────────
  if (
    questionId === "guide_getting_started" ||
    questionId === "guide_planner" ||
    questionId === "guide_live_rank" ||
    questionId === "guide_telegram" ||
    questionId === "guide_exclusive" ||
    questionId === "guide_tools" ||
    questionId === "guide_rules"
  ) {
    return buildSiteGuideAnswer(questionId, ctx.openGwId);
  }

  // ── 2) My Team: Captaincy ────────────────────────────────────────────────
  if (questionId === "my_captain") {
    const includeGeneral = params.scope === "all" ? true : !linked;
    const res = await executeAskTool(
      "get_captaincy_analysis",
      { gwId: ctx.openGwId, includeGeneral },
      ctx
    );
    const composed = composeCaptaincyReply({
      gwId: ctx.openGwId,
      linked,
      includeGeneral,
      toolResult: res,
      ctx,
    });

    return {
      questionId,
      questionTextAr: includeGeneral && linked
        ? arG.verdicts.fuLeagueCaptains
        : format(arG.questions.myCaptainLabel, { gw: ctx.openGwId }),
      questionTextEn: includeGeneral && linked
        ? enG.verdicts.fuLeagueCaptains
        : format(enG.questions.myCaptainLabel, { gw: ctx.openGwId }),
      answerAr: composed.answerAr,
      answerEn: composed.answerEn,
      blocks: res.uiBlock ? [res.uiBlock] : [],
      followUps: composed.followUps,
      gwId: ctx.openGwId,
      personalized: linked && !includeGeneral,
    };
  }

  // ── 3) My Team: Lineup Audit & Best XI ───────────────────────────────────
  if (questionId === "my_lineup_audit") {
    if (!linked) {
      return {
        questionId,
        questionTextAr: format(arG.questions.myLineupLabel, {
          gw: ctx.openGwId,
        }),
        questionTextEn: format(enG.questions.myLineupLabel, {
          gw: ctx.openGwId,
        }),
        answerAr: format(arG.answers.lineupAuditGuest, { gw: ctx.openGwId }),
        answerEn: format(enG.answers.lineupAuditGuest, { gw: ctx.openGwId }),
        blocks: [{ kind: "link_fpl_prompt", reason: "squad_needed" }],
        followUps: [
          {
            questionId: "my_captain",
            labelAr: format(arG.questions.myCaptainLabel, { gw: ctx.openGwId }),
            labelEn: format(enG.questions.myCaptainLabel, { gw: ctx.openGwId }),
          },
          {
            questionId: "scout_xpts",
            labelAr: arG.questions.scoutXptsLabel,
            labelEn: enG.questions.scoutXptsLabel,
          },
        ],
        gwId: ctx.openGwId,
        personalized: false,
      };
    }

    const res = await executeAskTool(
      "get_team_audit_and_best_xi",
      { gwId: ctx.openGwId },
      ctx
    );
    const composed = composeLineupAuditReply({
      gwId: ctx.openGwId,
      toolResult: res,
    });

    return {
      questionId,
      questionTextAr: format(arG.questions.myLineupLabel, { gw: ctx.openGwId }),
      questionTextEn: format(enG.questions.myLineupLabel, { gw: ctx.openGwId }),
      answerAr: composed.answerAr,
      answerEn: composed.answerEn,
      blocks: res.uiBlock ? [res.uiBlock] : [],
      followUps: composed.followUps,
      gwId: ctx.openGwId,
      personalized: true,
    };
  }

  // ── 4) My Team: Best Transfer Plan ───────────────────────────────────────
  if (questionId === "my_best_transfer") {
    if (!linked) {
      return {
        questionId,
        questionTextAr: format(arG.questions.myTransferLabel, {
          gw: ctx.openGwId,
        }),
        questionTextEn: format(enG.questions.myTransferLabel, {
          gw: ctx.openGwId,
        }),
        answerAr: arG.answers.transferGuest,
        answerEn: enG.answers.transferGuest,
        blocks: [{ kind: "link_fpl_prompt", reason: "squad_needed" }],
        followUps: [
          {
            questionId: "scout_differentials",
            labelAr: arG.questions.scoutDiffsLabel,
            labelEn: enG.questions.scoutDiffsLabel,
          },
          {
            questionId: "price_changes_tonight",
            labelAr: arG.questions.priceChangesLabel,
            labelEn: enG.questions.priceChangesLabel,
          },
        ],
        gwId: ctx.openGwId,
        personalized: false,
      };
    }

    const res = await executeAskTool(
      "get_transfer_recommendations",
      {
        mode: "best_moves",
        gwId: ctx.openGwId,
        horizonGws: DEFAULT_DOCTOR_HORIZON_GWS,
      },
      ctx
    );
    const composed = composeBestTransferReply({
      gwId: ctx.openGwId,
      toolResult: res,
      ctx,
    });

    return {
      questionId,
      questionTextAr: format(arG.questions.myTransferLabel, {
        gw: ctx.openGwId,
      }),
      questionTextEn: format(enG.questions.myTransferLabel, {
        gw: ctx.openGwId,
      }),
      answerAr: composed.answerAr,
      answerEn: composed.answerEn,
      blocks: res.uiBlock ? [res.uiBlock] : [],
      followUps: composed.followUps,
      gwId: ctx.openGwId,
      personalized: true,
    };
  }

  // ── 5) My Team: Replace Specific Owned Player ────────────────────────────
  if (questionId === "replace_my_player") {
    const playerId = Number(params.playerId ?? 0);
    const targetPlayer =
      Number.isInteger(playerId) && playerId > 0
        ? ctx.playerById.get(playerId) ?? null
        : null;

    if (!linked || !targetPlayer) {
      return {
        questionId,
        questionTextAr: arG.questions.replaceMyPlayerLabel,
        questionTextEn: enG.questions.replaceMyPlayerLabel,
        answerAr: arG.answers.replacePlayerNeedSquad,
        answerEn: enG.answers.replacePlayerNeedSquad,
        blocks: [{ kind: "link_fpl_prompt", reason: "squad_needed" }],
        followUps: [
          {
            questionId: "scout_xpts",
            labelAr: arG.questions.scoutXptsLabel,
            labelEn: enG.questions.scoutXptsLabel,
          },
        ],
        gwId: ctx.openGwId,
        personalized: false,
      };
    }

    const res = await executeAskTool(
      "get_transfer_recommendations",
      {
        mode: "replace_player",
        sellPlayer: targetPlayer.webName,
        gwId: ctx.openGwId,
        horizonGws: DEFAULT_DOCTOR_HORIZON_GWS,
      },
      ctx
    );
    const composed = composeReplacePlayerReply({
      gwId: ctx.openGwId,
      playerName: targetPlayer.webName,
      toolResult: res,
      ctx,
    });

    return {
      questionId,
      questionTextAr: format(arG.questions.urgentReplaceLabel, {
        player: targetPlayer.webName,
      }),
      questionTextEn: format(enG.questions.urgentReplaceLabel, {
        player: targetPlayer.webName,
      }),
      answerAr: composed.answerAr,
      answerEn: composed.answerEn,
      blocks: res.uiBlock ? [res.uiBlock] : [],
      followUps: composed.followUps,
      gwId: ctx.openGwId,
      personalized: true,
    };
  }

  // ── 5A) My Team: Evaluate User-Proposed Transfer Bundle (1..15 Moves + WC/FH)
  if (questionId === "evaluate_my_transfer") {
    const parseIdCsv = (raw: string | number | undefined): number[] => {
      if (typeof raw === "number" && Number.isInteger(raw) && raw > 0) {
        return [raw];
      }
      if (typeof raw !== "string") return [];
      return raw
        .split(",")
        .map((v) => Number(v.trim()))
        .filter((n) => Number.isInteger(n) && n > 0)
        .slice(0, 15);
    };

    const sellIds =
      params.sellIds !== undefined
        ? parseIdCsv(params.sellIds)
        : parseIdCsv(params.sellId);
    const buyIds =
      params.buyIds !== undefined
        ? parseIdCsv(params.buyIds)
        : parseIdCsv(params.buyId);

    const resolvedMoveList: Array<{
      outP: NonNullable<ReturnType<typeof ctx.playerById.get>>;
      inP: NonNullable<ReturnType<typeof ctx.playerById.get>>;
    }> = [];
    const pairLen = Math.min(sellIds.length, buyIds.length, 15);
    for (let i = 0; i < pairLen; i += 1) {
      const outP = ctx.playerById.get(sellIds[i]!) ?? null;
      const inP = ctx.playerById.get(buyIds[i]!) ?? null;
      if (outP && inP) {
        resolvedMoveList.push({ outP, inP });
      }
    }

    if (!linked || resolvedMoveList.length === 0) {
      return {
        questionId,
        questionTextAr: arG.questions.evaluateTransferLabel,
        questionTextEn: enG.questions.evaluateTransferLabel,
        answerAr: arG.answers.transferGuest,
        answerEn: enG.answers.transferGuest,
        blocks: [{ kind: "link_fpl_prompt", reason: "squad_needed" }],
        followUps: [
          {
            questionId: "scout_xpts",
            labelAr: arG.questions.scoutXptsLabel,
            labelEn: enG.questions.scoutXptsLabel,
          },
        ],
        gwId: ctx.openGwId,
        personalized: false,
      };
    }

    const rawChip = typeof params.chipMode === "string" ? params.chipMode : "none";
    const chipMode: "none" | "wildcard" | "freehit" =
      rawChip === "wildcard" || rawChip === "freehit" ? rawChip : "none";

    const firstPair = resolvedMoveList[0]!;
    const res = await executeAskTool(
      "get_transfer_recommendations",
      {
        mode: "evaluate_move",
        ...(resolvedMoveList.length === 1
          ? {
              sellPlayer: firstPair.outP.id,
              buyPlayer: firstPair.inP.id,
            }
          : {
              moves: resolvedMoveList.map((m) => ({
                sellPlayer: m.outP.id,
                buyPlayer: m.inP.id,
              })),
            }),
        gwId: ctx.openGwId,
        allowHit: true,
        chipMode,
      },
      ctx
    );
    const composed = composeEvaluateTransferReply({
      gwId: ctx.openGwId,
      outId: firstPair.outP.id,
      outName: firstPair.outP.webName,
      inId: firstPair.inP.id,
      inName: firstPair.inP.webName,
      toolResult: res,
      ctx,
    });

    const chipLabelAr =
      chipMode === "wildcard"
        ? arG.verdicts.evalBundleChipTagWc
        : chipMode === "freehit"
          ? arG.verdicts.evalBundleChipTagFh
          : "";
    const chipLabelEn =
      chipMode === "wildcard"
        ? enG.verdicts.evalBundleChipTagWc
        : chipMode === "freehit"
          ? enG.verdicts.evalBundleChipTagFh
          : "";

    const movesSummary =
      resolvedMoveList.length <= 2
        ? resolvedMoveList
            .map((m) => `${m.outP.webName} → ${m.inP.webName}`)
            .join(" + ")
        : null;

    const qTextAr = movesSummary
      ? `${movesSummary}${chipLabelAr}`
      : `${format(arG.verdicts.evalBundleLabel, { count: resolvedMoveList.length })}${chipLabelAr}`;
    const qTextEn = movesSummary
      ? `${movesSummary}${chipLabelEn}`
      : `${format(enG.verdicts.evalBundleLabel, { count: resolvedMoveList.length })}${chipLabelEn}`;

    return {
      questionId,
      questionTextAr: qTextAr,
      questionTextEn: qTextEn,
      answerAr: composed.answerAr,
      answerEn: composed.answerEn,
      blocks: res.uiBlock ? [res.uiBlock] : [],
      followUps: composed.followUps,
      gwId: ctx.openGwId,
      personalized: true,
    };
  }

  // ── 5B) My Team: Buy Target Player Route (1-move / 2-move funding) ───────
  if (questionId === "buy_player_route") {
    const playerId = Number(params.playerId ?? 0);
    const targetPlayer =
      Number.isInteger(playerId) && playerId > 0
        ? ctx.playerById.get(playerId) ?? null
        : null;

    if (!linked || !targetPlayer) {
      return {
        questionId,
        questionTextAr: targetPlayer
          ? format(arG.questions.sigMissingStarLabel, {
              star: targetPlayer.webName,
            })
          : arG.questions.buyTargetLabel,
        questionTextEn: targetPlayer
          ? format(enG.questions.sigMissingStarLabel, {
              star: targetPlayer.webName,
            })
          : enG.questions.buyTargetLabel,
        answerAr: arG.answers.transferGuest,
        answerEn: enG.answers.transferGuest,
        blocks: [{ kind: "link_fpl_prompt", reason: "squad_needed" }],
        followUps: [
          {
            questionId: "scout_xpts",
            labelAr: arG.questions.scoutXptsLabel,
            labelEn: enG.questions.scoutXptsLabel,
          },
        ],
        gwId: ctx.openGwId,
        personalized: false,
      };
    }

    const res = await executeAskTool(
      "get_transfer_recommendations",
      {
        mode: "buy_target",
        buyPlayer: targetPlayer.id,
        gwId: ctx.openGwId,
      },
      ctx
    );
    const composed = composeBuyRouteReply({
      gwId: ctx.openGwId,
      targetId: targetPlayer.id,
      targetName: targetPlayer.webName,
      targetClub: targetPlayer.team.shortName,
      targetPriceTenths: targetPlayer.nowCost,
      toolResult: res,
      ctx,
    });

    return {
      questionId,
      questionTextAr: format(arG.questions.sigMissingStarLabel, {
        star: targetPlayer.webName,
      }),
      questionTextEn: format(enG.questions.sigMissingStarLabel, {
        star: targetPlayer.webName,
      }),
      answerAr: composed.answerAr,
      answerEn: composed.answerEn,
      blocks: res.uiBlock ? [res.uiBlock] : [],
      followUps: composed.followUps,
      gwId: ctx.openGwId,
      personalized: true,
    };
  }

  // ── 5C) My Team: Start vs Bench (1-GW Starting XI Decision) ──────────────
  if (questionId === "start_vs_bench") {
    const idA = Number(params.playerA ?? 0);
    const idB = Number(params.playerB ?? 0);
    const pA = ctx.playerById.get(idA) ?? null;
    const pB = ctx.playerById.get(idB) ?? null;

    if (!pA || !pB) {
      return {
        questionId,
        questionTextAr: arG.questions.startVsBenchLabel,
        questionTextEn: enG.questions.startVsBenchLabel,
        answerAr: format(arG.answers.lineupAuditGuest, { gw: ctx.openGwId }),
        answerEn: format(enG.answers.lineupAuditGuest, { gw: ctx.openGwId }),
        blocks: [{ kind: "link_fpl_prompt", reason: "squad_needed" }],
        followUps: [
          {
            questionId: "my_lineup_audit",
            labelAr: format(arG.questions.myLineupLabel, { gw: ctx.openGwId }),
            labelEn: format(enG.questions.myLineupLabel, { gw: ctx.openGwId }),
          },
        ],
        gwId: ctx.openGwId,
        personalized: false,
      };
    }

    const res = await executeAskTool(
      "compare_players",
      { players: [pA.id, pB.id], horizonGws: 3 },
      ctx
    );
    const composed = composeCompareOrStartBenchReply({
      gwId: ctx.openGwId,
      mode: "start_vs_bench",
      linked,
      toolResult: res,
      ctx,
    });

    return {
      questionId,
      questionTextAr: format(arG.verdicts.fuStartBenchPair, {
        a: pA.webName,
        b: pB.webName,
        gw: ctx.openGwId,
      }),
      questionTextEn: format(enG.verdicts.fuStartBenchPair, {
        a: pA.webName,
        b: pB.webName,
        gw: ctx.openGwId,
      }),
      answerAr: composed.answerAr,
      answerEn: composed.answerEn,
      blocks: res.uiBlock ? [res.uiBlock] : [],
      followUps: composed.followUps,
      gwId: ctx.openGwId,
      personalized: linked,
    };
  }

  // ── 6) My Team: Chip Strategy ────────────────────────────────────────────
  if (questionId === "my_chips") {
    const res = await executeAskTool("get_chip_strategy", {}, ctx);
    const composed = composeChipsReply({
      gwId: ctx.openGwId,
      linked,
      toolResult: res,
    });
    return {
      questionId,
      questionTextAr: arG.questions.myChipsLabel,
      questionTextEn: enG.questions.myChipsLabel,
      answerAr: composed.answerAr,
      answerEn: composed.answerEn,
      blocks: res.uiBlock ? [res.uiBlock] : [],
      followUps: composed.followUps,
      gwId: ctx.openGwId,
      personalized: linked,
    };
  }

  // ── 7) My Team: Live Rank & Threats ──────────────────────────────────────
  if (questionId === "my_live_rank") {
    if (!linked) {
      return {
        questionId,
        questionTextAr: arG.questions.myLiveRankLabel,
        questionTextEn: enG.questions.myLiveRankLabel,
        answerAr: format(arG.answers.liveRankGuest, { gw: activeGw }),
        answerEn: format(enG.answers.liveRankGuest, { gw: activeGw }),
        blocks: [{ kind: "link_fpl_prompt", reason: "live_needed" }],
        followUps: [
          {
            questionId: "gw_fixtures_deadline",
            labelAr: format(arG.questions.gwFixturesLabel, { gw: activeGw }),
            labelEn: format(enG.questions.gwFixturesLabel, { gw: activeGw }),
          },
          {
            questionId: "all_time_number_one",
            labelAr: arG.questions.allTimeOneLabel,
            labelEn: enG.questions.allTimeOneLabel,
          },
        ],
        gwId: activeGw,
        personalized: false,
      };
    }

    const res = await executeAskTool(
      "get_live_rank_and_alltime",
      { mode: "summary" },
      ctx
    );
    const block =
      res.uiBlock?.kind === "live_impact"
        ? (res.uiBlock as AskLiveImpactBlock)
        : null;

    if (block) {
      const composed = composeLiveRankReply({ block });
      return {
        questionId,
        questionTextAr: arG.questions.myLiveRankLabel,
        questionTextEn: enG.questions.myLiveRankLabel,
        answerAr: composed.answerAr,
        answerEn: composed.answerEn,
        blocks: [block],
        followUps: composed.followUps,
        gwId: block.gwId,
        personalized: true,
      };
    }

    return {
      questionId,
      questionTextAr: arG.questions.myLiveRankLabel,
      questionTextEn: enG.questions.myLiveRankLabel,
      answerAr: format(arG.answers.liveRankGuest, { gw: activeGw }),
      answerEn: format(enG.answers.liveRankGuest, { gw: activeGw }),
      blocks: [],
      followUps: [
        {
          questionId: "gw_fixtures_deadline",
          labelAr: format(arG.questions.gwFixturesLabel, { gw: activeGw }),
          labelEn: format(enG.questions.gwFixturesLabel, { gw: activeGw }),
        },
        {
          questionId: "all_time_number_one",
          labelAr: arG.questions.allTimeOneLabel,
          labelEn: enG.questions.allTimeOneLabel,
        },
      ],
      gwId: activeGw,
      personalized: true,
    };
  }

  // ── 7B) My Team: Live What-If Simulation (Goal / Assist / CS / Cards) ────
  if (questionId === "live_what_if") {
    const playerId = Number(params.playerId ?? 0);
    const targetPlayer =
      (Number.isInteger(playerId) && playerId > 0
        ? ctx.playerById.get(playerId) ?? null
        : null) ??
      selectLiveWhatIfSpotlightPlayer(ctx)?.player ??
      (ctx.liveCurrentGwLineup?.captainId
        ? ctx.playerById.get(ctx.liveCurrentGwLineup.captainId) ?? null
        : null) ??
      (ctx.openGwState?.captainId
        ? ctx.playerById.get(ctx.openGwState.captainId) ?? null
        : null);

    if (!linked || !targetPlayer) {
      return {
        questionId,
        questionTextAr: arG.questions.liveWhatIfCustomLabel,
        questionTextEn: enG.questions.liveWhatIfCustomLabel,
        answerAr: format(arG.answers.liveRankGuest, { gw: activeGw }),
        answerEn: format(enG.answers.liveRankGuest, { gw: activeGw }),
        blocks: [{ kind: "link_fpl_prompt", reason: "live_needed" }],
        followUps: [
          {
            questionId: "gw_fixtures_deadline",
            labelAr: format(arG.questions.gwFixturesLabel, { gw: activeGw }),
            labelEn: format(enG.questions.gwFixturesLabel, { gw: activeGw }),
          },
        ],
        gwId: activeGw,
        personalized: false,
      };
    }

    const rawEv = typeof params.event === "string" ? params.event : "goal";
    const whatIfEvent:
      | "goal"
      | "assist"
      | "clean_sheet"
      | "yellow_card"
      | "red_card" =
      rawEv === "assist" ||
      rawEv === "clean_sheet" ||
      rawEv === "yellow_card" ||
      rawEv === "red_card"
        ? rawEv
        : "goal";

    const evLabelAr =
      whatIfEvent === "assist"
        ? arG.pickers.whatIfEventAssist
        : whatIfEvent === "clean_sheet"
          ? arG.pickers.whatIfEventCs
          : whatIfEvent === "yellow_card"
            ? arG.pickers.whatIfEventYellow
            : whatIfEvent === "red_card"
              ? arG.pickers.whatIfEventRed
              : arG.pickers.whatIfEventGoal;
    const evLabelEn =
      whatIfEvent === "assist"
        ? enG.pickers.whatIfEventAssist
        : whatIfEvent === "clean_sheet"
          ? enG.pickers.whatIfEventCs
          : whatIfEvent === "yellow_card"
            ? enG.pickers.whatIfEventYellow
            : whatIfEvent === "red_card"
              ? enG.pickers.whatIfEventRed
              : enG.pickers.whatIfEventGoal;

    const res = await executeAskTool(
      "get_live_rank_and_alltime",
      {
        mode: "what_if",
        player: targetPlayer.id,
        whatIfEvent,
      },
      ctx
    );
    const block =
      res.uiBlock?.kind === "live_impact"
        ? (res.uiBlock as AskLiveImpactBlock)
        : null;
    const wi = block?.whatIfSummary ?? null;
    const signedDelta = wi
      ? `${wi.pointsDelta >= 0 ? "+" : ""}${wi.pointsDelta.toFixed(1)}`
      : "0";
    const rankStr = wi ? `#${numFmt.format(wi.projectedRank)}` : "—";
    const isCustomEvent = whatIfEvent !== "goal";

    const useNeutralImpactCopy =
      isCustomEvent || (wi !== null && wi.pointsDelta < 0);
    const matchAlreadyFinished = Boolean(res.llmData.whatIfMatchFinished);
    const finishedNoteAr = matchAlreadyFinished
      ? format(arG.answers.liveWhatIfFinishedNote, {
          player: targetPlayer.webName,
          gw: block?.gwId ?? activeGw,
        })
      : "";
    const finishedNoteEn = matchAlreadyFinished
      ? format(enG.answers.liveWhatIfFinishedNote, {
          player: targetPlayer.webName,
          gw: block?.gwId ?? activeGw,
        })
      : "";

    return {
      questionId,
      questionTextAr: isCustomEvent
        ? format(arG.answers.liveWhatIfEventQuestion, {
            player: targetPlayer.webName,
            event: evLabelAr,
          })
        : format(arG.questions.sigLiveWhatIfUpcomingLabel, {
            player: targetPlayer.webName,
          }),
      questionTextEn: isCustomEvent
        ? format(enG.answers.liveWhatIfEventQuestion, {
            player: targetPlayer.webName,
            event: evLabelEn,
          })
        : format(enG.questions.sigLiveWhatIfUpcomingLabel, {
            player: targetPlayer.webName,
          }),
      answerAr: wi
        ? `${
            useNeutralImpactCopy
              ? format(arG.answers.liveWhatIfEventAnswer, {
                  event: evLabelAr,
                  player: targetPlayer.webName,
                  gw: block?.gwId ?? activeGw,
                  delta: signedDelta,
                  rank: rankStr,
                })
              : format(arG.answers.liveWhatIfAnswer, {
                  player: targetPlayer.webName,
                  gw: block?.gwId ?? activeGw,
                  delta: signedDelta,
                  rank: rankStr,
                })
          }${finishedNoteAr}`
        : format(arG.answers.liveWhatIfUnavailable, {
            player: targetPlayer.webName,
          }),
      answerEn: wi
        ? `${
            useNeutralImpactCopy
              ? format(enG.answers.liveWhatIfEventAnswer, {
                  event: evLabelEn,
                  player: targetPlayer.webName,
                  gw: block?.gwId ?? activeGw,
                  delta: signedDelta,
                  rank: rankStr,
                })
              : format(enG.answers.liveWhatIfAnswer, {
                  player: targetPlayer.webName,
                  gw: block?.gwId ?? activeGw,
                  delta: signedDelta,
                  rank: rankStr,
                })
          }${finishedNoteEn}`
        : format(enG.answers.liveWhatIfUnavailable, {
            player: targetPlayer.webName,
          }),
      blocks: block ? [block] : [],
      followUps: [
        {
          questionId: "live_what_if",
          labelAr: arG.verdicts.fuLiveWhatIfCustom,
          labelEn: enG.verdicts.fuLiveWhatIfCustom,
          pickerKind: "live_what_if_player",
        },
        {
          questionId: "live_threats",
          labelAr: arG.questions.sigLiveThreatsLabel,
          labelEn: enG.questions.sigLiveThreatsLabel,
        },
        {
          questionId: "my_live_rank",
          labelAr: arG.questions.myLiveRankLabel,
          labelEn: enG.questions.myLiveRankLabel,
        },
      ],
      gwId: block?.gwId ?? activeGw,
      personalized: true,
    };
  }

  // ── 7C) My Team: Live Rank Threats ───────────────────────────────────────
  if (questionId === "live_threats") {
    if (!linked) {
      return {
        questionId,
        questionTextAr: arG.questions.sigLiveThreatsLabel,
        questionTextEn: enG.questions.sigLiveThreatsLabel,
        answerAr: format(arG.answers.liveRankGuest, { gw: activeGw }),
        answerEn: format(enG.answers.liveRankGuest, { gw: activeGw }),
        blocks: [{ kind: "link_fpl_prompt", reason: "live_needed" }],
        followUps: [
          {
            questionId: "gw_fixtures_deadline",
            labelAr: format(arG.questions.gwFixturesLabel, { gw: activeGw }),
            labelEn: format(enG.questions.gwFixturesLabel, { gw: activeGw }),
          },
        ],
        gwId: activeGw,
        personalized: false,
      };
    }

    const res = await executeAskTool(
      "get_live_rank_and_alltime",
      { mode: "threats" },
      ctx
    );
    const block =
      res.uiBlock?.kind === "live_impact"
        ? (res.uiBlock as AskLiveImpactBlock)
        : null;
    const hasThreats = Boolean(block && block.threats.length > 0);
    const rankStr = block?.liveRank ? `#${numFmt.format(block.liveRank)}` : "—";

    return {
      questionId,
      questionTextAr: arG.questions.sigLiveThreatsLabel,
      questionTextEn: enG.questions.sigLiveThreatsLabel,
      answerAr: block
        ? format(
            hasThreats
              ? arG.answers.liveThreatsAnswer
              : arG.answers.liveThreatsCalm,
            {
              gw: block.gwId,
              pts: block.livePoints ?? 0,
              rank: rankStr,
            }
          )
        : format(arG.answers.liveRankGuest, { gw: activeGw }),
      answerEn: block
        ? format(
            hasThreats
              ? enG.answers.liveThreatsAnswer
              : enG.answers.liveThreatsCalm,
            {
              gw: block.gwId,
              pts: block.livePoints ?? 0,
              rank: rankStr,
            }
          )
        : format(enG.answers.liveRankGuest, { gw: activeGw }),
      blocks: block ? [block] : [],
      followUps: [
        {
          questionId: "my_live_rank",
          labelAr: arG.questions.myLiveRankLabel,
          labelEn: enG.questions.myLiveRankLabel,
        },
        {
          questionId: "all_time_consensus",
          labelAr: arG.questions.allTimeConsensusLabel,
          labelEn: enG.questions.allTimeConsensusLabel,
        },
      ],
      gwId: block?.gwId ?? activeGw,
      personalized: true,
    };
  }

  // ── 8) Price Changes (Squad Shield or Market) ────────────────────────────
  if (
    questionId === "my_price_shield" ||
    questionId === "price_changes_tonight"
  ) {
    const isSquad = questionId === "my_price_shield" && linked;
    const res = await executeAskTool(
      "get_price_change_outlook",
      { scope: isSquad ? "my_squad" : "top_movers", direction: "both" },
      ctx
    );
    const composed = composePriceOutlookReply({
      gwId: ctx.openGwId,
      isSquadScope: isSquad,
      linked,
      toolResult: res,
      ctx,
    });
    return {
      questionId,
      questionTextAr:
        questionId === "my_price_shield"
          ? arG.questions.myPriceShieldLabel
          : arG.questions.priceChangesLabel,
      questionTextEn:
        questionId === "my_price_shield"
          ? enG.questions.myPriceShieldLabel
          : enG.questions.priceChangesLabel,
      answerAr: composed.answerAr,
      answerEn: composed.answerEn,
      blocks: res.uiBlock ? [res.uiBlock] : [],
      followUps: composed.followUps,
      gwId: ctx.openGwId,
      personalized: isSquad,
    };
  }

  // ── 9) Players & Market: Filtered Scout / Differentials / xPts / Leaderboards
  if (
    questionId === "scout_by_filter" ||
    questionId === "scout_differentials" ||
    questionId === "scout_xpts" ||
    questionId === "market_leaderboard"
  ) {
    const requestedMetric =
      typeof params.sortBy === "string"
        ? (params.sortBy as AskScoutSortBy)
        : questionId === "scout_by_filter"
          ? "horizon_xpts"
          : "total_points";

    const rawPos = Number(params.positionId ?? 0);
    const positionId: AskPositionId | null =
      rawPos === 1 || rawPos === 2 || rawPos === 3 || rawPos === 4
        ? rawPos
        : null;
    const rawMaxPrice = Number(params.maxPriceTenths ?? 0);
    const maxPriceTenths =
      Number.isFinite(rawMaxPrice) && rawMaxPrice >= 40 && rawMaxPrice <= 180
        ? Math.round(rawMaxPrice)
        : null;
    const rawMaxOwn = Number(params.maxOwnershipPct ?? 0);
    const customMaxOwnPct =
      Number.isFinite(rawMaxOwn) && rawMaxOwn >= 5 && rawMaxOwn <= 25
        ? Math.round(rawMaxOwn)
        : null;
    const diffMaxOwnPct = customMaxOwnPct ?? 10;

    const toolArgs =
      questionId === "scout_by_filter"
        ? {
            mode: "recommend",
            sortBy: requestedMetric,
            positionId,
            maxPriceTenths,
            maxOwnershipPct:
              requestedMetric === "differential" ? diffMaxOwnPct : null,
            excludeOwned: linked,
            limit: 6,
          }
        : questionId === "scout_differentials"
          ? {
              mode: "recommend",
              sortBy: "differential",
              maxOwnershipPct: diffMaxOwnPct,
              excludeOwned: linked,
              limit: 6,
            }
          : questionId === "scout_xpts"
            ? {
                mode: "recommend",
                sortBy: "horizon_xpts",
                excludeOwned: linked,
                limit: 6,
              }
            : {
                mode: "leaderboard",
                sortBy: requestedMetric,
                limit: 8,
              };

    const res = await executeAskTool("scout_players", toolArgs, ctx);
    const metricLabels = metricLabelPair(requestedMetric);

    if (questionId === "market_leaderboard") {
      return {
        questionId,
        questionTextAr: metricLabels.ar,
        questionTextEn: metricLabels.en,
        answerAr: format(arG.answers.leaderboardAnswer, {
          metric: metricLabels.ar,
          gw: activeGw,
        }),
        answerEn: format(enG.answers.leaderboardAnswer, {
          metric: metricLabels.en,
          gw: activeGw,
        }),
        blocks: res.uiBlock ? [res.uiBlock] : [],
        followUps: [
          {
            questionId: "scout_by_filter",
            labelAr: arG.verdicts.fuScoutFilter,
            labelEn: enG.verdicts.fuScoutFilter,
            pickerKind: "scout_filter",
          },
          {
            questionId: "price_changes_tonight",
            labelAr: arG.questions.priceChangesLabel,
            labelEn: enG.questions.priceChangesLabel,
          },
        ],
        gwId: ctx.openGwId,
        personalized: false,
      };
    }

    const composed = composeScoutReply({
      gwId: ctx.openGwId,
      linked,
      toolResult: res,
      ctx,
    });

    const posLabel = (pos: AskPositionId | null, loc: "ar" | "en"): string => {
      const c = getDictionary(loc).ask.cards;
      const p = getDictionary(loc).ask.guided.pickers;
      if (pos === 1) return c.posGkp;
      if (pos === 2) return c.posDef;
      if (pos === 3) return c.posMid;
      if (pos === 4) return c.posFwd;
      return p.scoutPosAll;
    };

    const filterSummaryAr =
      questionId === "scout_by_filter"
        ? `${arG.questions.scoutFilterLabel} · ${posLabel(positionId, "ar")}${maxPriceTenths ? ` · ≤ ${formatBank(maxPriceTenths)}` : ""}`
        : questionId === "scout_differentials"
          ? customMaxOwnPct && customMaxOwnPct !== 10
            ? `${arG.questions.scoutDiffsLabel} · ≤ ${customMaxOwnPct}%`
            : arG.questions.scoutDiffsLabel
          : arG.questions.scoutXptsLabel;
    const filterSummaryEn =
      questionId === "scout_by_filter"
        ? `${enG.questions.scoutFilterLabel} · ${posLabel(positionId, "en")}${maxPriceTenths ? ` · ≤ ${formatBank(maxPriceTenths)}` : ""}`
        : questionId === "scout_differentials"
          ? customMaxOwnPct && customMaxOwnPct !== 10
            ? `${enG.questions.scoutDiffsLabel} · ≤ ${customMaxOwnPct}%`
            : enG.questions.scoutDiffsLabel
          : enG.questions.scoutXptsLabel;

    return {
      questionId,
      questionTextAr: filterSummaryAr,
      questionTextEn: filterSummaryEn,
      answerAr: composed.answerAr,
      answerEn: composed.answerEn,
      blocks: res.uiBlock ? [res.uiBlock] : [],
      followUps: composed.followUps,
      gwId: ctx.openGwId,
      personalized: linked,
    };
  }

  // ── 10A) Players & Market: Single-Player Dossier (Buy / Hold / Avoid) ────
  if (questionId === "player_dossier") {
    const playerId = Number(params.playerId ?? 0);
    const targetPlayer =
      Number.isInteger(playerId) && playerId > 0
        ? ctx.playerById.get(playerId) ?? null
        : null;

    if (!targetPlayer) {
      return answerAskGuidedQuestion({
        questionId: "scout_xpts",
        ctx,
      });
    }

    const res = await executeAskTool(
      "compare_players",
      { players: [targetPlayer.id], horizonGws: 5 },
      ctx
    );
    const composed = composePlayerDossierReply({
      gwId: ctx.openGwId,
      linked,
      toolResult: res,
      ctx,
    });

    return {
      questionId,
      questionTextAr: format(arG.verdicts.fuPlayerDossier, {
        player: targetPlayer.webName,
      }),
      questionTextEn: format(enG.verdicts.fuPlayerDossier, {
        player: targetPlayer.webName,
      }),
      answerAr: composed.answerAr,
      answerEn: composed.answerEn,
      blocks: res.uiBlock ? [res.uiBlock] : [],
      followUps: composed.followUps,
      gwId: ctx.openGwId,
      personalized: linked,
    };
  }

  // ── 10) Players & Market: Compare 2 or 3 Players ─────────────────────────
  if (questionId === "compare_two_players") {
    const idA = Number(params.playerA ?? 0);
    const idB = Number(params.playerB ?? 0);
    const idC = Number(params.playerC ?? 0);
    const pA = ctx.playerById.get(idA) ?? null;
    const pB = ctx.playerById.get(idB) ?? null;
    const pC =
      Number.isInteger(idC) && idC > 0 && idC !== idA && idC !== idB
        ? ctx.playerById.get(idC) ?? null
        : null;

    if (!pA || !pB) {
      return answerAskGuidedQuestion({
        questionId: "scout_xpts",
        ctx,
      });
    }

    const playerIds = pC ? [pA.id, pB.id, pC.id] : [pA.id, pB.id];
    const res = await executeAskTool(
      "compare_players",
      { players: playerIds, horizonGws: 5 },
      ctx
    );
    const composed = composeCompareOrStartBenchReply({
      gwId: ctx.openGwId,
      mode: "compare",
      linked,
      toolResult: res,
      ctx,
    });

    const title = pC
      ? `${pA.webName} vs ${pB.webName} vs ${pC.webName}`
      : `${pA.webName} vs ${pB.webName}`;

    return {
      questionId,
      questionTextAr: title,
      questionTextEn: title,
      answerAr: composed.answerAr,
      answerEn: composed.answerEn,
      blocks: res.uiBlock ? [res.uiBlock] : [],
      followUps: composed.followUps,
      gwId: ctx.openGwId,
      personalized: linked,
    };
  }

  // ── 11) Dream Team (GW or Season Overall) ────────────────────────────────
  if (questionId === "dream_team") {
    const mode: "gw" | "overall" =
      params.mode === "overall" ? "overall" : "gw";
    const board = await loadDreamTeamBoard({
      mode,
      gameweekId: mode === "gw" ? activeGw : undefined,
    }).catch(() => null);

    const qAr =
      mode === "overall"
        ? arG.pickers.dreamModeSeason
        : format(arG.pickers.dreamModeGw, { gw: board?.gameweekId ?? activeGw });
    const qEn =
      mode === "overall"
        ? enG.pickers.dreamModeSeason
        : format(enG.pickers.dreamModeGw, { gw: board?.gameweekId ?? activeGw });

    if (!board) {
      return {
        questionId,
        questionTextAr: qAr,
        questionTextEn: qEn,
        answerAr: arG.answers.dreamTeamEmpty,
        answerEn: enG.answers.dreamTeamEmpty,
        blocks: [
          {
            kind: "site_guide_card",
            badgeKey: "market",
            titleAr: qAr,
            titleEn: qEn,
            highlightsAr: [],
            highlightsEn: [],
            actions: [
              {
                labelAr: getDictionary("ar").ask.cards.dreamTeamOpenAll,
                labelEn: getDictionary("en").ask.cards.dreamTeamOpenAll,
                href: "/dream-team",
                primary: true,
              },
            ],
          },
        ],
        followUps: [],
        gwId: activeGw,
        personalized: false,
      };
    }

    const block: AskDreamTeamBlock = {
      kind: "dream_team_card",
      mode: board.mode,
      gwId: board.gameweekId,
      formation: board.formation,
      totalPoints: board.totalPoints,
      averageGwScore: board.averageGwScore,
      highestGwScore: board.highestGwScore,
      isProvisional: board.isProvisional,
      players: board.players.map((p) => ({
        id: p.id,
        code: p.code,
        webName: p.webName,
        teamShort: p.team.shortName,
        teamCode: p.team.code,
        positionId: toPosId(p.positionId),
        points: p.points,
        isTopPlayer: p.isTopPlayer,
        priceTenths: p.nowCost,
      })),
      dreamTeamHref:
        board.mode === "overall"
          ? "/dream-team?mode=overall"
          : `/dream-team?gw=${board.gameweekId ?? activeGw}`,
    };

    return {
      questionId,
      questionTextAr: qAr,
      questionTextEn: qEn,
      answerAr:
        board.mode === "overall"
          ? format(arG.answers.dreamTeamSeasonAnswer, {
              formation: board.formation,
              total: board.totalPoints,
              topPlayer: board.topPlayer.webName,
              topPts: board.topPlayer.points,
            })
          : format(arG.answers.dreamTeamGwAnswer, {
              gw: board.gameweekId ?? activeGw,
              formation: board.formation,
              total: board.totalPoints,
              topPlayer: board.topPlayer.webName,
              topPts: board.topPlayer.points,
            }),
      answerEn:
        board.mode === "overall"
          ? format(enG.answers.dreamTeamSeasonAnswer, {
              formation: board.formation,
              total: board.totalPoints,
              topPlayer: board.topPlayer.webName,
              topPts: board.topPlayer.points,
            })
          : format(enG.answers.dreamTeamGwAnswer, {
              gw: board.gameweekId ?? activeGw,
              formation: board.formation,
              total: board.totalPoints,
              topPlayer: board.topPlayer.webName,
              topPts: board.topPlayer.points,
            }),
      blocks: [block],
      followUps: [
        {
          questionId: "dream_team",
          labelAr:
            mode === "overall"
              ? format(arG.pickers.dreamModeGw, { gw: activeGw })
              : arG.pickers.dreamModeSeason,
          labelEn:
            mode === "overall"
              ? format(enG.pickers.dreamModeGw, { gw: activeGw })
              : enG.pickers.dreamModeSeason,
          params: { mode: mode === "overall" ? "gw" : "overall" },
        },
        {
          questionId: "all_time_number_one",
          labelAr: arG.questions.allTimeOneLabel,
          labelEn: enG.questions.allTimeOneLabel,
        },
      ],
      gwId: board.gameweekId ?? activeGw,
      personalized: false,
    };
  }

  // ── 12) Fixtures & Deadline ──────────────────────────────────────────────
  if (questionId === "gw_fixtures_deadline") {
    const fxRes = await queryGameweekFixtures(activeGw).catch(() => null);
    const items: AskFixtureCardItem[] = (fxRes?.data ?? []).map((f) => ({
      id: f.id,
      gwId: activeGw,
      kickoffIso: f.kickoffTime,
      homeShort: f.home.shortName,
      homeCode: f.home.code,
      awayShort: f.away.shortName,
      awayCode: f.away.code,
      homeScore: f.homeScore,
      awayScore: f.awayScore,
      started: Boolean(f.started),
      finished: f.finished,
      homeFdr: clampFdr(f.homeDifficulty),
      awayFdr: clampFdr(f.awayDifficulty),
    }));

    const block: AskFixturesSummaryBlock = {
      kind: "fixtures_summary",
      gwId: activeGw,
      deadlineIso: ctx.deadlineIso,
      focusClubShort: null,
      fixtures: items,
      fixturesHref: `/fixtures?gw=${activeGw}`,
    };

    return {
      questionId,
      questionTextAr: format(
        ctx.gwPhase === "live"
          ? arG.questions.gwFixturesLiveLabel
          : arG.questions.gwFixturesLabel,
        { gw: activeGw }
      ),
      questionTextEn: format(
        ctx.gwPhase === "live"
          ? enG.questions.gwFixturesLiveLabel
          : enG.questions.gwFixturesLabel,
        { gw: activeGw }
      ),
      answerAr: format(arG.answers.gwFixturesAnswer, {
        gw: activeGw,
        count: items.length,
      }),
      answerEn: format(enG.answers.gwFixturesAnswer, {
        gw: activeGw,
        count: items.length,
      }),
      blocks: [block],
      followUps: [
        {
          questionId: "fdr_swings",
          labelAr: arG.questions.fdrSwingsLabel,
          labelEn: enG.questions.fdrSwingsLabel,
        },
        {
          questionId: "predicted_lineups",
          labelAr: format(arG.questions.predictedLineupsLabel, {
            gw: ctx.openGwId,
          }),
          labelEn: format(enG.questions.predictedLineupsLabel, {
            gw: ctx.openGwId,
          }),
        },
      ],
      gwId: activeGw,
      personalized: false,
    };
  }

  // ── 12B) Upcoming Double & Blank Gameweeks Radar (DGW & BGW) ─────────────
  if (questionId === "dgw_bgw_radar") {
    const fromGw = ctx.openGwId;
    const toGw = FPL_FINAL_GW;
    const items: AskSpecialGwItem[] = [];
    let dgwGwCount = 0;
    let bgwGwCount = 0;

    for (let g = fromGw; g <= toGw; g += 1) {
      const dgwClubs: AskSpecialGwClubDigest[] = [];
      const bgwClubs: AskSpecialGwClubDigest[] = [];
      const dgwTeamIds = new Set<number>();
      const bgwTeamIds = new Set<number>();

      for (const team of ctx.dataset.teams) {
        const fxs = ctx.dataset.teamFixtures[team.id]?.[g] ?? [];
        if (fxs.length >= 2) {
          dgwTeamIds.add(team.id);
          dgwClubs.push({
            teamId: team.id,
            teamCode: team.code,
            teamShort: team.shortName,
            fixtureCount: fxs.length,
          });
        } else if (fxs.length === 0) {
          bgwTeamIds.add(team.id);
          bgwClubs.push({
            teamId: team.id,
            teamCode: team.code,
            teamShort: team.shortName,
            fixtureCount: 0,
          });
        }
      }

      if (dgwClubs.length === 0 && bgwClubs.length === 0) continue;
      if (dgwClubs.length > 0) dgwGwCount += 1;
      if (bgwClubs.length > 0) bgwGwCount += 1;

      const ownedDgwPlayers =
        linked && ctx.openGwState
          ? ctx.openGwState.squad
              .filter((m) => dgwTeamIds.has(m.player.team.id))
              .map((m) => m.player.webName)
          : [];
      const ownedBgwPlayers =
        linked && ctx.openGwState
          ? ctx.openGwState.squad
              .filter((m) => bgwTeamIds.has(m.player.team.id))
              .map((m) => m.player.webName)
          : [];

      const chipHint: AskSpecialGwItem["chipHint"] =
        bgwClubs.length >= 4 || ownedBgwPlayers.length >= 3
          ? "FH"
          : dgwClubs.length >= 4 && ownedDgwPlayers.length >= 5
            ? "BB"
            : dgwClubs.length >= 2
              ? "TC"
              : null;

      items.push({
        gwId: g,
        kind:
          dgwClubs.length > 0 && bgwClubs.length > 0
            ? "mixed"
            : dgwClubs.length > 0
              ? "dgw"
              : "bgw",
        dgwClubs,
        bgwClubs,
        ownedDgwPlayers,
        ownedBgwPlayers,
        chipHint,
        isProjected: false,
      });
    }

    // Merge unconfirmed Admin-curated Projected DGW/BGW windows cleanly separated from official GWs
    const officialGwIds = new Set(items.map((it) => it.gwId));
    const teamById = new Map(ctx.dataset.teams.map((t) => [t.id, t]));
    let projectedCount = 0;
    for (const proj of ctx.dataset.projectedSchedule ?? []) {
      if (proj.gwId < fromGw || proj.gwId > toGw) continue;
      if (officialGwIds.has(proj.gwId)) continue;
      const projClubs: AskSpecialGwClubDigest[] = proj.teamIds
        .map((tid) => teamById.get(tid))
        .filter((t): t is NonNullable<typeof t> => Boolean(t))
        .map((t) => ({
          teamId: t.id,
          teamCode: t.code,
          teamShort: t.shortName,
          fixtureCount: proj.kind === "bgw" ? 0 : 2,
        }));
      const projTeamSet = new Set(projClubs.map((c) => c.teamId));
      const ownedProjPlayers =
        linked && ctx.openGwState
          ? ctx.openGwState.squad
              .filter((m) => projTeamSet.has(m.player.team.id))
              .map((m) => m.player.webName)
          : [];
      const chipHint: AskSpecialGwItem["chipHint"] =
        proj.kind === "bgw"
          ? "FH"
          : proj.kind === "dgw"
            ? projClubs.length >= 4
              ? "BB"
              : "TC"
            : "FH";
      projectedCount += 1;
      items.push({
        gwId: proj.gwId,
        kind: proj.kind,
        dgwClubs: proj.kind === "bgw" ? [] : projClubs,
        bgwClubs: proj.kind === "dgw" ? [] : projClubs,
        ownedDgwPlayers: proj.kind === "bgw" ? [] : ownedProjPlayers,
        ownedBgwPlayers: proj.kind === "dgw" ? [] : ownedProjPlayers,
        chipHint,
        isProjected: true,
        probabilityPct: proj.probabilityPct,
        noteAr: proj.noteAr || undefined,
        noteEn: proj.noteEn || undefined,
      });
    }
    items.sort((a, b) => a.gwId - b.gwId);

    const block: AskSpecialGwsBlock = {
      kind: "special_gws",
      fromGw,
      toGw,
      linked,
      items: items.slice(0, 8),
      plannerHref: "/planner",
    };

    let answerAr: string;
    let answerEn: string;
    if (items.length === 0) {
      answerAr = format(arG.answers.dgwBgwNoneAnswer, { from: fromGw, to: toGw });
      answerEn = format(enG.answers.dgwBgwNoneAnswer, { from: fromGw, to: toGw });
    } else if (dgwGwCount === 0 && bgwGwCount === 0 && projectedCount > 0) {
      const topProj = items[0]!;
      const arCards = getDictionary("ar").ask.cards;
      const enCards = getDictionary("en").ask.cards;
      const kindAr =
        topProj.kind === "dgw"
          ? arCards.specialGwsKindDgw
          : topProj.kind === "bgw"
            ? arCards.specialGwsKindBgw
            : arCards.specialGwsKindMixed;
      const kindEn =
        topProj.kind === "dgw"
          ? enCards.specialGwsKindDgw
          : topProj.kind === "bgw"
            ? enCards.specialGwsKindBgw
            : enCards.specialGwsKindMixed;
      answerAr = format(arG.answers.dgwBgwProjectedOnlyAnswer, {
        from: fromGw,
        to: toGw,
        count: projectedCount,
        gw: topProj.gwId,
        kind: kindAr,
        pct: topProj.probabilityPct ?? 60,
      });
      answerEn = format(enG.answers.dgwBgwProjectedOnlyAnswer, {
        from: fromGw,
        to: toGw,
        count: projectedCount,
        gw: topProj.gwId,
        kind: kindEn,
        pct: topProj.probabilityPct ?? 60,
      });
    } else {
      const linesAr: string[] = [
        format(arG.answers.dgwBgwSummaryAnswer, {
          from: fromGw,
          to: toGw,
          dgwCount: dgwGwCount,
          bgwCount: bgwGwCount,
        }),
      ];
      const linesEn: string[] = [
        format(enG.answers.dgwBgwSummaryAnswer, {
          from: fromGw,
          to: toGw,
          dgwCount: dgwGwCount,
          bgwCount: bgwGwCount,
        }),
      ];
      const nextDgw = items.find((it) => !it.isProjected && it.dgwClubs.length > 0);
      if (nextDgw) {
        linesAr.push(
          format(arG.answers.dgwBgwNextDgwBullet, {
            gw: nextDgw.gwId,
            clubs: nextDgw.dgwClubs.length,
            squadPart: linked
              ? format(arG.answers.dgwBgwSquadDgwPart, {
                  count: nextDgw.ownedDgwPlayers.length,
                })
              : "",
          })
        );
        linesEn.push(
          format(enG.answers.dgwBgwNextDgwBullet, {
            gw: nextDgw.gwId,
            clubs: nextDgw.dgwClubs.length,
            squadPart: linked
              ? format(enG.answers.dgwBgwSquadDgwPart, {
                  count: nextDgw.ownedDgwPlayers.length,
                })
              : "",
          })
        );
      }
      const nextBgw = items.find((it) => !it.isProjected && it.bgwClubs.length > 0);
      if (nextBgw) {
        linesAr.push(
          format(arG.answers.dgwBgwNextBgwBullet, {
            gw: nextBgw.gwId,
            clubs: nextBgw.bgwClubs.length,
            squadPart: linked
              ? format(arG.answers.dgwBgwSquadBgwPart, {
                  count: nextBgw.ownedBgwPlayers.length,
                })
              : "",
          })
        );
        linesEn.push(
          format(enG.answers.dgwBgwNextBgwBullet, {
            gw: nextBgw.gwId,
            clubs: nextBgw.bgwClubs.length,
            squadPart: linked
              ? format(enG.answers.dgwBgwSquadBgwPart, {
                  count: nextBgw.ownedBgwPlayers.length,
                })
              : "",
          })
        );
      }
      const nextProj = items.find((it) => it.isProjected);
      if (nextProj) {
        const arCards = getDictionary("ar").ask.cards;
        const enCards = getDictionary("en").ask.cards;
        const pKindAr =
          nextProj.kind === "dgw"
            ? arCards.specialGwsKindDgw
            : nextProj.kind === "bgw"
              ? arCards.specialGwsKindBgw
              : arCards.specialGwsKindMixed;
        const pKindEn =
          nextProj.kind === "dgw"
            ? enCards.specialGwsKindDgw
            : nextProj.kind === "bgw"
              ? enCards.specialGwsKindBgw
              : enCards.specialGwsKindMixed;
        linesAr.push(
          format(arG.answers.dgwBgwProjectedBullet, {
            gw: nextProj.gwId,
            kind: pKindAr,
            pct: nextProj.probabilityPct ?? 60,
          })
        );
        linesEn.push(
          format(enG.answers.dgwBgwProjectedBullet, {
            gw: nextProj.gwId,
            kind: pKindEn,
            pct: nextProj.probabilityPct ?? 60,
          })
        );
      }
      answerAr = linesAr.join("\n\n");
      answerEn = linesEn.join("\n\n");
    }

    return {
      questionId,
      questionTextAr: arG.questions.dgwBgwRadarLabel,
      questionTextEn: enG.questions.dgwBgwRadarLabel,
      answerAr,
      answerEn,
      blocks: [block],
      followUps: [
        {
          questionId: "my_chips",
          labelAr: arG.questions.myChipsLabel,
          labelEn: enG.questions.myChipsLabel,
        },
        ...(linked
          ? [
              {
                questionId: "my_best_transfer",
                labelAr: format(arG.questions.myTransferLabel, {
                  gw: ctx.openGwId,
                }),
                labelEn: format(enG.questions.myTransferLabel, {
                  gw: ctx.openGwId,
                }),
              },
            ]
          : []),
        {
          questionId: "fdr_swings",
          labelAr: arG.questions.fdrSwingsLabel,
          labelEn: enG.questions.fdrSwingsLabel,
        },
      ],
      gwId: ctx.openGwId,
      personalized: linked,
    };
  }

  // ── 13) FDR Swings (Easiest & Hardest 5 GWs) ─────────────────────────────
  if (questionId === "fdr_swings") {
    const fdrDataset =
      ctx.dataset.fdrDataset ?? (await queryFdrDataset().catch(() => null))?.data;
    const blocks: AskUiBlock[] = [];

    if (fdrDataset) {
      const endGw = Math.min(FPL_FINAL_GW, ctx.openGwId + 4);
      const windowGws = resolveWindowGameweeks(
        fdrDataset.gameweeks,
        ctx.openGwId,
        "custom",
        endGw
      );
      const rows = buildFdrMatrixRows({
        dataset: fdrDataset,
        windowGameweeks: windowGws,
        mode: "overall",
        sort: "easiest",
      });
      const easiest = rows.slice(0, 5);
      const hardest = rows.slice(-3).reverse();

      const formatClubLine = (row: (typeof rows)[number]) => {
        const oppList = row.cells
          .map((c) =>
            c.fixtures.length === 0
              ? "BGW"
              : c.fixtures
                  .map((m) => `${m.opponent.shortName}(${m.isHome ? "H" : "A"})`)
                  .join("+")
          )
          .join(" · ");
        return `${row.team.shortName} (${row.averageDifficulty.toFixed(2)}) — ${oppList}`;
      };

      const highlightsAr = [
        ...easiest.map((r) => `▲ ${formatClubLine(r)}`),
        ...hardest.map((r) => `▼ ${formatClubLine(r)}`),
      ];
      const highlightsEn = highlightsAr;

      const toFdrSwingRow = (
        row: (typeof rows)[number],
        tier: "easy" | "hard"
      ): AskFdrSwingRow => ({
        tier,
        teamShort: row.team.shortName,
        teamName: row.team.name,
        teamCode: row.team.code,
        avgDifficulty: row.averageDifficulty,
        fixtures: row.cells.flatMap((c): AskFixturePill[] => {
          if (c.fixtures.length === 0) {
            return [
              {
                gwId: c.gameweekId,
                opponentShort: "BGW",
                isHome: true,
                fdr: 3,
                isBlank: true,
              },
            ];
          }
          return c.fixtures.map((m) => ({
            gwId: c.gameweekId,
            opponentShort: m.opponent.shortName,
            isHome: m.isHome,
            fdr: clampFdr(m.ratings.overall),
            isBlank: false,
          }));
        }),
      });

      const fdrRows: AskFdrSwingRow[] = [
        ...easiest.map((r) => toFdrSwingRow(r, "easy")),
        ...hardest.map((r) => toFdrSwingRow(r, "hard")),
      ];

      blocks.push({
        kind: "site_guide_card",
        badgeKey: "fixtures_clubs",
        titleAr: format(arG.questions.fdrSwingsCardTitle, {
          from: ctx.openGwId,
          to: endGw,
        }),
        titleEn: format(enG.questions.fdrSwingsCardTitle, {
          from: ctx.openGwId,
          to: endGw,
        }),
        highlightsAr,
        highlightsEn,
        fdrRows,
        actions: [
          {
            labelAr: getDictionary("ar").nav.fdr,
            labelEn: getDictionary("en").nav.fdr,
            href: "/fdr",
            primary: true,
          },
          {
            labelAr: getDictionary("ar").nav.fixtures,
            labelEn: getDictionary("en").nav.fixtures,
            href: "/fixtures",
          },
        ],
      });
    }

    const endGwFdr = Math.min(FPL_FINAL_GW, ctx.openGwId + 4);
    let fdrAnswerAr = arG.answers.fdrSwingsAnswer;
    let fdrAnswerEn = enG.answers.fdrSwingsAnswer;
    const firstGuideBlock = blocks[0];
    if (
      firstGuideBlock?.kind === "site_guide_card" &&
      firstGuideBlock.fdrRows &&
      firstGuideBlock.fdrRows.length > 0
    ) {
      const easyNames = firstGuideBlock.fdrRows
        .filter((r) => r.tier === "easy")
        .slice(0, 3)
        .map((r) => r.teamShort);
      const hardNames = firstGuideBlock.fdrRows
        .filter((r) => r.tier === "hard")
        .slice(0, 2)
        .map((r) => r.teamShort);
      if (easyNames.length > 0 && hardNames.length > 0) {
        fdrAnswerAr = format(arG.verdicts.fdrSwingsDynamic, {
          from: ctx.openGwId,
          to: endGwFdr,
          easy: easyNames.join("، "),
          hard: hardNames.join("، "),
        });
        fdrAnswerEn = format(enG.verdicts.fdrSwingsDynamic, {
          from: ctx.openGwId,
          to: endGwFdr,
          easy: easyNames.join(", "),
          hard: hardNames.join(", "),
        });
      }
    }

    return {
      questionId,
      questionTextAr: arG.questions.fdrSwingsLabel,
      questionTextEn: enG.questions.fdrSwingsLabel,
      answerAr: fdrAnswerAr,
      answerEn: fdrAnswerEn,
      blocks,
      followUps: [
        {
          questionId: "pl_standings",
          labelAr: arG.questions.plStandingsLabel,
          labelEn: enG.questions.plStandingsLabel,
        },
        {
          questionId: "scout_xpts",
          labelAr: arG.questions.scoutXptsLabel,
          labelEn: enG.questions.scoutXptsLabel,
        },
      ],
      gwId: ctx.openGwId,
      personalized: false,
    };
  }

  // ── 14) Premier League Standings / Set Pieces ────────────────────────────
  if (questionId === "pl_standings" || questionId === "set_pieces") {
    const mode = questionId === "set_pieces" ? "set_pieces" : "standings";
    const res = await executeAskTool(
      "get_league_and_club_intel",
      { mode, limit: 12 },
      ctx
    );
    let standingsAr =
      mode === "set_pieces"
        ? arG.answers.setPiecesAnswer
        : arG.answers.plStandingsAnswer;
    let standingsEn =
      mode === "set_pieces"
        ? enG.answers.setPiecesAnswer
        : enG.answers.plStandingsAnswer;

    if (mode === "standings" && ctx.dataset.clubHealthByTeamId) {
      const healthEntries = ctx.dataset.teams
        .map((t) => ({
          team: t,
          h: ctx.dataset.clubHealthByTeamId?.[t.id],
        }))
        .filter(
          (x): x is { team: (typeof ctx.dataset.teams)[number]; h: NonNullable<typeof x.h> } =>
            Boolean(x.h && x.h.played > 0)
        );
      const leader = [...healthEntries].sort(
        (a, b) => a.h.leagueRank - b.h.leagueRank
      )[0];
      const bestDef = [...healthEntries].sort(
        (a, b) =>
          (a.h.seasonGa ?? a.h.recent5Ga) - (b.h.seasonGa ?? b.h.recent5Ga) ||
          a.h.defenceLeakinessRatio - b.h.defenceLeakinessRatio
      )[0];
      const leakiest = [...healthEntries].sort(
        (a, b) =>
          b.h.recent5Ga - a.h.recent5Ga ||
          b.h.defenceLeakinessRatio - a.h.defenceLeakinessRatio
      )[0];
      if (leader && bestDef && leakiest) {
        const sp = {
          leader: leader.team.name,
          pts: leader.h.seasonPoints,
          bestDef: bestDef.team.name,
          bestDefGa: bestDef.h.seasonGa ?? bestDef.h.recent5Ga,
          leakiest: leakiest.team.name,
          leakiestR5: leakiest.h.recent5Ga,
        };
        standingsAr = format(arG.verdicts.standingsTopSummary, sp);
        standingsEn = format(enG.verdicts.standingsTopSummary, sp);
      }
    }

    return {
      questionId,
      questionTextAr:
        mode === "set_pieces"
          ? arG.questions.setPiecesLabel
          : arG.questions.plStandingsLabel,
      questionTextEn:
        mode === "set_pieces"
          ? enG.questions.setPiecesLabel
          : enG.questions.plStandingsLabel,
      answerAr: standingsAr,
      answerEn: standingsEn,
      blocks: res.uiBlock ? [res.uiBlock] : [],
      followUps: [
        {
          questionId: mode === "set_pieces" ? "pl_standings" : "set_pieces",
          labelAr:
            mode === "set_pieces"
              ? arG.questions.plStandingsLabel
              : arG.questions.setPiecesLabel,
          labelEn:
            mode === "set_pieces"
              ? enG.questions.plStandingsLabel
              : enG.questions.setPiecesLabel,
        },
        {
          questionId: "fdr_swings",
          labelAr: arG.questions.fdrSwingsLabel,
          labelEn: enG.questions.fdrSwingsLabel,
        },
      ],
      gwId: ctx.openGwId,
      personalized: false,
    };
  }

  // ── 15) Full Club Dossier (Fixtures + Set Pieces + Intel/Lineup/Injuries)
  if (questionId === "club_dossier") {
    const clubShort =
      typeof params.club === "string"
        ? params.club.trim().toUpperCase()
        : ctx.dataset.teams[0]?.shortName ?? "ARS";
    const club =
      ctx.dataset.teams.find((t) => t.shortName.toUpperCase() === clubShort) ??
      ctx.dataset.teams[0];

    const [setPieceRes, intelRes, fdrRes] = await Promise.all([
      executeAskTool(
        "get_league_and_club_intel",
        { mode: "set_pieces", club: club.shortName },
        ctx
      ),
      executeAskTool(
        "get_doctor_intel",
        { club: club.shortName, topic: "all", limit: 6 },
        ctx
      ),
      ctx.dataset.fdrDataset
        ? Promise.resolve(ctx.dataset.fdrDataset)
        : queryFdrDataset()
            .then((r) => r.data)
            .catch(() => null),
    ]);

    const blocks: AskUiBlock[] = [];
    if (fdrRes) {
      const endGw = Math.min(FPL_FINAL_GW, ctx.openGwId + 4);
      const windowGws = resolveWindowGameweeks(
        fdrRes.gameweeks,
        ctx.openGwId,
        "custom",
        endGw
      );
      const rows = buildFdrMatrixRows({
        dataset: fdrRes,
        windowGameweeks: windowGws,
        mode: "overall",
        sort: "easiest",
      });
      const clubRow = rows.find((r) => r.team.id === club.id);
      if (clubRow) {
        const clubFixtures: AskFixtureCardItem[] = [];
        let syntheticId = club.id * 1000;
        for (const cell of clubRow.cells) {
          for (const m of cell.fixtures) {
            syntheticId++;
            clubFixtures.push({
              id: syntheticId,
              gwId: cell.gameweekId,
              kickoffIso: null,
              homeShort: m.isHome ? club.shortName : m.opponent.shortName,
              homeCode: m.isHome ? club.code : m.opponent.code,
              awayShort: m.isHome ? m.opponent.shortName : club.shortName,
              awayCode: m.isHome ? m.opponent.code : club.code,
              homeScore: null,
              awayScore: null,
              started: false,
              finished: false,
              homeFdr: clampFdr(m.ratings.overall),
              awayFdr: clampFdr(m.ratings.overall),
            });
          }
        }
        if (clubFixtures.length > 0) {
          blocks.push({
            kind: "fixtures_summary",
            gwId: ctx.openGwId,
            deadlineIso: ctx.deadlineIso,
            focusClubShort: club.shortName,
            fixtures: clubFixtures,
            fixturesHref: `/fdr`,
          });
        }
      }
    }
    if (setPieceRes.uiBlock) blocks.push(setPieceRes.uiBlock);
    if (intelRes.uiBlock) blocks.push(intelRes.uiBlock);

    const clubMomentum = buildClubDossierSummary({
      clubId: club.id,
      clubName: club.name,
      ctx,
    });

    return {
      questionId,
      questionTextAr: `${arG.questions.clubDossierLabel} · ${club.name}`,
      questionTextEn: `${enG.questions.clubDossierLabel} · ${club.name}`,
      answerAr:
        clubMomentum?.ar ??
        format(arG.answers.clubDossierAnswer, { club: club.name }),
      answerEn:
        clubMomentum?.en ??
        format(enG.answers.clubDossierAnswer, { club: club.name }),
      blocks,
      followUps: [
        {
          questionId: "fdr_swings",
          labelAr: arG.questions.fdrSwingsLabel,
          labelEn: enG.questions.fdrSwingsLabel,
        },
        {
          questionId: "injuries_cards",
          labelAr: arG.questions.injuriesCardsLabel,
          labelEn: enG.questions.injuriesCardsLabel,
        },
      ],
      gwId: ctx.openGwId,
      personalized: false,
    };
  }

  // ── 16) Doctor Intel: Injuries / Press Conferences / Lineups / Articles ──
  if (
    questionId === "injuries_cards" ||
    questionId === "press_conferences" ||
    questionId === "predicted_lineups" ||
    questionId === "doctor_articles"
  ) {
    const topic =
      questionId === "injuries_cards"
        ? "injuries"
        : questionId === "press_conferences"
          ? "press"
          : questionId === "predicted_lineups"
            ? "lineups"
            : "editorial";

    const res = await executeAskTool(
      "get_doctor_intel",
      { topic },
      ctx
    );
    const intelBlock =
      res.uiBlock?.kind === "doctor_intel"
        ? (res.uiBlock as AskDoctorIntelBlock)
        : null;

    const qAr =
      questionId === "injuries_cards"
        ? arG.questions.injuriesCardsLabel
        : questionId === "press_conferences"
          ? arG.questions.pressConfsLabel
          : questionId === "predicted_lineups"
            ? format(arG.questions.predictedLineupsLabel, { gw: ctx.openGwId })
            : arG.questions.doctorArticlesLabel;
    const qEn =
      questionId === "injuries_cards"
        ? enG.questions.injuriesCardsLabel
        : questionId === "press_conferences"
          ? enG.questions.pressConfsLabel
          : questionId === "predicted_lineups"
            ? format(enG.questions.predictedLineupsLabel, { gw: ctx.openGwId })
            : enG.questions.doctorArticlesLabel;

    if (intelBlock && intelBlock.items.length > 0) {
      const composed = composeDoctorIntelReply({
        topic,
        gwId: ctx.openGwId,
        linked,
        block: intelBlock,
        ctx,
      });
      return {
        questionId,
        questionTextAr: qAr,
        questionTextEn: qEn,
        answerAr: composed.answerAr,
        answerEn: composed.answerEn,
        blocks: [intelBlock],
        followUps: composed.followUps,
        gwId: ctx.openGwId,
        personalized: linked,
      };
    }

    const sectionHref =
      questionId === "injuries_cards"
        ? "/injuries"
        : questionId === "press_conferences"
          ? "/press-conferences"
          : questionId === "predicted_lineups"
            ? "/lineups"
            : "/news";

    const blocks: AskUiBlock[] = [
      {
        kind: "site_guide_card",
        badgeKey: "intel",
        titleAr: qAr,
        titleEn: qEn,
        highlightsAr: [],
        highlightsEn: [],
        actions: [
          {
            labelAr: qAr,
            labelEn: qEn,
            href: sectionHref,
            primary: true,
          },
        ],
      },
    ];

    return {
      questionId,
      questionTextAr: qAr,
      questionTextEn: qEn,
      answerAr: format(arG.answers.noIntelItems, { gw: ctx.openGwId }),
      answerEn: format(enG.answers.noIntelItems, { gw: ctx.openGwId }),
      blocks,
      followUps: [
        {
          questionId:
            questionId === "injuries_cards"
              ? "press_conferences"
              : "injuries_cards",
          labelAr:
            questionId === "injuries_cards"
              ? arG.questions.pressConfsLabel
              : arG.questions.injuriesCardsLabel,
          labelEn:
            questionId === "injuries_cards"
              ? enG.questions.pressConfsLabel
              : enG.questions.injuriesCardsLabel,
        },
        {
          questionId:
            questionId === "predicted_lineups"
              ? "doctor_articles"
              : "predicted_lineups",
          labelAr:
            questionId === "predicted_lineups"
              ? arG.questions.doctorArticlesLabel
              : format(arG.questions.predictedLineupsLabel, {
                  gw: ctx.openGwId,
                }),
          labelEn:
            questionId === "predicted_lineups"
              ? enG.questions.doctorArticlesLabel
              : format(enG.questions.predictedLineupsLabel, {
                  gw: ctx.openGwId,
                }),
        },
      ],
      gwId: ctx.openGwId,
      personalized: false,
    };
  }

  // ── 17) Exclusive Teams: All-Time #1 Spotlight ───────────────────────────
  if (questionId === "all_time_number_one") {
    const exclusiveSvc = await loadExclusiveService();
    const board = exclusiveSvc
      ? await exclusiveSvc.getExclusiveCategoryBoard("ALL_TIME").catch(() => null)
      : null;
    const rankedStars = board?.stars ?? [];
    const numberOne =
      rankedStars.find((s) => s.allTimeRank === 1) ??
      [...rankedStars].sort(
        (a, b) => (a.allTimeRank ?? 9999) - (b.allTimeRank ?? 9999)
      )[0] ??
      null;

    if (!numberOne) {
      return {
        questionId,
        questionTextAr: arG.questions.allTimeOneLabel,
        questionTextEn: enG.questions.allTimeOneLabel,
        answerAr: arG.answers.allTimeOneEmpty,
        answerEn: enG.answers.allTimeOneEmpty,
        blocks: [
          {
            kind: "site_guide_card",
            badgeKey: "exclusive",
            titleAr: arG.guides.exclusiveTitle,
            titleEn: enG.guides.exclusiveTitle,
            highlightsAr: [],
            highlightsEn: [],
            actions: [
              {
                labelAr: arG.guides.exclusiveCta2,
                labelEn: enG.guides.exclusiveCta2,
                href: "/exclusive-teams/all-time",
                primary: true,
              },
            ],
          },
        ],
        followUps: [],
        gwId: activeGw,
        personalized: false,
      };
    }

    const detail = exclusiveSvc
      ? await exclusiveSvc.getExclusiveStarDetail(numberOne.slug).catch(() => null)
      : null;
    const digest = detail
      ? starDetailToDigest(detail)
      : starCardToDigest(numberOne);
    const gwId = digest.gwId ?? activeGw;
    const rankNum = digest.allTimeRank ?? 1;

    const block: AskExclusiveSnapshotBlock = {
      kind: "exclusive_snapshot",
      mode: "star_spotlight",
      gwId,
      categorySlug: "all-time",
      isLive: digest.isLive,
      spotlight: digest,
      stars: [],
      consensus: null,
      exploreHref: "/exclusive-teams/all-time",
    };

    const answerAr = digest.captainName
      ? format(arG.answers.allTimeOneAnswer, {
          name: digest.nameAr,
          rank: rankNum,
          pts: digest.gwPoints ?? 0,
          gw: gwId,
          total: numFmt.format(digest.totalPoints ?? 0),
          captain: digest.captainName,
        })
      : format(arG.answers.allTimeOneNoCaptain, {
          name: digest.nameAr,
          rank: rankNum,
          pts: digest.gwPoints ?? 0,
          gw: gwId,
          total: numFmt.format(digest.totalPoints ?? 0),
        });
    const answerEn = digest.captainName
      ? format(enG.answers.allTimeOneAnswer, {
          name: digest.nameEn,
          rank: rankNum,
          pts: digest.gwPoints ?? 0,
          gw: gwId,
          total: numFmt.format(digest.totalPoints ?? 0),
          captain: digest.captainName,
        })
      : format(enG.answers.allTimeOneNoCaptain, {
          name: digest.nameEn,
          rank: rankNum,
          pts: digest.gwPoints ?? 0,
          gw: gwId,
          total: numFmt.format(digest.totalPoints ?? 0),
        });

    return {
      questionId,
      questionTextAr: arG.questions.allTimeOneLabel,
      questionTextEn: enG.questions.allTimeOneLabel,
      answerAr,
      answerEn,
      blocks: [block],
      followUps: [
        {
          questionId: "all_time_consensus",
          labelAr: arG.questions.allTimeConsensusLabel,
          labelEn: enG.questions.allTimeConsensusLabel,
        },
        {
          questionId: "exclusive_category_board",
          labelAr: arG.questions.exclusiveBoardLabel,
          labelEn: enG.questions.exclusiveBoardLabel,
          params: { category: "all-time" },
        },
      ],
      gwId,
      personalized: false,
    };
  }

  // ── 18) Exclusive Teams: All-Time Consensus & Squad-vs-All-Time Compare ──
  if (
    questionId === "all_time_consensus" ||
    questionId === "squad_vs_all_time"
  ) {
    const isCompareMode = questionId === "squad_vs_all_time";
    const qLabelAr = isCompareMode
      ? arG.questions.squadVsAllTimeLabel
      : arG.questions.allTimeConsensusLabel;
    const qLabelEn = isCompareMode
      ? enG.questions.squadVsAllTimeLabel
      : enG.questions.allTimeConsensusLabel;

    if (isCompareMode && !linked) {
      return {
        questionId,
        questionTextAr: qLabelAr,
        questionTextEn: qLabelEn,
        answerAr: format(arG.answers.lineupAuditGuest, { gw: ctx.openGwId }),
        answerEn: format(enG.answers.lineupAuditGuest, { gw: ctx.openGwId }),
        blocks: [{ kind: "link_fpl_prompt", reason: "squad_needed" }],
        followUps: [
          {
            questionId: "all_time_consensus",
            labelAr: arG.questions.allTimeConsensusLabel,
            labelEn: enG.questions.allTimeConsensusLabel,
          },
          {
            questionId: "all_time_number_one",
            labelAr: arG.questions.allTimeOneLabel,
            labelEn: enG.questions.allTimeOneLabel,
          },
        ],
        gwId: activeGw,
        personalized: false,
      };
    }

    const exclusiveSvc = await loadExclusiveService();
    const board = exclusiveSvc
      ? await exclusiveSvc.getExclusiveCategoryBoard("ALL_TIME").catch(() => null)
      : null;
    const stats =
      board?.allTimeStats?.latestGwStats ??
      (exclusiveSvc
        ? await exclusiveSvc
            .getAllTimeStatsSnapshot("gw", activeGw)
            .catch(() => null)
        : null);

    if (!stats || stats.managersCount === 0) {
      return {
        questionId,
        questionTextAr: qLabelAr,
        questionTextEn: qLabelEn,
        answerAr: arG.answers.allTimeConsensusEmpty,
        answerEn: enG.answers.allTimeConsensusEmpty,
        blocks: [
          {
            kind: "site_guide_card",
            badgeKey: "exclusive",
            titleAr: arG.guides.exclusiveTitle,
            titleEn: enG.guides.exclusiveTitle,
            highlightsAr: [],
            highlightsEn: [],
            actions: [
              {
                labelAr: arG.guides.exclusiveCta2,
                labelEn: enG.guides.exclusiveCta2,
                href: "/exclusive-teams/all-time",
                primary: true,
              },
            ],
          },
        ],
        followUps: [],
        gwId: activeGw,
        personalized: false,
      };
    }

    const statsGw = stats.gameweekId ?? activeGw;
    const block: AskExclusiveSnapshotBlock = {
      kind: "exclusive_snapshot",
      mode: "all_time_consensus",
      gwId: statsGw,
      categorySlug: "all-time",
      isLive: board?.isLiveGw ?? false,
      spotlight: null,
      stars: [],
      consensus: {
        managersCount: stats.managersCount,
        mostCaptained: stats.mostCaptained.slice(0, 3).map((p) => ({
          webName: p.webName,
          code: p.code,
          teamCode: p.teamCode,
          percent: p.percent,
        })),
        mostSelected: stats.mostSelected.slice(0, 3).map((p) => ({
          webName: p.webName,
          code: p.code,
          teamCode: p.teamCode,
          percent: p.percent,
        })),
        mostTransferredIn: stats.mostTransferredIn.slice(0, 3).map((p) => ({
          webName: p.webName,
          code: p.code,
          teamCode: p.teamCode,
          percent: p.percent,
        })),
        mostTransferredOut: stats.mostTransferredOut.slice(0, 3).map((p) => ({
          webName: p.webName,
          code: p.code,
          teamCode: p.teamCode,
          percent: p.percent,
        })),
        chipsUsage: stats.chipsUsage.map((c) => ({
          chip: c.chip as AskChipCode,
          usedPercent: c.usedPercent,
        })),
      },
      exploreHref: "/exclusive-teams/all-time",
    };

    const composed = composeAllTimeConsensusOrCompareReply({
      mode: isCompareMode ? "squad_vs_all_time" : "consensus",
      gwId: statsGw,
      linked,
      stats,
      ctx,
    });

    return {
      questionId,
      questionTextAr: qLabelAr,
      questionTextEn: qLabelEn,
      answerAr: composed.answerAr,
      answerEn: composed.answerEn,
      blocks: [block],
      followUps: composed.followUps,
      gwId: statsGw,
      personalized: linked,
    };
  }

  // ── 19) Exclusive Teams: Category Leaderboard (Any of 4 Categories) ──────
  if (questionId === "exclusive_category_board") {
    const rawSlug =
      typeof params.category === "string" ? params.category : "all-time";
    const catKey: ExclusiveCategoryKey =
      categoryFromSlug(rawSlug) ?? "ALL_TIME";
    const catSlug: AskExclusiveCategorySlug =
      rawSlug === "footballers" ||
      rawSlug === "arab-creators" ||
      rawSlug === "fpl-creators"
        ? rawSlug
        : "all-time";
    const labels = categoryLabelPair(catSlug);
    const exclusiveSvc = await loadExclusiveService();
    const board = exclusiveSvc
      ? await exclusiveSvc.getExclusiveCategoryBoard(catKey).catch(() => null)
      : null;
    const sorted = [...(board?.stars ?? [])]
      .sort((a, b) => (b.latestGwPoints ?? -1) - (a.latestGwPoints ?? -1))
      .slice(0, 6);
    const gwId = board?.activeGwId ?? activeGw;

    const block: AskExclusiveSnapshotBlock = {
      kind: "exclusive_snapshot",
      mode: "category_board",
      gwId,
      categorySlug: catSlug,
      isLive: board?.isLiveGw ?? false,
      spotlight: null,
      stars: sorted.map(starCardToDigest),
      consensus: null,
      exploreHref: `/exclusive-teams/${catSlug}`,
    };

    return {
      questionId,
      questionTextAr: `${arG.questions.exclusiveBoardLabel} · ${labels.ar}`,
      questionTextEn: `${enG.questions.exclusiveBoardLabel} · ${labels.en}`,
      answerAr: format(arG.answers.exclusiveBoardAnswer, {
        gw: gwId,
        category: labels.ar,
      }),
      answerEn: format(enG.answers.exclusiveBoardAnswer, {
        gw: gwId,
        category: labels.en,
      }),
      blocks: [block],
      followUps: [
        {
          questionId: "all_time_consensus",
          labelAr: arG.questions.allTimeConsensusLabel,
          labelEn: enG.questions.allTimeConsensusLabel,
        },
        {
          questionId: "all_time_number_one",
          labelAr: arG.questions.allTimeOneLabel,
          labelEn: enG.questions.allTimeOneLabel,
        },
      ],
      gwId,
      personalized: false,
    };
  }

  // ── 20) Exclusive Teams: Any Individual Star Lookup ──────────────────────
  if (questionId === "exclusive_star_lookup") {
    const slug = typeof params.slug === "string" ? params.slug.trim() : "";
    const exclusiveSvc = await loadExclusiveService();
    const detail =
      slug && exclusiveSvc
        ? await exclusiveSvc.getExclusiveStarDetail(slug).catch(() => null)
        : null;

    if (!detail) {
      return {
        questionId,
        questionTextAr: arG.questions.exclusiveStarLabel,
        questionTextEn: enG.questions.exclusiveStarLabel,
        answerAr: arG.answers.exclusiveStarNotFound,
        answerEn: enG.answers.exclusiveStarNotFound,
        blocks: [
          {
            kind: "site_guide_card",
            badgeKey: "exclusive",
            titleAr: arG.guides.exclusiveTitle,
            titleEn: enG.guides.exclusiveTitle,
            highlightsAr: [],
            highlightsEn: [],
            actions: [
              {
                labelAr: arG.guides.exclusiveCta1,
                labelEn: enG.guides.exclusiveCta1,
                href: "/exclusive-teams",
                primary: true,
              },
            ],
          },
        ],
        followUps: [],
        gwId: activeGw,
        personalized: false,
      };
    }

    const digest = starDetailToDigest(detail);
    const gwId = digest.gwId ?? activeGw;
    const capPartAr = digest.captainName
      ? format(arG.answers.exclusiveStarCapPart, {
          captain: digest.captainName,
        })
      : "";
    const capPartEn = digest.captainName
      ? format(enG.answers.exclusiveStarCapPart, {
          captain: digest.captainName,
        })
      : "";

    const block: AskExclusiveSnapshotBlock = {
      kind: "exclusive_snapshot",
      mode: "star_spotlight",
      gwId,
      categorySlug: digest.categorySlug,
      isLive: digest.isLive,
      spotlight: digest,
      stars: [],
      consensus: null,
      exploreHref: `/exclusive-teams/${digest.categorySlug}`,
    };

    return {
      questionId,
      questionTextAr: `${digest.nameAr} · ${format(getDictionary("ar").ask.cards.exclusiveGwPts, { gw: gwId })}`,
      questionTextEn: `${digest.nameEn} · ${format(getDictionary("en").ask.cards.exclusiveGwPts, { gw: gwId })}`,
      answerAr: format(arG.answers.exclusiveStarAnswer, {
        name: digest.nameAr,
        pts: digest.gwPoints ?? 0,
        gw: gwId,
        total: numFmt.format(digest.totalPoints ?? 0),
        capPart: capPartAr,
      }),
      answerEn: format(enG.answers.exclusiveStarAnswer, {
        name: digest.nameEn,
        pts: digest.gwPoints ?? 0,
        gw: gwId,
        total: numFmt.format(digest.totalPoints ?? 0),
        capPart: capPartEn,
      }),
      blocks: [block],
      followUps: [
        {
          questionId: "all_time_consensus",
          labelAr: arG.questions.allTimeConsensusLabel,
          labelEn: enG.questions.allTimeConsensusLabel,
        },
        {
          questionId: "exclusive_category_board",
          labelAr: arG.questions.exclusiveBoardLabel,
          labelEn: enG.questions.exclusiveBoardLabel,
          params: { category: digest.categorySlug },
        },
      ],
      gwId,
      personalized: false,
    };
  }

  // Fallback: site guide overview
  return buildSiteGuideAnswer("guide_getting_started", ctx.openGwId);
}
