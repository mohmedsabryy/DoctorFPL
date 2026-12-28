import "server-only";

import { randomBytes } from "node:crypto";
import { MemoryLruCache } from "@/lib/memory-cache";
import { prisma } from "@/lib/prisma";
import { resolvePublicSiteBaseUrl } from "@/lib/telegram-formatters";

export type ShareCardDto = {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  imageUrl: string;
  targetUrl: string;
  clicks: number;
  createdAt: string;
  updatedAt: string;
};

const shareCardBySlugL1 = new MemoryLruCache<ShareCardDto | null>(
  "share-cards:by-slug:v1",
  200
);

const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,46}[a-z0-9]$|^[a-z0-9]{2,48}$/;

export function normalizeShareSlug(raw: string | null | undefined): string {
  const cleaned = (raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);

  if (cleaned.length >= 2 && SLUG_RE.test(cleaned)) {
    return cleaned;
  }
  return randomBytes(3).toString("hex");
}

export function validateShareTargetUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1000) return null;

  // Relative internal path (`/ar/live`, `/ar/planner`, `/en/news/...`)
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function validateShareImageUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1000) return null;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function toAbsoluteShareUrl(pathOrUrl: string): string {
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  const base = resolvePublicSiteBaseUrl().replace(/\/+$/, "");
  const rel = pathOrUrl.startsWith("/") ? pathOrUrl : `/${pathOrUrl}`;
  return `${base}${rel}`;
}

function mapRow(row: {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  imageUrl: string;
  targetUrl: string;
  clicks: number;
  createdAt: Date;
  updatedAt: Date;
}): ShareCardDto {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    description: row.description,
    imageUrl: row.imageUrl,
    targetUrl: row.targetUrl,
    clicks: row.clicks,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function getShareCardBySlug(
  slug: string
): Promise<ShareCardDto | null> {
  const normalized = slug.trim().toLowerCase();
  if (!normalized) return null;

  const hit = shareCardBySlugL1.get(normalized);
  if (hit !== undefined) return hit;

  const row = await prisma.shareCard.findUnique({
    where: { slug: normalized },
  });
  const dto = row ? mapRow(row) : null;
  shareCardBySlugL1.set(normalized, dto, 30_000);
  return dto;
}

export async function listShareCards(limit = 60): Promise<ShareCardDto[]> {
  const rows = await prisma.shareCard.findMany({
    orderBy: { createdAt: "desc" },
    take: limit,
  });
  return rows.map(mapRow);
}

async function resolveUniqueShareSlug(
  desired: string,
  excludeId?: string | null
): Promise<string> {
  let candidate = desired;
  let suffix = 2;
  while (true) {
    const existing = await prisma.shareCard.findUnique({
      where: { slug: candidate },
      select: { id: true },
    });
    if (!existing || existing.id === excludeId) return candidate;
    candidate = `${desired.slice(0, 42)}-${suffix}`;
    suffix += 1;
  }
}

export async function upsertShareCard(input: {
  id?: string | null;
  slug?: string | null;
  title: string;
  description?: string | null;
  imageUrl: string;
  targetUrl: string;
  createdById?: string | null;
}): Promise<ShareCardDto> {
  const desiredSlug = normalizeShareSlug(input.slug);
  const slug = await resolveUniqueShareSlug(desiredSlug, input.id);

  if (input.id) {
    const prev = await prisma.shareCard.findUnique({
      where: { id: input.id },
      select: { slug: true },
    });
    const updated = await prisma.shareCard.update({
      where: { id: input.id },
      data: {
        slug,
        title: input.title.trim().slice(0, 140),
        description: input.description?.trim().slice(0, 240) || null,
        imageUrl: input.imageUrl,
        targetUrl: input.targetUrl,
      },
    });
    if (prev?.slug) shareCardBySlugL1.delete(prev.slug);
    const dto = mapRow(updated);
    shareCardBySlugL1.set(dto.slug, dto, 30_000);
    return dto;
  }

  const created = await prisma.shareCard.create({
    data: {
      slug,
      title: input.title.trim().slice(0, 140),
      description: input.description?.trim().slice(0, 240) || null,
      imageUrl: input.imageUrl,
      targetUrl: input.targetUrl,
      createdById: input.createdById ?? null,
    },
  });
  const dto = mapRow(created);
  shareCardBySlugL1.set(dto.slug, dto, 30_000);
  return dto;
}

export async function deleteShareCard(id: string): Promise<boolean> {
  const existing = await prisma.shareCard.findUnique({
    where: { id },
    select: { slug: true },
  });
  if (!existing) return false;
  await prisma.shareCard.delete({ where: { id } });
  shareCardBySlugL1.delete(existing.slug);
  return true;
}

export async function incrementShareCardClicks(id: string): Promise<void> {
  try {
    await prisma.shareCard.update({
      where: { id },
      data: { clicks: { increment: 1 } },
      select: { id: true },
    });
  } catch {
    // Non-fatal analytics increment
  }
}
