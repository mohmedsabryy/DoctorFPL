#!/usr/bin/env tsx
/**
 * Doctor Studio automated verification suite:
 * 1. Verifies all 40 official 2026/27 3D Premier League kit PNGs exist locally.
 * 2. Mathematically verifies `computePlayerCardLayout` produces strictly
 *    in-bounds, collision-free cards across every (format x count x options)
 *    combination without touching title or watermark zones.
 * 3. Verifies every club token key exists in `src/app/globals.css`.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  computeCompareLayout,
  computeCompareStatRows,
} from "../src/lib/studio-compare-layout";
import { computeFormLayout } from "../src/lib/studio-form-layout";
import {
  buildPlayerFormColumns,
  clampPhotoPan,
  clampPhotoZoom,
  computeFormBarRatio,
  computeFormScaleMax,
  FORM_FORMATS,
  FORM_PAST_GW_OPTIONS,
  formatFormEndMetric,
} from "../src/lib/studio-form-types";
import {
  buildAlignedCompareFixtures,
  COMPARE_DEFAULT_OUTFIELD_STATS,
  COMPARE_FIXTURES_OPTIONS,
  COMPARE_FORMATS,
} from "../src/lib/studio-compare-types";
import { getDictionary } from "../src/i18n/dictionaries";
import {
  computeFixturePillMetrics,
  computePlayerCardLayout,
  formatCompactFixturePill,
} from "../src/lib/studio-layout";
import { PL_2026_MANAGERS_BY_CLUB } from "../src/lib/studio-managers";
import {
  computeTeamRevealLayout,
  pitchSpanAtY,
} from "../src/lib/studio-team-layout";
import {
  applyTeamCaptainBadge,
  findLegalAutoSlotForPlayer,
  getAllowedPositionsForSlot,
  validatePlacementIntoSlot,
  validateSlotSwap,
} from "../src/lib/studio-team-rules";
import {
  buildEmptyFormationSlots,
  remapSlotsToFormation,
  TEAM_REVEAL_FORMATIONS,
  TEAM_REVEAL_FORMATS,
} from "../src/lib/studio-team-types";
import { tokenWithAlpha } from "../src/lib/studio-tokens";
import {
  resolveEffectiveAvailability,
  STUDIO_BACKGROUND_PRESETS,
  STUDIO_CANVAS_FORMATS,
  STUDIO_CLUB_TOKEN_KEYS,
  type StudioCanvasFormat,
  type StudioCardSlot,
  type StudioPlayerItem,
} from "../src/lib/studio-types";

const ROOT = path.resolve(__dirname, "..");

function checkLocalKits() {
  const kitsDir = path.join(ROOT, "public", "images", "kits");
  assert.ok(fs.existsSync(kitsDir), "public/images/kits directory must exist");
  const files = fs.readdirSync(kitsDir).filter((f) => f.endsWith(".png"));
  assert.ok(
    files.length >= 40,
    `Expected at least 40 3D kit PNGs (20 outfield + 20 GK), found ${files.length}`
  );
  for (const file of files) {
    const stat = fs.statSync(path.join(kitsDir, file));
    assert.ok(stat.size > 5000, `Kit PNG ${file} looks unexpectedly small (${stat.size} bytes)`);
  }
  console.log(`✓ Local 3D kits verified: ${files.length} PNG assets in public/images/kits/`);
}

function checkClubTokensInCss() {
  const css = fs.readFileSync(path.join(ROOT, "src", "app", "globals.css"), "utf8");
  for (const [club, token] of Object.entries(STUDIO_CLUB_TOKEN_KEYS)) {
    assert.ok(
      css.includes(`${token}:`),
      `Missing club color token ${token} for ${club} in src/app/globals.css`
    );
  }
  console.log(
    `✓ Club identity tokens verified: ${Object.keys(STUDIO_CLUB_TOKEN_KEYS).length} clubs defined in globals.css`
  );
}

function checkManagersCatalog() {
  const entries = Object.values(PL_2026_MANAGERS_BY_CLUB);
  assert.equal(
    entries.length,
    20,
    `Expected 20 Premier League managers in PL_2026_MANAGERS_BY_CLUB, found ${entries.length}`
  );
  let portraitCount = 0;
  for (const m of entries) {
    assert.ok(m.displayName.trim().length > 0, `Missing displayName for ${m.clubShort}`);
    assert.ok(m.nameAr.trim().length > 0, `Missing nameAr for ${m.clubShort}`);
    if (m.imageSrc) {
      const relative = m.imageSrc.replace(/^\//, "");
      const absPath = path.join(ROOT, "public", relative);
      assert.ok(fs.existsSync(absPath), `Manager portrait missing on disk: ${absPath}`);
      const stat = fs.statSync(absPath);
      assert.ok(stat.size > 2000, `Manager portrait ${relative} looks unexpectedly small (${stat.size} bytes)`);
      portraitCount += 1;
    }
  }
  assert.ok(
    portraitCount >= 18,
    `Expected at least 18 local manager portrait WebPs, found ${portraitCount}`
  );
  console.log(
    `✓ Premier League managers catalog verified: ${entries.length} clubs (${portraitCount} local WebP cutouts + ${entries.length - portraitCount} crest/kit fallback)`
  );
}

function checkUppercaseFixtures() {
  assert.equal(
    formatCompactFixturePill({
      gameweekId: 16,
      opponentShortName: "hul",
      isHome: false,
      difficulty: 2,
    }),
    "HUL (A)"
  );
  assert.equal(
    formatCompactFixturePill({
      gameweekId: 17,
      opponentShortName: "ips",
      isHome: true,
      difficulty: 2,
    }),
    "IPS (H)"
  );

  // Verify 5-GW wide labels fit comfortably without collapsing on 1-card and 5-card widths
  const oneCard5Gw = computeFixturePillMetrics({
    cardWidth: 530,
    fixturesHeight: 88,
    fixturesCount: 5,
    hasGwLabel: false,
    rawLabel: "MUN (H)",
  });
  assert.equal(oneCard5Gw.displayLabel, "MUN (H)");
  assert.ok(oneCard5Gw.matchFontSize >= 20 && oneCard5Gw.matchFontSize <= 26);

  const fiveCard5Gw = computeFixturePillMetrics({
    cardWidth: 300,
    fixturesHeight: 65,
    fixturesCount: 5,
    hasGwLabel: true,
    rawLabel: "BOU (A)",
  });
  assert.equal(fiveCard5Gw.displayLabel, "BOU(A)");
  assert.ok(fiveCard5Gw.matchFontSize >= 10);

  // Verify yellow (doubtful) & red (injured) availability flag resolver (auto + manual overrides)
  const dummySlot: StudioCardSlot = {
    uid: "slot_test",
    entityKind: "player",
    entityId: 1,
    captainBadge: "none",
    managerBadge: "none",
  };
  const doubtfulPlayer = { status: "d", chanceOfPlaying: 75 } as StudioPlayerItem;
  const injuredPlayer = { status: "i", chanceOfPlaying: 0 } as StudioPlayerItem;
  const fitPlayer = { status: "a", chanceOfPlaying: 100 } as StudioPlayerItem;

  assert.equal(resolveEffectiveAvailability(dummySlot, doubtfulPlayer, true), "doubtful");
  assert.equal(resolveEffectiveAvailability(dummySlot, injuredPlayer, true), "injured");
  assert.equal(resolveEffectiveAvailability(dummySlot, fitPlayer, true), "none");
  assert.equal(resolveEffectiveAvailability(dummySlot, injuredPlayer, false), "none");
  assert.equal(
    resolveEffectiveAvailability({ ...dummySlot, availabilityFlag: "doubtful" }, fitPlayer, false),
    "doubtful"
  );
  assert.equal(
    resolveEffectiveAvailability({ ...dummySlot, availabilityFlag: "injured" }, fitPlayer, false),
    "injured"
  );
  assert.equal(
    resolveEffectiveAvailability({ ...dummySlot, availabilityFlag: "none" }, injuredPlayer, true),
    "none"
  );

  console.log(
    "✓ Fixtures strip ALL-UPPERCASE + 5-GW pill sizing & Yellow/Red availability flag resolver verified"
  );
}

function checkLayoutGeometry() {
  const formats = Object.keys(STUDIO_CANVAS_FORMATS) as StudioCanvasFormat[];
  let checked = 0;

  for (const format of formats) {
    for (const cardCount of [1, 2, 3, 4, 5]) {
      for (const hasTitle of [false, true]) {
        for (const hasLine2 of [false, true]) {
          for (const hasFixtures of [false, true]) {
            for (const showFixtureGw of [false, true]) {
              for (const cardScale of [0.85, 1, 1.15]) {
                const res = computePlayerCardLayout({
                  format,
                  cardCount,
                  hasTitle,
                  hasLine2,
                  hasFixtures,
                  showFixtureGw,
                  cardScale,
                });

                assert.equal(res.cards.length, cardCount);
                const watermarkTop = res.canvasHeight - res.watermarkHeight;
                const titleBottom = res.titleArea
                  ? res.titleArea.y + res.titleArea.height
                  : 0;

                for (let i = 0; i < res.cards.length; i++) {
                  const a = res.cards[i];
                  assert.ok(a.x >= 0, `${format}/${cardCount} card ${i} x < 0`);
                  assert.ok(
                    a.x + a.width <= res.canvasWidth,
                    `${format}/${cardCount} card ${i} overflows right edge`
                  );
                  assert.ok(
                    a.y >= titleBottom,
                    `${format}/${cardCount} card ${i} overlaps title`
                  );
                  assert.ok(
                    a.y + a.height <= watermarkTop,
                    `${format}/${cardCount} card ${i} overlaps watermark`
                  );
                  assert.ok(a.photoHeight >= 80, `${format}/${cardCount} photoHeight too small`);

                  // Verify pairwise non-overlap
                  for (let j = i + 1; j < res.cards.length; j++) {
                    const b = res.cards[j];
                    const overlaps =
                      a.x < b.x + b.width &&
                      a.x + a.width > b.x &&
                      a.y < b.y + b.height &&
                      a.y + a.height > b.y;
                    assert.ok(
                      !overlaps,
                      `Card collision in ${format}/${cardCount} between card ${i} and ${j}`
                    );
                  }
                }

                checked += 1;
              }
            }
          }
        }
      }
    }
  }

  console.log(`✓ Layout geometry verified across ${checked} format/count/scale/gw permutations (0 collisions)`);
}

function checkTokenAlphaHelper() {
  assert.equal(tokenWithAlpha("#fff", 0.2), "rgba(255,255,255,0.2)");
  assert.equal(tokenWithAlpha("#0C1E44", 0.5), "rgba(12,30,68,0.5)");
  assert.equal(tokenWithAlpha("rgb(255, 255, 255)", 0.18), "rgba(255,255,255,0.18)");
  assert.ok(
    STUDIO_BACKGROUND_PRESETS.length >= 30,
    `Expected >= 30 studio background presets, found ${STUDIO_BACKGROUND_PRESETS.length}`
  );
  console.log(
    `✓ Token alpha helper (3-hex/6-hex/rgb) & ${STUDIO_BACKGROUND_PRESETS.length} background presets verified`
  );
}

function checkTeamRevealGeometry() {
  let checked = 0;

  for (const format of TEAM_REVEAL_FORMATS) {
    for (const formation of TEAM_REVEAL_FORMATIONS) {
      for (const showBench of [true, false]) {
        for (const hasHeader of [true, false]) {
          for (const hasSubline of [true, false]) {
            const layout = computeTeamRevealLayout({
              format,
              formation,
              showBench,
              hasHeader,
              hasSubline,
            });

            assert.equal(
              layout.starterCards.length,
              11,
              `${format}/${formation}: expected 11 starter cards`
            );
            assert.equal(
              layout.benchCards.length,
              showBench ? 4 : 0,
              `${format}/${formation}: unexpected bench card count`
            );

            // Goal & fixed LED ad boards must sit strictly below optional header & in bounds
            const headerBottom = layout.headerRect
              ? layout.headerRect.y + layout.headerRect.height
              : 0;
            assert.ok(
              layout.pitch.goal.y >= headerBottom,
              `${format}/${formation}: goal overlaps header`
            );
            assert.ok(
              layout.pitch.adLeft.x >= 0 &&
                layout.pitch.adLeft.x + layout.pitch.adLeft.width <= layout.pitch.goal.x,
              `${format}/${formation}: left LED board collides with goal`
            );
            assert.ok(
              layout.pitch.adRight.x >= layout.pitch.goal.x + layout.pitch.goal.width &&
                layout.pitch.adRight.x + layout.pitch.adRight.width <= layout.canvasWidth,
              `${format}/${formation}: right LED board overflows or collides`
            );

            // Verify every card is inside canvas bounds, below goal-line, and collision-free
            const allCards = [...layout.starterCards, ...layout.benchCards];
            for (let i = 0; i < allCards.length; i++) {
              const a = allCards[i];
              assert.ok(a.x >= 0, `${format}/${formation} card ${a.uid} x < 0`);
              assert.ok(
                a.x + a.width <= layout.canvasWidth,
                `${format}/${formation} card ${a.uid} overflows right`
              );
              assert.ok(
                a.y >= layout.pitch.topY,
                `${format}/${formation} card ${a.uid} overlaps goal-line`
              );
              assert.ok(
                a.y + a.height <= layout.pitch.bottomY,
                `${format}/${formation} card ${a.uid} overflows pitch bottom`
              );
              assert.ok(
                a.photoHeight >= 54,
                `${format}/${formation} card ${a.uid} photoHeight too small (${a.photoHeight})`
              );

              // Every starter card must stay strictly inside the angled 3D trapezoid touchlines
              if (!a.uid.startsWith("bench_")) {
                const spanAtTop = pitchSpanAtY(layout.pitch, a.y);
                assert.ok(
                  a.x >= spanAtTop.leftX + 12,
                  `${format}/${formation} card ${a.uid} overhangs left touchline (${a.x} < ${spanAtTop.leftX + 12})`
                );
                assert.ok(
                  a.x + a.width <= spanAtTop.rightX - 12,
                  `${format}/${formation} card ${a.uid} overhangs right touchline (${a.x + a.width} > ${spanAtTop.rightX - 12})`
                );
              }

              for (let j = i + 1; j < allCards.length; j++) {
                const b = allCards[j];
                const overlaps =
                  a.x < b.x + b.width &&
                  a.x + a.width > b.x &&
                  a.y < b.y + b.height &&
                  a.y + a.height > b.y;
                assert.ok(
                  !overlaps,
                  `Team Reveal collision in ${format}/${formation} (${showBench ? "15" : "11"}) between ${a.uid} and ${b.uid}`
                );
              }
            }

            checked += 1;
          }
        }
      }
    }
  }

  // Verify lossless formation remapping preserves all 15 placed players across formation switches
  const seed = buildEmptyFormationSlots("3-4-3");
  const mockPlayers = new Map<number, StudioPlayerItem>();
  seed.forEach((slot, idx) => {
    const id = idx + 1;
    slot.playerId = id;
    if (slot.uid === "fwd_0") slot.captainBadge = "C";
    mockPlayers.set(id, { positionId: slot.expectedPos } as StudioPlayerItem);
  });

  const remapped = remapSlotsToFormation(seed, "5-3-2", mockPlayers);
  const preservedIds = new Set(remapped.map((s) => s.playerId).filter(Boolean));
  assert.equal(preservedIds.size, 15, "Formation switch must losslessly preserve all 15 players");
  assert.equal(
    remapped.filter((s) => s.zone === "bench" && s.captainBadge !== "none").length,
    0,
    "Bench slots must never retain captaincy badge after formation switch"
  );

  console.log(
    `✓ Team Reveal geometry & lossless formation engine verified across ${checked} permutations (0 collisions)`
  );
}

function checkTeamRevealOfficialFplRules() {
  const makePlayer = (
    id: number,
    positionId: 1 | 2 | 3 | 4,
    teamId: number,
    shortName: string
  ): StudioPlayerItem =>
    ({
      id,
      positionId,
      team: { id: teamId, shortName, code: teamId, name: shortName, nameAr: null, shortNameAr: null },
      webName: `P${id}`,
      nowCost: 50,
    }) as StudioPlayerItem;

  const players: StudioPlayerItem[] = [
    // 3 Brighton players + 4th Brighton candidate
    makePlayer(1, 1, 5, "BHA"),
    makePlayer(2, 2, 5, "BHA"),
    makePlayer(3, 3, 5, "BHA"),
    makePlayer(4, 2, 5, "BHA"), // 4th Brighton (must be blocked!)
    makePlayer(5, 2, 5, "BHA"), // replacement Brighton DEF (must be allowed when replacing #2!)
    // Other clubs
    makePlayer(10, 1, 1, "ARS"),
    makePlayer(11, 1, 7, "NEW"), // 3rd GK from distinct club (must be blocked by 2/2 GK quota!)
    makePlayer(20, 2, 1, "ARS"),
    makePlayer(21, 2, 2, "MCI"),
    makePlayer(22, 2, 3, "LIV"),
    makePlayer(23, 2, 4, "CHE"),
    makePlayer(24, 2, 6, "TOT"), // 6th DEF (must be blocked!)
    makePlayer(30, 3, 1, "ARS"),
    makePlayer(31, 3, 2, "MCI"),
    makePlayer(32, 3, 3, "LIV"),
    makePlayer(33, 3, 4, "CHE"),
    makePlayer(34, 3, 6, "TOT"), // 6th MID (must be blocked!)
    makePlayer(40, 4, 2, "MCI"),
    makePlayer(41, 4, 3, "LIV"), // e.g. Isak (FWD)
    makePlayer(42, 4, 4, "CHE"),
    makePlayer(43, 4, 6, "TOT"), // 4th FWD (must be blocked!)
  ];
  const map = new Map(players.map((p) => [p.id, p]));

  const slots = buildEmptyFormationSlots("3-4-3");
  const place = (uid: string, id: number) => {
    const s = slots.find((sl) => sl.uid === uid);
    assert.ok(s);
    s.playerId = id;
  };

  // Fill a legal 15-man 3-4-3 squad (including 3 Brighton players: #1 GKP, #2 DEF, #3 MID)
  place("gkp_0", 1);
  place("def_0", 2);
  place("def_1", 20);
  place("def_2", 21);
  place("mid_0", 3);
  place("mid_1", 30);
  place("mid_2", 31);
  place("mid_3", 32);
  place("fwd_0", 40);
  place("fwd_1", 41);
  place("fwd_2", 42);
  place("bench_0", 10);
  place("bench_1", 33);
  place("bench_2", 22);
  place("bench_3", 23);

  // 1. Block placing Forward (#41 Isak) into MID slot
  const fwdIntoMid = validatePlacementIntoSlot({
    slots: buildEmptyFormationSlots("3-4-3"),
    targetUid: "mid_3",
    player: map.get(41)!,
    formation: "3-4-3",
    showBench: true,
    playerMap: map,
  });
  assert.equal(fwdIntoMid.ok, false);
  if (!fwdIntoMid.ok) assert.equal(fwdIntoMid.violation.code, "wrong_position");

  // 2. Block placing Goalkeeper (#11 Trafford) into outfield bench slot `bench_1`
  const gkIntoOutfieldBench = validatePlacementIntoSlot({
    slots: buildEmptyFormationSlots("3-4-3"),
    targetUid: "bench_1",
    player: map.get(11)!,
    formation: "3-4-3",
    showBench: true,
    playerMap: map,
  });
  assert.equal(gkIntoOutfieldBench.ok, false);
  if (!gkIntoOutfieldBench.ok) {
    assert.equal(gkIntoOutfieldBench.violation.code, "outfield_bench_only");
  }

  // 3. Block 3rd Goalkeeper via auto-place
  const thirdGk = findLegalAutoSlotForPlayer({
    slots,
    player: map.get(11)!,
    formation: "3-4-3",
    showBench: true,
    playerMap: map,
  });
  assert.equal(thirdGk.ok, false);
  if (!thirdGk.ok) assert.equal(thirdGk.violation.code, "position_quota_full");

  // 4. Block 4th Forward via auto-place
  const fourthFwd = findLegalAutoSlotForPlayer({
    slots,
    player: map.get(43)!,
    formation: "3-4-3",
    showBench: true,
    playerMap: map,
  });
  assert.equal(fourthFwd.ok, false);
  if (!fourthFwd.ok) assert.equal(fourthFwd.violation.code, "position_quota_full");

  // 5. Block 4th Brighton player into a non-Brighton DEF slot (`def_1` = Arsenal #20)
  const fourthBrighton = validatePlacementIntoSlot({
    slots,
    targetUid: "def_1",
    player: map.get(4)!,
    formation: "3-4-3",
    showBench: true,
    playerMap: map,
  });
  assert.equal(fourthBrighton.ok, false);
  if (!fourthBrighton.ok) assert.equal(fourthBrighton.violation.code, "club_limit");

  // 6. ALLOW replacing an existing Brighton DEF (`def_0` = BHA #2) with another Brighton DEF (#5)
  const replaceSameClub = validatePlacementIntoSlot({
    slots,
    targetUid: "def_0",
    player: map.get(5)!,
    formation: "3-4-3",
    showBench: true,
    playerMap: map,
  });
  assert.equal(replaceSameClub.ok, true);

  // 7. Block cross-position starter swap (DEF <-> FWD) & GK <-> Outfield swap
  const badStarterSwap = validateSlotSwap({
    slots,
    sourceUid: "def_0",
    targetUid: "fwd_0",
    formation: "3-4-3",
    showBench: true,
    playerMap: map,
  });
  assert.equal(badStarterSwap.ok, false);

  const badGkSwap = validateSlotSwap({
    slots,
    sourceUid: "gkp_0",
    targetUid: "bench_1",
    formation: "3-4-3",
    showBench: true,
    playerMap: map,
  });
  assert.equal(badGkSwap.ok, false);

  // 8. Block subbing off 3rd DEF for bench MID in 3-4-3 (violates min 3 DEF!)
  const badMinDefSwap = validateSlotSwap({
    slots,
    sourceUid: "def_0",
    targetUid: "bench_1",
    formation: "3-4-3",
    showBench: true,
    playerMap: map,
  });
  assert.equal(badMinDefSwap.ok, false);
  if (!badMinDefSwap.ok) {
    assert.equal(badMinDefSwap.violation.code, "illegal_formation_min_def");
  }

  // 9. ALLOW legal cross-position Starter FWD <-> Bench MID in 3-4-3 -> auto-shifts to 3-5-2!
  const goodFormationShift = validateSlotSwap({
    slots,
    sourceUid: "fwd_2",
    targetUid: "bench_1",
    formation: "3-4-3",
    showBench: true,
    playerMap: map,
  });
  assert.equal(goodFormationShift.ok, true);
  if (goodFormationShift.ok) {
    assert.equal(goodFormationShift.nextFormation, "3-5-2");
    assert.equal(
      goodFormationShift.nextSlots.filter((s) => s.playerId !== null).length,
      15
    );
  }

  // 10. Verify allowedPositions whitelist locks starter slots & bench GK strictly
  assert.deepEqual(
    getAllowedPositionsForSlot({
      slots,
      targetUid: "mid_2",
      formation: "3-4-3",
      showBench: true,
      playerMap: map,
    }),
    [3]
  );
  assert.deepEqual(
    getAllowedPositionsForSlot({
      slots,
      targetUid: "bench_0",
      formation: "3-4-3",
      showBench: true,
      playerMap: map,
    }),
    [1]
  );

  // 11. Verify authentic C / TC <-> V automatic captaincy swaps (never drop V or C!)
  const capTestBase = buildEmptyFormationSlots("3-4-3");
  const getCap = (arr: typeof capTestBase, uid: string) =>
    arr.find((s) => s.uid === uid)?.captainBadge;

  // Haaland (fwd_0) = C, Gross (mid_0) = V
  let capState = applyTeamCaptainBadge(capTestBase, "fwd_0", "C");
  capState = applyTeamCaptainBadge(capState, "mid_0", "V");
  assert.equal(getCap(capState, "fwd_0"), "C");
  assert.equal(getCap(capState, "mid_0"), "V");

  // Click C on V (Gross) -> Gross becomes C, Haaland automatically receives V!
  const swapCtoV = applyTeamCaptainBadge(capState, "mid_0", "C");
  assert.equal(getCap(swapCtoV, "mid_0"), "C");
  assert.equal(getCap(swapCtoV, "fwd_0"), "V");

  // Click TC on V (Gross) -> Gross becomes TC, Haaland automatically receives V!
  const swapTCtoV = applyTeamCaptainBadge(capState, "mid_0", "TC");
  assert.equal(getCap(swapTCtoV, "mid_0"), "TC");
  assert.equal(getCap(swapTCtoV, "fwd_0"), "V");

  // Click V on C (Haaland) -> Haaland becomes V, Gross automatically receives C!
  const swapVtoC = applyTeamCaptainBadge(capState, "fwd_0", "V");
  assert.equal(getCap(swapVtoC, "fwd_0"), "V");
  assert.equal(getCap(swapVtoC, "mid_0"), "C");

  // Click V on TC (Gross from swapTCtoV) -> Gross becomes V, Haaland automatically receives TC!
  const swapVtoTC = applyTeamCaptainBadge(swapTCtoV, "mid_0", "V");
  assert.equal(getCap(swapVtoTC, "mid_0"), "V");
  assert.equal(getCap(swapVtoTC, "fwd_0"), "TC");

  // 12. Verify incoming bench sub INHERITS outgoing starter's C / TC / V badge (both same-pos & formation-shift!)
  const subCapSlots = slots.map((s) => ({ ...s }));
  subCapSlots.find((s) => s.uid === "def_0")!.captainBadge = "C";
  subCapSlots.find((s) => s.uid === "fwd_2")!.captainBadge = "V";
  subCapSlots.find((s) => s.uid === "gkp_0")!.captainBadge = "TC";

  // Same-position DEF Starter (C) <-> DEF Bench (#22 in bench_2)
  const samePosSub = validateSlotSwap({
    slots: subCapSlots,
    sourceUid: "def_0",
    targetUid: "bench_2",
    formation: "3-4-3",
    showBench: true,
    playerMap: map,
  });
  assert.equal(samePosSub.ok, true);
  if (samePosSub.ok) {
    assert.equal(samePosSub.nextSlots.find((s) => s.uid === "def_0")?.playerId, 22);
    assert.equal(samePosSub.nextSlots.find((s) => s.uid === "def_0")?.captainBadge, "C");
    assert.equal(samePosSub.nextSlots.find((s) => s.uid === "bench_2")?.captainBadge, "none");
  }

  // Cross-position FWD Starter (V) <-> MID Bench (#33 in bench_1) -> shifts 3-4-3 -> 3-5-2 & #33 inherits V!
  const crossPosSub = validateSlotSwap({
    slots: subCapSlots,
    sourceUid: "fwd_2",
    targetUid: "bench_1",
    formation: "3-4-3",
    showBench: true,
    playerMap: map,
  });
  assert.equal(crossPosSub.ok, true);
  if (crossPosSub.ok) {
    assert.equal(crossPosSub.nextFormation, "3-5-2");
    const promoted = crossPosSub.nextSlots.find((s) => s.playerId === 33);
    const demoted = crossPosSub.nextSlots.find((s) => s.playerId === 42);
    assert.equal(promoted?.zone, "starter");
    assert.equal(promoted?.captainBadge, "V");
    assert.equal(demoted?.zone, "bench");
    assert.equal(demoted?.captainBadge, "none");
  }

  // GK Starter (TC) <-> GK Bench (#10 in bench_0) -> incoming GK inherits TC!
  const gkSub = validateSlotSwap({
    slots: subCapSlots,
    sourceUid: "gkp_0",
    targetUid: "bench_0",
    formation: "3-4-3",
    showBench: true,
    playerMap: map,
  });
  assert.equal(gkSub.ok, true);
  if (gkSub.ok) {
    assert.equal(gkSub.nextSlots.find((s) => s.uid === "gkp_0")?.playerId, 10);
    assert.equal(gkSub.nextSlots.find((s) => s.uid === "gkp_0")?.captainBadge, "TC");
    assert.equal(gkSub.nextSlots.find((s) => s.uid === "bench_0")?.captainBadge, "none");
  }

  console.log(
    "✓ Team Reveal official FPL rules verified (2 GKP/5 DEF/5 MID/3 FWD quotas, max 3/club, strict slot positions, legal formation swaps, C/TC <-> V swaps & bench sub badge inheritance)"
  );
}

function checkPlayerCompareEngine() {
  let checked = 0;

  // 1. Verify zero overlaps & strictly in-bounds geometry across all 4 formats x setPieces x fixtures x statCounts
  for (const format of COMPARE_FORMATS) {
    for (const hasSetPieces of [false, true]) {
      for (const fixturesCount of COMPARE_FIXTURES_OPTIONS) {
        for (const statCount of [1, 4, 6, 8]) {
          const layout = computeCompareLayout({
            format,
            hasSetPieces,
            fixturesCount,
            statCount,
          });

          const rects = [
            { name: "header", r: layout.headerRect },
            { name: "hero", r: layout.heroRect },
            ...(layout.setPiecesRect
              ? [{ name: "setPieces", r: layout.setPiecesRect }]
              : []),
            { name: "stats", r: layout.statsRect },
            ...(layout.fixturesRectStart
              ? [{ name: "fixturesStart", r: layout.fixturesRectStart }]
              : []),
            ...(layout.fixturesRectEnd
              ? [{ name: "fixturesEnd", r: layout.fixturesRectEnd }]
              : []),
            { name: "footer", r: layout.footerRect },
          ];

          for (const item of rects) {
            assert.ok(
              item.r.x >= 0 && item.r.y >= 0,
              `Compare ${format} ${item.name} starts out of bounds`
            );
            assert.ok(
              item.r.x + item.r.width <= layout.canvasWidth,
              `Compare ${format} ${item.name} overflows right edge`
            );
            assert.ok(
              item.r.y + item.r.height <= layout.canvasHeight,
              `Compare ${format} ${item.name} overflows bottom edge`
            );
            assert.ok(
              item.r.width > 0 && item.r.height > 0,
              `Compare ${format} ${item.name} collapsed`
            );
          }

          // Pairwise non-overlap across all top-level regions
          for (let i = 0; i < rects.length; i++) {
            for (let j = i + 1; j < rects.length; j++) {
              const a = rects[i].r;
              const b = rects[j].r;
              const overlaps =
                a.x < b.x + b.width &&
                a.x + a.width > b.x &&
                a.y < b.y + b.height &&
                a.y + a.height > b.y;
              assert.ok(
                !overlaps,
                `Compare collision in ${format} (sp=${hasSetPieces}, fx=${fixturesCount}, stats=${statCount}) between ${rects[i].name} and ${rects[j].name}`
              );
            }
          }

          // Verify stats rows fit cleanly inside statsRect
          const neededStatsH =
            layout.statsPaddingY * 2 +
            layout.statsHeaderHeight +
            layout.statsRowHeight * statCount;
          assert.ok(
            neededStatsH <= layout.statsRect.height + 2,
            `Compare ${format} stats rows (${neededStatsH}) overflow statsRect (${layout.statsRect.height})`
          );

          checked += 1;
        }
      }
    }
  }

  // 2. Verify GW-aligned horizontal fixture ticker handles DGW + BGW accurately
  const mockA = {
    id: 1,
    code: 1,
    firstName: "Erling",
    secondName: "Haaland",
    webName: "Haaland",
    webNameAr: null,
    team: { id: 1, code: 43, name: "Man City", nameAr: null, shortName: "MCI", shortNameAr: null },
    positionId: 4,
    positionShort: "FWD",
    nowCost: 158,
    totalPoints: 101,
    eventPoints: 12,
    form: 6.2,
    selectedByPercent: 62.4,
    goalsScored: 13,
    assists: 0,
    cleanSheets: 4,
    defcon: 30,
    minutes: 1339,
    bonus: 16,
    xgiPer90: 0.84,
    defconPer90: 3.8,
    savesPer90: 0,
    xgcPer90: 0,
    valueSeason: 6.4,
    xPtsNext: 7.4,
    xPtsGwId: 16,
    penaltiesOrder: 1,
    cornersOrder: null,
    freekicksOrder: null,
    status: "a",
    chanceOfPlaying: 100,
    nextFixtures: [
      { gameweekId: 16, opponentShortName: "HUL", isHome: true, difficulty: 2 },
      { gameweekId: 16, opponentShortName: "EVE", isHome: false, difficulty: 3 }, // DGW!
      { gameweekId: 18, opponentShortName: "TOT", isHome: true, difficulty: 3 }, // GW17 = Blank!
    ],
  } as StudioPlayerItem;

  const mockB = {
    ...mockA,
    id: 2,
    webName: "Groß",
    team: { id: 2, code: 36, name: "Brighton", nameAr: null, shortName: "BHA", shortNameAr: null },
    positionId: 3,
    positionShort: "MID",
    nowCost: 63,
    totalPoints: 92,
    form: 4.4,
    goalsScored: 5,
    assists: 6,
    minutes: 1330,
    xgiPer90: 0.56,
    defconPer90: 6.6,
    xPtsNext: 5.1,
    nextFixtures: [
      { gameweekId: 16, opponentShortName: "IPS", isHome: true, difficulty: 2 },
      { gameweekId: 17, opponentShortName: "FUL", isHome: false, difficulty: 2 },
      { gameweekId: 18, opponentShortName: "MUN", isHome: true, difficulty: 3 },
    ],
  } as StudioPlayerItem;

  const aligned = buildAlignedCompareFixtures(mockA, mockB, 5);
  assert.equal(aligned.length, 3);
  assert.equal(aligned[0].gameweekId, 16);
  assert.equal(aligned[0].fixturesA.length, 2, "GW16 must retain both DGW fixtures for Player A");
  assert.equal(aligned[1].gameweekId, 17);
  assert.equal(aligned[1].fixturesA.length, 0, "GW17 must preserve Blank GW for Player A");
  assert.equal(aligned[1].fixturesB.length, 1, "GW17 must preserve active fixture for Player B");

  // 3. Verify lowerIsBetter (Price) and higherIsBetter (xPts) stat wins
  const dict = getDictionary("en");
  const rows = computeCompareStatRows({
    statIds: COMPARE_DEFAULT_OUTFIELD_STATS,
    playerA: mockA,
    playerB: mockB,
    dictionary: dict,
    currentGwId: 16,
  });
  const priceRow = rows.find((r) => r.id === "price");
  const xptsRow = rows.find((r) => r.id === "xpts");
  assert.ok(priceRow && priceRow.bWins && !priceRow.aWins, "Lower price (£6.3m vs £15.8m) must win");
  assert.ok(xptsRow && xptsRow.aWins && !xptsRow.bWins, "Higher GW xPts (7.4 vs 5.1) must win");
  assert.ok(xptsRow.label.includes("16"), "GW xPts label must include active GW number");

  console.log(
    `✓ Player Comparison layout & engine verified across ${checked} format/setPieces/fixtures/stats permutations (0 collisions + DGW/BGW + Price/xPts math)`
  );
}

function checkPlayerFormEngine() {
  let checked = 0;
  for (const format of FORM_FORMATS) {
    for (const playerCount of [1, 2] as const) {
      for (const pastCount of FORM_PAST_GW_OPTIONS) {
        for (const showNextGw of [true, false]) {
          for (const showHomeAway of [false, true]) {
            const columnCount = pastCount + (showNextGw ? 1 : 0);
            const layout = computeFormLayout({
              format,
              playerCount,
              columnCount,
              showTitle: true,
              showHomeAway,
            });
            assert.equal(layout.panels.length, playerCount);
            assert.equal(layout.isSplit, playerCount === 2);
            if (playerCount === 2) {
              assert.ok(layout.dividerLine !== null, "2-player split must emit dashed divider");
            } else {
              assert.equal(layout.dividerLine, null);
            }
            assert.ok(layout.brandLockup.x >= 0 && layout.brandLockup.y >= 0);
            for (const p of layout.panels) {
              assert.ok(p.nameplateRect.y + p.nameplateRect.height <= p.panelRect.y + p.panelRect.height);
              assert.ok(p.baselineY < p.badgeCenterY);
              assert.ok(p.badgeCenterY < p.gwLabelY);
              assert.ok(p.gwLabelY < p.nameplateRect.y);
              assert.ok(p.baselineY - p.maxBarHeight > p.panelRect.y);
            }
            checked += 1;
          }
        }
      }
    }
  }

  // Verify DGW summing + BGW + upcoming ?? column + shared scale math
  const samplePlayer: StudioPlayerItem = {
    id: 401,
    code: 201666,
    firstName: "Marcus",
    secondName: "Tavernier",
    webName: "Tavernier",
    webNameAr: "تافيرنييه",
    team: {
      id: 4,
      code: 91,
      name: "Bournemouth",
      nameAr: "بورنموث",
      shortName: "BOU",
      shortNameAr: "بورنموث",
    },
    positionId: 3,
    positionShort: "MID",
    nowCost: 69,
    totalPoints: 74,
    eventPoints: 3,
    form: 2.0,
    selectedByPercent: 4.5,
    goalsScored: 3,
    assists: 4,
    cleanSheets: 4,
    defcon: 0,
    minutes: 1320,
    bonus: 5,
    xgiPer90: 0.41,
    defconPer90: 0,
    savesPer90: 0,
    xgcPer90: 1.2,
    valueSeason: 10.7,
    xPtsNext: 4.4,
    xPtsGwId: 17,
    penaltiesOrder: null,
    cornersOrder: 1,
    freekicksOrder: 1,
    status: "a",
    chanceOfPlaying: 100,
    nextFixtures: [
      { gameweekId: 17, opponentShortName: "TOT", isHome: false, difficulty: 3 },
    ],
  };

  const teamMap = new Map([
    [
      "TOT",
      {
        id: 18,
        code: 6,
        name: "Tottenham",
        nameAr: "توتنهام",
        shortName: "TOT",
        shortNameAr: "توتنهام",
      },
    ],
  ]);

  const cols = buildPlayerFormColumns({
    player: samplePlayer,
    history: [
      {
        gameweekId: 13,
        fixtureId: 130,
        opponent: { id: 5, code: 36, shortName: "BHA" },
        isHome: true,
        minutes: 90,
        points: 1,
        goals: 0,
        assists: 0,
        bonus: 0,
        bps: 8,
        expectedGoals: 0.1,
        expectedAssists: 0.1,
      },
      {
        gameweekId: 15,
        fixtureId: 150,
        opponent: { id: 1, code: 3, shortName: "ARS" },
        isHome: true,
        minutes: 90,
        points: 2,
        goals: 0,
        assists: 0,
        bonus: 0,
        bps: 10,
        expectedGoals: 0.2,
        expectedAssists: 0.1,
      },
      {
        gameweekId: 15,
        fixtureId: 151,
        opponent: { id: 10, code: 14, shortName: "LIV" },
        isHome: false,
        minutes: 90,
        points: 7,
        goals: 1,
        assists: 0,
        bonus: 0,
        bps: 26,
        expectedGoals: 0.4,
        expectedAssists: 0.2,
      },
      {
        gameweekId: 16,
        fixtureId: 160,
        opponent: { id: 7, code: 31, shortName: "CRY" },
        isHome: true,
        minutes: 90,
        points: 3,
        goals: 0,
        assists: 0,
        bonus: 0,
        bps: 14,
        expectedGoals: 0.3,
        expectedAssists: 0.1,
      },
    ],
    teamByShortName: teamMap,
    pastGwCount: 4,
    showNextGw: true,
    endGwId: 16,
    nextGwId: 17,
  });

  assert.equal(cols.length, 5, "4 past GWs + 1 upcoming GW must yield 5 columns");
  assert.equal(cols[1].isBlank, true, "GW14 missing from history must render as Blank GW");
  assert.equal(cols[2].points, 9, "GW15 DGW must sum points (2 + 7 = 9)");
  assert.equal(cols[2].opponents.length, 2, "GW15 DGW must keep both opponent crests");
  assert.equal(cols[4].isUpcoming, true, "GW17 must render as upcoming ?? column");
  assert.equal(cols[4].opponents[0]?.code, 6, "GW17 opponent crest code must resolve from board.teams");

  const scaleMax = computeFormScaleMax([cols]);
  assert.equal(scaleMax, 9);
  assert.ok(computeFormBarRatio(cols[2], scaleMax) > computeFormBarRatio(cols[0], scaleMax));
  assert.ok(computeFormBarRatio(cols[0], scaleMax) > computeFormBarRatio(cols[4], scaleMax));
  assert.equal(
    formatFormEndMetric({ player: samplePlayer, columns: cols, metric: "price", ptsShortLabel: "PTS" }),
    "£6.9m"
  );
  assert.equal(
    formatFormEndMetric({ player: samplePlayer, columns: cols, metric: "window_total", ptsShortLabel: "PTS" }),
    "13 PTS"
  );
  assert.equal(clampPhotoPan(99), 50);
  assert.equal(clampPhotoZoom(5), 2.2);

  console.log(
    `✓ Player Form layout & engine verified across ${checked} format/split/GW permutations (0 overlaps + DGW/BGW/?? + pan/zoom math)`
  );
}

function checkRtlSafeScaledCanvasAnchors() {
  const stageFiles = [
    "src/components/studio/studio-stage.tsx",
    "src/components/studio/studio-team-stage.tsx",
    "src/components/studio/studio-compare-stage.tsx",
    "src/components/studio/studio-form-stage.tsx",
  ];

  for (const rel of stageFiles) {
    const src = fs.readFileSync(path.join(ROOT, rel), "utf8");
    // Scaled 1080px canvases must sit inside a `dir="ltr"` scaled wrapper with
    // `absolute` anchoring and `transformOrigin: "0 0"` so RTL block-margin
    // over-constraint never pushes the canvas off-screen.
    assert.ok(
      src.includes('transformOrigin: "0 0"'),
      `${rel}: scaled canvas must use transformOrigin: "0 0"`
    );
    assert.ok(
      !/transformOrigin:\s*"top left"/.test(src),
      `${rel}: replace transformOrigin: "top left" with RTL-safe dir="ltr" wrapper + absolute left/top 0 + transformOrigin: "0 0"`
    );
    assert.ok(
      /dir="ltr"\s+style=\{\{\s*width:\s*(?:scaledW|Math\.round\(layout\.canvasWidth \* scale\))/.test(
        src
      ),
      `${rel}: outer scaled canvas wrapper must enforce dir="ltr" so RTL mode never clips the scaled canvas`
    );
  }

  console.log(
    `✓ RTL-safe scaled canvas anchors verified across ${stageFiles.length} Studio stages (zero RTL off-screen clipping)`
  );
}

checkLocalKits();
checkManagersCatalog();
checkUppercaseFixtures();
checkClubTokensInCss();
checkTokenAlphaHelper();
checkLayoutGeometry();
checkTeamRevealGeometry();
checkTeamRevealOfficialFplRules();
checkPlayerCompareEngine();
checkPlayerFormEngine();
checkRtlSafeScaledCanvasAnchors();
