import assert from "node:assert/strict";
import {
  buildCarryOverAutoFill,
  buildLastMatchAutoFill,
  buildPotentialStarters,
  computePlayerStartProbability,
  isPlayerHardUnavailable,
  remapSlotsToFormation,
} from "../src/lib/lineups-autofill";
import {
  getDefaultClubFormation,
  getRealFormationSpec,
  REAL_FORMATIONS,
} from "../src/lib/lineups-formations";
import { prisma } from "../src/lib/prisma";
import {
  getAdminLineupEditorData,
  getAdminLineupsBoard,
  loadEnrichedSquadsByTeam,
  queryPublicLineupsByGw,
  queryPublishedLineupsMapForGw,
} from "../src/server/services/lineups";

async function main() {
  console.log("1. Validating all 12 real football formations...");
  assert.equal(REAL_FORMATIONS.length, 12, "Expected 12 real formations");
  for (const spec of REAL_FORMATIONS) {
    assert.equal(
      spec.slots.length,
      11,
      `Formation ${spec.id} must have exactly 11 slots`
    );
    const shapeSum = spec.shape.reduce((a, b) => a + b, 0);
    assert.equal(shapeSum, 10, `Formation ${spec.id} outfield shape must sum to 10`);
    assert.equal(spec.slots[0]?.lineKind, "gk", `${spec.id} slot 0 must be GK`);
    const slotNums = new Set(spec.slots.map((s) => s.slot));
    assert.equal(slotNums.size, 11, `${spec.id} slot indices must be unique`);
    for (const s of spec.slots) {
      assert.ok(s.x > 0 && s.x < 1, `${spec.id} slot ${s.slot} x out of bounds`);
      assert.ok(s.y > 0 && s.y < 1, `${spec.id} slot ${s.slot} y out of bounds`);
      if (s.role.startsWith("R")) {
        assert.ok(
          s.x < 0.5,
          `${spec.id} ${s.role} must sit viewer-left (x < 0.5) when GK is at top, got ${s.x}`
        );
      } else if (s.role.startsWith("L")) {
        assert.ok(
          s.x > 0.5,
          `${spec.id} ${s.role} must sit viewer-right (x > 0.5) when GK is at top, got ${s.x}`
        );
      }
    }
  }
  console.log(`   OK — all ${REAL_FORMATIONS.length} formations verified.`);

  console.log("2. Testing live 2026/27 20-club Auto-Fill & Formation Remap...");
  const board = await getAdminLineupsBoard();
  assert.equal(board.clubs.length, 20, "Expected 20 Premier League clubs");
  assert.ok(board.gameweekId >= 1 && board.gameweekId <= 38);

  const squadsMap = await loadEnrichedSquadsByTeam(
    board.clubs.map((c) => c.team.id),
    board.gameweekId
  );

  for (const row of board.clubs) {
    const squad = squadsMap.get(row.team.id) ?? [];
    assert.ok(
      squad.length >= 11,
      `${row.team.shortName} must have >= 11 players in Neon DB`
    );

    const auto = buildLastMatchAutoFill({
      clubShortName: row.team.shortName,
      squad,
    });

    const assignedIds = Object.values(auto.slots);
    assert.equal(
      assignedIds.length,
      11,
      `${row.team.shortName} auto-fill must assign 11 slots`
    );
    assert.equal(
      new Set(assignedIds).size,
      11,
      `${row.team.shortName} auto-fill must assign 11 unique players`
    );

    const squadById = new Map(squad.map((p) => [p.id, p]));
    const gk = squadById.get(auto.slots[0]);
    assert.equal(
      gk?.positionId,
      1,
      `${row.team.shortName} slot 0 must be a GKP`
    );

    // Ensure no hard-unavailable player is picked if >= 11 fit players exist
    const fitCount = squad.filter((p) => !isPlayerHardUnavailable(p)).length;
    if (fitCount >= 11) {
      for (const pid of assignedIds) {
        const p = squadById.get(pid);
        assert.ok(
          p && !isPlayerHardUnavailable(p),
          `${row.team.shortName} picked unavailable player ${p?.webName} despite ${fitCount} fit teammates`
        );
      }
    }

    // Verify switching formations preserves all 11 players without loss
    const altFormation =
      auto.formation === "4-2-3-1" ? "3-4-2-1" : "4-2-3-1";
    const remapped = remapSlotsToFormation({
      currentSlots: auto.slots,
      nextFormation: altFormation,
      squad,
    });
    const remappedIds = Object.values(remapped);
    assert.equal(remappedIds.length, 11, `${row.team.shortName} remap lost players`);
    assert.equal(
      new Set(remappedIds).size,
      11,
      `${row.team.shortName} remap produced duplicate players`
    );
    assert.equal(
      remapped[0],
      auto.slots[0],
      `${row.team.shortName} remap must keep GK in slot 0`
    );
  }
  console.log("   OK — all 20 clubs auto-filled & remapped cleanly.");

  console.log("3. Testing Carry-Over Auto-Fill with simulated injury replacement...");
  const arsenal = board.clubs.find((c) => c.team.shortName === "ARS") ?? board.clubs[0];
  const arsSquad = squadsMap.get(arsenal.team.id) ?? [];
  const baseDraft = buildLastMatchAutoFill({
    clubShortName: arsenal.team.shortName,
    squad: arsSquad,
    formation: getDefaultClubFormation(arsenal.team.shortName),
  });
  const injuredTargetId = baseDraft.slots[5];
  const simulatedSquad = arsSquad.map((p) =>
    p.id === injuredTargetId ? { ...p, status: "i", chanceOfPlaying: 0 } : p
  );
  const carryOver = buildCarryOverAutoFill({
    clubShortName: arsenal.team.shortName,
    squad: simulatedSquad,
    previousLineup: {
      gameweekId: Math.max(1, board.gameweekId - 1),
      formation: baseDraft.formation,
      slots: baseDraft.slots,
    },
  });
  assert.equal(carryOver.source, "previous_gw");
  assert.equal(carryOver.formation, baseDraft.formation);
  assert.equal(carryOver.swaps.length, 1, "Expected 1 auto-replacement swap");
  assert.notEqual(
    carryOver.slots[5],
    injuredTargetId,
    "Injured player in slot 5 must be auto-replaced"
  );
  assert.equal(
    new Set(Object.values(carryOver.slots)).size,
    11,
    "Carry-over XI must remain 11 unique players"
  );
  console.log(
    `   OK — ${carryOver.swaps[0]?.replacedPlayerName} auto-replaced by ${carryOver.swaps[0]?.newPlayerName}.`
  );

  console.log("4. Verifying Public & Editor read queries...");
  const [publicData, fixturesMap, editorData, latestFinishedFixtures] =
    await Promise.all([
      queryPublicLineupsByGw(board.gameweekId),
      queryPublishedLineupsMapForGw(board.gameweekId),
      getAdminLineupEditorData(board.gameweekId, arsenal.team.id),
      prisma.fixture.findMany({
        where: {
          gameweekId: { lt: board.gameweekId, not: null },
          finished: true,
        },
        orderBy: [{ gameweekId: "desc" }, { kickoffTime: "desc" }, { id: "desc" }],
        select: {
          gameweekId: true,
          homeTeamId: true,
          awayTeamId: true,
        },
      }),
    ]);

  const expectedLastGwByTeam = new Map<number, number>();
  for (const fx of latestFinishedFixtures) {
    if (fx.gameweekId === null) continue;
    if (!expectedLastGwByTeam.has(fx.homeTeamId)) {
      expectedLastGwByTeam.set(fx.homeTeamId, fx.gameweekId);
    }
    if (!expectedLastGwByTeam.has(fx.awayTeamId)) {
      expectedLastGwByTeam.set(fx.awayTeamId, fx.gameweekId);
    }
  }

  assert.equal(publicData.clubs.length, 20);
  assert.ok(Array.isArray(publicData.matches));
  assert.ok(Array.isArray(publicData.clubLineups));
  for (const clubItem of publicData.clubLineups) {
    const expectedLastGw = expectedLastGwByTeam.get(clubItem.team.id) ?? null;
    if (expectedLastGw !== null) {
      assert.equal(
        clubItem.lastPlayedGwId,
        expectedLastGw,
        `${clubItem.team.shortName} lastPlayedGwId (${clubItem.lastPlayedGwId}) must match its latest finished fixture GW (${expectedLastGw})`
      );
    }
    assert.equal(
      clubItem.lineup.players.length,
      11,
      `${clubItem.team.shortName} published lineup must have 11 starters`
    );
    for (const assignment of clubItem.lineup.players) {
      assert.ok(
        typeof assignment.startProbability === "number" &&
          assignment.startProbability >= 10 &&
          assignment.startProbability <= 95,
        `${clubItem.team.shortName} starter ${assignment.player.webName} start % out of range`
      );
    }
    assert.ok(
      clubItem.potentialStarters.length <= 5,
      `${clubItem.team.shortName} potential starters should be capped at 5`
    );
  }
  const arsStarterSet = new Set(Object.values(baseDraft.slots));
  const arsPotential = buildPotentialStarters(arsSquad, arsStarterSet, 5);
  assert.ok(
    arsPotential.length > 0 &&
      arsPotential.every(
        (p) => !arsStarterSet.has(p.player.id) && p.startProbability >= 10 && p.startProbability <= 50
      ),
    "Potential starters should exclude starting XI and produce realistic 10..50% probabilities"
  );
  const sampleStarter = arsSquad.find((p) => p.id === baseDraft.slots[0]);
  if (sampleStarter) {
    const gkProb = computePlayerStartProbability(sampleStarter, true);
    assert.ok(gkProb >= 60 && gkProb <= 95, `Expected realistic GK start %, got ${gkProb}`);
  }
  assert.equal(typeof fixturesMap, "object");
  assert.equal(editorData.team.id, arsenal.team.id);
  assert.equal(
    Object.values(editorData.suggestedAutoFill.slots).length,
    11
  );
  assert.ok(getRealFormationSpec(editorData.suggestedAutoFill.formation).slots.length === 11);
  console.log(
    `   OK — GW${publicData.gameweekId} (${publicData.matches.length} fixtures, ${publicData.publishedTeamCount} published clubs).`
  );

  await prisma.$disconnect();
  console.log("\nAll lineups checks passed!");
}

main().catch(async (err) => {
  console.error("lineups:check FAILED:", err);
  await prisma.$disconnect();
  process.exit(1);
});
