import fs from "node:fs";
import path from "node:path";
import type { NextRequest } from "next/server";
import { ImageResponse } from "next/og";
import { LION_CROWN_D, LION_HEX_BODY_D } from "@/components/brand-icons";
import type { Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { prepareArabicForSatori } from "@/lib/arabic-satori";
import { getBrandColor, hexWithAlpha } from "@/server/brand-tokens";

export const runtime = "nodejs";

// i18n-exempt: Satori/CSS font family identifier, never rendered as user text.
const OG_FONT_FAMILY = "IBM Plex Sans Arabic";

let cachedFonts: Array<{
  name: string;
  data: ArrayBuffer;
  weight: 500 | 700;
  style: "normal";
}> | null = null;

function loadFonts() {
  if (cachedFonts) return cachedFonts;
  const list: Array<{
    name: string;
    data: ArrayBuffer;
    weight: 500 | 700;
    style: "normal";
  }> = [];
  for (const weight of [500, 700] as const) {
    const fontPath = path.join(
      process.cwd(),
      "public",
      "fonts",
      `ibm-plex-arabic-${weight}.ttf`
    );
    if (fs.existsSync(fontPath)) {
      const buf = fs.readFileSync(fontPath);
      list.push({
        name: OG_FONT_FAMILY,
        data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
        weight,
        style: "normal",
      });
    }
  }
  cachedFonts = list;
  return list;
}

function shapeText(text: string, isAr: boolean): string {
  return isAr ? prepareArabicForSatori(text) : text;
}

export async function GET(request: NextRequest) {
  const rawLocale = request.nextUrl.searchParams.get("locale");
  const locale: Locale = rawLocale === "en" ? "en" : "ar";
  const isAr = locale === "ar";
  const dict = getDictionary(locale);
  const og = dict.metadata.og;

  const navyDeep = getBrandColor("--color-navy-deep");
  const navy = getBrandColor("--color-navy");
  const navyLight = getBrandColor("--color-navy-light");
  const pitch = getBrandColor("--color-pitch");
  const skyBright = getBrandColor("--color-sky-bright");
  const gold = getBrandColor("--color-gold");
  const white = getBrandColor("--color-white");

  const pills = [og.pillLive, og.pillPlanner, og.pillAsk, og.pillPrices];
  const fonts = loadFonts();

  return new ImageResponse(
    (
      <div
        style={{
          width: 1200,
          height: 630,
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          position: "relative",
          overflow: "hidden",
          background: `linear-gradient(135deg, ${navyDeep} 0%, ${navy} 55%, ${navyLight} 100%)`,
          color: white,
          fontFamily: OG_FONT_FAMILY,
          paddingTop: 52,
          paddingBottom: 48,
          paddingLeft: 64,
          paddingRight: 64,
        }}
      >
        {/* Top Broadcast Accent Strip */}
        <div
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            height: 8,
            background: `linear-gradient(90deg, ${pitch} 0%, ${skyBright} 55%, ${gold} 100%)`,
            display: "flex",
          }}
        />

        {/* Subtle Pitch Vector Geometry */}
        <svg
          width="1200"
          height="630"
          viewBox="0 0 1200 630"
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            opacity: 0.12,
          }}
        >
          <line
            x1="600"
            y1="0"
            x2="600"
            y2="630"
            stroke={white}
            strokeWidth="2"
          />
          <circle
            cx="600"
            cy="315"
            r="140"
            fill="none"
            stroke={white}
            strokeWidth="2"
          />
          <rect
            x="0"
            y="140"
            width="175"
            height="350"
            fill="none"
            stroke={white}
            strokeWidth="2"
          />
          <rect
            x="1025"
            y="140"
            width="175"
            height="350"
            fill="none"
            stroke={white}
            strokeWidth="2"
          />
        </svg>

        {/* Header Row: Lion Emblem + Brand Name + Badge */}
        <div
          style={{
            display: "flex",
            flexDirection: isAr ? "row-reverse" : "row",
            alignItems: "center",
            justifyContent: "space-between",
            width: "100%",
          }}
        >
          <div
            style={{
              display: "flex",
              flexDirection: "row",
              alignItems: "center",
              gap: 18,
            }}
          >
            <div
              style={{
                width: 72,
                height: 72,
                borderRadius: 18,
                backgroundColor: hexWithAlpha(pitch, 0.14),
                border: `2px solid ${hexWithAlpha(pitch, 0.45)}`,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <svg width="46" height="46" viewBox="0 0 64 64">
                <path d={LION_HEX_BODY_D} fill={pitch} />
                <path d={LION_CROWN_D} fill={gold} />
              </svg>
            </div>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
              }}
            >
              <div
                style={{
                  fontSize: 40,
                  fontWeight: 700,
                  letterSpacing: -0.5,
                  color: white,
                  display: "flex",
                }}
              >
                {dict.common.siteName}
              </div>
              <div
                style={{
                  fontSize: 20,
                  fontWeight: 500,
                  color: pitch,
                  display: "flex",
                }}
              >
                {dict.live.domainBrand}
              </div>
            </div>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              borderRadius: 999,
              border: `1.5px solid ${hexWithAlpha(skyBright, 0.45)}`,
              backgroundColor: hexWithAlpha(skyBright, 0.14),
              paddingTop: 10,
              paddingBottom: 10,
              paddingLeft: 22,
              paddingRight: 22,
              fontSize: 20,
              fontWeight: 700,
              color: skyBright,
            }}
          >
            {shapeText(og.badge, isAr)}
          </div>
        </div>

        {/* Main Center Message */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: isAr ? "flex-end" : "flex-start",
            gap: 18,
            width: "100%",
          }}
        >
          <div
            style={{
              fontSize: isAr ? 54 : 52,
              fontWeight: 700,
              lineHeight: 1.2,
              color: white,
              textAlign: isAr ? "right" : "left",
              display: "flex",
            }}
          >
            {shapeText(og.headline, isAr)}
          </div>
          <div
            style={{
              fontSize: 26,
              fontWeight: 500,
              lineHeight: 1.45,
              color: hexWithAlpha(white, 0.82),
              textAlign: isAr ? "right" : "left",
              maxWidth: 960,
              display: "flex",
            }}
          >
            {shapeText(og.subline, isAr)}
          </div>
        </div>

        {/* Footer Feature Pills + Domain */}
        <div
          style={{
            display: "flex",
            flexDirection: isAr ? "row-reverse" : "row",
            alignItems: "center",
            justifyContent: "space-between",
            width: "100%",
            borderTop: `1.5px solid ${hexWithAlpha(white, 0.14)}`,
            paddingTop: 26,
          }}
        >
          <div
            style={{
              display: "flex",
              flexDirection: isAr ? "row-reverse" : "row",
              alignItems: "center",
              gap: 14,
            }}
          >
            {pills.map((label, idx) => (
              <div
                key={idx}
                style={{
                  display: "flex",
                  alignItems: "center",
                  borderRadius: 14,
                  border: `1.5px solid ${
                    idx === 0
                      ? hexWithAlpha(pitch, 0.55)
                      : hexWithAlpha(white, 0.18)
                  }`,
                  backgroundColor:
                    idx === 0
                      ? hexWithAlpha(pitch, 0.16)
                      : hexWithAlpha(white, 0.08),
                  paddingTop: 10,
                  paddingBottom: 10,
                  paddingLeft: 18,
                  paddingRight: 18,
                  fontSize: 21,
                  fontWeight: 700,
                  color: idx === 0 ? pitch : white,
                }}
              >
                {shapeText(label, isAr)}
              </div>
            ))}
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              borderRadius: 12,
              backgroundColor: pitch,
              color: navyDeep,
              paddingTop: 10,
              paddingBottom: 10,
              paddingLeft: 20,
              paddingRight: 20,
              fontSize: 22,
              fontWeight: 700,
            }}
          >
            {dict.live.domainBrand}
          </div>
        </div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
      fonts,
      headers: {
        "cache-control":
          "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400",
      },
    }
  );
}
