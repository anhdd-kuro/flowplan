import { z } from "zod";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { audit } from "@/modules/platform/db";
import { orm } from "@/modules/platform/orm";
import { rowsTable } from "@/modules/platform/db-schema/rows";
import { rowGrantsTable } from "@/modules/platform/db-schema/row-grants";
import { rowTrashTable } from "@/modules/platform/db-schema/row-trash";
import { groupMembersTable } from "@/modules/platform/db-schema/group-members";
import { groupsTable } from "@/modules/platform/db-schema/groups";
import { membersTable } from "@/modules/platform/db-schema/members";
import { restrictedRows } from "./record-access-indexes";
import { HttpError } from "@/modules/platform/http-error";
import { pageRole, requirePage } from "@/modules/workspaces/permissions";
import { memoized } from "@/modules/platform/read-memo";
import { rowAccessModes, type RowAccessMode } from "@/modules/shared/row-access-modes";
import { hiddenFieldsFor, stripCells } from "./field-access";
import type { Identity, Page, Role } from "@/modules/shared/types";

// Record permissions on top of the database page role. "readonly" records
// are changed only by their managers and editor grants, "private" records
// are seen only by managers and grants. Managers are the page owners and
// whoever created the record. Grants never exceed the database page role.
export type RowGrant = {
  user_id: string;
  group_id: string;
  role: "viewer" | "editor";
};
type AccessRow = { id: string; access?: string; created_by?: string | null };
const rank: Record<Role, number> = { viewer: 1, editor: 2, owner: 3 };
const lower = (a: Role, b: Role) => (rank[a] < rank[b] ? a : b);
const ACCESS_ROW = { id: rowsTable.id, access: rowsTable.access, created_by: rowsTable.created_by };
const GRANT = { user_id: rowGrantsTable.user_id, group_id: rowGrantsTable.group_id, role: rowGrantsTable.role };
// The groups a person is in.
const groupsOf = (userId: string) => orm.select({ group_id: groupMembersTable.group_id }).from(groupMembersTable).where(eq(groupMembersTable.user_id, userId));
// A record of the database.
const rowIn = async (rowId: string, pageId: string): Promise<AccessRow | undefined> =>
  (await orm.select(ACCESS_ROW).from(rowsTable).where(and(eq(rowsTable.id, rowId), eq(rowsTable.page_id, pageId))).limit(1))[0];

export async function rowRoleResolver(
  user: Identity,
  page: Page,
  role?: Awaited<ReturnType<typeof pageRole>>,
) {
  if (role === undefined) role = await pageRole(user, page);
  const restricted = await restrictedGrants(user, page.id);
  return (row: AccessRow): Role | null =>
    combine(user, role, row, restricted.get(row.id) || []);
}
// The record grants of a database that match this person, by record (only
// records with their own access). Remembered within a request until the
// next write (modules/platform/read-memo.ts): the sidebar, the search and the backlinks
// ask once per database, not once per record or sub-page (#383). Never
// changed once built.
export async function restrictedGrants(user: Identity, pageId: string) {
  return await memoized(`row-grants:${pageId}:${user.id}`, async () => {
    const restricted = new Map<string, RowGrant[]>();
    const grants = (await orm
      .select({ row_id: rowGrantsTable.row_id, ...GRANT })
      .from(rowGrantsTable)
      .innerJoin(rowsTable, eq(rowsTable.id, rowGrantsTable.row_id))
      .where(
        and(
          eq(rowsTable.page_id, pageId),
          restrictedRows(),
          or(eq(rowGrantsTable.user_id, user.id), inArray(rowGrantsTable.group_id, groupsOf(user.id))),
        ),
      )) as (RowGrant & { row_id: string })[];
    for (const g of grants)
      restricted.set(g.row_id, [...(restricted.get(g.row_id) || []), g]);
    return restricted;
  });
}
// `grants` are the ones matching this person. Also for the roles of all
// pages at once (modules/workspaces/permissions.ts workspaceRoles()).
export function combine(
  user: Identity,
  role: Role | null,
  row: AccessRow,
  grants: RowGrant[],
): Role | null {
  if (!role) return null;
  const access = (row.access || "inherit") as RowAccessMode;
  if (access === "inherit" || role === "owner" || row.created_by === user.id)
    return role;
  const granted = grants.some((g) => g.role === "editor")
    ? "editor"
    : grants.length
      ? "viewer"
      : null;
  if (access === "readonly")
    return granted === "editor" ? lower("editor", role) : "viewer";
  return granted ? lower(granted, role) : null;
}
// Role for a record outside the rows table (e.g. in the trash) with its
// stored grants.
export async function roleWithGrants(
  user: Identity,
  page: Page,
  row: AccessRow,
  grants: RowGrant[],
) {
  const groups = new Set(
    (await groupsOf(user.id)).map((g) => g.group_id),
  );
  return combine(
    user,
    await pageRole(user, page),
    row,
    grants.filter(
      (g) => g.user_id === user.id || (!!g.group_id && groups.has(g.group_id)),
    ),
  );
}
// The role on a page below a record (#231, pages.parent_row_id): the
// record's role. A record in the trash counts with the access it had
// (its sub-pages wait there with it); a record gone otherwise (replaced by
// a template, an old database version) leaves its pages to the database.
export async function subPageRecordRole(user: Identity, database: Page, rowId: string): Promise<Role | null> {
  return await memoized(`record-role:${database.id}:${rowId}:${user.id}`, async () => {
    const [row] = await orm.select({ ...ACCESS_ROW, page_id: rowsTable.page_id }).from(rowsTable).where(eq(rowsTable.id, rowId)).limit(1);
    if (row?.page_id === database.id) return await rowRole(user, database, row);
    const [trashed] = await orm
      .select({ payload: rowTrashTable.payload })
      .from(rowTrashTable)
      .where(and(eq(rowTrashTable.id, rowId), eq(rowTrashTable.page_id, database.id)))
      .limit(1);
    if (trashed) {
      const payload = JSON.parse(trashed.payload) as { row: Record<string, unknown>; grants?: RowGrant[] };
      return await roleWithGrants(
        user,
        database,
        { id: rowId, access: String(payload.row.access || "inherit"), created_by: (payload.row.created_by as string | null) ?? null },
        payload.grants || [],
      );
    }
    return await pageRole(user, database);
  });
}
export async function rowRole(user: Identity, page: Page, row: AccessRow) {
  return (await rowRoleResolver(user, page))(row);
}
// Rows a person may see, each with the role they have on it, without the
// cells of properties hidden from them (modules/record-access/field-access.ts).
export async function visibleRows<T extends AccessRow>(
  user: Identity,
  page: Page,
  rows: T[],
) {
  const role = await pageRole(user, page);
  const resolve = await rowRoleResolver(user, page, role);
  const shown = rows.flatMap((r) => {
    const rowRole = resolve(r);
    return rowRole ? [{ ...r, role: rowRole }] : [];
  });
  if (!shown.some((r) => "cells" in r)) return shown;
  const hidden = await hiddenFieldsFor(user, page, undefined, role);
  return hidden.size
    ? shown.map((r) => ("cells" in r ? { ...r, cells: stripCells((r as { cells: unknown }).cells, hidden) } : r))
    : shown;
}
// Ids of records hidden from a person in a database (for filters in queries).
export async function hiddenRowIds(user: Identity, page: Page) {
  const resolve = await rowRoleResolver(user, page);
  return new Set(
    (await orm
      .select(ACCESS_ROW)
      .from(rowsTable)
      // (access<>'inherit' as well: the partial index rows_restricted.)
      .where(and(eq(rowsTable.page_id, page.id), restrictedRows(), eq(rowsTable.access, "private"))))
      .filter((r) => !resolve(r))
      .map((r) => r.id),
  );
}
export async function assertRowAccess(
  user: Identity,
  page: Page,
  row: AccessRow,
  write: boolean,
) {
  const role = await rowRole(user, page, row);
  if (!role) throw new HttpError(404, "Datensatz nicht gefunden.");
  if (write && rank[role] < 2)
    throw new HttpError(403, "Dieser Eintrag ist für dich schreibgeschützt.");
  return role;
}
export async function assertRowsWritable(
  user: Identity,
  page: Page,
  rowIds: Iterable<string>,
) {
  const resolve = await rowRoleResolver(user, page);
  for (const rowId of rowIds) {
    const row = await rowIn(rowId, page.id);
    if (!row) continue;
    const role = resolve(row);
    if (!role) throw new HttpError(404, "Datensatz nicht gefunden.");
    if (rank[role] < 2)
      throw new HttpError(403, "Dieser Eintrag ist für dich schreibgeschützt.");
  }
}
export async function rowGrants(rowId: string) {
  return (await orm
    .select(GRANT)
    .from(rowGrantsTable)
    .where(eq(rowGrantsTable.row_id, rowId))
    .orderBy(rowGrantsTable.user_id, rowGrantsTable.group_id)) as RowGrant[];
}
export async function canManageRow(user: Identity, page: Page, row: AccessRow) {
  const role = await pageRole(user, page);
  return role === "owner" || (role === "editor" && row.created_by === user.id);
}
const accessInput = z.object({
  pageId: z.string().uuid(),
  rowId: z.string().uuid(),
  access: z.enum(rowAccessModes),
  grants: z
    .array(
      z.object({
        userId: z.string().uuid().optional(),
        groupId: z.string().uuid().optional(),
        role: z.enum(["viewer", "editor"]),
      }),
    )
    .max(200),
});
export async function setRowAccess(user: Identity, raw: unknown) {
  const b = accessInput.parse(raw);
  const page = await requirePage(user, b.pageId, true);
  if (page.locked) throw new HttpError(409, "Diese Seite ist gesperrt.");
  const row = await rowIn(b.rowId, page.id);
  if (!row) throw new HttpError(404, "Datensatz nicht gefunden.");
  if (!(await canManageRow(user, page, row)))
    throw new HttpError(
      403,
      "Nur Besitzer der Datenbank und wer den Eintrag angelegt hat, ändern seine Rechte.",
    );
  const seen = new Set<string>();
  for (const g of b.grants) {
    if (!!g.userId === !!g.groupId)
      throw new HttpError(400, "Mitglied oder Gruppe erforderlich.");
    const key = g.userId ? `u:${g.userId}` : `g:${g.groupId}`;
    if (seen.has(key)) throw new HttpError(400, "Doppelte Freigabe.");
    seen.add(key);
    if (
      g.userId &&
      !(await orm
        .select({ one: sql`1` })
        .from(membersTable)
        .where(and(eq(membersTable.workspace_id, page.workspace_id), eq(membersTable.user_id, g.userId)))
        .limit(1)).length
    )
      throw new HttpError(400, "Mitglied fehlt.");
    if (
      g.groupId &&
      !(await orm
        .select({ one: sql`1` })
        .from(groupsTable)
        .where(and(eq(groupsTable.id, g.groupId), eq(groupsTable.workspace_id, page.workspace_id)))
        .limit(1)).length
    )
      throw new HttpError(400, "Gruppe fehlt.");
  }
  await orm.update(rowsTable).set({ access: b.access }).where(eq(rowsTable.id, row.id));
  await orm.delete(rowGrantsTable).where(eq(rowGrantsTable.row_id, row.id));
  for (const g of b.grants)
    await orm.insert(rowGrantsTable).values({ row_id: row.id, user_id: g.userId || "", group_id: g.groupId || "", role: g.role });
  await audit(user.id, "row.access", page.id, `${row.id}:${b.access}`);
  return { access: b.access, grants: await rowGrants(row.id) };
}
