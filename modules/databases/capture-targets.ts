// The databases a person may add records to, and their capture target of a
// workspace. Cut verbatim out of modules/capture/capture.ts, which imports
// these back (the databases module turns pages into records and offers these
// databases as targets, and sits below capture). Whether a page may take a
// record (`writable`) is in modules/record-access/page-writable.ts.
import { and, eq, isNull } from "drizzle-orm";
import { all } from "@/modules/platform/db";
import { orm } from "@/modules/platform/orm";
import { captureTargetsTable } from "@/modules/platform/db-schema/capture-targets";
import { spacesTable } from "@/modules/platform/db-schema/spaces";
import { requireMember } from "@/modules/workspaces/permissions";
import { lockedPageIds } from "@/modules/page-locks/page-locks";
import { writable } from "@/modules/record-access/page-writable";
import type { Identity, Page } from "@/modules/shared/types";
import { filterAsync } from "@/modules/shared/each-async";

// Databases of the workspace this person may add records to.
export async function captureTargets(user: Identity, workspaceId: string) {
  await requireMember(user, workspaceId);
  const locked = await lockedPageIds(user, workspaceId);
  const spaces = new Map(
    (await orm
      .select({ id: spacesTable.id, name: spacesTable.name })
      .from(spacesTable)
      .where(and(eq(spacesTable.workspace_id, workspaceId), isNull(spacesTable.deleted_at)))).map((s) => [s.id, s.name]),
  );
  // Raw: the whole row, read as a Page.
  const databases = (await filterAsync(await all<Page>(
    "SELECT * FROM pages WHERE workspace_id=? AND kind='database' AND deleted_at IS NULL AND synced=0 ORDER BY lower(title)",
    workspaceId,
  ), async (page) => spaces.has(page.space_id) && !locked.has(page.id) && await writable(user, page)))
    .map((page) => ({ id: page.id, title: page.title, icon: page.icon, space: spaces.get(page.space_id) || "" }));
  const chosen = (await targetOf(user.id, workspaceId))?.page_id;
  return { databases, default: databases.some((d) => d.id === chosen) ? chosen! : null };
}

// The person's capture target of a workspace.
export const targetWhere = (userId: string, workspaceId: string) => and(eq(captureTargetsTable.user_id, userId), eq(captureTargetsTable.workspace_id, workspaceId));
async function targetOf(userId: string, workspaceId: string) {
  const [target] = await orm.select({ page_id: captureTargetsTable.page_id }).from(captureTargetsTable).where(targetWhere(userId, workspaceId)).limit(1);
  return target;
}
