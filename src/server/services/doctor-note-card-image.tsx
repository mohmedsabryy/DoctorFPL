import fs from "node:fs";
import path from "node:path";
import React from "react";
import { ImageResponse } from "next/og";
import { LION_CROWN_D, LION_HEX_BODY_D } from "@/components/brand-icons";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { prepareArabicForSatori } from "@/lib/arabic-satori";
import {
  formatDoctorNoteBenchSlotLabel,
  formatDoctorNoteFixtureLabel,
  type DoctorNoteBenchPlayer,
  type DoctorNoteCardData,
  type DoctorNoteKind,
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
  fplBannerCyan: string;
  fplBannerBlue: string;
  fplBannerIndigo: string;
  fplBannerViolet: string;
  fplBannerInk: string;
  fplWarnYellow: string;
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
    fplBannerCyan: pick("--color-fpl-banner-cyan"),
    fplBannerBlue: pick("--color-fpl-banner-blue"),
    fplBannerIndigo: pick("--color-fpl-banner-indigo"),
    fplBannerViolet: pick("--color-fpl-banner-violet"),
    fplBannerInk: pick("--color-fpl-banner-ink"),
    fplWarnYellow: pick("--color-fpl-warn-yellow"),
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
        headers: { "user-agent": "DoctorFPL-NoteCard/3.0" },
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

function formatBenchPointsLabel(
  locale: Locale,
  pts: number,
  tg: ReturnType<typeof getDictionary>["social"]["tg"]
): string {
  const abs = Math.abs(pts);
  if (locale === "ar" && pts === 2) {
    return satoriText(locale, tg.noteCardBenchPtsTwo);
  }
  let unit = tg.noteCardBenchPtsMany;
  if (locale === "ar") {
    unit = abs >= 3 && abs <= 10 ? tg.noteCardBenchPtsMany : tg.noteCardBenchPtsSingle;
  } else {
    unit = abs === 1 ? tg.noteCardBenchPtsOne : tg.noteCardBenchPtsMany;
  }
  return satoriText(locale, `${pts} ${unit}`);
}

/**
 * Renders the expressive top-right visual badge inside the Spotlight Player
 * Card so every single Doctor Note kind visually tells its story at a glance.
 */
function renderCardKindBadge({
  kind,
  badgeText,
  p,
}: {
  kind: DoctorNoteKind;
  badgeText?: string;
  p: NotePalette;
}) {
  if (kind === "sudden_injury") {
    return (
      <div
        style={{
          position: "absolute",
          top: 16,
          right: 18,
          width: 68,
          height: 64,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <svg width="68" height="62" viewBox="0 0 68 62" fill="none">
          <path
            d="M30.5 4.2C32.1 1.4 35.9 1.4 37.5 4.2L64.8 51.8C66.4 54.6 64.4 58 61.3 58H6.7C3.6 58 1.6 54.6 3.2 51.8L30.5 4.2Z"
            fill={p.fplWarnYellow}
            stroke={p.navyDeep}
            strokeWidth="3.2"
            strokeLinejoin="round"
          />
          <rect
            x="30.6"
            y="19"
            width="6.8"
            height="19.5"
            rx="3.4"
            fill={p.navyDeep}
          />
          <circle cx="34" cy="46.5" r="4" fill={p.navyDeep} />
        </svg>
      </div>
    );
  }

  if (kind === "yellow_tightrope") {
    return (
      <div
        style={{
          position: "absolute",
          top: 18,
          right: 18,
          display: "flex",
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          paddingTop: 8,
          paddingBottom: 8,
          paddingLeft: 12,
          paddingRight: 14,
          borderRadius: 16,
          backgroundColor: withAlpha(p.navyDeep, 0.88),
          borderWidth: 2,
          borderStyle: "solid",
          borderColor: p.fplWarnYellow,
        }}
      >
        <svg width="22" height="28" viewBox="0 0 22 28" fill="none">
          <rect
            x="3"
            y="2"
            width="16"
            height="24"
            rx="3.5"
            fill={p.fplWarnYellow}
          />
        </svg>
        {badgeText ? (
          <div
            style={{
              display: "flex",
              color: p.fplWarnYellow,
              fontSize: 22,
              fontWeight: 700,
              lineHeight: 1,
            }}
          >
            {badgeText}
          </div>
        ) : null}
      </div>
    );
  }

  if (kind === "hot_streak") {
    return (
      <div
        style={{
          position: "absolute",
          top: 18,
          right: 18,
          display: "flex",
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          paddingTop: 9,
          paddingBottom: 9,
          paddingLeft: 14,
          paddingRight: 16,
          borderRadius: 16,
          backgroundColor: p.pitch,
          borderWidth: 2,
          borderStyle: "solid",
          borderColor: p.navyDeep,
        }}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
          <path
            d="M4 17L10 11L14 15L20 7"
            stroke={p.navyDeep}
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M15 7H20V12"
            stroke={p.navyDeep}
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        {badgeText ? (
          <div
            style={{
              display: "flex",
              color: p.navyDeep,
              fontSize: 21,
              fontWeight: 700,
              lineHeight: 1,
            }}
          >
            {badgeText}
          </div>
        ) : null}
      </div>
    );
  }

  if (kind === "blank_streak") {
    return (
      <div
        style={{
          position: "absolute",
          top: 18,
          right: 18,
          display: "flex",
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          paddingTop: 9,
          paddingBottom: 9,
          paddingLeft: 14,
          paddingRight: 16,
          borderRadius: 16,
          backgroundColor: p.alertRed,
          borderWidth: 2,
          borderStyle: "solid",
          borderColor: withAlpha(p.white, 0.85),
        }}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
          <circle cx="12" cy="12" r="9" stroke={p.white} strokeWidth="2.5" />
          <line
            x1="6"
            y1="18"
            x2="18"
            y2="6"
            stroke={p.white}
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        </svg>
        {badgeText ? (
          <div
            style={{
              display: "flex",
              color: p.white,
              fontSize: 21,
              fontWeight: 700,
              lineHeight: 1,
            }}
          >
            {badgeText}
          </div>
        ) : null}
      </div>
    );
  }

  if (kind === "unlucky_xgi") {
    return (
      <div
        style={{
          position: "absolute",
          top: 18,
          right: 18,
          display: "flex",
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          paddingTop: 9,
          paddingBottom: 9,
          paddingLeft: 14,
          paddingRight: 16,
          borderRadius: 16,
          backgroundColor: withAlpha(p.navyDeep, 0.9),
          borderWidth: 2,
          borderStyle: "solid",
          borderColor: p.gold,
        }}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
          <circle cx="12" cy="12" r="8" stroke={p.gold} strokeWidth="2.2" />
          <circle cx="12" cy="12" r="3" fill={p.gold} />
          <path
            d="M12 2V5M12 19V22M2 12H5M19 12H22"
            stroke={p.gold}
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        </svg>
        {badgeText ? (
          <div
            style={{
              display: "flex",
              color: p.gold,
              fontSize: 20,
              fontWeight: 700,
              lineHeight: 1,
            }}
          >
            {badgeText}
          </div>
        ) : null}
      </div>
    );
  }

  if (kind === "rotation_risk") {
    return (
      <div
        style={{
          position: "absolute",
          top: 18,
          right: 18,
          display: "flex",
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          paddingTop: 9,
          paddingBottom: 9,
          paddingLeft: 14,
          paddingRight: 16,
          borderRadius: 16,
          backgroundColor: p.alertRed,
          borderWidth: 2,
          borderStyle: "solid",
          borderColor: withAlpha(p.white, 0.85),
        }}
      >
        <svg width="22" height="20" viewBox="0 0 24 24" fill="none">
          <path
            d="M7 16L3 12L7 8M3 12H15"
            stroke={p.white}
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M17 8L21 12L17 16M21 12H9"
            stroke={p.pitch}
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        {badgeText ? (
          <div
            style={{
              display: "flex",
              color: p.white,
              fontSize: 21,
              fontWeight: 700,
              lineHeight: 1,
            }}
          >
            {badgeText}
          </div>
        ) : null}
      </div>
    );
  }

  if (kind === "cs_drought") {
    return (
      <div
        style={{
          position: "absolute",
          top: 18,
          right: 18,
          display: "flex",
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          paddingTop: 9,
          paddingBottom: 9,
          paddingLeft: 14,
          paddingRight: 16,
          borderRadius: 16,
          backgroundColor: p.alertRed,
          borderWidth: 2,
          borderStyle: "solid",
          borderColor: withAlpha(p.white, 0.85),
        }}
      >
        <svg width="20" height="22" viewBox="0 0 24 24" fill="none">
          <path
            d="M12 3L4 6.5V12.2C4 16.9 7.4 20.6 12 22C16.6 20.6 20 16.9 20 12.2V6.5L12 3Z"
            stroke={p.white}
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          <line
            x1="6"
            y1="18"
            x2="18"
            y2="6"
            stroke={p.white}
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        </svg>
        {badgeText ? (
          <div
            style={{
              display: "flex",
              color: p.white,
              fontSize: 21,
              fontWeight: 700,
              lineHeight: 1,
            }}
          >
            {badgeText}
          </div>
        ) : null}
      </div>
    );
  }

  if (kind === "five_ft_cap") {
    return (
      <div
        style={{
          position: "absolute",
          top: 18,
          right: 18,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          width: 56,
          height: 56,
          borderRadius: 28,
          backgroundColor: p.pitch,
          borderWidth: 2,
          borderStyle: "solid",
          borderColor: p.navyDeep,
        }}
      >
        <svg width="28" height="28" viewBox="0 0 24 24" fill="none">
          <path
            d="M17 3L21 7L17 11M21 7H5"
            stroke={p.navyDeep}
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M7 21L3 17L7 13M3 17H19"
            stroke={p.navyDeep}
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>
    );
  }

  return null;
}

/**
 * Renders DoctorFPL's `1080×1080` Spotlight Player Card (1:1 visual parity
 * with the Admin Spotlight Player Card) + Expressive Per-Kind Visuals +
 * Official FPL Cyan-Blue-Violet Editorial Quote Banner for all 9 Doctor Notes:
 * - `sudden_injury`: Yellow Warning Nameplate + Top-Right Warning Triangle (`!`)
 * - `bench_regret`: 4-Player Frosted-Glass FPL Bench Tray with real points
 * - All other note types: Raised compact Spotlight Player Card with contextual
 *   corner badge + Next-3 FDR tiles
 * - Underneath: Official FPL Aqua-to-Violet gradient Quote Banner carrying the
 *   deep plum eyebrow pill (`تنبيه خاص من دكتور فانتازي`) and large bold quote
 */
export async function renderDoctorNoteCardBuffer(
  data: DoctorNoteCardData
): Promise<Uint8Array> {
  const p = loadPalette();
  const fonts = loadFonts();
  const tg = getDictionary(data.locale).social.tg;
  const isAr = data.locale === "ar";
  const accent = resolveToneAccent(p, data.tone);

  const isBenchMode =
    data.kind === "bench_regret" &&
    Array.isArray(data.benchPlayers) &&
    data.benchPlayers.length > 0;

  const benchList: DoctorNoteBenchPlayer[] = isBenchMode
    ? data.benchPlayers!.slice(0, 4)
    : [];

  const [singleAssets, benchAssets] = await Promise.all([
    !isBenchMode && data.heroPlayer
      ? Promise.all([
          fetchHeroPortrait(data.heroPlayer.code),
          data.heroPlayer.teamCode > 0
            ? fetchImageDataUri(getTeamBadge(data.heroPlayer.teamCode))
            : Promise.resolve(null),
        ])
      : Promise.resolve<[PortraitAsset | null, string | null]>([null, null]),
    isBenchMode
      ? Promise.all(
          benchList.map(async (bp) => {
            const [port, crest] = await Promise.all([
              fetchHeroPortrait(bp.code),
              bp.teamCode > 0
                ? fetchImageDataUri(getTeamBadge(bp.teamCode))
                : Promise.resolve(null),
            ]);
            return { portrait: port, crestUri: crest };
          })
        )
      : Promise.resolve<
          Array<{ portrait: PortraitAsset | null; crestUri: string | null }>
        >([]),
  ]);

  const [portrait, crestUri] = singleAssets;

  const SIZE = 1080;
  const stripeCount = 10;
  const stripeH = SIZE / stripeCount;

  // Raised, slightly compact Spotlight Card geometry matching Admin Spotlight modal
  const cardW = 556;
  const cardX = Math.round((SIZE - cardW) / 2);
  const cardTopY = 148;
  const photoH = 384;
  const nameH = 86;
  const statH = 112;
  const totalCardH = photoH + nameH + statH;
  const cardRadius = 26;

  const isInjuryWarning = data.kind === "sudden_injury";
  const isYellowRisk = data.kind === "yellow_tightrope";
  const isHotStreak = data.kind === "hot_streak";

  const cardBorderColor = isInjuryWarning
    ? withAlpha(p.fplWarnYellow, 0.92)
    : isHotStreak
      ? withAlpha(p.pitch, 0.9)
      : withAlpha(p.white, 0.78);

  const nameplateBg = isInjuryWarning ? p.fplWarnYellow : p.navy;
  const nameplateInk = isInjuryWarning ? p.navyDeep : p.white;
  const nameplateTopLine = isInjuryWarning
    ? p.navyDeep
    : isYellowRisk
      ? p.fplWarnYellow
      : p.pitch;

  const quoteEyebrow = satoriText(data.locale, data.quoteEyebrow);
  const quoteText = satoriText(data.locale, data.heroHeadline);
  const quoteFontSize =
    data.heroHeadline.length > 36
      ? 40
      : data.heroHeadline.length > 28
        ? 46
        : 54;

  const fixtures = resolveFixturesList(data);
  const wordmarkParts = tg.noteCardBrandWordmark.split(" ");
  const brandFirst = wordmarkParts[0] ?? tg.noteCardBrandWordmark;
  const brandSecond = wordmarkParts.slice(1).join(" ");

  const fiveFtNameplate = satoriText(
    data.locale,
    format(tg.noteCardGwTag, { gw: data.gwId })
  );

  const benchTrayTitle = satoriText(data.locale, tg.noteCardBenchTitle);
  const maxBenchPts = benchList.reduce((m, b) => Math.max(m, b.points), 0);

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
        {/* 1. 2D DoctorFPL Stadium Turf Stripes (Matches Admin Spotlight Card) */}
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

        {/* 3. Outer Royal Navy Depth Vignette + Soft Stadium Floodlight Aura */}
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

        {/* 4. Discreet Top Centered DOCTOR FPL Brand Lockup Pill */}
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
              <path d={LION_CROWN_D} fill={p.pitch} fillRule="evenodd" />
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

        {/* 5. CENTERPIECE STAGE: 4-Card Bench Tray (`bench_regret`) OR Admin-Parity Spotlight Card */}
        {isBenchMode ? (
          <div
            style={{
              position: "absolute",
              top: 158,
              left: 54,
              width: 972,
              height: 556,
              borderRadius: 30,
              backgroundColor: withAlpha(p.dugout, 0.34),
              backgroundImage: `linear-gradient(180deg, ${withAlpha(p.white, 0.2)} 0%, ${withAlpha(p.dugout, 0.42)} 100%)`,
              borderWidth: 2.5,
              borderStyle: "solid",
              borderColor: withAlpha(p.white, 0.46),
              boxShadow: `0 18px 36px ${withAlpha(p.navyDeep, 0.34)}`,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "space-between",
              paddingTop: 22,
              paddingBottom: 28,
              paddingLeft: 26,
              paddingRight: 26,
            }}
          >
            {/* Bench Tray Header Pill */}
            <div
              style={{
                display: "flex",
                flexDirection: isAr ? "row-reverse" : "row",
                alignItems: "center",
                justifyContent: "center",
                gap: 10,
                paddingTop: 8,
                paddingBottom: 8,
                paddingLeft: 24,
                paddingRight: 24,
                borderRadius: 999,
                backgroundColor: withAlpha(p.navyDeep, 0.78),
                borderWidth: 1.5,
                borderStyle: "solid",
                borderColor: withAlpha(p.gold, 0.65),
              }}
            >
              <div
                style={{
                  width: 10,
                  height: 10,
                  borderRadius: 5,
                  backgroundColor: p.gold,
                  display: "flex",
                }}
              />
              <div
                style={{
                  display: "flex",
                  color: p.white,
                  fontSize: 22,
                  fontWeight: 700,
                }}
              >
                {benchTrayTitle}
              </div>
            </div>

            {/* 4 Mini Spotlight Player Cards Sitting on the Bench */}
            <div
              style={{
                display: "flex",
                flexDirection: "row",
                alignItems: "flex-end",
                justifyContent: "center",
                width: "100%",
                gap: 18,
              }}
            >
              {benchList.map((bp, idx) => {
                const asset = benchAssets[idx];
                const isTopBenchStar = bp.points > 0 && bp.points === maxBenchPts;
                const slotCode = formatDoctorNoteBenchSlotLabel(
                  bp.positionShort,
                  idx
                );
                const ptsText = formatBenchPointsLabel(data.locale, bp.points, tg);
                const miniW = 216;
                const miniPhotoH = 224;
                const miniNameH = 54;
                const miniPtsH = 66;
                const miniTotalH = miniPhotoH + miniNameH + miniPtsH;

                return (
                  <div
                    key={`${bp.id}-${idx}`}
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      gap: 10,
                    }}
                  >
                    {/* Bench Slot Label (GKP / 1. MID / 2. DEF / 3. FWD) */}
                    <div
                      style={{
                        display: "flex",
                        paddingTop: 4,
                        paddingBottom: 4,
                        paddingLeft: 12,
                        paddingRight: 12,
                        borderRadius: 999,
                        backgroundColor: isTopBenchStar
                          ? p.gold
                          : withAlpha(p.navyDeep, 0.56),
                        color: isTopBenchStar ? p.navyDeep : p.white,
                        fontSize: 15,
                        fontWeight: 700,
                      }}
                    >
                      {slotCode}
                    </div>

                    {/* Mini Spotlight Player Card */}
                    <div
                      style={{
                        position: "relative",
                        width: miniW,
                        height: miniTotalH,
                        display: "flex",
                      }}
                    >
                      {/* Card Glass Shell + Border */}
                      <div
                        style={{
                          position: "absolute",
                          top: 0,
                          left: 0,
                          width: miniW,
                          height: miniTotalH,
                          borderRadius: 20,
                          borderWidth: isTopBenchStar ? 3.5 : 2.5,
                          borderStyle: "solid",
                          borderColor: isTopBenchStar
                            ? p.gold
                            : withAlpha(p.white, 0.78),
                          boxShadow: `0 12px 24px ${withAlpha(p.navyDeep, 0.34)}`,
                          display: "flex",
                          flexDirection: "column",
                          overflow: "hidden",
                        }}
                      >
                        <div
                          style={{
                            width: "100%",
                            height: miniPhotoH,
                            backgroundColor: withAlpha(p.dugout, 0.24),
                            backgroundImage: `linear-gradient(180deg, ${withAlpha(p.white, 0.24)} 0%, transparent 66%)`,
                            display: "flex",
                          }}
                        />
                        <div
                          style={{
                            width: "100%",
                            height: miniNameH,
                            backgroundColor: p.navy,
                            display: "flex",
                          }}
                        />
                        <div
                          style={{
                            width: "100%",
                            flex: 1,
                            backgroundColor: p.white,
                            display: "flex",
                          }}
                        />
                      </div>

                      {/* Mini 3D Portrait Layer */}
                      <div
                        style={{
                          position: "absolute",
                          top: -18,
                          left: 3,
                          width: miniW - 6,
                          height: miniPhotoH + 18,
                          overflow: "hidden",
                          display: "flex",
                          alignItems: "flex-end",
                          justifyContent: "center",
                        }}
                      >
                        {asset?.portrait ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={asset.portrait.uri}
                            alt=""
                            width={asset.portrait.isSquare ? 216 : 176}
                            height={asset.portrait.isSquare ? 216 : 216}
                            style={{
                              objectFit: "contain",
                              objectPosition: "bottom center",
                              marginBottom: -4,
                            }}
                          />
                        ) : (
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center",
                              width: 96,
                              height: 96,
                              borderRadius: 48,
                              marginBottom: 46,
                              backgroundColor: withAlpha(p.navyDeep, 0.65),
                              color: p.white,
                              fontSize: 34,
                              fontWeight: 700,
                            }}
                          >
                            {bp.webName.slice(0, 2).toUpperCase()}
                          </div>
                        )}
                      </div>

                      {/* Mini Club Crest Badge */}
                      {asset?.crestUri ? (
                        <div
                          style={{
                            position: "absolute",
                            top: 10,
                            left: 10,
                            width: 38,
                            height: 38,
                            borderRadius: 19,
                            backgroundColor: withAlpha(p.white, 0.96),
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            padding: 5,
                          }}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={asset.crestUri}
                            alt=""
                            width={28}
                            height={28}
                            style={{ objectFit: "contain" }}
                          />
                        </div>
                      ) : null}

                      {/* Mini Navy Nameplate */}
                      <div
                        style={{
                          position: "absolute",
                          top: miniPhotoH,
                          left: 3,
                          width: miniW - 6,
                          height: miniNameH,
                          backgroundColor: p.navy,
                          display: "flex",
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
                            height: 3,
                            backgroundColor: isTopBenchStar ? p.gold : p.pitch,
                            display: "flex",
                          }}
                        />
                        <div
                          style={{
                            display: "flex",
                            color: p.white,
                            fontSize: bp.webName.length > 10 ? 19 : 23,
                            fontWeight: 700,
                          }}
                        >
                          {bp.webName}
                        </div>
                      </div>

                      {/* Mini Points Floor */}
                      <div
                        style={{
                          position: "absolute",
                          top: miniPhotoH + miniNameH,
                          left: 3,
                          width: miniW - 6,
                          height: miniPtsH - 3,
                          backgroundColor: p.white,
                          borderBottomLeftRadius: 17,
                          borderBottomRightRadius: 17,
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          paddingLeft: 10,
                          paddingRight: 10,
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            width: "100%",
                            height: 44,
                            borderRadius: 11,
                            backgroundColor: isTopBenchStar
                              ? p.gold
                              : bp.points >= 4
                                ? p.navyDeep
                                : withAlpha(p.navy, 0.1),
                            color: isTopBenchStar
                              ? p.navyDeep
                              : bp.points >= 4
                                ? p.pitch
                                : p.navy,
                            fontSize: 22,
                            fontWeight: 700,
                          }}
                        >
                          {ptsText}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          /* Single Hero Spotlight Player Card (1:1 Parity with Admin Spotlight Modal) */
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
            {/* 5a. Frosted Glass Shell + Crisp Border (Drawn BEFORE cutout for 3D Head Pop-Out) */}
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
                borderColor: cardBorderColor,
                boxShadow: `0 18px 34px ${withAlpha(p.navyDeep, 0.36)}`,
                display: "flex",
                flexDirection: "column",
                overflow: "hidden",
              }}
            >
              {/* Upper Frosted Emerald Portrait Glass + Specular Glint */}
              <div
                style={{
                  width: "100%",
                  height: photoH,
                  backgroundColor: withAlpha(p.dugout, 0.24),
                  backgroundImage: `linear-gradient(180deg, ${withAlpha(p.white, 0.26)} 0%, transparent 65%)`,
                  display: "flex",
                  position: "relative",
                  overflow: "hidden",
                }}
              >
                {/* Admin Spotlight Diagonal Specular Glass Glint */}
                <svg
                  width={cardW}
                  height={photoH}
                  viewBox={`0 0 ${cardW} ${photoH}`}
                  style={{ position: "absolute", top: 0, left: 0 }}
                >
                  <polygon
                    points={`0,0 ${Math.round(cardW * 0.62)},0 ${Math.round(cardW * 0.24)},${photoH} 0,${photoH}`}
                    fill={withAlpha(p.white, 0.09)}
                  />
                </svg>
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

              {/* Nameplate Floor Backing */}
              <div
                style={{
                  width: "100%",
                  height: nameH,
                  backgroundColor: nameplateBg,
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

            {/* 5c. Circular Club Crest Badge in Top-Left Corner */}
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

            {/* 5d. Expressive Per-Kind Visual Storytelling Corner Badge (Top-Right) */}
            {renderCardKindBadge({
              kind: data.kind,
              badgeText: data.badgeText,
              p,
            })}

            {/* 5e. Nameplate (Official Warning Yellow on Sudden Injury | Royal Navy on Others) */}
            <div
              style={{
                position: "absolute",
                top: photoH,
                left: 3,
                width: cardW - 6,
                height: nameH,
                backgroundColor: nameplateBg,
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
                  backgroundColor: nameplateTopLine,
                  display: "flex",
                }}
              />
              <div
                style={{
                  display: "flex",
                  color: nameplateInk,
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

            {/* 5f. Pure White Bottom Fixtures Strip (GW15 / GW16 / GW17 FDR Pills) */}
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
        )}

        {/* 6. Official FPL Aqua-Blue-Violet Gradient Quote Box Underneath Card */}
        <div
          style={{
            position: "absolute",
            top: 768,
            left: 84,
            width: 912,
            minHeight: 214,
            borderRadius: 28,
            backgroundImage: `linear-gradient(96deg, ${p.fplBannerCyan} 0%, ${p.fplBannerBlue} 38%, ${p.fplBannerIndigo} 74%, ${p.fplBannerViolet} 100%)`,
            borderWidth: 2.5,
            borderStyle: "solid",
            borderColor: withAlpha(p.white, 0.58),
            boxShadow: `0 20px 40px ${withAlpha(p.navyDeep, 0.4)}`,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            paddingTop: 26,
            paddingBottom: 30,
            paddingLeft: 48,
            paddingRight: 48,
            gap: 16,
            overflow: "hidden",
          }}
        >
          {/* Subtle Decorative FPL Plum Quote Mark Watermark */}
          <svg
            width="76"
            height="58"
            viewBox="0 0 64 48"
            fill="none"
            style={{
              position: "absolute",
              top: 16,
              ...(isAr ? { left: 26 } : { right: 26 }),
              opacity: 0.14,
            }}
          >
            <path
              d="M14.8 46C6.4 46 1 39.8 1 30.2C1 18.2 9.4 7.4 23.2 2L27 8.4C18.4 12.6 14 18.4 13.4 24.4C14.8 24 16.4 23.8 17.8 23.8C24.4 23.8 29.2 28.6 29.2 35C29.2 41.4 23.2 46 14.8 46ZM48.8 46C40.4 46 35 39.8 35 30.2C35 18.2 43.4 7.4 57.2 2L61 8.4C52.4 12.6 48 18.4 47.4 24.4C48.8 24 50.4 23.8 51.8 23.8C58.4 23.8 63.2 28.6 63.2 35C63.2 41.4 57.2 46 48.8 46Z"
              fill={p.fplBannerInk}
            />
          </svg>

          {/* Iconic Deep FPL Plum Eyebrow Pill: تنبيه خاص من دكتور فانتازي */}
          <div
            style={{
              display: "flex",
              flexDirection: isAr ? "row-reverse" : "row",
              alignItems: "center",
              justifyContent: "center",
              gap: 10,
              paddingTop: 8,
              paddingBottom: 8,
              paddingLeft: 24,
              paddingRight: 24,
              borderRadius: 999,
              backgroundColor: p.fplBannerInk,
              boxShadow: `0 6px 16px ${withAlpha(p.fplBannerInk, 0.25)}`,
            }}
          >
            <div
              style={{
                width: 11,
                height: 11,
                borderRadius: 6,
                backgroundColor: isInjuryWarning ? p.fplWarnYellow : accent,
                display: "flex",
              }}
            />
            <div
              style={{
                display: "flex",
                color: p.white,
                fontSize: 23,
                fontWeight: 700,
                lineHeight: 1.15,
              }}
            >
              {quoteEyebrow}
            </div>
          </div>

          {/* Larger Bold High-Contrast FPL Deep Plum Single-Line Quote */}
          <div
            style={{
              display: "flex",
              color: p.fplBannerInk,
              fontSize: quoteFontSize,
              fontWeight: 700,
              lineHeight: 1.24,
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
