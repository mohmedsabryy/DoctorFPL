import { randomBytes } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { del, put } from "@vercel/blob";

const ALLOWED_IMAGE_MIME_TYPES: Record<string, string> = {
  "image/webp": "webp",
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/avif": "avif",
  "image/gif": "gif",
};

export const MAX_UPLOAD_BYTES = 6 * 1024 * 1024;

export type UploadValidationError =
  | "missing_file"
  | "invalid_file_type"
  | "file_too_large";

export type StoredMediaResult = {
  key: string;
  url: string;
  mimeType: string;
  sizeBytes: number;
};

function hasVercelBlobToken(): boolean {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN?.trim());
}

/**
 * Stores an uploaded editorial image or generated static pitch snapshot on
 * Vercel Blob whenever `BLOB_READ_WRITE_TOKEN` is configured, and falls back
 * locally to `.local-uploads/` served dynamically via `/api/media/[...key]` so
 * runtime uploads render immediately without restarting Next.js.
 */
export async function storeEditorialImage({
  file,
  folder = "editorial",
}: {
  file: File;
  folder?: "editorial" | "pitches" | "covers" | "avatars";
}): Promise<
  | { ok: true; media: StoredMediaResult }
  | { ok: false; code: UploadValidationError }
> {
  if (!file || file.size <= 0) {
    return { ok: false, code: "missing_file" };
  }

  const ext = ALLOWED_IMAGE_MIME_TYPES[file.type];
  if (!ext) {
    return { ok: false, code: "invalid_file_type" };
  }

  if (file.size > MAX_UPLOAD_BYTES) {
    return { ok: false, code: "file_too_large" };
  }

  const now = new Date();
  const ym = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  const rand = randomBytes(8).toString("hex");
  const filename = `${Date.now()}-${rand}.${ext}`;
  const key = `${folder}/${ym}/${filename}`;

  if (hasVercelBlobToken()) {
    const blob = await put(key, file, {
      access: "public",
      addRandomSuffix: false,
      contentType: file.type,
    });
    return {
      ok: true,
      media: {
        key: blob.pathname || key,
        url: blob.url,
        mimeType: file.type,
        sizeBytes: file.size,
      },
    };
  }

  const bytes = Buffer.from(await file.arrayBuffer());
  const absDir = path.join(process.cwd(), ".local-uploads", folder, ym);
  await mkdir(absDir, { recursive: true });
  await writeFile(path.join(absDir, filename), bytes);

  return {
    ok: true,
    media: {
      key,
      url: `/api/media/${key}`,
      mimeType: file.type,
      sizeBytes: file.size,
    },
  };
}

export function normalizeLegacyLocalMediaUrl(
  url: string | null | undefined
): string | null {
  if (!url) return null;
  if (url.startsWith("/uploads/")) {
    return `/api/media/${url.slice("/uploads/".length)}`;
  }
  return url;
}

export async function readLocalEditorialMediaBytes(
  url: string
): Promise<{ bytes: Buffer; filename: string; mimeType: string } | null> {
  const prefix = url.startsWith("/api/media/")
    ? "/api/media/"
    : url.startsWith("/uploads/")
      ? "/uploads/"
      : null;
  if (!prefix) return null;

  const relKey = url.slice(prefix.length);
  const ext = path.extname(relKey).toLowerCase();
  const mimeType =
    ext === ".png"
      ? "image/png"
      : ext === ".jpg" || ext === ".jpeg"
        ? "image/jpeg"
        : ext === ".gif"
          ? "image/gif"
          : "image/webp";

  for (const baseDir of [
    path.resolve(process.cwd(), ".local-uploads"),
    path.resolve(process.cwd(), "public", "uploads"),
  ]) {
    const candidate = path.resolve(baseDir, relKey);
    if (!candidate.startsWith(baseDir + path.sep)) continue;
    try {
      const bytes = await readFile(candidate);
      return {
        bytes,
        filename: path.basename(candidate),
        mimeType,
      };
    } catch {
      // Try next fallback dir
    }
  }
  return null;
}

export async function removeEditorialImage(url: string): Promise<void> {
  if (!url) return;
  if (url.includes(".blob.vercel-storage.com") && hasVercelBlobToken()) {
    try {
      await del(url);
    } catch {
      // Non-fatal cleanup
    }
    return;
  }

  const prefix = url.startsWith("/api/media/")
    ? "/api/media/"
    : url.startsWith("/uploads/")
      ? "/uploads/"
      : null;

  if (!prefix) return;
  const relKey = url.slice(prefix.length);

  for (const baseDir of [
    path.resolve(process.cwd(), ".local-uploads"),
    path.resolve(process.cwd(), "public", "uploads"),
  ]) {
    const candidate = path.resolve(baseDir, relKey);
    if (candidate.startsWith(baseDir + path.sep)) {
      try {
        await unlink(candidate);
      } catch {
        // Ignore missing local file
      }
    }
  }
}
