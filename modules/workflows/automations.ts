// Workflow rules and automations: run on the server after a record was
// created or changed, inside the same transaction. A workflow violation
// throws and so undoes the change; automations add their changes in one
// pass (their own changes do not trigger further automations, so rules
// cannot loop). Overdue rules are checked by a background tick.
import { assertContactWritable } from "@/modules/record-access/contact-writable";
import { and, eq, isNull, like } from "drizzle-orm";
import { id, inSavepoint, one, transaction, nowText } from "@/modules/platform/db";
import { changes, orm } from "@/modules/platform/orm";
import { databasesTable } from "@/modules/platform/db-schema/databases";
import { pagesTable } from "@/modules/platform/db-schema/pages";
import { rowStatusLogTable } from "@/modules/platform/db-schema/row-status-log";
import { rowsTable } from "@/modules/platform/db-schema/rows";
import { usersTable } from "@/modules/platform/db-schema/users";
import { automationRunsTable } from "./db-schema/automation-runs";
import { HttpError } from "@/modules/platform/http-error";
import { pageRole } from "@/modules/workspaces/permissions";
import { hiddenRowIds } from "@/modules/record-access/row-access";
import { cellText } from "@/modules/shared/cell-text";
import { Temporal } from "@/modules/shared/date-values";
import { computedCells } from "@/modules/database-model/database";
import { matchesFilterGroup } from "@/modules/database-model/database-filters";
import { databaseSettings } from "@/modules/databases/database-settings";
import { doneRule, isDone, type Automation, type AutomationAction, type DatabaseSettings } from "@/modules/database-model/database-settings-schema";
import { createsCycle, parentField } from "@/modules/database-model/subtasks";
import { groupKey, groupingField } from "@/modules/database-model/database-groups";
import type { Field, Identity, Page, Row, View } from "@/modules/shared/types";
import { latestSlot } from "./automation-schedule";
import { spawnNextRecord } from "@/modules/database-model/repeat-records";
import { emitWebhook } from "@/modules/notifications/webhooks";
import { runInlineWorkflows, runRuleAutomations, runScheduledRule } from "./inline";
import { recordWorkflowEvents } from "./hooks";
import { queueIssuePush } from "@/modules/database-model/issue-sync-queue";
import { leaderDuty } from "@/modules/platform/cluster/leader";
import { workersPaused } from "@/modules/instance/instance-read-only";
import { reportTaskFailure, runTaskActions } from "./automation-task";

type Cells = Record<string, unknown>;

// The stored fields of a database (JSON), undefined without one.
async function storedFields(pageId: string) {
  const [d] = await orm.select({ fields: databasesTable.fields }).from(databasesTable).where(eq(databasesTable.page_id, pageId)).limit(1);
  return d;
}
const rowsOf = (pageId: string) => orm.select({ id: rowsTable.id, cells: rowsTable.cells }).from(rowsTable).where(eq(rowsTable.page_id, pageId));
// Whether a rule fired for a record and key before; true the first time.
async function firstRun(automationId: string, rowId: string, key: string, at: number) {
  return (await changes(orm.insert(automationRunsTable).values({ automation_id: automationId, row_id: rowId, key, at }).onConflictDoNothing())) > 0;
}
// The live databases whose settings name a trigger ("overdue", "schedule").
function databasesWith(trigger: string) {
  const d = databasesTable;
  return orm
    .select({ page_id: d.page_id })
    .from(d)
    .innerJoin(pagesTable, eq(pagesTable.id, d.page_id))
    .where(and(isNull(pagesTable.deleted_at), like(d.settings, `%"${trigger}"%`)));
}
type Event = "created" | "form" | "updated" | "overdue";

const empty = (v: unknown) => v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length);
const text = (v: unknown) => (typeof v === "boolean" ? String(v) : cellText(v));
const today = () => new Date().toISOString().slice(0, 10);

/* ---------- Workflow ---------- */

// `user` null: a guest (never an owner); "system": the Git connection.
export async function checkWorkflow(user: Identity | null | "system", page: Page, fields: Field[], settings: DatabaseSettings, before: Cells, after: Cells) {
  const flow = settings.workflow;
  if (!flow) return;
  const field = fields.find((f) => f.id === flow.field);
  if (!field) return;
  const from = text(before[field.id]),
    to = text(after[field.id]);
  if (from === to) return;
  const allowed = flow.transitions[from];
  if (allowed && to && !allowed.includes(to))
    throw new HttpError(400, `Von „${from || "–"}“ nach „${to}“ ist im Workflow nicht vorgesehen.`);
  const missing = (flow.required[to] || [])
    .map((fid) => fields.find((f) => f.id === fid))
    .filter((f): f is Field => !!f && empty(after[f.id]));
  if (missing.length) throw new HttpError(400, `„${to}“ braucht: ${missing.map((f) => f.name).join(", ")}.`);
  if (to && flow.ownersOnly.includes(to) && user !== "system" && (!user || (await pageRole(user, page)) !== "owner"))
    throw new HttpError(403, `„${to}“ dürfen nur Verantwortliche der Datenbank setzen.`);
}

/* ---------- Subtasks ---------- */

// A record cannot sit below itself, directly or further down.
async function checkParent(page: Page, rowId: string, fields: Field[], before: Cells, after: Cells) {
  const field = parentField(fields);
  if (!field) return;
  const next = Array.isArray(after[field.id]) ? (after[field.id] as string[])[0] : undefined;
  if (!next || text(before[field.id]) === text(after[field.id])) return;
  const parentOf = async (id: string) => {
    const [r] = await orm.select({ cells: rowsTable.cells }).from(rowsTable).where(and(eq(rowsTable.id, id), eq(rowsTable.page_id, page.id))).limit(1);
    const v = r ? JSON.parse(r.cells)[field.id] : null;
    return Array.isArray(v) && typeof v[0] === "string" ? v[0] : null;
  };
  if (next === rowId || await createsCycle(rowId, next, parentOf))
    throw new HttpError(400, "Ein Eintrag kann nicht unter sich selbst oder seinen Unteraufgaben stehen.");
}

/* ---------- WIP limits ---------- */

// A board column with a locked limit takes no further records, however the
// record gets there (board, table, record view, automations of others).
async function checkWipLimits(page: Page, fields: Field[], before: Cells, after: Cells) {
  const [raw] = await orm.select({ views: databasesTable.views }).from(databasesTable).where(eq(databasesTable.page_id, page.id)).limit(1);
  const views = JSON.parse(raw?.views || "[]") as View[];
  for (const view of views) {
    if (view.type !== "board" || !view.wip) continue;
    const field = groupingField(fields, view);
    if (!field || text(before[field.id]) === text(after[field.id])) continue;
    const values = Array.isArray(after[field.id]) ? (after[field.id] as unknown[]) : [after[field.id]];
    const old = new Set((Array.isArray(before[field.id]) ? (before[field.id] as unknown[]) : [before[field.id]]).map(groupKey));
    for (const value of values) {
      const key = groupKey(value);
      const limit = view.wip[key];
      if (!limit?.lock || old.has(key)) continue;
      const count = (await orm.select({ cells: rowsTable.cells }).from(rowsTable).where(eq(rowsTable.page_id, page.id))).filter((r) => {
        const v = JSON.parse(r.cells)[field.id];
        return (Array.isArray(v) ? v : [v]).some((x) => groupKey(x) === key);
      }).length;
      if (count > limit.max) throw new HttpError(409, `„${text(value)}“ ist voll (höchstens ${limit.max}).`);
    }
  }
}

/* ---------- Automations ---------- */

// Runs the automations of a database for one record. Each rule is a small
// workflow graph run by the workflow engine's immediate part
// (modules/workflows/inline.ts, docs/specs/workflows.md §2) – with the same
// results as always: the "set" values of all rules in one update, their
// own changes trigger no further rules, templates last.
export async function runAutomations(input: { page: Page; rowId: string; actor: Identity | null; event: Event; before?: Cells | null; only?: string }) {
  return await runRuleAutomations(input);
}

/* ---------- Status history (burndown, velocity) ---------- */

// When a record became done or open again, for sprint charts, and who did
// it (schema 96, "Nur meine" below a journal day, modules/journal/journal-completed.ts):
// the acting person; for an automation the person who set the rule up;
// null for share links, the Git connection and rules nobody set up. An
// account that no longer exists counts as nobody.
export async function recordStatusChange(pageId: string, rowId: string, fields: Field[], settings: DatabaseSettings, before: Cells, after: Cells, userId: string | null = null) {
  const rule = doneRule(fields, settings);
  if (!rule) return;
  const was = isDone(rule, before),
    now = isDone(rule, after);
  if (was === now) return;
  const by = userId && (await orm.select({ id: usersTable.id }).from(usersTable).where(eq(usersTable.id, userId)).limit(1)).length ? userId : null;
  await orm.insert(rowStatusLogTable).values({ id: id(), page_id: pageId, row_id: rowId, done: now ? 1 : 0, at: Date.now(), user_id: by });
}

/* ---------- Hooks for every write path ---------- */

// After a record's properties changed: workflow first (throws), then
// automations. `user` is null for guests and the Git connection.
export async function rowChanged(user: Identity | null | "system", page: Page, rowId: string, before: Cells, after: Cells, fields?: Field[]) {
  const settings = await databaseSettings(page.id);
  const props = fields || (JSON.parse((await storedFields(page.id))!.fields) as Field[]);
  // Properties an LDAP directory keeps stay as it says (modules/contacts/contacts.ts).
  if (user !== "system") await assertContactWritable(page.id, rowId, before, after);
  await checkParent(page, rowId, props, before, after);
  await checkWipLimits(page, props, before, after);
  await checkWorkflow(user, page, props, settings, before, after);
  await recordStatusChange(page.id, rowId, props, settings, before, after, user && user !== "system" ? user.id : null);
  // Webhooks: "record done" when it just became done.
  const rule = doneRule(props, settings);
  const done = !!rule && isDone(rule, after) && !isDone(rule, before);
  if (done)
    await emitWebhook(page.workspace_id, "row.done", { pageId: page.id, rowId, cells: after }, user && user !== "system" ? user.name : null);
  // Workflows (#168): the event into the outbox, then the immediate parts.
  await recordWorkflowEvents({ page, rowId, actor: user === "system" ? null : user, event: "updated", before, after, done });
  await runAutomations({ page, rowId, actor: user === "system" ? null : user, event: "updated", before });
  await runInlineWorkflows({ page, rowId, actor: user === "system" ? null : user, event: "updated", before, after, done });
  // A repeating record that became done gets its successor.
  const actor = user === "system" ? null : user;
  const next = await spawnNextRecord(actor, page.id, rowId, props, settings, before, after);
  if (next) await rowCreatedRules(actor, page, next);
  // The issue sync (modules/issues/issue-sync.ts) pushes the change.
  await queueIssuePush(page.id, rowId);
}
export async function rowCreated(user: Identity | null, page: Page, rowId: string, viaForm = false) {
  await recordWorkflowEvents({ page, rowId, actor: user, event: viaForm ? "form" : "created" });
  await runAutomations({ page, rowId, actor: user, event: viaForm ? "form" : "created" });
  await runInlineWorkflows({ page, rowId, actor: user, event: viaForm ? "form" : "created" });
  await queueIssuePush(page.id, rowId);
}

// A follow-up record (repeating records): rules and workflows as for a new one.
async function rowCreatedRules(actor: Identity | null, page: Page, rowId: string) {
  await recordWorkflowEvents({ page, rowId, actor, event: "created" });
  await runAutomations({ page, rowId, actor, event: "created" });
  await runInlineWorkflows({ page, rowId, actor, event: "created" });
}

/* ---------- Overdue ---------- */

// Fires overdue rules once per record and due date.
export async function processOverdueAutomations() {
  const databases = await databasesWith("overdue");
  let fired = 0;
  const day = today();
  for (const { page_id } of databases) {
    // raw: the whole page (SELECT *) goes to automations of other modules.
    const page = (await one<Page>("SELECT * FROM pages WHERE id=?", page_id))!;
    const settings = await databaseSettings(page_id);
    const fields = JSON.parse((await storedFields(page_id))!.fields) as Field[];
    const rule = doneRule(fields, settings);
    for (const a of settings.automations || []) {
      if (!a.enabled || a.trigger.type !== "overdue") continue;
      const fieldId = a.trigger.field;
      for (const raw of await rowsOf(page_id)) {
        const cells = JSON.parse(raw.cells) as Cells;
        const due = cells[fieldId];
        if (typeof due !== "string" || due.slice(0, 10) >= day || isDone(rule, cells)) continue;
        const key = due.slice(0, 10);
        if (!(await firstRun(a.id, raw.id, key, Date.now()))) continue;
        fired += (await runAutomations({ page, rowId: raw.id, actor: null, event: "overdue", only: a.id }));
      }
    }
  }
  return fired;
}

/* ---------- Scheduled rules ---------- */

// Creates the records of scheduled rules whose time has come, once per
// rule and scheduled time (automation_runs). A rule acts for the person who
// set it up and only while they may still edit the database.
export async function processScheduledAutomations(now = Date.now()) {
  const databases = await databasesWith("schedule");
  let created = 0;
  for (const { page_id } of databases) {
    // raw: the whole page (SELECT *) goes to automations of other modules.
    const page = (await one<Page>("SELECT * FROM pages WHERE id=?", page_id))!;
    const settings = await databaseSettings(page_id);
    for (const a of settings.automations || []) {
      if (!a.enabled || a.trigger.type !== "schedule" || !a.createdBy || !a.since) continue;
      const slot = latestSlot(a.trigger, a.since, now);
      if (!slot) continue;
      // raw: the whole account (SELECT *) acts as the Identity of the rule.
      const member = await one<Identity>("SELECT * FROM users WHERE id=? AND disabled=0", a.createdBy);
      const who = member ? ({ ...member, groups: [], isAdmin: false } as Identity) : null;
      const role = who && await pageRole(who, page);
      if (!who || !role || role === "viewer" || page.locked) continue;
      if (!(await firstRun(a.id, "@schedule", slot.key, now))) continue;
      // The rule's graph, run for its creator (modules/workflows/inline.ts).
      const counter = { n: created, ids: [] as string[] };
      for (const rid of await runScheduledRule(a, page, who, slot, counter)) {
        await runAutomations({ page, rowId: rid, actor: who, event: "created" });
        created++;
      }
      // "Aufgabe erstellen" into a task database (modules/workflows/automation-task.ts):
      // a failure costs only this date, its creator sees why in the inbox.
      if (a.actions.some((x) => x.type === "task")) {
        const fields = JSON.parse((await storedFields(page_id))!.fields) as Field[];
        try {
          created += await inSavepoint(async () => await runTaskActions({ rule: a, page, fields, rowId: null, actor: who, day: slot.date, zone: a.trigger.type === "schedule" ? a.trigger.timeZone : undefined }));
        } catch (error) {
          await reportTaskFailure(page, who.id, error);
        }
      }
    }
  }
  return created;
}

const runtime = globalThis as typeof globalThis & { flowplanAutomationTimer?: ReturnType<typeof setInterval> };
export function startAutomationWorker(onFired: () => void) {
  if (runtime.flowplanAutomationTimer) return;
  const tick = () => leaderDuty("automations", async () => {
    // Cluster mode: the leader only (modules/platform/cluster/leader.ts).
    if (await workersPaused()) return;
    try {
      if (await transactionalOverdue()) onFired();
      if (await transaction(async () => await processScheduledAutomations())) onFired();
    } catch (error) {
      console.error("Automations failed", error);
    }
  });
  runtime.flowplanAutomationTimer = setInterval(tick, 5 * 60_000);
  runtime.flowplanAutomationTimer.unref();
  setTimeout(tick, 20_000).unref();
}
const transactionalOverdue = async () => await transaction(async () => await processOverdueAutomations());
