// The security recorder works for an ordinary import caller on its own:
// a fresh process that imports only the recorder (and the safe fetch)
// opens an incident for repeated failed sign-ins and records a blocked
// internal fetch – with no server instrumentation and no test-helper
// registration (tests/helpers/security-standalone-child.ts). Regression
// test for the registry cut reverted in this change, whose unregistered
// events were stored but never detected.
//
// The child runs on its own SQLite database in a temporary data folder:
// the PostgreSQL settings of this test process (DATABASE_URL and friends,
// tests/helpers/postgres-backend.ts) are not inherited, and the folder is
// removed once the child has ended, however it ended.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("a standalone recorder import detects incidents and notes blocked fetches", { timeout: 120_000 }, async () => {
  const helper = readFileSync("tests/helpers/security-standalone-child.ts", "utf8");
  assert.ok(!helper.includes("security-" + "detect"), "the child must not load the detection rules itself");
  assert.ok(!helper.includes("cleanup"), "the child must not load the test helper");
  assert.ok(!helper.includes("instrumentation"), "the child must not load the server instrumentation");

  const dir = mkdtempSync(join(tmpdir(), "flowplan-security-standalone-"));
  try {
    // A fresh process on a new SQLite database (tests/data-steps-registry.test.ts):
    // no PostgreSQL or other real database of this test process leaks in.
    const env: NodeJS.ProcessEnv = { ...process.env, FLOWPLAN_DATA_DIR: dir };
    delete env.DATABASE_URL;
    delete env.DATABASE_SESSION_URL;
    delete env.FLOWPLAN_PG_SCHEMA;
    const child = spawn(process.execPath, ["--import", "tsx", "tests/helpers/security-standalone-child.ts"], {
      cwd: resolve(import.meta.dirname, ".."),
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    let err = "";
    child.stdout.on("data", (chunk) => (out += String(chunk)));
    child.stderr.on("data", (chunk) => (err += String(chunk)));
    // Resolved only once the child has ended: on timeout it is killed first,
    // so the folder is removed in the finally below after the child is gone.
    const outcome = await new Promise<{ code: number | null; error?: Error; timedOut: boolean }>((resolvePromise) => {
      let settled = false;
      let timedOut = false;
      const finish = (code: number | null, error?: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolvePromise({ code, error, timedOut });
      };
      const timer = setTimeout(() => {
        timedOut = true;
        child.kill("SIGKILL");
      }, 110_000);
      let spawnError: Error | undefined;
      child.on("error", (error) => {
        // A process that is running anyway (a failed kill) still ends first:
        // the exit below settles, with this error attached.
        if (child.pid && child.exitCode === null && child.signalCode === null) {
          spawnError = error;
          child.kill("SIGKILL");
          return;
        }
        finish(null, error);
      });
      child.on("exit", (code) => finish(code, spawnError));
    });
    if (outcome.timedOut) throw new Error(`standalone child timed out\n${out}\n${err}`);
    if (outcome.error) throw outcome.error;
    assert.equal(outcome.code, 0, `standalone child failed\n${out}\n${err}`);
    const line = out.split("\n").find((l) => l.startsWith("standalone-result "));
    assert.ok(line, `no result line\n${out}\n${err}`);
    const result = JSON.parse(line.slice("standalone-result ".length)) as { incident: { rule: string; count: number } | null; ssrf: number };
    assert.equal(result.incident?.rule, "brute_force_account");
    assert.ok(result.ssrf >= 1, "the blocked internal fetch is a security event");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
