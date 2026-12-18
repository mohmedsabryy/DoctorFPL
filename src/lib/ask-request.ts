import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { buildAskQuotaIdentity, type AskQuotaIdentity } from "@/lib/ask-quota";
import {
  ASK_VISITOR_COOKIE,
  type AskUserAvatarProfile,
} from "@/lib/ask-types";
import { clientIp } from "@/lib/client-ip";
import { isValidManagerId } from "@/lib/fpl-api";
import { LIVE_MANAGER_COOKIE } from "@/lib/live-tick-types";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";

export type ResolvedAskActor = {
  userId: string | null;
  role: string | null;
  signedIn: boolean;
  user: AskUserAvatarProfile | null;
  visitorId: string;
  needsVisitorCookie: boolean;
  quotaIdentity: AskQuotaIdentity;
  fplManagerId: number | null;
  managerSource: "account" | "guest" | null;
};

/**
 * Resolves the caller's auth state, privacy-preserving quota identity, and
 * active FPL Manager ID (supporting BOTH signed-in linked teams AND guest FPL
 * IDs from query/body or the shared site-wide `LIVE_MANAGER_COOKIE`).
 */
export async function resolveAskActor(
  request: Request,
  overrideFplManagerId?: number | null
): Promise<ResolvedAskActor> {
  const [session, cookieStore] = await Promise.all([
    getSession().catch(() => null),
    cookies(),
  ]);

  const userId = session?.user?.id ?? null;
  let role: string | null = null;
  let accountFplId: number | null = null;
  let userProfile: AskUserAvatarProfile | null = null;

  if (userId) {
    const dbUser = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        role: true,
        fplManagerId: true,
        name: true,
        email: true,
        image: true,
      },
    });
    role = dbUser?.role ?? "USER";
    accountFplId = dbUser?.fplManagerId ?? null;
    userProfile = {
      name: dbUser?.name ?? session?.user?.name ?? "",
      email: dbUser?.email ?? session?.user?.email ?? null,
      image: dbUser?.image ?? session?.user?.image ?? null,
    };
  }

  const rawVisitorId = cookieStore.get(ASK_VISITOR_COOKIE)?.value?.trim();
  const validExistingVisitor =
    rawVisitorId && /^[A-Za-z0-9_-]{16,64}$/.test(rawVisitorId)
      ? rawVisitorId
      : null;
  const visitorId = validExistingVisitor ?? randomUUID();
  const needsVisitorCookie = !userId && !validExistingVisitor;

  const ip = clientIp(request);
  const quotaIdentity = buildAskQuotaIdentity({
    userId,
    role,
    ip,
    visitorId,
  });

  // Resolve FPL Manager ID priority:
  // 1) Explicit valid override passed by user in UI
  // 2) Signed-in user's linked account fplManagerId
  // 3) Shared guest cookie (`LIVE_MANAGER_COOKIE`) set anywhere on DoctorFPL
  const cookieFplRaw = Number(cookieStore.get(LIVE_MANAGER_COOKIE)?.value ?? "");
  const cookieFplId =
    Number.isInteger(cookieFplRaw) && isValidManagerId(cookieFplRaw)
      ? cookieFplRaw
      : null;

  let fplManagerId: number | null = null;
  let managerSource: "account" | "guest" | null = null;

  if (
    typeof overrideFplManagerId === "number" &&
    isValidManagerId(overrideFplManagerId)
  ) {
    fplManagerId = overrideFplManagerId;
    managerSource =
      accountFplId && overrideFplManagerId === accountFplId
        ? "account"
        : "guest";
  } else if (accountFplId && isValidManagerId(accountFplId)) {
    fplManagerId = accountFplId;
    managerSource = "account";
  } else if (cookieFplId) {
    fplManagerId = cookieFplId;
    managerSource = "guest";
  }

  return {
    userId,
    role,
    signedIn: Boolean(userId),
    user: userProfile,
    visitorId,
    needsVisitorCookie,
    quotaIdentity,
    fplManagerId,
    managerSource,
  };
}
