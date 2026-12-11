import { and, eq, isNotNull, sql } from "drizzle-orm";
import { all, one } from "@/modules/platform/db";
import { orm } from "@/modules/platform/orm";
import { journalSettingsTable } from "@/modules/platform/db-schema/journal-settings";
import { pagesTable } from "@/modules/platform/db-schema/pages";
import type { Page } from "@/modules/shared/types";

// Include the starting page at depth zero and up to 64 parents, including archived and trashed pages.
const ANCESTORS = `WITH RECURSIVE up(id,parent_id,kind,protected_at,space_id,depth) AS (
  SELECT id,parent_id,kind,protected_at,space_id,0 FROM pages WHERE id=?
  UNION ALL SELECT p.id,p.parent_id,p.kind,p.protected_at,p.space_id,up.depth+1
  FROM pages p JOIN up ON p.id=up.parent_id WHERE up.depth<64)`;

type EnclosingLock = { id: string; kind: string; protected_at: string | null; space_id: string };

export function enclosingLocks(pageId: string) {
  return all<EnclosingLock>(
    `${ANCESTORS} SELECT id,kind,protected_at,space_id FROM up WHERE kind='journal' OR protected_at IS NOT NULL ORDER BY depth`,
    pageId,
  );
}

export async function underProtection(pageId: string) {
  return !!(await one(`${ANCESTORS} SELECT 1 FROM up WHERE protected_at IS NOT NULL LIMIT 1`, pageId));
}

export function protectingRoot(pageId: string) {
  return one<{ id: string; space_id: string }>(
    `${ANCESTORS} SELECT id,space_id FROM up WHERE protected_at IS NOT NULL ORDER BY depth LIMIT 1`,
    pageId,
  );
}

// Background jobs and public shares ignore session unlocks. Follow the supplied
// parent chain to its root, stopping at a journal PIN, protected page or cycle.
export async function behindJournalPin(page: Pick<Page, "id" | "parent_id">): Promise<boolean> {
  const j = journalSettingsTable;
  const p = pagesTable;
  const exists = async (q: PromiseLike<unknown[]>) => (await q).length > 0;
  if (
    !(await exists(orm.select({ one: sql`1` }).from(j).where(isNotNull(j.lock_hash)).limit(1))) &&
    !(await exists(orm.select({ one: sql`1` }).from(p).where(isNotNull(p.protected_at)).limit(1)))
  )
    return false;
  const seen = new Set<string>();
  let current: Pick<Page, "id" | "parent_id"> | undefined = page;
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    if (await exists(orm.select({ one: sql`1` }).from(j).where(and(eq(j.page_id, current.id), isNotNull(j.lock_hash))).limit(1))) return true;
    if (await exists(orm.select({ one: sql`1` }).from(p).where(and(eq(p.id, current.id), isNotNull(p.protected_at))).limit(1))) return true;
    current = current.parent_id ? (await orm.select({ id: p.id, parent_id: p.parent_id }).from(p).where(eq(p.id, current.parent_id)).limit(1))[0] : undefined;
  }
  return false;
}
