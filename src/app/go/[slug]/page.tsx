import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { after } from "next/server";
import { getDictionary } from "@/i18n/dictionaries";
import {
  getShareCardBySlug,
  incrementShareCardClicks,
  toAbsoluteShareUrl,
} from "@/server/services/share-cards";

export const dynamic = "force-dynamic";

const SOCIAL_CRAWLER_RE =
  /Twitterbot|facebookexternalhit|Facebot|WhatsApp|TelegramBot|Discordbot|Slackbot|LinkedInBot|Pinterest|Applebot|Googlebot|Embedly|vkShare|SkypeUriPreview|Snapchat|bingbot|MetaInspector/i;

type PageProps = {
  params: Promise<{ slug: string }>;
};

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const card = await getShareCardBySlug(decodeURIComponent(slug));
  if (!card) return {};

  const absImage = toAbsoluteShareUrl(card.imageUrl);
  const absUrl = toAbsoluteShareUrl(`/go/${card.slug}`);
  const desc = card.description || card.title;

  return {
    title: card.title,
    description: desc,
    robots: { index: false, follow: false },
    openGraph: {
      type: "website",
      url: absUrl,
      siteName: "DoctorFPL",
      title: card.title,
      description: desc,
      images: [
        {
          url: absImage,
          width: 1200,
          height: 630,
          alt: card.title,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: card.title,
      description: desc,
      images: [absImage],
    },
  };
}

export default async function GoShareCardPage({ params }: PageProps) {
  const { slug } = await params;
  const card = await getShareCardBySlug(decodeURIComponent(slug));
  if (!card) notFound();

  const reqHeaders = await headers();
  const ua = reqHeaders.get("user-agent") ?? "";
  const isCrawler = SOCIAL_CRAWLER_RE.test(ua);

  // Real human visitors redirect immediately with HTTP 307 while click count
  // updates asynchronously off the critical path. Social bots receive HTTP 200
  // with the custom OpenGraph / X Summary Large Image meta tags intact.
  if (!isCrawler) {
    after(async () => {
      await incrementShareCardClicks(card.id);
    });
    redirect(card.targetUrl);
  }

  const copy = getDictionary("ar").admin.shareCards;

  return (
    <main className="flex flex-1 items-center justify-center p-6 text-center">
      <div className="max-w-md space-y-3 rounded-2xl border border-border bg-white p-6 shadow-xs">
        <h1 className="font-heading text-lg font-extrabold text-navy">
          {card.title}
        </h1>
        {card.description ? (
          <p className="text-sm text-muted-foreground">{card.description}</p>
        ) : null}
        <a
          href={card.targetUrl}
          className="inline-flex h-10 items-center justify-center rounded-xl bg-navy px-4 text-sm font-bold text-white"
        >
          {copy.crawlerFallbackCta}
        </a>
      </div>
    </main>
  );
}
