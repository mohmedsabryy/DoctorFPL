import http from "node:http";
import {
  fetchBootstrap,
  fetchClassicLeagueStandings,
  fetchEventLive,
  fetchFixtures,
  fetchManagerPicks,
} from "../../src/lib/fpl-api";
import type { FplPositionId } from "../../src/lib/fpl-rules";
import type { LivePlayerMeta } from "../../src/lib/live-scoring";
import { fixtureIsFinished, type FplBootstrap } from "../../src/lib/fpl-types";
import { isR2Configured, putR2Json, R2_KEYS } from "../../src/lib/r2-storage";
import {
  projectFixturesPayload,
  projectLivePayload,
  type LiveGwBundle,
} from "../../src/server/services/live-matchday";
import { loadEnvFile } from "../../scripts/load-env";
import type { SoaCohort } from "./binary-cohort";
import { evaluateSoaCohortToTick } from "./fast-evaluator";
import {
  detectLeague314NightlyBatchApplied,
  ingestAndPersistCohort,
  loadPersistedCohort,
} from "./ingestor";
import { onLiveTickForAlerts } from "./live-alerts-worker";
import { computeAndPublishGwQuirks } from "./gw-quirks";
import { getOrComputePopularTransfers } from "./popular-transfers";

/**
 * DoctorFPL Standalone Live Rank Engine Daemon (Hetzner CX22).
 *
 * - Zero Postgres dependency: discovers active locked GW, players, and match
 *   windows directly from FPL `bootstrap-static` & `fixtures/`.
 * - Holds the compressed SoA cohort (`Exact Top 10k` + up to 250k squads) in RAM.
 * - Evaluates every 15s during live match windows in ~40–80ms and uploads ONE
 *   compact gzipped `tick.json` (~30 KB) to Cloudflare R2 -> served to 200k+
 *   concurrent browsers via Cloudflare Free CDN at $0 bandwidth!
 * - Auto-heals on FPL nightly batch flip + sends Telegram alerts on errors.
 */

loadEnvFile(".env");

const ACTIVE_TICK_MS = Number(process.env.ENGINE_ACTIVE_TICK_MS ?? "15000");
const IDLE_TICK_MS = Number(process.env.ENGINE_IDLE_TICK_MS ?? "180000");
const PRE_MATCH_WINDOW_MS = 10 * 60_000;
const POST_KICKOFF_WINDOW_MS = 165 * 60_000;
const HEALTH_PORT = Number(process.env.ENGINE_HEALTH_PORT ?? "4100");

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function sendTelegramAdminAlert(text: string): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const chatId = process.env.ENGINE_TELEGRAM_CHAT_ID?.trim();
  if (!token || !chatId) return;

  try {
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: `[DoctorFPL Engine] ${text}`,
      }),
    });
  } catch {
    // Never crash the live loop because of alerting.
  }
}

function asPosId(raw: number): FplPositionId {
  if (raw === 1 || raw === 2 || raw === 3 || raw === 4) return raw;
  return 3;
}

const POS_SHORT: Record<FplPositionId, string> = {
  1: "GKP",
  2: "DEF",
  3: "MID",
  4: "FWD",
};

function mapBootstrapToLivePlayers(boot: FplBootstrap): {
  activeGwId: number | null;
  averageScore: number | null;
  officialGwFinalized: boolean;
  players: LivePlayerMeta[];
} {
  const nowMs = Date.now();
  const sortedEvents = [...boot.events].sort((a, b) => a.id - b.id);
  let latestLocked = sortedEvents.find((e) => e.is_current) ?? null;
  for (const ev of sortedEvents) {
    const dl = Date.parse(ev.deadline_time);
    if (!Number.isNaN(dl) && dl <= nowMs) {
      latestLocked = ev;
    }
  }

  const teamsById = new Map(
    boot.teams.map((t) => [t.id, { code: t.code, shortName: t.short_name }])
  );

  const players: LivePlayerMeta[] = boot.elements.map((el) => {
    const posId = asPosId(el.element_type);
    const team = teamsById.get(el.team);
    const formNum = Number.parseFloat(el.form ?? "0") || 0;
    const ppgNum = Number.parseFloat(el.points_per_game ?? "0") || 0;
    const basePrior =
      posId === 1 ? 3.6 : posId === 2 ? 3.8 : posId === 3 ? 4.2 : 4.3;
    const isOut =
      el.status === "i" ||
      el.status === "s" ||
      el.status === "u" ||
      el.chance_of_playing_next_round === 0;
    let expectedMatchPoints = 0;
    if (!isOut) {
      const observed =
        formNum > 0 && ppgNum > 0
          ? 0.55 * formNum + 0.45 * ppgNum
          : formNum > 0
            ? formNum
            : ppgNum > 0
              ? ppgNum
              : basePrior;
      const weight = el.minutes / (el.minutes + 360);
      const shrunk = weight * observed + (1 - weight) * basePrior;
      const avail =
        typeof el.chance_of_playing_next_round === "number"
          ? Math.max(0, Math.min(100, el.chance_of_playing_next_round)) / 100
          : 1;
      expectedMatchPoints = Math.round(Math.max(1.2, shrunk * avail) * 10) / 10;
    }

    return {
      id: el.id,
      code: el.code,
      webName: el.web_name,
      teamId: el.team,
      teamCode: team?.code ?? 0,
      teamShort: team?.shortName ?? "---",
      positionId: posId,
      positionShort: POS_SHORT[posId],
      nowCost: el.now_cost,
      selectedByPercent: Number.parseFloat(el.selected_by_percent ?? "0") || 0,
      status: el.status ?? "a",
      expectedMatchPoints,
    };
  });

  const avg =
    latestLocked &&
    typeof latestLocked.average_entry_score === "number" &&
    latestLocked.average_entry_score > 0
      ? latestLocked.average_entry_score
      : null;

  const officialGwFinalized = Boolean(
    latestLocked?.finished && latestLocked?.data_checked
  );

  return {
    activeGwId: latestLocked?.id ?? null,
    averageScore: avg,
    officialGwFinalized,
    players,
  };
}

function isInsideMatchWindow(bundle: LiveGwBundle, nowMs: number): boolean {
  if (bundle.allFinished && !bundle.allBonusConfirmed) return true;
  if (bundle.allFinished) return false;
  return bundle.fixtures.some((fix) => {
    if (fix.started && !fix.finished) return true;
    if (!fix.kickoff_time) return false;
    const ko = Date.parse(fix.kickoff_time);
    if (Number.isNaN(ko)) return false;
    return (
      nowMs >= ko - PRE_MATCH_WINDOW_MS && nowMs <= ko + POST_KICKOFF_WINDOW_MS
    );
  });
}

type EngineState = {
  gw: number | null;
  cohortSize: number;
  top10kExact: boolean;
  popularPairsCount: number;
  lastTickAt: string | null;
  lastEvalMs: number;
  consecutiveFailures: number;
  isMatchWindow: boolean;
};

const state: EngineState = {
  gw: null,
  cohortSize: 0,
  top10kExact: false,
  popularPairsCount: 0,
  lastTickAt: null,
  lastEvalMs: 0,
  consecutiveFailures: 0,
  isMatchWindow: false,
};

function startHealthServer(): void {
  const server = http.createServer((req, res) => {
    if (req.url === "/health") {
      const ok = state.consecutiveFailures < 5;
      res.writeHead(ok ? 200 : 503, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok, ...state }));
      return;
    }
    res.writeHead(404);
    res.end("not found");
  });
  server.listen(HEALTH_PORT, "127.0.0.1", () => {
    console.log(`[engine] health endpoint listening on 127.0.0.1:${HEALTH_PORT}/health`);
  });
}

async function runDaemon(): Promise<void> {
  const onceMode = process.argv.includes("--once");
  if (!onceMode) startHealthServer();

  if (!isR2Configured()) {
    console.warn(
      "[engine] WARNING: R2_* env vars not set — ticks will be computed locally without uploading to R2."
    );
  }

  let currentCohort: SoaCohort | null = null;
  let currentPopularGw: number | null = null;
  let currentPopularPairs: Array<[number, number, number]> = [];
  let lastPopularAttemptAt = 0;
  let publishedQuirksGw: number | null = null;
  let quirksInFlight = false;
  let lastQuirksAttemptAt = 0;
  let cachedPlayers: LivePlayerMeta[] = [];
  let cachedAvgGross: number | null = null;
  let cachedOfficialGwFinalized = false;
  let lastBootstrapAt = 0;
  let lastBatchProbeAt = 0;

  await sendTelegramAdminAlert("Standalone Live Engine started cleanly.");

  while (true) {
    try {
      const nowMs = Date.now();

      // Refresh bootstrap every 10 mins (or on first boot)
      if (cachedPlayers.length === 0 || nowMs - lastBootstrapAt >= 10 * 60_000) {
        const boot = await fetchBootstrap();
        if (boot.ok) {
          const parsed = mapBootstrapToLivePlayers(boot.data);
          cachedPlayers = parsed.players;
          cachedAvgGross = parsed.averageScore;
          cachedOfficialGwFinalized = parsed.officialGwFinalized;
          lastBootstrapAt = nowMs;

          if (parsed.activeGwId !== null && parsed.activeGwId !== state.gw) {
            state.gw = parsed.activeGwId;
            console.log(`[engine] active locked GW detected: GW${state.gw}`);
          }
        }
      }

      if (!state.gw) {
        console.log("[engine] no active locked gameweek yet — waiting 60s");
        if (onceMode) break;
        await sleep(60_000);
        continue;
      }

      const gw = state.gw;

      // Load or build SoA cohort for this GW (waiting calmly during FPL's post-deadline maintenance!)
      if (!currentCohort || currentCohort.header.gameweekId !== gw) {
        currentCohort = await loadPersistedCohort(gw);

        // Self-healing guard: if a persisted cohort was captured during FPL's brief
        // post-deadline stale-eventTotal window (`nightlyBatchApplied=true` while live
        // League-314 is actually `false`), automatically discard and rebuild cleanly!
        if (currentCohort && currentCohort.header.nightlyBatchApplied) {
          const p1Check = await fetchClassicLeagueStandings(314, 1);
          if (p1Check.ok && p1Check.standings.results.length > 0) {
            const liveBatchApplied = await detectLeague314NightlyBatchApplied(
              gw,
              p1Check.standings.results.slice(0, 10).map((row) => ({ row }))
            );
            if (!liveBatchApplied) {
              console.log(
                `[engine] persisted GW${gw} cohort has stale nightlyBatchApplied=true while live League-314 is false — auto-rebuilding cleanly...`
              );
              await sendTelegramAdminAlert(
                `GW${gw} cohort had stale pre-reset League-314 flag — auto-rebuilding cleanly with exact Top 10k now.`
              );
              currentCohort = null;
            }
          }
        }

        if (!currentCohort) {
          // Gameweek Ready Probe: wait smoothly if FPL is still in "The game is being updated"
          const probe = await fetchManagerPicks(1, gw);
          if (!probe.ok || probe.picks.picks.length < 15) {
            console.log(
              `[engine] GW${gw} deadline passed — FPL is still updating squads (maintenance window). Re-probing in 30s...`
            );
            state.consecutiveFailures = 0;
            if (onceMode) break;
            await sleep(30_000);
            continue;
          }

          console.log(
            `[engine] GW${gw} picks unlocked on FPL! Starting automated cohort ingestion...`
          );
          await sendTelegramAdminAlert(
            `GW${gw} unlocked on FPL — starting automated Top 10k + global cohort ingestion.`
          );
          currentCohort = await ingestAndPersistCohort({
            gameweekId: gw,
            onProgress: (msg) => console.log(`[ingestor] ${msg}`),
          });
          await sendTelegramAdminAlert(
            `GW${gw} cohort ready: ${currentCohort.header.count} squads (top10kExact=${currentCohort.header.top10kExact}).`
          );
        }
        state.cohortSize = currentCohort.header.count;
        state.top10kExact = currentCohort.header.top10kExact;
      }

      // Probe every 15 mins if FPL's overnight batch flipped `nightlyBatchApplied`
      if (
        !currentCohort.header.nightlyBatchApplied &&
        nowMs - lastBatchProbeAt >= 15 * 60_000
      ) {
        lastBatchProbeAt = nowMs;
        const p1 = await fetchClassicLeagueStandings(314, 1);
        if (p1.ok && p1.standings.results.length > 0) {
          const batchFlipped = await detectLeague314NightlyBatchApplied(
            gw,
            p1.standings.results.slice(0, 10).map((row) => ({ row }))
          );
          if (batchFlipped) {
            console.log(
              `[engine] detected verified FPL overnight batch flip on GW${gw} — rebuilding cohort cleanly...`
            );
            currentCohort = await ingestAndPersistCohort({
              gameweekId: gw,
              onProgress: (msg) => console.log(`[ingestor] ${msg}`),
            });
            state.cohortSize = currentCohort.header.count;
            state.top10kExact = currentCohort.header.top10kExact;
          }
        }
      }

      // Load or compute Top-10K Popular GW Transfers ONCE per locked GW (cached on NVMe + R2)
      const needsPopularLoad =
        currentPopularGw !== gw ||
        (gw > 1 &&
          currentPopularPairs.length === 0 &&
          nowMs - lastPopularAttemptAt >= 10 * 60_000);
      if (needsPopularLoad) {
        lastPopularAttemptAt = nowMs;
        if (gw <= 1) {
          currentPopularGw = gw;
          currentPopularPairs = [];
          state.popularPairsCount = 0;
        } else {
          try {
            const playerPositionById = new Map<number, number>(
              cachedPlayers.map((p) => [p.id, p.positionId])
            );
            const pop = await getOrComputePopularTransfers({
              gameweekId: gw,
              playerPositionById,
              onProgress: (msg) => console.log(`[popular-transfers] ${msg}`),
            });
            currentPopularGw = gw;
            currentPopularPairs = pop?.pairs ?? [];
            state.popularPairsCount = currentPopularPairs.length;
          } catch (popErr) {
            console.warn(
              "[popular-transfers] non-fatal warm error:",
              popErr instanceof Error ? popErr.message : String(popErr)
            );
            if (currentPopularGw !== gw) {
              currentPopularGw = gw;
              currentPopularPairs = [];
              state.popularPairsCount = 0;
            }
          }
        }
      }

      // Fetch live event + fixtures (SINGLE upstream poll for the entire planet!)
      const [liveRes, fixturesRes] = await Promise.all([
        fetchEventLive(gw),
        fetchFixtures(),
      ]);

      if (!liveRes.ok || !fixturesRes.ok) {
        throw new Error(
          `Upstream FPL poll failed (live=${liveRes.ok}, fixtures=${fixturesRes.ok})`
        );
      }

      const gwFixtures = fixturesRes.data
        .filter((f) => f.event === gw)
        .map((f) => ({ ...f, finished: fixtureIsFinished(f) }));
      const projectedFixtures = projectFixturesPayload(gwFixtures);
      const projectedLive = projectLivePayload(
        liveRes.data,
        gwFixtures,
        cachedPlayers.map((p) => ({
          id: p.id,
          code: p.code,
          webName: p.webName,
          teamId: p.teamId,
          positionId: p.positionId,
          positionShort: p.positionShort,
        }))
      );

      const allFinished =
        projectedFixtures.length > 0 &&
        projectedFixtures.every((f) => f.finished);
      const allBonusConfirmed =
        allFinished &&
        Boolean(projectedLive?.elements.some((el) => (el.stats.bonus ?? 0) > 0));

      const bundle: LiveGwBundle = {
        gameweekId: gw,
        live: projectedLive,
        fixtures: projectedFixtures,
        teamIds: [...new Set(gwFixtures.flatMap((f) => [f.team_h, f.team_a]))],
        allFinished,
        allBonusConfirmed,
      };

      const updatedAt = new Date().toISOString();
      const { tick, evalDurationMs } = evaluateSoaCohortToTick({
        cohort: currentCohort,
        bundle,
        players: cachedPlayers,
        updatedAt,
        overallAverageGross: cachedAvgGross,
        officialGwFinalized: cachedOfficialGwFinalized,
        popularPairs: currentPopularGw === gw ? currentPopularPairs : [],
      });

      const cacheControl =
        allFinished && allBonusConfirmed
          ? "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400"
          : "public, max-age=15, s-maxage=15, stale-while-revalidate=30";

      if (isR2Configured()) {
        const uploaded = await putR2Json(R2_KEYS.liveTick(gw), tick, {
          cacheControl,
          gzip: true,
        });
        if (!uploaded) {
          throw new Error("R2 tick upload returned false");
        }
      }

      state.lastTickAt = updatedAt;
      state.lastEvalMs = Math.round(evalDurationMs * 10) / 10;
      state.isMatchWindow = isInsideMatchWindow(bundle, Date.now());

      // Non-blocking Personal Bot Live Matchday Alerts (Option B PNG cards +
      // 40s VAR-safe debounce) — runs concurrently so R2 ticks never wait!
      void onLiveTickForAlerts(tick);

      // Automatic Post-GW Quirks Publisher (TWAT, Highest Bench, Top 0-Transfers/0-Chips):
      // Triggers strictly ONCE per finalized GW (`finished && data_checked`), non-blocking
      // so live tick publishing is never delayed.
      if (
        cachedOfficialGwFinalized &&
        publishedQuirksGw !== gw &&
        !quirksInFlight &&
        Date.now() - lastQuirksAttemptAt >= 15 * 60_000
      ) {
        quirksInFlight = true;
        lastQuirksAttemptAt = Date.now();
        const cohortForQuirks = currentCohort;
        void computeAndPublishGwQuirks({
          gameweekId: gw,
          cohort: cohortForQuirks,
          onProgress: (msg) => console.log(`[gw-quirks] ${msg}`),
        })
          .then(async (snap) => {
            publishedQuirksGw = gw;
            await sendTelegramAdminAlert(
              `GW${gw} Quirks auto-published! Worst: ${snap.worstTeam?.netGwPoints ?? "?"} net | Bench: ${snap.highestBench?.pointsOnBench ?? "?"} pts | Set&Forget: #${snap.noTransfers?.overallRank?.toLocaleString("en-US") ?? "?"}`
            );
          })
          .catch((quirkErr) => {
            console.warn(
              "[gw-quirks] non-fatal auto-publish error:",
              quirkErr instanceof Error ? quirkErr.message : String(quirkErr)
            );
          })
          .finally(() => {
            quirksInFlight = false;
          });
      }

      if (state.consecutiveFailures >= 3) {
        await sendTelegramAdminAlert(
          `Recovered cleanly on GW${gw} (${state.cohortSize} squads in ${state.lastEvalMs}ms).`
        );
      }
      state.consecutiveFailures = 0;

      console.log(
        `[engine] GW${gw} tick published | squads=${state.cohortSize} | pop=${state.popularPairsCount} | eval=${state.lastEvalMs}ms | liveWindow=${state.isMatchWindow}`
      );

      if (onceMode) break;
      await sleep(state.isMatchWindow ? ACTIVE_TICK_MS : IDLE_TICK_MS);
    } catch (error) {
      state.consecutiveFailures += 1;
      const msg = error instanceof Error ? error.message : String(error);
      console.error(
        `[engine] tick failure #${state.consecutiveFailures}: ${msg}`
      );
      if (state.consecutiveFailures === 3) {
        await sendTelegramAdminAlert(
          `3 consecutive tick failures on GW${state.gw ?? "?"}: ${msg} (site auto-failover active on Vercel).`
        );
      }
      if (onceMode) {
        process.exitCode = 1;
        break;
      }
      await sleep(Math.min(60_000, state.consecutiveFailures * 10_000));
    }
  }
}

runDaemon().catch((error) => {
  console.error("[engine] fatal error", error);
  process.exitCode = 1;
});
