"use server";

import { revalidatePath } from "next/cache";
import { getDictionary } from "@/i18n/dictionaries";
import { verifyManager, type FplManagerResult } from "@/lib/fpl-manager";
import { prisma } from "@/lib/prisma";
import { actionLocale, getSession } from "@/lib/session";

export type { FplManagerResult };

/**
 * Every action resolves the locale first so failures arrive in the language the
 * page is being read in — the messages are strings in the response, not codes
 * the client maps. `actionLocale` is cookie-based because an action has no
 * route params; only pages must avoid it, and this is not a page.
 */

/** Read-only lookup, used to fill the confirmation dialog. Writes nothing. */
export async function previewFplManagerAction(
  managerId: number
): Promise<FplManagerResult> {
  const locale = await actionLocale();
  const dictionary = getDictionary(locale);
  const session = await getSession();
  if (!session) return { ok: false, error: dictionary.settings.fplId.noSession };

  return verifyManager(session.user.id, managerId, dictionary.settings.fplId);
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
): Promise<FplManagerResult> {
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

  revalidatePath("/", "layout");
  return verified;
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
