"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";

export async function signOutAction() {
  await auth.api.signOut({ headers: await headers() });
  revalidatePath("/", "layout");
  redirect("/");
}

const FPL_MANAGER_ID_MIN = 1;
const FPL_MANAGER_ID_MAX = 100_000_000;

export type UpdateFplManagerIdResult =
  | { ok: true }
  | { ok: false; error: string };

/**
 * Sets the signed-in user's FPL Manager ID.
 *
 * The user id is read from the SESSION, never from the client - accepting it as
 * an argument would let any user write to another user's row.
 */
export async function updateFplManagerIdAction(
  fplManagerId: number | null
): Promise<UpdateFplManagerIdResult> {
  const session = await getSession();
  if (!session) {
    return { ok: false, error: "You need to be signed in." };
  }

  if (fplManagerId !== null) {
    if (
      !Number.isInteger(fplManagerId) ||
      fplManagerId < FPL_MANAGER_ID_MIN ||
      fplManagerId > FPL_MANAGER_ID_MAX
    ) {
      return { ok: false, error: "FPL Manager ID must be a whole number." };
    }
  }

  await prisma.user.update({
    where: { id: session.user.id },
    data: { fplManagerId },
  });

  revalidatePath("/", "layout");
  return { ok: true };
}
