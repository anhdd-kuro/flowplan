// `cn` (modules/ui/cn.ts): class joining and Tailwind conflict resolution
// with the tables `cn build` fitted to the fork (scripts/cn-tables.mjs).
// The tables are committed, so they must be current, and they must know the
// fork's type scale (`text-xs-plus` is a size, not a colour).
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "cn/build";
import { createCn } from "cn/engine";
import { cn } from "../modules/ui/cn";
import { TEXT_SIZES } from "../modules/ui/cn-theme.mjs";
const { generate, OUT, THEME_CSS } = (await import("../scripts/cn-tables.mjs")) as { generate(): Promise<string>; OUT: string; THEME_CSS: string };

test("the committed tables are current (pnpm run cn)", async () => {
  assert.equal(await generate(), readFileSync(OUT, "utf8"), `${OUT} is outdated: pnpm run cn`);
});

test("cn joins like clsx", () => {
  assert.equal(cn("a", false, null, undefined, 0, "", { b: true, c: false }, ["d", ["e"]]), "a b d e");
});

test("the fork's type scale merges as font size, apart from text colour", () => {
  assert.equal(cn("text-xs-plus text-foreground"), "text-xs-plus text-foreground");
  assert.equal(cn("text-sm-plus text-muted-foreground"), "text-sm-plus text-muted-foreground");
  assert.equal(cn("text-xs-plus text-sm"), "text-sm");
  assert.equal(cn("text-sm text-md-plus"), "text-md-plus");
  assert.equal(cn("text-md-plus text-2xs"), "text-2xs");
  assert.equal(cn("text-muted-foreground text-foreground"), "text-foreground");
});

test("conflicts in the groups the tables keep: the later class wins", () => {
  assert.equal(cn("bg-surface", "bg-primary"), "bg-primary");
  assert.equal(cn("hover:bg-surface hover:bg-primary"), "hover:bg-primary");
  assert.equal(cn("hover:bg-surface bg-primary"), "hover:bg-surface bg-primary");
  assert.equal(cn("rounded-md rounded-lg"), "rounded-lg");
  // A class named like a utility is merged as one: do not mix old classes with utilities.
  assert.equal(cn("inline flex"), "flex");
});

// The committed tables keep only the groups the sources use (a class of
// another group passes through unmerged), so the conflict cases run on
// tables with every group and the same theme (--full).
test("with every group kept, the fork's theme merges like tailwind-merge", async () => {
  const dir = mkdtempSync(join(tmpdir(), "flowplan-cn-test-"));
  try {
    const out = join(dir, "cn-tables.ts");
    await build({ cwd: process.cwd(), full: true, out, config: "modules/ui/cn-theme.mjs", css: false });
    const full = createCn((await import(pathToFileURL(out).href)).default);
    const cases: [string, string][] = [
      ["text-xs-plus text-foreground", "text-xs-plus text-foreground"],
      ["text-xs-plus text-lg", "text-lg"],
      ["p-2 p-4", "p-4"],
      ["px-2 p-4", "p-4"],
      ["p-4 px-2", "p-4 px-2"],
      ["mt-2 mt-4", "mt-4"],
      ["border-0 border-y", "border-0 border-y"],
      ["flex-1 flex-wrap", "flex-1 flex-wrap"],
      ["w-full w-4", "w-4"],
      ["gap-2 gap-x-3", "gap-2 gap-x-3"],
      ["font-ui font-mono", "font-mono"],
    ];
    for (const [input, merged] of cases) assert.equal(full(input), merged, input);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

const textNames = (css: string) => [...css.matchAll(/--text-([a-z0-9]+(?:-[a-z0-9]+)*)\s*:/g)].map((m) => m[1]);

test("the scale in cn-theme.mjs is the one app/globals.css defines", () => {
  const globals = readFileSync("app/globals.css", "utf8");
  const root = globals.slice(globals.indexOf(":root {"), globals.indexOf("\n}", globals.indexOf(":root {")));
  assert.deepEqual(textNames(root), TEXT_SIZES);
});

// U0b adds the Tailwind entry; its `@theme` must name the same sizes, or
// classes Tailwind generates would not merge (or the reverse).
test("the scale agrees with the @theme of the Tailwind entry, once it exists", { skip: !existsSync(THEME_CSS) && `${THEME_CSS} does not exist yet` }, () => {
  const css = readFileSync(THEME_CSS, "utf8");
  const themes = [...css.matchAll(/@theme[^{]*\{([^}]*)\}/g)].map((m) => m[1]).join("\n");
  assert.deepEqual([...new Set(textNames(themes))].sort(), [...TEXT_SIZES].sort());
});
