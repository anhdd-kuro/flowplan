// A fresh-process probe for tests/standalone-audit.test.ts: imports
// only the one module named on the command line (a path from the
// repository root) and reports whether that import alone registered
// the security-events audit listener. Nothing else is loaded for the
// target: no test harness, no server start-up file. It prints its
// result as one JSON line and exits at once, so timers a module may
// start on import do not hold the process.
export {};
const target = process.argv[2];
if (!target) process.exit(2);
await import(new URL(`../../${target}`, import.meta.url).href);
const holder = globalThis as { flowplanAuditHandlers?: Map<string, unknown> };
const handlers = holder.flowplanAuditHandlers ? [...holder.flowplanAuditHandlers.keys()] : [];
process.stdout.write(`standalone-audit ${JSON.stringify({ target, handlers })}\n`);
process.exit(0);
