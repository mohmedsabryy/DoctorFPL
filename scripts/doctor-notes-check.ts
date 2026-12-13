import assert from "node:assert/strict";
import { loadEnvFile } from "./load-env";

loadEnvFile(".env");

import {
  ALL_DOCTOR_NOTE_KINDS,
  buildAvailabilitySnapshot,
  computeGlobalPlayerNoteSignals,
  detectSuddenInjuryFlips,
  DOCTOR_NOTE_MAX_SCHEDULED_PER_GW,
  DOCTOR_NOTE_MIN_SPACING_MS,
  evaluateSquadSpecificNotes,
  formatDoctorNoteTelegram,
  pickBestDoctorNoteForUser,
  type DoctorNotePlayerInput,
} from "../src/lib/doctor-notes";
import { renderDoctorNoteCardBuffer } from "../src/server/services/doctor-note-card-image";

function makePlayer(
  overrides: Partial<DoctorNotePlayerInput> & { id: number; webName: string }
): DoctorNotePlayerInput {
  return {
    code: 201666,
    teamId: 1,
    teamCode: 4,
    teamShort: "NEW",
    positionId: 3,
    positionShort: "MID",
    nowCost: 64,
    form: 3.1,
    selectedByPercent: 14.5,
    status: "a",
    chanceOfPlaying: null,
    yellowCards: 1,
    redCards: 0,
    minutes: 900,
    starts: 10,
    teamFinishedFixtures: 15,
    nextFixture: { oppShort: "WHU", isHome: true, fdr: 2 },
    recentGws: [],
    ...overrides,
  };
}

async function main() {
  console.log("1. Testing all 9 Doctor Squad Note detectors...");

  const barnes = makePlayer({
    id: 101,
    webName: "Barnes",
    recentGws: [
      { gwId: 15, minutes: 85, points: 2, goals: 0, assists: 0, cleanSheet: false, goalsConceded: 1, xG: 0.12, xA: 0.04 },
      { gwId: 14, minutes: 78, points: 2, goals: 0, assists: 0, cleanSheet: false, goalsConceded: 2, xG: 0.10, xA: 0.05 },
      { gwId: 13, minutes: 88, points: 2, goals: 0, assists: 0, cleanSheet: false, goalsConceded: 1, xG: 0.09, xA: 0.02 },
    ],
  });

  const unluckyStar = makePlayer({
    id: 102,
    webName: "Mbeumo",
    recentGws: [
      { gwId: 15, minutes: 90, points: 2, goals: 0, assists: 0, cleanSheet: false, goalsConceded: 1, xG: 0.72, xA: 0.25 },
      { gwId: 14, minutes: 90, points: 2, goals: 0, assists: 0, cleanSheet: false, goalsConceded: 1, xG: 0.65, xA: 0.18 },
      { gwId: 13, minutes: 82, points: 2, goals: 0, assists: 0, cleanSheet: false, goalsConceded: 0, xG: 0.44, xA: 0.10 },
    ],
  });

  const rotatedStar = makePlayer({
    id: 103,
    webName: "Foden",
    starts: 9,
    recentGws: [
      { gwId: 15, minutes: 14, points: 1, goals: 0, assists: 0, cleanSheet: false, goalsConceded: 0, xG: 0.05, xA: 0 },
      { gwId: 14, minutes: 0, points: 0, goals: 0, assists: 0, cleanSheet: false, goalsConceded: 0, xG: 0, xA: 0 },
      { gwId: 13, minutes: 85, points: 6, goals: 1, assists: 0, cleanSheet: false, goalsConceded: 0, xG: 0.4, xA: 0.2 },
    ],
  });

  const leakyDef = makePlayer({
    id: 104,
    webName: "Pedro Porro",
    positionId: 2,
    positionShort: "DEF",
    recentGws: [
      { gwId: 15, minutes: 90, points: 1, goals: 0, assists: 0, cleanSheet: false, goalsConceded: 2, xG: 0.05, xA: 0.1 },
      { gwId: 14, minutes: 90, points: 1, goals: 0, assists: 0, cleanSheet: false, goalsConceded: 2, xG: 0.05, xA: 0.1 },
      { gwId: 13, minutes: 90, points: 2, goals: 0, assists: 0, cleanSheet: false, goalsConceded: 1, xG: 0.05, xA: 0.1 },
      { gwId: 12, minutes: 90, points: 1, goals: 0, assists: 0, cleanSheet: false, goalsConceded: 3, xG: 0.05, xA: 0.1 },
    ],
  });

  const hotStar = makePlayer({
    id: 105,
    webName: "Haaland",
    code: 223094,
    teamCode: 43,
    teamShort: "MCI",
    positionId: 4,
    positionShort: "FWD",
    nowCost: 150,
    nextFixture: { oppShort: "IPS", isHome: true, fdr: 2 },
    recentGws: [
      { gwId: 15, minutes: 90, points: 13, goals: 2, assists: 0, cleanSheet: false, goalsConceded: 0, xG: 1.4, xA: 0.1 },
      { gwId: 14, minutes: 90, points: 8, goals: 1, assists: 0, cleanSheet: false, goalsConceded: 0, xG: 0.9, xA: 0.1 },
      { gwId: 13, minutes: 84, points: 9, goals: 1, assists: 1, cleanSheet: false, goalsConceded: 0, xG: 0.8, xA: 0.3 },
    ],
  });

  const yellowRisk = makePlayer({
    id: 106,
    webName: "Gabriel",
    teamCode: 3,
    teamShort: "ARS",
    positionId: 2,
    positionShort: "DEF",
    yellowCards: 4,
    teamFinishedFixtures: 15,
    recentGws: [
      { gwId: 15, minutes: 90, points: 6, goals: 0, assists: 0, cleanSheet: true, goalsConceded: 0, xG: 0.1, xA: 0 },
    ],
  });

  const players = [barnes, unluckyStar, rotatedStar, leakyDef, hotStar, yellowRisk];
  const playersById = new Map(players.map((p) => [p.id, p]));
  const signals = computeGlobalPlayerNoteSignals(players, 15, 16);

  assert.ok(signals.get(101)?.some((c) => c.kind === "blank_streak"), "Detects blank_streak on Barnes");
  assert.ok(signals.get(102)?.some((c) => c.kind === "unlucky_xgi"), "Detects unlucky_xgi on Mbeumo");
  assert.ok(!signals.get(102)?.some((c) => c.kind === "blank_streak"), "Unlucky xGI excludes cold blank_streak");
  assert.ok(signals.get(103)?.some((c) => c.kind === "rotation_risk"), "Detects rotation_risk on Foden");
  assert.ok(signals.get(104)?.some((c) => c.kind === "cs_drought"), "Detects cs_drought on defender");
  assert.ok(signals.get(105)?.some((c) => c.kind === "hot_streak"), "Detects hot_streak on Haaland");
  assert.ok(signals.get(106)?.some((c) => c.kind === "yellow_tightrope"), "Detects 4/5 yellow_tightrope on Gabriel");

  // Sudden injury flip detection
  const prevSnap = buildAvailabilitySnapshot(players);
  const injuredBarnes = { ...barnes, status: "d", chanceOfPlaying: 25 };
  const flips = detectSuddenInjuryFlips(prevSnap, [injuredBarnes], 15, 16);
  assert.equal(flips.has(101), true, "Detects sudden_injury flip from 100% fit -> 25% doubtful");

  // Squad-level notes (bench_regret + five_ft_cap)
  const squadNotes = evaluateSquadSpecificNotes({
    benchPicks: [
      { playerId: 105, points: 10 },
      { playerId: 106, points: 6 },
    ],
    activeChip: null,
    freeTransfers: 5,
    playersById,
    lastFinishedGwId: 15,
    nextGwId: 16,
  });
  assert.ok(squadNotes.some((n) => n.kind === "bench_regret"), "Detects bench_regret >= 12 pts");
  assert.ok(squadNotes.some((n) => n.kind === "five_ft_cap"), "Detects five_ft_cap at 5 FT");

  console.log("2. Testing anti-spam pacing (22h spacing + max 2/GW + no duplicates)...");
  const nowMs = Date.now();
  const firstPick = pickBestDoctorNoteForUser({
    window: "post_gw",
    gwId: 15,
    starterIds: new Set([101, 102, 103, 104, 105, 106]),
    benchIds: new Set(),
    globalSignalsByPlayer: signals,
    squadNotes,
    sentHistory: [],
    nowMs,
  });
  assert.ok(firstPick !== null, "Picks #1 highest-impact note in post_gw window");

  // Blocked inside 22h spacing window
  const tooSoonPick = pickBestDoctorNoteForUser({
    window: "pre_deadline",
    gwId: 15,
    starterIds: new Set([101, 102, 103, 104, 105, 106]),
    benchIds: new Set(),
    globalSignalsByPlayer: signals,
    squadNotes,
    sentHistory: [
      {
        gwId: 15,
        kind: firstPick.kind,
        playerId: firstPick.playerId,
        sentAtMs: nowMs - 6 * 3600 * 1000,
      },
    ],
    nowMs,
  });
  assert.equal(tooSoonPick, null, "Respects 22h minimum spacing between scheduled notes");

  // Allowed after 24h in pre_deadline window (picks five_ft_cap!)
  const secondPick = pickBestDoctorNoteForUser({
    window: "pre_deadline",
    gwId: 15,
    starterIds: new Set([101, 102, 103, 104, 105, 106]),
    benchIds: new Set(),
    globalSignalsByPlayer: signals,
    squadNotes,
    sentHistory: [
      {
        gwId: 15,
        kind: firstPick.kind,
        playerId: firstPick.playerId,
        sentAtMs: nowMs - (DOCTOR_NOTE_MIN_SPACING_MS + 3600 * 1000),
      },
    ],
    nowMs,
  });
  assert.equal(secondPick?.kind, "five_ft_cap", "Picks 5 FT Cap Warning in pre_deadline window");

  // Blocked once max 2 scheduled notes reached for the GW
  const thirdPick = pickBestDoctorNoteForUser({
    window: "pre_deadline",
    gwId: 15,
    starterIds: new Set([101, 102, 103, 104, 105, 106]),
    benchIds: new Set(),
    globalSignalsByPlayer: signals,
    squadNotes,
    sentHistory: [
      { gwId: 15, kind: "blank_streak", playerId: 101, sentAtMs: nowMs - 72 * 3600 * 1000 },
      { gwId: 15, kind: "five_ft_cap", playerId: null, sentAtMs: nowMs - 30 * 3600 * 1000 },
    ],
    nowMs,
  });
  assert.equal(
    thirdPick,
    null,
    `Blocks scheduled note once cap (${DOCTOR_NOTE_MAX_SCHEDULED_PER_GW}/GW) is reached`
  );

  // Urgent sudden_injury STILL breaks through cap cleanly!
  const urgentSignals = new Map([[101, [flips.get(101)!]]]);
  const urgentPick = pickBestDoctorNoteForUser({
    window: "urgent_injury",
    gwId: 15,
    starterIds: new Set([101]),
    benchIds: new Set(),
    globalSignalsByPlayer: urgentSignals,
    squadNotes: [],
    sentHistory: [
      { gwId: 15, kind: "blank_streak", playerId: 101, sentAtMs: nowMs - 2 * 3600 * 1000 },
      { gwId: 15, kind: "five_ft_cap", playerId: null, sentAtMs: nowMs - 1 * 3600 * 1000 },
    ],
    nowMs,
  });
  assert.equal(urgentPick?.kind, "sudden_injury", "Urgent sudden_injury bypasses scheduled cap");

  console.log("3. Testing exact founder-voice AR & EN captions + rendering PNG cards...");
  const barnesNote = signals.get(101)![0]!;
  const barnesAr = formatDoctorNoteTelegram({ locale: "ar", note: barnesNote });
  assert.ok(barnesAr.html.includes("يستمر في الخذلان😬‼️"), "Blank streak uses founder's exact headline");
  assert.ok(barnesAr.html.includes("للجولة الثالثة تواليًا🤷‍♂️❌️"), "Blank streak uses exact Arabic ordinal");
  assert.ok(barnesAr.html.includes("هل حان وقت بيع اللاعب..؟🤔"), "Blank streak uses exact closing question");

  const fiveFtNote = squadNotes.find((n) => n.kind === "five_ft_cap")!;
  const fiveFtAr = formatDoctorNoteTelegram({ locale: "ar", note: fiveFtNote });
  assert.ok(fiveFtAr.html.includes("5 تبديلات مجانية"), "5 FT note warns about burning a FT");

  const [barnesPng, fiveFtPng, hotEnPng] = await Promise.all([
    renderDoctorNoteCardBuffer(barnesAr.card),
    renderDoctorNoteCardBuffer(fiveFtAr.card),
    renderDoctorNoteCardBuffer(
      formatDoctorNoteTelegram({ locale: "en", note: signals.get(105)![0]! }).card
    ),
  ]);

  assert.equal(barnesPng[0], 0x89, "Barnes Player Note PNG magic byte");
  assert.ok(barnesPng.byteLength > 20_000, "Barnes PNG non-trivial size");
  assert.equal(fiveFtPng[0], 0x89, "5 FT Squad Note PNG magic byte");
  assert.ok(fiveFtPng.byteLength > 15_000, "5 FT PNG non-trivial size");
  assert.equal(hotEnPng[0], 0x89, "EN Hot Streak PNG magic byte");
  assert.ok(hotEnPng.byteLength > 20_000, "EN Hot Streak PNG non-trivial size");

  assert.equal(ALL_DOCTOR_NOTE_KINDS.length, 9, "All 9 requested Doctor Note kinds registered");

  console.log(
    `\n✅ doctor-notes-check passed all assertions! (Barnes PNG: ${barnesPng.byteLength}B, 5FT PNG: ${fiveFtPng.byteLength}B, EN Hot PNG: ${hotEnPng.byteLength}B)`
  );
  console.log("\n--- Sample Barnes AR Caption ---\n" + barnesAr.html);
}

main().catch((err) => {
  console.error("doctor-notes-check FAILED:", err);
  process.exit(1);
});
