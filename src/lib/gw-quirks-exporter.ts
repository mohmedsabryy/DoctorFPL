"use client";

import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { formatDreamTeamCardName } from "@/lib/dream-team-engine";
import {
  formatExclusiveCompactDelta,
  type ExclusiveChipCode,
  type ExclusivePitchPlayer,
} from "@/lib/exclusive-teams-types";
import type { GwQuirkWinner } from "@/lib/gw-quirks-types";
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
import { readStudioTokens, tokenWithAlpha } from "@/lib/studio-tokens";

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
 * Renders a 2x Retina broadcast-grade GW Quirks PNG card (`1080×1394` CSS px
 * rendered at `2160×2788`):
 * - Clean, balanced Royal Navy Broadcast Header above the 3D Stadium Pitch:
 *   - Start Side: Prominent Category Pill (`أقل تشكيلة` / `أعلى دكة` / `بدون تبديلات`)
 *     + GW Pill + Optional Active Chip Pill, LARGE Manager Name, Country Flag & Name
 *     + Team Name.
 *   - End Side: Strictly 2 spacious KPI tiles (Hero Score/Rank + Overall Rank Drop/GW Points),
 *     omitting GW Rank & Total Points for instant social-media readability.
 * - Full 15-player DoctorFPL 3D Stadium Pitch (`11 Starters + 4 Bench Dugout`).
 */
export async function exportGwQuirksGraphic(params: {
  winner: GwQuirkWinner;
  cohortSize: number;
  graphicLocale: Locale;
}): Promise<StudioExportResult> {
  const { winner, graphicLocale } = params;
  const dict = getDictionary(graphicLocale);
  const copy = dict.gwQuirks;
  const exCopy = dict.exclusiveTeams;
  const isAr = graphicLocale === "ar";
  const tokens = readStudioTokens();

  const layout = computeTeamRevealLayout({
    format: "portrait",
    formation: winner.formation,
    showBench: true,
    hasHeader: true,
    hasSubline: true,
  });

  const extraHeaderH = 44;
  const W = layout.canvasWidth;
  const H = layout.canvasHeight + extraHeaderH;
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
  const bodyFont = isAr
    ? // i18n-exempt: CSS font family stack
      "IBM Plex Sans Arabic, system-ui, sans-serif"
    : latinBodyFont;

  if (typeof document !== "undefined" && document.fonts?.ready) {
    await document.fonts.ready;
  }

  // 1. Royal Broadcast Navy Backdrop
  drawStudioBackground(ctx, W, H, "doctor_navy", tokens, null);

  // Load country flag via same-origin proxy (zero CORS taint)
  const flagUrl = winner.countryIso
    ? proxyRemoteImageUrl(
        `https://flagcdn.com/w80/${winner.countryIso.toLowerCase()}.png`
      )
    : null;

  const gkp = winner.starters.filter((p) => p.positionId === 1);
  const def = winner.starters.filter((p) => p.positionId === 2);
  const mid = winner.starters.filter((p) => p.positionId === 3);
  const fwd = winner.starters.filter((p) => p.positionId === 4);

  const slotPairs: Array<{
    uid: string;
    player: ExclusivePitchPlayer;
    isBench: boolean;
  }> = [
    ...gkp.map((p, i) => ({ uid: `gkp_${i}`, player: p, isBench: false })),
    ...def.map((p, i) => ({ uid: `def_${i}`, player: p, isBench: false })),
    ...mid.map((p, i) => ({ uid: `mid_${i}`, player: p, isBench: false })),
    ...fwd.map((p, i) => ({ uid: `fwd_${i}`, player: p, isBench: false })),
    ...winner.bench.slice(0, 4).map((p, i) => ({
      uid: `bench_${i}`,
      player: p,
      isBench: true,
    })),
  ];

  const [flagImg, loadedPhotos] = await Promise.all([
    flagUrl ? loadImage(flagUrl, false) : Promise.resolve(null),
    Promise.all(slotPairs.map(({ player }) => loadPitchPhoto(player))),
  ]);

  const accentColor =
    winner.category === "worst_team"
      ? tokens.danger
      : winner.category === "highest_bench"
        ? tokens.gold
        : tokens.pitch;

  // Crisp, prominent category badge label (`أقل تشكيلة` / `أعلى دكة` / `بدون تبديلات`)
  const categoryLabel =
    winner.category === "worst_team"
      ? copy.tabs.worstTeam
      : winner.category === "highest_bench"
        ? copy.tabs.highestBench
        : copy.tabs.noTransfers;

  const gwText = format(copy.titleWithGw, { gw: winner.gameweekId });
  const chipLabel = chipShortLabel(winner.activeChip, exCopy);

  // 2. Clean, Balanced Single-Band Broadcast Header (Zero Overflow, 2 Spacious KPI Tiles)
  if (layout.headerRect) {
    const hr = {
      x: layout.headerRect.x,
      y: layout.headerRect.y,
      width: layout.headerRect.width,
      height: layout.headerRect.height + extraHeaderH - 8,
    };

    ctx.save();
    drawRoundedRect(ctx, hr.x, hr.y, hr.width, hr.height, 24);
    const barGrad = ctx.createLinearGradient(
      hr.x,
      hr.y,
      hr.x + hr.width,
      hr.y + hr.height
    );
    barGrad.addColorStop(0, tokenWithAlpha(tokens.navyDeep, 0.96));
    barGrad.addColorStop(0.55, tokenWithAlpha(tokens.navy, 0.94));
    barGrad.addColorStop(1, tokenWithAlpha(tokens.navyLight, 0.92));
    ctx.fillStyle = barGrad;
    ctx.fill();
    ctx.strokeStyle = tokenWithAlpha(accentColor, 0.58);
    ctx.lineWidth = 2;
    ctx.stroke();

    // Subtle top accent rim glow line
    ctx.save();
    drawRoundedRect(ctx, hr.x, hr.y, hr.width, hr.height, 24);
    ctx.clip();
    const rimGrad = ctx.createLinearGradient(hr.x, hr.y, hr.x + hr.width, hr.y);
    rimGrad.addColorStop(0, tokenWithAlpha(accentColor, 0));
    rimGrad.addColorStop(0.5, accentColor);
    rimGrad.addColorStop(1, tokenWithAlpha(accentColor, 0));
    ctx.fillStyle = rimGrad;
    ctx.fillRect(hr.x, hr.y, hr.width, 4);
    ctx.restore();

    const padX = 22;
    const tilePadY = 18;
    const tileH = hr.height - tilePadY * 2;
    const tileY = hr.y + tilePadY;
    const tileGap = 12;

    // 2a. End Side: 2 Tall, Spacious Broadcast KPI Tiles (No GW Rank, No Total Points)
    const isNoTransfers = winner.category === "no_transfers";
    const heroTileW = isNoTransfers ? 228 : 156;
    const secondTileW = isNoTransfers ? 148 : 228;
    const totalTilesW = heroTileW + secondTileW + tileGap;

    const tilesLeftX = isAr
      ? hr.x + padX
      : hr.x + hr.width - padX - totalTilesW;

    // Visual left-to-right order:
    // - AR (tiles on left):  [Second Tile] [Hero Tile]  <-- Hero sits closest to manager name
    // - EN (tiles on right): [Hero Tile] [Second Tile]  <-- Hero sits closest to manager name
    const heroX = isAr ? tilesLeftX + secondTileW + tileGap : tilesLeftX;
    const secondX = isAr ? tilesLeftX : tilesLeftX + heroTileW + tileGap;

    // --- HERO TILE ---
    drawRoundedRect(ctx, heroX, tileY, heroTileW, tileH, 16);
    if (winner.category === "worst_team") {
      const g = ctx.createLinearGradient(
        heroX,
        tileY,
        heroX + heroTileW,
        tileY + tileH
      );
      g.addColorStop(0, tokens.danger);
      g.addColorStop(1, tokens.fdr5);
      ctx.fillStyle = g;
      ctx.fill();
    } else if (winner.category === "highest_bench") {
      const g = ctx.createLinearGradient(
        heroX,
        tileY,
        heroX + heroTileW,
        tileY + tileH
      );
      g.addColorStop(0, tokens.gold);
      g.addColorStop(1, tokens.dreamStarFill);
      ctx.fillStyle = g;
      ctx.fill();
    } else {
      const g = ctx.createLinearGradient(
        heroX,
        tileY,
        heroX + heroTileW,
        tileY + tileH
      );
      g.addColorStop(0, tokens.pitch);
      g.addColorStop(1, tokens.skyBright);
      ctx.fillStyle = g;
      ctx.fill();
    }

    const heroCx = heroX + heroTileW / 2;
    const isHeroLight = winner.category !== "worst_team";
    const heroInk = isHeroLight ? tokens.navyDeep : tokens.white;
    const heroMuted = isHeroLight
      ? tokenWithAlpha(tokens.navyDeep, 0.84)
      : tokenWithAlpha(tokens.white, 0.88);

    const heroVal =
      winner.category === "worst_team"
        ? winner.transferCost > 0
          ? `${winner.netGwPoints} (-${winner.transferCost})`
          : String(winner.netGwPoints)
        : winner.category === "highest_bench"
          ? String(winner.pointsOnBench)
          : winner.overallRank !== null
            ? `#${winner.overallRank.toLocaleString("en-US")}`
            : "—";

    const heroLabel =
      winner.category === "worst_team"
        ? copy.kpis.gwNetPoints
        : winner.category === "highest_bench"
          ? copy.kpis.benchPoints
          : copy.kpis.overallRank;

    const heroSub =
      winner.category === "highest_bench"
        ? `${copy.kpis.gwPoints}: ${winner.gwPoints}`
        : winner.category === "no_transfers"
          ? copy.kpis.zeroTransfersSub
          : winner.transferCost > 0
            ? format(copy.kpis.gwGrossSub, {
                gross: winner.gwPoints,
                hit: winner.transferCost,
              })
            : null;

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.direction = "ltr";
    ctx.fillStyle = heroInk;
    drawShrinkToFitText(
      ctx,
      heroVal,
      heroCx,
      tileY + tileH * (heroSub ? 0.34 : 0.41),
      heroTileW - 18,
      isNoTransfers ? 34 : 42,
      18,
      900,
      latinHeadingFont
    );

    ctx.direction = isAr ? "rtl" : "ltr";
    ctx.fillStyle = heroMuted;
    drawShrinkToFitText(
      ctx,
      heroLabel,
      heroCx,
      tileY + tileH * (heroSub ? 0.65 : 0.77),
      heroTileW - 14,
      14.5,
      11,
      800,
      bodyFont
    );

    if (heroSub) {
      ctx.fillStyle = isHeroLight
        ? tokenWithAlpha(tokens.navyDeep, 0.92)
        : tokenWithAlpha(tokens.white, 0.9);
      drawShrinkToFitText(
        ctx,
        heroSub,
        heroCx,
        tileY + tileH * 0.86,
        heroTileW - 14,
        12,
        9.5,
        800,
        bodyFont
      );
    }

    // --- SECOND TILE (Overall Rank Progression on Worst/Bench | GW Points on No Transfers) ---
    drawRoundedRect(ctx, secondX, tileY, secondTileW, tileH, 16);
    ctx.fillStyle = tokenWithAlpha(tokens.white, 0.08);
    ctx.fill();
    ctx.strokeStyle = tokenWithAlpha(tokens.white, 0.18);
    ctx.lineWidth = 1.4;
    ctx.stroke();

    const secondCx = secondX + secondTileW / 2;

    if (isNoTransfers) {
      ctx.direction = "ltr";
      ctx.fillStyle = tokens.white;
      drawShrinkToFitText(
        ctx,
        String(winner.gwPoints),
        secondCx,
        tileY + tileH * 0.41,
        secondTileW - 16,
        40,
        18,
        900,
        latinHeadingFont
      );

      ctx.direction = isAr ? "rtl" : "ltr";
      ctx.fillStyle = tokenWithAlpha(tokens.white, 0.78);
      drawShrinkToFitText(
        ctx,
        copy.kpis.gwPoints,
        secondCx,
        tileY + tileH * 0.77,
        secondTileW - 14,
        14.5,
        11,
        700,
        bodyFont
      );
    } else {
      const isDrop = winner.rankDelta !== null && winner.rankDelta < 0;
      const oldRankText =
        winner.preGwRank !== null
          ? `#${winner.preGwRank.toLocaleString("en-US")}`
          : null;
      const newRankText =
        winner.overallRank !== null
          ? `#${winner.overallRank.toLocaleString("en-US")}`
          : "—";
      const deltaText =
        winner.rankDelta !== null && winner.rankDelta !== 0
          ? `${winner.rankDelta > 0 ? "▲" : "▼"} ${formatExclusiveCompactDelta(winner.rankDelta)}`
          : null;

      ctx.direction = "ltr";
      if (oldRankText) {
        // Line 1: Pre-GW Rank (Emerald) + Delta Pill Inline (`#7,367  ▼ 94K`)
        ctx.fillStyle = isDrop
          ? tokens.pitch
          : tokenWithAlpha(tokens.white, 0.75);
        const topLine = deltaText
          ? `${oldRankText}   ${deltaText}`
          : oldRankText;
        // Draw oldRank and delta separately so oldRank is green and delta is red!
        if (deltaText) {
          ctx.font = fontSpec(800, 15, latinHeadingFont);
          const oldW = ctx.measureText(oldRankText).width;
          ctx.font = fontSpec(800, 13.5, latinHeadingFont);
          const deltaW = ctx.measureText(deltaText).width;
          const sepGap = 12;
          const pairW = oldW + sepGap + deltaW;
          const pairStartX = secondCx - pairW / 2;

          ctx.textAlign = "left";
          ctx.font = fontSpec(800, 15, latinHeadingFont);
          ctx.fillStyle = isDrop
            ? tokens.pitch
            : tokenWithAlpha(tokens.white, 0.78);
          ctx.fillText(oldRankText, pairStartX, tileY + tileH * 0.22);

          ctx.font = fontSpec(800, 13.5, latinHeadingFont);
          ctx.fillStyle = isDrop ? tokens.danger : tokens.pitch;
          ctx.fillText(
            deltaText,
            pairStartX + oldW + sepGap,
            tileY + tileH * 0.22
          );
          ctx.textAlign = "center";
        } else {
          drawShrinkToFitText(
            ctx,
            topLine,
            secondCx,
            tileY + tileH * 0.22,
            secondTileW - 18,
            15,
            11,
            800,
            latinHeadingFont
          );
        }

        // Line 2: BIG New Overall Rank (Crimson on drop, Emerald on rise)
        ctx.fillStyle = isDrop ? tokens.danger : tokens.pitch;
        drawShrinkToFitText(
          ctx,
          newRankText,
          secondCx,
          tileY + tileH * 0.55,
          secondTileW - 18,
          29,
          16,
          900,
          latinHeadingFont
        );

        // Line 3: Label (`الترتيب العام`)
        ctx.direction = isAr ? "rtl" : "ltr";
        ctx.fillStyle = tokenWithAlpha(tokens.white, 0.76);
        drawShrinkToFitText(
          ctx,
          copy.kpis.overallRank,
          secondCx,
          tileY + tileH * 0.84,
          secondTileW - 14,
          13.5,
          10.5,
          700,
          bodyFont
        );
      } else {
        ctx.fillStyle = tokens.white;
        drawShrinkToFitText(
          ctx,
          newRankText,
          secondCx,
          tileY + tileH * 0.41,
          secondTileW - 18,
          28,
          16,
          900,
          latinHeadingFont
        );

        ctx.direction = isAr ? "rtl" : "ltr";
        ctx.fillStyle = tokenWithAlpha(tokens.white, 0.76);
        drawShrinkToFitText(
          ctx,
          copy.kpis.overallRank,
          secondCx,
          tileY + tileH * 0.77,
          secondTileW - 14,
          14,
          10.5,
          700,
          bodyFont
        );
      }
    }

    // 2b. Start Side: Spacious 3-Row Broadcast Identity Block
    // Row 1: Category Pill (`أعلى دكة` / `أقل تشكيلة` / `بدون تبديلات`) + `طرائف الجولة 18` + Chip
    // Row 2: BIG Bold Manager Name (`36px`)
    // Row 3: Prominent Country Flag + Country Name + Team Name
    const startEdge = isAr ? hr.x + hr.width - padX : hr.x + padX;
    const identityMaxW = hr.width - padX * 2 - totalTilesW - 24;

    const pillH = 32;
    const pillY = hr.y + 18;
    const pillFont = 14.5;
    ctx.direction = isAr ? "rtl" : "ltr";
    ctx.font = fontSpec(900, pillFont, bodyFont);

    const catW = Math.min(
      identityMaxW * 0.52,
      Math.max(106, Math.ceil(ctx.measureText(categoryLabel).width) + 32)
    );
    const gwW = Math.min(
      identityMaxW * 0.45,
      Math.max(114, Math.ceil(ctx.measureText(gwText).width) + 28)
    );
    const chipW = chipLabel
      ? Math.max(66, Math.ceil(ctx.measureText(chipLabel).width) + 22)
      : 0;

    let badgeCursorX = startEdge;
    const placeBadge = (
      text: string,
      w: number,
      bg: string,
      ink: string,
      border?: string
    ) => {
      const bx = isAr ? badgeCursorX - w : badgeCursorX;
      drawRoundedRect(ctx, bx, pillY, w, pillH, pillH / 2);
      ctx.fillStyle = bg;
      ctx.fill();
      if (border) {
        ctx.strokeStyle = border;
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
      ctx.fillStyle = ink;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      drawShrinkToFitText(
        ctx,
        text,
        bx + w / 2,
        pillY + pillH / 2 + 0.5,
        w - 16,
        pillFont,
        10.5,
        900,
        bodyFont
      );
      badgeCursorX = isAr ? bx - 9 : bx + w + 9;
    };

    // High-contrast Category Pill first!
    placeBadge(
      categoryLabel,
      catW,
      accentColor,
      winner.category === "worst_team" ? tokens.white : tokens.navyDeep
    );
    placeBadge(
      gwText,
      gwW,
      tokenWithAlpha(tokens.white, 0.12),
      tokens.white,
      tokenWithAlpha(tokens.white, 0.28)
    );
    if (chipLabel && chipW > 0 && Math.abs(badgeCursorX - startEdge) + chipW <= identityMaxW) {
      placeBadge(
        chipLabel,
        chipW,
        tokenWithAlpha(tokens.gold, 0.24),
        tokens.gold,
        tokenWithAlpha(tokens.gold, 0.7)
      );
    }

    // Row 2: BIG Bold Manager Name
    const managerY = hr.y + Math.round(hr.height * 0.55);
    ctx.direction = "ltr";
    ctx.fillStyle = tokens.white;
    ctx.textAlign = isAr ? "right" : "left";
    ctx.textBaseline = "middle";
    drawShrinkToFitText(
      ctx,
      winner.managerName,
      startEdge,
      managerY,
      identityMaxW,
      36,
      21,
      900,
      latinHeadingFont
    );

    // Row 3: Prominent Country Flag + Country Name + Team Name
    const subRowY = hr.y + Math.round(hr.height * 0.82);
    const flagW = 28;
    const flagH = 19;
    const hasFlag = Boolean(flagImg && flagImg.naturalWidth > 0);
    const countryName = winner.countryName ?? "";

    ctx.direction = "ltr";
    if (isAr) {
      // Right-to-left visual sequence: [Flag] [Country Name]  ·  [Team Name]
      let cursor = startEdge;
      if (hasFlag && flagImg) {
        const fx = cursor - flagW;
        const fy = subRowY - flagH / 2;
        ctx.save();
        drawRoundedRect(ctx, fx, fy, flagW, flagH, 3.5);
        ctx.clip();
        ctx.drawImage(flagImg, fx, fy, flagW, flagH);
        ctx.restore();
        drawRoundedRect(ctx, fx, fy, flagW, flagH, 3.5);
        ctx.strokeStyle = tokenWithAlpha(tokens.white, 0.45);
        ctx.lineWidth = 1.2;
        ctx.stroke();
        cursor = fx - 10;
      }

      const subParts: string[] = [];
      if (countryName) subParts.push(countryName);
      if (winner.teamName) subParts.push(winner.teamName);
      const subText = subParts.join("  ·  ");

      if (subText) {
        ctx.fillStyle = tokenWithAlpha(tokens.white, 0.86);
        ctx.textAlign = "right";
        ctx.textBaseline = "middle";
        drawShrinkToFitText(
          ctx,
          subText,
          cursor,
          subRowY + 0.5,
          Math.max(140, identityMaxW - (hasFlag ? flagW + 12 : 0)),
          18,
          12.5,
          700,
          bodyFont
        );
      }
    } else {
      let cursor = startEdge;
      if (hasFlag && flagImg) {
        const fx = cursor;
        const fy = subRowY - flagH / 2;
        ctx.save();
        drawRoundedRect(ctx, fx, fy, flagW, flagH, 3.5);
        ctx.clip();
        ctx.drawImage(flagImg, fx, fy, flagW, flagH);
        ctx.restore();
        drawRoundedRect(ctx, fx, fy, flagW, flagH, 3.5);
        ctx.strokeStyle = tokenWithAlpha(tokens.white, 0.45);
        ctx.lineWidth = 1.2;
        ctx.stroke();
        cursor = fx + flagW + 10;
      }

      const subParts: string[] = [];
      if (countryName) subParts.push(countryName);
      if (winner.teamName) subParts.push(winner.teamName);
      const subText = subParts.join("  ·  ");

      if (subText) {
        ctx.fillStyle = tokenWithAlpha(tokens.white, 0.86);
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        drawShrinkToFitText(
          ctx,
          subText,
          cursor,
          subRowY + 0.5,
          Math.max(140, identityMaxW - (hasFlag ? flagW + 12 : 0)),
          18,
          12.5,
          700,
          bodyFont
        );
      }
    }

    ctx.restore();
  }

  // 3. Shared DoctorFPL 3D Stadium Pitch + 15 Player Cards
  ctx.save();
  ctx.translate(0, extraHeaderH);
  ctx.direction = "ltr";

  drawDoctorStadiumPitch({
    ctx,
    pitch: layout.pitch,
    tokens,
    latinFont: latinBodyFont,
    latinHeadingFont,
    bodyFont,
    isAr,
  });

  // Spotlight pill above bench dugout on `highest_bench` tab
  if (winner.category === "highest_bench" && layout.pitch.benchTray) {
    const bt = layout.pitch.benchTray;
    const benchBadgeText = format(copy.benchTrayBadge, {
      pts: winner.pointsOnBench,
    });
    ctx.save();
    ctx.direction = isAr ? "rtl" : "ltr";
    ctx.font = fontSpec(900, 14, bodyFont);
    const bw = Math.max(
      132,
      Math.ceil(ctx.measureText(benchBadgeText).width) + 32
    );
    const bh = 28;
    const bx = bt.x + (bt.width - bw) / 2;
    const by = bt.y - bh / 2;

    drawRoundedRect(ctx, bx, by, bw, bh, bh / 2);
    ctx.fillStyle = tokens.gold;
    ctx.fill();
    ctx.strokeStyle = tokens.navyDeep;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = tokens.navyDeep;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    drawShrinkToFitText(
      ctx,
      benchBadgeText,
      bx + bw / 2,
      by + bh / 2 + 0.5,
      bw - 16,
      14,
      10,
      900,
      bodyFont
    );
    ctx.restore();
  }

  // 4. Draw all 15 Player Cards
  for (let i = 0; i < slotPairs.length; i += 1) {
    const { uid, player, isBench } = slotPairs[i]!;
    const rect = layout.cardsByUid[uid];
    if (!rect) continue;
    const photo = loadedPhotos[i]!;
    const isTripleCaptain = player.isCaptain && winner.activeChip === "TC";
    const highlightBenchCard = winner.category === "highest_bench" && isBench;

    ctx.save();
    if (isBench && winner.activeChip !== "BB" && !highlightBenchCard) {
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

    // Bottom Points Bar
    const subY = nameY + nameH;
    let bottomTextColor = tokens.white;
    if (highlightBenchCard) {
      const benchGrad = ctx.createLinearGradient(
        rect.x,
        subY,
        rect.x + rect.width,
        subY
      );
      benchGrad.addColorStop(0, tokens.gold);
      benchGrad.addColorStop(1, tokens.dreamStarFill);
      ctx.fillStyle = benchGrad;
      bottomTextColor = tokens.navyDeep;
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
      ctx.fillStyle = isBench ? tokens.navyDeep : tokens.navy;
      bottomTextColor = tokens.white;
    }
    ctx.fillRect(rect.x, subY, rect.width, subH);

    ctx.fillStyle = bottomTextColor;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    drawShrinkToFitText(
      ctx,
      String(player.displayPoints),
      rect.x + rect.width / 2,
      subY + subH / 2 + 1,
      rect.width - 10,
      Math.round(subH * 0.62),
      10,
      900,
      latinHeadingFont
    );

    ctx.restore();

    // Card Border
    drawRoundedRect(ctx, rect.x, rect.y, rect.width, rect.height, rect.radius);
    if (highlightBenchCard) {
      ctx.strokeStyle = tokens.gold;
      ctx.lineWidth = 2.4;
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

  ctx.restore();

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
    filename: `doctorfpl-${winner.category}-gw${winner.gameweekId}-${graphicLocale}.png`,
  };
}
