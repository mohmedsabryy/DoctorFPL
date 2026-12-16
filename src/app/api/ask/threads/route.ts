import { NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { listUserAskThreads } from "@/server/services/ask-threads";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getSession().catch(() => null);
  const userId = session?.user?.id;
  if (!userId) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const threads = await listUserAskThreads(userId, 30);
  return NextResponse.json({ threads });
}
