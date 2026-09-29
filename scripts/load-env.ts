import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Minimal .env loader for tsx scripts.
 *
 * Next.js loads .env itself, but a plain `tsx` run happens outside the
 * framework. Existing environment variables always win (CI supplies real
 * values), a missing file is fine, and surrounding quotes are stripped.
 * Same behaviour as the loader that has been inline in scripts/auth-check.ts.
 */
export function loadEnvFile(file = ".env") {
  try {
    const content = readFileSync(resolve(process.cwd(), file), "utf8");
    for (const line of content.split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)$/);
      if (!match) continue;
      const [, key, rawValue] = match;
      if (process.env[key] !== undefined) continue;
      let value = rawValue.trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      process.env[key] = value;
    }
  } catch {
    // .env is optional (CI supplies real env vars).
  }
}
