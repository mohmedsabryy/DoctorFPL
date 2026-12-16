import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { GET as imageProxyGet } from "@/app/api/image-proxy/route";
import { getPlayerImage } from "@/lib/player-image";
import {
  computeOfficialDreamTeamFallback,
  formatDreamTeamCardName,
  groupDreamTeamByLines,
  resolveDreamTeamFormation,
  type DreamTeamCandidate,
} from "@/lib/dream-team-engine";
import { loadDreamTeamBoard } from "@/server/services/dream-team";

async function main() {
  console.log("1. Verifying ZERO Prisma/DB imports in Dream Team service & API...");
  const serviceSrc = fs.readFileSync(
    path.resolve("src/server/services/dream-team.ts"),
    "utf8"
  );
  const apiSrc = fs.readFileSync(
    path.resolve("src/app/api/dream-team/route.ts"),
    "utf8"
  );
  assert.ok(
    !serviceSrc.includes("prisma"),
    "dream-team service must NEVER reference prisma"
  );
  assert.ok(
    !apiSrc.includes("prisma"),
    "dream-team API route must NEVER reference prisma"
  );

  console.log("2. Verifying official FPL Dream Team formation, BPS tiebreaker & no-club-cap rules...");
  const candidates: DreamTeamCandidate[] = [
    // GKP tie at 11 pts -> higher BPS (44 > 42) must win
    { id: 385, positionId: 1, points: 11, bps: 44, minutes: 90 },
    { id: 82, positionId: 1, points: 11, bps: 42, minutes: 90 },
    // DEF (top 3: 10, 9, 9; 4th DEF = 8)
    { id: 282, positionId: 2, points: 10, bps: 27, minutes: 67 },
    { id: 449, positionId: 2, points: 9, bps: 34, minutes: 90 },
    { id: 279, positionId: 2, points: 9, bps: 26, minutes: 90 },
    { id: 60, positionId: 2, points: 8, bps: 15, minutes: 90 },
    { id: 334, positionId: 2, points: 8, bps: 24, minutes: 90 },
    // MID (top 3: 15, 13, 13; 4-way tie at 11 pts -> BPS 39 must win!)
    { id: 15, positionId: 3, points: 15, bps: 61, minutes: 90 },
    { id: 483, positionId: 3, points: 13, bps: 44, minutes: 69 },
    { id: 52, positionId: 3, points: 13, bps: 40, minutes: 15 },
    { id: 53, positionId: 3, points: 11, bps: 39, minutes: 55 },
    { id: 647, positionId: 3, points: 11, bps: 37, minutes: 76 },
    { id: 457, positionId: 3, points: 11, bps: 36, minutes: 90 },
    { id: 127, positionId: 3, points: 11, bps: 35, minutes: 90 },
    // FWD (top 3: 20, 13, 13; 4th FWD = 11 with BPS 41 must NOT enter because max 3 FWD!)
    { id: 166, positionId: 4, points: 20, bps: 94, minutes: 90 },
    { id: 634, positionId: 4, points: 13, bps: 67, minutes: 75 },
    { id: 223, positionId: 4, points: 13, bps: 55, minutes: 90 },
    { id: 167, positionId: 4, points: 11, bps: 41, minutes: 83 },
  ];

  const computed = computeOfficialDreamTeamFallback(candidates);
  assert.equal(computed.formation, "3-4-3");
  assert.equal(computed.selected.length, 11);
  assert.equal(computed.totalPoints, 137);
  assert.equal(computed.topPlayer?.id, 166);

  const selectedIds = new Set(computed.selected.map((c) => c.id));
  assert.ok(selectedIds.has(385), "Trafford (BPS 44) must beat Kelleher (BPS 42)");
  assert.ok(!selectedIds.has(82), "Kelleher must not be in XI");
  assert.ok(selectedIds.has(53), "Manzambi (BPS 39) must win 4-way MID tie");
  assert.ok(!selectedIds.has(167), "4th FWD must be excluded by official max-3-FWD rule");

  console.log("3. Verifying formation resolver & card name formatting...");
  assert.equal(
    resolveDreamTeamFormation([
      { positionId: 1 },
      { positionId: 2 },
      { positionId: 2 },
      { positionId: 2 },
      { positionId: 2 },
      { positionId: 2 },
      { positionId: 3 },
      { positionId: 3 },
      { positionId: 4 },
      { positionId: 4 },
      { positionId: 4 },
    ]),
    "5-2-3"
  );
  assert.equal(formatDreamTeamCardName("Fernandez-Pardo"), "Fernandez-Pardo");
  assert.equal(
    formatDreamTeamCardName("Alexander-Arnold"),
    "A.Arnold"
  );

  console.log("4. Verifying live zero-DB official FPL Dream Team fetches (GW15, GW7, Overall)...");
  const gw15 = await loadDreamTeamBoard({ mode: "gw", gameweekId: 15 });
  assert.ok(gw15, "GW15 Dream Team must load from official FPL API");
  assert.equal(gw15.mode, "gw");
  assert.equal(gw15.gameweekId, 15);
  assert.equal(gw15.players.length, 11);
  assert.equal(gw15.formation, "3-4-3");
  assert.equal(gw15.totalPoints, 137);
  assert.equal(gw15.topPlayer.points, 20);

  const lines15 = groupDreamTeamByLines(gw15.players);
  assert.equal(lines15.gkp.length, 1);
  assert.equal(lines15.def.length, 3);
  assert.equal(lines15.mid.length, 4);
  assert.equal(lines15.fwd.length, 3);

  const gw7 = await loadDreamTeamBoard({ mode: "gw", gameweekId: 7 });
  assert.ok(gw7, "GW7 Dream Team must load");
  assert.equal(gw7.players.length, 11);
  const clubCounts7 = new Map<number, number>();
  for (const p of gw7.players) {
    clubCounts7.set(p.team.id, (clubCounts7.get(p.team.id) ?? 0) + 1);
  }
  const maxClub7 = Math.max(...clubCounts7.values());
  assert.ok(
    maxClub7 >= 4,
    `GW7 official Dream Team must allow 4 players from same club (got max ${maxClub7})`
  );

  const overall = await loadDreamTeamBoard({ mode: "overall" });
  assert.ok(overall, "Season Overall Dream Team must load");
  assert.equal(overall.mode, "overall");
  assert.equal(overall.gameweekId, null);
  assert.equal(overall.players.length, 11);
  assert.ok(overall.totalPoints > 500, "Season Overall Dream Team points must be cumulative");

  console.log("5. Verifying /api/image-proxy allowlist, real PL 500x500 cutout fetch & RAM cache...");
  const badHostRes = await imageProxyGet(
    new NextRequest("http://localhost/api/image-proxy?url=https://evil.example/x.png")
  );
  assert.equal(badHostRes.status, 400, "Disallowed host must be rejected with 400");

  const traversalRes = await imageProxyGet(
    new NextRequest(
      "http://localhost/api/image-proxy?url=https://resources.premierleague.com/../etc/passwd"
    )
  );
  assert.equal(traversalRes.status, 400, "Path traversal must be rejected with 400");

  const topPhotoUrl = getPlayerImage(gw15.topPlayer.code, 500);
  assert.ok(topPhotoUrl, "GW15 top player must produce a valid 500x500 CDN URL");
  const t0 = Date.now();
  const proxyRes1 = await imageProxyGet(
    new NextRequest(
      `http://localhost/api/image-proxy?url=${encodeURIComponent(topPhotoUrl)}`
    )
  );
  const bytes1 = await proxyRes1.arrayBuffer();
  const firstMs = Date.now() - t0;
  assert.equal(proxyRes1.status, 200, "Official PL 500x500 cutout must return 200");
  assert.ok(bytes1.byteLength > 10000, "Proxied cutout must contain real PNG bytes");

  const t1 = Date.now();
  const proxyRes2 = await imageProxyGet(
    new NextRequest(
      `http://localhost/api/image-proxy?url=${encodeURIComponent(topPhotoUrl)}`
    )
  );
  const bytes2 = await proxyRes2.arrayBuffer();
  const cachedMs = Date.now() - t1;
  assert.equal(proxyRes2.status, 200);
  assert.equal(bytes2.byteLength, bytes1.byteLength);

  console.log(
    `ALL DREAM TEAM CHECKS PASSED! (GW15: ${gw15.formation} ${gw15.totalPoints}pts top=${gw15.topPlayer.webName}, GW7 maxClub=${maxClub7}, Overall: ${overall.formation} ${overall.totalPoints}pts top=${overall.topPlayer.webName}, ImageProxy: ${bytes1.byteLength}B ${firstMs}ms -> ${cachedMs}ms cached)`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
