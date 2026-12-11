// What a person studied on a calendar day, one line per deck, for "An diesem
// Tag erledigt" (modules/ai/journal-completed-list.ts). Cut verbatim out of
// modules/study/study-stats.ts, which re-exports it, so the completed list
// reads it without a backward edge into study.
import { and, count, eq, gte, isNull, lt, max } from "drizzle-orm";
import { one } from "@/modules/platform/db";
import { orm } from "@/modules/platform/orm";
import { reviewLogTable } from "@/modules/platform/db-schema/review-log";
import { pageRole } from "@/modules/workspaces/permissions";
import type { Identity, Page } from "@/modules/shared/types";

// "An diesem Tag erledigt" (modules/journal/journal-completed.ts): one line per deck
// with the person's own ratings in the calendar day's bounds – never
// another person's, whatever the filter. Only decks the person may read
// now, outside journals behind a PIN.
export async function studiedOn(user: Identity, workspaceId: string, start: number, end: number, locked: Set<string>) {
  const groups = await orm
    .select({ page_id: reviewLogTable.page_id, n: count(), at: max(reviewLogTable.reviewed_at) })
    .from(reviewLogTable)
    .where(
      and(
        eq(reviewLogTable.user_id, user.id),
        eq(reviewLogTable.workspace_id, workspaceId),
        isNull(reviewLogTable.undone_at),
        gte(reviewLogTable.reviewed_at, start),
        lt(reviewLogTable.reviewed_at, end),
      ),
    )
    .groupBy(reviewLogTable.page_id);
  const out: { pageId: string; count: number; at: number; title: string; icon: string }[] = [];
  for (const g of groups) {
    if (locked.has(g.page_id)) continue;
    // Raw SQL: the whole row as `Page` for pageRole(); the generated schema's
    // row type is not `Page` (nullable columns) and lists PostgreSQL's columns.
    const page = await one<Page>("SELECT * FROM pages WHERE id=? AND deleted_at IS NULL", g.page_id);
    if (!page || !(await pageRole(user, page))) continue;
    out.push({ pageId: page.id, count: Number(g.n), at: Number(g.at), title: page.title, icon: page.icon });
  }
  return out;
}
