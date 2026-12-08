// Who loads the host screens (docs/architecture/modules.md, "Hosts and
// slots"): the editor and the database view show the UI of most features and
// sit in a layer of their own, screens, above the features
// (scripts/modules/layers.json). So no file of the feature layer or below
// loads a file of the screens layer at run time – not with import(),
// next/dynamic or React.lazy, and not statically. Those files call
// loadHost("editor" | "databaseView") of modules/ui/host-slots.ts;
// modules/app-shell/ui/host-registration.ts registers the loaders, and the
// shell's own files may load the hosts themselves. Every file under modules/
// is scanned, the hosts included. A type import is not a load and is not
// checked here (the boundary check counts it). A computed import() names no
// file, so neither this test nor the boundary check would see what it loads:
// in the feature layer or below it fails unless listed below with a reason.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { ROOT, loadLayers, mask, moduleOf, resolveSpec, scanImports } from "../scripts/modules/boundaries.mjs";

const HOSTS: Record<string, string> = {
  "modules/screens/ui/editor.tsx": "editor",
  "modules/screens/ui/database-view.tsx": "databaseView",
};
const REGISTRATION = "modules/app-shell/ui/host-registration.ts";
const CODE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
// import() with a computed argument in the feature layer or below: file → why it may.
const COMPUTED_IMPORTS: Record<string, string> = {
  "modules/pdf/pdf-text.ts": "the PDF worker core, plain JavaScript next to the sources that next.config.ts copies into the standalone build (turbopackIgnore); not a module of the app",
  "modules/viewers/ui/viewer2d/parse-worker.ts": "the LibreDWG reader from a URL inside the parse worker (webpackIgnore, turbopackIgnore); not a module of the app",
};

function walk(rel: string, out: string[] = []): string[] {
  for (const e of readdirSync(path.join(ROOT, rel), { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name.startsWith(".")) continue;
    const p = `${rel}/${e.name}`;
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}
const files = walk("modules").sort();
const set = new Set(files);
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");
const layers = loadLayers();
const rank = (file: string) => layers.rankOf(moduleOf(file));
const FEATURE = layers.names.indexOf("feature");
const SCREENS = layers.names.indexOf("screens");

// file → [{ target, via }] for every runtime edge into the screens layer
let loads: Map<string, { target: string; via: string }[]> | undefined;
function screenLoads() {
  if (loads) return loads;
  const out = new Map<string, { target: string; via: string }[]>();
  for (const file of files) {
    if (!CODE.test(file)) continue;
    for (const { spec, kind, via } of scanImports(read(file)) as { spec: string | null; kind: string; via: string }[]) {
      if (spec === null || kind !== "runtime") continue;
      const target = resolveSpec(set, file, spec);
      if (typeof target === "string" && target.startsWith("modules/") && target !== file && rank(target) === SCREENS && (moduleOf(target) !== moduleOf(file) || HOSTS[target] !== undefined))
        out.set(file, [...(out.get(file) ?? []), { target, via }]);
    }
  }
  return (loads = out);
}

test("hosts: the two hosts sit in the screens layer, directly above the features", () => {
  assert.equal(SCREENS, FEATURE + 1, `layers.json: screens directly above feature (${layers.names.join(" < ")})`);
  for (const host of Object.keys(HOSTS)) {
    assert.ok(set.has(host), `${host} exists`);
    assert.equal(rank(host), SCREENS, `${host} is in the screens layer`);
  }
});

test("hosts: no file of the feature layer or below loads a file of the screens layer; it asks loadHost() instead", () => {
  const wrong: string[] = [];
  for (const [file, list] of screenLoads()) {
    if (rank(file) > FEATURE) continue;
    for (const { target, via } of list)
      wrong.push(
        HOSTS[target]
          ? `${file} loads ${target} (${via}): write loadHost("${HOSTS[target]}") from "@/modules/ui/host-slots" in place of the import() and keep the dynamic()/lazy()/loadView() around it as it is (the loader is registered in ${REGISTRATION}; .claude/skills/sync-upstream/reference.md, "Hosts and slots")`
          : `${file} loads ${target} (${via}), a file of the screens layer above the features: a type or small pure declaration it needs goes into a lower module (redirects.json), a screen into ${REGISTRATION} as a host (docs/architecture/modules.md, "Hosts and slots")`,
      );
  }
  assert.deepEqual(wrong, []);
});

test("hosts: only the registration file and the shell's frame load the hosts", () => {
  assert.deepEqual([...screenLoads().keys()].sort(), [
    REGISTRATION,
    "modules/app-shell/ui/split-pane.tsx",
    "modules/app-shell/ui/workspace-app.tsx",
  ]);
});

test("hosts: the registration file loads each host lazily, never with a static import", () => {
  const list = screenLoads().get(REGISTRATION) ?? [];
  assert.deepEqual(list.map((l) => `${l.target} ${l.via}`).sort(), Object.keys(HOSTS).map((h) => `${h} import()`).sort());
  const src = read(REGISTRATION);
  for (const [host, name] of Object.entries(HOSTS)) {
    const spec = `@/${host.replace(/\.tsx$/, "")}`;
    assert.match(src, new RegExp(`\\b${name}: \\(\\) => import\\("${spec.replace(/[/.]/g, "\\$&")}"\\)`), `${name}: () => import("${spec}")`);
  }
});

test("hosts: modules/app-shell/ui/workspace-app.tsx imports the registration statically", () => {
  const imports = (scanImports(read("modules/app-shell/ui/workspace-app.tsx")) as { spec: string | null; kind: string; via: string }[]).filter(
    (i) => i.spec !== null && resolveSpec(set, "modules/app-shell/ui/workspace-app.tsx", i.spec) === REGISTRATION,
  );
  assert.deepEqual(
    imports.map((i) => `${i.kind} ${i.via}`),
    ["runtime import"],
  );
});

test("hosts: no file of the feature layer or below has a computed import() that is not listed", () => {
  const found: string[] = [];
  for (const file of files) {
    if (!CODE.test(file) || rank(file) > FEATURE) continue;
    const src = read(file);
    // import(x), import(f(…)): an argument that does not start with a string literal
    const computed = /\bimport\s*\(\s*(?!["'`])/.test(mask(src));
    // import(`…${x}…`): a template with a substitution (scanImports gives no specifier)
    const template = (scanImports(src) as { spec: string | null; via: string }[]).some((i) => i.spec === null && i.via === "import()");
    if (computed || template) found.push(file);
  }
  const unlisted = found.filter((f) => !COMPUTED_IMPORTS[f]).map(
    (f) => `${f}: an import() with a computed argument loads a file no check can see; write the specifier as a string literal (a host: loadHost(), "Hosts and slots"), or list the file in COMPUTED_IMPORTS of tests/host-loads.test.ts with the reason`,
  );
  assert.deepEqual(unlisted, []);
  assert.deepEqual(Object.keys(COMPUTED_IMPORTS).filter((f) => !found.includes(f)), [], "COMPUTED_IMPORTS lists a file without a computed import(): remove it");
});
