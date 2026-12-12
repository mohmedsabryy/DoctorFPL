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
  danger: string;
  alertRed: string;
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
    danger: pick("--color-danger"),
    alertRed: pick("--color-alert-red"),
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
        headers: { "user-agent": "DoctorFPL-LiveAlertCard/2.0" },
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

/**
 * Fetches the crisp 500x500 Premier League studio cutout first and falls back
 * gracefully to 110x140 if unavailable for a newly-registered player.
 */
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

function VerdictArrowSvg({
  tone,
  palette,
  size = 72,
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
    <svg width="26" height="26" viewBox="0 0 24 24" fill="none">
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
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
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
 * Renders DoctorFPL's Split Broadcast Poster PNG Card (`1080x840`):
 * - Row 1: Big Bold Event Broadcast Headline + Live GW Pill
 * - Row 2 (Split):
 *   - Inline-Start (`364px`): Clean High-Res `500x500` Hero Player Card
 *     (Portrait + Club Crest + Captain Armband + Name + Event & Points only)
 *   - Inline-End (`634px`): Official Green/Red Arrow Verdict Card + Clutter-Free
 *     Royal Navy Scoreboard (`GW Points` | `Live Rank Impact` + Safety/Avg/Top 10K)
 * - Row 3: Full-Width Suspense Bar (`Track your live rank & squad on doctorfpl.com`)
 * - Row 4: Branded Footer (`DOCTOR FPL` Lion Mark + `doctorfpl.com/live`)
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

  const width = 1080;
  const height = 840;

  // Resolve the featured hero player (triggering event player OR `/live` GW star)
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

  // Accent palette based on event tone (vivid bright red — never pink — on negative events)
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

  // Row 1: Big Top Broadcast Headline (event + player on event alerts; clean title only on /live pulse)
  const bannerIconKind: LiveAlertEventKind | "pulse" =
    heroEvent?.kind ?? "pulse";
  const bannerActionText = satoriText(
    data.locale,
    heroEvent
      ? resolveBannerActionText(data.locale, heroEvent.kind, heroEvent.multiplier)
      : tgCopy.liveAlertBannerPulse
  );
  const bannerPlayerDisplay = heroEvent
    ? satoriText(data.locale, heroEvent.playerName)
    : null;

  const gwTagLeft = satoriText(
    data.locale,
    format(dict.social.cardGwBadge, { gw: data.gameweekId })
  );
  const gwTagStatus = satoriText(
    data.locale,
    data.isLive ? liveCopy.liveBadge : liveCopy.finalizedBadge
  );

  // Hero Player Card bottom pill (Event + Points, zero extra prose!)
  const captainArmbandText =
    heroMultiplier >= 3
      ? "3xC" // i18n-exempt: universal FPL Triple Captain armband symbol
      : "C"; // i18n-exempt: universal FPL Captain armband symbol
  const heroPillAction = satoriText(
    data.locale,
    heroEvent
      ? eventPlainLabel(data.locale, heroEvent.kind)
      : tgCopy.liveAlertCardStarTag
  );
  const heroPillPtsVal = heroEvent
    ? formatSignedInt(heroEvent.effectivePointsDelta)
    : `${pulseStar?.gwPoints ?? data.gwPoints}`;
  const heroPillPtsUnit = satoriText(
    data.locale,
    pointUnitForCount(
      heroEvent ? heroEvent.effectivePointsDelta : (pulseStar?.gwPoints ?? data.gwPoints),
      liveCopy
    )
  );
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

  // Verdict card (1:1 visual parity with `/live`)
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

  // Scoreboard labels (clean, zero fluff!)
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
        ? palette.alertRed
        : palette.white;
  const rankPctDisplay =
    data.rankDeltaPercent !== null
      ? `(${data.rankDeltaPercent > 0 ? "+" : ""}${data.rankDeltaPercent.toFixed(1)}%)`
      : null;

  const safetyHeader = satoriText(data.locale, tgCopy.liveAlertCardSafety);
  const avgHeader = satoriText(data.locale, tgCopy.liveAlertCardAverage);
  const top10kHeader = satoriText(data.locale, tgCopy.liveAlertCardTop10k);
  const revealHintText = satoriText(
    data.locale,
    tgCopy.liveAlertCardRevealHint
  );

  // Geometry math for exact progress bar width inside right/left panel
  const rightPanelWidth = hasHeroPlayer ? 634 : 1016;
  const progressTrackWidth = rightPanelWidth - 56;
  const markerOffset = Math.round((progressTrackWidth * safetyMarkerPct) / 100);

  const playerNameFontSize =
    heroPlayerName.length > 14 ? 26 : heroPlayerName.length > 10 ? 30 : 35;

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
          paddingTop: 26,
          paddingBottom: 22,
          paddingLeft: 32,
          paddingRight: 32,
          fontFamily: CARD_FONT_FAMILY,
        }}
      >
        {/* ROW 1: BIG BOLD BROADCAST EVENT HEADLINE BANNER */}
        <div
          style={{
            display: "flex",
            flexDirection: isAr ? "row-reverse" : "row",
            alignItems: "center",
            justifyContent: "space-between",
            height: 84,
            borderRadius: 24,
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
          {/* Start vivid accent stripe */}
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

          {/* Bold Event Headline + Player Name */}
          <div
            style={{
              display: "flex",
              flexDirection: isAr ? "row-reverse" : "row",
              alignItems: "center",
              gap: 14,
              ...(isAr ? { paddingRight: 8 } : { paddingLeft: 8 }),
            }}
          >
            <div
              style={{
                width: 48,
                height: 48,
                borderRadius: 14,
                backgroundColor: withAlpha(heroAccent, 0.18),
                borderWidth: 1,
                borderStyle: "solid",
                borderColor: withAlpha(heroAccent, 0.45),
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
                flexDirection: isAr ? "row-reverse" : "row",
                alignItems: "center",
                gap: 14,
              }}
            >
              <span
                style={{
                  fontSize: 38,
                  fontWeight: 700,
                  color: heroEvent ? heroAccent : palette.white,
                  lineHeight: 1.05,
                }}
              >
                {bannerActionText}
              </span>
              {bannerPlayerDisplay ? (
                <span
                  style={{
                    fontSize: 38,
                    fontWeight: 700,
                    color: palette.white,
                    lineHeight: 1.05,
                  }}
                >
                  {bannerPlayerDisplay}
                </span>
              ) : null}
            </div>
          </div>

          {/* Live GW Badge */}
          <div
            style={{
              display: "flex",
              flexDirection: isAr ? "row-reverse" : "row",
              alignItems: "center",
              gap: 9,
              paddingLeft: 18,
              paddingRight: 18,
              paddingTop: 8,
              paddingBottom: 8,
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
                backgroundColor: withAlpha(palette.white, 0.45),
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

        {/* ROW 2: SPLIT BROADCAST ARENA — HERO PLAYER CARD (START) + ARROW & STATS (END) */}
        <div
          style={{
            display: "flex",
            flexDirection: isAr ? "row-reverse" : "row",
            alignItems: "stretch",
            justifyContent: "space-between",
            height: 546,
            gap: 18,
          }}
        >
          {/* START HALF: HERO PLAYER CARD (364px wide — Right in AR, Left in EN) */}
          {hasHeroPlayer ? (
            <div
              style={{
                width: 364,
                height: 546,
                borderRadius: 30,
                backgroundImage: `linear-gradient(165deg, ${palette.navyLight} 0%, ${palette.navy} 48%, ${palette.navyDeep} 100%)`,
                borderWidth: 2,
                borderStyle: "solid",
                borderColor: withAlpha(heroAccent, 0.55),
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                position: "relative",
                overflow: "hidden",
              }}
            >
              {/* Subtle broadcast studio spotlight behind player cutout */}
              <div
                style={{
                  position: "absolute",
                  top: 24,
                  left: 22,
                  width: 320,
                  height: 320,
                  borderRadius: 999,
                  backgroundImage: `radial-gradient(circle, ${withAlpha(heroAccent, 0.28)} 0%, ${withAlpha(heroAccent, 0.08)} 48%, transparent 72%)`,
                  display: "flex",
                }}
              />

              {/* Top Overlay Badges: Club Crest & Captaincy Armband */}
              <div
                style={{
                  position: "absolute",
                  top: 18,
                  left: 18,
                  right: 18,
                  display: "flex",
                  flexDirection: isAr ? "row-reverse" : "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                }}
              >
                {badgeUri ? (
                  <div
                    style={{
                      width: 52,
                      height: 52,
                      borderRadius: 999,
                      backgroundColor: palette.white,
                      borderWidth: 2,
                      borderStyle: "solid",
                      borderColor: withAlpha(palette.navyDeep, 0.2),
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={badgeUri} alt="" width={36} height={36} />
                  </div>
                ) : (
                  <div style={{ width: 52, height: 52, display: "flex" }} />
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
                      borderColor: palette.navyDeep,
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

              {/* High-Res Player Cutout Stage */}
              <div
                style={{
                  width: 364,
                  height: 388,
                  display: "flex",
                  alignItems: "flex-end",
                  justifyContent: "center",
                  paddingTop: 26,
                  overflow: "hidden",
                }}
              >
                {portrait ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={portrait.uri}
                    alt=""
                    width={portrait.isSquare ? 350 : 274}
                    height={portrait.isSquare ? 350 : 348}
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
                      marginBottom: 70,
                      borderRadius: 999,
                      backgroundColor: withAlpha(palette.white, 0.1),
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

              {/* Crisp White Nameplate Bar + Clean Dark Navy Event Floor (No Inner Pill Box!) */}
              <div
                style={{
                  width: 364,
                  height: 158,
                  display: "flex",
                  flexDirection: "column",
                }}
              >
                {/* Full-Width White Nameplate Rectangle */}
                <div
                  style={{
                    width: 364,
                    height: 68,
                    backgroundColor: palette.white,
                    borderBottomWidth: 3,
                    borderBottomStyle: "solid",
                    borderBottomColor: heroAccent,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    paddingLeft: 18,
                    paddingRight: 18,
                  }}
                >
                  <span
                    style={{
                      fontSize: playerNameFontSize,
                      fontWeight: 700,
                      color: palette.navyDeep,
                      lineHeight: 1.05,
                    }}
                  >
                    {heroPlayerName}
                  </span>
                </div>

                {/* Clean Dark Navy Event & Points Strip (Zero Inner Box!) */}
                <div
                  style={{
                    width: 364,
                    height: 90,
                    backgroundColor: palette.navyDeep,
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 4,
                    paddingLeft: 16,
                    paddingRight: 16,
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      flexDirection: isAr ? "row-reverse" : "row",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 10,
                    }}
                  >
                    <span
                      style={{
                        fontSize: 25,
                        fontWeight: 700,
                        color: heroAccent,
                        lineHeight: 1.1,
                      }}
                    >
                      {heroPillAction}
                    </span>
                    <div
                      style={{
                        width: 6,
                        height: 6,
                        borderRadius: 999,
                        backgroundColor: withAlpha(palette.white, 0.35),
                        display: "flex",
                      }}
                    />
                    <div
                      style={{
                        display: "flex",
                        flexDirection: isAr ? "row-reverse" : "row",
                        alignItems: "center",
                        gap: 6,
                        fontSize: 25,
                        fontWeight: 700,
                        color: palette.white,
                        lineHeight: 1.1,
                      }}
                    >
                      <span>{heroPillPtsVal}</span>
                      <span>{heroPillPtsUnit}</span>
                    </div>
                  </div>

                  {heroExtraNum && heroExtraUnit ? (
                    <div
                      style={{
                        display: "flex",
                        flexDirection: isAr ? "row-reverse" : "row",
                        alignItems: "center",
                        gap: 6,
                        fontSize: 16,
                        fontWeight: 700,
                        color: withAlpha(palette.white, 0.65),
                      }}
                    >
                      <span>{heroExtraNum}</span>
                      <span>{heroExtraUnit}</span>
                    </div>
                  ) : null}
                </div>
              </div>
            </div>
          ) : null}

          {/* END HALF: VERDICT STRIP + CLEAN SCOREBOARD (634px wide — Left in AR, Right in EN) */}
          <div
            style={{
              width: rightPanelWidth,
              height: 546,
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
              gap: 16,
            }}
          >
            {/* Top Card: Official DoctorFPL Green/Red Arrow Verdict Card */}
            <div
              style={{
                width: rightPanelWidth,
                height: 194,
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                borderRadius: 28,
                backgroundColor: verdictBg,
                borderWidth: 2,
                borderStyle: "solid",
                borderColor: verdictBorder,
                paddingTop: 24,
                paddingBottom: 22,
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
                    size={72}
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
                    gap: 5,
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      minWidth: 92,
                      paddingLeft: 20,
                      paddingRight: 20,
                      paddingTop: 9,
                      paddingBottom: 9,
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

              {/* Calibrated Safety Progress Track */}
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

            {/* Bottom Card: Clean Dark Royal Navy Scoreboard (Zero Extra Fluff!) */}
            <div
              style={{
                width: rightPanelWidth,
                height: 336,
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                borderRadius: 30,
                backgroundImage: `linear-gradient(155deg, ${palette.navyDeep} 0%, ${palette.navy} 58%, ${palette.navyLight} 100%)`,
                borderWidth: 2,
                borderStyle: "solid",
                borderColor: withAlpha(palette.white, 0.12),
                paddingTop: 28,
                paddingBottom: 24,
                paddingLeft: 26,
                paddingRight: 26,
              }}
            >
              {/* Main Split Row: GW Points | Live Rank Impact */}
              <div
                style={{
                  display: "flex",
                  flexDirection: isAr ? "row-reverse" : "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  height: 184,
                }}
              >
                {/* GW Points */}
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
                      color: withAlpha(palette.white, 0.78),
                    }}
                  >
                    {gwPointsLabel}
                  </span>
                  <span
                    style={{
                      fontSize: 94,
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

                {/* Vertical Divider */}
                <div
                  style={{
                    width: 2,
                    height: 152,
                    backgroundColor: withAlpha(palette.white, 0.14),
                    display: "flex",
                  }}
                />

                {/* Live Rank Impact */}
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
                      color: withAlpha(palette.white, 0.78),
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
                        fontSize: 44,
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
                        borderColor: withAlpha(rankSwingColor, 0.42),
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

              {/* Bottom 3-Column Ticker: Safety · Cyan Average · Top 10K */}
              <div
                style={{
                  display: "flex",
                  flexDirection: isAr ? "row-reverse" : "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  borderTopWidth: 2,
                  borderTopStyle: "solid",
                  borderTopColor: withAlpha(palette.white, 0.12),
                  paddingTop: 18,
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
                    width: 2,
                    height: 48,
                    backgroundColor: withAlpha(palette.white, 0.12),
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
                      ? Math.round(data.overallAverage)
                      : "—"}
                  </span>
                </div>

                <div
                  style={{
                    width: 2,
                    height: 48,
                    backgroundColor: withAlpha(palette.white, 0.12),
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

        {/* ROW 3: FULL-WIDTH SUSPENSE TEASER BAR */}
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
            borderWidth: 2,
            borderStyle: "solid",
            borderColor: withAlpha(palette.skyBright, 0.4),
          }}
        >
          <SuspenseLockIcon color={palette.skyBright} />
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

        {/* ROW 4: BRANDED FOOTER ATTRIBUTION BAR */}
        <div
          style={{
            display: "flex",
            flexDirection: isAr ? "row-reverse" : "row",
            alignItems: "center",
            justifyContent: "space-between",
            height: 42,
            paddingLeft: 8,
            paddingRight: 8,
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
            <DoctorFplLionMark size={38} palette={palette} />
            <div
              style={{
                display: "flex",
                flexDirection: "row",
                alignItems: "baseline",
                gap: 6,
                fontSize: 25,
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
              paddingTop: 6,
              paddingBottom: 6,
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
