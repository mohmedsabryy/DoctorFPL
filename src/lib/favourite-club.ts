import { prisma } from "./prisma";
import type { FavouriteClubInfo } from "./profile";

/**
 * Looks up the Premier League club metadata for a manager's `favouriteTeamId`
 * from the synced local `Team` mirror.
 */
export async function getFavouriteClub(
  teamId: number | null | undefined
): Promise<FavouriteClubInfo | null> {
  if (typeof teamId !== "number" || !Number.isInteger(teamId) || teamId <= 0) {
    return null;
  }

  try {
    return await prisma.team.findUnique({
      where: { id: teamId },
      select: {
        id: true,
        code: true,
        name: true,
        nameAr: true,
        shortName: true,
        shortNameAr: true,
      },
    });
  } catch {
    return null;
  }
}
