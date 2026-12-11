// A standalone import of these modules registered the security-events
// audit listener (modules/auth/security-events.ts, onAudit in
// modules/platform/db.ts) as a side effect of the imports they had:
// ai/settings (and through it ai/quota and ai/admin-rule) reached it
// via ai/transport and the safe fetch, the journal readers via
// journal-extras and the safe fetch, and the adminUserIds callers via
// auth.ts. Cutting the leaf each of them needs (checkAiUrl,
// journalSettings, adminUserIds) out of those files dropped the
// registration, so an ordinary import caller on its own lost the
// security events its audit entries map to (admin.ai in ai/settings,
// contacts.ldap.import/unsubscribe in contacts/contacts-ldap) – the
// same loss the registry cut reverted in a7498935c caused and
// tests/security-standalone.test.ts guards for the safe fetch and the
// recorder itself. Each target runs in its own child process
// (tests/helpers/standalone-audit-child.ts), because a registration
// earned by an earlier import in the same process would mask a loss.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const TARGETS = [
  "modules/ai/settings.ts",
  "modules/ai/quota.ts",
  "modules/ai/admin-rule.ts",
  "modules/journal/journal-completed.ts",
  "modules/journal/journal-day-state.ts",
  "modules/admin/instance-banners.ts",
  "modules/auth/sso-group-report.ts",
  "modules/contacts/contacts-ldap.ts",
];

function assertChildIsolated() {
  const helper = readFileSync("tests/helpers/standalone-audit-child.ts", "utf8");
  assert.equal(helper.split("await import").length - 1, 1, "the child must import only its target");
  assert.ok(!helper.includes("cleanup"), "the child must not load the test helper");
  assert.ok(!helper.includes("instrumentation"), "the child must not load the server instrumentation");
}

async function runStandaloneChild(target: string): Promise<{ target: string; handlers: string[] }> {
  assertChildIsolated();
  const dir = mkdtempSync(join(tmpdir(), "flowplan-standalone-audit-"));
  try {
    // A fresh process on its own SQLite data folder: no PostgreSQL or
    // other real database of this test process leaks in.
    const env: NodeJS.ProcessEnv = { ...process.env, FLOWPLAN_DATA_DIR: dir };
    delete env.DATABASE_URL;
    delete env.DATABASE_SESSION_URL;
    delete env.FLOWPLAN_PG_SCHEMA;
    const child = spawn(process.execPath, ["--import", "tsx", "tests/helpers/standalone-audit-child.ts", target], {
      cwd: resolve(import.meta.dirname, ".."),
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    let err = "";
    child.stdout.on("data", (chunk) => (out += String(chunk)));
    child.stderr.on("data", (chunk) => (err += String(chunk)));
    // Resolved only once the child has ended: on timeout it is killed
    // first, so the folder is removed in the finally below after it.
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
        if (child.pid && child.exitCode === null && child.signalCode === null) {
          spawnError = error;
          child.kill("SIGKILL");
          return;
        }
        finish(null, error);
      });
      child.on("exit", (code) => finish(code, spawnError));
    });
    if (outcome.timedOut) throw new Error(`standalone child for ${target} timed out\n${out}\n${err}`);
    if (outcome.error) throw outcome.error;
    assert.equal(outcome.code, 0, `standalone child for ${target} failed\n${out}\n${err}`);
    const line = out.split("\n").find((l) => l.startsWith("standalone-audit "));
    assert.ok(line, `no result line for ${target}\n${out}\n${err}`);
    return JSON.parse(line.slice("standalone-audit ".length)) as { target: string; handlers: string[] };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("a standalone import alone registers the security-events audit listener", { timeout: 300_000 }, async () => {
  for (const target of TARGETS) {
    const result = await runStandaloneChild(target);
    assert.deepEqual(result.handlers, ["security-events"], `${target} alone must register security-events`);
  }
});
