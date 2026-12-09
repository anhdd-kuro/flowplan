// Pins what the workflow outbox and retention did as raw SQL, now the query
// builder: a dedupe key records an event once, a debounced key moves only a
// pending event (never a dispatched one), retention keeps the newest runs per
// workflow and only finished ones, and drops old events.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.FLOWPLAN_DATA_DIR = mkdtempSync(join(tmpdir(), "flowplan-wfdrizzle-a-"));
const { id, run, one, all } = await import("../modules/platform/db");
const { emitWorkflowEvent } = await import("../modules/workflows/events");
const { workflowRetention } = await import("../modules/workflows/retention");
const { workflowLimits } = await import("../modules/platform/limits");

const ws = id();
const event = async (key: string) =>
  await one<{ due_at: number; payload: string; actor_id: string | null; n: number }>("SELECT due_at,payload,actor_id,(SELECT COUNT(*) FROM workflow_events WHERE dedupe_key=?) n FROM workflow_events WHERE dedupe_key=?", key, key);

test("a dedupe key records an event once; the first one stays", async () => {
  const key = `once:${id()}`;
  assert.ok(await emitWorkflowEvent("schedule.fired", { workspaceId: ws, checked: true, dedupeKey: key, dueAt: 1000, payload: { a: 1 } }));
  await emitWorkflowEvent("schedule.fired", { workspaceId: ws, checked: true, dedupeKey: key, dueAt: 2000, payload: { a: 2 } });
  const e = (await event(key))!;
  assert.equal(Number(e.n), 1);
  assert.equal(Number(e.due_at), 1000);
  assert.deepEqual(JSON.parse(e.payload), { a: 1 });
});

test("a debounced key moves a pending event, never a dispatched one", async () => {
  const key = `debounce:${id()}`;
  await emitWorkflowEvent("page.changed", { workspaceId: ws, checked: true, dedupeKey: key, debounce: true, dueAt: 1000, payload: { v: 1 }, actorId: "a1" });
  await emitWorkflowEvent("page.changed", { workspaceId: ws, checked: true, dedupeKey: key, debounce: true, dueAt: 5000, payload: { v: 2 }, actorId: null });
  let e = (await event(key))!;
  assert.equal(Number(e.n), 1);
  assert.equal(Number(e.due_at), 5000);
  assert.deepEqual(JSON.parse(e.payload), { v: 2 });
  assert.equal(e.actor_id, null);
  await run("UPDATE workflow_events SET dispatched_at=? WHERE dedupe_key=?", Date.now(), key);
  await emitWorkflowEvent("page.changed", { workspaceId: ws, checked: true, dedupeKey: key, debounce: true, dueAt: 9000, payload: { v: 3 } });
  e = (await event(key))!;
  assert.equal(Number(e.due_at), 5000);
  assert.deepEqual(JSON.parse(e.payload), { v: 2 });
});

test("without a dedupe key every event is recorded", async () => {
  const scope = id();
  await emitWorkflowEvent("record.created", { workspaceId: ws, scopeId: scope, checked: true });
  await emitWorkflowEvent("record.created", { workspaceId: ws, scopeId: scope, checked: true });
  const rows = await all<{ dedupe_key: string | null; lease_until: number; dispatched_at: number | null }>("SELECT dedupe_key,lease_until,dispatched_at FROM workflow_events WHERE scope_id=?", scope);
  assert.equal(rows.length, 2);
  for (const r of rows) assert.deepEqual([r.dedupe_key, Number(r.lease_until), r.dispatched_at], [null, 0, null]);
});

test("retention keeps the newest finished runs per workflow, never open ones, and drops old events", async () => {
  const kept = (await workflowLimits()).runsPerWorkflow;
  const page = id();
  await run("INSERT INTO pages(id,title,kind) VALUES(?,?,?)", page, "Retention", "workflow");
  const now = Date.now();
  // Oldest first: one open run, then finished ones beyond the limit.
  await run("INSERT INTO workflow_runs(id,page_id,workspace_id,version_id,trigger_node_id,status,created_at,finished_at) VALUES(?,?,?,?,?,?,?,?)", `open-${page}`, page, ws, "v", "t", "waiting", now - 10_000_000, null);
  for (let i = 0; i < kept + 3; i++)
    await run("INSERT INTO workflow_runs(id,page_id,workspace_id,version_id,trigger_node_id,status,created_at,finished_at) VALUES(?,?,?,?,?,?,?,?)", `r${i}-${page}`, page, ws, "v", "t", "succeeded", now - 1_000_000 + i, now);
  const old = id();
  const stale = id();
  const fresh = id();
  await run("INSERT INTO workflow_events(id,workspace_id,kind,payload,due_at,created_at,dispatched_at) VALUES(?,?,?,?,?,?,?)", old, ws, "k", "{}", 0, now, now - 2 * 86_400_000);
  await run("INSERT INTO workflow_events(id,workspace_id,kind,payload,due_at,created_at,dispatched_at) VALUES(?,?,?,?,?,?,?)", stale, ws, "k", "{}", 0, now - 8 * 86_400_000, null);
  await run("INSERT INTO workflow_events(id,workspace_id,kind,payload,due_at,created_at,dispatched_at) VALUES(?,?,?,?,?,?,?)", fresh, ws, "k", "{}", 0, now - 86_400_000, null);
  const result = await workflowRetention(now);
  assert.ok(result.events >= 1 && result.undispatched >= 1);
  const left = (await all<{ id: string }>("SELECT id FROM workflow_runs WHERE page_id=? ORDER BY created_at", page)).map((r) => r.id);
  // One over the limit counts the open run; the oldest finished ones go.
  assert.equal(left.length, kept);
  assert.equal(left[0], `open-${page}`);
  assert.equal(left.at(-1), `r${kept + 2}-${page}`);
  const events = (await all<{ id: string }>("SELECT id FROM workflow_events WHERE id IN (?,?,?)", old, stale, fresh)).map((r) => r.id);
  assert.deepEqual(events, [fresh]);
});
