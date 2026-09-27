import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { ar } from "../src/i18n/dictionaries/ar";
import { en } from "../src/i18n/dictionaries/en";

/**
 * Writes docs/03-i18n-strings.md from the two dictionaries.
 *
 * The doc is generated rather than hand-written for the same reason
 * `check:tokens` and `check:direction` exist: a hand-maintained copy of 170+
 * keys drifts the first time someone renames one. `npm run docs:i18n`
 * regenerates it; a reviewer reads the dictionary changes in the diff.
 *
 * English is the source of truth for the SHAPE. The table order is the key
 * order in `en.ts`, grouped by screen, so a translator reads one screen at a
 * time.
 */

type Dict = Record<string, unknown>;

/**
 * The approved FPL glossary — static, deliberately.
 *
 * Terms are NOT harvested from the strings above: a glossary that only holds
 * the words used today shrinks to nothing the moment a screen is reworded, and
 * its whole job is to stay put across sessions and phases. Every approved term
 * lives here whether or not it is used yet, so Phase 1 writes against it
 * instead of re-deciding the wording.
 *
 * Three classes, approved 2026-09 during the 10C-1 document review:
 *   1. Translate where Arabic sports media uses an Arabic word.
 *   2. Keep the community transliteration where the term is an official game
 *      mechanic players say in English.
 *   3. Acronyms the community says as-is stay in Latin script (see below).
 */
export const GLOSSARY: Array<{ term: string; arabic: string; rule: string }> = [
  { term: "Gameweek", arabic: "الجولة", rule: "Arabic term" },
  {
    term: "Fixtures",
    arabic: "المباريات",
    rule: "Arabic term — جدول المباريات in a title or nav context",
  },
  { term: "Transfers", arabic: "الانتقالات", rule: "Arabic term" },
  { term: "Captain", arabic: "الكابتن", rule: "Arabic term" },
  { term: "Vice Captain", arabic: "الفايس كابتن", rule: "Arabic term" },
  { term: "Clean Sheet", arabic: "شباك نظيفة", rule: "Arabic term" },
  { term: "Form", arabic: "المستوى", rule: "Arabic term" },
  { term: "Bonus", arabic: "نقاط البونص", rule: "Arabic term" },
  { term: "Ownership", arabic: "الملكية", rule: "Arabic term" },
  { term: "Differential", arabic: "الديفرنشال", rule: "Arabic term" },
  { term: "Template", arabic: "التيمبليت", rule: "Arabic term" },
  { term: "Deadline", arabic: "الديدلاين", rule: "Community transliteration" },
  { term: "Wildcard", arabic: "الوايلد كارد", rule: "Community transliteration" },
  { term: "Free Hit", arabic: "الفري هيت", rule: "Community transliteration" },
  { term: "Bench Boost", arabic: "البينش بوست", rule: "Community transliteration" },
  {
    term: "Triple Captain",
    arabic: "التريبل كابتن",
    rule: "Community transliteration",
  },
  { term: "Chips", arabic: "الخواص", rule: "Community transliteration" },
];

/** Acronyms the community says as-is; they stay Latin in both locales. */
export const LATIN_ACRONYMS: Array<{ term: string; note: string }> = [
  { term: "FDR", note: "" },
  { term: "BPS", note: "" },
  { term: "DEFCON", note: "التدخلات الدفاعية when spelled out" },
];

function isDict(value: unknown): value is Dict {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function leafCount(dictionary: Dict): number {
  return Object.values(dictionary).reduce<number>(
    (total, value) => total + (isDict(value) ? leafCount(value) : 1),
    0
  );
}

/** Rows for the direct string leaves of one object, with full dotted keys. */
function leafRows(enNode: Dict, arNode: Dict, prefix: string): string[] {
  return Object.entries(enNode)
    .filter(([, value]) => !isDict(value))
    .map(([key]) => {
      const path = prefix ? `${prefix}.${key}` : key;
      const english = String(enNode[key]);
      const arabic = typeof arNode[key] === "string" ? arNode[key] : "";
      return `| \`${path}\` | ${english} | ${arabic} |`;
    });
}

function nestedKeys(node: Dict): string[] {
  return Object.entries(node)
    .filter(([, value]) => isDict(value))
    .map(([key]) => key);
}

function table(rows: string[]): string {
  return ["| Key | English | العربية |", "|---|---|---|", ...rows].join("\n");
}

function placeholdersIn(english: Dict): string[] {
  const found = new Set<string>();
  const walk = (node: Dict) => {
    for (const value of Object.values(node)) {
      if (isDict(value)) walk(value);
      else for (const match of String(value).matchAll(/\{(\w+)\}/g)) found.add(match[1]!);
    }
  };
  walk(english);
  return [...found].sort();
}

function inventory(english: Dict, arabic: Dict): string[] {
  const out: string[] = ["## 3. Inventory", ""];
  const counters = { section: 0 };

  for (const [key, value] of Object.entries(english)) {
    if (!isDict(value)) continue;
    counters.section += 1;
    const arSection = isDict(arabic[key]) ? (arabic[key] as Dict) : {};

    out.push(`### 3.${counters.section} ${key}`, "");

    const own = leafRows(value, arSection, key);
    if (own.length > 0) {
      out.push(table(own), "");
    }

    for (const child of nestedKeys(value)) {
      const arChild = isDict(arSection[child]) ? (arSection[child] as Dict) : {};
      out.push(`#### ${key}.${child}`, "");
      out.push(table(leafRows(value[child] as Dict, arChild, `${key}.${child}`)), "");
    }
  }

  return out;
}

function main() {
  const english = en as unknown as Dict;
  const arabic = ar as unknown as Dict;
  const keys = leafCount(english);

  const doc = [
    "# 03 — i18n Strings",
    "",
    "> **Status:** Session 10C-1. Generated from the dictionaries; owns the string",
    "> inventory and the Arabic register and glossary. The Arabic gets its",
    "> line-by-line review in 10C-2, and `dir=\"rtl\"` flips in 10C-3 — until then",
    "> both locales render left-to-right.",
    "",
    "---",
    "",
    "## 1. The governing rule",
    "",
    "> **The source wins.**",
    "",
    "When `npm run check:strings` reports a hardcoded literal, that literal is",
    "copied into `src/i18n/dictionaries/en.ts` exactly as written — the source is",
    "never edited to match the dictionary. `en.ts` is the source of truth for the",
    "shape: `Dictionary` is derived from it and `ar.ts` is annotated with that",
    "type, so a missing or misspelled Arabic key is a compile error rather than a",
    "string that silently renders in the wrong language.",
    "",
    "This file is generated by `npm run docs:i18n` (`scripts/gen-i18n-doc.ts`).",
    "Edit the dictionaries and regenerate; never edit this file by hand.",
    "",
    "## 2. Conventions",
    "",
    "**Placeholders.** Anything variable is a `{name}` placeholder substituted by",
    "`format()`, never string concatenation. Arabic word order moves the variable",
    `(today: ${placeholdersIn(english).map((name) => `\`{${name}}\``).join(", ")})`,
    "and a concatenated sentence would produce broken Arabic even with every word",
    "right.",
    "",
    "**Register.** Modern Standard Arabic with a direct imperative — سجّل، احفظ،",
    "جرّب، اختر، ابدأ — and never يرجى. Not a dialect (the audience is",
    "Arabic-wide), and not formal (يرجى التسجيل is the machine-translated",
    "register).",
    "",
    "**Brands and names.** DoctorFPL, FPL, Fantasy Premier League, Google,",
    "Facebook and Telegram stay in Latin script. Arabic running text uses فانتازي",
    "for the game itself.",
    "",
    "**Digits.** Western throughout: FPL data is Western-numeral, and mixing",
    "numeral systems inside one table destroys column scanning.",
    "",
    ...inventory(english, arabic),
    "## 4. FPL glossary",
    "",
    "The approved glossary, complete and static: it lists every approved term",
    "whether or not it is used yet, because its job is to be durable across",
    "sessions and phases. Three classes:",
    "",
    "1. **Translate** where Arabic sports media uses an Arabic word.",
    "2. **Keep the community transliteration** where the term is an official",
    "   game mechanic players say in English.",
    "3. **Acronyms** the community says as-is stay in Latin script.",
    "",
    "| English | العربية | Class |",
    "|---|---|---|",
    ...GLOSSARY.map(
      (entry) => `| ${entry.term} | ${entry.arabic} | ${entry.rule} |`
    ),
    "",
    "Latin-script acronyms:",
    ...LATIN_ACRONYMS.map((entry) =>
      entry.note ? `- \`${entry.term}\` — ${entry.note}` : `- \`${entry.term}\``
    ),
    "",
    `_${keys} keys, generated from \`src/i18n/dictionaries/en.ts\`._`,
    "",
  ].join("\n");

  const target = resolve(process.cwd(), "docs/03-i18n-strings.md");
  writeFileSync(target, doc, "utf8");
  console.log(`docs:i18n wrote ${target} (${keys} keys)`);
}

main();
