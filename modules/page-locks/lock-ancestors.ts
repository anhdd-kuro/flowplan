import { all, one } from "@/modules/platform/db";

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
