// The security recorder works for an ordinary import caller on its own:
// a fresh process that imports only the recorder (and the safe fetch)
// opens an incident for repeated failed sign-ins and records a blocked
// internal fetch – with no server instrumentation and no test-helper
// registration (tests/helpers/security-standalone-child.ts). Regression
// test for the registry cut reverted in this change, whose unregistered
// events were stored but never detected.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("a standalone recorder import detects incidents and notes blocked fetches", { timeout: 120_000 }, async () => {
  const helper = readFileSync("tests/helpers/security-standalone-child.ts", "utf8");
  assert.ok(!helper.includes("security-" + "detect"), "the child must not load the detection rules itself");
  assert.ok(!helper.includes("cleanup"), "the child must not load the test helper");
  assert.ok(!helper.includes("instrumentation"), "the child must not load the server instrumentation");

  const dir = mkdtempSync(join(tmpdir(), "flowplan-security-standalone-"));
  const child = spawn(process.execPath, ["--import", "tsx", "tests/helpers/security-standalone-child.ts"], {
    env: { ...process.env, FLOWPLAN_DATA_DIR: dir },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let out = "";
  let err = "";
  child.stdout.on("data", (chunk) => (out += String(chunk)));
  child.stderr.on("data", (chunk) => (err += String(chunk)));
  const code = await new Promise<number | null>((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`standalone child timed out\n${out}\n${err}`));
    }, 110_000);
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("exit", (exitCode) => {
      clearTimeout(timer);
      resolve(exitCode);
    });
  });
  assert.equal(code, 0, `standalone child failed\n${out}\n${err}`);
  const line = out.split("\n").find((l) => l.startsWith("standalone-result "));
  assert.ok(line, `no result line\n${out}\n${err}`);
  const result = JSON.parse(line.slice("standalone-result ".length)) as { incident: { rule: string; count: number } | null; ssrf: number };
  assert.equal(result.incident?.rule, "brute_force_account");
  assert.ok(result.ssrf >= 1, "the blocked internal fetch is a security event");
});
