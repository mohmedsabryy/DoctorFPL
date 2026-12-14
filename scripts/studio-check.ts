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
  computeFixturePillMetrics,
  computePlayerCardLayout,
  formatCompactFixturePill,
} from "../src/lib/studio-layout";
import { PL_2026_MANAGERS_BY_CLUB } from "../src/lib/studio-managers";
import { computeTeamRevealLayout } from "../src/lib/studio-team-layout";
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

checkLocalKits();
checkManagersCatalog();
checkUppercaseFixtures();
checkClubTokensInCss();
checkTokenAlphaHelper();
checkLayoutGeometry();
checkTeamRevealGeometry();
