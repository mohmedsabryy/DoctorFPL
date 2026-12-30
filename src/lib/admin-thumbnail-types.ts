import type { Locale } from "@/i18n/config";
import type { StudioBackgroundId, StudioPlayerItem } from "@/lib/studio-types";

export type ThumbnailTemplateId =
  | "podcast_cards"
  | "vs_duel"
  | "solo_spotlight";

export type ThumbnailFormatId = "youtube_16_9" | "square_1_1" | "portrait_4_5";

export type ThumbnailBackgroundId =
  | "fpl_podcast_blur"
  | "doctor_broadcast_blur"
  | "doctor_silk_teal"
  | "doctor_lion_shadow"
  | "fpl_festive_frost"
  | "pl_blue_violet"
  | "pl_pink_plum_bold"
  | "pl_sunset_coral"
  | "fpl_cyber_wave"
  | "doctor_navy"
  | "custom";

export type ThumbnailHeadlineStyleId =
  | "pl_plum_white"
  | "doctor_navy_white"
  | "pitch_mint_navy"
  | "gold_navy"
  | "white_dark";

export type ThumbnailKickerStyleId = "pitch" | "gold" | "danger" | "plum";

export type ThumbnailHeroSide = "right" | "left";

export type ThumbnailCardThemeId = "fpl_green" | "doctor_mint" | "pl_violet";

export type ThumbnailHeroSlot = {
  /** Optional player from our live 600+ PL database. */
  playerId: number | null;
  /** Optional custom uploaded image (object/data URL, raw or AI-cutout). */
  customPhotoUrl: string | null;
  /** Zoom multiplier (`0.6` .. `2.2`). */
  scale: number;
  /** Horizontal pan offset as percentage of canvas width (`-35` .. `35`). */
  offsetX: number;
  /** Vertical pan offset as percentage of canvas height (`-30` .. `35`). */
  offsetY: number;
  /** Flip portrait horizontally to face inward. */
  flipX: boolean;
  /** Draw thick white sticker outline around transparent player cutout. */
  stickerOutline: boolean;
  /** Sticker outline thickness (`0` .. `24`, logical px at 1280w). */
  outlineWidth: number;
};

export type ThumbnailMiniCardSlot = {
  uid: string;
  playerId: number | null;
  customPhotoUrl: string | null;
  customName: string;
  /** Optional bottom-bar caption (e.g. `£7.2m`, `14 PTS`, or empty). */
  subText: string;
  scale: number;
  offsetY: number;
  flipX: boolean;
};

export type ThumbnailStudioState = {
  template: ThumbnailTemplateId;
  format: ThumbnailFormatId;
  graphicLocale: Locale;
  heroSide: ThumbnailHeroSide;

  // Main Hero (all templates) & Second Hero (VS Duel)
  heroA: ThumbnailHeroSlot;
  heroB: ThumbnailHeroSlot;

  // Mini FPL Cards (1..3 cards for `podcast_cards` template)
  cardsCount: 1 | 2 | 3;
  cardTheme: ThumbnailCardThemeId;
  cards: [ThumbnailMiniCardSlot, ThumbnailMiniCardSlot, ThumbnailMiniCardSlot];

  // Stacked Sticker Headline
  headlineLine1: string;
  headlineLine2: string;
  headlineStyle: ThumbnailHeadlineStyleId;
  /** Headline scale multiplier (`0.7` .. `1.35`). */
  headlineScale: number;
  /** Editorial rotation angle in degrees (`-6` .. `6`). */
  headlineTilt: number;
  /** Vertical offset percentage (`-20` .. `20`). */
  headlineOffsetY: number;

  // Optional Kicker Pill & VS Center Badge
  showKicker: boolean;
  kickerText: string;
  kickerStyle: ThumbnailKickerStyleId;
  vsBadgeText: string;

  // Backdrop
  backgroundId: ThumbnailBackgroundId;
  customBgUrl: string | null;
  /** Custom background Gaussian blur in px (`0` .. `24`). */
  customBgBlur: number;

  // Branding
  showBrandBadge: boolean;
  brandCorner: "top_left" | "top_right";
};

export const THUMBNAIL_FORMATS: Record<
  ThumbnailFormatId,
  { width: number; height: number; ratioLabel: string }
> = {
  youtube_16_9: { width: 1280, height: 720, ratioLabel: "16:9" }, // i18n-exempt: aspect ratio
  square_1_1: { width: 1080, height: 1080, ratioLabel: "1:1" }, // i18n-exempt: aspect ratio
  portrait_4_5: { width: 1080, height: 1350, ratioLabel: "4:5" }, // i18n-exempt: aspect ratio
};

export const THUMBNAIL_BACKGROUND_PRESETS: readonly {
  id: Exclude<ThumbnailBackgroundId, "custom">;
  studioBgId?: StudioBackgroundId;
}[] = [
  { id: "fpl_podcast_blur" },
  { id: "doctor_broadcast_blur" },
  { id: "doctor_silk_teal", studioBgId: "doctor_silk_teal" },
  { id: "doctor_lion_shadow", studioBgId: "doctor_lion_shadow" },
  { id: "fpl_festive_frost", studioBgId: "fpl_festive_frost" },
  { id: "pl_blue_violet", studioBgId: "pl_blue_violet" },
  { id: "pl_pink_plum_bold", studioBgId: "pl_pink_plum_bold" },
  { id: "pl_sunset_coral", studioBgId: "pl_sunset_coral" },
  { id: "fpl_cyber_wave", studioBgId: "fpl_cyber_wave" },
  { id: "doctor_navy", studioBgId: "doctor_navy" },
] as const;

export const THUMBNAIL_HEADLINE_STYLES: readonly ThumbnailHeadlineStyleId[] = [
  "pl_plum_white",
  "doctor_navy_white",
  "pitch_mint_navy",
  "gold_navy",
  "white_dark",
] as const;

export const THUMBNAIL_CARD_THEMES: readonly ThumbnailCardThemeId[] = [
  "fpl_green",
  "doctor_mint",
  "pl_violet",
] as const;

export const THUMBNAIL_KICKER_STYLES: readonly ThumbnailKickerStyleId[] = [
  "pitch",
  "gold",
  "danger",
  "plum",
] as const;

function pickFeaturedPlayer(
  players: StudioPlayerItem[],
  keywords: string[],
  fallbackIndex: number
): StudioPlayerItem | null {
  for (const kw of keywords) {
    const q = kw.toLowerCase();
    const match = players.find(
      (p) =>
        p.webName.toLowerCase().includes(q) ||
        `${p.firstName} ${p.secondName}`.toLowerCase().includes(q)
    );
    if (match) return match;
  }
  return players[fallbackIndex] ?? players[0] ?? null;
}

export function createDefaultThumbnailState(
  players: StudioPlayerItem[],
  currentGwId: number | null
): ThumbnailStudioState {
  // Sort by popularity/points to pick recognizable FPL stars immediately
  const topPlayers = [...players].sort(
    (a, b) =>
      (b.selectedByPercent ?? 0) - (a.selectedByPercent ?? 0) ||
      b.totalPoints - a.totalPoints
  );

  const heroPlayer = pickFeaturedPlayer(
    topPlayers,
    ["joão pedro", "joao pedro", "haaland", "salah", "palmer"],
    0
  );
  const card1Player = pickFeaturedPlayer(
    topPlayers,
    ["fernandes", "b.fernandes", "saka", "salah"],
    1
  );
  const card2Player = pickFeaturedPlayer(
    topPlayers,
    ["jackson", "isak", "watkins", "palmer"],
    2
  );
  const card3Player = pickFeaturedPlayer(
    topPlayers,
    ["palmer", "saka", "haaland", "mbeumo"],
    3
  );

  const gwNum = currentGwId ?? 18;

  return {
    template: "podcast_cards",
    format: "youtube_16_9",
    graphicLocale: "ar",
    heroSide: "right",

    heroA: {
      playerId: heroPlayer?.id ?? null,
      customPhotoUrl: null,
      scale: 1.05,
      offsetX: 0,
      offsetY: 0,
      flipX: false,
      stickerOutline: true,
      outlineWidth: 14,
    },
    heroB: {
      playerId: card1Player?.id ?? null,
      customPhotoUrl: null,
      scale: 1.02,
      offsetX: 0,
      offsetY: 0,
      flipX: false,
      stickerOutline: true,
      outlineWidth: 14,
    },

    cardsCount: 2,
    cardTheme: "fpl_green",
    cards: [
      {
        uid: "card-1",
        playerId: card1Player?.id ?? null,
        customPhotoUrl: null,
        customName: "",
        subText: "",
        scale: 1,
        offsetY: 0,
        flipX: false,
      },
      {
        uid: "card-2",
        playerId: card2Player?.id ?? null,
        customPhotoUrl: null,
        customName: "",
        subText: "",
        scale: 1,
        offsetY: 0,
        flipX: false,
      },
      {
        uid: "card-3",
        playerId: card3Player?.id ?? null,
        customPhotoUrl: null,
        customName: "",
        subText: "",
        scale: 1,
        offsetY: 0,
        flipX: false,
      },
    ],

    headlineLine1: "يستاهل",
    headlineLine2: "المخاطرة؟!",
    headlineStyle: "pl_plum_white",
    headlineScale: 1,
    headlineTilt: -2,
    headlineOffsetY: 0,

    showKicker: false,
    kickerText: `GW${gwNum}`, // i18n-exempt: default editable token
    kickerStyle: "pitch",
    vsBadgeText: "VS", // i18n-exempt: default editable token

    backgroundId: "fpl_podcast_blur",
    customBgUrl: null,
    customBgBlur: 10,

    showBrandBadge: true,
    brandCorner: "top_left",
  };
}
