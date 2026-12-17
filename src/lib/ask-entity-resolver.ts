import { normalizeSearchToken, playerArabicFallback } from "@/lib/player-names";
import type { PlannerDataset, PlannerPlayer } from "@/lib/planner-types";
import { PL_2026_MANAGERS_BY_CLUB } from "@/lib/studio-managers";
import type { AskPositionId } from "@/lib/ask-types";

/**
 * Bilingual Arabic/English/Franco FPL entity & constraint pre-resolver.
 *
 * Runs deterministically in `< 2ms` against the live 2026/27 `PlannerDataset`
 * BEFORE invoking the LLM orchestrator so colloquial Arab FPL spelling, typos,
 * club nicknames, and football constraints resolve to verified IDs with zero
 * hallucination.
 */

/** Extra phonetic / colloquial Arabic & Latin spellings -> canonical webName token. */
const EXTRA_PLAYER_ALIASES: ReadonlyArray<readonly [string, string]> = [
  // i18n-exempt: football entity phonetic lookup aliases
  ["هالند", "haaland"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["ايرلينج", "haaland"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["ارلينج", "haaland"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["haland", "haaland"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["كول بالمر", "palmer"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["بوكايو ساكا", "saka"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["امبيومو", "mbeumo"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["مبومو", "mbeumo"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["مبيمو", "mbeumo"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["mbuemo", "mbeumo"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["برنو", "b.fernandes"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["برونو فيرنانديز", "b.fernandes"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["برونو فرنانديز", "b.fernandes"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["برونو", "b.fernandes"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["bruno fernandes", "b.fernandes"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["سمنيو", "semenyo"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["سيمينو", "semenyo"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["جوكيريس", "gyokeres"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["غيوكيريس", "gyokeres"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["جيوكيريس", "gyokeres"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["جروس", "gros"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["غروس", "gros"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["جروص", "gros"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["gross", "gros"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["كالفيرت لوين", "calvert-lewin"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["كالفرت لوين", "calvert-lewin"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["كالفيرت", "calvert-lewin"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["dcl", "calvert-lewin"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["دي كيوبر", "de cuyper"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["ديكويبر", "de cuyper"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["محرموفيتش", "muharemovic"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["موهاريموفيتش", "muharemovic"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["مانزامبي", "manzambi"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["اوكافور", "okafor"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["إيكيتيكي", "ekitike"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["ايكيتيكي", "ekitike"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["جابرييل", "gabriel"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["جبريل", "gabriel"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["صاليبا", "saliba"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["فودن", "foden"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["جفارديول", "gvardiol"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["غوارديول", "gvardiol"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["واتكنز", "watkins"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["جوردون", "gordon"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["بارنز", "barnes"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["بارنس", "barnes"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["تافيرنييه", "tavernier"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["تافيرنيه", "tavernier"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["تافرنير", "tavernier"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["فريمبونج", "frimpong"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["والتون", "walton"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["فيربروجن", "verbruggen"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["فاندايك", "van dijk"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["فان دايك", "van dijk"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["vvd", "van dijk"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["فان هيكي", "van hecke"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["فان هيكى", "van hecke"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["فان هيك", "van hecke"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["هيل", "hill"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["جيمس هيل", "hill"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["لويس هال", "hall"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["دوسبري هول", "dewsbury-hall"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["دوزبري هول", "dewsbury-hall"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["هيوز", "hughes"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["بوجيل", "bogle"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["بوجل", "bogle"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["بوغل", "bogle"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["جاكيه", "jacquet"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["جيريمي جاكيه", "jacquet"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["موكيلي", "mukiele"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["برانثوايت", "branthwaite"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["بيتروفيتش", "petrovic"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["رايا", "raya"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["كالافيوري", "calafiori"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["فوسكوفيتش", "vuskovic"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["فوسكفيتش", "vuskovic"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["سينيسي", "senesi"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["شادي", "schade"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["شاده", "schade"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["ايزاك", "isak"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["اسحاق", "isak"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["اوديغارد", "odegaard"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["اوديجارد", "odegaard"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["سوبوسلاي", "szoboszlai"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["ماك اليستر", "mac allister"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["جاكبو", "gakpo"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["اماد", "amad"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["ديالو", "amad"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["جواو بيدرو", "joao pedro"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["بيدرو", "joao pedro"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["كوكوريلا", "cucurella"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["كاي هافيرتز", "havertz"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["نيكولاس جاكسون", "n.jackson"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["جاكسون", "n.jackson"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["بيدرو بورو", "porro"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["بورو", "porro"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["ايفانيلسون", "evanilson"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["كلويفرت", "kluivert"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["مونيوز", "munoz"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["مونيوس", "munoz"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["راؤول", "raul"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["خيمينيز", "raul"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["جيبس وايت", "gibbs-white"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["وود", "wood"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["كريس وود", "wood"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["اليسون", "a.becker"],
  // i18n-exempt: football entity phonetic lookup aliases
  ["مارتينيز", "e.martinez"],
];

/**
 * 2026/27 Premier League club shortCode -> Arabic & English club nicknames ONLY.
 * Head coach aliases are derived dynamically from `PL_2026_MANAGERS_BY_CLUB`
 * (`src/lib/studio-managers.ts`) so outdated past-season coaches can NEVER leak in.
 */
const CLUB_SYNONYMS: Record<string, readonly string[]> = {
  // i18n-exempt: football club lookup aliases
  ARS: ["ars", "arsenal", "gunners", "ارسنال", "ارسنل", "الجانرز", "المدفعجيه"],
  // i18n-exempt: football club lookup aliases
  AVL: ["avl", "villa", "aston villa", "استون فيلا", "فيلا", "الفيلانز"],
  // i18n-exempt: football club lookup aliases
  BHA: ["bha", "brighton", "برايتون"],
  // i18n-exempt: football club lookup aliases
  BOU: ["bou", "bournemouth", "بورنموث"],
  // i18n-exempt: football club lookup aliases
  BRE: ["bre", "brentford", "برينتفورد", "برنتفورد"],
  // i18n-exempt: football club lookup aliases
  CHE: ["che", "chelsea", "blues", "تشيلسي", "البلوز"],
  // i18n-exempt: football club lookup aliases
  COV: ["cov", "coventry", "coventry city", "كوفنتري", "كوفنتري سيتي"],
  // i18n-exempt: football club lookup aliases
  CRY: ["cry", "palace", "crystal palace", "كريستال بالاس", "بالاس"],
  // i18n-exempt: football club lookup aliases
  EVE: ["eve", "everton", "ايفرتون"],
  // i18n-exempt: football club lookup aliases
  FUL: ["ful", "fulham", "فولهام", "فولام"],
  // i18n-exempt: football club lookup aliases
  HUL: ["hul", "hull", "hull city", "هال", "هال سيتي"],
  // i18n-exempt: football club lookup aliases
  IPS: ["ips", "ipswich", "ipswich town", "ابسويتش", "ايبسويتش"],
  // i18n-exempt: football club lookup aliases
  LEE: ["lee", "leeds", "leeds united", "ليدز", "ليدز يونايتد"],
  // i18n-exempt: football club lookup aliases
  LIV: ["liv", "liverpool", "reds", "ليفربول", "الليفر", "الريدز"],
  // i18n-exempt: football club lookup aliases
  MCI: ["mci", "man city", "city", "السيتي", "مان سيتي", "مانشستر سيتي", "سيتي"],
  // i18n-exempt: football club lookup aliases
  MUN: ["mun", "man utd", "united", "يونايتد", "اليونايتد", "مان يونايتد", "مانشستر يونايتد"],
  // i18n-exempt: football club lookup aliases
  NEW: ["new", "newcastle", "نيوكاسل"],
  // i18n-exempt: football club lookup aliases
  NFO: ["nfo", "forest", "nottingham", "نوتنجهام", "فورست", "نوتنغهام"],
  // i18n-exempt: football club lookup aliases
  SUN: ["sun", "sunderland", "سندرلاند"],
  // i18n-exempt: football club lookup aliases
  TOT: ["tot", "spurs", "tottenham", "توتنهام", "السبيرز", "سبيرز"],
};

/** Extra Arabic phonetic spellings for verified 2026/27 head coaches from `PL_2026_MANAGERS_BY_CLUB`. */
const VERIFIED_2026_COACH_EXTRA_AR: Record<string, readonly string[]> = {
  // i18n-exempt: verified 2026/27 PL manager phonetic aliases
  CHE: ["الونسو", "شابي الونسو", "تشابي"],
  // i18n-exempt: verified 2026/27 PL manager phonetic aliases
  MCI: ["ماريسكا", "انزو ماريسكا"],
  // i18n-exempt: verified 2026/27 PL manager phonetic aliases
  LIV: ["ايرولا", "ايراولا"],
  // i18n-exempt: verified 2026/27 PL manager phonetic aliases
  MUN: ["بوتشيتينو", "بوكيتينو", "بوشيتينو"],
  // i18n-exempt: verified 2026/27 PL manager phonetic aliases
  TOT: ["دي زيربي", "ديزيربي"],
  // i18n-exempt: verified 2026/27 PL manager phonetic aliases
  NFO: ["غلاسنر", "جلاسنر"],
  // i18n-exempt: verified 2026/27 PL manager phonetic aliases
  NEW: ["يايسله", "جيسله"],
  // i18n-exempt: verified 2026/27 PL manager phonetic aliases
  COV: ["لامبارد"],
  // i18n-exempt: verified 2026/27 PL manager phonetic aliases
  CRY: ["توماس فرانك"],
  // i18n-exempt: verified 2026/27 PL manager phonetic aliases
  FUL: ["اربيلوا"],
  // i18n-exempt: verified 2026/27 PL manager phonetic aliases
  HUL: ["ياكيروفيتش", "جاكيروفيتش"],
  // i18n-exempt: verified 2026/27 PL manager phonetic aliases
  IPS: ["اونيل", "جاري اونيل", "غاري اونيل"],
  // i18n-exempt: verified 2026/27 PL manager phonetic aliases
  LEE: ["فاركه", "فاركي"],
  // i18n-exempt: verified 2026/27 PL manager phonetic aliases
  SUN: ["لو بريس", "لوبريس"],
};

function getVerifiedCoachAliases(shortCode: string): string[] {
  const entry = PL_2026_MANAGERS_BY_CLUB[shortCode];
  if (!entry) return [];
  const raw = [
    entry.displayName,
    entry.fullName,
    entry.nameAr,
    ...(VERIFIED_2026_COACH_EXTRA_AR[shortCode] ?? []),
  ];
  const out = new Set<string>();
  for (const item of raw) {
    const norm = normalizeLatinKey(item);
    if (norm.length >= 4) out.add(norm);
    // Add surname token for multi-word names when distinct (>= 4 chars, avoiding ambiguous first names like "frank"/"marco")
    const parts = norm.split(/\s+/);
    const last = parts.at(-1);
    if (last && last.length >= 5) out.add(last);
  }
  return Array.from(out);
}

/** Well-known former/overseas stars flagged ONLY if absent from live 2026/27 PL database. */
const NOTABLE_FORMER_STARS: ReadonlyArray<{
  canonical: string;
  aliases: readonly string[];
}> = [
  // i18n-exempt: former star name detection for anti-hallucination guard
  { canonical: "Mohamed Salah", aliases: ["صلاح", "محمد صلاح", "salah", "mo salah"] },
  // i18n-exempt: former star name detection for anti-hallucination guard
  { canonical: "Son Heung-min", aliases: ["سون", "هيونغ مين سون", "son", "heung min son"] },
  // i18n-exempt: former star name detection for anti-hallucination guard
  { canonical: "Kevin De Bruyne", aliases: ["دي بروين", "ديبروين", "kdb", "de bruyne"] },
  // i18n-exempt: former star name detection for anti-hallucination guard
  { canonical: "Trent Alexander-Arnold", aliases: ["ارنولد", "ترينت", "taa", "alexander-arnold", "trent"] },
  // i18n-exempt: former star name detection for anti-hallucination guard
  { canonical: "Luis Díaz", aliases: ["لويس دياز", "دياز", "luis diaz"] },
  // i18n-exempt: former star name detection for anti-hallucination guard
  { canonical: "Darwin Núñez", aliases: ["نونيز", "داروين", "nunez", "darwin"] },
  // i18n-exempt: former star name detection for anti-hallucination guard
  { canonical: "Marcus Rashford", aliases: ["راشفورد", "rashford"] },
  // i18n-exempt: former star name detection for anti-hallucination guard
  { canonical: "Harry Kane", aliases: ["هاري كين", "كين", "kane", "harry kane"] },
];

const STOP_WORDS = new Set<string>([
  // Arabic common & FPL filler words
  "مين", "من", "في", "على", "علي", "عن", "مع", "الي", "الى", "هو", "هي", "هم",
  "انا", "انت", "ايه", "اي", "ليه", "ازاي", "كيف", "متي", "امتي", "فين", "هل",
  "لو", "ولا", "او", "و", "بس", "جدا", "قوي", "ممكن", "عايز", "اريد", "عندي",
  "معايا", "فريقي", "تشكيلتي", "الجوله", "جوله", "الجايه", "القادمه", "الحاليه",
  "دي", "هذا", "هذه", "اللي", "بين", "افضل", "احسن", "اقوي", "ارخص", "اعلي",
  "تحت", "فوق", "اقل", "اكثر", "اكتر", "مليون", "سعر", "سعره", "اسعار", "تبديل",
  "تبديلات", "تبديلين", "بيع", "ابيع", "شراء", "اشتري", "اجيب", "كابتن", "اكبتن",
  "كابتنه", "دكه", "الدكه", "تشكيله", "مباراه", "مباريات", "ماتش", "ماتشات",
  "جدول", "جولات", "النهارده", "الليله", "بكره", "استني", "اصبر", "سالب", "ماينص",
  "نقطه", "نقاط", "ترتيب", "ترتيبي", "مؤتمر", "المؤتمر", "مؤتمرات", "قال", "صرح",
  "اصابه", "مصاب", "موقوف", "انذار", "انذارات", "ديفكون", "ديفرينشال", "ديفرنشال",
  "ملكيه", "ملكيته", "شيبس", "وايلدكارد", "وايلد", "كارد", "فري", "هيت", "بنش",
  "بوست", "تريبل", "حارس", "حراس", "مدافع", "مدافعين", "وسط", "مهاجم", "مهاجمين",
  "لاعب", "لاعيبه", "لاعبين", "تاني", "التاني", "الاول", "ضدي", "اخطر", "قيم",
  "قارن", "قارنلي", "مقارنه", "بديل", "بدائل", "بدال", "مكانه", "اقترحت", "اقترحتش",
  "لدي", "ثلاث", "ثلاثه", "هيلعب", "اساسي", "احتياطي", "روتيشن",
  // English common & FPL filler words
  "who", "what", "when", "where", "why", "how", "should", "could", "would",
  "can", "will", "the", "this", "that", "these", "those", "for", "with", "from",
  "into", "about", "between", "and", "or", "but", "not", "best", "good", "better",
  "top", "buy", "sell", "get", "bring", "keep", "hold", "start", "bench", "play",
  "captain", "vice", "transfer", "transfers", "move", "moves", "hit", "hits",
  "team", "squad", "lineup", "player", "players", "midfielder", "defender",
  "forward", "goalkeeper", "keeper", "gk", "gkp", "def", "mid", "fwd", "under",
  "below", "over", "above", "price", "prices", "rise", "fall", "drop", "tonight",
  "next", "week", "gameweek", "gw", "gws", "fixtures", "fixture", "fdr", "chip",
  "chips", "wildcard", "free", "bench", "boost", "triple", "wc", "fh", "bb", "tc",
  "compare", "vs", "versus", "rate", "audit", "live", "rank", "threats", "threat",
  "press", "conference", "news", "leak", "leaks", "injury", "injured", "fit",
  "yellow", "card", "cards", "suspended", "differential", "diff", "defcon", "oop",
  "my", "me", "i", "is", "are", "was", "be", "have", "has", "do", "does", "did",
  "worth", "taking", "wait", "now", "today", "said", "say", "about", "any",
]);

function normalizeLatinKey(input: string): string {
  return normalizeSearchToken(input)
    .replace(/ß/g, "s")
    .replace(/ø/g, "o")
    .replace(/đ/g, "d")
    .replace(/ł/g, "l")
    .replace(/[^\p{L}\p{N}\s.-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function stripArabicPrefix(token: string): string[] {
  const variants = new Set<string>([token]);
  if (!/[\u0600-\u06FF]/.test(token)) return [token];

  // Compound prefixes: وال، بال، كال، فال، لل
  for (const pre of ["وال", "بال", "كال", "فال", "لل"]) {
    if (token.startsWith(pre) && token.length - pre.length >= 3) {
      variants.add(token.slice(pre.length));
    }
  }
  // Definite article ال
  if (token.startsWith("ال") && token.length >= 5) {
    variants.add(token.slice(2));
  }
  // Single-letter proclitics: و، ب، ل، ف، ك
  for (const ch of ["و", "ب", "ل", "ف", "ك"]) {
    if (token.startsWith(ch) && token.length >= 4) {
      const stripped = token.slice(1);
      variants.add(stripped);
      if (stripped.startsWith("ال") && stripped.length >= 5) {
        variants.add(stripped.slice(2));
      }
    }
  }
  return Array.from(variants);
}

/** Fast bounded Levenshtein edit distance (exits early once exceeding `maxDist`). */
function boundedEditDistance(a: string, b: string, maxDist: number): number {
  if (a === b) return 0;
  const lenA = a.length;
  const lenB = b.length;
  if (Math.abs(lenA - lenB) > maxDist) return maxDist + 1;
  if (lenA === 0) return lenB;
  if (lenB === 0) return lenA;

  let prev = new Array<number>(lenB + 1);
  let curr = new Array<number>(lenB + 1);
  for (let j = 0; j <= lenB; j++) prev[j] = j;

  for (let i = 1; i <= lenA; i++) {
    curr[0] = i;
    let rowMin = i;
    const chA = a.charCodeAt(i - 1);
    for (let j = 1; j <= lenB; j++) {
      const cost = chA === b.charCodeAt(j - 1) ? 0 : 1;
      const val = Math.min(
        prev[j]! + 1,
        curr[j - 1]! + 1,
        prev[j - 1]! + cost
      );
      curr[j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[lenB]!;
}

type IndexedPlayer = {
  player: PlannerPlayer;
  webKey: string;
  secondKey: string;
  fullKey: string;
  surnameParts: string[];
  fuzzyTargets: string[];
  arabicKeys: string[];
  aliasTargets: string[];
};

type CachedIndex = {
  playersRef: PlannerPlayer[];
  indexed: IndexedPlayer[];
  aliasLookup: Map<string, string>;
};

let cachedIndex: CachedIndex | null = null;

function buildPlayerIndex(players: PlannerPlayer[]): CachedIndex {
  if (cachedIndex && cachedIndex.playersRef === players) {
    return cachedIndex;
  }

  const aliasLookup = new Map<string, string>();
  for (const [alias, target] of EXTRA_PLAYER_ALIASES) {
    aliasLookup.set(normalizeLatinKey(alias), normalizeLatinKey(target));
  }

  const indexed: IndexedPlayer[] = players.map((player) => {
    const webKey = normalizeLatinKey(player.webName);
    const secondKey = normalizeLatinKey(player.secondName ?? "");
    const fullKey = normalizeLatinKey(
      `${player.firstName ?? ""} ${player.secondName ?? ""}`
    );

    // Surname/webName parts ONLY (explicitly excludes firstName so "Will Hughes" / "Will Dennis"
    // never collide with surnames like "Hill").
    const surnamePartSet = new Set<string>();
    for (const raw of `${webKey} ${secondKey}`.split(/[\s.-]+/)) {
      if (raw.length >= 3) surnamePartSet.add(raw);
    }

    const arFallback = playerArabicFallback(player.webName, player.webNameAr);
    const arabicKeys: string[] = [];
    if (arFallback) {
      const normAr = normalizeLatinKey(arFallback);
      if (normAr) {
        arabicKeys.push(normAr);
        for (const piece of normAr.split(/\s+/)) {
          if (piece.length >= 3 && piece !== normAr) arabicKeys.push(piece);
        }
      }
    }

    const aliasTargets: string[] = [];
    for (const [aliasKey, targetKey] of aliasLookup.entries()) {
      if (
        webKey === targetKey ||
        secondKey === targetKey ||
        (targetKey.includes(" ") && fullKey.includes(targetKey)) ||
        surnamePartSet.has(targetKey)
      ) {
        aliasTargets.push(aliasKey);
      }
    }

    // Dedicated fuzzy-match target pool:
    // - Full webName / secondName (>= 4 chars)
    // - Surname sub-parts ONLY when >= 5 chars (blocks 4-letter compound pieces like "hall" in "Dewsbury-Hall")
    // - Arabic keys & aliases (>= 4 chars)
    // - NEVER includes firstName tokens ("Will", "Ben", "Jack", etc.)
    const fuzzyTargetSet = new Set<string>();
    if (webKey.length >= 4) fuzzyTargetSet.add(webKey);
    if (secondKey.length >= 4) fuzzyTargetSet.add(secondKey);
    for (const sp of surnamePartSet) {
      if (sp.length >= 5) fuzzyTargetSet.add(sp);
    }
    for (const ak of arabicKeys) {
      if (ak.length >= 4) fuzzyTargetSet.add(ak);
    }
    for (const al of aliasTargets) {
      if (al.length >= 4) fuzzyTargetSet.add(al);
    }

    return {
      player,
      webKey,
      secondKey,
      fullKey,
      surnameParts: Array.from(surnamePartSet),
      fuzzyTargets: Array.from(fuzzyTargetSet),
      arabicKeys,
      aliasTargets,
    };
  });

  cachedIndex = { playersRef: players, indexed, aliasLookup };
  return cachedIndex;
}

export type ResolvedPlayerMatch = {
  playerId: number;
  webName: string;
  teamShort: string;
  positionId: AskPositionId;
  priceTenths: number;
  ownershipPct: number;
  isOwned: boolean;
  confidence: "exact" | "fuzzy";
  score: number;
};

export type ResolvedClubMatch = {
  teamId: number;
  shortName: string;
  name: string;
};

export type ExtractedQueryConstraints = {
  positionId: AskPositionId | null;
  maxPriceTenths: number | null;
  maxOwnershipPct: number | null;
  horizonGws: number | null;
  requestedGwId: number | null;
  mentionsHit: boolean;
  mentionsDifferential: boolean;
  mentionsPriceTiming: boolean;
  mentionsPressOrLineups: boolean;
  mentionsLiveRank: boolean;
  detectedChip: "WC" | "FH" | "BB" | "TC" | null;
};

export type ResolvedAskEntities = {
  players: ResolvedPlayerMatch[];
  clubs: ResolvedClubMatch[];
  nonPlStarsMentioned: string[];
  constraints: ExtractedQueryConstraints;
};

function easternArabicToWestern(input: string): string {
  return input.replace(/[٠-٩]/g, (d) =>
    String("٠١٢٣٤٥٦٧٨٩".indexOf(d))
  );
}

function extractConstraints(rawMessage: string): ExtractedQueryConstraints {
  const asciiDigits = easternArabicToWestern(rawMessage);
  const norm = normalizeLatinKey(asciiDigits);

  // Position
  let positionId: AskPositionId | null = null;
  if (/(?:^|\s)(?:حارس|حراس|goalkeeper|keeper|gkp|gk)(?:\s|$)/i.test(norm)) {
    positionId = 1;
  } else if (/(?:^|\s)(?:مدافع|مدافعين|دفاع|defender|defenders|def)(?:\s|$)/i.test(norm)) {
    positionId = 2;
  } else if (/(?:^|\s)(?:وسط|نص ملعب|خط وسط|midfielder|midfielders|mid)(?:\s|$)/i.test(norm)) {
    positionId = 3;
  } else if (/(?:^|\s)(?:مهاجم|مهاجمين|هجوم|forward|forwards|striker|strikers|fwd)(?:\s|$)/i.test(norm)) {
    positionId = 4;
  }

  // Max price e.g. "تحت 7.5 مليون", "اقل من 6 مليون", "under 7.5m", "under £8m"
  let maxPriceTenths: number | null = null;
  const priceMatch = asciiDigits.match(
    /(?:تحت|أقل من|اقل من|بحد أقصى|بحد اقصى|بميزانية|بميزانيه|under|below|max|<=|less than)\s*£?\s*(\d{1,2}(?:\.\d)?)\s*(?:m|مليون|م)?/i
  );
  if (priceMatch?.[1]) {
    const val = Number(priceMatch[1]);
    if (Number.isFinite(val) && val >= 3.5 && val <= 17.5) {
      maxPriceTenths = Math.round(val * 10);
    }
  }

  // Ownership cap e.g. "ملكيته أقل من 10%", "under 15% owned"
  let maxOwnershipPct: number | null = null;
  const ownMatch = asciiDigits.match(
    /(?:ملكيته|ملكية|ملكيه|ownership|owned)\s*(?:أقل من|اقل من|تحت|under|below|<|<=)?\s*(\d{1,2}(?:\.\d)?)\s*%/i
  );
  if (ownMatch?.[1]) {
    const val = Number(ownMatch[1]);
    if (Number.isFinite(val) && val >= 1 && val <= 60) {
      maxOwnershipPct = val;
    }
  }

  // Horizon GWs e.g. "5 جولات", "next 6 gws"
  let horizonGws: number | null = null;
  const horizonMatch = asciiDigits.match(
    /(?:الـ?\s*|next\s+)(\d{1,2})\s*(?:جولات|جوله|جولة|gws|gameweeks|weeks)/i
  );
  if (horizonMatch?.[1]) {
    const val = Number(horizonMatch[1]);
    if (Number.isInteger(val) && val >= 2 && val <= 10) {
      horizonGws = val;
    }
  }

  // Specific GW e.g. "الجولة 17" / "gw17" / "gw 17"
  let requestedGwId: number | null = null;
  const gwMatch = asciiDigits.match(/(?:الجولة|الجوله|جولة|جوله|gw|gameweek)\s*(\d{1,2})\b/i);
  if (gwMatch?.[1]) {
    const val = Number(gwMatch[1]);
    if (Number.isInteger(val) && val >= 1 && val <= 38) {
      requestedGwId = val;
    }
  }

  const mentionsHit =
    /(?:سالب\s*4|سالب\s*8|ماينص\s*4|-4\b|-8\b|\bhit\b|\bhits\b|خصم نقاط)/i.test(
      asciiDigits
    );
  const mentionsDifferential =
    /(?:ديفرينشال|ديفرنشال|مختلف|مغامره|مغامرة|differential|\bpunt\b)/i.test(norm);
  const mentionsPriceTiming =
    /(?:سعره|السعر|الاسعار|الأسعار|هيغلي|هيغلى|هيرتفع|هينزل|تغيير الاسعار|تغير الاسعار|price rise|price drop|price change|tonight|الليله|الليلة)/i.test(
      norm
    );
  const paddedNorm = ` ${norm} `;
  const mentionsVerifiedCoach = Object.keys(PL_2026_MANAGERS_BY_CLUB).some(
    (code) =>
      getVerifiedCoachAliases(code).some((alias) =>
        paddedNorm.includes(` ${alias} `)
      )
  );
  const mentionsPressOrLineups =
    mentionsVerifiedCoach ||
    /(?:مؤتمر|المؤتمر|مؤتمرات|صرح|قال ايه|قال إيه|تشكيله متوقعه|التشكيله المتوقعه|تشكيل متوقع|التشكيل المتوقع|هيلعب اساسي|اساسي|تسريب|تسريبات|ملاحظات الدكتور|مقال|مقالات|اخبار الفريق|أخبار الفريق|press conference|predicted lineup|starting xi|start\?|leak|leaks|team news|doctor's note|doctor note|article|articles)/i.test(
      norm
    );
  const mentionsLiveRank =
    /(?:ترتيبي|اللايف|مباشر|سهم اخضر|سهم احمر|تهديد|اخطر لاعب ضدي|لو .* سجل|لو .* جاب|ماذا لو|live rank|green arrow|red arrow|safety score|what if|threats)/i.test(
      norm
    );

  let detectedChip: "WC" | "FH" | "BB" | "TC" | null = null;
  if (/(?:وايلد\s*كارد|وايلدكارد|wildcard|\bwc\b)/i.test(norm)) {
    detectedChip = "WC";
  } else if (/(?:فري\s*هيت|فريهيت|free\s*hit|\bfh\b)/i.test(norm)) {
    detectedChip = "FH";
  } else if (/(?:بنش\s*بوست|بينش\s*بوست|bench\s*boost|\bbb\b)/i.test(norm)) {
    detectedChip = "BB";
  } else if (/(?:تريبل\s*كابتن|تربل\s*كابتن|triple\s*captain|\btc\b)/i.test(norm)) {
    detectedChip = "TC";
  }

  return {
    positionId,
    maxPriceTenths,
    maxOwnershipPct,
    horizonGws,
    requestedGwId,
    mentionsHit,
    mentionsDifferential,
    mentionsPriceTiming,
    mentionsPressOrLineups,
    mentionsLiveRank,
    detectedChip,
  };
}

/**
 * Resolves players, clubs, departed stars, and constraints from a free-text
 * Arabic or English FPL question against the live 2026/27 `PlannerDataset`.
 */
export function resolveAskEntities(params: {
  message: string;
  dataset: PlannerDataset;
  ownedPlayerIds?: ReadonlySet<number>;
}): ResolvedAskEntities {
  const { message, dataset, ownedPlayerIds } = params;
  const owned = ownedPlayerIds ?? new Set<number>();
  const { indexed } = buildPlayerIndex(dataset.players);
  const normMsg = normalizeLatinKey(easternArabicToWestern(message));
  const paddedMsg = ` ${normMsg} `;

  // 1. Resolve clubs from synonyms + dataset.teams names
  const matchedClubs: ResolvedClubMatch[] = [];
  const seenTeamIds = new Set<number>();
  const matchedClubTokens = new Set<string>();
  const rawTokens = normMsg.split(/\s+/).filter(Boolean);
  const expandedTokens = new Set<string>();
  for (const tok of rawTokens) {
    for (const v of stripArabicPrefix(tok)) {
      if (v.length >= 2) expandedTokens.add(v);
    }
  }

  for (const team of dataset.teams) {
    const code = team.shortName.toUpperCase();
    const syns = new Set<string>([
      normalizeLatinKey(team.shortName),
      normalizeLatinKey(team.name),
      ...(team.nameAr ? [normalizeLatinKey(team.nameAr)] : []),
      ...(CLUB_SYNONYMS[code] ?? []).map((s) => normalizeLatinKey(s)),
      ...getVerifiedCoachAliases(code),
    ]);

    let hit = false;
    for (const syn of syns) {
      if (!syn || syn.length < 3) continue;
      if (syn.includes(" ")) {
        if (paddedMsg.includes(` ${syn} `)) {
          hit = true;
          matchedClubTokens.add(syn);
          for (const piece of syn.split(/\s+/)) {
            if (piece.length >= 3) matchedClubTokens.add(piece);
          }
          break;
        }
      } else if (expandedTokens.has(syn)) {
        hit = true;
        matchedClubTokens.add(syn);
        break;
      }
    }

    if (hit && !seenTeamIds.has(team.id)) {
      seenTeamIds.add(team.id);
      matchedClubs.push({
        teamId: team.id,
        shortName: team.shortName,
        name: team.name,
      });
    }
  }

  // 2. Build candidate n-grams (unigrams + bigrams) stripped of Arabic prefixes & stop words
  const candidateTokens = new Set<string>();
  for (let i = 0; i < rawTokens.length; i++) {
    const t1 = rawTokens[i]!;
    for (const v1 of stripArabicPrefix(t1)) {
      if (v1.length >= 3 && !STOP_WORDS.has(v1) && !/^\d+$/.test(v1)) {
        candidateTokens.add(v1);
      }
    }
    if (i + 1 < rawTokens.length) {
      const t2 = rawTokens[i + 1]!;
      const bigram = `${stripArabicPrefix(t1).at(-1) ?? t1} ${stripArabicPrefix(t2).at(-1) ?? t2}`;
      if (bigram.length >= 6) candidateTokens.add(bigram);
      const rawBigram = `${t1} ${t2}`;
      if (rawBigram.length >= 6) candidateTokens.add(rawBigram);
    }
  }

  // 2b. Identify tokens that ALREADY match an exact player identity so fuzzy edit-distance
  // NEVER runs on them to spawn ghost lookalikes (e.g. "Hill" -> "Hall" / "Dewsbury-Hall" / "Will Hughes").
  const exactMatchedTokens = new Set<string>();
  for (const tok of candidateTokens) {
    for (const entry of indexed) {
      if (
        tok === entry.webKey ||
        tok === entry.secondKey ||
        entry.surnameParts.includes(tok) ||
        entry.arabicKeys.includes(tok) ||
        entry.aliasTargets.includes(tok)
      ) {
        exactMatchedTokens.add(tok);
        break;
      }
    }
  }

  // 3. Score each indexed player against query phrases & tokens
  const scored: ResolvedPlayerMatch[] = [];

  for (const entry of indexed) {
    let bestScore = 0;
    let confidence: "exact" | "fuzzy" = "fuzzy";

    // Exact phrase hits (highest priority: full webName, full Arabic name, or alias phrase)
    if (entry.webKey.length >= 3 && paddedMsg.includes(` ${entry.webKey} `)) {
      bestScore = Math.max(bestScore, 120);
      confidence = "exact";
    }
    if (
      entry.secondKey.length >= 4 &&
      entry.secondKey !== entry.webKey &&
      paddedMsg.includes(` ${entry.secondKey} `)
    ) {
      bestScore = Math.max(bestScore, 118);
      confidence = "exact";
    }
    for (const ak of entry.arabicKeys) {
      if (ak.length >= 3 && paddedMsg.includes(` ${ak} `)) {
        bestScore = Math.max(bestScore, 120);
        confidence = "exact";
      }
    }
    for (const alias of entry.aliasTargets) {
      if (alias.length >= 3 && paddedMsg.includes(` ${alias} `)) {
        bestScore = Math.max(bestScore, 118);
        confidence = "exact";
      }
    }

    // Token-level exact & fuzzy matching
    for (const tok of candidateTokens) {
      if (
        tok === entry.webKey ||
        tok === entry.secondKey ||
        entry.surnameParts.includes(tok) ||
        entry.arabicKeys.includes(tok) ||
        entry.aliasTargets.includes(tok)
      ) {
        bestScore = Math.max(bestScore, 112);
        confidence = "exact";
        continue;
      }

      // Skip fuzzy if this token (or any sub-word inside a bigram) already resolved exactly
      // to a player, a club synonym, or a stop word.
      if (exactMatchedTokens.has(tok) || matchedClubTokens.has(tok)) continue;
      if (tok.includes(" ")) {
        const words = tok.split(/\s+/);
        if (
          words.some(
            (w) =>
              STOP_WORDS.has(w) ||
              exactMatchedTokens.has(w) ||
              matchedClubTokens.has(w)
          )
        ) {
          continue;
        }
      }

      const tokIsAr = /[\u0600-\u06FF]/.test(tok);
      // Short 4-letter Latin tokens ("hill", "hall", "wood", "cash") have too many
      // 1-edit-distance distinct names; require >= 5 chars for Latin fuzzy (>= 4 for Arabic).
      const minFuzzyLen = tokIsAr ? 4 : 5;
      if (tok.length < minFuzzyLen) continue;
      const maxDist = tokIsAr
        ? tok.length >= 6
          ? 2
          : 1
        : tok.length >= 7
          ? 2
          : 1;

      for (const target of entry.fuzzyTargets) {
        const targetIsAr = /[\u0600-\u06FF]/.test(target);
        if (tokIsAr !== targetIsAr) continue;

        const dist = boundedEditDistance(tok, target, maxDist);
        if (dist <= maxDist) {
          const fuzzyScore = dist === 1 ? 86 : 74;
          if (fuzzyScore > bestScore) {
            bestScore = fuzzyScore;
          }
        }
      }
    }

    if (bestScore <= 0) continue;

    const isOwned = owned.has(entry.player.id);
    const ownPct = entry.player.selectedByPercent ?? 0;
    const clubBoost = seenTeamIds.has(entry.player.team.id) ? 14 : 0;
    const squadBoost = isOwned ? 36 : 0;
    const popularityBoost = Math.min(20, Math.log10(ownPct + 1) * 10);
    const activeBoost = entry.player.minutes > 0 || entry.player.totalPoints > 0 ? 6 : 0;

    scored.push({
      playerId: entry.player.id,
      webName: entry.player.webName,
      teamShort: entry.player.team.shortName,
      positionId: entry.player.position.id as AskPositionId,
      priceTenths: entry.player.nowCost,
      ownershipPct: ownPct,
      isOwned,
      confidence,
      score: Math.round(bestScore + squadBoost + clubBoost + popularityBoost + activeBoost),
    });
  }

  scored.sort((a, b) => b.score - a.score);

  // Keep up to 8 top distinct player matches
  const topPlayers = scored.slice(0, 8);

  // 4. Detect notable former/non-PL stars ONLY when not matched as an active PL player
  const nonPlStarsMentioned: string[] = [];
  for (const star of NOTABLE_FORMER_STARS) {
    const matchedAlias = star.aliases.some((alias) => {
      const key = normalizeLatinKey(alias);
      return (
        paddedMsg.includes(` ${key} `) ||
        expandedTokens.has(key)
      );
    });
    if (!matchedAlias) continue;

    // Confirm no active player in dataset actually has this surname
    const lastToken = normalizeLatinKey(star.canonical.split(" ").at(-1) ?? "");
    const existsInDataset = indexed.some(
      (entry) =>
        entry.webKey.includes(lastToken) || entry.fullKey.includes(lastToken)
    );
    if (!existsInDataset) {
      nonPlStarsMentioned.push(star.canonical);
    }
  }

  return {
    players: topPlayers,
    clubs: matchedClubs.slice(0, 4),
    nonPlStarsMentioned,
    constraints: extractConstraints(message),
  };
}

/**
 * Resolves a single player name or ID query string (used when the LLM passes
 * a player name string inside a tool argument).
 */
export function resolveSinglePlayerId(params: {
  query: string | number;
  dataset: PlannerDataset;
  ownedPlayerIds?: ReadonlySet<number>;
}): PlannerPlayer | null {
  if (typeof params.query === "number" && Number.isInteger(params.query)) {
    return params.dataset.players.find((p) => p.id === params.query) ?? null;
  }
  const text = String(params.query ?? "").trim();
  if (!text) return null;
  const asNum = Number(text);
  if (Number.isInteger(asNum) && asNum > 0) {
    const direct = params.dataset.players.find((p) => p.id === asNum);
    if (direct) return direct;
  }
  const resolved = resolveAskEntities({
    message: text,
    dataset: params.dataset,
    ownedPlayerIds: params.ownedPlayerIds,
  });
  const top = resolved.players[0];
  if (!top) return null;
  return params.dataset.players.find((p) => p.id === top.playerId) ?? null;
}
