import type { Locale } from "@/i18n/config";
import {
  ALL_DOCTOR_NOTE_KINDS,
  formatDoctorNoteTelegram,
  type DoctorNoteCandidate,
  type DoctorNoteHeroPlayer,
  type DoctorNoteKind,
} from "@/lib/doctor-notes";
import { prisma } from "@/lib/prisma";

export function isDoctorNoteKind(raw: string | null): raw is DoctorNoteKind {
  return Boolean(
    raw && (ALL_DOCTOR_NOTE_KINDS as readonly string[]).includes(raw)
  );
}

const FALLBACK_HERO: DoctorNoteHeroPlayer = {
  id: 1,
  code: 201666,
  webName: "Barnes",
  teamCode: 4,
  teamShort: "NEW",
  positionShort: "MID",
  nowCost: 64,
  form: 2.3,
  selectedByPercent: 9.4,
  nextFixture: { gwId: 15, oppShort: "ARS", isHome: false, fdr: 4 },
  nextFixtures: [
    { gwId: 15, oppShort: "ARS", isHome: false, fdr: 4 },
    { gwId: 16, oppShort: "WHU", isHome: true, fdr: 2 },
    { gwId: 17, oppShort: "IPS", isHome: false, fdr: 2 },
  ],
};

async function findSamplePlayerForKind(
  kind: DoctorNoteKind
): Promise<{ hero: DoctorNoteHeroPlayer; gwId: number }> {
  try {
    const activeGw = await prisma.gameweek.findFirst({
      where: { OR: [{ isCurrent: true }, { isNext: true }] },
      orderBy: { id: "asc" },
      select: { id: true },
    });
    const gwId = activeGw?.id ?? 15;

    const preferredName =
      kind === "blank_streak"
        ? "Barnes"
        : kind === "cs_drought" || kind === "yellow_tightrope"
          ? "Gabriel"
          : kind === "hot_streak" || kind === "unlucky_xgi"
            ? "Haaland"
            : null;

    const posFilter =
      kind === "cs_drought"
        ? { position: { shortName: { in: ["DEF", "GKP"] } } }
        : kind === "blank_streak" || kind === "unlucky_xgi" || kind === "hot_streak"
          ? { position: { shortName: { in: ["MID", "FWD"] } } }
          : {};

    let row = preferredName
      ? await prisma.player.findFirst({
          where: {
            webName: { contains: preferredName, mode: "insensitive" },
          },
          select: {
            id: true,
            code: true,
            webName: true,
            nowCost: true,
            form: true,
            selectedByPercent: true,
            team: { select: { id: true, code: true, shortName: true } },
            position: { select: { shortName: true } },
          },
        })
      : null;

    if (!row) {
      row = await prisma.player.findFirst({
        where: posFilter,
        orderBy: { selectedByPercent: "desc" },
        select: {
          id: true,
          code: true,
          webName: true,
          nowCost: true,
          form: true,
          selectedByPercent: true,
          team: { select: { id: true, code: true, shortName: true } },
          position: { select: { shortName: true } },
        },
      });
    }

    if (!row) return { hero: FALLBACK_HERO, gwId };

    const upcomingFixtures = await prisma.fixture.findMany({
      where: {
        finished: false,
        gameweekId: { not: null },
        OR: [{ homeTeamId: row.team.id }, { awayTeamId: row.team.id }],
      },
      orderBy: [{ gameweekId: "asc" }, { kickoffTime: "asc" }],
      take: 3,
      select: {
        gameweekId: true,
        homeTeamId: true,
        teamHDifficulty: true,
        teamADifficulty: true,
        homeTeam: { select: { shortName: true } },
        awayTeam: { select: { shortName: true } },
      },
    });

    const mappedFixtures = upcomingFixtures.map((fx, idx) => {
      const isHome = fx.homeTeamId === row.team.id;
      const rawFdr = isHome
        ? (fx.teamHDifficulty ?? 3)
        : (fx.teamADifficulty ?? 3);
      const fdr = (
        rawFdr <= 1 ? 1 : rawFdr === 2 ? 2 : rawFdr === 3 ? 3 : rawFdr === 4 ? 4 : 5
      ) as 1 | 2 | 3 | 4 | 5;
      return {
        gwId: fx.gameweekId ?? gwId + idx,
        oppShort: isHome ? fx.awayTeam.shortName : fx.homeTeam.shortName,
        isHome,
        fdr: kind === "hot_streak" && idx === 0 ? (2 as const) : fdr,
      };
    });

    const nextFixtures =
      mappedFixtures.length > 0
        ? mappedFixtures
        : [{ gwId, oppShort: "WHU", isHome: true, fdr: 2 as const }];

    const posShort =
      row.position.shortName === "GKP" ||
      row.position.shortName === "DEF" ||
      row.position.shortName === "MID" ||
      row.position.shortName === "FWD"
        ? row.position.shortName
        : "MID";

    return {
      gwId,
      hero: {
        id: row.id,
        code: row.code,
        webName: row.webName,
        teamCode: row.team.code,
        teamShort: row.team.shortName,
        positionShort: posShort,
        nowCost: row.nowCost,
        form: Number(row.form ?? 5) || 5,
        selectedByPercent: Number(row.selectedByPercent ?? 15) || 15,
        nextFixture: nextFixtures[0] ?? null,
        nextFixtures,
      },
    };
  } catch {
    return { hero: FALLBACK_HERO, gwId: 15 };
  }
}

/**
 * Builds an authentic sample `DoctorNoteCandidate` + formatted Telegram message
 * and PNG Card payload for any of the 9 note kinds (used by `/admin/social`).
 */
export async function buildSampleDoctorNotePayload(
  locale: Locale,
  kind: DoctorNoteKind
) {
  const { hero, gwId } = await findSamplePlayerForKind(kind);
  const nextGwId = Math.min(38, gwId + 1);

  let note: DoctorNoteCandidate;
  switch (kind) {
    case "blank_streak":
      note = {
        kind,
        gwId,
        nextGwId,
        playerId: hero.id,
        heroPlayer: hero,
        impactScore: 95,
        metrics: { streak: 3, minutes: 248, xgi: 0.42 },
      };
      break;
    case "unlucky_xgi":
      note = {
        kind,
        gwId,
        nextGwId,
        playerId: hero.id,
        heroPlayer: hero,
        impactScore: 92,
        metrics: { streak: 3, minutes: 264, xgi: 2.18 },
      };
      break;
    case "rotation_risk":
      note = {
        kind,
        gwId,
        nextGwId,
        playerId: hero.id,
        heroPlayer: hero,
        impactScore: 93,
        metrics: { streak: 2, minutes: 22 },
      };
      break;
    case "cs_drought":
      note = {
        kind,
        gwId,
        nextGwId,
        playerId: hero.id,
        heroPlayer: hero,
        impactScore: 88,
        metrics: { streak: 4, conceded: 9, minutes: 360 },
      };
      break;
    case "hot_streak":
      note = {
        kind,
        gwId,
        nextGwId,
        playerId: hero.id,
        heroPlayer: hero,
        impactScore: 94,
        metrics: { streak: 3, returns: 5, minutes: 266 },
      };
      break;
    case "bench_regret":
      note = {
        kind,
        gwId,
        nextGwId,
        playerId: hero.id,
        heroPlayer: hero,
        impactScore: 96,
        metrics: { benchPts: 16, starPts: 10 },
      };
      break;
    case "yellow_tightrope":
      note = {
        kind,
        gwId,
        nextGwId,
        playerId: hero.id,
        heroPlayer: hero,
        impactScore: 91,
        metrics: { cards: 4, threshold: 5, cutoffMatch: 19 },
      };
      break;
    case "sudden_injury":
      note = {
        kind,
        gwId,
        nextGwId,
        playerId: hero.id,
        heroPlayer: hero,
        impactScore: 100,
        metrics: { status: "d", chanceOfPlaying: 25 },
      };
      break;
    case "five_ft_cap":
      note = {
        kind,
        gwId,
        nextGwId,
        playerId: null,
        heroPlayer: null,
        impactScore: 98,
        metrics: { freeTransfers: 5 },
      };
      break;
  }

  return formatDoctorNoteTelegram({ locale, note });
}
