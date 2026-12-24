import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Container } from "@/components/container";
import { ArticleReaderCard } from "@/components/news/article-reader-card";
import { DEFAULT_LOCALE, isLocale, localePath } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { alternatesFor } from "@/i18n/metadata";
import { serializeJsonLd } from "@/lib/seo-schema";
import { resolvePublicSiteBaseUrl } from "@/lib/telegram-formatters";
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

  const dictionary = getDictionary(locale);
  const origin = resolvePublicSiteBaseUrl().replace(/\/+$/, "");
  const canonicalUrl = `${origin}${localePath(locale, `/news/${post.slug}`)}`;
  const fallbackImage = `${origin}/api/og?locale=${locale}`;

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "NewsArticle",
    headline: metaTitle,
    mainEntityOfPage: canonicalUrl,
    datePublished: post.publishedAt ?? post.updatedAt,
    dateModified: post.updatedAt,
    inLanguage: locale === "ar" ? "ar" : "en",
    author: {
      "@type": "Organization",
      "@id": `${origin}/#organization`,
      name: dictionary.metadata.siteName,
      url: `${origin}/`,
    },
    publisher: {
      "@type": "Organization",
      "@id": `${origin}/#organization`,
      name: dictionary.metadata.siteName,
      logo: {
        "@type": "ImageObject",
        url: `${origin}/icon-512.png`,
        width: 512,
        height: 512,
      },
    },
    image: [post.heroImageUrl || fallbackImage],
  };

  return (
    <div className="bg-canvas py-4 sm:py-7 md:py-8">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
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
