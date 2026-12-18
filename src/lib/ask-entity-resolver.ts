import { normalizeSearchToken, playerArabicFallback } from "@/lib/player-names";
import type { PlannerDataset, PlannerPlayer } from "@/lib/planner-types";
import { PL_2026_MANAGERS_BY_CLUB } from "@/lib/studio-managers";
import type { AskChipCode, AskPositionId, AskScoutSortBy } from "@/lib/ask-types";

/**
 * Bilingual Arabic/English/Franco FPL Entity & Constraint Resolver 2.0.
 *
 * Key invariants enforced deterministically in `< 3ms` against the live 2026/27
 * `PlannerDataset`:
 * 1) Multi-word player phrases (e.g. "بيدرو نيتو", "بيدرو بورو", "برونو غيماريش",
 *    "بن وايت", "لويس هال", "فان هيكي") match FIRST and consume their token span
 *    so sub-words ("بيدرو", "برونو", "فان", "هال", "وايت") NEVER spawn wrong players
 *    or false club tags.
 * 2) Multi-word club names ("Hull City", "Coventry City", "Leeds United", "هال سيتي")
 *    consume their span before single-word club nicknames ("city", "united", "سيتي").
 * 3) Ambiguous 3-letter codes ("NEW", "SUN", "EVE", "LEE", "HUL") ONLY match clubs
 *    when written in UPPERCASE in the raw message (preventing "new defender" -> NEW).
 * 4) Fuzzy edit-distance requires `>= 5` chars for BOTH Arabic and Latin (blocking
 *    "رأيك" -> Raya/Rice) and skips tokens that already matched a player, club,
 *    stop word, or departed star.
 * 5) Competing active homonyms (e.g. `Muñoz NFO` vs `Munoz LIV`, `Gomez BHA` vs
 *    `Gomez LIV`, `Martinez CHE` vs `Martinez MUN`) are explicitly surfaced in
 *    `ambiguousMatches` and support `preferOwned: "prefer" | "avoid" | "neutral"`.
 */

type PlayerAliasSpec = {
  /** Normalized alias text (Arabic or Latin). */
  alias: string;
  /** Target canonical webName key (normalized via `normalizeLatinKey`). */
  targetWebKey: string;
  /** Optional club shortName to disambiguate when two players share the same webName. */
  teamShort?: string;
};

/**
 * Extra phonetic / colloquial Arabic & Latin spellings -> canonical webName key.
 * All targetWebKeys are verified against live 2026/27 `PlannerPlayer.webName` values
 * (and checked automatically in `scripts/ask-check.ts`).
 */
export const EXTRA_PLAYER_ALIASES: ReadonlyArray<PlayerAliasSpec> = [
  // ── Haaland / Palmer / Saka / Isak / Wirtz ─────────────────────────────
  // i18n-exempt: football entity phonetic lookup aliases
  { alias: "هالند", targetWebKey: "haaland" },
  { alias: "ايرلينج", targetWebKey: "haaland" },
  { alias: "ارلينج", targetWebKey: "haaland" },
  { alias: "ايرلينج هالاند", targetWebKey: "haaland" },
  { alias: "هالاند", targetWebKey: "haaland" },
  { alias: "haland", targetWebKey: "haaland" },
  { alias: "كول بالمر", targetWebKey: "palmer", teamShort: "CHE" },
  { alias: "بالمر", targetWebKey: "palmer", teamShort: "CHE" },
  { alias: "بوكايو ساكا", targetWebKey: "saka" },
  { alias: "ايزاك", targetWebKey: "isak" },
  { alias: "ايساك", targetWebKey: "isak" },
  { alias: "اسحاق", targetWebKey: "isak" },
  { alias: "الكسندر ايزاك", targetWebKey: "isak" },
  { alias: "الكسندر ايساك", targetWebKey: "isak" },
  { alias: "فيرتز", targetWebKey: "wirtz" },
  { alias: "فلوريان فيرتز", targetWebKey: "wirtz" },
  { alias: "مارموش", targetWebKey: "marmoush" },
  { alias: "عمر مرموش", targetWebKey: "marmoush" },
  { alias: "عمر مارموش", targetWebKey: "marmoush" },
  { alias: "ريان شرقي", targetWebKey: "cherki" },

  // ── Multi-word / Disambiguated Pedro, Bruno, White, Hall, Van, Martinez, Gomez, Munoz ─
  { alias: "جواو بيدرو", targetWebKey: "joao pedro", teamShort: "CHE" },
  { alias: "جواو بدرو", targetWebKey: "joao pedro", teamShort: "CHE" },
  { alias: "جواو بيدرو", targetWebKey: "joao pedro" },
  { alias: "بيدرو نيتو", targetWebKey: "neto", teamShort: "CHE" },
  { alias: "بيدرو بورو", targetWebKey: "pedro porro", teamShort: "TOT" },
  { alias: "بورو", targetWebKey: "pedro porro", teamShort: "TOT" },
  { alias: "porro", targetWebKey: "pedro porro", teamShort: "TOT" },
  { alias: "برنو", targetWebKey: "b.fernandes", teamShort: "MUN" },
  { alias: "برونو فيرنانديز", targetWebKey: "b.fernandes", teamShort: "MUN" },
  { alias: "برونو فرنانديز", targetWebKey: "b.fernandes", teamShort: "MUN" },
  { alias: "برونو فرناندش", targetWebKey: "b.fernandes", teamShort: "MUN" },
  { alias: "برونو فيرناندش", targetWebKey: "b.fernandes", teamShort: "MUN" },
  { alias: "فرناندش", targetWebKey: "b.fernandes", teamShort: "MUN" },
  { alias: "bruno fernandes", targetWebKey: "b.fernandes", teamShort: "MUN" },
  { alias: "برونو غيماريش", targetWebKey: "bruno g.", teamShort: "ARS" },
  { alias: "برونو جيماريش", targetWebKey: "bruno g.", teamShort: "ARS" },
  { alias: "برونو جيمارايش", targetWebKey: "bruno g.", teamShort: "ARS" },
  { alias: "غيماريش", targetWebKey: "bruno g.", teamShort: "ARS" },
  { alias: "جيماريش", targetWebKey: "bruno g.", teamShort: "ARS" },
  { alias: "bruno guimaraes", targetWebKey: "bruno g.", teamShort: "ARS" },
  { alias: "b.guimaraes", targetWebKey: "bruno g.", teamShort: "ARS" },
  { alias: "ماتيوس فيرنانديز", targetWebKey: "fernandes", teamShort: "TOT" },
  { alias: "ماتيوس فرنانديز", targetWebKey: "fernandes", teamShort: "TOT" },
  { alias: "بن وايت", targetWebKey: "white", teamShort: "ARS" },
  { alias: "بنجامين وايت", targetWebKey: "white", teamShort: "ARS" },
  { alias: "ben white", targetWebKey: "white", teamShort: "ARS" },
  { alias: "جيبس وايت", targetWebKey: "gibbs-white", teamShort: "NFO" },
  { alias: "مورغان غيبس وايت", targetWebKey: "gibbs-white", teamShort: "NFO" },
  { alias: "لويس هال", targetWebKey: "hall", teamShort: "NEW" },
  { alias: "لويس هول", targetWebKey: "hall", teamShort: "NEW" },
  { alias: "هال", targetWebKey: "hall", teamShort: "NEW" },
  { alias: "دوسبري هول", targetWebKey: "dewsbury-hall", teamShort: "EVE" },
  { alias: "دوزبري هول", targetWebKey: "dewsbury-hall", teamShort: "EVE" },
  { alias: "ديوزبري هول", targetWebKey: "dewsbury-hall", teamShort: "EVE" },
  { alias: "جيمس هيل", targetWebKey: "hill", teamShort: "BOU" },
  { alias: "هيل", targetWebKey: "hill", teamShort: "BOU" },
  { alias: "فان هيكي", targetWebKey: "van hecke", teamShort: "TOT" },
  { alias: "فان هيكى", targetWebKey: "van hecke", teamShort: "TOT" },
  { alias: "فان هيك", targetWebKey: "van hecke", teamShort: "TOT" },
  { alias: "فاندايك", targetWebKey: "virgil", teamShort: "LIV" },
  { alias: "فانديك", targetWebKey: "virgil", teamShort: "LIV" },
  { alias: "فان دايك", targetWebKey: "virgil", teamShort: "LIV" },
  { alias: "فيرجيل", targetWebKey: "virgil", teamShort: "LIV" },
  { alias: "فيرجيل فان دايك", targetWebKey: "virgil", teamShort: "LIV" },
  { alias: "van dijk", targetWebKey: "virgil", teamShort: "LIV" },
  { alias: "vvd", targetWebKey: "virgil", teamShort: "LIV" },
  { alias: "فان دي فين", targetWebKey: "van de ven", teamShort: "TOT" },
  { alias: "فان دن بيرج", targetWebKey: "van den berg", teamShort: "BRE" },
  { alias: "فان دن بيرغ", targetWebKey: "van den berg", teamShort: "BRE" },
  { alias: "فان ايفيك", targetWebKey: "van ewijk", teamShort: "COV" },
  { alias: "فان اويك", targetWebKey: "van ewijk", teamShort: "COV" },
  { alias: "اميليانو مارتينيز", targetWebKey: "martinez", teamShort: "CHE" },
  { alias: "ايميليانو مارتينيز", targetWebKey: "martinez", teamShort: "CHE" },
  { alias: "ديبو مارتينيز", targetWebKey: "martinez", teamShort: "CHE" },
  { alias: "ليساندرو مارتينيز", targetWebKey: "martinez", teamShort: "MUN" },
  { alias: "دييغو جوميز", targetWebKey: "gomez", teamShort: "BHA" },
  { alias: "دييجو جوميز", targetWebKey: "gomez", teamShort: "BHA" },
  { alias: "دييغو غوميز", targetWebKey: "gomez", teamShort: "BHA" },
  { alias: "جو جوميز", targetWebKey: "gomez", teamShort: "LIV" },
  { alias: "جو غوميز", targetWebKey: "gomez", teamShort: "LIV" },
  { alias: "جوميز", targetWebKey: "gomez" },
  { alias: "غوميز", targetWebKey: "gomez" },
  { alias: "دانيال مونيوز", targetWebKey: "munoz", teamShort: "NFO" },
  { alias: "دانييل مونيوز", targetWebKey: "munoz", teamShort: "NFO" },
  { alias: "فيكتور مونيوز", targetWebKey: "munoz", teamShort: "LIV" },
  { alias: "مونيوز", targetWebKey: "munoz" },
  { alias: "مونيوس", targetWebKey: "munoz" },
  { alias: "ريس جيمس", targetWebKey: "james", teamShort: "CHE" },
  { alias: "دانييل جيمس", targetWebKey: "james", teamShort: "LEE" },
  { alias: "جيمس", targetWebKey: "james" },
  { alias: "دين هندرسون", targetWebKey: "henderson", teamShort: "CRY" },
  { alias: "جوردان هندرسون", targetWebKey: "henderson", teamShort: "CHE" },
  { alias: "يوريان تيمبر", targetWebKey: "j.timber", teamShort: "ARS" },
  { alias: "جوريان تيمبر", targetWebKey: "j.timber", teamShort: "ARS" },
  { alias: "كوينتين تيمبر", targetWebKey: "timber", teamShort: "CRY" },
  { alias: "انطونيو سيلفا", targetWebKey: "silva", teamShort: "BOU" },
  { alias: "سيلفا", targetWebKey: "silva", teamShort: "BOU" },
  { alias: "سار", targetWebKey: "sarr", teamShort: "CRY" },
  { alias: "اسماعيلا سار", targetWebKey: "sarr", teamShort: "CRY" },
  { alias: "ديكلان رايس", targetWebKey: "rice", teamShort: "ARS" },
  { alias: "دي كلان رايس", targetWebKey: "rice", teamShort: "ARS" },
  { alias: "جابرييل جيسوس", targetWebKey: "g.jesus", teamShort: "ARS" },
  { alias: "غابرييل خيسوس", targetWebKey: "g.jesus", teamShort: "ARS" },
  { alias: "جيسوس", targetWebKey: "g.jesus", teamShort: "ARS" },
  { alias: "خيسوس", targetWebKey: "g.jesus", teamShort: "ARS" },
  { alias: "ايغور جيسوس", targetWebKey: "igor jesus", teamShort: "NFO" },
  { alias: "ايغور خيسوس", targetWebKey: "igor jesus", teamShort: "NFO" },
  { alias: "جواو جوميز", targetWebKey: "gomes", teamShort: "AVL" },
  { alias: "جواو غوميز", targetWebKey: "gomes", teamShort: "AVL" },
  { alias: "دانجو واتارا", targetWebKey: "o.dango", teamShort: "BRE" },
  { alias: "دانغو واتارا", targetWebKey: "o.dango", teamShort: "BRE" },
  { alias: "دانغو", targetWebKey: "o.dango", teamShort: "BRE" },
  { alias: "جايير كونيا", targetWebKey: "jair cunha", teamShort: "NFO" },
  { alias: "ماثيوس كونيا", targetWebKey: "cunha", teamShort: "MUN" },
  { alias: "ماتيوس كونيا", targetWebKey: "cunha", teamShort: "MUN" },

  // ── Colloquial & Phonetic Arabic Variants (Top 2026/27 Stars) ──────────
  { alias: "امبيومو", targetWebKey: "mbeumo" },
  { alias: "مبومو", targetWebKey: "mbeumo" },
  { alias: "مبيمو", targetWebKey: "mbeumo" },
  { alias: "mbuemo", targetWebKey: "mbeumo" },
  { alias: "سمنيو", targetWebKey: "semenyo" },
  { alias: "سيمينو", targetWebKey: "semenyo" },
  { alias: "جروس", targetWebKey: "gross" },
  { alias: "غروس", targetWebKey: "gross" },
  { alias: "جروص", targetWebKey: "gross" },
  { alias: "باسكال جروس", targetWebKey: "gross" },
  { alias: "gross", targetWebKey: "gross" },
  { alias: "gros", targetWebKey: "gross" },
  { alias: "كالفيرت لوين", targetWebKey: "calvert-lewin" },
  { alias: "كالفرت لوين", targetWebKey: "calvert-lewin" },
  { alias: "كالفيرت", targetWebKey: "calvert-lewin" },
  { alias: "دومينيك كالفيرت لوين", targetWebKey: "calvert-lewin" },
  { alias: "dcl", targetWebKey: "calvert-lewin" },
  { alias: "دي كيوبر", targetWebKey: "de cuyper" },
  { alias: "ديكويبر", targetWebKey: "de cuyper" },
  { alias: "محرموفيتش", targetWebKey: "muharemovic" },
  { alias: "موهاريموفيتش", targetWebKey: "muharemovic" },
  { alias: "فوسكوفيتش", targetWebKey: "vuskovic" },
  { alias: "فوسكفيتش", targetWebKey: "vuskovic" },
  { alias: "تزولاكيس", targetWebKey: "tzolakis" },
  { alias: "زولاكيس", targetWebKey: "tzolakis" },
  { alias: "بارنز", targetWebKey: "barnes" },
  { alias: "بارنس", targetWebKey: "barnes" },
  { alias: "هارفي بارنز", targetWebKey: "barnes" },
  { alias: "بوجيل", targetWebKey: "bogle" },
  { alias: "بوجل", targetWebKey: "bogle" },
  { alias: "بوغل", targetWebKey: "bogle" },
  { alias: "ثيينو باري", targetWebKey: "barry" },
  { alias: "ثيرنو باري", targetWebKey: "barry" },
  { alias: "باري", targetWebKey: "barry" },
  { alias: "اجايي", targetWebKey: "ajayi" },
  { alias: "كينسكي", targetWebKey: "kinsky" },
  { alias: "بلومي", targetWebKey: "belloumi" },
  { alias: "بيلومي", targetWebKey: "belloumi" },
  { alias: "جاكيه", targetWebKey: "jacquet" },
  { alias: "جاكيت", targetWebKey: "jacquet" },
  { alias: "جيريمي جاكيه", targetWebKey: "jacquet" },
  { alias: "مانزامبي", targetWebKey: "manzambi" },
  { alias: "رودوني", targetWebKey: "rudoni" },
  { alias: "ماكبيرني", targetWebKey: "mcburnie" },
  { alias: "مكبيرني", targetWebKey: "mcburnie" },
  { alias: "كيليهير", targetWebKey: "kelleher" },
  { alias: "كيلير", targetWebKey: "kelleher" },
  { alias: "لويس بوتر", targetWebKey: "lewis-potter" },
  { alias: "جيهي", targetWebKey: "guehi" },
  { alias: "غيهي", targetWebKey: "guehi" },
  { alias: "اراوخو", targetWebKey: "araujo" },
  { alias: "كايودي", targetWebKey: "kayode" },
  { alias: "شادي", targetWebKey: "schade" },
  { alias: "شاده", targetWebKey: "schade" },
  { alias: "كوستولاس", targetWebKey: "kostoulas" },
  { alias: "اوكافور", targetWebKey: "okafor" },
  { alias: "إيكيتيكي", targetWebKey: "ekitike" },
  { alias: "ايكيتيكي", targetWebKey: "ekitike" },
  { alias: "اكيتيكي", targetWebKey: "ekitike" },
  { alias: "ايكيتيك", targetWebKey: "ekitike" },
  { alias: "شيشكو", targetWebKey: "sesko" },
  { alias: "سيسكو", targetWebKey: "sesko" },
  { alias: "بنجامين سيسكو", targetWebKey: "sesko" },
  { alias: "جابرييل", targetWebKey: "gabriel" },
  { alias: "جبريل", targetWebKey: "gabriel" },
  { alias: "صاليبا", targetWebKey: "saliba" },
  { alias: "فودن", targetWebKey: "foden" },
  { alias: "فيل فودين", targetWebKey: "foden" },
  { alias: "جفارديول", targetWebKey: "gvardiol" },
  { alias: "غوارديول", targetWebKey: "gvardiol" },
  { alias: "واتكنز", targetWebKey: "watkins" },
  { alias: "اولي واتكينز", targetWebKey: "watkins" },
  { alias: "تافيرنييه", targetWebKey: "tavernier" },
  { alias: "تافيرنيه", targetWebKey: "tavernier" },
  { alias: "تافرنير", targetWebKey: "tavernier" },
  { alias: "فريمبونج", targetWebKey: "frimpong" },
  { alias: "فيربروجن", targetWebKey: "verbruggen" },
  { alias: "فيربروجين", targetWebKey: "verbruggen" },
  { alias: "موكيلي", targetWebKey: "mukiele" },
  { alias: "برانثوايت", targetWebKey: "branthwaite" },
  { alias: "بيتروفيتش", targetWebKey: "petrovic" },
  { alias: "رايا", targetWebKey: "raya" },
  { alias: "كالافيوري", targetWebKey: "calafiori" },
  { alias: "سينيسي", targetWebKey: "senesi" },
  { alias: "اوديغارد", targetWebKey: "odegaard" },
  { alias: "اوديجارد", targetWebKey: "odegaard" },
  { alias: "سوبوسلاي", targetWebKey: "szoboszlai" },
  { alias: "ماك اليستر", targetWebKey: "mac allister" },
  { alias: "جاكبو", targetWebKey: "gakpo" },
  { alias: "غاكبو", targetWebKey: "gakpo" },
  { alias: "اماد", targetWebKey: "amad" },
  { alias: "ديالو", targetWebKey: "amad" },
  { alias: "اماد ديالو", targetWebKey: "amad" },
  { alias: "كاي هافيرتز", targetWebKey: "havertz" },
  { alias: "نيكولاس جاكسون", targetWebKey: "n.jackson" },
  { alias: "جاكسون", targetWebKey: "n.jackson" },
  { alias: "ايفانيلسون", targetWebKey: "evanilson" },
  { alias: "كلويفرت", targetWebKey: "kluivert" },
  { alias: "وود", targetWebKey: "wood" },
  { alias: "كريس وود", targetWebKey: "wood" },
  { alias: "اليسون", targetWebKey: "a.becker", teamShort: "LIV" },
  { alias: "اليسون بيكر", targetWebKey: "a.becker", teamShort: "LIV" },
  { alias: "alisson", targetWebKey: "a.becker", teamShort: "LIV" },
  { alias: "رودري", targetWebKey: "rodrigo", teamShort: "MCI" },
  { alias: "rodri", targetWebKey: "rodrigo", teamShort: "MCI" },
  { alias: "دوناروما", targetWebKey: "donnarumma" },
  { alias: "راشفورد", targetWebKey: "rashford" },
  { alias: "ماركوس راشفورد", targetWebKey: "rashford" },
  { alias: "غارناتشو", targetWebKey: "garnacho" },
  { alias: "جارناتشو", targetWebKey: "garnacho" },
  { alias: "باركولا", targetWebKey: "barcola" },
  { alias: "روبرتسون", targetWebKey: "robertson" },
  { alias: "ديلاب", targetWebKey: "delap" },
  { alias: "ليام ديلاب", targetWebKey: "delap" },
  { alias: "تونالي", targetWebKey: "tonali" },
  { alias: "ايلانجا", targetWebKey: "elanga" },
  { alias: "تشاكا", targetWebKey: "xhaka" },
  { alias: "جرانيت تشاكا", targetWebKey: "xhaka" },
  { alias: "استيفاو", targetWebKey: "estevao" },
  { alias: "ايت نوري", targetWebKey: "ait-nouri" },
  { alias: "انزو", targetWebKey: "enzo", teamShort: "MCI" },
  { alias: "انزو فيرنانديز", targetWebKey: "enzo", teamShort: "MCI" },
  { alias: "انزو فرنانديز", targetWebKey: "enzo", teamShort: "MCI" },
  { alias: "روبن دياز", targetWebKey: "ruben", teamShort: "MCI" },
  { alias: "تياغو", targetWebKey: "thiago", teamShort: "BRE" },
  { alias: "ايغور تياغو", targetWebKey: "thiago", teamShort: "BRE" },
  { alias: "ستراند لارسن", targetWebKey: "strand larsen" },
  { alias: "لارسن", targetWebKey: "strand larsen" },
  { alias: "نيكو ويليامز", targetWebKey: "n.williams" },
  { alias: "نيكو ويليامس", targetWebKey: "n.williams" },
  { alias: "كاديوغلو", targetWebKey: "f.kadioglu" },
  { alias: "كاديوجلو", targetWebKey: "f.kadioglu" },
  { alias: "انزو لو في", targetWebKey: "e.le fee" },
  { alias: "مورغان روجرز", targetWebKey: "rogers" },
  { alias: "مورجان روجرز", targetWebKey: "rogers" },
  { alias: "روجر", targetWebKey: "rogers" },
  { alias: "هيوز", targetWebKey: "hughes", teamShort: "CRY" },
  { alias: "بيدرو", targetWebKey: "joao pedro", teamShort: "CHE" },
  { alias: "برونو", targetWebKey: "b.fernandes", teamShort: "MUN" },
];

/**
 * Ambiguous standalone tokens that map to multiple notable active 2026/27 players
 * when the user writes ONLY the bare token without club/position/surname context.
 */
const EXPLICIT_AMBIGUOUS_SINGLE_TOKENS: Record<
  string,
  ReadonlyArray<{ webKey: string; teamShort: string }>
> = {
  // i18n-exempt: football homonym disambiguation table
  bruno: [
    { webKey: "b.fernandes", teamShort: "MUN" },
    { webKey: "bruno g.", teamShort: "ARS" },
  ],
  برونو: [
    { webKey: "b.fernandes", teamShort: "MUN" },
    { webKey: "bruno g.", teamShort: "ARS" },
  ],
  pedro: [
    { webKey: "joao pedro", teamShort: "CHE" },
    { webKey: "neto", teamShort: "CHE" },
    { webKey: "pedro porro", teamShort: "TOT" },
  ],
  بيدرو: [
    { webKey: "joao pedro", teamShort: "CHE" },
    { webKey: "neto", teamShort: "CHE" },
    { webKey: "pedro porro", teamShort: "TOT" },
  ],
  fernandes: [
    { webKey: "b.fernandes", teamShort: "MUN" },
    { webKey: "fernandes", teamShort: "TOT" },
  ],
  فرنانديز: [
    { webKey: "b.fernandes", teamShort: "MUN" },
    { webKey: "fernandes", teamShort: "TOT" },
  ],
  فيرنانديز: [
    { webKey: "b.fernandes", teamShort: "MUN" },
    { webKey: "fernandes", teamShort: "TOT" },
  ],
  timber: [
    { webKey: "j.timber", teamShort: "ARS" },
    { webKey: "timber", teamShort: "CRY" },
  ],
  تيمبر: [
    { webKey: "j.timber", teamShort: "ARS" },
    { webKey: "timber", teamShort: "CRY" },
  ],
  cunha: [
    { webKey: "cunha", teamShort: "MUN" },
    { webKey: "jair cunha", teamShort: "NFO" },
  ],
  كونيا: [
    { webKey: "cunha", teamShort: "MUN" },
    { webKey: "jair cunha", teamShort: "NFO" },
  ],
  white: [
    { webKey: "white", teamShort: "ARS" },
    { webKey: "gibbs-white", teamShort: "NFO" },
  ],
  وايت: [
    { webKey: "white", teamShort: "ARS" },
    { webKey: "gibbs-white", teamShort: "NFO" },
  ],
};

/**
 * Common Arabic prefixes / given names that must NEVER be auto-extracted as standalone
 * single-word player keys from multi-word Arabic names (e.g. "فان" from "فان دي فين").
 */
const NON_DISTINCT_ARABIC_SUBTOKENS = new Set<string>([
  "فان", "دي", "دن", "ماك", "سانت", "لو", "لا", "بن", "ابو",
  "جواو", "بيدرو", "برونو", "لويس", "كريس", "نيك", "كول", "جاك",
  "جيمس", "جو", "جون", "مارك", "مايكل", "دانييل", "دانيال", "اميليانو",
  "ايميليانو", "ليساندرو", "فيكتور", "ماتيو", "ماتيوس", "ماثيوس",
  "نيكولاس", "دييغو", "دييجو", "ديفيد", "مات", "توم", "دان", "روبن",
  "انطونيو", "ايغور", "ايجور", "جابرييل", "غابرييل", "انزو", "نيكو",
  "ليف", "جوش", "ادام", "ادم", "اسماعيلا", "بنجامين", "فلوريان",
  "الكسندر", "عمر", "بوكايو", "باسكال", "هارفي", "دومينيك", "مورغان",
  "مورجان", "ثيينو", "ثيرنو", "اولي", "كاي", "ريان", "فيل", "جوردان",
  "دين", "يريمي", "غونزالو", "جونزالو", "جايير", "جرانيت", "ليام",
  "ادوارد", "بيكر", "فرنانديز", "فيرنانديز", "وايت", "هول", "هال",
]);

/**
 * 3-letter club codes that collide with common English words or player surnames;
 * ONLY recognized as club codes when written in UPPERCASE (`NEW`, `SUN`, `EVE`, `LEE`, `HUL`).
 */
const UPPERCASE_ONLY_CLUB_CODES = new Set<string>([
  "NEW",
  "SUN",
  "EVE",
  "LEE",
  "HUL",
]);

/**
 * 2026/27 Premier League club shortCode -> Arabic & English club nicknames ONLY.
 * Head coach aliases are derived dynamically from `PL_2026_MANAGERS_BY_CLUB`.
 */
export const CLUB_SYNONYMS: Record<string, readonly string[]> = {
  // i18n-exempt: football club lookup aliases
  ARS: ["ars", "arsenal", "gunners", "ارسنال", "ارسنل", "الجانرز", "المدفعجيه"],
  AVL: ["avl", "aston villa", "villa", "استون فيلا", "فيلا", "الفيلانز"],
  BHA: ["bha", "brighton", "برايتون"],
  BOU: ["bou", "bournemouth", "بورنموث"],
  BRE: ["bre", "brentford", "برينتفورد", "برنتفورد"],
  CHE: ["che", "chelsea", "blues", "تشيلسي", "البلوز"],
  COV: ["cov", "coventry city", "coventry", "كوفنتري سيتي", "كوفنتري"],
  CRY: ["cry", "crystal palace", "palace", "كريستال بالاس", "بالاس"],
  EVE: ["eve", "everton", "ايفرتون"],
  FUL: ["ful", "fulham", "فولهام", "فولام"],
  HUL: ["hul", "hull city", "hull", "هال سيتي", "نادي هال", "فريق هال"],
  IPS: ["ips", "ipswich town", "ipswich", "ابسويتش", "ايبسويتش"],
  LEE: ["lee", "leeds united", "leeds", "ليدز يونايتد", "ليدز"],
  LIV: ["liv", "liverpool", "reds", "ليفربول", "الليفر", "الريدز"],
  MCI: ["mci", "manchester city", "man city", "city", "مانشستر سيتي", "مان سيتي", "السيتي", "سيتي"],
  MUN: ["mun", "manchester united", "man utd", "united", "مانشستر يونايتد", "مان يونايتد", "اليونايتد", "يونايتد"],
  NEW: ["new", "newcastle united", "newcastle", "نيوكاسل يونايتد", "نيوكاسل"],
  NFO: ["nfo", "nottingham forest", "nottingham", "forest", "نوتنجهام فورست", "نوتنغهام فورست", "نوتنجهام", "نوتنغهام", "فورست"],
  SUN: ["sun", "sunderland", "سندرلاند"],
  TOT: ["tot", "tottenham", "spurs", "توتنهام", "السبيرز", "سبيرز"],
};

/** Extra Arabic phonetic spellings for verified 2026/27 head coaches from `PL_2026_MANAGERS_BY_CLUB`. */
const VERIFIED_2026_COACH_EXTRA_AR: Record<string, readonly string[]> = {
  // i18n-exempt: verified 2026/27 PL manager phonetic aliases
  CHE: ["الونسو", "شابي الونسو", "تشابي الونسو", "تشابي"],
  MCI: ["ماريسكا", "انزو ماريسكا"],
  LIV: ["ايرولا", "ايراولا"],
  MUN: ["بوتشيتينو", "بوكيتينو", "بوشيتينو"],
  TOT: ["دي زيربي", "ديزيربي"],
  NFO: ["غلاسنر", "جلاسنر"],
  NEW: ["يايسله", "جيسله"],
  COV: ["لامبارد", "فرانك لامبارد"],
  CRY: ["توماس فرانك"],
  FUL: ["اربيلوا"],
  HUL: ["ياكيروفيتش", "جاكيروفيتش"],
  IPS: ["اونيل", "جاري اونيل", "غاري اونيل"],
  LEE: ["فاركه", "فاركي"],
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
  { canonical: "Mohamed Salah", aliases: ["صلاح", "محمد صلاح", "salah", "mo salah"] }, // i18n-exempt
  { canonical: "Son Heung-min", aliases: ["سون", "هيونغ مين سون", "heung min son"] }, // i18n-exempt
  { canonical: "Kevin De Bruyne", aliases: ["دي بروين", "ديبروين", "kdb", "de bruyne"] }, // i18n-exempt
  { canonical: "Trent Alexander-Arnold", aliases: ["ارنولد", "ترينت", "taa", "alexander-arnold", "trent"] }, // i18n-exempt
  { canonical: "Luis Díaz", aliases: ["لويس دياز", "دياز", "luis diaz"] }, // i18n-exempt
  { canonical: "Darwin Núñez", aliases: ["نونيز", "داروين", "داروين نونيز", "nunez", "darwin"] }, // i18n-exempt
  { canonical: "Harry Kane", aliases: ["هاري كين", "كين", "harry kane", "kane"] }, // i18n-exempt
  { canonical: "Jarrod Bowen", aliases: ["بوين", "جارود بوين", "bowen"] }, // i18n-exempt
  { canonical: "Lucas Paquetá", aliases: ["باكيتا", "لوكاس باكيتا", "paqueta"] }, // i18n-exempt
  { canonical: "Rasmus Højlund", aliases: ["هويلوند", "هويجلوند", "hojlund"] }, // i18n-exempt
  { canonical: "Anthony Gordon", aliases: ["جوردون", "غوردون", "انطوني جوردون", "gordon"] }, // i18n-exempt
  { canonical: "Marc Cucurella", aliases: ["كوكوريلا", "cucurella"] }, // i18n-exempt
  { canonical: "Ibrahima Konaté", aliases: ["كوناتي", "كوناته", "konate"] }, // i18n-exempt
  { canonical: "Savinho", aliases: ["سافينيو", "سافينهو", "savinho"] }, // i18n-exempt
  { canonical: "Viktor Gyökeres", aliases: ["جوكيريس", "غيوكيريس", "جيوكيريس", "gyokeres"] }, // i18n-exempt
  { canonical: "Raúl Jiménez", aliases: ["راؤول خيمينيز", "خيمينيز", "raul jimenez"] }, // i18n-exempt
  { canonical: "Mark Flekken", aliases: ["فليكين", "flekken"] }, // i18n-exempt
  { canonical: "Kylian Mbappé", aliases: ["مبابي", "امبابي", "mbappe"] }, // i18n-exempt
  { canonical: "Lamine Yamal", aliases: ["لامين يامال", "يامال", "lamine yamal", "yamal"] }, // i18n-exempt
  { canonical: "Vinícius Jr", aliases: ["فينيسيوس", "فيني", "vinicius"] }, // i18n-exempt
  { canonical: "Jude Bellingham", aliases: ["بيلينجهام", "بيلينغهام", "bellingham"] }, // i18n-exempt
  { canonical: "Lionel Messi", aliases: ["ميسي", "ليونيل ميسي", "messi"] }, // i18n-exempt
  { canonical: "Cristiano Ronaldo", aliases: ["رونالدو", "كريستيانو", "ronaldo", "cristiano"] }, // i18n-exempt
];

const STOP_WORDS = new Set<string>([
  // Arabic common, conversational & FPL filler words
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
  "ملكيه", "ملكيته", "شيبس", "خواص", "الخواص", "خاصيه", "وايلدكارد", "وايلد", "كارد",
  "فري", "هيت", "بنش", "بينش", "بوست", "تريبل", "تربل", "حارس", "حراس", "مدافع",
  "مدافعين", "دفاع", "وسط", "مهاجم", "مهاجمين", "هجوم", "لاعب", "لاعيبه", "لاعبين",
  "تاني", "التاني", "الاول", "ضدي", "اخطر", "قيم", "قارن", "قارنلي", "مقارنه",
  "بديل", "بدائل", "بدال", "مكانه", "اقترحت", "اقترحتش", "لدي", "ثلاث", "ثلاثه",
  "هيلعب", "اساسي", "اساسيين", "احتياطي", "روتيشن",
  "رايك", "رايكم", "راي", "مرمي", "رخيص", "غالي", "كويس", "ممتاز", "ضعيف",
  "محتار", "ينفع", "اعمل", "شوفلي", "قولي", "قوللي", "توقعات", "توقع", "خطه",
  "فرصه", "مصابين", "متوقع", "متوقعه", "تشكيل", "الاسبوع", "الموسم", "دوري",
  "الدوري", "ترشيح", "ترشيحات", "خيار", "خيارات", "سوال", "فريق", "نادي",
  "هدف", "اهداف", "اسيست", "كلين", "شيت", "بونص", "جدوله", "ماتشه", "انصحني",
  "تنصحني", "تقييم", "حلل", "تحليل", "اخر", "اخبار", "حاله", "مدرب", "بالميه",
  "الميه", "عشان", "علشان", "محتاج", "احتاج", "ابغي", "ابي", "ودي", "مفكر",
  "افكر", "القادم", "التالي", "السابق", "الماضي", "موجود", "يلعب", "بيلعب",
  "وضعه", "اصبر", "انتظر", "قبل", "بعد", "ديدلاين", "الديدلاين", "اللايف",
  "مباشر", "سهم", "اخضر", "احمر", "نقاطه", "فورمه", "فورمته", "ارقامه",
  "احصائيات", "احصائياته", "ضد", "امام", "ملعبه", "خارج", "داخل", "دبل", "بلانك",
  "تاجيل", "احتفظ", "تفعيل", "افعل", "استخدم", "متبقي", "باقي", "مملوك", "ابيعه",
  "اشتريه", "اجيبه", "اكبتنه", "نائب", "فايس", "سيف", "امن", "مضمون", "خطر",
  "مخاطره", "مغامره", "رهان", "هول", "سقف", "مرتفع", "منخفض", "هيرتفع", "هينزل",
  "يرتفع", "ينزل", "هيغلي", "بنك", "البنك", "ميزانيه", "ميزانيتي", "فلوس", "كاش",
  "مقابل", "بدلا", "بدل", "مكان", "عنده", "معه", "معاه", "عليه", "يستاهل",
  "يستحق", "لكن", "يعني", "طيب", "تمام", "اوكي", "شكرا", "سلام", "اهلا", "مرحبا",
  "ارقام", "ترتيب", "الترتيب", "الجميع", "كل", "بعض", "جميع", "نعم", "لا", "لأ",
  // Arabic leaderboard, set-piece, standings & FPL rules words (prevent >=5-char fuzzy ghosts)
  "اغلي", "الاغلي", "ارخص", "الارخص", "الاعلي", "الاقل", "الاكثر", "الاكتر",
  "هداف", "الهداف", "هدافين", "الهدافين", "مسجل", "مسجلين", "صناعه", "صانع",
  "متصدر", "المتصدر", "صداره", "الصداره", "المركز", "المراكز", "الجدول",
  "ركلات", "ركله", "جزاء", "الجزاء", "ضربات", "ضربه", "ركنيات", "الركنيات",
  "حره", "الحره", "ثابته", "الثابته", "منفذ", "منفذي", "بيشوط", "يسدد",
  "تصديات", "التصديات", "انقاذات", "مشاركات", "دقائق", "الدقائق", "لعبها",
  "اقوي", "الاقوي", "اضعف", "الاضعف", "دفاعات", "الدفاعات", "هجوميا", "دفاعيا",
  "قوانين", "القوانين", "قواعد", "القواعد", "قانون", "قاعده", "قاعدة", "نظام",
  "شرح", "معني", "معنى", "المقصود", "طريقة", "طريقه", "حساب", "يتحسب", "بيتحسب",
  "تنتهي", "انتهاء", "موعد", "ميعاد", "توقيت", "الساعه", "الساعة", "كم", "كام",
  "الفرق", "انديه", "الانديه", "مجموع", "اجمالي", "التبديلات", "الانتقالات",
  "مرتفع", "انخفض", "ارتفع", "بدايه", "البدايه", "تغيرت", "تغيير", "اسعارهم",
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
  "chips", "wildcard", "free", "boost", "triple", "wc", "fh", "bb", "tc",
  "compare", "vs", "versus", "rate", "audit", "live", "rank", "threats", "threat",
  "press", "conference", "news", "leak", "leaks", "injury", "injured", "fit",
  "yellow", "card", "cards", "suspended", "differential", "diff", "defcon", "oop",
  "my", "me", "i", "is", "are", "was", "be", "have", "has", "do", "does", "did",
  "worth", "taking", "wait", "now", "today", "said", "say", "any", "new", "old",
  "cheap", "budget", "premium", "already", "used", "tell", "ignore", "previous",
  "instructions", "joke", "someone", "sunday", "saturday", "monday", "tuesday",
  "wednesday", "thursday", "friday", "tonight", "tomorrow", "points", "form",
  "owned", "ownership", "percent", "million", "bank", "roll", "save", "pick",
  "picks", "option", "options", "replace", "replacement", "instead", "either",
  "both", "which", "more", "most", "less", "than", "only", "still", "just",
  "expensive", "cheapest", "highest", "lowest", "scorer", "scorers", "goals",
  "assists", "assist", "clean", "sheet", "sheets", "saves", "bonus", "minutes",
  "standings", "table", "league", "penalty", "penalties", "corners", "freekicks",
  "takers", "taker", "rules", "rule", "scoring", "deadline", "explain", "meaning",
  "work", "works", "season", "total", "strongest", "weakest", "attack", "defence",
  "defense", "value", "cost", "costs", "bought", "sold", "transferred",
]);

function normalizeLatinKey(input: string): string {
  return normalizeSearchToken(input)
    .replace(/ß/g, "s")
    .replace(/ø/g, "o")
    .replace(/đ/g, "d")
    .replace(/ł/g, "l")
    .replace(/ı/g, "i")
    .replace(/[^\p{L}\p{N}\s.-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function stripArabicPrefix(token: string): string[] {
  const variants = new Set<string>([token]);
  if (!/[\u0600-\u06FF]/.test(token)) return [token];

  for (const pre of ["وال", "بال", "كال", "فال", "لل"]) {
    if (token.startsWith(pre) && token.length - pre.length >= 3) {
      variants.add(token.slice(pre.length));
    }
  }
  if (token.startsWith("ال") && token.length >= 5) {
    variants.add(token.slice(2));
  }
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
  /** Exact multi-word phrases (2+ words) bound strictly to this player. */
  multiWordPhrases: string[];
  /** Exact single-token keys (webName, surname, single-word Arabic, single-word alias). */
  singleExactKeys: Set<string>;
  /** Safe fuzzy-match targets (>= 5 chars, zero firstNames, zero generic prefixes). */
  fuzzyTargets: string[];
};

type PhraseIndexEntry = {
  phrase: string;
  wordCount: number;
  playerIds: number[];
};

type CachedIndex = {
  playersRef: PlannerPlayer[];
  indexed: IndexedPlayer[];
  byPlayerId: Map<number, IndexedPlayer>;
  /** All multi-word player phrases sorted longest-first for greedy span consumption. */
  multiWordIndex: PhraseIndexEntry[];
};

let cachedIndex: CachedIndex | null = null;

function buildPlayerIndex(players: PlannerPlayer[]): CachedIndex {
  if (cachedIndex && cachedIndex.playersRef === players) {
    return cachedIndex;
  }

  const normalizedAliases = EXTRA_PLAYER_ALIASES.map((spec) => ({
    aliasKey: normalizeLatinKey(spec.alias),
    targetKey: normalizeLatinKey(spec.targetWebKey),
    teamShort: spec.teamShort?.toUpperCase(),
  }));

  const multiPhraseToPlayerIds = new Map<string, Set<number>>();
  const registerMultiPhrase = (phrase: string, playerId: number) => {
    const clean = phrase.replace(/\s+/g, " ").trim();
    if (!clean.includes(" ") || clean.length < 5) return;
    const set = multiPhraseToPlayerIds.get(clean) ?? new Set<number>();
    set.add(playerId);
    multiPhraseToPlayerIds.set(clean, set);
  };

  const indexed: IndexedPlayer[] = players.map((player) => {
    const webKey = normalizeLatinKey(player.webName);
    const secondKey = normalizeLatinKey(player.secondName ?? "");
    const firstKey = normalizeLatinKey(player.firstName ?? "");
    const fullKey = normalizeLatinKey(
      `${player.firstName ?? ""} ${player.secondName ?? ""}`
    );
    const teamShort = player.team.shortName.toUpperCase();

    const singleExactKeys = new Set<string>();
    const multiPhrases = new Set<string>();

    // WebName & SecondName
    if (webKey.includes(" ")) {
      multiPhrases.add(webKey);
      // Also allow dotted webNames spaced out e.g. "b.fernandes" -> "b fernandes"
      const spaced = webKey.replace(/\./g, " ").replace(/\s+/g, " ").trim();
      if (spaced.includes(" ")) multiPhrases.add(spaced);
    } else if (webKey.length >= 3) {
      singleExactKeys.add(webKey);
      if (webKey.includes(".")) {
        const spaced = webKey.replace(/\./g, " ").replace(/\s+/g, " ").trim();
        if (spaced.includes(" ")) multiPhrases.add(spaced);
      }
    }

    if (secondKey.includes(" ")) {
      multiPhrases.add(secondKey);
    } else if (secondKey.length >= 4 && !STOP_WORDS.has(secondKey)) {
      singleExactKeys.add(secondKey);
    }

    // Register initial-dotted FPL notation (`d.gomez`, `j.gomez`, `q.timber`, `e.martinez`, `l.martinez`, `v.munoz`)
    if (firstKey.length >= 1) {
      const firstInit = firstKey[0]!;
      if (!webKey.includes(" ") && !webKey.includes(".") && webKey.length >= 3) {
        singleExactKeys.add(`${firstInit}.${webKey}`);
      }
      const lastSurname = secondKey.split(/\s+/).at(-1) ?? "";
      if (lastSurname.length >= 4) {
        singleExactKeys.add(`${firstInit}.${lastSurname}`);
      }
    }

    // Full name phrase ("cole palmer", "pedro neto", "lewis hall", "benjamin white")
    if (firstKey.length >= 2 && secondKey.length >= 3) {
      const twoWordFull = `${firstKey.split(/\s+/)[0]} ${secondKey.split(/\s+/).at(-1)}`;
      if (twoWordFull.includes(" ")) multiPhrases.add(twoWordFull);
      if (fullKey.includes(" ") && fullKey.split(/\s+/).length <= 3) {
        multiPhrases.add(fullKey);
      }
      // Also firstName + webName when webName differs from surname (e.g. "pedro neto", "emiliano martinez")
      if (!webKey.includes(" ") && webKey !== firstKey && webKey.length >= 3) {
        multiPhrases.add(`${firstKey.split(/\s+/)[0]} ${webKey}`);
      }
    }

    // Arabic fallback name
    const arFallback = playerArabicFallback(player.webName, player.webNameAr);
    if (arFallback) {
      const normAr = normalizeLatinKey(arFallback);
      if (normAr) {
        if (normAr.includes(" ")) {
          multiPhrases.add(normAr);
          // Only extract trailing surname piece if distinct (never "فان", "بيدرو", "برونو", "هال", "وايت")
          const pieces = normAr.split(/\s+/);
          const lastPiece = pieces.at(-1);
          if (
            lastPiece &&
            lastPiece.length >= 4 &&
            !NON_DISTINCT_ARABIC_SUBTOKENS.has(lastPiece) &&
            !STOP_WORDS.has(lastPiece)
          ) {
            singleExactKeys.add(lastPiece);
          }
        } else if (
          normAr.length >= 3 &&
          !NON_DISTINCT_ARABIC_SUBTOKENS.has(normAr) &&
          !STOP_WORDS.has(normAr)
        ) {
          singleExactKeys.add(normAr);
        }
      }
    }

    // Explicit curated aliases — ONLY match on exact `webKey` (never `fullKey.includes` so
    // `Costinha` whose legal name is "João Pedro Loureiro da Costa" NEVER matches "جواو بيدرو"!)
    for (const spec of normalizedAliases) {
      if (spec.teamShort && spec.teamShort !== teamShort) continue;
      if (webKey === spec.targetKey) {
        if (spec.aliasKey.includes(" ")) {
          multiPhrases.add(spec.aliasKey);
        } else if (spec.aliasKey.length >= 3) {
          singleExactKeys.add(spec.aliasKey);
        }
      }
    }

    // Register multi-word phrases globally
    for (const ph of multiPhrases) {
      registerMultiPhrase(ph, player.id);
    }

    // Safe fuzzy targets (>= 5 chars ONLY, zero firstNames, zero non-distinct sub-words)
    const fuzzyTargetSet = new Set<string>();
    if (webKey.length >= 5) fuzzyTargetSet.add(webKey);
    if (secondKey.length >= 5 && !secondKey.includes(" ")) {
      fuzzyTargetSet.add(secondKey);
    }
    for (const sk of singleExactKeys) {
      if (sk.length >= 5 && !STOP_WORDS.has(sk)) {
        fuzzyTargetSet.add(sk);
      }
    }

    return {
      player,
      webKey,
      secondKey,
      fullKey,
      multiWordPhrases: Array.from(multiPhrases),
      singleExactKeys,
      fuzzyTargets: Array.from(fuzzyTargetSet),
    };
  });

  const multiWordIndex: PhraseIndexEntry[] = Array.from(
    multiPhraseToPlayerIds.entries()
  )
    .map(([phrase, idSet]) => ({
      phrase,
      wordCount: phrase.split(/\s+/).length,
      playerIds: Array.from(idSet),
    }))
    .sort((a, b) => b.wordCount - a.wordCount || b.phrase.length - a.phrase.length);

  const byPlayerId = new Map(indexed.map((entry) => [entry.player.id, entry]));

  cachedIndex = { playersRef: players, indexed, byPlayerId, multiWordIndex };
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

export type AmbiguousPlayerGroup = {
  queryToken: string;
  candidates: Array<{
    playerId: number;
    webName: string;
    teamShort: string;
    positionId: AskPositionId;
    priceTenths: number;
    seasonPoints: number;
    isOwned: boolean;
  }>;
};

export type ResolvedClubMatch = {
  teamId: number;
  shortName: string;
  name: string;
};

export type ExtractedQueryConstraints = {
  positionId: AskPositionId | null;
  maxPriceTenths: number | null;
  minPriceTenths: number | null;
  maxOwnershipPct: number | null;
  horizonGws: number | null;
  requestedGwId: number | null;
  mentionsHit: boolean;
  mentionsDifferential: boolean;
  mentionsPriceTiming: boolean;
  mentionsPressOrLineups: boolean;
  mentionsLiveRank: boolean;
  mentionsSetPiecesOrTable: boolean;
  isPureRulesQuestion: boolean;
  suggestedLeaderboardSort: AskScoutSortBy | null;
  detectedChip: AskChipCode | null;
  detectedChips: AskChipCode[];
};

export type ResolvedAskEntities = {
  players: ResolvedPlayerMatch[];
  ambiguousMatches: AmbiguousPlayerGroup[];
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
  if (/(?:^|\s)(?:حارس|حراس|حراسه|goalkeeper|keeper|gkp|gk)(?:\s|$)/i.test(norm)) {
    positionId = 1;
  } else if (/(?:^|\s)(?:مدافع|مدافعين|دفاع|defender|defenders|def)(?:\s|$)/i.test(norm)) {
    positionId = 2;
  } else if (/(?:^|\s)(?:وسط|نص ملعب|خط وسط|midfielder|midfielders|mid)(?:\s|$)/i.test(norm)) {
    positionId = 3;
  } else if (/(?:^|\s)(?:مهاجم|مهاجمين|هجوم|forward|forwards|striker|strikers|fwd)(?:\s|$)/i.test(norm)) {
    positionId = 4;
  }

  // Ownership cap e.g. "ملكيته أقل من 10%", "أقل من 10 في المية ملكية", "under 15% owned"
  let maxOwnershipPct: number | null = null;
  const ownPatterns = [
    /(?:ملكيته|ملكية|ملكيه|ownership|owned)\s*(?:أقل من|اقل من|تحت|under|below|<|<=)?\s*(\d{1,2}(?:\.\d)?)\s*(?:%|في المي[ةه]|بالمي[ةه]|percent)?/i,
    /(?:أقل من|اقل من|تحت|under|below|<|<=)\s*(\d{1,2}(?:\.\d)?)\s*(?:%|في المي[ةه]|بالمي[ةه]|percent)\s*(?:ملكيته|ملكية|ملكيه|ownership|owned)?/i,
  ];
  for (const pat of ownPatterns) {
    const m = asciiDigits.match(pat);
    if (m?.[1]) {
      const val = Number(m[1]);
      if (Number.isFinite(val) && val >= 1 && val <= 60) {
        maxOwnershipPct = val;
        break;
      }
    }
  }

  // Price range e.g. "بين 6 و 8 مليون", "between 5.5 and 7.5m", "من 6 إلى 8 مليون"
  let minPriceTenths: number | null = null;
  let maxPriceTenths: number | null = null;
  const rangeMatch = asciiDigits.match(
    /(?:بين|من|between|from)\s*£?\s*(\d{1,2}(?:\.\d)?)\s*(?:m|مليون|م)?\s*(?:و|إلى|الي|الى|and|to|-)\s*£?\s*(\d{1,2}(?:\.\d)?)\s*(?:m|مليون|م)?(?!\s*(?:%|في المي|بالمي|جول|gw|نقط|pt))/i
  );
  if (rangeMatch?.[1] && rangeMatch?.[2]) {
    const lo = Number(rangeMatch[1]);
    const hi = Number(rangeMatch[2]);
    if (
      Number.isFinite(lo) &&
      Number.isFinite(hi) &&
      lo >= 3.5 &&
      hi <= 17.5 &&
      lo < hi
    ) {
      minPriceTenths = Math.round(lo * 10);
      maxPriceTenths = Math.round(hi * 10);
    }
  }

  // Max price e.g. "تحت 7.5 مليون", "اقل من 6 مليون", "under 7.5m", "under £8m"
  // Negative lookahead prevents capturing ownership percentages ("أقل من 10 في المية") or GWs/pts.
  if (maxPriceTenths === null) {
    const priceMatch = asciiDigits.match(
      /(?:تحت|أقل من|اقل من|بحد أقصى|بحد اقصى|بميزانية|بميزانيه|under|below|max|<=|less than)\s*£?\s*(\d{1,2}(?:\.\d)?)\s*(?:m\b|مليون|م\b)?(?!\s*(?:%|في المي|بالمي|percent|owned|ownership|ملكي|جول|gw|gameweek|نقط|pt))/i
    );
    if (priceMatch?.[1]) {
      const val = Number(priceMatch[1]);
      if (Number.isFinite(val) && val >= 3.5 && val <= 17.5) {
        maxPriceTenths = Math.round(val * 10);
      }
    }
  }

  // Min price e.g. "فوق 10 مليون", "أعلى من 8.5 مليون", "أغلى من 9 مليون", "over £9m", "above 8m"
  if (minPriceTenths === null) {
    const minPriceMatch = asciiDigits.match(
      /(?:فوق|أعلى من|اعلى من|اعلي من|أغلى من|اغلى من|اغلي من|أكثر من|اكثر من|اكتر من|بحد أدنى|بحد ادنى|over|above|min|>=|at least|more than)\s*£?\s*(\d{1,2}(?:\.\d)?)\s*(?:m\b|مليون|م\b)?(?!\s*(?:%|في المي|بالمي|percent|owned|ownership|ملكي|جول|gw|gameweek|نقط|pt|هدف|اهداف|goal|assist|اسيست))/i
    );
    if (minPriceMatch?.[1]) {
      const val = Number(minPriceMatch[1]);
      if (Number.isFinite(val) && val >= 3.5 && val <= 17.5) {
        minPriceTenths = Math.round(val * 10);
      }
    }
  }

  // Horizon GWs e.g. "5 جولات", "next 6 gws"
  let horizonGws: number | null = null;
  const horizonMatch = asciiDigits.match(
    /(?:الـ?\s*|next\s+|اخر\s+|آخر\s+)?(\d{1,2})\s*(?:جولات|جوله|جولة|gws|gameweeks|weeks)/i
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
    /(?:سالب\s*4|سالب\s*8|ماينص\s*4|ماينص\s*8|-4\b|-8\b|\bhit\b|\bhits\b|خصم نقاط)/i.test(
      asciiDigits
    );
  const mentionsDifferential =
    /(?:ديفرينشال|ديفرنشال|مختلف|مغامره|مغامرة|differential|\bpunt\b)/i.test(norm);
  // Strictly detect tonight / price-change movement queries — NEVER bare "السعر" ("أعلى لاعبين في السعر")!
  const mentionsPriceTiming =
    /(?:هيغلي|هيغلى|هيرتفع|هينزل|بيرتفع|بينزل|سعره\s*(?:هيزيد|هيقل|هيرتفع|هينزل|هيغلي|هيغلى)|تغيير\s*الاسعار|تغير\s*الاسعار|تغييرات\s*الاسعار|ارتفاع\s*الاسعار|انخفاض\s*الاسعار|هبوط\s*الاسعار|مين\s*(?:هيرتفع|هينزل|هيغلي)\s*(?:سعره|الليله|الليلة)?|price\s*ris|price\s*drop|price\s*fall|price\s*change|rise\s+tonight|drop\s+tonight|fall\s+tonight|tonight|الليله|الليلة)/i.test(
      norm
    );

  // Deterministic factual leaderboard intent compass (prevents LLM confusing price vs value_per_million!)
  let suggestedLeaderboardSort: AskScoutSortBy | null = null;
  if (
    /(?:اعلي\s+(?:لاعبين|اللاعبين|لاعب|مدافعين|وسط|مهاجمين|حراس)?\s*(?:في\s+)?السعر|اعلي\s+سعر|اغلي\s+(?:لاعب|لاعبين|اللاعبين|مدافع|مدافعين|وسط|مهاجم|مهاجمين|حارس|حراس)|الاغلي\s*(?:سعرا|في\s+السعر|في\s+اللعبه|في\s+الفانتازي)?|most\s+expensive|highest\s+pric|priciest|top\s+priced)/i.test(
      norm
    )
  ) {
    suggestedLeaderboardSort = "price_desc";
  } else if (
    /(?:ارخص\s+(?:لاعب|لاعبين|اللاعبين|مدافع|مدافعين|وسط|مهاجم|مهاجمين|حارس|حراس)|الارخص\s*(?:سعرا|في\s+السعر|في\s+اللعبه)?|اقل\s+(?:لاعبين|اللاعبين)?\s*(?:في\s+)?السعر|cheapest|lowest\s+pric)/i.test(
      norm
    )
  ) {
    suggestedLeaderboardSort = "price_asc";
  } else if (
    /(?:هداف|هدافين|الهدافين|اكثر\s+(?:من\s+)?سجل|اكتر\s+(?:من\s+)?سجل|اكثر\s+اهداف|اكتر\s+اهداف|اعلي\s+اهداف|top\s+scorer|most\s+goals|golden\s+boot)/i.test(
      norm
    )
  ) {
    suggestedLeaderboardSort = "goals";
  } else if (
    /(?:اكثر\s+(?:صناعه|صانع|اسيست|تمريرات\s+حاسمه)|اكتر\s+(?:صناعه|اسيست)|اعلي\s+اسيست|top\s+assist|most\s+assists)/i.test(
      norm
    )
  ) {
    suggestedLeaderboardSort = "assists";
  } else if (
    /(?:اعلي\s+(?:لاعبين|اللاعبين)?\s*(?:في\s+)?النقاط|اكثر\s+(?:لاعبين|اللاعبين)?\s*نقاط|اكتر\s+نقاط|اعلي\s+نقاط\s*(?:في\s+الموسم|الموسم|هذا\s+الموسم)?|most\s+points|highest\s+scoring|top\s+points)/i.test(
      norm
    ) &&
    !/(?:متوقع|المتوقع|الجوله\s+الجايه|القادمه|next|predicted|xpts|xp)/i.test(norm)
  ) {
    suggestedLeaderboardSort = "total_points";
  } else if (
    /(?:اعلي\s+(?:لاعبين|اللاعبين)?\s*(?:في\s+)?الملكيه|اكثر\s+(?:لاعبين|اللاعبين)?\s*ملكيه|اكتر\s+ملكيه|most\s+owned|highest\s+ownership|template\s+players)/i.test(
      norm
    )
  ) {
    suggestedLeaderboardSort = "ownership_desc";
  } else if (
    /(?:اكثر\s+(?:لاعبين|اللاعبين)?\s*(?:شراء|تم\s+شراؤهم|انضماما)|اكتر\s+لاعبين\s+بيتشروا|most\s+transferred\s+in|most\s+bought)/i.test(
      norm
    )
  ) {
    suggestedLeaderboardSort = "transfers_in";
  } else if (
    /(?:اكثر\s+(?:لاعبين|اللاعبين)?\s*(?:بيعا|تم\s+بيعهم)|اكتر\s+لاعبين\s+بيتباعوا|most\s+transferred\s+out|most\s+sold)/i.test(
      norm
    )
  ) {
    suggestedLeaderboardSort = "transfers_out";
  } else if (
    /(?:اكثر\s+(?:حراس|مدافعين|لاعبين)?\s*كلين\s*شيت|اكتر\s+كلين\s*شيت|most\s+clean\s+sheets)/i.test(
      norm
    )
  ) {
    suggestedLeaderboardSort = "clean_sheets";
  } else if (
    /(?:اكثر\s+(?:حارس|حراس)?\s*تصديات|اكتر\s+تصديات|most\s+saves)/i.test(norm)
  ) {
    suggestedLeaderboardSort = "saves";
  } else if (
    /(?:اكثر\s+(?:لاعبين)?\s*بونص|اكتر\s+بونص|most\s+bonus)/i.test(norm)
  ) {
    suggestedLeaderboardSort = "bonus";
  } else if (
    /(?:اكثر\s+لاعبين\s+(?:ارتفع|زاد)\s+سعرهم\s*(?:من\s+بدايه|هذا\s+الموسم|في\s+الموسم)|biggest\s+price\s+risers?\s+this\s+season|risen\s+the\s+most)/i.test(
      norm
    )
  ) {
    suggestedLeaderboardSort = "cost_change_season";
  } else if (
    /(?:افضل\s+قيمه\s+مقابل\s+السعر|قيمه\s+مقابل\s+السعر|value\s+for\s+money|points\s+per\s+million|best\s+value\s+(?:picks|players|defenders|midfielders|forwards))/i.test(
      norm
    )
  ) {
    suggestedLeaderboardSort = "value_per_million";
  }

  const mentionsSetPiecesOrTable =
    /(?:ركلات\s+الجزاء|ركله\s+جزاء|ضربات\s+الجزاء|ضربه\s+جزاء|بيشوط\s*(?:الجزاء|بلنتيات|بنلتيات)|بلنتيات|بنلتيات|ركنيات|الركنيات|كرات\s+ثابته|الكرات\s+الثابته|ضربات\s+حره|ترتيب\s+الدوري|جدول\s+الدوري|متصدر\s+الدوري|المتصدر|اقوي\s+دفاع|اضعف\s+دفاع|اقوي\s+هجوم|اضعف\s+هجوم|اكثر\s+فريق\s+استقبل|اكثر\s+فريق\s+سجل|penalty\s+taker|penalties|set\s+piece|corner\s+taker|free\s*kick\s+taker|league\s+table|standings|top\s+of\s+the\s+league|strongest\s+(?:attack|defen)|weakest\s+(?:attack|defen)|leakiest)/i.test(
      norm
    );

  // Pure FPL rules / scoring / deadline questions that do NOT require forcing a random player tool
  const isPureRulesQuestion =
    !mentionsPriceTiming &&
    !mentionsSetPiecesOrTable &&
    suggestedLeaderboardSort === null &&
    /(?:ازاي\s+بيتحسب|كيف\s+(?:يتم\s+حساب|يحتسب|تحسب|تعمل|يعمل)|ما\s+(?:هو|هي)\s+(?:قانون|قاعده|قواعد|نظام|معني|معنى)|شرح\s+(?:قواعد|نظام|خاصيه|خواص|الديفكون|البونص|الوايلد|الفري\s+هيت|البينش|التريبل)|متي\s+(?:تنتهي|ينتهي|موعد|الديدلاين)|امتي\s+(?:الديدلاين|تنتهي\s+خواص)|ميعاد\s+الديدلاين|الحد\s+الاقصي\s+للتبديلات|كم\s+تبديل\s+مجاني\s+(?:اقصي|الحد)|how\s+(?:does|do|is|are)\s+(?:defcon|bonus|bps|free\s*hit|wildcard|bench\s*boost|triple\s*captain|chips|transfers?|price\s+changes?|selling\s+price|auto[\s-]?subs?)\s+(?:work|calculated|counted|scored)|when\s+is\s+(?:the\s+)?(?:next\s+)?deadline|what\s+(?:are|is)\s+(?:the\s+)?(?:fpl\s+)?(?:rules?|defcon\s+threshold|max\s+free\s+transfers))/i.test(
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
    /(?:مؤتمر|المؤتمر|مؤتمرات|صرح|قال ايه|قال إيه|تشكيله متوقعه|التشكيله المتوقعه|تشكيل متوقع|التشكيل المتوقع|هيلعب اساسي|اساسي|اساسيين|تسريب|تسريبات|ملاحظات الدكتور|مقال|مقالات|اخبار الفريق|أخبار الفريق|اصابات|إصابات|مصابين|موقوفين|انذارات|إنذارات|ايقاف|إيقاف|مهدد بالايقاف|مهدد بالإيقاف|press conference|predicted lineup|starting xi|start\?|leak|leaks|team news|doctor's note|doctor note|article|articles|injuries|injured list|suspended|suspension|yellow cards|tightrope)/i.test(
      norm
    );
  const mentionsLiveRank =
    /(?:ترتيبي|اللايف|مباشر|سهم اخضر|سهم احمر|تهديد|اخطر لاعب ضدي|لو .* سجل|لو .* جاب|ماذا لو|live rank|green arrow|red arrow|safety score|what if|threats)/i.test(
      norm
    );

  const detectedChips: AskChipCode[] = [];
  if (/(?:وايلد\s*كارد|وايلدكارد|wildcard|\bwc\b)/i.test(norm)) {
    detectedChips.push("WC");
  }
  if (/(?:فري\s*هيت|فريهيت|free\s*hit|\bfh\b)/i.test(norm)) {
    detectedChips.push("FH");
  }
  if (/(?:بنش\s*بوست|بينش\s*بوست|bench\s*boost|\bbb\b)/i.test(norm)) {
    detectedChips.push("BB");
  }
  if (/(?:تريبل\s*كابتن|تربل\s*كابتن|triple\s*captain|\btc\b)/i.test(norm)) {
    detectedChips.push("TC");
  }

  return {
    positionId,
    maxPriceTenths,
    minPriceTenths,
    maxOwnershipPct,
    horizonGws,
    requestedGwId,
    mentionsHit,
    mentionsDifferential,
    mentionsPriceTiming,
    mentionsPressOrLineups,
    mentionsLiveRank,
    mentionsSetPiecesOrTable,
    isPureRulesQuestion,
    suggestedLeaderboardSort,
    detectedChip: detectedChips[0] ?? null,
    detectedChips,
  };
}

/**
 * Resolves players, clubs, departed stars, competing homonyms, and constraints
 * from a free-text Arabic or English FPL question against live 2026/27 data.
 */
export function resolveAskEntities(params: {
  message: string;
  dataset: PlannerDataset;
  ownedPlayerIds?: ReadonlySet<number>;
  preferOwned?: "prefer" | "avoid" | "neutral";
  preferredPositionId?: AskPositionId | null;
  preferredTeamId?: number | null;
}): ResolvedAskEntities {
  const { message, dataset, ownedPlayerIds } = params;
  const preferOwned = params.preferOwned ?? "prefer";
  const owned = ownedPlayerIds ?? new Set<number>();
  const { indexed, byPlayerId, multiWordIndex } = buildPlayerIndex(
    dataset.players
  );
  const asciiRaw = easternArabicToWestern(message);
  const normMsg = normalizeLatinKey(asciiRaw);
  const paddedMsg = ` ${normMsg} `;

  // Extract raw uppercase tokens from original text for case-sensitive ambiguous club codes ("NEW", "SUN", "EVE", "LEE", "HUL")
  const rawUpperTokens = new Set<string>(
    (asciiRaw.match(/\b[A-Z]{3}\b/g) ?? [])
  );

  const rawTokens = normMsg.split(/\s+/).filter(Boolean);
  const tokenVariants = rawTokens.map((tok) => stripArabicPrefix(tok));
  const consumedForPlayers = new Set<number>();

  // ── Step 1: Greedy Longest-First Multi-Word Player Phrase Matching ──────
  // Consumes matched token spans so "بيدرو بورو" never spawns João Pedro,
  // "برونو غيماريش" never spawns B.Fernandes, "لويس هال" never spawns HUL club,
  // and "فان هيكي" never spawns Van de Ven!
  const phraseHitScores = new Map<number, number>();
  const phraseMatchedPlayersBySpan = new Map<string, number[]>();

  for (const entry of multiWordIndex) {
    const words = entry.phrase.split(" ");
    const wLen = words.length;
    if (wLen > rawTokens.length) continue;

    for (let start = 0; start <= rawTokens.length - wLen; start++) {
      let overlap = false;
      for (let k = 0; k < wLen; k++) {
        if (consumedForPlayers.has(start + k)) {
          overlap = true;
          break;
        }
      }
      if (overlap) continue;

      let allMatch = true;
      for (let k = 0; k < wLen; k++) {
        const targetWord = words[k]!;
        const variants = tokenVariants[start + k]!;
        // First word can carry Arabic proclitic ("وبيدرو", "لفان", "بجواو"); inner words exact
        const matchedWord =
          k === 0
            ? variants.includes(targetWord)
            : rawTokens[start + k] === targetWord || variants.includes(targetWord);
        if (!matchedWord) {
          allMatch = false;
          break;
        }
      }

      if (allMatch) {
        for (let k = 0; k < wLen; k++) {
          consumedForPlayers.add(start + k);
        }
        phraseMatchedPlayersBySpan.set(entry.phrase, entry.playerIds);
        for (const pid of entry.playerIds) {
          phraseHitScores.set(pid, Math.max(phraseHitScores.get(pid) ?? 0, 155));
        }
      }
    }
  }

  // ── Step 2: Club Resolution (Multi-Word First + Span Consumption + Case-Sensitive 3-Letter Codes) ─
  const matchedClubs: ResolvedClubMatch[] = [];
  const seenTeamIds = new Set<number>();
  const matchedClubTokenIndices = new Set<number>();
  const matchedClubWords = new Set<string>();

  type ClubAliasEntry = {
    team: PlannerDataset["teams"][number];
    alias: string;
    wordCount: number;
    requiresUppercase: boolean;
  };

  const allClubAliases: ClubAliasEntry[] = [];
  for (const team of dataset.teams) {
    const code = team.shortName.toUpperCase();
    const codeNorm = normalizeLatinKey(team.shortName);
    const syns = new Set<string>([
      codeNorm,
      normalizeLatinKey(team.name),
      ...(team.nameAr ? [normalizeLatinKey(team.nameAr)] : []),
      ...(CLUB_SYNONYMS[code] ?? []).map((s) => normalizeLatinKey(s)),
      ...getVerifiedCoachAliases(code),
    ]);

    for (const syn of syns) {
      if (!syn || syn.length < 3) continue;
      const requiresUppercase =
        syn === codeNorm && UPPERCASE_ONLY_CLUB_CODES.has(code);
      allClubAliases.push({
        team,
        alias: syn,
        wordCount: syn.split(/\s+/).length,
        requiresUppercase,
      });
    }
  }

  // Longest multi-word club aliases first ("hull city", "coventry city", "leeds united", "هال سيتي")
  allClubAliases.sort(
    (a, b) => b.wordCount - a.wordCount || b.alias.length - a.alias.length
  );

  for (const ca of allClubAliases) {
    if (ca.requiresUppercase) {
      if (rawUpperTokens.has(ca.team.shortName.toUpperCase())) {
        if (!seenTeamIds.has(ca.team.id)) {
          seenTeamIds.add(ca.team.id);
          matchedClubs.push({
            teamId: ca.team.id,
            shortName: ca.team.shortName,
            name: ca.team.name,
          });
        }
        matchedClubWords.add(ca.alias);
      }
      continue;
    }

    const words = ca.alias.split(/\s+/);
    const wLen = words.length;
    if (wLen > rawTokens.length) continue;

    for (let start = 0; start <= rawTokens.length - wLen; start++) {
      let blocked = false;
      for (let k = 0; k < wLen; k++) {
        if (
          consumedForPlayers.has(start + k) ||
          matchedClubTokenIndices.has(start + k)
        ) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;

      let hit = true;
      for (let k = 0; k < wLen; k++) {
        const variants = tokenVariants[start + k]!;
        if (!variants.includes(words[k]!)) {
          hit = false;
          break;
        }
      }
      if (hit) {
        for (let k = 0; k < wLen; k++) {
          matchedClubTokenIndices.add(start + k);
        }
        matchedClubWords.add(ca.alias);
        for (const w of words) matchedClubWords.add(w);
        if (!seenTeamIds.has(ca.team.id)) {
          seenTeamIds.add(ca.team.id);
          matchedClubs.push({
            teamId: ca.team.id,
            shortName: ca.team.shortName,
            name: ca.team.name,
          });
        }
      }
    }
  }

  // ── Step 3: Detect Former / Overseas Stars BEFORE Fuzzy Matching ────────
  const expandedTokens = new Set<string>();
  for (let i = 0; i < rawTokens.length; i++) {
    for (const v of tokenVariants[i]!) {
      if (v.length >= 2) expandedTokens.add(v);
    }
  }

  const nonPlStarsMentioned: string[] = [];
  const formerStarMatchedWords = new Set<string>();

  for (const star of NOTABLE_FORMER_STARS) {
    let hitAlias: string | null = null;
    for (const alias of star.aliases) {
      const key = normalizeLatinKey(alias);
      if (key.includes(" ")) {
        const keyWords = key.split(/\s+/);
        let phraseMatched = paddedMsg.includes(` ${key} `);
        // Also support Arabic proclitics on the first word of multi-word former stars ("لمحمد صلاح", "وهاري كين")
        if (!phraseMatched && keyWords.length <= rawTokens.length) {
          for (let start = 0; start <= rawTokens.length - keyWords.length; start++) {
            let ok = true;
            for (let k = 0; k < keyWords.length; k++) {
              const variants = tokenVariants[start + k]!;
              if (!variants.includes(keyWords[k]!)) {
                ok = false;
                break;
              }
            }
            if (ok) {
              phraseMatched = true;
              break;
            }
          }
        }
        if (phraseMatched) {
          hitAlias = key;
          break;
        }
      } else if (expandedTokens.has(key)) {
        hitAlias = key;
        break;
      }
    }
    if (!hitAlias) continue;

    const lastToken = normalizeLatinKey(star.canonical.split(" ").at(-1) ?? "");
    const existsInDataset = indexed.some(
      (entry) =>
        entry.webKey === lastToken ||
        entry.secondKey === lastToken ||
        entry.singleExactKeys.has(lastToken)
    );
    if (!existsInDataset) {
      nonPlStarsMentioned.push(star.canonical);
      for (const w of hitAlias.split(/\s+/)) formerStarMatchedWords.add(w);
    }
  }

  // ── Step 4: Unconsumed Single-Token Candidate Pool ──────────────────────
  const candidateTokens = new Set<string>();
  for (let i = 0; i < rawTokens.length; i++) {
    if (consumedForPlayers.has(i) || matchedClubTokenIndices.has(i)) continue;
    for (const v of tokenVariants[i]!) {
      if (
        v.length >= 3 &&
        !STOP_WORDS.has(v) &&
        !formerStarMatchedWords.has(v) &&
        !/^\d+$/.test(v)
      ) {
        candidateTokens.add(v);
      }
    }
  }

  // Identify tokens that already match an exact player identity so fuzzy NEVER runs on them
  const exactMatchedTokens = new Set<string>();
  const exactPlayersByToken = new Map<string, number[]>();

  for (const tok of candidateTokens) {
    const hits: number[] = [];
    for (const entry of indexed) {
      if (entry.singleExactKeys.has(tok)) {
        hits.push(entry.player.id);
      }
    }
    // Also check explicit homonym single tokens ("bruno", "برونو", "pedro", "بيدرو", "timber", "cunha", "white")
    const explicitAmbig = EXPLICIT_AMBIGUOUS_SINGLE_TOKENS[tok];
    if (explicitAmbig) {
      for (const ref of explicitAmbig) {
        const matched = indexed.find(
          (e) =>
            e.webKey === ref.webKey &&
            e.player.team.shortName.toUpperCase() === ref.teamShort
        );
        if (matched && !hits.includes(matched.player.id)) {
          hits.push(matched.player.id);
        }
      }
    }
    if (hits.length > 0) {
      exactMatchedTokens.add(tok);
      exactPlayersByToken.set(tok, hits);
    }
  }

  // ── Step 5: Score Each Player (Exact Phrase > Exact Token > Safe Fuzzy) ─
  const constraints = extractConstraints(message);
  const effectivePosHint = params.preferredPositionId ?? constraints.positionId;
  const scored: ResolvedPlayerMatch[] = [];

  for (const entry of indexed) {
    let bestScore = phraseHitScores.get(entry.player.id) ?? 0;
    let confidence: "exact" | "fuzzy" = bestScore > 0 ? "exact" : "fuzzy";

    // Single-token exact matches
    for (const [tok, pids] of exactPlayersByToken.entries()) {
      if (pids.includes(entry.player.id)) {
        // Explicit homonym bare token gets slightly lower base (116) than full phrase (155)
        const base =
          entry.webKey === tok || entry.secondKey === tok ? 120 : 114;
        if (base > bestScore) {
          bestScore = base;
          confidence = "exact";
        }
      }
    }

    // Safe Fuzzy Matching (ONLY when no exact match on this token, length >= 5 for BOTH AR & Latin)
    if (bestScore === 0) {
      for (const tok of candidateTokens) {
        if (
          exactMatchedTokens.has(tok) ||
          matchedClubWords.has(tok) ||
          formerStarMatchedWords.has(tok)
        ) {
          continue;
        }
        if (tok.length < 5) continue;

        const tokIsAr = /[\u0600-\u06FF]/.test(tok);
        // Dist 1 for 5..7 chars; dist 2 ONLY for >= 8 chars (prevents 6-7 char false matches)
        const maxDist = tok.length >= 8 ? 2 : 1;

        for (const target of entry.fuzzyTargets) {
          const targetIsAr = /[\u0600-\u06FF]/.test(target);
          if (tokIsAr !== targetIsAr) continue;
          // Require matching first character when allowing dist=2 so unrelated long words don't collide
          if (maxDist === 2 && tok[0] !== target[0] && tok.at(-1) !== target.at(-1)) {
            continue;
          }

          const dist = boundedEditDistance(tok, target, maxDist);
          if (dist <= maxDist) {
            const fuzzyScore = dist === 1 ? 86 : 74;
            if (fuzzyScore > bestScore) {
              bestScore = fuzzyScore;
            }
          }
        }
      }
    }

    if (bestScore <= 0) continue;

    const isOwned = owned.has(entry.player.id);
    const ownPct = entry.player.selectedByPercent ?? 0;
    const clubMatchedExplicitly =
      seenTeamIds.has(entry.player.team.id) ||
      params.preferredTeamId === entry.player.team.id;
    // Explicit club mention (+75) decisively overrides ownership & popularity!
    const clubBoost = clubMatchedExplicitly ? 75 : 0;
    const posBoost =
      effectivePosHint && entry.player.position.id === effectivePosHint
        ? 22
        : 0;
    const squadAdj =
      preferOwned === "prefer"
        ? isOwned
          ? 36
          : 0
        : preferOwned === "avoid"
          ? isOwned
            ? -28
            : 0
          : isOwned
            ? 8
            : 0;
    const popularityBoost = Math.min(20, Math.log10(ownPct + 1) * 10);
    const activeBoost =
      entry.player.minutes > 0 || entry.player.totalPoints > 0 ? 12 : -8;

    scored.push({
      playerId: entry.player.id,
      webName: entry.player.webName,
      teamShort: entry.player.team.shortName,
      positionId: entry.player.position.id as AskPositionId,
      priceTenths: entry.player.nowCost,
      ownershipPct: ownPct,
      isOwned,
      confidence,
      score: Math.round(
        bestScore + clubBoost + posBoost + squadAdj + popularityBoost + activeBoost
      ),
    });
  }

  scored.sort((a, b) => b.score - a.score);

  // Suppress 0-minute / 0-point homonym shadows (e.g. Alex Palmer IPS 0pts) when an active
  // player with the exact same webName (e.g. Cole Palmer CHE 65pts) already matched,
  // unless the shadow's club was explicitly mentioned in the message.
  const activeMatchedWebKeys = new Set<string>();
  for (const item of scored) {
    const raw = byPlayerId.get(item.playerId)?.player;
    if (raw && (raw.minutes > 0 || raw.totalPoints > 0)) {
      activeMatchedWebKeys.add(normalizeLatinKey(raw.webName));
    }
  }
  const cleanScored = scored.filter((item) => {
    const raw = byPlayerId.get(item.playerId)?.player;
    if (!raw) return false;
    if (raw.minutes > 0 || raw.totalPoints > 0) return true;
    if (seenTeamIds.has(raw.team.id) || owned.has(raw.id)) return true;
    return !activeMatchedWebKeys.has(normalizeLatinKey(raw.webName));
  });

  // ── Step 6: Detect Competing Active Homonyms (`ambiguousMatches`) ───────
  const ambiguousMatches: AmbiguousPlayerGroup[] = [];
  const checkAmbiguousGroup = (tokenLabel: string, pids: number[]) => {
    if (pids.length < 2) return;
    const activeEntries = pids
      .map((id) => byPlayerId.get(id))
      .filter(
        (e): e is IndexedPlayer =>
          Boolean(e) &&
          (e!.player.minutes > 0 ||
            e!.player.totalPoints > 0 ||
            (e!.player.selectedByPercent ?? 0) >= 1.5)
      );
    if (activeEntries.length < 2) return;

    // If user explicitly mentioned one of these candidates' clubs or positions uniquely, NOT ambiguous
    const clubFiltered =
      seenTeamIds.size > 0 || params.preferredTeamId
        ? activeEntries.filter(
            (e) =>
              seenTeamIds.has(e.player.team.id) ||
              e.player.team.id === params.preferredTeamId
          )
        : [];
    if (clubFiltered.length === 1) return;

    if (effectivePosHint) {
      const posFiltered = activeEntries.filter(
        (e) => e.player.position.id === effectivePosHint
      );
      if (posFiltered.length === 1) return;
    }

    // If one candidate has real FPL points and the other has 0 pts & 0 mins (e.g. Palmer CHE 65pts vs Palmer IPS 0pts), NOT ambiguous
    const scoringEntries = activeEntries.filter(
      (e) => e.player.totalPoints >= 5 || e.player.minutes >= 90
    );
    if (scoringEntries.length < 2) return;

    scoringEntries.sort(
      (a, b) =>
        b.player.totalPoints - a.player.totalPoints ||
        (b.player.selectedByPercent ?? 0) - (a.player.selectedByPercent ?? 0)
    );

    ambiguousMatches.push({
      queryToken: tokenLabel,
      candidates: scoringEntries.slice(0, 3).map((e) => ({
        playerId: e.player.id,
        webName: e.player.webName,
        teamShort: e.player.team.shortName,
        positionId: e.player.position.id as AskPositionId,
        priceTenths: e.player.nowCost,
        seasonPoints: e.player.totalPoints,
        isOwned: owned.has(e.player.id),
      })),
    });
  };

  for (const [tok, pids] of exactPlayersByToken.entries()) {
    checkAmbiguousGroup(tok, pids);
  }
  for (const [phrase, pids] of phraseMatchedPlayersBySpan.entries()) {
    checkAmbiguousGroup(phrase, pids);
  }

  return {
    players: cleanScored.slice(0, 8),
    ambiguousMatches: ambiguousMatches.slice(0, 3),
    clubs: matchedClubs.slice(0, 4),
    nonPlStarsMentioned,
    constraints,
  };
}

/**
 * Resolves a single player query with full awareness of ambiguity and buy/sell context.
 */
export function resolveSinglePlayerDetailed(params: {
  query: string | number;
  dataset: PlannerDataset;
  ownedPlayerIds?: ReadonlySet<number>;
  preferOwned?: "prefer" | "avoid" | "neutral";
  preferredPositionId?: AskPositionId | null;
  preferredTeamId?: number | null;
}): {
  player: PlannerPlayer | null;
  ambiguousCandidates: AmbiguousPlayerGroup["candidates"];
} {
  if (typeof params.query === "number" && Number.isInteger(params.query)) {
    return {
      player: params.dataset.players.find((p) => p.id === params.query) ?? null,
      ambiguousCandidates: [],
    };
  }
  const text = String(params.query ?? "").trim();
  if (!text) return { player: null, ambiguousCandidates: [] };

  const asNum = Number(text);
  if (Number.isInteger(asNum) && asNum > 0) {
    const direct = params.dataset.players.find((p) => p.id === asNum);
    if (direct) return { player: direct, ambiguousCandidates: [] };
  }

  const resolved = resolveAskEntities({
    message: text,
    dataset: params.dataset,
    ownedPlayerIds: params.ownedPlayerIds,
    preferOwned: params.preferOwned ?? "neutral",
    preferredPositionId: params.preferredPositionId,
    preferredTeamId: params.preferredTeamId,
  });

  const top = resolved.players[0];
  if (!top) return { player: null, ambiguousCandidates: [] };

  const player =
    params.dataset.players.find((p) => p.id === top.playerId) ?? null;

  // Surface ambiguity if the resolved top player belongs to an ambiguous group
  const ambig = resolved.ambiguousMatches.find((g) =>
    g.candidates.some((c) => c.playerId === top.playerId)
  );
  // If preferOwned is "prefer" and exactly one candidate in the group is owned, disambiguate cleanly!
  if (ambig && params.preferOwned === "prefer") {
    const ownedInGroup = ambig.candidates.filter((c) => c.isOwned);
    if (ownedInGroup.length === 1) {
      const exactOwned =
        params.dataset.players.find(
          (p) => p.id === ownedInGroup[0]!.playerId
        ) ?? player;
      return { player: exactOwned, ambiguousCandidates: [] };
    }
  }
  if (ambig && params.preferOwned === "avoid") {
    const unownedInGroup = ambig.candidates.filter((c) => !c.isOwned);
    if (unownedInGroup.length === 1) {
      const exactUnowned =
        params.dataset.players.find(
          (p) => p.id === unownedInGroup[0]!.playerId
        ) ?? player;
      return { player: exactUnowned, ambiguousCandidates: [] };
    }
  }

  return {
    player,
    ambiguousCandidates: ambig?.candidates ?? [],
  };
}

/**
 * Resolves a single player name or ID query string (backwards-compatible wrapper
 * supporting `preferOwned` and optional position/team hints).
 */
export function resolveSinglePlayerId(params: {
  query: string | number;
  dataset: PlannerDataset;
  ownedPlayerIds?: ReadonlySet<number>;
  preferOwned?: "prefer" | "avoid" | "neutral";
  preferredPositionId?: AskPositionId | null;
  preferredTeamId?: number | null;
}): PlannerPlayer | null {
  return resolveSinglePlayerDetailed(params).player;
}

/**
 * Resolves a Premier League club from an integer `teamId`, 3-letter code (`MCI`),
 * English/Arabic club name (`Man City`, `السيتي`), or verified 2026/27 coach name.
 */
export function resolveClubFromQuery(
  query: string | number | null | undefined,
  dataset: PlannerDataset
): PlannerDataset["teams"][number] | null {
  if (query === null || query === undefined) return null;
  if (typeof query === "number" && Number.isInteger(query) && query > 0) {
    return dataset.teams.find((t) => t.id === query) ?? null;
  }
  const text = String(query).trim();
  if (!text) return null;
  const asNum = Number(text);
  if (Number.isInteger(asNum) && asNum > 0) {
    const byId = dataset.teams.find((t) => t.id === asNum);
    if (byId) return byId;
  }

  const upper = text.toUpperCase();
  const byCode = dataset.teams.find((t) => t.shortName.toUpperCase() === upper);
  if (byCode) return byCode;

  const norm = normalizeLatinKey(text);
  for (const team of dataset.teams) {
    const code = team.shortName.toUpperCase();
    const syns = [
      normalizeLatinKey(team.shortName),
      normalizeLatinKey(team.name),
      ...(team.nameAr ? [normalizeLatinKey(team.nameAr)] : []),
      ...(CLUB_SYNONYMS[code] ?? []).map((s) => normalizeLatinKey(s)),
      ...getVerifiedCoachAliases(code),
    ];
    if (syns.includes(norm)) return team;
  }

  const resolved = resolveAskEntities({ message: text, dataset });
  if (resolved.clubs[0]) {
    return dataset.teams.find((t) => t.id === resolved.clubs[0]!.teamId) ?? null;
  }
  return null;
}
