import fs from "node:fs";
import path from "node:path";
import React from "react";
import { ImageResponse } from "next/og";
import {
  formatPointsText,
  pointUnitForCount,
} from "@/components/live/live-format";
import { LION_CROWN_D, LION_HEX_BODY_D } from "@/components/brand-icons";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { prepareArabicForSatori } from "@/lib/arabic-satori";
import {
  formatSignedInt,
  isPositiveAlertEvent,
  type LiveAlertCardData,
  type LiveAlertEventKind,
} from "@/lib/live-alert-events";
import { getPlayerImage } from "@/lib/player-image";
import { getTeamBadge } from "@/lib/team-badge";

// i18n-exempt: Satori/CSS font family identifier, never rendered as user text.
const CARD_FONT_FAMILY = "IBM Plex Sans Arabic";

type CardPalette = {
  navyDeep: string;
  navy: string;
  navyLight: string;
  navySurface: string;
  pitch: string;
  pitchStrong: string;
  skyBright: string;
  gold: string;
  danger: string;
  white: string;
  canvas: string;
  slate100: string;
  slate200: string;
  slate500: string;
  slate700: string;
  verdictUpBg: string;
  verdictUpBorder: string;
  verdictUpText: string;
  verdictUpCircle: string;
  verdictUpChevron: string;
  verdictDownBg: string;
  verdictDownBorder: string;
  verdictDownText: string;
  verdictDownCircle: string;
};

let cachedPalette: CardPalette | null = null;
let cachedFonts: Array<{
  name: string;
  data: ArrayBuffer;
  weight: 500 | 700;
  style: "normal";
}> | null = null;

const ASSET_CACHE_TTL_MS = 30 * 60 * 1000;
const ASSET_CACHE_MAX_ENTRIES = 160;
const assetDataUriCache = new Map<string, { uri: string; expiresAt: number }>();
const assetInFlight = new Map<string, Promise<string | null>>();

function loadCardPalette(): CardPalette {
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
    gold: pick("--color-gold"),
    danger: pick("--color-danger"),
    white: pick("--color-white"),
    canvas: pick("--color-canvas"),
    slate100: pick("--color-slate-100"),
    slate200: pick("--color-slate-200"),
    slate500: pick("--color-slate-500"),
    slate700: pick("--color-slate-700"),
    verdictUpBg: pick("--color-fpl-verdict-up-bg"),
    verdictUpBorder: pick("--color-fpl-verdict-up-border"),
    verdictUpText: pick("--color-fpl-verdict-up-text"),
    verdictUpCircle: pick("--color-fpl-verdict-up-circle"),
    verdictUpChevron: pick("--color-fpl-verdict-up-chevron"),
    verdictDownBg: pick("--color-fpl-verdict-down-bg"),
    verdictDownBorder: pick("--color-fpl-verdict-down-border"),
    verdictDownText: pick("--color-fpl-verdict-down-text"),
    verdictDownCircle: pick("--color-fpl-verdict-down-circle"),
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
  const cached = assetDataUriCache.get(url);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.uri;
  }

  const pending = assetInFlight.get(url);
  if (pending) return pending;

  const task = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: { "user-agent": "DoctorFPL-LiveAlertCard/1.0" },
      });
      if (!res.ok) return null;
      const mime = res.headers.get("content-type") || "image/png";
      if (!mime.startsWith("image/")) return null;
      const arr = await res.arrayBuffer();
      if (arr.byteLength === 0 || arr.byteLength > 1_500_000) return null;
      const uri = `data:${mime};base64,${Buffer.from(arr).toString("base64")}`;
      if (assetDataUriCache.size >= ASSET_CACHE_MAX_ENTRIES) {
        const oldest = assetDataUriCache.keys().next().value;
        if (oldest) assetDataUriCache.delete(oldest);
      }
      assetDataUriCache.set(url, {
        uri,
        expiresAt: Date.now() + ASSET_CACHE_TTL_MS,
      });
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

function satoriText(locale: Locale, text: string): string {
  return locale === "ar" ? prepareArabicForSatori(text) : text;
}

function stripLeadingEmoji(raw: string): string {
  // Satori font files don't embed color emoji glyphs; strip Unicode emoji
  // symbols inside the PNG card while keeping crisp vector SVGs beside text.
  return raw
    .replace(
      /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu,
      ""
    )
    .replace(/\s+/g, " ")
    .trim();
}

function eventPlainLabel(locale: Locale, kind: LiveAlertEventKind): string {
  const tg = getDictionary(locale).social.tg;
  switch (kind) {
    case "goal":
      return stripLeadingEmoji(tg.liveAlertEventGoal);
    case "assist":
      return stripLeadingEmoji(tg.liveAlertEventAssist);
    case "penalty_saved":
      return stripLeadingEmoji(tg.liveAlertEventPenSave);
    case "penalty_missed":
      return stripLeadingEmoji(tg.liveAlertEventPenMiss);
    case "red_card":
      return stripLeadingEmoji(tg.liveAlertEventRedCard);
    case "own_goal":
      return stripLeadingEmoji(tg.liveAlertEventOwnGoal);
    case "cs_lost":
      return stripLeadingEmoji(tg.liveAlertEventCsLost);
    case "defcon":
      return stripLeadingEmoji(tg.liveAlertEventDefcon);
    case "bonus_confirmed":
      return stripLeadingEmoji(tg.liveAlertEventBonus);
    case "var_goal_cancelled":
    case "var_assist_cancelled":
      return stripLeadingEmoji(tg.liveAlertEventVar);
  }
}

function EventVectorIcon({
  kind,
  color,
  size = 24,
}: {
  kind: LiveAlertEventKind;
  color: string;
  size?: number;
}) {
  if (kind === "goal") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <circle cx="12" cy="12" r="9.5" stroke={color} strokeWidth="2.1" />
        <polygon
          points="12,7.2 15.6,9.8 14.2,14 9.8,14 8.4,9.8"
          fill={color}
        />
        <path
          d="M12 2.5V7.2M20.8 8.6L15.6 9.8M17.5 19.6L14.2 14M6.5 19.6L9.8 14M3.2 8.6L8.4 9.8"
          stroke={color}
          strokeWidth="1.6"
        />
      </svg>
    );
  }
  if (kind === "assist") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <circle cx="12" cy="12" r="8.5" stroke={color} strokeWidth="2.1" />
        <circle cx="12" cy="12" r="4" stroke={color} strokeWidth="2.1" />
        <circle cx="12" cy="12" r="1.4" fill={color} />
      </svg>
    );
  }
  if (kind === "red_card") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <rect
          x="6.5"
          y="3.5"
          width="11"
          height="17"
          rx="2.2"
          fill={color}
        />
      </svg>
    );
  }
  if (kind === "defcon" || kind === "cs_lost" || kind === "penalty_saved") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <path
          d="M12 3.2L4.8 6.2V11.8C4.8 16.4 7.8 20.1 12 21.3C16.2 20.1 19.2 16.4 19.2 11.8V6.2L12 3.2Z"
          stroke={color}
          strokeWidth="2.2"
          fill={kind === "cs_lost" ? "none" : withAlpha(color, 0.2)}
        />
        {kind === "cs_lost" ? (
          <path
            d="M8.5 8.5L15.5 15.5M15.5 8.5L8.5 15.5"
            stroke={color}
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        ) : null}
      </svg>
    );
  }
  if (kind === "bonus_confirmed") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <polygon
          points="12,3 14.8,8.7 21,9.6 16.5,14 17.6,20.2 12,17.2 6.4,20.2 7.5,14 3,9.6 9.2,8.7"
          fill={color}
        />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <circle cx="12" cy="12" r="9" stroke={color} strokeWidth="2.2" />
      <path
        d="M8.8 8.8L15.2 15.2M15.2 8.8L8.8 15.2"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function VerdictArrowSvg({
  tone,
  palette,
}: {
  tone: "up" | "down" | "neutral";
  palette: CardPalette;
}) {
  if (tone === "neutral") {
    return (
      <svg width="84" height="84" viewBox="0 0 24 24" fill="none">
        <circle cx="12" cy="12" r="12" fill={palette.slate200} />
        <rect x="7" y="10.8" width="10" height="2.4" rx="1.2" fill={palette.slate500} />
      </svg>
    );
  }
  return (
    <svg width="84" height="84" viewBox="0 0 24 24" fill="none">
      <circle
        cx="12"
        cy="12"
        r="12"
        fill={tone === "up" ? palette.verdictUpCircle : palette.verdictDownCircle}
      />
      {tone === "down" ? (
        <polygon
          points="6.7,10.3 8.8,8.2 12,11.4 15.2,8.2 17.3,10.3 12,15.6"
          fill={palette.white}
        />
      ) : (
        <polygon
          points="6.7,13.7 8.8,15.8 12,12.6 15.2,15.8 17.3,13.7 12,8.4"
          fill={palette.verdictUpChevron}
        />
      )}
    </svg>
  );
}

function DoctorFplLionMark({
  size,
  palette,
}: {
  size: number;
  palette: CardPalette;
}) {
  return (
    <svg width={size} height={size} viewBox="16 4 224 248" fill="none">
      <path d={LION_CROWN_D} fill={palette.pitchStrong} fillRule="evenodd" />
      <path d={LION_HEX_BODY_D} fill={palette.navyDeep} />
    </svg>
  );
}

function RankTrendTriangleSvg({
  direction,
  color,
}: {
  direction: "up" | "down";
  color: string;
}) {
  return (
    <svg width="34" height="34" viewBox="0 0 24 24" fill="none">
      {direction === "up" ? (
        <polygon points="12,4 21,19 3,19" fill={color} />
      ) : (
        <polygon points="12,20 21,5 3,5" fill={color} />
      )}
    </svg>
  );
}

function SuspenseLockIcon({ color }: { color: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
      <rect
        x="5"
        y="11"
        width="14"
        height="10"
        rx="2.5"
        stroke={color}
        strokeWidth="2.2"
      />
      <path
        d="M8.5 11V7.8C8.5 5.8 10.1 4.2 12 4.2C13.9 4.2 15.5 5.8 15.5 7.8V11"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * Renders DoctorFPL's Option B High-Suspense Broadcast Alert PNG Card:
 * - Event Hero Bar (player portrait, club crest, event pill & live GW pill)
 * - Official DoctorFPL Green/Red Arrow Verdict Card + Safety Gap + Progress Bar
 * - Dark Royal Navy Scoreboard (GW Points + Live Rank Swing + Suspense Reveal Capsule)
 * - Footer Brand Bar (`DOCTOR FPL` + `doctorfpl.com/live`)
 */
export async function renderLiveAlertCardResponse(
  data: LiveAlertCardData
): Promise<ImageResponse> {
  const palette = loadCardPalette();
  const fonts = loadCardFonts();
  const dict = getDictionary(data.locale);
  const liveCopy = dict.live;
  const tgCopy = dict.social.tg;
  const isAr = data.locale === "ar";
  const hasEvent = data.mode === "event" && data.heroEvent !== null;

  const width = 1080;
  const height = hasEvent ? 1030 : 870;

  // Fetch player portrait & club crest in parallel (both cached 30m in RAM)
  const [portraitUri, badgeUri] = data.heroEvent
    ? await Promise.all([
        fetchImageDataUri(getPlayerImage(data.heroEvent.playerCode, 110)),
        fetchImageDataUri(getTeamBadge(data.heroEvent.teamCode)),
      ])
    : [null, null];

  // Verdict strip calculations (1:1 parity with `LiveHub`)
  const { verdictTone, safetyScore, safetyDelta, gwPoints } = data;
  const verdictBg =
    verdictTone === "up"
      ? palette.verdictUpBg
      : verdictTone === "down"
        ? palette.verdictDownBg
        : palette.slate100;
  const verdictBorder =
    verdictTone === "up"
      ? palette.verdictUpBorder
      : verdictTone === "down"
        ? palette.verdictDownBorder
        : palette.slate200;
  const verdictInk =
    verdictTone === "up"
      ? palette.verdictUpText
      : verdictTone === "down"
        ? palette.verdictDownText
        : palette.slate700;
  const verdictFill =
    verdictTone === "up"
      ? palette.verdictUpCircle
      : verdictTone === "down"
        ? palette.verdictDownCircle
        : palette.slate500;

  const verdictTitleRaw =
    verdictTone === "up"
      ? liveCopy.heroVerdictGreenTitle
      : verdictTone === "down"
        ? liveCopy.heroVerdictRedTitle
        : liveCopy.heroVerdictNeutralTitle;
  const verdictTitle = satoriText(
    data.locale,
    isAr ? verdictTitleRaw : verdictTitleRaw.toUpperCase()
  );

  let verdictSubRaw: string;
  if (safetyDelta > 0) {
    const unit = pointUnitForCount(safetyDelta, liveCopy);
    verdictSubRaw = format(liveCopy.heroGreenArrowLead, {
      num: `+${safetyDelta}`,
      unit,
    });
  } else if (safetyDelta < 0) {
    verdictSubRaw = format(liveCopy.heroGreenArrowNeed, {
      pts: formatPointsText(Math.abs(safetyDelta), liveCopy),
    });
  } else {
    verdictSubRaw = format(liveCopy.heroGreenArrowExact, {
      safety: formatPointsText(safetyScore, liveCopy),
    });
  }
  const verdictSub = satoriText(data.locale, verdictSubRaw);
  const safetyGapDisplay =
    safetyDelta > 0 ? `+${safetyDelta}` : `${safetyDelta}`;
  const safetySubLabel = satoriText(
    data.locale,
    format(liveCopy.heroVerdictSafetySub, { pts: safetyScore })
  );

  const scaleMax =
    safetyScore > 0
      ? Math.max(
          safetyScore * 1.6,
          Math.max(0, gwPoints) * 1.12,
          safetyScore + 20
        )
      : Math.max(10, gwPoints);
  const safetyMarkerPct =
    safetyScore > 0
      ? Math.max(25, Math.min(82, Math.round((safetyScore / scaleMax) * 100)))
      : safetyDelta < 0
        ? 50
        : 35;
  const safetyProgressPct =
    safetyScore > 0
      ? Math.max(
          5,
          Math.min(100, Math.round((Math.max(0, gwPoints) / scaleMax) * 100))
        )
      : safetyDelta < 0
        ? 12
        : safetyDelta > 0
          ? 60
          : 35;

  // Scoreboard texts (split Arabic dot-separated segments cleanly for bulletproof BiDi)
  const gwTagLeft = satoriText(
    data.locale,
    format(dict.social.cardGwBadge, { gw: data.gameweekId })
  );
  const gwTagStatus = satoriText(
    data.locale,
    data.isLive ? liveCopy.liveBadge : liveCopy.finalizedBadge
  );
  const postSubsBadge = satoriText(data.locale, tgCopy.liveAlertCardPostSubs);
  const gwPointsLabel = satoriText(data.locale, tgCopy.liveAlertCardGwPoints);
  const playedPartText = satoriText(
    data.locale,
    format(tgCopy.liveAlertCardPlayedPart, {
      played: data.playedCount,
      total: data.totalCount,
    })
  );
  const remainingPartText =
    data.remainingCount > 0
      ? satoriText(
          data.locale,
          format(tgCopy.liveAlertCardRemainingPart, {
            left: data.remainingCount,
          })
        )
      : null;

  const rankSwingLabel = satoriText(
    data.locale,
    tgCopy.liveAlertCardRankSwingLabel
  );
  const rankDelta = data.rankDelta;
  const rankSwingNumDisplay =
    rankDelta !== null ? formatSignedInt(rankDelta) : "—";
  const rankSwingDirection: "up" | "down" | null =
    rankDelta !== null && rankDelta > 0
      ? "up"
      : rankDelta !== null && rankDelta < 0
        ? "down"
        : null;
  const rankSwingColor =
    rankDelta !== null && rankDelta > 0
      ? palette.pitch
      : rankDelta !== null && rankDelta < 0
        ? palette.verdictDownCircle
        : palette.white;
  const rankPctDisplay =
    data.rankDeltaPercent !== null
      ? `(${data.rankDeltaPercent > 0 ? "+" : ""}${data.rankDeltaPercent.toFixed(1)}%)`
      : null;

  const revealHintText = satoriText(
    data.locale,
    tgCopy.liveAlertCardRevealHint
  );

  const safetyHeader = satoriText(data.locale, tgCopy.liveAlertCardSafety);
  const avgHeader = satoriText(data.locale, tgCopy.liveAlertCardAverage);
  const top10kHeader = satoriText(data.locale, tgCopy.liveAlertCardTop10k);
  const teamNameDisplay = satoriText(
    data.locale,
    data.teamName.length > 28 ? `${data.teamName.slice(0, 27)}…` : data.teamName
  );
  const livePulseBannerTitle = satoriText(
    data.locale,
    tgCopy.liveAlertCardLivePulse
  );

  // Event hero colors & strings
  const heroEvent = data.heroEvent;
  const heroIsPositive = heroEvent ? isPositiveAlertEvent(heroEvent.kind) : true;
  const heroIsVar =
    heroEvent?.kind === "var_goal_cancelled" ||
    heroEvent?.kind === "var_assist_cancelled";
  const heroAccent = heroIsVar
    ? palette.gold
    : heroIsPositive
      ? palette.pitch
      : palette.verdictDownCircle;
  const heroEventLabel = heroEvent
    ? satoriText(data.locale, eventPlainLabel(data.locale, heroEvent.kind))
    : "";
  const captainArmbandText =
    heroEvent && heroEvent.multiplier >= 3
      ? "3xC" // i18n-exempt: universal FPL Triple Captain armband symbol
      : "C"; // i18n-exempt: universal FPL Captain armband symbol
  const heroPtsNumber = heroEvent
    ? formatSignedInt(heroEvent.effectivePointsDelta)
    : "";
  const heroPtsUnit = heroEvent
    ? satoriText(
        data.locale,
        pointUnitForCount(heroEvent.effectivePointsDelta, liveCopy)
      )
    : "";
  const heroExtraNum =
    heroEvent && heroEvent.extraEventsCount > 0
      ? `+${heroEvent.extraEventsCount}`
      : null;
  const heroExtraUnit =
    heroEvent && heroEvent.extraEventsCount > 0
      ? satoriText(
          data.locale,
          heroEvent.extraEventsCount === 1
            ? tgCopy.liveAlertCardExtraOne
            : tgCopy.liveAlertCardExtraMany
        )
      : null;

  const progressTrackWidth = width - 72 - 72;
  const markerOffset = Math.round((progressTrackWidth * safetyMarkerPct) / 100);

  return new ImageResponse(
    (
      <div
        style={{
          width,
          height,
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          backgroundColor: palette.canvas,
          paddingTop: 34,
          paddingBottom: 28,
          paddingLeft: 36,
          paddingRight: 36,
          fontFamily: CARD_FONT_FAMILY,
        }}
      >
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 20,
          }}
        >
          {/* LAYER 1: Event Spotlight Header Bar (shown on matchday events) */}
          {hasEvent && heroEvent ? (
            <div
              style={{
                display: "flex",
                flexDirection: isAr ? "row-reverse" : "row",
                alignItems: "center",
                justifyContent: "space-between",
                height: 138,
                borderRadius: 28,
                backgroundImage: `linear-gradient(135deg, ${palette.navyDeep} 0%, ${palette.navy} 65%, ${palette.navyLight} 100%)`,
                borderWidth: 2,
                borderStyle: "solid",
                borderColor: withAlpha(heroAccent, 0.45),
                paddingLeft: 26,
                paddingRight: 26,
                position: "relative",
                overflow: "hidden",
              }}
            >
              {/* Start accent bar */}
              <div
                style={{
                  position: "absolute",
                  top: 0,
                  bottom: 0,
                  ...(isAr ? { right: 0 } : { left: 0 }),
                  width: 9,
                  backgroundColor: heroAccent,
                  display: "flex",
                }}
              />

              {/* Player portrait + event details */}
              <div
                style={{
                  display: "flex",
                  flexDirection: isAr ? "row-reverse" : "row",
                  alignItems: "center",
                  gap: 20,
                }}
              >
                {/* Framed player cutout + club crest */}
                <div
                  style={{
                    width: 92,
                    height: 108,
                    borderRadius: 20,
                    backgroundColor: withAlpha(palette.white, 0.08),
                    borderWidth: 2,
                    borderStyle: "solid",
                    borderColor: withAlpha(heroAccent, 0.5),
                    display: "flex",
                    alignItems: "flex-end",
                    justifyContent: "center",
                    position: "relative",
                    overflow: "hidden",
                  }}
                >
                  {portraitUri ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={portraitUri}
                      alt=""
                      width={88}
                      height={108}
                      style={{
                        objectFit: "cover",
                        objectPosition: "top center",
                      }}
                    />
                  ) : (
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        width: 92,
                        height: 108,
                        fontSize: 34,
                        fontWeight: 700,
                        color: palette.white,
                      }}
                    >
                      {heroEvent.playerName.slice(0, 2).toUpperCase()}
                    </div>
                  )}
                  {badgeUri ? (
                    <div
                      style={{
                        position: "absolute",
                        bottom: 4,
                        ...(isAr ? { left: 4 } : { right: 4 }),
                        width: 30,
                        height: 30,
                        borderRadius: 999,
                        backgroundColor: palette.white,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={badgeUri} alt="" width={22} height={22} />
                    </div>
                  ) : null}
                </div>

                {/* Player name + event badge */}
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: isAr ? "flex-end" : "flex-start",
                    gap: 10,
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      flexDirection: isAr ? "row-reverse" : "row",
                      alignItems: "center",
                      gap: 12,
                    }}
                  >
                    <span
                      style={{
                        fontSize: 34,
                        fontWeight: 700,
                        color: palette.white,
                        lineHeight: 1.1,
                      }}
                    >
                      {heroEvent.playerName}
                    </span>

                    {heroEvent.multiplier >= 2 ? (
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          paddingLeft: 12,
                          paddingRight: 12,
                          paddingTop: 3,
                          paddingBottom: 3,
                          borderRadius: 999,
                          backgroundColor: palette.gold,
                          color: palette.navyDeep,
                          fontSize: 19,
                          fontWeight: 700,
                        }}
                      >
                        {captainArmbandText}
                      </div>
                    ) : null}

                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        paddingLeft: 12,
                        paddingRight: 12,
                        paddingTop: 3,
                        paddingBottom: 3,
                        borderRadius: 10,
                        backgroundColor: withAlpha(palette.white, 0.12),
                        color: withAlpha(palette.white, 0.85),
                        fontSize: 18,
                        fontWeight: 700,
                      }}
                    >
                      {heroEvent.teamShort}
                    </div>
                  </div>

                  {/* Event pill + points delta */}
                  <div
                    style={{
                      display: "flex",
                      flexDirection: isAr ? "row-reverse" : "row",
                      alignItems: "center",
                      gap: 12,
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        flexDirection: isAr ? "row-reverse" : "row",
                        alignItems: "center",
                        gap: 8,
                        paddingLeft: 14,
                        paddingRight: 14,
                        paddingTop: 6,
                        paddingBottom: 6,
                        borderRadius: 14,
                        backgroundColor: withAlpha(heroAccent, 0.18),
                        borderWidth: 1,
                        borderStyle: "solid",
                        borderColor: withAlpha(heroAccent, 0.45),
                      }}
                    >
                      <EventVectorIcon
                        kind={heroEvent.kind}
                        color={heroAccent}
                        size={22}
                      />
                      <span
                        style={{
                          fontSize: 22,
                          fontWeight: 700,
                          color: heroAccent,
                        }}
                      >
                        {heroEventLabel}
                      </span>
                    </div>

                    <div
                      style={{
                        display: "flex",
                        flexDirection: isAr ? "row-reverse" : "row",
                        alignItems: "center",
                        gap: 6,
                        paddingLeft: 16,
                        paddingRight: 16,
                        paddingTop: 6,
                        paddingBottom: 6,
                        borderRadius: 14,
                        backgroundColor: heroAccent,
                        color:
                          heroIsPositive || heroIsVar
                            ? palette.navyDeep
                            : palette.white,
                        fontSize: 22,
                        fontWeight: 700,
                      }}
                    >
                      <span>{heroPtsNumber}</span>
                      <span>{heroPtsUnit}</span>
                    </div>

                    {heroExtraNum && heroExtraUnit ? (
                      <div
                        style={{
                          display: "flex",
                          flexDirection: isAr ? "row-reverse" : "row",
                          alignItems: "center",
                          gap: 6,
                          paddingLeft: 14,
                          paddingRight: 14,
                          paddingTop: 6,
                          paddingBottom: 6,
                          borderRadius: 14,
                          backgroundColor: withAlpha(palette.white, 0.14),
                          color: palette.white,
                          fontSize: 20,
                          fontWeight: 700,
                        }}
                      >
                        <span>{heroExtraNum}</span>
                        <span>{heroExtraUnit}</span>
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>

              {/* GW Live status badge */}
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
                  backgroundColor: withAlpha(palette.white, 0.1),
                  borderWidth: 1,
                  borderStyle: "solid",
                  borderColor: withAlpha(palette.white, 0.2),
                }}
              >
                <div
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: 999,
                    backgroundColor: data.isLive
                      ? palette.pitch
                      : palette.skyBright,
                    display: "flex",
                  }}
                />
                <span
                  style={{
                    fontSize: 20,
                    fontWeight: 700,
                    color: palette.white,
                  }}
                >
                  {gwTagLeft}
                </span>
                <div
                  style={{
                    width: 4,
                    height: 4,
                    borderRadius: 999,
                    backgroundColor: withAlpha(palette.white, 0.5),
                    display: "flex",
                  }}
                />
                <span
                  style={{
                    fontSize: 20,
                    fontWeight: 700,
                    color: data.isLive ? palette.pitch : palette.skyBright,
                  }}
                >
                  {gwTagStatus}
                </span>
              </div>
            </div>
          ) : null}

          {/* LAYER 2: Official DoctorFPL Green/Red Arrow Verdict Strip */}
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              borderRadius: 30,
              backgroundColor: verdictBg,
              borderWidth: 2,
              borderStyle: "solid",
              borderColor: verdictBorder,
              paddingTop: 26,
              paddingBottom: 24,
              paddingLeft: 34,
              paddingRight: 34,
              gap: 20,
            }}
          >
            <div
              style={{
                display: "flex",
                flexDirection: isAr ? "row-reverse" : "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 20,
              }}
            >
              {/* Start: Official FPL Arrow Emblem + Verdict Heading */}
              <div
                style={{
                  display: "flex",
                  flexDirection: isAr ? "row-reverse" : "row",
                  alignItems: "center",
                  gap: 22,
                }}
              >
                <VerdictArrowSvg tone={verdictTone} palette={palette} />
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: isAr ? "flex-end" : "flex-start",
                    gap: 4,
                  }}
                >
                  <span
                    style={{
                      fontSize: 44,
                      fontWeight: 700,
                      color: verdictInk,
                      lineHeight: 1.1,
                    }}
                  >
                    {verdictTitle}
                  </span>
                  <span
                    style={{
                      fontSize: 25,
                      fontWeight: 500,
                      color: withAlpha(verdictInk, 0.88),
                      lineHeight: 1.25,
                    }}
                  >
                    {verdictSub}
                  </span>
                </div>
              </div>

              {/* End: Crisp White Safety Gap Capsule + Safety Score */}
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  gap: 6,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    minWidth: 104,
                    paddingLeft: 24,
                    paddingRight: 24,
                    paddingTop: 10,
                    paddingBottom: 10,
                    borderRadius: 22,
                    backgroundColor: palette.white,
                    borderWidth: 2,
                    borderStyle: "solid",
                    borderColor: verdictBorder,
                  }}
                >
                  <span
                    style={{
                      fontSize: 38,
                      fontWeight: 700,
                      color: verdictInk,
                      lineHeight: 1,
                    }}
                  >
                    {safetyGapDisplay}
                  </span>
                </div>
                <span
                  style={{
                    fontSize: 21,
                    fontWeight: 700,
                    color: withAlpha(verdictInk, 0.82),
                  }}
                >
                  {safetySubLabel}
                </span>
              </div>
            </div>

            {/* Calibrated Safety Progress Track */}
            {safetyScore > 0 ? (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  position: "relative",
                  width: progressTrackWidth,
                  height: 24,
                }}
              >
                <div
                  style={{
                    width: progressTrackWidth,
                    height: 12,
                    borderRadius: 999,
                    backgroundColor: palette.white,
                    display: "flex",
                    flexDirection: isAr ? "row-reverse" : "row",
                    overflow: "hidden",
                  }}
                >
                  <div
                    style={{
                      width: `${safetyProgressPct}%`,
                      height: 12,
                      borderRadius: 999,
                      backgroundColor: verdictFill,
                      display: "flex",
                    }}
                  />
                </div>
                {/* Vertical Safety Line Tick */}
                <div
                  style={{
                    position: "absolute",
                    top: 0,
                    ...(isAr
                      ? { right: Math.max(0, markerOffset - 3) }
                      : { left: Math.max(0, markerOffset - 3) }),
                    width: 6,
                    height: 24,
                    borderRadius: 999,
                    backgroundColor: palette.slate500,
                    borderWidth: 2,
                    borderStyle: "solid",
                    borderColor: palette.white,
                    display: "flex",
                  }}
                />
              </div>
            ) : null}
          </div>

          {/* LAYER 3: Option B High-Suspense Royal Navy Scoreboard Card */}
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
              borderRadius: 34,
              backgroundImage: `linear-gradient(155deg, ${palette.navyDeep} 0%, ${palette.navy} 58%, ${palette.navyLight} 100%)`,
              borderWidth: 2,
              borderStyle: "solid",
              borderColor: withAlpha(palette.white, 0.12),
              paddingTop: 26,
              paddingBottom: 28,
              paddingLeft: 34,
              paddingRight: 34,
              gap: 26,
            }}
          >
            {/* Top Row: Team Name + Status Badge */}
            <div
              style={{
                display: "flex",
                flexDirection: isAr ? "row-reverse" : "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 16,
              }}
            >
              <div
                style={{
                  display: "flex",
                  flexDirection: isAr ? "row-reverse" : "row",
                  alignItems: "center",
                  gap: 12,
                }}
              >
                <div
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: 999,
                    backgroundColor: palette.pitch,
                    display: "flex",
                  }}
                />
                <span
                  style={{
                    fontSize: 23,
                    fontWeight: 700,
                    color: palette.white,
                  }}
                >
                  {teamNameDisplay}
                </span>
                {!hasEvent ? (
                  <span
                    style={{
                      fontSize: 19,
                      fontWeight: 500,
                      color: withAlpha(palette.white, 0.65),
                    }}
                  >
                    {livePulseBannerTitle}
                  </span>
                ) : null}
              </div>

              <div
                style={{
                  display: "flex",
                  flexDirection: isAr ? "row-reverse" : "row",
                  alignItems: "center",
                  gap: 10,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    paddingLeft: 18,
                    paddingRight: 18,
                    paddingTop: 7,
                    paddingBottom: 7,
                    borderRadius: 999,
                    backgroundColor: palette.pitch,
                    color: palette.navyDeep,
                    fontSize: 19,
                    fontWeight: 700,
                  }}
                >
                  {postSubsBadge}
                </div>
                {!hasEvent ? (
                  <div
                    style={{
                      display: "flex",
                      flexDirection: isAr ? "row-reverse" : "row",
                      alignItems: "center",
                      gap: 8,
                      paddingLeft: 16,
                      paddingRight: 16,
                      paddingTop: 7,
                      paddingBottom: 7,
                      borderRadius: 999,
                      backgroundColor: withAlpha(palette.white, 0.12),
                      color: palette.white,
                      fontSize: 19,
                      fontWeight: 700,
                    }}
                  >
                    <span>{gwTagLeft}</span>
                    <div
                      style={{
                        width: 4,
                        height: 4,
                        borderRadius: 999,
                        backgroundColor: withAlpha(palette.white, 0.5),
                        display: "flex",
                      }}
                    />
                    <span
                      style={{
                        color: data.isLive ? palette.pitch : palette.skyBright,
                      }}
                    >
                      {gwTagStatus}
                    </span>
                  </div>
                ) : null}
              </div>
            </div>

            {/* Center Split Hero: GW Points | Live Rank Swing (Option B Suspense!) */}
            <div
              style={{
                display: "flex",
                flexDirection: isAr ? "row-reverse" : "row",
                alignItems: "center",
                justifyContent: "space-between",
                paddingTop: 8,
                paddingBottom: 8,
              }}
            >
              {/* Column 1: GW Points */}
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  width: "46%",
                  gap: 8,
                }}
              >
                <span
                  style={{
                    fontSize: 24,
                    fontWeight: 700,
                    color: withAlpha(palette.white, 0.78),
                  }}
                >
                  {gwPointsLabel}
                </span>
                <span
                  style={{
                    fontSize: 108,
                    fontWeight: 700,
                    color: palette.pitch,
                    lineHeight: 0.98,
                  }}
                >
                  {gwPoints}
                </span>
                <div
                  style={{
                    display: "flex",
                    flexDirection: isAr ? "row-reverse" : "row",
                    alignItems: "center",
                    gap: 10,
                    fontSize: 21,
                    fontWeight: 500,
                    color: withAlpha(palette.white, 0.74),
                  }}
                >
                  <span>{playedPartText}</span>
                  {remainingPartText ? (
                    <div
                      style={{
                        width: 5,
                        height: 5,
                        borderRadius: 999,
                        backgroundColor: withAlpha(palette.white, 0.45),
                        display: "flex",
                      }}
                    />
                  ) : null}
                  {remainingPartText ? <span>{remainingPartText}</span> : null}
                </div>
              </div>

              {/* Vertical Divider */}
              <div
                style={{
                  width: 2,
                  height: 170,
                  backgroundColor: withAlpha(palette.white, 0.14),
                  display: "flex",
                }}
              />

              {/* Column 2: Option B Suspense — Live Rank Swing + Reveal Capsule */}
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  width: "52%",
                  gap: 12,
                }}
              >
                <span
                  style={{
                    fontSize: 24,
                    fontWeight: 700,
                    color: withAlpha(palette.white, 0.78),
                  }}
                >
                  {rankSwingLabel}
                </span>

                <div
                  style={{
                    display: "flex",
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 12,
                  }}
                >
                  {rankSwingDirection ? (
                    <RankTrendTriangleSvg
                      direction={rankSwingDirection}
                      color={rankSwingColor}
                    />
                  ) : null}
                  <span
                    style={{
                      fontSize: 56,
                      fontWeight: 700,
                      color: rankSwingColor,
                      lineHeight: 1.05,
                    }}
                  >
                    {rankSwingNumDisplay}
                  </span>
                </div>

                {rankPctDisplay ? (
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      paddingLeft: 18,
                      paddingRight: 18,
                      paddingTop: 5,
                      paddingBottom: 5,
                      borderRadius: 999,
                      backgroundColor: withAlpha(rankSwingColor, 0.18),
                      borderWidth: 1,
                      borderStyle: "solid",
                      borderColor: withAlpha(rankSwingColor, 0.4),
                    }}
                  >
                    <span
                      style={{
                        fontSize: 22,
                        fontWeight: 700,
                        color: rankSwingColor,
                      }}
                    >
                      {rankPctDisplay}
                    </span>
                  </div>
                ) : null}

                {/* Suspense Teaser Pill pointing to DoctorFPL */}
                <div
                  style={{
                    display: "flex",
                    flexDirection: isAr ? "row-reverse" : "row",
                    alignItems: "center",
                    gap: 8,
                    marginTop: 4,
                    paddingLeft: 18,
                    paddingRight: 18,
                    paddingTop: 8,
                    paddingBottom: 8,
                    borderRadius: 14,
                    backgroundColor: withAlpha(palette.skyBright, 0.12),
                    borderWidth: 1,
                    borderStyle: "solid",
                    borderColor: withAlpha(palette.skyBright, 0.35),
                  }}
                >
                  <SuspenseLockIcon color={palette.skyBright} />
                  <span
                    style={{
                      fontSize: 19,
                      fontWeight: 700,
                      color: palette.skyBright,
                    }}
                  >
                    {revealHintText}
                  </span>
                </div>
              </div>
            </div>

            {/* Bottom 3-Column Broadcast Ticker (Safety · Cyan Average · Top 10K) */}
            <div
              style={{
                display: "flex",
                flexDirection: isAr ? "row-reverse" : "row",
                alignItems: "center",
                justifyContent: "space-between",
                borderTopWidth: 2,
                borderTopStyle: "solid",
                borderTopColor: withAlpha(palette.white, 0.12),
                paddingTop: 22,
              }}
            >
              {/* Safety */}
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  width: "32%",
                  gap: 6,
                }}
              >
                <span
                  style={{
                    fontSize: 21,
                    fontWeight: 500,
                    color: withAlpha(palette.white, 0.72),
                  }}
                >
                  {safetyHeader}
                </span>
                <span
                  style={{
                    fontSize: 34,
                    fontWeight: 700,
                    color: palette.white,
                  }}
                >
                  {safetyScore}
                </span>
              </div>

              <div
                style={{
                  width: 2,
                  height: 54,
                  backgroundColor: withAlpha(palette.white, 0.12),
                  display: "flex",
                }}
              />

              {/* Overall Average (Signature Broadcast Cyan) */}
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  width: "32%",
                  gap: 6,
                }}
              >
                <span
                  style={{
                    fontSize: 21,
                    fontWeight: 700,
                    color: palette.skyBright,
                  }}
                >
                  {avgHeader}
                </span>
                <span
                  style={{
                    fontSize: 34,
                    fontWeight: 700,
                    color: palette.skyBright,
                  }}
                >
                  {data.overallAverage !== null
                    ? Math.round(data.overallAverage)
                    : "—"}
                </span>
              </div>

              <div
                style={{
                  width: 2,
                  height: 54,
                  backgroundColor: withAlpha(palette.white, 0.12),
                  display: "flex",
                }}
              />

              {/* Top 10K Average */}
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  width: "32%",
                  gap: 6,
                }}
              >
                <span
                  style={{
                    fontSize: 21,
                    fontWeight: 500,
                    color: withAlpha(palette.white, 0.72),
                  }}
                >
                  {top10kHeader}
                </span>
                <span
                  style={{
                    fontSize: 34,
                    fontWeight: 700,
                    color: palette.white,
                  }}
                >
                  {data.top10kAverage !== null
                    ? data.top10kAverage.toFixed(1)
                    : "—"}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Branded Footer Attribution Bar */}
        <div
          style={{
            display: "flex",
            flexDirection: isAr ? "row-reverse" : "row",
            alignItems: "center",
            justifyContent: "space-between",
            paddingLeft: 10,
            paddingRight: 10,
          }}
        >
          <div
            style={{
              display: "flex",
              flexDirection: "row",
              alignItems: "center",
              gap: 10,
            }}
          >
            <DoctorFplLionMark size={40} palette={palette} />
            <div
              style={{
                display: "flex",
                flexDirection: "row",
                alignItems: "baseline",
                gap: 6,
                fontSize: 26,
                fontWeight: 700,
                letterSpacing: 1,
              }}
            >
              {/* i18n-exempt: brand wordmark, identical in English and Arabic. */}
              <span style={{ color: palette.navyDeep }}>DOCTOR</span>
              {/* i18n-exempt: brand acronym, identical in English and Arabic. */}
              <span style={{ color: palette.pitchStrong }}>FPL</span>
            </div>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              paddingLeft: 20,
              paddingRight: 20,
              paddingTop: 7,
              paddingBottom: 7,
              borderRadius: 999,
              backgroundColor: palette.navyDeep,
              color: palette.pitch,
              fontSize: 19,
              fontWeight: 700,
            }}
          >
            {tgCopy.liveAlertCardFooterUrl}
          </div>
        </div>
      </div>
    ),
    {
      width,
      height,
      fonts,
    }
  );
}

export async function renderLiveAlertCardBuffer(
  data: LiveAlertCardData
): Promise<Uint8Array> {
  const res = await renderLiveAlertCardResponse(data);
  const arr = await res.arrayBuffer();
  return new Uint8Array(arr);
}
