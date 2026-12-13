import type { Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import type { LiveAlertCardData } from "@/lib/live-alert-events";
import { prisma } from "@/lib/prisma";

export type LiveAlertPreviewScenario = "goal_up" | "cs_down";

export async function buildSampleLiveAlertCardData(
  locale: Locale,
  scenario: LiveAlertPreviewScenario
): Promise<LiveAlertCardData> {
  const activeGw = await prisma.gameweek
    .findFirst({
      where: { OR: [{ isCurrent: true }, { isNext: true }] },
      orderBy: [{ isCurrent: "desc" }, { id: "asc" }],
      select: { id: true, averageScore: true },
    })
    .catch(() => null);

  const gwId = activeGw?.id ?? 15;
  const overallAvg =
    activeGw?.averageScore && activeGw.averageScore > 0
      ? activeGw.averageScore
      : 24;

  // Pick a real 2026/27 Premier League attacker (for goal_up) or defender (for cs_down)
  const targetPos = scenario === "goal_up" ? [4, 3] : [2, 1];
  const samplePlayer = await prisma.player
    .findFirst({
      where: { positionId: { in: targetPos }, status: "a" },
      orderBy: [{ selectedByPercent: "desc" }, { totalPoints: "desc" }],
      select: {
        code: true,
        webName: true,
        positionId: true,
        teamId: true,
        team: { select: { code: true, shortName: true } },
      },
    })
    .catch(() => null);

  const sampleFixture = samplePlayer?.teamId
    ? await prisma.fixture
        .findFirst({
          where: {
            gameweekId: gwId,
            OR: [
              { homeTeamId: samplePlayer.teamId },
              { awayTeamId: samplePlayer.teamId },
            ],
          },
          select: {
            homeTeam: { select: { shortName: true } },
            awayTeam: { select: { shortName: true } },
          },
        })
        .catch(() => null)
    : null;

  const sampleTeamName = getDictionary(locale).social.tg.liveAlertSampleTeamName;

  if (scenario === "cs_down") {
    return {
      locale,
      mode: "event",
      gameweekId: gwId,
      isLive: true,
      teamName: sampleTeamName,
      managerId: 696395,
      heroEvent: {
        kind: "cs_lost",
        playerCode: samplePlayer?.code ?? 226597,
        playerName: samplePlayer?.webName ?? "Gabriel",
        teamCode: samplePlayer?.team.code ?? 3,
        teamShort: samplePlayer?.team.shortName ?? "ARS",
        multiplier: 1,
        effectivePointsDelta: -4,
        extraEventsCount: 0,
        match: {
          homeShort: sampleFixture?.homeTeam.shortName ?? "ARS",
          awayShort: sampleFixture?.awayTeam.shortName ?? "EVE",
          minute: 74,
          finished: false,
        },
      },
      verdictTone: "down",
      safetyScore: Math.max(26, overallAvg + 2),
      safetyDelta: -3,
      gwPoints: Math.max(23, overallAvg - 1),
      playedCount: 3,
      totalCount: 11,
      remainingCount: 8,
      rankDelta: -99445,
      rankDeltaPercent: -3.3,
      overallAverage: overallAvg,
      top10kAverage: Number((overallAvg + 1.4).toFixed(1)),
    };
  }

  return {
    locale,
    mode: "event",
    gameweekId: gwId,
    isLive: true,
    teamName: sampleTeamName,
    managerId: 696395,
    heroEvent: {
      kind: "goal",
      playerCode: samplePlayer?.code ?? 223094,
      playerName: samplePlayer?.webName ?? "Haaland",
      teamCode: samplePlayer?.team.code ?? 43,
      teamShort: samplePlayer?.team.shortName ?? "MCI",
      multiplier: 2,
      effectivePointsDelta: samplePlayer?.positionId === 3 ? 10 : 8,
      extraEventsCount: 0,
      match: {
        homeShort: sampleFixture?.homeTeam.shortName ?? "MCI",
        awayShort: sampleFixture?.awayTeam.shortName ?? "CHE",
        minute: 62,
        finished: false,
      },
    },
    verdictTone: "up",
    safetyScore: Math.max(26, overallAvg + 2),
    safetyDelta: 7,
    gwPoints: Math.max(33, overallAvg + 9),
    playedCount: 4,
    totalCount: 11,
    remainingCount: 7,
    rankDelta: 112450,
    rankDeltaPercent: 3.7,
    overallAverage: overallAvg,
    top10kAverage: Number((overallAvg + 1.4).toFixed(1)),
  };
}
