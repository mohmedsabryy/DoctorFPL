import type { MetadataRoute } from "next";
import { LOCALES, localePath } from "@/i18n/config";
import {
  EXCLUSIVE_CATEGORIES,
  slugFromCategory,
} from "@/lib/exclusive-teams-types";
import { prisma } from "@/lib/prisma";
import { resolvePublicSiteBaseUrl } from "@/lib/telegram-formatters";

export const revalidate = 3600;

type StaticRouteSpec = {
  path: string;
  changeFrequency: MetadataRoute.Sitemap[number]["changeFrequency"];
  priority: number;
};

const STATIC_ROUTES: readonly StaticRouteSpec[] = [
  { path: "/", changeFrequency: "hourly", priority: 1.0 },
  { path: "/live", changeFrequency: "hourly", priority: 0.95 },
  { path: "/planner", changeFrequency: "daily", priority: 0.95 },
  { path: "/ask", changeFrequency: "daily", priority: 0.9 },
  { path: "/players", changeFrequency: "hourly", priority: 0.9 },
  { path: "/fixtures", changeFrequency: "hourly", priority: 0.9 },
  { path: "/price-changes", changeFrequency: "hourly", priority: 0.9 },
  { path: "/fdr", changeFrequency: "daily", priority: 0.85 },
  { path: "/expected-data", changeFrequency: "hourly", priority: 0.9 },
  { path: "/injuries", changeFrequency: "hourly", priority: 0.85 },
  { path: "/news", changeFrequency: "hourly", priority: 0.85 },
  { path: "/press-conferences", changeFrequency: "daily", priority: 0.8 },
  { path: "/lineups", changeFrequency: "daily", priority: 0.85 },
  { path: "/dream-team", changeFrequency: "daily", priority: 0.8 },
  { path: "/gw-quirks", changeFrequency: "daily", priority: 0.85 },
  { path: "/exclusive-teams", changeFrequency: "daily", priority: 0.85 },
  { path: "/studio", changeFrequency: "weekly", priority: 0.7 },
  { path: "/about", changeFrequency: "monthly", priority: 0.5 },
  { path: "/contact", changeFrequency: "monthly", priority: 0.5 },
  { path: "/privacy", changeFrequency: "yearly", priority: 0.3 },
  { path: "/terms", changeFrequency: "yearly", priority: 0.3 },
];

function buildAlternates(baseUrl: string, routePath: string) {
  const languages: Record<string, string> = {};
  for (const loc of LOCALES) {
    languages[loc] = `${baseUrl}${localePath(loc, routePath)}`;
  }
  languages["x-default"] = `${baseUrl}${localePath("en", routePath)}`;
  return { languages };
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = resolvePublicSiteBaseUrl();
  const now = new Date();
  const entries: MetadataRoute.Sitemap = [];

  for (const spec of STATIC_ROUTES) {
    const alternates = buildAlternates(baseUrl, spec.path);
    for (const loc of LOCALES) {
      entries.push({
        url: `${baseUrl}${localePath(loc, spec.path)}`,
        lastModified: now,
        changeFrequency: spec.changeFrequency,
        priority: spec.priority,
        alternates,
      });
    }
  }

  for (const cat of EXCLUSIVE_CATEGORIES) {
    const routePath = `/exclusive-teams/${cat.slug}`;
    const alternates = buildAlternates(baseUrl, routePath);
    for (const loc of LOCALES) {
      entries.push({
        url: `${baseUrl}${localePath(loc, routePath)}`,
        lastModified: now,
        changeFrequency: "daily",
        priority: 0.8,
        alternates,
      });
    }
  }

  try {
    const [articles, stars] = await Promise.all([
      prisma.article.findMany({
        where: {
          status: "PUBLISHED",
          OR: [{ publishedAt: null }, { publishedAt: { lte: now } }],
        },
        select: {
          slug: true,
          updatedAt: true,
          publishedAt: true,
        },
        orderBy: { publishedAt: "desc" },
        take: 1000,
      }),
      prisma.exclusiveStar.findMany({
        where: { active: true },
        select: {
          slug: true,
          category: true,
          updatedAt: true,
        },
        orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
        take: 500,
      }),
    ]);

    for (const article of articles) {
      const routePath = `/news/${article.slug}`;
      const alternates = buildAlternates(baseUrl, routePath);
      const lastModified = article.updatedAt ?? article.publishedAt ?? now;
      for (const loc of LOCALES) {
        entries.push({
          url: `${baseUrl}${localePath(loc, routePath)}`,
          lastModified,
          changeFrequency: "weekly",
          priority: 0.75,
          alternates,
        });
      }
    }

    for (const star of stars) {
      const categorySlug = slugFromCategory(star.category);
      const routePath = `/exclusive-teams/${categorySlug}/${star.slug}`;
      const alternates = buildAlternates(baseUrl, routePath);
      for (const loc of LOCALES) {
        entries.push({
          url: `${baseUrl}${localePath(loc, routePath)}`,
          lastModified: star.updatedAt,
          changeFrequency: "weekly",
          priority: 0.7,
          alternates,
        });
      }
    }
  } catch (error) {
    console.error("[sitemap] Failed to load dynamic database routes:", error);
  }

  return entries;
}
