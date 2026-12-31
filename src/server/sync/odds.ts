import type { Prisma } from "@prisma/client";
import {
  createDefaultMarketOddsLedger,
  createEmptyMarketOddsSnapshot,
  MARKET_ODDS_LEDGER_KEY,
  MARKET_ODDS_SNAPSHOT_KEY,
  parseMarketOddsLedger,
  parseMarketOddsSnapshot,
  type MarketFixtureOdds,
  type MarketOddsQuotaLedger,
  type MarketOddsSnapshot,
  type MarketPlayerProp,
  type OddsSyncSlotId,
} from "@/lib/market-odds-types";
import {
  convertAnytimeAssistQuotesToFair,
  convertAnytimeScorerQuotesToFair,
  getBookmakerWeight,
  invertMatchOddsToExpectedGoals,
  removeBookmakerVigPower,
} from "@/lib/odds-math";
import { prisma } from "@/lib/prisma";
import { syncClubEloSnapshot } from "./club-elo";
import type { SyncCounts } from "./runner";

/**
 * DoctorFPL Market Odds Sync Engine (`src/server/sync/odds.ts`)
 *
 * Designed specifically to run 24/7 inside The Odds API's Free 500-credit/month plan
 * with mathematical zero-exhaustion guarantees:
 * 1. Dynamic Pacing Governor reads `x-requests-remaining` from every live response header
 *    and scales automatically across `full -> lean -> emergency_match_only -> halted` so
 *    credits NEVER run out before the 1st of the next UTC month (00:00 UTC).
 * 2. Matches every Odds API event strictly to its official FPL `Fixture.id` via canonical
 *    20-club mapping + `<= 36h` kickoff tolerance — natively handling Boxing Day multi-GW
 *    weeks, Double Gameweeks (independent odds per fixture!), Blank Gameweeks, and postponements.
 * 3. Deadline-driven player props (`T36h`, `T12h`, `T90m`) keyed per `gameweekId` in Postgres
 *    so cron re-runs NEVER double-spend credits, reusing `oddsEventId` from the 2-credit bulk
 *    match call (`0` credits spent on `/events`).
 * 4. Player name resolution strictly scoped to the 2 clubs playing in that fixture (zero
 *    cross-club homonym collisions).
 */

const ODDS_API_BASE = "https://api.the-odds-api.com/v4/sports/soccer_epl";
const MATCH_REFRESH_MIN_MS = 11.5 * 3_600_000;
const MATCH_PRE_DEADLINE_MIN_MS = 2.0 * 3_600_000;
const FIXTURE_KICKOFF_TOLERANCE_MS = 36 * 3_600_000;

const ODDS_TEAM_ALIASES: Readonly<Record<string, readonly string[]>> = {
  arsenal: ["arsenal", "arsenal fc"],
  "aston villa": ["aston villa", "aston villa fc"],
  bournemouth: ["bournemouth", "afc bournemouth"],
  brentford: ["brentford", "brentford fc"],
  brighton: ["brighton", "brighton and hove albion", "brighton & hove albion", "brighton hove albion"],
  burnley: ["burnley", "burnley fc"],
  chelsea: ["chelsea", "chelsea fc"],
  "coventry city": ["coventry", "coventry city", "coventry city fc"],
  "crystal palace": ["crystal palace", "crystal palace fc"],
  everton: ["everton", "everton fc"],
  fulham: ["fulham", "fulham fc"],
  "hull city": ["hull", "hull city", "hull city afc"],
  "ipswich town": ["ipswich", "ipswich town", "ipswich town fc"],
  leeds: ["leeds", "leeds united", "leeds united fc"],
  leicester: ["leicester", "leicester city", "leicester city fc"],
  liverpool: ["liverpool", "liverpool fc"],
  luton: ["luton", "luton town"],
  "man city": ["man city", "manchester city", "manchester city fc"],
  "man utd": ["man utd", "man united", "manchester united", "manchester united fc"],
  newcastle: ["newcastle", "newcastle united", "newcastle united fc"],
  "nott'm forest": ["nottingham forest", "nottm forest", "nott'm forest", "nottingham forest fc"],
  "sheffield utd": ["sheffield united", "sheffield utd"],
  southampton: ["southampton", "southampton fc"],
  spurs: ["spurs", "tottenham", "tottenham hotspur", "tottenham hotspur fc"],
  sunderland: ["sunderland", "sunderland afc"],
  "west ham": ["west ham", "west ham united", "west ham united fc"],
  wolves: ["wolves", "wolverhampton", "wolverhampton wanderers"],
};

type OddsApiOutcome = {
  name: string;
  description?: string;
  price: number;
  point?: number;
};

type OddsApiMarket = {
  key: string;
  outcomes: OddsApiOutcome[];
};

type OddsApiBookmaker = {
  key: string;
  title?: string;
  markets: OddsApiMarket[];
};

type OddsApiEvent = {
  id: string;
  commence_time: string;
  home_team: string;
  away_team: string;
  bookmakers: OddsApiBookmaker[];
};

function getOddsApiKey(): string {
  return (
    process.env.ODDS_API?.trim() ||
    process.env.THE_ODDS_API_KEY?.trim() ||
    process.env.ODDS_API_KEY?.trim() ||
    ""
  );
}

function normalizeText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/ß/g, "ss")
    .replace(/ø/g, "o")
    .replace(/đ/g, "d")
    .replace(/ł/g, "l")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['’`.-]/g, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function resolveOddsTeamId(
  oddsTeamName: string,
  dbTeams: ReadonlyArray<{ id: number; name: string; shortName: string }>
): number | null {
  const norm = normalizeText(oddsTeamName);
  if (!norm) return null;

  for (const t of dbTeams) {
    const dbNorm = normalizeText(t.name);
    if (norm === dbNorm) return t.id;
    const aliases = ODDS_TEAM_ALIASES[t.name.toLowerCase()] ?? ODDS_TEAM_ALIASES[dbNorm];
    if (aliases) {
      for (const al of aliases) {
        if (norm === normalizeText(al)) return t.id;
      }
    }
  }
  for (const t of dbTeams) {
    const dbNorm = normalizeText(t.name);
    if (dbNorm.length >= 5 && (norm.includes(dbNorm) || dbNorm.includes(norm))) {
      return t.id;
    }
  }
  return null;
}

type MatchScopedPlayer = {
  id: number;
  teamId: number;
  firstName: string;
  secondName: string;
  webName: string;
  fullNorm: string;
  webNorm: string;
  lastNorm: string;
  firstInitial: string;
};

function buildMatchScopedPlayers(
  players: ReadonlyArray<{
    id: number;
    teamId: number;
    firstName: string;
    secondName: string;
    webName: string;
  }>
): MatchScopedPlayer[] {
  return players.map((p) => {
    const fullNorm = normalizeText(`${p.firstName} ${p.secondName}`);
    const webNorm = normalizeText(p.webName);
    const secondTokens = normalizeText(p.secondName).split(" ").filter(Boolean);
    const lastNorm = secondTokens[secondTokens.length - 1] ?? webNorm;
    const firstNorm = normalizeText(p.firstName);
    return {
      ...p,
      fullNorm,
      webNorm,
      lastNorm,
      firstInitial: firstNorm[0] ?? "",
    };
  });
}

function matchOddsPlayerInFixture(
  rawName: string,
  scopedPlayers: ReadonlyArray<MatchScopedPlayer>
): number | null {
  const norm = normalizeText(rawName);
  if (!norm || norm.length < 3) return null;

  // 1. Exact full name match
  for (const p of scopedPlayers) {
    if (p.fullNorm === norm) return p.id;
  }

  // 2. Exact webName match
  const webHits = scopedPlayers.filter((p) => p.webNorm === norm);
  if (webHits.length === 1) return webHits[0]!.id;

  const tokens = norm.split(" ").filter(Boolean);
  const queryFirst = tokens[0] ?? "";
  const queryLast = tokens[tokens.length - 1] ?? "";
  const queryInit = queryFirst[0] ?? "";

  // 3. Full name subset (handles middle names / Brazilian 2-word names like "Alysson Edward")
  const subHits = scopedPlayers.filter(
    (p) =>
      p.fullNorm.includes(norm) ||
      norm.includes(p.fullNorm) ||
      (p.webNorm.length >= 5 && (norm.includes(p.webNorm) || p.webNorm.includes(norm)))
  );
  if (subHits.length === 1) return subHits[0]!.id;

  // 4. Last name + first initial match
  if (tokens.length >= 2 && queryLast.length >= 3) {
    const lastInitHits = scopedPlayers.filter(
      (p) =>
        (p.lastNorm === queryLast || p.webNorm === queryLast) &&
        (!queryInit || p.firstInitial === queryInit)
    );
    if (lastInitHits.length === 1) return lastInitHits[0]!.id;
  }

  // 5. Unique surname within the 2 clubs playing this match
  if (queryLast.length >= 4) {
    const uniqueLastHits = scopedPlayers.filter(
      (p) => p.lastNorm === queryLast || p.webNorm === queryLast
    );
    if (uniqueLastHits.length === 1) return uniqueLastHits[0]!.id;
  }

  return null;
}

function computeDaysLeftInUtcMonth(nowMs: number): number {
  const d = new Date(nowMs);
  const nextMonthStart = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1, 0, 0, 0);
  return Math.max(1, Math.ceil((nextMonthStart - nowMs) / 86_400_000));
}

export type OddsPacingDecision = {
  mode: MarketOddsQuotaLedger["lastMode"];
  remainingCredits: number;
  daysLeftInMonth: number;
  allowMatchSync: boolean;
  allowPropsSync: boolean;
  allowedPropSlots: OddsSyncSlotId[];
  allowBttsOnT12h: boolean;
  allowAssistsOnT90m: boolean;
};

export function evaluateOddsPacingBudget(
  ledger: MarketOddsQuotaLedger,
  nowMs = Date.now()
): OddsPacingDecision {
  const daysLeftInMonth = computeDaysLeftInUtcMonth(nowMs);
  const remainingCredits =
    ledger.remainingReported !== null
      ? ledger.remainingReported
      : Math.max(0, ledger.monthlyCap - ledger.usedThisMonth);
  const creditsPerDay = remainingCredits / daysLeftInMonth;

  if (remainingCredits <= 20) {
    return {
      mode: "halted",
      remainingCredits,
      daysLeftInMonth,
      allowMatchSync: false,
      allowPropsSync: false,
      allowedPropSlots: [],
      allowBttsOnT12h: false,
      allowAssistsOnT90m: false,
    };
  }
  if (remainingCredits <= 100) {
    return {
      mode: "emergency_match_only",
      remainingCredits,
      daysLeftInMonth,
      allowMatchSync: true,
      allowPropsSync: false,
      allowedPropSlots: [],
      allowBttsOnT12h: false,
      allowAssistsOnT90m: false,
    };
  }
  if (remainingCredits <= 185 || creditsPerDay < 12) {
    return {
      mode: "lean",
      remainingCredits,
      daysLeftInMonth,
      allowMatchSync: true,
      allowPropsSync: true,
      allowedPropSlots: ["T12h", "T90m"],
      allowBttsOnT12h: false,
      allowAssistsOnT90m: false,
    };
  }
  return {
    mode: "full",
    remainingCredits,
    daysLeftInMonth,
    allowMatchSync: true,
    allowPropsSync: true,
    allowedPropSlots: ["T36h", "T12h", "T90m"],
    allowBttsOnT12h: remainingCredits >= 220,
    allowAssistsOnT90m: remainingCredits >= 240,
  };
}

function updateLedgerFromHeaders(
  ledger: MarketOddsQuotaLedger,
  headers: Headers,
  fallbackCost: number
): void {
  const remRaw = headers.get("x-requests-remaining");
  const usedRaw = headers.get("x-requests-used");
  const lastRaw = headers.get("x-requests-last");
  const lastCost = lastRaw !== null && Number.isFinite(Number(lastRaw))
    ? Math.max(0, Math.trunc(Number(lastRaw)))
    : fallbackCost;
  ledger.usedThisMonth += lastCost;

  if (remRaw !== null && Number.isFinite(Number(remRaw))) {
    ledger.remainingReported = Math.max(0, Math.trunc(Number(remRaw)));
  } else if (ledger.remainingReported !== null) {
    ledger.remainingReported = Math.max(0, ledger.remainingReported - lastCost);
  }
  if (usedRaw !== null && Number.isFinite(Number(usedRaw))) {
    const reportedUsed = Math.max(0, Math.trunc(Number(usedRaw)));
    if (reportedUsed > ledger.usedThisMonth) {
      ledger.usedThisMonth = reportedUsed;
    }
  }
}

function parseMatchEventConsensus(event: OddsApiEvent): {
  homeWinProb: number;
  drawProb: number;
  awayWinProb: number;
  over25Prob: number | null;
  bttsProb: number | null;
  bookmakersCount: number;
  hasPinnacle: boolean;
} | null {
  let h2hW = 0;
  let hSum = 0;
  let dSum = 0;
  let aSum = 0;
  let overW = 0;
  let overSum = 0;
  let bttsW = 0;
  let bttsSum = 0;
  let validBooks = 0;
  let hasPinnacle = false;

  const homeNorm = normalizeText(event.home_team);
  const awayNorm = normalizeText(event.away_team);

  for (const bk of event.bookmakers ?? []) {
    const w = getBookmakerWeight(bk.key);
    let countedBook = false;
    if (bk.key.toLowerCase() === "pinnacle") hasPinnacle = true;

    for (const mkt of bk.markets ?? []) {
      if (mkt.key === "h2h" && mkt.outcomes.length >= 3) {
        let hp = 0;
        let dp = 0;
        let ap = 0;
        for (const o of mkt.outcomes) {
          const on = normalizeText(o.name);
          if (on === "draw") dp = o.price;
          else if (on === homeNorm) hp = o.price;
          else if (on === awayNorm) ap = o.price;
        }
        const fair = removeBookmakerVigPower([hp, dp, ap]);
        if (fair) {
          hSum += fair[0]! * w;
          dSum += fair[1]! * w;
          aSum += fair[2]! * w;
          h2hW += w;
          countedBook = true;
        }
      } else if (mkt.key === "totals") {
        let overPrice = 0;
        let underPrice = 0;
        for (const o of mkt.outcomes) {
          if (o.point !== 2.5) continue;
          const on = normalizeText(o.name);
          if (on === "over") overPrice = o.price;
          else if (on === "under") underPrice = o.price;
        }
        const fair = removeBookmakerVigPower([overPrice, underPrice]);
        if (fair) {
          overSum += fair[0]! * w;
          overW += w;
        }
      } else if (mkt.key === "btts") {
        let yesPrice = 0;
        let noPrice = 0;
        for (const o of mkt.outcomes) {
          const on = normalizeText(o.name);
          if (on === "yes") yesPrice = o.price;
          else if (on === "no") noPrice = o.price;
        }
        const fair = removeBookmakerVigPower([yesPrice, noPrice]);
        if (fair) {
          bttsSum += fair[0]! * w;
          bttsW += w;
        }
      }
    }
    if (countedBook) validBooks += 1;
  }

  if (h2hW <= 0) return null;
  const hProb = hSum / h2hW;
  const dProb = dSum / h2hW;
  const aProb = aSum / h2hW;
  const norm = hProb + dProb + aProb;

  return {
    homeWinProb: Math.round((hProb / norm) * 10000) / 10000,
    drawProb: Math.round((dProb / norm) * 10000) / 10000,
    awayWinProb: Math.round((aProb / norm) * 10000) / 10000,
    over25Prob: overW > 0 ? Math.round((overSum / overW) * 10000) / 10000 : null,
    bttsProb: bttsW > 0 ? Math.round((bttsSum / bttsW) * 10000) / 10000 : null,
    bookmakersCount: validBooks,
    hasPinnacle,
  };
}

export async function loadMarketOddsSnapshotAndLedger(nowMs = Date.now()): Promise<{
  snapshot: MarketOddsSnapshot;
  ledger: MarketOddsQuotaLedger;
}> {
  const rows = await prisma.siteSetting.findMany({
    where: { key: { in: [MARKET_ODDS_SNAPSHOT_KEY, MARKET_ODDS_LEDGER_KEY] } },
    select: { key: true, value: true },
  });
  let snapshot = createEmptyMarketOddsSnapshot();
  let ledger = createDefaultMarketOddsLedger(nowMs);
  for (const r of rows) {
    if (r.key === MARKET_ODDS_SNAPSHOT_KEY) {
      snapshot = parseMarketOddsSnapshot(r.value);
    } else if (r.key === MARKET_ODDS_LEDGER_KEY) {
      ledger = parseMarketOddsLedger(r.value, nowMs);
    }
  }
  return { snapshot, ledger };
}

async function saveMarketOddsState(
  snapshot: MarketOddsSnapshot,
  ledger: MarketOddsQuotaLedger
): Promise<void> {
  await Promise.all([
    prisma.siteSetting.upsert({
      where: { key: MARKET_ODDS_SNAPSHOT_KEY },
      create: {
        key: MARKET_ODDS_SNAPSHOT_KEY,
        value: snapshot as unknown as Prisma.InputJsonValue,
      },
      update: {
        value: snapshot as unknown as Prisma.InputJsonValue,
      },
    }),
    prisma.siteSetting.upsert({
      where: { key: MARKET_ODDS_LEDGER_KEY },
      create: {
        key: MARKET_ODDS_LEDGER_KEY,
        value: ledger as unknown as Prisma.InputJsonValue,
      },
      update: {
        value: ledger as unknown as Prisma.InputJsonValue,
      },
    }),
  ]);
}

function resolveDeadlinePropSlot(
  hoursToDeadline: number,
  allowedSlots: ReadonlyArray<OddsSyncSlotId>
): OddsSyncSlotId | null {
  if (hoursToDeadline < 0.1 || hoursToDeadline > 44) return null;
  if (hoursToDeadline <= 4.0 && allowedSlots.includes("T90m")) return "T90m";
  if (hoursToDeadline <= 14.0 && allowedSlots.includes("T12h")) return "T12h";
  if (hoursToDeadline <= 44.0 && allowedSlots.includes("T36h")) return "T36h";
  return null;
}

/**
 * Main deadline-driven Market Odds + ClubElo sync job.
 * Safe to invoke every 1–2 hours via QStash/Vercel Cron: 95% of runs are 0-credit no-ops.
 */
export async function syncMarketOddsAndElo(options?: {
  forceMatch?: boolean;
  forcePropsGwId?: number | null;
  includeAssists?: boolean;
  nowMs?: number;
}): Promise<SyncCounts> {
  const nowMs = options?.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();

  // 1. Always sync free ClubElo (0 credits, 24h cached, non-blocking)
  const eloRes = await syncClubEloSnapshot({ nowMs });

  const apiKey = getOddsApiKey();
  if (!apiKey) {
    return {
      eloClubs: eloRes.matchedClubs,
      matchFixturesUpdated: 0,
      propPlayersUpdated: 0,
      creditsUsedThisRun: 0,
      skippedNoKey: 1,
    };
  }

  const [{ snapshot, ledger }, dbTeams, retainedFixtures, upcomingGws, dbPlayers] =
    await Promise.all([
      loadMarketOddsSnapshotAndLedger(nowMs),
      prisma.team.findMany({ select: { id: true, name: true, shortName: true } }),
      // Load ALL fixtures belonging to any active/unfinished Gameweek — including
      // Day 1/2 matches that already finished — so snapshot pruning happens strictly
      // at the Gameweek boundary rather than deleting fixtures day-by-day mid-GW.
      prisma.fixture.findMany({
        where: {
          gameweekId: { not: null },
          gameweek: { OR: [{ finished: false }, { isCurrent: true }] },
        },
        orderBy: [{ gameweekId: "asc" }, { kickoffTime: "asc" }],
        select: {
          id: true,
          gameweekId: true,
          homeTeamId: true,
          awayTeamId: true,
          kickoffTime: true,
          started: true,
          finished: true,
        },
      }),
      prisma.gameweek.findMany({
        where: { finished: false },
        orderBy: { id: "asc" },
        take: 4,
        select: { id: true, deadlineTime: true, isCurrent: true, isNext: true },
      }),
      prisma.player.findMany({
        where: { status: { not: "u" } },
        select: {
          id: true,
          teamId: true,
          firstName: true,
          secondName: true,
          webName: true,
        },
      }),
    ]);

  const upcomingFixtures = retainedFixtures.filter((f) => !f.finished);

  const pacing = evaluateOddsPacingBudget(ledger, nowMs);
  ledger.lastMode = pacing.mode;

  // Prune only fixtures belonging to fully finished Gameweeks (or postponed
  // fixtures with no GW) so every active Gameweek retains all 10/10 pre-kickoff
  // fixtures across Day 1, Day 2, and Day 3 until the full GW finishes.
  const retainedFixtureIds = new Set(retainedFixtures.map((f) => f.id));
  for (const existingFxId of Object.keys(snapshot.fixturesById)) {
    if (!retainedFixtureIds.has(Number(existingFxId))) {
      delete snapshot.fixturesById[Number(existingFxId)];
    }
  }

  const nextOpenGw =
    upcomingGws.find((g) => g.deadlineTime.getTime() > nowMs) ?? upcomingGws[0] ?? null;
  const hoursToNextDeadline = nextOpenGw
    ? (nextOpenGw.deadlineTime.getTime() - nowMs) / 3_600_000
    : 999;

  const lastMatchMs = ledger.lastMatchSyncAt ? Date.parse(ledger.lastMatchSyncAt) : 0;
  const matchAgeMs = Number.isFinite(lastMatchMs) && lastMatchMs > 0 ? nowMs - lastMatchMs : Infinity;

  const nextOpenGwFixtures = nextOpenGw
    ? upcomingFixtures.filter((f) => f.gameweekId === nextOpenGw.id)
    : [];
  const nextGwMissingOdds = nextOpenGwFixtures.some(
    (f) => !snapshot.fixturesById[f.id]
  );

  const shouldSyncMatch =
    pacing.allowMatchSync &&
    (Boolean(options?.forceMatch) ||
      matchAgeMs >= MATCH_REFRESH_MIN_MS ||
      (hoursToNextDeadline >= 0.15 &&
        hoursToNextDeadline <= 2.0 &&
        matchAgeMs >= MATCH_PRE_DEADLINE_MIN_MS) ||
      (nextGwMissingOdds && matchAgeMs >= 3 * 3_600_000));

  let creditsUsedThisRun = 0;
  let matchFixturesUpdated = 0;
  let propPlayersUpdated = 0;

  // 2. Bulk Match Odds (`h2h,totals` in `eu` = 2 credits -> covers GW+0 & GW+1 at once!)
  if (shouldSyncMatch) {
    try {
      const bulkUrl = `${ODDS_API_BASE}/odds/?apiKey=${encodeURIComponent(
        apiKey
      )}&regions=eu&markets=h2h,totals&oddsFormat=decimal`;
      const res = await fetch(bulkUrl, { signal: AbortSignal.timeout(15000) });
      updateLedgerFromHeaders(ledger, res.headers, 2);
      creditsUsedThisRun += Number(res.headers.get("x-requests-last") ?? 2) || 2;

      if (!res.ok) {
        const errTxt = (await res.text().catch(() => "")).slice(0, 240);
        ledger.lastError = `match_odds_${res.status}:${errTxt}`;
      } else {
        const events = (await res.json()) as OddsApiEvent[];
        for (const ev of events) {
          const homeId = resolveOddsTeamId(ev.home_team, dbTeams);
          const awayId = resolveOddsTeamId(ev.away_team, dbTeams);
          if (homeId === null || awayId === null) continue;

          const evTimeMs = Date.parse(ev.commence_time);
          // Match exact official FPL Fixture.id via (homeTeamId, awayTeamId) + <= 36h tolerance
          const matchedFx = upcomingFixtures.find((fx) => {
            if (fx.homeTeamId !== homeId || fx.awayTeamId !== awayId) return false;
            if (!fx.kickoffTime || !Number.isFinite(evTimeMs)) return true;
            return Math.abs(fx.kickoffTime.getTime() - evTimeMs) <= FIXTURE_KICKOFF_TOLERANCE_MS;
          });
          if (!matchedFx || matchedFx.gameweekId === null) continue;

          const prev = snapshot.fixturesById[matchedFx.id];
          const alreadyKickedOff =
            Boolean(matchedFx.started) ||
            matchedFx.finished ||
            (matchedFx.kickoffTime !== null &&
              matchedFx.kickoffTime.getTime() <= nowMs);
          // Freeze pre-kickoff closing odds once a match starts so live in-play
          // lines never overwrite locked pre-match expectations.
          if (alreadyKickedOff && prev) continue;

          const cons = parseMatchEventConsensus(ev);
          if (!cons) continue;

          // Preserve prior event-level BTTS if present when bulk refreshes `h2h,totals`
          const effectiveBtts = cons.bttsProb ?? prev?.bttsProb ?? null;
          const inv = invertMatchOddsToExpectedGoals({
            homeWinProb: cons.homeWinProb,
            drawProb: cons.drawProb,
            awayWinProb: cons.awayWinProb,
            over25Prob: cons.over25Prob,
            bttsProb: effectiveBtts,
          });

          snapshot.fixturesById[matchedFx.id] = {
            fixtureId: matchedFx.id,
            gameweekId: matchedFx.gameweekId,
            homeTeamId: matchedFx.homeTeamId,
            awayTeamId: matchedFx.awayTeamId,
            kickoffTime: matchedFx.kickoffTime ? matchedFx.kickoffTime.toISOString() : null,
            oddsEventId: ev.id,
            homeWinProb: cons.homeWinProb,
            drawProb: cons.drawProb,
            awayWinProb: cons.awayWinProb,
            over25Prob: cons.over25Prob,
            bttsProb: effectiveBtts,
            homeExpectedGoals: inv.homeExpectedGoals,
            awayExpectedGoals: inv.awayExpectedGoals,
            homeCleanSheetProb: inv.homeCleanSheetProb,
            awayCleanSheetProb: inv.awayCleanSheetProb,
            bookmakersCount: cons.bookmakersCount,
            hasPinnacle: cons.hasPinnacle,
            updatedAt: nowIso,
            playerProps: prev?.playerProps ?? {},
          };
          matchFixturesUpdated += 1;
        }
        snapshot.matchUpdatedAt = nowIso;
        snapshot.updatedAt = nowIso;
        ledger.lastMatchSyncAt = nowIso;
        ledger.lastError = null;
      }
    } catch (err) {
      ledger.lastError = err instanceof Error ? err.message.slice(0, 240) : "match_fetch_failed";
    }
  }

  // 3. Deadline-Driven Player Props (`player_goal_scorer_anytime` + optional `btts`/`player_assists`)
  //    Re-evaluate pacing budget AFTER match sync so remaining credits are exact!
  const pacingAfterMatch = evaluateOddsPacingBudget(ledger, nowMs);
  ledger.lastMode = pacingAfterMatch.mode;

  const targetPropGws: Array<{
    gwId: number;
    slot: OddsSyncSlotId | null;
    forced: boolean;
  }> = [];
  if (options?.forcePropsGwId && pacingAfterMatch.remainingCredits >= 30) {
    const forcedGwRow = upcomingGws.find((g) => g.id === options.forcePropsGwId);
    const forcedHours = forcedGwRow
      ? (forcedGwRow.deadlineTime.getTime() - nowMs) / 3_600_000
      : 999;
    // Only record a deadline slot if the forced run is genuinely inside that window,
    // so early manual runs never burn/block the real pre-deadline `T12h` / `T90m` sweeps.
    const naturalSlot = resolveDeadlinePropSlot(
      forcedHours,
      pacingAfterMatch.allowedPropSlots
    );
    targetPropGws.push({
      gwId: options.forcePropsGwId,
      slot: naturalSlot,
      forced: true,
    });
  } else if (pacingAfterMatch.allowPropsSync) {
    for (const gw of upcomingGws) {
      const hToDl = (gw.deadlineTime.getTime() - nowMs) / 3_600_000;
      const slot = resolveDeadlinePropSlot(hToDl, pacingAfterMatch.allowedPropSlots);
      if (!slot) continue;
      const alreadyDone = ledger.propsSyncedSlotsByGw[gw.id] ?? [];
      if (alreadyDone.includes(slot)) continue;
      targetPropGws.push({ gwId: gw.id, slot, forced: false });
      break; // At most 1 GW props sweep per cron invocation
    }
  }

  for (const { gwId, slot, forced } of targetPropGws) {
    const allGwFixturesWithEvent = upcomingFixtures
      .filter((f) => f.gameweekId === gwId && !f.started)
      .map((f) => ({ fx: f, odds: snapshot.fixturesById[f.id] }))
      .filter(
        (row): row is { fx: (typeof upcomingFixtures)[number]; odds: MarketFixtureOdds } =>
          Boolean(row.odds?.oddsEventId)
      );

    if (allGwFixturesWithEvent.length === 0) continue;

    // If a previous run in this same window already populated some fixtures (e.g. 6/10)
    // and left others at 0 props because UK books opened later, only retry the missing
    // fixtures to save credits instead of re-fetching already-fresh ones.
    const lastPropsMs = ledger.lastPropsSyncAt ? Date.parse(ledger.lastPropsSyncAt) : 0;
    const propsRecent = Number.isFinite(lastPropsMs) && nowMs - lastPropsMs < 6 * 3_600_000;
    const missingPropsFixtures = allGwFixturesWithEvent.filter(
      ({ odds }) => Object.keys(odds.playerProps).length === 0
    );
    const gwFixturesWithEvent =
      !forced &&
      propsRecent &&
      missingPropsFixtures.length > 0 &&
      missingPropsFixtures.length < allGwFixturesWithEvent.length
        ? missingPropsFixtures
        : allGwFixturesWithEvent;

    // Choose markets within strict budget
    const wantBtts =
      !forced && slot === "T12h" && pacingAfterMatch.allowBttsOnT12h;
    const wantAssists =
      (Boolean(options?.includeAssists) ||
        ((slot === "T12h" || slot === "T90m") &&
          pacingAfterMatch.allowAssistsOnT90m &&
          !ledger.assistsSyncedGwIds.includes(gwId))) &&
      pacingAfterMatch.remainingCredits >= gwFixturesWithEvent.length * 2 + 40;

    let marketsList = ["player_goal_scorer_anytime"];
    if (wantBtts) marketsList.push("btts");
    if (wantAssists) marketsList.push("player_assists");

    const estCost = gwFixturesWithEvent.length * marketsList.length;
    if (pacingAfterMatch.remainingCredits - estCost < 25) {
      marketsList = ["player_goal_scorer_anytime"];
      if (pacingAfterMatch.remainingCredits - gwFixturesWithEvent.length < 25) {
        continue;
      }
    }

    let fetchedAnyEvent = false;
    let fetchedAssists = false;
    const isFreshEmptySweep =
      !forced && missingPropsFixtures.length === allGwFixturesWithEvent.length;
    let attemptedCount = 0;
    let matchedPropsFixturesThisRun = 0;

    for (const { fx, odds } of gwFixturesWithEvent) {
      const currentRem =
        ledger.remainingReported ?? Math.max(0, ledger.monthlyCap - ledger.usedThisMonth);
      if (currentRem <= 25) break;

      const callEventProps = async (mkts: string[]): Promise<OddsApiEvent | null> => {
        const url = `${ODDS_API_BASE}/events/${encodeURIComponent(
          odds.oddsEventId
        )}/odds?apiKey=${encodeURIComponent(apiKey)}&regions=uk&markets=${mkts.join(
          ","
        )}&oddsFormat=decimal`;
        const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
        if (res.status === 422 && mkts.length > 1) {
          // Graceful fallback if a secondary market (e.g. player_assists) isn't listed on UK books
          return callEventProps(["player_goal_scorer_anytime"]);
        }
        updateLedgerFromHeaders(ledger, res.headers, mkts.length);
        creditsUsedThisRun += Number(res.headers.get("x-requests-last") ?? mkts.length) || mkts.length;
        if (!res.ok) return null;
        return (await res.json()) as OddsApiEvent;
      };

      try {
        attemptedCount += 1;
        const evData = await callEventProps(marketsList);
        if (!evData || !Array.isArray(evData.bookmakers)) continue;
        fetchedAnyEvent = true;

        // Update BTTS & re-invert clean sheets if returned on this event
        let bttsW = 0;
        let bttsSum = 0;
        const scorerQuotesByName = new Map<string, Array<{ bookKey: string; price: number }>>();
        const assistQuotesByName = new Map<string, Array<{ bookKey: string; price: number }>>();

        for (const bk of evData.bookmakers) {
          const bw = getBookmakerWeight(bk.key);
          for (const mkt of bk.markets ?? []) {
            if (mkt.key === "btts") {
              let yp = 0;
              let np = 0;
              for (const o of mkt.outcomes) {
                const n = normalizeText(o.name);
                if (n === "yes") yp = o.price;
                else if (n === "no") np = o.price;
              }
              const fair = removeBookmakerVigPower([yp, np]);
              if (fair) {
                bttsSum += fair[0]! * bw;
                bttsW += bw;
              }
            } else if (mkt.key === "player_goal_scorer_anytime") {
              for (const o of mkt.outcomes) {
                if (normalizeText(o.name) !== "yes" || !o.description) continue;
                const key = o.description.trim();
                const list = scorerQuotesByName.get(key) ?? [];
                list.push({ bookKey: bk.key, price: o.price });
                scorerQuotesByName.set(key, list);
              }
            } else if (mkt.key === "player_assists") {
              fetchedAssists = true;
              for (const o of mkt.outcomes) {
                if (normalizeText(o.name) !== "yes" || !o.description) continue;
                const key = o.description.trim();
                const list = assistQuotesByName.get(key) ?? [];
                list.push({ bookKey: bk.key, price: o.price });
                assistQuotesByName.set(key, list);
              }
            }
          }
        }

        if (bttsW > 0) {
          const newBtts = Math.round((bttsSum / bttsW) * 10000) / 10000;
          odds.bttsProb = newBtts;
          const reinv = invertMatchOddsToExpectedGoals({
            homeWinProb: odds.homeWinProb,
            drawProb: odds.drawProb,
            awayWinProb: odds.awayWinProb,
            over25Prob: odds.over25Prob,
            bttsProb: newBtts,
          });
          odds.homeExpectedGoals = reinv.homeExpectedGoals;
          odds.awayExpectedGoals = reinv.awayExpectedGoals;
          odds.homeCleanSheetProb = reinv.homeCleanSheetProb;
          odds.awayCleanSheetProb = reinv.awayCleanSheetProb;
        }

        // Scope player matching STRICTLY to the 2 clubs playing this fixture!
        const scopedPlayers = buildMatchScopedPlayers(
          dbPlayers.filter((p) => p.teamId === fx.homeTeamId || p.teamId === fx.awayTeamId)
        );

        const nextProps: Record<number, MarketPlayerProp> = { ...odds.playerProps };
        let fixtureMatchedScorers = 0;
        for (const [rawName, quotes] of scorerQuotesByName.entries()) {
          const pId = matchOddsPlayerInFixture(rawName, scopedPlayers);
          if (pId === null) continue;
          const conv = convertAnytimeScorerQuotesToFair(quotes);
          if (!conv) continue;
          const prevProp = nextProps[pId];
          nextProps[pId] = {
            anytimeGoalProb: conv.anytimeGoalProb,
            anytimeAssistProb: prevProp?.anytimeAssistProb ?? null,
            impliedXgGivenStart: conv.impliedXgGivenStart,
            impliedXaGivenStart: prevProp?.impliedXaGivenStart ?? null,
            bookmakersCount: quotes.length,
            updatedAt: nowIso,
          };
          propPlayersUpdated += 1;
          fixtureMatchedScorers += 1;
        }

        for (const [rawName, quotes] of assistQuotesByName.entries()) {
          const pId = matchOddsPlayerInFixture(rawName, scopedPlayers);
          if (pId === null) continue;
          const conv = convertAnytimeAssistQuotesToFair(quotes);
          if (!conv) continue;
          const prevProp = nextProps[pId];
          if (prevProp) {
            prevProp.anytimeAssistProb = conv.anytimeAssistProb;
            prevProp.impliedXaGivenStart = conv.impliedXaGivenStart;
            prevProp.updatedAt = nowIso;
          } else {
            nextProps[pId] = {
              anytimeGoalProb: 0.04,
              anytimeAssistProb: conv.anytimeAssistProb,
              impliedXgGivenStart: 0.041,
              impliedXaGivenStart: conv.impliedXaGivenStart,
              bookmakersCount: quotes.length,
              updatedAt: nowIso,
            };
            propPlayersUpdated += 1;
          }
        }

        odds.playerProps = nextProps;
        odds.updatedAt = nowIso;
        if (fixtureMatchedScorers > 0) {
          matchedPropsFixturesThisRun += 1;
        }

        // Credit-saving early probe: if this is the very first attempt for a GW
        // and the first 2 earliest fixtures both have 0 player scorer quotes open,
        // stop immediately (2 credits instead of 10) and retry cleanly on the next 2h cron tick.
        if (
          isFreshEmptySweep &&
          attemptedCount >= 2 &&
          matchedPropsFixturesThisRun === 0
        ) {
          break;
        }
      } catch {
        // Skip single failed fixture cleanly; preserve prior snapshot
      }
    }

    if (fetchedAnyEvent) {
      const coveredCount = allGwFixturesWithEvent.filter(
        ({ odds }) => Object.keys(odds.playerProps).length > 0
      ).length;
      const minCompleteFixtures = Math.ceil(allGwFixturesWithEvent.length * 0.8);
      // Mark the deadline slot complete only once >= 80% of GW fixtures have player props
      // (or on final T90m sweep), so early partial bookmaker openings automatically retry
      // only the missing fixtures on the next 2h cron tick.
      if (slot && (coveredCount >= minCompleteFixtures || slot === "T90m")) {
        const done = new Set(ledger.propsSyncedSlotsByGw[gwId] ?? []);
        done.add(slot);
        ledger.propsSyncedSlotsByGw[gwId] = [...done];
      }
      if (
        fetchedAssists &&
        coveredCount >= minCompleteFixtures &&
        !ledger.assistsSyncedGwIds.includes(gwId)
      ) {
        ledger.assistsSyncedGwIds.push(gwId);
      }
      snapshot.propsUpdatedAt = nowIso;
      snapshot.updatedAt = nowIso;
      ledger.lastPropsSyncAt = nowIso;
    }
  }

  await saveMarketOddsState(snapshot, ledger);

  return {
    eloClubs: eloRes.matchedClubs,
    matchFixturesUpdated,
    propPlayersUpdated,
    creditsUsedThisRun,
    remainingCredits: ledger.remainingReported ?? Math.max(0, ledger.monthlyCap - ledger.usedThisMonth),
  };
}
