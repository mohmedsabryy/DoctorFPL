"use client";

import { memo, useId } from "react";
import { LION_CROWN_D, LION_HEX_BODY_D } from "@/components/brand-icons";
import type { TeamPitchGeometry } from "@/lib/studio-team-layout";
import { cn } from "@/lib/utils";

export type StadiumPitchViewBox = {
  x: number;
  y: number;
  width: number;
  height: number;
};

/**
 * Computes a tight viewBox framing only the 3D stadium pitch, Broadcast 3D Box
 * Goal, and angled DoctorFPL LED ad boards (with breathing room for the bottom
 * ground shadow and outer bevel) when rendering standalone without a Studio
 * background canvas.
 */
export function computeStandalonePitchViewBox(
  pitch: TeamPitchGeometry
): StadiumPitchViewBox {
  const padSide = 6;
  const padTop = 6;
  const padBottom = 18;
  const x = Math.max(0, pitch.bottomLeftX - padSide);
  const y = Math.max(0, pitch.goal.y - padTop);
  const right = pitch.bottomRightX + padSide;
  const bottom = pitch.bottomY + padBottom;
  return {
    x,
    y,
    width: Math.max(1, right - x),
    height: Math.max(1, bottom - y),
  };
}

/**
 * Shared Vector SVG rendering DoctorFPL's signature 3D Perspective Stadium
 * Pitch from Doctor Studio's Team Reveal:
 * - Trapezoid 9-band mowed grass stripes + radial floodlight luminance glow
 * - Outer stadium bevel + inset perspective white markings with grass apron
 * - Broadcast 3D Box Stadium Goal (depth walls, turf floor, floodlit roof grid,
 *   diamond net mesh, rear stanchion frame & 3D tubular posts/crossbar)
 * - Fixed angled beveled DoctorFPL LED ad boards flush with the top corners
 */
export const DoctorStadiumPitchSvg = memo(function DoctorStadiumPitchSvg({
  canvasWidth,
  canvasHeight,
  pitch,
  viewBox,
  className,
}: {
  canvasWidth: number;
  canvasHeight: number;
  pitch: TeamPitchGeometry;
  /** Optional cropped viewBox for standalone responsive pages like `/dream-team`. */
  viewBox?: StadiumPitchViewBox;
  className?: string;
}) {
  const uid = useId().replace(/:/g, "");
  const clipId = `tr_clip_${uid}`;
  const adLeftClipId = `tr_adl_${uid}`;
  const adRightClipId = `tr_adr_${uid}`;
  const floodId = `tr_flood_${uid}`;
  const bottomShadeId = `tr_bshade_${uid}`;
  const netId = `tr_net_${uid}`;
  const netRoofId = `tr_netroof_${uid}`;
  const goalBgId = `tr_gbg_${uid}`;
  const boardGradId = `tr_bgrad_${uid}`;
  const railGradId = `tr_rgrad_${uid}`;

  const centerX = (pitch.bottomLeftX + pitch.bottomRightX) / 2;
  const pitchH = pitch.bottomY - pitch.topY;
  const pitchW = pitch.bottomRightX - pitch.bottomLeftX;
  const flareY = pitch.topY + pitchH * 0.62;
  const bottomR = 26;

  // Outer trapezoid SVG path
  // i18n-exempt: geometric SVG path
  const outerPath = `M ${pitch.topLeftX} ${pitch.topY} L ${pitch.topRightX} ${pitch.topY} L ${pitch.bottomRightX} ${flareY} L ${pitch.bottomRightX} ${pitch.bottomY - bottomR} Q ${pitch.bottomRightX} ${pitch.bottomY} ${pitch.bottomRightX - bottomR} ${pitch.bottomY} L ${pitch.bottomLeftX + bottomR} ${pitch.bottomY} Q ${pitch.bottomLeftX} ${pitch.bottomY} ${pitch.bottomLeftX} ${pitch.bottomY - bottomR} L ${pitch.bottomLeftX} ${flareY} Z`;

  // Inset white pitch markings
  const lineInset = 14;
  const lineTopY = pitch.topY + 4;
  const lineBottomY = pitch.bottomY - lineInset;
  const lineTopLeftX = pitch.topLeftX + lineInset;
  const lineTopRightX = pitch.topRightX - lineInset;
  const lineBottomLeftX = pitch.bottomLeftX + lineInset;
  const lineBottomRightX = pitch.bottomRightX - lineInset;
  const lineTopW = lineTopRightX - lineTopLeftX;
  const lineFlareY = lineTopY + (lineBottomY - lineTopY) * 0.62;

  // i18n-exempt: geometric SVG path
  const innerLinePath = `M ${lineTopLeftX} ${lineTopY} L ${lineTopRightX} ${lineTopY} L ${lineBottomRightX} ${lineFlareY} L ${lineBottomRightX} ${lineBottomY - 12} Q ${lineBottomRightX} ${lineBottomY} ${lineBottomRightX - 12} ${lineBottomY} L ${lineBottomLeftX + 12} ${lineBottomY} Q ${lineBottomLeftX} ${lineBottomY} ${lineBottomLeftX} ${lineBottomY - 12} L ${lineBottomLeftX} ${lineFlareY} Z`;

  const penTopHalf = lineTopW * 0.27;
  const penBotHalf = lineTopW * 0.315;
  const penH = Math.round(pitchH * 0.175);

  const sixTopHalf = lineTopW * 0.145;
  const sixBotHalf = lineTopW * 0.162;
  const sixH = Math.round(pitchH * 0.072);

  const stripeCount = 9;
  const stripeH = pitchH / stripeCount;

  // Broadcast 3D Box Stadium Goal Geometry
  const g = pitch.goal;
  const frontLeftX = g.x + 3;
  const frontRightX = g.x + g.width - 3;
  const frontTopY = g.y + 4;
  const frontBotY = g.y + g.height;
  const backInsetX = Math.round(g.width * 0.095);
  const backTopY = g.y + Math.round(g.height * 0.28);
  const backBotY = g.y + Math.round(g.height * 0.86);
  const backLeftX = frontLeftX + backInsetX;
  const backRightX = frontRightX - backInsetX;

  // i18n-exempt: geometric SVG path
  const goalOuterBoxPts = `${frontLeftX},${frontTopY} ${frontRightX},${frontTopY} ${frontRightX},${frontBotY} ${frontLeftX},${frontBotY}`;
  // i18n-exempt: geometric SVG path
  const goalRoofPts = `${frontLeftX},${frontTopY} ${frontRightX},${frontTopY} ${backRightX},${backTopY} ${backLeftX},${backTopY}`;
  // i18n-exempt: geometric SVG path
  const goalLeftWallPts = `${frontLeftX},${frontTopY} ${backLeftX},${backTopY} ${backLeftX},${backBotY} ${frontLeftX},${frontBotY}`;
  // i18n-exempt: geometric SVG path
  const goalRightWallPts = `${frontRightX},${frontTopY} ${backRightX},${backTopY} ${backRightX},${backBotY} ${frontRightX},${frontBotY}`;
  // i18n-exempt: geometric SVG path
  const goalBackWallPts = `${backLeftX},${backTopY} ${backRightX},${backTopY} ${backRightX},${backBotY} ${backLeftX},${backBotY}`;
  // i18n-exempt: geometric SVG path
  const goalFloorPts = `${backLeftX},${backBotY} ${backRightX},${backBotY} ${frontRightX},${frontBotY} ${frontLeftX},${frontBotY}`;
  // i18n-exempt: geometric SVG path
  const goalFrontFramePath = `M ${frontLeftX} ${frontBotY} L ${frontLeftX} ${frontTopY} L ${frontRightX} ${frontTopY} L ${frontRightX} ${frontBotY}`;

  // Fixed Angled LED ad boards geometry (strictly flush with top pitch corners)
  const bevel = 12;
  const al = pitch.adLeft;
  const ar = pitch.adRight;
  // i18n-exempt: geometric SVG path
  const adLeftPath = `M ${al.x + bevel} ${al.y} L ${al.x + al.width - 4} ${al.y} Q ${al.x + al.width} ${al.y} ${al.x + al.width} ${al.y + 4} L ${al.x + al.width} ${al.y + al.height} L ${al.x} ${al.y + al.height} L ${al.x + bevel - 6} ${al.y + 6} Q ${al.x + bevel - 4} ${al.y} ${al.x + bevel} ${al.y} Z`;
  // i18n-exempt: geometric SVG path
  const adRightPath = `M ${ar.x + 4} ${ar.y} L ${ar.x + ar.width - bevel} ${ar.y} Q ${ar.x + ar.width - bevel + 4} ${ar.y} ${ar.x + ar.width - bevel + 6} ${ar.y + 6} L ${ar.x + ar.width} ${ar.y + ar.height} L ${ar.x} ${ar.y + ar.height} L ${ar.x} ${ar.y + 4} Q ${ar.x} ${ar.y} ${ar.x + 4} ${ar.y} Z`;

  const svgViewBox = viewBox
    ? `${viewBox.x} ${viewBox.y} ${viewBox.width} ${viewBox.height}`
    : `0 0 ${canvasWidth} ${canvasHeight}`;

  return (
    <svg
      aria-hidden="true"
      viewBox={svgViewBox}
      width={viewBox ? undefined : canvasWidth}
      height={viewBox ? undefined : canvasHeight}
      className={cn(
        "pointer-events-none absolute inset-0 select-none",
        viewBox && "size-full",
        className
      )}
    >
      <defs>
        <clipPath id={clipId}>
          <path d={outerPath} />
        </clipPath>

        <clipPath id={adLeftClipId}>
          <path d={adLeftPath} />
        </clipPath>

        <clipPath id={adRightClipId}>
          <path d={adRightPath} />
        </clipPath>

        <radialGradient
          id={floodId}
          cx="50%"
          cy="28%"
          r="62%"
          fx="50%"
          fy="24%"
        >
          <stop offset="0%" stopColor="var(--color-pitch)" stopOpacity="0.16" />
          <stop offset="55%" stopColor="var(--color-white)" stopOpacity="0.03" />
          <stop offset="100%" stopColor="var(--color-navy-deep)" stopOpacity="0.18" />
        </radialGradient>

        <linearGradient id={bottomShadeId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--color-navy-deep)" stopOpacity="0" />
          <stop offset="100%" stopColor="var(--color-navy-deep)" stopOpacity="0.22" />
        </linearGradient>

        <linearGradient id={goalBgId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--color-navy-deep)" stopOpacity="0.88" />
          <stop offset="72%" stopColor="var(--color-navy)" stopOpacity="0.72" />
          <stop offset="100%" stopColor="var(--color-turf-stripe-b)" stopOpacity="0.62" />
        </linearGradient>

        <pattern
          id={netId}
          width="9"
          height="9"
          patternUnits="userSpaceOnUse"
        >
          <path
            // i18n-exempt: geometric SVG path
            d="M 0 4.5 L 4.5 0 L 9 4.5 L 4.5 9 Z"
            fill="none"
            stroke="var(--color-white)"
            strokeOpacity="0.34"
            strokeWidth="0.9"
          />
        </pattern>

        <pattern
          id={netRoofId}
          width="10"
          height="7"
          patternUnits="userSpaceOnUse"
        >
          <path
            // i18n-exempt: geometric SVG path
            d="M 0 0 L 10 0 M 0 0 L 0 7"
            fill="none"
            stroke="var(--color-white)"
            strokeOpacity="0.46"
            strokeWidth="0.9"
          />
        </pattern>

        <linearGradient id={boardGradId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="var(--color-navy-deep)" />
          <stop offset="55%" stopColor="var(--color-navy)" />
          <stop offset="100%" stopColor="var(--color-navy-light)" />
        </linearGradient>

        <linearGradient id={railGradId} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="var(--color-pitch)" />
          <stop offset="50%" stopColor="var(--color-sky-bright)" />
          <stop offset="100%" stopColor="var(--color-pitch)" />
        </linearGradient>
      </defs>

      {/* Lightweight Vector Stadium Ground Shadow (Zero GPU filter pass) */}
      <path
        d={outerPath}
        transform="translate(0, 14)"
        fill="var(--color-navy-deep)"
        fillOpacity="0.28"
      />

      {/* Mowed Stadium Turf Stripes + Floodlight Luminance */}
      <g clipPath={`url(#${clipId})`}>
        <rect
          x={pitch.bottomLeftX}
          y={pitch.topY}
          width={pitchW}
          height={pitchH}
          fill="var(--color-turf-stripe-b)"
        />
        {Array.from({ length: stripeCount }).map((_, idx) =>
          idx % 2 === 0 ? (
            <rect
              key={idx}
              x={pitch.bottomLeftX}
              y={pitch.topY + idx * stripeH}
              width={pitchW}
              height={stripeH + 1}
              fill="var(--color-turf-stripe-a)"
            />
          ) : null
        )}
        <rect
          x={pitch.bottomLeftX}
          y={pitch.topY}
          width={pitchW}
          height={pitchH}
          fill={`url(#${floodId})`}
        />
        <rect
          x={pitch.bottomLeftX}
          y={pitch.bottomY - pitchH * 0.34}
          width={pitchW}
          height={pitchH * 0.34}
          fill={`url(#${bottomShadeId})`}
        />
      </g>

      {/* Outer Stadium Rim Bevel */}
      <path
        d={outerPath}
        fill="none"
        stroke="var(--color-white)"
        strokeOpacity="0.35"
        strokeWidth="2.5"
      />

      {/* Inset Perspective Pitch Markings */}
      <g
        fill="none"
        stroke="var(--color-white)"
        strokeOpacity="0.72"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d={innerLinePath} strokeWidth="2.6" />
        {/* 18-yard box */}
        <path
          // i18n-exempt: geometric SVG path
          d={`M ${centerX - penTopHalf} ${lineTopY} L ${centerX - penBotHalf} ${lineTopY + penH} L ${centerX + penBotHalf} ${lineTopY + penH} L ${centerX + penTopHalf} ${lineTopY}`}
          strokeWidth="2.5"
        />
        {/* 6-yard box */}
        <path
          // i18n-exempt: geometric SVG path
          d={`M ${centerX - sixTopHalf} ${lineTopY} L ${centerX - sixBotHalf} ${lineTopY + sixH} L ${centerX + sixBotHalf} ${lineTopY + sixH} L ${centerX + sixTopHalf} ${lineTopY}`}
          strokeWidth="2.1"
        />
        {/* Penalty D-arc */}
        <path
          // i18n-exempt: geometric SVG path
          d={`M ${centerX - lineTopW * 0.11} ${lineTopY + penH} Q ${centerX} ${lineTopY + penH + Math.round(pitchH * 0.062)} ${centerX + lineTopW * 0.11} ${lineTopY + penH}`}
          strokeWidth="2.4"
        />
        {/* Corner arcs */}
        <path
          // i18n-exempt: geometric SVG path
          d={`M ${lineTopLeftX + 18} ${lineTopY} Q ${lineTopLeftX + 15} ${lineTopY + 17} ${lineTopLeftX - 2} ${lineTopY + 18}`}
          strokeWidth="2"
        />
        <path
          // i18n-exempt: geometric SVG path
          d={`M ${lineTopRightX - 18} ${lineTopY} Q ${lineTopRightX - 15} ${lineTopY + 17} ${lineTopRightX + 2} ${lineTopY + 18}`}
          strokeWidth="2"
        />
        {/* Halfway line & center perspective oval */}
        <line
          x1={lineBottomLeftX}
          y1={pitch.halfwayY}
          x2={lineBottomRightX}
          y2={pitch.halfwayY}
          strokeWidth="2.5"
        />
        <ellipse
          cx={centerX}
          cy={pitch.halfwayY}
          rx={Math.round(pitchW * 0.138)}
          ry={Math.round(pitchH * 0.068)}
          strokeWidth="2.5"
        />
      </g>

      {/* Penalty & Center Spots */}
      <circle
        cx={centerX}
        cy={lineTopY + Math.round(penH * 0.7)}
        r="4.2"
        fill="var(--color-white)"
        fillOpacity="0.85"
      />
      <circle
        cx={centerX}
        cy={pitch.halfwayY}
        r="5"
        fill="var(--color-white)"
        fillOpacity="0.85"
      />

      {/* Fixed Angled LED Board — Left: Lion + DOCTOR FPL */}
      <g clipPath={`url(#${adLeftClipId})`}>
        <path d={adLeftPath} fill={`url(#${boardGradId})`} />
        <rect x={al.x} y={al.y} width={al.width} height={4} fill={`url(#${railGradId})`} />
        <polygon
          points={`${al.x + al.width * 0.14},${al.y} ${al.x + al.width * 0.34},${al.y} ${al.x + al.width * 0.22},${al.y + al.height} ${al.x + al.width * 0.02},${al.y + al.height}`}
          fill="var(--color-white)"
          fillOpacity="0.06"
        />
      </g>
      <path
        d={adLeftPath}
        fill="none"
        stroke="var(--color-white)"
        strokeOpacity="0.28"
        strokeWidth="1.6"
      />

      {/* Fixed Angled LED Board — Right: Lion + doctorfpl.com */}
      <g clipPath={`url(#${adRightClipId})`}>
        <path d={adRightPath} fill={`url(#${boardGradId})`} />
        <rect x={ar.x} y={ar.y} width={ar.width} height={4} fill={`url(#${railGradId})`} />
        <polygon
          points={`${ar.x + ar.width * 0.14},${ar.y} ${ar.x + ar.width * 0.34},${ar.y} ${ar.x + ar.width * 0.22},${ar.y + ar.height} ${ar.x + ar.width * 0.02},${ar.y + ar.height}`}
          fill="var(--color-white)"
          fillOpacity="0.06"
        />
      </g>
      <path
        d={adRightPath}
        fill="none"
        stroke="var(--color-white)"
        strokeOpacity="0.28"
        strokeWidth="1.6"
      />

      {/* Broadcast 3D Box Stadium Goal */}
      <ellipse
        cx={(frontLeftX + frontRightX) / 2}
        cy={frontBotY + 2}
        rx={g.width * 0.48}
        ry={5}
        fill="var(--color-navy-deep)"
        fillOpacity="0.26"
      />
      <polygon points={goalOuterBoxPts} fill={`url(#${goalBgId})`} />
      <polygon
        points={goalFloorPts}
        fill="var(--color-turf-stripe-b)"
        fillOpacity="0.55"
      />
      <polygon
        points={goalLeftWallPts}
        fill="var(--color-navy-deep)"
        fillOpacity="0.34"
      />
      <polygon
        points={goalRightWallPts}
        fill="var(--color-navy-deep)"
        fillOpacity="0.34"
      />
      <polygon points={goalBackWallPts} fill={`url(#${netId})`} />
      <polygon points={goalLeftWallPts} fill={`url(#${netId})`} />
      <polygon points={goalRightWallPts} fill={`url(#${netId})`} />
      <polygon
        points={goalRoofPts}
        fill="var(--color-white)"
        fillOpacity="0.1"
      />
      <polygon points={goalRoofPts} fill={`url(#${netRoofId})`} />

      {/* Rear internal steel stanchion support frame */}
      <g
        fill="none"
        stroke="var(--color-white)"
        strokeOpacity="0.55"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <polyline
          points={`${backLeftX},${backBotY} ${backLeftX},${backTopY} ${backRightX},${backTopY} ${backRightX},${backBotY}`}
        />
        <line x1={frontLeftX} y1={frontTopY} x2={backLeftX} y2={backTopY} />
        <line x1={frontRightX} y1={frontTopY} x2={backRightX} y2={backTopY} />
        <line x1={frontLeftX} y1={frontBotY} x2={backLeftX} y2={backBotY} />
        <line x1={frontRightX} y1={frontBotY} x2={backRightX} y2={backBotY} />
        <line
          x1={backLeftX}
          y1={backBotY}
          x2={backRightX}
          y2={backBotY}
          strokeOpacity="0.4"
        />
      </g>

      {/* 3D Tubular Front Goalposts & Crossbar */}
      <path
        d={goalFrontFramePath}
        fill="none"
        stroke="var(--color-navy-deep)"
        strokeOpacity="0.45"
        strokeWidth="8.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d={goalFrontFramePath}
        fill="none"
        stroke="var(--color-slate-200)"
        strokeWidth="5.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d={goalFrontFramePath}
        fill="none"
        stroke="var(--color-white)"
        strokeWidth="3.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
});

/**
 * Shared DoctorFPL LED Ad Board Brand Overlays (`Lion + DOCTOR FPL` &
 * `Lion + doctorfpl.com`) strictly bounded inside `pitch.adLeft` and
 * `pitch.adRight`.
 * - Without `viewBox`: renders in exact canvas units (for scaled Studio stage).
 * - With `viewBox`: renders in responsive percentages + container-query typography
 *   so the labels stay 100% locked inside the angled LED boards at every viewport.
 */
export const DoctorStadiumLedLabels = memo(function DoctorStadiumLedLabels({
  pitch,
  viewBox,
}: {
  pitch: TeamPitchGeometry;
  viewBox?: StadiumPitchViewBox;
}) {
  if (viewBox) {
    const pctX = (val: number) => `${((val - viewBox.x) / viewBox.width) * 100}%`;
    const pctY = (val: number) => `${((val - viewBox.y) / viewBox.height) * 100}%`;
    const pctW = (val: number) => `${(val / viewBox.width) * 100}%`;
    const pctH = (val: number) => `${(val / viewBox.height) * 100}%`;

    return (
      <>
        <div
          dir="ltr"
          style={{
            left: pctX(pitch.adLeft.x),
            top: pctY(pitch.adLeft.y + 3),
            width: pctW(pitch.adLeft.width),
            height: pctH(pitch.adLeft.height - 3),
          }}
          className="doctor-pitch-led-slot pointer-events-none absolute flex items-center justify-center overflow-hidden"
        >
          <svg
            aria-hidden="true"
            viewBox="16 4 224 248"
            className="doctor-pitch-led-lion-left w-auto shrink-0"
          >
            <path d={LION_CROWN_D} fill="var(--color-pitch)" fillRule="evenodd" />
            <path d={LION_HEX_BODY_D} fill="var(--color-white)" />
          </svg>
          <span className="doctor-pitch-led-wordmark font-lang-en truncate font-black leading-none tracking-wide text-white">
            {"DOCTOR " /* i18n-exempt: brand wordmark */}
            <span className="text-pitch">
              {"FPL" /* i18n-exempt: brand acronym */}
            </span>
          </span>
        </div>

        <div
          dir="ltr"
          style={{
            left: pctX(pitch.adRight.x),
            top: pctY(pitch.adRight.y + 3),
            width: pctW(pitch.adRight.width),
            height: pctH(pitch.adRight.height - 3),
          }}
          className="doctor-pitch-led-slot pointer-events-none absolute flex items-center justify-center overflow-hidden"
        >
          <svg
            aria-hidden="true"
            viewBox="16 4 224 248"
            className="doctor-pitch-led-lion-right w-auto shrink-0"
          >
            <path d={LION_CROWN_D} fill="var(--color-pitch)" fillRule="evenodd" />
            <path d={LION_HEX_BODY_D} fill="var(--color-white)" />
          </svg>
          <span className="doctor-pitch-led-domain font-lang-en truncate font-black leading-none tracking-tight text-white">
            {"doctorfpl.com" /* i18n-exempt: official brand domain */}
          </span>
        </div>
      </>
    );
  }

  return (
    <>
      <div
        dir="ltr"
        style={{
          left: pitch.adLeft.x,
          top: pitch.adLeft.y + 3,
          width: pitch.adLeft.width,
          height: pitch.adLeft.height - 3,
        }}
        className="pointer-events-none absolute flex items-center justify-center gap-2.5 overflow-hidden"
      >
        <svg
          aria-hidden="true"
          viewBox="16 4 224 248"
          style={{
            height: Math.round(pitch.adLeft.height * 0.68),
            width: "auto",
          }}
          className="shrink-0"
        >
          <path d={LION_CROWN_D} fill="var(--color-pitch)" fillRule="evenodd" />
          <path d={LION_HEX_BODY_D} fill="var(--color-white)" />
        </svg>
        <span
          style={{ fontSize: Math.round(pitch.adLeft.height * 0.62) }}
          className="font-heading font-black leading-none tracking-wide text-white"
        >
          {"DOCTOR " /* i18n-exempt: brand wordmark */}
          <span className="text-pitch">
            {"FPL" /* i18n-exempt: brand acronym */}
          </span>
        </span>
      </div>

      <div
        dir="ltr"
        style={{
          left: pitch.adRight.x,
          top: pitch.adRight.y + 3,
          width: pitch.adRight.width,
          height: pitch.adRight.height - 3,
        }}
        className="pointer-events-none absolute flex items-center justify-center gap-2.5 overflow-hidden"
      >
        <svg
          aria-hidden="true"
          viewBox="16 4 224 248"
          style={{
            height: Math.round(pitch.adRight.height * 0.66),
            width: "auto",
          }}
          className="shrink-0"
        >
          <path d={LION_CROWN_D} fill="var(--color-pitch)" fillRule="evenodd" />
          <path d={LION_HEX_BODY_D} fill="var(--color-white)" />
        </svg>
        <span
          style={{ fontSize: Math.round(pitch.adRight.height * 0.52) }}
          className="font-black leading-none tracking-tight text-white"
        >
          {"doctorfpl.com" /* i18n-exempt: official brand domain */}
        </span>
      </div>
    </>
  );
});
