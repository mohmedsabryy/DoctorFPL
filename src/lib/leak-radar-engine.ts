/**
 * Pure, deterministic Deadline Leak Radar engine (`leak-radar-engine.ts`).
 *
 * Strictly zero I/O, zero side effects, and zero mutation of Expected Data.
 * Detects three high-signal pre-deadline intelligence events:
 *  1. Bookmaker Odds Drops / Removals / Surges (star player removed from UK
 *     anytime goalscorer markets, sharp probability plunge, or sudden bench-to-XI surge).
 *  2. Official FPL Flag / Chance-of-Playing / News flips on relevant players.
 *  3. High-signal breaking Early Team News RSS headlines.
 */

export type RadarPlayerOddsQuote = {
  playerId: number;
  webName: string;
  clubShort: string;
  ownershipPct: number;
  priceTenths: number;
  anytimeGoalProb: number;
  bookmakersCount: number;
};

export type OddsLeakSignalKind = "REMOVED" | "SHARP_DROP" | "SHARP_SURGE";

export type OddsLeakSignal = {
  kind: OddsLeakSignalKind;
  fixtureId: number;
  fixtureLabel: string;
  playerId: number;
  webName: string;
  clubShort: string;
  ownershipPct: number;
  prevProb: number;
  currProb: number;
  prevBooks: number;
  currBooks: number;
  /** Severity score for sorting alerts most urgent first */
  severity: number;
};

export type FplFlagSnapshotItem = {
  playerId: number;
  webName: string;
  clubShort: string;
  ownershipPct: number;
  priceTenths: number;
  status: string;
  chanceNext: number | null;
  news: string;
};

export type FplFlagFlipSignal = {
  playerId: number;
  webName: string;
  clubShort: string;
  ownershipPct: number;
  prevStatus: string;
  currStatus: string;
  prevChance: number | null;
  currChance: number | null;
  news: string;
  direction: "DOWNGRADE" | "UPGRADE" | "NEWS_UPDATE";
};

export type RssFeedItem = {
  source: string;
  title: string;
  link: string;
  guid: string;
  publishedAtMs: number | null;
};

/**
 * Compares baseline fixture player props (from `T36h`/`T12h`/`T90m`) against a
 * fresher snapshot (e.g. `T-25m` early kickoff probe or `T90m` refresh) to spot
 * sudden star removals, sharp bench-risk drops, or surprise starter surges.
 *
 * Safety guard: requires the fresh snapshot to contain at least `8` active
 * quoted players in the fixture so temporary full-market suspensions NEVER
 * produce false-positive "everyone removed" alerts.
 */
export function detectOddsLeakSignals(params: {
  fixtureId: number;
  fixtureLabel: string;
  baseline: ReadonlyArray<RadarPlayerOddsQuote>;
  current: ReadonlyArray<RadarPlayerOddsQuote>;
}): OddsLeakSignal[] {
  const { fixtureId, fixtureLabel, baseline, current } = params;
  if (baseline.length < 6 || current.length < 8) {
    return [];
  }

  const baseById = new Map<number, RadarPlayerOddsQuote>();
  for (const row of baseline) baseById.set(row.playerId, row);

  const currById = new Map<number, RadarPlayerOddsQuote>();
  for (const row of current) currById.set(row.playerId, row);

  const signals: OddsLeakSignal[] = [];

  // 1) Detect removals and sharp drops from baseline -> current
  for (const prev of baseline) {
    const isRelevantPlayer =
      prev.ownershipPct >= 5.0 ||
      prev.anytimeGoalProb >= 0.24 ||
      prev.priceTenths >= 70;
    if (!isRelevantPlayer) continue;

    const curr = currById.get(prev.playerId);

    // Case A: Complete removal or dramatic bookmaker pullout (e.g. 5 books -> 0/1 book)
    if (
      prev.bookmakersCount >= 3 &&
      prev.anytimeGoalProb >= 0.20 &&
      (!curr || (curr.bookmakersCount <= 1 && prev.bookmakersCount >= 4))
    ) {
      signals.push({
        kind: "REMOVED",
        fixtureId,
        fixtureLabel,
        playerId: prev.playerId,
        webName: prev.webName,
        clubShort: prev.clubShort,
        ownershipPct: prev.ownershipPct,
        prevProb: prev.anytimeGoalProb,
        currProb: curr?.anytimeGoalProb ?? 0,
        prevBooks: prev.bookmakersCount,
        currBooks: curr?.bookmakersCount ?? 0,
        severity: 100 + prev.ownershipPct + prev.anytimeGoalProb * 50,
      });
      continue;
    }

    if (!curr || prev.bookmakersCount < 2 || curr.bookmakersCount < 2) {
      continue;
    }

    // Case B: Sharp probability plunge (bench leak / late fitness concern)
    const absDrop = prev.anytimeGoalProb - curr.anytimeGoalProb;
    const relDrop =
      prev.anytimeGoalProb > 0 ? absDrop / prev.anytimeGoalProb : 0;
    if (absDrop >= 0.08 && relDrop >= 0.22 && prev.anytimeGoalProb >= 0.24) {
      signals.push({
        kind: "SHARP_DROP",
        fixtureId,
        fixtureLabel,
        playerId: prev.playerId,
        webName: prev.webName,
        clubShort: prev.clubShort,
        ownershipPct: prev.ownershipPct,
        prevProb: prev.anytimeGoalProb,
        currProb: curr.anytimeGoalProb,
        prevBooks: prev.bookmakersCount,
        currBooks: curr.bookmakersCount,
        severity: 70 + absDrop * 120 + prev.ownershipPct * 0.5,
      });
    }
  }

  // 2) Detect surprise starter surges (previously low/unquoted player spikes sharply)
  for (const curr of current) {
    if (curr.bookmakersCount < 3 || curr.anytimeGoalProb < 0.25) continue;

    const prev = baseById.get(curr.playerId);
    if (!prev || prev.bookmakersCount <= 1) {
      // Newly added at strong starter odds across >= 4 books
      if (curr.bookmakersCount >= 4 && curr.anytimeGoalProb >= 0.28) {
        signals.push({
          kind: "SHARP_SURGE",
          fixtureId,
          fixtureLabel,
          playerId: curr.playerId,
          webName: curr.webName,
          clubShort: curr.clubShort,
          ownershipPct: curr.ownershipPct,
          prevProb: prev?.anytimeGoalProb ?? 0,
          currProb: curr.anytimeGoalProb,
          prevBooks: prev?.bookmakersCount ?? 0,
          currBooks: curr.bookmakersCount,
          severity: 55 + curr.anytimeGoalProb * 60 + curr.ownershipPct * 0.4,
        });
      }
      continue;
    }

    const absRise = curr.anytimeGoalProb - prev.anytimeGoalProb;
    const relRise =
      prev.anytimeGoalProb > 0 ? absRise / prev.anytimeGoalProb : 1;
    if (absRise >= 0.09 && relRise >= 0.30) {
      signals.push({
        kind: "SHARP_SURGE",
        fixtureId,
        fixtureLabel,
        playerId: curr.playerId,
        webName: curr.webName,
        clubShort: curr.clubShort,
        ownershipPct: curr.ownershipPct,
        prevProb: prev.anytimeGoalProb,
        currProb: curr.anytimeGoalProb,
        prevBooks: prev.bookmakersCount,
        currBooks: curr.bookmakersCount,
        severity: 50 + absRise * 100 + curr.ownershipPct * 0.4,
      });
    }
  }

  signals.sort((a, b) => b.severity - a.severity);
  return signals;
}

function effectiveChance(status: string, chanceNext: number | null): number {
  if (typeof chanceNext === "number") return chanceNext;
  if (status === "a") return 100;
  if (status === "d") return 50;
  return 0;
}

/**
 * Detects meaningful official FPL availability flag flips on notable players
 * (ownership >= 3% or price >= £6.0m).
 */
export function detectFplFlagFlips(
  previous: ReadonlyArray<FplFlagSnapshotItem>,
  current: ReadonlyArray<FplFlagSnapshotItem>
): FplFlagFlipSignal[] {
  if (previous.length === 0 || current.length === 0) return [];
  const prevMap = new Map<number, FplFlagSnapshotItem>();
  for (const item of previous) prevMap.set(item.playerId, item);

  const flips: FplFlagFlipSignal[] = [];

  for (const curr of current) {
    const isNotable = curr.ownershipPct >= 3.0 || curr.priceTenths >= 60;
    if (!isNotable) continue;

    const prev = prevMap.get(curr.playerId);
    if (!prev) continue;

    const statusChanged = prev.status !== curr.status;
    const chanceChanged = prev.chanceNext !== curr.chanceNext;
    const prevNews = prev.news.trim();
    const currNews = curr.news.trim();
    const newsChanged = Boolean(currNews) && currNews !== prevNews;

    if (!statusChanged && !chanceChanged && !newsChanged) continue;

    const prevEff = effectiveChance(prev.status, prev.chanceNext);
    const currEff = effectiveChance(curr.status, curr.chanceNext);

    let direction: FplFlagFlipSignal["direction"] = "NEWS_UPDATE";
    if (currEff < prevEff) direction = "DOWNGRADE";
    else if (currEff > prevEff) direction = "UPGRADE";
    else if (!newsChanged) continue;

    flips.push({
      playerId: curr.playerId,
      webName: curr.webName,
      clubShort: curr.clubShort,
      ownershipPct: curr.ownershipPct,
      prevStatus: prev.status,
      currStatus: curr.status,
      prevChance: prev.chanceNext,
      currChance: curr.chanceNext,
      news: currNews,
      direction,
    });
  }

  flips.sort((a, b) => b.ownershipPct - a.ownershipPct);
  return flips;
}

const HIGH_SIGNAL_HEADLINE_RE =
  /\b(early team news|team news|line-?up|lineup|leak(?:ed|s)?|benched|bench|dropped|starts?\b|starting xi|ruled out|injury|injured|injuries|doubt(?:ful)?|fitness|absent|not in squad|misses|set to miss|returns? to training|spotted|press conference|suspension|suspended)\b/i;

const NOISE_HEADLINE_RE =
  /\b(podcast|video|watch:|quiz|transfers? gossip|done deal|transfer window|women'?s|wsl|championship|league one|league two|scottish|cricket|rugby|tennis|golf|f1|boxing|ufc|nba|nfl)\b/i;

export function isHighSignalTeamNewsHeadline(title: string): boolean {
  const clean = title.trim();
  if (clean.length < 12) return false;
  if (NOISE_HEADLINE_RE.test(clean)) return false;
  return HIGH_SIGNAL_HEADLINE_RE.test(clean);
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#8217;/g, "'")
    .replace(/&#8216;/g, "'")
    .replace(/&#8220;|&#8221;/g, '"')
    .replace(/&#8211;|&#8212;/g, "-")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Lightweight, zero-dependency RSS 2.0 / Atom parser extracting recent items.
 */
export function parseRssItems(xml: string, source: string): RssFeedItem[] {
  const items: RssFeedItem[] = [];
  const blocks = xml.match(/<item\b[\s\S]*?<\/item>/gi) ?? [];

  for (const block of blocks.slice(0, 20)) {
    const titleMatch = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(block);
    const linkMatch = /<link\b[^>]*>([\s\S]*?)<\/link>/i.exec(block);
    const guidMatch = /<guid\b[^>]*>([\s\S]*?)<\/guid>/i.exec(block);
    const pubMatch =
      /<pubDate\b[^>]*>([\s\S]*?)<\/pubDate>/i.exec(block) ??
      /<dc:date\b[^>]*>([\s\S]*?)<\/dc:date>/i.exec(block);

    const title = titleMatch ? decodeXmlEntities(titleMatch[1]) : "";
    const link = linkMatch ? decodeXmlEntities(linkMatch[1]) : "";
    const guid = guidMatch ? decodeXmlEntities(guidMatch[1]) : link || title;
    const pubRaw = pubMatch ? decodeXmlEntities(pubMatch[1]) : "";
    const parsedMs = pubRaw ? Date.parse(pubRaw) : NaN;

    if (!title || !link) continue;
    items.push({
      source,
      title,
      link,
      guid,
      publishedAtMs: Number.isFinite(parsedMs) ? parsedMs : null,
    });
  }

  return items;
}
