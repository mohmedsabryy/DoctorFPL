import fs from "node:fs";
import path from "node:path";

/**
 * Fails the build on physical direction utilities.
 *
 * A class like `ml-4` is left-margin in both directions, so an Arabic page
 * built with it looks subtly wrong — and nothing errors, nothing logs, and the
 * English page is perfect. That is the same silent-failure shape the token
 * check exists for, so it gets the same treatment.
 *
 * ── The two false positives the token check hit, and why this cannot ───────
 *
 * The token check flagged a hex inside a CODE COMMENT and `h-[90px]` written
 * inside PROSE, because it scanned whole files. Both were the checker being
 * wrong, not the code. This one avoids both by construction:
 *
 *   1. COMMENTS ARE STRIPPED FIRST. Documentation that names a class — and
 *      there is a lot of it in this codebase — can never trip the rule.
 *   2. ONLY QUOTED STRINGS ARE SCANNED. Prose in a JSX text node is never
 *      looked at, so a `<code>ml-4</code>` in a sentence is invisible to it.
 *      Class lists are always quoted or in a template literal; prose never is.
 *
 * The result is that this runs with NO exemptions at all. If a genuine
 * exception appears later it belongs here with its reason written down, the way
 * check-tokens documents its two.
 *
 * ── The variant-prefix hole ────────────────────────────────────────────────
 *
 * The first version required whitespace (or string start) immediately before
 * the utility, so `sm:text-left` passed a green run: the character before
 * `text-left` is a colon. `sm:` and `hover:` are how most of these utilities
 * are actually written, so every pattern now carries an optional variant-prefix
 * chain — this is the rule the dialog header bug hid behind.
 */

const SCAN_DIR = path.join(process.cwd(), "src");

const PATTERNS: Array<{ name: string; regex: RegExp; hint: string }> = [
  {
    name: "physical margin",
    regex: /(^|\s)(?:[\w-]+:)*-?(?:ml|mr)-[a-zA-Z0-9[\]./%()-]+/g,
    hint: "use ms- (inline-start) or me- (inline-end)",
  },
  {
    name: "physical padding",
    regex: /(^|\s)(?:[\w-]+:)*-?(?:pl|pr)-[a-zA-Z0-9[\]./%()-]+/g,
    hint: "use ps- (inline-start) or pe- (inline-end)",
  },
  {
    name: "physical inset",
    regex: /(^|\s)(?:[\w-]+:)*-?(?:left|right)-[a-zA-Z0-9[\]./%()-]+/g,
    hint: "use start- or end-, which mirror with the writing direction",
  },
  {
    name: "physical text alignment",
    regex: /(^|\s)(?:[\w-]+:)*text-(?:left|right)(?=[\s"'`]|$)/g,
    hint: "use text-start or text-end",
  },
  {
    name: "physical border side",
    regex: /(^|\s)(?:[\w-]+:)*border-(?:l|r)(?:-[a-zA-Z0-9[\]./%()-]+)?(?=[\s"'`]|$)/g,
    hint: "use border-s or border-e",
  },
  {
    name: "physical corner radius",
    regex: /(^|\s)(?:[\w-]+:)*rounded-(?:l|r)(?:-[a-zA-Z0-9[\]./%()-]+)?(?=[\s"'`]|$)/g,
    hint: "use rounded-s or rounded-e",
  },
  {
    name: "physical stack spacing",
    regex: /(^|\s)(?:[\w-]+:)*space-x-[a-zA-Z0-9[\]./%()-]+/g,
    hint: "space-x does not mirror; use gap- on the parent instead",
  },
  {
    name: "physical float",
    regex: /(^|\s)(?:[\w-]+:)*float-(?:left|right)(?=[\s"'`]|$)/g,
    hint: "use float-start or float-end",
  },
];

type Violation = {
  file: string;
  line: number;
  name: string;
  found: string;
  hint: string;
};

function collectFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectFiles(full));
    else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) {
      out.push(full);
    }
  }
  return out;
}

/**
 * Comments out, before anything is matched.
 *
 * `{/* … *\/}` in JSX is a block comment, so the block rule covers it. The line
 * rule refuses to treat `//` as a comment when a colon precedes it, which is
 * what keeps `"https://…"` inside a string from swallowing the rest of its line.
 *
 * Block comments are replaced by the SAME NUMBER OF NEWLINES they contained.
 * Collapsing them to a single space shifts every line number below, so the
 * report points at innocent code — which it did, reporting a violation on a line
 * that already read text-end.
 */
function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (block) => {
      const newlines = (block.match(/\n/g) ?? []).length;
      return " " + "\n".repeat(newlines);
    })
    .replace(/(^|[^:])\/\/[^\n]*/gm, "$1");
}

/** Quoted strings and template literals — where class lists actually live. */
const STRING_LITERAL = /"([^"\n]*)"|'([^'\n]*)'|`([^`]*)`/g;

function lineOf(source: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < source.length; i += 1) {
    if (source[i] === "\n") line += 1;
  }
  return line;
}

function main(): number {
  const files = collectFiles(SCAN_DIR);
  const violations: Violation[] = [];

  for (const file of files) {
    const relative = path.relative(process.cwd(), file).split(path.sep).join("/");
    const code = stripComments(fs.readFileSync(file, "utf8"));

    STRING_LITERAL.lastIndex = 0;
    let literal: RegExpExecArray | null;
    while ((literal = STRING_LITERAL.exec(code)) !== null) {
      const content = literal[1] ?? literal[2] ?? literal[3] ?? "";
      if (!content) continue;

      for (const pattern of PATTERNS) {
        pattern.regex.lastIndex = 0;
        let match: RegExpExecArray | null;
        while ((match = pattern.regex.exec(content)) !== null) {
          violations.push({
            file: relative,
            line: lineOf(code, literal.index),
            name: pattern.name,
            found: match[0].trim(),
            hint: pattern.hint,
          });
        }
      }
    }
  }

  console.log(`check-direction: scanned ${files.length} files under src/`);

  if (violations.length === 0) {
    console.log("\nNo physical direction utilities. RTL can be switched on safely.");
    return 0;
  }

  console.log(`\n${violations.length} direction violation(s):\n`);
  for (const violation of violations) {
    console.log(`  ${violation.file}:${violation.line}`);
    console.log(`    ${violation.name} — found "${violation.found}"`);
    console.log(`    -> ${violation.hint}\n`);
  }
  console.log("Why: a physical utility does not mirror in RTL, and nothing");
  console.log("errors when it does not — the Arabic page just looks wrong.");

  return 1;
}

process.exit(main());
