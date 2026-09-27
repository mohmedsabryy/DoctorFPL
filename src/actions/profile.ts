"use server";

import { revalidatePath } from "next/cache";
import { validateDisplayName } from "@/lib/profile";
import { actionLocale } from "@/lib/session";
import { getDictionary } from "@/i18n/dictionaries";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";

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
  // Resolved first: the signed-out message and the validation copy both need it.
  const locale = await actionLocale();
  const dictionary = getDictionary(locale);
  const session = await getSession();
  if (!session) return { ok: false, error: dictionary.errors.notSignedIn };

  const copy = dictionary.settings.profile;
  const validated = validateDisplayName(name, copy);
  if (!validated.ok) return validated;

  await prisma.user.update({
    where: { id: session.user.id },
    data: { name: validated.value },
  });

  // The name also appears in the header, which lives in the root layout.
  revalidatePath("/", "layout");
  return { ok: true };
}
