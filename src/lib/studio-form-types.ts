import type { Locale } from "@/i18n/config";
import type { PlayerHistoryItem } from "@/lib/player-types";
import type {
  StudioBackgroundId,
  StudioCanvasFormat,
  StudioPlayerItem,
  StudioTeamRef,
  StudioVisualMode,
} from "@/lib/studio-types";

export type FormCanvasFormat = StudioCanvasFormat;

export const FORM_FORMATS: readonly FormCanvasFormat[] = [
  "square",
  "portrait",
  "story",
  "landscape",
];

export type FormPastGwCount = 3 | 4 | 5 | 6;

export const FORM_PAST_GW_OPTIONS: readonly FormPastGwCount[] = [3, 4, 5, 6];

export type FormBarTheme = "fpl_green" | "club_color" | "tier_glow";

export const FORM_BAR_THEMES: readonly FormBarTheme[] = [
  "fpl_green",
  "club_color",
  "tier_glow",
];

export type FormEndMetric = "price" | "window_total" | "ownership" | "form";

export const FORM_END_METRICS: readonly FormEndMetric[] = [
  "price",
  "window_total",
  "ownership",
  "form",
];

export type StudioFormSlotState = {
  playerId: number | null;
  /** Downscaled client-side ObjectURL when user uploads a custom full-bleed photo. */
  customPhotoUrl: string | null;
  /** Horizontal pan offset as percentage of panel width (`-50..50`). */
  photoX: number;
  /** Vertical pan offset as percentage of panel height (`-50..50`). */
  photoY: number;
  /** Photo zoom multiplier (`1..2.2`). */
  photoZoom: number;
  /** Optional custom display name override. */
  customName?: string;
};

export type StudioFormState = {
  slotA: StudioFormSlotState;
  slotB: StudioFormSlotState;
  format: FormCanvasFormat;
  backgroundId: StudioBackgroundId;
  customBgUrl: string | null;
  visualMode: StudioVisualMode;
  pastGwCount: FormPastGwCount;
  showNextGw: boolean;
  showHomeAway: boolean;
  barTheme: FormBarTheme;
  endMetric: FormEndMetric;
  showTitle: boolean;
  titleText: string;
  graphicLocale: Locale;
};

export type FormOpponentBadge = {
  code: number;
  shortName: string;
  isHome: boolean;
};

export type FormGwColumn = {
  gameweekId: number;
  /** `null` for upcoming `??` column or blank gameweek. */
  points: number | null;
  isUpcoming: boolean;
  isBlank: boolean;
  played: boolean;
  opponents: FormOpponentBadge[];
};

export function createEmptyFormSlot(playerId: number | null = null): StudioFormSlotState {
  return {
    playerId,
    customPhotoUrl: null,
    photoX: 0,
    photoY: 0,
    photoZoom: 1,
  };
}

export function clampPhotoPan(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(-50, Math.min(50, Math.round(val * 10) / 10));
}

export function clampPhotoZoom(val: number): number {
  if (!Number.isFinite(val)) return 1;
  return Math.max(1, Math.min(2.2, Math.round(val * 100) / 100));
}

/**
 * Resolves the latest completed/recorded GW across active players so a 2-player
 * split always displays an aligned, apples-to-apples GW window.
 */
export function resolveFormEndGw(params: {
  historyA: PlayerHistoryItem[];
  historyB: PlayerHistoryItem[];
  currentGwId: number | null;
}): number {
  let maxHist = 0;
  for (const row of params.historyA) {
    if (row.gameweekId > maxHist) maxHist = row.gameweekId;
  }
  for (const row of params.historyB) {
    if (row.gameweekId > maxHist) maxHist = row.gameweekId;
  }
  if (maxHist > 0) return maxHist;
  if (params.currentGwId && params.currentGwId > 1) {
    return params.currentGwId - 1;
  }
  return 1;
}

/**
 * Builds the exact ordered bar-chart columns (past N GWs + optional upcoming `??` GW)
 * for a player, automatically summing DGWs and handling BGWs cleanly.
 */
export function buildPlayerFormColumns(params: {
  player: StudioPlayerItem;
  history: PlayerHistoryItem[];
  teamByShortName: Map<string, StudioTeamRef>;
  pastGwCount: FormPastGwCount;
  showNextGw: boolean;
  endGwId: number;
  nextGwId: number | null;
}): FormGwColumn[] {
  const {
    player,
    history,
    teamByShortName,
    pastGwCount,
    showNextGw,
    endGwId,
    nextGwId,
  } = params;

  // Group history entries by gameweekId (handles DGWs cleanly)
  const byGw = new Map<number, PlayerHistoryItem[]>();
  for (const item of history) {
    const bucket = byGw.get(item.gameweekId);
    if (bucket) bucket.push(item);
    else byGw.set(item.gameweekId, [item]);
  }

  const startGw = Math.max(1, endGwId - pastGwCount + 1);
  const columns: FormGwColumn[] = [];

  for (let gw = startGw; gw <= endGwId; gw += 1) {
    const entries = byGw.get(gw) ?? [];
    if (entries.length === 0) {
      columns.push({
        gameweekId: gw,
        points: null,
        isUpcoming: false,
        isBlank: true,
        played: false,
        opponents: [],
      });
      continue;
    }

    let pts = 0;
    let mins = 0;
    const opponents: FormOpponentBadge[] = [];
    for (const e of entries) {
      pts += e.points;
      mins += e.minutes;
      opponents.push({
        code: e.opponent.code,
        shortName: e.opponent.shortName.toUpperCase(),
        isHome: e.isHome,
      });
    }

    columns.push({
      gameweekId: gw,
      points: pts,
      isUpcoming: false,
      isBlank: false,
      played: mins > 0,
      opponents: opponents.slice(0, 2),
    });
  }

  if (showNextGw) {
    const resolvedNextGw =
      nextGwId && nextGwId > endGwId
        ? nextGwId
        : (player.nextFixtures[0]?.gameweekId ?? endGwId + 1);

    const upcomingFxs = player.nextFixtures.filter(
      (fx) => fx.gameweekId === resolvedNextGw
    );

    const opponents: FormOpponentBadge[] = upcomingFxs
      .slice(0, 2)
      .map((fx) => {
        const key = fx.opponentShortName.toUpperCase();
        const team = teamByShortName.get(key);
        return {
          code: team?.code ?? 0,
          shortName: key,
          isHome: fx.isHome,
        };
      });

    columns.push({
      gameweekId: resolvedNextGw,
      points: null,
      isUpcoming: true,
      isBlank: opponents.length === 0,
      played: false,
      opponents,
    });
  }

  return columns;
}

/**
 * Shared scale ceiling across 1 or 2 players so bar heights stay proportional
 * and apples-to-apples during side-by-side comparisons.
 */
export function computeFormScaleMax(columnsList: FormGwColumn[][]): number {
  let peak = 0;
  for (const cols of columnsList) {
    for (const col of cols) {
      if (col.points !== null && col.points > peak) {
        peak = col.points;
      }
    }
  }
  return Math.max(4, peak);
}

/**
 * Computes bar fill ratio (`0..1`) with a smooth visual floor so low-scoring
 * stretches (`1, 2, 2, 3`) remain crisp and readable while hauls (`15+`) shine.
 */
export function computeFormBarRatio(
  col: FormGwColumn,
  scaleMax: number
): number {
  if (col.isUpcoming || col.isBlank || col.points === null) {
    return 0.12;
  }
  if (col.points <= 0) {
    return 0.14;
  }
  const safeMax = Math.max(4, scaleMax);
  const linear = Math.min(1, col.points / safeMax);
  // 0.24..1.00 range ensures `1 pt` is clearly taller than the flat `??` stub
  return 0.24 + linear * 0.76;
}

/**
 * Formats the end pill value on the bottom nameplate (`£6.9m`, `18 PTS`, `4.2%`, `5.8`).
 */
export function formatFormEndMetric(params: {
  player: StudioPlayerItem;
  columns: FormGwColumn[];
  metric: FormEndMetric;
  ptsShortLabel: string;
}): string {
  const { player, columns, metric, ptsShortLabel } = params;
  switch (metric) {
    case "window_total": {
      let sum = 0;
      for (const col of columns) {
        if (!col.isUpcoming && col.points !== null) sum += col.points;
      }
      return `${sum} ${ptsShortLabel}`;
    }
    case "ownership":
      return `${(player.selectedByPercent ?? 0).toFixed(1)}%`;
    case "form":
      return (player.form ?? 0).toFixed(1);
    case "price":
    default:
      return `£${(player.nowCost / 10).toFixed(1)}m`;
  }
}

/**
 * Resolves the crisp 3-letter FPL position code (or localized Arabic role) for the
 * leading segment of the nameplate.
 */
export function resolveFormPositionLabel(
  player: StudioPlayerItem,
  graphicLocale: Locale,
  arPositionLabels?: { gkp: string; def: string; mid: string; fwd: string }
): string {
  if (graphicLocale === "ar" && arPositionLabels) {
    switch (player.positionId) {
      case 1:
        return arPositionLabels.gkp;
      case 2:
        return arPositionLabels.def;
      case 3:
        return arPositionLabels.mid;
      case 4:
      default:
        return arPositionLabels.fwd;
    }
  }
  switch (player.positionId) {
    case 1:
      // i18n-exempt: standard FPL position code
      return "GKP";
    case 2:
      // i18n-exempt: standard FPL position code
      return "DEF";
    case 3:
      // i18n-exempt: standard FPL position code
      return "MID";
    case 4:
    default:
      // i18n-exempt: standard FPL position code
      return "FWD";
  }
}

/**
 * Fast client-side image optimizer for user-uploaded photos.
 * Downscales massive 4K/12MP phone photos to at most `1600px` on the longest side
 * so pan/zoom stays locked at 60fps with minimal RAM while exporting crisp 1080p+ PNGs.
 */
export async function optimizeUploadedFormPhoto(
  file: File,
  maxDimension = 1600
): Promise<string> {
  if (typeof window === "undefined") {
    return URL.createObjectURL(file);
  }

  try {
    let width = 0;
    let height = 0;
    let source: CanvasImageSource | null = null;
    let cleanupBitmap: ImageBitmap | null = null;
    let tempUrl: string | null = null;

    if (typeof createImageBitmap === "function") {
      try {
        const bitmap = await createImageBitmap(file);
        width = bitmap.width;
        height = bitmap.height;
        source = bitmap;
        cleanupBitmap = bitmap;
      } catch {
        // Fall through to HTMLImageElement loader below
      }
    }

    if (!source) {
      tempUrl = URL.createObjectURL(file);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("decode_failed")); // i18n-exempt: internal runtime error
        el.src = tempUrl!;
      });
      width = img.naturalWidth;
      height = img.naturalHeight;
      source = img;
    }

    const longest = Math.max(width, height);
    if (!longest || longest <= maxDimension) {
      cleanupBitmap?.close();
      if (tempUrl) return tempUrl;
      return URL.createObjectURL(file);
    }

    const scale = maxDimension / longest;
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      cleanupBitmap?.close();
      if (tempUrl) return tempUrl;
      return URL.createObjectURL(file);
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(source, 0, 0, targetW, targetH);

    cleanupBitmap?.close();
    if (tempUrl) URL.revokeObjectURL(tempUrl);

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(
        (out) => resolve(out),
        file.type === "image/png" ? "image/png" : "image/jpeg",
        0.9
      );
    });

    if (blob) {
      return URL.createObjectURL(blob);
    }
    return URL.createObjectURL(file);
  } catch {
    return URL.createObjectURL(file);
  }
}
