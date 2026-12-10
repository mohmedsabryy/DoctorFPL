import fs from "node:fs";
import path from "node:path";
import React from "react";
import { ImageResponse } from "next/og";
import { LION_CROWN_D, LION_HEX_BODY_D } from "@/components/brand-icons";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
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

async function fetchImageDataUri(url: string | null): Promise<string | null> {
  if (!url) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2800);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        "user-agent": "DoctorFPL-CardBot/1.0",
      },
      cache: "force-cache",
    });
    if (!res.ok) return null;
    const contentType = res.headers.get("content-type") || "image/png";
    if (!contentType.startsWith("image/")) return null;
    const arr = await res.arrayBuffer();
    if (arr.byteLength === 0 || arr.byteLength > 800_000) return null;
    const b64 = Buffer.from(arr).toString("base64");
    return `data:${contentType};base64,${b64}`;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function hydratePlayerAssets(
  players: ReadonlyArray<PriceCardPlayerRow>
): Promise<{
  portraits: Map<number, string>;
  crests: Map<number, string>;
}> {
  const portraits = new Map<number, string>();
  const crests = new Map<number, string>();

  const uniquePlayerCodes = [
    ...new Set(players.map((p) => p.code).filter((c) => c > 0)),
  ];
  const uniqueTeamCodes = [
    ...new Set(players.map((p) => p.teamCode).filter((c) => c > 0)),
  ];

  await Promise.all([
    ...uniquePlayerCodes.map(async (code) => {
      const uri = await fetchImageDataUri(getPlayerImage(code, 110));
      if (uri) portraits.set(code, uri);
    }),
    ...uniqueTeamCodes.map(async (teamCode) => {
      const uri = await fetchImageDataUri(getTeamBadge(teamCode));
      if (uri) crests.set(teamCode, uri);
    }),
  ]);

  return { portraits, crests };
}

/**
 * Satori shapes individual Arabic words cleanly using OpenType GSUB, but lays
 * out space-separated tokens left-to-right with wide word gaps. Rendering
 * Arabic phrases as `row-reverse` flex tokens guarantees natural RTL word order
 * and optically tight spacing across every headline, pill, and footer.
 */
function renderBidiText(
  text: string,
  isAr: boolean,
  gap: number
): React.ReactNode {
  if (!isAr) return text;
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length <= 1) return text;
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "row-reverse",
        alignItems: "center",
        gap,
      }}
    >
      {words.map((word, idx) => (
        <span key={`${idx}-${word}`}>{word}</span>
      ))}
    </div>
  );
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

function renderPlayerCardItem({
  player,
  direction,
  mode,
  compact,
  palette,
  portraitUri,
  crestUri,
}: {
  player: PriceCardPlayerRow;
  direction: "rise" | "fall";
  mode: PriceCardMode;
  compact: boolean;
  palette: BroadcastPalette;
  portraitUri: string | null;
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

  const rowHeight = compact ? 74 : 92;
  const avatarSize = compact ? 54 : 68;
  const nameSize = compact ? 22 : 25;
  const badgeSize = compact ? 19 : 22;

  return (
    <div
      key={`${direction}-${player.id}`}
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
        paddingTop: compact ? 8 : 11,
        paddingBottom: compact ? 8 : 11,
        paddingLeft: compact ? 12 : 15,
        paddingRight: compact ? 14 : 16,
        height: rowHeight,
        width: "100%",
      }}
    >
      {/* Left: Portrait + Club Crest + Name */}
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
            width: avatarSize,
            height: avatarSize,
            borderRadius: 14,
            backgroundColor: palette.slate100,
            borderWidth: 1,
            borderStyle: "solid",
            borderColor: palette.slate200,
            overflow: "hidden",
            flexShrink: 0,
          }}
        >
          {portraitUri ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={portraitUri}
              alt=""
              width={avatarSize}
              height={Math.round(avatarSize * 1.18)}
              style={{
                objectFit: "cover",
                objectPosition: "top",
              }}
            />
          ) : crestUri ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={crestUri}
              alt=""
              width={Math.round(avatarSize * 0.65)}
              height={Math.round(avatarSize * 0.65)}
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
 * Renders the broadcast-grade DoctorFPL Price Changes PNG card:
 * - `portrait`: 1080w with smart adaptive height (zero wasted whitespace on
 *   quiet nights, up to 1350h on busy nights) for Telegram & Facebook.
 * - `og`: strict 1200x630 horizontal card for OpenGraph social previews.
 */
export async function renderPriceChangesCardResponse(
  input: PriceCardInput
): Promise<ImageResponse> {
  const palette = loadBroadcastPalette();
  const fonts = loadCardFonts();
  const copy = getDictionary(input.locale).social;
  const aspect: PriceCardAspect = input.aspect ?? "portrait";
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
  const rowHeight = compact ? 74 : 92;
  const rowGap = compact ? 9 : 12;

  const width = isOg ? 1200 : 1080;
  const adaptiveHeight = Math.max(
    540,
    Math.min(
      1350,
      215 + 64 + maxRows * rowHeight + Math.max(0, maxRows - 1) * rowGap + 74 + 68
    )
  );
  const height = isOg ? 630 : adaptiveHeight;

  const { portraits, crests } = await hydratePlayerAssets([
    ...shownRisers,
    ...shownFallers,
  ]);

  const cardTitle =
    input.mode === "official"
      ? copy.cardTitleOfficial
      : copy.cardTitlePredictions;
  const gwBadgeText = format(copy.cardGwBadge, { gw: input.gameweekId });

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
            backgroundColor: palette.navyDeep,
            paddingTop: isOg ? 22 : 30,
            paddingBottom: isOg ? 20 : 28,
            paddingLeft: 40,
            paddingRight: 40,
            borderBottomWidth: 5,
            borderBottomStyle: "solid",
            borderBottomColor: palette.pitch,
          }}
        >
          {/* Top Brand Bar: Lion Mark + DOCTOR FPL | GW & Date Pill */}
          <div
            style={{
              display: "flex",
              flexDirection: "row",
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
                gap: 14,
              }}
            >
              <svg
                viewBox="16 4 224 248"
                width={isOg ? 42 : 50}
                height={isOg ? 46 : 54}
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
                  fontSize: isOg ? 28 : 32,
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
                  backgroundColor: withAlpha(palette.pitch, 0.18),
                  borderWidth: 1,
                  borderStyle: "solid",
                  borderColor: withAlpha(palette.pitch, 0.45),
                  color: palette.pitch,
                  borderRadius: 999,
                  paddingTop: 5,
                  paddingBottom: 5,
                  paddingLeft: 16,
                  paddingRight: 16,
                  fontSize: isOg ? 18 : 20,
                  fontWeight: 700,
                }}
              >
                {renderBidiText(gwBadgeText, isAr, 6)}
              </div>
              <div
                style={{
                  display: "flex",
                  backgroundColor: withAlpha(palette.white, 0.1),
                  color: palette.white,
                  borderRadius: 999,
                  paddingTop: 5,
                  paddingBottom: 5,
                  paddingLeft: 16,
                  paddingRight: 16,
                  fontSize: isOg ? 18 : 20,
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
              marginTop: isOg ? 14 : 20,
              width: "100%",
            }}
          >
            <div
              style={{
                display: "flex",
                fontSize: isOg ? 38 : 46,
                fontWeight: 700,
                color: palette.white,
                lineHeight: 1.15,
              }}
            >
              {renderBidiText(cardTitle, isAr, 4)}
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
                  color: palette.pitch,
                  borderRadius: 12,
                  paddingTop: 6,
                  paddingBottom: 6,
                  paddingLeft: 14,
                  paddingRight: 14,
                  fontSize: isOg ? 20 : 23,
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
                  backgroundColor: withAlpha(palette.danger, 0.28),
                  color: palette.white,
                  borderRadius: 12,
                  paddingTop: 6,
                  paddingBottom: 6,
                  paddingLeft: 14,
                  paddingRight: 14,
                  fontSize: isOg ? 20 : 23,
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
            paddingTop: isOg ? 18 : 24,
            paddingBottom: isOg ? 16 : 24,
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
                  {renderBidiText(copy.cardRisersHeading, isAr, 7)}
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
                    renderPlayerCardItem({
                      player,
                      direction: "rise",
                      mode: input.mode,
                      compact,
                      palette,
                      portraitUri: portraits.get(player.code) ?? null,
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
                  {renderBidiText(copy.cardNoRisers, isAr, 6)}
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
                  {renderBidiText(copy.cardFallersHeading, isAr, 7)}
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
                    renderPlayerCardItem({
                      player,
                      direction: "fall",
                      mode: input.mode,
                      compact,
                      palette,
                      portraitUri: portraits.get(player.code) ?? null,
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
                  {renderBidiText(copy.cardNoFallers, isAr, 6)}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Bottom Broadcast Footer Bar */}
        <div
          style={{
            display: "flex",
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            backgroundColor: palette.navy,
            paddingTop: isOg ? 14 : 18,
            paddingBottom: isOg ? 14 : 18,
            paddingLeft: 38,
            paddingRight: 38,
            color: palette.white,
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 12,
              fontSize: isOg ? 19 : 22,
              fontWeight: 700,
              color: palette.pitch,
            }}
          >
            <span>{copy.cardFooterFollow}</span>
          </div>

          {overflowCount > 0 ? (
            <div
              style={{
                display: "flex",
                backgroundColor: withAlpha(palette.white, 0.14),
                borderRadius: 999,
                paddingTop: 5,
                paddingBottom: 5,
                paddingLeft: 16,
                paddingRight: 16,
                fontSize: isOg ? 17 : 19,
                fontWeight: 700,
                color: palette.white,
              }}
            >
              {renderBidiText(
                format(copy.cardMoreCount, { count: overflowCount }),
                isAr,
                6
              )}
            </div>
          ) : (
            <div
              style={{
                display: "flex",
                fontSize: isOg ? 17 : 19,
                fontWeight: 500,
                color: withAlpha(palette.white, 0.78),
              }}
            >
              {renderBidiText(copy.cardUpdatedLabel, isAr, 6)}
            </div>
          )}
        </div>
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
