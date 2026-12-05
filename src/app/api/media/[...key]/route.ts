import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

const MIME_BY_EXT: Record<string, string> = {
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".avif": "image/avif",
  ".gif": "image/gif",
};

const IMMUTABLE_CACHE_HEADER =
  "public, max-age=31536000, s-maxage=31536000, immutable";

/**
 * Serves editorial & pitch images when `BLOB_READ_WRITE_TOKEN` is unset:
 * 1. Checks local disk (`.local-uploads/` & `public/uploads/`) for fast dev reads.
 * 2. Falls back to `Media.data` in Neon PostgreSQL on Vercel serverless with
 *    1-year `s-maxage` Edge CDN caching so subsequent viewers hit Vercel Edge.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ key: string[] }> }
) {
  const { key } = await context.params;
  if (!Array.isArray(key) || key.length === 0 || key.length > 5) {
    return new NextResponse(null, { status: 404 });
  }

  for (const segment of key) {
    if (!/^[a-zA-Z0-9._-]+$/.test(segment) || segment.includes("..")) {
      return new NextResponse(null, { status: 404 });
    }
  }

  const ext = path.extname(key[key.length - 1] ?? "").toLowerCase();
  const mime = MIME_BY_EXT[ext];
  if (!mime) {
    return new NextResponse(null, { status: 404 });
  }

  const storageKey = key.join("/");
  const relPath = path.join(...key);
  const roots = [
    path.resolve(process.cwd(), ".local-uploads"),
    path.resolve(process.cwd(), "public", "uploads"),
  ];

  for (const root of roots) {
    const target = path.resolve(root, relPath);
    if (!target.startsWith(root + path.sep)) continue;
    try {
      const bytes = await readFile(target);
      return new NextResponse(new Uint8Array(bytes), {
        status: 200,
        headers: {
          "content-type": mime,
          "cache-control": IMMUTABLE_CACHE_HEADER,
        },
      });
    } catch {
      // Try next root or Neon DB fallback
    }
  }

  try {
    const media = await prisma.media.findUnique({
      where: { key: storageKey },
      select: { data: true, mimeType: true, url: true },
    });

    if (media?.data) {
      return new NextResponse(Buffer.from(media.data), {
        status: 200,
        headers: {
          "content-type": media.mimeType || mime,
          "cache-control": IMMUTABLE_CACHE_HEADER,
        },
      });
    }

    if (media?.url && /^https?:\/\//i.test(media.url)) {
      return NextResponse.redirect(media.url, 308);
    }
  } catch {
    // Fall through to 404
  }

  return new NextResponse(null, { status: 404 });
}
