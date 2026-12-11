// The reads of the monitoring and the summary that the query builder writes
// (modules/admin-console/admin-monitoring.ts, update-check.ts, user-update-notes.ts):
// who counts as active, the event feed's restarts, alerts, failed mail,
// refusal spikes and administrator actions, the uploads by media type, the
// failed deliveries, the "Später" entries of removed accounts and an
// administrator's level for a person.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.FLOWPLAN_DATA_DIR = mkdtempSync(join(tmpdir(), "flowplan-monitoring-queries-"));
delete process.env.FLOWPLAN_METRICS;
const { run, id, one } = await import("../modules/platform/db");
const metrics = await import("../modules/platform/metrics");
const monitoring = await import("../modules/admin-console/admin-monitoring");
const updates = await import("../modules/admin/update-check");
const notes = await import("../modules/admin/user-update-notes");

const HOUR = 3_600_000,
  DAY = 86_400_000;
const sqliteTime = (ms: number) => new Date(ms).toISOString().replace("T", " ").slice(0, 19);

after(async () => await metrics.clearMetrics());

async function user(fields: { disabled?: number; last_active_at?: number | null; demo_until?: number | null; name?: string } = {}) {
  const uid = id();
  await run(
    "INSERT INTO users(id,subject,name,email,disabled,last_active_at,demo_until) VALUES(?,?,?,?,?,?,?)",
    uid,
    `sub-${uid}`,
    fields.name ?? "x",
    `${uid}@example.test`,
    fields.disabled ?? 0,
    fields.last_active_at ?? null,
    fields.demo_until ?? null,
  );
  return uid;
}

test("active people: an app ping or a session's request since then, enabled accounts only", async () => {
  const now = Date.now();
  const since = now - HOUR;
  const before = await monitoring.activeSince(since);
  await user({ last_active_at: now - 1000 });
  await user({ last_active_at: now - 2 * HOUR });
  await user({ last_active_at: now - 1000, disabled: 1 });
  const viaSession = await user();
  await run("INSERT INTO sessions(token,user_id,groups_json,expires,created_at,last_seen) VALUES(?,?,?,?,?,?)", id(), viaSession, "[]", now + DAY, now, now - 1000);
  const oldSession = await user();
  await run("INSERT INTO sessions(token,user_id,groups_json,expires,created_at,last_seen) VALUES(?,?,?,?,?,?)", id(), oldSession, "[]", now + DAY, now, now - 2 * HOUR);
  const nullSeen = await user();
  await run("INSERT INTO sessions(token,user_id,groups_json,expires,created_at) VALUES(?,?,?,?,?)", id(), nullSeen, "[]", now + DAY, now);
  assert.equal((await monitoring.activeSince(since)) - before, 2);
});

test("event feed: unexpected restarts, sent alerts, failed mail, refusal spikes, administrator actions", async () => {
  const now = Date.now();
  await run("DELETE FROM restart_events");
  const restart = (at: number, reason: string, error: string | null, instance = "") =>
    run("INSERT INTO restart_events(id,at,ended_at,instance,previous_start,reason,error) VALUES(?,?,?,?,?,?,?)", id(), at, at - 1, instance, at - DAY, reason, error);
  await restart(now - 3000, "clean", null);
  await restart(now - 2000, "crash", "Boom\nat line", "web-1");
  await restart(now - 1000, "killed", null, "web-2");
  await restart(now - 30 * DAY, "crash", "old", "web-3");
  await run("INSERT INTO ops_alerts(event,day,sent_at,status,error) VALUES(?,?,?,?,?)", "login_failures", "d1", now - 500, 502, null);
  await run("INSERT INTO ops_alerts(event,day,sent_at,status,error) VALUES(?,?,?,?,?)", "storage", "d2", now - 400, null, "refused");
  await run("DELETE FROM mail_queue");
  for (const [attempts, nextAt, sentAt] of [
    [8, now - 5000, null],
    [9, now - 4000, null],
    [8, now - 100, now - 50],
    [7, now - 10, null],
  ] as const)
    await run("INSERT INTO mail_queue(id,recipient,subject,text,html,attempts,next_at,sent_at) VALUES(?,?,?,?,?,?,?,?)", id(), "a@example.test", "s", "t", "h", attempts, nextAt, sentAt);
  // A refusal spike: as many refusals in one hour as the threshold, and one hour short of it.
  const hour = Math.floor((now - 2 * HOUR) / HOUR) * HOUR;
  for (let i = 0; i < 40; i++) await run("INSERT INTO ops_events(kind,at) VALUES('rate_limited',?)", hour + 10 + i);
  await run("INSERT INTO ops_events(kind,at) VALUES('rate_limited',?)", hour - HOUR + 5);
  const actor = await user({ name: "Ada" });
  await run("INSERT INTO audit(id,actor_id,action,created_at) VALUES(?,?,?,?)", id(), actor, "admin.settings", sqliteTime(now - 60_000));
  await run("INSERT INTO audit(id,actor_id,action,created_at) VALUES(?,?,?,?)", id(), "gone", "admin.limits", sqliteTime(now - 30_000));
  await run("INSERT INTO audit(id,actor_id,action,created_at) VALUES(?,?,?,?)", id(), actor, "page.create", sqliteTime(now - 20_000));
  const events = await monitoring.monitoringEvents(now, null, 200);
  const of = (kind: string) => events.filter((e) => e.kind === kind);
  assert.deepEqual(
    of("restart").map((e) => [e.subject, e.level, e.detail]),
    [
      ["killed", "warn", "web-2"],
      ["crash", "error", "Boom"],
    ],
  );
  assert.deepEqual(of("alert_sent").map((e) => [e.subject, e.detail]), [
    ["storage", "refused"],
    ["login_failures", "HTTP 502"],
  ]);
  assert.deepEqual(of("mail_failed").map((e) => [e.at, e.count]), [[now - 4000, 2]]);
  const spikes = of("rate_limit_spike");
  assert.deepEqual(spikes.map((e) => [e.at, e.count]), [[hour + HOUR - 1, 40]]);
  assert.deepEqual(of("admin").map((e) => [e.subject, e.detail]), [
    ["admin.limits", undefined],
    ["admin.settings", "Ada"],
  ]);
});

test("storage: uploads by media type, files without size or type counted", async () => {
  await run("DELETE FROM files");
  const file = (mime: string | null, size: number | null) =>
    run("INSERT INTO files(id,page_id,name,mime,size,created_at) VALUES(?,?,?,?,?,?)", id(), null, "f", mime, size, sqliteTime(Date.now()));
  await file("image/png", 100);
  await file("image/jpeg", null);
  await file("video/mp4", 1000);
  await file("application/pdf", 10);
  await file("application/vnd.openxmlformats-officedocument.wordprocessingml.document", 20);
  await file("text/plain", 5);
  await file(null, 7);
  const s = await monitoring.monitoringStorage(Date.now() + 10 * 60_000);
  const of = (key: string) => s.byType.find((b) => b.key === key);
  assert.deepEqual({ ...of("images") }, { key: "images", bytes: 100, files: 2 });
  assert.deepEqual({ ...of("video") }, { key: "video", bytes: 1000, files: 1 });
  assert.deepEqual({ ...of("documents") }, { key: "documents", bytes: 35, files: 3 });
  assert.equal(of("audio"), undefined);
});

test("deliveries: the failed ones of the week", async () => {
  const now = Date.now();
  await run("DELETE FROM mail_queue");
  await run("DELETE FROM push_deliveries");
  const before = (await monitoring.deliveries(now)).failed;
  await run("INSERT INTO mail_queue(id,recipient,subject,text,html,attempts,next_at) VALUES(?,?,?,?,?,?,?)", id(), "a@example.test", "s", "t", "h", 8, now);
  await run("INSERT INTO mail_queue(id,recipient,subject,text,html,attempts,next_at,sent_at) VALUES(?,?,?,?,?,?,?,?)", id(), "a@example.test", "s", "t", "h", 8, now, now);
  await run("INSERT INTO mail_queue(id,recipient,subject,text,html,attempts,next_at,sent_at) VALUES(?,?,?,?,?,?,?,?)", id(), "a@example.test", "s", "t", "h", 1, now, now - 1000);
  const d = await monitoring.deliveries(now);
  assert.equal(d.failed - before, 1);
  assert.equal(d.days[d.days.length - 1].mail, 2);
});

test("update hint: putting off keeps no entry of a removed account; reset forgets them all", async () => {
  const kept = await user();
  assert.deepEqual(await updates.putOffUpdate(kept, "v9.1.0"), { ok: true });
  await run("INSERT INTO instance_state(key,value) VALUES(?,?)", "updateLater:no-such-user", "9.0.0");
  await run("INSERT INTO instance_state(key,value) VALUES(?,?)", "updateLaterish", "x");
  assert.deepEqual(await updates.putOffUpdate(kept, "9.2.0"), { ok: true });
  assert.equal(await updates.laterVersion(kept), "9.2.0");
  assert.equal(await one("SELECT value FROM instance_state WHERE key='updateLater:no-such-user'"), undefined);
  assert.ok(await one("SELECT value FROM instance_state WHERE key='updateLaterish'"));
  assert.deepEqual(await updates.putOffUpdate(kept, "not a version"), { ok: false });
  await updates.resetUpdateCheck();
  assert.equal(await updates.laterVersion(kept), null);
  assert.ok(await one("SELECT value FROM instance_state WHERE key='updateLaterish'"));
});

test("update notes: an administrator sets a person's level or the default, never a demo guest's", async () => {
  const person = await user();
  const guest = await user({ demo_until: Date.now() + HOUR });
  assert.equal((await notes.adminSetUpdateNotes({ userId: person, level: "all" })).level, "all");
  assert.equal((await one<{ update_notes: string | null }>("SELECT update_notes FROM users WHERE id=?", person))?.update_notes, "all");
  await notes.adminSetUpdateNotes({ userId: person, level: null });
  assert.equal((await one<{ update_notes: string | null }>("SELECT update_notes FROM users WHERE id=?", person))?.update_notes, null);
  await assert.rejects(() => notes.adminSetUpdateNotes({ userId: guest, level: "all" }), /nicht gefunden/);
});
