import { createHash } from "node:crypto";
import {
  detectFplFlagFlips,
  detectOddsLeakSignals,
  isHighSignalTeamNewsHeadline,
  parseRssItems,
  type FplFlagFlipSignal,
  type FplFlagSnapshotItem,
  type OddsLeakSignal,
  type RadarPlayerOddsQuote,
  type RssFeedItem,
} from "@/lib/leak-radar-engine";
import {
  MARKET_ODDS_LEDGER_KEY,
  MARKET_ODDS_SNAPSHOT_KEY,
  parseMarketOddsLedger,
  parseMarketOddsSnapshot,
  type MarketFixtureOdds,
} from "@/lib/market-odds-types";
import { convertAnytimeScorerQuotesToFair } from "@/lib/odds-math";
import { prisma } from "@/lib/prisma";
import { getRedis } from "@/lib/redis";

/**
 * DoctorFPL Triple-Signal Deadline Leak Radar (`src/server/services/leak-radar.ts`)
 *
 * Strictly isolated from `Expected Data` (read-only access to `MARKET_ODDS_SNAPSHOT_KEY`)
 * and zero browser/UI impact (pure background cron).
 *
 * Signals delivered privately to `ADMIN_ERROR_TELEGRAM_CHAT_ID` via `@doctorfantasy_bot`:
 *  1. Odds Drop & Disappearance Detector:
 *     - Zero-credit comparison across existing `T36h -> T12h -> T90m` snapshots.
 *     - Single 1-credit sharp UK anytime-scorer probe on the earliest kickoff
 *       fixture(s) at `T-35m..T-12m` before FPL deadline (strictly guarded by
 *       credit balance >= 30 and once-per-GW Redis lock).
 *  2. Official FPL Flag / Chance-of-Playing / News Flip Detector (0 credits).
 *  3. Breaking PL/FPL Early Team News RSS Radar (`FFScout`, `AllAboutFPL`,
 *     `BBC Sport PL`, `Sky Sports PL` — 0 credits).
 */

const ODDS_API_BASE = "https://api.the-odds-api.com/v4/sports/soccer_epl";
const MIN_CREDITS_FOR_FINAL_PROBE = 30;
const PRE_DEADLINE_WINDOW_HOURS = 48;
const RSS_WINDOW_HOURS = 24;
const RSS_MAX_AGE_MS = 6 * 3_600_000;

const TEAM_NEWS_RSS_FEEDS: ReadonlyArray<{ source: string; url: string }> = [
  {
    source: "FFScout",
    url: "https://www.fantasyfootballscout.co.uk/feed/",
  },
  {
    source: "AllAboutFPL",
    url: "https://allaboutfpl.com/feed/",
  },
  {
    // i18n-exempt: RSS source identifier for admin Telegram alerts, never rendered in UI.
    source: "BBC Sport",
    url: "https://feeds.bbci.co.uk/sport/football/premier-league/rss.xml",
  },
  {
    // i18n-exempt: RSS source identifier for admin Telegram alerts, never rendered in UI.
    source: "Sky Sports",
    url: "https://www.skysports.com/rss/12040",
  },
];

type OddsApiOutcome = {
  name: string;
  description?: string;
  price: number;
};

type OddsApiMarket = {
  key: string;
  outcomes: OddsApiOutcome[];
};

type OddsApiBookmaker = {
  key: string;
  markets: OddsApiMarket[];
};

type OddsApiEventResponse = {
  id: string;
  bookmakers?: OddsApiBookmaker[];
};

type PlayerLookupRow = {
  id: number;
  webName: string;
  firstName: string;
  secondName: string;
  teamId: number;
  teamShort: string;
  ownershipPct: number;
  priceTenths: number;
  status: string;
  chanceNext: number | null;
  news: string;
};

export type LeakRadarRunSummary = {
  activeWindow: boolean;
  gwId: number | null;
  hoursToDeadline: number | null;
  oddsSignalsSent: number;
  finalProbeExecuted: boolean;
  finalProbeCredits: number;
  fplFlagFlipsSent: number;
  rssHeadlinesSent: number;
  dryRun: boolean;
};

function getOddsApiKey(): string {
  return (
    process.env.ODDS_API?.trim() ||
    process.env.THE_ODDS_API_KEY?.trim() ||
    process.env.ODDS_API_KEY?.trim() ||
    ""
  );
}

function normalizeName(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/ß/g, "ss")
    .replace(/ø/g, "o")
    .replace(/đ/g, "d")
    .replace(/ł/g, "l")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function matchPlayerNameInFixture(
  rawName: string,
  players: ReadonlyArray<PlayerLookupRow>
): PlayerLookupRow | null {
  const norm = normalizeName(rawName);
  if (!norm) return null;

  for (const p of players) {
    const full = normalizeName(`${p.firstName} ${p.secondName}`);
    const web = normalizeName(p.webName);
    if (norm === full || norm === web) return p;
  }

  const tokens = norm.split(" ").filter((t) => t.length >= 2);
  if (tokens.length === 0) return null;
  const lastToken = tokens[tokens.length - 1];
  const firstInitial = tokens[0]?.[0] ?? "";

  const candidates = players.filter((p) => {
    const sec = normalizeName(p.secondName);
    const web = normalizeName(p.webName);
    return (
      sec === lastToken ||
      web === lastToken ||
      sec.split(" ").includes(lastToken) ||
      web.split(" ").includes(lastToken)
    );
  });

  if (candidates.length === 1) return candidates[0];
  if (candidates.length > 1 && firstInitial) {
    const narrowed = candidates.filter((p) =>
      normalizeName(p.firstName).startsWith(firstInitial)
    );
    if (narrowed.length === 1) return narrowed[0];
  }

  return null;
}

async function sendAdminRadarTelegram(
  text: string,
  dryRun: boolean
): Promise<boolean> {
  if (dryRun) return true;
  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const chatId = process.env.ADMIN_ERROR_TELEGRAM_CHAT_ID?.trim();
  if (!botToken || !chatId) return false;

  try {
    const res = await fetch(
      `https://api.telegram.org/bot${botToken}/sendMessage`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: chatId,
          text,
          disable_web_page_preview: true,
        }),
        signal: AbortSignal.timeout(8000),
      }
    );
    return res.ok;
  } catch {
    return false;
  }
}

async function claimAlertOnce(
  key: string,
  ttlSeconds: number,
  dryRun: boolean
): Promise<boolean> {
  if (dryRun) return true;
  const redis = getRedis();
  if (!redis) return true;
  try {
    const ok = await redis.set(key, "1", { ex: ttlSeconds, nx: true });
    return Boolean(ok);
  } catch {
    return true;
  }
}

function buildQuotesFromFixtureOdds(
  odds: MarketFixtureOdds,
  playerById: Map<number, PlayerLookupRow>
): RadarPlayerOddsQuote[] {
  const out: RadarPlayerOddsQuote[] = [];
  for (const [idStr, prop] of Object.entries(odds.playerProps ?? {})) {
    const p = playerById.get(Number(idStr));
    if (!p) continue;
    out.push({
      playerId: p.id,
      webName: p.webName,
      clubShort: p.teamShort,
      ownershipPct: p.ownershipPct,
      priceTenths: p.priceTenths,
      anytimeGoalProb: prop.anytimeGoalProb,
      bookmakersCount: prop.bookmakersCount,
    });
  }
  return out;
}

async function probeSingleFixtureScorerOdds(
  oddsEventId: string,
  scopedPlayers: ReadonlyArray<PlayerLookupRow>
): Promise<{ quotes: RadarPlayerOddsQuote[]; creditsUsed: number }> {
  const apiKey = getOddsApiKey();
  if (!apiKey || !oddsEventId) return { quotes: [], creditsUsed: 0 };

  const url = `${ODDS_API_BASE}/events/${encodeURIComponent(
    oddsEventId
  )}/odds?apiKey=${encodeURIComponent(apiKey)}&regions=uk&markets=player_goal_scorer_anytime&oddsFormat=decimal`;

  try {
    const res = await fetch(url, {
      cache: "no-store",
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) return { quotes: [], creditsUsed: 0 };
    const data = (await res.json()) as OddsApiEventResponse;
    const quotesByName = new Map<
      string,
      Array<{ bookKey: string; price: number }>
    >();

    for (const bk of data.bookmakers ?? []) {
      for (const mkt of bk.markets ?? []) {
        if (mkt.key !== "player_goal_scorer_anytime") continue;
        for (const out of mkt.outcomes ?? []) {
          const name = (out.description || out.name || "").trim();
          if (!name || typeof out.price !== "number" || out.price <= 1.01) {
            continue;
          }
          const arr = quotesByName.get(name) ?? [];
          arr.push({ bookKey: bk.key, price: out.price });
          quotesByName.set(name, arr);
        }
      }
    }

    const byPlayer = new Map<number, RadarPlayerOddsQuote>();
    for (const [rawName, quotes] of quotesByName.entries()) {
      const player = matchPlayerNameInFixture(rawName, scopedPlayers);
      if (!player) continue;
      const conv = convertAnytimeScorerQuotesToFair(quotes);
      if (!conv) continue;
      const prev = byPlayer.get(player.id);
      if (!prev || quotes.length > prev.bookmakersCount) {
        byPlayer.set(player.id, {
          playerId: player.id,
          webName: player.webName,
          clubShort: player.teamShort,
          ownershipPct: player.ownershipPct,
          priceTenths: player.priceTenths,
          anytimeGoalProb: conv.anytimeGoalProb,
          bookmakersCount: quotes.length,
        });
      }
    }

    return { quotes: [...byPlayer.values()], creditsUsed: 1 };
  } catch {
    return { quotes: [], creditsUsed: 0 };
  }
}

function formatOddsSignalsMessage(
  gwId: number,
  signals: ReadonlyArray<OddsLeakSignal>,
  sourceTag: string
): string {
  const lines = signals.slice(0, 6).map((s) => {
    const prevPct = Math.round(s.prevProb * 100);
    const currPct = Math.round(s.currProb * 100);
    if (s.kind === "REMOVED") {
      // i18n-exempt: admin-only Telegram radar alert, never rendered in UI.
      return `🔴 اختفاء من السوق: ${s.webName} (${s.clubShort}) — ${s.fixtureLabel}\n   كان ${prevPct}% (${s.prevBooks} شركة) ← الآن ${s.currBooks} شركة | ملكية ${s.ownershipPct.toFixed(1)}%`;
    }
    if (s.kind === "SHARP_DROP") {
      // i18n-exempt: admin-only Telegram radar alert, never rendered in UI.
      return `🟠 هبوط حاد (شكوك دكة): ${s.webName} (${s.clubShort}) — ${s.fixtureLabel}\n   احتمال التسجيل: ${prevPct}% ← ${currPct}% (${s.currBooks} شركة) | ملكية ${s.ownershipPct.toFixed(1)}%`;
    }
    // i18n-exempt: admin-only Telegram radar alert, never rendered in UI.
    return `🟢 صعود مفاجئ (احتمال يبدأ أساسي): ${s.webName} (${s.clubShort}) — ${s.fixtureLabel}\n   احتمال التسجيل: ${prevPct}% ← ${currPct}% (${s.currBooks} شركة)`;
  });

  // i18n-exempt: admin-only Telegram radar alert, never rendered in UI.
  return `🚨 رادار تحرّكات السوق — الجولة ${gwId} (${sourceTag})\n\n${lines.join("\n\n")}\n\nراجع تسريبات X الآن لتأكيد الخبر ونشره في Quick Posts 🕵‍♂️`;
}

function formatFplFlipsMessage(
  gwId: number,
  flips: ReadonlyArray<FplFlagFlipSignal>
): string {
  const lines = flips.slice(0, 6).map((f) => {
    const icon =
      f.direction === "DOWNGRADE"
        ? "⚠️"
        : f.direction === "UPGRADE"
          ? "✅️"
          : "ℹ️";
    const prevStr = f.prevChance !== null ? `${f.prevChance}%` : f.prevStatus;
    const currStr = f.currChance !== null ? `${f.currChance}%` : f.currStatus;
    const newsPart = f.news ? `\n   ${f.news.slice(0, 140)}` : "";
    return `${icon} ${f.webName} (${f.clubShort} · ${f.ownershipPct.toFixed(1)}%): ${prevStr} ← ${currStr}${newsPart}`;
  });

  // i18n-exempt: admin-only Telegram radar alert, never rendered in UI.
  return `🩺 تحديث رسمي لحالة اللاعبين في FPL — الجولة ${gwId}\n\n${lines.join("\n\n")}`;
}

function formatRssAlertsMessage(
  gwId: number,
  items: ReadonlyArray<RssFeedItem>
): string {
  const lines = items.slice(0, 5).map((item) => {
    return `● [${item.source}] ${item.title}\n  ${item.link}`;
  });
  // i18n-exempt: admin-only Telegram radar alert, never rendered in UI.
  return `📰 رادار أخبار التشكيلات قبل ديدلاين الجولة ${gwId}\n\n${lines.join("\n\n")}`;
}

export async function runDeadlineLeakRadar(options?: {
  force?: boolean;
  dryRun?: boolean;
  testMessage?: boolean;
}): Promise<LeakRadarRunSummary> {
  const force = Boolean(options?.force);
  const dryRun = Boolean(options?.dryRun);
  const nowMs = Date.now();

  if (options?.testMessage) {
    // i18n-exempt: admin-only Telegram confirmation DM, never rendered in UI.
    await sendAdminRadarTelegram(
      "📡 تم تفعيل رادار التسريبات وتحرّكات السوق بنجاح ✅️\n\n● رادار Odds Drop & اختفاء النجوم (معزول تماماً عن Expected Data)\n● رادار تحديثات الإصابات الرسمية في FPL\n● رادار الأخبار العاجلة (FFScout · AllAboutFPL · BBC · Sky Sports)\n\nسيعمل تلقائياً قبل كل ديدلاين ويبعتلك التنبيهات المهمة هنا فوراً 🕵‍♂️",
      false
    );
  }

  // 1. Find upcoming Gameweek deadline (fast single Postgres query)
  const nextGw = await prisma.gameweek.findFirst({
    where: {
      OR: [{ isNext: true }, { deadlineTime: { gt: new Date(nowMs) } }],
    },
    orderBy: { deadlineTime: "asc" },
    select: { id: true, deadlineTime: true },
  });

  if (!nextGw) {
    return {
      activeWindow: false,
      gwId: null,
      hoursToDeadline: null,
      oddsSignalsSent: 0,
      finalProbeExecuted: false,
      finalProbeCredits: 0,
      fplFlagFlipsSent: 0,
      rssHeadlinesSent: 0,
      dryRun,
    };
  }

  const hoursToDeadline = (nextGw.deadlineTime.getTime() - nowMs) / 3_600_000;
  const activeWindow =
    force ||
    (hoursToDeadline > -0.15 && hoursToDeadline <= PRE_DEADLINE_WINDOW_HOURS);

  if (!activeWindow) {
    return {
      activeWindow: false,
      gwId: nextGw.id,
      hoursToDeadline: Number(hoursToDeadline.toFixed(2)),
      oddsSignalsSent: 0,
      finalProbeExecuted: false,
      finalProbeCredits: 0,
      fplFlagFlipsSent: 0,
      rssHeadlinesSent: 0,
      dryRun,
    };
  }

  const redis = getRedis();

  // Load players + teams + GW fixtures in parallel (read-only)
  const [playersRaw, teamsRaw, fixturesRaw, kvRows] = await Promise.all([
    prisma.player.findMany({
      select: {
        id: true,
        webName: true,
        firstName: true,
        secondName: true,
        teamId: true,
        selectedByPercent: true,
        nowCost: true,
        status: true,
        chanceOfPlaying: true,
        news: true,
      },
    }),
    prisma.team.findMany({ select: { id: true, shortName: true } }),
    prisma.fixture.findMany({
      where: { gameweekId: nextGw.id },
      orderBy: { kickoffTime: "asc" },
      select: {
        id: true,
        homeTeamId: true,
        awayTeamId: true,
        kickoffTime: true,
      },
    }),
    prisma.siteSetting.findMany({
      where: {
        key: { in: [MARKET_ODDS_SNAPSHOT_KEY, MARKET_ODDS_LEDGER_KEY] },
      },
      select: { key: true, value: true },
    }),
  ]);

  const teamShortById = new Map<number, string>();
  for (const t of teamsRaw) teamShortById.set(t.id, t.shortName);

  const players: PlayerLookupRow[] = playersRaw.map((p) => ({
    id: p.id,
    webName: p.webName,
    firstName: p.firstName,
    secondName: p.secondName,
    teamId: p.teamId,
    teamShort: teamShortById.get(p.teamId) ?? "PL",
    ownershipPct: Number(p.selectedByPercent) || 0,
    priceTenths: p.nowCost,
    status: p.status,
    chanceNext: p.chanceOfPlaying,
    news: p.news ?? "",
  }));

  const playerById = new Map<number, PlayerLookupRow>();
  for (const p of players) playerById.set(p.id, p);

  const fixtureLabelById = new Map<number, string>();
  for (const f of fixturesRaw) {
    const h = teamShortById.get(f.homeTeamId) ?? "H";
    const a = teamShortById.get(f.awayTeamId) ?? "A";
    fixtureLabelById.set(f.id, `${h} vs ${a}`);
  }

  // === SIGNAL 1: ODDS DROP & DISAPPEARANCE DETECTOR (Read-Only against Expected Data) ===
  let oddsSignalsSent = 0;
  let finalProbeExecuted = false;
  let finalProbeCredits = 0;

  const snapKv = kvRows.find((r) => r.key === MARKET_ODDS_SNAPSHOT_KEY);
  const ledgerKv = kvRows.find((r) => r.key === MARKET_ODDS_LEDGER_KEY);
  const snapshot = parseMarketOddsSnapshot(snapKv?.value);
  const ledger = parseMarketOddsLedger(ledgerKv?.value);

  const baselineKey = `leak-radar:odds-baseline:gw${nextGw.id}`;
  let storedBaseline: Record<string, RadarPlayerOddsQuote[]> | null = null;
  if (redis) {
    try {
      storedBaseline = await redis.get<Record<string, RadarPlayerOddsQuote[]>>(
        baselineKey
      );
    } catch {
      storedBaseline = null;
    }
  }

  // Build current quotes per fixture from read-only Expected Data snapshot
  const snapshotQuotesByFixture: Record<string, RadarPlayerOddsQuote[]> = {};
  for (const f of fixturesRaw) {
    const odds = snapshot.fixturesById[f.id];
    if (!odds) continue;
    const quotes = buildQuotesFromFixtureOdds(odds, playerById);
    if (quotes.length >= 6) {
      snapshotQuotesByFixture[String(f.id)] = quotes;
    }
  }

  if (!storedBaseline && Object.keys(snapshotQuotesByFixture).length > 0) {
    // Seed initial baseline for this GW cleanly in Redis (7 days TTL)
    storedBaseline = snapshotQuotesByFixture;
    if (redis && !dryRun) {
      await redis
        .set(baselineKey, snapshotQuotesByFixture, { ex: 7 * 86_400 })
        .catch(() => null);
    }
  } else if (storedBaseline) {
    // Zero-credit diff against latest Expected Data snapshot
    const allSnapshotSignals: OddsLeakSignal[] = [];
    for (const f of fixturesRaw) {
      const fKey = String(f.id);
      const base = storedBaseline[fKey];
      const curr = snapshotQuotesByFixture[fKey];
      if (!base || !curr) continue;
      const detected = detectOddsLeakSignals({
        fixtureId: f.id,
        fixtureLabel: fixtureLabelById.get(f.id) ?? `GW${nextGw.id}`,
        baseline: base,
        current: curr,
      });
      allSnapshotSignals.push(...detected);
    }

    const freshSignals: OddsLeakSignal[] = [];
    for (const sig of allSnapshotSignals) {
      const dedupeKey = `leak-radar:odds-sent:gw${nextGw.id}:${sig.kind}:${sig.playerId}`;
      if (await claimAlertOnce(dedupeKey, 3 * 86_400, dryRun)) {
        freshSignals.push(sig);
      }
    }

    if (freshSignals.length > 0) {
      // i18n-exempt: admin-only Telegram radar tag, never rendered in UI.
      const msg = formatOddsSignalsMessage(
        nextGw.id,
        freshSignals,
        "تحديث الشركات"
      );
      if (await sendAdminRadarTelegram(msg, dryRun)) {
        oddsSignalsSent += freshSignals.length;
      }
    }

    // Update baseline with any newly covered fixtures without erasing old player rows
    let baselineChanged = false;
    for (const [fKey, curr] of Object.entries(snapshotQuotesByFixture)) {
      if (!storedBaseline[fKey] || curr.length > storedBaseline[fKey].length) {
        storedBaseline[fKey] = curr;
        baselineChanged = true;
      }
    }
    if (baselineChanged && redis && !dryRun) {
      await redis
        .set(baselineKey, storedBaseline, { ex: 7 * 86_400 })
        .catch(() => null);
    }
  }

  // Final 1-credit sharp probe on the earliest kickoff fixture at T-35m..T-12m before deadline
  const minsToDeadline = hoursToDeadline * 60;
  const inFinalProbeWindow = minsToDeadline <= 35 && minsToDeadline >= 12;
  const remainingCredits =
    ledger.remainingReported ??
    Math.max(0, ledger.monthlyCap - ledger.usedThisMonth);

  if (
    inFinalProbeWindow &&
    remainingCredits >= MIN_CREDITS_FOR_FINAL_PROBE &&
    fixturesRaw.length > 0 &&
    storedBaseline
  ) {
    const earliestFixture = fixturesRaw[0];
    const earliestOdds = snapshot.fixturesById[earliestFixture.id];
    const baselineQuotes = storedBaseline[String(earliestFixture.id)];
    const probeLockKey = `leak-radar:final-probe:gw${nextGw.id}:f${earliestFixture.id}`;

    if (
      earliestOdds?.oddsEventId &&
      baselineQuotes &&
      baselineQuotes.length >= 6 &&
      (await claimAlertOnce(probeLockKey, 3 * 86_400, dryRun))
    ) {
      const scopedPlayers = players.filter(
        (p) =>
          p.teamId === earliestFixture.homeTeamId ||
          p.teamId === earliestFixture.awayTeamId
      );
      const probeRes = await probeSingleFixtureScorerOdds(
        earliestOdds.oddsEventId,
        scopedPlayers
      );
      finalProbeExecuted = true;
      finalProbeCredits = probeRes.creditsUsed;

      if (probeRes.quotes.length >= 8) {
        const probeSignals = detectOddsLeakSignals({
          fixtureId: earliestFixture.id,
          fixtureLabel:
            fixtureLabelById.get(earliestFixture.id) ?? `GW${nextGw.id}`,
          baseline: baselineQuotes,
          current: probeRes.quotes,
        });

        const freshProbeSignals: OddsLeakSignal[] = [];
        for (const sig of probeSignals) {
          const dedupeKey = `leak-radar:odds-sent:gw${nextGw.id}:${sig.kind}:${sig.playerId}`;
          if (await claimAlertOnce(dedupeKey, 3 * 86_400, dryRun)) {
            freshProbeSignals.push(sig);
          }
        }

        if (freshProbeSignals.length > 0) {
          // i18n-exempt: admin-only Telegram radar tag, never rendered in UI.
          const msg = formatOddsSignalsMessage(
            nextGw.id,
            freshProbeSignals,
            "فحص ما قبل الديدلاين"
          );
          if (await sendAdminRadarTelegram(msg, dryRun)) {
            oddsSignalsSent += freshProbeSignals.length;
          }
        }
      }
    }
  }

  // === SIGNAL 2: OFFICIAL FPL FLAG / CHANCE-OF-PLAYING FLIP DETECTOR (0 credits) ===
  let fplFlagFlipsSent = 0;
  const currentFlags: FplFlagSnapshotItem[] = players.map((p) => ({
    playerId: p.id,
    webName: p.webName,
    clubShort: p.teamShort,
    ownershipPct: p.ownershipPct,
    priceTenths: p.priceTenths,
    status: p.status,
    chanceNext: p.chanceNext,
    news: p.news,
  }));

  const flagsKey = "leak-radar:fpl-flags-v1";
  let prevFlags: FplFlagSnapshotItem[] | null = null;
  if (redis) {
    try {
      prevFlags = await redis.get<FplFlagSnapshotItem[]>(flagsKey);
    } catch {
      prevFlags = null;
    }
  }

  if (prevFlags && prevFlags.length > 0) {
    const flips = detectFplFlagFlips(prevFlags, currentFlags);
    const freshFlips: FplFlagFlipSignal[] = [];
    for (const flip of flips) {
      const hash = createHash("sha1")
        .update(
          `${flip.playerId}:${flip.currStatus}:${flip.currChance ?? "n"}:${flip.news}`
        )
        .digest("hex")
        .slice(0, 12);
      if (await claimAlertOnce(`leak-radar:flag:${hash}`, 48 * 3600, dryRun)) {
        freshFlips.push(flip);
      }
    }

    if (freshFlips.length > 0) {
      const msg = formatFplFlipsMessage(nextGw.id, freshFlips);
      if (await sendAdminRadarTelegram(msg, dryRun)) {
        fplFlagFlipsSent = freshFlips.length;
      }
    }
  }

  if (redis && !dryRun && currentFlags.length > 0) {
    await redis
      .set(flagsKey, currentFlags, { ex: 14 * 86_400 })
      .catch(() => null);
  }

  // === SIGNAL 3: BREAKING EARLY TEAM NEWS RSS RADAR (0 credits, T-24h..T-0m) ===
  let rssHeadlinesSent = 0;
  if (force || (hoursToDeadline > -0.15 && hoursToDeadline <= RSS_WINDOW_HOURS)) {
    const feedResults = await Promise.all(
      TEAM_NEWS_RSS_FEEDS.map(async (feed) => {
        try {
          const res = await fetch(feed.url, {
            headers: { "User-Agent": "DoctorFPL-Radar/1.0" },
            cache: "no-store",
            signal: AbortSignal.timeout(7_000),
          });
          if (!res.ok) return [] as RssFeedItem[];
          const xml = await res.text();
          return parseRssItems(xml, feed.source);
        } catch {
          return [] as RssFeedItem[];
        }
      })
    );

    const allItems = feedResults.flat();
    const freshItems: RssFeedItem[] = [];

    for (const item of allItems) {
      if (!isHighSignalTeamNewsHeadline(item.title)) continue;
      if (
        item.publishedAtMs !== null &&
        nowMs - item.publishedAtMs > RSS_MAX_AGE_MS
      ) {
        continue;
      }
      const idHash = createHash("sha1")
        .update(`${item.source}:${item.guid}`)
        .digest("hex")
        .slice(0, 16);
      if (await claimAlertOnce(`leak-radar:rss:${idHash}`, 7 * 86_400, dryRun)) {
        freshItems.push(item);
      }
    }

    if (freshItems.length > 0) {
      const msg = formatRssAlertsMessage(nextGw.id, freshItems);
      if (await sendAdminRadarTelegram(msg, dryRun)) {
        rssHeadlinesSent = freshItems.length;
      }
    }
  }

  return {
    activeWindow: true,
    gwId: nextGw.id,
    hoursToDeadline: Number(hoursToDeadline.toFixed(2)),
    oddsSignalsSent,
    finalProbeExecuted,
    finalProbeCredits,
    fplFlagFlipsSent,
    rssHeadlinesSent,
    dryRun,
  };
}
