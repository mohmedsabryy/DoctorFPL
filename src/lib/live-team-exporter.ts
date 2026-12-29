"use client";

import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { formatDreamTeamCardName } from "@/lib/dream-team-engine";
import { proxyRemoteImageUrl } from "@/lib/image-proxy";
import type { LiveSquadSlot } from "@/lib/live-scoring";
import { getPlayerImage } from "@/lib/player-image";
import type { FplChipCode } from "@/lib/profile";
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
  TEAM_REVEAL_FORMATION_COUNTS,
  type TeamRevealFormation,
} from "@/lib/studio-team-types";
import { readStudioTokens, tokenWithAlpha } from "@/lib/studio-tokens";
import type { LiveManagerDashboardData } from "@/server/services/live-rank";

const PLACEHOLDER_PHOTO_SRC = "/images/player-placeholder.svg";
const MAX_RENDER_CACHE_ENTRIES = 8;
const MAX_PHOTO_CACHE_ENTRIES = 80;

type CachedPortrait = { img: HTMLImageElement | null; isPlaceholder: boolean };

/** Session-level decoded player portrait cache so live score updates re-render in <80ms. */
const portraitCache = new Map<number, CachedPortrait>();

/** Bounded LRU cache of rendered live pitch PNGs keyed by real-time squad & rank state. */
const livePitchRenderCache = new Map<string, StudioExportResult>();

function touchRenderCache(key: string, value: StudioExportResult) {
  if (livePitchRenderCache.has(key)) {
    livePitchRenderCache.delete(key);
  }
  livePitchRenderCache.set(key, value);
  while (livePitchRenderCache.size > MAX_RENDER_CACHE_ENTRIES) {
    const oldestKey = livePitchRenderCache.keys().next().value;
    if (oldestKey === undefined) break;
    livePitchRenderCache.delete(oldestKey);
  }
}

async function loadPitchPhotoCached(code: number): Promise<CachedPortrait> {
  const existing = portraitCache.get(code);
  if (existing) return existing;

  const sizes: readonly (500 | 110 | 40)[] = [500, 110, 40];
  let resolved: CachedPortrait | null = null;
  for (const size of sizes) {
    const url = getPlayerImage(code, size);
    if (!url) continue;
    const loaded = await loadImage(proxyRemoteImageUrl(url), false);
    if (loaded) {
      resolved = { img: loaded, isPlaceholder: false };
      break;
    }
  }

  if (!resolved) {
    const placeholder = await loadImage(PLACEHOLDER_PHOTO_SRC, false);
    resolved = { img: placeholder, isPlaceholder: true };
  }

  if (portraitCache.size >= MAX_PHOTO_CACHE_ENTRIES) {
    const oldest = portraitCache.keys().next().value;
    if (oldest !== undefined) portraitCache.delete(oldest);
  }
  portraitCache.set(code, resolved);
  return resolved;
}

function chipLabelFor(
  chip: FplChipCode | null,
  copy: ReturnType<typeof getDictionary>["exclusiveTeams"]
): string | null {
  switch (chip) {
    case "wildcard":
      return copy.chips.wc;
    case "freehit":
      return copy.chips.fh;
    case "bboost":
      return copy.chips.bb;
    case "3xc":
      return copy.chips.tc;
    default:
      return null;
  }
}

function resolveFormation(
  defCount: number,
  midCount: number,
  fwdCount: number
): TeamRevealFormation {
  const key = `${defCount}-${midCount}-${fwdCount}` as TeamRevealFormation;
  if (key in TEAM_REVEAL_FORMATION_COUNTS) {
    return key;
  }
  return "3-4-3";
}

type SlotMatchVisualState = "live" | "upcoming" | "finished";

function resolveSlotVisualState(slot: LiveSquadSlot): SlotMatchVisualState {
  if (slot.hasInPlayFixture) return "live";
  if (
    !slot.allFixturesFinished &&
    slot.fixtures.length > 0 &&
    slot.fixtures.every((f) => !f.started)
  ) {
    return "upcoming";
  }
  if (!slot.allFixturesFinished && slot.fixtures.length === 0) {
    return "upcoming";
  }
  return "finished";
}

function formatUpcomingOpponentText(slot: LiveSquadSlot): string {
  if (slot.fixtures.length === 0) {
    return "—";
  }
  if (slot.fixtures.length === 1) {
    const f = slot.fixtures[0]!;
    return `${f.opponentShort} (${f.isHome ? "H" : "A"})`;
  }
  return slot.fixtures
    .map((f) => `${f.opponentShort}(${f.isHome ? "H" : "A"})`)
    .join(", ");
}

function buildRenderCacheKey(params: {
  data: LiveManagerDashboardData;
  subsMode: "post" | "pre";
  graphicLocale: Locale;
}): string {
  const { data, subsMode, graphicLocale } = params;
  const shownGrossGwPts =
    subsMode === "post"
      ? data.squad.grossGwPoints
      : data.squad.preSubsGrossGwPoints;
  const shownTotalPts =
    subsMode === "post"
      ? data.squad.liveTotalPoints
      : data.squad.preSubsLiveTotalPoints;
  const shownRank =
    subsMode === "post" ? data.rank.postSubsRank : data.rank.preSubsRank;

  const slotSig = [...data.squad.pitchStarters, ...data.squad.benchSlots]
    .map((s) => {
      const state = resolveSlotVisualState(s);
      const pts = s.isStarterOnPitch ? s.multipliedPoints : s.rawPoints;
      const opp = state === "upcoming" ? formatUpcomingOpponentText(s) : "";
      return `${s.element}:${s.displaySlot}:${s.effectiveMultiplier}:${state}:${pts}:${opp}`;
    })
    .join(",");

  return [
    data.manager.id,
    data.gameweekId,
    subsMode,
    graphicLocale,
    data.squad.activeChip ?? "",
    data.squad.transferHitCost,
    shownGrossGwPts,
    shownTotalPts,
    shownRank,
    data.squad.inPlayScoringSlots > 0 ? "L" : "F",
    slotSig,
  ].join("|");
}

/**
 * Exports a crisp 2x Retina 1080x1350 Live Rank Squad Broadcast PNG entirely
 * client-side (zero server load during matchday peaks):
 * - Top Broadcast Banner: Team & Manager identity, GW pill (+ LIVE indicator
 *   when matches are active), active Chip pill, and 3 KPI scoreboard tiles
 *   (`GW Points (-hit)`, `Total Points`, `Overall Rank`).
 * - Shared DoctorFPL 3D Stadium Pitch with real-time per-player card states:
 *   1. Playing LIVE: vibrant magenta-to-orange gradient bar & live border glow
 *   2. Finished: broadcast navy bar (emerald gradient for Captain) with points
 *   3. Yet to play: clean slate-navy bar showing upcoming opponent (`ARS (H)`)
 */
export async function exportLiveTeamGraphic(params: {
  data: LiveManagerDashboardData;
  subsMode: "post" | "pre";
  graphicLocale: Locale;
}): Promise<StudioExportResult> {
  const { data, subsMode, graphicLocale } = params;
  const cacheKey = buildRenderCacheKey(params);
  const cached = livePitchRenderCache.get(cacheKey);
  if (cached) {
    touchRenderCache(cacheKey, cached);
    return cached;
  }

  const dict = getDictionary(graphicLocale);
  const exCopy = dict.exclusiveTeams;
  const liveCopy = dict.live;
  const isAr = graphicLocale === "ar";
  const tokens = readStudioTokens();

  const starters = data.squad.pitchStarters;
  const gkp = starters.filter((s) => s.positionId === 1);
  const def = starters.filter((s) => s.positionId === 2);
  const mid = starters.filter((s) => s.positionId === 3);
  const fwd = starters.filter((s) => s.positionId === 4);
  const formation = resolveFormation(def.length, mid.length, fwd.length);

  const layout = computeTeamRevealLayout({
    format: "portrait",
    formation,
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

  const teamTitle = data.manager.teamName || data.manager.managerName;
  const managerSub =
    data.manager.managerName && data.manager.managerName !== teamTitle
      ? data.manager.managerName
      : null;
  const hasLiveNow =
    data.squad.inPlayScoringSlots > 0 ||
    data.squad.pitchStarters.some((s) => s.hasInPlayFixture) ||
    data.squad.benchSlots.some((s) => s.hasInPlayFixture);
  const gwText = hasLiveNow
    ? `${format(exCopy.gameweekLabel, { gw: data.gameweekId })} · ${liveCopy.liveBadge}`
    : format(exCopy.gameweekLabel, { gw: data.gameweekId });
  const chipLabel = chipLabelFor(data.squad.activeChip, exCopy);

  const shownGrossGwPts =
    subsMode === "post"
      ? data.squad.grossGwPoints
      : data.squad.preSubsGrossGwPoints;
  const shownTotalPts =
    subsMode === "post"
      ? data.squad.liveTotalPoints
      : data.squad.preSubsLiveTotalPoints;
  const shownRank =
    subsMode === "post" ? data.rank.postSubsRank : data.rank.preSubsRank;

  // 2. Broadcast Header Bar (Team/Manager Identity + GW/Chip Badges + 3 KPI Tiles)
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
    const tileH = Math.round(hr.height * 0.74);
    const tileY = midY - tileH / 2;
    const tileGap = 8;
    const gwTileW = 122;
    const totalTileW = 118;
    const rankTileW = 146;

    type ScoreTileSpec = {
      width: number;
      value: string;
      label: string;
      variant: "primary" | "total" | "rank";
    };

    const gwPtsStr =
      data.squad.transferHitCost > 0
        ? `${shownGrossGwPts} (-${data.squad.transferHitCost})`
        : String(shownGrossGwPts);
    const totalPtsStr = shownTotalPts.toLocaleString("en-US");
    const rankStr =
      shownRank > 0 ? shownRank.toLocaleString("en-US") : "—";

    const tilesInnerToOuter: ScoreTileSpec[] = [
      {
        width: gwTileW,
        value: gwPtsStr,
        label: exCopy.gwPointsLabel,
        variant: "primary",
      },
      {
        width: totalTileW,
        value: totalPtsStr,
        label: exCopy.totalPointsLabel,
        variant: "total",
      },
      {
        width: rankTileW,
        value: rankStr,
        label: exCopy.overallRankLabel,
        variant: "rank",
      },
    ];

    const totalTilesW =
      tilesInnerToOuter.reduce((sum, t) => sum + t.width, 0) +
      tileGap * (tilesInnerToOuter.length - 1);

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

    // Two-Tier Identity Stack (Top: Team Name | Bottom: GW Pill + Chip Pill + Manager Name)
    const identityStartEdge = isAr
      ? hr.x + hr.width - 18
      : hr.x + 18;
    const tilesBoundaryEdge = isAr
      ? hr.x + outerPad + totalTilesW + 16
      : hr.x + hr.width - outerPad - totalTilesW - 16;
    const maxIdentityW = Math.max(
      160,
      Math.abs(identityStartEdge - tilesBoundaryEdge)
    );

    const nameY = hr.y + Math.round(hr.height * 0.33);
    ctx.fillStyle = tokens.white;
    ctx.textBaseline = "middle";
    ctx.textAlign = isAr ? "right" : "left";
    drawShrinkToFitText(
      ctx,
      teamTitle,
      identityStartEdge,
      nameY,
      maxIdentityW,
      Math.round(hr.height * 0.39),
      16,
      900,
      headingFont
    );

    // Bottom badge row: GW Pill + Optional Active Chip Pill + Manager Name
    const pillH = Math.round(hr.height * 0.29);
    const pillY = hr.y + Math.round(hr.height * 0.72) - pillH / 2;
    const pillFontSize = Math.max(11, Math.round(pillH * 0.56));
    ctx.font = fontSpec(800, pillFontSize, bodyFont);
    const gwPillW = Math.min(
      Math.round(maxIdentityW * 0.45),
      Math.max(88, Math.ceil(ctx.measureText(gwText).width) + 22)
    );
    const gwPillX = isAr ? identityStartEdge - gwPillW : identityStartEdge;

    drawRoundedRect(ctx, gwPillX, pillY, gwPillW, pillH, pillH / 2);
    if (hasLiveNow) {
      const livePillGrad = ctx.createLinearGradient(
        gwPillX,
        pillY,
        gwPillX + gwPillW,
        pillY
      );
      livePillGrad.addColorStop(0, tokens.fplMagenta);
      livePillGrad.addColorStop(0.55, tokens.plPink);
      livePillGrad.addColorStop(1, tokens.plOrange);
      ctx.fillStyle = livePillGrad;
    } else {
      ctx.fillStyle = tokens.pitch;
    }
    ctx.fill();

    ctx.fillStyle = hasLiveNow ? tokens.white : tokens.navyDeep;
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

    let nextEdgeX = isAr ? gwPillX - 8 : gwPillX + gwPillW + 8;
    let remainingRowW = maxIdentityW - gwPillW - 8;

    if (chipLabel && remainingRowW >= 64) {
      ctx.font = fontSpec(800, pillFontSize, bodyFont);
      const chipPillW = Math.min(
        Math.round(remainingRowW * 0.55),
        Math.max(64, Math.ceil(ctx.measureText(chipLabel).width) + 20)
      );
      const chipPillX = isAr ? nextEdgeX - chipPillW : nextEdgeX;

      drawRoundedRect(ctx, chipPillX, pillY, chipPillW, pillH, pillH / 2);
      ctx.fillStyle = tokenWithAlpha(tokens.gold, 0.22);
      ctx.fill();
      ctx.strokeStyle = tokenWithAlpha(tokens.gold, 0.68);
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

      nextEdgeX = isAr ? chipPillX - 10 : chipPillX + chipPillW + 10;
      remainingRowW -= chipPillW + 10;
    }

    if (managerSub && remainingRowW >= 72) {
      ctx.fillStyle = tokenWithAlpha(tokens.white, 0.72);
      ctx.textAlign = isAr ? "right" : "left";
      ctx.textBaseline = "middle";
      drawShrinkToFitText(
        ctx,
        managerSub,
        nextEdgeX,
        pillY + pillH / 2 + 0.5,
        remainingRowW,
        Math.max(12, Math.round(hr.height * 0.19)),
        10,
        700,
        bodyFont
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

  // 4. Map all 15 slots onto deterministic layout coordinates
  const slotPairs: Array<{
    uid: string;
    slot: LiveSquadSlot;
    isBench: boolean;
  }> = [
    ...gkp.map((s, i) => ({ uid: `gkp_${i}`, slot: s, isBench: false })),
    ...def.map((s, i) => ({ uid: `def_${i}`, slot: s, isBench: false })),
    ...mid.map((s, i) => ({ uid: `mid_${i}`, slot: s, isBench: false })),
    ...fwd.map((s, i) => ({ uid: `fwd_${i}`, slot: s, isBench: false })),
    ...data.squad.benchSlots.slice(0, 4).map((s, i) => ({
      uid: `bench_${i}`,
      slot: s,
      isBench: true,
    })),
  ];

  const loadedPhotos = await Promise.all(
    slotPairs.map(({ slot }) =>
      slot.player
        ? loadPitchPhotoCached(slot.player.code)
        : Promise.resolve<CachedPortrait>({ img: null, isPlaceholder: true })
    )
  );

  const isBenchBoost = data.squad.activeChip === "bboost";

  // 5. Draw all 15 Player Cards with real-time Live / Upcoming / Finished styling
  for (let i = 0; i < slotPairs.length; i++) {
    const { uid, slot, isBench } = slotPairs[i]!;
    const rect = layout.cardsByUid[uid];
    if (!rect || !slot.player) continue;

    const photo = loadedPhotos[i]!;
    const visualState = resolveSlotVisualState(slot);
    const isLive = visualState === "live";
    const isUpcoming = visualState === "upcoming";

    const isEffectiveCaptain =
      !isBench &&
      (slot.effectiveMultiplier >= 2 ||
        (slot.isCaptain && !data.squad.viceCaptainActivated));
    const isTripleCaptain =
      isEffectiveCaptain &&
      (slot.effectiveMultiplier === 3 || data.squad.activeChip === "3xc");
    const isEffectiveVice =
      !isBench && slot.isViceCaptain && !slot.viceCaptainActivated;

    const shownPoints = isBench ? slot.rawPoints : slot.multipliedPoints;
    const bottomText = isUpcoming
      ? formatUpcomingOpponentText(slot)
      : String(shownPoints);

    ctx.save();
    if (isBench && !isBenchBoost && !isLive) {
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
      formatDreamTeamCardName(slot.player.webName),
      rect.x + rect.width / 2,
      nameY + nameH / 2 + 1,
      rect.width - 12,
      Math.round(nameH * 0.56),
      11,
      800,
      latinBodyFont
    );

    // Bottom Status / Points / Upcoming Fixture Bar
    const subY = nameY + nameH;
    if (isLive) {
      // Vibrant Live gradient matching official live line (magenta -> hot pink -> coral orange)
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
    } else if (isUpcoming) {
      ctx.fillStyle = isBench && !isBenchBoost ? tokens.navySurface : tokens.slate700;
    } else if (isEffectiveCaptain) {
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
      ctx.fillStyle = isBench && !isBenchBoost ? tokens.navyDeep : tokens.navy;
    }
    ctx.fillRect(rect.x, subY, rect.width, subH);

    ctx.fillStyle =
      !isLive && !isUpcoming && isEffectiveCaptain
        ? tokens.navyDeep
        : tokens.white;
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

    // Card Border (Vibrant live glow for currently-playing players, emerald for Captain)
    drawRoundedRect(ctx, rect.x, rect.y, rect.width, rect.height, rect.radius);
    if (isLive) {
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
    } else if (isEffectiveCaptain) {
      ctx.strokeStyle = tokens.pitch;
      ctx.lineWidth = 2.6;
    } else {
      ctx.strokeStyle = tokenWithAlpha(tokens.white, 0.32);
      ctx.lineWidth = 1.5;
    }
    ctx.stroke();

    // Captain / Vice Circle Badge
    if (isEffectiveCaptain || isEffectiveVice) {
      const badgeR = Math.max(12, Math.round(rect.width * 0.105));
      const bx = rect.x + rect.width - badgeR - 6;
      const by = rect.y + badgeR + 6;
      ctx.beginPath();
      ctx.arc(bx, by, badgeR, 0, Math.PI * 2);
      ctx.fillStyle = isTripleCaptain ? tokens.gold : tokens.navyDeep;
      ctx.fill();
      ctx.strokeStyle = isTripleCaptain
        ? tokens.white
        : isEffectiveCaptain
          ? tokens.pitch
          : tokenWithAlpha(tokens.white, 0.55);
      ctx.lineWidth = 1.6;
      ctx.stroke();

      ctx.fillStyle = isTripleCaptain
        ? tokens.navyDeep
        : isEffectiveCaptain
          ? tokens.pitch
          : tokens.white;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = fontSpec(900, Math.round(badgeR * 1.15), latinHeadingFont);
      ctx.fillText(
        isTripleCaptain
          ? "TC" // i18n-exempt: universal FPL Triple Captain code
          : isEffectiveCaptain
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

  const exportResult: StudioExportResult = {
    blob,
    dataUrl: canvas.toDataURL("image/png"),
    filename: `doctorfpl-live-gw${data.gameweekId}-${data.manager.id}-${graphicLocale}.png`,
  };
  touchRenderCache(cacheKey, exportResult);
  return exportResult;
}
