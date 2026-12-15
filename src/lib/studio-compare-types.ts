import type { Locale } from "@/i18n/config";
import type { NextFixture, PlayerBoardItem } from "@/lib/player-types";
import type {
  StudioBackgroundId,
  StudioCanvasFormat,
  StudioEffectiveAvailability,
  StudioNextFixture,
  StudioPlayerItem,
  StudioVisualMode,
} from "@/lib/studio-types";

export type CompareFormat = StudioCanvasFormat;

export const COMPARE_FORMATS: readonly CompareFormat[] = [
  "portrait",
  "square",
  "landscape",
  "story",
] as const;

export type CompareSurfaceStyle = "split_broadcast" | "broadcast_glass";

export const COMPARE_SURFACE_STYLES: readonly CompareSurfaceStyle[] = [
  "split_broadcast",
  "broadcast_glass",
] as const;

export type CompareFixturesCount = 0 | 3 | 4 | 5;

export const COMPARE_FIXTURES_OPTIONS: readonly CompareFixturesCount[] = [
  0, 3, 4, 5,
] as const;

export type CompareStatId =
  | "price"
  | "xpts"
  | "total_points"
  | "form"
  | "goal_involvements"
  | "xgi_per_90"
  | "defcon_per_90"
  | "minutes"
  | "bonus"
  | "value_season"
  | "clean_sheets"
  | "saves_per_90"
  | "xgc_per_90";

export const COMPARE_MAX_STATS = 8;

export const COMPARE_DEFAULT_OUTFIELD_STATS: readonly CompareStatId[] = [
  "price",
  "xpts",
  "total_points",
  "form",
  "goal_involvements",
  "xgi_per_90",
  "defcon_per_90",
  "minutes",
] as const;

export const COMPARE_DEFAULT_GK_STATS: readonly CompareStatId[] = [
  "price",
  "xpts",
  "total_points",
  "form",
  "clean_sheets",
  "saves_per_90",
  "xgc_per_90",
  "minutes",
] as const;

export const COMPARE_ALL_OUTFIELD_STATS: readonly CompareStatId[] = [
  "price",
  "xpts",
  "total_points",
  "form",
  "goal_involvements",
  "xgi_per_90",
  "defcon_per_90",
  "minutes",
  "bonus",
  "value_season",
] as const;

export const COMPARE_ALL_GK_STATS: readonly CompareStatId[] = [
  "price",
  "xpts",
  "total_points",
  "form",
  "clean_sheets",
  "saves_per_90",
  "xgc_per_90",
  "minutes",
  "bonus",
  "value_season",
] as const;

export type StudioCompareState = {
  playerAId: number | null;
  playerBId: number | null;
  format: CompareFormat;
  surfaceStyle: CompareSurfaceStyle;
  backgroundId: StudioBackgroundId;
  customBgUrl: string | null;
  visualMode: StudioVisualMode;
  fixturesCount: CompareFixturesCount;
  showSetPieces: boolean;
  showAvailabilityFlags: boolean;
  showTitle: boolean;
  titleText: string;
  selectedStats: CompareStatId[];
  customStatsActive: boolean;
  graphicLocale: Locale;
};

export type AlignedCompareGwColumn = {
  gameweekId: number;
  fixturesA: StudioNextFixture[];
  fixturesB: StudioNextFixture[];
};

/**
 * Converts a live `/players` `PlayerBoardItem` into the unified `StudioPlayerItem`
 * contract so both Quick-Save in `PlayerCompareDialog` and Doctor Studio Tool #3
 * share one identical layout and Canvas2D export engine.
 */
export function playerBoardItemToStudioPlayer(
  item: PlayerBoardItem,
  allTeamFixtures?: NextFixture[]
): StudioPlayerItem {
  const sourceFixtures = allTeamFixtures ?? item.nextFixtures;
  const nextFixtures: StudioNextFixture[] = sourceFixtures
    .slice(0, 8)
    .map((fx) => ({
      gameweekId: fx.gameweekId,
      opponentShortName: fx.opponent.shortName.toUpperCase(),
      isHome: fx.isHome,
      difficulty: fx.difficulty,
    }));

  return {
    id: item.id,
    code: item.code,
    firstName: item.firstName ?? "",
    secondName: item.secondName ?? "",
    webName: item.webName,
    webNameAr: item.webNameAr,
    team: {
      id: item.team.id,
      code: item.team.code,
      name: item.team.name,
      nameAr: item.team.nameAr,
      shortName: item.team.shortName,
      shortNameAr: item.team.shortNameAr,
    },
    positionId: item.position.id,
    positionShort: item.position.shortName,
    nowCost: item.nowCost,
    totalPoints: item.totalPoints,
    eventPoints: item.eventPoints ?? 0,
    form: item.form,
    selectedByPercent: item.selectedByPercent,
    goalsScored: item.goalsScored ?? 0,
    assists: item.assists ?? 0,
    cleanSheets: item.cleanSheets ?? 0,
    defcon: item.defcon ?? 0,
    minutes: item.minutes ?? 0,
    bonus: item.bonus ?? 0,
    xgiPer90: item.xgiPer90 ?? 0,
    defconPer90: item.defconPer90 ?? 0,
    savesPer90: item.savesPer90 ?? 0,
    xgcPer90: item.xgcPer90 ?? 0,
    valueSeason: item.valueSeason ?? 0,
    xPtsNext: item.xPtsBreakdown?.total ?? null,
    xPtsGwId: item.xPtsBreakdown?.gameweekId ?? null,
    penaltiesOrder: item.penaltiesOrder ?? null,
    cornersOrder: item.cornersOrder ?? null,
    freekicksOrder: item.freekicksOrder ?? null,
    status: item.status ?? "a",
    chanceOfPlaying: item.chanceOfPlaying ?? null,
    nextFixtures,
  };
}

export function resolveCompareAvailability(
  player: StudioPlayerItem | null | undefined,
  showAvailabilityFlags: boolean
): StudioEffectiveAvailability {
  if (!showAvailabilityFlags || !player) return "none";
  const st = (player.status || "a").toLowerCase();
  if (
    st === "i" ||
    st === "s" ||
    st === "u" ||
    st === "n" ||
    player.chanceOfPlaying === 0
  ) {
    return "injured";
  }
  if (
    st === "d" ||
    (player.chanceOfPlaying !== null && player.chanceOfPlaying < 100)
  ) {
    return "doubtful";
  }
  return "none";
}

export function isBothKeepersCompare(
  playerA: StudioPlayerItem | null | undefined,
  playerB: StudioPlayerItem | null | undefined
): boolean {
  return Boolean(
    playerA && playerB && playerA.positionId === 1 && playerB.positionId === 1
  );
}

export function resolveEffectiveCompareStats(
  state: StudioCompareState,
  playerA: StudioPlayerItem | null | undefined,
  playerB: StudioPlayerItem | null | undefined
): CompareStatId[] {
  if (state.customStatsActive && state.selectedStats.length > 0) {
    return state.selectedStats.slice(0, COMPARE_MAX_STATS);
  }
  const bothGk = isBothKeepersCompare(playerA, playerB);
  return bothGk
    ? [...COMPARE_DEFAULT_GK_STATS]
    : [...COMPARE_DEFAULT_OUTFIELD_STATS];
}

/**
 * Aligns both players' upcoming fixtures strictly by Gameweek ID into `count`
 * shared columns so managers can compare each GW head-to-head — cleanly
 * supporting Double Gameweeks (2+ matches in one GW) and Blank Gameweeks (0).
 */
export function buildAlignedCompareFixtures(
  playerA: StudioPlayerItem | null | undefined,
  playerB: StudioPlayerItem | null | undefined,
  count: CompareFixturesCount
): AlignedCompareGwColumn[] {
  if (count === 0) return [];

  const gwSet = new Set<number>();
  for (const fx of playerA?.nextFixtures ?? []) {
    if (Number.isFinite(fx.gameweekId)) gwSet.add(fx.gameweekId);
  }
  for (const fx of playerB?.nextFixtures ?? []) {
    if (Number.isFinite(fx.gameweekId)) gwSet.add(fx.gameweekId);
  }

  const sortedGws = Array.from(gwSet)
    .sort((a, b) => a - b)
    .slice(0, count);

  return sortedGws.map((gwId) => ({
    gameweekId: gwId,
    fixturesA: (playerA?.nextFixtures ?? []).filter(
      (fx) => fx.gameweekId === gwId
    ),
    fixturesB: (playerB?.nextFixtures ?? []).filter(
      (fx) => fx.gameweekId === gwId
    ),
  }));
}

export function buildDefaultQuickCompareState(params: {
  playerAId: number;
  playerBId: number;
  locale: Locale;
}): StudioCompareState {
  return {
    playerAId: params.playerAId,
    playerBId: params.playerBId,
    format: "portrait",
    surfaceStyle: "split_broadcast",
    backgroundId: "doctor_navy",
    customBgUrl: null,
    visualMode: "photo",
    fixturesCount: 5,
    showSetPieces: true,
    showAvailabilityFlags: true,
    showTitle: true,
    titleText: "",
    selectedStats: [...COMPARE_DEFAULT_OUTFIELD_STATS],
    customStatsActive: false,
    graphicLocale: params.locale,
  };
}
