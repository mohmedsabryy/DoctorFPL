import { loadEnvFile } from "./load-env";
import { fetchBootstrap } from "../src/lib/fpl-api";
import { computeAndPublishGwQuirks } from "../engine/src/gw-quirks";
import { loadPersistedCohort } from "../engine/src/ingestor";

loadEnvFile(".env");

function parseArgValue(flag: string): string | null {
  const idx = process.argv.indexOf(flag);
  if (idx === -1) return null;
  return process.argv[idx + 1] ?? null;
}

async function main(): Promise<void> {
  const force = process.argv.includes("--force");
  const rawGw = parseArgValue("--gw");
  const rawCohortSize = parseArgValue("--cohort-size");

  let gwId = rawGw ? Number.parseInt(rawGw, 10) : NaN;
  if (!Number.isInteger(gwId) || gwId < 1 || gwId > 38) {
    const boot = await fetchBootstrap();
    if (!boot.ok) {
      throw new Error("Could not fetch FPL bootstrap to resolve latest finished GW");
    }
    const latestFinished = [...boot.data.events]
      .filter((e) => e.finished && e.data_checked)
      .sort((a, b) => b.id - a.id)[0];
    if (!latestFinished) {
      throw new Error("No finalized finished Gameweek found yet");
    }
    gwId = latestFinished.id;
  }

  const cohort = await loadPersistedCohort(gwId);
  const cohortSize =
    rawCohortSize && Number.isInteger(Number.parseInt(rawCohortSize, 10))
      ? Number.parseInt(rawCohortSize, 10)
      : undefined;

  const t0 = Date.now();
  const snap = await computeAndPublishGwQuirks({
    gameweekId: gwId,
    cohort,
    cohortSize,
    force,
    onProgress: (msg) => console.log(`[gw-quirks-sync] ${msg}`),
  });

  const elapsedSec = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(`\n=== GW${snap.gameweekId} QUIRKS SUMMARY (${elapsedSec}s) ===`);
  if (snap.worstTeam) {
    const w = snap.worstTeam;
    console.log(
      `1. WORST TEAM (Top ${snap.cohortSize.toLocaleString("en-US")}, max hit -${snap.maxWorstTeamHitCost}): ${w.teamName} (${w.managerName}, ${w.countryName ?? "—"}) | ID=${w.managerId} | Net=${w.netGwPoints} (Gross=${w.gwPoints}, Hit=-${w.transferCost}) | Pre-GW=#${w.preGwRank?.toLocaleString("en-US")} -> Post-GW=#${w.overallRank?.toLocaleString("en-US")} | GW Rank=#${w.gwRank?.toLocaleString("en-US")} | Chip=${w.activeChip ?? "None"}`
    );
  }
  if (snap.highestBench) {
    const b = snap.highestBench;
    console.log(
      `2. HIGHEST BENCH (Top ${snap.cohortSize.toLocaleString("en-US")}, no BB): ${b.teamName} (${b.managerName}, ${b.countryName ?? "—"}) | ID=${b.managerId} | Bench=${b.pointsOnBench} pts | GW=${b.gwPoints} pts | Overall=#${b.overallRank?.toLocaleString("en-US")} | GW Rank=#${b.gwRank?.toLocaleString("en-US")}`
    );
  }
  if (snap.noTransfers) {
    const n = snap.noTransfers;
    console.log(
      `3. TOP NO-TRANSFERS & NO-CHIPS: ${n.teamName} (${n.managerName}, ${n.countryName ?? "—"}) | ID=${n.managerId} | Overall=#${n.overallRank?.toLocaleString("en-US")} | Total=${n.totalPoints} pts | GW=${n.gwPoints} pts | GW Rank=#${n.gwRank?.toLocaleString("en-US")} | Transfers=${n.totalSeasonTransfers} | Chips=${n.totalSeasonChips}`
    );
  }
}

main().catch((err) => {
  console.error("[gw-quirks-sync] FATAL:", err);
  process.exitCode = 1;
});
