// An ordinary standalone consumer of the security recorder, for
// tests/security-standalone.test.ts: a fresh process that imports the
// recorder (modules/auth/security-events.ts) and the safe fetch
// (modules/platform/safe-fetch.ts) only – no test helper, no server
// start-up file, no detection-rules import – the way a script entry
// point does. The data steps are imported, as every entry point does
// before the database opens (docs/architecture/modules.md, "Data steps");
// nothing here registers anything for the recorder or the safe fetch.
// It writes enough failed sign-ins for one incident and makes one
// refused internal fetch, then prints both results as one JSON line.
export {};
await import("../../modules/api/data-steps");
const events = await import("../../modules/auth/security-events");
const { one } = await import("../../modules/platform/db");
const settle = async () => {
  await new Promise((resolve) => setTimeout(resolve, 20));
  await events.securityWritesSettled();
};

for (let i = 0; i < 12; i++)
  events.securityEvent("login.failure", { address: "203.0.113.77", subject: "standalone@example.test", detail: "password" });
await settle();
const incident = await one<{ rule: string; count: number }>("SELECT rule,count FROM security_incidents WHERE rule='brute_force_account'");

const { safeFetch } = await import("../../modules/platform/safe-fetch");
try {
  await safeFetch("https://127.0.0.1/admin");
} catch {}
await settle();
const ssrf = await one<{ n: number }>("SELECT count(*) AS n FROM security_events WHERE kind='blocked.ssrf'");

process.stdout.write(`standalone-result ${JSON.stringify({ incident: incident ?? null, ssrf: Number(ssrf?.n ?? 0) })}\n`);
process.exit(0);
