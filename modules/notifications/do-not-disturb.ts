// Do not disturb and quiet hours (table user_status, schema 172): whether a
// person is not to be disturbed right now. Cut out of modules/chat/chat-presence.ts,
// which re-exports it: push notifications (modules/notifications/push.ts,
// notification-feed.ts) and the ringing of calls (modules/calls/store.ts)
// read it, and neither may import the chat above them.
import { inArray, eq } from "drizzle-orm";
import { orm } from "@/modules/platform/orm";
import { userStatusTable } from "@/modules/platform/db-schema/user-status";

// Minutes after midnight of `now` in `timeZone` (UTC when unknown).
export function localMinutes(now: number, timeZone: string | null | undefined) {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", { timeZone: timeZone || "UTC", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(now));
    const hour = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
    const minute = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
    return (hour % 24) * 60 + minute;
  } catch {
    const d = new Date(now);
    return d.getUTCHours() * 60 + d.getUTCMinutes();
  }
}
// Whether `now` lies in the quiet hours from–to (minutes; across midnight
// when from > to; from = to: none).
export function inQuietHours(from: number | null, to: number | null, timeZone: string | null, now: number) {
  if (from === null || to === null || from === to) return false;
  const m = localMinutes(now, timeZone);
  return from < to ? m >= from && m < to : m >= from || m < to;
}
export type StatusRow = { user_id: string; emoji: string | null; text: string | null; expires_at: number | null; dnd_until: number | null; quiet_from: number | null; quiet_to: number | null; time_zone: string | null; updated_at: number };
export const statusOf = async (userId: string): Promise<StatusRow | undefined> => (await orm.select().from(userStatusTable).where(eq(userStatusTable.user_id, userId)).limit(1))[0];
export const statusesOf = async (userIds: string[]): Promise<StatusRow[]> => await orm.select().from(userStatusTable).where(inArray(userStatusTable.user_id, userIds));
// Do not disturb right now: by hand or by the quiet hours. Pure.
export const silencedBy = (row: Pick<StatusRow, "dnd_until" | "quiet_from" | "quiet_to" | "time_zone"> | undefined, now: number) =>
  !!row && ((row.dnd_until !== null && Number(row.dnd_until) > now) || inQuietHours(row.quiet_from === null ? null : Number(row.quiet_from), row.quiet_to === null ? null : Number(row.quiet_to), row.time_zone, now));
export async function silencedNow(userId: string, now = Date.now()) {
  return silencedBy(await statusOf(userId), now);
}
// Of these people, those not to be disturbed now.
export async function silencedPeople(userIds: string[], now = Date.now()) {
  if (!userIds.length) return new Set<string>();
  const rows = await statusesOf(userIds);
  return new Set(rows.filter((r) => silencedBy(r, now)).map((r) => r.user_id));
}
