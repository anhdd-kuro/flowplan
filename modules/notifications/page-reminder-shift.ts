import { and, eq, sql } from "drizzle-orm";
import { orm } from "@/modules/platform/orm";
import { pageRemindersTable } from "./db-schema/page-reminders";
import { Temporal, validZone } from "@/modules/shared/date-values";

export const PAGE_REMINDER_NOTE_MAX = 300;
const pr = pageRemindersTable;
// Every column of Stored (the reminders stay inside this file).
export const STORED = { id: pr.id, user_id: pr.user_id, workspace_id: pr.workspace_id, page_id: pr.page_id, row_id: pr.row_id, at: pr.at, time_zone: pr.time_zone, note: pr.note, created_at: pr.created_at, paused_at: pr.paused_at };

// A task's text as a reminder's note holds it (modules/tasks/task-reminder-parse.ts).
export const asNote = (text: string) => text.slice(0, PAGE_REMINDER_NOTE_MAX).trim();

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
