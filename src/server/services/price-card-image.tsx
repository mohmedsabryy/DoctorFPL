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
}: {
  palette: BroadcastPalette;
  footerUrl: string;
  overflowLabel: string | null;
  compact: boolean;
}) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 14,
        paddingTop: compact ? 6 : 10,
        paddingBottom: compact ? 18 : 26,
        paddingLeft: 36,
        paddingRight: 36,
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
          paddingTop: compact ? 8 : 10,
          paddingBottom: compact ? 8 : 10,
          paddingLeft: compact ? 20 : 26,
          paddingRight: compact ? 20 : 26,
        }}
      >
        <svg
          viewBox="16 4 224 248"
          width={compact ? 20 : 22}
          height={compact ? 22 : 24}
        >
          <path fill={palette.pitch} fillRule="evenodd" d={LION_CROWN_D} />
          <path fill={palette.navy} d={LION_HEX_BODY_D} />
        </svg>
        <span
          style={{
            fontSize: compact ? 18 : 20,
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
            paddingTop: compact ? 8 : 10,
            paddingBottom: compact ? 8 : 10,
            paddingLeft: 20,
            paddingRight: 20,
            fontSize: compact ? 17 : 18,
            fontWeight: 700,
            color: palette.white,
          }}
        >
          {overflowLabel}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Splits a list of players into balanced rows (max 4 per row; avoids single-card
 * orphan rows on 5 or 6 players by using 3+2 or 3+3).
 */
function chunkBalancedRows<T>(items: ReadonlyArray<T>): T[][] {
  const n = items.length;
  if (n === 0) return [];
  if (n <= 4) return [items.slice()];
  if (n === 5) return [items.slice(0, 3), items.slice(3, 5)];
  if (n === 6) return [items.slice(0, 3), items.slice(3, 6)];
  const rows: T[][] = [];
  for (let i = 0; i < n; i += 4) {
    rows.push(items.slice(i, i + 4));
  }
  return rows;
}

function SectionDotHeader({
  title,
  count,
  direction,
  isAr,
  palette,
}: {
  title: string;
  count: number;
  direction: "rise" | "fall";
  isAr: boolean;
  palette: BroadcastPalette;
}) {
  const dotColor = direction === "rise" ? palette.pitch : palette.danger;
  const textColor = direction === "rise" ? palette.navy : palette.danger;
  const countBg =
    direction === "rise"
      ? withAlpha(palette.pitch, 0.2)
      : withAlpha(palette.danger, 0.14);
  const countInk = direction === "rise" ? palette.pitchStrong : palette.danger;

  return (
    <div
      style={{
        display: "flex",
        flexDirection: isAr ? "row-reverse" : "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 10,
      }}
    >
      <div
        style={{
          width: 12,
          height: 12,
          borderRadius: 999,
          backgroundColor: dotColor,
        }}
      />
      <span
        style={{
          fontSize: 24,
          fontWeight: 700,
          color: textColor,
          letterSpacing: isAr ? 0 : 0.6,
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
          paddingLeft: 11,
          paddingRight: 11,
          fontSize: 18,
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
 * - White rounded-2xl frame with thin Mint (riser) or Crimson (faller) border
 * - Dark Royal Navy studio portrait box with club crest top-left, +/-£0.1m pill
 *   top-right, and high-res completely uncropped player cutout
 * - Centered bold webName + CLUB · POS
 * - Solid bold bottom price capsule (£old → £new)
 */
function OfficialPortraitCard({
  player,
  direction,
  cardWidth,
  stageHeight,
  compact,
  palette,
  portrait,
  crestUri,
}: {
  player: PriceCardPlayerRow;
  direction: "rise" | "fall";
  cardWidth: number;
  stageHeight: number;
  compact: boolean;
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

  const innerStageW = cardWidth - 20;
  const maxPortraitH = stageHeight - 12;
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

  const baseNameSize = compact ? 20 : 23;
  const nameFontSize =
    player.webName.length > 14
      ? baseNameSize - 4
      : player.webName.length > 11
        ? baseNameSize - 2
        : baseNameSize;

  return (
    <div
      key={`official-${direction}-${player.id}`}
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        width: cardWidth,
        backgroundColor: palette.white,
        borderRadius: 22,
        borderWidth: 2,
        borderStyle: "solid",
        borderColor,
        paddingTop: 8,
        paddingBottom: compact ? 12 : 14,
        paddingLeft: 8,
        paddingRight: 8,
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
          height: stageHeight,
          borderRadius: 16,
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
            width={88}
            height={88}
            style={{ objectFit: "contain", marginBottom: 42 }}
          />
        ) : null}

        {/* Club Crest (Top-Left) */}
        {crestUri ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={crestUri}
            alt=""
            width={34}
            height={34}
            style={{
              position: "absolute",
              top: 10,
              left: 10,
              objectFit: "contain",
            }}
          />
        ) : null}

        {/* Delta Pill (+£0.1m / -£0.1m Top-Right) */}
        <div
          style={{
            display: "flex",
            position: "absolute",
            top: 10,
            right: 10,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: isRise ? palette.pitch : palette.danger,
            color: isRise ? palette.navyDeep : palette.white,
            borderRadius: 999,
            paddingTop: 3,
            paddingBottom: 3,
            paddingLeft: 10,
            paddingRight: 10,
            fontSize: 13,
            fontWeight: 700,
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
          width: "100%",
          marginTop: compact ? 10 : 12,
          paddingLeft: 4,
          paddingRight: 4,
          gap: 2,
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "center",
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
            fontSize: 14,
            fontWeight: 500,
            color: palette.slate500,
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
          gap: 6,
          width: cardWidth - 32,
          height: compact ? 44 : 50,
          marginTop: compact ? 10 : 12,
          borderRadius: 13,
          backgroundColor: isRise ? palette.pitchStrong : palette.danger,
          color: palette.white,
          fontSize: compact ? 17 : 19,
          fontWeight: 700,
          whiteSpace: "nowrap",
        }}
      >
        <span>{priceTransition}</span>
      </div>
    </div>
  );
}

/**
 * Compact horizontal row item used for Predictions (up to 16 players) and
 * OG landscape cards. Portrait container fits the full 110x140 cutout head-to-
 * jersey with headroom above the player's head so faces are NEVER cropped.
 */
function renderListPlayerItem({
  player,
  direction,
  mode,
  compact,
  palette,
  portrait,
  crestUri,
}: {
  player: PriceCardPlayerRow;
  direction: "rise" | "fall";
  mode: PriceCardMode;
  compact: boolean;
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

  const rowHeight = compact ? 76 : 92;
  const avatarBox = compact ? 58 : 70;
  // Fit full 110x140 cutout inside square frame with top headroom — zero cropped faces!
  const imgH = avatarBox - 4;
  const imgW = portrait?.isSquare
    ? imgH
    : Math.round(imgH * (110 / 140));
  const nameSize = compact ? 21 : 24;
  const badgeSize = compact ? 19 : 22;

  return (
    <div
      key={`list-${direction}-${player.id}`}
      style={{
        display: "flex",
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        backgroundColor: palette.white,
        borderRadius: 18,
        borderWidth: 1,
        borderStyle: "solid",
        borderColor: palette.slate200,
        paddingTop: compact ? 8 : 10,
        paddingBottom: compact ? 8 : 10,
        paddingLeft: compact ? 11 : 14,
        paddingRight: compact ? 13 : 16,
        height: rowHeight,
        width: "100%",
      }}
    >
      {/* Left: Uncropped Full-Head Portrait + Club Crest + Name */}
      <div
        style={{
          display: "flex",
          flexDirection: "row",
          alignItems: "center",
          gap: compact ? 10 : 14,
          flex: 1,
          overflow: "hidden",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "flex-end",
            justifyContent: "center",
            width: avatarBox,
            height: avatarBox,
            borderRadius: 14,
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
              width={Math.round(avatarBox * 0.65)}
              height={Math.round(avatarBox * 0.65)}
              style={{ objectFit: "contain", marginBottom: 8 }}
            />
          ) : null}
        </div>

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 2,
            overflow: "hidden",
          }}
        >
          <div
            style={{
              display: "flex",
              fontSize: nameSize,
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
              flexDirection: "row",
              alignItems: "center",
              gap: 6,
              fontSize: compact ? 15 : 17,
              fontWeight: 500,
              color: palette.slate500,
            }}
          >
            {crestUri ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={crestUri}
                alt=""
                width={compact ? 18 : 20}
                height={compact ? 18 : 20}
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
          gap: 7,
          backgroundColor: pillBg,
          borderWidth: 1,
          borderStyle: "solid",
          borderColor: pillBorder,
          borderRadius: 12,
          paddingTop: compact ? 6 : 8,
          paddingBottom: compact ? 6 : 8,
          paddingLeft: compact ? 10 : 13,
          paddingRight: compact ? 10 : 13,
          color: accent,
          fontSize: badgeSize,
          fontWeight: 700,
          whiteSpace: "nowrap",
          flexShrink: 0,
        }}
      >
        <DirectionTriangle
          direction={direction}
          color={accent}
          size={compact ? 13 : 15}
        />
        <span>{mainBadgeText}</span>
      </div>
    </div>
  );
}

/**
 * Renders the Live-Rank-inspired vertical portrait card poster for Official
 * FPL Price Changes (`mode === "official"` & `aspect === "portrait"`).
 */
async function renderOfficialPortraitPoster(
  input: PriceCardInput,
  palette: BroadcastPalette,
  fonts: ReturnType<typeof loadCardFonts>
): Promise<ImageResponse> {
  const copy = getDictionary(input.locale).social;
  const isAr = input.locale === "ar";
  const width = 1080;

  // Cap up to 12 player cards cleanly so the poster stays crisp & scannable
  const totalCap = 12;
  let shownRisers = input.risers.slice(0, totalCap);
  let shownFallers = input.fallers.slice(0, totalCap);

  if (shownRisers.length + shownFallers.length > totalCap) {
    if (shownRisers.length > 0 && shownFallers.length > 0) {
      const half = 6;
      const rTake = Math.min(
        shownRisers.length,
        Math.max(half, totalCap - shownFallers.length)
      );
      const fTake = Math.min(shownFallers.length, totalCap - rTake);
      shownRisers = shownRisers.slice(0, rTake);
      shownFallers = shownFallers.slice(0, fTake);
    } else {
      shownRisers = shownRisers.slice(0, totalCap);
      shownFallers = shownFallers.slice(0, totalCap);
    }
  }

  const overflowCount =
    Math.max(0, input.risers.length - shownRisers.length) +
    Math.max(0, input.fallers.length - shownFallers.length);

  const { portraits, crests } = await hydratePlayerAssets(
    [...shownRisers, ...shownFallers],
    true
  );

  // Use Live Rank's signature side-by-side split row when both sides exist and
  // fit comfortably in 1 horizontal row (1-2 risers + 1-2 fallers)!
  const useSideBySideSplit =
    shownRisers.length > 0 &&
    shownFallers.length > 0 &&
    shownRisers.length <= 2 &&
    shownFallers.length <= 2;

  const riserRows = useSideBySideSplit ? [] : chunkBalancedRows(shownRisers);
  const fallerRows = useSideBySideSplit ? [] : chunkBalancedRows(shownFallers);
  const totalGridRows = useSideBySideSplit
    ? 1
    : Math.max(1, riserRows.length + fallerRows.length);

  const isMultiRow = totalGridRows >= 2;
  const compactCards = totalGridRows >= 3;
  const stageHeight = compactCards ? 166 : isMultiRow ? 186 : 210;
  const estimatedCardH = stageHeight + (compactCards ? 136 : 150);

  const sectionCount = useSideBySideSplit
    ? 1
    : (shownRisers.length > 0 ? 1 : 0) + (shownFallers.length > 0 ? 1 : 0);

  const headerH = 252;
  const footerH = 74;
  const bodyVerticalPad = 56;
  const sectionHeadersH = Math.max(1, sectionCount) * 44;
  const interSectionGap = sectionCount === 2 ? 32 : 0;
  const rowGapsH = Math.max(0, totalGridRows - sectionCount) * 18;
  const emptyCardH =
    shownRisers.length === 0 && shownFallers.length === 0 ? 160 : 0;

  const contentH =
    emptyCardH > 0
      ? emptyCardH
      : sectionHeadersH +
        totalGridRows * estimatedCardH +
        rowGapsH +
        interSectionGap;

  const height = Math.max(
    680,
    Math.min(1460, headerH + bodyVerticalPad + contentH + footerH)
  );

  const gwBadgeText = formatCardText(
    format(copy.cardGwBadge, { gw: input.gameweekId }),
    isAr
  );
  const heroTitleText = formatCardText(copy.cardTitleOfficial, isAr);
  const overflowLabel =
    overflowCount > 0
      ? formatCardText(
          format(copy.cardMoreCount, { count: overflowCount }),
          isAr
        )
      : null;

  const computeCardWidthForRow = (rowLen: number): number => {
    if (rowLen >= 4) return 236;
    if (rowLen === 3) return 266;
    if (rowLen === 2) return 286;
    return 308;
  };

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
            height: headerH,
            backgroundImage: `linear-gradient(135deg, ${palette.navyDeep} 0%, ${palette.navy} 62%, ${palette.navyLight} 100%)`,
            paddingTop: 30,
            paddingBottom: 24,
            paddingLeft: 44,
            paddingRight: 44,
            borderBottomWidth: 5,
            borderBottomStyle: "solid",
            borderBottomColor: palette.pitch,
            overflow: "hidden",
          }}
        >
          <HeroChevrons color={palette.pitch} width={width} height={headerH} />

          {/* Top Bar: DOCTOR FPL Lockup | Vibrant Mint GW Pill + Date Pill */}
          <div
            style={{
              display: "flex",
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              width: "100%",
            }}
          >
            <BrandLockup palette={palette} compact={false} />

            <div
              style={{
                display: "flex",
                flexDirection: "row",
                alignItems: "center",
                gap: 10,
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  backgroundColor: palette.pitch,
                  color: palette.navyDeep,
                  borderRadius: 999,
                  paddingTop: 6,
                  paddingBottom: 6,
                  paddingLeft: 18,
                  paddingRight: 18,
                  fontSize: 19,
                  fontWeight: 700,
                }}
              >
                {gwBadgeText}
              </div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  backgroundColor: withAlpha(palette.white, 0.12),
                  borderWidth: 1,
                  borderStyle: "solid",
                  borderColor: withAlpha(palette.white, 0.2),
                  color: palette.white,
                  borderRadius: 999,
                  paddingTop: 6,
                  paddingBottom: 6,
                  paddingLeft: 16,
                  paddingRight: 16,
                  fontSize: 19,
                  fontWeight: 500,
                }}
              >
                {input.dateLabel}
              </div>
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
              marginTop: 18,
              gap: 14,
            }}
          >
            <div
              style={{
                display: "flex",
                fontSize: 48,
                fontWeight: 700,
                color: palette.white,
                lineHeight: 1.15,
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
                gap: 14,
              }}
            >
              <div
                style={{
                  display: "flex",
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                  backgroundColor: withAlpha(palette.pitch, 0.2),
                  borderWidth: 1,
                  borderStyle: "solid",
                  borderColor: withAlpha(palette.pitch, 0.45),
                  color: palette.pitch,
                  borderRadius: 999,
                  paddingTop: 6,
                  paddingBottom: 6,
                  paddingLeft: 18,
                  paddingRight: 18,
                  fontSize: 22,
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
                  gap: 8,
                  backgroundColor: palette.danger,
                  color: palette.white,
                  borderRadius: 999,
                  paddingTop: 6,
                  paddingBottom: 6,
                  paddingLeft: 18,
                  paddingRight: 18,
                  fontSize: 22,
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

        {/* Main Studio Body: Vertical Player Portrait Cards */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            flex: 1,
            paddingTop: 28,
            paddingBottom: 18,
            paddingLeft: 44,
            paddingRight: 44,
            gap: 28,
          }}
        >
          {shownRisers.length === 0 && shownFallers.length === 0 ? (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                width: "100%",
                height: 150,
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
                  gap: 16,
                }}
              >
                <SectionDotHeader
                  title={copy.cardRisersHeading}
                  count={input.risers.length}
                  direction="rise"
                  isAr={isAr}
                  palette={palette}
                />
                <div
                  style={{
                    display: "flex",
                    flexDirection: "row",
                    justifyContent: "center",
                    gap: 16,
                  }}
                >
                  {shownRisers.map((player) => (
                    <OfficialPortraitCard
                      key={`split-r-${player.id}`}
                      player={player}
                      direction="rise"
                      cardWidth={
                        shownRisers.length + shownFallers.length === 4
                          ? 226
                          : 248
                      }
                      stageHeight={stageHeight}
                      compact={false}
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
                  gap: 16,
                }}
              >
                <SectionDotHeader
                  title={copy.cardFallersHeading}
                  count={input.fallers.length}
                  direction="fall"
                  isAr={isAr}
                  palette={palette}
                />
                <div
                  style={{
                    display: "flex",
                    flexDirection: "row",
                    justifyContent: "center",
                    gap: 16,
                  }}
                >
                  {shownFallers.map((player) => (
                    <OfficialPortraitCard
                      key={`split-f-${player.id}`}
                      player={player}
                      direction="fall"
                      cardWidth={
                        shownRisers.length + shownFallers.length === 4
                          ? 226
                          : 248
                      }
                      stageHeight={stageHeight}
                      compact={false}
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
                gap: 28,
              }}
            >
              {shownRisers.length > 0 && (
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    width: "100%",
                    gap: 16,
                  }}
                >
                  <SectionDotHeader
                    title={copy.cardRisersHeading}
                    count={input.risers.length}
                    direction="rise"
                    isAr={isAr}
                    palette={palette}
                  />
                  {riserRows.map((row, rowIdx) => {
                    const cardW = computeCardWidthForRow(
                      Math.max(...riserRows.map((r) => r.length))
                    );
                    return (
                      <div
                        key={`r-row-${rowIdx}`}
                        style={{
                          display: "flex",
                          flexDirection: "row",
                          justifyContent: "center",
                          gap: 16,
                          width: "100%",
                        }}
                      >
                        {row.map((player) => (
                          <OfficialPortraitCard
                            key={`r-${player.id}`}
                            player={player}
                            direction="rise"
                            cardWidth={cardW}
                            stageHeight={stageHeight}
                            compact={compactCards}
                            palette={palette}
                            portrait={portraits.get(player.code) ?? null}
                            crestUri={crests.get(player.teamCode) ?? null}
                          />
                        ))}
                      </div>
                    );
                  })}
                </div>
              )}

              {shownRisers.length > 0 && shownFallers.length > 0 && (
                <div
                  style={{
                    width: "100%",
                    height: 2,
                    backgroundColor: palette.slate200,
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
                    gap: 16,
                  }}
                >
                  <SectionDotHeader
                    title={copy.cardFallersHeading}
                    count={input.fallers.length}
                    direction="fall"
                    isAr={isAr}
                    palette={palette}
                  />
                  {fallerRows.map((row, rowIdx) => {
                    const cardW = computeCardWidthForRow(
                      Math.max(...fallerRows.map((r) => r.length))
                    );
                    return (
                      <div
                        key={`f-row-${rowIdx}`}
                        style={{
                          display: "flex",
                          flexDirection: "row",
                          justifyContent: "center",
                          gap: 16,
                          width: "100%",
                        }}
                      >
                        {row.map((player) => (
                          <OfficialPortraitCard
                            key={`f-${player.id}`}
                            player={player}
                            direction="fall"
                            cardWidth={cardW}
                            stageHeight={stageHeight}
                            compact={compactCards}
                            palette={palette}
                            portrait={portraits.get(player.code) ?? null}
                            crestUri={crests.get(player.teamCode) ?? null}
                          />
                        ))}
                      </div>
                    );
                  })}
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
          compact={false}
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
 *   with dark studio portraits, club crests, +/-£0.1m badges, and solid price
 *   capsules.
 * - `predictions` + `portrait`: 2-column scannable list up to 16 players with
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

  const maxPerSide = isOg ? 4 : 8;
  const shownRisers = input.risers.slice(0, maxPerSide);
  const shownFallers = input.fallers.slice(0, maxPerSide);
  const overflowCount =
    Math.max(0, input.risers.length - shownRisers.length) +
    Math.max(0, input.fallers.length - shownFallers.length);

  const maxRows = Math.max(shownRisers.length, shownFallers.length, 1);
  const compact = isOg || maxRows >= 6;
  const rowHeight = compact ? 76 : 92;
  const rowGap = compact ? 9 : 12;

  const width = isOg ? 1200 : 1080;
  const adaptiveHeight = Math.max(
    560,
    Math.min(
      1350,
      206 +
        62 +
        maxRows * rowHeight +
        Math.max(0, maxRows - 1) * rowGap +
        70 +
        64
    )
  );
  const height = isOg ? 630 : adaptiveHeight;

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
  const gwBadgeText = formatCardText(
    format(copy.cardGwBadge, { gw: input.gameweekId }),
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
  const headerH = isOg ? 146 : 196;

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
            backgroundImage: `linear-gradient(135deg, ${palette.navyDeep} 0%, ${palette.navy} 62%, ${palette.navyLight} 100%)`,
            paddingTop: isOg ? 20 : 28,
            paddingBottom: isOg ? 18 : 26,
            paddingLeft: 40,
            paddingRight: 40,
            borderBottomWidth: 5,
            borderBottomStyle: "solid",
            borderBottomColor: palette.pitch,
            overflow: "hidden",
          }}
        >
          <HeroChevrons color={palette.pitch} width={width} height={headerH} />

          {/* Top Brand Bar: Lion Mark + DOCTOR FPL | Mint GW & Date Pills */}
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
                flexDirection: "row",
                alignItems: "center",
                gap: 10,
              }}
            >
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
                }}
              >
                {gwBadgeText}
              </div>
              <div
                style={{
                  display: "flex",
                  backgroundColor: withAlpha(palette.white, 0.12),
                  borderWidth: 1,
                  borderStyle: "solid",
                  borderColor: withAlpha(palette.white, 0.2),
                  color: palette.white,
                  borderRadius: 999,
                  paddingTop: 5,
                  paddingBottom: 5,
                  paddingLeft: 16,
                  paddingRight: 16,
                  fontSize: isOg ? 17 : 19,
                  fontWeight: 500,
                }}
              >
                {input.dateLabel}
              </div>
            </div>
          </div>

          {/* Main Broadcast Title + Crisp SVG Tally Pills */}
          <div
            style={{
              display: "flex",
              flexDirection: isAr ? "row-reverse" : "row",
              alignItems: "center",
              justifyContent: "space-between",
              marginTop: isOg ? 12 : 18,
              width: "100%",
            }}
          >
            <div
              style={{
                display: "flex",
                fontSize: isOg ? 36 : 44,
                fontWeight: 700,
                color: palette.white,
                lineHeight: 1.15,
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
                  fontSize: isOg ? 19 : 22,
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
                  fontSize: isOg ? 19 : 22,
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
            paddingTop: isOg ? 16 : 22,
            paddingBottom: isOg ? 10 : 14,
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
                gap: compact ? 10 : 12,
              }}
            >
              <div
                style={{
                  display: "flex",
                  flexDirection: isAr ? "row-reverse" : "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  backgroundColor: palette.pitchStrong,
                  color: palette.white,
                  borderRadius: 14,
                  paddingTop: isOg ? 8 : 11,
                  paddingBottom: isOg ? 8 : 11,
                  paddingLeft: 18,
                  paddingRight: 18,
                  fontSize: isOg ? 20 : 23,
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
                    gap: rowGap,
                  }}
                >
                  {shownRisers.map((player) =>
                    renderListPlayerItem({
                      player,
                      direction: "rise",
                      mode: input.mode,
                      compact,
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
                gap: compact ? 10 : 12,
              }}
            >
              <div
                style={{
                  display: "flex",
                  flexDirection: isAr ? "row-reverse" : "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  backgroundColor: palette.danger,
                  color: palette.white,
                  borderRadius: 14,
                  paddingTop: isOg ? 8 : 11,
                  paddingBottom: isOg ? 8 : 11,
                  paddingLeft: 18,
                  paddingRight: 18,
                  fontSize: isOg ? 20 : 23,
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
                    gap: rowGap,
                  }}
                >
                  {shownFallers.map((player) =>
                    renderListPlayerItem({
                      player,
                      direction: "fall",
                      mode: input.mode,
                      compact,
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
          compact={isOg}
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
