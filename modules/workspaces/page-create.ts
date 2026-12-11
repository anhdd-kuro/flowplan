// Creating a page (and a new database's setup in the request's
// language): moved verbatim out of modules/workspaces/seed.ts, which
// re-exports these, so modules/documents/page-tree.ts and
// modules/workflows/store.ts can create pages without loading the
// workspace seeding (welcome page, examples, starter content) that
// builds on them.
import { createWorkflowRecord } from "@/modules/workflows/workflow-record";
import { createNotebook } from "@/modules/notebooks/notebook";
import { and, eq, max, sql } from "drizzle-orm";
import { id } from "@/modules/platform/db";
import { orm } from "@/modules/platform/orm";
import { aiBlocksTable } from "@/modules/platform/db-schema/ai-blocks";
import { dashboardsTable } from "@/modules/platform/db-schema/dashboards";
import { databasesTable } from "@/modules/platform/db-schema/databases";
import { documentsTable } from "@/modules/platform/db-schema/documents";
import { pagesTable } from "@/modules/platform/db-schema/pages";
import { ct } from "@/modules/platform/content-locale";
import { databaseKinds, databaseSetup as setupDatabase, defaultFields as setupDefaultFields, defaultViews as setupDefaultViews, flashcardsSetup as setupFlashcards, type DatabaseKind } from "@/modules/database-model/database-setup";
import { pageKindIcon } from "@/modules/shared/page-kind-icon";

// A new database starts as a task list, in the language of the request
// (modules/database-model/database-setup.ts, shared with databases made offline).
export const defaultFields = () => setupDefaultFields(ct);
export const defaultViews = () => setupDefaultViews(ct);
export { databaseKinds, type DatabaseKind };
export const flashcardsSetup = () => setupFlashcards(ct);
export const databaseSetup = (kind: DatabaseKind) => setupDatabase(kind, ct);
export async function createPage(
  workspace: string,
  space: string,
  user: string,
  title: string,
  kind = "document",
  parent: string | null = null,
  databaseKind: DatabaseKind = "tasks",
  // A journal day written into before it existed keeps its draft id.
  pid: string = id(),
  // An import (modules/import-export/importers/write.ts, #594) places its pages itself and
  // sets their icons in the same statement.
  place: { position?: number; icon?: string } = {},
) {
  // At the end of its siblings: the time, but never level with a page made
  // in the same millisecond (two would then sit in either order).
  const last =
    place.position === undefined
      ? (
          await orm
            .select({ position: max(pagesTable.position) })
            .from(pagesTable)
            .where(and(eq(pagesTable.space_id, space), sql`${pagesTable.parent_id} is not distinct from ${parent}`))
        )[0]
      : null;
  await orm.insert(pagesTable).values({
    id: pid,
    workspace_id: workspace,
    space_id: space,
    parent_id: parent,
    title,
    kind,
    created_by: user,
    position: place.position ?? Math.max(Date.now(), Math.floor(Number(last?.position ?? 0)) + 1),
    icon: place.icon || pageKindIcon(kind),
  });
  if (kind === "database") {
    const setup = databaseSetup(databaseKind);
    await orm.insert(databasesTable).values({ page_id: pid, fields: JSON.stringify(setup.fields), views: JSON.stringify(setup.views) });
    if (setup.recordLayout)
      await orm.update(databasesTable).set({ record_layout: JSON.stringify(setup.recordLayout) }).where(eq(databasesTable.page_id, pid));
    if (setup.settings) await orm.update(databasesTable).set({ settings: JSON.stringify(setup.settings) }).where(eq(databasesTable.page_id, pid));
    // Contacts are personal data: closed to the AI until a manager of the
    // page opens it ("Für KI gesperrt", modules/ai/access.ts).
    if (databaseKind === "contacts")
      await orm
        .insert(aiBlocksTable)
        .values({ target_id: pid, kind: "page", workspace_id: workspace, created_by: user, created_at: Date.now() })
        .onConflictDoNothing({ target: aiBlocksTable.target_id });
  }
  else await orm.insert(documentsTable).values({ page_id: pid });
  if (kind === "dashboard") await orm.insert(dashboardsTable).values({ page_id: pid });
  // Notebooks start with one sheet of the default paper (modules/notebooks/notebook.ts).
  if (kind === "notebook") await createNotebook(pid);
  // Workflows (#168): the workflow row and an empty draft (modules/workflows/store.ts).
  if (kind === "workflow") await createWorkflowRecord(pid, workspace, user);
  return pid;
}
