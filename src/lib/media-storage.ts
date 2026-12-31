import { randomBytes } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { del, put } from "@vercel/blob";
import { prisma } from "./prisma";
import {
  deleteR2Object,
  getPublicMediaCdnBaseUrl,
  isR2Configured,
  putR2Binary,
  R2_KEYS,
} from "./r2-storage";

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
  inlineBytes: Buffer | null;
};

function hasVercelBlobToken(): boolean {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN?.trim());
}

function hasR2MediaStorage(): boolean {
  return isR2Configured() && Boolean(getPublicMediaCdnBaseUrl());
}

function getLocalR2MediaCacheDir(): string | null {
  const dir = process.env.LOCAL_R2_MEDIA_CACHE_DIR?.trim();
  return dir ? path.resolve(dir) : null;
}

async function writeLocalR2MediaMirror(
  objectKey: string,
  bytes: Buffer
): Promise<void> {
  const root = getLocalR2MediaCacheDir();
  if (!root) return;
  const rel = objectKey.replace(/^\/+/, "");
  const target = path.resolve(root, rel);
  if (!target.startsWith(root + path.sep)) return;
  try {
    await mkdir(path.dirname(target), { recursive: true, mode: 0o755 });
    await writeFile(target, bytes, { mode: 0o644 });
  } catch {
    // Non-fatal: Cloudflare R2 remains the authoritative fallback origin
  }
}

async function removeLocalR2MediaMirror(objectKey: string): Promise<void> {
  const root = getLocalR2MediaCacheDir();
  if (!root) return;
  const rel = objectKey.replace(/^\/+/, "");
  const target = path.resolve(root, rel);
  if (!target.startsWith(root + path.sep)) return;
  try {
    await unlink(target);
  } catch {
    // Ignore missing cached file
  }
}

const MAX_OPTIMIZED_IMAGE_WIDTH = 1440;
const OPTIMIZE_SIZE_THRESHOLD_BYTES = 150 * 1024;
const KEEP_SMALL_JPEG_MAX_BYTES = 300 * 1024;

async function optimizeUploadedImage(
  bytes: Buffer,
  mimeType: string,
  ext: string
): Promise<{ bytes: Buffer; mimeType: string; ext: string }> {
  // Never strip animation from GIFs; keep already-compact JPEGs (e.g. 1200x630
  // X/WhatsApp social share cards) in JPEG format for maximum crawler parity.
  if (mimeType === "image/gif") {
    return { bytes, mimeType, ext };
  }
  if (mimeType === "image/jpeg" && bytes.length <= KEEP_SMALL_JPEG_MAX_BYTES) {
    return { bytes, mimeType, ext };
  }
  // Already-small WebP/AVIF needs no re-encoding.
  if (
    (mimeType === "image/webp" || mimeType === "image/avif") &&
    bytes.length <= OPTIMIZE_SIZE_THRESHOLD_BYTES
  ) {
    return { bytes, mimeType, ext };
  }

  try {
    const sharpMod = await import("sharp");
    const sharpFn = sharpMod.default;
    const optimized = await sharpFn(bytes)
      .rotate()
      .resize({
        width: MAX_OPTIMIZED_IMAGE_WIDTH,
        withoutEnlargement: true,
      })
      .webp({ quality: 82, effort: 4 })
      .toBuffer();

    // Use WebP whenever it genuinely shrinks the payload (e.g. 5.4MB PNG -> ~130KB)
    if (optimized.length > 0 && optimized.length < bytes.length * 0.9) {
      return { bytes: optimized, mimeType: "image/webp", ext: "webp" };
    }
  } catch {
    // Graceful fallback: upload original bytes untouched if sharp is unavailable
  }

  return { bytes, mimeType, ext };
}

const IMMUTABLE_MEDIA_CACHE_CONTROL =
  "public, max-age=31536000, s-maxage=31536000, immutable";

/**
 * Multi-tier cloud-first media storage (zero image bytes in Neon PostgreSQL
 * whenever Cloudflare R2 is configured):
 * 1. Tier 1 (Primary): Uploads directly to Cloudflare R2 (`media/{key}`) and
 *    serves globally via Cloudflare CDN (`NEXT_PUBLIC_MEDIA_CDN_URL` /
 *    `NEXT_PUBLIC_LIVE_CDN_URL`) with 1-year immutable caching and zero egress.
 * 2. Tier 2 (Optional Legacy): Vercel Blob if `BLOB_READ_WRITE_TOKEN` is set.
 * 3. Tier 3 (Offline Local Fallback): Writes to `.local-uploads/` on disk (and
 *    only stores inline DB bytes on ephemeral serverless without R2/Blob).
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

  const rawBytes = Buffer.from(await file.arrayBuffer());
  const optimized = await optimizeUploadedImage(rawBytes, file.type, ext);
  const finalBytes = optimized.bytes;
  const finalMimeType = optimized.mimeType;
  const finalExt = optimized.ext;

  const now = new Date();
  const ym = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  const rand = randomBytes(8).toString("hex");
  const filename = `${Date.now()}-${rand}.${finalExt}`;
  const key = `${folder}/${ym}/${filename}`;

  if (hasR2MediaStorage()) {
    const objectKey = R2_KEYS.media(key);
    const uploaded = await putR2Binary(objectKey, finalBytes, {
      contentType: finalMimeType,
      cacheControl: IMMUTABLE_MEDIA_CACHE_CONTROL,
    });
    if (uploaded) {
      await writeLocalR2MediaMirror(objectKey, finalBytes);
      const cdnBase = getPublicMediaCdnBaseUrl()!;
      return {
        ok: true,
        media: {
          key,
          url: `${cdnBase}/${objectKey}`,
          mimeType: finalMimeType,
          sizeBytes: finalBytes.length,
          inlineBytes: null,
        },
      };
    }
  }

  if (hasVercelBlobToken()) {
    const blobFile = new File([new Uint8Array(finalBytes)], filename, {
      type: finalMimeType,
    });
    const blob = await put(key, blobFile, {
      access: "public",
      addRandomSuffix: false,
      contentType: finalMimeType,
    });
    return {
      ok: true,
      media: {
        key: blob.pathname || key,
        url: blob.url,
        mimeType: finalMimeType,
        sizeBytes: finalBytes.length,
        inlineBytes: null,
      },
    };
  }

  if (!process.env.VERCEL) {
    try {
      const absDir = path.join(process.cwd(), ".local-uploads", folder, ym);
      await mkdir(absDir, { recursive: true });
      await writeFile(path.join(absDir, filename), finalBytes);
      return {
        ok: true,
        media: {
          key,
          url: `/api/media/${key}`,
          mimeType: finalMimeType,
          sizeBytes: finalBytes.length,
          inlineBytes: null,
        },
      };
    } catch {
      // Read-only filesystem fallback — Neon DB stores authoritative bytes
    }
  }

  return {
    ok: true,
    media: {
      key,
      url: `/api/media/${key}`,
      mimeType: finalMimeType,
      sizeBytes: finalBytes.length,
      inlineBytes: finalBytes,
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

  const storageKey = url.slice(prefix.length).replace(/\\/g, "/");
  const ext = path.extname(storageKey).toLowerCase();
  const mimeType =
    ext === ".png"
      ? "image/png"
      : ext === ".jpg" || ext === ".jpeg"
        ? "image/jpeg"
        : ext === ".gif"
          ? "image/gif"
          : ext === ".avif"
            ? "image/avif"
            : "image/webp";

  for (const baseDir of [
    path.resolve(process.cwd(), ".local-uploads"),
    path.resolve(process.cwd(), "public", "uploads"),
  ]) {
    const candidate = path.resolve(baseDir, storageKey);
    if (!candidate.startsWith(baseDir + path.sep)) continue;
    try {
      const bytes = await readFile(candidate);
      return {
        bytes,
        filename: path.basename(candidate),
        mimeType,
      };
    } catch {
      // Try next fallback
    }
  }

  try {
    const dbMedia = await prisma.media.findUnique({
      where: { key: storageKey },
      select: { data: true, mimeType: true },
    });
    if (dbMedia?.data) {
      return {
        bytes: Buffer.from(dbMedia.data),
        filename: path.posix.basename(storageKey),
        mimeType: dbMedia.mimeType || mimeType,
      };
    }
  } catch {
    // Ignore DB lookup failure
  }

  return null;
}

export async function removeEditorialImage(url: string): Promise<void> {
  if (!url) return;

  const r2Base = getPublicMediaCdnBaseUrl();
  const r2Prefixes = [
    ...(r2Base ? [`${r2Base}/media/`] : []),
    "https://doctorfpl.com/r2/media/",
    "https://cdn.doctorfpl.com/media/",
    "/r2/media/",
  ];
  const matchedR2Prefix = r2Prefixes.find((prefix) => url.startsWith(prefix));
  if (matchedR2Prefix && isR2Configured()) {
    const storageKey = url.slice(matchedR2Prefix.length);
    const objectKey = R2_KEYS.media(storageKey);
    try {
      await deleteR2Object(objectKey);
    } catch {
      // Non-fatal cleanup
    }
    await removeLocalR2MediaMirror(objectKey);
    try {
      await prisma.media.deleteMany({ where: { key: storageKey } });
    } catch {
      // Non-fatal DB cleanup
    }
    return;
  }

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
  const storageKey = url.slice(prefix.length).replace(/\\/g, "/");

  for (const baseDir of [
    path.resolve(process.cwd(), ".local-uploads"),
    path.resolve(process.cwd(), "public", "uploads"),
  ]) {
    const candidate = path.resolve(baseDir, storageKey);
    if (candidate.startsWith(baseDir + path.sep)) {
      try {
        await unlink(candidate);
      } catch {
        // Ignore missing local file
      }
    }
  }

  try {
    await prisma.media.deleteMany({ where: { key: storageKey } });
  } catch {
    // Non-fatal DB cleanup
  }
}
