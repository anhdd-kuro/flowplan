// Finding and creating tags, who may create them, and the names of a page's
// tags. Cut verbatim out of modules/documents/page-properties-server.ts, which
// imports and re-exports them: the tag-backed database properties
// (modules/databases/tag-fields.ts) and the conversion of a page into a record
// (modules/databases/page-to-record.ts) need them and sit below documents.
// A new tag makes the tag-backed properties offer it at once
// (modules/databases/tag-fields-sync.ts), which is why these live here.
import { and, asc, count, eq, sql as q } from "drizzle-orm";
import { id, lockFor, one } from "@/modules/platform/db";
import { db } from "@/modules/platform/db-driver";
import { HttpError } from "@/modules/platform/http-error";
import { orm } from "@/modules/platform/orm";
import { pagePropertyDefsTable } from "@/modules/platform/db-schema/page-property-defs";
import { pageTagLinksTable } from "@/modules/platform/db-schema/page-tag-links";
import { pageTagsTable } from "@/modules/platform/db-schema/page-tags";
import { spacesTable } from "@/modules/platform/db-schema/spaces";
import { isGuest, memberRole, spaceRole } from "@/modules/workspaces/permissions";
import { cleanTagName, inScope, MAX_TAGS, PAGE_TAG_COLORS, type PageTagColor } from "@/modules/document-model/page-properties";
import { cleanTagIcon, newTagColor } from "@/modules/document-model/tag-look";
import type { Identity, Page, Space } from "@/modules/shared/types";
import { syncTagFieldOptions } from "./tag-fields-sync";

// The SQL dialect of this instance (modules/platform/db-driver/dialect.ts).
const d = () => db.dialect;
const tg = pageTagsTable,
  tl = pageTagLinksTable;
// The next position in a workspace's list of tags or definitions.
export const nextPosition = (table: typeof pageTagsTable | typeof pagePropertyDefsTable, workspaceId: string) =>
  q<number>`(select coalesce(max(${table.position}),0)+1 from ${table} where ${table.workspace_id} = ${workspaceId})`;
export const tagCount = async (workspaceId: string) => (await orm.select({ n: count() }).from(tg).where(eq(tg.workspace_id, workspaceId)))[0]?.n ?? 0;
// The tag names of a page in its order (`withTag`: ties by the tag's position).
export const tagNamesOf = async (pageId: string, withTag = true) =>
  (
    await orm
      .select({ name: tg.name })
      .from(tl)
      .innerJoin(tg, eq(tg.id, tl.tag_id))
      .where(eq(tl.page_id, pageId))
      .orderBy(...(withTag ? [asc(tl.position), asc(tg.position)] : [asc(tl.position)]))
  ).map((t) => t.name);

export type MetaTable = "page_tags" | "page_property_defs";
// The item a new or renamed one would clash with (#136): within one context
// names are unique – a space's item with the workspace's and its own
// space's, a workspace item with every scope (it is in every context).
export async function scopeClash(table: MetaTable, workspaceId: string, spaceId: string | null, name: string, exceptId?: string) {
  // Raw: the table named at run time and the dialect's name comparison (d().ieq).
  return await one<{ id: string; space_id: string | null; name: string }>(
    `SELECT id,space_id,name FROM ${table} WHERE workspace_id=? AND ${d().ieq("name")} AND ${d().isNot("id")}${spaceId ? " AND (space_id IS NULL OR space_id=?)" : ""} ORDER BY space_id IS NOT NULL LIMIT 1`,
    workspaceId,
    name,
    exceptId ?? null,
    ...(spaceId ? [spaceId] : []),
  );
}
export async function clashMessage(table: MetaTable, clash: { space_id: string | null }) {
  const space = clash.space_id ? (await orm.select({ name: spacesTable.name }).from(spacesTable).where(eq(spacesTable.id, clash.space_id)).limit(1))[0]?.name : null;
  const what = table === "page_tags" ? "Diesen Tag" : "Eine Eigenschaft mit diesem Namen";
  return space ? `${what} gibt es schon im Bereich „${space}“.` : `${what} gibt es schon.`;
}

// Workspace owners: every scope.
export async function canManageTaxonomy(user: Identity, workspaceId: string) {
  return (await memberRole(user, workspaceId)) === "owner" && !(await isGuest(user, workspaceId)) && user.apiScope !== "read";
}
// New tags while tagging: members with edit rights for a space they may
// write in; workspace tags only owners. Without a scope: whether the person
// may create tags at all.
export async function canCreateTags(user: Identity, workspaceId: string, spaceId?: string | null) {
  const role = await memberRole(user, workspaceId);
  if (!role || role === "viewer" || await isGuest(user, workspaceId) || user.apiScope === "read") return false;
  if (spaceId === undefined) return true;
  if (spaceId === null) return await canManageTaxonomy(user, workspaceId);
  const space = await one<Space>("SELECT * FROM spaces WHERE id=? AND workspace_id=?", spaceId, workspaceId);
  return !!space && ["editor", "owner"].includes(await spaceRole(user, space) || "");
}

// Where a tag is looked up and created: a page's workspace and space (the
// context, #136). `spaceId` null: the workspace's tags only.
export type MetaScope = { workspaceId: string; spaceId: string | null };
export const scopeOf = (page: Pick<Page, "workspace_id" | "space_id">): MetaScope => ({ workspaceId: page.workspace_id, spaceId: page.space_id ?? null });
const OTHER_SPACE_TAG = "Dieser Tag gehört zu einem anderen Bereich.";

// A tag of the context by id or name; a new name creates the tag in the
// context's space (or the workspace for spaceId null) when the person may.
// A tag of another space is refused, never silently replaced.
// `color`: one chosen or brought along by an import, a copy or an archive
// (modules/document-model/tag-look.ts newTagColor); without it a colour name's colour, else
// the next in turn. `look`: the icon, whether a brought colour was
// automatic (archives) and whether it comes from an import (a grey or
// unknown colour there gives way to a colour name).
export type TagLook = { icon?: string | null; auto?: boolean; imported?: boolean };
export async function resolveTag(user: Identity | null, scope: MetaScope, ref: string, color?: string, look: TagLook = {}): Promise<string | null> {
  const { workspaceId, spaceId } = scope;
  const [byId] = await orm.select({ id: tg.id, space_id: tg.space_id }).from(tg).where(and(eq(tg.id, ref), eq(tg.workspace_id, workspaceId))).limit(1);
  if (byId) {
    if (!inScope({ spaceId: byId.space_id }, spaceId)) throw new HttpError(400, OTHER_SPACE_TAG);
    return byId.id;
  }
  const name = cleanTagName(ref);
  if (!name) return null;
  // Raw: the dialect's name comparison (d().ieq; here and in the other name lookups).
  const byName = await one<{ id: string }>(
    `SELECT id FROM page_tags WHERE workspace_id=? AND (space_id IS NULL OR space_id=?) AND ${d().ieq("name")} ORDER BY space_id IS NOT NULL`,
    workspaceId,
    spaceId,
    name,
  );
  if (byName) return byName.id;
  if (user && !(await canCreateTags(user, workspaceId, spaceId)))
    throw new HttpError(
      403,
      spaceId ? "Neue Tags legen nur Mitglieder mit Bearbeitungsrechten an." : "Tags für den ganzen Arbeitsbereich legen nur Eigentümer an.",
    );
  // Names, the limit and the position: one creation at a time per workspace.
  await lockFor(`tags:${workspaceId}`);
  const clash = await scopeClash("page_tags", workspaceId, spaceId, name);
  if (clash) throw new HttpError(409, await clashMessage("page_tags", clash));
  if ((await tagCount(workspaceId)) >= MAX_TAGS)
    throw new HttpError(400, "Höchstens 1000 Tags je Arbeitsbereich.");
  const tagId = id();
  const chosen = newTagColor(name, color, await autoColor(workspaceId), look);
  await orm.insert(tg).values({
    id: tagId,
    workspace_id: workspaceId,
    space_id: spaceId,
    name,
    color: chosen.color,
    color_auto: chosen.auto ? 1 : 0,
    icon: cleanTagIcon(look.icon) || null,
    position: nextPosition(tg, workspaceId),
    created_by: user?.id ?? null,
    created_at: Date.now(),
  });
  // Tag-backed database properties offer it at once (modules/databases/tag-fields.ts).
  await syncTagFieldOptions(workspaceId);
  return tagId;
}
// New tags take the colours in turn, so neighbours differ.
async function autoColor(workspaceId: string): Promise<PageTagColor> {
  const n = await tagCount(workspaceId);
  const palette = PAGE_TAG_COLORS.filter((c) => c !== "gray");
  return palette[n % palette.length];
}

// The names of a page's tags, in its order.
export async function pageTagNames(pageId: string): Promise<string[]> {
  return await tagNamesOf(pageId);
}
