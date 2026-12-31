import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

export default function nextConfig(phase: string): NextConfig {
  return {
    // Isolate `next dev` artifacts from `next build` so running a production
    // build never wipes the active dev server's route manifest (which caused
    // intermittent 404s on SSG routes like /forgot-password on localhost).
    distDir: phase === PHASE_DEVELOPMENT_SERVER ? ".next-dev" : ".next",
    reactStrictMode: true,
    poweredByHeader: false,
    serverExternalPackages: ["highs", "sharp"],
    experimental: {
      optimizePackageImports: ["lucide-react", "radix-ui"],
      serverActions: {
        bodySizeLimit: "8mb",
      },
    },
    outputFileTracingIncludes: {
      "/api/planner/optimize": ["./node_modules/highs/build/**/*"],
      "/api/ask/guided": ["./node_modules/highs/build/**/*"],
      "/api/ask/chat": ["./node_modules/highs/build/**/*"],
      "/api/og": [
        "./public/fonts/**/*",
        "./src/app/globals.css",
      ],
      "/api/social/price-card": [
        "./public/fonts/**/*",
        "./src/app/globals.css",
      ],
      "/api/cron/price-changes": [
        "./public/fonts/**/*",
        "./src/app/globals.css",
      ],
      "/api/cron/bootstrap": [
        "./public/fonts/**/*",
        "./src/app/globals.css",
      ],
    },
    images: {
      // Premier League player cutouts and badges are already pre-sized on the
      // official CDN, and local assets under `public/images/` are already
      // optimized WebP/PNG. Serving them unoptimized avoids redundant server
      // CPU/RAM work on VPS and eliminates Vercel Image Optimization limits.
      unoptimized: true,
      remotePatterns: [
        {
          protocol: "https",
          hostname: "resources.premierleague.com",
          pathname: "/premierleague*/photos/players/**",
        },
        {
          protocol: "https",
          hostname: "resources.premierleague.com",
          pathname: "/premierleague*/badges/**",
        },
        {
          // Country flags for the FPL Manager ID confirmation dialog and share card.
          protocol: "https",
          hostname: "flagcdn.com",
          pathname: "/w40/**",
        },
        {
          protocol: "https",
          hostname: "flagcdn.com",
          pathname: "/w80/**",
        },
        {
          protocol: "https",
          hostname: "*.public.blob.vercel-storage.com",
          pathname: "/**",
        },
        {
          protocol: "https",
          hostname: "*.r2.dev",
          pathname: "/**",
        },
        {
          protocol: "https",
          hostname: "cdn.doctorfpl.com",
          pathname: "/**",
        },
        {
          protocol: "https",
          hostname: "doctorfpl.com",
          pathname: "/r2/**",
        },
      ],
    },
  };
}
