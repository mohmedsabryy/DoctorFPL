import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";

const MIME_BY_EXT: Record<string, string> = {
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".avif": "image/avif",
  ".gif": "image/gif",
};

/**
 * Streams locally uploaded images in development when `BLOB_READ_WRITE_TOKEN`
 * is unset. Checks both `.local-uploads/` and legacy `public/uploads/` with
 * strict path containment so arbitrary host paths can never be read.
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
      return new NextResponse(bytes, {
        status: 200,
        headers: {
          "content-type": mime,
          "cache-control": "public, max-age=31536000, immutable",
        },
      });
    } catch {
      // Try next root
    }
  }

  return new NextResponse(null, { status: 404 });
}
