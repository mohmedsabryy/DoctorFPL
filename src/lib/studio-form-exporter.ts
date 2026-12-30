"use client";

import { LION_CROWN_D, LION_HEX_BODY_D } from "@/components/brand-icons";
import { getDictionary } from "@/i18n/dictionaries";
import {
  drawRoundedRect,
  drawShrinkToFitText,
  drawStudioBackground,
  fontSpec,
  loadImage,
  loadPlayerVisual,
  loadTeamBadgeImg,
} from "@/lib/studio-exporter";
import { computeFormLayout, type FormPanelMetrics } from "@/lib/studio-form-layout";
import {
  computeFormBarRatio,
  computeFormScaleMax,
  formatFormEndMetric,
  resolveFormPositionLabel,
  type FormBarTheme,
  type FormGwColumn,
  type StudioFormSlotState,
  type StudioFormState,
} from "@/lib/studio-form-types";
import { formatFixtureGwLabel, resolveStudioPlayerName } from "@/lib/studio-layout";
import {
  readStudioTokens,
  resolveClubPrimaryColor,
  tokenWithAlpha,
  type ResolvedStudioTokens,
} from "@/lib/studio-tokens";
import {
  resolveStudioBackgroundImageUrl,
  type StudioPlayerItem,
} from "@/lib/studio-types";

export type FormExportResult = {
  blob: Blob;
  dataUrl: string;
  filename: string;
};

const LION_VB_X = 16;
const LION_VB_Y = 4;
const LION_VB_W = 224;
const LION_VB_H = 248;

function drawLionIcon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  height: number,
  bodyFill: string,
  crownFill: string
) {
  ctx.save();
  ctx.translate(x, y);
  const scale = height / LION_VB_H;
  ctx.scale(scale, scale);
  ctx.translate(-LION_VB_X, -LION_VB_Y);

  const hexBody = new Path2D(LION_HEX_BODY_D);
  ctx.fillStyle = bodyFill;
  ctx.fill(hexBody, "evenodd");

  const crown = new Path2D(LION_CROWN_D);
  ctx.fillStyle = crownFill;
  ctx.fill(crown, "evenodd");

  ctx.restore();
}

function resolveBarFillColor(params: {
  col: FormGwColumn;
  barTheme: FormBarTheme;
  clubShortName: string;
  tokens: ResolvedStudioTokens;
}): string {
  const { col, barTheme, clubShortName, tokens } = params;
  if (col.isUpcoming || col.isBlank || col.points === null) {
    return tokenWithAlpha(tokens.white, 0.52);
  }
  if (col.points < 0) {
    return tokens.danger;
  }
  if (col.points === 0) {
    return tokenWithAlpha(tokens.white, 0.36);
  }
  if (barTheme === "club_color") {
    return resolveClubPrimaryColor(clubShortName, tokens);
  }
  if (barTheme === "tier_glow") {
    if (col.points >= 10) return tokens.gold;
    if (col.points >= 6) return tokens.pitch;
    return tokens.plGreen;
  }
  return tokens.plGreen;
}

function drawUserPhotoCover(params: {
  ctx: CanvasRenderingContext2D;
  img: HTMLImageElement;
  x: number;
  y: number;
  width: number;
  height: number;
  photoX: number;
  photoY: number;
  photoZoom: number;
}) {
  const { ctx, img, x, y, width, height, photoX, photoY, photoZoom } = params;
  if (!img.naturalWidth || !img.naturalHeight) return;

  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, width, height);
  ctx.clip();

  ctx.translate(
    x + width / 2 + (photoX / 100) * width,
    y + height / 2 + (photoY / 100) * height
  );
  ctx.scale(photoZoom, photoZoom);

  const imgRatio = img.naturalWidth / img.naturalHeight;
  const boxRatio = width / height;
  let drawW = width;
  let drawH = height;
  if (imgRatio > boxRatio) {
    drawW = height * imgRatio;
  } else {
    drawH = width / imgRatio;
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();
}

function drawCornerBrandLockup(params: {
  ctx: CanvasRenderingContext2D;
  x: number;
  y: number;
  height: number;
  iconHeight: number;
  brandFontSize: number;
  domainFontSize: number;
  padX: number;
  gap: number;
  tokens: ResolvedStudioTokens;
  latinFont: string;
}) {
  const {
    ctx,
    x,
    y,
    height,
    iconHeight,
    brandFontSize,
    domainFontSize,
    padX,
    gap,
    tokens,
    latinFont,
  } = params;

  const iconW = Math.round(iconHeight * (LION_VB_W / LION_VB_H));
  const brandText = "DOCTOR FPL"; // i18n-exempt: brand wordmark
  const domainText = "doctorfpl.com"; // i18n-exempt: brand domain

  ctx.save();
  ctx.direction = "ltr";
  ctx.font = fontSpec(900, brandFontSize, latinFont);
  const brandW = ctx.measureText(brandText).width;
  ctx.font = fontSpec(700, domainFontSize, latinFont);
  const domainW = ctx.measureText(domainText).width;
  const textColW = Math.max(brandW, domainW);
  const pillW = Math.round(padX * 2 + iconW + gap + textColW);
  const radius = Math.round(height / 2);

  // Subtle drop shadow + dark frosted glass pill for 100% contrast on any photo
  ctx.save();
  ctx.shadowColor = tokenWithAlpha(tokens.navyDeep, 0.45);
  ctx.shadowBlur = 16;
  ctx.shadowOffsetY = 4;
  drawRoundedRect(ctx, x, y, pillW, height, radius);
  ctx.fillStyle = tokenWithAlpha(tokens.navyDeep, 0.78);
  ctx.fill();
  ctx.restore();

  drawRoundedRect(ctx, x, y, pillW, height, radius);
  ctx.strokeStyle = tokenWithAlpha(tokens.white, 0.24);
  ctx.lineWidth = 1.75;
  ctx.stroke();

  const iconX = x + padX;
  const iconY = y + (height - iconHeight) / 2;
  drawLionIcon(ctx, iconX, iconY, iconHeight, tokens.white, tokens.pitch);

  const textX = iconX + iconW + gap;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";

  ctx.font = fontSpec(900, brandFontSize, latinFont);
  ctx.fillStyle = tokens.white;
  ctx.fillText(brandText, textX, y + height * 0.36);

  ctx.font = fontSpec(700, domainFontSize, latinFont);
  ctx.fillStyle = tokens.pitch;
  ctx.fillText(domainText, textX, y + height * 0.71);
  ctx.restore();
}

function drawFormPanel(params: {
  ctx: CanvasRenderingContext2D;
  metrics: FormPanelMetrics;
  slot: StudioFormSlotState;
  player: StudioPlayerItem;
  columns: FormGwColumn[];
  scaleMax: number;
  state: StudioFormState;
  customPhotoImg: HTMLImageElement | null;
  customBgImg: HTMLImageElement | null;
  officialVisual: { img: HTMLImageElement | null; kind: "photo" | "kit" | "crest" };
  badgeMap: Map<number, HTMLImageElement | null>;
  tokens: ResolvedStudioTokens;
  bodyFont: string;
  latinFont: string;
  isRtl: boolean;
  ptsUnitLabel: string;
  posLabel: string;
  displayName: string;
  endMetricLabel: string;
  dictionary: ReturnType<typeof getDictionary>;
}) {
  const {
    ctx,
    metrics,
    slot,
    player,
    columns,
    scaleMax,
    state,
    customPhotoImg,
    customBgImg,
    officialVisual,
    badgeMap,
    tokens,
    bodyFont,
    latinFont,
    isRtl,
    ptsUnitLabel,
    posLabel,
    displayName,
    endMetricLabel,
    dictionary,
  } = params;

  const { panelRect: pr } = metrics;

  // 1. Clipped panel background / uploaded photo
  ctx.save();
  ctx.beginPath();
  ctx.rect(pr.x, pr.y, pr.width, pr.height);
  ctx.clip();

  if (customPhotoImg) {
    drawUserPhotoCover({
      ctx,
      img: customPhotoImg,
      x: pr.x,
      y: pr.y,
      width: pr.width,
      height: pr.height,
      photoX: slot.photoX,
      photoY: slot.photoY,
      photoZoom: slot.photoZoom,
    });
  } else {
    // Doctor Studio Canvas Backdrop + Official Cutout / 3D Kit
    ctx.save();
    ctx.translate(pr.x, pr.y);
    drawStudioBackground(
      ctx,
      pr.width,
      pr.height,
      state.backgroundId,
      tokens,
      customBgImg
    );
    ctx.restore();

    // Subtle club radial spotlight behind the player cutout
    const clubHex = resolveClubPrimaryColor(player.team.shortName, tokens);
    const spotX = pr.x + pr.width / 2;
    const spotY = pr.y + pr.height * 0.36;
    const spotR = Math.max(pr.width * 0.65, pr.height * 0.45);
    const spot = ctx.createRadialGradient(spotX, spotY, 0, spotX, spotY, spotR);
    spot.addColorStop(0, tokenWithAlpha(clubHex, 0.32));
    spot.addColorStop(1, tokenWithAlpha(clubHex, 0));
    ctx.fillStyle = spot;
    ctx.fillRect(pr.x, pr.y, pr.width, pr.height);

    if (officialVisual.img && officialVisual.img.naturalWidth > 0) {
      const img = officialVisual.img;
      const aspect = img.naturalWidth / img.naturalHeight;
      ctx.save();
      ctx.shadowColor = tokenWithAlpha(tokens.navyDeep, 0.38);
      ctx.shadowBlur = 24;
      ctx.shadowOffsetY = 10;

      if (officialVisual.kind === "kit") {
        const targetH = Math.min(pr.height * 0.56, pr.width * 0.84);
        const targetW = targetH * aspect;
        const dx = pr.x + (pr.width - targetW) / 2;
        const dy = pr.y + pr.height * 0.1;
        ctx.drawImage(img, dx, dy, targetW, targetH);
      } else {
        // Official Premier League portrait cutout — heroic framing anchored above chart
        const maxH = pr.height * 0.78;
        const maxW = pr.width * 0.96;
        let targetH = maxH;
        let targetW = targetH * aspect;
        if (targetW > maxW) {
          targetW = maxW;
          targetH = targetW / aspect;
        }
        const dx = pr.x + (pr.width - targetW) / 2;
        const dy = pr.y + Math.max(pr.height * 0.05, pr.height * 0.68 - targetH);
        ctx.drawImage(img, dx, dy, targetW, targetH);
      }
      ctx.restore();
    }
  }

  // 2. Smooth editorial bottom dark gradient scrim for razor-sharp readability
  const scrim = ctx.createLinearGradient(
    pr.x,
    metrics.scrimTopY,
    pr.x,
    pr.y + pr.height
  );
  scrim.addColorStop(0, tokenWithAlpha(tokens.navyDeep, 0));
  scrim.addColorStop(0.28, tokenWithAlpha(tokens.navyDeep, 0.44));
  scrim.addColorStop(0.62, tokenWithAlpha(tokens.navyDeep, 0.82));
  scrim.addColorStop(1, tokenWithAlpha(tokens.navyDeep, 0.95));
  ctx.fillStyle = scrim;
  ctx.fillRect(
    pr.x,
    metrics.scrimTopY,
    pr.width,
    pr.y + pr.height - metrics.scrimTopY
  );

  // 3. Bar Chart Columns + Opponent Crests + GW Labels
  const colCount = Math.max(1, columns.length);
  const slotStep = metrics.chartWidth / colCount;
  const barWidth = Math.max(18, slotStep - metrics.barGap);

  for (let i = 0; i < columns.length; i += 1) {
    const col = columns[i];
    const centerX = metrics.chartLeft + slotStep * (i + 0.5);
    const barX = centerX - barWidth / 2;
    const ratio = computeFormBarRatio(col, scaleMax);
    const barH = Math.max(8, Math.round(metrics.maxBarHeight * ratio));
    const barY = metrics.baselineY - barH;

    // Bar fill
    const barFill = resolveBarFillColor({
      col,
      barTheme: state.barTheme,
      clubShortName: player.team.shortName,
      tokens,
    });

    ctx.save();
    drawRoundedRect(ctx, barX, barY, barWidth, barH, [
      metrics.barRadius,
      metrics.barRadius,
      2,
      2,
    ]);
    ctx.fillStyle = barFill;
    ctx.fill();
    ctx.restore();

    // Points Number + "PTS" stacked directly above the bar
    const ptsText = col.isUpcoming
      ? "??" // i18n-exempt: upcoming points placeholder
      : col.isBlank || col.points === null
        ? "—" // i18n-exempt: blank gameweek dash
        : String(col.points);

    const unitY = barY - Math.round(metrics.ptsUnitFontSize * 0.78) - 4;
    const numY =
      unitY -
      Math.round(metrics.ptsUnitFontSize * 0.55) -
      Math.round(metrics.ptsNumFontSize * 0.48) -
      2;

    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.shadowColor = tokenWithAlpha(tokens.navyDeep, 0.85);
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 2;

    ctx.direction = "ltr";
    ctx.font = fontSpec(900, metrics.ptsNumFontSize, latinFont);
    ctx.fillStyle = tokens.white;
    ctx.fillText(ptsText, centerX, numY);

    ctx.direction = isRtl ? "rtl" : "ltr";
    ctx.font = fontSpec(800, metrics.ptsUnitFontSize, isRtl ? bodyFont : latinFont);
    ctx.fillStyle = tokenWithAlpha(tokens.white, 0.92);
    ctx.fillText(ptsUnitLabel, centerX, unitY);
    ctx.restore();

    // Circular White Opponent Crest(s) directly below baseline
    const r = metrics.badgeDiameter / 2;
    if (col.opponents.length === 0) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(centerX, metrics.badgeCenterY, r, 0, Math.PI * 2);
      ctx.fillStyle = tokenWithAlpha(tokens.white, 0.16);
      ctx.fill();
      ctx.strokeStyle = tokenWithAlpha(tokens.white, 0.4);
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.font = fontSpec(800, Math.round(r * 0.75), latinFont);
      ctx.fillStyle = tokenWithAlpha(tokens.white, 0.75);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("—", centerX, metrics.badgeCenterY + 1); // i18n-exempt: blank fixture dash
      ctx.restore();
    } else if (col.opponents.length === 1) {
      const opp = col.opponents[0];
      const badgeImg = opp.code > 0 ? badgeMap.get(opp.code) ?? null : null;
      ctx.save();
      ctx.shadowColor = tokenWithAlpha(tokens.navyDeep, 0.42);
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 3;
      ctx.beginPath();
      ctx.arc(centerX, metrics.badgeCenterY, r, 0, Math.PI * 2);
      ctx.fillStyle = tokens.white;
      ctx.fill();
      ctx.restore();

      if (badgeImg && badgeImg.naturalWidth > 0) {
        const crestSize = Math.round(metrics.badgeDiameter * 0.72);
        ctx.drawImage(
          badgeImg,
          centerX - crestSize / 2,
          metrics.badgeCenterY - crestSize / 2,
          crestSize,
          crestSize
        );
      } else {
        ctx.save();
        ctx.font = fontSpec(900, Math.round(r * 0.56), latinFont);
        ctx.fillStyle = tokens.navyDeep;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(opp.shortName, centerX, metrics.badgeCenterY + 1);
        ctx.restore();
      }
    } else {
      // DGW: two neatly overlapping white circular crests
      const miniR = Math.round(r * 0.76);
      const offset = Math.round(miniR * 0.58);
      const centers = [centerX - offset, centerX + offset];
      for (let j = 0; j < 2; j += 1) {
        const opp = col.opponents[j];
        const cx = centers[j];
        const badgeImg = opp.code > 0 ? badgeMap.get(opp.code) ?? null : null;
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, metrics.badgeCenterY, miniR, 0, Math.PI * 2);
        ctx.fillStyle = tokens.white;
        ctx.fill();
        ctx.strokeStyle = tokens.navyDeep;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();

        if (badgeImg && badgeImg.naturalWidth > 0) {
          const crestSize = Math.round(miniR * 1.42);
          ctx.drawImage(
            badgeImg,
            cx - crestSize / 2,
            metrics.badgeCenterY - crestSize / 2,
            crestSize,
            crestSize
          );
        }
      }
    }

    // Optional compact Home/Away indicator between badge and GW label
    if (state.showHomeAway && col.opponents.length > 0) {
      const haText = col.opponents
        .map((o) => (o.isHome ? "H" : "A")) // i18n-exempt: standard H/A marker
        .join("/");
      const haY =
        metrics.badgeCenterY +
        r +
        Math.round((metrics.gwLabelY - (metrics.badgeCenterY + r)) * 0.42);
      ctx.save();
      ctx.direction = "ltr";
      ctx.font = fontSpec(800, Math.max(10, Math.round(metrics.gwFontSize * 0.62)), latinFont);
      ctx.fillStyle = tokenWithAlpha(tokens.pitch, 0.95);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(haText, centerX, haY);
      ctx.restore();
    }

    // GW label (`GW13`..`GW17` or `ج13`..`ج17`)
    const gwLabel = formatFixtureGwLabel(
      col.gameweekId,
      state.graphicLocale,
      dictionary
    );
    ctx.save();
    ctx.direction = isRtl ? "rtl" : "ltr";
    ctx.font = fontSpec(800, metrics.gwFontSize, isRtl ? bodyFont : latinFont);
    ctx.fillStyle = tokens.white;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.shadowColor = tokenWithAlpha(tokens.navyDeep, 0.75);
    ctx.shadowBlur = 6;
    ctx.fillText(gwLabel, centerX, metrics.gwLabelY);
    ctx.restore();
  }

  // 4. Crisp Horizontal Baseline Hairline spanning across all columns
  ctx.save();
  ctx.fillStyle = tokenWithAlpha(tokens.white, 0.85);
  ctx.fillRect(
    metrics.chartLeft - 8,
    metrics.baselineY,
    metrics.chartWidth + 16,
    2.5
  );
  ctx.restore();

  // 5. 3-Segment Bottom Nameplate Bar (`[POS] [PLAYER NAME] [£6.9m]`)
  const np = metrics.nameplateRect;
  ctx.save();
  ctx.shadowColor = tokenWithAlpha(tokens.navyDeep, 0.48);
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 6;
  drawRoundedRect(ctx, np.x, np.y, np.width, np.height, metrics.nameplateRadius);
  ctx.fillStyle = tokens.white;
  ctx.fill();
  ctx.restore();

  ctx.save();
  drawRoundedRect(ctx, np.x, np.y, np.width, np.height, metrics.nameplateRadius);
  ctx.clip();

  const posX = isRtl ? np.x + np.width - metrics.posWidth : np.x;
  const endX = isRtl ? np.x : np.x + np.width - metrics.endWidth;
  const midX = isRtl ? np.x + metrics.endWidth : np.x + metrics.posWidth;
  const midW = Math.max(40, np.width - metrics.posWidth - metrics.endWidth);

  // Leading Position Segment (Vibrant FPL Mint -> Cyan Gradient matching reference)
  const posGrad = ctx.createLinearGradient(
    posX,
    np.y,
    posX + metrics.posWidth,
    np.y + np.height
  );
  posGrad.addColorStop(0, tokens.pitch);
  posGrad.addColorStop(1, tokens.plCyan);
  ctx.fillStyle = posGrad;
  ctx.fillRect(posX, np.y, metrics.posWidth, np.height);

  // Center Name Segment (Pure White)
  ctx.fillStyle = tokens.white;
  ctx.fillRect(midX, np.y, midW, np.height);

  // Trailing Price/Metric Segment (Deep PL Plum-Navy)
  ctx.fillStyle = tokens.plPlumDark;
  ctx.fillRect(endX, np.y, metrics.endWidth, np.height);

  // Nameplate Typography
  const npCenterY = np.y + np.height / 2 + 1;

  // Position text
  ctx.save();
  ctx.direction = isRtl ? "rtl" : "ltr";
  ctx.fillStyle = tokens.navyDeep;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  drawShrinkToFitText(
    ctx,
    posLabel,
    posX + metrics.posWidth / 2,
    npCenterY,
    metrics.posWidth - 14,
    Math.round(np.height * 0.42),
    12,
    900,
    isRtl ? bodyFont : latinFont
  );
  ctx.restore();

  // Player Name text
  ctx.save();
  ctx.direction = isRtl ? "rtl" : "ltr";
  ctx.fillStyle = tokens.navyDeep;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  drawShrinkToFitText(
    ctx,
    isRtl ? displayName : displayName.toUpperCase(),
    midX + midW / 2,
    npCenterY,
    midW - 22,
    Math.round(np.height * 0.44),
    13,
    900,
    isRtl ? bodyFont : latinFont
  );
  ctx.restore();

  // End Metric text (`£6.9m` / `18 PTS` / `4.2%`)
  ctx.save();
  ctx.direction = "ltr";
  ctx.fillStyle = tokens.white;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  drawShrinkToFitText(
    ctx,
    endMetricLabel,
    endX + metrics.endWidth / 2,
    npCenterY,
    metrics.endWidth - 14,
    Math.round(np.height * 0.42),
    12,
    900,
    latinFont
  );
  ctx.restore();

  ctx.restore(); // end nameplate clip
  ctx.restore(); // end panel clip
}

/**
 * Pure zero-dependency Native HTML5 `<canvas>` PNG exporter for Doctor Studio's
 * Player Form tool (1 or 2 players, custom full-bleed photos OR Doctor Studio
 * backgrounds + official portraits, shared scale bars, always-on corner branding).
 */
export async function exportPlayerFormGraphic(params: {
  state: StudioFormState;
  activeSlots: Array<{
    slot: StudioFormSlotState;
    player: StudioPlayerItem;
    columns: FormGwColumn[];
  }>;
}): Promise<FormExportResult> {
  const { state, activeSlots } = params;
  if (activeSlots.length === 0) {
    throw new Error("No players selected"); // i18n-exempt: internal runtime guard
  }

  if (typeof document !== "undefined" && document.fonts?.ready) {
    await document.fonts.ready;
  }

  const tokens = readStudioTokens();
  const dictionary = getDictionary(state.graphicLocale);
  const isRtl = state.graphicLocale === "ar";
  const bodyFont = isRtl
    ? "'IBM Plex Sans Arabic', system-ui, sans-serif"
    : "'Plus Jakarta Sans', system-ui, sans-serif";
  const latinFont = "'Plus Jakarta Sans', system-ui, sans-serif";

  const maxCols = Math.max(
    ...activeSlots.map((entry) => entry.columns.length),
    3
  );
  const layout = computeFormLayout({
    format: state.format,
    playerCount: activeSlots.length >= 2 ? 2 : 1,
    columnCount: maxCols,
    showTitle: state.showTitle && state.titleText.trim().length > 0,
    showHomeAway: state.showHomeAway,
  });

  const scaleMax = computeFormScaleMax(activeSlots.map((e) => e.columns));

  // Preload all unique opponent badges, custom photos, official visuals, and custom canvas bg in parallel
  const uniqueBadgeCodes = new Set<number>();
  for (const entry of activeSlots) {
    for (const col of entry.columns) {
      for (const opp of col.opponents) {
        if (opp.code > 0) uniqueBadgeCodes.add(opp.code);
      }
    }
  }

  const badgeEntriesPromise = Promise.all(
    Array.from(uniqueBadgeCodes).map(async (code) => [
      code,
      await loadTeamBadgeImg(code),
    ] as const)
  );

  const bgImgUrl = resolveStudioBackgroundImageUrl(
    state.backgroundId,
    state.customBgUrl
  );
  const customBgPromise = bgImgUrl
    ? loadImage(bgImgUrl, false)
    : Promise.resolve(null);

  const slotAssetsPromise = Promise.all(
    activeSlots.map(async ({ slot, player }) => {
      if (slot.customPhotoUrl) {
        const customPhotoImg = await loadImage(slot.customPhotoUrl, false);
        return {
          customPhotoImg,
          officialVisual: { img: null, kind: "photo" as const },
        };
      }
      const officialVisual = await loadPlayerVisual({
        player,
        mode: state.visualMode,
      });
      return { customPhotoImg: null, officialVisual };
    })
  );

  const [badgeEntries, customBgImg, slotAssets] = await Promise.all([
    badgeEntriesPromise,
    customBgPromise,
    slotAssetsPromise,
  ]);

  const badgeMap = new Map<number, HTMLImageElement | null>(badgeEntries);

  const canvas = document.createElement("canvas");
  canvas.width = layout.canvasWidth;
  canvas.height = layout.canvasHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas 2D unavailable"); // i18n-exempt: internal runtime guard
  }

  // Base fill
  ctx.fillStyle = tokens.navyDeep;
  ctx.fillRect(0, 0, layout.canvasWidth, layout.canvasHeight);

  const ptsUnitLabel = dictionary.studio.formPtsUnit;
  const arPositions = {
    gkp: dictionary.studio.formPosGkp,
    def: dictionary.studio.formPosDef,
    mid: dictionary.studio.formPosMid,
    fwd: dictionary.studio.formPosFwd,
  };

  // Draw each player panel (1 or 2)
  for (let i = 0; i < activeSlots.length && i < layout.panels.length; i += 1) {
    const { slot, player, columns } = activeSlots[i];
    const assets = slotAssets[i];
    const displayName =
      slot.customName && slot.customName.trim().length > 0
        ? slot.customName.trim()
        : resolveStudioPlayerName(player, state.graphicLocale);

    const posLabel = resolveFormPositionLabel(
      player,
      state.graphicLocale,
      arPositions
    );
    const endMetricLabel = formatFormEndMetric({
      player,
      columns,
      metric: state.endMetric,
      ptsShortLabel: ptsUnitLabel,
    });

    drawFormPanel({
      ctx,
      metrics: layout.panels[i],
      slot,
      player,
      columns,
      scaleMax,
      state,
      customPhotoImg: assets.customPhotoImg,
      customBgImg,
      officialVisual: assets.officialVisual,
      badgeMap,
      tokens,
      bodyFont,
      latinFont,
      isRtl,
      ptsUnitLabel,
      posLabel,
      displayName,
      endMetricLabel,
      dictionary,
    });
  }

  // Crisp dashed split divider between the two players (matches reference image)
  if (layout.dividerLine) {
    const d = layout.dividerLine;
    ctx.save();
    ctx.beginPath();
    ctx.setLineDash([8, 8]);
    ctx.moveTo(d.x1, d.y1);
    ctx.lineTo(d.x2, d.y2);
    ctx.strokeStyle = tokenWithAlpha(tokens.white, 0.92);
    ctx.lineWidth = 3;
    ctx.shadowColor = tokenWithAlpha(tokens.navyDeep, 0.55);
    ctx.shadowBlur = 6;
    ctx.stroke();
    ctx.restore();
  }

  // Optional Title Pill
  if (layout.titleRect && state.titleText.trim().length > 0) {
    const tr = layout.titleRect;
    ctx.save();
    ctx.shadowColor = tokenWithAlpha(tokens.navyDeep, 0.45);
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 4;
    drawRoundedRect(ctx, tr.x, tr.y, tr.width, tr.height, Math.round(tr.height / 2));
    ctx.fillStyle = tokenWithAlpha(tokens.navyDeep, 0.8);
    ctx.fill();
    ctx.strokeStyle = tokenWithAlpha(tokens.white, 0.24);
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.direction = isRtl ? "rtl" : "ltr";
    ctx.fillStyle = tokens.white;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    drawShrinkToFitText(
      ctx,
      state.titleText.trim(),
      tr.x + tr.width / 2,
      tr.y + tr.height / 2 + 1,
      tr.width - 40,
      Math.round(tr.height * 0.48),
      16,
      900,
      bodyFont
    );
    ctx.restore();
  }

  // Always-on Corner Brand Lockup (DoctorFPL Lion + DOCTOR FPL + doctorfpl.com)
  drawCornerBrandLockup({
    ctx,
    ...layout.brandLockup,
    tokens,
    latinFont,
  });

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((out) => {
      if (out) resolve(out);
      else reject(new Error("PNG export failed")); // i18n-exempt: internal runtime guard
    }, "image/png");
  });

  const dataUrl = canvas.toDataURL("image/png");
  const slug = activeSlots
    .map((e) =>
      e.player.webName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
    )
    .filter(Boolean)
    .join("-vs-");
  const filename = `doctorfpl-form-${slug || "player"}-${state.format}.png`;

  return { blob, dataUrl, filename };
}
