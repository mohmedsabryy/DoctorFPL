import type { MetadataRoute } from "next";
import { getDictionary } from "@/i18n/dictionaries";
import { getBrandColor } from "@/server/brand-tokens";

export default function manifest(): MetadataRoute.Manifest {
  const ar = getDictionary("ar");

  return {
    name: ar.metadata.title,
    short_name: ar.metadata.siteName,
    description: ar.metadata.description,
    start_url: "/ar",
    display: "standalone",
    background_color: getBrandColor("--color-navy-deep"),
    theme_color: getBrandColor("--color-navy-deep"),
    icons: [
      {
        src: "/icon-48.png",
        sizes: "48x48",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icon-96.png",
        sizes: "96x96",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "maskable",
      },
      {
        src: "/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
    ],
  };
}
