"use client";

import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { formatDreamTeamCardName } from "@/lib/dream-team-engine";
import type {
  ExclusiveChipCode,
  ExclusivePitchPlayer,
  ExclusiveStarGwView,
  ExclusiveStarPublicProfile,
} from "@/lib/exclusive-teams-types";
import { proxyRemoteImageUrl } from "@/lib/image-proxy";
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
} from "@/lib/studio-tokens";

const PLACEHOLDER_PHOTO_SRC = "/images/player-placeholder.svg";

async function loadPitchPhoto(
  player: ExclusivePitchPlayer
): Promise<{ img: HTMLImageElement | null; isPlaceholder: boolean }> {
  const sizes: readonly (500 | 110 | 40)[] = [500, 110, 40];
  for (const size of sizes) {
    const url = getPlayerImage(player.code, size);
    if (!url) continue;
    const loaded = await loadImage(proxyRemoteImageUrl(url), false);
    if (loaded) return { img: loaded, isPlaceholder: false };
  }
  const placeholder = await loadImage(PLACEHOLDER_PHOTO_SRC, false);
  return { img: placeholder, isPlaceholder: true };
}

function resolveAvatarExportUrl(photoUrl: string | null): string | null {
  if (!photoUrl) return null;
  if (photoUrl.startsWith("/")) return photoUrl;
  if (/^https:\/\/[a-z0-9.-]+\.r2\.dev\/media\/avatars\//i.test(photoUrl)) {
    return proxyRemoteImageUrl(photoUrl);
  }
  return null;
}

function chipShortLabel(
  chip: ExclusiveChipCode | null,
  copy: ReturnType<typeof getDictionary>["exclusiveTeams"]
): string | null {
  switch (chip) {
    case "WC":
      return copy.chips.wc;
    case "FH":
      return copy.chips.fh;
    case "BB":
      return copy.chips.bb;
    case "TC":
      return copy.chips.tc;
    default:
      return null;
  }
}

/**
 * Exports a crisp 2x Retina 1080x1350 Exclusive Team Broadcast PNG:
 * - DoctorFPL Royal Broadcast Navy canvas + Star Identity Header + GW Points
 *   & Active Chip + Full 15-player 3D Stadium Pitch (11 starters + 4 bench).
 * - SECURITY: Never accesses or renders secret manager IDs or shielded ranks.
 */
export async function exportExclusiveTeamGraphic(params: {
  star: ExclusiveStarPublicProfile;
  gw: ExclusiveStarGwView;
  graphicLocale: Locale;
}): Promise<StudioExportResult> {
  const { star, gw, graphicLocale } = params;
  const dict = getDictionary(graphicLocale);
  const copy = dict.exclusiveTeams;
  const isAr = graphicLocale === "ar";
  const tokens = readStudioTokens();

  const layout = computeTeamRevealLayout({
    format: "portrait",
    formation: gw.formation,
    showBench: true,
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

  // 1. Royal Broadcast Navy Backdrop
  drawStudioBackground(ctx, W, H, "doctor_navy", tokens, null);

  const starName = isAr ? star.nameAr : star.nameEn;
  const gwText = format(copy.gameweekLabel, { gw: gw.gameweekId });
  const chipLabel = chipShortLabel(gw.activeChip, copy);
  const avatarExportUrl = resolveAvatarExportUrl(star.photoUrl);
  const avatarImg = avatarExportUrl
    ? await loadImage(avatarExportUrl, false)
    : null;

  // 2. Broadcast Header Bar (Star Identity + GW Badge + Points Tile)
  if (layout.headerRect) {
    const hr = layout.headerRect;
    ctx.save();
    drawRoundedRect(ctx, hr.x, hr.y, hr.width, hr.height, 22);
    const barGrad = ctx.createLinearGradient(hr.x, hr.y, hr.x + hr.width, hr.y);
    barGrad.addColorStop(0, tokenWithAlpha(tokens.navyDeep, 0.94));
    barGrad.addColorStop(0.55, tokenWithAlpha(tokens.navy, 0.92));
    barGrad.addColorStop(1, tokenWithAlpha(tokens.navyLight, 0.92));
    ctx.fillStyle = barGrad;
    ctx.fill();
    ctx.strokeStyle = tokenWithAlpha(tokens.pitch, 0.35);
    ctx.lineWidth = 1.6;
    ctx.stroke();

    const midY = hr.y + hr.height / 2;
    const hasUploadedPhoto = Boolean(avatarImg && avatarImg.naturalWidth > 0);
    const avatarSize = Math.round(hr.height * 0.72);
    const avatarR = avatarSize / 2;
    const avatarCx = isAr
      ? hr.x + hr.width - 18 - avatarR
      : hr.x + 18 + avatarR;

    // Draw circular portrait ONLY when the star has a real uploaded photo (no monogram letter fallback)
    if (hasUploadedPhoto && avatarImg) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(avatarCx, midY, avatarR, 0, Math.PI * 2);
      ctx.closePath();
      ctx.clip();
      const ratio = Math.max(
        avatarSize / avatarImg.naturalWidth,
        avatarSize / avatarImg.naturalHeight
      );
      const dw = avatarImg.naturalWidth * ratio;
      const dh = avatarImg.naturalHeight * ratio;
      ctx.drawImage(avatarImg, avatarCx - dw / 2, midY - avatarR, dw, dh);
      ctx.restore();

      ctx.beginPath();
      ctx.arc(avatarCx, midY, avatarR, 0, Math.PI * 2);
      ctx.strokeStyle = tokenWithAlpha(tokens.gold, 0.75);
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Scoreboard Points Tile (opposite side)
    const scoreW = Math.round(hr.height * 1.95);
    const scoreH = Math.round(hr.height * 0.72);
    const scoreX = isAr ? hr.x + 14 : hr.x + hr.width - 14 - scoreW;
    const scoreY = midY - scoreH / 2;
    drawRoundedRect(ctx, scoreX, scoreY, scoreW, scoreH, 14);
    const ptsGrad = ctx.createLinearGradient(scoreX, scoreY, scoreX + scoreW, scoreY);
    ptsGrad.addColorStop(0, tokens.pitch);
    ptsGrad.addColorStop(1, tokens.skyBright);
    ctx.fillStyle = ptsGrad;
    ctx.fill();

    ctx.fillStyle = tokens.navyDeep;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const ptsStr =
      gw.transferCost > 0
        ? `${gw.gwPoints} (-${gw.transferCost})`
        : String(gw.gwPoints);
    drawShrinkToFitText(
      ctx,
      ptsStr,
      scoreX + scoreW / 2,
      scoreY + scoreH * 0.42,
      scoreW - 14,
      Math.round(scoreH * 0.48),
      15,
      900,
      latinHeadingFont
    );
    ctx.font = fontSpec(800, Math.round(scoreH * 0.23), bodyFont);
    ctx.fillText(copy.pointsShort, scoreX + scoreW / 2, scoreY + scoreH * 0.8);

    // GW Pill + Optional Chip Pill + Enlarged Star Name
    const gwPillW = Math.round(hr.height * 1.65);
    const gwPillH = Math.round(hr.height * 0.48);
    const gwPillY = midY - gwPillH / 2;
    const gwPillX = isAr
      ? hasUploadedPhoto
        ? avatarCx - avatarR - 14 - gwPillW
        : hr.x + hr.width - 18 - gwPillW
      : hasUploadedPhoto
        ? avatarCx + avatarR + 14
        : hr.x + 18;

    drawRoundedRect(ctx, gwPillX, gwPillY, gwPillW, gwPillH, gwPillH / 2);
    ctx.fillStyle = tokens.pitch;
    ctx.fill();
    ctx.fillStyle = tokens.navyDeep;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    drawShrinkToFitText(
      ctx,
      gwText,
      gwPillX + gwPillW / 2,
      midY + 1,
      gwPillW - 14,
      Math.round(hr.height * 0.27),
      13,
      900,
      bodyFont
    );

    const titleLine = chipLabel ? `${starName} · ${chipLabel}` : starName;
    const titleFontSize = Math.round(hr.height * 0.5);
    ctx.fillStyle = tokens.white;
    if (isAr) {
      ctx.textAlign = "right";
      const maxTitleW = Math.max(140, gwPillX - (scoreX + scoreW) - 28);
      drawShrinkToFitText(
        ctx,
        titleLine,
        gwPillX - 16,
        midY + 1,
        maxTitleW,
        titleFontSize,
        18,
        900,
        headingFont
      );
    } else {
      ctx.textAlign = "left";
      const tx = gwPillX + gwPillW + 16;
      const maxTitleW = Math.max(140, scoreX - tx - 20);
      drawShrinkToFitText(
        ctx,
        titleLine,
        tx,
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

  // 3. Shared DoctorFPL 3D Stadium Pitch + 3D Box Goal + Angled LED Ad Boards + Bench Dugout
  drawDoctorStadiumPitch({
    ctx,
    pitch: layout.pitch,
    tokens,
    latinFont: latinBodyFont,
    latinHeadingFont,
    bodyFont,
    isAr,
  });

  // 4. Map all 15 players onto deterministic slots
  const gkp = gw.starters.filter((p) => p.positionId === 1);
  const def = gw.starters.filter((p) => p.positionId === 2);
  const mid = gw.starters.filter((p) => p.positionId === 3);
  const fwd = gw.starters.filter((p) => p.positionId === 4);

  const slotPairs: Array<{
    uid: string;
    player: ExclusivePitchPlayer;
    isBench: boolean;
  }> = [
    ...gkp.map((p, i) => ({ uid: `gkp_${i}`, player: p, isBench: false })),
    ...def.map((p, i) => ({ uid: `def_${i}`, player: p, isBench: false })),
    ...mid.map((p, i) => ({ uid: `mid_${i}`, player: p, isBench: false })),
    ...fwd.map((p, i) => ({ uid: `fwd_${i}`, player: p, isBench: false })),
    ...gw.bench.slice(0, 4).map((p, i) => ({
      uid: `bench_${i}`,
      player: p,
      isBench: true,
    })),
  ];

  const loadedPhotos = await Promise.all(
    slotPairs.map(({ player }) => loadPitchPhoto(player))
  );

  // 5. Draw all 15 Player Cards
  for (let i = 0; i < slotPairs.length; i++) {
    const { uid, player, isBench } = slotPairs[i]!;
    const rect = layout.cardsByUid[uid];
    if (!rect) continue;
    const photo = loadedPhotos[i]!;
    const isTripleCaptain = player.isCaptain && gw.activeChip === "TC";

    ctx.save();
    if (isBench && gw.activeChip !== "BB") {
      ctx.globalAlpha = 0.92;
    }

    const subH = Math.max(rect.sublineHeight, Math.round(rect.height * 0.165));
    const nameH = rect.nameBarHeight;
    const photoH = Math.max(48, rect.height - nameH - subH);

    drawRoundedRect(ctx, rect.x, rect.y, rect.width, rect.height, rect.radius);
    const cardBg = ctx.createLinearGradient(
      rect.x,
      rect.y,
      rect.x,
      rect.y + photoH
    );
    cardBg.addColorStop(0, tokenWithAlpha(tokens.white, 0.22));
    cardBg.addColorStop(1, tokenWithAlpha(tokens.white, 0.08));
    ctx.fillStyle = cardBg;
    ctx.fill();

    ctx.save();
    drawRoundedRect(ctx, rect.x, rect.y, rect.width, rect.height, rect.radius);
    ctx.clip();

    if (photo.img && photo.img.naturalWidth > 0) {
      const iw = photo.img.naturalWidth;
      const ih = photo.img.naturalHeight;
      ctx.save();
      ctx.beginPath();
      ctx.rect(rect.x, rect.y, rect.width, photoH);
      ctx.clip();

      if (photo.isPlaceholder) {
        const targetH = photoH * 0.84;
        const targetW = Math.min(rect.width * 0.84, (iw / ih) * targetH);
        const drawH = (ih / iw) * targetW;
        const dx = rect.x + (rect.width - targetW) / 2;
        const dy = rect.y + (photoH - drawH) / 2;
        ctx.drawImage(photo.img, dx, dy, targetW, drawH);
      } else {
        const drawH = photoH * 1.16;
        const drawW = (iw / ih) * drawH;
        const dx = rect.x + (rect.width - drawW) / 2;
        const dy = rect.y + photoH * 0.02;
        ctx.drawImage(photo.img, dx, dy, drawW, drawH);
      }
      ctx.restore();
    }

    // Crisp White Nameplate
    const nameY = rect.y + photoH;
    ctx.fillStyle = tokens.white;
    ctx.fillRect(rect.x, nameY, rect.width, nameH);

    ctx.fillStyle = tokens.navyDeep;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    drawShrinkToFitText(
      ctx,
      formatDreamTeamCardName(player.webName),
      rect.x + rect.width / 2,
      nameY + nameH / 2 + 1,
      rect.width - 12,
      Math.round(nameH * 0.56),
      11,
      800,
      latinBodyFont
    );

    // Bottom Points Bar (Generous height & vertically centered digits)
    const subY = nameY + nameH;
    if (player.isCaptain) {
      const capGrad = ctx.createLinearGradient(
        rect.x,
        subY,
        rect.x + rect.width,
        subY
      );
      capGrad.addColorStop(0, tokens.pitch);
      capGrad.addColorStop(1, tokens.dreamStarFill);
      ctx.fillStyle = capGrad;
    } else {
      ctx.fillStyle = isBench && gw.activeChip !== "BB" ? tokens.navyDeep : tokens.navy;
    }
    ctx.fillRect(rect.x, subY, rect.width, subH);

    ctx.fillStyle = player.isCaptain ? tokens.navyDeep : tokens.white;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    drawShrinkToFitText(
      ctx,
      String(player.displayPoints),
      rect.x + rect.width / 2,
      subY + subH / 2 + 1,
      rect.width - 12,
      Math.round(subH * 0.62),
      11,
      900,
      latinHeadingFont
    );

    ctx.restore();

    // Card Border
    drawRoundedRect(ctx, rect.x, rect.y, rect.width, rect.height, rect.radius);
    ctx.strokeStyle = player.isCaptain
      ? tokens.pitch
      : tokenWithAlpha(tokens.white, 0.32);
    ctx.lineWidth = player.isCaptain ? 2.6 : 1.5;
    ctx.stroke();

    // Captain / Vice Circle Badge
    if (player.isCaptain || player.isVice) {
      const badgeR = Math.max(12, Math.round(rect.width * 0.105));
      const bx = rect.x + rect.width - badgeR - 6;
      const by = rect.y + badgeR + 6;
      ctx.beginPath();
      ctx.arc(bx, by, badgeR, 0, Math.PI * 2);
      ctx.fillStyle = isTripleCaptain ? tokens.gold : tokens.navyDeep;
      ctx.fill();
      ctx.strokeStyle = isTripleCaptain
        ? tokens.white
        : player.isCaptain
          ? tokens.pitch
          : tokenWithAlpha(tokens.white, 0.55);
      ctx.lineWidth = 1.6;
      ctx.stroke();

      ctx.fillStyle = isTripleCaptain
        ? tokens.navyDeep
        : player.isCaptain
          ? tokens.pitch
          : tokens.white;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = fontSpec(900, Math.round(badgeR * 1.15), latinHeadingFont);
      ctx.fillText(
        isTripleCaptain
          ? "TC" // i18n-exempt: universal FPL Triple Captain code
          : player.isCaptain
            ? "C" // i18n-exempt: universal FPL Captain code
            : "V", // i18n-exempt: universal FPL Vice-Captain code
        bx,
        by + 1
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

  return {
    blob,
    dataUrl: canvas.toDataURL("image/png"),
    filename: `doctorfpl-${star.slug}-gw${gw.gameweekId}-${graphicLocale}.png`,
  };
}
