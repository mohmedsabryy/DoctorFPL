import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { ar } from "../src/i18n/dictionaries/ar";
import { en } from "../src/i18n/dictionaries/en";

/**
 * Every user-visible string still hardcoded in src/, and the placeholder parity
 * of the two dictionaries.
 *
 * ── Why this exists ─────────────────────────────────────────────────────────
 *
 * Moving copy into the dictionary by hand was tried, and the eyes normalised:
 * eleven strings were paraphrased rather than copied, and each one was only
 * caught by the "English must render byte-identically" check failing. That is
 * the same failure mode check-tokens and check-direction exist for — inspection
 * misses what a mechanical check finds, and keeps finding it as the code grows.
 *
 * ── The rule it enforces ────────────────────────────────────────────────────
 *
 * THE SOURCE WINS. The dictionary is a cache of the source, not a replacement
 * for it. When this reports a literal, the fix is to copy that literal into the
 * dictionary exactly — never to edit the source to match the dictionary.
 *
 * When it reports zero, every string this can see comes out of
 * `src/i18n/dictionaries` and every Arabic value carries the same placeholders
 * as its English source. The string passes are deliberately blunt (a bare word
 * in a custom prop is still invisible to them), so zero is the floor, not a
 * proof — but it is a floor no paraphrase can hide under.
 *
 * ── What it looks at ────────────────────────────────────────────────────────
 *
 * The scan parses each file with the TypeScript compiler instead of matching
 * tags with regexes. Regexes were tried first and failed twice: once by
 * scanning line by line (so `Welcome back`, alone on its line between its tags,
 * was invisible), and once by matching `>...<` across code (so a generic type
 * annotation reported as prose). JSX text nodes, attribute values and string
 * literals are AST concepts; the scan uses theirs.
 *
 * ── Exempting a string ──────────────────────────────────────────────────────
 *
 * `// i18n-exempt: <why>` on the line suppresses that line. Reserved for
 * strings that are NOT user-visible — e.g. `lib/prisma.ts` matching Prisma's
 * own English error message, which is never rendered.
 *
 * ── The dictionary pass ─────────────────────────────────────────────────────
 *
 * The same run compares the two dictionaries key by key: an Arabic value must
 * carry exactly the `{name}` placeholders its English value carries. The
 * `Dictionary` type makes a missing KEY a compile error, but it cannot see
 * inside a string: `Keep your name under {max} characters.` sat opposite
 * `هذا الاسم طويل جدًا.` through typecheck, lint and build. A dropped
 * placeholder renders a sentence that no longer says the limit; an invented one
 * renders `{name}` to the user.
 */

const SCAN_DIR = path.join(process.cwd(), "src");

/**
 * Excluded deliberately, not overlooked. Each reason is here so a future reader
 * does not have to guess whether something was missed.
 */
const EXCLUSIONS: Array<{ match: RegExp; reason: string }> = [
  {
    match: /^i18n\/dictionaries\//,
    reason: "the dictionary itself — this is what the strings are extracted INTO",
  },
  {
    match: /^lib\/email-templates\.ts$/,
    reason:
      "server-rendered email HTML, already written in both languages. Email clients strip <style> and do not support var(), so it cannot share the UI dictionary.",
  },
  {
    match: /^app\/\[locale\]\/\(site\)\/design\//,
    reason:
      "the internal component gallery — noindex, unlinked, never shipped to a user",
  },
  {
    match: /^components\/fixture-difficulty-preview\.tsx$/,
    reason:
      "the Phase 2 fixture table — built ahead of its data source and rendered by no page yet; this scan reaches it the moment one does",
  },
];

const ATTRS = ["aria-label", "title", "alt", "placeholder"];

const EXEMPT_MARKER = "i18n-exempt";

/** The entities JSX prose actually uses; decoded so output matches the DOM. */
function decodeEntities(source: string): string {
  return source
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&quot;|&#34;/g, '"')
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

/** What the browser renders for a run of JSX text: entities + collapsed space. */
function rendered(source: string): string {
  return decodeEntities(source).replace(/\s+/g, " ").trim();
}

/** Things that look like a sentence but are code (quoted-literal pass). */
function isCopy(value: string): boolean {
  const s = value.trim();
  if (s.length < 6) return false;
  if (!s.includes(" ")) return false;
  // class lists, paths, tokens, SVG command streams
  if (/^[a-z0-9\-[\]().,%/!:+'& ]+$/.test(s)) return false;
  if (/^[Mm][\d\s.-]/.test(s)) return false;
  if (s.startsWith("http") || s.startsWith("/") || s.startsWith("_")) return false;
  if (/(px|rem|em|vh|vw|fr|%)$/i.test(s) && !/[.!?]$/.test(s)) return false;
  // code that leaked through the template-literal matcher
  if (/\?\?|=>|===|!==|\|\||&&/.test(s)) return false;
  if (/^[)\]}[(\[.]/.test(s)) return false;
  // a JSX expression that happens to be long
  if (/^\)?\s*\[/.test(s) || s.startsWith(")?")) return false;
  return /[A-Z]/.test(s[0] ?? "") || /[.!?]$/.test(s);
}

/**
 * A string rendered inside JSX is copy when it has a letter. It only needs the
 * extra shape check when it sits in a JSX EXPRESSION, where code lives too:
 * `cn("text-navy")`, `localePath(locale, "/settings")` and `"{year}"` are all
 * lowercase Latin, while copy is capitalised English or Arabic — neither of
 * which has a lowercase-only shape.
 */
function isJsxExpressionCopy(value: string): boolean {
  const s = rendered(value);
  if (!/\p{L}/u.test(s)) return false;
  if (isCopy(s)) return true;
  if (/[A-Z]/.test(s)) return true;
  return hasNonLatinLetter(s);
}

/** Any letter outside the Latin script — Arabic today. Punctuation is neither. */
function hasNonLatinLetter(value: string): boolean {
  const all = value.match(/\p{L}/gu) ?? [];
  const latin = value.match(/\p{Script=Latin}/gu) ?? [];
  return all.length > latin.length;
}

/** A JSX text node is copy when it has any letter; markers and spacing are not. */
function isTextCopy(raw: string): boolean {
  return /\p{L}/u.test(rendered(raw));
}

function collectFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectFiles(full));
    else if (/\.(tsx|ts)$/.test(entry.name)) out.push(full);
  }
  return out;
}

type Found = { file: string; line: number; kind: string; text: string };

/** The static text of a template literal, with `${...}` replaced by a seat. */
function staticTemplateText(
  node: ts.TemplateExpression | ts.NoSubstitutionTemplateLiteral
): string {
  if (ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  return (
    node.head.text +
    node.templateSpans.map((span) => `\${...}${span.literal.text}`).join("")
  );
}

function scanFile(file: string, relative: string): Found[] {
  const raw = fs.readFileSync(file, "utf8");
  const sourceFile = ts.createSourceFile(
    relative,
    raw,
    ts.ScriptTarget.Latest,
    true,
    relative.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );

  const exemptLines = new Set<number>();
  raw.split("\n").forEach((line, index) => {
    if (!line.includes(EXEMPT_MARKER)) return;
    // The marker exempts its own line and the line below it, so the reason can
    // sit on its own comment line while the code keeps its natural width.
    exemptLines.add(index + 1);
    exemptLines.add(index + 2);
  });

  const found: Found[] = [];
  const add = (node: ts.Node, kind: string, text: string) => {
    const line =
      sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;
    if (exemptLines.has(line)) return;
    found.push({ file: relative, line, kind, text });
  };

  const isUnderJsxExpression = (node: ts.Node): boolean => {
    for (let parent = node.parent; parent; parent = parent.parent) {
      if (ts.isJsxExpression(parent)) return true;
      if (ts.isSourceFile(parent)) return false;
    }
    return false;
  };

  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node)) {
      if (isTextCopy(node.getText(sourceFile))) {
        add(node, "text", rendered(node.getText(sourceFile)));
      }
    } else if (ts.isJsxAttribute(node)) {
      const name = node.name.getText(sourceFile);
      if (ATTRS.includes(name) && node.initializer) {
        const value =
          ts.isStringLiteral(node.initializer) ||
          ts.isNoSubstitutionTemplateLiteral(node.initializer)
            ? node.initializer.text
            : ts.isJsxExpression(node.initializer) &&
              node.initializer.expression &&
              ts.isStringLiteral(node.initializer.expression)
            ? node.initializer.expression.text
            : null;
        if (value !== null && /\p{L}/u.test(value)) {
          add(node, `attr:${name}`, rendered(value));
        }
      }
    } else if (ts.isStringLiteral(node)) {
      const parent = node.parent;
      const isAttrValue = ts.isJsxAttribute(parent) && parent.initializer === node;
      if (!isAttrValue) {
        const inJsx = isUnderJsxExpression(node);
        if (inJsx ? isJsxExpressionCopy(node.text) : isCopy(node.text)) {
          add(node, "literal", node.text);
        }
      }
    } else if (ts.isTemplateExpression(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      const text = staticTemplateText(node);
      const parent = node.parent;
      const isAttrValue =
        ts.isJsxAttribute(parent) &&
        (parent.initializer as ts.Node | undefined) === node;
      if (!isAttrValue) {
        const inJsx = isUnderJsxExpression(node);
        if (inJsx ? isJsxExpressionCopy(text) : isCopy(text)) {
          add(node, "literal", node.getText(sourceFile));
        }
      }
    }

    ts.forEachChild(node, visit);
  };

  visit(sourceFile);
  return found;
}

type Dictionary = Record<string, unknown>;

function isDictionary(value: unknown): value is Dictionary {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function placeholdersIn(value: string): Set<string> {
  return new Set([...value.matchAll(/\{(\w+)\}/g)].map((match) => match[1]!));
}

/** One line per key whose Arabic value does not carry the English placeholders. */
function placeholderMismatches(
  english: Dictionary,
  arabic: Dictionary,
  prefix = ""
): string[] {
  const issues: string[] = [];
  const b = (name: string) => `{${name}}`;

  for (const [key, value] of Object.entries(english)) {
    const path = prefix ? `${prefix}.${key}` : key;
    const arabicValue = arabic[key];

    if (isDictionary(value)) {
      issues.push(
        ...placeholderMismatches(
          value,
          isDictionary(arabicValue) ? arabicValue : {},
          path
        )
      );
      continue;
    }

    const englishNames = placeholdersIn(String(value));
    const arabicNames = placeholdersIn(
      typeof arabicValue === "string" ? arabicValue : ""
    );
    const missing = [...englishNames].filter((name) => !arabicNames.has(name));
    const extra = [...arabicNames].filter((name) => !englishNames.has(name));

    if (missing.length === 0 && extra.length === 0) continue;

    const parts: string[] = [];
    if (missing.length > 0) parts.push(`missing ${missing.map(b).join(", ")}`);
    if (extra.length > 0) parts.push(`extra ${extra.map(b).join(", ")}`);
    issues.push(`${path}: ${parts.join("; ")}`);
  }

  return issues;
}

function main(): number {
  const files = collectFiles(SCAN_DIR);
  const found: Found[] = [];
  const skipped: string[] = [];

  for (const file of files) {
    const relative = path.relative(SCAN_DIR, file).split(path.sep).join("/");

    const exclusion = EXCLUSIONS.find((e) => e.match.test(relative));
    if (exclusion) {
      skipped.push(`${relative} — ${exclusion.reason}`);
      continue;
    }

    found.push(...scanFile(file, relative));
  }

  console.log(`check-strings: scanned ${files.length} files, skipped ${skipped.length}\n`);
  for (const s of skipped) console.log(`  skipped  ${s}`);
  console.log("");

  if (found.length > 0) {
    console.log(`${found.length} string(s) still hardcoded:\n`);
    for (const f of found) {
      console.log(`  ${f.file}:${f.line}  [${f.kind}]`);
      console.log(`    ${f.text}\n`);
    }
    console.log("The SOURCE wins: copy each of these into src/i18n/dictionaries/en.ts");
    console.log("exactly as written, then read it from there in the component.\n");
  }

  const placeholders = placeholderMismatches(en, ar);
  if (placeholders.length > 0) {
    console.log(`${placeholders.length} placeholder mismatch(es) between en.ts and ar.ts:\n`);
    for (const issue of placeholders) console.log(`  ${issue}`);
    console.log("");
  }

  if (found.length === 0 && placeholders.length === 0) {
    console.log("Every user-visible string comes from the dictionary,");
    console.log("and every Arabic value carries the English placeholders.");
    return 0;
  }

  return 1;
}

process.exit(main());
