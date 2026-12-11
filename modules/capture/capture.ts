// Capturing into a database (an inbox): share to Flowplan, the web clipper
// and quick capture create a record instead of a page. Each person can pick
// a default capture database per workspace; the database's default record
// template applies, so captured records land in the right view.
import { z } from "zod";
import { and, eq, isNull, sql } from "drizzle-orm";
import { all, id } from "@/modules/platform/db";
import { orm } from "@/modules/platform/orm";
import { captureTargetsTable } from "@/modules/platform/db-schema/capture-targets";
import { databasesTable } from "@/modules/platform/db-schema/databases";
import { membersTable } from "@/modules/platform/db-schema/members";
import { rowTrashTable } from "@/modules/platform/db-schema/row-trash";
import { rowsTable } from "@/modules/platform/db-schema/rows";
import { spacesTable } from "@/modules/platform/db-schema/spaces";
import { usersTable } from "@/modules/platform/db-schema/users";
import { HttpError } from "@/modules/platform/http-error";
import { pageRole, requireMember, requirePage } from "@/modules/workspaces/permissions";
import { journalLocked, lockedPageIds } from "@/modules/page-locks/page-locks";
import { escaped, cleanHtml } from "@/modules/document-model/document-server";
import { selectedRowTemplate } from "@/modules/databases/row-documents";
import { replaceRowDocument } from "@/modules/document-model/row-document";
import { fillNewRecord } from "@/modules/databases/record-template-apply";
import { rowCreated } from "@/modules/workflows/automations";
import { indexRowTasks } from "@/modules/tasks/doc-tasks";
import { autoDatabaseSnapshot } from "@/modules/databases/database-operations";
import { stripCells, unwritableFieldIds } from "@/modules/record-access/field-access";
import { ct } from "@/modules/platform/content-locale";
import type { Field, Identity, Page } from "@/modules/shared/types";
import { filterAsync } from "@/modules/shared/each-async";
import { withDefaults } from "@/modules/database-model/field-defaults";
import { parseTitleInput, titleMode } from "@/modules/database-model/title-input";

export async function writableCapturePage(user: Identity, page: Page) {
  if (page.deleted_at || page.locked || (page.kind !== "document" && page.kind !== "database")) return false;
  const role = await pageRole(user, page);
  return (role === "editor" || role === "owner") && !(await journalLocked(user, page));
}

export const writable = async (user: Identity, page: Page) => page.kind === "database" && await writableCapturePage(user, page);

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
const targetWhere = (userId: string, workspaceId: string) => and(eq(captureTargetsTable.user_id, userId), eq(captureTargetsTable.workspace_id, workspaceId));
async function targetOf(userId: string, workspaceId: string) {
  const [target] = await orm.select({ page_id: captureTargetsTable.page_id }).from(captureTargetsTable).where(targetWhere(userId, workspaceId)).limit(1);
  return target;
}

export async function setCaptureTarget(user: Identity, workspaceId: string, pageId: string | null) {
  await requireMember(user, workspaceId);
  if (!pageId) {
    await orm.delete(captureTargetsTable).where(targetWhere(user.id, workspaceId));
    return { default: null };
  }
  const page = await requirePage(user, pageId, true);
  if (page.workspace_id !== workspaceId || !(await writable(user, page))) throw new HttpError(400, "In diese Datenbank kann nicht erfasst werden.");
  await orm
    .insert(captureTargetsTable)
    .values({ user_id: user.id, workspace_id: workspaceId, page_id: page.id })
    .onConflictDoUpdate({ target: [captureTargetsTable.user_id, captureTargetsTable.workspace_id], set: { page_id: sql`excluded.page_id` } });
  return { default: page.id };
}

export const textHtml = (text: string) =>
  text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${escaped(p).replace(/\n/g, "<br>")}</p>`)
    .join("");

const captureSchema = z.object({
  pageId: z.uuid(),
  rowId: z.uuid().optional(),
  title: z.string().max(300).optional(),
  text: z.string().max(20_000).optional(),
  url: z.string().max(2000).optional(),
  // Clipped article text (HTML from /api/clip).
  article: z.string().max(250_000).optional(),
  // A record template of the database instead of its default one
  // (the desktop app's quick actions, e.g. a meeting note); null: none.
  templateId: z.uuid().nullable().optional(),
});

// A captured item as a record: title, text and link; the link goes into the
// first URL property when there is one, otherwise into the text.
export async function captureRecord(user: Identity, raw: unknown) {
  const input = captureSchema.parse(raw);
  const page = await requirePage(user, input.pageId, true);
  if (!(await writable(user, page))) throw new HttpError(400, "In diese Datenbank kann nicht erfasst werden.");
  // Captured offline: a repeat after a lost answer creates nothing new.
  if (input.rowId) {
    const [existing] = await orm.select({ page_id: rowsTable.page_id }).from(rowsTable).where(eq(rowsTable.id, input.rowId)).limit(1);
    if (existing?.page_id === page.id) return { id: page.id, rowId: input.rowId };
    if (existing || (await orm.select({ one: sql`1` }).from(rowTrashTable).where(eq(rowTrashTable.id, input.rowId)).limit(1)).length) throw new HttpError(409, "Diese Kennung ist bereits vergeben.");
  }
  const [db] = await orm.select({ fields: databasesTable.fields }).from(databasesTable).where(eq(databasesTable.page_id, page.id)).limit(1);
  const fields = JSON.parse(db!.fields) as Field[];
  const template = await selectedRowTemplate(page.id, input.templateId);
  // Only properties this person may change (modules/record-access/field-access.ts): the
  // template's cells, the title and the URL property alike.
  const unwritable = await unwritableFieldIds(user, page, fields);
  const cells: Record<string, unknown> = template ? stripCells(JSON.parse(template.cells), unwritable) : {};
  const link = /^https?:\/\/\S+$/i.test(input.url?.trim() || "") ? input.url!.trim() : input.text?.match(/https?:\/\/\S+/)?.[0] || "";
  const text = (input.text || "").replace(link, "").trim();
  const title =
    input.title?.trim() || text.split("\n")[0].slice(0, 120) || (link ? new URL(link).hostname : "") || ct("Notiz", "Note");
  const titleId = fields[0]?.id || "title";
  // A title of another type than text (#529) – a date, a number, a select …
  // – takes what reads as its value ("23.11.2026"); anything else stays in
  // the text, as a title the person may not set does.
  let titleValue: unknown = title.slice(0, 1000);
  if (fields[0] && titleMode(fields[0]) !== "text") {
    const members =
      fields[0].type === "person"
        ? await orm
            .select({ id: usersTable.id, name: usersTable.name, email: usersTable.email })
            .from(membersTable)
            .innerJoin(usersTable, eq(usersTable.id, membersTable.user_id))
            .where(eq(membersTable.workspace_id, page.workspace_id))
        : [];
    const typed = titleMode(fields[0]) === "typed" ? parseTitleInput(fields[0], title, { t: ct, zone: "UTC", members }) : null;
    titleValue = typed?.ok ? typed.value : undefined;
  }
  if (!unwritable.has(titleId) && titleValue !== undefined) cells[titleId] = titleValue;
  const urlField = fields.find((f) => f.type === "url" && !unwritable.has(f.id));
  if (link && urlField) cells[urlField.id] = link;
  // A title the person may not set (or that is no value of its type) stays
  // in the text instead.
  const lostTitle = (unwritable.has(titleId) || titleValue === undefined) && input.title?.trim() ? textHtml(input.title.trim()) : "";
  const parts = [
    lostTitle,
    textHtml(text),
    link && !urlField ? `<p><a href="${escaped(link)}">${escaped(link)}</a></p>` : "",
    input.article ? `${text || (link && !urlField) ? "<hr>" : ""}${cleanHtml(input.article)}` : "",
  ].join("");
  const rid = input.rowId || id();
  await autoDatabaseSnapshot(user, page);
  await orm.insert(rowsTable).values({
    id: rid,
    page_id: page.id,
    // Properties without a value get their default (#411).
    cells: JSON.stringify(withDefaults(fields, cells, { creator: user.id })),
    position: Date.now(),
    created_by: user.id,
    updated_by: user.id,
  });
  // The template's placeholders get this record's values (modules/databases/record-template-apply.ts).
  const html = [template ? (await fillNewRecord({ page, rowId: rid, template, actor: user })) : "", parts].filter(Boolean).join("");
  if (html) {
    await replaceRowDocument(rid, html, user.id);
    // A captured task (the desktop app's "As a task for today") counts at once.
    if (html.includes('data-type="taskItem"')) await indexRowTasks(user, page, rid);
  }
  await rowCreated(user, page, rid);
  return { id: page.id, rowId: rid };
}
