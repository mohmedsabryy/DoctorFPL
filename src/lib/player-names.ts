import type { Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import type { PlayerTeamRef } from "./player-types";

/**
 * Arabic transliterations for prominent 2026/27 Premier League players when
 * `webNameAr` in the mirror is null, enabling natural Arabic display & search.
 * Keys match the live 2026/27 FPL `webName` values verbatim.
 */
const ARABIC_PLAYER_NAMES: Record<string, string> = {
  // ── Core Superstars & Top 2026/27 Performers ───────────────────────────
  // i18n-exempt: player surname transliteration map
  Haaland: "هالاند",
  // i18n-exempt: player surname transliteration map
  Groß: "غروس",
  // i18n-exempt: player surname transliteration map
  Palmer: "بالمر",
  // i18n-exempt: player surname transliteration map
  Saka: "ساكا",
  // i18n-exempt: player surname transliteration map
  Isak: "إيزاك",
  // i18n-exempt: player surname transliteration map
  Wirtz: "فيرتز",
  // i18n-exempt: player surname transliteration map
  Gabriel: "غابرييل",
  // i18n-exempt: player surname transliteration map
  Saliba: "ساليبا",
  // i18n-exempt: player surname transliteration map
  Raya: "رايا",
  // i18n-exempt: player surname transliteration map
  Ødegaard: "أوديغارد",
  // i18n-exempt: player surname transliteration map
  Rice: "رايس",
  // i18n-exempt: player surname transliteration map
  Havertz: "هافيرتز",
  // i18n-exempt: player surname transliteration map
  Calafiori: "كالافيوري",
  // i18n-exempt: player surname transliteration map
  "J.Timber": "تيمبر",
  // i18n-exempt: player surname transliteration map
  Timber: "تيمبر",
  // i18n-exempt: player surname transliteration map
  White: "بن وايت",
  // i18n-exempt: player surname transliteration map
  "G.Jesus": "غابرييل خيسوس",
  // i18n-exempt: player surname transliteration map
  Martinelli: "مارتينيلي",
  // i18n-exempt: player surname transliteration map
  Madueke: "مادويكي",
  // i18n-exempt: player surname transliteration map
  Tzolis: "تزوليس",
  // i18n-exempt: player surname transliteration map
  Eze: "إيزي",
  // i18n-exempt: player surname transliteration map
  "Bruno G.": "برونو غيماريش",

  // ── Liverpool ──────────────────────────────────────────────────────────
  // i18n-exempt: player surname transliteration map
  "A.Becker": "أليسون",
  // i18n-exempt: player surname transliteration map
  Virgil: "فان دايك",
  // i18n-exempt: player surname transliteration map
  "Van Dijk": "فان دايك",
  // i18n-exempt: player surname transliteration map
  Jacquet: "جاكيه",
  // i18n-exempt: player surname transliteration map
  Araujo: "أراوخو",
  // i18n-exempt: player surname transliteration map
  Gakpo: "جاكبو",
  // i18n-exempt: player surname transliteration map
  "Mac Allister": "ماك أليستر",
  // i18n-exempt: player surname transliteration map
  Szoboszlai: "سوبوسلاي",
  // i18n-exempt: player surname transliteration map
  Gravenberch: "غرافينبيرخ",
  // i18n-exempt: player surname transliteration map
  Kerkez: "كيركيز",
  // i18n-exempt: player surname transliteration map
  Frimpong: "فريمبونغ",
  // i18n-exempt: player surname transliteration map
  Ekitiké: "إيكيتيكي",
  // i18n-exempt: player surname transliteration map
  Barcola: "باركولا",
  // i18n-exempt: player surname transliteration map
  Munoz: "فيكتور مونيوز",

  // ── Man City ───────────────────────────────────────────────────────────
  // i18n-exempt: player surname transliteration map
  Foden: "فودين",
  // i18n-exempt: player surname transliteration map
  Gvardiol: "غفارديول",
  // i18n-exempt: player surname transliteration map
  Guéhi: "غيهي",
  // i18n-exempt: player surname transliteration map
  Donnarumma: "دوناروما",
  // i18n-exempt: player surname transliteration map
  Cherki: "شرقي",
  // i18n-exempt: player surname transliteration map
  Doku: "دوكو",
  // i18n-exempt: player surname transliteration map
  Rodrigo: "رودري",
  // i18n-exempt: player surname transliteration map
  Semenyo: "سيمينيو",
  // i18n-exempt: player surname transliteration map
  Enzo: "إنزو فرنانديز",
  // i18n-exempt: player surname transliteration map
  Anderson: "أندرسون",
  // i18n-exempt: player surname transliteration map
  Ndiaye: "ندياي",
  // i18n-exempt: player surname transliteration map
  "O'Reilly": "أوريلي",
  // i18n-exempt: player surname transliteration map
  Rúben: "روبن دياز",
  // i18n-exempt: player surname transliteration map
  "Matheus N.": "ماثيوس نونيز",
  // i18n-exempt: player surname transliteration map
  Khusanov: "خوسانوف",
  // i18n-exempt: player surname transliteration map
  "Aït-Nouri": "آيت نوري",

  // ── Man Utd ────────────────────────────────────────────────────────────
  // i18n-exempt: player surname transliteration map
  "B.Fernandes": "برونو فرنانديز",
  // i18n-exempt: player surname transliteration map
  Amad: "أماد ديالو",
  // i18n-exempt: player surname transliteration map
  Mbeumo: "مبيومو",
  // i18n-exempt: player surname transliteration map
  Cunha: "كونيا",
  // i18n-exempt: player surname transliteration map
  Mainoo: "ماينو",
  // i18n-exempt: player surname transliteration map
  Onana: "أونانا",
  // i18n-exempt: player surname transliteration map
  Rashford: "راشفورد",
  // i18n-exempt: player surname transliteration map
  Šeško: "شيشكو",
  // i18n-exempt: player surname transliteration map
  Tielemans: "تيليمانس",
  // i18n-exempt: player surname transliteration map
  Lammens: "لامينس",

  // ── Chelsea ────────────────────────────────────────────────────────────
  // i18n-exempt: player surname transliteration map
  "João Pedro": "جواو بيدرو",
  // i18n-exempt: player surname transliteration map
  Caicedo: "كايسيدو",
  // i18n-exempt: player surname transliteration map
  James: "ريس جيمس",
  // i18n-exempt: player surname transliteration map
  Neto: "بيدرو نيتو",
  // i18n-exempt: player surname transliteration map
  Rogers: "روجرز",
  // i18n-exempt: player surname transliteration map
  Martinez: "مارتينيز",
  // i18n-exempt: player surname transliteration map
  Colwill: "كولويل",
  // i18n-exempt: player surname transliteration map
  Lacroix: "لاكروا",
  // i18n-exempt: player surname transliteration map
  Estêvão: "إستيفاو",
  // i18n-exempt: player surname transliteration map
  Lavia: "لافيا",
  // i18n-exempt: player surname transliteration map
  Acheampong: "أتشيمبونغ",

  // ── Aston Villa ────────────────────────────────────────────────────────
  // i18n-exempt: player surname transliteration map
  Watkins: "واتكينز",
  // i18n-exempt: player surname transliteration map
  "N.Jackson": "نيكولاس جاكسون",
  // i18n-exempt: player surname transliteration map
  Manzambi: "مانزامبي",
  // i18n-exempt: player surname transliteration map
  Konsa: "كونسا",
  // i18n-exempt: player surname transliteration map
  Cash: "كاش",
  // i18n-exempt: player surname transliteration map
  McGinn: "ماكغين",
  // i18n-exempt: player surname transliteration map
  Alysson: "أليسون إدوارد",
  // i18n-exempt: player surname transliteration map
  Suzuki: "سوزوكي",
  // i18n-exempt: player surname transliteration map
  Kamara: "كامارا",
  // i18n-exempt: player surname transliteration map
  Buendía: "بوينديا",
  // i18n-exempt: player surname transliteration map
  Gomes: "جواو غوميز",
  // i18n-exempt: player surname transliteration map
  Garnacho: "غارناتشو",
  // i18n-exempt: player surname transliteration map
  Lindelöf: "ليندلوف",

  // ── Brighton ───────────────────────────────────────────────────────────
  // i18n-exempt: player surname transliteration map
  Vuskovic: "فوسكوفيتش",
  // i18n-exempt: player surname transliteration map
  Gomez: "غوميز",
  // i18n-exempt: player surname transliteration map
  Kostoulas: "كوستولاس",
  // i18n-exempt: player surname transliteration map
  Mitoma: "ميتوما",
  // i18n-exempt: player surname transliteration map
  Verbruggen: "فيربروغن",
  // i18n-exempt: player surname transliteration map
  "De Cuyper": "دي كويبر",
  // i18n-exempt: player surname transliteration map
  Ayari: "أياري",
  // i18n-exempt: player surname transliteration map
  Boscagli: "بوسكالي",
  // i18n-exempt: player surname transliteration map
  "F.Kadıoğlu": "كاديوغلو",
  // i18n-exempt: player surname transliteration map
  Dunk: "دانك",
  // i18n-exempt: player surname transliteration map
  Hinshelwood: "هينشيلوود",
  // i18n-exempt: player surname transliteration map
  Costinha: "كوستينيا",

  // ── Bournemouth ────────────────────────────────────────────────────────
  // i18n-exempt: player surname transliteration map
  Evanilson: "إيفانيلسون",
  // i18n-exempt: player surname transliteration map
  Hill: "جيمس هيل",
  // i18n-exempt: player surname transliteration map
  Silva: "أنتونيو سيلفا",
  // i18n-exempt: player surname transliteration map
  Kluivert: "كلويفرت",
  // i18n-exempt: player surname transliteration map
  Tavernier: "تافيرنييه",
  // i18n-exempt: player surname transliteration map
  Senesi: "سينيسي",
  // i18n-exempt: player surname transliteration map
  Petrović: "بيتروفيتش",
  // i18n-exempt: player surname transliteration map
  Truffert: "تروفيرت",
  // i18n-exempt: player surname transliteration map
  Rayan: "رايان",
  // i18n-exempt: player surname transliteration map
  Scott: "سكوت",
  // i18n-exempt: player surname transliteration map
  Adams: "آدامز",
  // i18n-exempt: player surname transliteration map
  Smith: "آدم سميث",

  // ── Tottenham ──────────────────────────────────────────────────────────
  // i18n-exempt: player surname transliteration map
  Marmoush: "مرموش",
  // i18n-exempt: player surname transliteration map
  "Van Hecke": "فان هيكي",
  // i18n-exempt: player surname transliteration map
  "Van de Ven": "فان دي فين",
  // i18n-exempt: player surname transliteration map
  "Pedro Porro": "بيدرو بورو",
  // i18n-exempt: player surname transliteration map
  Kinsky: "كينسكي",
  // i18n-exempt: player surname transliteration map
  Robertson: "روبرتسون",
  // i18n-exempt: player surname transliteration map
  Kudus: "قدوس",
  // i18n-exempt: player surname transliteration map
  Solanke: "سولانكي",
  // i18n-exempt: player surname transliteration map
  Maddison: "ماديسون",
  // i18n-exempt: player surname transliteration map
  Kulusevski: "كولوسيفسكي",
  // i18n-exempt: player surname transliteration map
  Tonali: "تونالي",
  // i18n-exempt: player surname transliteration map
  Gray: "غراي",
  // i18n-exempt: player surname transliteration map
  Fernandes: "ماتيوس فرنانديز",

  // ── Newcastle ──────────────────────────────────────────────────────────
  // i18n-exempt: player surname transliteration map
  Barnes: "بارنز",
  // i18n-exempt: player surname transliteration map
  Hall: "لويس هال",
  // i18n-exempt: player surname transliteration map
  Livramento: "ليفرمينتو",
  // i18n-exempt: player surname transliteration map
  Pope: "نيك بوب",
  // i18n-exempt: player surname transliteration map
  Wissa: "ويسا",
  // i18n-exempt: player surname transliteration map
  Horníček: "هورنيتشيك",
  // i18n-exempt: player surname transliteration map
  Thiaw: "ثياو",
  // i18n-exempt: player surname transliteration map
  Willock: "ويلوك",
  // i18n-exempt: player surname transliteration map
  Elanga: "إيلانغا",
  // i18n-exempt: player surname transliteration map
  "J.Murphy": "مورفي",
  // i18n-exempt: player surname transliteration map
  Burn: "دان بيرن",
  // i18n-exempt: player surname transliteration map
  Dedić: "ديديتش",
  // i18n-exempt: player surname transliteration map
  "N.Gonzalez": "نيكو غونزاليس",

  // ── Leeds United ───────────────────────────────────────────────────────
  // i18n-exempt: player surname transliteration map
  Muharemović: "محرموفيتش",
  // i18n-exempt: player surname transliteration map
  Bogle: "بوغل",
  // i18n-exempt: player surname transliteration map
  "Calvert-Lewin": "كالفيرت لوين",
  // i18n-exempt: player surname transliteration map
  Justin: "جاستن",
  // i18n-exempt: player surname transliteration map
  Ampadu: "أمبادو",
  // i18n-exempt: player surname transliteration map
  Elvedi: "إلفيدي",
  // i18n-exempt: player surname transliteration map
  Okafor: "أوكافور",
  // i18n-exempt: player surname transliteration map
  Gudmundsson: "غودموندسون",
  // i18n-exempt: player surname transliteration map
  Stach: "شتاخ",
  // i18n-exempt: player surname transliteration map
  Tanaka: "تاناكا",
  // i18n-exempt: player surname transliteration map
  Longstaff: "لونغستاف",
  // i18n-exempt: player surname transliteration map
  Trafford: "ترافورد",

  // ── Brentford ──────────────────────────────────────────────────────────
  // i18n-exempt: player surname transliteration map
  "Lewis-Potter": "لويس بوتر",
  // i18n-exempt: player surname transliteration map
  Kelleher: "كيليهير",
  // i18n-exempt: player surname transliteration map
  Ajer: "آير",
  // i18n-exempt: player surname transliteration map
  "O.Dango": "دانغو واتارا",
  // i18n-exempt: player surname transliteration map
  Kayode: "كايودي",
  // i18n-exempt: player surname transliteration map
  Janelt: "يانيلت",
  // i18n-exempt: player surname transliteration map
  Schade: "شاده",
  // i18n-exempt: player surname transliteration map
  Anthony: "أنتوني",
  // i18n-exempt: player surname transliteration map
  Thiago: "تياغو",
  // i18n-exempt: player surname transliteration map
  "M.Sangaré": "سانغاري",
  // i18n-exempt: player surname transliteration map
  "Van den Berg": "فان دن بيرغ",
  // i18n-exempt: player surname transliteration map
  Damsgaard: "دامسغارد",

  // ── Everton ────────────────────────────────────────────────────────────
  // i18n-exempt: player surname transliteration map
  Barry: "باري",
  // i18n-exempt: player surname transliteration map
  "Dewsbury-Hall": "دوسبري هول",
  // i18n-exempt: player surname transliteration map
  Pickford: "بيكفورد",
  // i18n-exempt: player surname transliteration map
  Tarkowski: "تاركوفسكي",
  // i18n-exempt: player surname transliteration map
  Branthwaite: "برانثويت",
  // i18n-exempt: player surname transliteration map
  Mykolenko: "ميكولينكو",
  // i18n-exempt: player surname transliteration map
  Garner: "غارنر",
  // i18n-exempt: player surname transliteration map
  George: "جورج",
  // i18n-exempt: player surname transliteration map
  Armstrong: "أرمسترونغ",

  // ── Hull City ──────────────────────────────────────────────────────────
  // i18n-exempt: player surname transliteration map
  Tzolakis: "تزولاكيس",
  // i18n-exempt: player surname transliteration map
  McBurnie: "ماكبيرني",
  // i18n-exempt: player surname transliteration map
  Ajayi: "أجايي",
  // i18n-exempt: player surname transliteration map
  Belloumi: "بلومي",
  // i18n-exempt: player surname transliteration map
  Mendy: "ميندي",
  // i18n-exempt: player surname transliteration map
  Egan: "إيغان",
  // i18n-exempt: player surname transliteration map
  Slater: "سلاتر",
  // i18n-exempt: player surname transliteration map
  Giles: "جايلز",
  // i18n-exempt: player surname transliteration map
  Coyle: "كويل",

  // ── Coventry, Ipswich, Sunderland ──────────────────────────────────────
  // i18n-exempt: player surname transliteration map
  Rudoni: "رودوني",
  // i18n-exempt: player surname transliteration map
  Thomas: "توماس",
  // i18n-exempt: player surname transliteration map
  "Thomas-Asante": "توماس أسانتي",
  // i18n-exempt: player surname transliteration map
  "van Ewijk": "فان إيفيك",
  // i18n-exempt: player surname transliteration map
  Rushworth: "راشورث",
  // i18n-exempt: player surname transliteration map
  Pinnock: "بينوك",
  // i18n-exempt: player surname transliteration map
  Dasilva: "داسيلفا",
  // i18n-exempt: player surname transliteration map
  Roefs: "روفس",
  // i18n-exempt: player surname transliteration map
  Hume: "هيوم",
  // i18n-exempt: player surname transliteration map
  Mukiele: "موكيلي",
  // i18n-exempt: player surname transliteration map
  "E.Le Fée": "إنزو لو في",
  // i18n-exempt: player surname transliteration map
  "O'Nien": "أونين",
  // i18n-exempt: player surname transliteration map
  Isidor: "إيزيدور",
  // i18n-exempt: player surname transliteration map
  Reinildo: "رينيلدو",
  // i18n-exempt: player surname transliteration map
  Brobbey: "بروبي",
  // i18n-exempt: player surname transliteration map
  Sadiki: "صديقي",
  // i18n-exempt: player surname transliteration map
  Xhaka: "تشاكا",
  // i18n-exempt: player surname transliteration map
  Enciso: "إنسيسو",
  // i18n-exempt: player surname transliteration map
  Davis: "ليف ديفيس",
  // i18n-exempt: player surname transliteration map
  Emersonn: "إيمرسون",
  // i18n-exempt: player surname transliteration map
  "O'Shea": "أوشيا",
  // i18n-exempt: player surname transliteration map
  Diop: "ديوب",
  // i18n-exempt: player surname transliteration map
  Ouattara: "واتارا",
  // i18n-exempt: player surname transliteration map
  Clarke: "جاك كلارك",
  // i18n-exempt: player surname transliteration map
  Florentino: "فلورنتينو",
  // i18n-exempt: player surname transliteration map
  Palacios: "بالاسيوس",

  // ── Forest, Palace, Fulham ─────────────────────────────────────────────
  // i18n-exempt: player surname transliteration map
  "Gibbs-White": "غيبس وايت",
  // i18n-exempt: player surname transliteration map
  Wood: "كريس وود",
  // i18n-exempt: player surname transliteration map
  Aina: "أينا",
  // i18n-exempt: player surname transliteration map
  Murillo: "موريلو",
  // i18n-exempt: player surname transliteration map
  Sels: "سيلس",
  // i18n-exempt: player surname transliteration map
  Muñoz: "دانيال مونيوز",
  // i18n-exempt: player surname transliteration map
  "N.Williams": "نيكو ويليامز",
  // i18n-exempt: player surname transliteration map
  Delap: "ديلاب",
  // i18n-exempt: player surname transliteration map
  Schlager: "شلاغر",
  // i18n-exempt: player surname transliteration map
  Ndoye: "ندوي",
  // i18n-exempt: player surname transliteration map
  "Jair Cunha": "جايير كونيا",
  // i18n-exempt: player surname transliteration map
  McAtee: "ماكاتي",
  // i18n-exempt: player surname transliteration map
  "Igor Jesus": "إيغور خيسوس",
  // i18n-exempt: player surname transliteration map
  Mateta: "ماتيتا",
  // i18n-exempt: player surname transliteration map
  Henderson: "هندرسون",
  // i18n-exempt: player surname transliteration map
  Yeremy: "يريمي بينو",
  // i18n-exempt: player surname transliteration map
  Kamada: "كامادا",
  // i18n-exempt: player surname transliteration map
  Wharton: "وارتون",
  // i18n-exempt: player surname transliteration map
  Mitchell: "ميتشل",
  // i18n-exempt: player surname transliteration map
  "Strand Larsen": "ستراند لارسن",
  // i18n-exempt: player surname transliteration map
  Richards: "ريتشاردز",
  // i18n-exempt: player surname transliteration map
  Sarr: "إسماعيلا سار",
  // i18n-exempt: player surname transliteration map
  Robinson: "روبنسون",
  // i18n-exempt: player surname transliteration map
  Iwobi: "إيوبي",
  // i18n-exempt: player surname transliteration map
  Leno: "لينو",
  // i18n-exempt: player surname transliteration map
  King: "جوش كينغ",
  // i18n-exempt: player surname transliteration map
  Castagne: "كاستاني",
  // i18n-exempt: player surname transliteration map
  Muniz: "مونيز",
  // i18n-exempt: player surname transliteration map
  Bassey: "باسي",
  // i18n-exempt: player surname transliteration map
  Affengruber: "أفينغروبر",
  // i18n-exempt: player surname transliteration map
  Charles: "تشارلز",
  // i18n-exempt: player surname transliteration map
  Bobb: "بوب",
  // i18n-exempt: player surname transliteration map
  Berge: "بيرغي",
  // i18n-exempt: player surname transliteration map
  Gonzalo: "غونزالو غارسيا",
};

/**
 * Normalizes Arabic & Latin search strings so hamza/ta-marbuta/diacritics never
 * block an FPL manager's search query (e.g. "ارسنال" matches "أرسنال", "ايزاك" matches "إيزاك").
 */
export function normalizeSearchToken(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/ß/g, "ss")
    .replace(/ø/g, "o")
    .replace(/đ/g, "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي");
}

export function playerArabicFallback(
  webName: string,
  webNameAr: string | null | undefined
): string | null {
  if (webNameAr && webNameAr.trim().length > 0) return webNameAr;
  return ARABIC_PLAYER_NAMES[webName] ?? null;
}

/**
 * Official FPL display name for `/players` — always returns the crisp English
 * `webName` across both EN & AR UIs, while `playerArabicFallback` stays active
 * for bilingual search queries.
 */
export function formatPlayerDisplayName(
  player: { webName: string; webNameAr?: string | null },
  _locale?: Locale
): string {
  void _locale;
  return player.webName;
}

/**
 * Official English club label for `/players` (`ARS` / `BHA` when `compact`, or
 * `Arsenal` / `Brighton` when full) regardless of UI locale.
 */
export function formatPlayerClubName(
  team: PlayerTeamRef,
  compact = false
): string {
  if (compact) return team.shortName;
  const enClubs = getDictionary("en").settings.clubs as Record<string, string>;
  return enClubs[team.shortName] ?? team.name;
}
