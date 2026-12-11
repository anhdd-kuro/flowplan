// "Erinnern …" / "Remind me …" (#810): a person's own reminder of a page or
// a record at a date and time they choose – not only the morning of a due
// date. It arrives as a notification of the kind "page_reminder" (inbox,
// push, e-mail and chat apps as the person set that kind up) at that
// minute; "Meine Erinnerungen" in My tasks lists the open ones to change or
// delete.
//
// Private: only its person sees, changes or deletes it; nothing about it
// appears in the activity log, and nobody else is told. Anyone who can read
// the page (and the record) may set one; it is delivered only while they
// still can – otherwise it lapses unseen. A reminder of a page in the trash
// lapses too; one of an archived page (#806) still arrives (archived pages
// stay readable and linkable). Deleting the page for good, leaving the
// workspace or deleting the account removes it (schema 150, modules/platform/db.ts).
//
// The worker (startPageReminderWorker) runs on the cluster's leader only,
// every 20 seconds: everything due by now goes out, so reminders missed
// while the server was down arrive at the next start (catch-up). Each one
// is deleted in the same transaction as its notification is written – a
// second round, or a second server, finds nothing left to send.
//
// #1025: a reminder of a task that is done does not go out. Whether it is
// is decided when it is due (reminderPaused): a reminder whose note is the
// text of a task in the page's (or record's) document belongs to that task
// – done when every task with that text is closed; otherwise a reminder of
// a record is the record's – done by the database's done rule (status or
// checkbox). A due reminder of a done task is kept with `paused_at` set
// and looked at again in later rounds; once the task is open again it goes
// out (late, as a missed one would). "Meine Erinnerungen" and the bells
// show it as paused. When a recurring task is ticked off, its reminders
// move on to the next one (shiftTaskReminders, moveRecordReminders).
import { z } from "zod";
import { and, asc, count, eq, isNotNull, isNull, lte, sql, type SQL } from "drizzle-orm";
import { id, one, transaction } from "@/modules/platform/db";
import { changes, orm } from "@/modules/platform/orm";
import { databasesTable } from "@/modules/platform/db-schema/databases";
import { docTasksTable } from "@/modules/platform/db-schema/doc-tasks";
import { notificationsTable } from "@/modules/platform/db-schema/notifications";
import { pagesTable } from "@/modules/platform/db-schema/pages";
import { rowsTable } from "@/modules/platform/db-schema/rows";
import { pageRemindersTable } from "./db-schema/page-reminders";
import { HttpError } from "@/modules/platform/http-error";
import { pageRole, requirePage } from "@/modules/workspaces/permissions";
import { requireRow } from "@/modules/record-access/require-row";
import { mayHear } from "@/modules/document-model/comment-recipients";
import { cellText } from "@/modules/shared/cell-text";
import { isEncryptedPage } from "@/modules/auth/e2ee-server";
import { Temporal, validZone } from "@/modules/shared/date-values";
import { doneRule, isDone, settingsSchema, type DatabaseSettings } from "@/modules/database-model/database-settings-schema";
import { leaderDuty } from "@/modules/platform/cluster/leader";
import { workersPaused } from "@/modules/instance/instance-read-only";
import { notificationFields } from "@/modules/platform/notification-fields";
import type { Field, Identity, Page } from "@/modules/shared/types";

export const MAX_PAGE_REMINDERS = 500;
export const PAGE_REMINDER_NOTE_MAX = 300;
const MINUTE = 60_000;
// At most ten years ahead.
const LATEST = 10 * 366 * 86_400_000;

export type PageReminder = {
  id: string;
  pageId: string;
  rowId: string | null;
  workspaceId: string;
  // The minute it is due (ISO, UTC) and the zone it was set in.
  at: string;
  timeZone: string;
  note: string;
  title: string;
  icon: string;
  // Its task is done (#1025): it waits and does not go out.
  paused?: boolean;
};
type Stored = {
  id: string;
  user_id: string;
  workspace_id: string;
  page_id: string;
  row_id: string | null;
  at: number;
  time_zone: string;
  note: string;
  created_at: number;
  paused_at?: number | null;
};
const pr = pageRemindersTable;
// Every column of Stored (the reminders stay inside this file).
const STORED = { id: pr.id, user_id: pr.user_id, workspace_id: pr.workspace_id, page_id: pr.page_id, row_id: pr.row_id, at: pr.at, time_zone: pr.time_zone, note: pr.note, created_at: pr.created_at, paused_at: pr.paused_at };

export const pageReminderInput = z.object({
  // Given: that reminder of the person changes (its time and note).
  id: z.uuid().optional(),
  pageId: z.uuid(),
  rowId: z.uuid().nullable().optional(),
  // The moment (ISO 8601 with offset, or epoch milliseconds); seconds are dropped.
  at: z.union([z.iso.datetime({ offset: true }), z.number().int().positive()]),
  // The person's time zone (IANA), for showing it again; default UTC.
  timeZone: z.string().max(100).optional(),
  note: z.string().trim().max(PAGE_REMINDER_NOTE_MAX).optional(),
});

// The title of the page, or of the record for a record's reminder.
async function titleOf(page: Page, rowId: string | null) {
  if (!rowId) return page.title || "";
  const [row] = await orm.select({ cells: rowsTable.cells }).from(rowsTable).where(and(eq(rowsTable.id, rowId), eq(rowsTable.page_id, page.id))).limit(1);
  const fields = JSON.parse((await orm.select({ fields: databasesTable.fields }).from(databasesTable).where(eq(databasesTable.page_id, page.id)).limit(1))[0]?.fields || "[]") as Field[];
  const cells = row ? (JSON.parse(row.cells || "{}") as Record<string, unknown>) : {};
  return (fields[0] && cellText(cells[fields[0].id]).slice(0, 200)) || "";
}
function shape(r: Stored, title: string, icon: string, paused = false): PageReminder {
  return {
    ...(paused ? { paused: true } : {}),
    id: r.id,
    pageId: r.page_id,
    rowId: r.row_id || null,
    workspaceId: r.workspace_id,
    at: new Date(Number(r.at)).toISOString(),
    timeZone: r.time_zone,
    note: r.note,
    title,
    icon,
  };
}

// Command "pageReminder.set": a new reminder, or (with `id`) one of the
// person's own changed.
export async function setPageReminder(user: Identity, input: unknown, now = Date.now()) {
  const b = pageReminderInput.parse(input);
  const page = await requirePage(user, b.pageId);
  const rowId = b.rowId || null;
  if (rowId) await requireRow(user, page.id, rowId);
  if (b.timeZone && !validZone(b.timeZone)) throw new HttpError(400, "Ungültige Zeitzone.");
  const zone = b.timeZone || "UTC";
  const at = Math.floor((typeof b.at === "number" ? b.at : Date.parse(b.at)) / MINUTE) * MINUTE;
  // The current minute still counts (it goes out with the next round).
  if (at < Math.floor(now / MINUTE) * MINUTE) throw new HttpError(400, "Der Zeitpunkt liegt in der Vergangenheit.");
  if (at > now + LATEST) throw new HttpError(400, "Der Zeitpunkt liegt zu weit in der Zukunft.");
  const note = b.note || "";
  // Nothing of an end-to-end encrypted page is kept in plain text.
  if (note && (await isEncryptedPage(page))) throw new HttpError(409, "Eine Notiz ist bei verschlüsselten Seiten nicht möglich.");
  let stored: Stored;
  if (b.id) {
    const [own] = await orm.select(STORED).from(pr).where(and(eq(pr.id, b.id), eq(pr.user_id, user.id))).limit(1);
    if (!own) throw new HttpError(404, "Erinnerung nicht gefunden.");
    if (own.page_id !== page.id || (own.row_id || null) !== rowId) throw new HttpError(400, "Die Erinnerung gehört zu einer anderen Seite.");
    // Changed: looked at afresh when it is due (#1025).
    await orm.update(pr).set({ at, time_zone: zone, note, paused_at: null }).where(and(eq(pr.id, own.id), eq(pr.user_id, user.id)));
    stored = { ...own, at, time_zone: zone, note, paused_at: null };
  } else {
    const stock = Number((await orm.select({ n: count() }).from(pr).where(eq(pr.user_id, user.id)))[0]?.n || 0);
    if (stock >= MAX_PAGE_REMINDERS) throw new HttpError(400, "Du hast schon zu viele offene Erinnerungen.");
    stored = { id: id(), user_id: user.id, workspace_id: page.workspace_id, page_id: page.id, row_id: rowId, at, time_zone: zone, note, created_at: now };
    await orm.insert(pr).values(stored);
  }
  return { reminder: shape(stored, await titleOf(page, rowId), page.icon || "") };
}

// Command "pageReminder.delete": only the person's own.
export async function deletePageReminder(user: Identity, input: unknown) {
  const b = z.object({ id: z.uuid() }).parse(input);
  const removed = await changes(orm.delete(pr).where(and(eq(pr.id, b.id), eq(pr.user_id, user.id))));
  if (!removed) throw new HttpError(404, "Erinnerung nicht gefunden.");
  return { ok: true };
}

// Command "pageReminder.list": the person's open reminders, soonest first –
// all of them, or those of one workspace, page or record. Pages they can no
// longer read are left out (their reminders lapse when due).
export async function listPageReminders(user: Identity, input: unknown) {
  const b = z
    .object({ workspaceId: z.uuid().optional(), pageId: z.uuid().optional(), rowId: z.uuid().nullable().optional() })
    .parse(input ?? {});
  const p = pagesTable;
  const where: (SQL | undefined)[] = [eq(pr.user_id, user.id), isNull(p.deleted_at)];
  if (b.workspaceId) where.push(eq(pr.workspace_id, b.workspaceId));
  if (b.pageId) where.push(eq(pr.page_id, b.pageId));
  if (b.rowId !== undefined) where.push(sql`${pr.row_id} is not distinct from ${b.rowId}`);
  const rows = (await orm
    .select({ ...STORED, title: p.title, icon: p.icon })
    .from(pr)
    .innerJoin(p, eq(p.id, pr.page_id))
    .where(and(...where))
    .orderBy(asc(pr.at), asc(pr.created_at))
    .limit(MAX_PAGE_REMINDERS)) as (Stored & { title: string; icon: string })[];
  const readable = new Map<string, Page | null>();
  const done = doneCache();
  const reminders: PageReminder[] = [];
  for (const r of rows) {
    if (!readable.has(r.page_id)) {
      // The whole page row goes to pageRole and mayHear: raw, so no column is left out.
      const page = await one<Page>("SELECT * FROM pages WHERE id=?", r.page_id);
      readable.set(r.page_id, page && (await pageRole(user, page)) ? page : null);
    }
    const page = readable.get(r.page_id);
    if (!page || (r.row_id && !(await mayHear(user.id, page, r.row_id)))) continue;
    reminders.push(shape(r, await titleOf(page, r.row_id || null), r.icon || "", await reminderPaused(r, done)));
  }
  return { reminders };
}

// What reminderPaused reads, kept for one round or list: the tasks of a
// document and the done rule of a database.
function doneCache() {
  return {
    tasks: new Map<string, { text: string; checked: number }[]>(),
    rules: new Map<string, ReturnType<typeof doneRule>>(),
  };
}
type DoneCache = ReturnType<typeof doneCache>;
// A task's text as a reminder's note holds it (modules/tasks/task-reminder-parse.ts).
const asNote = (text: string) => text.slice(0, PAGE_REMINDER_NOTE_MAX).trim();

// Is the task this reminder belongs to done (#1025)? A task in the page's or
// the record's document with the note as its text: done when every task
// with that text is closed (done or cancelled). Otherwise, for a record:
// done by its database's done rule. A page without such a task: never.
export async function reminderPaused(reminder: Pick<Stored, "page_id" | "row_id" | "note">, cache: DoneCache = doneCache()) {
  const rowId = reminder.row_id || null;
  const note = reminder.note.trim();
  if (note) {
    const key = `${reminder.page_id}\u0000${rowId || ""}`;
    if (!cache.tasks.has(key)) {
      const d = docTasksTable;
      cache.tasks.set(key, await orm.select({ text: d.text, checked: d.checked }).from(d).where(and(eq(d.page_id, reminder.page_id), eq(d.row_id, rowId || ""))));
    }
    const tasks = cache.tasks.get(key)!.filter((t) => asNote(t.text) === note);
    if (tasks.length) return tasks.every((t) => Number(t.checked) === 1);
  }
  if (!rowId) return false;
  if (!cache.rules.has(reminder.page_id)) {
    const [db] = await orm.select({ fields: databasesTable.fields, settings: databasesTable.settings }).from(databasesTable).where(eq(databasesTable.page_id, reminder.page_id)).limit(1);
    let settings: DatabaseSettings = {};
    try {
      settings = settingsSchema.parse(JSON.parse(db?.settings || "{}"));
    } catch {}
    cache.rules.set(reminder.page_id, db ? doneRule(JSON.parse(db.fields || "[]") as Field[], settings) : null);
  }
  const rule = cache.rules.get(reminder.page_id);
  if (!rule) return false;
  const [row] = await orm.select({ cells: rowsTable.cells }).from(rowsTable).where(and(eq(rowsTable.id, rowId), eq(rowsTable.page_id, reminder.page_id))).limit(1);
  return !!row && isDone(rule, JSON.parse(row.cells || "{}") as Record<string, unknown>);
}

// Moves a moment by whole days in a zone (09:00 stays 09:00 across a clock change).
function shiftDays(at: number, days: number, zone: string) {
  return Temporal.Instant.fromEpochMilliseconds(at)
    .toZonedDateTimeISO(validZone(zone) ? zone : "UTC")
    .add({ days }).epochMilliseconds;
}

// A recurring task in a document ticked off (#1025, #810): its next one has
// the same text, so the reminders with that text as their note move on by
// as many days as its due date did – the next one's reminder.
export async function shiftTaskReminders(pageId: string, rowId: string | null, text: string, days: number) {
  const note = asNote(text);
  if (!days || !note) return 0;
  const reminders = await orm.select(STORED).from(pr).where(and(eq(pr.page_id, pageId), sql`${pr.row_id} is not distinct from ${rowId}`));
  let moved = 0;
  for (const r of reminders) {
    if (r.note.trim() !== note) continue;
    await orm.update(pr).set({ at: shiftDays(Number(r.at), days, r.time_zone), paused_at: null }).where(eq(pr.id, r.id));
    moved++;
  }
  return moved;
}

// A repeating record done and its successor made (modules/database-model/repeat-records.ts):
// the reminders of the record go with the rule to the successor, moved by
// as many days as its date (#1025).
export async function moveRecordReminders(pageId: string, fromRowId: string, toRowId: string, days: number) {
  const reminders = await orm.select(STORED).from(pr).where(and(eq(pr.page_id, pageId), eq(pr.row_id, fromRowId)));
  for (const r of reminders)
    await orm.update(pr).set({ row_id: toRowId, at: days ? shiftDays(Number(r.at), days, r.time_zone) : Number(r.at), paused_at: null }).where(eq(pr.id, r.id));
  return reminders.length;
}

// Paused reminders whose task is open again: no longer paused, so they go
// out with this round (#1025). A batch per round, the longest unchecked
// first; those still paused wait for their next turn.
const PAUSED_BATCH = 200;
async function resumePageReminders(now: number, cache: DoneCache) {
  const paused = await orm.select(STORED).from(pr).where(isNotNull(pr.paused_at)).orderBy(asc(pr.paused_at), asc(pr.id)).limit(PAUSED_BATCH);
  for (const reminder of paused)
    await orm.update(pr).set({ paused_at: (await reminderPaused(reminder, cache)) ? now : null }).where(eq(pr.id, reminder.id));
}

// Sends what is due by `now`; returns how many notifications went out.
export async function processPageReminders(now = Date.now()) {
  const cache = doneCache();
  await resumePageReminders(now, cache);
  const due = await orm.select(STORED).from(pr).where(and(lte(pr.at, now), isNull(pr.paused_at))).orderBy(asc(pr.at)).limit(500);
  let fired = 0;
  for (const reminder of due) {
    // The whole page row goes to mayHear: raw, so no column is left out.
    const page = await one<Page>("SELECT * FROM pages WHERE id=?", reminder.page_id);
    const rowId = reminder.row_id || null;
    // Still readable for the person (an active account, the page and the
    // record), and the page not in the trash: else it lapses unseen.
    const deliver =
      !!page && !page.deleted_at && (!rowId || (await orm.select({ one: sql`1` }).from(rowsTable).where(and(eq(rowsTable.id, rowId), eq(rowsTable.page_id, page.id))).limit(1)).length > 0) && (await mayHear(reminder.user_id, page, rowId));
    // Its task is done (#1025): kept, but not sent – checked when it is
    // due, so a task ticked off after the reminder was set counts too.
    if (deliver && (await reminderPaused(reminder, cache))) {
      await orm.update(pr).set({ paused_at: now }).where(eq(pr.id, reminder.id));
      continue;
    }
    const title = page && deliver ? await titleOf(page, rowId) : "";
    await transaction(async () => {
      // Gone already: another round or server sent it.
      if (!(await changes(orm.delete(pr).where(eq(pr.id, reminder.id)))) || !deliver) return;
      const [actor_id, subtype, severity, params, excerpt] = notificationFields({ subtype: "page_reminder", params: { page: title, ...(reminder.note ? { note: reminder.note } : {}) } });
      await orm.insert(notificationsTable).values({
        id: id(),
        user_id: reminder.user_id,
        body: `Erinnerung: „${title || "Ohne Titel"}“${reminder.note ? ` – ${reminder.note}` : ""}`,
        page_id: reminder.page_id,
        row_id: rowId,
        kind: "page_reminder",
        actor_id,
        subtype,
        severity,
        params,
        excerpt,
      });
      fired++;
    });
  }
  return fired;
}

const runtime = globalThis as typeof globalThis & { flowplanPageReminderTimer?: ReturnType<typeof setInterval>; flowplanPageReminderRound?: boolean };
// One round; left out while the previous one still runs.
export async function pageReminderRound(onFired: () => void = () => {}, now = Date.now()) {
  if (runtime.flowplanPageReminderRound) return false;
  runtime.flowplanPageReminderRound = true;
  try {
    if (await workersPaused()) return true;
    if (await processPageReminders(now)) onFired();
    // The chat's messages sent later and its reminders (#951, modules/chat/chat-extras.ts).
    if (await (await import("@/modules/chat/chat-extras")).chatDueRound(now)) onFired();
    // Scheduled meetings (#953): reminders, minutes pages of a series.
    if (await (await import("@/modules/scheduling/reminders")).schedulingDueRound(now)) onFired();
  } catch (error) {
    console.error("Page reminders failed", error);
  } finally {
    runtime.flowplanPageReminderRound = false;
  }
  return true;
}
export async function startPageReminderWorker(onFired: () => void) {
  if (runtime.flowplanPageReminderTimer) return;
  // Cluster mode: the leader only (modules/platform/cluster/leader.ts).
  const tick = () => leaderDuty("page-reminders", () => pageReminderRound(onFired));
  runtime.flowplanPageReminderTimer = setInterval(tick, 20_000);
  runtime.flowplanPageReminderTimer.unref();
  await tick();
}
