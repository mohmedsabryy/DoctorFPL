import { readFile } from "node:fs/promises";
import path from "node:path";
import { loadEnvFile } from "./load-env";

loadEnvFile(".env");

import { prisma } from "../src/lib/prisma";
import {
  getPublicMediaCdnBaseUrl,
  isR2Configured,
  putR2Binary,
  R2_KEYS,
} from "../src/lib/r2-storage";

const IMMUTABLE_CACHE =
  "public, max-age=31536000, s-maxage=31536000, immutable";

function replaceAll(
  value: string | null,
  replacements: Map<string, string>
): string | null {
  if (!value) return value;
  let next = value;
  for (const [oldUrl, newUrl] of replacements.entries()) {
    if (next.includes(oldUrl)) {
      next = next.split(oldUrl).join(newUrl);
    }
  }
  return next;
}

async function loadMediaBytes(row: {
  key: string;
  url: string;
  data: Uint8Array | null;
}): Promise<Buffer | null> {
  if (row.data && row.data.length > 0) {
    return Buffer.from(row.data);
  }

  for (const root of [
    path.resolve(process.cwd(), ".local-uploads"),
    path.resolve(process.cwd(), "public", "uploads"),
  ]) {
    const candidate = path.resolve(root, row.key);
    if (!candidate.startsWith(root + path.sep)) continue;
    try {
      return await readFile(candidate);
    } catch {
      // Try next source
    }
  }

  if (/^https?:\/\//i.test(row.url)) {
    const res = await fetch(row.url, { cache: "no-store" });
    if (res.ok) {
      return Buffer.from(await res.arrayBuffer());
    }
    console.warn(`  [warn] Failed to download ${row.url}: HTTP ${res.status}`);
  }

  return null;
}

async function main(): Promise<void> {
  const apply = process.argv.includes("--apply");
  if (!isR2Configured()) {
    throw new Error("R2 credentials are not configured in .env");
  }
  const cdnBase = getPublicMediaCdnBaseUrl();
  if (!cdnBase) {
    throw new Error(
      "NEXT_PUBLIC_MEDIA_CDN_URL or NEXT_PUBLIC_LIVE_CDN_URL must be set"
    );
  }

  const rows = await prisma.media.findMany({
    select: {
      id: true,
      key: true,
      url: true,
      mimeType: true,
      sizeBytes: true,
      data: true,
    },
    orderBy: { createdAt: "asc" },
  });

  const pending = rows.filter(
    (r) => !r.url.startsWith(`${cdnBase}/media/`) || (r.data && r.data.length > 0)
  );

  console.log(
    `Found ${rows.length} Media rows total; ${pending.length} need migration to Cloudflare R2 (${cdnBase}).`
  );
  if (!apply) {
    for (const r of pending) {
      console.log(`  [dry-run] ${r.key} (${r.url}) -> ${cdnBase}/${R2_KEYS.media(r.key)}`);
    }
    console.log("Dry run complete. Re-run with --apply to migrate.");
    await prisma.$disconnect();
    return;
  }

  const urlMap = new Map<string, string>();
  let migrated = 0;
  let failed = 0;

  for (const row of pending) {
    const objectKey = R2_KEYS.media(row.key);
    const newUrl = `${cdnBase}/${objectKey}`;

    if (row.url !== newUrl) {
      const bytes = await loadMediaBytes(row);
      if (!bytes || bytes.length === 0) {
        console.error(`  [fail] No bytes available for ${row.key} (${row.url})`);
        failed++;
        continue;
      }

      const ok = await putR2Binary(objectKey, bytes, {
        contentType: row.mimeType || "image/webp",
        cacheControl: IMMUTABLE_CACHE,
      });
      if (!ok) {
        console.error(`  [fail] R2 PUT failed for ${objectKey}`);
        failed++;
        continue;
      }

      const verifyRes = await fetch(newUrl, { method: "HEAD", cache: "no-store" });
      if (!verifyRes.ok) {
        console.error(
          `  [fail] R2 public verify failed for ${newUrl}: HTTP ${verifyRes.status}`
        );
        failed++;
        continue;
      }

      urlMap.set(row.url, newUrl);
      if (row.url.startsWith("/api/media/")) {
        urlMap.set(`/uploads/${row.url.slice("/api/media/".length)}`, newUrl);
      }
    }

    await prisma.media.update({
      where: { id: row.id },
      data: { url: newUrl, data: null },
      select: { id: true },
    });
    migrated++;
    console.log(`  [ok] ${row.key} -> ${newUrl}`);
  }

  if (urlMap.size > 0) {
    const articles = await prisma.article.findMany({
      select: { id: true, coverImageUrl: true, bodyEn: true, bodyAr: true },
    });
    let updatedArticles = 0;
    for (const a of articles) {
      const nextCover = replaceAll(a.coverImageUrl, urlMap);
      const nextBodyEn = replaceAll(a.bodyEn, urlMap);
      const nextBodyAr = replaceAll(a.bodyAr, urlMap);
      if (
        nextCover !== a.coverImageUrl ||
        nextBodyEn !== a.bodyEn ||
        nextBodyAr !== a.bodyAr
      ) {
        await prisma.article.update({
          where: { id: a.id },
          data: {
            coverImageUrl: nextCover,
            bodyEn: nextBodyEn,
            bodyAr: nextBodyAr,
          },
          select: { id: true },
        });
        updatedArticles++;
      }
    }

    const press = await prisma.pressConference.findMany({
      select: { id: true, coverImageUrl: true, bodyEn: true, bodyAr: true },
    });
    let updatedPress = 0;
    for (const p of press) {
      const nextCover = replaceAll(p.coverImageUrl, urlMap);
      const nextBodyEn = replaceAll(p.bodyEn, urlMap);
      const nextBodyAr = replaceAll(p.bodyAr, urlMap);
      if (
        nextCover !== p.coverImageUrl ||
        nextBodyEn !== p.bodyEn ||
        nextBodyAr !== p.bodyAr
      ) {
        await prisma.pressConference.update({
          where: { id: p.id },
          data: {
            coverImageUrl: nextCover,
            bodyEn: nextBodyEn,
            bodyAr: nextBodyAr,
          },
          select: { id: true },
        });
        updatedPress++;
      }
    }

    const leaks = await prisma.leak.findMany({
      select: { id: true, bodyEn: true, bodyAr: true },
    });
    let updatedLeaks = 0;
    for (const l of leaks) {
      const nextBodyEn = replaceAll(l.bodyEn, urlMap);
      const nextBodyAr = replaceAll(l.bodyAr, urlMap);
      if (nextBodyEn !== l.bodyEn || nextBodyAr !== l.bodyAr) {
        await prisma.leak.update({
          where: { id: l.id },
          data: { bodyEn: nextBodyEn, bodyAr: nextBodyAr },
          select: { id: true },
        });
        updatedLeaks++;
      }
    }

    const experts = await prisma.expert.findMany({
      select: { id: true, photoUrl: true },
    });
    let updatedExperts = 0;
    for (const e of experts) {
      const nextPhoto = replaceAll(e.photoUrl, urlMap);
      if (nextPhoto !== e.photoUrl) {
        await prisma.expert.update({
          where: { id: e.id },
          data: { photoUrl: nextPhoto },
          select: { id: true },
        });
        updatedExperts++;
      }
    }

    console.log(
      `Rewrote references: articles=${updatedArticles}, press=${updatedPress}, leaks=${updatedLeaks}, experts=${updatedExperts}`
    );
  }

  console.log(`Migration finished: migrated=${migrated}, failed=${failed}`);
  await prisma.$disconnect();
  if (failed > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
