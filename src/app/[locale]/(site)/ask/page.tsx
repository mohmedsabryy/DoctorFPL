import { Suspense } from "react";
import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { notFound } from "next/navigation";
import { AskGuidedHub } from "@/components/ask/ask-guided-hub";
import { AskHub } from "@/components/ask/ask-hub";
import { DoctorFplPageLoader } from "@/components/ui/doctor-fpl-loader";
import { isLocale, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { alternatesFor } from "@/i18n/metadata";
import {
  buildAskQuotaIdentity,
  getAskServiceStatus,
  peekAskQuota,
} from "@/lib/ask-quota";
import { recordAskSecurityMetric } from "@/lib/ask-security";
import {
  ASK_VISITOR_COOKIE,
  type AskBootstrapPayload,
  type AskUserAvatarProfile,
} from "@/lib/ask-types";
import { resolveClientIpFromHeaders } from "@/lib/client-ip";
import { isValidManagerId } from "@/lib/fpl-api";
import { LIVE_MANAGER_COOKIE } from "@/lib/live-tick-types";
import { prisma } from "@/lib/prisma";
import { allowAskBootstrapLookup } from "@/lib/rate-limit";
import { getSession } from "@/lib/session";
import { buildAskGuidedBootstrap } from "@/server/services/ask-guided";
import { buildDynamicAskStarters } from "@/server/services/ask-starters";
import { listUserAskThreads } from "@/server/services/ask-threads";
import { loadAskSessionContext } from "@/server/services/ask-tools";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type PageProps = {
  params: Promise<{ locale: string }>;
};

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { locale: raw } = await params;
  if (!isLocale(raw)) return {};
  const copy = getDictionary(raw).ask;
  return {
    title: copy.metaTitle,
    description: copy.metaDescription,
    alternates: alternatesFor("/ask", raw),
  };
}

async function AskDoctorStreamed({ locale }: { locale: Locale }) {
  const [session, cookieStore, headerStore] = await Promise.all([
    getSession().catch(() => null),
    cookies(),
    headers(),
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

  const cookieFplRaw = Number(cookieStore.get(LIVE_MANAGER_COOKIE)?.value ?? "");
  const cookieFplId =
    Number.isInteger(cookieFplRaw) && isValidManagerId(cookieFplRaw)
      ? cookieFplRaw
      : null;

  const fplManagerId =
    accountFplId && isValidManagerId(accountFplId)
      ? accountFplId
      : cookieFplId;
  const managerSource: "account" | "guest" | null =
    accountFplId && isValidManagerId(accountFplId)
      ? "account"
      : cookieFplId
        ? "guest"
        : null;

  const rawVisitorId = cookieStore.get(ASK_VISITOR_COOKIE)?.value?.trim();
  const visitorId =
    rawVisitorId && /^[A-Za-z0-9_-]{16,64}$/.test(rawVisitorId)
      ? rawVisitorId
      : null;
  const ip = resolveClientIpFromHeaders((name) => headerStore.get(name));

  // Guard SSR page against anonymous FPL ID scraping via rotating LIVE_MANAGER_COOKIE
  let safeFplManagerId = fplManagerId;
  let safeManagerSource = managerSource;
  if (safeFplManagerId !== null && safeManagerSource !== "account") {
    const callerKey = userId ? `u:${userId}` : `g:${ip ?? visitorId ?? "anon"}`;
    const allowed = await allowAskBootstrapLookup(callerKey, safeFplManagerId);
    if (!allowed) {
      void recordAskSecurityMetric("blockedBootstrapScrape");
      safeFplManagerId = null;
      safeManagerSource = null;
    }
  }

  const quotaIdentity = buildAskQuotaIdentity({
    userId,
    role,
    ip,
    visitorId,
  });

  const [quota, serviceStatus, ctx, threads] = await Promise.all([
    peekAskQuota(quotaIdentity),
    getAskServiceStatus(),
    loadAskSessionContext({
      locale,
      fplManagerId: safeFplManagerId,
      managerSource: safeManagerSource,
      userId,
    }),
    userId ? listUserAskThreads(userId, 25) : Promise.resolve([]),
  ]);

  const isGuidedMode = serviceStatus.experienceMode === "guided";

  const [starters, guided] = await Promise.all([
    isGuidedMode || serviceStatus.paused
      ? Promise.resolve([])
      : buildDynamicAskStarters(ctx),
    isGuidedMode ? buildAskGuidedBootstrap(ctx) : Promise.resolve(undefined),
  ]);

  const initialBootstrap: AskBootstrapPayload = {
    gwId: ctx.openGwId,
    gwPhase: ctx.gwPhase,
    deadlineIso: ctx.deadlineIso,
    signedIn: Boolean(userId),
    isStaff: role === "ADMIN" || role === "EDITOR",
    user: userProfile,
    quota,
    serviceStatus,
    manager: ctx.managerBadge,
    starters,
    threads,
    guided,
  };

  if (isGuidedMode && guided) {
    return (
      <AskGuidedHub
        initialLocale={locale}
        initialBootstrap={initialBootstrap}
        initialGuided={guided}
      />
    );
  }

  return <AskHub initialLocale={locale} initialBootstrap={initialBootstrap} />;
}

export default async function AskDoctorPage({ params }: PageProps) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();

  return (
    <Suspense fallback={<DoctorFplPageLoader scene="ask" locale={locale} />}>
      <AskDoctorStreamed locale={locale} />
    </Suspense>
  );
}
