import fs from "node:fs";
import path from "node:path";
import React from "react";
import { ImageResponse } from "next/og";
import { LION_CROWN_D, LION_HEX_BODY_D } from "@/components/brand-icons";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { prepareArabicForSatori } from "@/lib/arabic-satori";
import { getPlayerImage } from "@/lib/player-image";
import { formatTenthsPrice } from "@/lib/price-changes-engine";
import { getTeamBadge } from "@/lib/team-badge";

export type PriceCardMode = "official" | "predictions";
export type PriceCardAspect = "portrait" | "og";

export type PriceCardPlayerRow = {
  id: number;
  code: number;
  webName: string;
  teamCode: number;
  teamShort: string;
  positionShort: string;
  oldCost: number;
  newCost: number;
  delta: number;
  priceChangePercent?: number;
  selectedByPercent?: number;
};

export type PriceCardInput = {
  locale: Locale;
  mode: PriceCardMode;
  aspect?: PriceCardAspect;
  gameweekId: number;
  dateLabel: string;
  risers: PriceCardPlayerRow[];
  fallers: PriceCardPlayerRow[];
};

type BroadcastPalette = {
  navyDeep: string;
  navy: string;
  navyLight: string;
  navySurface: string;
  pitch: string;
  pitchStrong: string;
  skyBright: string;
  danger: string;
  white: string;
  canvas: string;
  slate100: string;
  slate200: string;
  slate500: string;
  slate700: string;
  fdr1: string;
  fdr4: string;
  gold: string;
};

type PortraitAsset = {
  uri: string;
  isSquare: boolean;
};

// i18n-exempt: Satori/CSS font family identifier, never rendered as text.
const CARD_FONT_FAMILY = "IBM Plex Sans Arabic";

let cachedPalette: BroadcastPalette | null = null;
let cachedFonts: Array<{
  name: string;
  data: ArrayBuffer;
  weight: 500 | 700;
  style: "normal";
}> | null = null;

/**
 * Reads canonical Layer-1 color tokens directly from `src/app/globals.css`
 * once per process so the server-side PNG renderer stays 100% synced with the
 * site palette without duplicating colour literals in TypeScript.
 */
function loadBroadcastPalette(): BroadcastPalette {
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

  const pick = (name: string): string => tokenMap.get(name) ?? "transparent";

  cachedPalette = {
    navyDeep: pick("--color-navy-deep"),
    navy: pick("--color-navy"),
    navyLight: pick("--color-navy-light"),
    navySurface: pick("--color-navy-surface"),
    pitch: pick("--color-pitch"),
    pitchStrong: pick("--color-pitch-strong"),
    skyBright: pick("--color-sky-bright"),
    danger: pick("--color-danger"),
    white: pick("--color-white"),
    canvas: pick("--color-canvas"),
    slate100: pick("--color-slate-100"),
    slate200: pick("--color-slate-200"),
    slate500: pick("--color-slate-500"),
    slate700: pick("--color-slate-700"),
    fdr1: pick("--color-fdr-1"),
    fdr4: pick("--color-fdr-4"),
    gold: pick("--color-gold"),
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

function loadCardFonts() {
  if (cachedFonts) return cachedFonts;

  const font500Path = path.join(
    process.cwd(),
    "public",
    "fonts",
    "ibm-plex-arabic-500.ttf"
  );
  const font700Path = path.join(
    process.cwd(),
    "public",
    "fonts",
    "ibm-plex-arabic-700.ttf"
  );

  const list: Array<{
    name: string;
    data: ArrayBuffer;
    weight: 500 | 700;
    style: "normal";
  }> = [];

  if (fs.existsSync(font500Path)) {
    const buf = fs.readFileSync(font500Path);
    list.push({
      name: CARD_FONT_FAMILY,
      data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
      weight: 500,
      style: "normal",
    });
  }
  if (fs.existsSync(font700Path)) {
    const buf = fs.readFileSync(font700Path);
    list.push({
      name: CARD_FONT_FAMILY,
      data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
      weight: 700,
      style: "normal",
    });
  }

  cachedFonts = list;
  return list;
}

const ASSET_CACHE_TTL_MS = 30 * 60 * 1000;
const ASSET_CACHE_MAX_ENTRIES = 120;
const ASSET_FETCH_CONCURRENCY = 6;

const assetDataUriCache = new Map<string, { uri: string; expiresAt: number }>();
const assetInFlight = new Map<string, Promise<string | null>>();

function getCachedDataUri(url: string): string | null {
  const entry = assetDataUriCache.get(url);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    assetDataUriCache.delete(url);
    return null;
  }
  return entry.uri;
}

function setCachedDataUri(url: string, uri: string): void {
  if (assetDataUriCache.size >= ASSET_CACHE_MAX_ENTRIES) {
    const oldestKey = assetDataUriCache.keys().next().value;
    if (oldestKey) assetDataUriCache.delete(oldestKey);
  }
  assetDataUriCache.set(url, {
    uri,
    expiresAt: Date.now() + ASSET_CACHE_TTL_MS,
  });
}

async function fetchImageDataUriOnce(url: string): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        "user-agent": "DoctorFPL-CardBot/1.0",
      },
    });
    if (!res.ok) return null;
    const contentType = res.headers.get("content-type") || "image/png";
    if (!contentType.startsWith("image/")) return null;
    const arr = await res.arrayBuffer();
    if (arr.byteLength === 0 || arr.byteLength > 2_000_000) return null;
    const b64 = Buffer.from(arr).toString("base64");
    return `data:${contentType};base64,${b64}`;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchImageDataUri(url: string | null): Promise<string | null> {
  if (!url) return null;
  const cached = getCachedDataUri(url);
  if (cached) return cached;

  const existing = assetInFlight.get(url);
  if (existing) return existing;

  const promise = (async () => {
    let uri = await fetchImageDataUriOnce(url);
    if (!uri) {
      // Single quick retry for transient CDN hiccups
      uri = await fetchImageDataUriOnce(url);
    }
    if (uri) setCachedDataUri(url, uri);
    return uri;
  })().finally(() => {
    assetInFlight.delete(url);
  });

  assetInFlight.set(url, promise);
  return promise;
}

async function runWithConcurrency<T>(
  items: ReadonlyArray<T>,
  limit: number,
  worker: (item: T) => Promise<void>
): Promise<void> {
  let cursor = 0;
  const workers = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      while (cursor < items.length) {
        const idx = cursor;
        cursor += 1;
        await worker(items[idx]!);
      }
    }
  );
  await Promise.all(workers);
}

async function hydratePlayerAssets(
  players: ReadonlyArray<PriceCardPlayerRow>,
  preferHighRes: boolean
): Promise<{
  portraits: Map<number, PortraitAsset>;
  crests: Map<number, string>;
}> {
  const portraits = new Map<number, PortraitAsset>();
  const crests = new Map<number, string>();

  const uniquePlayerCodes = [
    ...new Set(players.map((p) => p.code).filter((c) => c > 0)),
  ];
  const uniqueTeamCodes = [
    ...new Set(players.map((p) => p.teamCode).filter((c) => c > 0)),
  ];

  type Task =
    | { kind: "player"; code: number }
    | { kind: "team"; teamCode: number };
  const tasks: Task[] = [
    ...uniqueTeamCodes.map((teamCode) => ({ kind: "team" as const, teamCode })),
    ...uniquePlayerCodes.map((code) => ({ kind: "player" as const, code })),
  ];

  await runWithConcurrency(tasks, ASSET_FETCH_CONCURRENCY, async (task) => {
    if (task.kind === "team") {
      const uri = await fetchImageDataUri(getTeamBadge(task.teamCode));
      if (uri) crests.set(task.teamCode, uri);
      return;
    }

    if (preferHighRes) {
      const hd = await fetchImageDataUri(getPlayerImage(task.code, 500));
      if (hd) {
        portraits.set(task.code, { uri: hd, isSquare: true });
        return;
      }
    }
    const std = await fetchImageDataUri(getPlayerImage(task.code, 110));
    if (std) {
      portraits.set(task.code, { uri: std, isSquare: false });
    }
  });

  return { portraits, crests };
}

function formatCardText(text: string, isAr: boolean): string {
  return isAr ? prepareArabicForSatori(text) : text;
}

function DirectionTriangle({
  direction,
  color,
  size = 16,
}: {
  direction: "rise" | "fall";
  color: string;
  size?: number;
}) {
  return (
    <svg
      viewBox="0 0 16 16"
      width={size}
      height={size}
      style={{ flexShrink: 0 }}
    >
      {direction === "rise" ? (
        <path fill={color} d="M8 2.5L14.5 13H1.5L8 2.5Z" />
      ) : (
        <path fill={color} d="M8 13.5L1.5 3H14.5L8 13.5Z" />
      )}
    </svg>
  );
}

/** Subtle Premier stepped-chevron geometric accent matching the Live Rank card. */
function HeroChevrons({
  color,
  width,
  height,
}: {
  color: string;
  width: number;
  height: number;
}) {
  const stroke = withAlpha(color, 0.1);
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      style={{
        position: "absolute",
        top: 0,
        right: 0,
      }}
    >
      {[0, 1, 2, 3, 4].map((i) => {
        const offset = i * 44;
        const x1 = width - 250 + offset;
        const x2 = width - 115 + offset;
        const midY = Math.round(height * 0.5);
        // i18n-exempt: SVG chevron path geometry
        const chevronPath = `M ${x1} 0 L ${x2} ${midY} L ${x1} ${height}`;
        return (
          <path
            key={i}
            d={chevronPath}
            fill="none"
            stroke={stroke}
            strokeWidth={3}
          />
        );
      })}
    </svg>
  );
}

function BrandLockup({
  palette,
  compact,
}: {
  palette: BroadcastPalette;
  compact: boolean;
}) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "row",
        alignItems: "center",
        gap: compact ? 12 : 14,
      }}
    >
      <svg
        viewBox="16 4 224 248"
        width={compact ? 40 : 46}
        height={compact ? 44 : 50}
      >
        <path fill={palette.pitch} fillRule="evenodd" d={LION_CROWN_D} />
        <path fill={palette.white} d={LION_HEX_BODY_D} />
      </svg>
      <div
        style={{
          display: "flex",
          flexDirection: "row",
          alignItems: "baseline",
          gap: 6,
          fontSize: compact ? 26 : 31,
          fontWeight: 700,
        }}
      >
        <span style={{ color: palette.white }}>
          {/* i18n-exempt: brand wordmark */}
          DOCTOR
        </span>
        <span style={{ color: palette.pitch }}>
          {/* i18n-exempt: brand acronym */}
          FPL
        </span>
      </div>
    </div>
  );
}

function SleekFooterPill({
  palette,
  footerUrl,
  overflowLabel,
  compact,
  height,
}: {
  palette: BroadcastPalette;
  footerUrl: string;
  overflowLabel: string | null;
  compact: boolean;
  height?: number;
}) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: compact ? 10 : 14,
        height,
        flexShrink: 0,
        paddingTop: compact ? 4 : 8,
        paddingBottom: compact ? 14 : 22,
        paddingLeft: 32,
        paddingRight: 32,
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "row",
          alignItems: "center",
          gap: 10,
          backgroundColor: palette.white,
          borderWidth: 1,
          borderStyle: "solid",
          borderColor: palette.slate200,
          borderRadius: 999,
          paddingTop: compact ? 7 : 9,
          paddingBottom: compact ? 7 : 9,
          paddingLeft: compact ? 18 : 24,
          paddingRight: compact ? 18 : 24,
          whiteSpace: "nowrap",
        }}
      >
        <svg
          viewBox="16 4 224 248"
          width={compact ? 19 : 22}
          height={compact ? 21 : 24}
        >
          <path fill={palette.pitch} fillRule="evenodd" d={LION_CROWN_D} />
          <path fill={palette.navy} d={LION_HEX_BODY_D} />
        </svg>
        <span
          style={{
            fontSize: compact ? 17 : 20,
            fontWeight: 700,
            color: palette.navy,
          }}
        >
          {footerUrl}
        </span>
      </div>

      {overflowLabel ? (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            backgroundColor: palette.navy,
            borderRadius: 999,
            paddingTop: compact ? 7 : 9,
            paddingBottom: compact ? 7 : 9,
            paddingLeft: compact ? 16 : 20,
            paddingRight: compact ? 16 : 20,
            fontSize: compact ? 16 : 18,
            fontWeight: 700,
            color: palette.white,
            whiteSpace: "nowrap",
          }}
        >
          {overflowLabel}
        </div>
      ) : null}
    </div>
  );
}

export type OfficialPosterTierKey =
  | "hero"
  | "standard"
  | "compact"
  | "dense"
  | "ultra";

export type OfficialTierSpec = {
  key: OfficialPosterTierKey;
  maxCols: number;
  headerHeight: number;
  headerPadTop: number;
  headerPadBottom: number;
  headerCompactBrand: boolean;
  headerTitleMarginTop: number;
  headerTitleSize: number;
  headerTitleGap: number;
  headerPillHeight: number;
  headerPillFontSize: number;
  bodyPadTop: number;
  bodyPadBottom: number;
  bodyPadX: number;
  sectionHeaderHeight: number;
  sectionTitleSize: number;
  sectionCountSize: number;
  sectionInnerGap: number;
  rowGap: number;
  colGap: number;
  dividerMarginY: number;
  footerHeight: number;
  footerCompact: boolean;
  cardRadius: number;
  cardPadTop: number;
  cardPadBottom: number;
  cardPadX: number;
  stageHeight: number;
  stageRadius: number;
  stageHeadroom: number;
  crestSize: number;
  crestInset: number;
  deltaFontSize: number;
  deltaPadY: number;
  deltaPadX: number;
  nameMarginTop: number;
  nameBlockHeight: number;
  nameBaseFontSize: number;
  nameMinFontSize: number;
  metaFontSize: number;
  capsuleMarginTop: number;
  capsuleHeight: number;
  capsuleRadius: number;
  capsuleFontSize: number;
};

const OFFICIAL_POSTER_WIDTH = 1080;
const OFFICIAL_POSTER_MIN_HEIGHT = 680;
const OFFICIAL_MAX_TOTAL_ROWS = 5;
const OFFICIAL_EMPTY_CARD_HEIGHT = 156;

const OFFICIAL_TIER_SPECS: Record<OfficialPosterTierKey, OfficialTierSpec> = {
  hero: {
    key: "hero",
    maxCols: 4,
    headerHeight: 236,
    headerPadTop: 26,
    headerPadBottom: 20,
    headerCompactBrand: false,
    headerTitleMarginTop: 14,
    headerTitleSize: 48,
    headerTitleGap: 12,
    headerPillHeight: 38,
    headerPillFontSize: 21,
    bodyPadTop: 26,
    bodyPadBottom: 18,
    bodyPadX: 40,
    sectionHeaderHeight: 38,
    sectionTitleSize: 24,
    sectionCountSize: 18,
    sectionInnerGap: 16,
    rowGap: 16,
    colGap: 16,
    dividerMarginY: 20,
    footerHeight: 78,
    footerCompact: false,
    cardRadius: 22,
    cardPadTop: 8,
    cardPadBottom: 14,
    cardPadX: 8,
    stageHeight: 204,
    stageRadius: 16,
    stageHeadroom: 10,
    crestSize: 34,
    crestInset: 10,
    deltaFontSize: 13,
    deltaPadY: 3,
    deltaPadX: 10,
    nameMarginTop: 11,
    nameBlockHeight: 48,
    nameBaseFontSize: 23,
    nameMinFontSize: 16,
    metaFontSize: 14,
    capsuleMarginTop: 11,
    capsuleHeight: 48,
    capsuleRadius: 13,
    capsuleFontSize: 19,
  },
  standard: {
    key: "standard",
    maxCols: 4,
    headerHeight: 228,
    headerPadTop: 24,
    headerPadBottom: 18,
    headerCompactBrand: false,
    headerTitleMarginTop: 12,
    headerTitleSize: 46,
    headerTitleGap: 12,
    headerPillHeight: 36,
    headerPillFontSize: 20,
    bodyPadTop: 22,
    bodyPadBottom: 16,
    bodyPadX: 38,
    sectionHeaderHeight: 34,
    sectionTitleSize: 23,
    sectionCountSize: 17,
    sectionInnerGap: 14,
    rowGap: 14,
    colGap: 14,
    dividerMarginY: 16,
    footerHeight: 74,
    footerCompact: false,
    cardRadius: 20,
    cardPadTop: 8,
    cardPadBottom: 12,
    cardPadX: 8,
    stageHeight: 174,
    stageRadius: 14,
    stageHeadroom: 9,
    crestSize: 32,
    crestInset: 9,
    deltaFontSize: 13,
    deltaPadY: 3,
    deltaPadX: 9,
    nameMarginTop: 9,
    nameBlockHeight: 46,
    nameBaseFontSize: 21,
    nameMinFontSize: 15,
    metaFontSize: 14,
    capsuleMarginTop: 9,
    capsuleHeight: 44,
    capsuleRadius: 12,
    capsuleFontSize: 18,
  },
  compact: {
    key: "compact",
    maxCols: 4,
    headerHeight: 214,
    headerPadTop: 22,
    headerPadBottom: 16,
    headerCompactBrand: false,
    headerTitleMarginTop: 10,
    headerTitleSize: 44,
    headerTitleGap: 10,
    headerPillHeight: 34,
    headerPillFontSize: 19,
    bodyPadTop: 18,
    bodyPadBottom: 14,
    bodyPadX: 36,
    sectionHeaderHeight: 32,
    sectionTitleSize: 21,
    sectionCountSize: 16,
    sectionInnerGap: 12,
    rowGap: 12,
    colGap: 14,
    dividerMarginY: 14,
    footerHeight: 70,
    footerCompact: true,
    cardRadius: 18,
    cardPadTop: 7,
    cardPadBottom: 10,
    cardPadX: 7,
    stageHeight: 148,
    stageRadius: 13,
    stageHeadroom: 8,
    crestSize: 30,
    crestInset: 8,
    deltaFontSize: 12,
    deltaPadY: 2,
    deltaPadX: 8,
    nameMarginTop: 8,
    nameBlockHeight: 44,
    nameBaseFontSize: 19,
    nameMinFontSize: 14,
    metaFontSize: 13,
    capsuleMarginTop: 8,
    capsuleHeight: 40,
    capsuleRadius: 11,
    capsuleFontSize: 17,
  },
  dense: {
    key: "dense",
    maxCols: 5,
    headerHeight: 198,
    headerPadTop: 20,
    headerPadBottom: 14,
    headerCompactBrand: true,
    headerTitleMarginTop: 8,
    headerTitleSize: 42,
    headerTitleGap: 10,
    headerPillHeight: 34,
    headerPillFontSize: 18,
    bodyPadTop: 16,
    bodyPadBottom: 12,
    bodyPadX: 36,
    sectionHeaderHeight: 28,
    sectionTitleSize: 20,
    sectionCountSize: 15,
    sectionInnerGap: 10,
    rowGap: 11,
    colGap: 12,
    dividerMarginY: 12,
    footerHeight: 66,
    footerCompact: true,
    cardRadius: 16,
    cardPadTop: 6,
    cardPadBottom: 9,
    cardPadX: 6,
    stageHeight: 128,
    stageRadius: 11,
    stageHeadroom: 6,
    crestSize: 26,
    crestInset: 7,
    deltaFontSize: 11,
    deltaPadY: 2,
    deltaPadX: 7,
    nameMarginTop: 7,
    nameBlockHeight: 40,
    nameBaseFontSize: 17,
    nameMinFontSize: 12,
    metaFontSize: 12,
    capsuleMarginTop: 7,
    capsuleHeight: 36,
    capsuleRadius: 10,
    capsuleFontSize: 15,
  },
  ultra: {
    key: "ultra",
    maxCols: 5,
    headerHeight: 192,
    headerPadTop: 18,
    headerPadBottom: 14,
    headerCompactBrand: true,
    headerTitleMarginTop: 8,
    headerTitleSize: 40,
    headerTitleGap: 8,
    headerPillHeight: 32,
    headerPillFontSize: 17,
    bodyPadTop: 14,
    bodyPadBottom: 10,
    bodyPadX: 36,
    sectionHeaderHeight: 26,
    sectionTitleSize: 19,
    sectionCountSize: 14,
    sectionInnerGap: 8,
    rowGap: 9,
    colGap: 12,
    dividerMarginY: 10,
    footerHeight: 62,
    footerCompact: true,
    cardRadius: 15,
    cardPadTop: 5,
    cardPadBottom: 8,
    cardPadX: 6,
    stageHeight: 108,
    stageRadius: 10,
    stageHeadroom: 5,
    crestSize: 24,
    crestInset: 6,
    deltaFontSize: 11,
    deltaPadY: 2,
    deltaPadX: 6,
    nameMarginTop: 6,
    nameBlockHeight: 36,
    nameBaseFontSize: 16,
    nameMinFontSize: 12,
    metaFontSize: 11,
    capsuleMarginTop: 6,
    capsuleHeight: 32,
    capsuleRadius: 9,
    capsuleFontSize: 14,
  },
};

export function computeExactOfficialCardHeight(spec: OfficialTierSpec): number {
  return (
    4 +
    spec.cardPadTop +
    spec.cardPadBottom +
    spec.stageHeight +
    spec.nameMarginTop +
    spec.nameBlockHeight +
    spec.capsuleMarginTop +
    spec.capsuleHeight
  );
}

/**
 * Splits a list of players into evenly balanced rows up to `maxCols` per row
 * so single-card orphan rows (like 4+4+1) never appear.
 */
export function chunkBalancedRows<T>(
  items: ReadonlyArray<T>,
  maxCols: number
): T[][] {
  const n = items.length;
  if (n === 0) return [];
  const safeMaxCols = Math.max(1, maxCols);
  const rowCount = Math.ceil(n / safeMaxCols);
  const base = Math.floor(n / rowCount);
  const extra = n % rowCount;
  const rows: T[][] = [];
  let cursor = 0;
  for (let r = 0; r < rowCount; r += 1) {
    const size = base + (r < extra ? 1 : 0);
    rows.push(items.slice(cursor, cursor + size));
    cursor += size;
  }
  return rows;
}

function allocatePlayersWithinRowBudget<T>(
  risers: ReadonlyArray<T>,
  fallers: ReadonlyArray<T>,
  maxCols: number,
  maxTotalRows: number
): {
  shownRisers: T[];
  shownFallers: T[];
  overflowCount: number;
} {
  const rNeeded = risers.length > 0 ? Math.ceil(risers.length / maxCols) : 0;
  const fNeeded = fallers.length > 0 ? Math.ceil(fallers.length / maxCols) : 0;

  if (rNeeded + fNeeded <= maxTotalRows) {
    return {
      shownRisers: risers.slice(),
      shownFallers: fallers.slice(),
      overflowCount: 0,
    };
  }

  let rRows = 0;
  let fRows = 0;
  if (risers.length === 0) {
    fRows = maxTotalRows;
  } else if (fallers.length === 0) {
    rRows = maxTotalRows;
  } else {
    rRows = 1;
    fRows = 1;
    let remaining = Math.max(0, maxTotalRows - 2);
    while (remaining > 0) {
      const rUnshown = Math.max(0, risers.length - rRows * maxCols);
      const fUnshown = Math.max(0, fallers.length - fRows * maxCols);
      if (rUnshown === 0 && fUnshown === 0) break;
      if (rUnshown >= fUnshown) rRows += 1;
      else fRows += 1;
      remaining -= 1;
    }
  }

  const shownRisers = risers.slice(0, rRows * maxCols);
  const shownFallers = fallers.slice(0, fRows * maxCols);
  const overflowCount =
    Math.max(0, risers.length - shownRisers.length) +
    Math.max(0, fallers.length - shownFallers.length);

  return { shownRisers, shownFallers, overflowCount };
}

function computeOfficialCardWidthForSection(
  maxRowLen: number,
  spec: OfficialTierSpec
): number {
  const safeCols = Math.max(1, maxRowLen);
  const innerWidth = OFFICIAL_POSTER_WIDTH - spec.bodyPadX * 2;
  const maxAllowed = Math.floor(
    (innerWidth - (safeCols - 1) * spec.colGap) / safeCols
  );

  let preferred: number;
  if (spec.key === "hero") {
    preferred =
      safeCols >= 4 ? 238 : safeCols === 3 ? 268 : safeCols === 2 ? 288 : 310;
  } else if (spec.key === "standard") {
    preferred =
      safeCols >= 4 ? 240 : safeCols === 3 ? 262 : safeCols === 2 ? 280 : 296;
  } else if (spec.key === "compact") {
    preferred =
      safeCols >= 4 ? 240 : safeCols === 3 ? 256 : safeCols === 2 ? 270 : 284;
  } else if (spec.key === "dense") {
    preferred =
      safeCols >= 5
        ? 192
        : safeCols === 4
          ? 212
          : safeCols === 3
            ? 224
            : safeCols === 2
              ? 236
              : 248;
  } else {
    preferred =
      safeCols >= 5
        ? 192
        : safeCols === 4
          ? 206
          : safeCols === 3
            ? 216
            : safeCols === 2
              ? 226
              : 236;
  }

  return Math.min(preferred, maxAllowed);
}

export type OfficialPosterLayoutPlan<T> = {
  tier: OfficialTierSpec;
  useSideBySideSplit: boolean;
  shownRisers: T[];
  shownFallers: T[];
  overflowCount: number;
  riserRows: T[][];
  fallerRows: T[][];
  totalGridRows: number;
  cardHeight: number;
  riserCardWidth: number;
  fallerCardWidth: number;
  splitCardWidth: number;
  bodyContentHeight: number;
  requiredPosterHeight: number;
  width: number;
  height: number;
};

/**
 * Computes an exact, collision-proof layout for the Official Price Changes
 * portrait poster. Selects the largest card tier that cleanly fits all players
 * (up to 5 rows / 25 players) and guarantees `height >= requiredPosterHeight`
 * so cards never overlap the hero headline or footer pill.
 */
export function planOfficialPosterLayout<T>(
  risers: ReadonlyArray<T>,
  fallers: ReadonlyArray<T>
): OfficialPosterLayoutPlan<T> {
  const useSideBySideSplit =
    risers.length > 0 &&
    fallers.length > 0 &&
    risers.length <= 2 &&
    fallers.length <= 2;

  let tier: OfficialTierSpec;
  let shownRisers: T[];
  let shownFallers: T[];
  let overflowCount = 0;

  if (risers.length === 0 && fallers.length === 0) {
    tier = OFFICIAL_TIER_SPECS.hero;
    shownRisers = [];
    shownFallers = [];
  } else if (useSideBySideSplit) {
    tier = OFFICIAL_TIER_SPECS.hero;
    shownRisers = risers.slice();
    shownFallers = fallers.slice();
  } else {
    const rowsAt4 =
      (risers.length > 0 ? Math.ceil(risers.length / 4) : 0) +
      (fallers.length > 0 ? Math.ceil(fallers.length / 4) : 0);
    const rowsAt5 =
      (risers.length > 0 ? Math.ceil(risers.length / 5) : 0) +
      (fallers.length > 0 ? Math.ceil(fallers.length / 5) : 0);

    if (rowsAt4 <= 1) {
      tier = OFFICIAL_TIER_SPECS.hero;
      shownRisers = risers.slice();
      shownFallers = fallers.slice();
    } else if (rowsAt4 <= 2) {
      tier = OFFICIAL_TIER_SPECS.standard;
      shownRisers = risers.slice();
      shownFallers = fallers.slice();
    } else if (rowsAt4 <= 3) {
      tier = OFFICIAL_TIER_SPECS.compact;
      shownRisers = risers.slice();
      shownFallers = fallers.slice();
    } else if (rowsAt5 <= 4) {
      tier = OFFICIAL_TIER_SPECS.dense;
      shownRisers = risers.slice();
      shownFallers = fallers.slice();
    } else {
      tier = OFFICIAL_TIER_SPECS.ultra;
      const allocated = allocatePlayersWithinRowBudget(
        risers,
        fallers,
        tier.maxCols,
        OFFICIAL_MAX_TOTAL_ROWS
      );
      shownRisers = allocated.shownRisers;
      shownFallers = allocated.shownFallers;
      overflowCount = allocated.overflowCount;
    }
  }

  const riserRows = useSideBySideSplit
    ? []
    : chunkBalancedRows(shownRisers, tier.maxCols);
  const fallerRows = useSideBySideSplit
    ? []
    : chunkBalancedRows(shownFallers, tier.maxCols);

  const totalGridRows =
    shownRisers.length === 0 && shownFallers.length === 0
      ? 0
      : useSideBySideSplit
        ? 1
        : riserRows.length + fallerRows.length;

  const cardHeight = computeExactOfficialCardHeight(tier);
  const splitCardWidth =
    shownRisers.length + shownFallers.length === 4 ? 226 : 248;

  const maxRiserCols = riserRows.reduce((m, r) => Math.max(m, r.length), 1);
  const maxFallerCols = fallerRows.reduce((m, r) => Math.max(m, r.length), 1);
  const riserCardWidth = computeOfficialCardWidthForSection(maxRiserCols, tier);
  const fallerCardWidth = computeOfficialCardWidthForSection(
    maxFallerCols,
    tier
  );

  let bodyContentHeight = 0;
  if (shownRisers.length === 0 && shownFallers.length === 0) {
    bodyContentHeight = OFFICIAL_EMPTY_CARD_HEIGHT;
  } else if (useSideBySideSplit) {
    bodyContentHeight =
      tier.sectionHeaderHeight + tier.sectionInnerGap + cardHeight;
  } else {
    const measureSection = (rowsCount: number): number => {
      if (rowsCount <= 0) return 0;
      return (
        tier.sectionHeaderHeight +
        tier.sectionInnerGap +
        rowsCount * cardHeight +
        Math.max(0, rowsCount - 1) * tier.rowGap
      );
    };
    const rHeight = measureSection(riserRows.length);
    const fHeight = measureSection(fallerRows.length);
    const dividerHeight =
      riserRows.length > 0 && fallerRows.length > 0
        ? tier.dividerMarginY * 2 + 2
        : 0;
    bodyContentHeight = rHeight + dividerHeight + fHeight;
  }

  const requiredPosterHeight =
    tier.headerHeight +
    tier.bodyPadTop +
    bodyContentHeight +
    tier.bodyPadBottom +
    tier.footerHeight;

  const height = Math.max(OFFICIAL_POSTER_MIN_HEIGHT, requiredPosterHeight);

  return {
    tier,
    useSideBySideSplit,
    shownRisers,
    shownFallers,
    overflowCount,
    riserRows,
    fallerRows,
    totalGridRows,
    cardHeight,
    riserCardWidth,
    fallerCardWidth,
    splitCardWidth,
    bodyContentHeight,
    requiredPosterHeight,
    width: OFFICIAL_POSTER_WIDTH,
    height,
  };
}

function SectionDotHeader({
  title,
  count,
  direction,
  isAr,
  palette,
  spec,
}: {
  title: string;
  count: number;
  direction: "rise" | "fall";
  isAr: boolean;
  palette: BroadcastPalette;
  spec: OfficialTierSpec;
}) {
  const dotColor = direction === "rise" ? palette.pitch : palette.danger;
  const textColor = direction === "rise" ? palette.navy : palette.danger;
  const countBg =
    direction === "rise"
      ? withAlpha(palette.pitch, 0.2)
      : withAlpha(palette.danger, 0.14);
  const countInk = direction === "rise" ? palette.pitchStrong : palette.danger;
  const dotSize = spec.sectionTitleSize >= 22 ? 12 : 10;

  return (
    <div
      style={{
        display: "flex",
        flexDirection: isAr ? "row-reverse" : "row",
        alignItems: "center",
        justifyContent: "center",
        height: spec.sectionHeaderHeight,
        flexShrink: 0,
        gap: 10,
      }}
    >
      <div
        style={{
          width: dotSize,
          height: dotSize,
          borderRadius: 999,
          backgroundColor: dotColor,
        }}
      />
      <span
        style={{
          fontSize: spec.sectionTitleSize,
          fontWeight: 700,
          color: textColor,
          letterSpacing: isAr ? 0 : 0.6,
          whiteSpace: "nowrap",
        }}
      >
        {formatCardText(title, isAr)}
      </span>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: countBg,
          color: countInk,
          borderRadius: 999,
          paddingTop: 2,
          paddingBottom: 2,
          paddingLeft: 10,
          paddingRight: 10,
          fontSize: spec.sectionCountSize,
          fontWeight: 700,
        }}
      >
        {String(count)}
      </div>
    </div>
  );
}

/**
 * Live-Rank-style vertical player showcase card for Official Price Changes:
 * - White rounded frame with thin Mint (riser) or Crimson (faller) border
 * - Dark Royal Navy studio portrait box with club crest top-left, +/-£0.1m pill
 *   top-right, and high-res completely uncropped player cutout
 * - Centered bold webName + CLUB · POS with auto-shrinking typography for long names
 * - Solid bold bottom price capsule (£old → £new)
 */
function OfficialPortraitCard({
  player,
  direction,
  cardWidth,
  cardHeight,
  spec,
  palette,
  portrait,
  crestUri,
}: {
  player: PriceCardPlayerRow;
  direction: "rise" | "fall";
  cardWidth: number;
  cardHeight: number;
  spec: OfficialTierSpec;
  palette: BroadcastPalette;
  portrait: PortraitAsset | null;
  crestUri: string | null;
}) {
  const isRise = direction === "rise";
  const borderColor = isRise
    ? withAlpha(palette.pitchStrong, 0.48)
    : withAlpha(palette.danger, 0.55);
  const deltaSign = isRise ? "+" : "-";
  const deltaText = `${deltaSign}${formatTenthsPrice(Math.abs(player.delta || 1))}`;
  const priceTransition = `${formatTenthsPrice(player.oldCost)} → ${formatTenthsPrice(player.newCost)}`;

  const innerStageW = Math.max(80, cardWidth - spec.cardPadX * 2 - 4);
  const maxPortraitH = Math.max(40, spec.stageHeight - spec.stageHeadroom);
  const portraitH = portrait
    ? portrait.isSquare
      ? Math.min(maxPortraitH, innerStageW)
      : maxPortraitH
    : 0;
  const portraitW = portrait
    ? portrait.isSquare
      ? portraitH
      : Math.round(portraitH * (110 / 140))
    : 0;

  const availableNameW = Math.max(80, innerStageW - 8);
  const estimatedFitFont = Math.floor(
    availableNameW / Math.max(1, player.webName.length * 0.6)
  );
  const nameFontSize = Math.max(
    spec.nameMinFontSize,
    Math.min(spec.nameBaseFontSize, estimatedFitFont)
  );

  const capsuleInnerW = Math.max(80, innerStageW - 12);
  const capsuleFitFont = Math.floor(
    capsuleInnerW / Math.max(1, priceTransition.length * 0.56)
  );
  const capsuleFontSize = Math.max(
    12,
    Math.min(spec.capsuleFontSize, capsuleFitFont)
  );

  return (
    <div
      key={`official-${direction}-${player.id}`}
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        width: cardWidth,
        height: cardHeight,
        flexShrink: 0,
        backgroundColor: palette.white,
        borderRadius: spec.cardRadius,
        borderWidth: 2,
        borderStyle: "solid",
        borderColor,
        paddingTop: spec.cardPadTop,
        paddingBottom: spec.cardPadBottom,
        paddingLeft: spec.cardPadX,
        paddingRight: spec.cardPadX,
      }}
    >
      {/* Top Dark Studio Portrait Stage */}
      <div
        style={{
          display: "flex",
          position: "relative",
          alignItems: "flex-end",
          justifyContent: "center",
          width: "100%",
          height: spec.stageHeight,
          flexShrink: 0,
          borderRadius: spec.stageRadius,
          backgroundImage: `linear-gradient(180deg, ${palette.navyLight} 0%, ${palette.navyDeep} 100%)`,
          overflow: "hidden",
        }}
      >
        {/* High-res Uncropped Player Portrait */}
        {portrait ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={portrait.uri}
            alt=""
            width={portraitW}
            height={portraitH}
            style={{
              objectFit: "contain",
            }}
          />
        ) : crestUri ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={crestUri}
            alt=""
            width={Math.round(spec.stageHeight * 0.45)}
            height={Math.round(spec.stageHeight * 0.45)}
            style={{
              objectFit: "contain",
              marginBottom: Math.round(spec.stageHeight * 0.24),
            }}
          />
        ) : null}

        {/* Club Crest (Top-Left) */}
        {crestUri ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={crestUri}
            alt=""
            width={spec.crestSize}
            height={spec.crestSize}
            style={{
              position: "absolute",
              top: spec.crestInset,
              left: spec.crestInset,
              objectFit: "contain",
            }}
          />
        ) : null}

        {/* Delta Pill (+£0.1m / -£0.1m Top-Right) */}
        <div
          style={{
            display: "flex",
            position: "absolute",
            top: spec.crestInset,
            right: spec.crestInset,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: isRise ? palette.pitch : palette.danger,
            color: isRise ? palette.navyDeep : palette.white,
            borderRadius: 999,
            paddingTop: spec.deltaPadY,
            paddingBottom: spec.deltaPadY,
            paddingLeft: spec.deltaPadX,
            paddingRight: spec.deltaPadX,
            fontSize: spec.deltaFontSize,
            fontWeight: 700,
            whiteSpace: "nowrap",
          }}
        >
          {deltaText}
        </div>
      </div>

      {/* Player Name & Club/Pos Meta */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          width: "100%",
          height: spec.nameBlockHeight,
          flexShrink: 0,
          marginTop: spec.nameMarginTop,
          paddingLeft: 4,
          paddingRight: 4,
          gap: 2,
          overflow: "hidden",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "center",
            maxWidth: "100%",
            overflow: "hidden",
            fontSize: nameFontSize,
            fontWeight: 700,
            color: palette.navy,
            lineHeight: 1.15,
            whiteSpace: "nowrap",
          }}
        >
          {player.webName}
        </div>
        <div
          style={{
            display: "flex",
            justifyContent: "center",
            fontSize: spec.metaFontSize,
            fontWeight: 500,
            color: palette.slate500,
            lineHeight: 1.15,
            whiteSpace: "nowrap",
          }}
        >
          {`${player.teamShort} · ${player.positionShort}`}
        </div>
      </div>

      {/* Bold Solid Bottom Price Transition Capsule */}
      <div
        style={{
          display: "flex",
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          width: "100%",
          height: spec.capsuleHeight,
          flexShrink: 0,
          marginTop: spec.capsuleMarginTop,
          borderRadius: spec.capsuleRadius,
          backgroundColor: isRise ? palette.pitchStrong : palette.danger,
          color: palette.white,
          fontSize: capsuleFontSize,
          fontWeight: 700,
          whiteSpace: "nowrap",
        }}
      >
        <span>{priceTransition}</span>
      </div>
    </div>
  );
}

type ListDensitySpec = {
  rowHeight: number;
  rowGap: number;
  avatarBox: number;
  padY: number;
  padLeft: number;
  padRight: number;
  gap: number;
  nameSize: number;
  metaSize: number;
  crestSize: number;
  badgeSize: number;
  badgePadY: number;
  badgePadX: number;
  triangleSize: number;
  radius: number;
};

function resolveListDensitySpec(
  isOg: boolean,
  maxRows: number
): ListDensitySpec {
  if (isOg) {
    return {
      rowHeight: 74,
      rowGap: 8,
      avatarBox: 56,
      padY: 8,
      padLeft: 11,
      padRight: 13,
      gap: 10,
      nameSize: 20,
      metaSize: 15,
      crestSize: 18,
      badgeSize: 18,
      badgePadY: 6,
      badgePadX: 10,
      triangleSize: 13,
      radius: 16,
    };
  }
  if (maxRows >= 9) {
    return {
      rowHeight: 62,
      rowGap: 7,
      avatarBox: 48,
      padY: 6,
      padLeft: 10,
      padRight: 12,
      gap: 9,
      nameSize: 18,
      metaSize: 13,
      crestSize: 16,
      badgeSize: 17,
      badgePadY: 5,
      badgePadX: 9,
      triangleSize: 12,
      radius: 14,
    };
  }
  if (maxRows >= 6) {
    return {
      rowHeight: 74,
      rowGap: 9,
      avatarBox: 56,
      padY: 8,
      padLeft: 11,
      padRight: 13,
      gap: 10,
      nameSize: 20,
      metaSize: 15,
      crestSize: 18,
      badgeSize: 19,
      badgePadY: 6,
      badgePadX: 10,
      triangleSize: 13,
      radius: 16,
    };
  }
  return {
    rowHeight: 90,
    rowGap: 11,
    avatarBox: 68,
    padY: 10,
    padLeft: 14,
    padRight: 16,
    gap: 14,
    nameSize: 23,
    metaSize: 17,
    crestSize: 20,
    badgeSize: 21,
    badgePadY: 8,
    badgePadX: 13,
    triangleSize: 15,
    radius: 18,
  };
}

/**
 * Compact horizontal row item used for Predictions (up to 20 players) and
 * OG landscape cards. Portrait container fits the full 110x140 cutout head-to-
 * jersey with headroom above the player's head so faces are NEVER cropped.
 */
function renderListPlayerItem({
  player,
  direction,
  mode,
  density,
  palette,
  portrait,
  crestUri,
}: {
  player: PriceCardPlayerRow;
  direction: "rise" | "fall";
  mode: PriceCardMode;
  density: ListDensitySpec;
  palette: BroadcastPalette;
  portrait: PortraitAsset | null;
  crestUri: string | null;
}) {
  const accent = direction === "rise" ? palette.pitchStrong : palette.danger;
  const pillBg =
    direction === "rise"
      ? withAlpha(palette.pitch, 0.16)
      : withAlpha(palette.danger, 0.13);
  const pillBorder =
    direction === "rise"
      ? withAlpha(palette.pitchStrong, 0.35)
      : withAlpha(palette.danger, 0.3);

  const mainBadgeText =
    mode === "official"
      ? `${formatTenthsPrice(player.oldCost)} → ${formatTenthsPrice(player.newCost)}`
      : `${direction === "rise" ? "+" : ""}${Math.round(player.priceChangePercent ?? 0)}%`;

  const secondaryPrice =
    mode === "predictions" ? formatTenthsPrice(player.newCost) : null;

  // Fit full 110x140 cutout inside square frame with top headroom — zero cropped faces!
  const imgH = density.avatarBox - 4;
  const imgW = portrait?.isSquare
    ? imgH
    : Math.round(imgH * (110 / 140));
  const scaledNameSize =
    player.webName.length > 15
      ? Math.max(14, density.nameSize - 4)
      : player.webName.length > 12
        ? Math.max(15, density.nameSize - 2)
        : density.nameSize;

  return (
    <div
      key={`list-${direction}-${player.id}`}
      style={{
        display: "flex",
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 10,
        backgroundColor: palette.white,
        borderRadius: density.radius,
        borderWidth: 1,
        borderStyle: "solid",
        borderColor: palette.slate200,
        paddingTop: density.padY,
        paddingBottom: density.padY,
        paddingLeft: density.padLeft,
        paddingRight: density.padRight,
        height: density.rowHeight,
        flexShrink: 0,
        width: "100%",
      }}
    >
      {/* Left: Uncropped Full-Head Portrait + Club Crest + Name */}
      <div
        style={{
          display: "flex",
          flexDirection: "row",
          alignItems: "center",
          gap: density.gap,
          flex: 1,
          minWidth: 0,
          overflow: "hidden",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "flex-end",
            justifyContent: "center",
            width: density.avatarBox,
            height: density.avatarBox,
            borderRadius: Math.max(10, density.radius - 4),
            backgroundColor: palette.slate100,
            borderWidth: 1,
            borderStyle: "solid",
            borderColor: palette.slate200,
            overflow: "hidden",
            flexShrink: 0,
            paddingTop: 4,
          }}
        >
          {portrait ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={portrait.uri}
              alt=""
              width={imgW}
              height={imgH}
              style={{
                objectFit: "contain",
              }}
            />
          ) : crestUri ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={crestUri}
              alt=""
              width={Math.round(density.avatarBox * 0.65)}
              height={Math.round(density.avatarBox * 0.65)}
              style={{ objectFit: "contain", marginBottom: 6 }}
            />
          ) : null}
        </div>

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 2,
            minWidth: 0,
            overflow: "hidden",
          }}
        >
          <div
            style={{
              display: "flex",
              fontSize: scaledNameSize,
              fontWeight: 700,
              color: palette.navy,
              lineHeight: 1.15,
              whiteSpace: "nowrap",
              overflow: "hidden",
            }}
          >
            {player.webName}
          </div>
          <div
            style={{
              display: "flex",
              flexDirection: "row",
              alignItems: "center",
              gap: 6,
              fontSize: density.metaSize,
              fontWeight: 500,
              color: palette.slate500,
              whiteSpace: "nowrap",
            }}
          >
            {crestUri ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={crestUri}
                alt=""
                width={density.crestSize}
                height={density.crestSize}
                style={{ objectFit: "contain" }}
              />
            ) : null}
            <span>{`${player.teamShort} · ${player.positionShort}`}</span>
            {secondaryPrice ? <span>{`· ${secondaryPrice}`}</span> : null}
          </div>
        </div>
      </div>

      {/* Right: Crisp Direction Triangle SVG + Price/Progress Pill */}
      <div
        style={{
          display: "flex",
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
          backgroundColor: pillBg,
          borderWidth: 1,
          borderStyle: "solid",
          borderColor: pillBorder,
          borderRadius: 11,
          paddingTop: density.badgePadY,
          paddingBottom: density.badgePadY,
          paddingLeft: density.badgePadX,
          paddingRight: density.badgePadX,
          color: accent,
          fontSize: density.badgeSize,
          fontWeight: 700,
          whiteSpace: "nowrap",
          flexShrink: 0,
        }}
      >
        <DirectionTriangle
          direction={direction}
          color={accent}
          size={density.triangleSize}
        />
        <span>{mainBadgeText}</span>
      </div>
    </div>
  );
}

/**
 * Renders the Live-Rank-inspired vertical portrait card poster for Official
 * FPL Price Changes (`mode === "official"` & `aspect === "portrait"`).
 * Automatically adapts card scale and column density (up to 5 columns x 5 rows)
 * so high-volume nights display every mover cleanly with zero overlap.
 */
async function renderOfficialPortraitPoster(
  input: PriceCardInput,
  palette: BroadcastPalette,
  fonts: ReturnType<typeof loadCardFonts>
): Promise<ImageResponse> {
  const copy = getDictionary(input.locale).social;
  const isAr = input.locale === "ar";
  const plan = planOfficialPosterLayout(input.risers, input.fallers);
  const {
    tier,
    useSideBySideSplit,
    shownRisers,
    shownFallers,
    overflowCount,
    riserRows,
    fallerRows,
    cardHeight,
    riserCardWidth,
    fallerCardWidth,
    splitCardWidth,
    width,
    height,
  } = plan;

  const { portraits, crests } = await hydratePlayerAssets(
    [...shownRisers, ...shownFallers],
    true
  );

  const heroTitleText = formatCardText(copy.cardTitleOfficial, isAr);
  const overflowLabel =
    overflowCount > 0
      ? formatCardText(
          format(copy.cardMoreCount, { count: overflowCount }),
          isAr
        )
      : null;

  return new ImageResponse(
    (
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          width,
          height,
          backgroundColor: palette.canvas,
          fontFamily: CARD_FONT_FAMILY,
        }}
      >
        {/* Top Royal Broadcast Navy Hero Arena (Live Rank Signature Style) */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            position: "relative",
            width: "100%",
            height: tier.headerHeight,
            flexShrink: 0,
            backgroundImage: `linear-gradient(135deg, ${palette.navyDeep} 0%, ${palette.navy} 62%, ${palette.navyLight} 100%)`,
            paddingTop: tier.headerPadTop,
            paddingBottom: tier.headerPadBottom,
            paddingLeft: 44,
            paddingRight: 44,
            borderBottomWidth: 5,
            borderBottomStyle: "solid",
            borderBottomColor: palette.pitch,
            overflow: "hidden",
          }}
        >
          <HeroChevrons
            color={palette.pitch}
            width={width}
            height={tier.headerHeight}
          />

          {/* Top Bar: DOCTOR FPL Lockup | Vibrant Mint Date Pill */}
          <div
            style={{
              display: "flex",
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              width: "100%",
              flexShrink: 0,
            }}
          >
            <BrandLockup palette={palette} compact={tier.headerCompactBrand} />

            <div
              style={{
                display: "flex",
                alignItems: "center",
                backgroundColor: palette.pitch,
                color: palette.navyDeep,
                borderRadius: 999,
                paddingTop: tier.headerCompactBrand ? 5 : 6,
                paddingBottom: tier.headerCompactBrand ? 5 : 6,
                paddingLeft: tier.headerCompactBrand ? 16 : 18,
                paddingRight: tier.headerCompactBrand ? 16 : 18,
                fontSize: tier.headerCompactBrand ? 17 : 19,
                fontWeight: 700,
                whiteSpace: "nowrap",
              }}
            >
              {input.dateLabel}
            </div>
          </div>

          {/* Centered Bold Broadcast Headline */}
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              width: "100%",
              marginTop: tier.headerTitleMarginTop,
              gap: tier.headerTitleGap,
            }}
          >
            <div
              style={{
                display: "flex",
                fontSize: tier.headerTitleSize,
                fontWeight: 700,
                color: palette.white,
                lineHeight: 1.15,
                whiteSpace: "nowrap",
              }}
            >
              {heroTitleText}
            </div>

            {/* Crisp Centered Riser / Faller Count Pills */}
            <div
              style={{
                display: "flex",
                flexDirection: "row",
                alignItems: "center",
                gap: 12,
              }}
            >
              <div
                style={{
                  display: "flex",
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  height: tier.headerPillHeight,
                  gap: 8,
                  backgroundColor: withAlpha(palette.pitch, 0.2),
                  borderWidth: 1,
                  borderStyle: "solid",
                  borderColor: withAlpha(palette.pitch, 0.45),
                  color: palette.pitch,
                  borderRadius: 999,
                  paddingLeft: 16,
                  paddingRight: 16,
                  fontSize: tier.headerPillFontSize,
                  fontWeight: 700,
                }}
              >
                <DirectionTriangle
                  direction="rise"
                  color={palette.pitch}
                  size={14}
                />
                <span>{String(input.risers.length)}</span>
              </div>

              <div
                style={{
                  display: "flex",
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  height: tier.headerPillHeight,
                  gap: 8,
                  backgroundColor: palette.danger,
                  color: palette.white,
                  borderRadius: 999,
                  paddingLeft: 16,
                  paddingRight: 16,
                  fontSize: tier.headerPillFontSize,
                  fontWeight: 700,
                }}
              >
                <DirectionTriangle
                  direction="fall"
                  color={palette.white}
                  size={14}
                />
                <span>{String(input.fallers.length)}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Main Studio Body: Vertical Player Portrait Cards */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            flex: 1,
            paddingTop: tier.bodyPadTop,
            paddingBottom: tier.bodyPadBottom,
            paddingLeft: tier.bodyPadX,
            paddingRight: tier.bodyPadX,
          }}
        >
          {shownRisers.length === 0 && shownFallers.length === 0 ? (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                width: "100%",
                height: OFFICIAL_EMPTY_CARD_HEIGHT,
                backgroundColor: palette.white,
                borderRadius: 22,
                borderWidth: 1,
                borderStyle: "solid",
                borderColor: palette.slate200,
                fontSize: 24,
                fontWeight: 700,
                color: palette.slate500,
              }}
            >
              {formatCardText(copy.cardNoRisers, isAr)}
            </div>
          ) : useSideBySideSplit ? (
            /* Exact Live Rank Split Row: Risers half | vertical divider | Fallers half */
            <div
              style={{
                display: "flex",
                flexDirection: isAr ? "row-reverse" : "row",
                alignItems: "stretch",
                justifyContent: "center",
                width: "100%",
                gap: 22,
              }}
            >
              {/* Risers Half */}
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  flex: shownRisers.length,
                  gap: tier.sectionInnerGap,
                }}
              >
                <SectionDotHeader
                  title={copy.cardRisersHeading}
                  count={input.risers.length}
                  direction="rise"
                  isAr={isAr}
                  palette={palette}
                  spec={tier}
                />
                <div
                  style={{
                    display: "flex",
                    flexDirection: "row",
                    justifyContent: "center",
                    gap: tier.colGap,
                  }}
                >
                  {shownRisers.map((player) => (
                    <OfficialPortraitCard
                      key={`split-r-${player.id}`}
                      player={player}
                      direction="rise"
                      cardWidth={splitCardWidth}
                      cardHeight={cardHeight}
                      spec={tier}
                      palette={palette}
                      portrait={portraits.get(player.code) ?? null}
                      crestUri={crests.get(player.teamCode) ?? null}
                    />
                  ))}
                </div>
              </div>

              {/* Crisp Vertical Center Divider */}
              <div
                style={{
                  width: 2,
                  backgroundColor: palette.slate200,
                  marginTop: 10,
                  marginBottom: 10,
                }}
              />

              {/* Fallers Half */}
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  flex: shownFallers.length,
                  gap: tier.sectionInnerGap,
                }}
              >
                <SectionDotHeader
                  title={copy.cardFallersHeading}
                  count={input.fallers.length}
                  direction="fall"
                  isAr={isAr}
                  palette={palette}
                  spec={tier}
                />
                <div
                  style={{
                    display: "flex",
                    flexDirection: "row",
                    justifyContent: "center",
                    gap: tier.colGap,
                  }}
                >
                  {shownFallers.map((player) => (
                    <OfficialPortraitCard
                      key={`split-f-${player.id}`}
                      player={player}
                      direction="fall"
                      cardWidth={splitCardWidth}
                      cardHeight={cardHeight}
                      spec={tier}
                      palette={palette}
                      portrait={portraits.get(player.code) ?? null}
                      crestUri={crests.get(player.teamCode) ?? null}
                    />
                  ))}
                </div>
              </div>
            </div>
          ) : (
            /* Single-Side or Stacked Multi-Row Sections */
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                width: "100%",
              }}
            >
              {shownRisers.length > 0 && (
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    width: "100%",
                  }}
                >
                  <SectionDotHeader
                    title={copy.cardRisersHeading}
                    count={input.risers.length}
                    direction="rise"
                    isAr={isAr}
                    palette={palette}
                    spec={tier}
                  />
                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      width: "100%",
                      marginTop: tier.sectionInnerGap,
                      gap: tier.rowGap,
                    }}
                  >
                    {riserRows.map((row, rowIdx) => (
                      <div
                        key={`r-row-${rowIdx}`}
                        style={{
                          display: "flex",
                          flexDirection: "row",
                          justifyContent: "center",
                          gap: tier.colGap,
                          width: "100%",
                        }}
                      >
                        {row.map((player) => (
                          <OfficialPortraitCard
                            key={`r-${player.id}`}
                            player={player}
                            direction="rise"
                            cardWidth={riserCardWidth}
                            cardHeight={cardHeight}
                            spec={tier}
                            palette={palette}
                            portrait={portraits.get(player.code) ?? null}
                            crestUri={crests.get(player.teamCode) ?? null}
                          />
                        ))}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {shownRisers.length > 0 && shownFallers.length > 0 && (
                <div
                  style={{
                    width: "100%",
                    height: 2,
                    marginTop: tier.dividerMarginY,
                    marginBottom: tier.dividerMarginY,
                    backgroundColor: palette.slate200,
                    flexShrink: 0,
                  }}
                />
              )}

              {shownFallers.length > 0 && (
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    width: "100%",
                  }}
                >
                  <SectionDotHeader
                    title={copy.cardFallersHeading}
                    count={input.fallers.length}
                    direction="fall"
                    isAr={isAr}
                    palette={palette}
                    spec={tier}
                  />
                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      width: "100%",
                      marginTop: tier.sectionInnerGap,
                      gap: tier.rowGap,
                    }}
                  >
                    {fallerRows.map((row, rowIdx) => (
                      <div
                        key={`f-row-${rowIdx}`}
                        style={{
                          display: "flex",
                          flexDirection: "row",
                          justifyContent: "center",
                          gap: tier.colGap,
                          width: "100%",
                        }}
                      >
                        {row.map((player) => (
                          <OfficialPortraitCard
                            key={`f-${player.id}`}
                            player={player}
                            direction="fall"
                            cardWidth={fallerCardWidth}
                            cardHeight={cardHeight}
                            spec={tier}
                            palette={palette}
                            portrait={portraits.get(player.code) ?? null}
                            crestUri={crests.get(player.teamCode) ?? null}
                          />
                        ))}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Sleek Centered Footer Pill on Light Canvas */}
        <SleekFooterPill
          palette={palette}
          footerUrl={copy.cardFooterFollow}
          overflowLabel={overflowLabel}
          compact={tier.footerCompact}
          height={tier.footerHeight}
        />
      </div>
    ),
    {
      width,
      height,
      fonts: fonts.length > 0 ? fonts : undefined,
    }
  );
}

/**
 * Renders the broadcast-grade DoctorFPL Price Changes PNG card:
 * - `official` + `portrait`: Live-Rank-style vertical player cards poster
 *   with dark studio portraits, club crests, +/-£0.1m badges, solid price
 *   capsules, and adaptive multi-tier card scaling for busy nights.
 * - `predictions` + `portrait`: 2-column scannable list up to 20 players with
 *   uncropped head-to-jersey cutouts and accurate Likely Risers/Fallers copy.
 * - `og`: strict 1200x630 horizontal card for social link previews.
 */
export async function renderPriceChangesCardResponse(
  input: PriceCardInput
): Promise<ImageResponse> {
  const palette = loadBroadcastPalette();
  const fonts = loadCardFonts();
  const aspect: PriceCardAspect = input.aspect ?? "portrait";

  if (input.mode === "official" && aspect === "portrait") {
    return renderOfficialPortraitPoster(input, palette, fonts);
  }

  const copy = getDictionary(input.locale).social;
  const isOg = aspect === "og";
  const isAr = input.locale === "ar";

  const maxPerSide = isOg ? 4 : 10;
  const shownRisers = input.risers.slice(0, maxPerSide);
  const shownFallers = input.fallers.slice(0, maxPerSide);
  const overflowCount =
    Math.max(0, input.risers.length - shownRisers.length) +
    Math.max(0, input.fallers.length - shownFallers.length);

  const maxRows = Math.max(shownRisers.length, shownFallers.length, 1);
  const density = resolveListDensitySpec(isOg, maxRows);
  const width = isOg ? 1200 : 1080;

  const headerH = isOg ? 144 : 186;
  const footerH = isOg ? 62 : 70;
  const bodyPadTop = isOg ? 14 : 20;
  const bodyPadBottom = isOg ? 8 : 12;
  const colHeaderH = isOg ? 40 : 48;
  const colHeaderGap = isOg ? 9 : 11;
  const rowsBlockH =
    maxRows * density.rowHeight + Math.max(0, maxRows - 1) * density.rowGap;
  const requiredPortraitH =
    headerH + bodyPadTop + colHeaderH + colHeaderGap + rowsBlockH + bodyPadBottom + footerH;
  const height = isOg ? 630 : Math.max(560, requiredPortraitH);

  const { portraits, crests } = await hydratePlayerAssets(
    [...shownRisers, ...shownFallers],
    false
  );

  const cardTitle = formatCardText(
    input.mode === "official"
      ? copy.cardTitleOfficial
      : copy.cardTitlePredictions,
    isAr
  );
  const risersHeading = formatCardText(
    input.mode === "official"
      ? copy.cardRisersHeading
      : copy.cardPredictRisersHeading,
    isAr
  );
  const fallersHeading = formatCardText(
    input.mode === "official"
      ? copy.cardFallersHeading
      : copy.cardPredictFallersHeading,
    isAr
  );
  const overflowLabel =
    overflowCount > 0
      ? formatCardText(
          format(copy.cardMoreCount, { count: overflowCount }),
          isAr
        )
      : null;

  const useTwoColumns =
    isOg || (shownRisers.length > 0 && shownFallers.length > 0);

  return new ImageResponse(
    (
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          width,
          height,
          backgroundColor: palette.canvas,
          fontFamily: CARD_FONT_FAMILY,
        }}
      >
        {/* Top Royal Broadcast Navy Header */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            position: "relative",
            height: headerH,
            flexShrink: 0,
            backgroundImage: `linear-gradient(135deg, ${palette.navyDeep} 0%, ${palette.navy} 62%, ${palette.navyLight} 100%)`,
            paddingTop: isOg ? 18 : 24,
            paddingBottom: isOg ? 16 : 20,
            paddingLeft: 40,
            paddingRight: 40,
            borderBottomWidth: 5,
            borderBottomStyle: "solid",
            borderBottomColor: palette.pitch,
            overflow: "hidden",
          }}
        >
          <HeroChevrons color={palette.pitch} width={width} height={headerH} />

          {/* Top Brand Bar: Lion Mark + DOCTOR FPL | Mint Date Pill */}
          <div
            style={{
              display: "flex",
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              width: "100%",
            }}
          >
            <BrandLockup palette={palette} compact={isOg} />

            <div
              style={{
                display: "flex",
                alignItems: "center",
                backgroundColor: palette.pitch,
                color: palette.navyDeep,
                borderRadius: 999,
                paddingTop: 5,
                paddingBottom: 5,
                paddingLeft: 16,
                paddingRight: 16,
                fontSize: isOg ? 17 : 19,
                fontWeight: 700,
                whiteSpace: "nowrap",
              }}
            >
              {input.dateLabel}
            </div>
          </div>

          {/* Main Broadcast Title + Crisp SVG Tally Pills */}
          <div
            style={{
              display: "flex",
              flexDirection: isAr ? "row-reverse" : "row",
              alignItems: "center",
              justifyContent: "space-between",
              marginTop: isOg ? 12 : 16,
              width: "100%",
              gap: 16,
            }}
          >
            <div
              style={{
                display: "flex",
                fontSize: isOg ? 34 : 38,
                fontWeight: 700,
                color: palette.white,
                lineHeight: 1.15,
                whiteSpace: "nowrap",
              }}
            >
              {cardTitle}
            </div>

            <div
              style={{
                display: "flex",
                flexDirection: "row",
                alignItems: "center",
                gap: 10,
                flexShrink: 0,
              }}
            >
              <div
                style={{
                  display: "flex",
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 7,
                  backgroundColor: withAlpha(palette.pitch, 0.2),
                  borderWidth: 1,
                  borderStyle: "solid",
                  borderColor: withAlpha(palette.pitch, 0.45),
                  color: palette.pitch,
                  borderRadius: 12,
                  paddingTop: 6,
                  paddingBottom: 6,
                  paddingLeft: 14,
                  paddingRight: 14,
                  fontSize: isOg ? 19 : 21,
                  fontWeight: 700,
                }}
              >
                <DirectionTriangle
                  direction="rise"
                  color={palette.pitch}
                  size={15}
                />
                <span>{String(input.risers.length)}</span>
              </div>
              <div
                style={{
                  display: "flex",
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 7,
                  backgroundColor: palette.danger,
                  color: palette.white,
                  borderRadius: 12,
                  paddingTop: 6,
                  paddingBottom: 6,
                  paddingLeft: 14,
                  paddingRight: 14,
                  fontSize: isOg ? 19 : 21,
                  fontWeight: 700,
                }}
              >
                <DirectionTriangle
                  direction="fall"
                  color={palette.white}
                  size={15}
                />
                <span>{String(input.fallers.length)}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Main Body: Risers & Fallers Broadcast Columns */}
        <div
          style={{
            display: "flex",
            flexDirection: useTwoColumns
              ? isAr
                ? "row-reverse"
                : "row"
              : "column",
            gap: isOg ? 22 : 24,
            paddingTop: bodyPadTop,
            paddingBottom: bodyPadBottom,
            paddingLeft: 36,
            paddingRight: 36,
            flex: 1,
          }}
        >
          {/* Risers Column */}
          {(shownRisers.length > 0 || isOg) && (
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                flex: 1,
                gap: colHeaderGap,
              }}
            >
              <div
                style={{
                  display: "flex",
                  flexDirection: isAr ? "row-reverse" : "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  height: colHeaderH,
                  flexShrink: 0,
                  backgroundColor: palette.pitchStrong,
                  color: palette.white,
                  borderRadius: 14,
                  paddingLeft: 18,
                  paddingRight: 18,
                  fontSize: isOg ? 20 : 22,
                  fontWeight: 700,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    flexDirection: isAr ? "row-reverse" : "row",
                    alignItems: "center",
                    gap: 10,
                  }}
                >
                  <DirectionTriangle
                    direction="rise"
                    color={palette.pitch}
                    size={16}
                  />
                  <span>{risersHeading}</span>
                </div>
                <span>{String(input.risers.length)}</span>
              </div>

              {shownRisers.length > 0 ? (
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: density.rowGap,
                  }}
                >
                  {shownRisers.map((player) =>
                    renderListPlayerItem({
                      player,
                      direction: "rise",
                      mode: input.mode,
                      density,
                      palette,
                      portrait: portraits.get(player.code) ?? null,
                      crestUri: crests.get(player.teamCode) ?? null,
                    })
                  )}
                </div>
              ) : (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    flex: 1,
                    borderRadius: 18,
                    backgroundColor: palette.white,
                    borderWidth: 1,
                    borderStyle: "solid",
                    borderColor: palette.slate200,
                    color: palette.slate500,
                    fontSize: 20,
                    fontWeight: 500,
                  }}
                >
                  {formatCardText(copy.cardNoRisers, isAr)}
                </div>
              )}
            </div>
          )}

          {/* Fallers Column */}
          {(shownFallers.length > 0 || isOg) && (
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                flex: 1,
                gap: colHeaderGap,
              }}
            >
              <div
                style={{
                  display: "flex",
                  flexDirection: isAr ? "row-reverse" : "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  height: colHeaderH,
                  flexShrink: 0,
                  backgroundColor: palette.danger,
                  color: palette.white,
                  borderRadius: 14,
                  paddingLeft: 18,
                  paddingRight: 18,
                  fontSize: isOg ? 20 : 22,
                  fontWeight: 700,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    flexDirection: isAr ? "row-reverse" : "row",
                    alignItems: "center",
                    gap: 10,
                  }}
                >
                  <DirectionTriangle
                    direction="fall"
                    color={palette.white}
                    size={16}
                  />
                  <span>{fallersHeading}</span>
                </div>
                <span>{String(input.fallers.length)}</span>
              </div>

              {shownFallers.length > 0 ? (
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: density.rowGap,
                  }}
                >
                  {shownFallers.map((player) =>
                    renderListPlayerItem({
                      player,
                      direction: "fall",
                      mode: input.mode,
                      density,
                      palette,
                      portrait: portraits.get(player.code) ?? null,
                      crestUri: crests.get(player.teamCode) ?? null,
                    })
                  )}
                </div>
              ) : (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    flex: 1,
                    borderRadius: 18,
                    backgroundColor: palette.white,
                    borderWidth: 1,
                    borderStyle: "solid",
                    borderColor: palette.slate200,
                    color: palette.slate500,
                    fontSize: 20,
                    fontWeight: 500,
                  }}
                >
                  {formatCardText(copy.cardNoFallers, isAr)}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Sleek Centered Footer Pill (Zero "OFFICIAL FPL DATA") */}
        <SleekFooterPill
          palette={palette}
          footerUrl={copy.cardFooterFollow}
          overflowLabel={overflowLabel}
          compact={isOg || maxRows >= 9}
          height={footerH}
        />
      </div>
    ),
    {
      width,
      height,
      fonts: fonts.length > 0 ? fonts : undefined,
    }
  );
}

export async function renderPriceChangesCardBuffer(
  input: PriceCardInput
): Promise<Uint8Array> {
  const response = await renderPriceChangesCardResponse(input);
  const arrayBuf = await response.arrayBuffer();
  return new Uint8Array(arrayBuf);
}
