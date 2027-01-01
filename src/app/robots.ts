import type { MetadataRoute } from "next";
import { resolvePublicSiteBaseUrl } from "@/lib/telegram-formatters";

export default function robots(): MetadataRoute.Robots {
  const baseUrl = resolvePublicSiteBaseUrl();

  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/r2/", "/api/og", "/api/media/", "/api/social/"],
        disallow: [
          "/api/",
          "/m/",
          "/ar/admin",
          "/en/admin",
          "/ar/design",
          "/en/design",
          "/ar/profile",
          "/en/profile",
          "/ar/signin",
          "/en/signin",
          "/ar/signup",
          "/en/signup",
          "/ar/forgot-password",
          "/en/forgot-password",
          "/ar/reset-password",
          "/en/reset-password",
          "/ar/auth-error",
          "/en/auth-error",
        ],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
    host: baseUrl,
  };
}
