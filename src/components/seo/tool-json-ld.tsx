import type { Locale } from "@/i18n/config";
import {
  buildToolPageStructuredData,
  serializeJsonLd,
} from "@/lib/seo-schema";
import { resolvePublicSiteBaseUrl } from "@/lib/telegram-formatters";

/**
 * Lightweight server-only JSON-LD script injecting `WebApplication` +
 * `BreadcrumbList` structured data for flagship public FPL tool pages.
 */
export function ToolJsonLd({
  locale,
  path,
  name,
  description,
  breadcrumbName,
}: {
  locale: Locale;
  path: string;
  name: string;
  description: string;
  breadcrumbName: string;
}) {
  const jsonLd = serializeJsonLd(
    buildToolPageStructuredData({
      locale,
      baseUrl: resolvePublicSiteBaseUrl(),
      path,
      name,
      description,
      breadcrumbName,
    })
  );

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: jsonLd }}
    />
  );
}
