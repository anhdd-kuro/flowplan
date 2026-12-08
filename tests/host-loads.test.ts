// Who loads the two host screens (docs/architecture/modules.md, "Hosts and
// slots"): the editor and the database view show the UI of most features, so
// no file of the feature layer or below loads them – not with import(),
// next/dynamic or React.lazy, and not statically. Those files call
// loadHost("editor" | "databaseView") of modules/ui/host-slots.ts;
// modules/app-shell/ui/host-registration.ts registers the loaders, and the
// shell's own files may load the hosts themselves. A type import is not a
// load and is not checked here (the boundary check counts it).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { ROOT, loadLayers, moduleOf, resolveSpec, scanImports } from "../scripts/modules/boundaries.mjs";

const HOSTS: Record<string, string> = {
  "modules/documents/ui/editor.tsx": "editor",
  "modules/databases/ui/database-view.tsx": "databaseView",
};
const REGISTRATION = "modules/app-shell/ui/host-registration.ts";
const CODE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;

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

// file → [{ host, via }] for every runtime edge to a host
let loads: Map<string, { host: string; via: string }[]> | undefined;
function hostLoads() {
  if (loads) return loads;
  const out = new Map<string, { host: string; via: string }[]>();
  for (const file of files) {
    if (!CODE.test(file) || HOSTS[file]) continue;
    for (const { spec, kind, via } of scanImports(read(file)) as { spec: string | null; kind: string; via: string }[]) {
      if (spec === null || kind !== "runtime") continue;
      const target = resolveSpec(set, file, spec);
      if (typeof target === "string" && HOSTS[target]) out.set(file, [...(out.get(file) ?? []), { host: target, via }]);
    }
  }
  return (loads = out);
}

test("hosts: no file of the feature layer or below loads a host; it asks loadHost() instead", () => {
  const layers = loadLayers();
  const feature = layers.names.indexOf("feature");
  assert.ok(feature >= 0);
  const wrong: string[] = [];
  for (const [file, loads] of hostLoads()) {
    if (layers.rankOf(moduleOf(file)) > feature) continue;
    for (const { host, via } of loads)
      wrong.push(
        `${file} loads ${host} (${via}): write loadHost("${HOSTS[host]}") from "@/modules/ui/host-slots" in place of the import() and keep the dynamic()/lazy()/loadView() around it as it is (the loader is registered in ${REGISTRATION}; .claude/skills/sync-upstream/reference.md, "Hosts and slots")`,
      );
  }
  assert.deepEqual(wrong, []);
});

test("hosts: only the registration file and the shell's frame load the hosts", () => {
  assert.deepEqual([...hostLoads().keys()].sort(), [
    REGISTRATION,
    "modules/app-shell/ui/split-pane.tsx",
    "modules/app-shell/ui/workspace-app.tsx",
  ]);
});

test("hosts: the registration file loads each host lazily, never with a static import", () => {
  const loads = hostLoads().get(REGISTRATION) ?? [];
  assert.deepEqual(loads.map((l) => `${l.host} ${l.via}`).sort(), Object.keys(HOSTS).map((h) => `${h} import()`).sort());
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
