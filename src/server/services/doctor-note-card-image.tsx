import fs from "node:fs";
import path from "node:path";
import React from "react";
import { ImageResponse } from "next/og";
import { LION_CROWN_D, LION_HEX_BODY_D } from "@/components/brand-icons";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { prepareArabicForSatori } from "@/lib/arabic-satori";
import type {
  DoctorNoteCardData,
  DoctorNoteCardStatTile,
  DoctorNoteTone,
} from "@/lib/doctor-notes";
import { getPlayerImage } from "@/lib/player-image";
import { formatTenthsPrice } from "@/lib/price-changes-engine";
import { getTeamBadge } from "@/lib/team-badge";

// i18n-exempt: Satori/CSS font family identifier, never rendered as user text.
const CARD_FONT_FAMILY = "IBM Plex Sans Arabic";

type NotePalette = {
  navyDeep: string;
  navy: string;
  navyLight: string;
  navySurface: string;
  pitch: string;
  pitchStrong: string;
  skyBright: string;
  gold: string;
  goldStrong: string;
  danger: string;
  alertRed: string;
  white: string;
  slate100: string;
  slate200: string;
  slate300: string;
  slate500: string;
  slate900: string;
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
    navySurface: pick("--color-navy-surface"),
    pitch: pick("--color-pitch"),
    pitchStrong: pick("--color-pitch-strong"),
    skyBright: pick("--color-sky-bright"),
    gold: pick("--color-gold"),
    goldStrong: pick("--color-gold-strong"),
    danger: pick("--color-danger"),
    alertRed: pick("--color-alert-red"),
    white: pick("--color-white"),
    slate100: pick("--color-slate-100"),
    slate200: pick("--color-slate-200"),
    slate300: pick("--color-slate-300"),
    slate500: pick("--color-slate-500"),
    slate900: pick("--color-slate-900"),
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
        headers: { "user-agent": "DoctorFPL-NoteCard/1.0" },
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

function resolveToneAccent(
  p: NotePalette,
  tone: DoctorNoteTone
): { accent: string; pillBg: string; pillInk: string } {
  if (tone === "pitch") {
    return {
      accent: p.pitch,
      pillBg: withAlpha(p.pitch, 0.16),
      pillInk: p.pitch,
    };
  }
  if (tone === "gold") {
    return {
      accent: p.gold,
      pillBg: withAlpha(p.gold, 0.18),
      pillInk: p.gold,
    };
  }
  return {
    accent: p.alertRed,
    pillBg: withAlpha(p.alertRed, 0.18),
    pillInk: p.alertRed,
  };
}

function resolveFdrChipColors(
  p: NotePalette,
  fdr: 1 | 2 | 3 | 4 | 5
): { bg: string; ink: string } {
  switch (fdr) {
    case 1:
      return { bg: p.fdr1, ink: p.white };
    case 2:
      return { bg: p.fdr2, ink: p.navyDeep };
    case 3:
      return { bg: p.fdr3, ink: p.navyDeep };
    case 4:
      return { bg: p.fdr4, ink: p.white };
    case 5:
      return { bg: p.fdr5, ink: p.white };
  }
}

function resolveTileValueColor(
  p: NotePalette,
  tile: DoctorNoteCardStatTile
): string {
  if (tile.tone === "pitch") return p.pitch;
  if (tile.tone === "gold") return p.gold;
  if (tile.tone === "danger") return p.alertRed;
  return p.white;
}

/**
 * Renders the executive `1080×620` DoctorFPL Broadcast Player Note Card PNG
 * for any of the 9 personalized Doctor Squad Notes (AR RTL & EN LTR).
 */
export async function renderDoctorNoteCardBuffer(
  data: DoctorNoteCardData
): Promise<Uint8Array> {
  const p = loadPalette();
  const fonts = loadFonts();
  const tg = getDictionary(data.locale).social.tg;
  const isAr = data.locale === "ar";
  const { accent, pillBg, pillInk } = resolveToneAccent(p, data.tone);

  const [portrait, crestUri] = data.heroPlayer
    ? await Promise.all([
        fetchHeroPortrait(data.heroPlayer.code),
        data.heroPlayer.teamCode > 0
          ? fetchImageDataUri(getTeamBadge(data.heroPlayer.teamCode))
          : Promise.resolve(null),
      ])
    : [null, null];

  const brandTag = satoriText(data.locale, tg.noteCardBrandTag);
  const tagLabel = satoriText(data.locale, data.tagLabel);
  const gwTag = satoriText(
    data.locale,
    format(tg.noteCardGwTag, { gw: data.gwId })
  );
  const heroHeadline = satoriText(data.locale, data.heroHeadline);
  const heroSubtitle = satoriText(data.locale, data.heroSubtitle);
  const fiveFtSub = satoriText(data.locale, tg.noteCardFiveFtBadgeSub);

  const headlineFontSize =
    data.heroHeadline.length > 34
      ? 36
      : data.heroHeadline.length > 26
        ? 40
        : 44;

  const heroPanel = data.heroPlayer ? (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        width: 310,
        height: 400,
        borderRadius: 24,
        backgroundColor: withAlpha(p.navyLight, 0.72),
        borderWidth: 2,
        borderStyle: "solid",
        borderColor: withAlpha(accent, 0.55),
        overflow: "hidden",
        position: "relative",
        flexShrink: 0,
      }}
    >
      {/* Subtle studio top spotlight */}
      <div
        style={{
          display: "flex",
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          height: 6,
          backgroundColor: accent,
        }}
      />

      {/* Top metadata row inside player frame: Position pill + Club crest */}
      <div
        style={{
          display: "flex",
          flexDirection: isAr ? "row-reverse" : "row",
          alignItems: "center",
          justifyContent: "space-between",
          paddingTop: 18,
          paddingLeft: 18,
          paddingRight: 18,
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            paddingLeft: 12,
            paddingRight: 12,
            paddingTop: 5,
            paddingBottom: 5,
            borderRadius: 10,
            backgroundColor: withAlpha(p.navyDeep, 0.85),
            borderWidth: 1,
            borderStyle: "solid",
            borderColor: withAlpha(p.white, 0.16),
            color: p.white,
            fontSize: 16,
            fontWeight: 700,
          }}
        >
          {`${data.heroPlayer.positionShort} · ${data.heroPlayer.teamShort}`}
        </div>

        {crestUri ? (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              width: 44,
              height: 44,
              borderRadius: 14,
              backgroundColor: withAlpha(p.white, 0.94),
              padding: 5,
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={crestUri}
              alt=""
              width={34}
              height={34}
              style={{ objectFit: "contain" }}
            />
          </div>
        ) : (
          <div style={{ display: "flex", width: 44, height: 44 }} />
        )}
      </div>

      {/* Player portrait studio stage */}
      <div
        style={{
          display: "flex",
          flex: 1,
          alignItems: "flex-end",
          justifyContent: "center",
          position: "relative",
          overflow: "hidden",
        }}
      >
        {portrait ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={portrait.uri}
            alt=""
            width={portrait.isSquare ? 268 : 210}
            height={portrait.isSquare ? 268 : 268}
            style={{
              objectFit: "contain",
              objectPosition: "bottom center",
            }}
          />
        ) : (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              width: 150,
              height: 150,
              borderRadius: 75,
              marginBottom: 42,
              backgroundColor: withAlpha(p.navyDeep, 0.7),
              color: p.white,
              fontSize: 54,
              fontWeight: 700,
            }}
          >
            {data.heroPlayer.webName.slice(0, 2).toUpperCase()}
          </div>
        )}
      </div>

      {/* Bottom dark broadcast nameplate */}
      <div
        style={{
          display: "flex",
          flexDirection: isAr ? "row-reverse" : "row",
          alignItems: "center",
          justifyContent: "space-between",
          paddingLeft: 18,
          paddingRight: 18,
          paddingTop: 14,
          paddingBottom: 14,
          backgroundColor: p.navyDeep,
          borderTopWidth: 2,
          borderTopStyle: "solid",
          borderTopColor: withAlpha(accent, 0.6),
        }}
      >
        <div
          style={{
            display: "flex",
            color: p.white,
            fontSize: data.heroPlayer.webName.length > 13 ? 22 : 26,
            fontWeight: 700,
          }}
        >
          {data.heroPlayer.webName}
        </div>
        <div
          style={{
            display: "flex",
            paddingLeft: 10,
            paddingRight: 10,
            paddingTop: 4,
            paddingBottom: 4,
            borderRadius: 8,
            backgroundColor: withAlpha(p.pitch, 0.16),
            color: p.pitch,
            fontSize: 18,
            fontWeight: 700,
          }}
        >
          {formatTenthsPrice(data.heroPlayer.nowCost)}
        </div>
      </div>
    </div>
  ) : (
    /* Squad-level hero stage for 5 FT Cap Warning */
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        width: 310,
        height: 400,
        borderRadius: 24,
        backgroundColor: withAlpha(p.navyLight, 0.72),
        borderWidth: 2,
        borderStyle: "solid",
        borderColor: withAlpha(accent, 0.65),
        position: "relative",
        overflow: "hidden",
        flexShrink: 0,
        gap: 14,
      }}
    >
      <div
        style={{
          display: "flex",
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          height: 6,
          backgroundColor: accent,
        }}
      />
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          width: 204,
          height: 204,
          borderRadius: 102,
          backgroundColor: p.navyDeep,
          borderWidth: 6,
          borderStyle: "solid",
          borderColor: p.pitch,
        }}
      >
        <div
          style={{
            display: "flex",
            color: p.pitch,
            fontSize: 82,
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
            fontSize: 26,
            fontWeight: 700,
            marginTop: 4,
          }}
        >
          {tg.noteCardFiveFtUnit}
        </div>
      </div>
      <div
        style={{
          display: "flex",
          paddingLeft: 18,
          paddingRight: 18,
          paddingTop: 8,
          paddingBottom: 8,
          borderRadius: 12,
          backgroundColor: withAlpha(p.gold, 0.18),
          borderWidth: 1,
          borderStyle: "solid",
          borderColor: withAlpha(p.gold, 0.5),
          color: p.gold,
          fontSize: 20,
          fontWeight: 700,
        }}
      >
        {fiveFtSub}
      </div>
    </div>
  );

  const infoPanel = (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        flex: 1,
        justifyContent: "space-between",
        height: 400,
        paddingTop: 8,
        paddingBottom: 8,
      }}
    >
      {/* Top Semantic Pill + Brand Label */}
      <div
        style={{
          display: "flex",
          flexDirection: isAr ? "row-reverse" : "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
        }}
      >
        <div
          style={{
            display: "flex",
            flexDirection: isAr ? "row-reverse" : "row",
            alignItems: "center",
            gap: 10,
            paddingLeft: 18,
            paddingRight: 18,
            paddingTop: 9,
            paddingBottom: 9,
            borderRadius: 999,
            backgroundColor: pillBg,
            borderWidth: 1.5,
            borderStyle: "solid",
            borderColor: withAlpha(accent, 0.55),
          }}
        >
          <div
            style={{
              display: "flex",
              width: 11,
              height: 11,
              borderRadius: 6,
              backgroundColor: accent,
            }}
          />
          <div
            style={{
              display: "flex",
              color: pillInk,
              fontSize: 20,
              fontWeight: 700,
            }}
          >
            {tagLabel}
          </div>
        </div>

        <div
          style={{
            display: "flex",
            paddingLeft: 16,
            paddingRight: 16,
            paddingTop: 8,
            paddingBottom: 8,
            borderRadius: 12,
            backgroundColor: withAlpha(p.white, 0.08),
            borderWidth: 1,
            borderStyle: "solid",
            borderColor: withAlpha(p.white, 0.14),
            color: p.slate200,
            fontSize: 18,
            fontWeight: 700,
          }}
        >
          {gwTag}
        </div>
      </div>

      {/* Main Hero Callout + Subtitle */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: isAr ? "flex-end" : "flex-start",
          gap: 14,
          paddingTop: 10,
          paddingBottom: 10,
        }}
      >
        <div
          style={{
            display: "flex",
            color: p.skyBright,
            fontSize: 19,
            fontWeight: 700,
          }}
        >
          {brandTag}
        </div>

        <div
          style={{
            display: "flex",
            color: p.white,
            fontSize: headlineFontSize,
            fontWeight: 700,
            lineHeight: 1.2,
            textAlign: isAr ? "right" : "left",
          }}
        >
          {heroHeadline}
        </div>

        <div
          style={{
            display: "flex",
            color: p.slate300,
            fontSize: 22,
            fontWeight: 500,
            lineHeight: 1.35,
            textAlign: isAr ? "right" : "left",
          }}
        >
          {heroSubtitle}
        </div>
      </div>

      {/* 3 Clean Telemetry Tiles */}
      <div
        style={{
          display: "flex",
          flexDirection: isAr ? "row-reverse" : "row",
          gap: 14,
          width: "100%",
        }}
      >
        {data.stats.map((tile, idx) => {
          const tileLabel = satoriText(data.locale, tile.label);
          const tileValue = tile.fdr
            ? tile.value
            : satoriText(data.locale, tile.value);
          const fdrColors = tile.fdr ? resolveFdrChipColors(p, tile.fdr) : null;

          return (
            <div
              key={`${tile.label}-${idx}`}
              style={{
                display: "flex",
                flexDirection: "column",
                flex: 1,
                alignItems: "center",
                justifyContent: "center",
                paddingTop: 14,
                paddingBottom: 14,
                paddingLeft: 12,
                paddingRight: 12,
                borderRadius: 16,
                backgroundColor: withAlpha(p.navyDeep, 0.85),
                borderWidth: 1.5,
                borderStyle: "solid",
                borderColor: withAlpha(p.white, 0.12),
                gap: 8,
              }}
            >
              <div
                style={{
                  display: "flex",
                  color: p.slate300,
                  fontSize: 15,
                  fontWeight: 700,
                }}
              >
                {tileLabel}
              </div>

              {fdrColors ? (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    paddingLeft: 16,
                    paddingRight: 16,
                    paddingTop: 5,
                    paddingBottom: 5,
                    borderRadius: 10,
                    backgroundColor: fdrColors.bg,
                    color: fdrColors.ink,
                    fontSize: 22,
                    fontWeight: 700,
                  }}
                >
                  {tileValue}
                </div>
              ) : (
                <div
                  style={{
                    display: "flex",
                    color: resolveTileValueColor(p, tile),
                    fontSize: 28,
                    fontWeight: 700,
                  }}
                >
                  {tileValue}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );

  const image = new ImageResponse(
    (
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          width: 1080,
          height: 620,
          backgroundImage: `linear-gradient(135deg, ${p.navyDeep} 0%, ${p.navy} 55%, ${p.navyLight} 100%)`,
          fontFamily: CARD_FONT_FAMILY,
          position: "relative",
          overflow: "hidden",
          paddingTop: 34,
          paddingBottom: 28,
          paddingLeft: 40,
          paddingRight: 40,
          justifyContent: "space-between",
        }}
      >
        {/* Top broadcast accent bar */}
        <div
          style={{
            display: "flex",
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            height: 8,
            backgroundColor: accent,
          }}
        />

        {/* Subtle geometric broadcast ribbon accents */}
        <div
          style={{
            display: "flex",
            position: "absolute",
            top: -80,
            right: -60,
            width: 340,
            height: 340,
            borderRadius: 170,
            backgroundColor: withAlpha(accent, 0.08),
          }}
        />
        <div
          style={{
            display: "flex",
            position: "absolute",
            bottom: -110,
            left: -70,
            width: 380,
            height: 380,
            borderRadius: 190,
            backgroundColor: withAlpha(p.pitch, 0.06),
          }}
        />

        {/* Main 2-column broadcast content stage */}
        <div
          style={{
            display: "flex",
            flexDirection: isAr ? "row-reverse" : "row",
            alignItems: "center",
            gap: 36,
            width: "100%",
          }}
        >
          {heroPanel}
          {infoPanel}
        </div>

        {/* Bottom Brand Footer */}
        <div
          style={{
            display: "flex",
            flexDirection: isAr ? "row-reverse" : "row",
            alignItems: "center",
            justifyContent: "space-between",
            paddingTop: 16,
            borderTopWidth: 1,
            borderTopStyle: "solid",
            borderTopColor: withAlpha(p.white, 0.14),
          }}
        >
          <div
            style={{
              display: "flex",
              flexDirection: "row",
              alignItems: "center",
              gap: 12,
            }}
          >
            <svg width="34" height="34" viewBox="0 0 64 64">
              <path d={LION_HEX_BODY_D} fill={p.white} />
              <path d={LION_CROWN_D} fill={p.pitch} />
            </svg>
            <div
              style={{
                display: "flex",
                color: p.white,
                fontSize: 22,
                fontWeight: 700,
                letterSpacing: 1,
              }}
            >
              {tg.noteCardBrandWordmark}
            </div>
          </div>

          <div
            style={{
              display: "flex",
              paddingLeft: 18,
              paddingRight: 18,
              paddingTop: 7,
              paddingBottom: 7,
              borderRadius: 999,
              backgroundColor: withAlpha(p.navyDeep, 0.85),
              borderWidth: 1,
              borderStyle: "solid",
              borderColor: withAlpha(p.pitch, 0.45),
              color: p.pitch,
              fontSize: 18,
              fontWeight: 700,
            }}
          >
            {tg.noteCardFooterDomain}
          </div>
        </div>
      </div>
    ),
    {
      width: 1080,
      height: 620,
      fonts,
    }
  );

  const ab = await image.arrayBuffer();
  return new Uint8Array(ab);
}
