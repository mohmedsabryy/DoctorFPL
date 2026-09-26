#!/usr/bin/env tsx
/**
 * check-tokens — enforces the design-token rule from docs/02d-design-tokens.md.
 *
 * "No hardcoded colour or size values outside the primitive layer."
 *
 * Exits non-zero when it finds a violation, so it can gate a build.
 *
 * Usage:
 *   npm run check:tokens             # scan src/
 *   npm run check:tokens -- --verbose  # also list exempt files
 */

import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "..");
const SCAN_DIR = path.join(ROOT, "src");
const EXTENSIONS = [".css", ".tsx", ".ts", ".jsx", ".js"];
const IGNORED_DIRS = ["node_modules", ".next", ".agents", ".opencode", ".cortexkit"];

/**
 * Deliberate exemptions. Each one has a reason, and the reason is the point:
 * an exemption without a reason is just a hole in the rule.
 */
const EXEMPTIONS: { file: string; reason: string }[] = [
  {
    file: "src/app/globals.css",
    reason: "Layer 1 primitives — the one place colour literals are allowed.",
  },
  {
    file: "src/lib/email-templates.ts",
    reason:
      "HTML email cannot use CSS custom properties: many clients strip <style> and most do not support var(). The token rule exists to keep one source of truth for a live stylesheet, which does not apply where the stylesheet may not exist.",
  },
  {
    file: "src/components/brand-icons.tsx",
    reason:
      "Third-party brand marks whose colours are fixed by their owners' guidelines. Google's four-colour G and Meta's blue f must not be recoloured, so they cannot be tokenised — mapping them to our palette is precisely the thing the guidelines forbid. The file contains nothing but those marks.",
  },
];

type Pattern = { name: string; regex: RegExp; hint: string };

const PATTERNS: Pattern[] = [
  {
    name: "hardcoded hex colour",
    regex: /#(?:[0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})\b/g,
    hint: "use a token — var(--color-*) or a semantic utility",
  },
  {
    name: "hardcoded rgb() colour",
    regex: /rgba?\s*\(\s*\d+\s*,\s*\d+\s*,\s*\d+/g,
    hint: "use a token — var(--color-*) or a semantic utility",
  },
  {
    name: "hardcoded px in a declaration",
    regex: /:\s*\d{2,}px/g,
    hint: "use Tailwind's scale, or a component token",
  },
  {
    name: "hardcoded rem in a declaration",
    regex: /:\s*\d+\.?\d*rem/g,
    hint: "use Tailwind's type scale",
  },
  {
    name: "hex inside a Tailwind arbitrary value",
    regex: /\[[^\]]*#[0-9A-Fa-f]{3,6}[^\]]*\]/g,
    hint: "use a token utility instead of an arbitrary colour",
  },
  {
    name: "px/rem inside a Tailwind arbitrary value",
    regex: /\[[^\]]*\b\d+(?:px|rem)\b[^\]]*\]/g,
    hint: "use the nearest scale step, or add a component token to globals.css",
  },
];

/** Arbitrary values that legitimately reference a token. */
const ALLOWED_ARBITRARY = /var\(--/;

/**
 * A `var()` reference to a name that does not exist fails SILENTLY: no error, no
 * fallback, just no colour applied. That is how three status badges shipped
 * rendering nothing — the real tokens are `--color-status-doubtful`, `-midrisk`
 * and `-highrisk`, and the page asked for invented `-75`, `-50` and `-25`.
 *
 * So every literal `var(--x)` is resolved against the properties actually
 * defined in the stylesheets. Prefixes owned by third parties are skipped
 * because we do not define them and do not control their names.
 */
const VAR_REFERENCE = /var\(\s*(--[a-zA-Z0-9-]+)/g;
const THIRD_PARTY_VAR = /^--(tw|radix|sonner|sc|swiper)-/;

/** Every custom property defined in any scanned stylesheet. */
function collectDefinedTokens(files: string[]): Set<string> {
  const defined = new Set<string>();
  for (const file of files) {
    if (path.extname(file) !== ".css") continue;
    const source = fs.readFileSync(file, "utf8");
    for (const match of source.matchAll(/(--[a-zA-Z0-9-]+)\s*:/g)) {
      defined.add(match[1]);
    }
  }
  return defined;
}

/**
 * `<meta name="theme-color">` is read by the browser chrome, not by the
 * stylesheet, so it cannot hold a var(). Hex literals are allowed on a
 * `themeColor:` line only — narrower than exempting the whole file.
 */
const THEME_COLOR_LINE = /themeColor\s*:/;

type Violation = {
  file: string;
  line: number;
  name: string;
  found: string;
  hint: string;
};

function collectFiles(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!IGNORED_DIRS.includes(entry.name)) {
        collectFiles(path.join(dir, entry.name), out);
      }
    } else if (EXTENSIONS.includes(path.extname(entry.name))) {
      out.push(path.join(dir, entry.name));
    }
  }
  return out;
}

function lineOf(source: string, index: number): number {
  return source.slice(0, index).split("\n").length;
}

function main(): void {
  const verbose = process.argv.includes("--verbose");

  if (!fs.existsSync(SCAN_DIR)) {
    console.error(`scan directory not found: ${SCAN_DIR}`);
    process.exit(1);
  }

  const exempt = new Set(EXEMPTIONS.map((entry) => entry.file));
  const files = collectFiles(SCAN_DIR);
  const violations: Violation[] = [];
  const definedTokens = collectDefinedTokens(files);

  for (const file of files) {
    const relative = path.relative(ROOT, file).split(path.sep).join("/");
    if (exempt.has(relative)) continue;

    const source = fs.readFileSync(file, "utf8");

    for (const pattern of PATTERNS) {
      pattern.regex.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = pattern.regex.exec(source)) !== null) {
        if (ALLOWED_ARBITRARY.test(match[0])) continue;

        const lineStart = source.lastIndexOf("\n", match.index) + 1;
        const lineEnd = source.indexOf("\n", match.index);
        const line = source.slice(lineStart, lineEnd === -1 ? undefined : lineEnd);
        if (THEME_COLOR_LINE.test(line)) continue;

        violations.push({
          file: relative,
          line: lineOf(source, match.index),
          name: pattern.name,
          found: match[0].trim(),
          hint: pattern.hint,
        });
      }
    }

    // Every var(--x) must resolve to a token that actually exists.
    VAR_REFERENCE.lastIndex = 0;
    let reference: RegExpExecArray | null;
    while ((reference = VAR_REFERENCE.exec(source)) !== null) {
      const name = reference[1]!;
      if (THIRD_PARTY_VAR.test(name) || definedTokens.has(name)) continue;
      violations.push({
        file: relative,
        line: lineOf(source, reference.index),
        name: "unknown token reference",
        found: `var(${name})`,
        hint: `${name} is not defined anywhere; var() fails silently, so this renders nothing. Check globals.css for the real name.`,
      });
    }
  }

  console.log(`check-tokens: scanned ${files.length - exempt.size} files under src/`);

  if (verbose) {
    console.log("\nExempt:");
    for (const { file, reason } of EXEMPTIONS) {
      console.log(`  ${file}\n    ${reason}`);
    }
  }

  if (violations.length === 0) {
    console.log("\nNo token violations.\n");
    return;
  }

  console.log(`\n${violations.length} token violation(s):\n`);
  const byFile = new Map<string, Violation[]>();
  for (const violation of violations) {
    const list = byFile.get(violation.file) ?? [];
    list.push(violation);
    byFile.set(violation.file, list);
  }

  for (const [file, items] of byFile) {
    console.log(`  ${file}`);
    for (const item of items) {
      console.log(`    ${item.line}: ${item.name} — found "${item.found}"`);
      console.log(`        -> ${item.hint}`);
    }
    console.log("");
  }

  console.log("Design rule: docs/02d-design-tokens.md §1 (quiet chrome, loud data).\n");
  process.exit(1);
}

main();
