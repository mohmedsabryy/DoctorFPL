import { NextResponse } from "next/server";
import { isAllowedSameOriginRequest } from "@/lib/ask-origin";
import { recordAskSecurityMetric } from "@/lib/ask-security";
import { getSession } from "@/lib/session";
import {
  deleteUserAskThread,
  getUserAskThreadWithMessages,
} from "@/server/services/ask-threads";

export const dynamic = "force-dynamic";

const VALID_THREAD_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;

type RouteParams = {
  params: Promise<{ id: string }>;
};

export async function GET(_request: Request, { params }: RouteParams) {
  const session = await getSession().catch(() => null);
  const userId = session?.user?.id;
  if (!userId) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  if (!VALID_THREAD_ID_RE.test(id)) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  const loaded = await getUserAskThreadWithMessages(userId, id);
  if (!loaded) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  return NextResponse.json(loaded);
}

export async function DELETE(request: Request, { params }: RouteParams) {
  if (!isAllowedSameOriginRequest(request)) {
    void recordAskSecurityMetric("blockedOriginCsrf");
    return NextResponse.json({ error: "forbidden_origin" }, { status: 403 });
  }

  const session = await getSession().catch(() => null);
  const userId = session?.user?.id;
  if (!userId) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  if (!VALID_THREAD_ID_RE.test(id)) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  const deleted = await deleteUserAskThread(userId, id);
  if (!deleted) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  return NextResponse.json({ ok: true });
}
