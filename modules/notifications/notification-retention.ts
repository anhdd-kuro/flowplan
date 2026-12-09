// Notifications do not pile up forever: the inbox shows a person's newest
// 100, push and e-mail are done within days. Run by the retention worker
// (modules/documents/version-history.ts) every six hours:
//   - read notifications go after 90 days,
//   - unread ones after a year,
//   - and beyond a person's newest 1,000 the rest go at once.
// Their push and chat app deliveries go with them (ON DELETE CASCADE).
import { and, desc, gt, inArray, isNotNull, lt, sql } from "drizzle-orm";
import { transaction, daysAgoText } from "@/modules/platform/db";
import { changes, orm } from "@/modules/platform/orm";
import { notificationsTable } from "@/modules/platform/db-schema/notifications";

export const NOTIFICATION_RETENTION = { readDays: 90, unreadDays: 365, perPerson: 1000 };

export async function pruneNotifications(limits = NOTIFICATION_RETENTION) {
  const n = notificationsTable;
  return await transaction(async () => {
    let removed = 0;
    removed += await changes(orm.delete(n).where(and(isNotNull(n.read_at), lt(n.created_at, daysAgoText(limits.readDays)))));
    removed += await changes(orm.delete(n).where(lt(n.created_at, daysAgoText(limits.unreadDays))));
    const ranked = orm
      .select({ id: n.id, n: sql<number>`row_number() over (partition by ${n.user_id} order by ${desc(n.created_at)}, ${desc(n.seq)})`.as("n") })
      .from(n)
      .as("ranked");
    removed += await changes(orm.delete(n).where(inArray(n.id, orm.select({ id: ranked.id }).from(ranked).where(gt(ranked.n, limits.perPerson)))));
    return removed;
  });
}
