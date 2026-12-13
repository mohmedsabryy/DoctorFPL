import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import {
  buildAvailabilitySnapshot,
  computeGlobalPlayerNoteSignals,
  detectSuddenInjuryFlips,
  evaluateSquadSpecificNotes,
  formatDoctorNoteTelegram,
  pickBestDoctorNoteForUser,
  type DoctorNoteCandidate,
  type DoctorNoteKind,
  type DoctorNoteNextFixture,
  type DoctorNotePlayerInput,
  type DoctorNoteWindow,
  type PlayerAvailabilitySnapshot,
  type PlayerRecentGwRow,
  type SentDoctorNoteRecord,
} from "@/lib/doctor-notes";
import {
  CACHE_KEYS,
  cacheGet,
  cacheSet,
  tryAcquireLock,
} from "@/lib/fpl-cache";
import { loadManagerGwPicks, loadManagerHistory } from "@/lib/fpl-manager";
import { reconstructFreeTransfersFromHistory } from "@/lib/planner-engine";
import { prisma } from "@/lib/prisma";
import {
  hasTelegramBotToken,
  sendTelegramBatch,
  sendTelegramRichDetailed,
} from "@/lib/telegram";
import { renderDoctorNoteCardBuffer } from "./doctor-note-card-image";
import { recordSocialBroadcastLog } from "./social-notifications";
import { querySocialSettings } from "./social-settings";

type OptedInSubscriber = {
  userId: string;
  chatId: bigint;
  fplManagerId: number;
  locale: Locale;
};

function toFdr(raw: number | null | undefined): 1 | 2 | 3 | 4 | 5 {
  if (!raw || raw <= 1) return 1;
  if (raw === 2) return 2;
  if (raw === 3) return 3;
  if (raw === 4) return 4;
  return 5;
}

function toPosId(raw: number): 1 | 2 | 3 | 4 {
  if (raw === 1 || raw === 2 || raw === 3 || raw === 4) return raw;
  return 3;
}

function toPosShort(posId: 1 | 2 | 3 | 4): "GKP" | "DEF" | "MID" | "FWD" {
  if (posId === 1) return "GKP";
  if (posId === 2) return "DEF";
  if (posId === 3) return "MID";
  return "FWD";
}

function rawStartsFromJson(raw: unknown): number {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return 0;
  const v = (raw as Record<string, unknown>).starts;
  return typeof v === "number" && Number.isFinite(v) ? Math.trunc(v) : 0;
}

function rawCardsFromJson(raw: unknown): { yellow: number; red: number } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { yellow: 0, red: 0 };
  }
  const rec = raw as Record<string, unknown>;
  const yellow =
    typeof rec.yellow_cards === "number" && Number.isFinite(rec.yellow_cards)
      ? Math.trunc(rec.yellow_cards)
      : 0;
  const red =
    typeof rec.red_cards === "number" && Number.isFinite(rec.red_cards)
      ? Math.trunc(rec.red_cards)
      : 0;
  return { yellow, red };
}

async function loadLeagueNoteDataset(): Promise<{
  lastFinishedGwId: number | null;
  lastFinishedGwLastKickoffMs: number | null;
  nextGwId: number;
  nextDeadlineMs: number | null;
  players: DoctorNotePlayerInput[];
  playersById: Map<number, DoctorNotePlayerInput>;
  latestGwPointsByPlayer: Map<number, number>;
}> {
  const now = new Date();
  const [gameweeks, fixtures, playerRows] = await Promise.all([
    prisma.gameweek.findMany({
      orderBy: { id: "asc" },
      select: {
        id: true,
        deadlineTime: true,
        finished: true,
        dataChecked: true,
        isCurrent: true,
        isNext: true,
      },
    }),
    prisma.fixture.findMany({
      select: {
        gameweekId: true,
        finished: true,
        kickoffTime: true,
        homeTeamId: true,
        awayTeamId: true,
        teamHDifficulty: true,
        teamADifficulty: true,
        homeTeam: { select: { shortName: true } },
        awayTeam: { select: { shortName: true } },
      },
    }),
    prisma.player.findMany({
      select: {
        id: true,
        code: true,
        webName: true,
        teamId: true,
        positionId: true,
        nowCost: true,
        form: true,
        selectedByPercent: true,
        status: true,
        chanceOfPlaying: true,
        minutes: true,
        raw: true,
        team: { select: { code: true, shortName: true } },
      },
    }),
  ]);

  const finishedGws = gameweeks.filter((g) => g.finished && g.dataChecked);
  const lastFinishedGw = finishedGws.at(-1) ?? null;
  const nextGw =
    gameweeks.find((g) => g.deadlineTime.getTime() > now.getTime()) ??
    gameweeks.find((g) => g.isNext) ??
    null;

  const lastFinishedGwId = lastFinishedGw?.id ?? null;
  const nextGwId =
    nextGw?.id ?? (lastFinishedGwId ? Math.min(38, lastFinishedGwId + 1) : 1);
  const nextDeadlineMs = nextGw ? nextGw.deadlineTime.getTime() : null;

  // Per-club finished matches & next 3 chronological upcoming fixtures
  const finishedByTeam = new Map<number, number>();
  const upcomingFixturesByTeam = new Map<
    number,
    Array<{ gwId: number; kickoffMs: number; fx: DoctorNoteNextFixture }>
  >();
  let lastFinishedGwLastKickoffMs: number | null = null;

  for (const fx of fixtures) {
    if (fx.finished) {
      finishedByTeam.set(
        fx.homeTeamId,
        (finishedByTeam.get(fx.homeTeamId) ?? 0) + 1
      );
      finishedByTeam.set(
        fx.awayTeamId,
        (finishedByTeam.get(fx.awayTeamId) ?? 0) + 1
      );
      if (
        lastFinishedGwId !== null &&
        fx.gameweekId === lastFinishedGwId &&
        fx.kickoffTime
      ) {
        const ko = fx.kickoffTime.getTime();
        if (
          lastFinishedGwLastKickoffMs === null ||
          ko > lastFinishedGwLastKickoffMs
        ) {
          lastFinishedGwLastKickoffMs = ko;
        }
      }
      continue;
    }

    if (fx.gameweekId === null) continue;
    const ko = fx.kickoffTime?.getTime() ?? Number.MAX_SAFE_INTEGER;

    const pushUpcoming = (
      teamId: number,
      oppShort: string,
      isHome: boolean,
      rawFdr: number | null
    ) => {
      const entry = {
        gwId: fx.gameweekId!,
        kickoffMs: ko,
        fx: { gwId: fx.gameweekId!, oppShort, isHome, fdr: toFdr(rawFdr) },
      };
      const list = upcomingFixturesByTeam.get(teamId);
      if (list) list.push(entry);
      else upcomingFixturesByTeam.set(teamId, [entry]);
    };

    pushUpcoming(fx.homeTeamId, fx.awayTeam.shortName, true, fx.teamHDifficulty);
    pushUpcoming(fx.awayTeamId, fx.homeTeam.shortName, false, fx.teamADifficulty);
  }

  const nextThreeByTeam = new Map<number, DoctorNoteNextFixture[]>();
  for (const [teamId, list] of upcomingFixturesByTeam) {
    list.sort((a, b) => a.gwId - b.gwId || a.kickoffMs - b.kickoffMs);
    nextThreeByTeam.set(
      teamId,
      list.slice(0, 3).map((item) => item.fx)
    );
  }

  // Pull recent 6 finished GWs of `player_gameweek_stats` in ONE query
  const recentGwIds = finishedGws.slice(-6).map((g) => g.id);
  const recentStatsByPlayer = new Map<number, Map<number, PlayerRecentGwRow>>();
  const latestGwPointsByPlayer = new Map<number, number>();

  if (recentGwIds.length > 0) {
    const statRows = await prisma.playerGameweekStat.findMany({
      where: { gameweekId: { in: recentGwIds } },
      select: {
        playerId: true,
        gameweekId: true,
        minutes: true,
        points: true,
        goals: true,
        assists: true,
        cleanSheet: true,
        goalsConceded: true,
        expectedGoals: true,
        expectedAssists: true,
      },
    });

    for (const st of statRows) {
      let byGw = recentStatsByPlayer.get(st.playerId);
      if (!byGw) {
        byGw = new Map<number, PlayerRecentGwRow>();
        recentStatsByPlayer.set(st.playerId, byGw);
      }
      const existing = byGw.get(st.gameweekId);
      const xG = st.expectedGoals ? Number(st.expectedGoals) : 0;
      const xA = st.expectedAssists ? Number(st.expectedAssists) : 0;

      if (existing) {
        existing.minutes += st.minutes;
        existing.points += st.points;
        existing.goals += st.goals;
        existing.assists += st.assists;
        existing.cleanSheet = existing.cleanSheet || st.cleanSheet;
        existing.goalsConceded += st.goalsConceded;
        existing.xG += Number.isFinite(xG) ? xG : 0;
        existing.xA += Number.isFinite(xA) ? xA : 0;
      } else {
        byGw.set(st.gameweekId, {
          gwId: st.gameweekId,
          minutes: st.minutes,
          points: st.points,
          goals: st.goals,
          assists: st.assists,
          cleanSheet: st.cleanSheet,
          goalsConceded: st.goalsConceded,
          xG: Number.isFinite(xG) ? xG : 0,
          xA: Number.isFinite(xA) ? xA : 0,
        });
      }

      if (lastFinishedGwId !== null && st.gameweekId === lastFinishedGwId) {
        latestGwPointsByPlayer.set(
          st.playerId,
          (latestGwPointsByPlayer.get(st.playerId) ?? 0) + st.points
        );
      }
    }
  }

  const players: DoctorNotePlayerInput[] = [];
  const playersById = new Map<number, DoctorNotePlayerInput>();

  for (const row of playerRows) {
    const posId = toPosId(row.positionId);
    const cards = rawCardsFromJson(row.raw);
    const byGw = recentStatsByPlayer.get(row.id);
    const recentGws = byGw
      ? Array.from(byGw.values()).sort((a, b) => b.gwId - a.gwId)
      : [];

    const item: DoctorNotePlayerInput = {
      id: row.id,
      code: row.code,
      webName: row.webName,
      teamId: row.teamId,
      teamCode: row.team.code,
      teamShort: row.team.shortName,
      positionId: posId,
      positionShort: toPosShort(posId),
      nowCost: row.nowCost,
      form: row.form ? Number(row.form) || 0 : 0,
      selectedByPercent: row.selectedByPercent
        ? Number(row.selectedByPercent) || 0
        : 0,
      status: row.status,
      chanceOfPlaying: row.chanceOfPlaying,
      yellowCards: cards.yellow,
      redCards: cards.red,
      minutes: row.minutes,
      starts: rawStartsFromJson(row.raw),
      teamFinishedFixtures: finishedByTeam.get(row.teamId) ?? 0,
      nextFixture: nextThreeByTeam.get(row.teamId)?.[0] ?? null,
      nextFixtures: nextThreeByTeam.get(row.teamId) ?? [],
      recentGws,
    };
    players.push(item);
    playersById.set(item.id, item);
  }

  return {
    lastFinishedGwId,
    lastFinishedGwLastKickoffMs,
    nextGwId,
    nextDeadlineMs,
    players,
    playersById,
    latestGwPointsByPlayer,
  };
}

async function loadOptedInSubscribers(): Promise<OptedInSubscriber[]> {
  const rows = await prisma.telegramLink.findMany({
    where: {
      active: true,
      user: {
        fplManagerId: { not: null },
        OR: [
          { preferences: { is: null } },
          { preferences: { is: { notifyDoctorNotes: true } } },
        ],
      },
    },
    select: {
      userId: true,
      chatId: true,
      user: {
        select: {
          fplManagerId: true,
          locale: true,
          preferences: { select: { locale: true } },
        },
      },
    },
  });

  const out: OptedInSubscriber[] = [];
  for (const row of rows) {
    if (!row.user.fplManagerId) continue;
    const rawLoc = row.user.preferences?.locale ?? row.user.locale;
    out.push({
      userId: row.userId,
      chatId: row.chatId,
      fplManagerId: row.user.fplManagerId,
      locale: rawLoc === "EN" ? "en" : "ar",
    });
  }
  return out;
}

async function loadRecentSentNotesByUser(
  userIds: string[]
): Promise<Map<string, SentDoctorNoteRecord[]>> {
  const map = new Map<string, SentDoctorNoteRecord[]>();
  if (userIds.length === 0) return map;

  const cutoff = new Date(Date.now() - 10 * 24 * 3600 * 1000);
  const logs = await prisma.notificationLog.findMany({
    where: {
      type: "DOCTOR_NOTE",
      status: "SENT",
      userId: { in: userIds },
      sentAt: { gte: cutoff },
    },
    select: {
      userId: true,
      payload: true,
      sentAt: true,
    },
  });

  for (const log of logs) {
    if (!log.sentAt) continue;
    const p = log.payload as {
      gwId?: number;
      kind?: DoctorNoteKind;
      playerId?: number | null;
    } | null;
    if (!p?.kind || typeof p.gwId !== "number") continue;
    const rec: SentDoctorNoteRecord = {
      gwId: p.gwId,
      kind: p.kind,
      playerId: typeof p.playerId === "number" ? p.playerId : null,
      sentAtMs: log.sentAt.getTime(),
    };
    const list = map.get(log.userId);
    if (list) list.push(rec);
    else map.set(log.userId, [rec]);
  }
  return map;
}

/**
 * Hourly Doctor Squad Notes dispatcher hooked into `/api/cron/bootstrap`:
 * 1. Detects fresh `sudden_injury` flips vs Redis baseline -> alerts affected
 *    owners immediately (respecting quiet hours unless < 6h before deadline).
 * 2. During quiet-hour-safe hours (`10:00–21:00 UTC`), dispatches AT MOST ONE
 *    spaced scheduled note per user per day (`post_gw` after GW ends, and
 *    `pre_deadline` 24h–56h before next GW lock; max 2 scheduled notes/GW).
 */
export async function checkAndDispatchDoctorNotes(): Promise<{
  ok: boolean;
  skipped?: string;
  window: DoctorNoteWindow | "none";
  urgentSent: number;
  scheduledSent: number;
}> {
  if (!hasTelegramBotToken()) {
    return {
      ok: false,
      skipped: "missing_bot_token",
      window: "none",
      urgentSent: 0,
      scheduledSent: 0,
    };
  }

  const settings = await querySocialSettings();
  if (!settings.enableBotPersonalAlerts || !settings.enableBotDoctorNotes) {
    return {
      ok: true,
      skipped: "disabled_in_settings",
      window: "none",
      urgentSent: 0,
      scheduledSent: 0,
    };
  }

  const runLock = await tryAcquireLock(
    CACHE_KEYS.doctorNotesRunLock("hourly"),
    300
  );
  if (!runLock) {
    return {
      ok: true,
      skipped: "locked",
      window: "none",
      urgentSent: 0,
      scheduledSent: 0,
    };
  }

  const dataset = await loadLeagueNoteDataset();
  const activeGwId = dataset.lastFinishedGwId ?? Math.max(1, dataset.nextGwId - 1);
  const nowMs = Date.now();
  const utcHour = new Date(nowMs).getUTCHours();

  // 1. Sudden Injury Flip Detection (cold-start safe!)
  const prevStatusCached = await cacheGet<PlayerAvailabilitySnapshot>(
    CACHE_KEYS.doctorNotesStatusSnapshot()
  );
  const currentSnapshot = buildAvailabilitySnapshot(dataset.players);
  await cacheSet(
    CACHE_KEYS.doctorNotesStatusSnapshot(),
    currentSnapshot,
    24 * 3600
  );

  const injuryFlips = prevStatusCached
    ? detectSuddenInjuryFlips(
        prevStatusCached.value,
        dataset.players,
        activeGwId,
        dataset.nextGwId
      )
    : new Map<number, DoctorNoteCandidate>();

  const hoursToDeadline =
    dataset.nextDeadlineMs !== null
      ? (dataset.nextDeadlineMs - nowMs) / 3_600_000
      : null;

  const urgentQuietSafe =
    (utcHour >= 7 && utcHour <= 22) ||
    (hoursToDeadline !== null && hoursToDeadline > 0 && hoursToDeadline <= 6);

  // 2. Resolve active scheduled pacing window (10:00..21:00 UTC = 12:00..23:00 Cairo)
  const scheduledQuietSafe = utcHour >= 10 && utcHour <= 21;
  let scheduledWindow: "post_gw" | "pre_deadline" | null = null;

  if (scheduledQuietSafe && dataset.lastFinishedGwId !== null) {
    if (
      hoursToDeadline !== null &&
      hoursToDeadline >= 24 &&
      hoursToDeadline <= 56
    ) {
      scheduledWindow = "pre_deadline";
    } else if (dataset.lastFinishedGwLastKickoffMs !== null) {
      const hoursSinceLastMatch =
        (nowMs - (dataset.lastFinishedGwLastKickoffMs + 2 * 3_600_000)) /
        3_600_000;
      if (hoursSinceLastMatch >= 2 && hoursSinceLastMatch <= 40) {
        scheduledWindow = "post_gw";
      }
    }
  }

  const shouldRunUrgent = injuryFlips.size > 0 && urgentQuietSafe;
  if (!shouldRunUrgent && !scheduledWindow) {
    return {
      ok: true,
      skipped: "outside_window",
      window: "none",
      urgentSent: 0,
      scheduledSent: 0,
    };
  }

  const subscribers = await loadOptedInSubscribers();
  if (subscribers.length === 0) {
    return {
      ok: true,
      skipped: "no_subscribers",
      window: scheduledWindow ?? "urgent_injury",
      urgentSent: 0,
      scheduledSent: 0,
    };
  }

  const sentHistoryByUser = await loadRecentSentNotesByUser(
    subscribers.map((s) => s.userId)
  );

  // Per-run PNG cache so 50 managers owning the same player render 1 PNG!
  const pngCache = new Map<string, Uint8Array | null>();
  const getNotePng = async (
    card: ReturnType<typeof formatDoctorNoteTelegram>["card"]
  ): Promise<Uint8Array | null> => {
    const cacheKey = `${card.kind}:${card.heroPlayer?.id ?? "squad"}:${card.locale}:${card.heroHeadline}`;
    if (pngCache.has(cacheKey)) return pngCache.get(cacheKey) ?? null;
    try {
      const buf = await renderDoctorNoteCardBuffer(card);
      pngCache.set(cacheKey, buf);
      return buf;
    } catch {
      pngCache.set(cacheKey, null);
      return null;
    }
  };

  let urgentSent = 0;
  let scheduledSent = 0;

  // Dispatch Helper
  const deliverAssignments = async (
    assignments: Array<{
      sub: OptedInSubscriber;
      note: DoctorNoteCandidate;
    }>,
    phaseLabel: string
  ) => {
    if (assignments.length === 0) return 0;

    const batch = await sendTelegramBatch(
      assignments.map((a) => ({
        userId: a.sub.userId,
        chatId: a.sub.chatId,
        sub: a.sub,
        note: a.note,
      })),
      async (item) => {
        const formatted = formatDoctorNoteTelegram({
          locale: item.sub.locale,
          note: item.note,
        });
        const photoBuffer = await getNotePng(formatted.card);
        return sendTelegramRichDetailed({
          chatId: item.chatId,
          html: formatted.html,
          photoBuffer,
          photoFilename: `doctorfpl-note-${item.note.kind}.png`,
          button: formatted.button,
        });
      }
    );

    if (batch.results.length > 0) {
      await prisma.notificationLog
        .createMany({
          data: batch.results.map(({ recipient, result }) => ({
            userId: recipient.userId,
            type: "DOCTOR_NOTE",
            payload: {
              gwId: recipient.note.gwId,
              kind: recipient.note.kind,
              playerId: recipient.note.playerId,
            },
            sentAt: result.ok ? new Date() : null,
            status: result.ok ? "SENT" : "FAILED",
            error: result.description ?? null,
          })),
        })
        .catch(() => {
          // Non-fatal
        });
    }

    if (batch.sentCount > 0 || batch.failedCount > 0) {
      const arDict = getDictionary("ar");
      const gwTag = format(arDict.social.tg.noteCardGwTag, { gw: activeGwId });
      await recordSocialBroadcastLog({
        type: "DOCTOR_NOTE",
        target: "BOT_USERS",
        locale: "ar",
        title: `${gwTag} • ${phaseLabel}`,
        summary: format(arDict.social.adminHub.logSentCount, {
          sent: batch.sentCount,
        }),
        sentCount: batch.sentCount,
        failedCount: batch.failedCount,
        metadata: { gwId: activeGwId, phase: phaseLabel },
      });
    }

    return batch.sentCount;
  };

  // Load each subscriber's latest squad picks once
  const picksByUser = new Map<
    string,
    {
      starterIds: Set<number>;
      benchIds: Set<number>;
      benchPicks: Array<{ playerId: number; points: number }>;
      activeChip: string | null;
    }
  >();

  await Promise.all(
    subscribers.map(async (sub) => {
      const picksRes = await loadManagerGwPicks(
        sub.fplManagerId,
        activeGwId
      ).catch(() => null);
      if (!picksRes || picksRes.data.picks.length === 0) return;

      const starterIds = new Set<number>();
      const benchIds = new Set<number>();
      const benchPicks: Array<{ playerId: number; points: number }> = [];

      for (const pk of picksRes.data.picks) {
        if (pk.position <= 11) {
          starterIds.add(pk.element);
        } else {
          benchIds.add(pk.element);
          benchPicks.push({
            playerId: pk.element,
            points: dataset.latestGwPointsByPlayer.get(pk.element) ?? 0,
          });
        }
      }

      picksByUser.set(sub.userId, {
        starterIds,
        benchIds,
        benchPicks,
        activeChip: picksRes.data.activeChip,
      });
    })
  );

  // A. Urgent Sudden-Injury Notes
  if (shouldRunUrgent) {
    const urgentSignals = new Map<number, DoctorNoteCandidate[]>();
    for (const [pid, cand] of injuryFlips) {
      urgentSignals.set(pid, [cand]);
    }

    const urgentAssignments: Array<{
      sub: OptedInSubscriber;
      note: DoctorNoteCandidate;
    }> = [];

    for (const sub of subscribers) {
      const sq = picksByUser.get(sub.userId);
      if (!sq) continue;
      const picked = pickBestDoctorNoteForUser({
        window: "urgent_injury",
        gwId: activeGwId,
        starterIds: sq.starterIds,
        benchIds: sq.benchIds,
        globalSignalsByPlayer: urgentSignals,
        squadNotes: [],
        sentHistory: sentHistoryByUser.get(sub.userId) ?? [],
        nowMs,
      });
      if (picked) {
        urgentAssignments.push({ sub, note: picked });
      }
    }

    urgentSent = await deliverAssignments(urgentAssignments, "sudden_injury");
  }

  // B. Scheduled Paced Notes (`post_gw` or `pre_deadline`)
  if (scheduledWindow) {
    const globalSignals = computeGlobalPlayerNoteSignals(
      dataset.players,
      activeGwId,
      dataset.nextGwId
    );

    const scheduledAssignments: Array<{
      sub: OptedInSubscriber;
      note: DoctorNoteCandidate;
    }> = [];

    for (const sub of subscribers) {
      const sq = picksByUser.get(sub.userId);
      if (!sq) continue;

      let freeTransfers = 1;
      if (scheduledWindow === "pre_deadline") {
        const hist = await loadManagerHistory(
          sub.fplManagerId,
          false,
          activeGwId
        ).catch(() => null);
        if (hist?.current && hist.current.length > 0) {
          freeTransfers = reconstructFreeTransfersFromHistory(hist.current);
        }
      }

      const squadNotes = evaluateSquadSpecificNotes({
        benchPicks: sq.benchPicks,
        activeChip: sq.activeChip,
        freeTransfers,
        playersById: dataset.playersById,
        lastFinishedGwId: activeGwId,
        nextGwId: dataset.nextGwId,
      });

      const picked = pickBestDoctorNoteForUser({
        window: scheduledWindow,
        gwId: activeGwId,
        starterIds: sq.starterIds,
        benchIds: sq.benchIds,
        globalSignalsByPlayer: globalSignals,
        squadNotes,
        sentHistory: sentHistoryByUser.get(sub.userId) ?? [],
        nowMs,
      });

      if (picked) {
        scheduledAssignments.push({ sub, note: picked });
      }
    }

    scheduledSent = await deliverAssignments(
      scheduledAssignments,
      scheduledWindow
    );
  }

  return {
    ok: true,
    window: scheduledWindow ?? (shouldRunUrgent ? "urgent_injury" : "none"),
    urgentSent,
    scheduledSent,
  };
}
