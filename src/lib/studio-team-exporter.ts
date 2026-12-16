"use client";

import { LION_CROWN_D, LION_HEX_BODY_D } from "@/components/brand-icons";
import { getDictionary } from "@/i18n/dictionaries";
import { getPlayerImage } from "@/lib/player-image";
import {
  drawAvailabilityTriangleBadge,
  drawRoundedRect,
  drawShrinkToFitText,
  drawStudioBackground,
  fitCanvasText,
  fontSpec,
  loadImage,
  loadKitVisual,
  loadTeamBadgeImg,
  type StudioExportResult,
} from "@/lib/studio-exporter";
import { resolveStudioPlayerName } from "@/lib/studio-layout";
import {
  computeTeamRevealLayout,
  formatTeamCardSubline,
  positionBadgeShort,
  type TeamCardRect,
  type TeamPitchGeometry,
} from "@/lib/studio-team-layout";
import {
  computeTeamRevealSummary,
  resolveTeamSlotAvailability,
  type StudioTeamRevealState,
  type TeamRevealSlot,
} from "@/lib/studio-team-types";
import {
  readStudioTokens,
  resolveClubPrimaryColor,
  resolveFdrColors,
  tokenWithAlpha,
  type ResolvedStudioTokens,
} from "@/lib/studio-tokens";
import {
  isLightStudioBackground,
  type StudioPlayerItem,
} from "@/lib/studio-types";

type LoadedTeamVisual = {
  img: HTMLImageElement | null;
  kind: "photo" | "kit";
};

async function loadTeamSlotVisual(params: {
  slot: TeamRevealSlot;
  player: StudioPlayerItem;
  globalVisualMode: "photo" | "kit";
}): Promise<LoadedTeamVisual> {
  const { slot, player, globalVisualMode } = params;

  if (slot.customPhotoUrl) {
    const customImg = await loadImage(slot.customPhotoUrl, false);
    if (customImg) return { img: customImg, kind: "photo" };
  }

  const mode = slot.visualModeOverride ?? globalVisualMode;
  if (mode === "kit") {
    const kitImg = await loadKitVisual(player.team.code, player.positionId === 1);
    return { img: kitImg, kind: "kit" };
  }

  const hdUrl = getPlayerImage(player.code, 500);
  if (hdUrl) {
    const proxiedHd = `/_next/image?url=${encodeURIComponent(hdUrl)}&w=384&q=95`;
    const viaHd = await loadImage(proxiedHd, false);
    if (viaHd) return { img: viaHd, kind: "photo" };
    const directHd = await loadImage(hdUrl, true);
    if (directHd) return { img: directHd, kind: "photo" };
  }

  const midUrl = getPlayerImage(player.code, 110);
  if (midUrl) {
    const proxiedMid = `/_next/image?url=${encodeURIComponent(midUrl)}&w=256&q=95`;
    const viaMid = await loadImage(proxiedMid, false);
    if (viaMid) return { img: viaMid, kind: "photo" };
    const directMid = await loadImage(midUrl, true);
    if (directMid) return { img: directMid, kind: "photo" };
  }

  const fallbackKit = await loadKitVisual(
    player.team.code,
    player.positionId === 1
  );
  return { img: fallbackKit, kind: "kit" };
}

function drawLionMark(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  height: number,
  crownColor: string,
  bodyColor: string
): number {
  const viewX = 16;
  const viewY = 4;
  const viewW = 224;
  const viewH = 248;
  const scale = height / viewH;

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.translate(-viewX, -viewY);

  const crown = new Path2D(LION_CROWN_D);
  ctx.fillStyle = crownColor;
  ctx.fill(crown, "evenodd");

  const body = new Path2D(LION_HEX_BODY_D);
  ctx.fillStyle = bodyColor;
  ctx.fill(body);

  ctx.restore();
  return viewW * scale;
}

/**
 * Traces the outer 3D perspective stadium trapezoid turf path with flared
 * touchlines and crisp rounded bottom broadcast corners.
 */
function tracePitchTrapezoidPath(
  ctx: CanvasRenderingContext2D,
  pitch: TeamPitchGeometry,
  inset = 0
) {
  const topY = pitch.topY + inset;
  const bottomY = pitch.bottomY - inset;
  const topLeftX = pitch.topLeftX + inset;
  const topRightX = pitch.topRightX - inset;
  const bottomLeftX = pitch.bottomLeftX + inset;
  const bottomRightX = pitch.bottomRightX - inset;
  const flareY = topY + (bottomY - topY) * 0.62;
  const bottomR = Math.max(10, 26 - inset);

  ctx.beginPath();
  ctx.moveTo(topLeftX, topY);
  ctx.lineTo(topRightX, topY);
  ctx.lineTo(bottomRightX, flareY);
  ctx.lineTo(bottomRightX, bottomY - bottomR);
  ctx.quadraticCurveTo(bottomRightX, bottomY, bottomRightX - bottomR, bottomY);
  ctx.lineTo(bottomLeftX + bottomR, bottomY);
  ctx.quadraticCurveTo(bottomLeftX, bottomY, bottomLeftX, bottomY - bottomR);
  ctx.lineTo(bottomLeftX, flareY);
  ctx.closePath();
}

/**
 * Draws DoctorFPL's original 3D Stadium Pitch: mowed grass bands, subtle
 * stadium floodlight depth glow, inset perspective markings, 3D Honeycomb Goal,
 * and fixed angled DoctorFPL LED ad boards.
 */
export function drawDoctorStadiumPitch(params: {
  ctx: CanvasRenderingContext2D;
  pitch: TeamPitchGeometry;
  tokens: ResolvedStudioTokens;
  latinFont: string;
  latinHeadingFont: string;
  bodyFont?: string;
  benchLabel?: string;
  isAr?: boolean;
}) {
  const {
    ctx,
    pitch,
    tokens,
    latinFont,
    latinHeadingFont,
    bodyFont = latinFont,
    benchLabel = "",
    isAr = false,
  } = params;
  const centerX = (pitch.bottomLeftX + pitch.bottomRightX) / 2;
  const pitchH = pitch.bottomY - pitch.topY;
  const pitchW = pitch.bottomRightX - pitch.bottomLeftX;

  // 1. Soft Stadium Elevation Shadow under trapezoid
  ctx.save();
  ctx.shadowColor = tokenWithAlpha(tokens.navyDeep, 0.42);
  ctx.shadowBlur = 44;
  ctx.shadowOffsetY = 18;
  tracePitchTrapezoidPath(ctx, pitch, 0);
  ctx.fillStyle = tokens.turfB;
  ctx.fill();
  ctx.restore();

  // 2. Clipped Mowed Stadium Turf Stripes + Floodlight Glow + Touchline Depth
  ctx.save();
  tracePitchTrapezoidPath(ctx, pitch, 0);
  ctx.clip();

  ctx.fillStyle = tokens.turfB;
  ctx.fillRect(pitch.bottomLeftX, pitch.topY, pitchW, pitchH);

  const stripeCount = 9;
  const stripeH = pitchH / stripeCount;
  ctx.fillStyle = tokens.turfA;
  for (let i = 0; i < stripeCount; i += 2) {
    ctx.fillRect(
      pitch.bottomLeftX,
      pitch.topY + i * stripeH,
      pitchW,
      stripeH + 1
    );
  }

  // Subtle floodlight luminance center glow (gives broadcast stadium richness)
  const floodGlow = ctx.createRadialGradient(
    centerX,
    pitch.topY + pitchH * 0.24,
    24,
    centerX,
    pitch.topY + pitchH * 0.34,
    pitchW * 0.65
  );
  floodGlow.addColorStop(0, tokenWithAlpha(tokens.pitch, 0.16));
  floodGlow.addColorStop(0.55, tokenWithAlpha(tokens.white, 0.03));
  floodGlow.addColorStop(1, tokenWithAlpha(tokens.navyDeep, 0.18));
  ctx.fillStyle = floodGlow;
  ctx.fillRect(pitch.bottomLeftX, pitch.topY, pitchW, pitchH);

  // Subtle bottom stadium shadow grounding the bench/dugout zone
  const bottomDepth = ctx.createLinearGradient(
    0,
    pitch.bottomY - pitchH * 0.34,
    0,
    pitch.bottomY
  );
  bottomDepth.addColorStop(0, tokenWithAlpha(tokens.navyDeep, 0));
  bottomDepth.addColorStop(1, tokenWithAlpha(tokens.navyDeep, 0.22));
  ctx.fillStyle = bottomDepth;
  ctx.fillRect(pitch.bottomLeftX, pitch.topY, pitchW, pitchH);

  ctx.restore();

  // Outer stadium rim bevel
  ctx.save();
  tracePitchTrapezoidPath(ctx, pitch, 0);
  ctx.strokeStyle = tokenWithAlpha(tokens.white, 0.35);
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.restore();

  // 3. Authentic Inset Perspective White Pitch Markings (turf apron outside lines!)
  const lineInset = 14;
  const lineTopY = pitch.topY + 4;
  const lineBottomY = pitch.bottomY - lineInset;
  const lineTopLeftX = pitch.topLeftX + lineInset;
  const lineTopRightX = pitch.topRightX - lineInset;
  const lineBottomLeftX = pitch.bottomLeftX + lineInset;
  const lineBottomRightX = pitch.bottomRightX - lineInset;
  const lineTopW = lineTopRightX - lineTopLeftX;
  const lineFlareY = lineTopY + (lineBottomY - lineTopY) * 0.62;

  ctx.save();
  ctx.strokeStyle = tokenWithAlpha(tokens.white, 0.72);
  ctx.lineWidth = 2.6;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  // Outer touchlines & goal-line
  ctx.beginPath();
  ctx.moveTo(lineTopLeftX, lineTopY);
  ctx.lineTo(lineTopRightX, lineTopY);
  ctx.lineTo(lineBottomRightX, lineFlareY);
  ctx.lineTo(lineBottomRightX, lineBottomY - 12);
  ctx.quadraticCurveTo(lineBottomRightX, lineBottomY, lineBottomRightX - 12, lineBottomY);
  ctx.lineTo(lineBottomLeftX + 12, lineBottomY);
  ctx.quadraticCurveTo(lineBottomLeftX, lineBottomY, lineBottomLeftX, lineBottomY - 12);
  ctx.lineTo(lineBottomLeftX, lineFlareY);
  ctx.closePath();
  ctx.stroke();

  // Top 18-yard penalty area (perspective trapezoid)
  const penTopHalf = lineTopW * 0.27;
  const penBotHalf = lineTopW * 0.315;
  const penH = Math.round(pitchH * 0.175);
  ctx.beginPath();
  ctx.moveTo(centerX - penTopHalf, lineTopY);
  ctx.lineTo(centerX - penBotHalf, lineTopY + penH);
  ctx.lineTo(centerX + penBotHalf, lineTopY + penH);
  ctx.lineTo(centerX + penTopHalf, lineTopY);
  ctx.stroke();

  // Top 6-yard goal box
  const sixTopHalf = lineTopW * 0.145;
  const sixBotHalf = lineTopW * 0.162;
  const sixH = Math.round(pitchH * 0.072);
  ctx.lineWidth = 2.1;
  ctx.beginPath();
  ctx.moveTo(centerX - sixTopHalf, lineTopY);
  ctx.lineTo(centerX - sixBotHalf, lineTopY + sixH);
  ctx.lineTo(centerX + sixBotHalf, lineTopY + sixH);
  ctx.lineTo(centerX + sixTopHalf, lineTopY);
  ctx.stroke();

  // Penalty spot + foreshortened D-arc
  ctx.fillStyle = tokenWithAlpha(tokens.white, 0.85);
  ctx.beginPath();
  ctx.arc(centerX, lineTopY + Math.round(penH * 0.7), 4.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(centerX - lineTopW * 0.11, lineTopY + penH);
  ctx.quadraticCurveTo(
    centerX,
    lineTopY + penH + Math.round(pitchH * 0.062),
    centerX + lineTopW * 0.11,
    lineTopY + penH
  );
  ctx.stroke();

  // Corner arcs
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(lineTopLeftX + 18, lineTopY);
  ctx.quadraticCurveTo(lineTopLeftX + 15, lineTopY + 17, lineTopLeftX - 2, lineTopY + 18);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(lineTopRightX - 18, lineTopY);
  ctx.quadraticCurveTo(lineTopRightX - 15, lineTopY + 17, lineTopRightX + 2, lineTopY + 18);
  ctx.stroke();

  // Halfway line & perspective center circle
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(lineBottomLeftX, pitch.halfwayY);
  ctx.lineTo(lineBottomRightX, pitch.halfwayY);
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(
    centerX,
    pitch.halfwayY,
    Math.round(pitchW * 0.138),
    Math.round(pitchH * 0.068),
    0,
    0,
    Math.PI * 2
  );
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(centerX, pitch.halfwayY, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 4. Fixed DoctorFPL Stadium LED Ad Boards flanking the goal on the goal-line
  const drawFixedLedBoard = (
    rect: { x: number; y: number; width: number; height: number },
    side: "left" | "right"
  ) => {
    const bevel = 12;
    ctx.save();
    ctx.shadowColor = tokenWithAlpha(tokens.navyDeep, 0.35);
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 4;

    ctx.beginPath();
    if (side === "left") {
      ctx.moveTo(rect.x + bevel, rect.y);
      ctx.lineTo(rect.x + rect.width - 4, rect.y);
      ctx.quadraticCurveTo(rect.x + rect.width, rect.y, rect.x + rect.width, rect.y + 4);
      ctx.lineTo(rect.x + rect.width, rect.y + rect.height);
      ctx.lineTo(rect.x, rect.y + rect.height);
      ctx.lineTo(rect.x + bevel - 6, rect.y + 6);
      ctx.quadraticCurveTo(rect.x + bevel - 4, rect.y, rect.x + bevel, rect.y);
    } else {
      ctx.moveTo(rect.x + 4, rect.y);
      ctx.lineTo(rect.x + rect.width - bevel, rect.y);
      ctx.quadraticCurveTo(rect.x + rect.width - bevel + 4, rect.y, rect.x + rect.width - bevel + 6, rect.y + 6);
      ctx.lineTo(rect.x + rect.width, rect.y + rect.height);
      ctx.lineTo(rect.x, rect.y + rect.height);
      ctx.lineTo(rect.x, rect.y + 4);
      ctx.quadraticCurveTo(rect.x, rect.y, rect.x + 4, rect.y);
    }
    ctx.closePath();

    const boardGrad = ctx.createLinearGradient(
      rect.x,
      rect.y,
      rect.x + rect.width,
      rect.y + rect.height
    );
    boardGrad.addColorStop(0, tokens.navyDeep);
    boardGrad.addColorStop(0.55, tokens.navy);
    boardGrad.addColorStop(1, tokens.navyLight);
    ctx.fillStyle = boardGrad;
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.clip();

    // Luminous top Electric Pitch Mint LED rail
    const railGrad = ctx.createLinearGradient(rect.x, rect.y, rect.x + rect.width, rect.y);
    railGrad.addColorStop(0, tokens.pitch);
    railGrad.addColorStop(0.5, tokens.skyBright);
    railGrad.addColorStop(1, tokens.pitch);
    ctx.fillStyle = railGrad;
    ctx.fillRect(rect.x, rect.y, rect.width, 4);

    // Subtle diagonal broadcast sheen stripe inside LED hoarding
    ctx.fillStyle = tokenWithAlpha(tokens.white, 0.06);
    ctx.beginPath();
    ctx.moveTo(rect.x + rect.width * 0.14, rect.y);
    ctx.lineTo(rect.x + rect.width * 0.34, rect.y);
    ctx.lineTo(rect.x + rect.width * 0.22, rect.y + rect.height);
    ctx.lineTo(rect.x + rect.width * 0.02, rect.y + rect.height);
    ctx.closePath();
    ctx.fill();

    // Centered Bigger & Bolder Brand Content (Left = Lion + DOCTOR FPL, Right = Lion + doctorfpl.com)
    const midY = rect.y + rect.height * 0.54;
    const markH = Math.round(rect.height * (side === "left" ? 0.68 : 0.66));
    const estMarkW = markH * (224 / 248);
    const gap = Math.round(rect.height * 0.24);

    ctx.direction = "ltr";
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";

    if (side === "left") {
      const fSize = Math.round(rect.height * 0.62);
      ctx.font = fontSpec(900, fSize, latinHeadingFont);
      // i18n-exempt: brand wordmark
      const wordDoctor = "DOCTOR";
      // i18n-exempt: brand acronym
      const wordFpl = "FPL";
      const sp = Math.round(fSize * 0.22);
      const wDoctor = ctx.measureText(wordDoctor).width;
      const wFpl = ctx.measureText(wordFpl).width;
      const totalW = estMarkW + gap + wDoctor + sp + wFpl;
      const startX = rect.x + (rect.width - totalW) / 2;

      const drawnW = drawLionMark(
        ctx,
        startX,
        midY - markH / 2,
        markH,
        tokens.pitch,
        tokens.white
      );
      ctx.fillStyle = tokens.white;
      ctx.fillText(wordDoctor, startX + drawnW + gap, midY + 1);
      ctx.fillStyle = tokens.pitch;
      ctx.fillText(wordFpl, startX + drawnW + gap + wDoctor + sp, midY + 1);
    } else {
      const fSize = Math.round(rect.height * 0.52);
      ctx.font = fontSpec(900, fSize, latinFont);
      // i18n-exempt: official DoctorFPL domain
      const domain = "doctorfpl.com";
      const domainW = ctx.measureText(domain).width;
      const totalW = estMarkW + gap + domainW;
      const startX = rect.x + (rect.width - totalW) / 2;

      const drawnW = drawLionMark(
        ctx,
        startX,
        midY - markH / 2,
        markH,
        tokens.pitch,
        tokens.white
      );
      ctx.fillStyle = tokens.white;
      ctx.fillText(domain, startX + drawnW + gap, midY + 1);
    }

    ctx.restore();

    // Subtle crisp perimeter stroke
    ctx.save();
    ctx.strokeStyle = tokenWithAlpha(tokens.white, 0.28);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    if (side === "left") {
      ctx.moveTo(rect.x + bevel, rect.y);
      ctx.lineTo(rect.x + rect.width - 4, rect.y);
      ctx.lineTo(rect.x + rect.width, rect.y + rect.height);
      ctx.lineTo(rect.x, rect.y + rect.height);
      ctx.closePath();
    } else {
      ctx.moveTo(rect.x, rect.y);
      ctx.lineTo(rect.x + rect.width - bevel, rect.y);
      ctx.lineTo(rect.x + rect.width, rect.y + rect.height);
      ctx.lineTo(rect.x, rect.y + rect.height);
      ctx.closePath();
    }
    ctx.stroke();
    ctx.restore();
  };

  drawFixedLedBoard(pitch.adLeft, "left");
  drawFixedLedBoard(pitch.adRight, "right");

  // 5. Broadcast 3D Box Stadium Goal (Depth Walls + Stanchions + Fine Mesh + Tubular Crossbar)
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

  // Goal-line ground shadow
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(
    (frontLeftX + frontRightX) / 2,
    frontBotY + 2,
    g.width * 0.48,
    5,
    0,
    0,
    Math.PI * 2
  );
  ctx.fillStyle = tokenWithAlpha(tokens.navyDeep, 0.26);
  ctx.fill();
  ctx.restore();

  // Deep interior box gradient
  ctx.save();
  ctx.beginPath();
  ctx.rect(frontLeftX, frontTopY, frontRightX - frontLeftX, frontBotY - frontTopY);
  const gGrad = ctx.createLinearGradient(0, frontTopY, 0, frontBotY);
  gGrad.addColorStop(0, tokenWithAlpha(tokens.navyDeep, 0.88));
  gGrad.addColorStop(0.72, tokenWithAlpha(tokens.navy, 0.72));
  gGrad.addColorStop(1, tokenWithAlpha(tokens.turfB, 0.62));
  ctx.fillStyle = gGrad;
  ctx.fill();

  // Interior turf floor trapezoid
  ctx.beginPath();
  ctx.moveTo(backLeftX, backBotY);
  ctx.lineTo(backRightX, backBotY);
  ctx.lineTo(frontRightX, frontBotY);
  ctx.lineTo(frontLeftX, frontBotY);
  ctx.closePath();
  ctx.fillStyle = tokenWithAlpha(tokens.turfB, 0.55);
  ctx.fill();

  // Angled side depth wall shading
  const fillQuad = (
    p1: [number, number],
    p2: [number, number],
    p3: [number, number],
    p4: [number, number],
    fill: string
  ) => {
    ctx.beginPath();
    ctx.moveTo(p1[0], p1[1]);
    ctx.lineTo(p2[0], p2[1]);
    ctx.lineTo(p3[0], p3[1]);
    ctx.lineTo(p4[0], p4[1]);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  };

  fillQuad(
    [frontLeftX, frontTopY],
    [backLeftX, backTopY],
    [backLeftX, backBotY],
    [frontLeftX, frontBotY],
    tokenWithAlpha(tokens.navyDeep, 0.34)
  );
  fillQuad(
    [frontRightX, frontTopY],
    [backRightX, backTopY],
    [backRightX, backBotY],
    [frontRightX, frontBotY],
    tokenWithAlpha(tokens.navyDeep, 0.34)
  );

  // Fine diamond mesh across back & side walls
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(frontLeftX, frontTopY);
  ctx.lineTo(backLeftX, backTopY);
  ctx.lineTo(backRightX, backTopY);
  ctx.lineTo(frontRightX, frontTopY);
  ctx.lineTo(frontRightX, frontBotY);
  ctx.lineTo(backRightX, backBotY);
  ctx.lineTo(backLeftX, backBotY);
  ctx.lineTo(frontLeftX, frontBotY);
  ctx.closePath();
  ctx.clip();

  ctx.strokeStyle = tokenWithAlpha(tokens.white, 0.34);
  ctx.lineWidth = 0.95;
  const meshStep = 9;
  for (let d = -g.height * 2; d <= g.width + g.height * 2; d += meshStep) {
    ctx.beginPath();
    ctx.moveTo(frontLeftX + d, frontTopY);
    ctx.lineTo(frontLeftX + d + g.height, frontBotY);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(frontLeftX + d, frontBotY);
    ctx.lineTo(frontLeftX + d + g.height, frontTopY);
    ctx.stroke();
  }
  ctx.restore();

  // Floodlit top roof net
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(frontLeftX, frontTopY);
  ctx.lineTo(frontRightX, frontTopY);
  ctx.lineTo(backRightX, backTopY);
  ctx.lineTo(backLeftX, backTopY);
  ctx.closePath();
  ctx.fillStyle = tokenWithAlpha(tokens.white, 0.1);
  ctx.fill();
  ctx.clip();

  ctx.strokeStyle = tokenWithAlpha(tokens.white, 0.44);
  ctx.lineWidth = 0.9;
  for (let rx = frontLeftX; rx <= frontRightX; rx += 10) {
    ctx.beginPath();
    ctx.moveTo(rx, frontTopY);
    ctx.lineTo(rx, backTopY);
    ctx.stroke();
  }
  for (let ry = frontTopY; ry <= backTopY; ry += 7) {
    ctx.beginPath();
    ctx.moveTo(frontLeftX, ry);
    ctx.lineTo(frontRightX, ry);
    ctx.stroke();
  }
  ctx.restore();

  // Rear internal steel stanchion frame
  ctx.strokeStyle = tokenWithAlpha(tokens.white, 0.55);
  ctx.lineWidth = 1.8;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(backLeftX, backBotY);
  ctx.lineTo(backLeftX, backTopY);
  ctx.lineTo(backRightX, backTopY);
  ctx.lineTo(backRightX, backBotY);
  ctx.moveTo(frontLeftX, frontTopY);
  ctx.lineTo(backLeftX, backTopY);
  ctx.moveTo(frontRightX, frontTopY);
  ctx.lineTo(backRightX, backTopY);
  ctx.moveTo(frontLeftX, frontBotY);
  ctx.lineTo(backLeftX, backBotY);
  ctx.moveTo(frontRightX, frontBotY);
  ctx.lineTo(backRightX, backBotY);
  ctx.stroke();

  ctx.strokeStyle = tokenWithAlpha(tokens.white, 0.4);
  ctx.beginPath();
  ctx.moveTo(backLeftX, backBotY);
  ctx.lineTo(backRightX, backBotY);
  ctx.stroke();
  ctx.restore();

  // 3D Tubular Front Goalposts & Crossbar
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(frontLeftX, frontBotY);
  ctx.lineTo(frontLeftX, frontTopY);
  ctx.lineTo(frontRightX, frontTopY);
  ctx.lineTo(frontRightX, frontBotY);

  ctx.strokeStyle = tokenWithAlpha(tokens.navyDeep, 0.45);
  ctx.lineWidth = 8.5;
  ctx.stroke();

  ctx.strokeStyle = tokens.slate200;
  ctx.lineWidth = 5.8;
  ctx.stroke();

  ctx.strokeStyle = tokens.white;
  ctx.lineWidth = 3.6;
  ctx.stroke();
  ctx.restore();

  // 6. Optional Frosted Stadium Bench Dugout Tray
  if (pitch.benchTray) {
    const bt = pitch.benchTray;
    ctx.save();
    drawRoundedRect(ctx, bt.x, bt.y, bt.width, bt.height, 20);
    const trayGrad = ctx.createLinearGradient(bt.x, bt.y, bt.x, bt.y + bt.height);
    trayGrad.addColorStop(0, tokenWithAlpha(tokens.navyDeep, 0.46));
    trayGrad.addColorStop(1, tokenWithAlpha(tokens.navyDeep, 0.66));
    ctx.fillStyle = trayGrad;
    ctx.fill();

    ctx.strokeStyle = tokenWithAlpha(tokens.white, 0.28);
    ctx.lineWidth = 2;
    ctx.stroke();

    // Embedded Dugout "BENCH" / "الدكة" pill on top edge
    const pillH = 26;
    ctx.font = fontSpec(800, 14, bodyFont);
    ctx.direction = isAr ? "rtl" : "ltr";
    const textW = ctx.measureText(benchLabel).width;
    const pillW = Math.round(textW + 26);
    const pillX = isAr ? bt.x + bt.width - pillW - 18 : bt.x + 18;
    const pillY = bt.y - Math.round(pillH * 0.5);

    drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 13);
    ctx.fillStyle = tokens.pitch;
    ctx.fill();
    ctx.strokeStyle = tokenWithAlpha(tokens.navyDeep, 0.28);
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = tokens.navyDeep;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(benchLabel, pillX + pillW / 2, pillY + pillH / 2 + 1);
    ctx.restore();
  }
}

/**
 * Draws the sleek unified Frosted-Glass Broadcast Header Strip above the pitch.
 */
function drawTeamRevealHeader(params: {
  ctx: CanvasRenderingContext2D;
  rect: { x: number; y: number; width: number; height: number };
  state: StudioTeamRevealState;
  squadCostTenths: number;
  bankTenths: number;
  isLightBg: boolean;
  tokens: ResolvedStudioTokens;
  bodyFont: string;
  headingFont: string;
  latinFont: string;
}) {
  const {
    ctx,
    rect,
    state,
    squadCostTenths,
    bankTenths,
    isLightBg,
    tokens,
    bodyFont,
    headingFont,
    latinFont,
  } = params;
  const dictionary = getDictionary(state.graphicLocale);
  const copy = dictionary.studio;
  const isAr = state.graphicLocale === "ar";
  const r = Math.round(rect.height * 0.28);

  ctx.save();
  drawRoundedRect(ctx, rect.x, rect.y, rect.width, rect.height, r);
  ctx.fillStyle = isLightBg
    ? tokenWithAlpha(tokens.navyDeep, 0.92)
    : tokenWithAlpha(tokens.navyDeep, 0.72);
  ctx.fill();
  ctx.strokeStyle = isLightBg
    ? tokenWithAlpha(tokens.navyDeep, 0.2)
    : tokenWithAlpha(tokens.white, 0.25);
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();

  const padX = Math.round(rect.height * 0.28);
  const centerY = rect.y + rect.height / 2;

  // Build stat chips on end side
  const chips: { label: string; value: string }[] = [];
  if (state.showTeamValue) {
    chips.push({
      label: copy.trTeamValueShort,
      value: `£${(squadCostTenths / 10).toFixed(1)}m`,
    });
  }
  if (state.showBank) {
    chips.push({
      label: copy.trBankShort,
      value: `£${(bankTenths / 10).toFixed(1)}m`,
    });
  }

  // Reserve end-side width for stat chips
  const chipH = Math.round(rect.height * 0.72);
  const chipGap = 10;
  const chipWidths: number[] = [];
  ctx.save();
  for (const ch of chips) {
    ctx.font = fontSpec(800, Math.round(chipH * 0.4), latinFont);
    const valW = ctx.measureText(ch.value).width;
    ctx.font = fontSpec(700, Math.round(chipH * 0.24), bodyFont);
    const lblW = ctx.measureText(ch.label).width;
    chipWidths.push(Math.max(92, Math.round(Math.max(valW, lblW) + 28)));
  }
  ctx.restore();

  const totalChipsW =
    chipWidths.reduce((sum, w) => sum + w, 0) +
    Math.max(0, chips.length - 1) * chipGap;

  // Build ordered start-side items (`GW?` -> `Chip?` -> `Title?`)
  const gwPillH = Math.round(rect.height * 0.56);
  const gap = 12;
  const trimmedTitle = state.titleText.trim();
  const hasStartItems =
    state.showGwBadge || state.activeChip !== "none" || trimmedTitle.length > 0;

  // Draw stat chips (centered if no start items exist!)
  if (chips.length > 0) {
    let cursorX = !hasStartItems
      ? Math.round(rect.x + (rect.width - totalChipsW) / 2)
      : isAr
        ? rect.x + padX
        : rect.x + rect.width - padX - totalChipsW;
    const chipY = Math.round(centerY - chipH / 2);

    for (let i = 0; i < chips.length; i++) {
      const ch = chips[i];
      const cw = chipWidths[i];
      ctx.save();
      drawRoundedRect(ctx, cursorX, chipY, cw, chipH, Math.round(chipH * 0.24));
      ctx.fillStyle = tokenWithAlpha(tokens.white, 0.12);
      ctx.fill();
      ctx.strokeStyle = tokenWithAlpha(tokens.white, 0.2);
      ctx.lineWidth = 1.4;
      ctx.stroke();

      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.direction = isAr ? "rtl" : "ltr";
      ctx.font = fontSpec(700, Math.round(chipH * 0.24), bodyFont);
      ctx.fillStyle = tokenWithAlpha(tokens.white, 0.78);
      ctx.fillText(ch.label, cursorX + cw / 2, chipY + Math.round(chipH * 0.28));

      ctx.direction = "ltr";
      ctx.font = fontSpec(900, Math.round(chipH * 0.39), latinFont);
      ctx.fillStyle = tokens.white;
      ctx.fillText(ch.value, cursorX + cw / 2, chipY + Math.round(chipH * 0.69));
      ctx.restore();

      cursorX += cw + chipGap;
    }
  }

  if (!hasStartItems) return;

  ctx.save();
  const availStartW =
    rect.width - padX * 2 - (totalChipsW > 0 ? totalChipsW + 18 : 0);

  const gwLabel = copy.gwBadge.replace("{gw}", String(state.gameweekNumber));
  let gwW = 0;
  if (state.showGwBadge) {
    ctx.font = fontSpec(900, Math.round(gwPillH * 0.5), bodyFont);
    ctx.direction = isAr ? "rtl" : "ltr";
    gwW = Math.max(76, Math.round(ctx.measureText(gwLabel).width + 26));
  }

  let activeChipW = 0;
  const activeChipLabel = state.activeChip !== "none" ? state.activeChip : "";
  if (activeChipLabel) {
    ctx.font = fontSpec(900, Math.round(gwPillH * 0.48), latinFont);
    activeChipW = Math.max(
      54,
      Math.round(ctx.measureText(activeChipLabel).width + 22)
    );
  }

  const fixedPillsW =
    gwW +
    activeChipW +
    (gwW > 0 && activeChipW > 0 ? gap : 0);
  const titleFontSize = Math.round(
    rect.height * (chips.length > 0 ? 0.41 : 0.44)
  );

  let titleW = 0;
  let fittedTitle = "";
  if (trimmedTitle.length > 0) {
    ctx.direction = isAr ? "rtl" : "ltr";
    ctx.font = fontSpec(800, titleFontSize, headingFont);
    const maxTitleW = Math.max(
      90,
      availStartW - fixedPillsW - (fixedPillsW > 0 ? gap : 0)
    );
    fittedTitle = fitCanvasText(ctx, trimmedTitle, maxTitleW);
    titleW = Math.min(maxTitleW, Math.ceil(ctx.measureText(fittedTitle).width));
  }

  type StartToken = { kind: "gw" | "chip" | "title"; width: number };
  const startTokens: StartToken[] = [];
  if (gwW > 0) startTokens.push({ kind: "gw", width: gwW });
  if (activeChipW > 0) startTokens.push({ kind: "chip", width: activeChipW });
  if (titleW > 0) startTokens.push({ kind: "title", width: titleW });

  const totalStartW =
    startTokens.reduce((sum, t) => sum + t.width, 0) +
    Math.max(0, startTokens.length - 1) * gap;

  // Center the cluster when no Value/Bank chips exist; align to inline-start otherwise
  const visualOrder = isAr ? [...startTokens].reverse() : startTokens;
  let cursorX =
    chips.length === 0
      ? Math.round(rect.x + (rect.width - totalStartW) / 2)
      : isAr
        ? Math.round(rect.x + rect.width - padX - totalStartW)
        : rect.x + padX;

  for (const item of visualOrder) {
    if (item.kind === "gw") {
      drawRoundedRect(
        ctx,
        cursorX,
        centerY - gwPillH / 2,
        item.width,
        gwPillH,
        gwPillH / 2
      );
      ctx.fillStyle = tokens.pitch;
      ctx.fill();
      ctx.direction = isAr ? "rtl" : "ltr";
      ctx.fillStyle = tokens.navyDeep;
      ctx.font = fontSpec(900, Math.round(gwPillH * 0.5), bodyFont);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(gwLabel, cursorX + item.width / 2, centerY + 1);
    } else if (item.kind === "chip") {
      drawRoundedRect(
        ctx,
        cursorX,
        centerY - gwPillH / 2,
        item.width,
        gwPillH,
        gwPillH / 2
      );
      ctx.fillStyle = tokens.gold;
      ctx.fill();
      ctx.direction = "ltr";
      ctx.fillStyle = tokens.navyDeep;
      ctx.font = fontSpec(900, Math.round(gwPillH * 0.48), latinFont);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(activeChipLabel, cursorX + item.width / 2, centerY + 1);
    } else {
      ctx.direction = isAr ? "rtl" : "ltr";
      ctx.fillStyle = tokens.white;
      ctx.font = fontSpec(800, titleFontSize, headingFont);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(fittedTitle, cursorX + item.width / 2, centerY + 1);
    }
    cursorX += item.width + gap;
  }

  ctx.restore();
}

/**
 * Draws a single frosted-glass Team Reveal player card (or sleek empty `+ POS`
 * slot) matching Doctor Studio's Player Card aesthetic 1:1.
 */
function drawTeamPitchCard(params: {
  ctx: CanvasRenderingContext2D;
  rect: TeamCardRect;
  slot: TeamRevealSlot;
  player: StudioPlayerItem | undefined;
  visual: LoadedTeamVisual | undefined;
  badgeImg: HTMLImageElement | null;
  state: StudioTeamRevealState;
  tokens: ResolvedStudioTokens;
  bodyFont: string;
  latinFont: string;
}) {
  const {
    ctx,
    rect,
    slot,
    player,
    visual,
    badgeImg,
    state,
    tokens,
    bodyFont,
    latinFont,
  } = params;
  const dictionary = getDictionary(state.graphicLocale);
  const isAr = state.graphicLocale === "ar";
  const r = rect.radius;

  // Subtle bench slot tag above bench cards (`GKP`, `1`, `2`, `3`)
  if (slot.zone === "bench") {
    const tag =
      slot.rowIndex === 0
        ? positionBadgeShort(1, state.graphicLocale, dictionary)
        : String(slot.rowIndex);
    ctx.save();
    ctx.direction = isAr ? "rtl" : "ltr";
    ctx.font = fontSpec(800, 12, isAr ? bodyFont : latinFont);
    ctx.fillStyle = tokenWithAlpha(tokens.white, 0.78);
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillText(tag, rect.x + rect.width / 2, rect.y - 5);
    ctx.restore();
  }

  // Empty placeholder slot
  if (!player) {
    ctx.save();
    drawRoundedRect(ctx, rect.x, rect.y, rect.width, rect.height, r);
    ctx.fillStyle = tokenWithAlpha(tokens.navyDeep, 0.24);
    ctx.fill();
    ctx.setLineDash([7, 5]);
    ctx.strokeStyle = tokenWithAlpha(tokens.white, 0.45);
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.setLineDash([]);

    const posText = positionBadgeShort(
      slot.expectedPos,
      state.graphicLocale,
      dictionary
    );
    ctx.fillStyle = tokenWithAlpha(tokens.white, 0.8);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = fontSpec(800, Math.round(rect.width * 0.145), bodyFont);
    ctx.fillText(
      `+ ${posText}`,
      rect.x + rect.width / 2,
      rect.y + rect.height / 2
    );
    ctx.restore();
    return;
  }

  // Outer-only evenodd card shadow (keeps frosted glass body crystal clear)
  ctx.save();
  ctx.beginPath();
  ctx.rect(rect.x - 40, rect.y - 40, rect.width + 80, rect.height + 80);
  ctx.roundRect(rect.x, rect.y, rect.width, rect.height, r);
  ctx.clip("evenodd");
  ctx.shadowColor = tokenWithAlpha(tokens.navyDeep, 0.36);
  ctx.shadowBlur = 22;
  ctx.shadowOffsetY = 9;
  drawRoundedRect(ctx, rect.x, rect.y, rect.width, rect.height, r);
  ctx.fillStyle = tokens.navyDeep;
  ctx.fill();
  ctx.restore();

  // Frosted Glass Upper Portrait Body
  ctx.save();
  drawRoundedRect(ctx, rect.x, rect.y, rect.width, rect.height, r);
  const glassGrad = ctx.createLinearGradient(
    rect.x,
    rect.y,
    rect.x,
    rect.y + rect.photoHeight
  );
  glassGrad.addColorStop(0, tokenWithAlpha(tokens.white, 0.26));
  glassGrad.addColorStop(1, tokenWithAlpha(tokens.white, 0.1));
  ctx.fillStyle = glassGrad;
  ctx.fill();
  ctx.strokeStyle = tokenWithAlpha(tokens.white, 0.36);
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.restore();

  // Player Cutout or 3D Kit framed cleanly inside the clipped upper portrait window
  if (visual?.img) {
    ctx.save();
    drawRoundedRect(
      ctx,
      rect.x,
      rect.y,
      rect.width,
      rect.photoHeight,
      [r, r, 0, 0]
    );
    ctx.clip();

    const img = visual.img;
    const natRatio = img.naturalWidth / Math.max(1, img.naturalHeight);
    let drawW: number;
    let drawH: number;
    let drawY: number;

    if (visual.kind === "kit") {
      drawH = Math.round(rect.photoHeight * 0.84);
      drawW = Math.round(drawH * natRatio);
      if (drawW > rect.width * 0.84) {
        drawW = Math.round(rect.width * 0.84);
        drawH = Math.round(drawW / natRatio);
      }
      drawY = rect.y + Math.round((rect.photoHeight - drawH) / 2);
    } else {
      drawH = Math.round(rect.photoHeight * 1.16);
      drawW = Math.round(drawH * natRatio);
      // Anchor top cleanly with 2% headroom so hair/heads NEVER clip; crop extra 18% below at nameplate
      drawY = rect.y + Math.round(rect.photoHeight * 0.02);
    }

    const drawX = Math.round(rect.x + (rect.width - drawW) / 2);
    ctx.shadowColor = tokenWithAlpha(tokens.navyDeep, 0.28);
    ctx.shadowBlur = 12;
    ctx.shadowOffsetY = 4;
    ctx.drawImage(img, drawX, drawY, drawW, drawH);
    ctx.restore();
  }

  // Optional Club Crest in top-start corner (shifted slightly if captaincy active)
  const cornerPad = Math.max(5, Math.round(rect.width * 0.045));
  const capSize = Math.max(22, Math.round(rect.width * 0.195));
  const availability = resolveTeamSlotAvailability(
    slot,
    player,
    state.showAvailabilityFlags
  );

  if (state.showClubBadge && badgeImg) {
    const crestSize = Math.max(20, Math.round(rect.width * 0.175));
    const crestX =
      slot.captainBadge !== "none"
        ? rect.x + cornerPad
        : rect.x + cornerPad;
    const crestY =
      slot.captainBadge !== "none"
        ? rect.y + cornerPad + capSize + 4
        : rect.y + cornerPad;
    ctx.save();
    ctx.shadowColor = tokenWithAlpha(tokens.navyDeep, 0.35);
    ctx.shadowBlur = 6;
    ctx.drawImage(badgeImg, crestX, crestY, crestSize, crestSize);
    ctx.restore();
  }

  // Captaincy Armband Badge (`C` | `V` | `TC`)
  if (slot.captainBadge !== "none") {
    const cx = rect.x + cornerPad + capSize / 2;
    const cy = rect.y + cornerPad + capSize / 2;
    const isTc = slot.captainBadge === "TC";
    const isV = slot.captainBadge === "V";

    ctx.save();
    ctx.shadowColor = tokenWithAlpha(tokens.navyDeep, 0.35);
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, capSize / 2, 0, Math.PI * 2);
    ctx.fillStyle = isTc
      ? tokens.gold
      : isV
        ? tokens.white
        : tokens.pitch;
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.strokeStyle = isV ? tokens.navyDeep : tokenWithAlpha(tokens.navyDeep, 0.32);
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.direction = "ltr";
    ctx.fillStyle = tokens.navyDeep;
    ctx.font = fontSpec(
      900,
      Math.round(capSize * (isTc ? 0.45 : 0.54)),
      latinFont
    );
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(slot.captainBadge, cx, cy + 1);
    ctx.restore();
  }

  // Yellow (Doubtful) / Red (Injured) Availability Warning Triangle `!`
  if (availability !== "none") {
    const triSize = Math.max(22, Math.round(rect.width * 0.2));
    drawAvailabilityTriangleBadge(
      ctx,
      rect.x + rect.width - cornerPad - triSize,
      rect.y + cornerPad,
      triSize,
      availability,
      tokens
    );
  }

  // Bottom Bands: Nameplate + Optional Sub-strip
  const nameY = rect.y + rect.photoHeight;
  const sublineY = nameY + rect.nameBarHeight;
  const subline = formatTeamCardSubline(
    slot,
    player,
    state.sublineMetric,
    state.graphicLocale,
    dictionary
  );
  const showSub = rect.sublineHeight > 0 && subline.text.length > 0;

  let nameBg = tokens.navyDeep;
  let nameInk = tokens.white;
  let accentBg = tokens.pitch;

  if (state.cardTheme === "doctor_mint") {
    nameBg = tokens.pitch;
    nameInk = tokens.navyDeep;
    accentBg = tokens.navyDeep;
  } else if (state.cardTheme === "club_identity") {
    nameBg = resolveClubPrimaryColor(player.team.shortName, tokens);
    nameInk = tokens.white;
    accentBg = tokens.white;
  }

  // Availability flag flips nameplate fill/contrast identically to Player Card
  if (availability === "doubtful") {
    nameBg = tokens.fplWarnYellow;
    nameInk = tokens.navyDeep;
    accentBg = tokens.navyDeep;
  } else if (availability === "injured") {
    nameBg = tokens.danger;
    nameInk = tokens.white;
    accentBg = tokens.white;
  }

  // Nameplate bar
  ctx.save();
  drawRoundedRect(
    ctx,
    rect.x,
    nameY,
    rect.width,
    rect.nameBarHeight,
    showSub ? [0, 0, 0, 0] : [0, 0, r, r]
  );
  ctx.fillStyle = nameBg;
  ctx.fill();
  ctx.clip();

  // Crisp top accent hairline
  ctx.fillStyle = accentBg;
  ctx.fillRect(rect.x, nameY, rect.width, 3);

  const displayName =
    slot.customName && slot.customName.trim().length > 0
      ? slot.customName.trim()
      : resolveStudioPlayerName(player, state.graphicLocale);

  ctx.fillStyle = nameInk;
  ctx.direction = isAr ? "rtl" : "ltr";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  drawShrinkToFitText(
    ctx,
    displayName,
    rect.x + rect.width / 2,
    nameY + rect.nameBarHeight / 2 + 1.5,
    rect.width - 12,
    Math.round(rect.nameBarHeight * 0.56),
    Math.round(rect.nameBarHeight * 0.36),
    800,
    bodyFont
  );
  ctx.restore();

  // Optional Single-Line Sub-strip (FDR-colored for next_fixture, crisp white for stats)
  if (showSub) {
    const fdrColors =
      subline.fdrDifficulty !== null
        ? resolveFdrColors(subline.fdrDifficulty, tokens)
        : null;
    const stripBg = fdrColors ? fdrColors.bg : tokens.white;
    const stripInk = fdrColors ? fdrColors.ink : tokens.navyDeep;

    ctx.save();
    drawRoundedRect(
      ctx,
      rect.x,
      sublineY,
      rect.width,
      rect.sublineHeight,
      [0, 0, r, r]
    );
    ctx.fillStyle = stripBg;
    ctx.fill();

    ctx.direction = "ltr";
    ctx.fillStyle = stripInk;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    drawShrinkToFitText(
      ctx,
      subline.text,
      rect.x + rect.width / 2,
      sublineY + rect.sublineHeight / 2 + 1,
      rect.width - 10,
      Math.round(rect.sublineHeight * 0.56),
      Math.round(rect.sublineHeight * 0.36),
      900,
      subline.fdrDifficulty !== null ? latinFont : bodyFont
    );
    ctx.restore();
  }
}

/**
 * Pure zero-dependency 2x Retina HTML5 `<canvas>` exporter for Doctor Studio
 * Tool #2: Team Reveal. Renders 1:1 with `StudioTeamStage`.
 */
export async function exportTeamRevealGraphic(params: {
  state: StudioTeamRevealState;
  playerMap: Map<number, StudioPlayerItem>;
}): Promise<StudioExportResult> {
  const { state, playerMap } = params;

  if (typeof document !== "undefined" && document.fonts?.ready) {
    await document.fonts.ready;
  }

  const tokens = readStudioTokens();
  const dictionary = getDictionary(state.graphicLocale);
  const isAr = state.graphicLocale === "ar";
  const bodyFont = isAr
    ? "'IBM Plex Sans Arabic', system-ui, sans-serif"
    : "'Plus Jakarta Sans', system-ui, sans-serif";
  const headingFont = isAr
    ? "'IBM Plex Sans Arabic', system-ui, sans-serif"
    : "'Barlow Condensed', 'Plus Jakarta Sans', system-ui, sans-serif";
  const latinFont = "'Plus Jakarta Sans', system-ui, sans-serif";

  const hasSubline =
    state.sublineMetric !== "none" ||
    state.slots.some(
      (s) => s.customSubtext && s.customSubtext.trim().length > 0
    );

  const hasVisibleHeaderItems =
    state.showGwBadge ||
    state.titleText.trim().length > 0 ||
    state.activeChip !== "none" ||
    state.showTeamValue ||
    state.showBank;

  const layout = computeTeamRevealLayout({
    format: state.format,
    formation: state.formation,
    showBench: state.showBench,
    hasHeader: state.showHeader && hasVisibleHeaderItems,
    hasSubline,
  });

  const visibleSlots = state.showBench
    ? state.slots
    : state.slots.filter((s) => s.zone === "starter");

  const [customBgImg, loadedSlots] = await Promise.all([
    state.backgroundId === "custom" && state.customBgUrl
      ? loadImage(state.customBgUrl, false)
      : Promise.resolve(null),
    Promise.all(
      visibleSlots.map(async (slot) => {
        const player =
          slot.playerId !== null ? playerMap.get(slot.playerId) : undefined;
        if (!player) {
          return {
            uid: slot.uid,
            visual: undefined as LoadedTeamVisual | undefined,
            badgeImg: null as HTMLImageElement | null,
          };
        }
        const [visual, badgeImg] = await Promise.all([
          loadTeamSlotVisual({
            slot,
            player,
            globalVisualMode: state.visualMode,
          }),
          state.showClubBadge
            ? loadTeamBadgeImg(player.team.code)
            : Promise.resolve(null),
        ]);
        return { uid: slot.uid, visual, badgeImg };
      })
    ),
  ]);

  const assetByUid = new Map(loadedSlots.map((item) => [item.uid, item]));
  const summary = computeTeamRevealSummary(state, playerMap);

  const dpr = 2;
  const canvas = document.createElement("canvas");
  canvas.width = layout.canvasWidth * dpr;
  canvas.height = layout.canvasHeight * dpr;
  const ctx = canvas.getContext("2d");
  // i18n-exempt: internal runtime error
  if (!ctx) throw new Error("Canvas 2D context unavailable");
  ctx.scale(dpr, dpr);

  // 1. Shared 30 Studio Canvas Backgrounds (or Custom Upload)
  drawStudioBackground(
    ctx,
    layout.canvasWidth,
    layout.canvasHeight,
    state.backgroundId,
    tokens,
    customBgImg
  );

  // 2. Optional Sleek Broadcast Header Strip
  const isLightBg = isLightStudioBackground(state.backgroundId);
  if (layout.headerRect) {
    drawTeamRevealHeader({
      ctx,
      rect: layout.headerRect,
      state,
      squadCostTenths: summary.squadCostTenths,
      bankTenths: summary.bankTenths,
      isLightBg,
      tokens,
      bodyFont,
      headingFont,
      latinFont,
    });
  }

  // 3. DoctorFPL 3D Stadium Pitch + Broadcast 3D Box Goal + Fixed Enlarged LED Boards
  const latinHeadingFont =
    "'Barlow Condensed', 'Plus Jakarta Sans', system-ui, sans-serif";
  drawDoctorStadiumPitch({
    ctx,
    pitch: layout.pitch,
    tokens,
    latinFont,
    latinHeadingFont,
    bodyFont,
    benchLabel: dictionary.studio.trBenchLabel,
    isAr,
  });

  // 4. All Starter & Bench Player Cards
  const allRects = [...layout.starterCards, ...layout.benchCards];
  for (const rect of allRects) {
    const slot = visibleSlots.find((s) => s.uid === rect.uid);
    if (!slot) continue;
    const player =
      slot.playerId !== null ? playerMap.get(slot.playerId) : undefined;
    const asset = assetByUid.get(slot.uid);
    drawTeamPitchCard({
      ctx,
      rect,
      slot,
      player,
      visual: asset?.visual,
      badgeImg: asset?.badgeImg ?? null,
      state,
      tokens,
      bodyFont,
      latinFont,
    });
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      // i18n-exempt: internal runtime error
      (b) => (b ? resolve(b) : reject(new Error("PNG encoding failed"))),
      "image/png"
    );
  });

  const dataUrl = canvas.toDataURL("image/png");
  const filename = `doctorfpl-team-gw${state.gameweekNumber}-${state.formation}.png`;
  return { blob, dataUrl, filename };
}
