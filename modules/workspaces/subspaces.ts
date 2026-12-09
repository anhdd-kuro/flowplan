// Sub-spaces (#818), server side: a space inside a space (spaces.parent_id,
// schema 154), at most SUBSPACE_DEPTH levels deep. The shared, pure part
// is modules/workspaces/subspace-tree.ts.
//
// Access is the space access of modules/workspaces/permissions.ts spaceRole(): a
// sub-space with visibility "team" inherits its parent's role, one with
// "private" has its own (owner and grants – it may be narrower than the
// parent's). Every check of pages (pageRole(), workspaceRoles()) goes
// through it, so the sidebar, search, links, mentions, embeds, exports,
// the API and the trash follow without code of their own.
//
// - "space.create" with `parentId`: a new sub-space (inherited access) –
//   by whoever may write in the parent, not in an encrypted space.
// - "space.update" with `private`: own access or the parent's (managers,
//   as for spaces); "space.overview": description, overview kind, its page,
//   the pinned pages and what its cards show (who may write in the
//   sub-space). GET /api/space-cards: the property values the cards show.
// - "space.delete" of a sub-space with `pagesTo: "parent"`: its pages and
//   sub-spaces go to the parent first (only someone who sees it and may
//   write in the parent); otherwise it goes to the trash with everything
//   below. Restoring brings back what went with it; a sub-space whose
//   parent is in the trash comes back with the parent.
import { z } from "zod";
import { HttpError } from "@/modules/platform/http-error";
import { and, eq, inArray, isNotNull, isNull, max, or, sql as q } from "drizzle-orm";
import { all, one, sql } from "@/modules/platform/db";
import { orm } from "@/modules/platform/orm";
import { pagePropertyDefsTable } from "@/modules/platform/db-schema/page-property-defs";
import { pagePropertyValuesTable } from "@/modules/platform/db-schema/page-property-values";
import { pagesTable } from "@/modules/platform/db-schema/pages";
import { spacesTable } from "@/modules/platform/db-schema/spaces";
import { pageRole, requireMember, spaceRole } from "./permissions";
import { applyMovePlan, moveForeignMeta, parseMetaPlan } from "@/modules/documents/meta-scope-server";
import { lockedPageIds } from "@/modules/page-locks/page-locks";
import { requireProtectedMovable } from "@/modules/page-locks/protected-pages";
import { isEncryptedPage } from "@/modules/auth/e2ee-server";
import { isComputedProperty } from "@/modules/document-model/page-properties";
import { CARD_DATES, MAX_CARD_PROPERTIES, OVERVIEWS, SUBSPACE_DEPTH, cardFieldsOf, pinnedIds, type CardFields } from "./subspace-tree";
import type { Identity, Page, Space } from "@/modules/shared/types";

const uuid = z.string().uuid();
const json = (list: string[]) => JSON.stringify(list);
const writes = (role: string | null) => role === "editor" || role === "owner";
// A page property the pages of `space` can have: of its workspace or of this space.
const spaceProperty = async (propertyId: string, space: Pick<Space, "id" | "workspace_id">) => {
  const d = pagePropertyDefsTable;
  return (await orm.select({ type: d.type }).from(d).where(and(eq(d.id, propertyId), eq(d.workspace_id, space.workspace_id), or(isNull(d.space_id), eq(d.space_id, space.id)))).limit(1))[0];
};
// A space's parent set, its version counted up.
const setParent = (parentId: string | null) => ({ parent_id: parentId, version: q`${spacesTable.version} + 1` });

// The spaces above `space`, nearest first (at most a few).
export async function storedAncestors(space: Pick<Space, "id" | "parent_id">): Promise<Space[]> {
  const out: Space[] = [];
  const seen = new Set([space.id]);
  for (let parentId = space.parent_id; parentId && !seen.has(parentId) && out.length <= SUBSPACE_DEPTH + 2; ) {
    const parent = await one<Space>("SELECT * FROM spaces WHERE id=?", parentId);
    if (!parent) break;
    seen.add(parent.id);
    out.push(parent);
    parentId = parent.parent_id;
  }
  return out;
}

// Every sub-space below `spaceId`, trash included, children first.
export async function storedDescendants(spaceId: string): Promise<Space[]> {
  const out: Space[] = [];
  const seen = new Set([spaceId]);
  for (let level = [spaceId]; level.length && out.length < 5000; ) {
    const next = (await all<Space>(`SELECT * FROM spaces WHERE parent_id IN ${sql.jsonValues()} ORDER BY position,seq`, json(level))).filter((s) => !seen.has(s.id));
    for (const s of next) seen.add(s.id);
    out.push(...next);
    level = next.map((s) => s.id);
  }
  return out;
}

// `ids` with every sub-space below a space among them: what is closed to
// the AI for a space (ai_blocks) is closed in its sub-spaces too.
export async function withSubspaces(ids: Set<string>): Promise<Set<string>> {
  const out = new Set(ids);
  const children = (await orm.select({ id: spacesTable.id, parent_id: spacesTable.parent_id }).from(spacesTable).where(isNotNull(spacesTable.parent_id))) as { id: string; parent_id: string }[];
  for (let grew = true, round = 0; grew && round <= SUBSPACE_DEPTH + 1; round++) {
    grew = false;
    for (const c of children)
      if (out.has(c.parent_id) && !out.has(c.id)) {
        out.add(c.id);
        grew = true;
      }
  }
  return out;
}

// How many levels of sub-spaces lie below `spaceId` (0: none).
async function storedHeight(spaceId: string): Promise<number> {
  const below = await storedDescendants(spaceId);
  const depth = new Map<string, number>([[spaceId, 0]]);
  let height = 0;
  for (const s of below) {
    const d = (depth.get(s.parent_id!) ?? 0) + 1;
    depth.set(s.id, d);
    height = Math.max(height, d);
  }
  return height;
}

// The parent of a new sub-space, checked: in the workspace, not in the
// trash, writable for the person, not encrypted and not too deep.
export async function subspaceParent(user: Identity, workspaceId: string, parentId: unknown): Promise<Space> {
  const parent = await one<Space>("SELECT * FROM spaces WHERE id=? AND workspace_id=?", uuid.parse(parentId), workspaceId);
  if (!parent || parent.deleted_at) throw new HttpError(404, "Bereich nicht gefunden.");
  if (!writes(await spaceRole(user, parent))) throw new HttpError(403, "Keine Schreibrechte im Zielbereich.");
  const above = await storedAncestors(parent);
  if ([parent, ...above].some((s) => (s as { encrypted?: number }).encrypted))
    throw new HttpError(409, "Verschlüsselte Bereiche haben keine Unterbereiche.");
  if (above.length + 1 > SUBSPACE_DEPTH) throw new HttpError(409, "Unterbereiche gehen höchstens drei Ebenen tief.");
  return parent;
}

// "space.move" { spaceId, parentId }: a sub-space into another space of the
// workspace (or a sub-space to the top level with parentId null) – by its
// managers who can see it and may write in the new parent. Never below
// itself, never deeper than SUBSPACE_DEPTH.
export async function moveSubspace(user: Identity, space: Space, parentId: unknown) {
  if (space.deleted_at) throw new HttpError(409, "Den Bereich zuerst wiederherstellen.");
  if ((space as { encrypted?: number }).encrypted) throw new HttpError(409, "Verschlüsselte Bereiche haben keine Unterbereiche.");
  if (!(await spaceRole(user, space))) throw new HttpError(403, "Nur wer den Bereich sehen darf, kann ihn verschieben.");
  if (parentId === null) {
    if (!space.parent_id) return { ok: true };
    // At the top level it keeps who sees it: its own access stays private,
    // an inherited one becomes the team's – only for who manages the workspace.
    await orm.update(spacesTable).set(setParent(null)).where(eq(spacesTable.id, space.id));
    return { ok: true };
  }
  const parent = await subspaceParent(user, space.workspace_id, parentId);
  if (parent.id === space.id || (await storedAncestors(parent)).some((s) => s.id === space.id))
    throw new HttpError(400, "Ein Bereich kann nicht in sich selbst liegen.");
  const depth = (await storedAncestors(parent)).length + 1;
  if (depth + (await storedHeight(space.id)) > SUBSPACE_DEPTH) throw new HttpError(409, "Unterbereiche gehen höchstens drei Ebenen tief.");
  await orm.update(spacesTable).set(setParent(parent.id)).where(eq(spacesTable.id, space.id));
  return { ok: true };
}

// "space.overview" { spaceId, description?, overview?, overviewPage?, pinned?, cards? }:
// the overview page of a sub-space, by who may write in it. Pages named
// must be readable pages of the sub-space; the properties the cards show
// (#858) must be page properties of the workspace or of this space, not
// one of the computed ones (the cards' date covers those).
export async function saveSpaceOverview(user: Identity, b: Record<string, unknown>) {
  const space = await one<Space>("SELECT * FROM spaces WHERE id=?", uuid.parse(b.spaceId));
  if (!space || space.deleted_at) throw new HttpError(404, "Bereich nicht gefunden.");
  if (!writes(await spaceRole(user, space))) throw new HttpError(403, "Keine Schreibrechte in diesem Bereich.");
  const own = async (pageId: string) =>
    (await orm.select({ one: q`1` }).from(pagesTable).where(and(eq(pagesTable.id, pageId), eq(pagesTable.space_id, space.id), isNull(pagesTable.deleted_at))).limit(1)).length > 0;
  const description = b.description === undefined ? (space.description ?? "") : z.string().max(2000).parse(b.description).trim();
  const overview = b.overview === undefined ? (space.overview ?? "wiki") : z.enum(OVERVIEWS).parse(b.overview);
  let overviewPage = b.overviewPage === undefined ? (space.overview_page ?? null) : b.overviewPage === null ? null : uuid.parse(b.overviewPage);
  if (overviewPage && b.overviewPage !== undefined && !(await own(overviewPage))) throw new HttpError(400, "Die Seite liegt nicht in diesem Bereich.");
  if (overview === "page" && !overviewPage) throw new HttpError(400, "Wähle die Seite für die Übersicht.");
  if (overview !== "page" && b.overviewPage === undefined) overviewPage = space.overview_page ?? null;
  let pinned = pinnedIds(space.pinned);
  if (b.pinned !== undefined) {
    const wanted = z.array(uuid).max(24).parse(b.pinned);
    pinned = [];
    for (const pageId of new Set(wanted)) if (await own(pageId)) pinned.push(pageId);
  }
  let cards: CardFields = cardFieldsOf(space.card_fields);
  if (b.cards !== undefined) {
    const wanted = z
      .object({ tags: z.boolean(), date: z.enum(CARD_DATES), properties: z.array(uuid).max(MAX_CARD_PROPERTIES) })
      .strict()
      .parse(b.cards);
    const properties: string[] = [];
    for (const propertyId of new Set(wanted.properties)) {
      const def = await spaceProperty(propertyId, space);
      if (def && !isComputedProperty(def.type)) properties.push(propertyId);
    }
    cards = { tags: wanted.tags, date: wanted.date, properties };
  }
  await orm
    .update(spacesTable)
    .set({
      description,
      overview,
      overview_page: overviewPage,
      pinned: JSON.stringify(pinned),
      card_fields: b.cards === undefined ? (space.card_fields ?? null) : JSON.stringify(cards),
    })
    .where(eq(spacesTable.id, space.id));
  return { ok: true, description, overview, overviewPage, pinned, cards };
}

// GET /api/space-cards?space=…[&properties=id,id] (#858): the values of the
// properties the sub-space's cards show (the stored choice, or the
// properties named – the choice just made, before it is saved), for its
// top-level pages the person may open – no page behind a journal PIN not
// entered, nothing of an end-to-end encrypted space (pages there carry no
// properties), nothing in the trash or archived. Values by page and
// property id; empty ones left out. Properties named must be ones the
// space's pages can have (of the workspace or this space); others are
// left out.
export async function spaceCardValues(user: Identity, spaceId: string, named?: string[]): Promise<{ values: Record<string, Record<string, unknown>> }> {
  const space = await one<Space>("SELECT * FROM spaces WHERE id=?", spaceId);
  if (!space || space.deleted_at) throw new HttpError(404, "Bereich nicht gefunden.");
  await requireMember(user, space.workspace_id);
  const properties: string[] = [];
  for (const propertyId of named ? new Set(z.array(uuid).max(MAX_CARD_PROPERTIES).parse(named)) : cardFieldsOf(space.card_fields).properties)
    if (await spaceProperty(propertyId, space))
      properties.push(propertyId);
  const values: Record<string, Record<string, unknown>> = {};
  if (!properties.length || (await isEncryptedPage({ space_id: space.id }))) return { values };
  const locked = await lockedPageIds(user, space.workspace_id);
  const pages = await all<Page>(
    "SELECT * FROM pages WHERE space_id=? AND parent_id IS NULL AND parent_row_id IS NULL AND deleted_at IS NULL AND archived_at IS NULL AND COALESCE(synced,0)=0 AND template_draft IS NULL",
    space.id,
  );
  const readable = new Set<string>();
  for (const p of pages) if (!locked.has(p.id) && (await pageRole(user, p))) readable.add(p.id);
  if (!readable.size) return { values };
  const pv = pagePropertyValuesTable;
  for (const v of await orm
    .select({ page_id: pv.page_id, property_id: pv.property_id, value: pv.value })
    .from(pv)
    .innerJoin(pagesTable, eq(pagesTable.id, pv.page_id))
    .where(and(eq(pagesTable.space_id, space.id), inArray(pv.property_id, properties)))) {
    if (!readable.has(v.page_id)) continue;
    try {
      (values[v.page_id] ||= {})[v.property_id] = JSON.parse(v.value);
    } catch {}
  }
  return { values };
}

// "space.delete" of a sub-space with pagesTo "parent": its pages (with
// what is in its trash) and its sub-spaces go to the parent, so only the
// empty sub-space goes to the trash. Moving opens the pages to whoever
// sees the parent: only for who sees the sub-space and writes in the
// parent (managing never opens it). Tags and properties of the sub-space
// are mapped onto the parent's or copied there.
export async function emptyIntoParent(user: Identity, space: Space) {
  const parent = space.parent_id ? await one<Space>("SELECT * FROM spaces WHERE id=?", space.parent_id) : undefined;
  if (!parent || parent.deleted_at) throw new HttpError(409, "Der übergeordnete Bereich fehlt.");
  if (!(await spaceRole(user, space))) throw new HttpError(403, "Nur wer den Unterbereich sehen darf, kann seine Seiten verschieben.");
  if (!writes(await spaceRole(user, parent))) throw new HttpError(403, "Keine Schreibrechte im Zielbereich.");
  const pages = await all<Page>("SELECT * FROM pages WHERE space_id=?", space.id);
  const ids = pages.map((p) => p.id);
  // Protected pages (#950): only unlocked, only into a parent with a
  // protection password.
  await requireProtectedMovable(user, ids, parent.id);
  const target = { workspaceId: parent.workspace_id, spaceId: parent.id };
  const foreign = await moveForeignMeta(ids, target);
  await applyMovePlan(user, ids, foreign, parseMetaPlan("auto"), target);
  // Its top-level pages after the parent's.
  const end = Number((await orm.select({ n: max(pagesTable.position) }).from(pagesTable).where(and(eq(pagesTable.space_id, parent.id), isNull(pagesTable.parent_id))))[0]?.n ?? 0);
  let at = end;
  for (const p of pages.filter((p) => !p.parent_id).sort((a, b) => (a.position ?? 0) - (b.position ?? 0)))
    await orm.update(pagesTable).set({ position: ++at }).where(eq(pagesTable.id, p.id));
  await orm.update(pagesTable).set({ space_id: parent.id }).where(eq(pagesTable.space_id, space.id));
  await orm.update(spacesTable).set(setParent(parent.id)).where(eq(spacesTable.parent_id, space.id));
  // Pinned pages and the overview page that moved stay readable there.
  return { moved: ids.length };
}
