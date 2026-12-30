import fs from "node:fs";
import path from "node:path";
import React from "react";
import { ImageResponse } from "next/og";
import { LION_CROWN_D, LION_HEX_BODY_D } from "@/components/brand-icons";
import {
  formatPointsText,
  pointUnitForCount,
} from "@/components/live/live-format";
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
  goldStrong: string;
  danger: string;
  alertRed: string;
  white: string;
  canvas: string;
  slate100: string;
  slate200: string;
  slate300: string;
  slate500: string;
  slate700: string;
  turfA: string;
  turfB: string;
  dugout: string;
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

type PortraitAsset = {
  uri: string;
  isSquare: boolean;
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
    goldStrong: pick("--color-gold-strong"),
    danger: pick("--color-danger"),
    alertRed: pick("--color-alert-red"),
    white: pick("--color-white"),
    canvas: pick("--color-canvas"),
    slate100: pick("--color-slate-100"),
    slate200: pick("--color-slate-200"),
    slate300: pick("--color-slate-300"),
    slate500: pick("--color-slate-500"),
    slate700: pick("--color-slate-700"),
    turfA: pick("--color-turf-stripe-a"),
    turfB: pick("--color-turf-stripe-b"),
    dugout: pick("--color-dugout"),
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
        headers: { "user-agent": "DoctorFPL-LiveAlertCard/4.0" },
      });
      if (!res.ok) return null;
      const mime = res.headers.get("content-type") || "image/png";
      if (!mime.startsWith("image/")) return null;
      const arr = await res.arrayBuffer();
      if (arr.byteLength === 0 || arr.byteLength > 2_000_000) return null;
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

function stripLeadingEmoji(raw: string): string {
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

function resolveBannerActionText(
  locale: Locale,
  kind: LiveAlertEventKind,
  multiplier: number
): string {
  const tg = getDictionary(locale).social.tg;
  const pickTemplate = (): string => {
    switch (kind) {
      case "goal":
        if (multiplier >= 3) return tg.liveAlertBannerGoalTc;
        if (multiplier >= 2) return tg.liveAlertBannerGoalCap;
        return tg.liveAlertBannerGoal;
      case "assist":
        return tg.liveAlertBannerAssist;
      case "penalty_saved":
        return tg.liveAlertBannerPenSave;
      case "penalty_missed":
        return tg.liveAlertBannerPenMiss;
      case "red_card":
        return tg.liveAlertBannerRedCard;
      case "own_goal":
        return tg.liveAlertBannerOwnGoal;
      case "cs_lost":
        return tg.liveAlertBannerCsLost;
      case "defcon":
        return tg.liveAlertBannerDefcon;
      case "bonus_confirmed":
        return tg.liveAlertBannerBonus;
      case "var_goal_cancelled":
      case "var_assist_cancelled":
        return tg.liveAlertBannerVar;
    }
  };
  return pickTemplate().replace("{player}", "").trim();
}

function EventVectorIcon({
  kind,
  color,
  size = 28,
}: {
  kind: LiveAlertEventKind | "pulse";
  color: string;
  size?: number;
}) {
  if (kind === "pulse") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <path
          d="M13 2.5L4.5 13.5H11.5L10.5 21.5L19.5 10.5H12.5L13 2.5Z"
          fill={color}
        />
      </svg>
    );
  }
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
          fill={kind === "cs_lost" ? "none" : withAlpha(color, 0.22)}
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

/**
 * Bold inline broadcast accent mark rendered next to the crisp pure-white
 * event headline (e.g. crisp red cross for CS loss/miss, glowing football for
 * goals, gold star for bonus).
 */
function HeadlineAccentMark({
  kind,
  multiplier,
  palette,
  size = 30,
}: {
  kind: LiveAlertEventKind;
  multiplier: number;
  palette: CardPalette;
  size?: number;
}) {
  if (
    kind === "cs_lost" ||
    kind === "penalty_missed" ||
    kind === "own_goal"
  ) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <path
          d="M5.5 5.5L18.5 18.5M18.5 5.5L5.5 18.5"
          stroke={palette.alertRed}
          strokeWidth="4.4"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  if (kind === "red_card") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <rect
          x="6"
          y="3"
          width="12"
          height="18"
          rx="2.6"
          fill={palette.alertRed}
        />
      </svg>
    );
  }
  if (kind === "goal" && multiplier >= 2) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <path
          d="M3.5 17.5L5.2 7.8L9.6 11.4L12 5.2L14.4 11.4L18.8 7.8L20.5 17.5H3.5Z"
          fill={palette.gold}
        />
        <rect x="4" y="18.8" width="16" height="2.4" rx="1.2" fill={palette.gold} />
      </svg>
    );
  }
  if (kind === "goal") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <path
          d="M13 2.2L4.2 13.4H11.3L10.3 21.8L19.8 10.6H12.7L13 2.2Z"
          fill={palette.pitch}
        />
      </svg>
    );
  }
  if (kind === "assist") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <circle cx="12" cy="12" r="9" stroke={palette.pitch} strokeWidth="2.6" />
        <circle cx="12" cy="12" r="4.5" stroke={palette.pitch} strokeWidth="2.4" />
        <circle cx="12" cy="12" r="1.8" fill={palette.pitch} />
      </svg>
    );
  }
  if (kind === "penalty_saved" || kind === "defcon") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <path
          d="M12 2.8L4.5 6V11.8C4.5 16.5 7.7 20.3 12 21.6C16.3 20.3 19.5 16.5 19.5 11.8V6L12 2.8Z"
          fill={palette.pitch}
        />
        <path
          d="M8.4 12.2L10.9 14.7L15.8 9.6"
          stroke={palette.navyDeep}
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (kind === "bonus_confirmed") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <polygon
          points="12,2.5 14.9,8.5 21.5,9.5 16.7,14.1 17.8,20.7 12,17.6 6.2,20.7 7.3,14.1 2.5,9.5 9.1,8.5"
          fill={palette.gold}
        />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <path
        d="M5.5 5.5L18.5 18.5M18.5 5.5L5.5 18.5"
        stroke={palette.gold}
        strokeWidth="4.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function VerdictArrowSvg({
  tone,
  palette,
  size = 68,
}: {
  tone: "up" | "down" | "neutral";
  palette: CardPalette;
  size?: number;
}) {
  if (tone === "neutral") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <circle cx="12" cy="12" r="12" fill={palette.slate200} />
        <rect
          x="7"
          y="10.8"
          width="10"
          height="2.4"
          rx="1.2"
          fill={palette.slate500}
        />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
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

function DoctorFplLionMarkLight({
  size,
  palette,
}: {
  size: number;
  palette: CardPalette;
}) {
  return (
    <svg width={size} height={size} viewBox="16 4 224 248" fill="none">
      <path d={LION_CROWN_D} fill={palette.pitch} fillRule="evenodd" />
      <path d={LION_HEX_BODY_D} fill={palette.white} />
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
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
      {direction === "up" ? (
        <polygon points="12,4 21,19 3,19" fill={color} />
      ) : (
        <polygon points="12,20 21,5 3,5" fill={color} />
      )}
    </svg>
  );
}

function LiveChartIcon({ color }: { color: string }) {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
      <path
        d="M4 5V19H20"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M7.5 15L11.2 11.2L14.2 13.8L19 8.5"
        stroke={color}
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M15.8 8.5H19V11.7"
        stroke={color}
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Renders DoctorFPL's Signature Stadium Pitch Turf Broadcast Poster (`1080x850`):
 * - Rich mowed 2D Stadium Turf stripes + pitch markings + emerald broadcast depth
 * - Row 1: Translucent dark-emerald glass header bar with edge accent stripe,
 *   event icon box, pure-white bold headline + match/minute subtitle, and Live GW pill
 * - Row 2 (Flush Split Arena):
 *   - Inline-Start (`364px`): Framed frosted-glass Hero Player Card (portrait
 *     framed cleanly inside the white border + Club Crest + Captain Armband +
 *     Dark Navy Nameplate + Pure White 2-line stacked Event & Points floor)
 *   - Inline-End (`634px`): Official Green/Red Arrow Verdict Card + Deep Navy-
 *     to-Emerald Glass Scoreboard (`GW Points` | `Event Rank Impact` + Safety /
 *     Cyan Avg / Top 10K)
 * - Row 3: Dark Navy Live Analytics CTA Bar (`doctorfpl.com`)
 * - Row 4: Branded `DOCTOR FPL` Stadium Pill + `doctorfpl.com/live`
 */
export async function renderLiveAlertCardResponse(
  data: LiveAlertCardData
): Promise<ImageResponse> {
  const palette = loadCardPalette();
  const fonts = loadCardFonts();
  const dict = getDictionary(data.locale);
  const liveCopy = dict.live;
  const tgCopy = dict.social.tg;
  const clubsMap = dict.settings.clubs as Record<string, string>;
  const isAr = data.locale === "ar";

  const width = 1080;
  const height = 850;
  const stripeCount = 10;
  const stripeH = Math.ceil(height / stripeCount);

  // Resolve featured hero player (triggering event player OR `/live` GW star)
  const heroEvent = data.mode === "event" ? data.heroEvent : null;
  const pulseStar = !heroEvent ? (data.pulseStar ?? null) : null;
  const hasHeroPlayer = Boolean(heroEvent || pulseStar);

  const heroPlayerCode =
    heroEvent?.playerCode ?? pulseStar?.playerCode ?? null;
  const heroTeamCode = heroEvent?.teamCode ?? pulseStar?.teamCode ?? 0;
  const heroPlayerName =
    heroEvent?.playerName ?? pulseStar?.playerName ?? data.teamName;
  const heroMultiplier = heroEvent?.multiplier ?? pulseStar?.multiplier ?? 1;

  const [portrait, badgeUri] = await Promise.all([
    heroPlayerCode ? fetchHeroPortrait(heroPlayerCode) : Promise.resolve(null),
    heroTeamCode > 0
      ? fetchImageDataUri(getTeamBadge(heroTeamCode))
      : Promise.resolve(null),
  ]);

  const heroIsPositive = heroEvent ? isPositiveAlertEvent(heroEvent.kind) : true;
  const heroIsVar =
    heroEvent?.kind === "var_goal_cancelled" ||
    heroEvent?.kind === "var_assist_cancelled";
  const heroAccent = heroEvent
    ? heroIsVar
      ? palette.gold
      : heroIsPositive
        ? palette.pitch
        : palette.alertRed
    : data.verdictTone === "down"
      ? palette.alertRed
      : palette.pitch;
  const heroAccentOnWhite = heroEvent
    ? heroIsVar
      ? palette.goldStrong
      : heroIsPositive
        ? palette.pitchStrong
        : palette.alertRed
    : palette.pitchStrong;

  // Row 1: Pure-white broadcast event headline + match/minute subtitle
  const bannerIconKind: LiveAlertEventKind | "pulse" =
    heroEvent?.kind ?? "pulse";
  const bannerActionRaw = heroEvent
    ? resolveBannerActionText(data.locale, heroEvent.kind, heroEvent.multiplier)
    : tgCopy.liveAlertBannerPulse;
  const bannerActionText = satoriText(data.locale, bannerActionRaw);
  const bannerPlayerDisplay = heroEvent
    ? satoriText(data.locale, heroEvent.playerName)
    : null;
  const combinedHeadlineLen =
    bannerActionRaw.length + (heroEvent?.playerName.length ?? 0);
  const bannerFontSize =
    combinedHeadlineLen > 28 ? 32 : combinedHeadlineLen > 22 ? 36 : 40;

  const matchCtx = heroEvent?.match ?? null;
  let matchTeamsDisplay: string | null = null;
  let matchClockDisplay: string | null = null;
  if (matchCtx && matchCtx.homeShort && matchCtx.awayShort) {
    const homeLabel = clubsMap[matchCtx.homeShort] ?? matchCtx.homeShort;
    const awayLabel = clubsMap[matchCtx.awayShort] ?? matchCtx.awayShort;
    matchTeamsDisplay = satoriText(
      data.locale,
      format(tgCopy.liveAlertCardMatchVs, {
        home: homeLabel,
        away: awayLabel,
      })
    );
    if (matchCtx.finished) {
      matchClockDisplay = satoriText(data.locale, tgCopy.liveAlertCardMatchFt);
    } else if (matchCtx.minute && matchCtx.minute > 0) {
      matchClockDisplay = satoriText(
        data.locale,
        format(tgCopy.liveAlertCardMatchMin, { min: matchCtx.minute })
      );
    } else if (data.isLive) {
      matchClockDisplay = satoriText(
        data.locale,
        tgCopy.liveAlertCardMatchLive
      );
    }
  }

  const gwTagLeft = satoriText(
    data.locale,
    format(dict.social.cardGwBadge, { gw: data.gameweekId })
  );
  const gwTagStatus = satoriText(
    data.locale,
    data.isLive ? liveCopy.liveBadge : liveCopy.finalizedBadge
  );

  // Hero Player Card texts (2 clean stacked lines on white floor)
  const captainArmbandText =
    heroMultiplier >= 3
      ? "3xC" // i18n-exempt: universal FPL Triple Captain armband symbol
      : "C"; // i18n-exempt: universal FPL Captain armband symbol
  const heroActionTitle = satoriText(
    data.locale,
    heroEvent
      ? eventPlainLabel(data.locale, heroEvent.kind)
      : tgCopy.liveAlertCardStarTag
  );
  const heroSignedPointsOnly = heroEvent
    ? formatSignedInt(heroEvent.effectivePointsDelta)
    : `${pulseStar?.gwPoints ?? data.gwPoints}`;
  const pulsePointsUnit = !heroEvent
    ? satoriText(
        data.locale,
        pointUnitForCount(pulseStar?.gwPoints ?? data.gwPoints, liveCopy)
      )
    : null;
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

  // Verdict card (1:1 parity with `/live`)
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

  // Scoreboard strings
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

  const rankImpactLabel = satoriText(
    data.locale,
    heroEvent
      ? tgCopy.liveAlertCardEventRankImpactLabel
      : tgCopy.liveAlertCardRankSwingLabel
  );
  const rankDelta = data.rankDelta;
  const rankSwingMagnitude =
    rankDelta !== null ? Math.abs(Math.round(rankDelta)).toLocaleString("en-US") : "—";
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
        ? palette.alertRed
        : palette.white;
  const safeRankPct =
    data.rankDeltaPercent !== null
      ? Number(data.rankDeltaPercent.toFixed(1)) || 0
      : null;
  const rankPctDisplay =
    safeRankPct !== null
      ? `(${safeRankPct > 0 ? "+" : ""}${safeRankPct.toFixed(1)}%)`
      : null;

  const safetyHeader = satoriText(data.locale, tgCopy.liveAlertCardSafety);
  const avgHeader = satoriText(data.locale, tgCopy.liveAlertCardAverage);
  const top10kHeader = satoriText(data.locale, tgCopy.liveAlertCardTop10k);
  const revealHintText = satoriText(
    data.locale,
    tgCopy.liveAlertCardRevealHint
  );

  const rightPanelWidth = hasHeroPlayer ? 634 : 1016;
  const progressTrackWidth = rightPanelWidth - 56;
  const markerOffset = Math.round((progressTrackWidth * safetyMarkerPct) / 100);

  const playerNameFontSize =
    heroPlayerName.length > 14 ? 26 : heroPlayerName.length > 10 ? 30 : 34;

  return new ImageResponse(
    (
      <div
        style={{
          width,
          height,
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          backgroundColor: palette.turfB,
          paddingTop: 22,
          paddingBottom: 18,
          paddingLeft: 32,
          paddingRight: 32,
          fontFamily: CARD_FONT_FAMILY,
          position: "relative",
          overflow: "hidden",
        }}
      >
        {/* 1. Rich Mowed 2D Stadium Turf Stripes */}
        <div
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            width,
            height,
            display: "flex",
            flexDirection: "column",
          }}
        >
          {Array.from({ length: stripeCount }).map((_, idx) => (
            <div
              key={idx}
              style={{
                width,
                height: stripeH,
                backgroundColor: idx % 2 === 0 ? palette.turfA : palette.turfB,
                display: "flex",
              }}
            />
          ))}
        </div>

        {/* 2. Subtle White Stadium Pitch Markings */}
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          style={{ position: "absolute", top: 0, left: 0 }}
        >
          <line
            x1="0"
            y1="435"
            x2={width}
            y2="435"
            stroke={withAlpha(palette.white, 0.14)}
            strokeWidth="3"
          />
          <circle
            cx={width / 2}
            cy="435"
            r="195"
            fill="none"
            stroke={withAlpha(palette.white, 0.14)}
            strokeWidth="3"
          />
          <rect
            x="240"
            y="-4"
            width="600"
            height="112"
            fill="none"
            stroke={withAlpha(palette.white, 0.13)}
            strokeWidth="3"
          />
        </svg>

        {/* 3. Stadium Floodlight Glow + Balanced Emerald Broadcast Depth */}
        <div
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            width,
            height,
            backgroundImage: `radial-gradient(circle at 54% 42%, ${withAlpha(palette.pitch, 0.22)} 0%, ${withAlpha(palette.skyBright, 0.11)} 40%, transparent 72%)`,
            display: "flex",
          }}
        />
        <div
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            width,
            height,
            backgroundImage: `radial-gradient(circle at 50% 48%, transparent 40%, ${withAlpha(palette.dugout, 0.26)} 100%)`,
            display: "flex",
          }}
        />

        {/* ROW 1: TRANSLUCENT DARK-EMERALD GLASS HEADER WITH MATCH & MINUTE */}
        <div
          style={{
            display: "flex",
            flexDirection: isAr ? "row-reverse" : "row",
            alignItems: "center",
            justifyContent: "space-between",
            height: 110,
            borderRadius: 24,
            backgroundImage: `linear-gradient(180deg, ${withAlpha(palette.dugout, 0.38)} 0%, ${withAlpha(palette.dugout, 0.5)} 100%)`,
            borderWidth: 1.5,
            borderStyle: "solid",
            borderColor: withAlpha(palette.white, 0.36),
            paddingLeft: 26,
            paddingRight: 26,
            position: "relative",
            overflow: "hidden",
          }}
        >
          {/* Start-edge vertical accent bar */}
          <div
            style={{
              position: "absolute",
              top: 0,
              bottom: 0,
              ...(isAr ? { right: 0 } : { left: 0 }),
              width: 10,
              backgroundColor: heroAccent,
              display: "flex",
            }}
          />

          {/* Event Icon Box + 2-Line Headline & Match Context */}
          <div
            style={{
              display: "flex",
              flexDirection: isAr ? "row-reverse" : "row",
              alignItems: "center",
              gap: 16,
              ...(isAr ? { paddingRight: 10 } : { paddingLeft: 10 }),
            }}
          >
            <div
              style={{
                width: 54,
                height: 54,
                borderRadius: 15,
                backgroundColor: withAlpha(palette.navyDeep, 0.52),
                borderWidth: 1.5,
                borderStyle: "solid",
                borderColor: withAlpha(palette.white, 0.16),
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <EventVectorIcon
                kind={bannerIconKind}
                color={heroAccent}
                size={28}
              />
            </div>

            <div
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: isAr ? "flex-end" : "flex-start",
                justifyContent: "center",
                gap: 5,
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
                {heroEvent ? (
                  <HeadlineAccentMark
                    kind={heroEvent.kind}
                    multiplier={heroEvent.multiplier}
                    palette={palette}
                    size={28}
                  />
                ) : null}
                <span
                  style={{
                    fontSize: bannerFontSize,
                    fontWeight: 700,
                    color: palette.white,
                    lineHeight: 1.06,
                  }}
                >
                  {bannerActionText}
                </span>
                {bannerPlayerDisplay ? (
                  <span
                    style={{
                      fontSize: bannerFontSize,
                      fontWeight: 700,
                      color: palette.white,
                      lineHeight: 1.06,
                    }}
                  >
                    {bannerPlayerDisplay}
                  </span>
                ) : null}
              </div>

              {matchTeamsDisplay ? (
                <div
                  style={{
                    display: "flex",
                    flexDirection: isAr ? "row-reverse" : "row",
                    alignItems: "center",
                    gap: 10,
                    fontSize: 20,
                    fontWeight: 500,
                    color: withAlpha(palette.white, 0.8),
                    lineHeight: 1.1,
                  }}
                >
                  <span>{matchTeamsDisplay}</span>
                  {matchClockDisplay ? (
                    <div
                      style={{
                        width: 5,
                        height: 5,
                        borderRadius: 999,
                        backgroundColor: withAlpha(palette.white, 0.55),
                        display: "flex",
                      }}
                    />
                  ) : null}
                  {matchClockDisplay ? <span>{matchClockDisplay}</span> : null}
                </div>
              ) : null}
            </div>
          </div>

          {/* Translucent Dark-Emerald Live GW Pill */}
          <div
            style={{
              display: "flex",
              flexDirection: isAr ? "row-reverse" : "row",
              alignItems: "center",
              gap: 9,
              paddingLeft: 20,
              paddingRight: 20,
              paddingTop: 10,
              paddingBottom: 10,
              borderRadius: 999,
              backgroundColor: withAlpha(palette.dugout, 0.44),
              borderWidth: 1.5,
              borderStyle: "solid",
              borderColor: withAlpha(palette.white, 0.24),
            }}
          >
            <div
              style={{
                width: 10,
                height: 10,
                borderRadius: 999,
                backgroundColor: data.isLive ? palette.pitch : palette.skyBright,
                display: "flex",
              }}
            />
            <span
              style={{
                fontSize: 19,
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
                fontSize: 19,
                fontWeight: 700,
                color: data.isLive ? palette.pitch : palette.skyBright,
              }}
            >
              {gwTagStatus}
            </span>
          </div>
        </div>

        {/* ROW 2: FLUSH SPLIT BROADCAST ARENA ON STADIUM TURF */}
        <div
          style={{
            display: "flex",
            flexDirection: isAr ? "row-reverse" : "row",
            alignItems: "stretch",
            justifyContent: "space-between",
            height: 540,
            gap: 18,
            position: "relative",
          }}
        >
          {/* START HALF: FRAMED FROSTED-GLASS HERO PLAYER CARD */}
          {hasHeroPlayer ? (
            <div
              style={{
                width: 364,
                height: 540,
                borderRadius: 26,
                borderWidth: 2.5,
                borderStyle: "solid",
                borderColor: withAlpha(palette.white, 0.88),
                display: "flex",
                flexDirection: "column",
                position: "relative",
                overflow: "hidden",
              }}
            >
              {/* Frosted Emerald Glass Portrait Stage (framed cleanly inside!) */}
              <div
                style={{
                  width: 359,
                  height: 365,
                  backgroundImage: `linear-gradient(180deg, ${withAlpha(palette.white, 0.16)} 0%, ${withAlpha(palette.turfA, 0.14)} 55%, ${withAlpha(palette.dugout, 0.18)} 100%)`,
                  position: "relative",
                  display: "flex",
                  alignItems: "flex-end",
                  justifyContent: "center",
                  overflow: "hidden",
                }}
              >
                {/* Subtle studio halo behind portrait */}
                <div
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: 359,
                    height: 365,
                    backgroundImage: `radial-gradient(circle at 50% 48%, ${withAlpha(palette.white, 0.15)} 0%, transparent 64%)`,
                    display: "flex",
                  }}
                />

                {/* Top Overlay Badges: Club Crest (start) & Captain Armband (end) */}
                <div
                  style={{
                    position: "absolute",
                    top: 14,
                    left: 14,
                    right: 14,
                    display: "flex",
                    flexDirection: isAr ? "row-reverse" : "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                  }}
                >
                  {badgeUri ? (
                    <div
                      style={{
                        width: 54,
                        height: 54,
                        borderRadius: 999,
                        backgroundColor: palette.white,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={badgeUri} alt="" width={38} height={38} />
                    </div>
                  ) : (
                    <div style={{ width: 54, height: 54, display: "flex" }} />
                  )}

                  {heroMultiplier >= 2 ? (
                    <div
                      style={{
                        minWidth: 50,
                        height: 50,
                        paddingLeft: 12,
                        paddingRight: 12,
                        borderRadius: 999,
                        backgroundColor: palette.gold,
                        borderWidth: 3,
                        borderStyle: "solid",
                        borderColor: palette.white,
                        color: palette.navyDeep,
                        fontSize: heroMultiplier >= 3 ? 20 : 25,
                        fontWeight: 700,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      {captainArmbandText}
                    </div>
                  ) : null}
                </div>

                {portrait ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={portrait.uri}
                    alt=""
                    width={portrait.isSquare ? 354 : 274}
                    height={portrait.isSquare ? 354 : 348}
                    style={{
                      objectFit: "contain",
                      objectPosition: "bottom center",
                    }}
                  />
                ) : (
                  <div
                    style={{
                      width: 170,
                      height: 170,
                      marginBottom: 80,
                      borderRadius: 999,
                      backgroundColor: withAlpha(palette.white, 0.22),
                      color: palette.white,
                      fontSize: 64,
                      fontWeight: 700,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    {heroPlayerName.slice(0, 2).toUpperCase()}
                  </div>
                )}
              </div>

              {/* Solid Dark Navy Nameplate with crisp accent top stripe */}
              <div
                style={{
                  width: 359,
                  height: 62,
                  backgroundColor: palette.navyDeep,
                  borderTopWidth: 3,
                  borderTopStyle: "solid",
                  borderTopColor: heroAccent,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  paddingLeft: 16,
                  paddingRight: 16,
                }}
              >
                <span
                  style={{
                    fontSize: playerNameFontSize,
                    fontWeight: 700,
                    color: palette.white,
                    lineHeight: 1.05,
                  }}
                >
                  {heroPlayerName}
                </span>
              </div>

              {/* Pure White 2-Line Stacked Event & Points Floor */}
              <div
                style={{
                  width: 359,
                  height: 108,
                  backgroundColor: palette.white,
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: heroExtraNum ? 2 : 4,
                  paddingLeft: 16,
                  paddingRight: 16,
                }}
              >
                <span
                  style={{
                    fontSize: 25,
                    fontWeight: 700,
                    color: palette.navyDeep,
                    lineHeight: 1.15,
                  }}
                >
                  {heroActionTitle}
                </span>

                {heroEvent ? (
                  <span
                    style={{
                      fontSize: 38,
                      fontWeight: 700,
                      color: heroAccentOnWhite,
                      lineHeight: 1.02,
                    }}
                  >
                    {heroSignedPointsOnly}
                  </span>
                ) : (
                  <div
                    style={{
                      display: "flex",
                      flexDirection: isAr ? "row-reverse" : "row",
                      alignItems: "baseline",
                      gap: 8,
                      fontSize: 30,
                      fontWeight: 700,
                      color: heroAccentOnWhite,
                      lineHeight: 1.05,
                    }}
                  >
                    <span>{heroSignedPointsOnly}</span>
                    {pulsePointsUnit ? <span>{pulsePointsUnit}</span> : null}
                  </div>
                )}

                {heroExtraNum && heroExtraUnit ? (
                  <div
                    style={{
                      display: "flex",
                      flexDirection: isAr ? "row-reverse" : "row",
                      alignItems: "center",
                      gap: 5,
                      fontSize: 15,
                      fontWeight: 700,
                      color: palette.slate500,
                    }}
                  >
                    <span>{heroExtraNum}</span>
                    <span>{heroExtraUnit}</span>
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}

          {/* END HALF: VERDICT STRIP + DEEP NAVY-EMERALD GLASS SCOREBOARD */}
          <div
            style={{
              width: rightPanelWidth,
              height: 540,
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
              gap: 18,
            }}
          >
            {/* Top Card: Official DoctorFPL Green/Red Arrow Verdict Card */}
            <div
              style={{
                width: rightPanelWidth,
                height: 186,
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                borderRadius: 24,
                backgroundColor: verdictBg,
                borderWidth: 2,
                borderStyle: "solid",
                borderColor: verdictBorder,
                paddingTop: 22,
                paddingBottom: 20,
                paddingLeft: 28,
                paddingRight: 28,
              }}
            >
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
                    gap: 18,
                  }}
                >
                  <VerdictArrowSvg
                    tone={verdictTone}
                    palette={palette}
                    size={68}
                  />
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
                        fontSize: 38,
                        fontWeight: 700,
                        color: verdictInk,
                        lineHeight: 1.08,
                      }}
                    >
                      {verdictTitle}
                    </span>
                    <span
                      style={{
                        fontSize: 22,
                        fontWeight: 500,
                        color: withAlpha(verdictInk, 0.88),
                        lineHeight: 1.2,
                      }}
                    >
                      {verdictSub}
                    </span>
                  </div>
                </div>

                {/* Safety Gap Capsule */}
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    gap: 4,
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      minWidth: 90,
                      paddingLeft: 20,
                      paddingRight: 20,
                      paddingTop: 8,
                      paddingBottom: 8,
                      borderRadius: 20,
                      backgroundColor: palette.white,
                      borderWidth: 2,
                      borderStyle: "solid",
                      borderColor: verdictBorder,
                    }}
                  >
                    <span
                      style={{
                        fontSize: 34,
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
                      fontSize: 19,
                      fontWeight: 700,
                      color: withAlpha(verdictInk, 0.84),
                    }}
                  >
                    {safetySubLabel}
                  </span>
                </div>
              </div>

              {safetyScore > 0 ? (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    position: "relative",
                    width: progressTrackWidth,
                    height: 22,
                  }}
                >
                  <div
                    style={{
                      width: progressTrackWidth,
                      height: 11,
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
                        height: 11,
                        borderRadius: 999,
                        backgroundColor: verdictFill,
                        display: "flex",
                      }}
                    />
                  </div>
                  <div
                    style={{
                      position: "absolute",
                      top: 0,
                      ...(isAr
                        ? { right: Math.max(0, markerOffset - 3) }
                        : { left: Math.max(0, markerOffset - 3) }),
                      width: 6,
                      height: 22,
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

            {/* Bottom Card: Deep Navy-to-Emerald Glass Broadcast Scoreboard */}
            <div
              style={{
                width: rightPanelWidth,
                height: 336,
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                borderRadius: 24,
                backgroundImage: `linear-gradient(155deg, ${withAlpha(palette.navyDeep, 0.96)} 0%, ${withAlpha(palette.navy, 0.9)} 56%, ${withAlpha(palette.dugout, 0.88)} 100%)`,
                borderWidth: 1.5,
                borderStyle: "solid",
                borderColor: withAlpha(palette.white, 0.22),
                paddingTop: 26,
                paddingBottom: 22,
                paddingLeft: 26,
                paddingRight: 26,
              }}
            >
              <div
                style={{
                  display: "flex",
                  flexDirection: isAr ? "row-reverse" : "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  height: 184,
                }}
              >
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
                      fontSize: 22,
                      fontWeight: 700,
                      color: withAlpha(palette.white, 0.82),
                    }}
                  >
                    {gwPointsLabel}
                  </span>
                  <span
                    style={{
                      fontSize: 92,
                      fontWeight: 700,
                      color: palette.pitch,
                      lineHeight: 0.96,
                    }}
                  >
                    {gwPoints}
                  </span>
                  <div
                    style={{
                      display: "flex",
                      flexDirection: isAr ? "row-reverse" : "row",
                      alignItems: "center",
                      gap: 8,
                      fontSize: 18,
                      fontWeight: 500,
                      color: withAlpha(palette.white, 0.74),
                    }}
                  >
                    <span>{playedPartText}</span>
                    {remainingPartText ? (
                      <div
                        style={{
                          width: 4,
                          height: 4,
                          borderRadius: 999,
                          backgroundColor: withAlpha(palette.white, 0.45),
                          display: "flex",
                        }}
                      />
                    ) : null}
                    {remainingPartText ? <span>{remainingPartText}</span> : null}
                  </div>
                </div>

                <div
                  style={{
                    width: 1.5,
                    height: 148,
                    backgroundColor: withAlpha(palette.white, 0.14),
                    display: "flex",
                  }}
                />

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
                      fontSize: 22,
                      fontWeight: 700,
                      color: withAlpha(palette.white, 0.82),
                    }}
                  >
                    {rankImpactLabel}
                  </span>

                  <div
                    style={{
                      display: "flex",
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 10,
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
                        fontSize: 46,
                        fontWeight: 700,
                        color: rankSwingColor,
                        lineHeight: 1.05,
                      }}
                    >
                      {rankSwingMagnitude}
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
                        backgroundColor: withAlpha(rankSwingColor, 0.16),
                        borderWidth: 1,
                        borderStyle: "solid",
                        borderColor: withAlpha(rankSwingColor, 0.36),
                      }}
                    >
                      <span
                        style={{
                          fontSize: 20,
                          fontWeight: 700,
                          color: rankSwingColor,
                        }}
                      >
                        {rankPctDisplay}
                      </span>
                    </div>
                  ) : null}
                </div>
              </div>

              <div
                style={{
                  display: "flex",
                  flexDirection: isAr ? "row-reverse" : "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  borderTopWidth: 1.5,
                  borderTopStyle: "solid",
                  borderTopColor: withAlpha(palette.white, 0.12),
                  paddingTop: 16,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    width: "32%",
                    gap: 4,
                  }}
                >
                  <span
                    style={{
                      fontSize: 19,
                      fontWeight: 500,
                      color: withAlpha(palette.white, 0.72),
                    }}
                  >
                    {safetyHeader}
                  </span>
                  <span
                    style={{
                      fontSize: 32,
                      fontWeight: 700,
                      color: palette.white,
                    }}
                  >
                    {safetyScore}
                  </span>
                </div>

                <div
                  style={{
                    width: 1.5,
                    height: 46,
                    backgroundColor: withAlpha(palette.white, 0.14),
                    display: "flex",
                  }}
                />

                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    width: "32%",
                    gap: 4,
                  }}
                >
                  <span
                    style={{
                      fontSize: 19,
                      fontWeight: 700,
                      color: palette.skyBright,
                    }}
                  >
                    {avgHeader}
                  </span>
                  <span
                    style={{
                      fontSize: 32,
                      fontWeight: 700,
                      color: palette.skyBright,
                    }}
                  >
                    {data.overallAverage !== null
                      ? Number.isInteger(data.overallAverage)
                        ? String(data.overallAverage)
                        : data.overallAverage.toFixed(1)
                      : "—"}
                  </span>
                </div>

                <div
                  style={{
                    width: 1.5,
                    height: 46,
                    backgroundColor: withAlpha(palette.white, 0.14),
                    display: "flex",
                  }}
                />

                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    width: "32%",
                    gap: 4,
                  }}
                >
                  <span
                    style={{
                      fontSize: 19,
                      fontWeight: 500,
                      color: withAlpha(palette.white, 0.72),
                    }}
                  >
                    {top10kHeader}
                  </span>
                  <span
                    style={{
                      fontSize: 32,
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
        </div>

        {/* ROW 3: DARK NAVY LIVE ANALYTICS CTA BAR */}
        <div
          style={{
            display: "flex",
            flexDirection: isAr ? "row-reverse" : "row",
            alignItems: "center",
            justifyContent: "center",
            gap: 12,
            height: 56,
            borderRadius: 18,
            backgroundColor: palette.navyDeep,
            borderWidth: 1.5,
            borderStyle: "solid",
            borderColor: withAlpha(palette.white, 0.22),
            position: "relative",
          }}
        >
          <LiveChartIcon color={palette.skyBright} />
          <span
            style={{
              fontSize: 22,
              fontWeight: 700,
              color: palette.white,
            }}
          >
            {revealHintText}
          </span>
        </div>

        {/* ROW 4: SIGNATURE STADIUM BRAND FOOTER */}
        <div
          style={{
            display: "flex",
            flexDirection: isAr ? "row-reverse" : "row",
            alignItems: "center",
            justifyContent: "space-between",
            height: 44,
            paddingLeft: 4,
            paddingRight: 4,
            position: "relative",
          }}
        >
          <div
            style={{
              display: "flex",
              flexDirection: "row",
              alignItems: "center",
              gap: 10,
              paddingLeft: 18,
              paddingRight: 18,
              paddingTop: 5,
              paddingBottom: 5,
              borderRadius: 999,
              backgroundColor: withAlpha(palette.dugout, 0.56),
              borderWidth: 1,
              borderStyle: "solid",
              borderColor: withAlpha(palette.white, 0.14),
            }}
          >
            <DoctorFplLionMarkLight size={32} palette={palette} />
            <div
              style={{
                display: "flex",
                flexDirection: "row",
                alignItems: "baseline",
                gap: 6,
                fontSize: 23,
                fontWeight: 700,
                letterSpacing: 1,
              }}
            >
              {/* i18n-exempt: brand wordmark, identical in English and Arabic. */}
              <span style={{ color: palette.white }}>DOCTOR</span>
              {/* i18n-exempt: brand acronym, identical in English and Arabic. */}
              <span style={{ color: palette.pitch }}>FPL</span>
            </div>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              paddingLeft: 20,
              paddingRight: 20,
              paddingTop: 6,
              paddingBottom: 6,
              borderRadius: 999,
              backgroundColor: palette.navyDeep,
              borderWidth: 1,
              borderStyle: "solid",
              borderColor: withAlpha(palette.white, 0.22),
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
