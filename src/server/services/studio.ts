import { resolveClubManagerMeta } from "@/lib/studio-managers";
import type {
  StudioBoardData,
  StudioManagerItem,
  StudioNextFixture,
  StudioPlayerItem,
  StudioTeamRef,
} from "@/lib/studio-types";
import { getPlayerBoard } from "@/server/services/players";

/**
 * Projects DoctorFPL's cached `getPlayerBoard()` into a slim, zero-bloat
 * payload for Doctor Studio (`/studio`), including all 20 verified 2026/27
 * Premier League managers with live upcoming fixtures & club stats.
 * Zero extra database queries.
 */
export async function getStudioBoardData(): Promise<{
  data: StudioBoardData | null;
  stale: boolean;
}> {
  const board = await getPlayerBoard();
  if (!board.data || board.data.length === 0) {
    return { data: null, stale: board.meta.stale };
  }

  const rows = board.data;
  const teamMap = new Map<number, StudioTeamRef>();
  const teamFixturesMap = new Map<number, StudioNextFixture[]>();
  const teamGoalsMap = new Map<number, number>();
  const teamCleanSheetsMap = new Map<number, number>();
  let currentGwId: number | null = null;

  const players: StudioPlayerItem[] = rows.map((p) => {
    const teamRef: StudioTeamRef = {
      id: p.team.id,
      code: p.team.code,
      name: p.team.name,
      nameAr: p.team.nameAr,
      shortName: p.team.shortName,
      shortNameAr: p.team.shortNameAr,
    };

    if (!teamMap.has(p.team.id)) {
      teamMap.set(p.team.id, teamRef);
    }

    const nextFixtures: StudioNextFixture[] = p.nextFixtures
      .slice(0, 5)
      .map((fx) => ({
        gameweekId: fx.gameweekId,
        opponentShortName: fx.opponent.shortName.toUpperCase(),
        isHome: fx.isHome,
        difficulty: fx.difficulty,
      }));

    if (
      !teamFixturesMap.has(p.team.id) ||
      nextFixtures.length > (teamFixturesMap.get(p.team.id)?.length ?? 0)
    ) {
      teamFixturesMap.set(p.team.id, nextFixtures);
    }

    teamGoalsMap.set(
      p.team.id,
      (teamGoalsMap.get(p.team.id) ?? 0) + (p.goalsScored ?? 0)
    );
    // Max individual player clean sheets on a club closely tracks club season clean sheets
    teamCleanSheetsMap.set(
      p.team.id,
      Math.max(teamCleanSheetsMap.get(p.team.id) ?? 0, p.cleanSheets ?? 0)
    );

    if (currentGwId === null) {
      currentGwId =
        p.xPtsBreakdown?.gameweekId ?? p.nextFixtures[0]?.gameweekId ?? null;
    }

    return {
      id: p.id,
      code: p.code,
      firstName: p.firstName ?? "",
      secondName: p.secondName ?? "",
      webName: p.webName,
      webNameAr: p.webNameAr,
      team: teamRef,
      positionId: p.position.id,
      positionShort: p.position.shortName,
      nowCost: p.nowCost,
      totalPoints: p.totalPoints,
      eventPoints: p.eventPoints ?? 0,
      form: p.form,
      selectedByPercent: p.selectedByPercent,
      goalsScored: p.goalsScored ?? 0,
      assists: p.assists ?? 0,
      cleanSheets: p.cleanSheets ?? 0,
      defcon: p.defcon ?? 0,
      minutes: p.minutes ?? 0,
      bonus: p.bonus ?? 0,
      xgiPer90: p.xgiPer90 ?? 0,
      defconPer90: p.defconPer90 ?? 0,
      savesPer90: p.savesPer90 ?? 0,
      xgcPer90: p.xgcPer90 ?? 0,
      valueSeason: p.valueSeason ?? 0,
      xPtsNext: p.xPtsBreakdown?.total ?? null,
      xPtsGwId: p.xPtsBreakdown?.gameweekId ?? null,
      penaltiesOrder: p.penaltiesOrder ?? null,
      cornersOrder: p.cornersOrder ?? null,
      freekicksOrder: p.freekicksOrder ?? null,
      status: p.status ?? "a",
      chanceOfPlaying: p.chanceOfPlaying ?? null,
      nextFixtures,
    };
  });

  const collator = new Intl.Collator("en", { sensitivity: "base" });
  const teams = Array.from(teamMap.values()).sort((a, b) =>
    collator.compare(a.name, b.name)
  );

  const managers: StudioManagerItem[] = teams.map((team) => {
    const meta = resolveClubManagerMeta(team.shortName);
    return {
      id: team.id,
      displayName: meta?.displayName ?? team.name,
      fullName: meta?.fullName ?? team.name,
      nameAr: meta?.nameAr ?? team.nameAr ?? team.name,
      imageSrc: meta?.imageSrc ?? null,
      team,
      clubGoalsScored: teamGoalsMap.get(team.id) ?? 0,
      clubCleanSheets: teamCleanSheetsMap.get(team.id) ?? 0,
      nextFixtures: teamFixturesMap.get(team.id) ?? [],
    };
  });

  return {
    data: {
      players,
      managers,
      teams,
      currentGwId,
      updatedAt: board.meta.updatedAt,
    },
    stale: board.meta.stale,
  };
}
