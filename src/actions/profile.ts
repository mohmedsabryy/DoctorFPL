"use server";

import { revalidatePath } from "next/cache";
import { validateDisplayName } from "@/lib/profile";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";

const NO_SESSION_MESSAGE = "You need to be signed in to do that.";

export type ProfileResult = { ok: true } | { ok: false; error: string };

/**
 * Updates the display name only.
 *
 * The user id comes from the session, never from the caller — the action takes
 * no id at all, so there is nothing to tamper with. Email is deliberately not
 * writable: email verification is not part of v1, so an unverified change could
 * move an account to an address its owner does not control.
 */
export async function updateProfileAction(name: string): Promise<ProfileResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: NO_SESSION_MESSAGE };

  const validated = validateDisplayName(name);
  if (!validated.ok) return validated;

  await prisma.user.update({
    where: { id: session.user.id },
    data: { name: validated.value },
  });

  // The name also appears in the header, which lives in the root layout.
  revalidatePath("/", "layout");
  return { ok: true };
}
