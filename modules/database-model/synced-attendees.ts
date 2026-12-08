// Who attends the calendar events behind a record: the two-way calendar
// sync (modules/calendar/calendar-sync.ts) keeps them with each synced item,
// meeting notes (modules/meetings/meeting-notes.ts) list them.
import { all } from "@/modules/platform/db";

export type Attendee = { email: string; name: string };
// Attendees of the calendar events behind a record (meeting notes).
export async function syncedAttendees(rowId: string): Promise<Attendee[]> {
  const seen = new Map<string, Attendee>();
  for (const item of await all<{ attendees: string }>("SELECT attendees FROM calendar_sync_items WHERE row_id=?", rowId))
    try {
      for (const a of JSON.parse(item.attendees) as Attendee[]) if (a.email && !seen.has(a.email)) seen.set(a.email, a);
    } catch {}
  return [...seen.values()];
}
