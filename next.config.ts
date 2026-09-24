import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "resources.premierleague.com",
        pathname: "/premierleague*/photos/players/**",
      },
      {
        // Country flags for the FPL Manager ID confirmation dialog. Served
        // unoptimized (40px PNGs), so this allowlists the host without routing
        // tiny images through the image optimizer.
        protocol: "https",
        hostname: "flagcdn.com",
        pathname: "/w40/**",
      },
    ],
  },
};

export default nextConfig;
