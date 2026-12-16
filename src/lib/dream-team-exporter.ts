"use client";

import { DREAM_TEAM_STAR_PATH_D } from "@/components/dream-team/dream-team-badge";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import {
  formatDreamTeamCardName,
  groupDreamTeamByLines,
} from "@/lib/dream-team-engine";
import type {
  DreamTeamBoardData,
  DreamTeamPlayerItem,
} from "@/lib/dream-team-types";
import { getPlayerImage } from "@/lib/player-image";
import {
  drawRoundedRect,
  drawShrinkToFitText,
  drawStudioBackground,
  fontSpec,
  loadImage,
  type StudioExportResult,
} from "@/lib/studio-exporter";
import { drawDoctorStadiumPitch } from "@/lib/studio-team-exporter";
import { computeTeamRevealLayout } from "@/lib/studio-team-layout";
import {
  readStudioTokens,
  tokenWithAlpha,
  type ResolvedStudioTokens,
} from "@/lib/studio-tokens";

const PLACEHOLDER_PHOTO_SRC = "/images/player-placeholder.svg";

/**
 * Always loads the player's official Premier League cutout photo
 * (`500` -> `110` -> `40` -> silhouette fallback, never club jerseys).
 */
async function loadDreamTeamPhoto(
  player: DreamTeamPlayerItem
): Promise<{ img: HTMLImageElement | null; isPlaceholder: boolean }> {
  const hdUrl = getPlayerImage(player.code, 500);
  if (hdUrl) {
    const proxied = `/_next/image?url=${encodeURIComponent(hdUrl)}&w=384&q=95`;
    const viaProxy = await loadImage(proxied, false);
    if (viaProxy) return { img: viaProxy, isPlaceholder: false };
    const direct = await loadImage(hdUrl, true);
    if (direct) return { img: direct, isPlaceholder: false };
  }

  const midUrl = getPlayerImage(player.code, 110);
  if (midUrl) {
    const proxied = `/_next/image?url=${encodeURIComponent(midUrl)}&w=256&q=95`;
    const viaProxy = await loadImage(proxied, false);
    if (viaProxy) return { img: viaProxy, isPlaceholder: false };
    const direct = await loadImage(midUrl, true);
    if (direct) return { img: direct, isPlaceholder: false };
  }

  const smallUrl = getPlayerImage(player.code, 40);
  if (smallUrl) {
    const proxied = `/_next/image?url=${encodeURIComponent(smallUrl)}&w=128&q=95`;
    const viaProxy = await loadImage(proxied, false);
    if (viaProxy) return { img: viaProxy, isPlaceholder: false };
  }

  const placeholder = await loadImage(PLACEHOLDER_PHOTO_SRC, false);
  return { img: placeholder, isPlaceholder: true };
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
  circleGrad.addColorStop(0, tokens.navyLight);
  circleGrad.addColorStop(0.56, tokens.navy);
  circleGrad.addColorStop(1, tokens.navyDeep);

  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = circleGrad;
  ctx.fill();

  ctx.strokeStyle = tokenWithAlpha(tokens.dreamStarFill, 0.32);
  ctx.lineWidth = Math.max(1.4, radius * 0.06);
  ctx.stroke();

  const scale = (radius * 2) / 64;
  ctx.translate(cx - radius, cy - radius);
  ctx.scale(scale, scale);

  const starPath = new Path2D(DREAM_TEAM_STAR_PATH_D);
  ctx.save();
  ctx.translate(0.6, 0.65);
  ctx.fillStyle = tokens.dreamStarEdge;
  ctx.fill(starPath);
  ctx.restore();

  ctx.fillStyle = tokens.dreamStarFill;
  ctx.fill(starPath);
  ctx.restore();
}

/**
 * Exports a crisp 2x Retina 1080x1350 Official Dream Team Broadcast PNG:
 * - Reuses Doctor Studio Team Reveal's exact 3D Stadium Pitch, Broadcast 3D Box
 *   Goal, and Fixed Angled DoctorFPL LED Ad Boards via `drawDoctorStadiumPitch`.
 * - Always renders official player cutout photos & points.
 */
export async function exportDreamTeamGraphic(params: {
  board: DreamTeamBoardData;
  graphicLocale: Locale;
}): Promise<StudioExportResult> {
  const { board, graphicLocale } = params;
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

  // i18n-exempt: CSS font family stack
  const latinHeadingFont = "Outfit, system-ui, sans-serif";
  // i18n-exempt: CSS font family stack
  const latinBodyFont = "Plus Jakarta Sans, system-ui, sans-serif";
  const headingFont = isAr
    ? // i18n-exempt: CSS font family stack
      "IBM Plex Sans Arabic, system-ui, sans-serif"
    : latinHeadingFont;
  const bodyFont = isAr
    ? // i18n-exempt: CSS font family stack
      "IBM Plex Sans Arabic, system-ui, sans-serif"
    : latinBodyFont;

  if (typeof document !== "undefined" && document.fonts?.ready) {
    await document.fonts.ready;
  }

  // 1. DoctorFPL Signature Royal Broadcast Navy Backdrop
  drawStudioBackground(ctx, W, H, "doctor_navy", tokens, null);

  // 2. Top Broadcast Header Bar (Star Badge + GW/Season + Dream Team + Total Points Tile)
  if (layout.headerRect) {
    const hr = layout.headerRect;
    const hrRadius = Math.round(hr.height * 0.28);

    ctx.save();
    drawRoundedRect(ctx, hr.x, hr.y, hr.width, hr.height, hrRadius);
    ctx.fillStyle = tokenWithAlpha(tokens.navyDeep, 0.78);
    ctx.fill();
    ctx.strokeStyle = tokenWithAlpha(tokens.pitch, 0.38);
    ctx.lineWidth = 2;
    ctx.stroke();

    const padX = Math.round(hr.height * 0.24);
    const midY = hr.y + hr.height / 2;

    // Score tile (Total Points — DoctorFPL Electric Pitch Mint to Broadcast Cyan)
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
    scoreGrad.addColorStop(0, tokens.pitch);
    scoreGrad.addColorStop(0.5, tokens.dreamStarFill);
    scoreGrad.addColorStop(1, tokens.skyBright);

    drawRoundedRect(ctx, scoreX, scoreY, scoreW, scoreH, 14);
    ctx.fillStyle = scoreGrad;
    ctx.fill();

    ctx.fillStyle = tokens.navyDeep;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = fontSpec(900, Math.round(scoreH * 0.56), headingFont);
    ctx.fillText(
      String(board.totalPoints),
      scoreX + scoreW / 2,
      scoreY + scoreH * 0.42
    );
    ctx.font = fontSpec(800, Math.round(scoreH * 0.22), bodyFont);
    ctx.fillText(
      copy.totalPointsLabel,
      scoreX + scoreW / 2,
      scoreY + scoreH * 0.8
    );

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

  // 3. Shared Studio Team Reveal 3D Stadium Pitch + 3D Box Goal + Angled LED Boards
  drawDoctorStadiumPitch({
    ctx,
    pitch: layout.pitch,
    tokens,
    latinFont: latinBodyFont,
    latinHeadingFont,
    bodyFont,
    isAr,
  });

  // 4. Map 11 players onto deterministic formation slots
  const lines = groupDreamTeamByLines(board.players);
  const slotPairs: { uid: string; player: DreamTeamPlayerItem }[] = [
    ...lines.gkp.map((p, i) => ({ uid: `gkp_${i}`, player: p })),
    ...lines.def.map((p, i) => ({ uid: `def_${i}`, player: p })),
    ...lines.mid.map((p, i) => ({ uid: `mid_${i}`, player: p })),
    ...lines.fwd.map((p, i) => ({ uid: `fwd_${i}`, player: p })),
  ];

  const loadedPhotos = await Promise.all(
    slotPairs.map(({ player }) => loadDreamTeamPhoto(player))
  );

  // 5. Render all 11 player cards (Always official player photos & points)
  for (let i = 0; i < slotPairs.length; i++) {
    const { uid, player } = slotPairs[i];
    const rect = layout.cardsByUid[uid];
    if (!rect) continue;
    const photo = loadedPhotos[i];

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

    // Draw top-anchored player cutout portrait inside photo window
    if (photo.img && photo.img.naturalWidth > 0) {
      const iw = photo.img.naturalWidth;
      const ih = photo.img.naturalHeight;
      ctx.save();
      ctx.beginPath();
      ctx.rect(rect.x, rect.y, rect.width, rect.photoHeight);
      ctx.clip();

      if (photo.isPlaceholder) {
        const targetH = rect.photoHeight * 0.84;
        const targetW = Math.min(rect.width * 0.84, (iw / ih) * targetH);
        const drawH = (ih / iw) * targetW;
        const dx = rect.x + (rect.width - targetW) / 2;
        const dy = rect.y + (rect.photoHeight - drawH) / 2;
        ctx.drawImage(photo.img, dx, dy, targetW, drawH);
      } else {
        const drawH = rect.photoHeight * 1.16;
        const drawW = (iw / ih) * drawH;
        const dx = rect.x + (rect.width - drawW) / 2;
        const dy = rect.y + rect.photoHeight * 0.02;
        ctx.drawImage(photo.img, dx, dy, drawW, drawH);
      }
      ctx.restore();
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
      latinBodyFont
    );

    // Bottom Official Points Strip (DoctorFPL Navy for starters; Pitch-Mint for Player of the Week)
    const subY = nameY + rect.nameBarHeight;
    if (player.isTopPlayer) {
      const starBar = ctx.createLinearGradient(
        rect.x,
        subY,
        rect.x + rect.width,
        subY
      );
      starBar.addColorStop(0, tokens.pitch);
      starBar.addColorStop(1, tokens.dreamStarFill);
      ctx.fillStyle = starBar;
    } else {
      const navyBar = ctx.createLinearGradient(
        rect.x,
        subY,
        rect.x + rect.width,
        subY
      );
      navyBar.addColorStop(0, tokens.navyDeep);
      navyBar.addColorStop(0.55, tokens.navy);
      navyBar.addColorStop(1, tokens.navyLight);
      ctx.fillStyle = navyBar;
    }
    ctx.fillRect(rect.x, subY, rect.width, rect.sublineHeight);

    ctx.fillStyle = player.isTopPlayer ? tokens.navyDeep : tokens.white;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    drawShrinkToFitText(
      ctx,
      String(player.points),
      rect.x + rect.width / 2,
      subY + rect.sublineHeight / 2 + 1,
      rect.width - 14,
      Math.round(rect.sublineHeight * 0.64),
      12,
      900,
      headingFont
    );

    ctx.restore();

    // Card Border (Glowing Mint rim for Player of the Week / Season)
    drawRoundedRect(ctx, rect.x, rect.y, rect.width, rect.height, rect.radius);
    ctx.strokeStyle = player.isTopPlayer
      ? tokens.dreamStarFill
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
