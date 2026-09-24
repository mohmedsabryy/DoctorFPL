"use server";

import { revalidatePath } from "next/cache";
import {
  NO_SESSION_MESSAGE,
  verifyManager,
  type FplManagerResult,
} from "@/lib/fpl-manager";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";

export type { FplManagerResult };

/** Read-only lookup, used to fill the confirmation dialog. Writes nothing. */
export async function previewFplManagerAction(
  managerId: number
): Promise<FplManagerResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: NO_SESSION_MESSAGE };

  return verifyManager(session.user.id, managerId);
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
  const session = await getSession();
  if (!session) return { ok: false, error: NO_SESSION_MESSAGE };

  const verified = await verifyManager(session.user.id, managerId);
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
  const session = await getSession();
  if (!session) return { ok: false, error: NO_SESSION_MESSAGE };

  await prisma.user.update({
    where: { id: session.user.id },
    data: { fplManagerId: null },
  });

  revalidatePath("/", "layout");
  return { ok: true };
}
