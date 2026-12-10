import { MemoryLruCache } from "@/lib/memory-cache";
import { prisma } from "@/lib/prisma";
import { cachedRead, TAGS } from "./cache";
import {
  queryGameweekFixtures,
  queryGameweeks,
  resolveDefaultGameweekId,
  type FixtureListItem,
} from "./fixtures";

export type SectionsMarqueeFixture = {
  gameweekId: number;
  home: {
    code: number;
    shortName: string;
  };
  away: {
    code: number;
    shortName: string;
  };
};

export type SectionsFeaturedPlayer = {
  code: number;
  webName: string;
  teamShort: string;
};

export type SectionsPreviewData = {
  marqueeFixture: SectionsMarqueeFixture | null;
  featuredPlayers: SectionsFeaturedPlayer[];
};

const EMPTY_PREVIEW: SectionsPreviewData = {
  marqueeFixture: null,
  featuredPlayers: [],
};

const L1_TTL_MS = 30 * 60 * 1000;
const sectionsPreviewCache = new MemoryLruCache<SectionsPreviewData>(
  "sections-preview-v2",
  4
);

/** Prestige tie-breaker when multiple GW fixtures share identical FDR difficulty. */
const MARQUEE_CLUB_WEIGHT: Readonly<Record<string, number>> = {
  ARS: 3,
  MCI: 3,
  LIV: 3,
  CHE: 3,
  MUN: 2,
  TOT: 2,
  NEW: 2,
  AVL: 2,
  BHA: 1,
};

function scoreMarqueeFixture(fixture: FixtureListItem): number {
  const homeDiff = fixture.homeDifficulty ?? 3;
  const awayDiff = fixture.awayDifficulty ?? 3;
  // Emphasize balanced heavyweight clashes (`min * 10`) over lopsided mismatches.
  const difficultyScore = Math.min(homeDiff, awayDiff) * 10 + (homeDiff + awayDiff) * 2;
  const prestigeScore =
    (MARQUEE_CLUB_WEIGHT[fixture.home.shortName] ?? 0) +
    (MARQUEE_CLUB_WEIGHT[fixture.away.shortName] ?? 0);
  const unfinishedBonus = fixture.finished ? 0 : 1;
  return difficultyScore * 10 + prestigeScore * 3 + unfinishedBonus;
}

function pickMarqueeFixture(
  gameweekId: number,
  fixtures: FixtureListItem[]
): SectionsMarqueeFixture | null {
  if (fixtures.length === 0) return null;
  let best = fixtures[0];
  let bestScore = scoreMarqueeFixture(best);

  for (let i = 1; i < fixtures.length; i++) {
    const candidate = fixtures[i];
    const score = scoreMarqueeFixture(candidate);
    if (score > bestScore) {
      best = candidate;
      bestScore = score;
    }
  }

  return {
    gameweekId,
    home: {
      code: best.home.code,
      shortName: best.home.shortName,
    },
    away: {
      code: best.away.code,
      shortName: best.away.shortName,
    },
  };
}

export async function querySectionsPreviewData(): Promise<SectionsPreviewData> {
  const [gameweeksFresh, rawPlayers] = await Promise.all([
    queryGameweeks(),
    prisma.player.findMany({
      where: { positionId: { not: 1 } },
      take: 64,
      orderBy: [{ totalPoints: "desc" }, { selectedByPercent: "desc" }],
      select: {
        code: true,
        webName: true,
        totalPoints: true,
        selectedByPercent: true,
        teamId: true,
        team: {
          select: {
            shortName: true,
          },
        },
      },
    }),
  ]);

  const gameweeks = gameweeksFresh.data ?? [];
  const activeGwId = resolveDefaultGameweekId(gameweeks);
  let marqueeFixture: SectionsMarqueeFixture | null = null;

  if (activeGwId !== null) {
    const fixturesFresh = await queryGameweekFixtures(activeGwId);
    marqueeFixture = pickMarqueeFixture(activeGwId, fixturesFresh.data ?? []);
  }

  // Rank outfield stars by combined points + ownership and pick up to 18 from
  // distinct clubs so the Players card rotates fresh 3-star trios smoothly.
  const rankedPlayers = [...rawPlayers].sort((a, b) => {
    const scoreA = a.totalPoints * 0.7 + Number(a.selectedByPercent ?? 0) * 0.9;
    const scoreB = b.totalPoints * 0.7 + Number(b.selectedByPercent ?? 0) * 0.9;
    return scoreB - scoreA;
  });

  const featuredPlayers: SectionsFeaturedPlayer[] = [];
  const seenTeams = new Set<number>();

  for (const player of rankedPlayers) {
    if (featuredPlayers.length >= 18) break;
    if (seenTeams.has(player.teamId)) continue;
    seenTeams.add(player.teamId);
    featuredPlayers.push({
      code: player.code,
      webName: player.webName,
      teamShort: player.team.shortName,
    });
  }

  return {
    marqueeFixture,
    featuredPlayers,
  };
}

const getCachedSectionsPreview = cachedRead(
  querySectionsPreviewData,
  ["sections-preview-v2"],
  {
    revalidate: 3600,
    tags: [TAGS.bootstrap, TAGS.fixtures],
  }
);

/**
 * Ultra-fast, zero-egress cached preview metadata for the mobile Sections
 * visual grid (active GW marquee match crests + top 3 distinct-club stars).
 */
export async function getSectionsPreviewData(): Promise<SectionsPreviewData> {
  const hit = sectionsPreviewCache.get("default");
  if (hit) return hit;

  try {
    const fresh = await getCachedSectionsPreview();
    sectionsPreviewCache.set("default", fresh, L1_TTL_MS);
    return fresh;
  } catch {
    return EMPTY_PREVIEW;
  }
}
