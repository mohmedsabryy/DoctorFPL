import { Suspense } from "react";
import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { notFound } from "next/navigation";
import { AskHub } from "@/components/ask/ask-hub";
import { DoctorFplPageLoader } from "@/components/ui/doctor-fpl-loader";
import { isLocale, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { alternatesFor } from "@/i18n/metadata";
import { buildAskQuotaIdentity, peekAskQuota } from "@/lib/ask-quota";
import {
  ASK_VISITOR_COOKIE,
  type AskBootstrapPayload,
} from "@/lib/ask-types";
import { resolveClientIpFromHeaders } from "@/lib/client-ip";
import { isValidManagerId } from "@/lib/fpl-api";
import { LIVE_MANAGER_COOKIE } from "@/lib/live-tick-types";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";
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

  if (userId) {
    const dbUser = await prisma.user.findUnique({
      where: { id: userId },
      select: { role: true, fplManagerId: true },
    });
    role = dbUser?.role ?? "USER";
    accountFplId = dbUser?.fplManagerId ?? null;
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
  const managerSource =
    accountFplId && isValidManagerId(accountFplId)
      ? "account"
      : cookieFplId
        ? "guest"
        : null;

  const visitorId = cookieStore.get(ASK_VISITOR_COOKIE)?.value ?? null;
  const ip = resolveClientIpFromHeaders((name) => headerStore.get(name));

  const quotaIdentity = buildAskQuotaIdentity({
    userId,
    role,
    ip,
    visitorId,
  });

  const [quota, ctx, threads] = await Promise.all([
    peekAskQuota(quotaIdentity),
    loadAskSessionContext({
      locale,
      fplManagerId,
      managerSource,
    }),
    userId ? listUserAskThreads(userId, 25) : Promise.resolve([]),
  ]);

  const starters = await buildDynamicAskStarters(ctx);

  const initialBootstrap: AskBootstrapPayload = {
    gwId: ctx.openGwId,
    gwPhase: ctx.gwPhase,
    deadlineIso: ctx.deadlineIso,
    signedIn: Boolean(userId),
    quota,
    manager: ctx.managerBadge,
    starters,
    threads,
  };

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
