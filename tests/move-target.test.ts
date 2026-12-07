// Fork paths of scripts/modules/move.mjs: targetOf, and a modules.json entry
// for one file inside a FOLDERS folder winning over the folder rule – as a
// unit and in a real run of the tool on a scratch repository.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { targetOf } from "../scripts/modules/move.mjs";
import { forkPathOf } from "../scripts/modules/port-list.mjs";

const MOVE = path.resolve("scripts/modules/move.mjs");

test("top-level files go to the named module, components into ui/", () => {
  assert.equal(targetOf("lib/keymap.ts", "ui"), "modules/ui/keymap.ts");
  assert.equal(targetOf("components/chat-view.tsx", "chat"), "modules/chat/ui/chat-view.tsx");
  assert.equal(targetOf("app/chat.css", "chat"), "modules/chat/ui/chat.css");
});

test("a file in a folder follows the folder rule, its folder name kept or dropped", () => {
  assert.equal(targetOf("lib/restarts/history.ts", "platform"), "modules/platform/restarts/history.ts");
  assert.equal(targetOf("lib/calls/a.ts", "calls"), "modules/calls/a.ts");
  assert.equal(targetOf("components/home/format.ts", "home"), "modules/home/ui/format.ts");
  assert.throws(() => targetOf("lib/brand-new/x.ts", "x"), /no folder rule for lib\/brand-new/);
});

test("an override changes only the module segment of a folder file", () => {
  assert.equal(targetOf("lib/restarts/history.ts", "admin"), "modules/admin/restarts/history.ts");
  assert.equal(targetOf("lib/cluster/system.ts", "admin"), "modules/admin/cluster/system.ts");
  assert.equal(targetOf("lib/workers/job-worker.ts", "api"), "modules/api/workers/job-worker.ts");
  assert.equal(targetOf("components/home/format.ts", "ui"), "modules/ui/ui/format.ts");
});

test("the port list maps an overridden folder file the same way, its siblings by the folder rule", () => {
  const assigned = { "lib/restarts/history.ts": "admin" };
  assert.deepEqual(forkPathOf("lib/restarts/history.ts", assigned), { path: "modules/admin/restarts/history.ts" });
  assert.deepEqual(forkPathOf("lib/restarts/tracker.ts", assigned), { path: "modules/platform/restarts/tracker.ts" });
});

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" });
function scratchRepo(files: Record<string, string>, map: Record<string, string>) {
  const dir = mkdtempSync(path.join(tmpdir(), "move-target-"));
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(path.join(dir, path.dirname(f)), { recursive: true });
    writeFileSync(path.join(dir, f), text);
  }
  writeFileSync(path.join(dir, "map.json"), JSON.stringify(map));
  git(dir, "init", "-q");
  git(dir, "add", "-A");
  return dir;
}
const run = (dir: string) =>
  execFileSync("node", [MOVE, "--repo", dir, "--map", path.join(dir, "map.json"), "--all"], { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

test("move.mjs moves an overridden folder file to its module and re-points its importers", () => {
  const dir = scratchRepo(
    {
      "lib/restarts/history.ts": 'import { track } from "./tracker";\nexport const history = () => track();\n',
      "lib/restarts/tracker.ts": "export const track = () => 1;\n",
      "lib/ops.ts": 'import { history } from "./restarts/history";\nexport const ops = history;\n',
    },
    { "lib/ops.ts": "admin", "lib/restarts/history.ts": "admin" },
  );
  try {
    run(dir);
    assert.ok(existsSync(path.join(dir, "modules/admin/restarts/history.ts")));
    assert.ok(existsSync(path.join(dir, "modules/platform/restarts/tracker.ts")));
    assert.ok(!existsSync(path.join(dir, "lib")));
    // Same module: relative; across modules: "@/…".
    assert.match(readFileSync(path.join(dir, "modules/admin/ops.ts"), "utf8"), /from "\.\/restarts\/history"/);
    assert.match(readFileSync(path.join(dir, "modules/admin/restarts/history.ts"), "utf8"), /from "@\/modules\/platform\/restarts\/tracker"/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("an override that lands on another file's path is a collision and moves nothing", () => {
  const dir = scratchRepo(
    {
      "lib/restarts/history.ts": "export const a = 1;\n",
      "modules/admin/restarts/history.ts": "export const b = 2;\n",
    },
    { "lib/restarts/history.ts": "admin" },
  );
  try {
    assert.throws(() => run(dir), (e: { stderr?: string }) => /collision: lib\/restarts\/history\.ts → modules\/admin\/restarts\/history\.ts \(already exists\)/.test(e.stderr ?? ""));
    assert.ok(existsSync(path.join(dir, "lib/restarts/history.ts")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
