// The data steps are registered, not imported, by the database's opening
// (modules/platform/data-steps-registry.ts): modules/api/data-steps.ts registers
// them when it loads. Without that registration every query rejects with an
// error that names the import, the opening reports it as failed and is not
// done, and no step runs; the first query after the registration opens the
// database as before.
// Each case runs in a process of its own: this test process has the
// registration of tests/helpers/cleanup.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const NOT_REGISTERED =
  'Data steps are not registered: import "@/modules/api/data-steps" before the database is opened (it registers them; docs/architecture/modules.md, "Data steps").';

// A fresh process on a new SQLite database: `code` after the database
// helpers are loaded; prints what `code` writes. `sqliteAll` reads the file
// without waiting for the opening.
function child(code: string) {
  const dir = mkdtempSync(join(tmpdir(), "flowplan-data-steps-registry-"));
  const env: NodeJS.ProcessEnv = { ...process.env, FLOWPLAN_DATA_DIR: dir };
  delete env.DATABASE_URL;
  const script = `
const { one, all, sqliteAll } = await import("./modules/platform/db.ts");
const { openingState } = await import("./modules/platform/db-driver/index.ts");
const failure = (error) => ({ message: error?.message, code: error?.code });
${code}`;
  try {
    const out = execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script], {
      cwd: resolve(import.meta.dirname, ".."),
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    return JSON.parse(out.toString());
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("data steps: without a registered provider every query rejects with the error that names the import, until the registration", () => {
  const out = child(`
const { registeredDataSteps } = await import("./modules/platform/data-steps-registry.ts");
let thrown = {};
try { registeredDataSteps(); } catch (error) { thrown = failure(error); }
let first = null;
await one("SELECT 1").then(() => {}, (error) => { first = failure(error); });
const before = { opening: openingState(), done: sqliteAll("SELECT name FROM data_migrations").length };
let second = null;
await all("SELECT 1").then(() => {}, (error) => { second = failure(error); });
const { dataSteps } = await import("./modules/api/data-steps.ts");
const after = await one("SELECT 1 AS x");
const done = sqliteAll("SELECT name FROM data_migrations ORDER BY rowid").map((r) => r.name);
process.stdout.write(JSON.stringify({ thrown, first, before, second, after, opening: openingState().state, steps: dataSteps().map((s) => s.name), done }));
`);
  assert.deepEqual(out.thrown, { message: NOT_REGISTERED, code: "DATA_STEPS_NOT_REGISTERED" });
  assert.deepEqual(out.first, out.thrown);
  assert.equal(out.before.opening.state, "failed");
  assert.equal(out.before.opening.error, NOT_REGISTERED);
  assert.equal(out.before.done, 0);
  assert.deepEqual(out.second, out.thrown);
  assert.deepEqual(out.after, { x: 1 });
  assert.equal(out.opening, "done");
  assert.equal(out.steps.length, 21);
  assert.deepEqual(out.done, out.steps);
});

test("data steps: queries that start together before the registration all reject, none stays pending", () => {
  const out = child(`
const settled = await Promise.allSettled([one("SELECT 1"), all("SELECT 1"), one("SELECT 2")]);
process.stdout.write(JSON.stringify({ settled: settled.map((s) => s.status === "rejected" ? failure(s.reason) : s.status), opening: openingState().state }));
`);
  assert.equal(out.settled.length, 3);
  for (const s of out.settled) assert.deepEqual(s, { message: NOT_REGISTERED, code: "DATA_STEPS_NOT_REGISTERED" });
  assert.equal(out.opening, "failed");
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
