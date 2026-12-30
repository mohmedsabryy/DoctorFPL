import { revalidatePath, revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/app/api/cron/auth";
import { TAGS } from "@/server/services/cache";
import { clearHomepagePayloadL1 } from "@/server/services/homepage";

export const dynamic = "force-dynamic";

const ALLOWED_TAGS = new Set<string>(Object.values(TAGS));
const SAFE_PATH_RE = /^\/[a-z0-9/_-]*$/i;

/**
 * Internal loopback-only cache invalidation endpoint used by
 * `revalidateTagAllWorkers()` so all 4 Hetzner Next.js workers (`3000..3003`)
 * flush their in-process `unstable_cache` and L1 RAM caches simultaneously.
 */
export async function POST(request: Request) {
  if (!isCronAuthorized(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "invalid_payload" }, { status: 400 });
  }

  const rec = body as { tags?: unknown; paths?: unknown };
  const rawTags = Array.isArray(rec.tags) ? rec.tags : [];
  const rawPaths = Array.isArray(rec.paths) ? rec.paths : [];

  const appliedTags: string[] = [];
  for (const t of rawTags) {
    if (typeof t === "string" && ALLOWED_TAGS.has(t)) {
      revalidateTag(t);
      appliedTags.push(t);
    }
  }

  const appliedPaths: string[] = [];
  for (const p of rawPaths) {
    if (typeof p === "string" && p.length <= 160 && SAFE_PATH_RE.test(p)) {
      revalidatePath(p);
      appliedPaths.push(p);
    }
  }

  if (
    appliedTags.includes(TAGS.homepage) ||
    appliedTags.includes(TAGS.exclusiveTeams) ||
    appliedTags.includes(TAGS.content) ||
    appliedTags.includes(TAGS.bootstrap)
  ) {
    clearHomepagePayloadL1();
  }

  return NextResponse.json({
    ok: true,
    port: process.env.PORT ?? null,
    tags: appliedTags,
    paths: appliedPaths,
  });
}
