import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Barlow_Condensed, Inter } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import "./globals.css";

const barlowCondensed = Barlow_Condensed({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-barlow-condensed",
  display: "swap",
});

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

/**
 * Absolute URLs (OG images, canonical links) resolve against this. It must be
 * set in production — `NEXT_PUBLIC_APP_URL` on Vercel — or social previews will
 * point at localhost. The fallback keeps local development correct.
 */
const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(appUrl),
  title: "DoctorFPL",
  description:
    "FPL fixtures, stats, leaks, expert picks and a full team planner — in English and Arabic.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // White, matching the header. Navy here would tint the browser chrome for
  // every visitor, including on the pages that are not navy.
  themeColor: "#FFFFFF",
  colorScheme: "light",
  // Deliberately NOT setting viewport-fit=cover: the layout stays inside the
  // iOS safe area, which is why the footer needs no env(safe-area-inset-*).
  // Add it — and the inset — together, when a full-bleed layout needs it.
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${barlowCondensed.variable} ${inter.variable}`}>
      <body className="flex min-h-dvh flex-col">
        {children}
        {/* Mounted once at the root so both route groups share one toast host,
            and so it survives the /[locale] move without being duplicated. */}
        <Toaster />
      </body>
    </html>
  );
}
