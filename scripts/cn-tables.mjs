// Writes modules/ui/cn-tables.ts, the merge tables of `cn` (modules/ui/cn.ts),
// with `cn build` (npm `cn`): the class groups the sources use, plus the
// fork's theme (modules/ui/cn-theme.mjs, and the `@theme` of
// modules/ui/ui/tailwind.css once it exists). Deterministic, so the file is
// committed and checked like the Drizzle schema.
//
//   pnpm run cn                         after adding classes from a new group, or a theme change
//   node scripts/cn-tables.mjs --check  only compares (tests/cn.test.ts does the same)
//
// A class from a group the tables lack is not merged (`cn("p-2 p-4")` keeps
// both), so a stale table merges too little, never wrongly.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "cn/build";
import { TEXT_SIZES } from "../modules/ui/cn-theme.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
export const OUT = "modules/ui/cn-tables.ts";
export const CONTENT = ["modules/**/ui/**/*.tsx"];
export const THEME_CSS = "modules/ui/ui/tailwind.css";
const CONFIG = "modules/ui/cn-theme.mjs";

// The tables `cn build` writes for the current sources, as source text.
export async function generate() {
  const dir = mkdtempSync(join(tmpdir(), "flowplan-cn-"));
  try {
    // The scale is always kept, used or not, so a new size merges at once.
    const safelist = join(dir, "safelist.txt");
    writeFileSync(safelist, TEXT_SIZES.map((s) => `text-${s}`).join("\n"));
    const { source, warnings } = await build({
      cwd: root,
      content: CONTENT,
      out: join(dir, "cn-tables.ts"),
      safelist,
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
