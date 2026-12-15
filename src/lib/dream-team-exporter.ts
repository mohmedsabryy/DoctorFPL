"use client";

import { LION_CROWN_D, LION_HEX_BODY_D } from "@/components/brand-icons";
import { DREAM_TEAM_STAR_PATH_D } from "@/components/dream-team/dream-team-badge";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import {
  formatDreamTeamCardName,
  groupDreamTeamByLines,
} from "@/lib/dream-team-engine";
import type {
  DreamTeamBoardData,
  DreamTeamMetricLens,
  DreamTeamPlayerItem,
  DreamTeamVisualMode,
} from "@/lib/dream-team-types";
import { getPlayerImage } from "@/lib/player-image";
import {
  drawRoundedRect,
  drawShrinkToFitText,
  drawStudioBackground,
  fontSpec,
  loadImage,
  loadKitVisual,
  type StudioExportResult,
} from "@/lib/studio-exporter";
import {
  computeTeamRevealLayout,
  type TeamPitchGeometry,
} from "@/lib/studio-team-layout";
import {
  readStudioTokens,
  tokenWithAlpha,
  type ResolvedStudioTokens,
} from "@/lib/studio-tokens";

function formatExportMetric(
  player: DreamTeamPlayerItem,
  metric: DreamTeamMetricLens,
  locale: Locale
): string {
  const copy = getDictionary(locale).dreamTeam;
  switch (metric) {
    case "price":
      return `£${(player.nowCost / 10).toFixed(1)}m`;
    case "ownership":
      return `${player.selectedByPercent.toFixed(1)}%`;
    case "bps":
      return String(player.stats.bps);
    case "dreamteam_count":
      return format(copy.appearancesValue, { count: player.dreamteamCount });
    case "points":
    default:
      return String(player.points);
  }
}

async function loadDreamTeamVisual(
  player: DreamTeamPlayerItem,
  visualMode: DreamTeamVisualMode
): Promise<{ img: HTMLImageElement | null; kind: "kit" | "photo" }> {
  if (visualMode === "kit") {
    const kit = await loadKitVisual(player.team.code, player.positionId === 1);
    return { img: kit, kind: "kit" };
  }

  const hdUrl = getPlayerImage(player.code, 500);
  if (hdUrl) {
    const proxied = `/_next/image?url=${encodeURIComponent(hdUrl)}&w=384&q=95`;
    const viaProxy = await loadImage(proxied, false);
    if (viaProxy) return { img: viaProxy, kind: "photo" };
    const direct = await loadImage(hdUrl, true);
    if (direct) return { img: direct, kind: "photo" };
  }

  const midUrl = getPlayerImage(player.code, 110);
  if (midUrl) {
    const proxied = `/_next/image?url=${encodeURIComponent(midUrl)}&w=256&q=95`;
    const viaProxy = await loadImage(proxied, false);
    if (viaProxy) return { img: viaProxy, kind: "photo" };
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

  ctx.fillStyle = crownColor;
  ctx.fill(new Path2D(LION_CROWN_D), "evenodd");

  ctx.fillStyle = bodyColor;
  ctx.fill(new Path2D(LION_HEX_BODY_D));
  ctx.restore();

  return viewW * scale;
}

function drawDreamTeamStarEmblem(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  tokens: ResolvedStudioTokens
) {
  ctx.save();
  const circleGrad = ctx.createRadialGradient(
    cx - radius * 0.3,
    cy - radius * 0.35,
    radius * 0.1,
    cx,
    cy,
    radius
  );
  circleGrad.addColorStop(0, tokens.plPlumMid);
  circleGrad.addColorStop(0.6, tokens.plPlum);
  circleGrad.addColorStop(1, tokens.plPlumDark);

  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = circleGrad;
  ctx.fill();

  ctx.strokeStyle = tokenWithAlpha(tokens.fplMint, 0.42);
  ctx.lineWidth = Math.max(1.5, radius * 0.08);
  ctx.stroke();

  const scale = (radius * 2) / 64;
  ctx.translate(cx - radius, cy - radius);
  ctx.scale(scale, scale);

  const starGrad = ctx.createLinearGradient(14, 12, 52, 52);
  starGrad.addColorStop(0, tokens.fplCyan);
  starGrad.addColorStop(0.5, tokens.fplMint);
  starGrad.addColorStop(1, tokens.pitch);

  ctx.fillStyle = starGrad;
  ctx.fill(new Path2D(DREAM_TEAM_STAR_PATH_D));
  ctx.restore();
}

function tracePitchPath(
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

function drawStadiumPitch(
  ctx: CanvasRenderingContext2D,
  pitch: TeamPitchGeometry,
  tokens: ResolvedStudioTokens,
  headingFont: string,
  bodyFont: string
) {
  const centerX = (pitch.bottomLeftX + pitch.bottomRightX) / 2;
  const pitchH = pitch.bottomY - pitch.topY;
  const pitchW = pitch.bottomRightX - pitch.bottomLeftX;

  // Ground shadow
  ctx.save();
  ctx.translate(0, 14);
  tracePitchPath(ctx, pitch, 0);
  ctx.fillStyle = tokenWithAlpha(tokens.navyDeep, 0.3);
  ctx.fill();
  ctx.restore();

  // Mowed turf stripes
  ctx.save();
  tracePitchPath(ctx, pitch, 0);
  ctx.clip();

  ctx.fillStyle = tokens.turfB;
  ctx.fillRect(pitch.bottomLeftX, pitch.topY, pitchW, pitchH);

  const stripes = 9;
  const stripeH = pitchH / stripes;
  ctx.fillStyle = tokens.turfA;
  for (let i = 0; i < stripes; i += 2) {
    ctx.fillRect(pitch.bottomLeftX, pitch.topY + i * stripeH, pitchW, stripeH + 1);
  }

  const flood = ctx.createRadialGradient(
    centerX,
    pitch.topY + pitchH * 0.24,
    20,
    centerX,
    pitch.topY + pitchH * 0.28,
    pitchH * 0.62
  );
  flood.addColorStop(0, tokenWithAlpha(tokens.pitch, 0.16));
  flood.addColorStop(0.55, tokenWithAlpha(tokens.white, 0.03));
  flood.addColorStop(1, tokenWithAlpha(tokens.navyDeep, 0.2));
  ctx.fillStyle = flood;
  ctx.fillRect(pitch.bottomLeftX, pitch.topY, pitchW, pitchH);
  ctx.restore();

  // Outer bevel + inner white markings
  ctx.save();
  tracePitchPath(ctx, pitch, 0);
  ctx.strokeStyle = tokenWithAlpha(tokens.white, 0.35);
  ctx.lineWidth = 2.5;
  ctx.stroke();

  const lineInset = 14;
  const lineTopY = pitch.topY + 4;
  const lineTopW = pitch.topRightX - pitch.topLeftX - lineInset * 2;
  const penTopHalf = lineTopW * 0.27;
  const penBotHalf = lineTopW * 0.315;
  const penH = Math.round(pitchH * 0.175);
  const sixTopHalf = lineTopW * 0.145;
  const sixBotHalf = lineTopW * 0.162;
  const sixH = Math.round(pitchH * 0.072);

  tracePitchPath(ctx, pitch, lineInset);
  ctx.strokeStyle = tokenWithAlpha(tokens.white, 0.72);
  ctx.lineWidth = 2.6;
  ctx.stroke();

  // 18-yard box
  ctx.beginPath();
  ctx.moveTo(centerX - penTopHalf, lineTopY);
  ctx.lineTo(centerX - penBotHalf, lineTopY + penH);
  ctx.lineTo(centerX + penBotHalf, lineTopY + penH);
  ctx.lineTo(centerX + penTopHalf, lineTopY);
  ctx.lineWidth = 2.4;
  ctx.stroke();

  // 6-yard box
  ctx.beginPath();
  ctx.moveTo(centerX - sixTopHalf, lineTopY);
  ctx.lineTo(centerX - sixBotHalf, lineTopY + sixH);
  ctx.lineTo(centerX + sixBotHalf, lineTopY + sixH);
  ctx.lineTo(centerX + sixTopHalf, lineTopY);
  ctx.lineWidth = 2;
  ctx.stroke();

  // Penalty D-arc
  ctx.beginPath();
  ctx.moveTo(centerX - lineTopW * 0.11, lineTopY + penH);
  ctx.quadraticCurveTo(
    centerX,
    lineTopY + penH + Math.round(pitchH * 0.062),
    centerX + lineTopW * 0.11,
    lineTopY + penH
  );
  ctx.lineWidth = 2.4;
  ctx.stroke();

  // Halfway line + center oval
  ctx.beginPath();
  ctx.moveTo(pitch.bottomLeftX + lineInset, pitch.halfwayY);
  ctx.lineTo(pitch.bottomRightX - lineInset, pitch.halfwayY);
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

  // Penalty & center spots
  ctx.fillStyle = tokenWithAlpha(tokens.white, 0.85);
  ctx.beginPath();
  ctx.arc(centerX, lineTopY + Math.round(penH * 0.7), 4.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(centerX, pitch.halfwayY, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // LED Ad Boards + Goal
  const drawAdBoard = (
    rect: { x: number; y: number; width: number; height: number },
    isLeft: boolean
  ) => {
    ctx.save();
    const grad = ctx.createLinearGradient(
      rect.x,
      rect.y,
      rect.x + rect.width,
      rect.y + rect.height
    );
    grad.addColorStop(0, tokens.navyDeep);
    grad.addColorStop(0.55, tokens.navy);
    grad.addColorStop(1, tokens.navyLight);
    drawRoundedRect(ctx, rect.x, rect.y, rect.width, rect.height, 8);
    ctx.fillStyle = grad;
    ctx.fill();

    // Top mint-cyan rail
    const railGrad = ctx.createLinearGradient(
      rect.x,
      rect.y,
      rect.x + rect.width,
      rect.y
    );
    railGrad.addColorStop(0, tokens.pitch);
    railGrad.addColorStop(0.5, tokens.skyBright);
    railGrad.addColorStop(1, tokens.pitch);
    ctx.fillStyle = railGrad;
    ctx.fillRect(rect.x, rect.y, rect.width, 4);

    ctx.strokeStyle = tokenWithAlpha(tokens.white, 0.25);
    ctx.lineWidth = 1.5;
    drawRoundedRect(ctx, rect.x, rect.y, rect.width, rect.height, 8);
    ctx.stroke();

    const lionH = Math.round(rect.height * 0.64);
    const lionW = lionH * (224 / 248);
    const gap = 10;
    const textSize = Math.round(rect.height * (isLeft ? 0.56 : 0.46));

    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    const midY = rect.y + rect.height / 2 + 2;

    if (isLeft) {
      ctx.font = fontSpec(900, textSize, headingFont);
      const docW = ctx.measureText("DOCTOR ").width;
      const fplW = ctx.measureText("FPL").width;
      const totalW = lionW + gap + docW + fplW;
      const startX = rect.x + (rect.width - totalW) / 2;
      drawLionMark(ctx, startX, midY - lionH / 2, lionH, tokens.pitch, tokens.white);
      ctx.fillStyle = tokens.white;
      ctx.fillText("DOCTOR ", startX + lionW + gap, midY);
      ctx.fillStyle = tokens.pitch;
      ctx.fillText("FPL", startX + lionW + gap + docW, midY);
    } else {
      ctx.font = fontSpec(800, textSize, bodyFont);
      const domW = ctx.measureText("doctorfpl.com").width;
      const totalW = lionW + gap + domW;
      const startX = rect.x + (rect.width - totalW) / 2;
      drawLionMark(ctx, startX, midY - lionH / 2, lionH, tokens.pitch, tokens.white);
      ctx.fillStyle = tokens.white;
      ctx.fillText("doctorfpl.com", startX + lionW + gap, midY);
    }
    ctx.restore();
  };

  drawAdBoard(pitch.adLeft, true);
  drawAdBoard(pitch.adRight, false);

  // 3D Goal Box
  const g = pitch.goal;
  ctx.save();
  const goalBg = ctx.createLinearGradient(g.x, g.y, g.x, g.y + g.height);
  goalBg.addColorStop(0, tokenWithAlpha(tokens.navyDeep, 0.88));
  goalBg.addColorStop(0.75, tokenWithAlpha(tokens.navy, 0.72));
  goalBg.addColorStop(1, tokenWithAlpha(tokens.turfB, 0.62));
  ctx.fillStyle = goalBg;
  ctx.fillRect(g.x + 3, g.y + 4, g.width - 6, g.height - 4);

  // Mesh lines
  ctx.strokeStyle = tokenWithAlpha(tokens.white, 0.28);
  ctx.lineWidth = 1;
  for (let gx = g.x + 12; gx < g.x + g.width - 6; gx += 12) {
    ctx.beginPath();
    ctx.moveTo(gx, g.y + 4);
    ctx.lineTo(gx, g.y + g.height);
    ctx.stroke();
  }
  for (let gy = g.y + 12; gy < g.y + g.height; gy += 10) {
    ctx.beginPath();
    ctx.moveTo(g.x + 4, gy);
    ctx.lineTo(g.x + g.width - 4, gy);
    ctx.stroke();
  }

  // Tubular crossbar & posts
  ctx.beginPath();
  ctx.moveTo(g.x + 3, g.y + g.height);
  ctx.lineTo(g.x + 3, g.y + 4);
  ctx.lineTo(g.x + g.width - 3, g.y + 4);
  ctx.lineTo(g.x + g.width - 3, g.y + g.height);
  ctx.strokeStyle = tokens.white;
  ctx.lineWidth = 5;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.stroke();
  ctx.restore();
}

/**
 * Exports a crisp 2x Retina 1080x1350 Official Dream Team Broadcast PNG.
 * Zero server calls, 100% client Canvas2D using DoctorFPL tokens.
 */
export async function exportDreamTeamGraphic(params: {
  board: DreamTeamBoardData;
  visualMode: DreamTeamVisualMode;
  metricLens: DreamTeamMetricLens;
  graphicLocale: Locale;
}): Promise<StudioExportResult> {
  const { board, visualMode, metricLens, graphicLocale } = params;
  const dict = getDictionary(graphicLocale);
  const copy = dict.dreamTeam;
  const isAr = graphicLocale === "ar";
  const tokens = readStudioTokens();

  const layout = computeTeamRevealLayout({
    format: "portrait",
    formation: board.formation,
    showBench: false,
    hasHeader: true,
    hasSubline: true,
  });

  const W = layout.canvasWidth;
  const H = layout.canvasHeight;
  const scale = 2;

  const canvas = document.createElement("canvas");
  canvas.width = W * scale;
  canvas.height = H * scale;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error(
      // i18n-exempt: internal runtime error caught by UI
      "Canvas context unavailable"
    );
  }

  ctx.scale(scale, scale);

  const headingFont = isAr
    ? // i18n-exempt: CSS font family stack
      "IBM Plex Sans Arabic, system-ui, sans-serif"
    : // i18n-exempt: CSS font family stack
      "Outfit, system-ui, sans-serif";
  const bodyFont = isAr
    ? // i18n-exempt: CSS font family stack
      "IBM Plex Sans Arabic, system-ui, sans-serif"
    : // i18n-exempt: CSS font family stack
      "Plus Jakarta Sans, system-ui, sans-serif";

  if (typeof document !== "undefined" && document.fonts?.ready) {
    await document.fonts.ready;
  }

  // 1. Official PL Dark Plum Broadcast Backdrop
  drawStudioBackground(ctx, W, H, "pl_dark_plum", tokens, null);

  // 2. Top Broadcast Header Bar (Star Badge + GW/Season + Dream Team + Total Points Tile)
  if (layout.headerRect) {
    const hr = layout.headerRect;
    const hrRadius = Math.round(hr.height * 0.28);

    ctx.save();
    drawRoundedRect(ctx, hr.x, hr.y, hr.width, hr.height, hrRadius);
    ctx.fillStyle = tokenWithAlpha(tokens.navyDeep, 0.78);
    ctx.fill();
    ctx.strokeStyle = tokenWithAlpha(tokens.fplMint, 0.35);
    ctx.lineWidth = 2;
    ctx.stroke();

    const padX = Math.round(hr.height * 0.24);
    const midY = hr.y + hr.height / 2;

    // Score tile (Total Points — cyan-to-indigo broadcast badge)
    const scoreW = 148;
    const scoreH = Math.round(hr.height * 0.74);
    const scoreX = isAr ? hr.x + padX : hr.x + hr.width - padX - scoreW;
    const scoreY = hr.y + (hr.height - scoreH) / 2;

    const scoreGrad = ctx.createLinearGradient(
      scoreX,
      scoreY,
      scoreX + scoreW,
      scoreY + scoreH
    );
    scoreGrad.addColorStop(0, tokens.fplIndigo);
    scoreGrad.addColorStop(0.5, tokens.fplBlue);
    scoreGrad.addColorStop(1, tokens.fplCyan);

    drawRoundedRect(ctx, scoreX, scoreY, scoreW, scoreH, 14);
    ctx.fillStyle = scoreGrad;
    ctx.fill();

    ctx.fillStyle = tokens.navyDeep;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = fontSpec(900, Math.round(scoreH * 0.56), headingFont);
    ctx.fillText(String(board.totalPoints), scoreX + scoreW / 2, scoreY + scoreH * 0.42);
    ctx.font = fontSpec(800, Math.round(scoreH * 0.22), bodyFont);
    ctx.fillText(copy.totalPointsLabel, scoreX + scoreW / 2, scoreY + scoreH * 0.8);

    // Star badge + Title + GW pill on the opposite side
    const badgeR = Math.round(hr.height * 0.34);
    const badgeCx = isAr
      ? hr.x + hr.width - padX - badgeR
      : hr.x + padX + badgeR;
    drawDreamTeamStarEmblem(ctx, badgeCx, midY, badgeR, tokens);

    const gwText =
      board.mode === "gw" && board.gameweekId !== null
        ? format(copy.gwLabel, { gw: board.gameweekId })
        : copy.overallLabel;

    ctx.font = fontSpec(900, Math.round(hr.height * 0.28), bodyFont);
    const gwPillW = Math.ceil(ctx.measureText(gwText).width) + 28;
    const gwPillH = Math.round(hr.height * 0.52);
    const gwPillY = hr.y + (hr.height - gwPillH) / 2;

    const titleFontSize = Math.round(hr.height * 0.42);
    ctx.font = fontSpec(900, titleFontSize, headingFont);

    if (isAr) {
      const gwPillX = badgeCx - badgeR - 14 - gwPillW;
      drawRoundedRect(ctx, gwPillX, gwPillY, gwPillW, gwPillH, gwPillH / 2);
      ctx.fillStyle = tokens.pitch;
      ctx.fill();
      ctx.fillStyle = tokens.navyDeep;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = fontSpec(900, Math.round(hr.height * 0.26), bodyFont);
      ctx.fillText(gwText, gwPillX + gwPillW / 2, midY + 1);

      ctx.fillStyle = tokens.white;
      ctx.textAlign = "right";
      const maxTitleW = Math.max(120, gwPillX - (scoreX + scoreW) - 28);
      drawShrinkToFitText(
        ctx,
        copy.title,
        gwPillX - 16,
        midY + 1,
        maxTitleW,
        titleFontSize,
        18,
        900,
        headingFont
      );
    } else {
      const gwPillX = badgeCx + badgeR + 14;
      drawRoundedRect(ctx, gwPillX, gwPillY, gwPillW, gwPillH, gwPillH / 2);
      ctx.fillStyle = tokens.pitch;
      ctx.fill();
      ctx.fillStyle = tokens.navyDeep;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = fontSpec(900, Math.round(hr.height * 0.26), bodyFont);
      ctx.fillText(gwText, gwPillX + gwPillW / 2, midY + 1);

      ctx.fillStyle = tokens.white;
      ctx.textAlign = "left";
      const titleX = gwPillX + gwPillW + 16;
      const maxTitleW = Math.max(120, scoreX - titleX - 18);
      drawShrinkToFitText(
        ctx,
        copy.title,
        titleX,
        midY + 1,
        maxTitleW,
        titleFontSize,
        18,
        900,
        headingFont
      );
    }

    ctx.restore();
  }

  // 3. 3D Stadium Pitch + Goal + DoctorFPL LED Ad Boards
  drawStadiumPitch(ctx, layout.pitch, tokens, headingFont, bodyFont);

  // 4. Map 11 players onto deterministic formation slots
  const lines = groupDreamTeamByLines(board.players);
  const slotPairs: { uid: string; player: DreamTeamPlayerItem }[] = [
    ...lines.gkp.map((p, i) => ({ uid: `gkp_${i}`, player: p })),
    ...lines.def.map((p, i) => ({ uid: `def_${i}`, player: p })),
    ...lines.mid.map((p, i) => ({ uid: `mid_${i}`, player: p })),
    ...lines.fwd.map((p, i) => ({ uid: `fwd_${i}`, player: p })),
  ];

  const loadedVisuals = await Promise.all(
    slotPairs.map(({ player }) => loadDreamTeamVisual(player, visualMode))
  );

  // 5. Render all 11 player cards
  for (let i = 0; i < slotPairs.length; i++) {
    const { uid, player } = slotPairs[i];
    const rect = layout.cardsByUid[uid];
    if (!rect) continue;
    const visual = loadedVisuals[i];

    ctx.save();

    // Translucent frosted card shell
    drawRoundedRect(ctx, rect.x, rect.y, rect.width, rect.height, rect.radius);
    const cardBg = ctx.createLinearGradient(
      rect.x,
      rect.y,
      rect.x,
      rect.y + rect.photoHeight
    );
    cardBg.addColorStop(0, tokenWithAlpha(tokens.white, 0.22));
    cardBg.addColorStop(1, tokenWithAlpha(tokens.white, 0.08));
    ctx.fillStyle = cardBg;
    ctx.fill();

    // Clip card body
    ctx.save();
    drawRoundedRect(ctx, rect.x, rect.y, rect.width, rect.height, rect.radius);
    ctx.clip();

    // Draw Kit or Cutout inside top photo window
    if (visual.img && visual.img.naturalWidth > 0) {
      const iw = visual.img.naturalWidth;
      const ih = visual.img.naturalHeight;
      if (visual.kind === "kit") {
        const targetH = rect.photoHeight * 0.84;
        const targetW = Math.min(rect.width * 0.84, (iw / ih) * targetH);
        const drawH = (ih / iw) * targetW;
        const dx = rect.x + (rect.width - targetW) / 2;
        const dy = rect.y + (rect.photoHeight - drawH) / 2;
        ctx.drawImage(visual.img, dx, dy, targetW, drawH);
      } else {
        const drawH = rect.photoHeight * 1.16;
        const drawW = (iw / ih) * drawH;
        const dx = rect.x + (rect.width - drawW) / 2;
        const dy = rect.y + rect.photoHeight * 0.03;
        ctx.save();
        ctx.beginPath();
        ctx.rect(rect.x, rect.y, rect.width, rect.photoHeight);
        ctx.clip();
        ctx.drawImage(visual.img, dx, dy, drawW, drawH);
        ctx.restore();
      }
    }

    // Crisp White Nameplate
    const nameY = rect.y + rect.photoHeight;
    ctx.fillStyle = tokens.white;
    ctx.fillRect(rect.x, nameY, rect.width, rect.nameBarHeight);

    const displayName = formatDreamTeamCardName(player.webName);
    ctx.fillStyle = tokens.navyDeep;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    drawShrinkToFitText(
      ctx,
      displayName,
      rect.x + rect.width / 2,
      nameY + rect.nameBarHeight / 2 + 1,
      rect.width - 14,
      Math.round(rect.nameBarHeight * 0.56),
      12,
      800,
      // i18n-exempt: CSS font family stack for Latin player surnames
      "Plus Jakarta Sans, system-ui, sans-serif"
    );

    // Bottom Points / Metric Strip
    const subY = nameY + rect.nameBarHeight;
    if (player.isTopPlayer) {
      const starBar = ctx.createLinearGradient(
        rect.x,
        subY,
        rect.x + rect.width,
        subY
      );
      starBar.addColorStop(0, tokens.pitch);
      starBar.addColorStop(1, tokens.fplMint);
      ctx.fillStyle = starBar;
    } else {
      const plumBar = ctx.createLinearGradient(
        rect.x,
        subY,
        rect.x + rect.width,
        subY
      );
      plumBar.addColorStop(0, tokens.plPlumDark);
      plumBar.addColorStop(0.6, tokens.plPlum);
      plumBar.addColorStop(1, tokens.navyDeep);
      ctx.fillStyle = plumBar;
    }
    ctx.fillRect(rect.x, subY, rect.width, rect.sublineHeight);

    const metricText = formatExportMetric(player, metricLens, graphicLocale);
    ctx.fillStyle = player.isTopPlayer ? tokens.navyDeep : tokens.white;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    drawShrinkToFitText(
      ctx,
      metricText,
      rect.x + rect.width / 2,
      subY + rect.sublineHeight / 2 + 1,
      rect.width - 14,
      Math.round(rect.sublineHeight * 0.64),
      12,
      900,
      headingFont
    );

    ctx.restore();

    // Card Border (Glowing Mint rim for Player of the Week)
    drawRoundedRect(ctx, rect.x, rect.y, rect.width, rect.height, rect.radius);
    ctx.strokeStyle = player.isTopPlayer
      ? tokens.fplMint
      : tokenWithAlpha(tokens.white, 0.34);
    ctx.lineWidth = player.isTopPlayer ? 3 : 1.6;
    ctx.stroke();

    // Star emblem on Player of the Week corner
    if (player.isTopPlayer) {
      const starR = Math.max(13, Math.round(rect.width * 0.1));
      drawDreamTeamStarEmblem(
        ctx,
        rect.x + rect.width - starR - 6,
        rect.y + starR + 6,
        starR,
        tokens
      );
    }

    ctx.restore();
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) =>
        b
          ? resolve(b)
          : reject(
              new Error(
                // i18n-exempt: internal runtime error caught by UI
                "Export failed"
              )
            ),
      "image/png",
      1
    );
  });
  const dataUrl = canvas.toDataURL("image/png");
  const slug =
    board.mode === "gw" && board.gameweekId !== null
      ? `gw${board.gameweekId}`
      : "overall";

  return {
    blob,
    dataUrl,
    filename: `doctorfpl-dream-team-${slug}-${graphicLocale}.png`,
  };
}
