"use server";

import { revalidatePath } from "next/cache";
import { getDictionary } from "@/i18n/dictionaries";
import { getFavouriteClub } from "@/lib/favourite-club";
import type { FplManagerSummary } from "@/lib/fpl-api";
import {
  loadManagerHistory,
  refreshManager,
  verifyManager,
  type FplManagerResult,
} from "@/lib/fpl-manager";
import { prisma } from "@/lib/prisma";
import type { FavouriteClubInfo, FplManagerHistory } from "@/lib/profile";
import { actionLocale, getSession } from "@/lib/session";

export type { FplManagerResult };

export type FplManagerWithClubResult =
  | {
      ok: true;
      manager: FplManagerSummary;
      favouriteClub: FavouriteClubInfo | null;
      history: FplManagerHistory | null;
    }
  | { ok: false; error: string };

/**
 * Every action resolves the locale first so failures arrive in the language the
 * page is being read in — the messages are strings in the response, not codes
 * the client maps. `actionLocale` is cookie-based because an action has no
 * route params; only pages must avoid it, and this is not a page.
 */

/** Read-only lookup, used to fill the confirmation dialog. Writes nothing. */
export async function previewFplManagerAction(
  managerId: number
): Promise<FplManagerWithClubResult> {
  const locale = await actionLocale();
  const dictionary = getDictionary(locale);
  const session = await getSession();
  if (!session) return { ok: false, error: dictionary.settings.fplId.noSession };

  const verified = await verifyManager(
    session.user.id,
    managerId,
    dictionary.settings.fplId
  );
  if (!verified.ok) return verified;

  const favouriteClub = await getFavouriteClub(verified.manager.favouriteTeamId);
  return {
    ok: true,
    manager: verified.manager,
    favouriteClub,
    history: null,
  };
}

/**
 * Verifies and then saves.
 *
 * The verification is repeated here rather than trusting the preview: preview
 * and save are separate requests, so without this a caller could post any number
 * straight to the save action and store an ID that does not exist.
 */
export async function linkFplManagerAction(
  managerId: number
): Promise<FplManagerWithClubResult> {
  const locale = await actionLocale();
  const dictionary = getDictionary(locale);
  const session = await getSession();
  if (!session) return { ok: false, error: dictionary.settings.fplId.noSession };

  const verified = await verifyManager(
    session.user.id,
    managerId,
    dictionary.settings.fplId
  );
  if (!verified.ok) return verified;

  // The user id comes from the session, never from an argument - accepting it
  // would let any user write to another user's row.
  await prisma.user.update({
    where: { id: session.user.id },
    data: { fplManagerId: managerId },
  });

  const [favouriteClub, history] = await Promise.all([
    getFavouriteClub(verified.manager.favouriteTeamId),
    loadManagerHistory(managerId, false),
  ]);
  revalidatePath("/", "layout");
  return { ok: true, manager: verified.manager, favouriteClub, history };
}

/** Forces a live FPL refresh for the user's currently linked manager ID. */
export async function refreshFplManagerAction(): Promise<FplManagerWithClubResult> {
  const locale = await actionLocale();
  const dictionary = getDictionary(locale);
  const session = await getSession();
  if (!session) return { ok: false, error: dictionary.settings.fplId.noSession };

  const row = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { fplManagerId: true },
  });
  if (!row?.fplManagerId) {
    return { ok: false, error: dictionary.settings.fplId.invalidId };
  }

  const refreshed = await refreshManager(
    session.user.id,
    row.fplManagerId,
    dictionary.settings.fplId
  );
  if (!refreshed.ok) return refreshed;

  const [favouriteClub, history] = await Promise.all([
    getFavouriteClub(refreshed.manager.favouriteTeamId),
    loadManagerHistory(row.fplManagerId, true),
  ]);
  revalidatePath("/", "layout");
  return { ok: true, manager: refreshed.manager, favouriteClub, history };
}

export async function unlinkFplManagerAction(): Promise<
  { ok: true } | { ok: false; error: string }
> {
  const locale = await actionLocale();
  const dictionary = getDictionary(locale);
  const session = await getSession();
  if (!session) return { ok: false, error: dictionary.settings.fplId.noSession };

  await prisma.user.update({
    where: { id: session.user.id },
    data: { fplManagerId: null },
  });

  revalidatePath("/", "layout");
  return { ok: true };
}
