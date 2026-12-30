"use client";

import { memo, useId } from "react";
import {
  FPL_CORNER_WEDGES,
  PL_CURVED_SAWTOOTH_RIBBONS,
  PL_FRAMED_SIDE_RIBBONS,
  PL_FULL_SAWTOOTH_RIBBONS,
  polygonToSvgPoints,
  segmentsToSvgPath,
} from "@/lib/studio-patterns";
import {
  resolveStudioBackgroundImageUrl,
  type StudioBackgroundId,
} from "@/lib/studio-types";

type StudioBackgroundSvgProps = {
  backgroundId: StudioBackgroundId;
  customBgUrl?: string | null;
  className?: string;
};

const FULL_SAW_PTS = PL_FULL_SAWTOOTH_RIBBONS.map(polygonToSvgPoints);
const FRAMED_LEFT_OUTER = polygonToSvgPoints(PL_FRAMED_SIDE_RIBBONS.leftOuter);
const FRAMED_LEFT_INNER = polygonToSvgPoints(PL_FRAMED_SIDE_RIBBONS.leftInner);
const FRAMED_RIGHT_INNER = polygonToSvgPoints(PL_FRAMED_SIDE_RIBBONS.rightInner);
const FRAMED_RIGHT_OUTER = polygonToSvgPoints(PL_FRAMED_SIDE_RIBBONS.rightOuter);
const CURVED_SAW_PATHS = PL_CURVED_SAWTOOTH_RIBBONS.map(segmentsToSvgPath);
const WEDGE_TR = polygonToSvgPoints(FPL_CORNER_WEDGES.topRight);
const WEDGE_BL = polygonToSvgPoints(FPL_CORNER_WEDGES.bottomLeft);

/**
 * Procedural vector background renderer for Doctor Studio (22 authentic presets).
 *
 * Uses the exact Premier League angled lightning-sawtooth ribbons, sweeping
 * curved sawtooth arcs, framed dark-plum spotlight ribbons, pearl-white
 * sawtooth, split editorial panels, and FPL neon corner waves — mirrored 1:1
 * in `studio-exporter.ts` for WYSIWYG PNG export.
 */
export const StudioBackgroundSvg = memo(function StudioBackgroundSvg({
  backgroundId,
  customBgUrl,
  className,
}: StudioBackgroundSvgProps) {
  const rawId = useId();
  const uid = rawId.replace(/[^a-zA-Z0-9_-]/g, "");

  const bgImgUrl = resolveStudioBackgroundImageUrl(backgroundId, customBgUrl);
  if (bgImgUrl) {
    return (
      <div
        className={
          className ?? "pointer-events-none absolute inset-0 size-full"
        }
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={bgImgUrl}
          alt=""
          aria-hidden="true"
          draggable={false}
          decoding="async"
          className="size-full object-cover"
        />
      </div>
    );
  }

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 1000 1000"
      preserveAspectRatio="xMidYMid slice"
      className={className}
    >
      <defs>
        {/* 1. PL Blue-Violet (Image 5 & 6 exact palette) */}
        <linearGradient id={`saw-bv-base-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="var(--color-studio-pl-cyan)" />
          <stop offset="42%" stopColor="var(--color-fpl-banner-blue)" />
          <stop offset="76%" stopColor="var(--color-fpl-banner-indigo)" />
          <stop offset="100%" stopColor="var(--color-studio-pl-violet)" />
        </linearGradient>
        <linearGradient id={`saw-white-fade-${uid}`} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="var(--color-white)" stopOpacity="0.28" />
          <stop offset="55%" stopColor="var(--color-white)" stopOpacity="0.09" />
          <stop offset="100%" stopColor="var(--color-white)" stopOpacity="0" />
        </linearGradient>

        {/* 2. PL Dark Plum Framed (Image 4 exact palette) */}
        <linearGradient id={`saw-plum-fade-${uid}`} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="var(--color-studio-pl-violet)" stopOpacity="0.92" />
          <stop offset="58%" stopColor="var(--color-studio-pl-plum-mid)" stopOpacity="0.45" />
          <stop offset="100%" stopColor="var(--color-studio-pl-plum-dark)" stopOpacity="0" />
        </linearGradient>

        {/* 3. PL Sunset Coral-Orange-Pink-Purple (Image 2 exact palette) */}
        <linearGradient id={`saw-sunset-base-${uid}`} x1="0%" y1="100%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="var(--color-studio-pl-orange)" />
          <stop offset="48%" stopColor="var(--color-studio-pl-pink)" />
          <stop offset="100%" stopColor="var(--color-studio-pl-purple)" />
        </linearGradient>

        {/* 4. PL Lime-Green-Emerald (Image 3 & 7 exact palette) */}
        <linearGradient id={`saw-lime-base-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="var(--color-studio-pl-lime)" />
          <stop offset="52%" stopColor="var(--color-studio-pl-green)" />
          <stop offset="100%" stopColor="var(--color-studio-pl-teal)" />
        </linearGradient>

        {/* 5. PL Mint-Aqua-Cyan Curved (Image 7 exact palette) */}
        <linearGradient id={`saw-mint-base-${uid}`} x1="0%" y1="100%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="var(--color-studio-pl-lime)" />
          <stop offset="45%" stopColor="var(--color-studio-pl-green)" />
          <stop offset="100%" stopColor="var(--color-studio-pl-cyan)" />
        </linearGradient>

        {/* 6. Pearl White Sawtooth (Image 1/2/3/6 clean white side) */}
        <linearGradient id={`saw-pearl-fade-${uid}`} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="var(--color-studio-pearl)" stopOpacity="0.88" />
          <stop offset="60%" stopColor="var(--color-slate-100)" stopOpacity="0.45" />
          <stop offset="100%" stopColor="var(--color-white)" stopOpacity="0" />
        </linearGradient>

        {/* New Bold PL Reference Gradients (Images 1 & 2 + Rich Varieties) */}
        <linearGradient id={`saw-pink-base-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="var(--color-studio-pl-rose)" />
          <stop offset="50%" stopColor="var(--color-studio-pl-purple)" />
          <stop offset="100%" stopColor="var(--color-studio-pl-violet)" />
        </linearGradient>
        <linearGradient id={`saw-topsix-base-${uid}`} x1="0%" y1="100%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="var(--color-studio-pl-plum-dark)" />
          <stop offset="48%" stopColor="var(--color-studio-pl-plum-mid)" />
          <stop offset="100%" stopColor="var(--color-studio-pl-violet-bright)" />
        </linearGradient>
        <linearGradient id={`saw-topsix-cyan-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="var(--color-studio-pl-cyan)" stopOpacity="0.95" />
          <stop offset="55%" stopColor="var(--color-fpl-banner-blue)" stopOpacity="0.88" />
          <stop offset="100%" stopColor="var(--color-studio-pl-violet)" stopOpacity="0.65" />
        </linearGradient>
        <linearGradient id={`saw-crimson-base-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="var(--color-studio-pl-plum-dark)" />
          <stop offset="48%" stopColor="var(--color-studio-pl-crimson)" />
          <stop offset="100%" stopColor="var(--color-studio-pl-orange)" />
        </linearGradient>
        <linearGradient id={`saw-gold-plum-${uid}`} x1="0%" y1="100%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="var(--color-studio-pl-plum-dark)" />
          <stop offset="56%" stopColor="var(--color-studio-pl-plum-mid)" />
          <stop offset="100%" stopColor="var(--color-gold)" />
        </linearGradient>
        <linearGradient id={`saw-teal-lime-${uid}`} x1="0%" y1="100%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="var(--color-studio-pl-teal-deep)" />
          <stop offset="56%" stopColor="var(--color-studio-pl-teal)" />
          <stop offset="100%" stopColor="var(--color-studio-pl-lime)" />
        </linearGradient>
        <linearGradient id={`saw-doc-bold-cyan-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="var(--color-pitch)" stopOpacity="0.82" />
          <stop offset="52%" stopColor="var(--color-sky-bright)" stopOpacity="0.68" />
          <stop offset="100%" stopColor="var(--color-action)" stopOpacity="0.45" />
        </linearGradient>

        {/* 9. FPL Cyber Wave (Image 8 exact palette) */}
        <linearGradient id={`fpl-cyber-base-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="var(--color-studio-pl-cyan)" />
          <stop offset="42%" stopColor="var(--color-fpl-banner-blue)" />
          <stop offset="78%" stopColor="var(--color-fpl-banner-indigo)" />
          <stop offset="100%" stopColor="var(--color-fpl-banner-violet)" />
        </linearGradient>
        <linearGradient id={`fpl-cyber-wedge-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="var(--color-studio-fpl-mint)" stopOpacity="0.88" />
          <stop offset="52%" stopColor="var(--color-fpl-banner-cyan)" stopOpacity="0.55" />
          <stop offset="100%" stopColor="var(--color-studio-pl-violet)" stopOpacity="0.72" />
        </linearGradient>

        {/* 10-13. FPL Waves & High-Impact Colorways */}
        <linearGradient id={`fpl-aurora-base-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="var(--color-fpl-banner-violet)" />
          <stop offset="38%" stopColor="var(--color-fpl-banner-indigo)" />
          <stop offset="72%" stopColor="var(--color-fpl-banner-blue)" />
          <stop offset="100%" stopColor="var(--color-fpl-banner-cyan)" />
        </linearGradient>
        <linearGradient id={`fpl-aurora-rib-${uid}`} x1="0%" y1="100%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="var(--color-studio-fpl-mint)" stopOpacity="0.6" />
          <stop offset="50%" stopColor="var(--color-fpl-banner-cyan)" stopOpacity="0.32" />
          <stop offset="100%" stopColor="var(--color-fpl-banner-violet)" stopOpacity="0.14" />
        </linearGradient>
        <linearGradient id={`fpl-mag-base-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="var(--color-studio-pl-plum)" />
          <stop offset="52%" stopColor="var(--color-studio-pl-pink)" />
          <stop offset="100%" stopColor="var(--color-fpl-banner-indigo)" />
        </linearGradient>
        <linearGradient id={`fpl-midnight-base-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="var(--color-studio-fpl-indigo-deep)" />
          <stop offset="55%" stopColor="var(--color-navy-deep)" />
          <stop offset="100%" stopColor="var(--color-studio-pl-plum-dark)" />
        </linearGradient>
        <radialGradient id={`fpl-midnight-glow-${uid}`} cx="82%" cy="18%" r="60%">
          <stop offset="0%" stopColor="var(--color-fpl-banner-cyan)" stopOpacity="0.45" />
          <stop offset="45%" stopColor="var(--color-fpl-banner-violet)" stopOpacity="0.22" />
          <stop offset="100%" stopColor="var(--color-studio-fpl-indigo-deep)" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`fpl-midnight-glow2-${uid}`} cx="14%" cy="88%" r="55%">
          <stop offset="0%" stopColor="var(--color-studio-fpl-mint)" stopOpacity="0.34" />
          <stop offset="100%" stopColor="var(--color-navy-deep)" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`fpl-gold-base-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="var(--color-studio-pl-plum-dark)" />
          <stop offset="52%" stopColor="var(--color-navy-deep)" />
          <stop offset="100%" stopColor="var(--color-studio-carbon)" />
        </linearGradient>
        <linearGradient id={`fpl-gold-fade-${uid}`} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="var(--color-gold)" stopOpacity="0.52" />
          <stop offset="60%" stopColor="var(--color-gold)" stopOpacity="0.16" />
          <stop offset="100%" stopColor="var(--color-gold)" stopOpacity="0" />
        </linearGradient>

        {/* Pitch Floodlight */}
        <radialGradient id={`pitch-flood-${uid}`} cx="50%" cy="42%" r="72%">
          <stop offset="0%" stopColor="var(--color-studio-fpl-mint)" stopOpacity="0.16" />
          <stop offset="65%" stopColor="var(--color-turf-stripe-b)" stopOpacity="0" />
          <stop offset="100%" stopColor="var(--color-dugout)" stopOpacity="0.42" />
        </radialGradient>

        {/* DoctorFPL Signature Gradients */}
        <linearGradient id={`doc-navy-base-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="var(--color-navy-deep)" />
          <stop offset="55%" stopColor="var(--color-navy)" />
          <stop offset="100%" stopColor="var(--color-navy-light)" />
        </linearGradient>
        <linearGradient id={`doc-mint-fade-${uid}`} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="var(--color-pitch)" stopOpacity="0.46" />
          <stop offset="55%" stopColor="var(--color-sky-bright)" stopOpacity="0.18" />
          <stop offset="100%" stopColor="var(--color-navy)" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`doc-navy-plum-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="var(--color-navy-deep)" />
          <stop offset="55%" stopColor="var(--color-studio-fpl-indigo-deep)" />
          <stop offset="100%" stopColor="var(--color-studio-pl-plum)" />
        </linearGradient>
        <linearGradient id={`doc-mint-wave-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="var(--color-navy-deep)" />
          <stop offset="48%" stopColor="var(--color-navy)" />
          <stop offset="85%" stopColor="var(--color-pitch-strong)" />
          <stop offset="100%" stopColor="var(--color-pitch)" />
        </linearGradient>
        <linearGradient id={`doc-royal-sky-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="var(--color-navy-deep)" />
          <stop offset="52%" stopColor="var(--color-navy-surface)" />
          <stop offset="100%" stopColor="var(--color-action)" />
        </linearGradient>
        <linearGradient id={`doc-carbon-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="var(--color-studio-carbon)" />
          <stop offset="55%" stopColor="var(--color-studio-carbon-mid)" />
          <stop offset="100%" stopColor="var(--color-navy-deep)" />
        </linearGradient>
        <linearGradient id={`doc-light-base-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="var(--color-white)" />
          <stop offset="65%" stopColor="var(--color-canvas)" />
          <stop offset="100%" stopColor="var(--color-slate-100)" />
        </linearGradient>
        <linearGradient id={`doc-light-navy-fade-${uid}`} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="var(--color-navy)" stopOpacity="0.14" />
          <stop offset="65%" stopColor="var(--color-pitch)" stopOpacity="0.1" />
          <stop offset="100%" stopColor="var(--color-white)" stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* ================================================================
          GROUP 1: AUTHENTIC PREMIER LEAGUE SAWTOOTH & SPLIT PALETTES (8)
          ================================================================ */}
      {backgroundId === "pl_blue_violet" ? (
        <>
          <rect width="1000" height="1000" fill={`url(#saw-bv-base-${uid})`} />
          {FULL_SAW_PTS.map((pts, i) => (
            <polygon key={i} points={pts} fill={`url(#saw-white-fade-${uid})`} />
          ))}
        </>
      ) : null}

      {backgroundId === "pl_dark_plum" ? (
        <>
          <rect width="1000" height="1000" fill="var(--color-studio-pl-plum-dark)" />
          <polygon points={FRAMED_LEFT_INNER} fill={`url(#saw-plum-fade-${uid})`} />
          <polygon points={FRAMED_LEFT_OUTER} fill={`url(#saw-plum-fade-${uid})`} fillOpacity="0.72" />
          <polygon points={FRAMED_RIGHT_INNER} fill={`url(#saw-plum-fade-${uid})`} />
          <polygon points={FRAMED_RIGHT_OUTER} fill={`url(#saw-plum-fade-${uid})`} fillOpacity="0.75" />
        </>
      ) : null}

      {backgroundId === "pl_pink_plum_bold" ? (
        <>
          <rect width="1000" height="1000" fill={`url(#saw-pink-base-${uid})`} />
          {CURVED_SAW_PATHS.map((d, i) => (
            <path
              key={i}
              d={d}
              fill="var(--color-studio-pl-plum)"
              fillOpacity="0.92"
            />
          ))}
        </>
      ) : null}

      {backgroundId === "pl_violet_cyan_side" ? (
        <>
          <rect width="1000" height="1000" fill={`url(#saw-topsix-base-${uid})`} />
          <polygon points={FRAMED_RIGHT_INNER} fill={`url(#saw-topsix-cyan-${uid})`} fillOpacity="0.42" />
          <polygon points={FRAMED_RIGHT_OUTER} fill={`url(#saw-topsix-cyan-${uid})`} />
        </>
      ) : null}

      {backgroundId === "pl_mint_plum_bold" ? (
        <>
          <rect width="1000" height="1000" fill={`url(#saw-mint-base-${uid})`} />
          {CURVED_SAW_PATHS.map((d, i) => (
            <path
              key={i}
              d={d}
              fill="var(--color-studio-pl-plum-dark)"
              fillOpacity="0.9"
            />
          ))}
        </>
      ) : null}

      {backgroundId === "pl_crimson_plum" ? (
        <>
          <rect width="1000" height="1000" fill={`url(#saw-crimson-base-${uid})`} />
          {FULL_SAW_PTS.map((pts, i) => (
            <polygon key={i} points={pts} fill={`url(#saw-white-fade-${uid})`} />
          ))}
        </>
      ) : null}

      {backgroundId === "pl_gold_plum_sweep" ? (
        <>
          <rect width="1000" height="1000" fill={`url(#saw-gold-plum-${uid})`} />
          {CURVED_SAW_PATHS.map((d, i) => (
            <path key={i} d={d} fill={`url(#fpl-gold-fade-${uid})`} />
          ))}
        </>
      ) : null}

      {backgroundId === "pl_teal_lime" ? (
        <>
          <rect width="1000" height="1000" fill={`url(#saw-teal-lime-${uid})`} />
          {FULL_SAW_PTS.map((pts, i) => (
            <polygon key={i} points={pts} fill={`url(#saw-white-fade-${uid})`} />
          ))}
        </>
      ) : null}

      {backgroundId === "pl_sunset_coral" ? (
        <>
          <rect width="1000" height="1000" fill={`url(#saw-sunset-base-${uid})`} />
          {FULL_SAW_PTS.map((pts, i) => (
            <polygon key={i} points={pts} fill={`url(#saw-white-fade-${uid})`} />
          ))}
        </>
      ) : null}

      {backgroundId === "pl_lime_emerald" ? (
        <>
          <rect width="1000" height="1000" fill={`url(#saw-lime-base-${uid})`} />
          {CURVED_SAW_PATHS.map((d, i) => (
            <path key={i} d={d} fill={`url(#saw-white-fade-${uid})`} />
          ))}
        </>
      ) : null}

      {backgroundId === "pl_mint_cyan" ? (
        <>
          <rect width="1000" height="1000" fill={`url(#saw-mint-base-${uid})`} />
          {CURVED_SAW_PATHS.map((d, i) => (
            <path key={i} d={d} fill={`url(#saw-white-fade-${uid})`} />
          ))}
        </>
      ) : null}

      {backgroundId === "pl_pearl_white" ? (
        <>
          <rect width="1000" height="1000" fill="var(--color-white)" />
          {FULL_SAW_PTS.map((pts, i) => (
            <polygon key={i} points={pts} fill={`url(#saw-pearl-fade-${uid})`} />
          ))}
        </>
      ) : null}

      {backgroundId === "pl_split_cyan" ? (
        <>
          <rect width="1000" height="1000" fill="var(--color-white)" />
          {FULL_SAW_PTS.map((pts, i) => (
            <polygon key={i} points={pts} fill={`url(#saw-pearl-fade-${uid})`} />
          ))}
          <rect
            x="-60"
            y="-40"
            width="510"
            height="1080"
            rx="72"
            fill={`url(#saw-bv-base-${uid})`}
          />
          <polygon
            points={FULL_SAW_PTS[0]}
            fill={`url(#saw-white-fade-${uid})`}
          />
          <polygon
            points={FULL_SAW_PTS[1]}
            fill={`url(#saw-white-fade-${uid})`}
            fillOpacity="0.65"
          />
        </>
      ) : null}

      {backgroundId === "pl_split_coral" ? (
        <>
          <rect width="1000" height="1000" fill="var(--color-white)" />
          {FULL_SAW_PTS.map((pts, i) => (
            <polygon key={i} points={pts} fill={`url(#saw-pearl-fade-${uid})`} />
          ))}
          <rect
            x="-40"
            y="530"
            width="1080"
            height="530"
            rx="72"
            fill={`url(#saw-sunset-base-${uid})`}
          />
          <polygon
            points={FULL_SAW_PTS[1]}
            fill={`url(#saw-white-fade-${uid})`}
            fillOpacity="0.45"
          />
          <polygon
            points={FULL_SAW_PTS[2]}
            fill={`url(#saw-white-fade-${uid})`}
            fillOpacity="0.45"
          />
        </>
      ) : null}

      {backgroundId === "pl_split_lime" ? (
        <>
          <rect width="1000" height="1000" fill="var(--color-white)" />
          {FULL_SAW_PTS.map((pts, i) => (
            <polygon key={i} points={pts} fill={`url(#saw-pearl-fade-${uid})`} />
          ))}
          <rect
            x="560"
            y="-40"
            width="500"
            height="1080"
            rx="72"
            fill={`url(#saw-lime-base-${uid})`}
          />
          <polygon
            points={FULL_SAW_PTS[2]}
            fill={`url(#saw-white-fade-${uid})`}
            fillOpacity="0.55"
          />
          <polygon
            points={FULL_SAW_PTS[3]}
            fill={`url(#saw-white-fade-${uid})`}
          />
        </>
      ) : null}

      {/* ================================================================
          GROUP 2: FPL NEON & ENERGY WAVES (5)
          ================================================================ */}
      {backgroundId === "fpl_cyber_wave" ? (
        <>
          <rect width="1000" height="1000" fill={`url(#fpl-cyber-base-${uid})`} />
          <polygon points={WEDGE_TR} fill={`url(#fpl-cyber-wedge-${uid})`} />
          <polygon points={WEDGE_BL} fill={`url(#fpl-cyber-wedge-${uid})`} />
          {/* Energetic neon green/cyan contour ribbons inside corners */}
          {[0, 14, 28, 42].map((off) => (
            <path
              key={`tr-${off}`}
              // i18n-exempt: SVG path geometry
              d={`M ${690 + off} -20 C ${760 + off} 120 ${865 + off} 200 1040 ${270 + off}`}
              fill="none"
              stroke="var(--color-studio-fpl-mint)"
              strokeOpacity={0.62 - off * 0.01}
              strokeWidth="4"
            />
          ))}
          {[0, 14, 28, 42].map((off) => (
            <path
              key={`bl-${off}`}
              // i18n-exempt: SVG path geometry
              d={`M -30 ${610 + off} C ${110 + off} ${730 + off} ${185 + off} ${840 + off} ${310 + off} 1040`}
              fill="none"
              stroke="var(--color-studio-fpl-mint)"
              strokeOpacity={0.62 - off * 0.01}
              strokeWidth="4"
            />
          ))}
        </>
      ) : null}

      {backgroundId === "fpl_aurora" ? (
        <>
          <rect width="1000" height="1000" fill={`url(#fpl-aurora-base-${uid})`} />
          <path
            d="M 520 -40 C 660 110 740 160 1040 190 L 1040 -40 Z"
            fill={`url(#fpl-aurora-rib-${uid})`}
          />
          <path
            d="M 650 -20 C 770 150 840 280 1040 370 L 1040 130 C 890 120 790 60 720 -20 Z"
            fill="var(--color-studio-fpl-mint)"
            fillOpacity="0.28"
          />
          <path
            d="M -40 640 C 160 690 270 810 380 1040 L -40 1040 Z"
            fill={`url(#fpl-aurora-rib-${uid})`}
          />
          <path
            d="M -40 760 C 120 790 220 880 300 1040 L 140 1040 C 90 920 20 860 -40 840 Z"
            fill="var(--color-studio-fpl-mint)"
            fillOpacity="0.34"
          />
        </>
      ) : null}

      {backgroundId === "fpl_magenta_pulse" ? (
        <>
          <rect width="1000" height="1000" fill={`url(#fpl-mag-base-${uid})`} />
          {FULL_SAW_PTS.map((pts, i) => (
            <polygon key={i} points={pts} fill={`url(#saw-white-fade-${uid})`} />
          ))}
        </>
      ) : null}

      {backgroundId === "fpl_midnight_neon" ? (
        <>
          <rect width="1000" height="1000" fill={`url(#fpl-midnight-base-${uid})`} />
          <rect width="1000" height="1000" fill={`url(#fpl-midnight-glow-${uid})`} />
          <rect width="1000" height="1000" fill={`url(#fpl-midnight-glow2-${uid})`} />
          {FULL_SAW_PTS.map((pts, i) => (
            <polygon
              key={i}
              points={pts}
              fill={`url(#saw-white-fade-${uid})`}
              fillOpacity="0.35"
            />
          ))}
        </>
      ) : null}

      {backgroundId === "fpl_trophy_gold" ? (
        <>
          <rect width="1000" height="1000" fill={`url(#fpl-gold-base-${uid})`} />
          <polygon points={FRAMED_LEFT_INNER} fill={`url(#fpl-gold-fade-${uid})`} />
          <polygon points={FRAMED_LEFT_OUTER} fill={`url(#fpl-gold-fade-${uid})`} fillOpacity="0.6" />
          <polygon points={FRAMED_RIGHT_INNER} fill={`url(#fpl-gold-fade-${uid})`} />
          <polygon points={FRAMED_RIGHT_OUTER} fill={`url(#fpl-gold-fade-${uid})`} fillOpacity="0.65" />
        </>
      ) : null}

      {/* ================================================================
          GROUP 3: CLEAN STADIUM PITCH TURF (3)
          ================================================================ */}
      {backgroundId === "pitch_stripes" ? (
        <>
          <rect width="1000" height="1000" fill="var(--color-turf-stripe-b)" />
          {[0, 2, 4, 6, 8].map((idx) => (
            <rect
              key={idx}
              x="0"
              y={idx * 100}
              width="1000"
              height="100"
              fill="var(--color-turf-stripe-a)"
            />
          ))}
          <rect width="1000" height="1000" fill={`url(#pitch-flood-${uid})`} />
        </>
      ) : null}

      {backgroundId === "pitch_diagonal" ? (
        <>
          <rect width="1000" height="1000" fill="var(--color-turf-stripe-b)" />
          <g transform="rotate(-24 500 500)">
            {[-4, -2, 0, 2, 4, 6, 8, 10, 12].map((idx) => (
              <rect
                key={idx}
                x="-350"
                y={idx * 110}
                width="1700"
                height="110"
                fill="var(--color-turf-stripe-a)"
                fillOpacity="0.88"
              />
            ))}
          </g>
          <rect width="1000" height="1000" fill={`url(#pitch-flood-${uid})`} />
        </>
      ) : null}

      {backgroundId === "pitch_circle" ? (
        <>
          <rect width="1000" height="1000" fill="var(--color-turf-stripe-b)" />
          {[0, 2, 4, 6, 8].map((idx) => (
            <rect
              key={idx}
              x="0"
              y={idx * 100}
              width="1000"
              height="100"
              fill="var(--color-turf-stripe-a)"
              fillOpacity="0.58"
            />
          ))}
          <rect width="1000" height="1000" fill={`url(#pitch-flood-${uid})`} />
          <line
            x1="0"
            y1="500"
            x2="1000"
            y2="500"
            stroke="var(--color-white)"
            strokeOpacity="0.18"
            strokeWidth="3.5"
          />
          <circle
            cx="500"
            cy="500"
            r="225"
            fill="none"
            stroke="var(--color-white)"
            strokeOpacity="0.18"
            strokeWidth="3.5"
          />
          <circle
            cx="500"
            cy="500"
            r="12"
            fill="var(--color-white)"
            fillOpacity="0.22"
          />
        </>
      ) : null}

      {/* ================================================================
          GROUP 4: DOCTORFPL SIGNATURE BACKDROPS (6 — ZERO BOXY STAIRS)
          ================================================================ */}
      {backgroundId === "doctor_navy" ? (
        <>
          <rect width="1000" height="1000" fill={`url(#doc-navy-base-${uid})`} />
          {FULL_SAW_PTS.map((pts, i) => (
            <polygon key={i} points={pts} fill={`url(#doc-mint-fade-${uid})`} />
          ))}
        </>
      ) : null}

      {backgroundId === "doctor_navy_bold_curve" ? (
        <>
          <rect width="1000" height="1000" fill={`url(#doc-navy-base-${uid})`} />
          {CURVED_SAW_PATHS.map((d, i) => (
            <path key={i} d={d} fill={`url(#saw-doc-bold-cyan-${uid})`} />
          ))}
        </>
      ) : null}

      {backgroundId === "doctor_navy_plum" ? (
        <>
          <rect width="1000" height="1000" fill={`url(#doc-navy-plum-${uid})`} />
          <polygon points={FRAMED_LEFT_INNER} fill={`url(#doc-mint-fade-${uid})`} />
          <polygon points={FRAMED_LEFT_OUTER} fill={`url(#doc-mint-fade-${uid})`} fillOpacity="0.65" />
          <polygon points={FRAMED_RIGHT_INNER} fill={`url(#doc-mint-fade-${uid})`} />
          <polygon points={FRAMED_RIGHT_OUTER} fill={`url(#doc-mint-fade-${uid})`} fillOpacity="0.65" />
        </>
      ) : null}

      {backgroundId === "doctor_mint_wave" ? (
        <>
          <rect width="1000" height="1000" fill={`url(#doc-mint-wave-${uid})`} />
          {CURVED_SAW_PATHS.map((d, i) => (
            <path
              key={i}
              d={d}
              fill={`url(#saw-white-fade-${uid})`}
              fillOpacity="0.6"
            />
          ))}
        </>
      ) : null}

      {backgroundId === "doctor_royal_sky" ? (
        <>
          <rect width="1000" height="1000" fill={`url(#doc-royal-sky-${uid})`} />
          {FULL_SAW_PTS.map((pts, i) => (
            <polygon key={i} points={pts} fill={`url(#saw-white-fade-${uid})`} />
          ))}
        </>
      ) : null}

      {backgroundId === "doctor_carbon_gold" ? (
        <>
          <rect width="1000" height="1000" fill={`url(#doc-carbon-${uid})`} />
          <polygon points={FRAMED_LEFT_INNER} fill={`url(#fpl-gold-fade-${uid})`} />
          <polygon points={FRAMED_RIGHT_INNER} fill={`url(#doc-mint-fade-${uid})`} />
          <polygon points={FRAMED_RIGHT_OUTER} fill={`url(#fpl-gold-fade-${uid})`} fillOpacity="0.55" />
        </>
      ) : null}

      {backgroundId === "doctor_light" ? (
        <>
          <rect width="1000" height="1000" fill={`url(#doc-light-base-${uid})`} />
          {FULL_SAW_PTS.map((pts, i) => (
            <polygon
              key={i}
              points={pts}
              fill={`url(#doc-light-navy-fade-${uid})`}
            />
          ))}
        </>
      ) : null}
    </svg>
  );
});
