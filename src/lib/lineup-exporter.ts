"use client";

import { LION_CROWN_D, LION_HEX_BODY_D } from "@/components/brand-icons";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { clubDisplayName } from "@/lib/club-name";
import { proxyRemoteImageUrl } from "@/lib/image-proxy";
import { getRealFormationSpec } from "@/lib/lineups-formations";
import type {
  LineupPlayerData,
  PublicClubLineupItem,
} from "@/lib/lineups-types";
import { formatPitchDisplayName } from "@/lib/pitch-squad";
import { availabilityKind } from "@/lib/player-badges";
import { getPlayerImage } from "@/lib/player-image";
import { getClubManagerVisual } from "@/lib/sections-managers";
import {
  drawRoundedRect,
  drawShrinkToFitText,
  fontSpec,
  loadImage,
  loadTeamBadgeImg,
  type StudioExportResult,
} from "@/lib/studio-exporter";
import {
  readStudioTokens,
  resolveFdrColors,
  tokenWithAlpha,
  type ResolvedStudioTokens,
} from "@/lib/studio-tokens";

const PLACEHOLDER_PHOTO_SRC = "/images/player-placeholder.svg";

/**
 * Extracts the exact 3 RGB gradient stops from a `.sections-mgr-{slug}` CSS
 * class in `globals.css` at runtime so Canvas2D matches the live club banner
 * 1:1 with zero hardcoded color literals in TypeScript.
 */
function readClubGradientStops(
  gradientClass: string,
  tokens: ResolvedStudioTokens
): [string, string, string] {
  if (typeof document !== "undefined") {
    const probe = document.createElement("div");
    probe.className = gradientClass;
    probe.style.position = "fixed";
    probe.style.visibility = "hidden";
    probe.style.pointerEvents = "none";
    document.body.appendChild(probe);
    try {
      const bg = getComputedStyle(probe).backgroundImage || "";
      const matches = bg.match(/rgba?\([^)]+\)/g);
      if (matches && matches.length >= 3) {
        return [matches[0]!, matches[1]!, matches[2]!];
      }
      if (matches && matches.length === 2) {
        return [matches[0]!, matches[1]!, tokens.navyDeep];
      }
    } finally {
      document.body.removeChild(probe);
    }
  }
  return [tokens.navyLight, tokens.navy, tokens.navyDeep];
}

async function loadLineupPlayerPhoto(
  player: LineupPlayerData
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

function formatEditorialDate(iso: string, locale: Locale): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-GB", {
    day: "numeric",
    month: "long",
  }).format(d);
}

function resolveInlineFlag(player: LineupPlayerData): {
  tone: "doubt" | "out";
  text: string;
} | null {
  const kind = availabilityKind(player.status);
  if (kind === "doubtful") {
    const pct =
      player.chanceOfPlaying !== null &&
      player.chanceOfPlaying > 0 &&
      player.chanceOfPlaying < 100
        ? `${player.chanceOfPlaying}%`
        : "!";
    return { tone: "doubt", text: pct };
  }
  if (kind === "injured" || kind === "suspended" || kind === "unavailable") {
    return { tone: "out", text: "!" };
  }
  if (
    player.chanceOfPlaying !== null &&
    player.chanceOfPlaying > 0 &&
    player.chanceOfPlaying < 100
  ) {
    return { tone: "doubt", text: `${player.chanceOfPlaying}%` };
  }
  return null;
}

/**
 * Draws the vector DoctorFPL Hex-Shield Lion + `DOCTOR FPL` + `doctorfpl.com`
 * brand corner signature inside the open upper corner of the tactical pitch.
 */
function drawCornerBrandSignature(params: {
  ctx: CanvasRenderingContext2D;
  x: number;
  y: number;
  tokens: ResolvedStudioTokens;
  latinHeadingFont: string;
  latinBodyFont: string;
}) {
  const { ctx, x, y, tokens, latinHeadingFont, latinBodyFont } = params;

  ctx.save();
  ctx.direction = "ltr";

  // Subtle frosted dark pill backing so the brand mark reads crisply over pitch lines
  const badgeW = 248;
  const badgeH = 66;
  drawRoundedRect(ctx, x, y, badgeW, badgeH, 16);
  ctx.fillStyle = tokenWithAlpha(tokens.navyDeep, 0.72);
  ctx.fill();
  ctx.strokeStyle = tokenWithAlpha(tokens.white, 0.16);
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Hex-Shield Lion Emblem (scaled cleanly from 256×256 SVG viewBox to 42×42)
  const logoSize = 42;
  const logoX = x + 13;
  const logoY = y + (badgeH - logoSize) / 2;
  const logoScale = logoSize / 256;

  ctx.save();
  ctx.translate(logoX, logoY);
  ctx.scale(logoScale, logoScale);
  const hexPath = new Path2D(LION_HEX_BODY_D);
  ctx.fillStyle = tokens.white;
  ctx.fill(hexPath);
  const crownPath = new Path2D(LION_CROWN_D);
  ctx.fillStyle = tokens.pitch;
  ctx.fill(crownPath);
  ctx.restore();

  // Wordmark: `DOCTOR ` (white) + `FPL` (pitch mint) on Line 1 | `doctorfpl.com` on Line 2
  const textX = logoX + logoSize + 11;
  const line1Y = y + 25;
  const line2Y = y + 46;

  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.font = fontSpec(900, 21, latinHeadingFont);
  const docText = "DOCTOR "; // i18n-exempt: brand wordmark
  const docW = ctx.measureText(docText).width;
  ctx.fillStyle = tokens.white;
  ctx.fillText(docText, textX, line1Y);

  ctx.fillStyle = tokens.pitch;
  ctx.fillText("FPL", textX + docW, line1Y); // i18n-exempt: brand wordmark

  ctx.font = fontSpec(700, 14, latinBodyFont);
  ctx.fillStyle = tokenWithAlpha(tokens.white, 0.78);
  ctx.fillText("doctorfpl.com", textX, line2Y); // i18n-exempt: brand domain

  ctx.restore();
}

/**
 * Draws the exact vertical dark-navy tactical half-pitch markings matching
 * `ClubLineupPitch`'s `TacticalPitchMarkingsSvg`.
 */
function drawTacticalHalfPitch(params: {
  ctx: CanvasRenderingContext2D;
  x: number;
  y: number;
  w: number;
  h: number;
  tokens: ResolvedStudioTokens;
}) {
  const { ctx, x, y, w, h, tokens } = params;

  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, 28);
  ctx.clip();

  // Base dark navy pitch background + subtle stadium emerald/cyan top glow
  ctx.fillStyle = tokens.navyDeep;
  ctx.fillRect(x, y, w, h);

  const topGlow = ctx.createRadialGradient(
    x + w * 0.5,
    y,
    20,
    x + w * 0.5,
    y,
    w * 0.78
  );
  topGlow.addColorStop(0, tokenWithAlpha(tokens.pitch, 0.16));
  topGlow.addColorStop(0.45, tokenWithAlpha(tokens.skyBright, 0.08));
  topGlow.addColorStop(1, tokenWithAlpha(tokens.navyDeep, 0));
  ctx.fillStyle = topGlow;
  ctx.fillRect(x, y, w, h);

  // Subtle horizontal grass banding
  const bands = 10;
  const bandH = h / bands;
  for (let i = 0; i < bands; i += 1) {
    if (i % 2 === 0) continue;
    ctx.fillStyle = tokenWithAlpha(tokens.white, 0.018);
    ctx.fillRect(x, y + i * bandH, w, bandH);
  }

  // Scaled tactical field lines (`400 × 540` reference space -> `w × h`)
  const sx = w / 400;
  const sy = h / 540;
  const lineWhite = tokenWithAlpha(tokens.white, 0.22);

  ctx.strokeStyle = lineWhite;
  ctx.lineWidth = 2.6;

  // Outer boundary
  drawRoundedRect(ctx, x + 4 * sx, y + 2 * sy, 392 * sx, 536 * sy, 8);
  ctx.stroke();

  // Top 18-yard penalty area
  ctx.strokeRect(x + 82 * sx, y + 2 * sy, 236 * sx, 96 * sy);

  // Top 6-yard goal box
  ctx.strokeRect(x + 140 * sx, y + 2 * sy, 120 * sx, 38 * sy);

  // Top penalty spot
  ctx.beginPath();
  ctx.arc(x + 200 * sx, y + 68 * sy, 4.5, 0, Math.PI * 2);
  ctx.fillStyle = tokenWithAlpha(tokens.pitch, 0.75);
  ctx.fill();

  // Top penalty D-arc
  ctx.beginPath();
  ctx.ellipse(
    x + 200 * sx,
    y + 98 * sy,
    48 * sx,
    48 * sy,
    0,
    0,
    Math.PI,
    false
  );
  ctx.strokeStyle = lineWhite;
  ctx.stroke();

  // Bottom center-circle semicircle
  ctx.beginPath();
  ctx.ellipse(
    x + 200 * sx,
    y + 538 * sy,
    74 * sx,
    74 * sy,
    0,
    Math.PI,
    Math.PI * 2,
    false
  );
  ctx.stroke();

  // Bottom center spot
  ctx.beginPath();
  ctx.arc(x + 200 * sx, y + 534 * sy, 5, 0, Math.PI * 2);
  ctx.fillStyle = tokenWithAlpha(tokens.pitch, 0.75);
  ctx.fill();

  ctx.restore();

  // Outer crisp border around pitch frame
  drawRoundedRect(ctx, x, y, w, h, 28);
  ctx.strokeStyle = tokenWithAlpha(tokens.navy, 0.25);
  ctx.lineWidth = 2;
  ctx.stroke();
}

/**
 * Renders a 2x Retina Predicted Lineup PNG (`1080×1480` CSS px -> `2160×2960` PNG)
 * matching DoctorFPL's live `/lineups` Club Card 1:1 (Club + Manager Broadcast Header
 * + Dark Navy Tactical Pitch with all 11 portraits, start-% badges, nameplates,
 * and DoctorFPL Lion + `doctorfpl.com` corner signature).
 */
export async function exportPredictedLineupGraphic(params: {
  item: PublicClubLineupItem;
  gameweekId: number;
  graphicLocale: Locale;
}): Promise<StudioExportResult> {
  const { item, gameweekId, graphicLocale } = params;
  const dict = getDictionary(graphicLocale);
  const copy = dict.lineups;
  const pressCopy = dict.pressConferences;
  const isAr = graphicLocale === "ar";
  const tokens = readStudioTokens();

  const W = 1080;
  const H = 1480;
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

  const clubName = clubDisplayName(
    {
      name: item.team.nameEn,
      shortName: item.team.shortName,
      nameAr: item.team.nameAr,
    },
    graphicLocale,
    dict
  );
  const visual = getClubManagerVisual(item.team.shortName);
  const gradStops = readClubGradientStops(visual.gradientClass, tokens);

  const spec = getRealFormationSpec(item.lineup.formation);
  const assignmentBySlot = new Map(
    item.lineup.players.map((a) => [a.slot, a])
  );

  // Load club crest, manager cutout, and all 11 player cutouts in parallel
  const [clubBadgeImg, managerImg, loadedPlayers] = await Promise.all([
    loadTeamBadgeImg(item.team.code),
    visual.imageSrc ? loadImage(visual.imageSrc, false) : Promise.resolve(null),
    Promise.all(
      spec.slots.map(async (slotSpec) => {
        const assignment = assignmentBySlot.get(slotSpec.slot);
        if (!assignment) return null;
        const photo = await loadLineupPlayerPhoto(assignment.player);
        return {
          slot: slotSpec.slot,
          player: assignment.player,
          startProbability: assignment.startProbability ?? 80,
          photo,
        };
      })
    ),
  ]);

  const playerBySlot = new Map(
    loadedPlayers
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .map((x) => [x.slot, x])
  );

  // 1. Clean White Card Canvas Background
  ctx.fillStyle = tokens.white;
  ctx.fillRect(0, 0, W, H);

  // 2. Signature Club + Manager Broadcast Header (`y = 0 .. 226`)
  const headerH = 226;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, W, headerH);
  ctx.clip();

  const headerGrad = ctx.createLinearGradient(0, 0, W * 0.85, headerH * 1.15);
  headerGrad.addColorStop(0, gradStops[0]);
  headerGrad.addColorStop(0.58, gradStops[1]);
  headerGrad.addColorStop(1, gradStops[2]);
  ctx.fillStyle = headerGrad;
  ctx.fillRect(0, 0, W, headerH);

  // Soft broadcast scrim for crisp white typography readability
  const scrimGrad = ctx.createLinearGradient(
    isAr ? W : 0,
    0,
    isAr ? 0 : W,
    0
  );
  scrimGrad.addColorStop(0, tokenWithAlpha(tokens.navyDeep, 0.36));
  scrimGrad.addColorStop(0.62, tokenWithAlpha(tokens.navyDeep, 0.14));
  scrimGrad.addColorStop(1, tokenWithAlpha(tokens.navyDeep, 0.04));
  ctx.fillStyle = scrimGrad;
  ctx.fillRect(0, 0, W, headerH);

  // Manager Cutout grounded at the end side (Left in AR, Right in EN)
  if (managerImg && managerImg.naturalWidth > 0) {
    const mw = managerImg.naturalWidth;
    const mh = managerImg.naturalHeight;
    const drawH = headerH * 0.98;
    const drawW = (mw / mh) * drawH;
    const mx = isAr ? 24 : W - 24 - drawW;
    const my = headerH - drawH + 4;
    ctx.drawImage(managerImg, mx, my, drawW, drawH);
  } else if (clubBadgeImg && clubBadgeImg.naturalWidth > 0) {
    // Soft watermark crest fallback if club has no manager cutout
    ctx.save();
    ctx.globalAlpha = 0.16;
    const wmSize = 180;
    const wx = isAr ? 28 : W - 28 - wmSize;
    ctx.drawImage(clubBadgeImg, wx, (headerH - wmSize) / 2, wmSize, wmSize);
    ctx.restore();
  }

  // Crest Halo + Club Name + Formation Pill + Fixture & Updated Date on Start Side
  const padX = 34;
  const haloR = 54;
  const haloCx = isAr ? W - padX - haloR : padX + haloR;
  const haloCy = headerH / 2;

  ctx.beginPath();
  ctx.arc(haloCx, haloCy, haloR, 0, Math.PI * 2);
  ctx.fillStyle = tokenWithAlpha(tokens.white, 0.92);
  ctx.fill();
  ctx.strokeStyle = tokenWithAlpha(tokens.white, 0.45);
  ctx.lineWidth = 3;
  ctx.stroke();

  if (clubBadgeImg && clubBadgeImg.naturalWidth > 0) {
    const bSize = 76;
    ctx.drawImage(
      clubBadgeImg,
      haloCx - bSize / 2,
      haloCy - bSize / 2,
      bSize,
      bSize
    );
  }

  const textStartX = isAr
    ? haloCx - haloR - 24
    : haloCx + haloR + 24;
  const managerReservedW = 240;
  const textMaxW = W - padX - haloR * 2 - 24 - managerReservedW - 20;

  // Row 1: Club Name + Formation Pill (`4-2-3-1`)
  const row1Y = headerH * 0.39;
  ctx.direction = isAr ? "rtl" : "ltr";
  ctx.font = fontSpec(900, 42, headingFont);
  const formText = item.lineup.formation;
  ctx.font = fontSpec(900, 24, latinHeadingFont);
  const formPillW = Math.max(114, Math.ceil(ctx.measureText(formText).width) + 34);
  const formPillH = 42;
  const clubAvailW = Math.max(180, textMaxW - formPillW - 18);

  ctx.fillStyle = tokens.white;
  ctx.textAlign = isAr ? "right" : "left";
  ctx.textBaseline = "middle";
  drawShrinkToFitText(
    ctx,
    clubName,
    textStartX,
    row1Y,
    clubAvailW,
    42,
    24,
    900,
    headingFont
  );

  ctx.font = fontSpec(900, 42, headingFont);
  const actualClubW = Math.min(clubAvailW, Math.ceil(ctx.measureText(clubName).width));
  const formPillX = isAr
    ? textStartX - actualClubW - 18 - formPillW
    : textStartX + actualClubW + 18;
  const formPillY = row1Y - formPillH / 2;

  drawRoundedRect(ctx, formPillX, formPillY, formPillW, formPillH, 13);
  ctx.fillStyle = tokenWithAlpha(tokens.navyDeep, 0.84);
  ctx.fill();
  ctx.strokeStyle = tokenWithAlpha(tokens.pitch, 0.52);
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.direction = "ltr";
  ctx.fillStyle = tokens.pitch;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = fontSpec(900, 24, latinHeadingFont);
  ctx.fillText(formText, formPillX + formPillW / 2, formPillY + formPillH / 2 + 1);

  // Row 2: `ضد` + FDR Opponent Chip (`TOT (H)`) + `· آخر تحديث ...`
  const row2Y = headerH * 0.69;
  const updatedDateStr = formatEditorialDate(item.lineup.updatedAt, graphicLocale);
  const updatedLabel = updatedDateStr
    ? `${copy.updatedAtLabel} ${updatedDateStr}`
    : "";

  let cursorX = textStartX;
  const fx = item.fixtures[0] ?? null;

  if (fx) {
    // `ضد` / `vs`
    ctx.direction = isAr ? "rtl" : "ltr";
    ctx.font = fontSpec(700, 21, bodyFont);
    ctx.fillStyle = tokenWithAlpha(tokens.white, 0.86);
    ctx.textAlign = isAr ? "right" : "left";
    ctx.textBaseline = "middle";
    const vsW = Math.ceil(ctx.measureText(pressCopy.vsPrefix).width);
    ctx.fillText(pressCopy.vsPrefix, cursorX, row2Y);
    cursorX = isAr ? cursorX - vsW - 10 : cursorX + vsW + 10;

    // Official FDR Pill (`TOT (H)`)
    const fxLabel = `${fx.opponentShort} (${fx.isHome ? copy.homeShort : copy.awayShort})`;
    ctx.direction = "ltr";
    ctx.font = fontSpec(900, 19, latinBodyFont);
    const fxPillW = Math.max(96, Math.ceil(ctx.measureText(fxLabel).width) + 26);
    const fxPillH = 34;
    const fxPillX = isAr ? cursorX - fxPillW : cursorX;
    const fxPillY = row2Y - fxPillH / 2;
    const fdr = resolveFdrColors(fx.difficulty ?? 3, tokens);

    drawRoundedRect(ctx, fxPillX, fxPillY, fxPillW, fxPillH, 10);
    ctx.fillStyle = fdr.bg;
    ctx.fill();

    ctx.fillStyle = fdr.ink;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(fxLabel, fxPillX + fxPillW / 2, fxPillY + fxPillH / 2 + 1);
    cursorX = isAr ? fxPillX - 14 : fxPillX + fxPillW + 14;
  }

  if (updatedLabel) {
    ctx.direction = isAr ? "rtl" : "ltr";
    ctx.fillStyle = tokenWithAlpha(tokens.white, 0.86);
    ctx.textAlign = isAr ? "right" : "left";
    ctx.textBaseline = "middle";
    const dateLine = fx ? `·  ${updatedLabel}` : updatedLabel;
    const remainW = isAr
      ? Math.max(120, cursorX - (managerReservedW + 20))
      : Math.max(120, W - managerReservedW - 20 - cursorX);
    drawShrinkToFitText(
      ctx,
      dateLine,
      cursorX,
      row2Y,
      remainW,
      20,
      14,
      700,
      bodyFont
    );
  }

  ctx.restore();

  // 3. Dark Navy Tactical Pitch Inside White Card Frame (`x=28, y=254, w=1024, h=1198`)
  const pitchX = 28;
  const pitchY = headerH + 28;
  const pitchW = W - 56;
  const pitchH = H - pitchY - 28;

  drawTacticalHalfPitch({
    ctx,
    x: pitchX,
    y: pitchY,
    w: pitchW,
    h: pitchH,
    tokens,
  });

  // 4. Corner Brand Signature (`DOCTOR FPL` + `doctorfpl.com` + Hex Lion) + GW Pill
  // Placed in the open upper-left & upper-right turf pockets beside the GK (zero overlap!)
  drawCornerBrandSignature({
    ctx,
    x: pitchX + 24,
    y: pitchY + 22,
    tokens,
    latinHeadingFont,
    latinBodyFont,
  });

  // Opposite Upper-Right GW Pill (`الجولة 19` / `GW 19`)
  const gwTagText = format(copy.gameweekLabel, { gw: gameweekId });
  ctx.save();
  ctx.direction = isAr ? "rtl" : "ltr";
  ctx.font = fontSpec(900, 20, bodyFont);
  const gwTagW = Math.max(126, Math.ceil(ctx.measureText(gwTagText).width) + 34);
  const gwTagH = 44;
  const gwTagX = pitchX + pitchW - 24 - gwTagW;
  const gwTagY = pitchY + 32;

  drawRoundedRect(ctx, gwTagX, gwTagY, gwTagW, gwTagH, 22);
  ctx.fillStyle = tokenWithAlpha(tokens.navyDeep, 0.78);
  ctx.fill();
  ctx.strokeStyle = tokenWithAlpha(tokens.pitch, 0.55);
  ctx.lineWidth = 1.6;
  ctx.stroke();

  ctx.fillStyle = tokens.pitch;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  drawShrinkToFitText(
    ctx,
    gwTagText,
    gwTagX + gwTagW / 2,
    gwTagY + gwTagH / 2 + 1,
    gwTagW - 20,
    20,
    14,
    900,
    bodyFont
  );
  ctx.restore();

  // 5. Render All 11 Tactical Players Matching `PlayerSlotVisual` 1:1
  const rowCount = spec.rows.length;
  const innerTopPad = 32;
  const innerBottomPad = 26;
  const usableH = pitchH - innerTopPad - innerBottomPad;
  const rowStepY = rowCount > 1 ? usableH / rowCount : usableH;

  // Scale portrait/card slightly for 6-row formations so spacing stays generous
  const portraitBase = rowCount >= 6 ? 116 : rowCount === 5 ? 136 : 154;

  ctx.direction = "ltr";
  for (let rIdx = 0; rIdx < rowCount; rIdx += 1) {
    const row = spec.rows[rIdx]!;
    const count = row.slots.length;
    const wideRow = count >= 5;
    const portraitSize = wideRow ? Math.round(portraitBase * 0.88) : portraitBase;
    const nameW = wideRow
      ? Math.min(182, Math.floor((pitchW - 44) / count) - 10)
      : Math.min(220, Math.round(portraitSize * 1.48));
    const nameH = rowCount >= 6 ? 38 : 44;
    const totalCardH = portraitSize + nameH + 4;

    const rowCenterY = pitchY + innerTopPad + rowStepY * (rIdx + 0.5);
    const cardTopY = Math.round(rowCenterY - totalCardH / 2);

    const sideMargin = count === 1 ? 0 : count === 2 ? 170 : count === 3 ? 76 : 26;
    const availW = pitchW - sideMargin * 2;
    const cellW = availW / count;

    for (let cIdx = 0; cIdx < count; cIdx += 1) {
      const slotSpec = row.slots[cIdx]!;
      const entry = playerBySlot.get(slotSpec.slot);
      if (!entry) continue;

      const cx = Math.round(pitchX + sideMargin + cellW * (cIdx + 0.5));
      const frameX = Math.round(cx - portraitSize / 2);
      const frameY = cardTopY;

      // 5a. Portrait Rounded Glass Frame
      ctx.save();
      drawRoundedRect(ctx, frameX, frameY, portraitSize, portraitSize, 22);
      const frameGrad = ctx.createLinearGradient(
        frameX,
        frameY,
        frameX,
        frameY + portraitSize
      );
      frameGrad.addColorStop(0, tokenWithAlpha(tokens.white, 0.24));
      frameGrad.addColorStop(1, tokenWithAlpha(tokens.white, 0.09));
      ctx.fillStyle = frameGrad;
      ctx.fill();

      // Clip & draw studio player cutout inside portrait frame
      ctx.save();
      drawRoundedRect(ctx, frameX, frameY, portraitSize, portraitSize, 22);
      ctx.clip();
      const photo = entry.photo;
      if (photo.img && photo.img.naturalWidth > 0) {
        const iw = photo.img.naturalWidth;
        const ih = photo.img.naturalHeight;
        if (photo.isPlaceholder) {
          const th = portraitSize * 0.84;
          const tw = Math.min(portraitSize * 0.84, (iw / ih) * th);
          const dh = (ih / iw) * tw;
          ctx.drawImage(
            photo.img,
            frameX + (portraitSize - tw) / 2,
            frameY + (portraitSize - dh) / 2,
            tw,
            dh
          );
        } else {
          const dh = portraitSize * 1.12;
          const dw = (iw / ih) * dh;
          ctx.drawImage(
            photo.img,
            frameX + (portraitSize - dw) / 2,
            frameY + portraitSize * 0.04,
            dw,
            dh
          );
        }
      }
      ctx.restore();

      // Subtle frame border
      drawRoundedRect(ctx, frameX, frameY, portraitSize, portraitSize, 22);
      ctx.strokeStyle = tokenWithAlpha(tokens.white, 0.34);
      ctx.lineWidth = 2;
      ctx.stroke();

      // 5b. Optional FPL Injury/Doubt Badge at Top-Right of Portrait Frame
      const flag = resolveInlineFlag(entry.player);
      if (flag) {
        const fbH = 26;
        ctx.font = fontSpec(900, 15, latinHeadingFont);
        const fbW = Math.max(28, Math.ceil(ctx.measureText(flag.text).width) + 14);
        const fbX = frameX + portraitSize - fbW + 6;
        const fbY = frameY - 8;
        drawRoundedRect(ctx, fbX, fbY, fbW, fbH, fbH / 2);
        ctx.fillStyle = flag.tone === "doubt" ? tokens.gold : tokens.danger;
        ctx.fill();
        ctx.fillStyle = flag.tone === "doubt" ? tokens.navyDeep : tokens.white;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(flag.text, fbX + fbW / 2, fbY + fbH / 2 + 0.5);
      }

      // 5c. Crisp Dark Navy Rounded Nameplate Directly Below Portrait
      const nameX = Math.round(cx - nameW / 2);
      const nameY = frameY + portraitSize + 4;
      drawRoundedRect(ctx, nameX, nameY, nameW, nameH, nameH / 2);
      ctx.fillStyle = tokenWithAlpha(tokens.navyDeep, 0.94);
      ctx.fill();
      ctx.strokeStyle = tokenWithAlpha(tokens.white, 0.22);
      ctx.lineWidth = 1.6;
      ctx.stroke();

      const displayName = formatPitchDisplayName(entry.player.webName, "en");
      ctx.fillStyle = tokens.white;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      drawShrinkToFitText(
        ctx,
        displayName.label,
        cx,
        nameY + nameH / 2 + 1,
        nameW - 22,
        wideRow ? 20 : 23,
        14,
        800,
        latinBodyFont
      );

      // 5d. Overlapping Start % Pill (`95%` / `90%` / `75%`) Anchored Over Bottom of Portrait
      const pct = Math.min(100, Math.max(0, Math.round(entry.startProbability)));
      const pctText = `${pct}%`;
      const pctW = 74;
      const pctH = 30;
      const pctX = Math.round(cx - pctW / 2);
      const pctY = frameY + portraitSize - pctH + 6;

      ctx.save();
      ctx.shadowColor = tokenWithAlpha(tokens.navyDeep, 0.65);
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 3;
      drawRoundedRect(ctx, pctX, pctY, pctW, pctH, 10);
      ctx.fillStyle =
        pct >= 80
          ? tokens.pitch
          : pct >= 65
            ? tokens.skyBright
            : tokens.gold;
      ctx.fill();
      ctx.restore();

      ctx.fillStyle = tokens.navyDeep;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = fontSpec(900, 18, latinHeadingFont);
      ctx.fillText(pctText, cx, pctY + pctH / 2 + 1);

      ctx.restore();
    }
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
    filename: `doctorfpl-lineup-${item.team.shortName.toLowerCase()}-gw${gameweekId}-${graphicLocale}.png`,
  };
}
