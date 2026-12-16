"use client";

import { memo, useId, useState } from "react";
import {
  getExclusiveAvatarPreset,
  type AvatarAccessory,
  type AvatarHairStyle,
  type AvatarKitPattern,
} from "@/lib/exclusive-avatars";
import { cn } from "@/lib/utils";

function HairVector({
  style,
  fill,
}: {
  style: AvatarHairStyle;
  fill: string;
}) {
  switch (style) {
    case "fade":
      return (
        <path
          d="M34 39C34 26 42 19 50 19C59 19 66 25 66 39C63 32 58 29 50 29C42 29 37 32 34 39Z"
          fill={fill}
        />
      );
    case "waves":
      return (
        <path
          d="M32 41C31 27 38 18 51 17C62 16 69 24 68 41C65 34 61 30 53 31C46 32 39 30 32 41Z"
          fill={fill}
        />
      );
    case "curly":
      return (
        <g fill={fill}>
          <circle cx="40" cy="24" r="7.5" />
          <circle cx="50" cy="21" r="8.2" />
          <circle cx="60" cy="24" r="7.5" />
          <circle cx="35" cy="31" r="6" />
          <circle cx="65" cy="31" r="6" />
        </g>
      );
    case "buzz":
      return (
        <path
          d="M35 38C35 27 42 21 50 21C58 21 65 27 65 38C62 33 56 31 50 31C44 31 38 33 35 38Z"
          fill={fill}
          opacity="0.88"
        />
      );
    case "slick":
      return (
        <path
          d="M33 40C33 25 41 18 52 18C62 18 67 24 67 39C62 32 55 27 43 29C38 30 35 34 33 40Z"
          fill={fill}
        />
      );
    case "headband":
      return (
        <>
          <path
            d="M32 41C31 26 39 17 50 17C61 17 69 26 68 41C64 33 58 29 50 29C42 29 36 33 32 41Z"
            fill={fill}
          />
          <path
            d="M33 31.5C39 29 61 29 67 31.5L66.5 35C60 32.8 40 32.8 33.5 35Z"
            fill="var(--color-pitch)"
          />
        </>
      );
    case "parted":
      return (
        <path
          d="M33 40C33 26 40 18 50 18C61 18 67 26 67 40C63 33 57 29 48 30C42 30.5 38 26 37 25C36 29 35 34 33 40Z"
          fill={fill}
        />
      );
    case "textured":
      return (
        <path
          d="M33 39C32 28 36 22 41 20L45 18L50 17L55 18L59 20C64 22 68 28 67 39C63 32 57 30 50 30C43 30 37 32 33 39Z"
          fill={fill}
        />
      );
  }
}

function KitPatternVector({
  pattern,
  accent,
  clipId,
}: {
  pattern: AvatarKitPattern;
  accent: string;
  clipId: string;
}) {
  return (
    <g clipPath={`url(#${clipId})`}>
      {pattern === "raglan" ? (
        <>
          <path d="M12 76L36 66V102H12Z" fill={accent} opacity="0.28" />
          <path d="M88 76L64 66V102H88Z" fill={accent} opacity="0.28" />
          <path
            d="M42 66L50 75L58 66"
            stroke={accent}
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      ) : pattern === "stripes" ? (
        <g fill={accent} opacity="0.32">
          <rect x="28" y="64" width="7" height="38" />
          <rect x="46.5" y="64" width="7" height="38" />
          <rect x="65" y="64" width="7" height="38" />
        </g>
      ) : pattern === "sash" ? (
        <path
          d="M24 64L38 64L74 102L60 102Z"
          fill={accent}
          opacity="0.45"
        />
      ) : pattern === "chestband" ? (
        <rect x="14" y="77" width="72" height="10" fill={accent} opacity="0.52" />
      ) : (
        <g fill={accent} opacity="0.32">
          <rect x="14" y="74" width="72" height="6" />
          <rect x="14" y="86" width="72" height="6" />
        </g>
      )}
      {/* DoctorFPL Hex-Shield Mini Crest */}
      <polygon
        points="61,76 64.5,78 64.5,82 61,84 57.5,82 57.5,78"
        fill="var(--color-white)"
        opacity="0.88"
      />
      <polygon
        points="61,77.6 63.1,78.8 63.1,81.2 61,82.4 58.9,81.2 58.9,78.8"
        fill="var(--color-navy-deep)"
      />
    </g>
  );
}

function AccessoryVector({
  accessory,
  hairFill,
}: {
  accessory: AvatarAccessory;
  hairFill: string;
}) {
  switch (accessory) {
    case "beard":
      return (
        <path
          d="M36 47C36 56 42.5 61.5 50 61.5C57.5 61.5 64 56 64 47C62 51 57 53.5 50 53.5C43 53.5 38 51 36 47Z"
          fill={hairFill}
          opacity="0.88"
        />
      );
    case "stubble":
      return (
        <path
          d="M37 49C37.5 56 43 60.5 50 60.5C57 60.5 62.5 56 63 49C60.5 53 56 55 50 55C44 55 39.5 53 37 49Z"
          fill={hairFill}
          opacity="0.32"
        />
      );
    case "headset":
      return (
        <g>
          <path
            d="M30 42C30 25 38 15 50 15C62 15 70 25 70 42"
            stroke="var(--color-white)"
            strokeWidth="2.8"
            strokeLinecap="round"
            fill="none"
            opacity="0.92"
          />
          <rect
            x="27"
            y="37"
            width="5.5"
            height="12"
            rx="2.6"
            fill="var(--color-navy-deep)"
            stroke="var(--color-pitch)"
            strokeWidth="1.4"
          />
          <rect
            x="67.5"
            y="37"
            width="5.5"
            height="12"
            rx="2.6"
            fill="var(--color-navy-deep)"
            stroke="var(--color-pitch)"
            strokeWidth="1.4"
          />
          <path
            d="M30 47C31 53 36 55 43 55"
            stroke="var(--color-white)"
            strokeWidth="1.8"
            strokeLinecap="round"
            fill="none"
          />
          <circle cx="44" cy="55" r="2" fill="var(--color-pitch)" />
        </g>
      );
    case "glasses":
      return (
        <g
          stroke="var(--color-navy-deep)"
          strokeWidth="1.8"
          fill="var(--color-white)"
          fillOpacity="0.22"
        >
          <rect x="37.5" y="40" width="10" height="6.8" rx="2.6" />
          <rect x="52.5" y="40" width="10" height="6.8" rx="2.6" />
          <line x1="47.5" y1="43.2" x2="52.5" y2="43.2" />
        </g>
      );
    case "armband":
      return (
        <g>
          <rect
            x="19"
            y="83"
            width="13"
            height="5.5"
            rx="1.8"
            fill="var(--color-gold)"
          />
          <line
            x1="21"
            y1="85.75"
            x2="30"
            y2="85.75"
            stroke="var(--color-navy-deep)"
            strokeWidth="1.3"
            strokeLinecap="round"
          />
        </g>
      );
    case "none":
      return null;
  }
}

/**
 * Pure bespoke DoctorFPL illustrated football avatar SVG (`20` unique presets).
 */
export const ExclusiveAvatarSvg = memo(function ExclusiveAvatarSvg({
  avatarKey,
  className,
}: {
  avatarKey: string;
  className?: string;
}) {
  const uid = useId().replace(/:/g, "");
  const bgId = `exav_bg_${uid}`;
  const kitClipId = `exav_kit_${uid}`;
  const preset = getExclusiveAvatarPreset(avatarKey, avatarKey);

  return (
    <svg
      viewBox="0 0 100 100"
      fill="none"
      aria-hidden="true"
      className={cn("size-full select-none", className)}
    >
      <defs>
        <linearGradient id={bgId} x1="0" y1="0" x2="100" y2="100" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={`var(${preset.bgStartToken})`} />
          <stop offset="100%" stopColor={`var(${preset.bgEndToken})`} />
        </linearGradient>
        <clipPath id={kitClipId}>
          <path d="M14 102C15 80 25 69 39 66H61C75 69 85 80 86 102H14Z" />
        </clipPath>
      </defs>

      {/* Broadcast Backdrop + Subtle Pitch Arcs */}
      <rect width="100" height="100" fill={`url(#${bgId})`} />
      <circle
        cx="50"
        cy="44"
        r="38"
        stroke="var(--color-white)"
        strokeOpacity="0.1"
        strokeWidth="1.2"
      />
      <path
        d="M8 82C26 70 74 70 92 82"
        stroke="var(--color-pitch)"
        strokeOpacity="0.22"
        strokeWidth="1.2"
      />

      {/* Athletic Shoulders & Jersey */}
      <path
        d="M14 102C15 80 25 69 39 66H61C75 69 85 80 86 102H14Z"
        fill={`var(${preset.kitPrimaryToken})`}
      />
      <KitPatternVector
        pattern={preset.kitPattern}
        accent={`var(${preset.kitAccentToken})`}
        clipId={kitClipId}
      />

      {/* Neck & Subtle Collar Shadow */}
      <path
        d="M43 57H57V68C57 71.5 54 74 50 74C46 74 43 71.5 43 68V57Z"
        fill={`var(${preset.skinShadowToken})`}
      />

      {/* Ears */}
      <circle cx="34.5" cy="43.5" r="3.6" fill={`var(${preset.skinShadowToken})`} />
      <circle cx="65.5" cy="43.5" r="3.6" fill={`var(${preset.skinShadowToken})`} />

      {/* Head Silhouette */}
      <rect
        x="35.5"
        y="24"
        width="29"
        height="36"
        rx="14.5"
        fill={`var(${preset.skinToken})`}
      />

      {/* Subtle Facial Features (Clean Editorial Broadcast Style) */}
      <circle cx="44" cy="43.2" r="1.8" fill="var(--color-navy-deep)" />
      <circle cx="56" cy="43.2" r="1.8" fill="var(--color-navy-deep)" />
      <path
        d="M41.5 39.2C43 38.2 45 38.2 46.5 39"
        stroke={`var(${preset.hairToken})`}
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <path
        d="M53.5 39C55 38.2 57 38.2 58.5 39.2"
        stroke={`var(${preset.hairToken})`}
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <path
        d="M45.5 51.5C47.5 53.3 52.5 53.3 54.5 51.5"
        stroke="var(--color-navy-deep)"
        strokeOpacity="0.65"
        strokeWidth="1.7"
        strokeLinecap="round"
      />

      {/* Hair & Character Accessory */}
      <HairVector style={preset.hairStyle} fill={`var(${preset.hairToken})`} />
      <AccessoryVector
        accessory={preset.accessory}
        hairFill={`var(${preset.hairToken})`}
      />
    </svg>
  );
});

/**
 * Displays a star's uploaded Cloudflare R2 photo with clean portrait framing,
 * falling back seamlessly to their unique deterministic bespoke DoctorFPL avatar.
 */
export const ExclusiveStarAvatar = memo(function ExclusiveStarAvatar({
  photoUrl,
  avatarKey,
  alt,
  shape = "rounded",
  className,
}: {
  photoUrl: string | null;
  avatarKey: string;
  alt: string;
  shape?: "rounded" | "circle";
  className?: string;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showPhoto = Boolean(photoUrl && failedSrc !== photoUrl);

  return (
    <div
      className={cn(
        "relative overflow-hidden bg-navy-deep ring-1 ring-white/15",
        shape === "circle" ? "rounded-full" : "rounded-2xl",
        className
      )}
    >
      {showPhoto ? (
        /* eslint-disable-next-line @next/next/no-img-element -- Admin uploaded Cloudflare R2 avatar with graceful vector fallback. */
        <img
          src={photoUrl!}
          alt={alt}
          decoding="async"
          onError={() => setFailedSrc(photoUrl)}
          className="size-full object-cover object-top select-none"
        />
      ) : (
        <ExclusiveAvatarSvg avatarKey={avatarKey} />
      )}
    </div>
  );
});
