// Writes modules/ui/cn-tables.ts, the merge tables of `cn` (modules/ui/cn.ts),
// with `cn build` (npm `cn`): every class group (`full`), plus the fork's
// theme (modules/ui/cn-theme.mjs, and the `@theme` of
// modules/ui/ui/tailwind.css once it exists). Deterministic, so the file is
// committed and checked like the Drizzle schema.
//
// Not reduced to the groups the sources use: a class of a group the tables
// lack is then read as one of a kept group with the same prefix and dropped
// (`cn("text-left text-foreground")` → "text-foreground").
//
//   pnpm run cn                         after a theme change
//   node scripts/cn-tables.mjs --check  only compares (tests/cn.test.ts does the same)
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "cn/build";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
export const OUT = "modules/ui/cn-tables.ts";
export const THEME_CSS = "modules/ui/ui/tailwind.css";
const CONFIG = "modules/ui/cn-theme.mjs";

// The tables `cn build` writes for the current sources, as source text.
export async function generate() {
  const dir = mkdtempSync(join(tmpdir(), "flowplan-cn-"));
  try {
    const { source, warnings } = await build({
      cwd: root,
      full: true,
      out: join(dir, "cn-tables.ts"),
      config: CONFIG,
      css: existsSync(join(root, THEME_CSS)) ? THEME_CSS : false,
    });
    for (const w of warnings) console.warn(`cn build: ${w}`);
    return source;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const source = await generate();
  const path = join(root, OUT);
  const current = existsSync(path) ? readFileSync(path, "utf8") : null;
  if (process.argv.includes("--check")) {
    if (current !== source) {
      console.error(`${OUT} is outdated: pnpm run cn`);
      process.exit(1);
    }
  } else if (current !== source) {
    writeFileSync(path, source);
    console.log(`wrote ${OUT}`);
  } else console.log(`${OUT} is current`);
}
