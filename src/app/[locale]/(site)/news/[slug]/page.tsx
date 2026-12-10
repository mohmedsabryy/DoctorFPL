import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Container } from "@/components/container";
import { ArticleReaderCard } from "@/components/news/article-reader-card";
import { DEFAULT_LOCALE, isLocale } from "@/i18n/config";
import { alternatesFor } from "@/i18n/metadata";
import {
  getPublicEditorialBySlug,
  hydrateEditorialHtmlPair,
} from "@/server/services/content";

export const revalidate = 60;

type PageProps = {
  params: Promise<{ locale: string; slug: string }>;
};

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { locale: raw, slug } = await params;
  const locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  const data = await getPublicEditorialBySlug(decodeURIComponent(slug));
  if (!data) return {};

  const { post } = data;
  const title =
    locale === "ar"
      ? post.titleAr ||
        post.shortTextAr?.slice(0, 70) ||
        post.titleEn ||
        post.shortTextEn?.slice(0, 70) ||
        post.slug
      : post.titleEn ||
        post.shortTextEn?.slice(0, 70) ||
        post.titleAr ||
        post.shortTextAr?.slice(0, 70) ||
        post.slug;
  const description =
    locale === "ar"
      ? post.excerptAr || post.excerptEn || ""
      : post.excerptEn || post.excerptAr || "";

  return {
    title: `${title} — DoctorFPL`,
    description,
    alternates: alternatesFor(`/news/${post.slug}`, locale),
    openGraph: {
      title,
      description,
      type: "article",
      publishedTime: post.publishedAt ?? undefined,
      modifiedTime: post.updatedAt,
      images: post.heroImageUrl ? [{ url: post.heroImageUrl }] : undefined,
    },
    twitter: {
      card: post.heroImageUrl ? "summary_large_image" : "summary",
      title,
      description,
      images: post.heroImageUrl ? [post.heroImageUrl] : undefined,
    },
  };
}

export default async function NewsDetailPage({ params }: PageProps) {
  const { locale: raw, slug } = await params;
  if (!isLocale(raw)) notFound();
  const locale = raw;

  const data = await getPublicEditorialBySlug(decodeURIComponent(slug));
  if (!data) notFound();

  const { post, related } = data;
  const { safeBodyAr, safeBodyEn } = await hydrateEditorialHtmlPair(
    post.bodyAr,
    post.bodyEn
  );

  const metaTitle =
    locale === "ar"
      ? post.titleAr ||
        post.shortTextAr?.slice(0, 70) ||
        post.titleEn ||
        post.shortTextEn?.slice(0, 70) ||
        ""
      : post.titleEn ||
        post.shortTextEn?.slice(0, 70) ||
        post.titleAr ||
        post.shortTextAr?.slice(0, 70) ||
        "";

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "NewsArticle",
    headline: metaTitle,
    datePublished: post.publishedAt ?? post.updatedAt,
    dateModified: post.updatedAt,
    author: {
      "@type": "Organization",
      name: "DoctorFPL",
    },
    image: post.heroImageUrl ? [post.heroImageUrl] : undefined,
  };

  return (
    <div className="bg-canvas py-4 sm:py-7 md:py-8">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      <Container className="max-w-6xl px-3 sm:px-6">
        <ArticleReaderCard
          locale={locale}
          post={post}
          safeBodyAr={safeBodyAr}
          safeBodyEn={safeBodyEn}
          related={related}
        />
      </Container>
    </div>
  );
}
