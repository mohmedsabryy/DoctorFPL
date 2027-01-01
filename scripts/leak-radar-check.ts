import assert from "node:assert/strict";
import {
  detectFplFlagFlips,
  detectOddsLeakSignals,
  isHighSignalTeamNewsHeadline,
  parseRssItems,
  type FplFlagSnapshotItem,
  type RadarPlayerOddsQuote,
} from "../src/lib/leak-radar-engine";

function makeQuote(
  id: number,
  name: string,
  prob: number,
  books: number,
  ownership = 12
): RadarPlayerOddsQuote {
  return {
    playerId: id,
    webName: name,
    clubShort: "MCI",
    ownershipPct: ownership,
    priceTenths: 100,
    anytimeGoalProb: prob,
    bookmakersCount: books,
  };
}

// 1. Star removal + sharp drop + surprise starter surge
const baseline: RadarPlayerOddsQuote[] = [
  makeQuote(1, "Haaland", 0.56, 6, 68),
  makeQuote(2, "Foden", 0.36, 5, 22),
  makeQuote(3, "Saka", 0.38, 5, 40),
  makeQuote(4, "Marmoush", 0.19, 3, 4),
  makeQuote(5, "Player5", 0.21, 4, 2),
  makeQuote(6, "Player6", 0.18, 4, 2),
  makeQuote(7, "Player7", 0.15, 4, 1),
  makeQuote(8, "Player8", 0.14, 4, 1),
  makeQuote(9, "Player9", 0.12, 4, 1),
  makeQuote(10, "Player10", 0.11, 4, 1),
];

const current: RadarPlayerOddsQuote[] = [
  // Haaland completely pulled from bookmakers -> REMOVED
  // Foden drops sharply 36% -> 24% (-12pp, -33%) -> SHARP_DROP
  makeQuote(2, "Foden", 0.24, 4, 22),
  // Saka minor normal wiggle 38% -> 35% -> NO alert
  makeQuote(3, "Saka", 0.35, 5, 40),
  // Marmoush surges 19% -> 33% (+14pp, +73%) -> SHARP_SURGE
  makeQuote(4, "Marmoush", 0.33, 5, 4),
  // Surprise new starter Bobb jumps from unquoted -> 31% across 5 books -> SHARP_SURGE
  makeQuote(11, "Bobb", 0.31, 5, 1),
  makeQuote(5, "Player5", 0.21, 4, 2),
  makeQuote(6, "Player6", 0.18, 4, 2),
  makeQuote(7, "Player7", 0.15, 4, 1),
  makeQuote(8, "Player8", 0.14, 4, 1),
  makeQuote(9, "Player9", 0.12, 4, 1),
  makeQuote(10, "Player10", 0.11, 4, 1),
];

const signals = detectOddsLeakSignals({
  fixtureId: 191,
  fixtureLabel: "MCI vs ARS",
  baseline,
  current,
});

assert.equal(signals.length, 4, `Expected 4 signals, got ${signals.length}`);
assert.equal(signals[0].kind, "REMOVED");
assert.equal(signals[0].webName, "Haaland");
assert.ok(signals.some((s) => s.kind === "SHARP_DROP" && s.webName === "Foden"));
assert.ok(signals.some((s) => s.kind === "SHARP_SURGE" && s.webName === "Marmoush"));
assert.ok(signals.some((s) => s.kind === "SHARP_SURGE" && s.webName === "Bobb"));
assert.ok(!signals.some((s) => s.webName === "Saka"));

// 2. Full market suspension guard (current < 8 players -> 0 false alarms)
const suspendedSignals = detectOddsLeakSignals({
  fixtureId: 191,
  fixtureLabel: "MCI vs ARS",
  baseline,
  current: current.slice(0, 3),
});
assert.equal(suspendedSignals.length, 0);

// 3. Official FPL Flag flips (notable vs fodder)
const prevFlags: FplFlagSnapshotItem[] = [
  {
    playerId: 10,
    webName: "Salah",
    clubShort: "LIV",
    ownershipPct: 55,
    priceTenths: 130,
    status: "a",
    chanceNext: 100,
    news: "",
  },
  {
    playerId: 20,
    webName: "Palmer",
    clubShort: "CHE",
    ownershipPct: 45,
    priceTenths: 105,
    status: "d",
    chanceNext: 50,
    news: "Knock - 50% chance",
  },
  {
    playerId: 30,
    webName: "FodderGK",
    clubShort: "IPS",
    ownershipPct: 0.4,
    priceTenths: 40,
    status: "a",
    chanceNext: 100,
    news: "",
  },
];

const currFlags: FplFlagSnapshotItem[] = [
  {
    ...prevFlags[0],
    status: "d",
    chanceNext: 75,
    news: "Hamstring tightness - 75% chance",
  },
  {
    ...prevFlags[1],
    status: "a",
    chanceNext: 100,
    news: "",
  },
  {
    ...prevFlags[2],
    status: "i",
    chanceNext: 0,
    news: "Injured",
  },
];

const flips = detectFplFlagFlips(prevFlags, currFlags);
assert.equal(flips.length, 2);
assert.equal(flips[0].webName, "Salah");
assert.equal(flips[0].direction, "DOWNGRADE");
assert.equal(flips[1].webName, "Palmer");
assert.equal(flips[1].direction, "UPGRADE");

// 4. RSS parser + high-signal headline filter
const sampleXml = `
<rss><channel>
  <item>
    <title><![CDATA[GW19 Early Team News: Haaland benched & Saka fitness update]]></title>
    <link>https://www.fantasyfootballscout.co.uk/gw19-early-team-news</link>
    <pubDate>${new Date().toUTCString()}</pubDate>
  </item>
  <item>
    <title>Watch: Premier League Podcast &amp; Quiz</title>
    <link>https://example.com/podcast</link>
  </item>
  <item>
    <title>WSL injury update for Arsenal Women</title>
    <link>https://example.com/wsl</link>
  </item>
</channel></rss>`;

const rssItems = parseRssItems(sampleXml, "FFScout");
assert.equal(rssItems.length, 3);
assert.equal(isHighSignalTeamNewsHeadline(rssItems[0].title), true);
assert.equal(isHighSignalTeamNewsHeadline(rssItems[1].title), false);
assert.equal(isHighSignalTeamNewsHeadline(rssItems[2].title), false);

console.log("leak-radar-check: ALL 8/8 TESTS PASS");
