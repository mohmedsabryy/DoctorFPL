"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { actionLocale } from "@/lib/session";
import { localePath } from "@/i18n/config";

export async function signOutAction() {
  // Resolved BEFORE signing out, because after signOut the session is gone and
  // the locale would fall back to the default.
  const locale = await actionLocale();

  await auth.api.signOut({ headers: await headers() });
  revalidatePath("/", "layout");
  redirect(localePath(locale, "/"));
}
