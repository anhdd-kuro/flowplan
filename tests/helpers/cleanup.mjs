// Loaded before every test file (package.json "test"): removes the file's
// temporary data folder when its process ends, so test runs do not fill
// the disk (OCR language data alone is ~56 MB per folder).
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, resolve } from "node:path";
import { isMainThread } from "node:worker_threads";
import { AsyncLocalStorage } from "node:async_hooks";

// Next.js picks its request-scope storage when its modules load: a real
// AsyncLocalStorage only if the global exists then (Next's server sets it,
// next/dist/server/node-environment-baseline). Tests that call route
// handlers in a request scope (tests/helpers/next-request.ts) need it even
// when another test file in the same process loaded Next first – as in the
// PostgreSQL run, where the files share a process.
if (typeof globalThis.AsyncLocalStorage !== "function") globalThis.AsyncLocalStorage = AsyncLocalStorage;

// The server's language catalogues load on first use (instrumentation.ts
// sets up the loader in the app; modules/i18n/i18n-catalogs-server.ts) – in the test
// itself, not in worker threads (OCR), which load this file without the
// TypeScript loader. A test that translates synchronously into fr, zh or ru
// awaits ensureCatalog() first.
if (isMainThread) await import("../../modules/i18n/i18n-catalogs-server.ts");

// Most tests check German texts, a language the fork no longer offers
// (modules/i18n/i18n.ts LOCALES): recognised here as in the browser specs'
// build. Tests of the offered languages turn it off (tests/helpers/offered-locales.ts).
process.env.NEXT_PUBLIC_FLOWPLAN_TEST_LOCALES ??= "de";

// DATABASE_URL=postgres://…: this test file runs against PostgreSQL, in a
// schema of its own (tests/helpers/postgres-backend.ts); else SQLite.
const databaseUrl = process.env.DATABASE_URL || "";
if (isMainThread && /^postgres(ql)?:\/\//i.test(databaseUrl))
  await (await import("./postgres-backend.ts")).preparePostgres(databaseUrl);

// The data steps (modules/platform/data-steps-registry.ts): the test files are
// the entry points here, and most open the database without loading
// modules/api/data-steps.ts. Registered so that file loads when the database
// opens – the moment the opening loaded it before it moved to api – and
// replaces this registration with its own; nothing failed before it ran.
if (isMainThread) {
  const { registerDataSteps } = await import("../../modules/platform/data-steps-registry.ts");
  registerDataSteps({
    runDataSteps: async (only) => (await import("../../modules/api/data-steps.ts")).runDataSteps(only),
    failedDataSteps: () => new Map(),
  });
}

// The job worker (modules/platform/job-worker-registry.ts): registered by the
// api file for the test's own process, which sends the jobs; its worker
// threads load the job list themselves.
if (isMainThread) await import("../../modules/api/job-worker-start.ts");

// The detection rules over the security events and the SSRF note
// (modules/auth/security-detect-registry.ts,
// modules/platform/security-note-registry.ts): registered lazily, as the
// data steps above, so the rules file – and with it the database modules –
// loads only when a test actually writes a security event. A test that
// imports the rules (or the recorder) replaces the registration with its own.
if (isMainThread) {
  const { registerSecurityDetector } = await import("../../modules/auth/security-detect-registry.ts");
  registerSecurityDetector(async (event) => (await import("../../modules/auth/security-detect.ts")).detectSecurity(event));
  const { registerBlockedSsrfNote } = await import("../../modules/platform/security-note-registry.ts");
  registerBlockedSsrfNote((detail) => {
    void import("../../modules/auth/security-events.ts").then((m) => m.securityEvent("blocked.ssrf", { detail }));
  });
}

process.on("exit", () => {
  // Only the test's own process: a worker thread that ends (OCR,
  // modules/platform/worker-pool.ts) shares the folder and leaves it alone.
  if (!isMainThread) return;
  const dir = process.env.FLOWPLAN_DATA_DIR;
  if (!dir) return;
  const path = resolve(dir);
  if (dirname(path) !== resolve(tmpdir()) || !basename(path).startsWith("flowplan-")) return;
  try {
    rmSync(path, { recursive: true, force: true });
  } catch {}
});
