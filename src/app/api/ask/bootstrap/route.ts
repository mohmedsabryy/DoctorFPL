import { NextResponse } from "next/server";
import { DEFAULT_LOCALE, isLocale } from "@/i18n/config";
import { getAskServiceStatus, peekAskQuota } from "@/lib/ask-quota";
import { resolveAskActor } from "@/lib/ask-request";
import { recordAskSecurityMetric } from "@/lib/ask-security";
import {
  ASK_VISITOR_COOKIE,
  type AskBootstrapPayload,
  type AskDraftMode,
} from "@/lib/ask-types";
import { clientIp } from "@/lib/client-ip";
import { isValidManagerId } from "@/lib/fpl-api";
import { allowAskBootstrapLookup } from "@/lib/rate-limit";
import { buildAskGuidedBootstrap } from "@/server/services/ask-guided";
import { buildDynamicAskStarters } from "@/server/services/ask-starters";
import { listUserAskThreads } from "@/server/services/ask-threads";
import { loadAskSessionContext } from "@/server/services/ask-tools";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const rawLocale = url.searchParams.get("locale");
  const locale = isLocale(rawLocale) ? rawLocale : DEFAULT_LOCALE;
  const rawFplId = url.searchParams.get("fplId");
  const parsedFplId = rawFplId ? Number(rawFplId) : null;
  const overrideFplId =
    parsedFplId && isValidManagerId(parsedFplId) ? parsedFplId : undefined;
  const rawDraftMode = url.searchParams.get("draftMode");
  const draftMode: AskDraftMode =
    rawDraftMode === "draft" || rawDraftMode === "official"
      ? rawDraftMode
      : "auto";

  const actor = await resolveAskActor(request, overrideFplId);

  // Guard against anonymous scraping of arbitrary FPL IDs via BOTH `?fplId=`
  // query overrides AND `doctorfpl_live_manager_id` cookie rotation!
  if (actor.fplManagerId !== null && actor.managerSource !== "account") {
    const callerKey = actor.userId
      ? `u:${actor.userId}`
      : `g:${clientIp(request) ?? actor.visitorId}`;
    const allowed = await allowAskBootstrapLookup(
      callerKey,
      actor.fplManagerId
    );
    if (!allowed) {
      void recordAskSecurityMetric("blockedBootstrapScrape");
      return NextResponse.json({ error: "rate_limited" }, { status: 429 });
    }
  }

  const [quota, serviceStatus, ctx, threads] = await Promise.all([
    peekAskQuota(actor.quotaIdentity),
    getAskServiceStatus(),
    loadAskSessionContext({
      locale,
      fplManagerId: actor.fplManagerId,
      managerSource: actor.managerSource,
      userId: actor.userId,
      draftMode,
    }),
    actor.userId ? listUserAskThreads(actor.userId, 25) : Promise.resolve([]),
  ]);

  const [starters, guided] = await Promise.all([
    serviceStatus.paused ? Promise.resolve([]) : buildDynamicAskStarters(ctx),
    buildAskGuidedBootstrap(ctx),
  ]);

  const payload: AskBootstrapPayload = {
    gwId: ctx.openGwId,
    gwPhase: ctx.gwPhase,
    deadlineIso: ctx.deadlineIso,
    signedIn: actor.signedIn,
    isStaff: actor.role === "ADMIN" || actor.role === "EDITOR",
    user: actor.user,
    quota,
    serviceStatus,
    manager: ctx.managerBadge,
    starters,
    threads,
    guided,
  };

  const response = NextResponse.json(payload);
  if (actor.needsVisitorCookie) {
    response.cookies.set(ASK_VISITOR_COOKIE, actor.visitorId, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });
  }
  return response;
}
