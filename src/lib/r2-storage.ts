import { createHash, createHmac } from "node:crypto";
import { gzipSync } from "node:zlib";

/**
 * Zero-dependency Cloudflare R2 (S3-compatible) client using native `fetch`
 * and Node `crypto` AWS Signature V4.
 *
 * Gracefully degrades to a silent no-op when `R2_*` credentials are unset so
 * local development and deployments without R2 keep working seamlessly.
 */

type R2Config = {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
};

function getR2Config(): R2Config | null {
  const accountId = process.env.R2_ACCOUNT_ID?.trim() ?? "";
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim() ?? "";
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim() ?? "";
  const bucket = process.env.R2_BUCKET_NAME?.trim() ?? "";
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) {
    return null;
  }
  return { accountId, accessKeyId, secretAccessKey, bucket };
}

export function isR2Configured(): boolean {
  return getR2Config() !== null;
}

export function getPublicLiveCdnBaseUrl(): string | null {
  const raw = process.env.NEXT_PUBLIC_LIVE_CDN_URL?.trim() ?? "";
  if (!raw) return null;
  return raw.replace(/\/+$/, "");
}

export function getPublicMediaCdnBaseUrl(): string | null {
  const raw =
    process.env.NEXT_PUBLIC_MEDIA_CDN_URL?.trim() ||
    process.env.NEXT_PUBLIC_LIVE_CDN_URL?.trim() ||
    "";
  if (!raw) return null;
  return raw.replace(/\/+$/, "");
}

function sha256Hex(data: Buffer | string): string {
  return createHash("sha256").update(data).digest("hex");
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return createHmac("sha256", key).update(data).digest();
}

function encodeR2Path(bucket: string, objectKey: string): string {
  const cleanKey = objectKey.replace(/^\/+/, "");
  const encodedKey = cleanKey
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");
  return `/${encodeURIComponent(bucket)}/${encodedKey}`;
}

function signR2Request(params: {
  config: R2Config;
  method: "GET" | "PUT" | "HEAD" | "DELETE";
  canonicalUri: string;
  bodyHash: string;
  extraHeaders?: Record<string, string>;
}): { url: string; headers: Record<string, string> } {
  const { config, method, canonicalUri, bodyHash, extraHeaders = {} } = params;
  const host = `${config.accountId}.r2.cloudflarestorage.com`;
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const region = "auto";
  const service = "s3";

  const headersLower: Record<string, string> = {
    host,
    "x-amz-content-sha256": bodyHash,
    "x-amz-date": amzDate,
  };
  for (const [k, v] of Object.entries(extraHeaders)) {
    headersLower[k.toLowerCase()] = v.trim();
  }

  const sortedKeys = Object.keys(headersLower).sort();
  const canonicalHeaders = sortedKeys
    .map((k) => `${k}:${headersLower[k]}\n`)
    .join("");
  const signedHeaders = sortedKeys.join(";");

  const canonicalRequest = [
    method,
    canonicalUri,
    "",
    canonicalHeaders,
    signedHeaders,
    bodyHash,
  ].join("\n");

  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join("\n");

  const kDate = hmacSha256(`AWS4${config.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  const kSigning = hmacSha256(kService, "aws4_request");
  const signature = hmacSha256(kSigning, stringToSign).toString("hex");

  const authorization =
    // i18n-exempt: HTTP AWS SigV4 Authorization header, never rendered.
    `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const outHeaders: Record<string, string> = {
    ...extraHeaders,
    "x-amz-content-sha256": bodyHash,
    "x-amz-date": amzDate,
    Authorization: authorization,
  };

  return {
    url: `https://${host}${canonicalUri}`,
    headers: outHeaders,
  };
}

/**
 * Uploads a JSON object to Cloudflare R2 (optionally gzip-compressed so CDN
 * serves ~3x smaller ticks while browsers decompress transparently).
 */
export async function putR2Json(
  objectKey: string,
  payload: unknown,
  options: { cacheControl: string; gzip?: boolean }
): Promise<boolean> {
  const config = getR2Config();
  if (!config) return false;

  try {
    const rawJson = JSON.stringify(payload);
    const bodyBuf =
      options.gzip !== false
        ? gzipSync(Buffer.from(rawJson, "utf8"), { level: 6 })
        : Buffer.from(rawJson, "utf8");
    const bodyHash = sha256Hex(bodyBuf);

    const extraHeaders: Record<string, string> = {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": options.cacheControl,
    };
    if (options.gzip !== false) {
      extraHeaders["Content-Encoding"] = "gzip";
    }

    const canonicalUri = encodeR2Path(config.bucket, objectKey);
    const signed = signR2Request({
      config,
      method: "PUT",
      canonicalUri,
      bodyHash,
      extraHeaders,
    });

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(signed.url, {
        method: "PUT",
        headers: signed.headers,
        body: new Uint8Array(bodyBuf),
        signal: controller.signal,
        cache: "no-store",
      });
      if (!res.ok) {
        console.error(`[r2-storage] PUT ${objectKey} failed (${res.status})`);
        return false;
      }
      return true;
    } finally {
      clearTimeout(timeout);
    }
  } catch (error) {
    console.error(`[r2-storage] PUT ${objectKey} error`, error);
    return false;
  }
}

/**
 * Reads a JSON object from Cloudflare R2 (via authenticated S3 endpoint).
 * Note: browsers read public ticks directly via `NEXT_PUBLIC_LIVE_CDN_URL`.
 */
export async function getR2Json<T>(objectKey: string): Promise<T | null> {
  const config = getR2Config();
  if (!config) return null;

  try {
    const emptyHash = sha256Hex("");
    const canonicalUri = encodeR2Path(config.bucket, objectKey);
    const signed = signR2Request({
      config,
      method: "GET",
      canonicalUri,
      bodyHash: emptyHash,
    });

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(signed.url, {
        method: "GET",
        headers: signed.headers,
        signal: controller.signal,
        cache: "no-store",
      });
      if (!res.ok) return null;
      return (await res.json()) as T;
    } finally {
      clearTimeout(timeout);
    }
  } catch {
    return null;
  }
}

/**
 * Uploads raw binary bytes (e.g. gzipped `DFC1` cohort snapshots) to Cloudflare R2.
 */
export async function putR2Binary(
  objectKey: string,
  body: Buffer,
  options: { contentType?: string; cacheControl?: string } = {}
): Promise<boolean> {
  const config = getR2Config();
  if (!config) return false;

  try {
    const bodyHash = sha256Hex(body);
    const extraHeaders: Record<string, string> = {
      "Content-Type": options.contentType ?? "application/octet-stream",
      "Cache-Control":
        options.cacheControl ?? "public, max-age=3600, s-maxage=3600",
    };

    const canonicalUri = encodeR2Path(config.bucket, objectKey);
    const signed = signR2Request({
      config,
      method: "PUT",
      canonicalUri,
      bodyHash,
      extraHeaders,
    });

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30_000);
    try {
      const res = await fetch(signed.url, {
        method: "PUT",
        headers: signed.headers,
        body: new Uint8Array(body),
        signal: controller.signal,
        cache: "no-store",
      });
      if (!res.ok) {
        console.error(`[r2-storage] PUT bin ${objectKey} failed (${res.status})`);
        return false;
      }
      return true;
    } finally {
      clearTimeout(timeout);
    }
  } catch (error) {
    console.error(`[r2-storage] PUT bin ${objectKey} error`, error);
    return false;
  }
}

/**
 * Downloads raw binary bytes (e.g. gzipped `DFC1` cohort snapshots) from Cloudflare R2.
 */
export async function getR2Binary(objectKey: string): Promise<Buffer | null> {
  const config = getR2Config();
  if (!config) return null;

  try {
    const emptyHash = sha256Hex("");
    const canonicalUri = encodeR2Path(config.bucket, objectKey);
    const signed = signR2Request({
      config,
      method: "GET",
      canonicalUri,
      bodyHash: emptyHash,
    });

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20_000);
    try {
      const res = await fetch(signed.url, {
        method: "GET",
        headers: signed.headers,
        signal: controller.signal,
        cache: "no-store",
      });
      if (!res.ok) return null;
      const arr = await res.arrayBuffer();
      return Buffer.from(arr);
    } finally {
      clearTimeout(timeout);
    }
  } catch {
    return null;
  }
}

/**
 * Lightweight zero-bandwidth existence check (`HEAD`) for an R2 object.
 */
export async function headR2Object(objectKey: string): Promise<boolean> {
  const config = getR2Config();
  if (!config) return false;

  try {
    const emptyHash = sha256Hex("");
    const canonicalUri = encodeR2Path(config.bucket, objectKey);
    const signed = signR2Request({
      config,
      method: "HEAD",
      canonicalUri,
      bodyHash: emptyHash,
    });

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);
    try {
      const res = await fetch(signed.url, {
        method: "HEAD",
        headers: signed.headers,
        signal: controller.signal,
        cache: "no-store",
      });
      return res.ok;
    } finally {
      clearTimeout(timeout);
    }
  } catch {
    return false;
  }
}

/**
 * Deletes an object from Cloudflare R2 (`DELETE`).
 */
export async function deleteR2Object(objectKey: string): Promise<boolean> {
  const config = getR2Config();
  if (!config) return false;

  try {
    const emptyHash = sha256Hex("");
    const canonicalUri = encodeR2Path(config.bucket, objectKey);
    const signed = signR2Request({
      config,
      method: "DELETE",
      canonicalUri,
      bodyHash: emptyHash,
    });

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(signed.url, {
        method: "DELETE",
        headers: signed.headers,
        signal: controller.signal,
        cache: "no-store",
      });
      return res.ok || res.status === 404;
    } finally {
      clearTimeout(timeout);
    }
  } catch (error) {
    console.error(`[r2-storage] DELETE ${objectKey} error`, error);
    return false;
  }
}

export const R2_KEYS = {
  liveTick: (gw: number) => `live/gw${gw}/tick.json`,
  popularTransfers: (gw: number) => `live/gw${gw}/popular-transfers.json`,
  gwQuirks: (gw: number) => `live/gw${gw}/gw-quirks.json`,
  gwQuirksIndex: () => `live/gw-quirks-index.json`,
  gwQuirksNoTransfersCache: () => `live/gw-quirks-notransfers-cache.json`,
  managerStatic: (gw: number, managerId: number) =>
    `m/gw${gw}/${managerId}.json`,
  cohortBinary: (gw: number) => `cohorts/gw${gw}/cohort-v1.bin`,
  media: (key: string) => `media/${key.replace(/^\/+/, "")}`,
} as const;
