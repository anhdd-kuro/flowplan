// What changed for a device's offline copy (GET /api/offline/changes): the
// pages this person may read now, and among them the pages and records
// whose content changed since the last refresh. Triggers in modules/platform/db.ts keep
// offline_changes up to date for every write path (documents, records,
// record documents, files, comments, properties). Only ids leave the
// server; the content itself comes from /api/pages/… with its usual checks
// (hidden records, field permissions in modules/record-access/field-access.ts).
import { and, eq, gte } from "drizzle-orm";
import { all } from "@/modules/platform/db";
import { orm } from "@/modules/platform/orm";
import { pagesTable } from "@/modules/platform/db-schema/pages";
import { offlineChangesTable } from "@/modules/platform/db-schema/offline-changes";
import { offlineLogTable } from "./db-schema/offline-log";
import { requireMember, pageRole } from "@/modules/workspaces/permissions";
import { lockedPageIds } from "@/modules/page-locks/page-locks";
import { protectedTreeIds } from "@/modules/page-locks/protected-pages";
import { hiddenRowIds } from "@/modules/record-access/row-access";
import type { Identity, Page } from "@/modules/shared/types";
import { filterAsync } from "@/modules/shared/each-async";

// Writes in flight while the previous answer was built are not missed.
const OVERLAP_MS = 5000;

export type OfflineChanges = {
  // Server time of this answer; the next call passes it as since.
  now: string;
  // True when since was missing or older than the log: fetch everything.
  full: boolean;
  // Every page readable now (outside the trash, no journal behind a PIN).
  pages: string[];
  // Readable pages whose content changed since then.
  changed: string[];
  // Per database page: visible records whose cells or document changed.
  rows: Record<string, string[]>;
  // Readable decks (flashcards) the person studied in the last 14 days:
  // stored whole for studying offline (modules/offline/offline-plan.ts planStudy).
  study: string[];
};
export const OFFLINE_STUDY_DAYS = 14;
async function recentDecks(user: Identity, workspaceId: string, readable: Map<string, Page>, now: number) {
  // Raw: review_log's schema belongs to study (modules/study/db-schema);
  // importing it would add an import edge offline → study.
  const ids = await all<{ page_id: string }>(
    "SELECT DISTINCT page_id FROM review_log WHERE user_id=? AND workspace_id=? AND undone_at IS NULL AND reviewed_at>=?",
    user.id,
    workspaceId,
    now - OFFLINE_STUDY_DAYS * 86_400_000,
  );
  return ids.map((r) => r.page_id).filter((id) => readable.get(id)?.kind === "database").sort();
}

export function parseSince(value: string | null): number | null {
  if (!value) return null;
  const ms = /^\d+$/.test(value) ? Number(value) : Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

export async function readableOfflinePages(user: Identity, workspaceId: string) {
  await requireMember(user, workspaceId);
  // Protected pages (#950) and all below them are never kept offline, not
  // even while unlocked: the copy on the device has no lock.
  const locked = new Set([...(await lockedPageIds(user, workspaceId)), ...(await protectedTreeIds(workspaceId))]);
  // Raw: SELECT * read as a Page.
  return await filterAsync(await all<Page>(
    "SELECT * FROM pages WHERE workspace_id=? AND deleted_at IS NULL ORDER BY position",
    workspaceId,
  // Workflow pages are not offline (docs/specs/workflows.md §3).
  ), async (p) => p.kind !== "workflow" && !locked.has(p.id) && await pageRole(user, p));
}

export async function offlineChanges(
  user: Identity,
  workspaceId: string,
  since: number | null,
  now = Date.now(),
  overlap = OVERLAP_MS,
): Promise<OfflineChanges> {
  const pages = await readableOfflinePages(user, workspaceId);
  const readable = new Map(pages.map((p) => [p.id, p]));
  const ids = [...readable.keys()];
  const started = (await orm.select({ started: offlineLogTable.started }).from(offlineLogTable).where(eq(offlineLogTable.id, 1)).limit(1))[0]?.started ?? 0;
  if (since === null || since < started || since > now + 60_000)
    return { now: new Date(now).toISOString(), full: true, pages: ids, changed: ids, rows: {}, study: await recentDecks(user, workspaceId, readable, now) };
  const entries = await orm
    .select({ page_id: offlineChangesTable.page_id, row_id: offlineChangesTable.row_id })
    .from(offlineChangesTable)
    .innerJoin(pagesTable, eq(pagesTable.id, offlineChangesTable.page_id))
    .where(and(eq(pagesTable.workspace_id, workspaceId), gte(offlineChangesTable.at, since - overlap)));
  const changed = new Set<string>();
  const rowIds = new Map<string, string[]>();
  for (const entry of entries) {
    if (!readable.has(entry.page_id)) continue;
    changed.add(entry.page_id);
    if (!entry.row_id) continue;
    const list = rowIds.get(entry.page_id) || [];
    list.push(entry.row_id);
    rowIds.set(entry.page_id, list);
  }
  const rows: Record<string, string[]> = {};
  for (const [pageId, list] of rowIds) {
    const page = readable.get(pageId)!;
    if (page.kind !== "database") continue;
    // Private records this person may not see stay unnamed.
    const hidden = await hiddenRowIds(user, page);
    const visible = list.filter((rid) => !hidden.has(rid));
    if (visible.length) rows[pageId] = visible;
  }
  return {
    now: new Date(now).toISOString(),
    full: false,
    pages: ids,
    changed: [...changed],
    rows,
    study: await recentDecks(user, workspaceId, readable, now),
  };
}
