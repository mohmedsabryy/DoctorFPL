import fs from "node:fs";
import path from "node:path";
import React from "react";
import { ImageResponse } from "next/og";
import { LION_CROWN_D, LION_HEX_BODY_D } from "@/components/brand-icons";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { prepareArabicForSatori } from "@/lib/arabic-satori";
import {
  formatDoctorNoteFixtureLabel,
  type DoctorNoteCardData,
  type DoctorNoteNextFixture,
  type DoctorNoteTone,
} from "@/lib/doctor-notes";
import { getPlayerImage } from "@/lib/player-image";
import { getTeamBadge } from "@/lib/team-badge";

// i18n-exempt: Satori/CSS font family identifier, never rendered as user text.
const CARD_FONT_FAMILY = "IBM Plex Sans Arabic";

type NotePalette = {
  navyDeep: string;
  navy: string;
  navyLight: string;
  pitch: string;
  pitchStrong: string;
  skyBright: string;
  gold: string;
  alertRed: string;
  white: string;
  slate500: string;
  turfA: string;
  turfB: string;
  dugout: string;
  fdr1: string;
  fdr2: string;
  fdr3: string;
  fdr4: string;
  fdr5: string;
};

type PortraitAsset = {
  uri: string;
  isSquare: boolean;
};

let cachedPalette: NotePalette | null = null;
let cachedFonts: Array<{
  name: string;
  data: ArrayBuffer;
  weight: 500 | 700;
  style: "normal";
}> | null = null;

const ASSET_CACHE_TTL_MS = 30 * 60 * 1000;
const ASSET_CACHE_MAX_ENTRIES = 160;
const assetCache = new Map<string, { uri: string; expiresAt: number }>();
const assetInFlight = new Map<string, Promise<string | null>>();

function loadPalette(): NotePalette {
  if (cachedPalette) return cachedPalette;

  const cssPath = path.join(process.cwd(), "src", "app", "globals.css");
  const css = fs.existsSync(cssPath) ? fs.readFileSync(cssPath, "utf8") : "";
  const tokenMap = new Map<string, string>();
  const re = /(--color-[a-z0-9-]+)\s*:\s*([^;\n]+);/gi;
  for (const m of css.matchAll(re)) {
    const key = m[1]?.trim();
    const val = m[2]?.trim();
    if (key && val && val.startsWith("#")) {
      tokenMap.set(key, val);
    }
  }
  const pick = (name: string) => tokenMap.get(name) ?? "transparent";

  cachedPalette = {
    navyDeep: pick("--color-navy-deep"),
    navy: pick("--color-navy"),
    navyLight: pick("--color-navy-light"),
    pitch: pick("--color-pitch"),
    pitchStrong: pick("--color-pitch-strong"),
    skyBright: pick("--color-sky-bright"),
    gold: pick("--color-gold"),
    alertRed: pick("--color-alert-red"),
    white: pick("--color-white"),
    slate500: pick("--color-slate-500"),
    turfA: pick("--color-turf-stripe-a"),
    turfB: pick("--color-turf-stripe-b"),
    dugout: pick("--color-dugout"),
    fdr1: pick("--color-fdr-1"),
    fdr2: pick("--color-fdr-2"),
    fdr3: pick("--color-fdr-3"),
    fdr4: pick("--color-fdr-4"),
    fdr5: pick("--color-fdr-5"),
  };
  return cachedPalette;
}

function withAlpha(hex: string, opacity: number): string {
  if (!hex.startsWith("#") || hex.length !== 7) return hex;
  const byte = Math.max(0, Math.min(255, Math.round(opacity * 255)))
    .toString(16)
    .padStart(2, "0");
  return `${hex}${byte}`;
}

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
        name: CARD_FONT_FAMILY,
        data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
        weight,
        style: "normal",
      });
    }
  }
  cachedFonts = list;
  return list;
}

async function fetchImageDataUri(url: string | null): Promise<string | null> {
  if (!url) return null;
  const cached = assetCache.get(url);
  if (cached && cached.expiresAt > Date.now()) return cached.uri;
  const pending = assetInFlight.get(url);
  if (pending) return pending;

  const task = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: { "user-agent": "DoctorFPL-NoteCard/2.0" },
      });
      if (!res.ok) return null;
      const mime = res.headers.get("content-type") || "image/png";
      if (!mime.startsWith("image/")) return null;
      const arr = await res.arrayBuffer();
      if (arr.byteLength === 0 || arr.byteLength > 2_000_000) return null;
      const uri = `data:${mime};base64,${Buffer.from(arr).toString("base64")}`;
      if (assetCache.size >= ASSET_CACHE_MAX_ENTRIES) {
        const oldest = assetCache.keys().next().value;
        if (oldest) assetCache.delete(oldest);
      }
      assetCache.set(url, { uri, expiresAt: Date.now() + ASSET_CACHE_TTL_MS });
      return uri;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  })().finally(() => {
    assetInFlight.delete(url);
  });

  assetInFlight.set(url, task);
  return task;
}

async function fetchHeroPortrait(code: number): Promise<PortraitAsset | null> {
  const highRes = await fetchImageDataUri(getPlayerImage(code, 500));
  if (highRes) return { uri: highRes, isSquare: true };
  const standard = await fetchImageDataUri(getPlayerImage(code, 110));
  if (standard) return { uri: standard, isSquare: false };
  return null;
}

function satoriText(locale: Locale, text: string): string {
  return locale === "ar" ? prepareArabicForSatori(text) : text;
}

function resolveToneAccent(p: NotePalette, tone: DoctorNoteTone): string {
  if (tone === "pitch") return p.pitch;
  if (tone === "gold") return p.gold;
  return p.alertRed;
}

function resolveFdrChipColors(
  p: NotePalette,
  fdr: 1 | 2 | 3 | 4 | 5
): { bg: string; ink: string } {
  switch (fdr) {
    case 1:
      return { bg: p.fdr1, ink: p.white };
    case 2:
      return { bg: p.fdr2, ink: p.navy };
    case 3:
      return { bg: p.fdr3, ink: p.navy };
    case 4:
      return { bg: p.fdr4, ink: p.white };
    case 5:
      return { bg: p.fdr5, ink: p.white };
  }
}

function resolveFixturesList(
  data: DoctorNoteCardData
): DoctorNoteNextFixture[] {
  const hero = data.heroPlayer;
  if (!hero) return [];
  if (hero.nextFixtures && hero.nextFixtures.length > 0) {
    return hero.nextFixtures.slice(0, 3);
  }
  return hero.nextFixture ? [hero.nextFixture] : [];
}

/**
 * Renders DoctorFPL's `1080×1080` Spotlight Player Card + Editorial Quote
 * Broadcast PNG for all 9 personalized Doctor Squad Notes (AR RTL & EN LTR):
 * - 2D Stadium Turf stripes + pitch markings + floodlight spotlight aura
 * - Discreet top `DOCTOR FPL` stadium badge pill
 * - Slightly scaled, raised frosted-glass Spotlight Player Card with 3D head
 *   pop-out, club crest, navy nameplate + mint hairline, and Next-3 FDR tiles
 * - Clean editorial Quote box underneath: unified eyebrow
 *   (`تنبيه خاص من دكتور فانتازي`) + single concise high-impact stat quote
 */
export async function renderDoctorNoteCardBuffer(
  data: DoctorNoteCardData
): Promise<Uint8Array> {
  const p = loadPalette();
  const fonts = loadFonts();
  const tg = getDictionary(data.locale).social.tg;
  const isAr = data.locale === "ar";
  const accent = resolveToneAccent(p, data.tone);

  const [portrait, crestUri] = data.heroPlayer
    ? await Promise.all([
        fetchHeroPortrait(data.heroPlayer.code),
        data.heroPlayer.teamCode > 0
          ? fetchImageDataUri(getTeamBadge(data.heroPlayer.teamCode))
          : Promise.resolve(null),
      ])
    : [null, null];

  const SIZE = 1080;
  const stripeCount = 10;
  const stripeH = SIZE / stripeCount;

  // Slightly compact, raised Spotlight Player Card geometry leaving generous space for Quote below
  const cardW = 556;
  const cardX = Math.round((SIZE - cardW) / 2);
  const cardTopY = 148;
  const photoH = 384;
  const nameH = 86;
  const statH = 112;
  const totalCardH = photoH + nameH + statH;
  const cardRadius = 26;

  const quoteEyebrow = satoriText(data.locale, data.quoteEyebrow);
  const quoteText = satoriText(data.locale, data.heroHeadline);
  const quoteFontSize =
    data.heroHeadline.length > 36
      ? 36
      : data.heroHeadline.length > 28
        ? 40
        : 46;

  const fixtures = resolveFixturesList(data);
  const wordmarkParts = tg.noteCardBrandWordmark.split(" ");
  const brandFirst = wordmarkParts[0] ?? tg.noteCardBrandWordmark;
  const brandSecond = wordmarkParts.slice(1).join(" ");

  const fiveFtNameplate = satoriText(
    data.locale,
    format(tg.noteCardGwTag, { gw: data.gwId })
  );

  const image = new ImageResponse(
    (
      <div
        style={{
          width: SIZE,
          height: SIZE,
          display: "flex",
          flexDirection: "column",
          position: "relative",
          overflow: "hidden",
          backgroundColor: p.turfB,
          fontFamily: CARD_FONT_FAMILY,
        }}
      >
        {/* 1. 2D DoctorFPL Stadium Turf Stripes */}
        <div
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            width: SIZE,
            height: SIZE,
            display: "flex",
            flexDirection: "column",
          }}
        >
          {Array.from({ length: stripeCount }).map((_, idx) => (
            <div
              key={idx}
              style={{
                width: SIZE,
                height: stripeH,
                backgroundColor: idx % 2 === 0 ? p.turfA : p.turfB,
                display: "flex",
              }}
            />
          ))}
        </div>

        {/* 2. Subtle Stadium Pitch Markings */}
        <svg
          width={SIZE}
          height={SIZE}
          viewBox={`0 0 ${SIZE} ${SIZE}`}
          style={{ position: "absolute", top: 0, left: 0 }}
        >
          <line
            x1="0"
            y1="560"
            x2={SIZE}
            y2="560"
            stroke={withAlpha(p.white, 0.14)}
            strokeWidth="3"
          />
          <circle
            cx={SIZE / 2}
            cy="560"
            r="242"
            fill="none"
            stroke={withAlpha(p.white, 0.14)}
            strokeWidth="3"
          />
          <rect
            x="238"
            y="-4"
            width="604"
            height="122"
            fill="none"
            stroke={withAlpha(p.white, 0.14)}
            strokeWidth="3"
          />
        </svg>

        {/* 3. Outer Royal Navy Depth Vignette + Soft Floodlight Aura Behind Player */}
        <div
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            width: SIZE,
            height: SIZE,
            backgroundImage: `radial-gradient(circle at 50% 45%, transparent 22%, ${withAlpha(p.navyDeep, 0.34)} 100%)`,
            display: "flex",
          }}
        />
        <div
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            width: SIZE,
            height: SIZE,
            backgroundImage: `radial-gradient(circle at 50% 36%, ${withAlpha(p.pitch, 0.2)} 0%, ${withAlpha(p.skyBright, 0.11)} 34%, transparent 66%)`,
            display: "flex",
          }}
        />

        {/* 4. Discreet Top Centered DOCTOR FPL Brand Pill */}
        <div
          style={{
            position: "absolute",
            top: 28,
            left: 0,
            width: SIZE,
            display: "flex",
            justifyContent: "center",
          }}
        >
          <div
            style={{
              display: "flex",
              flexDirection: "row",
              alignItems: "center",
              gap: 10,
              paddingTop: 9,
              paddingBottom: 9,
              paddingLeft: 22,
              paddingRight: 22,
              borderRadius: 999,
              backgroundColor: withAlpha(p.navyDeep, 0.34),
            }}
          >
            <svg width="28" height="31" viewBox="16 4 224 248">
              <path
                d={LION_CROWN_D}
                fill={p.pitch}
                fillRule="evenodd"
              />
              <path d={LION_HEX_BODY_D} fill={p.white} />
            </svg>
            <div
              style={{
                display: "flex",
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                fontSize: 22,
                fontWeight: 700,
                letterSpacing: 0.8,
              }}
            >
              <span style={{ color: p.white }}>{brandFirst}</span>
              {brandSecond ? (
                <span style={{ color: p.pitch }}>{brandSecond}</span>
              ) : null}
            </div>
          </div>
        </div>

        {/* 5. Raised, Compact Frosted-Glass Spotlight Player Card (Exact Reference Aesthetic) */}
        <div
          style={{
            position: "absolute",
            top: cardTopY,
            left: cardX,
            width: cardW,
            height: totalCardH,
            display: "flex",
          }}
        >
          {/* 5a. Frosted Glass Shell + Crisp White Border (Drawn BEFORE cutout for 3D Head Pop-Out) */}
          <div
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              width: cardW,
              height: totalCardH,
              borderRadius: cardRadius,
              borderWidth: 3.5,
              borderStyle: "solid",
              borderColor: withAlpha(p.white, 0.78),
              boxShadow: `0 18px 34px ${withAlpha(p.navyDeep, 0.36)}`,
              display: "flex",
              flexDirection: "column",
              overflow: "hidden",
            }}
          >
            {/* Upper Frosted Emerald Portrait Glass */}
            <div
              style={{
                width: "100%",
                height: photoH,
                backgroundColor: withAlpha(p.dugout, 0.24),
                backgroundImage: `linear-gradient(180deg, ${withAlpha(p.white, 0.24)} 0%, transparent 66%)`,
                display: "flex",
                position: "relative",
              }}
            >
              <div
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  right: 0,
                  bottom: 0,
                  backgroundImage: `radial-gradient(circle at 50% 60%, ${withAlpha(p.pitch, 0.14)} 0%, ${withAlpha(p.skyBright, 0.08)} 48%, transparent 76%)`,
                  display: "flex",
                }}
              />
            </div>

            {/* Navy Nameplate Floor Backing */}
            <div
              style={{
                width: "100%",
                height: nameH,
                backgroundColor: p.navy,
                display: "flex",
              }}
            />

            {/* White Bottom Fixtures Backing */}
            <div
              style={{
                width: "100%",
                flex: 1,
                backgroundColor: p.white,
                display: "flex",
              }}
            />
          </div>

          {/* 5b. High-Res Cutout Layer with 3D Head Pop-Out Above Top Glass Border */}
          {data.heroPlayer ? (
            <div
              style={{
                position: "absolute",
                top: -46,
                left: 4,
                width: cardW - 8,
                height: photoH + 46,
                overflow: "hidden",
                display: "flex",
                alignItems: "flex-end",
                justifyContent: "center",
              }}
            >
              {portrait ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={portrait.uri}
                  alt=""
                  width={portrait.isSquare ? 416 : 330}
                  height={portrait.isSquare ? 416 : 416}
                  style={{
                    objectFit: "contain",
                    objectPosition: "bottom center",
                    marginBottom: portrait.isSquare ? -4 : -14,
                  }}
                />
              ) : (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    width: 176,
                    height: 176,
                    borderRadius: 88,
                    marginBottom: 86,
                    backgroundColor: withAlpha(p.navyDeep, 0.65),
                    color: p.white,
                    fontSize: 64,
                    fontWeight: 700,
                  }}
                >
                  {data.heroPlayer.webName.slice(0, 2).toUpperCase()}
                </div>
              )}
            </div>
          ) : (
            /* Squad-Level 5 FT Emblem inside the exact same Frosted Glass Spotlight Stage */
            <div
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                width: cardW,
                height: photoH,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  width: 224,
                  height: 224,
                  borderRadius: 112,
                  backgroundColor: p.navyDeep,
                  borderWidth: 6,
                  borderStyle: "solid",
                  borderColor: p.pitch,
                  boxShadow: `0 14px 30px ${withAlpha(p.navyDeep, 0.4)}`,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    color: p.pitch,
                    fontSize: 92,
                    fontWeight: 700,
                    lineHeight: 1,
                  }}
                >
                  5
                </div>
                <div
                  style={{
                    display: "flex",
                    color: p.white,
                    fontSize: 28,
                    fontWeight: 700,
                    marginTop: 4,
                  }}
                >
                  {tg.noteCardFiveFtUnit}
                </div>
              </div>
            </div>
          )}

          {/* 5c. Circular Club Crest Badge in Top-Left Corner (Exact Reference Placement) */}
          {crestUri ? (
            <div
              style={{
                position: "absolute",
                top: 20,
                left: 20,
                width: 64,
                height: 64,
                borderRadius: 32,
                backgroundColor: withAlpha(p.white, 0.96),
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                padding: 8,
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={crestUri}
                alt=""
                width={48}
                height={48}
                style={{ objectFit: "contain" }}
              />
            </div>
          ) : null}

          {/* 5d. Solid Navy Nameplate + Crisp Electric Pitch Mint Top Line */}
          <div
            style={{
              position: "absolute",
              top: photoH,
              left: 3,
              width: cardW - 6,
              height: nameH,
              backgroundColor: p.navy,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <div
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                right: 0,
                height: 4,
                backgroundColor: p.pitch,
                display: "flex",
              }}
            />
            <div
              style={{
                display: "flex",
                color: p.white,
                fontSize:
                  data.heroPlayer && data.heroPlayer.webName.length > 13
                    ? 34
                    : 42,
                fontWeight: 700,
                lineHeight: 1.1,
              }}
            >
              {data.heroPlayer ? data.heroPlayer.webName : fiveFtNameplate}
            </div>
          </div>

          {/* 5e. Pure White Bottom Fixtures Strip (GW15 / GW16 / GW17 FDR Pills) */}
          <div
            style={{
              position: "absolute",
              top: photoH + nameH,
              left: 3,
              width: cardW - 6,
              height: statH - 3,
              backgroundColor: p.white,
              borderBottomLeftRadius: cardRadius - 3,
              borderBottomRightRadius: cardRadius - 3,
              display: "flex",
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              paddingLeft: 20,
              paddingRight: 20,
              gap: 12,
            }}
          >
            {data.heroPlayer ? (
              fixtures.length > 0 ? (
                fixtures.map((fx, idx) => {
                  const chipColors = resolveFdrChipColors(p, fx.fdr);
                  const gwLabel =
                    typeof fx.gwId === "number"
                      ? format(tg.noteCardGwShort, { gw: fx.gwId })
                      : null;
                  return (
                    <div
                      key={`${fx.oppShort}-${idx}`}
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        flex: 1,
                        ...(fixtures.length === 1 ? { maxWidth: 240 } : {}),
                        alignItems: "center",
                        justifyContent: "center",
                        gap: 6,
                      }}
                    >
                      {gwLabel ? (
                        <div
                          style={{
                            display: "flex",
                            color: p.slate500,
                            fontSize: 15,
                            fontWeight: 700,
                            lineHeight: 1,
                          }}
                        >
                          {gwLabel}
                        </div>
                      ) : null}
                      <div
                        style={{
                          display: "flex",
                          width: "100%",
                          height: gwLabel ? 56 : 64,
                          borderRadius: 13,
                          backgroundColor: chipColors.bg,
                          color: chipColors.ink,
                          alignItems: "center",
                          justifyContent: "center",
                          fontSize: fixtures.length === 3 ? 23 : 26,
                          fontWeight: 700,
                        }}
                      >
                        {formatDoctorNoteFixtureLabel(fx)}
                      </div>
                    </div>
                  );
                })
              ) : (
                <div
                  style={{
                    display: "flex",
                    color: p.slate500,
                    fontSize: 28,
                    fontWeight: 700,
                  }}
                >
                  {satoriText(data.locale, tg.noteCardStatBlankFixture)}
                </div>
              )
            ) : (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  paddingLeft: 32,
                  paddingRight: 32,
                  height: 58,
                  borderRadius: 14,
                  backgroundColor: p.navyDeep,
                  borderWidth: 2,
                  borderStyle: "solid",
                  borderColor: p.pitch,
                  color: p.pitch,
                  fontSize: 28,
                  fontWeight: 700,
                }}
              >
                {`5 ${tg.noteCardFiveFtUnit}`}
              </div>
            )}
          </div>
        </div>

        {/* 6. Editorial Doctor Fantasy Quote Box Underneath Player Card */}
        <div
          style={{
            position: "absolute",
            top: 782,
            left: 110,
            width: 860,
            minHeight: 196,
            borderRadius: 26,
            backgroundColor: withAlpha(p.navyDeep, 0.86),
            borderWidth: 2,
            borderStyle: "solid",
            borderColor: withAlpha(p.white, 0.24),
            boxShadow: `0 18px 36px ${withAlpha(p.navyDeep, 0.38)}`,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            paddingTop: 26,
            paddingBottom: 28,
            paddingLeft: 54,
            paddingRight: 54,
            gap: 14,
            overflow: "hidden",
          }}
        >
          {/* Start-Edge Vertical Quote Accent Bar */}
          <div
            style={{
              position: "absolute",
              top: 0,
              bottom: 0,
              ...(isAr ? { right: 0 } : { left: 0 }),
              width: 10,
              backgroundColor: accent,
              display: "flex",
            }}
          />

          {/* Subtle Editorial Quote Mark Watermark */}
          <svg
            width="64"
            height="48"
            viewBox="0 0 64 48"
            fill="none"
            style={{
              position: "absolute",
              top: 18,
              ...(isAr ? { left: 26 } : { right: 26 }),
              opacity: 0.22,
            }}
          >
            <path
              d="M14.8 46C6.4 46 1 39.8 1 30.2C1 18.2 9.4 7.4 23.2 2L27 8.4C18.4 12.6 14 18.4 13.4 24.4C14.8 24 16.4 23.8 17.8 23.8C24.4 23.8 29.2 28.6 29.2 35C29.2 41.4 23.2 46 14.8 46ZM48.8 46C40.4 46 35 39.8 35 30.2C35 18.2 43.4 7.4 57.2 2L61 8.4C52.4 12.6 48 18.4 47.4 24.4C48.8 24 50.4 23.8 51.8 23.8C58.4 23.8 63.2 28.6 63.2 35C63.2 41.4 57.2 46 48.8 46Z"
              fill={accent}
            />
          </svg>

          {/* Unified Quote Title: تنبيه خاص من دكتور فانتازي */}
          <div
            style={{
              display: "flex",
              flexDirection: isAr ? "row-reverse" : "row",
              alignItems: "center",
              justifyContent: "center",
              gap: 10,
              paddingTop: 6,
              paddingBottom: 6,
              paddingLeft: 18,
              paddingRight: 18,
              borderRadius: 999,
              backgroundColor: withAlpha(p.white, 0.08),
              borderWidth: 1,
              borderStyle: "solid",
              borderColor: withAlpha(p.white, 0.16),
            }}
          >
            <div
              style={{
                width: 10,
                height: 10,
                borderRadius: 5,
                backgroundColor: accent,
                display: "flex",
              }}
            />
            <div
              style={{
                display: "flex",
                color: p.pitch,
                fontSize: 22,
                fontWeight: 700,
                lineHeight: 1.2,
              }}
            >
              {quoteEyebrow}
            </div>
          </div>

          {/* Concise High-Impact Single-Line Stat Quote */}
          <div
            style={{
              display: "flex",
              color: p.white,
              fontSize: quoteFontSize,
              fontWeight: 700,
              lineHeight: 1.28,
              textAlign: "center",
              justifyContent: "center",
            }}
          >
            {quoteText}
          </div>
        </div>
      </div>
    ),
    {
      width: SIZE,
      height: SIZE,
      fonts,
    }
  );

  const ab = await image.arrayBuffer();
  return new Uint8Array(ab);
}
