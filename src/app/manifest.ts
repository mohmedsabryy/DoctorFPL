import type { MetadataRoute } from "next";
import { getDictionary } from "@/i18n/dictionaries";
import { getBrandColor } from "@/server/brand-tokens";

export default function manifest(): MetadataRoute.Manifest {
  const ar = getDictionary("ar");

  return {
    name: ar.metadata.title,
    short_name: ar.common.siteName,
    description: ar.metadata.description,
    start_url: "/ar",
    display: "standalone",
    background_color: getBrandColor("--color-navy-deep"),
    theme_color: getBrandColor("--color-navy-deep"),
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
    ],
  };
}
