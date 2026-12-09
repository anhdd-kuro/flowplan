// The Tailwind entry (modules/ui/ui/tailwind.css, Tailwind step U0b,
// docs/research/tailwind-v4.md §4): its utilities read the app's own custom
// properties, it declares none of them, and no class name of the old CSS
// generates a utility. Compiled with Tailwind's own compiler, the classes
// given directly (the entry's @source list is empty until a module is
// converted).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { compile } from "tailwindcss";

const ENTRY = join("modules", "ui", "ui", "tailwind.css");

const loadStylesheet = async (id: string, base: string) => {
  const path = id.startsWith("tailwindcss/") ? join("node_modules", id) : join(base, id);
  return { path, base: dirname(path), content: readFileSync(path, "utf8") };
};
async function build(candidates: string[], entry = readFileSync(ENTRY, "utf8")) {
  const compiler = await compile(entry, { base: dirname(ENTRY), loadStylesheet });
  return compiler.build(candidates).replace(/\/\*[\s\S]*?\*\//g, "");
}

// The rule of one class: `.name { … }` (escaped like Tailwind) up to its brace.
function rule(css: string, name: string) {
  const escaped = name.replace(/[:.]/g, (c) => `\\${c}`);
  const at = css.indexOf(`.${escaped}`);
  return at < 0 ? null : css.slice(at, css.indexOf("}", at) + 1);
}

// Class names in the old style sheets (app/*.css, modules/**/*.css).
function oldClassNames() {
  const sheets = [
    ...readdirSync("app").filter((f) => f.endsWith(".css")).map((f) => join("app", f)),
    ...readdirSync("modules", { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".css") && join("modules", f) !== ENTRY).map((f) => join("modules", f)),
  ];
  const names = new Set<string>();
  for (const file of sheets) {
    const css = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    for (const m of css.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)) names.add(m[1]);
  }
  return [...names];
}

const SAMPLES: [string, RegExp][] = [
  ["bg-background", /background-color: var\(--bg\)/],
  ["text-foreground", /color: var\(--text\)/],
  ["bg-primary", /background-color: var\(--blue\)/],
  ["text-primary-foreground", /color: var\(--on-accent\)/],
  ["text-muted-foreground", /color: var\(--muted\)/],
  ["bg-muted", /background-color: var\(--hover\)/],
  ["bg-destructive", /background-color: var\(--danger-solid\)/],
  ["border-border", /border-color: var\(--border\)/],
  ["bg-surface", /background-color: var\(--surface\)/],
  ["text-xs-plus", /font-size: var\(--text-xs-plus\)/],
  ["text-md", /font-size: var\(--text-md\)/],
  ["text-lg", /font-size: var\(--text-lg\)/],
  ["font-ui", /font-family: var\(--font-ui\)/],
  ["font-display", /font-family: var\(--font-display\)/],
  ["rounded-md", /border-radius: var\(--radius\)/],
  ["shadow-md", /--tw-shadow: var\(--shadow\)/],
  ["ease-out", /transition-timing-function: var\(--ease-out\)/],
  ["p-1.75", /padding: calc\(var\(--spacing\) \* 1\.75\)/],
];

test("utilities read the app's tokens", async () => {
  const css = await build(SAMPLES.map(([name]) => name));
  for (const [name, expected] of SAMPLES) {
    const found = rule(css, name);
    assert.ok(found, `${name} generates no rule`);
    assert.match(found, expected, name);
  }
});

test("variants follow the app's attributes and the phone width", async () => {
  const css = await build(["dark:bg-surface", "motion-off:transition-none", "pointer-mod:outline-none", "max-phone:hidden", "phone:flex"]);
  assert.match(css, /\.dark\\:bg-surface:where\(\[data-theme=dark\], \[data-theme=dark\] \*\)/);
  assert.match(css, /\.motion-off\\:transition-none:where\(\[data-motion=off\], \[data-motion=off\] \*\)/);
  assert.match(css, /\.pointer-mod\\:outline-none:where\(\[data-modality=pointer\], \[data-modality=pointer\] \*\)/);
  assert.match(css, /@media \(width < 768px\) \{\s*\.max-phone\\:hidden/);
  assert.match(css, /@media \(width >= 768px\) \{\s*\.phone\\:flex/);
});

test("Tailwind's own palette, sizes and fonts are gone", async () => {
  const css = await build(["bg-red-500", "text-2xl", "font-sans", "rounded-lg", "shadow-lg", "ease-in-out"]);
  for (const name of ["bg-red-500", "text-2xl", "font-sans", "rounded-lg", "shadow-lg", "ease-in-out"]) assert.equal(rule(css, name), null, name);
});

test("the entry declares none of the app's custom properties", async () => {
  const css = await build([...SAMPLES.map(([name]) => name), "text-2xs", "text-xs", "text-sm", "text-sm-plus", "text-md-plus", "text-base", "font-mono", "font-page-serif", "ease-standard", "ease-spring"]);
  const own = new Set(readFileSync(join("app", "globals.css"), "utf8").matchAll(/(--[\w-]+)\s*:/g).map((m) => m[1]));
  const declared = [...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]).filter((name) => own.has(name));
  assert.deepEqual([...new Set(declared)], []);
});

test("no class name of the old CSS generates a utility", async () => {
  const names = oldClassNames();
  assert.ok(names.length > 5000, `${names.length} class names`);
  const css = await build(names);
  const generated = names.filter((name) => rule(css, name));
  assert.deepEqual(generated, [], 'add them to @source not inline("…") in modules/ui/ui/tailwind.css');
});

test("the blocked names would be utilities without the block", async () => {
  // The block is what keeps them out: each one is a utility name of this theme.
  const entry = readFileSync(ENTRY, "utf8");
  const blocked = /@source not inline\("([^"]+)"\)/.exec(entry)?.[1].split(" ") ?? [];
  assert.deepEqual(blocked.toSorted(), ["fixed", "font-mono", "font-serif", "grid", "inline", "outline-popover", "size-full", "sr-only", "sticky"]);
  const css = await build(blocked, entry.replace(/@source not inline\([^)]*\);/, ""));
  // font-serif has no font of that name here; the others are utilities.
  assert.deepEqual(blocked.filter((name) => !rule(css, name)), ["font-serif"]);
});
