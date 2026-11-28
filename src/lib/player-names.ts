import type { Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import type { PlayerTeamRef } from "./player-types";

/**
 * Arabic transliterations for prominent 2026/27 Premier League players when
 * `webNameAr` in the mirror is null, enabling natural Arabic display & search.
 */
const ARABIC_PLAYER_NAMES: Record<string, string> = {
  // i18n-exempt: player surname transliteration map
  Haaland: "هالاند",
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
  Timber: "تيمبر",
  // i18n-exempt: player surname transliteration map
  "A.Becker": "أليسون",
  // i18n-exempt: player surname transliteration map
  "Van Dijk": "فان دايك",
  // i18n-exempt: player surname transliteration map
  Konaté: "كوناتي",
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
  Foden: "فودين",
  // i18n-exempt: player surname transliteration map
  Gvardiol: "غفارديول",
  // i18n-exempt: player surname transliteration map
  Marmoush: "مرموش",
  // i18n-exempt: player surname transliteration map
  Cherki: "شرقي",
  // i18n-exempt: player surname transliteration map
  Savinho: "سافينيو",
  // i18n-exempt: player surname transliteration map
  Doku: "دوكو",
  // i18n-exempt: player surname transliteration map
  Rodri: "رودري",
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
  "N.Jackson": "نيكولاس جاكسون",
  // i18n-exempt: player surname transliteration map
  "João Pedro": "جواو بيدرو",
  // i18n-exempt: player surname transliteration map
  Enzo: "إنزو فرنانديز",
  // i18n-exempt: player surname transliteration map
  Caicedo: "كايسيدو",
  // i18n-exempt: player surname transliteration map
  Cucurella: "كوكوريلا",
  // i18n-exempt: player surname transliteration map
  "R.James": "ريس جيمس",
  // i18n-exempt: player surname transliteration map
  Neto: "بيدرو نيتو",
  // i18n-exempt: player surname transliteration map
  Watkins: "واتكينز",
  // i18n-exempt: player surname transliteration map
  Rogers: "روجرز",
  // i18n-exempt: player surname transliteration map
  "E.Martínez": "إيميليانو مارتينيز",
  // i18n-exempt: player surname transliteration map
  Konsa: "كونسا",
  // i18n-exempt: player surname transliteration map
  Gordon: "غوردون",
  // i18n-exempt: player surname transliteration map
   Bruno: "برونو غيماريش",
  // i18n-exempt: player surname transliteration map
  "B.Guimarães": "برونو غيماريش",
  // i18n-exempt: player surname transliteration map
  Hall: "لويس هول",
  // i18n-exempt: player surname transliteration map
  Livramento: "ليفرمينتو",
  // i18n-exempt: player surname transliteration map
  Pope: "نيك بوب",
  // i18n-exempt: player surname transliteration map
  Solanke: "سولانكي",
  // i18n-exempt: player surname transliteration map
  Maddison: "ماديسون",
  // i18n-exempt: player surname transliteration map
  Kulusevski: "كولوسيفسكي",
  // i18n-exempt: player surname transliteration map
  Porro: "بيدرو بورو",
  // i18n-exempt: player surname transliteration map
  "Van de Ven": "فان دي فين",
  // i18n-exempt: player surname transliteration map
  Semenyo: "سيمينيو",
  // i18n-exempt: player surname transliteration map
  Evanilson: "إيفانيلسون",
  // i18n-exempt: player surname transliteration map
  Kluivert: "كلويفرت",
  // i18n-exempt: player surname transliteration map
  Tavernier: "تافيرنييه",
  // i18n-exempt: player surname transliteration map
  Bowen: "بوين",
  // i18n-exempt: player surname transliteration map
  Kudus: "قدوس",
  // i18n-exempt: player surname transliteration map
  Paquetá: "باكيتا",
  // i18n-exempt: player surname transliteration map
  Pickford: "بيكفورد",
  // i18n-exempt: player surname transliteration map
  Tarkowski: "تاركوفسكي",
  // i18n-exempt: player surname transliteration map
  Branthwaite: "برانثويت",
  // i18n-exempt: player surname transliteration map
  Ndiaye: "ندياي",
  // i18n-exempt: player surname transliteration map
  Eze: "إيزي",
  // i18n-exempt: player surname transliteration map
  Mateta: "ماتيتا",
  // i18n-exempt: player surname transliteration map
  Muñoz: "مونيوز",
  // i18n-exempt: player surname transliteration map
  Henderson: "هندرسون",
  // i18n-exempt: player surname transliteration map
  Mitoma: "ميتوما",
  // i18n-exempt: player surname transliteration map
  Verbruggen: "فيربروغن",
  // i18n-exempt: player surname transliteration map
  "Van Hecke": "فان هيكي",
  // i18n-exempt: player surname transliteration map
  "De Cuyper": "دي كويبر",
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
  Robinson: "روبنسون",
  // i18n-exempt: player surname transliteration map
  Iwobi: "إيوبي",
  // i18n-exempt: player surname transliteration map
  Raúl: "راؤول خيمينيز",
  // i18n-exempt: player surname transliteration map
  Leno: "لينو",
  // i18n-exempt: player surname transliteration map
  Wissa: "ويسا",
  // i18n-exempt: player surname transliteration map
  Damsgaard: "دامسغارد",
  // i18n-exempt: player surname transliteration map
  Flekken: "فليكين",
  // i18n-exempt: player surname transliteration map
  Trafford: "ترافورد",
};

/**
 * Normalizes Arabic & Latin search strings so hamza/ta-marbuta/diacritics never
 * block an FPL manager's search query (e.g. "ارسنال" matches "أرسنال", "ايزاك" matches "إيزاك").
 */
export function normalizeSearchToken(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\u064B-\u065F\u0670]/g, "")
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
