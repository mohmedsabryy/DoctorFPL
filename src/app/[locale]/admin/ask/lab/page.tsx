import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, FlaskConical } from "lucide-react";
import { AskHub } from "@/components/ask/ask-hub";
import { Container } from "@/components/container";
import { DEFAULT_LOCALE, isLocale, localePath } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { getStaffActor } from "@/lib/admin-auth";
import {
  buildAskQuotaIdentity,
  getAskServiceStatus,
  peekAskQuota,
} from "@/lib/ask-quota";
import { type AskBootstrapPayload } from "@/lib/ask-types";
import { isValidManagerId } from "@/lib/fpl-api";
import { LIVE_MANAGER_COOKIE } from "@/lib/live-tick-types";
import { prisma } from "@/lib/prisma";
import { buildDynamicAskStarters } from "@/server/services/ask-starters";
import { listUserAskThreads } from "@/server/services/ask-threads";
import { loadAskSessionContext } from "@/server/services/ask-tools";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  const dict = getDictionary(locale);
  return {
    title: `${dict.admin.askMonitor.openAiLab} — ${dict.admin.metaTitle}`,
  };
}

/**
 * Private ADMIN-only AI Lab (`/admin/ask/lab`).
 *
 * Preserves the complete Gemini Ask Doctor chatbot (`AskHub`) completely
 * intact so admins can test, inspect, and iterate on AI prompts/tools live
 * anytime while public `/ask` runs in zero-AI Guided mode.
 */
export default async function AdminAskAiLabPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: raw } = await params;
  if (!isLocale(raw)) notFound();

  const actor = await getStaffActor();
  if (!actor || actor.role !== "ADMIN") {
    redirect(localePath("ar", "/admin"));
  }

  const cookieStore = await cookies();
  const dbUser = await prisma.user.findUnique({
    where: { id: actor.id },
    select: { fplManagerId: true },
  });
  const accountFplId = dbUser?.fplManagerId ?? null;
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

  const quotaIdentity = buildAskQuotaIdentity({
    userId: actor.id,
    role: actor.role,
  });

  const [quota, serviceStatus, ctx, threads] = await Promise.all([
    peekAskQuota(quotaIdentity),
    getAskServiceStatus(new Date(), true),
    loadAskSessionContext({
      locale: raw,
      fplManagerId,
      managerSource,
    }),
    listUserAskThreads(actor.id, 25),
  ]);

  const starters = await buildDynamicAskStarters(ctx);
  const copy = getDictionary(raw).admin.askMonitor;

  const initialBootstrap: AskBootstrapPayload = {
    gwId: ctx.openGwId,
    gwPhase: ctx.gwPhase,
    deadlineIso: ctx.deadlineIso,
    signedIn: true,
    isStaff: true,
    user: {
      name: actor.name,
      email: actor.email,
      image: actor.image,
    },
    quota,
    serviceStatus,
    manager: ctx.managerBadge,
    starters,
    threads,
  };

  return (
    <div>
      <div className="border-b border-gold/40 bg-navy-deep text-white">
        <Container className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="flex items-center gap-2.5">
            <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-gold/20 text-gold">
              <FlaskConical aria-hidden="true" className="size-4" />
            </div>
            <div>
              <p className="text-xs font-extrabold text-gold">
                {copy.aiLabBannerTitle}
              </p>
              <p className="text-micro text-white/75">{copy.aiLabBannerDesc}</p>
            </div>
          </div>

          <Link
            href={localePath("ar", "/admin/ask")}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-3 text-xs font-bold text-white transition-colors hover:bg-white/20"
          >
            <ArrowLeft aria-hidden="true" className="size-3.5 rtl:rotate-180" />
            <span>{copy.aiLabBackToAdmin}</span>
          </Link>
        </Container>
      </div>

      <AskHub initialLocale={raw} initialBootstrap={initialBootstrap} />
    </div>
  );
}
