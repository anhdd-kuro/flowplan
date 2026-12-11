import { eq } from "drizzle-orm";
import { orm } from "@/modules/platform/orm";
import { pagesTable } from "@/modules/platform/db-schema/pages";
import { rowsTable } from "@/modules/platform/db-schema/rows";
import { databasesTable } from "@/modules/platform/db-schema/databases";
import type { Field, Identity } from "@/modules/shared/types";
import { noteGettingStarted } from "./getting-started";

// A database counts as a task list when its records can be done: a
// checkbox, or a choice named like a status.
const taskLike = (fields: Field[]) =>
  fields.some((f) => f.type === "checkbox" || (f.type === "select" && /status|zustand|state/i.test(f.name)));

// After a command (modules/api/api.ts): what it means for the checklist. Cheap:
// only for the few actions below, one lookup each.
export async function gettingStartedAfterCommand(user: Identity, action: string, b: Record<string, unknown>, result: unknown) {
  if (user.demo || user.apiScope) return;
  const created = (result as { id?: unknown; rowId?: unknown } | null) ?? {};
  switch (action) {
    case "page.create": {
      if (typeof created.id !== "string") return;
      const [page] = await orm.select({ workspace_id: pagesTable.workspace_id, kind: pagesTable.kind }).from(pagesTable).where(eq(pagesTable.id, created.id)).limit(1);
      if (page?.kind === "document") await noteGettingStarted(user.id, page.workspace_id as string, "page");
      return;
    }
    case "row.create":
    case "capture.record": {
      const rowId = action === "row.create" ? created.id : created.rowId;
      if (typeof rowId !== "string") return;
      const [db] = await orm
        .select({ workspace_id: pagesTable.workspace_id, fields: databasesTable.fields })
        .from(rowsTable)
        .innerJoin(pagesTable, eq(pagesTable.id, rowsTable.page_id))
        .innerJoin(databasesTable, eq(databasesTable.page_id, rowsTable.page_id))
        .where(eq(rowsTable.id, rowId))
        .limit(1);
      if (db && taskLike(JSON.parse(db.fields) as Field[])) await noteGettingStarted(user.id, db.workspace_id as string, "task");
      return;
    }
    case "task.add":
      if (typeof b.workspaceId === "string") await noteGettingStarted(user.id, b.workspaceId, "task");
      return;
    case "member.invite":
      if (typeof b.workspaceId === "string") await noteGettingStarted(user.id, b.workspaceId, "invite");
      return;
    case "page.import":
      if (typeof b.workspaceId === "string") await noteGettingStarted(user.id, b.workspaceId, "import");
      return;
    // A first card rated: "Lerne Flowplans Tastenkürzel" (or any deck).
    case "study.review": {
      if (typeof b.pageId !== "string") return;
      const [page] = await orm.select({ workspace_id: pagesTable.workspace_id }).from(pagesTable).where(eq(pagesTable.id, b.pageId)).limit(1);
      if (page) await noteGettingStarted(user.id, page.workspace_id as string, "shortcuts");
      return;
    }
  }
}
