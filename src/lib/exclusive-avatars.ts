/**
 * DoctorFPL Bespoke Broadcast Football Avatar Library (`20` distinct variants).
 *
 * Every visual color uses tokenized CSS custom properties from `src/app/globals.css`
 * so zero hex literals exist outside CSS and all avatars stay visually cohesive
 * with DoctorFPL's Royal Broadcast Navy + Electric Pitch Mint identity.
 */

export type AvatarHairStyle =
  | "fade"
  | "waves"
  | "curly"
  | "buzz"
  | "slick"
  | "headband"
  | "parted"
  | "textured";

export type AvatarKitPattern =
  | "raglan"
  | "stripes"
  | "sash"
  | "chestband"
  | "hoops";

export type AvatarAccessory =
  | "none"
  | "beard"
  | "stubble"
  | "headset"
  | "glasses"
  | "armband";

export type ExclusiveAvatarPreset = {
  key: string;
  bgStartToken: string;
  bgEndToken: string;
  kitPrimaryToken: string;
  kitAccentToken: string;
  skinToken: string;
  skinShadowToken: string;
  hairToken: string;
  hairStyle: AvatarHairStyle;
  kitPattern: AvatarKitPattern;
  accessory: AvatarAccessory;
};

export const EXCLUSIVE_AVATAR_PRESETS: readonly ExclusiveAvatarPreset[] = [
  {
    key: "av-01",
    bgStartToken: "--color-navy-light",
    bgEndToken: "--color-navy-deep",
    kitPrimaryToken: "--color-navy",
    kitAccentToken: "--color-pitch",
    skinToken: "--color-avatar-skin-2",
    skinShadowToken: "--color-avatar-skin-2-shade",
    hairToken: "--color-avatar-hair-dark",
    hairStyle: "fade",
    kitPattern: "raglan",
    accessory: "stubble",
  },
  {
    key: "av-02",
    bgStartToken: "--color-avatar-bg-teal",
    bgEndToken: "--color-navy-deep",
    kitPrimaryToken: "--color-club-mci",
    kitAccentToken: "--color-white",
    skinToken: "--color-avatar-skin-1",
    skinShadowToken: "--color-avatar-skin-1-shade",
    hairToken: "--color-avatar-hair-blonde",
    hairStyle: "waves",
    kitPattern: "sash",
    accessory: "armband",
  },
  {
    key: "av-03",
    bgStartToken: "--color-avatar-bg-crimson",
    bgEndToken: "--color-navy-deep",
    kitPrimaryToken: "--color-club-ars",
    kitAccentToken: "--color-gold",
    skinToken: "--color-avatar-skin-3",
    skinShadowToken: "--color-avatar-skin-3-shade",
    hairToken: "--color-avatar-hair-dark",
    hairStyle: "curly",
    kitPattern: "raglan",
    accessory: "beard",
  },
  {
    key: "av-04",
    bgStartToken: "--color-avatar-bg-violet",
    bgEndToken: "--color-navy-deep",
    kitPrimaryToken: "--color-fpl-violet",
    kitAccentToken: "--color-sky-bright",
    skinToken: "--color-avatar-skin-2",
    skinShadowToken: "--color-avatar-skin-2-shade",
    hairToken: "--color-avatar-hair-brown",
    hairStyle: "parted",
    kitPattern: "chestband",
    accessory: "headset",
  },
  {
    key: "av-05",
    bgStartToken: "--color-avatar-bg-gold",
    bgEndToken: "--color-navy-deep",
    kitPrimaryToken: "--color-navy-surface",
    kitAccentToken: "--color-gold",
    skinToken: "--color-avatar-skin-4",
    skinShadowToken: "--color-avatar-skin-4-shade",
    hairToken: "--color-avatar-hair-dark",
    hairStyle: "buzz",
    kitPattern: "stripes",
    accessory: "beard",
  },
  {
    key: "av-06",
    bgStartToken: "--color-avatar-bg-emerald",
    bgEndToken: "--color-navy-deep",
    kitPrimaryToken: "--color-pitch-strong",
    kitAccentToken: "--color-pitch",
    skinToken: "--color-avatar-skin-2",
    skinShadowToken: "--color-avatar-skin-2-shade",
    hairToken: "--color-avatar-hair-dark",
    hairStyle: "slick",
    kitPattern: "hoops",
    accessory: "glasses",
  },
  {
    key: "av-07",
    bgStartToken: "--color-avatar-bg-cobalt",
    bgEndToken: "--color-navy-deep",
    kitPrimaryToken: "--color-club-che",
    kitAccentToken: "--color-white",
    skinToken: "--color-avatar-skin-5",
    skinShadowToken: "--color-avatar-skin-5-shade",
    hairToken: "--color-avatar-hair-dark",
    hairStyle: "textured",
    kitPattern: "sash",
    accessory: "armband",
  },
  {
    key: "av-08",
    bgStartToken: "--color-avatar-bg-amber",
    bgEndToken: "--color-navy-deep",
    kitPrimaryToken: "--color-club-wol",
    kitAccentToken: "--color-navy-deep",
    skinToken: "--color-avatar-skin-1",
    skinShadowToken: "--color-avatar-skin-1-shade",
    hairToken: "--color-avatar-hair-brown",
    hairStyle: "headband",
    kitPattern: "chestband",
    accessory: "none",
  },
  {
    key: "av-09",
    bgStartToken: "--color-avatar-bg-indigo",
    bgEndToken: "--color-navy-deep",
    kitPrimaryToken: "--color-club-bha",
    kitAccentToken: "--color-sky-bright",
    skinToken: "--color-avatar-skin-3",
    skinShadowToken: "--color-avatar-skin-3-shade",
    hairToken: "--color-avatar-hair-dark",
    hairStyle: "fade",
    kitPattern: "stripes",
    accessory: "headset",
  },
  {
    key: "av-10",
    bgStartToken: "--color-avatar-bg-slate",
    bgEndToken: "--color-navy-deep",
    kitPrimaryToken: "--color-club-new",
    kitAccentToken: "--color-white",
    skinToken: "--color-avatar-skin-2",
    skinShadowToken: "--color-avatar-skin-2-shade",
    hairToken: "--color-avatar-hair-brown",
    hairStyle: "waves",
    kitPattern: "stripes",
    accessory: "stubble",
  },
  {
    key: "av-11",
    bgStartToken: "--color-avatar-bg-claret",
    bgEndToken: "--color-navy-deep",
    kitPrimaryToken: "--color-club-avl",
    kitAccentToken: "--color-sky-bright",
    skinToken: "--color-avatar-skin-4",
    skinShadowToken: "--color-avatar-skin-4-shade",
    hairToken: "--color-avatar-hair-dark",
    hairStyle: "curly",
    kitPattern: "raglan",
    accessory: "none",
  },
  {
    key: "av-12",
    bgStartToken: "--color-avatar-bg-cyan",
    bgEndToken: "--color-navy-deep",
    kitPrimaryToken: "--color-action",
    kitAccentToken: "--color-pitch",
    skinToken: "--color-avatar-skin-1",
    skinShadowToken: "--color-avatar-skin-1-shade",
    hairToken: "--color-avatar-hair-blonde",
    hairStyle: "parted",
    kitPattern: "hoops",
    accessory: "glasses",
  },
  {
    key: "av-13",
    bgStartToken: "--color-avatar-bg-emerald",
    bgEndToken: "--color-navy-deep",
    kitPrimaryToken: "--color-navy",
    kitAccentToken: "--color-gold",
    skinToken: "--color-avatar-skin-3",
    skinShadowToken: "--color-avatar-skin-3-shade",
    hairToken: "--color-avatar-hair-dark",
    hairStyle: "slick",
    kitPattern: "sash",
    accessory: "beard",
  },
  {
    key: "av-14",
    bgStartToken: "--color-avatar-bg-crimson",
    bgEndToken: "--color-navy-deep",
    kitPrimaryToken: "--color-club-liv",
    kitAccentToken: "--color-white",
    skinToken: "--color-avatar-skin-5",
    skinShadowToken: "--color-avatar-skin-5-shade",
    hairToken: "--color-avatar-hair-dark",
    hairStyle: "buzz",
    kitPattern: "chestband",
    accessory: "stubble",
  },
  {
    key: "av-15",
    bgStartToken: "--color-avatar-bg-violet",
    bgEndToken: "--color-navy-deep",
    kitPrimaryToken: "--color-navy-surface",
    kitAccentToken: "--color-pitch",
    skinToken: "--color-avatar-skin-2",
    skinShadowToken: "--color-avatar-skin-2-shade",
    hairToken: "--color-avatar-hair-brown",
    hairStyle: "textured",
    kitPattern: "raglan",
    accessory: "headset",
  },
  {
    key: "av-16",
    bgStartToken: "--color-avatar-bg-teal",
    bgEndToken: "--color-navy-deep",
    kitPrimaryToken: "--color-club-cry",
    kitAccentToken: "--color-club-ars",
    skinToken: "--color-avatar-skin-4",
    skinShadowToken: "--color-avatar-skin-4-shade",
    hairToken: "--color-avatar-hair-dark",
    hairStyle: "headband",
    kitPattern: "stripes",
    accessory: "armband",
  },
  {
    key: "av-17",
    bgStartToken: "--color-avatar-bg-gold",
    bgEndToken: "--color-navy-deep",
    kitPrimaryToken: "--color-club-tot",
    kitAccentToken: "--color-navy",
    skinToken: "--color-avatar-skin-1",
    skinShadowToken: "--color-avatar-skin-1-shade",
    hairToken: "--color-avatar-hair-dark",
    hairStyle: "fade",
    kitPattern: "chestband",
    accessory: "glasses",
  },
  {
    key: "av-18",
    bgStartToken: "--color-avatar-bg-cobalt",
    bgEndToken: "--color-navy-deep",
    kitPrimaryToken: "--color-club-eve",
    kitAccentToken: "--color-gold",
    skinToken: "--color-avatar-skin-3",
    skinShadowToken: "--color-avatar-skin-3-shade",
    hairToken: "--color-avatar-hair-brown",
    hairStyle: "waves",
    kitPattern: "hoops",
    accessory: "beard",
  },
  {
    key: "av-19",
    bgStartToken: "--color-avatar-bg-claret",
    bgEndToken: "--color-navy-deep",
    kitPrimaryToken: "--color-club-mun",
    kitAccentToken: "--color-gold",
    skinToken: "--color-avatar-skin-5",
    skinShadowToken: "--color-avatar-skin-5-shade",
    hairToken: "--color-avatar-hair-dark",
    hairStyle: "curly",
    kitPattern: "sash",
    accessory: "stubble",
  },
  {
    key: "av-20",
    bgStartToken: "--color-avatar-bg-cyan",
    bgEndToken: "--color-navy-deep",
    kitPrimaryToken: "--color-pitch-strong",
    kitAccentToken: "--color-white",
    skinToken: "--color-avatar-skin-2",
    skinShadowToken: "--color-avatar-skin-2-shade",
    hairToken: "--color-avatar-hair-blonde",
    hairStyle: "slick",
    kitPattern: "raglan",
    accessory: "headset",
  },
] as const;

const AVATAR_BY_KEY = new Map<string, ExclusiveAvatarPreset>(
  EXCLUSIVE_AVATAR_PRESETS.map((preset) => [preset.key, preset])
);

export function isValidExclusiveAvatarKey(key: string | null | undefined): boolean {
  return Boolean(key && AVATAR_BY_KEY.has(key));
}

/**
 * FNV-1a 32-bit hash for deterministic, well-spread avatar selection from a
 * star's public slug (NEVER uses `fplManagerId`).
 */
function hashSlug(seed: string): number {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function resolveExclusiveAvatarKey(
  slug: string,
  explicitKey: string | null | undefined
): string {
  if (explicitKey && AVATAR_BY_KEY.has(explicitKey)) {
    return explicitKey;
  }
  const idx = hashSlug(slug || "star") % EXCLUSIVE_AVATAR_PRESETS.length;
  return EXCLUSIVE_AVATAR_PRESETS[idx]!.key;
}

export function getExclusiveAvatarPreset(
  keyOrSlug: string,
  explicitKey?: string | null
): ExclusiveAvatarPreset {
  const key = resolveExclusiveAvatarKey(keyOrSlug, explicitKey);
  return AVATAR_BY_KEY.get(key) ?? EXCLUSIVE_AVATAR_PRESETS[0]!;
}
