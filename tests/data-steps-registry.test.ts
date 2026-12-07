// The data steps are registered, not imported, by the database's opening
// (modules/platform/data-steps-registry.ts): modules/api/data-steps.ts registers
// them when it loads. Without that registration the opening fails with an
// error that names the import; with it, every step runs as before.
// Each case runs in a process of its own: this test process has the
// registration of tests/helpers/cleanup.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const NOT_REGISTERED =
  'Data steps are not registered: import "@/modules/api/data-steps" before the database is opened (it registers them; docs/architecture/modules.md, "Data steps").';

// A fresh process on a new SQLite database: `code` after the database
// helpers are loaded; prints what `code` writes.
function child(code: string) {
  const env: NodeJS.ProcessEnv = { ...process.env, FLOWPLAN_DATA_DIR: mkdtempSync(join(tmpdir(), "flowplan-data-steps-registry-")) };
  delete env.DATABASE_URL;
  const script = `
const { one, all } = await import("./modules/platform/db.ts");
const { openingState } = await import("./modules/platform/db-driver/index.ts");
${code}`;
  const out = execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script], {
    cwd: resolve(import.meta.dirname, ".."),
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  return JSON.parse(out.toString());
}

test("data steps: opening the database without a registered provider fails with the error that names the import", () => {
  const out = child(`
const { registeredDataSteps } = await import("./modules/platform/data-steps-registry.ts");
let thrown = "";
try { registeredDataSteps(); } catch (error) { thrown = error.message; }
await one("SELECT 1");
const done = await all("SELECT name FROM data_migrations");
process.stdout.write(JSON.stringify({ thrown, opening: openingState(), done: done.length }));
`);
  assert.equal(out.thrown, NOT_REGISTERED);
  assert.equal(out.opening.state, "failed");
  assert.equal(out.opening.error, NOT_REGISTERED);
  assert.equal(out.done, 0);
});

test("data steps: with modules/api/data-steps.ts loaded every step runs at the opening, in its order", () => {
  const out = child(`
const { dataSteps, failedDataSteps } = await import("./modules/api/data-steps.ts");
await one("SELECT 1");
const done = await all("SELECT name FROM data_migrations ORDER BY rowid");
process.stdout.write(JSON.stringify({ opening: openingState().state, steps: dataSteps().map((s) => s.name), done: done.map((r) => r.name), failed: [...failedDataSteps().keys()] }));
`);
  assert.equal(out.opening, "done");
  assert.equal(out.steps.length, 21);
  assert.deepEqual(out.done, out.steps);
  assert.deepEqual(out.failed, []);
});

test("data steps: the test harness registers them (tests/helpers/cleanup.mjs)", async () => {
  const { registeredDataSteps } = await import("../modules/platform/data-steps-registry");
  assert.equal(typeof registeredDataSteps().runDataSteps, "function");
});
