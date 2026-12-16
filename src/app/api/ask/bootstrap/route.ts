import { NextResponse } from "next/server";
import { DEFAULT_LOCALE, isLocale } from "@/i18n/config";
import { peekAskQuota } from "@/lib/ask-quota";
import { resolveAskActor } from "@/lib/ask-request";
import {
  ASK_VISITOR_COOKIE,
  type AskBootstrapPayload,
} from "@/lib/ask-types";
import { isValidManagerId } from "@/lib/fpl-api";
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

  const actor = await resolveAskActor(request, overrideFplId);

  const [quota, ctx, threads] = await Promise.all([
    peekAskQuota(actor.quotaIdentity),
    loadAskSessionContext({
      locale,
      fplManagerId: actor.fplManagerId,
      managerSource: actor.managerSource,
    }),
    actor.userId ? listUserAskThreads(actor.userId, 25) : Promise.resolve([]),
  ]);

  const starters = await buildDynamicAskStarters(ctx);

  const payload: AskBootstrapPayload = {
    gwId: ctx.openGwId,
    gwPhase: ctx.gwPhase,
    deadlineIso: ctx.deadlineIso,
    signedIn: actor.signedIn,
    quota,
    manager: ctx.managerBadge,
    starters,
    threads,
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
