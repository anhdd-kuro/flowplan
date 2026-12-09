// The checklist "Erste Schritte" (modules/onboarding/ui/getting-started.tsx): starts
// when a person finishes or skips the introduction, per person and
// workspace (table getting_started). Items tick from what the server sees
// happen (gettingStartedAfterCommand, noteGettingStarted after an import)
// or from the browser (the app, the search), and by hand. The list a person
// sees: modules/settings-kit/getting-started-items.ts.
import { z } from "zod";
import { and, eq, sql } from "drizzle-orm";
import { orm } from "@/modules/platform/orm";
import { pagesTable } from "@/modules/platform/db-schema/pages";
import { rowsTable } from "@/modules/platform/db-schema/rows";
import { databasesTable } from "@/modules/platform/db-schema/databases";
import { gettingStartedTable } from "@/modules/platform/db-schema/getting-started";
import { HttpError } from "@/modules/platform/http-error";
import { isGuest, memberRole, requireMember } from "@/modules/workspaces/permissions";
import {
  CHECKLIST_ITEMS,
  ONBOARDING_GOALS,
  ONBOARDING_SOURCES,
  checklistView,
  type ChecklistItem,
  type ChecklistState,
  type OnboardingGoal,
  type OnboardingSource,
} from "@/modules/settings-kit/getting-started-items";
import type { Field, Identity } from "@/modules/shared/types";


function parseDone(text: string): ChecklistState["done"] {
  try {
    const value = JSON.parse(text) as Record<string, unknown>;
    return Object.fromEntries(
      Object.entries(value).filter(([k, v]) => (CHECKLIST_ITEMS as readonly string[]).includes(k) && typeof v === "number"),
    ) as ChecklistState["done"];
  } catch {
    return {};
  }
}
const ROW = {
  started_at: gettingStartedTable.started_at,
  hidden_at: gettingStartedTable.hidden_at,
  goal: gettingStartedTable.goal,
  source: gettingStartedTable.source,
  done: gettingStartedTable.done,
};
type Row = { started_at: number; hidden_at: number | null; goal: string | null; source: string | null; done: string };
// The person's row of a workspace.
const theRow = (userId: string, workspaceId: string) => and(eq(gettingStartedTable.user_id, userId), eq(gettingStartedTable.workspace_id, workspaceId));
function stateOf(row: Row): ChecklistState {
  return {
    startedAt: row.started_at,
    hiddenAt: row.hidden_at,
    goal: (ONBOARDING_GOALS as readonly string[]).includes(row.goal || "") ? (row.goal as OnboardingGoal) : null,
    source: (ONBOARDING_SOURCES as readonly string[]).includes(row.source || "") ? (row.source as OnboardingSource) : null,
    done: parseDone(row.done),
  };
}
const rowOf = async (userId: string, workspaceId: string): Promise<Row | undefined> =>
  (await orm.select(ROW).from(gettingStartedTable).where(theRow(userId, workspaceId)).limit(1))[0];

// For the bootstrap: null until the introduction ended once.
export async function gettingStarted(user: Identity, workspaceId: string) {
  if (user.demo) return null;
  const row = await rowOf(user.id, workspaceId);
  if (!row) return null;
  const role = await memberRole(user, workspaceId);
  if (!role) return null;
  return checklistView(stateOf(row), { owner: role === "owner", guest: await isGuest(user, workspaceId), canWrite: role !== "viewer" });
}

// Ticks an item, once (the first time counts). Without a checklist nothing
// happens: people who never saw the introduction get no list.
export async function noteGettingStarted(userId: string, workspaceId: string, item: ChecklistItem, at = Date.now()) {
  const row = await rowOf(userId, workspaceId);
  if (!row) return false;
  const done = parseDone(row.done);
  if (done[item] !== undefined) return false;
  done[item] = at;
  await orm.update(gettingStartedTable).set({ done: JSON.stringify(done) }).where(theRow(userId, workspaceId));
  return true;
}

const startSchema = z.object({
  workspaceId: z.uuid(),
  goal: z.enum(ONBOARDING_GOALS).nullish(),
  source: z.enum(ONBOARDING_SOURCES).nullish(),
  // Imported in the introduction: the item is not shown.
  imported: z.boolean().optional(),
});
const markSchema = z.object({ workspaceId: z.uuid(), item: z.enum(CHECKLIST_ITEMS), done: z.boolean() });
const hideSchema = z.object({ workspaceId: z.uuid(), hidden: z.boolean() });

export async function gettingStartedCommand(user: Identity, action: string, input: Record<string, unknown>, now = Date.now()) {
  if (action === "gettingStarted.start") {
    const b = startSchema.parse(input);
    await requireMember(user, b.workspaceId);
    const row = await rowOf(user.id, b.workspaceId);
    if (!row) {
      await orm.insert(gettingStartedTable).values({
        user_id: user.id,
        workspace_id: b.workspaceId,
        started_at: now,
        goal: b.goal ?? null,
        source: b.source ?? null,
        done: JSON.stringify(b.imported ? { import: now } : {}),
      });
    } else {
      // The introduction again (Settings, command palette): the list shows
      // again, with what was done; new answers replace the old ones.
      const done = parseDone(row.done);
      if (b.imported && done.import === undefined) done.import = now;
      await orm
        .update(gettingStartedTable)
        .set({
          hidden_at: null,
          goal: sql`COALESCE(${b.goal ?? null}, ${gettingStartedTable.goal})`,
          source: sql`COALESCE(${b.source ?? null}, ${gettingStartedTable.source})`,
          done: JSON.stringify(done),
        })
        .where(theRow(user.id, b.workspaceId));
    }
    return await gettingStarted(user, b.workspaceId);
  }
  if (action === "gettingStarted.mark") {
    const b = markSchema.parse(input);
    await requireMember(user, b.workspaceId);
    const row = await rowOf(user.id, b.workspaceId);
    if (!row) throw new HttpError(404, "Keine Checkliste „Erste Schritte“ in diesem Arbeitsbereich.");
    const done = parseDone(row.done);
    if (b.done) done[b.item] ??= now;
    else delete done[b.item];
    await orm.update(gettingStartedTable).set({ done: JSON.stringify(done) }).where(theRow(user.id, b.workspaceId));
    return await gettingStarted(user, b.workspaceId);
  }
  if (action === "gettingStarted.hide") {
    const b = hideSchema.parse(input);
    await requireMember(user, b.workspaceId);
    if (!(await rowOf(user.id, b.workspaceId))) throw new HttpError(404, "Keine Checkliste „Erste Schritte“ in diesem Arbeitsbereich.");
    await orm.update(gettingStartedTable).set({ hidden_at: b.hidden ? now : null }).where(theRow(user.id, b.workspaceId));
    return await gettingStarted(user, b.workspaceId);
  }
  throw new HttpError(400, "Unbekannte Aktion.");
}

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
