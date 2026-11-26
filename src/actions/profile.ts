"use server";

import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { format, getDictionary } from "@/i18n/dictionaries";
import { auth } from "@/lib/auth";
import { verifyPassword } from "@/lib/password";
import { prisma } from "@/lib/prisma";
import { validateDisplayName } from "@/lib/profile";
import { consumeRateLimit } from "@/lib/rate-limit";
import { actionLocale, getSession } from "@/lib/session";

export type ProfileResult = { ok: true } | { ok: false; error: string };

const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 128;

/**
 * Updates the display name only.
 *
 * The user id comes from the session, never from the caller — the action takes
 * no id at all, so there is nothing to tamper with.
 */
export async function updateProfileAction(name: string): Promise<ProfileResult> {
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

  revalidatePath("/", "layout");
  return { ok: true };
}

/**
 * Sets an initial password for an authenticated social-only account.
 */
export async function setPasswordAction(
  newPassword: string
): Promise<ProfileResult> {
  const locale = await actionLocale();
  const dictionary = getDictionary(locale);
  const session = await getSession();
  if (!session) return { ok: false, error: dictionary.errors.notSignedIn };

  const secCopy = dictionary.settings.security;

  if (
    newPassword.length < MIN_PASSWORD_LENGTH ||
    newPassword.length > MAX_PASSWORD_LENGTH
  ) {
    return {
      ok: false,
      error: format(secCopy.tooShort, { min: MIN_PASSWORD_LENGTH }),
    };
  }

  const limit = await consumeRateLimit(`set-password:${session.user.id}`, {
    window: 60,
    max: 5,
  });
  if (!limit.allowed) {
    return { ok: false, error: secCopy.rateLimited };
  }

  try {
    await auth.api.setPassword({
      body: { newPassword },
      headers: await headers(),
    });
  } catch {
    return { ok: false, error: secCopy.updateError };
  }

  revalidatePath("/", "layout");
  return { ok: true };
}

/**
 * Safely unlinks a Google or Facebook account while guaranteeing the user
 * retains at least one valid sign-in method (password or another social link).
 */
export async function unlinkSocialAccountAction(
  providerId: "google" | "facebook"
): Promise<ProfileResult> {
  const locale = await actionLocale();
  const dictionary = getDictionary(locale);
  const session = await getSession();
  if (!session) return { ok: false, error: dictionary.errors.notSignedIn };

  const copy = dictionary.settings.linkedAccounts;

  const accounts = await prisma.account.findMany({
    where: { userId: session.user.id },
    select: { providerId: true, password: true },
  });

  const hasCredential = accounts.some(
    (a) => a.providerId === "credential" && Boolean(a.password)
  );
  const otherSocialCount = accounts.filter(
    (a) => a.providerId !== "credential" && a.providerId !== providerId
  ).length;

  if (!hasCredential && otherSocialCount === 0) {
    return { ok: false, error: copy.cannotUnlinkLast };
  }

  await prisma.account.deleteMany({
    where: {
      userId: session.user.id,
      providerId,
    },
  });

  revalidatePath("/", "layout");
  return { ok: true };
}

/**
 * Signs out every active session belonging to the current user except the
 * browser session making this request. When the account has a password,
 * verifies the current password first so an unattended unlocked screen cannot
 * kick out the owner's other devices.
 */
export async function revokeOtherSessionsAction(
  password?: string
): Promise<ProfileResult> {
  const locale = await actionLocale();
  const dictionary = getDictionary(locale);
  const session = await getSession();
  if (!session) return { ok: false, error: dictionary.errors.notSignedIn };

  const secCopy = dictionary.settings.security;

  const limit = await consumeRateLimit(`revoke-sessions:${session.user.id}`, {
    window: 60,
    max: 5,
  });
  if (!limit.allowed) {
    return { ok: false, error: secCopy.rateLimited };
  }

  const credential = await prisma.account.findFirst({
    where: { userId: session.user.id, providerId: "credential" },
    select: { password: true },
  });

  if (credential?.password) {
    if (!password) {
      return { ok: false, error: secCopy.wrongCurrentPassword };
    }
    const valid = await verifyPassword({
      password,
      hash: credential.password,
    });
    if (!valid) {
      return { ok: false, error: secCopy.wrongCurrentPassword };
    }
  }

  await prisma.session.deleteMany({
    where: {
      userId: session.user.id,
      token: { not: session.session.token },
    },
  });

  revalidatePath("/", "layout");
  return { ok: true };
}

/**
 * Permanently deletes the signed-in user's DoctorFPL account after verifying
 * their password (for credential accounts) or explicit confirmation word (for
 * social-only accounts).
 */
export async function deleteAccountAction(
  confirmation: string
): Promise<ProfileResult> {
  const locale = await actionLocale();
  const dictionary = getDictionary(locale);
  const session = await getSession();
  if (!session) return { ok: false, error: dictionary.errors.notSignedIn };

  const secCopy = dictionary.settings.security;

  if (session.user.role === "ADMIN") {
    return { ok: false, error: secCopy.deleteAdminBlocked };
  }

  const limit = await consumeRateLimit(`delete-account:${session.user.id}`, {
    window: 60,
    max: 5,
  });
  if (!limit.allowed) {
    return { ok: false, error: secCopy.rateLimited };
  }

  const credential = await prisma.account.findFirst({
    where: { userId: session.user.id, providerId: "credential" },
    select: { password: true },
  });

  if (credential?.password) {
    if (!confirmation) {
      return { ok: false, error: secCopy.wrongCurrentPassword };
    }
    const valid = await verifyPassword({
      password: confirmation,
      hash: credential.password,
    });
    if (!valid) {
      return { ok: false, error: secCopy.wrongCurrentPassword };
    }
  } else {
    const normalized = confirmation.trim().toUpperCase();
    if (normalized !== "DELETE" && confirmation.trim() !== "حذف") {
      return { ok: false, error: secCopy.deleteWrongConfirm };
    }
  }

  const userId = session.user.id;

  await prisma.$transaction([
    prisma.article.updateMany({
      where: { authorId: userId },
      data: { authorId: null },
    }),
    prisma.leak.updateMany({
      where: { authorId: userId },
      data: { authorId: null },
    }),
    prisma.expertEntry.updateMany({
      where: { authorId: userId },
      data: { authorId: null },
    }),
    prisma.media.updateMany({
      where: { uploadedById: userId },
      data: { uploadedById: null },
    }),
    prisma.user.delete({
      where: { id: userId },
    }),
  ]);

  const jar = await cookies();
  for (const item of jar.getAll()) {
    if (item.name.includes("better-auth")) {
      jar.delete(item.name);
    }
  }

  revalidatePath("/", "layout");
  return { ok: true };
}
