// Ticket numbers on the server: one ID property per database, prefixes are
// optional (without one the ID is the plain number, 1, 2, 3 …) and unique in
// a workspace, and "WEB-123" resolves to its record for whoever
// may read it (links in text, Git commits).
import { and, eq, isNull, like, sql } from "drizzle-orm";
import { orm } from "@/modules/platform/orm";
import { databasesTable } from "@/modules/platform/db-schema/databases";
import { pagesTable } from "@/modules/platform/db-schema/pages";
import { rowsTable } from "@/modules/platform/db-schema/rows";
import { HttpError } from "@/modules/platform/http-error";
import { requirePage } from "@/modules/workspaces/permissions";
import { hiddenRowIds } from "@/modules/record-access/row-access";
import { journalLocked } from "@/modules/page-locks/page-locks";
import { cellText } from "@/modules/shared/cell-text";
import { ticketId } from "./ticket-ids";
import type { Field, Identity, Page } from "@/modules/shared/types";
import { filterAsync } from "@/modules/shared/each-async";

async function storedFields(pageId: string): Promise<{ fields: string } | undefined> {
  return (await orm.select({ fields: databasesTable.fields }).from(databasesTable).where(eq(databasesTable.page_id, pageId)).limit(1))[0];
}

export async function validateTicketPrefix(page: Page, fields: Field[]) {
  const ids = fields.filter((f) => f.type === "id");
  if (ids.length > 1) throw new HttpError(400, "Eine Datenbank hat höchstens eine ID-Eigenschaft.");
  const prefix = ids[0]?.prefix;
  // Without a prefix the ID counts up on its own (#313): nothing to keep unique.
  if (!prefix) return;
  // An unchanged prefix stays editable, even if another database shares it.
  const stored = await storedFields(page.id);
  if (stored && (JSON.parse(stored.fields) as Field[]).some((f) => f.type === "id" && f.prefix === prefix)) return;
  for (const other of await prefixes(page.workspace_id))
    if (other.prefix === prefix && other.pageId !== page.id)
      throw new HttpError(409, `Das Präfix ${prefix} nutzt schon „${other.title}“.`);
}

// A copied or restored database whose prefix another live database already
// uses gets a free one (WEB → WEB2, WEB3, …), so prefixes stay unique.
export async function claimTicketPrefix(pageId: string) {
  const [page] = (await orm
    .select({ workspace_id: pagesTable.workspace_id, fields: databasesTable.fields })
    .from(pagesTable)
    .innerJoin(databasesTable, eq(databasesTable.page_id, pagesTable.id))
    .where(and(eq(pagesTable.id, pageId), isNull(pagesTable.deleted_at)))
    .limit(1)) as { workspace_id: string; fields: string }[];
  if (!page) return;
  const fields = JSON.parse(page.fields) as Field[];
  const field = fields.find((f) => f.type === "id" && f.prefix);
  if (!field) return;
  const taken = new Set((await prefixes(page.workspace_id)).filter((p) => p.pageId !== pageId).map((p) => p.prefix));
  if (!taken.has(field.prefix!)) return;
  const base = field.prefix!.replace(/\d+$/, "");
  let n = 2,
    prefix = "";
  do prefix = base.slice(0, 10 - String(n).length) + n++;
  while (taken.has(prefix));
  await orm
    .update(databasesTable)
    .set({ fields: JSON.stringify(fields.map((f) => (f === field ? { ...f, prefix } : f))), version: sql`${databasesTable.version} + 1` })
    .where(eq(databasesTable.page_id, pageId));
}

// Databases with a prefixed ID property in a workspace (plain numbers
// without a prefix cannot be referenced).
export async function prefixes(workspaceId: string) {
  return (
    await orm
      .select({ id: pagesTable.id, title: pagesTable.title, fields: databasesTable.fields })
      .from(pagesTable)
      .innerJoin(databasesTable, eq(databasesTable.page_id, pagesTable.id))
      .where(and(eq(pagesTable.workspace_id, workspaceId), isNull(pagesTable.deleted_at), like(databasesTable.fields, '%"type":"id"%')))
  ).flatMap((p) => {
    const field = (JSON.parse(p.fields) as Field[]).find((f) => f.type === "id" && f.prefix);
    return field ? [{ pageId: p.id, title: p.title, prefix: field.prefix!, field }] : [];
  });
}
// The prefixes a person can resolve (for highlighting references).
export async function readablePrefixes(user: Identity, workspaceId: string) {
  return (await filterAsync(await prefixes(workspaceId), async (p) => {
      try {
        return !(await journalLocked(user, await requirePage(user, p.pageId)));
      } catch {
        return false;
      }
    }))
    .map((p) => ({ prefix: p.prefix, pageId: p.pageId, title: p.title }));
}

// "WEB-123" → the record, or null when it does not exist or is not visible.
export async function resolveTicket(user: Identity | null, workspaceId: string, key: string) {
  const match = /^([A-Z][A-Z0-9]{0,9})-(\d{1,7})$/.exec(key.trim().toUpperCase());
  if (!match) return null;
  const target = (await prefixes(workspaceId)).find((p) => p.prefix === match[1]);
  if (!target) return null;
  const [row] = await orm
    .select({ id: rowsTable.id, cells: rowsTable.cells, number: rowsTable.number })
    .from(rowsTable)
    .where(and(eq(rowsTable.page_id, target.pageId), eq(rowsTable.number, Number(match[2]))))
    .limit(1);
  if (!row) return null;
  let page: Page;
  if (user) {
    try {
      page = await requirePage(user, target.pageId);
    } catch {
      return null;
    }
    if (await journalLocked(user, page) || (await hiddenRowIds(user, page)).has(row.id)) return null;
  } else page = (await orm.select().from(pagesTable).where(eq(pagesTable.id, target.pageId)).limit(1))[0] as Page;
  const fields = JSON.parse((await storedFields(page.id))!.fields) as Field[];
  const cells = JSON.parse(row.cells) as Record<string, unknown>;
  const title = fields.find((f) => f.type !== "id");
  const status = fields.find((f) => f.type === "select" && /status|stand|zustand/i.test(f.name));
  return {
    key: ticketId(target.field, row.number),
    pageId: page.id,
    rowId: row.id,
    database: page.title,
    title: cellText(cells[title?.id || "title"]).slice(0, 300),
    status: status ? cellText(cells[status.id]) : "",
  };
}
