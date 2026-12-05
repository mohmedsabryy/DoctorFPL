import { redirect } from "next/navigation";
import type { Role } from "@prisma/client";
import { localePath, type Locale } from "@/i18n/config";
import { prisma } from "./prisma";
import { getSession } from "./session";

export type StaffActor = {
  id: string;
  name: string;
  email: string;
  image: string | null;
  role: "ADMIN" | "EDITOR";
};

export function isStaffRole(role: string | null | undefined): role is "ADMIN" | "EDITOR" {
  return role === "ADMIN" || role === "EDITOR";
}

export function canPublishContent(role: Role | string | null | undefined): boolean {
  return role === "ADMIN";
}

/**
 * Verifies the active session against the database user's current `role` so
 * role revocations or promotions take effect immediately without requiring the
 * user to sign out and sign back in.
 */
export async function getStaffActor(): Promise<StaffActor | null> {
  const session = await getSession();
  if (!session?.user?.id) return null;

  const dbUser = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      id: true,
      name: true,
      email: true,
      image: true,
      role: true,
    },
  });

  if (!dbUser || !isStaffRole(dbUser.role)) {
    return null;
  }

  return {
    id: dbUser.id,
    name: dbUser.name,
    email: dbUser.email,
    image: dbUser.image,
    role: dbUser.role,
  };
}

/**
 * Page-level guard for `/[locale]/admin/**` routes:
 * - Unauthenticated visitors redirect cleanly to `/signin?next=...`
 * - Signed-in non-staff users receive `null` so the layout can render a polite
 *   403 Access Denied screen rather than a redirect loop.
 */
export async function requireStaffPageAccess(
  locale: Locale,
  returnTo = "/admin"
): Promise<{ status: "authorized"; actor: StaffActor } | { status: "forbidden" }> {
  const session = await getSession();
  if (!session?.user?.id) {
    redirect(localePath(locale, `/signin?next=${encodeURIComponent(returnTo)}`));
  }

  const actor = await getStaffActor();
  if (!actor) {
    return { status: "forbidden" };
  }

  return { status: "authorized", actor };
}
