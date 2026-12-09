// The inbox's notifications: the newest ones with the bootstrap, older
// ones page by page (GET /api/notifications/inbox?before=<id>), the number
// of unread ones for the badges, and the command for several at once.
import { z } from "zod";
import { and, count, desc, eq, inArray, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import { nowText } from "@/modules/platform/db";
import { changes, orm } from "@/modules/platform/orm";
import { notificationsTable } from "@/modules/platform/db-schema/notifications";
import { HttpError } from "@/modules/platform/http-error";
import { LOCKED_NOTICE, lockedNotification } from "@/modules/page-locks/page-locks";
import { mapAsync } from "@/modules/shared/each-async";
import type { Bootstrap, Identity } from "@/modules/shared/types";

type InboxRow = Bootstrap["notifications"][number];
// The bootstrap's first page; GET …/inbox pages after it.
export const INBOX_FIRST = 100;
export const INBOX_PAGE = 50;
const n = notificationsTable;
const COLUMNS = {
  id: n.id,
  body: n.body,
  markup: n.markup,
  page_id: n.page_id,
  row_id: n.row_id,
  thread_id: n.thread_id,
  link: n.link,
  kind: n.kind,
  read_at: n.read_at,
  created_at: n.created_at,
  actor_id: n.actor_id,
  subtype: n.subtype,
  severity: n.severity,
  params: n.params,
  excerpt: n.excerpt,
};

// Newest first; `before`: the id of the last one the client has.
export async function inboxNotifications(user: Identity, { before, limit = INBOX_FIRST }: { before?: string | null; limit?: number } = {}) {
  let after: SQL | undefined;
  if (before) {
    const [cursor] = await orm
      .select({ created_at: n.created_at, seq: n.seq })
      .from(n)
      .where(and(eq(n.id, before), eq(n.user_id, user.id)))
      .limit(1);
    // Removed meanwhile: start again from the newest.
    if (cursor) after = or(lt(n.created_at, cursor.created_at!), and(eq(n.created_at, cursor.created_at!), lt(n.seq, cursor.seq!)));
  }
  const rows = (await orm
    .select(COLUMNS)
    .from(n)
    .where(and(eq(n.user_id, user.id), isNull(n.push_only), after))
    .orderBy(desc(n.created_at), desc(n.seq))
    .limit(limit + 1)) as (InboxRow & { kind: string | null })[];
  const locked = await lockedNotification();
  const notifications = await mapAsync(rows.slice(0, limit), async (n) =>
    // Behind a journal PIN not entered: only that the journal is locked –
    // no text, values or excerpt.
    (await locked(n, user.id))
      ? { ...n, body: LOCKED_NOTICE, markup: null, subtype: null, severity: null, params: null, excerpt: null }
      : n,
  );
  return { notifications, more: rows.length > limit };
}

export async function unreadNotifications(userId: string) {
  const [row] = await orm
    .select({ n: count() })
    .from(n)
    .where(and(eq(n.user_id, userId), isNull(n.read_at), isNull(n.push_only)));
  return Number(row?.n || 0);
}

// notification.bulk: read, unread or remove several of your own at once.
export const notificationBulkSchema = z.object({
  notificationIds: z.array(z.string().min(1).max(100)).min(1).max(500),
  op: z.enum(["read", "unread", "delete"]),
});
export async function notificationBulk(user: Identity, input: unknown) {
  const { notificationIds, op } = notificationBulkSchema.parse(input);
  const ids = [...new Set(notificationIds)];
  const mine = and(eq(n.user_id, user.id), inArray(n.id, ids));
  const changed =
    op === "delete"
      ? await changes(orm.delete(n).where(mine))
      : await changes(
          // Read stays read since then; unread clears it.
          orm
            .update(n)
            .set({ read_at: op === "read" ? sql`coalesce(${n.read_at}, ${nowText()})` : null })
            .where(mine),
        );
  if (!Number(changed)) throw new HttpError(404, "Benachrichtigung nicht gefunden.");
  return { changed: Number(changed) };
}
