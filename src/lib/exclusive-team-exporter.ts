"use client";

import { LION_CROWN_D } from "@/components/brand-icons";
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
  loadTeamBadgeImg,
  type StudioExportResult,
} from "@/lib/studio-exporter";
import { drawDoctorStadiumPitch } from "@/lib/studio-team-exporter";
import {
  computeTeamRevealLayout,
  pitchSpanAtY,
  type TeamCardRect,
  type TeamPitchGeometry,
} from "@/lib/studio-team-layout";
import {
  readStudioTokens,
  resolveFdrColors,
  tokenWithAlpha,
  type ResolvedStudioTokens,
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
  const sameOriginR2 = /^https:\/\/doctorfpl\.com(\/r2\/media\/avatars\/[a-zA-Z0-9/_.-]+\.(?:png|webp|jpe?g|avif))$/i.exec(
    photoUrl
  );
  if (sameOriginR2?.[1]) {
    return sameOriginR2[1];
  }
  if (
    /^https:\/\/(?:cdn\.doctorfpl\.com|[a-z0-9.-]+\.r2\.dev)\/media\/avatars\//i.test(
      photoUrl
    )
  ) {
    return proxyRemoteImageUrl(photoUrl);
  }
  return null;
}

/**
 * Draws the Exclusive Star's broadcast portrait medallion inside the open upper
 * turf pocket beside the Goalkeeper (`gkp_0`), balanced on the name/start side
 * (upper-left in EN, upper-right in AR) with guaranteed zero-collision clearance
 * across all 8 FPL formations.
 */
function drawPitchStarPortraitMedallion(params: {
  ctx: CanvasRenderingContext2D;
  pitch: TeamPitchGeometry;
  gkpRect: TeamCardRect;
  defRect: TeamCardRect | undefined;
  star: ExclusiveStarPublicProfile;
  avatarImg: HTMLImageElement | null;
  clubBadgeImg: HTMLImageElement | null;
  tokens: ResolvedStudioTokens;
  isAr: boolean;
  latinHeadingFont: string;
  bodyFont: string;
  allTimeLabel: string;
}) {
  const {
    ctx,
    pitch,
    gkpRect,
    defRect,
    star,
    avatarImg,
    clubBadgeImg,
    tokens,
    isAr,
    latinHeadingFont,
    bodyFont,
    allTimeLabel,
  } = params;

  const hasUploadedPhoto = Boolean(avatarImg && avatarImg.naturalWidth > 0);
  const isAllTimeLegend =
    star.category === "ALL_TIME" || star.allTimeRank !== null;

  // Only draw when there is either a real uploaded photo OR an All-Time Legend rank crest
  if (!hasUploadedPhoto && star.allTimeRank === null) return;

  const pocketTopY = pitch.topY + 14;
  const pocketBottomY = defRect
    ? Math.min(gkpRect.y + gkpRect.height + 4, defRect.y - 16)
    : gkpRect.y + gkpRect.height;
  const cy = Math.round((pocketTopY + pocketBottomY) / 2);

  const span = pitchSpanAtY(pitch, cy);
  const touchlineMargin = 30;
  const gkpMargin = 24;
  const pocketLeft = isAr
    ? gkpRect.x + gkpRect.width + gkpMargin
    : span.leftX + touchlineMargin;
  const pocketRight = isAr
    ? span.rightX - touchlineMargin
    : gkpRect.x - gkpMargin;

  const availW = pocketRight - pocketLeft;
  const availH = pocketBottomY - pocketTopY;
  if (availW < 104 || availH < 104) return;

  const cx = Math.round((pocketLeft + pocketRight) / 2);
  const diameter = Math.min(
    176,
    Math.floor(Math.min(availH - 12, availW - 18) * 0.92)
  );
  const radius = diameter / 2;

  ctx.save();

  // 1. Soft grounded turf shadow beneath the broadcast medallion
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(
    cx,
    cy + radius + 6,
    radius * 0.78,
    radius * 0.16,
    0,
    0,
    Math.PI * 2
  );
  ctx.fillStyle = tokenWithAlpha(tokens.navyDeep, 0.34);
  ctx.fill();
  ctx.restore();

  // 2. Translucent frosted broadcast outer halo ring (lifts off the stadium grass)
  ctx.save();
  ctx.shadowColor = tokenWithAlpha(tokens.navyDeep, 0.44);
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 9;
  ctx.beginPath();
  ctx.arc(cx, cy, radius + 7.5, 0, Math.PI * 2);
  ctx.fillStyle = tokenWithAlpha(tokens.white, 0.14);
  ctx.fill();
  ctx.restore();

  ctx.beginPath();
  ctx.arc(cx, cy, radius + 7.5, 0, Math.PI * 2);
  ctx.strokeStyle = isAllTimeLegend
    ? tokenWithAlpha(tokens.gold, 0.42)
    : tokenWithAlpha(tokens.white, 0.32);
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // 3. Metallic Primary Accent Bezel Ring (Gold for All-Time Legends, Pitch-Sky for Creators/Footballers)
  const ringGrad = ctx.createLinearGradient(
    cx - radius,
    cy - radius,
    cx + radius,
    cy + radius
  );
  if (isAllTimeLegend) {
    ringGrad.addColorStop(0, tokens.gold);
    ringGrad.addColorStop(0.5, tokens.dreamStarFill);
    ringGrad.addColorStop(1, tokens.gold);
  } else {
    ringGrad.addColorStop(0, tokens.pitch);
    ringGrad.addColorStop(0.52, tokens.skyBright);
    ringGrad.addColorStop(1, tokens.pitch);
  }
  ctx.beginPath();
  ctx.arc(cx, cy, radius + 2, 0, Math.PI * 2);
  ctx.strokeStyle = ringGrad;
  ctx.lineWidth = 4.6;
  ctx.stroke();

  // 4. Portrait Interior (Real Uploaded Photo OR Royal Gold Hall-of-Fame Legend Crest)
  const innerR = radius - 1.5;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();

  if (hasUploadedPhoto && avatarImg) {
    // Base backdrop for transparent PNG/WebP cutouts
    const photoBg = ctx.createRadialGradient(
      cx,
      cy - innerR * 0.25,
      8,
      cx,
      cy,
      innerR * 1.1
    );
    photoBg.addColorStop(0, tokens.navyLight);
    photoBg.addColorStop(1, tokens.navyDeep);
    ctx.fillStyle = photoBg;
    ctx.fillRect(cx - innerR, cy - innerR, innerR * 2, innerR * 2);

    // Cover-fit with gentle top bias so heads/faces are framed naturally
    const innerD = innerR * 2;
    const ratio = Math.max(
      innerD / avatarImg.naturalWidth,
      innerD / avatarImg.naturalHeight
    );
    const dw = avatarImg.naturalWidth * ratio;
    const dh = avatarImg.naturalHeight * ratio;
    const dx = cx - dw / 2;
    const dy = cy - innerR - Math.max(0, dh - innerD) * 0.14;
    ctx.drawImage(avatarImg, dx, dy, dw, dh);
  } else if (star.allTimeRank !== null) {
    // Hall-of-Fame Legend Medallion (when no real photo is uploaded)
    const crestBg = ctx.createRadialGradient(
      cx,
      cy - innerR * 0.35,
      6,
      cx,
      cy,
      innerR * 1.15
    );
    crestBg.addColorStop(0, tokens.navyLight);
    crestBg.addColorStop(0.65, tokens.navy);
    crestBg.addColorStop(1, tokens.navyDeep);
    ctx.fillStyle = crestBg;
    ctx.fillRect(cx - innerR, cy - innerR, innerR * 2, innerR * 2);

    // Subtle geometric inner pitch arc
    ctx.beginPath();
    ctx.arc(cx, cy, innerR * 0.78, 0, Math.PI * 2);
    ctx.strokeStyle = tokenWithAlpha(tokens.gold, 0.22);
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // DoctorFPL Crown Silhouette in Royal Gold (exact path bbox: x=66..190, y=8..57)
    const crownH = Math.round(innerR * 0.3);
    const crownScale = crownH / 49;
    const crownW = 124 * crownScale;
    ctx.save();
    ctx.translate(cx - crownW / 2, cy - innerR * 0.54);
    ctx.scale(crownScale, crownScale);
    ctx.translate(-66, -8);
    ctx.fillStyle = tokens.gold;
    ctx.fill(new Path2D(LION_CROWN_D), "evenodd");
    ctx.restore();

    // Bold All-Time Rank Number
    ctx.fillStyle = tokens.white;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    drawShrinkToFitText(
      ctx,
      `#${star.allTimeRank}`,
      cx,
      cy + innerR * 0.08,
      innerR * 1.48,
      Math.round(innerR * 0.52),
      22,
      900,
      latinHeadingFont
    );

    // Category micro-caption
    ctx.fillStyle = tokens.gold;
    drawShrinkToFitText(
      ctx,
      allTimeLabel,
      cx,
      cy + innerR * 0.54,
      innerR * 1.32,
      Math.round(innerR * 0.19),
      10,
      800,
      bodyFont
    );
  }

  // Subtle top glass rim sheen
  const sheen = ctx.createLinearGradient(cx, cy - innerR, cx, cy - innerR * 0.2);
  sheen.addColorStop(0, tokenWithAlpha(tokens.white, 0.22));
  sheen.addColorStop(1, tokenWithAlpha(tokens.white, 0));
  ctx.fillStyle = sheen;
  ctx.fillRect(cx - innerR, cy - innerR, innerR * 2, innerR * 0.8);

  ctx.restore();

  // Crisp inner navy hairline separating the metallic bezel from the portrait
  ctx.beginPath();
  ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
  ctx.strokeStyle = tokenWithAlpha(tokens.navyDeep, 0.72);
  ctx.lineWidth = 2.2;
  ctx.stroke();

  // 5. Optional Rim Accent Badge:
  //    - Footballers: crisp circular Premier League club badge on bottom-outer rim
  //    - All-Time with photo: compact Royal Gold `#rank` pill on bottom center rim
  if (hasUploadedPhoto && star.allTimeRank !== null) {
    const pillW = Math.round(diameter * 0.42);
    const pillH = 26;
    const pillX = Math.round(cx - pillW / 2);
    const pillY = Math.round(cy + radius - pillH * 0.48);

    drawRoundedRect(ctx, pillX, pillY, pillW, pillH, pillH / 2);
    ctx.fillStyle = tokens.navyDeep;
    ctx.fill();
    ctx.strokeStyle = tokens.gold;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = tokens.gold;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    drawShrinkToFitText(
      ctx,
      `#${star.allTimeRank}`,
      cx,
      pillY + pillH / 2 + 0.5,
      pillW - 12,
      14,
      11,
      900,
      latinHeadingFont
    );
  } else if (
    hasUploadedPhoto &&
    star.category === "FOOTBALLERS" &&
    clubBadgeImg &&
    clubBadgeImg.naturalWidth > 0
  ) {
    const badgeR = Math.round(radius * 0.27);
    const angle = isAr ? (Math.PI * 3) / 4 : Math.PI / 4;
    const bx = Math.round(cx + Math.cos(angle) * (radius + 1));
    const by = Math.round(cy + Math.sin(angle) * (radius + 1));

    ctx.save();
    ctx.shadowColor = tokenWithAlpha(tokens.navyDeep, 0.42);
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 3;
    ctx.beginPath();
    ctx.arc(bx, by, badgeR, 0, Math.PI * 2);
    ctx.fillStyle = tokens.white;
    ctx.fill();
    ctx.restore();

    ctx.beginPath();
    ctx.arc(bx, by, badgeR, 0, Math.PI * 2);
    ctx.strokeStyle = tokens.navyDeep;
    ctx.lineWidth = 2.2;
    ctx.stroke();

    const imgBox = badgeR * 1.48;
    const iw = clubBadgeImg.naturalWidth;
    const ih = clubBadgeImg.naturalHeight;
    const scale = Math.min(imgBox / iw, imgBox / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    ctx.drawImage(clubBadgeImg, bx - dw / 2, by - dh / 2, dw, dh);
  }

  ctx.restore();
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
  const [avatarImg, clubBadgeImg] = await Promise.all([
    avatarExportUrl ? loadImage(avatarExportUrl, false) : Promise.resolve(null),
    star.category === "FOOTBALLERS" && star.clubCode
      ? loadTeamBadgeImg(star.clubCode)
      : Promise.resolve(null),
  ]);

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
    const outerPad = 14;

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
    const identityStartEdge = isAr ? hr.x + hr.width - 18 : hr.x + 18;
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

  // 3b. Exclusive Star Broadcast Portrait Medallion inside the open upper turf pocket beside GKP
  const gkpRect = layout.cardsByUid["gkp_0"];
  if (gkpRect) {
    drawPitchStarPortraitMedallion({
      ctx,
      pitch: layout.pitch,
      gkpRect,
      defRect: layout.cardsByUid["def_0"],
      star,
      avatarImg,
      clubBadgeImg,
      tokens,
      isAr,
      latinHeadingFont,
      bodyFont,
      allTimeLabel: copy.categories.allTime,
    });
  }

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

    // Bottom 3-State Strip: Live (Magenta-Orange) | Upcoming (Official FDR Opponent) | Finished (Captain Emerald / Navy)
    const matchState = player.matchState ?? "finished";
    const isLiveNow = matchState === "live";
    const isUpcoming = matchState === "upcoming";
    const subY = nameY + nameH;
    let bottomTextColor = tokens.white;
    const bottomText = isUpcoming
      ? (player.fixtureLabel ?? "—")
      : String(player.displayPoints);

    if (isLiveNow) {
      const liveGrad = ctx.createLinearGradient(
        rect.x,
        subY,
        rect.x + rect.width,
        subY
      );
      liveGrad.addColorStop(0, tokens.fplMagenta);
      liveGrad.addColorStop(0.52, tokens.plPink);
      liveGrad.addColorStop(1, tokens.plOrange);
      ctx.fillStyle = liveGrad;
      bottomTextColor = tokens.white;
    } else if (isUpcoming) {
      if (player.fixtureDifficulty !== null && player.fixtureDifficulty !== undefined) {
        const fdr = resolveFdrColors(player.fixtureDifficulty, tokens);
        ctx.fillStyle = fdr.bg;
        bottomTextColor = fdr.ink;
      } else {
        ctx.fillStyle = tokens.slate700;
        bottomTextColor = tokens.white;
      }
    } else if (player.isCaptain) {
      const capGrad = ctx.createLinearGradient(
        rect.x,
        subY,
        rect.x + rect.width,
        subY
      );
      capGrad.addColorStop(0, tokens.pitch);
      capGrad.addColorStop(1, tokens.dreamStarFill);
      ctx.fillStyle = capGrad;
      bottomTextColor = tokens.navyDeep;
    } else {
      ctx.fillStyle = isBench && gw.activeChip !== "BB" ? tokens.navyDeep : tokens.navy;
      bottomTextColor = tokens.white;
    }
    ctx.fillRect(rect.x, subY, rect.width, subH);

    ctx.fillStyle = bottomTextColor;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    drawShrinkToFitText(
      ctx,
      bottomText,
      rect.x + rect.width / 2,
      subY + subH / 2 + 1,
      rect.width - 10,
      isUpcoming ? Math.round(subH * 0.52) : Math.round(subH * 0.62),
      10,
      isUpcoming ? 800 : 900,
      isUpcoming ? latinBodyFont : latinHeadingFont
    );

    ctx.restore();

    // Card Border (Live magenta-orange glow > Captain emerald > standard glass)
    drawRoundedRect(ctx, rect.x, rect.y, rect.width, rect.height, rect.radius);
    if (isLiveNow) {
      const borderGrad = ctx.createLinearGradient(
        rect.x,
        rect.y,
        rect.x + rect.width,
        rect.y + rect.height
      );
      borderGrad.addColorStop(0, tokens.fplMagenta);
      borderGrad.addColorStop(1, tokens.plOrange);
      ctx.strokeStyle = borderGrad;
      ctx.lineWidth = 2.6;
    } else if (player.isCaptain) {
      ctx.strokeStyle = tokens.pitch;
      ctx.lineWidth = 2.6;
    } else {
      ctx.strokeStyle = tokenWithAlpha(tokens.white, 0.32);
      ctx.lineWidth = 1.5;
    }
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
