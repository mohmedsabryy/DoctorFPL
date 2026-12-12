import fs from "node:fs";
import path from "node:path";
import type { Locale } from "../../src/i18n/config";
import {
  fetchManagerEntry,
  fetchManagerHistory,
  fetchManagerPicks,
} from "../../src/lib/fpl-api";
import {
  buildLiveAlertSnapshotMap,
  coalescePendingEvents,
  diffLivePlayerSnapshots,
  filterEventsForManagerSquad,
  formatLiveMatchAlertTelegram,
  type LiveAlertPlayerSnapshot,
  type LivePlayerEvent,
} from "../../src/lib/live-alert-events";
import { computeDashboardFromTick } from "../../src/lib/live-client-engine";
import { buildLivePlayerMap } from "../../src/lib/live-scoring";
import {
  decodeTickLiveBundle,
  decodeTickPlayers,
  type LiveTickSnapshotV1,
  type ManagerStaticBundleV1,
} from "../../src/lib/live-tick-types";
import {
  hasTelegramBotToken,
  sendTelegramRichDetailed,
} from "../../src/lib/telegram";
import { renderLiveAlertCardBuffer } from "../../src/server/services/live-alert-card-image";

/**
 * DoctorFPL Standalone Live Matchday Telegram Alert Worker (Hetzner CX22).
 *
 * Runs asynchronously alongside `engine/src/live-loop.ts` so R2 live ticks are
 * NEVER delayed while delivering personalized Option B High-Suspense Broadcast
 * PNG cards + emoji-rich Arabic & English alerts for main squad events:
 *  - Goals (including 2x Captain / 3x Triple Captain)
 *  - Assists
 *  - Penalty Saves & Penalty Misses
 *  - Red Cards & Own Goals
 *  - DEFCON (+2)
 *  - Clean Sheet Wiped (strictly first conceded goal per fixture for GKP/DEF)
 *  - Confirmed Official Post-Match Bonus (never volatile live provisional bonus)
 *  - VAR Reversals (smart 40s debounce automatically cancels fast VAR flips!)
 */

type SubscriberRecord = {
  userId: string;
  chatId: string;
  fplManagerId: number;
  locale: Locale;
};

type PendingBatch = {
  subscriber: SubscriberRecord;
  events: LivePlayerEvent[];
  flushAtMs: number;
};

const DATA_DIR = process.env.ENGINE_DATA_DIR?.trim() || ".engine-data";
const SUBSCRIBER_REFRESH_MS = 3 * 60_000;
const DEBOUNCE_WINDOW_MS = Number(
  process.env.ENGINE_ALERT_DEBOUNCE_MS ?? "40000"
);
const TELEGRAM_SEND_PACE_MS = 60; // ~16 msg/s max, safely below Telegram's 30 msg/s ceiling
const STATIC_FETCH_CONCURRENCY = 4;

let currentGw: number | null = null;
let alertsGloballyEnabled = true;
let lastSubscribersRefreshAt = 0;
let subscribers: SubscriberRecord[] = [];
const staticBundleByManagerId = new Map<number, ManagerStaticBundleV1>();
const failedStaticFetchAt = new Map<number, number>();
let subscribersByPlayer = new Map<number, SubscriberRecord[]>();

let prevSnapshots: Map<number, LiveAlertPlayerSnapshot> | null = null;
let latestTickRef: LiveTickSnapshotV1 | null = null;
const pendingByUser = new Map<string, PendingBatch>();
let flushInFlight = false;
let workerTickBusy = false;
let scheduledFlushTimer: ReturnType<typeof setTimeout> | null = null;

function schedulePendingFlush(): void {
  if (scheduledFlushTimer || pendingByUser.size === 0) return;
  let earliest = Infinity;
  for (const batch of pendingByUser.values()) {
    if (batch.flushAtMs < earliest) earliest = batch.flushAtMs;
  }
  const delay = Math.max(1000, earliest - Date.now() + 500);
  scheduledFlushTimer = setTimeout(() => {
    scheduledFlushTimer = null;
    void flushDueLiveAlerts().then(() => {
      if (pendingByUser.size > 0) schedulePendingFlush();
    });
  }, delay);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function ensureDir(dirPath: string): void {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

function resolveAppBaseUrl(): string | null {
  const raw =
    process.env.ENGINE_APP_URL?.trim() ||
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    "";
  return raw ? raw.replace(/\/+$/, "") : null;
}

function alertStatePath(gw: number): string {
  return path.join(DATA_DIR, `alert-state-gw${gw}.json`);
}

function subscriberStaticPath(gw: number, managerId: number): string {
  return path.join(DATA_DIR, `subscribers-gw${gw}`, `${managerId}.json`);
}

function loadPersistedSnapshots(
  gw: number
): Map<number, LiveAlertPlayerSnapshot> | null {
  const file = alertStatePath(gw);
  if (!fs.existsSync(file)) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf8")) as {
      gw?: number;
      players?: LiveAlertPlayerSnapshot[];
    };
    if (raw.gw !== gw || !Array.isArray(raw.players)) return null;
    return new Map(raw.players.map((p) => [p.playerId, p]));
  } catch {
    return null;
  }
}

function persistSnapshots(
  gw: number,
  map: ReadonlyMap<number, LiveAlertPlayerSnapshot>
): void {
  try {
    ensureDir(DATA_DIR);
    const payload = {
      gw,
      savedAt: new Date().toISOString(),
      players: Array.from(map.values()),
    };
    fs.writeFileSync(alertStatePath(gw), JSON.stringify(payload), "utf8");
  } catch {
    // Non-fatal; in-memory state stays intact
  }
}

async function fetchSubscribersFromApp(): Promise<{
  enabled: boolean;
  list: SubscriberRecord[];
} | null> {
  const baseUrl = resolveAppBaseUrl();
  const secret = process.env.CRON_SECRET?.trim();
  if (!baseUrl || !secret) return null;

  try {
    const res = await fetch(`${baseUrl}/api/internal/live-alert-subscribers`, {
      headers: { authorization: `Bearer ${secret}` },
      cache: "no-store",
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      ok?: boolean;
      enabled?: boolean;
      subscribers?: SubscriberRecord[];
    };
    if (!json.ok) return null;
    return {
      enabled: Boolean(json.enabled),
      list: Array.isArray(json.subscribers) ? json.subscribers : [],
    };
  } catch {
    return null;
  }
}

async function fetchSubscribersDirectFromDb(): Promise<{
  enabled: boolean;
  list: SubscriberRecord[];
} | null> {
  if (!process.env.DATABASE_URL?.trim()) return null;
  try {
    const [{ prisma }, { querySocialSettings }] = await Promise.all([
      import("../../src/lib/prisma"),
      import("../../src/server/services/social-settings"),
    ]);
    const settings = await querySocialSettings();
    const enabled =
      settings.enableBotPersonalAlerts && settings.enableBotLiveAlerts;
    if (!enabled) return { enabled: false, list: [] };

    const rows = await prisma.telegramLink.findMany({
      where: {
        active: true,
        user: {
          fplManagerId: { not: null },
          OR: [
            { preferences: { is: null } },
            { preferences: { is: { notifyLiveMatchAlerts: true } } },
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

    const list: SubscriberRecord[] = [];
    for (const row of rows) {
      if (!row.user.fplManagerId) continue;
      const rawLoc = row.user.preferences?.locale ?? row.user.locale;
      list.push({
        userId: row.userId,
        chatId: row.chatId.toString(),
        fplManagerId: row.user.fplManagerId,
        locale: rawLoc === "EN" ? "en" : "ar",
      });
    }
    return { enabled: true, list };
  } catch {
    return null;
  }
}

async function reportFeedback(params: {
  blockedUserIds?: string[];
  audit?: {
    gameweekId: number;
    sentCount: number;
    failedCount: number;
    title: string;
    summary: string;
  };
}): Promise<void> {
  const baseUrl = resolveAppBaseUrl();
  const secret = process.env.CRON_SECRET?.trim();
  if (baseUrl && secret) {
    try {
      await fetch(`${baseUrl}/api/internal/live-alert-subscribers`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${secret}`,
        },
        body: JSON.stringify(params),
      });
      return;
    } catch {
      // Fall through to DB fallback if configured
    }
  }

  if (process.env.DATABASE_URL?.trim() && params.blockedUserIds?.length) {
    try {
      const { prisma } = await import("../../src/lib/prisma");
      await prisma.telegramLink.updateMany({
        where: { userId: { in: params.blockedUserIds } },
        data: { active: false },
      });
    } catch {
      // Non-fatal
    }
  }
}

async function loadOrFetchSubscriberStaticBundle(
  managerId: number,
  gw: number
): Promise<ManagerStaticBundleV1 | null> {
  const mem = staticBundleByManagerId.get(managerId);
  if (mem && mem.gameweekId === gw) return mem;

  // 1. Disk cache (immutable within a locked GW!)
  const diskFile = subscriberStaticPath(gw, managerId);
  if (fs.existsSync(diskFile)) {
    try {
      const parsed = JSON.parse(
        fs.readFileSync(diskFile, "utf8")
      ) as ManagerStaticBundleV1;
      if (parsed.v === 1 && parsed.gameweekId === gw && parsed.picks?.picks?.length >= 15) {
        staticBundleByManagerId.set(managerId, parsed);
        return parsed;
      }
    } catch {
      // Re-fetch cleanly
    }
  }

  // Cooldown after transient fetch errors so we don't hammer FPL API
  const lastFail = failedStaticFetchAt.get(managerId);
  if (lastFail && Date.now() - lastFail < 5 * 60_000) {
    return null;
  }

  // 2. Fetch immutable GW squad once directly from official FPL API
  const [entryRes, picksRes, historyRes] = await Promise.all([
    fetchManagerEntry(managerId),
    fetchManagerPicks(managerId, gw),
    fetchManagerHistory(managerId),
  ]);

  if (!entryRes.ok || !picksRes.ok || picksRes.picks.picks.length < 15) {
    failedStaticFetchAt.set(managerId, Date.now());
    return null;
  }

  const entry = entryRes.manager;
  const picks = picksRes.picks;
  const history = historyRes.ok ? historyRes.history : null;

  const prevHistoryRow = history?.current
    .filter((r) => r.event < gw)
    .at(-1);

  const preGwTotalPoints = prevHistoryRow
    ? prevHistoryRow.totalPoints
    : picks.entryHistory
      ? Math.max(
          0,
          picks.entryHistory.totalPoints -
            picks.entryHistory.points +
            picks.entryHistory.eventTransfersCost
        )
      : 0;

  const preGwRank =
    prevHistoryRow?.overallRank ??
    (gw === 1 ? null : entry.overallRank ?? null);

  const bundle: ManagerStaticBundleV1 = {
    v: 1,
    gameweekId: gw,
    fetchedAt: new Date().toISOString(),
    manager: {
      id: entry.id,
      managerName: entry.managerName,
      teamName: entry.teamName,
      countryName: entry.countryName ?? null,
      countryIso: entry.countryIso ?? null,
      favouriteTeamId: entry.favouriteTeamId ?? null,
      teamValueTenths: entry.teamValue ?? null,
      bankTenths: entry.bank ?? null,
    },
    picks,
    transfers: null,
    history,
    leagues: entry.classicLeagues ?? [],
    preGwTotalPoints,
    preGwRank,
    hitCost: picks.entryHistory?.eventTransfersCost ?? 0,
    exactPreGwPageRow: null,
  };

  staticBundleByManagerId.set(managerId, bundle);
  try {
    ensureDir(path.dirname(diskFile));
    fs.writeFileSync(diskFile, JSON.stringify(bundle), "utf8");
  } catch {
    // Non-fatal
  }

  return bundle;
}

function rebuildPlayerReverseIndex(gw: number): void {
  const index = new Map<number, SubscriberRecord[]>();
  for (const sub of subscribers) {
    const bundle = staticBundleByManagerId.get(sub.fplManagerId);
    if (!bundle || bundle.gameweekId !== gw) continue;
    for (const pick of bundle.picks.picks) {
      const list = index.get(pick.element);
      if (list) {
        list.push(sub);
      } else {
        index.set(pick.element, [sub]);
      }
    }
  }
  subscribersByPlayer = index;
}

async function ensureSubscribersAndSquads(gw: number): Promise<void> {
  const now = Date.now();
  const shouldRefresh =
    lastSubscribersRefreshAt === 0 ||
    now - lastSubscribersRefreshAt >= SUBSCRIBER_REFRESH_MS;

  if (shouldRefresh) {
    lastSubscribersRefreshAt = now;
    const fetched =
      (await fetchSubscribersFromApp()) ??
      (await fetchSubscribersDirectFromDb());

    if (fetched) {
      alertsGloballyEnabled = fetched.enabled;
      subscribers = fetched.list;
    }
  }

  if (!alertsGloballyEnabled || subscribers.length === 0) return;

  // Lazily hydrate missing static bundles with gentle concurrency cap
  const missingIds = [
    ...new Set(
      subscribers
        .map((s) => s.fplManagerId)
        .filter((id) => {
          const cached = staticBundleByManagerId.get(id);
          return !cached || cached.gameweekId !== gw;
        })
    ),
  ];

  if (missingIds.length > 0) {
    let cursor = 0;
    const workers = Array.from(
      { length: Math.min(STATIC_FETCH_CONCURRENCY, missingIds.length) },
      async () => {
        while (cursor < missingIds.length) {
          const idx = cursor;
          cursor += 1;
          await loadOrFetchSubscriberStaticBundle(missingIds[idx]!, gw);
        }
      }
    );
    await Promise.all(workers);
  }

  rebuildPlayerReverseIndex(gw);
}

/**
 * Flushes any subscriber batches whose 40-second debounce window has elapsed.
 * Uses the latest live tick so points, Green/Red arrow, and rank swing reflect
 * every goal/assist that landed inside the window!
 */
export async function flushDueLiveAlerts(): Promise<{
  sent: number;
  failed: number;
}> {
  if (flushInFlight || !latestTickRef || pendingByUser.size === 0) {
    return { sent: 0, failed: 0 };
  }

  const now = Date.now();
  const due: PendingBatch[] = [];
  for (const [userId, batch] of pendingByUser) {
    if (batch.flushAtMs <= now) {
      due.push(batch);
      pendingByUser.delete(userId);
    }
  }

  if (due.length === 0) return { sent: 0, failed: 0 };

  flushInFlight = true;
  let sent = 0;
  let failed = 0;
  const blockedUserIds: string[] = [];
  const sampleTitles: string[] = [];

  try {
    const tick = latestTickRef;
    for (const batch of due) {
      const coalesced = coalescePendingEvents(batch.events);
      if (coalesced.length === 0) {
        // Fast VAR reversal cancelled out completely inside the debounce window!
        continue;
      }

      const staticBundle = staticBundleByManagerId.get(
        batch.subscriber.fplManagerId
      );
      if (!staticBundle || staticBundle.gameweekId !== tick.gw) continue;

      const dashboard = computeDashboardFromTick({
        staticBundle,
        tick,
        gameweeks: [],
        lean: true,
      });

      const activeSquadEvents = filterEventsForManagerSquad(
        coalesced,
        dashboard
      );
      if (activeSquadEvents.length === 0) continue;

      const formatted = formatLiveMatchAlertTelegram({
        locale: batch.subscriber.locale,
        dashboard,
        events: activeSquadEvents,
      });

      let photoBuffer: Uint8Array | null = null;
      try {
        photoBuffer = await renderLiveAlertCardBuffer(formatted.card);
      } catch (err) {
        console.warn("[alerts] PNG card render failed, falling back to text:", err);
      }

      const res = await sendTelegramRichDetailed({
        chatId: batch.subscriber.chatId,
        html: formatted.html,
        photoBuffer,
        photoFilename: `doctorfpl-live-gw${tick.gw}.png`,
        button: formatted.button,
      });

      if (res.ok) {
        sent += 1;
        if (sampleTitles.length < 3 && activeSquadEvents[0]) {
          sampleTitles.push(
            `${activeSquadEvents[0].webName} (${activeSquadEvents[0].kind})`
          );
        }
      } else {
        failed += 1;
        if (res.blocked) {
          blockedUserIds.push(batch.subscriber.userId);
        }
      }

      await sleep(TELEGRAM_SEND_PACE_MS);
    }

    if (blockedUserIds.length > 0 || sent > 0 || failed > 0) {
      console.log(
        `[alerts] GW${tick.gw} flushed batch | sent=${sent} | failed=${failed} | blocked=${blockedUserIds.length}`
      );
      await reportFeedback({
        blockedUserIds: blockedUserIds.length > 0 ? blockedUserIds : undefined,
        audit:
          sent > 0 || failed > 0
            ? {
                gameweekId: tick.gw,
                sentCount: sent,
                failedCount: failed,
                title: `GW ${tick.gw} • ${sampleTitles.join(", ") || "Live Squad Alerts"}`,
                summary: `Delivered ${sent} live match alert card(s) to Personal Bot subscribers.`,
              }
            : undefined,
      });
    }
  } finally {
    flushInFlight = false;
  }

  return { sent, failed };
}

/**
 * Main hook invoked non-blockingly after every `engine/src/live-loop.ts` tick.
 */
export async function onLiveTickForAlerts(
  tick: LiveTickSnapshotV1
): Promise<void> {
  if (!hasTelegramBotToken()) return;
  if (workerTickBusy) return;

  workerTickBusy = true;
  try {
    latestTickRef = tick;

    // Handle Gameweek rollover cleanly
    if (currentGw !== tick.gw) {
      currentGw = tick.gw;
      pendingByUser.clear();
      staticBundleByManagerId.clear();
      failedStaticFetchAt.clear();
      subscribersByPlayer.clear();
      prevSnapshots = loadPersistedSnapshots(tick.gw);
    }

    await ensureSubscribersAndSquads(tick.gw);

    // Build current stat snapshot map from the exact live tick
    const players = decodeTickPlayers(tick.teams, tick.players);
    const liveBundle = decodeTickLiveBundle(tick);
    const livePlayers = buildLivePlayerMap(liveBundle, players);
    const nextSnapshots = buildLiveAlertSnapshotMap(livePlayers);

    // Cold-start guard: seed baseline without blasting already-scored goals
    if (!prevSnapshots) {
      prevSnapshots = nextSnapshots;
      persistSnapshots(tick.gw, nextSnapshots);
      console.log(
        `[alerts] seeded GW${tick.gw} baseline (${nextSnapshots.size} players, ${subscribers.length} subscribers).`
      );
      return;
    }

    const rawEvents = diffLivePlayerSnapshots(prevSnapshots, nextSnapshots);
    prevSnapshots = nextSnapshots;
    persistSnapshots(tick.gw, nextSnapshots);

    if (rawEvents.length > 0 && alertsGloballyEnabled && subscribers.length > 0) {
      const now = Date.now();
      let queuedUsers = 0;

      for (const ev of rawEvents) {
        const owners = subscribersByPlayer.get(ev.playerId);
        if (!owners || owners.length === 0) continue;

        for (const sub of owners) {
          const existing = pendingByUser.get(sub.userId);
          if (existing) {
            existing.events.push(ev);
          } else {
            pendingByUser.set(sub.userId, {
              subscriber: sub,
              events: [ev],
              flushAtMs: now + DEBOUNCE_WINDOW_MS,
            });
            queuedUsers += 1;
          }
        }
      }

      if (queuedUsers > 0) {
        console.log(
          `[alerts] GW${tick.gw} detected ${rawEvents.length} main event(s) -> queued ${queuedUsers} subscriber(s) (debounce ${Math.round(DEBOUNCE_WINDOW_MS / 1000)}s).`
        );
        schedulePendingFlush();
      }
    }

    await flushDueLiveAlerts();
  } catch (err) {
    console.warn("[alerts] tick processing error:", err);
  } finally {
    workerTickBusy = false;
  }
}
