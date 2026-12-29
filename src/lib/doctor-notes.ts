import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { computePlayerDisciplinaryProfile } from "./injuries-engine";
import { formatTenthsPrice } from "./price-changes-engine";
import {
  escapeTelegramHtml,
  resolvePublicSiteBaseUrl,
} from "./telegram-formatters";

export const ALL_DOCTOR_NOTE_KINDS = [
  "blank_streak",
  "unlucky_xgi",
  "rotation_risk",
  "cs_drought",
  "hot_streak",
  "bench_regret",
  "yellow_tightrope",
  "sudden_injury",
  "five_ft_cap",
] as const;

export type DoctorNoteKind = (typeof ALL_DOCTOR_NOTE_KINDS)[number];

export type DoctorNoteWindow = "post_gw" | "pre_deadline" | "urgent_injury";

export type DoctorNoteTone = "danger" | "gold" | "pitch";

export type DoctorNoteNextFixture = {
  gwId?: number;
  oppShort: string;
  isHome: boolean;
  fdr: 1 | 2 | 3 | 4 | 5;
};

export type PlayerRecentGwRow = {
  gwId: number;
  minutes: number;
  points: number;
  goals: number;
  assists: number;
  cleanSheet: boolean;
  goalsConceded: number;
  xG: number;
  xA: number;
};

export type DoctorNotePlayerInput = {
  id: number;
  code: number;
  webName: string;
  teamId: number;
  teamCode: number;
  teamShort: string;
  positionId: 1 | 2 | 3 | 4;
  positionShort: "GKP" | "DEF" | "MID" | "FWD";
  nowCost: number;
  form: number;
  selectedByPercent: number;
  status: string;
  chanceOfPlaying: number | null;
  yellowCards: number;
  redCards: number;
  minutes: number;
  starts: number;
  teamFinishedFixtures: number;
  nextFixture: DoctorNoteNextFixture | null;
  /** Up to 3 chronological upcoming fixtures for the Spotlight player card. */
  nextFixtures?: DoctorNoteNextFixture[];
  /** Ordered newest finished GW first (`gwId` descending). */
  recentGws: PlayerRecentGwRow[];
};

export type PlayerAvailabilitySnapshot = Record<
  string,
  { status: string; chanceOfPlaying: number | null }
>;

export type DoctorNoteHeroPlayer = {
  id: number;
  code: number;
  webName: string;
  teamCode: number;
  teamShort: string;
  positionShort: "GKP" | "DEF" | "MID" | "FWD";
  nowCost: number;
  form: number;
  selectedByPercent: number;
  nextFixture: DoctorNoteNextFixture | null;
  nextFixtures?: DoctorNoteNextFixture[];
};

export type DoctorNoteBenchPlayer = {
  id: number;
  code: number;
  webName: string;
  teamCode: number;
  teamShort: string;
  positionShort: "GKP" | "DEF" | "MID" | "FWD";
  points: number;
};

export type DoctorNoteCandidate = {
  kind: DoctorNoteKind;
  gwId: number;
  nextGwId: number;
  playerId: number | null;
  heroPlayer: DoctorNoteHeroPlayer | null;
  benchPlayers?: DoctorNoteBenchPlayer[];
  impactScore: number;
  metrics: {
    streak?: number;
    minutes?: number;
    xgi?: number;
    conceded?: number;
    returns?: number;
    benchPts?: number;
    starPts?: number;
    cards?: number;
    threshold?: number;
    cutoffMatch?: number;
    status?: string;
    chanceOfPlaying?: number | null;
    freeTransfers?: number;
  };
};

export type DoctorNoteCardStatTile = {
  label: string;
  value: string;
  fdr?: 1 | 2 | 3 | 4 | 5 | null;
  tone?: "default" | "pitch" | "gold" | "danger";
};

export type DoctorNoteCardData = {
  locale: Locale;
  kind: DoctorNoteKind;
  tone: DoctorNoteTone;
  gwId: number;
  quoteEyebrow: string;
  tagLabel: string;
  heroHeadline: string;
  heroSubtitle: string;
  heroPlayer: DoctorNoteHeroPlayer | null;
  benchPlayers?: DoctorNoteBenchPlayer[];
  badgeText?: string;
  fiveFtBadge: boolean;
  stats: [DoctorNoteCardStatTile, DoctorNoteCardStatTile, DoctorNoteCardStatTile];
};

export type SentDoctorNoteRecord = {
  gwId: number;
  kind: DoctorNoteKind;
  playerId: number | null;
  sentAtMs: number;
};

/** Hard anti-spam limits across scheduled notes (excludes urgent sudden_injury). */
export const DOCTOR_NOTE_MIN_SPACING_MS = 22 * 60 * 60 * 1000;
export const DOCTOR_NOTE_MAX_SCHEDULED_PER_GW = 2;

function toHeroPlayer(p: DoctorNotePlayerInput): DoctorNoteHeroPlayer {
  return {
    id: p.id,
    code: p.code,
    webName: p.webName,
    teamCode: p.teamCode,
    teamShort: p.teamShort,
    positionShort: p.positionShort,
    nowCost: p.nowCost,
    form: p.form,
    selectedByPercent: p.selectedByPercent,
    nextFixture: p.nextFixture,
    nextFixtures: p.nextFixtures ?? (p.nextFixture ? [p.nextFixture] : []),
  };
}

function isFitAndAvailable(p: DoctorNotePlayerInput): boolean {
  if (p.status !== "a") return false;
  if (typeof p.chanceOfPlaying === "number" && p.chanceOfPlaying < 100) {
    return false;
  }
  return true;
}

/**
 * Evaluates all 6 player-level scheduled Doctor Notes globally across the league
 * in a single O(N) pass (~2ms for 679 players), returning a map keyed by
 * `playerId` so per-subscriber matching requires zero DB queries.
 */
export function computeGlobalPlayerNoteSignals(
  players: ReadonlyArray<DoctorNotePlayerInput>,
  activeGwId: number,
  nextGwId: number
): Map<number, DoctorNoteCandidate[]> {
  const byPlayer = new Map<number, DoctorNoteCandidate[]>();

  const push = (playerId: number, candidate: DoctorNoteCandidate) => {
    const list = byPlayer.get(playerId);
    if (list) list.push(candidate);
    else byPlayer.set(playerId, [candidate]);
  };

  for (const p of players) {
    const hero = toHeroPlayer(p);
    const recent = [...p.recentGws].sort((a, b) => b.gwId - a.gwId);
    const prominenceBoost =
      Math.min(18, p.selectedByPercent * 0.45) + Math.min(10, p.nowCost / 18);

    // 1. Yellow Card Tightrope (4/5 before Match 19 or 9/10 before Match 32)
    if (isFitAndAvailable(p) && p.minutes >= 270 && p.yellowCards >= 4) {
      const disc = computePlayerDisciplinaryProfile({
        yellowCards: p.yellowCards,
        redCards: p.redCards,
        status: p.status,
        minutes: p.minutes,
        teamFinishedFixtures: p.teamFinishedFixtures,
      });
      if (disc.riskTier === "one_away" && disc.cardsRemainingToBan === 1) {
        push(p.id, {
          kind: "yellow_tightrope",
          gwId: activeGwId,
          nextGwId,
          playerId: p.id,
          heroPlayer: hero,
          impactScore: 84 + prominenceBoost,
          metrics: {
            cards: p.yellowCards,
            threshold: disc.activeThreshold,
            cutoffMatch: disc.activeCutoffMatch,
          },
        });
      }
    }

    if (recent.length === 0) continue;

    // 2. Rotation Risk (lost starting spot across the last 2 finished GWs)
    if (isFitAndAvailable(p) && recent.length >= 2) {
      const lastTwo = recent.slice(0, 2);
      const bothLowMins = lastTwo.every((r) => r.minutes <= 35);
      const priorStartsCount = recent.slice(2).filter((r) => r.minutes >= 60).length;
      const wasRegularStarter = p.starts >= 4 || priorStartsCount >= 2;
      if (bothLowMins && wasRegularStarter) {
        const twoGwMins = lastTwo.reduce((acc, r) => acc + r.minutes, 0);
        push(p.id, {
          kind: "rotation_risk",
          gwId: activeGwId,
          nextGwId,
          playerId: p.id,
          heroPlayer: hero,
          impactScore: 88 + prominenceBoost,
          metrics: {
            streak: 2,
            minutes: twoGwMins,
          },
        });
      }
    }

    // 3 & 4. Unlucky High xGI (Hold) vs Cold Blank Streak (MID / FWD)
    if (isFitAndAvailable(p) && (p.positionId === 3 || p.positionId === 4)) {
      let blankStreak = 0;
      let blankMins = 0;
      let blankXgi = 0;
      for (const row of recent) {
        if (row.minutes >= 45 && row.goals === 0 && row.assists === 0) {
          blankStreak += 1;
          blankMins += row.minutes;
          blankXgi += row.xG + row.xA;
        } else {
          break;
        }
      }

      const roundedXgi = Math.round(blankXgi * 100) / 100;
      const isUnluckyElite =
        (blankStreak >= 2 && blankMins >= 130 && roundedXgi >= 1.15) ||
        (blankStreak >= 3 && blankMins >= 180 && roundedXgi >= 1.45);

      if (isUnluckyElite) {
        push(p.id, {
          kind: "unlucky_xgi",
          gwId: activeGwId,
          nextGwId,
          playerId: p.id,
          heroPlayer: hero,
          impactScore: 78 + roundedXgi * 6 + prominenceBoost,
          metrics: {
            streak: blankStreak,
            minutes: blankMins,
            xgi: roundedXgi,
          },
        });
      } else if (blankStreak >= 3 && blankMins >= 150) {
        push(p.id, {
          kind: "blank_streak",
          gwId: activeGwId,
          nextGwId,
          playerId: p.id,
          heroPlayer: hero,
          impactScore: 82 + Math.min(18, (blankStreak - 2) * 6) + prominenceBoost,
          metrics: {
            streak: blankStreak,
            minutes: blankMins,
            xgi: roundedXgi,
          },
        });
      }
    }

    // 5. Clean Sheet Drought (GKP / DEF: 4+ straight GWs played without CS)
    if (isFitAndAvailable(p) && (p.positionId === 1 || p.positionId === 2)) {
      let csDrought = 0;
      let concededTotal = 0;
      let droughtMins = 0;
      for (const row of recent) {
        if (row.minutes >= 60 && !row.cleanSheet) {
          csDrought += 1;
          concededTotal += row.goalsConceded;
          droughtMins += row.minutes;
        } else {
          break;
        }
      }

      if (csDrought >= 4 && concededTotal >= 5) {
        push(p.id, {
          kind: "cs_drought",
          gwId: activeGwId,
          nextGwId,
          playerId: p.id,
          heroPlayer: hero,
          impactScore: 76 + Math.min(14, (csDrought - 3) * 4) + prominenceBoost,
          metrics: {
            streak: csDrought,
            conceded: concededTotal,
            minutes: droughtMins,
          },
        });
      }
    }

    // 6. Hot Streak (3+ straight GWs with G/A + favourable next fixture FDR <= 3)
    if (
      isFitAndAvailable(p) &&
      p.nextFixture &&
      p.nextFixture.fdr <= 3
    ) {
      let hotStreak = 0;
      let totalReturns = 0;
      let hotMins = 0;
      for (const row of recent) {
        const ret = row.goals + row.assists;
        if (row.minutes >= 30 && ret >= 1) {
          hotStreak += 1;
          totalReturns += ret;
          hotMins += row.minutes;
        } else {
          break;
        }
      }

      if (hotStreak >= 3) {
        push(p.id, {
          kind: "hot_streak",
          gwId: activeGwId,
          nextGwId,
          playerId: p.id,
          heroPlayer: hero,
          impactScore:
            75 +
            Math.min(15, totalReturns * 2.5) +
            (p.nextFixture.fdr <= 2 ? 6 : 0) +
            prominenceBoost,
          metrics: {
            streak: hotStreak,
            returns: totalReturns,
            minutes: hotMins,
          },
        });
      }
    }
  }

  return byPlayer;
}

/**
 * Detects players whose FPL availability JUST flipped from 100% fit to
 * injured/doubtful/suspended compared to the previous hourly snapshot.
 */
export function detectSuddenInjuryFlips(
  prevSnapshot: PlayerAvailabilitySnapshot,
  players: ReadonlyArray<DoctorNotePlayerInput>,
  activeGwId: number,
  nextGwId: number
): Map<number, DoctorNoteCandidate> {
  const flips = new Map<number, DoctorNoteCandidate>();

  for (const p of players) {
    const prev = prevSnapshot[String(p.id)];
    if (!prev) continue;

    const wasFit =
      prev.status === "a" &&
      (prev.chanceOfPlaying === null || prev.chanceOfPlaying === 100);
    const isNowFlagged =
      p.status === "i" ||
      p.status === "s" ||
      p.status === "d" ||
      (typeof p.chanceOfPlaying === "number" && p.chanceOfPlaying <= 75);

    if (!wasFit || !isNowFlagged) continue;

    const prominenceBoost =
      Math.min(20, p.selectedByPercent * 0.5) + Math.min(10, p.nowCost / 18);
    flips.set(p.id, {
      kind: "sudden_injury",
      gwId: activeGwId,
      nextGwId,
      playerId: p.id,
      heroPlayer: toHeroPlayer(p),
      impactScore: 100 + prominenceBoost,
      metrics: {
        status: p.status,
        chanceOfPlaying: p.chanceOfPlaying,
      },
    });
  }

  return flips;
}

export function buildAvailabilitySnapshot(
  players: ReadonlyArray<Pick<DoctorNotePlayerInput, "id" | "status" | "chanceOfPlaying">>
): PlayerAvailabilitySnapshot {
  const out: PlayerAvailabilitySnapshot = {};
  for (const p of players) {
    out[String(p.id)] = {
      status: p.status,
      chanceOfPlaying: p.chanceOfPlaying,
    };
  }
  return out;
}

/**
 * Evaluates squad-specific notes (`bench_regret` & `five_ft_cap`).
 */
export function evaluateSquadSpecificNotes({
  benchPicks,
  activeChip,
  freeTransfers,
  playersById,
  lastFinishedGwId,
  nextGwId,
}: {
  benchPicks: ReadonlyArray<{ playerId: number; points: number }>;
  activeChip: string | null;
  freeTransfers: number;
  playersById: ReadonlyMap<number, DoctorNotePlayerInput>;
  lastFinishedGwId: number;
  nextGwId: number;
}): DoctorNoteCandidate[] {
  const out: DoctorNoteCandidate[] = [];

  if (activeChip !== "bboost" && benchPicks.length > 0) {
    const benchPts = benchPicks.reduce((sum, b) => sum + b.points, 0);
    if (benchPts >= 12) {
      const topBench = [...benchPicks].sort((a, b) => b.points - a.points)[0];
      const topMeta = topBench ? playersById.get(topBench.playerId) : null;
      const benchPlayers: DoctorNoteBenchPlayer[] = [];
      for (const bp of benchPicks.slice(0, 4)) {
        const meta = playersById.get(bp.playerId);
        if (!meta) continue;
        benchPlayers.push({
          id: meta.id,
          code: meta.code,
          webName: meta.webName,
          teamCode: meta.teamCode,
          teamShort: meta.teamShort,
          positionShort: meta.positionShort,
          points: bp.points,
        });
      }
      if (topMeta && topBench) {
        out.push({
          kind: "bench_regret",
          gwId: lastFinishedGwId,
          nextGwId,
          playerId: topMeta.id,
          heroPlayer: toHeroPlayer(topMeta),
          benchPlayers,
          impactScore: benchPts >= 15 ? 96 : 80,
          metrics: {
            benchPts,
            starPts: topBench.points,
          },
        });
      }
    }
  }

  if (freeTransfers >= 5) {
    out.push({
      kind: "five_ft_cap",
      gwId: lastFinishedGwId,
      nextGwId,
      playerId: null,
      heroPlayer: null,
      impactScore: 98,
      metrics: {
        freeTransfers: 5,
      },
    });
  }

  return out;
}

const WINDOW_KIND_BONUS: Record<
  DoctorNoteWindow,
  Partial<Record<DoctorNoteKind, number>>
> = {
  post_gw: {
    bench_regret: 18,
    blank_streak: 16,
    rotation_risk: 15,
    unlucky_xgi: 12,
    cs_drought: 11,
    hot_streak: 10,
  },
  pre_deadline: {
    five_ft_cap: 30,
    yellow_tightrope: 22,
    rotation_risk: 16,
    blank_streak: 14,
    unlucky_xgi: 12,
    cs_drought: 10,
    hot_streak: 11,
  },
  urgent_injury: {
    sudden_injury: 50,
  },
};

/**
 * Picks AT MOST ONE highest-impact Doctor Note for a single manager in the
 * given dispatch window while strictly enforcing anti-spam pacing:
 * - Minimum 22 hours between any two scheduled notes
 * - Maximum 2 scheduled notes per Gameweek (spaced across separate days)
 * - Zero duplicate `(kind, playerId)` within the same GW cycle
 * - Starters weighted above bench players
 */
export function pickBestDoctorNoteForUser({
  window,
  gwId,
  starterIds,
  benchIds,
  globalSignalsByPlayer,
  squadNotes,
  sentHistory,
  nowMs = Date.now(),
}: {
  window: DoctorNoteWindow;
  gwId: number;
  starterIds: ReadonlySet<number>;
  benchIds: ReadonlySet<number>;
  globalSignalsByPlayer: ReadonlyMap<number, ReadonlyArray<DoctorNoteCandidate>>;
  squadNotes: ReadonlyArray<DoctorNoteCandidate>;
  sentHistory: ReadonlyArray<SentDoctorNoteRecord>;
  nowMs?: number;
}): DoctorNoteCandidate | null {
  const isScheduled = window !== "urgent_injury";

  if (isScheduled) {
    const scheduledThisGw = sentHistory.filter(
      (h) => h.gwId === gwId && h.kind !== "sudden_injury"
    );
    if (scheduledThisGw.length >= DOCTOR_NOTE_MAX_SCHEDULED_PER_GW) {
      return null;
    }

    const latestScheduledAt = sentHistory
      .filter((h) => h.kind !== "sudden_injury")
      .reduce((max, h) => Math.max(max, h.sentAtMs), 0);
    if (
      latestScheduledAt > 0 &&
      nowMs - latestScheduledAt < DOCTOR_NOTE_MIN_SPACING_MS
    ) {
      return null;
    }
  }

  const alreadySentKey = (kind: DoctorNoteKind, playerId: number | null) =>
    sentHistory.some(
      (h) => h.gwId === gwId && h.kind === kind && h.playerId === playerId
    );

  // Also avoid repeating the exact same scheduled kind twice in the same GW
  const sentScheduledKindsThisGw = new Set(
    sentHistory
      .filter((h) => h.gwId === gwId && h.kind !== "sudden_injury")
      .map((h) => h.kind)
  );

  const windowWeights = WINDOW_KIND_BONUS[window];
  const scored: Array<{ candidate: DoctorNoteCandidate; score: number }> = [];

  const allSquadIds = new Set<number>([...starterIds, ...benchIds]);
  for (const pid of allSquadIds) {
    const signals = globalSignalsByPlayer.get(pid);
    if (!signals) continue;
    const isStarter = starterIds.has(pid);

    for (const c of signals) {
      const wBonus = windowWeights[c.kind];
      if (wBonus === undefined) continue;
      if (alreadySentKey(c.kind, c.playerId)) continue;
      if (isScheduled && sentScheduledKindsThisGw.has(c.kind)) continue;

      // For blank/rotation/cs_drought, ignore pure bench fodder when starters exist
      const starterBonus = isStarter ? 15 : -14;
      scored.push({
        candidate: c,
        score: c.impactScore + wBonus + starterBonus,
      });
    }
  }

  for (const sq of squadNotes) {
    const wBonus = windowWeights[sq.kind];
    if (wBonus === undefined) continue;
    if (alreadySentKey(sq.kind, sq.playerId)) continue;
    if (isScheduled && sentScheduledKindsThisGw.has(sq.kind)) continue;
    scored.push({
      candidate: sq,
      score: sq.impactScore + wBonus + 12,
    });
  }

  if (scored.length === 0) return null;
  scored.sort((a, b) => b.score - a.score);
  return scored[0]!.candidate;
}

function formatStreakOrdinal(locale: Locale, count: number): string {
  const tg = getDictionary(locale).social.tg;
  if (count === 3) return tg.noteOrd3;
  if (count === 4) return tg.noteOrd4;
  if (count === 5) return tg.noteOrd5;
  if (count === 6) return tg.noteOrd6;
  return format(tg.noteOrdOther, { count });
}

function formatAvailabilityStatusText(
  locale: Locale,
  status: string | undefined,
  chance: number | null | undefined
): string {
  const tg = getDictionary(locale).social.tg;
  if (status === "s") return tg.noteStatusSuspended;
  if (status === "i" || chance === 0) return tg.noteStatusInjured;
  if (typeof chance === "number" && chance > 0 && chance < 100) {
    return format(tg.noteStatusDoubtfulPct, { pct: chance });
  }
  return tg.noteStatusDoubtful;
}

function formatAvailabilityQuoteText(
  locale: Locale,
  status: string | undefined,
  chance: number | null | undefined
): string {
  const tg = getDictionary(locale).social.tg;
  if (status === "s") return tg.noteQuoteSuspended;
  if (status === "i" || chance === 0) return tg.noteQuoteInjured;
  if (typeof chance === "number" && chance > 0 && chance < 100) {
    return format(tg.noteQuoteDoubtfulPct, { pct: chance });
  }
  return tg.noteQuoteDoubtful;
}

export function formatDoctorNoteFixtureLabel(
  fx: DoctorNoteNextFixture
): string {
  return `${fx.oppShort} (${fx.isHome ? "H" : "A"})`;
}

export function formatDoctorNoteBenchSlotLabel(
  positionShort: string,
  index: number
): string {
  if (index === 0 && positionShort === "GKP") return positionShort;
  return `${index}. ${positionShort}`;
}

function formatNextFixtureTile(
  locale: Locale,
  fx: DoctorNoteNextFixture | null
): DoctorNoteCardStatTile {
  const tg = getDictionary(locale).social.tg;
  if (!fx) {
    return {
      label: tg.noteCardStatNext,
      value: tg.noteCardStatBlankFixture,
      fdr: null,
      tone: "danger",
    };
  }
  return {
    label: tg.noteCardStatNext,
    value: formatDoctorNoteFixtureLabel(fx),
    fdr: fx.fdr,
  };
}

export function resolveDoctorNoteTone(kind: DoctorNoteKind): DoctorNoteTone {
  switch (kind) {
    case "hot_streak":
    case "five_ft_cap":
      return "pitch";
    case "unlucky_xgi":
    case "yellow_tightrope":
    case "bench_regret":
      return "gold";
    case "blank_streak":
    case "rotation_risk":
    case "cs_drought":
    case "sudden_injury":
      return "danger";
  }
}

/**
 * Formats ANY of the 9 Doctor Squad Notes into:
 * - Strictly 3-line founder-voice Telegram HTML caption (zero duplication of
 *   the card's telemetry boxes)
 * - Direct actionable deep-link button
 * - `DoctorNoteCardData` payload for the `1080×1080` Satori PNG Broadcast Card
 */
export function formatDoctorNoteTelegram({
  locale,
  note,
}: {
  locale: Locale;
  note: DoctorNoteCandidate;
}): {
  html: string;
  button: { text: string; url: string };
  card: DoctorNoteCardData;
} {
  const tg = getDictionary(locale).social.tg;
  const baseUrl = resolvePublicSiteBaseUrl();
  const hero = note.heroPlayer;
  const playerName = hero?.webName ?? "Player";
  const tone = resolveDoctorNoteTone(note.kind);
  const nextTile = formatNextFixtureTile(locale, hero?.nextFixture ?? null);

  let line1 = "";
  let line2 = "";
  let line3 = "";
  let buttonText = "";
  let buttonPath = "/planner";
  let tagLabel = "";
  let heroHeadline = "";
  let heroSubtitle = "";
  let badgeText: string | undefined;
  let stats: [
    DoctorNoteCardStatTile,
    DoctorNoteCardStatTile,
    DoctorNoteCardStatTile,
  ];

  switch (note.kind) {
    case "blank_streak": {
      const streak = note.metrics.streak ?? 3;
      const mins = note.metrics.minutes ?? 240;
      const xgi = (note.metrics.xgi ?? 0.35).toFixed(2);
      const streakOrd = formatStreakOrdinal(locale, streak);
      line1 = format(tg.noteBlankL1, { player: playerName });
      line2 = format(tg.noteBlankL2, { streakOrd });
      line3 = tg.noteBlankL3;
      buttonText = tg.noteBlankBtn;
      buttonPath = "/players";
      tagLabel = tg.noteCardTagBlank;
      heroHeadline = format(tg.noteCardHeroBlank, { streak });
      heroSubtitle = format(tg.noteCardSubBlank, { mins });
      badgeText = "0 G/A";
      stats = [
        nextTile,
        { label: tg.noteCardStatXgi, value: xgi, tone: "danger" },
        {
          label: tg.noteCardStatPrice,
          value: formatTenthsPrice(hero?.nowCost ?? 60),
        },
      ];
      break;
    }

    case "unlucky_xgi": {
      const streak = note.metrics.streak ?? 3;
      const xgi = (note.metrics.xgi ?? 1.85).toFixed(2);
      const mins = note.metrics.minutes ?? 255;
      line1 = format(tg.noteUnluckyL1, { player: playerName });
      line2 = tg.noteUnluckyL2;
      line3 = tg.noteUnluckyL3;
      buttonText = tg.noteUnluckyBtn;
      buttonPath = "/planner";
      tagLabel = tg.noteCardTagUnlucky;
      heroHeadline = format(tg.noteCardHeroUnlucky, { xgi, streak });
      heroSubtitle = tg.noteCardSubUnlucky;
      badgeText = `${xgi} xGI`;
      stats = [
        nextTile,
        { label: tg.noteCardStatXgi, value: xgi, tone: "gold" },
        { label: tg.noteCardStatMins, value: `${mins}'` },
      ];
      break;
    }

    case "rotation_risk": {
      const mins = note.metrics.minutes ?? 24;
      line1 = format(tg.noteRotationL1, { player: playerName });
      line2 = tg.noteRotationL2;
      line3 = tg.noteRotationL3;
      buttonText = tg.noteRotationBtn;
      buttonPath = "/planner";
      tagLabel = tg.noteCardTagRotation;
      heroHeadline = format(tg.noteCardHeroRotation, { mins });
      heroSubtitle = tg.noteCardSubRotation;
      badgeText = `${mins}'`;
      stats = [
        nextTile,
        { label: tg.noteCardStatMins, value: `${mins}'`, tone: "danger" },
        {
          label: tg.noteCardStatOwn,
          value: `${(hero?.selectedByPercent ?? 12).toFixed(1)}%`,
        },
      ];
      break;
    }

    case "cs_drought": {
      const streak = note.metrics.streak ?? 4;
      const conceded = note.metrics.conceded ?? 8;
      const isGkp = hero?.positionShort === "GKP";
      line1 = format(isGkp ? tg.noteCsDroughtGkL1 : tg.noteCsDroughtL1, {
        player: playerName,
      });
      line2 = format(isGkp ? tg.noteCsDroughtGkL2 : tg.noteCsDroughtL2, {
        streak,
      });
      line3 = isGkp ? tg.noteCsDroughtGkL3 : tg.noteCsDroughtL3;
      buttonText = isGkp ? tg.noteCsDroughtGkBtn : tg.noteCsDroughtBtn;
      buttonPath = "/fdr";
      tagLabel = tg.noteCardTagCsDrought;
      heroHeadline = format(tg.noteCardHeroCsDrought, { streak });
      heroSubtitle = format(tg.noteCardSubCsDrought, { conceded });
      badgeText = "0 CS";
      stats = [
        nextTile,
        {
          label: tg.noteCardStatPrice,
          value: formatTenthsPrice(hero?.nowCost ?? 50),
        },
        {
          label: tg.noteCardStatOwn,
          value: `${(hero?.selectedByPercent ?? 15).toFixed(1)}%`,
        },
      ];
      break;
    }

    case "hot_streak": {
      const streak = note.metrics.streak ?? 3;
      const returns = note.metrics.returns ?? 4;
      const streakOrd = formatStreakOrdinal(locale, streak);
      line1 = format(tg.noteHotStreakL1, { player: playerName });
      line2 = format(tg.noteHotStreakL2, { streakOrd });
      line3 = format(tg.noteHotStreakL3, { nextGw: note.nextGwId });
      buttonText = tg.noteHotStreakBtn;
      buttonPath = "/planner";
      tagLabel = tg.noteCardTagHotStreak;
      heroHeadline = format(tg.noteCardHeroHotStreak, { returns, streak });
      heroSubtitle = tg.noteCardSubHotStreak;
      badgeText = `+${returns} G/A`;
      stats = [
        nextTile,
        {
          label: tg.noteCardStatForm,
          value: (hero?.form ?? 8.2).toFixed(1),
          tone: "pitch",
        },
        {
          label: tg.noteCardStatOwn,
          value: `${(hero?.selectedByPercent ?? 28).toFixed(1)}%`,
        },
      ];
      break;
    }

    case "bench_regret": {
      const benchPts = note.metrics.benchPts ?? 16;
      const starPts = note.metrics.starPts ?? 9;
      line1 = format(tg.noteBenchRegretL1, { gw: note.gwId });
      line2 = format(tg.noteBenchRegretL2, { benchPts, player: playerName });
      line3 = tg.noteBenchRegretL3;
      buttonText = tg.noteBenchRegretBtn;
      buttonPath = "/planner";
      tagLabel = tg.noteCardTagBenchRegret;
      heroHeadline = format(tg.noteCardHeroBenchRegret, { benchPts });
      heroSubtitle = format(tg.noteCardSubBenchRegret, {
        player: playerName,
        starPts,
      });
      stats = [
        nextTile,
        {
          label: tg.noteCardStatPoints,
          value: `+${starPts}`,
          tone: "gold",
        },
        {
          label: tg.noteCardStatPrice,
          value: formatTenthsPrice(hero?.nowCost ?? 48),
        },
      ];
      break;
    }

    case "yellow_tightrope": {
      const cards = note.metrics.cards ?? 4;
      const threshold = note.metrics.threshold ?? 5;
      const cutoff = note.metrics.cutoffMatch ?? 19;
      line1 = format(tg.noteYellowL1, { player: playerName });
      line2 = format(tg.noteYellowL2, { cards, threshold });
      line3 = tg.noteYellowL3;
      buttonText = tg.noteYellowBtn;
      buttonPath = "/injuries";
      tagLabel = tg.noteCardTagYellow;
      heroHeadline = tg.noteCardHeroYellow;
      heroSubtitle = format(tg.noteCardSubYellow, { cutoff });
      badgeText = `${cards}/${threshold}`;
      stats = [
        nextTile,
        {
          label: tg.noteCardStatCards,
          value: `${cards}/${threshold}`,
          tone: "gold",
        },
        {
          label: tg.noteCardStatCutoff,
          value: format(tg.noteCardGwTag, { gw: cutoff }),
        },
      ];
      break;
    }

    case "sudden_injury": {
      const statusText = formatAvailabilityStatusText(
        locale,
        note.metrics.status,
        note.metrics.chanceOfPlaying
      );
      const quoteStatusText = formatAvailabilityQuoteText(
        locale,
        note.metrics.status,
        note.metrics.chanceOfPlaying
      );
      line1 = format(tg.noteInjuryL1, { player: playerName });
      line2 = format(tg.noteInjuryL2, { statusText });
      line3 = tg.noteInjuryL3;
      buttonText = tg.noteInjuryBtn;
      buttonPath = "/injuries";
      tagLabel = tg.noteCardTagInjury;
      heroHeadline = format(tg.noteCardHeroInjury, {
        statusText: quoteStatusText,
      });
      heroSubtitle = tg.noteCardSubInjury;
      stats = [
        nextTile,
        {
          label: tg.noteCardStatPrice,
          value: formatTenthsPrice(hero?.nowCost ?? 75),
        },
        {
          label: tg.noteCardStatOwn,
          value: `${(hero?.selectedByPercent ?? 24).toFixed(1)}%`,
        },
      ];
      break;
    }

    case "five_ft_cap": {
      line1 = format(tg.noteFiveFtL1, { nextGw: note.nextGwId });
      line2 = tg.noteFiveFtL2;
      line3 = tg.noteFiveFtL3;
      buttonText = tg.noteFiveFtBtn;
      buttonPath = "/planner";
      tagLabel = tg.noteCardTagFiveFt;
      heroHeadline = format(tg.noteCardHeroFiveFt, { nextGw: note.nextGwId });
      heroSubtitle = format(tg.noteCardSubFiveFt, { nextGw: note.nextGwId });
      badgeText = `5 ${tg.noteCardFiveFtUnit}`;
      stats = [
        { label: tg.noteCardStatBanked, value: "5 FT", tone: "pitch" },
        { label: tg.noteCardStatCap, value: "5 / 5", tone: "gold" },
        {
          label: tg.noteCardStatTargetGw,
          value: format(tg.noteCardGwTag, { gw: note.nextGwId }),
        },
      ];
      break;
    }
  }

  const html = [
    `<b>${escapeTelegramHtml(line1)}</b>`,
    escapeTelegramHtml(line2),
    escapeTelegramHtml(line3),
  ].join("\n\n");

  const card: DoctorNoteCardData = {
    locale,
    kind: note.kind,
    tone,
    gwId: note.kind === "five_ft_cap" ? note.nextGwId : note.gwId,
    quoteEyebrow: tg.noteCardQuoteEyebrow,
    tagLabel,
    heroHeadline,
    heroSubtitle,
    heroPlayer: hero,
    benchPlayers: note.benchPlayers,
    badgeText,
    fiveFtBadge: note.kind === "five_ft_cap",
    stats,
  };

  return {
    html,
    button: {
      text: buttonText,
      url: `${baseUrl}${localePath(locale, buttonPath)}`,
    },
    card,
  };
}
