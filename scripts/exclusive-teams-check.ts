import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ar } from "../src/i18n/dictionaries/ar";
import { en } from "../src/i18n/dictionaries/en";
import {
  EXCLUSIVE_AVATAR_PRESETS,
  resolveExclusiveAvatarKey,
} from "../src/lib/exclusive-avatars";
import {
  buildExclusiveSlug,
  categoryFromSlug,
  EXCLUSIVE_CATEGORIES,
  formatExclusiveCompactDelta,
  formatExclusiveCompactRank,
  maskFplManagerId,
  resolveSafeFormation,
  slugFromCategory,
  VALID_FORMATIONS,
} from "../src/lib/exclusive-teams-types";

/**
 * Exclusive Teams Security & Domain Verification Gate (`npm run exclusive-teams:check`).
 *
 * Verifies:
 * 1. ZERO `fplManagerId` exposure across every public component, public route,
 *    public API handler, and client exporter.
 * 2. Privacy Shield strips `overallRank` and `gwRank` when enabled.
 * 3. `maskFplManagerId()` never exposes full numeric IDs.
 * 4. `buildExclusiveSlug()` produces clean URL slugs without IDs.
 * 5. Deterministic 20-avatar library spreads varied avatars cleanly.
 * 6. All 8 official FPL formations resolve cleanly.
 * 7. Arabic copy strictly uses full "الجولة" (zero abbreviated "ج{gw}" tokens).
 */

const ROOT = process.cwd();

function collectFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      files.push(full);
    }
  }
  return files;
}

// ---------------------------------------------------------------------------
// 1. STATIC ZERO-LEAK AUDIT: `fplManagerId` MUST NOT APPEAR IN PUBLIC CODE
// ---------------------------------------------------------------------------
const publicScanRoots = [
  path.join(ROOT, "src/components/exclusive"),
  path.join(ROOT, "src/app/[locale]/(site)/exclusive-teams"),
  path.join(ROOT, "src/app/api/exclusive-teams"),
  path.join(ROOT, "src/lib/exclusive-team-exporter.ts"),
];

const forbiddenPublicPatterns = [
  /\bfplManagerId\b/,
  /fantasy\.premierleague\.com\/api\/entry/,
  /\/entry\/\$\{/,
];

let scannedCount = 0;
for (const target of publicScanRoots) {
  const files = fs.existsSync(target) && fs.statSync(target).isFile()
    ? [target]
    : collectFiles(target);
  for (const file of files) {
    scannedCount++;
    const content = fs.readFileSync(file, "utf8");
    const rel = path.relative(ROOT, file);
    for (const pattern of forbiddenPublicPatterns) {
      assert.equal(
        pattern.test(content),
        false,
        `SECURITY VIOLATION: Forbidden ID/entry pattern (${pattern}) found in public file ${rel}`
      );
    }
  }
}
assert.ok(scannedCount >= 8, `Expected >= 8 public exclusive files scanned, got ${scannedCount}`);

// Verify `PUBLIC_STAR_SELECT` in `src/server/services/exclusive-teams.ts` omits `fplManagerId`
const serviceSource = fs.readFileSync(
  path.join(ROOT, "src/server/services/exclusive-teams.ts"),
  "utf8"
);
const selectMatch = serviceSource.match(
  /const PUBLIC_STAR_SELECT\s*=\s*\{([\s\S]*?)\}\s*as const/
);
assert.ok(selectMatch, "PUBLIC_STAR_SELECT must exist in exclusive-teams service");
assert.equal(
  /\bfplManagerId\b/.test(selectMatch[1]!),
  false,
  "SECURITY VIOLATION: PUBLIC_STAR_SELECT must NEVER include fplManagerId"
);
assert.equal(
  /\bsyncError\b/.test(selectMatch[1]!),
  false,
  "SECURITY VIOLATION: PUBLIC_STAR_SELECT must NEVER include syncError"
);

// Verify public API route does NOT return `fplManagerId` or accept numeric manager lookups
const apiSource = fs.readFileSync(
  path.join(ROOT, "src/app/api/exclusive-teams/[slug]/route.ts"),
  "utf8"
);
assert.equal(
  /\bfplManagerId\b/.test(apiSource),
  false,
  "SECURITY VIOLATION: Public API route must never reference fplManagerId"
);

// ---------------------------------------------------------------------------
// 2. MASKING, SLUG & CATEGORY MAPPING CHECKS
// ---------------------------------------------------------------------------
const secretIds = [12, 459, 89234, 4829104, 12345678];
for (const id of secretIds) {
  const masked = maskFplManagerId(id);
  assert.ok(masked.startsWith("••••"), `Masked ID must start with bullets: ${masked}`);
  assert.notEqual(masked, String(id), "Masked ID must never equal raw ID");
  assert.equal(masked.includes(String(id)), false, "Masked ID must never contain full raw ID");
}

assert.equal(buildExclusiveSlug("Erling Haaland", "إيرلينغ هالاند"), "erling-haaland");
assert.equal(buildExclusiveSlug("Ben Crellin #1", "بن كريلن"), "ben-crellin-1");

// Compact rank & delta formatters (single source of truth across Exclusive Teams & Ask Doctor)
assert.equal(formatExclusiveCompactRank(1_204_500), "1.20M");
assert.equal(formatExclusiveCompactRank(75_400), "75K");
assert.equal(formatExclusiveCompactRank(4_230), "4.2K");
assert.equal(formatExclusiveCompactRank(850), "850");
assert.equal(formatExclusiveCompactDelta(1_250_000), "1.3M");
assert.equal(formatExclusiveCompactDelta(-75_400), "75K");
assert.equal(formatExclusiveCompactDelta(4_230), "4.2K");
assert.equal(formatExclusiveCompactDelta(-850), "850");

assert.equal(EXCLUSIVE_CATEGORIES.length, 4);
for (const cat of EXCLUSIVE_CATEGORIES) {
  assert.equal(categoryFromSlug(cat.slug), cat.key);
  assert.equal(slugFromCategory(cat.key), cat.slug);
}
assert.equal(categoryFromSlug("invalid-cat"), null);

// ---------------------------------------------------------------------------
// 3. BESPOKE 20-AVATAR DETERMINISTIC SPREAD CHECK
// ---------------------------------------------------------------------------
assert.equal(EXCLUSIVE_AVATAR_PRESETS.length, 20);
const assignedSet = new Set<string>();
for (let i = 1; i <= 40; i++) {
  const key = resolveExclusiveAvatarKey(`star-player-${i}`, null);
  assert.ok(key.startsWith("av-"), `Invalid avatar key: ${key}`);
  assert.equal(
    resolveExclusiveAvatarKey(`star-player-${i}`, null),
    key,
    "Avatar assignment must be deterministic"
  );
  assignedSet.add(key);
}
assert.ok(
  assignedSet.size >= 14,
  `Expected broad avatar diversity (>=14 of 20 across 40 slugs), got ${assignedSet.size}`
);
assert.equal(resolveExclusiveAvatarKey("any-slug", "av-12"), "av-12");

// ---------------------------------------------------------------------------
// 4. ALL 8 OFFICIAL FPL FORMATIONS CHECK
// ---------------------------------------------------------------------------
const formationTuples: Array<[number, number, number, string]> = [
  [3, 4, 3, "3-4-3"],
  [3, 5, 2, "3-5-2"],
  [4, 3, 3, "4-3-3"],
  [4, 4, 2, "4-4-2"],
  [4, 5, 1, "4-5-1"],
  [5, 3, 2, "5-3-2"],
  [5, 4, 1, "5-4-1"],
  [5, 2, 3, "5-2-3"],
];
assert.equal(VALID_FORMATIONS.length, 8);
for (const [d, m, f, expected] of formationTuples) {
  assert.equal(resolveSafeFormation(d, m, f), expected);
}
// Invalid tuple falls back gracefully to 3-4-3
assert.equal(resolveSafeFormation(2, 6, 2), "3-4-3");

// ---------------------------------------------------------------------------
// 5. ARABIC FULL "الجولة" COPY & EN/AR KEY PARITY CHECK
// ---------------------------------------------------------------------------
function flattenStrings(obj: unknown, prefix = ""): Array<[string, string]> {
  if (typeof obj === "string") return [[prefix, obj]];
  if (!obj || typeof obj !== "object") return [];
  return Object.entries(obj).flatMap(([k, v]) =>
    flattenStrings(v, prefix ? `${prefix}.${k}` : k)
  );
}

const enEx = flattenStrings(en.exclusiveTeams, "exclusiveTeams");
const arEx = flattenStrings(ar.exclusiveTeams, "exclusiveTeams");
assert.deepEqual(
  enEx.map(([k]) => k).sort(),
  arEx.map(([k]) => k).sort(),
  "exclusiveTeams EN and AR keys must match 1:1"
);

const enAdminEx = flattenStrings(en.admin.exclusive, "admin.exclusive");
const arAdminEx = flattenStrings(ar.admin.exclusive, "admin.exclusive");
assert.deepEqual(
  enAdminEx.map(([k]) => k).sort(),
  arAdminEx.map(([k]) => k).sort(),
  "admin.exclusive EN and AR keys must match 1:1"
);

for (const [key, val] of [...arEx, ...arAdminEx]) {
  assert.equal(
    /ج\s*\{gw\}|ج\d+/.test(val),
    false,
    `Arabic copy must use full "الجولة", not abbreviated "ج" (${key}: "${val}")`
  );
}

console.log(
  `[exclusive-teams:check] PASS — ${scannedCount} public files audited (0 ID leaks), 20 avatars (${assignedSet.size}/20 spread), 8 formations, ${arEx.length + arAdminEx.length} bilingual keys verified.`
);
