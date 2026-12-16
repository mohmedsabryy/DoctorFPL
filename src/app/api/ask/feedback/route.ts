import { NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { saveAskFeedback } from "@/server/services/ask-threads";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const session = await getSession().catch(() => null);
  const userId = session?.user?.id;
  if (!userId) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  let body: { messageId?: unknown; helpful?: unknown; note?: unknown };
  try {
    body = (await request.json()) as {
      messageId?: unknown;
      helpful?: unknown;
      note?: unknown;
    };
  } catch {
    return NextResponse.json({ error: "invalid_input" }, { status: 400 });
  }

  if (
    typeof body.messageId !== "string" ||
    !body.messageId.trim() ||
    typeof body.helpful !== "boolean"
  ) {
    return NextResponse.json({ error: "invalid_input" }, { status: 400 });
  }

  const res = await saveAskFeedback({
    messageId: body.messageId.trim(),
    userId,
    helpful: body.helpful,
    note: typeof body.note === "string" ? body.note : null,
  });

  if (!res.ok) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  return NextResponse.json({ ok: true });
}
