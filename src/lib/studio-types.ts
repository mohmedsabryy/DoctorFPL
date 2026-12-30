import type { Locale } from "@/i18n/config";

export type StudioToolId =
  | "player_card"
  | "team_reveal"
  | "player_compare"
  | "player_form";

export type StudioEntityKind = "player" | "manager";

export type StudioCanvasFormat = "square" | "portrait" | "landscape" | "story";

export type StudioCardTheme =
  | "doctor_broadcast"
  | "doctor_mint"
  | "club_identity";

export type StudioVisualMode = "photo" | "kit";

/** Per-card visual override: players use `photo|kit`; managers also support `crest`. */
export type StudioSlotVisualMode = "photo" | "kit" | "crest";

export type StudioLine2Metric =
  | "next_fixture"
  | "price"
  | "ownership"
  | "event_points"
  | "total_points"
  | "form"
  | "xpts"
  | "goals_assists"
  | "club_name"
  | "none";

export type StudioCaptainBadge = "none" | "C" | "V" | "TC";

export type StudioManagerBadge = "none" | "MGR" | "AM" | "STAR";

/**
 * Injury / availability status override for a card:
 * - `"auto"` follows live FPL `status` / `chanceOfPlaying` when `showAvailabilityFlags` is ON
 * - `"none"` forces normal fit appearance
 * - `"doubtful"` forces yellow nameplate + yellow warning triangle `!`
 * - `"injured"` forces red nameplate + red warning triangle `!`
 */
export type StudioAvailabilityFlag = "auto" | "none" | "doubtful" | "injured";

export type StudioEffectiveAvailability = "none" | "doubtful" | "injured";

export type StudioFixturesCount = 0 | 1 | 2 | 3 | 4 | 5;

export type StudioBackgroundCategory = "pl" | "fpl" | "pitch" | "doctor";

export type StudioBackgroundId =
  // Group 1: Authentic Premier League Sawtooth, Bold Curved & Split Palettes (15)
  | "pl_blue_violet"
  | "pl_dark_plum"
  | "pl_pink_plum_bold"
  | "pl_violet_cyan_side"
  | "pl_mint_plum_bold"
  | "pl_sunset_coral"
  | "pl_crimson_plum"
  | "pl_gold_plum_sweep"
  | "pl_lime_emerald"
  | "pl_mint_cyan"
  | "pl_teal_lime"
  | "pl_pearl_white"
  | "pl_split_cyan"
  | "pl_split_coral"
  | "pl_split_lime"
  // Group 2: FPL Neon & Energy Waves (6)
  | "fpl_festive_frost"
  | "fpl_cyber_wave"
  | "fpl_aurora"
  | "fpl_magenta_pulse"
  | "fpl_midnight_neon"
  | "fpl_trophy_gold"
  // Group 3: Clean Stadium Pitch Turf (3)
  | "pitch_stripes"
  | "pitch_diagonal"
  | "pitch_circle"
  // Group 4: DoctorFPL Signature Broadcast Backdrops (9)
  | "doctor_navy"
  | "doctor_silk_teal"
  | "doctor_lion_shadow"
  | "doctor_navy_bold_curve"
  | "doctor_navy_plum"
  | "doctor_mint_wave"
  | "doctor_royal_sky"
  | "doctor_carbon_gold"
  | "doctor_light"
  | "custom";

export type StudioNextFixture = {
  gameweekId: number;
  opponentShortName: string;
  isHome: boolean;
  difficulty: number | null;
};

export type StudioTeamRef = {
  id: number;
  code: number;
  name: string;
  nameAr: string | null;
  shortName: string;
  shortNameAr: string | null;
};

/**
 * Slim player payload tailored for Doctor Studio.
 */
export type StudioPlayerItem = {
  id: number;
  code: number;
  firstName: string;
  secondName: string;
  webName: string;
  webNameAr: string | null;
  team: StudioTeamRef;
  positionId: number;
  positionShort: string;
  nowCost: number;
  totalPoints: number;
  eventPoints: number;
  form: number | null;
  selectedByPercent: number | null;
  goalsScored: number;
  assists: number;
  cleanSheets: number;
  defcon: number;
  minutes: number;
  bonus: number;
  xgiPer90: number;
  defconPer90: number;
  savesPer90: number;
  xgcPer90: number;
  valueSeason: number;
  xPtsNext: number | null;
  xPtsGwId: number | null;
  penaltiesOrder: number | null;
  cornersOrder: number | null;
  freekicksOrder: number | null;
  /** Official FPL availability code (`a` = available, `d` = doubtful, `i`/`s`/`u`/`n` = out). */
  status: string;
  /** Official FPL chance of playing next round (`0`, `25`, `50`, `75`, `100`, or `null`). */
  chanceOfPlaying: number | null;
  nextFixtures: StudioNextFixture[];
};

/**
 * Premier League head coach item for Doctor Studio Manager Cards.
 */
export type StudioManagerItem = {
  /** Matches `team.id`. */
  id: number;
  displayName: string;
  fullName: string;
  nameAr: string;
  /** Verified same-origin transparent cutout under `/images/managers/`, or null. */
  imageSrc: string | null;
  team: StudioTeamRef;
  clubGoalsScored: number;
  clubCleanSheets: number;
  nextFixtures: StudioNextFixture[];
};

export type StudioFdrDifficulty = 1 | 2 | 3 | 4 | 5;

export type StudioCustomFixture = {
  label: string;
  gwLabel?: string;
  difficulty: StudioFdrDifficulty;
};

export type StudioCardSlot = {
  uid: string;
  entityKind: StudioEntityKind;
  /** `player.id` when `entityKind === "player"`, or `manager.id` (`team.id`) when `entityKind === "manager"`. */
  entityId: number;
  /** Optional per-card visual override (`photo` | `kit` | `crest`). */
  visualModeOverride?: StudioSlotVisualMode;
  /** Player armband badge (`none` | `C` | `V` | `TC`). */
  captainBadge: StudioCaptainBadge;
  /** Manager card badge (`none` | `MGR` | `AM` | `STAR`). */
  managerBadge: StudioManagerBadge;
  /** Injury/availability override (`auto` | `none` | `doubtful` yellow | `injured` red). */
  availabilityFlag?: StudioAvailabilityFlag;
  /** Optional local client-side custom portrait uploaded for this card. */
  customPhotoUrl?: string | null;
  /** Optional user override for card nameplate display name. */
  customName?: string;
  /** Optional user override for Line 2 data / next match text. */
  customLine2?: string;
  /** Optional per-pill overrides for the 1..5 upcoming fixture pills. */
  customFixtures?: Record<number, StudioCustomFixture>;
};

export function resolveEffectiveAvailability(
  slot: StudioCardSlot,
  player: StudioPlayerItem | undefined,
  showAvailabilityFlags: boolean
): StudioEffectiveAvailability {
  if (slot.availabilityFlag === "doubtful") return "doubtful";
  if (slot.availabilityFlag === "injured") return "injured";
  if (slot.availabilityFlag === "none") return "none";

  if (!showAvailabilityFlags || !player) return "none";

  const st = (player.status || "a").toLowerCase();
  if (
    st === "i" ||
    st === "s" ||
    st === "u" ||
    st === "n" ||
    player.chanceOfPlaying === 0
  ) {
    return "injured";
  }
  if (
    st === "d" ||
    (player.chanceOfPlaying !== null && player.chanceOfPlaying < 100)
  ) {
    return "doubtful";
  }
  return "none";
}

export function hasSlotCustomEdits(slot: StudioCardSlot): boolean {
  if (slot.customName && slot.customName.trim().length > 0) return true;
  if (slot.customLine2 && slot.customLine2.trim().length > 0) return true;
  if (slot.customPhotoUrl) return true;
  if (slot.availabilityFlag && slot.availabilityFlag !== "auto") return true;
  if (slot.customFixtures && Object.keys(slot.customFixtures).length > 0) {
    return true;
  }
  return false;
}

export type StudioPlayerCardState = {
  slots: StudioCardSlot[];
  format: StudioCanvasFormat;
  backgroundId: StudioBackgroundId;
  customBgUrl: string | null;
  cardTheme: StudioCardTheme;
  visualMode: StudioVisualMode;
  line2Metric: StudioLine2Metric;
  fixturesCount: StudioFixturesCount;
  /** Show Gameweek number (`GW16`) on top of each upcoming fixture pill. */
  showFixtureGw: boolean;
  /** Automatically apply FPL yellow (doubtful) & red (injured) card flags. */
  showAvailabilityFlags: boolean;
  showClubBadge: boolean;
  showTitle: boolean;
  titleText: string;
  graphicLocale: Locale;
  /** Card size multiplier (`0.85` .. `1.15`, default `1`). */
  cardScale: number;
};

export type StudioBackgroundPreset = {
  id: Exclude<StudioBackgroundId, "custom">;
  category: StudioBackgroundCategory;
  /** Light/bright surfaces automatically flip title & watermark contrast to navy. */
  isLightSurface: boolean;
};

export const STUDIO_MAX_PLAYERS = 5;

export const STUDIO_CANVAS_FORMATS: Record<
  StudioCanvasFormat,
  { width: number; height: number; ratioLabel: string }
> = {
  square: { width: 1080, height: 1080, ratioLabel: "1:1" }, // i18n-exempt: aspect ratio
  portrait: { width: 1080, height: 1350, ratioLabel: "4:5" }, // i18n-exempt: aspect ratio
  landscape: { width: 1920, height: 1080, ratioLabel: "16:9" }, // i18n-exempt: aspect ratio
  story: { width: 1080, height: 1920, ratioLabel: "9:16" }, // i18n-exempt: aspect ratio
};

export const STUDIO_BACKGROUND_PRESETS: readonly StudioBackgroundPreset[] = [
  // Group 1: Authentic Premier League Sawtooth, Bold Curved & Split Palettes (15)
  { id: "pl_blue_violet", category: "pl", isLightSurface: false },
  { id: "pl_dark_plum", category: "pl", isLightSurface: false },
  { id: "pl_pink_plum_bold", category: "pl", isLightSurface: false },
  { id: "pl_violet_cyan_side", category: "pl", isLightSurface: false },
  { id: "pl_mint_plum_bold", category: "pl", isLightSurface: false },
  { id: "pl_sunset_coral", category: "pl", isLightSurface: false },
  { id: "pl_crimson_plum", category: "pl", isLightSurface: false },
  { id: "pl_gold_plum_sweep", category: "pl", isLightSurface: false },
  { id: "pl_lime_emerald", category: "pl", isLightSurface: true },
  { id: "pl_mint_cyan", category: "pl", isLightSurface: true },
  { id: "pl_teal_lime", category: "pl", isLightSurface: false },
  { id: "pl_pearl_white", category: "pl", isLightSurface: true },
  { id: "pl_split_cyan", category: "pl", isLightSurface: true },
  { id: "pl_split_coral", category: "pl", isLightSurface: true },
  { id: "pl_split_lime", category: "pl", isLightSurface: true },

  // Group 2: FPL Neon & Energy Waves (6)
  { id: "fpl_festive_frost", category: "fpl", isLightSurface: false },
  { id: "fpl_cyber_wave", category: "fpl", isLightSurface: false },
  { id: "fpl_aurora", category: "fpl", isLightSurface: false },
  { id: "fpl_magenta_pulse", category: "fpl", isLightSurface: false },
  { id: "fpl_midnight_neon", category: "fpl", isLightSurface: false },
  { id: "fpl_trophy_gold", category: "fpl", isLightSurface: false },

  // Group 3: Clean Stadium Pitch Turf (3)
  { id: "pitch_stripes", category: "pitch", isLightSurface: false },
  { id: "pitch_diagonal", category: "pitch", isLightSurface: false },
  { id: "pitch_circle", category: "pitch", isLightSurface: false },

  // Group 4: DoctorFPL Signature Broadcast Backdrops (9)
  { id: "doctor_navy", category: "doctor", isLightSurface: false },
  { id: "doctor_silk_teal", category: "doctor", isLightSurface: false },
  { id: "doctor_lion_shadow", category: "doctor", isLightSurface: false },
  { id: "doctor_navy_bold_curve", category: "doctor", isLightSurface: false },
  { id: "doctor_navy_plum", category: "doctor", isLightSurface: false },
  { id: "doctor_mint_wave", category: "doctor", isLightSurface: false },
  { id: "doctor_royal_sky", category: "doctor", isLightSurface: false },
  { id: "doctor_carbon_gold", category: "doctor", isLightSurface: false },
  { id: "doctor_light", category: "doctor", isLightSurface: true },
] as const;

export const STUDIO_IMAGE_BACKGROUND_URLS: Partial<
  Record<StudioBackgroundId, string>
> = {
  doctor_silk_teal: "/images/studio-bgs/doctor-silk-teal.webp",
  doctor_lion_shadow: "/images/studio-bgs/doctor-lion-shadow.webp",
  fpl_festive_frost: "/images/studio-bgs/fpl-festive-frost.webp",
};

export function resolveStudioBackgroundImageUrl(
  bgId: StudioBackgroundId,
  customBgUrl?: string | null
): string | null {
  if (bgId === "custom") return customBgUrl ?? null;
  return STUDIO_IMAGE_BACKGROUND_URLS[bgId] ?? null;
}

export function isLightStudioBackground(id: StudioBackgroundId): boolean {
  return (
    id === "doctor_light" ||
    id === "pl_pearl_white" ||
    id === "pl_split_cyan" ||
    id === "pl_split_coral" ||
    id === "pl_split_lime" ||
    id === "pl_lime_emerald" ||
    id === "pl_mint_cyan"
  );
}

export const STUDIO_LINE2_OPTIONS: readonly StudioLine2Metric[] = [
  "next_fixture",
  "club_name",
  "price",
  "ownership",
  "event_points",
  "total_points",
  "form",
  "xpts",
  "goals_assists",
  "none",
] as const;

export const STUDIO_CARD_THEMES: readonly StudioCardTheme[] = [
  "doctor_broadcast",
  "doctor_mint",
  "club_identity",
] as const;

export type StudioBoardData = {
  players: StudioPlayerItem[];
  managers: StudioManagerItem[];
  teams: StudioTeamRef[];
  currentGwId: number | null;
  updatedAt: string | null;
};

/**
 * Club short-name -> CSS primitive token key defined in `globals.css`
 * (`--color-club-ars`, etc.) used by the `Club Identity` card style.
 */
export const STUDIO_CLUB_TOKEN_KEYS: Record<string, string> = {
  ARS: "--color-club-ars",
  AVL: "--color-club-avl",
  BHA: "--color-club-bha",
  BOU: "--color-club-bou",
  BRE: "--color-club-bre",
  CHE: "--color-club-che",
  COV: "--color-club-cov",
  CRY: "--color-club-cry",
  EVE: "--color-club-eve",
  FUL: "--color-club-ful",
  HUL: "--color-club-hul",
  IPS: "--color-club-ips",
  LEE: "--color-club-lee",
  LIV: "--color-club-liv",
  MCI: "--color-club-mci",
  MUN: "--color-club-mun",
  NEW: "--color-club-new",
  NFO: "--color-club-nfo",
  SUN: "--color-club-sun",
  TOT: "--color-club-tot",
};

export function getStudioClubCssVar(shortName: string): string {
  const key = STUDIO_CLUB_TOKEN_KEYS[shortName.toUpperCase()];
  return key ? `var(${key})` : "var(--color-navy)";
}
