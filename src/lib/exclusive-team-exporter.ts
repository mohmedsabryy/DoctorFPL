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

  // 2. Broadcast Header Bar (Star Identity + GW/Chip Badges + Scoreboard Tiles: GW Points, Total Points & Overall Rank)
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
    const avatarSize = Math.round(hr.height * 0.74);
    const avatarR = avatarSize / 2;
    const outerPad = 14;
    const avatarCx = isAr
      ? hr.x + hr.width - outerPad - avatarR
      : hr.x + outerPad + avatarR;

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
      ctx.strokeStyle = tokenWithAlpha(tokens.gold, 0.78);
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Scoreboard KPI Tiles (opposite side of star identity):
    // - GW Points (primary emerald-sky highlight)
    // - Total Points (frosted glass)
    // - Overall Rank (frosted glass with pitch accent, hidden when Privacy Shield is active)
    const showRank =
      !star.privacyShield && gw.overallRank !== null && gw.overallRank > 0;
    const tileH = Math.round(hr.height * 0.74);
    const tileY = midY - tileH / 2;
    const tileGap = 8;
    const gwTileW = 122;
    const totalTileW = 118;
    const rankTileW = 140;

    type ScoreTileSpec = {
      width: number;
      value: string;
      label: string;
      variant: "primary" | "total" | "rank";
    };

    const gwPtsStr =
      gw.transferCost > 0
        ? `${gw.gwPoints} (-${gw.transferCost})`
        : String(gw.gwPoints);
    const totalPtsStr = gw.totalPoints.toLocaleString("en-US");
    const rankStr =
      showRank && gw.overallRank !== null
        ? gw.overallRank.toLocaleString("en-US")
        : "";

    // Order from inner (next to identity) -> outer (edge of header bar)
    const tilesInnerToOuter: ScoreTileSpec[] = [
      {
        width: gwTileW,
        value: gwPtsStr,
        label: copy.gwPointsLabel,
        variant: "primary",
      },
      {
        width: totalTileW,
        value: totalPtsStr,
        label: copy.totalPointsLabel,
        variant: "total",
      },
      ...(showRank
        ? [
            {
              width: rankTileW,
              value: rankStr,
              label: copy.overallRankLabel,
              variant: "rank" as const,
            },
          ]
        : []),
    ];

    const totalTilesW =
      tilesInnerToOuter.reduce((sum, t) => sum + t.width, 0) +
      tileGap * (tilesInnerToOuter.length - 1);

    // Visual left-to-right order of the tile cluster:
    // - LTR (right edge): [GW Points] [Total Points] [Overall Rank]
    // - RTL (left edge):  [Overall Rank] [Total Points] [GW Points]
    const tilesLeftToRight = isAr
      ? [...tilesInnerToOuter].reverse()
      : tilesInnerToOuter;

    let cursorX = isAr
      ? hr.x + outerPad
      : hr.x + hr.width - outerPad - totalTilesW;

    for (const tile of tilesLeftToRight) {
      drawRoundedRect(ctx, cursorX, tileY, tile.width, tileH, 13);
      if (tile.variant === "primary") {
        const ptsGrad = ctx.createLinearGradient(
          cursorX,
          tileY,
          cursorX + tile.width,
          tileY
        );
        ptsGrad.addColorStop(0, tokens.pitch);
        ptsGrad.addColorStop(1, tokens.skyBright);
        ctx.fillStyle = ptsGrad;
        ctx.fill();
      } else {
        ctx.fillStyle = tokenWithAlpha(tokens.white, 0.08);
        ctx.fill();
        ctx.strokeStyle =
          tile.variant === "rank"
            ? tokenWithAlpha(tokens.pitch, 0.38)
            : tokenWithAlpha(tokens.white, 0.18);
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }

      const cx = cursorX + tile.width / 2;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle =
        tile.variant === "primary"
          ? tokens.navyDeep
          : tile.variant === "rank"
            ? tokens.pitch
            : tokens.white;
      drawShrinkToFitText(
        ctx,
        tile.value,
        cx,
        tileY + tileH * 0.39,
        tile.width - 14,
        tile.variant === "primary"
          ? Math.round(tileH * 0.45)
          : Math.round(tileH * 0.41),
        13,
        900,
        latinHeadingFont
      );

      ctx.fillStyle =
        tile.variant === "primary"
          ? tokenWithAlpha(tokens.navyDeep, 0.88)
          : tokenWithAlpha(tokens.white, 0.72);
      drawShrinkToFitText(
        ctx,
        tile.label,
        cx,
        tileY + tileH * 0.78,
        tile.width - 10,
        Math.round(tileH * 0.21),
        9,
        tile.variant === "primary" ? 800 : 700,
        bodyFont
      );

      cursorX += tile.width + tileGap;
    }

    // Two-Tier Star Identity Stack (Top: Star Name | Bottom: GW Pill + Optional Active Chip Pill)
    const identityStartEdge = isAr
      ? hasUploadedPhoto
        ? avatarCx - avatarR - 14
        : hr.x + hr.width - 18
      : hasUploadedPhoto
        ? avatarCx + avatarR + 14
        : hr.x + 18;
    const tilesBoundaryEdge = isAr
      ? hr.x + outerPad + totalTilesW + 16
      : hr.x + hr.width - outerPad - totalTilesW - 16;
    const maxIdentityW = Math.max(
      140,
      Math.abs(identityStartEdge - tilesBoundaryEdge)
    );

    const nameY = hr.y + Math.round(hr.height * 0.34);
    ctx.fillStyle = tokens.white;
    ctx.textBaseline = "middle";
    ctx.textAlign = isAr ? "right" : "left";
    drawShrinkToFitText(
      ctx,
      starName,
      identityStartEdge,
      nameY,
      maxIdentityW,
      Math.round(hr.height * 0.39),
      16,
      900,
      headingFont
    );

    // Bottom badge row: GW Pill + Optional Active Chip Pill
    const pillH = Math.round(hr.height * 0.29);
    const pillY = hr.y + Math.round(hr.height * 0.72) - pillH / 2;
    const pillFontSize = Math.max(11, Math.round(pillH * 0.56));
    ctx.font = fontSpec(800, pillFontSize, bodyFont);
    const gwPillW = Math.min(
      Math.round(maxIdentityW * 0.55),
      Math.max(88, Math.ceil(ctx.measureText(gwText).width) + 22)
    );
    const gwPillX = isAr
      ? identityStartEdge - gwPillW
      : identityStartEdge;

    drawRoundedRect(ctx, gwPillX, pillY, gwPillW, pillH, pillH / 2);
    ctx.fillStyle = tokens.pitch;
    ctx.fill();
    ctx.fillStyle = tokens.navyDeep;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    drawShrinkToFitText(
      ctx,
      gwText,
      gwPillX + gwPillW / 2,
      pillY + pillH / 2 + 0.5,
      gwPillW - 12,
      pillFontSize,
      10,
      900,
      bodyFont
    );

    if (chipLabel) {
      const remainingPillW = maxIdentityW - gwPillW - 8;
      if (remainingPillW >= 64) {
        ctx.font = fontSpec(800, pillFontSize, bodyFont);
        const chipPillW = Math.min(
          remainingPillW,
          Math.max(64, Math.ceil(ctx.measureText(chipLabel).width) + 20)
        );
        const chipPillX = isAr
          ? gwPillX - 8 - chipPillW
          : gwPillX + gwPillW + 8;

        drawRoundedRect(ctx, chipPillX, pillY, chipPillW, pillH, pillH / 2);
        ctx.fillStyle = tokenWithAlpha(tokens.gold, 0.22);
        ctx.fill();
        ctx.strokeStyle = tokenWithAlpha(tokens.gold, 0.65);
        ctx.lineWidth = 1.2;
        ctx.stroke();

        ctx.fillStyle = tokens.gold;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        drawShrinkToFitText(
          ctx,
          chipLabel,
          chipPillX + chipPillW / 2,
          pillY + pillH / 2 + 0.5,
          chipPillW - 12,
          pillFontSize,
          10,
          800,
          bodyFont
        );
      }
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
