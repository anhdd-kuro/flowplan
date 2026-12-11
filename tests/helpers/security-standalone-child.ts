// An ordinary standalone consumer of the security recorder, for
// tests/security-standalone.test.ts: a fresh process, no test harness,
// no server start-up file, nothing registers anything for the recorder
// or the safe fetch. The data steps are registered lazily (the way the
// test harness registers them): the provider imports the data-steps
// module only when the database opening runs it, never
// eagerly at load – an eager load (and the opening steps themselves,
// whose dynamic imports reach the auth modules) can pull the recorder
// in before the blocked fetch below, which is exactly what this child
// must not do in "blocked" mode. It prints its result as one JSON line.
//
// Mode "blocked": the safe fetch is the entry point. It is imported and
// its refused internal fetch is made before the recorder is imported
// anywhere in this process, so the blocked event can only be recorded
// if importing the safe fetch alone brings the recorder with it.
// Mode "incident": the recorder is the entry point: importing it alone
// must bring the detection rules with it, so repeated failed sign-ins
// open an incident.
export {};
const mode = process.argv[2];

const { registerDataSteps } = await import("../../modules/platform/data-steps-registry");
registerDataSteps({
  runDataSteps: async (only) => (await import("../../modules/api/data-steps")).runDataSteps(only),
  failedDataSteps: () => new Map(),
});

if (mode === "blocked") {
  const { safeFetch } = await import("../../modules/platform/safe-fetch");
  try {
    await safeFetch("https://127.0.0.1/admin");
  } catch {}

  // Only now, after the blocked call: import the recorder to settle its
  // writes, and read the count back. A late import cannot record the
  // call that already happened.
  const events = await import("../../modules/auth/security-events");
  const { one } = await import("../../modules/platform/db");
  await new Promise((resolve) => setTimeout(resolve, 20));
  await events.securityWritesSettled();
  const ssrf = await one<{ n: number }>("SELECT count(*) AS n FROM security_events WHERE kind=? AND detail=?", "blocked.ssrf", "127.0.0.1");
  process.stdout.write(`standalone-result ${JSON.stringify({ ssrf: Number(ssrf?.n ?? 0) })}\n`);
} else {
  const events = await import("../../modules/auth/security-events");
  const { one } = await import("../../modules/platform/db");
  const { randomUUID } = await import("node:crypto");
  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
    await events.securityWritesSettled();
  };

  // A subject of its own, so the incident below can only match this run.
  const subject = `standalone-${randomUUID()}@example.test`;
  for (let i = 0; i < 12; i++) events.securityEvent("login.failure", { address: "203.0.113.77", subject, detail: "password" });
  await settle();
  const incident = await one<{ rule: string; count: number }>(
    "SELECT rule,count FROM security_incidents WHERE rule=? AND key=?",
    "brute_force_account",
    await events.subjectHash(subject),
  );
  process.stdout.write(`standalone-result ${JSON.stringify({ incident: incident ?? null })}\n`);
}
process.exit(0);
