// The storage of a page's ink surfaces that records and notebooks share: one
// surface of a page (a notebook's sheet, a document's drawing block), its
// versions, writing a new version, and the drawing blocks of a record's
// document (#812: copy, move, purge, new ids). Cut verbatim out of
// modules/notebooks/page-ink-store.ts, which re-exports the public names, so
// that the databases module (duplicating, converting and trashing records)
// need not import the notebooks module above it.
import { and, eq, exists, ne, notExists, sql } from "drizzle-orm";
import { alias, type AnyPgColumn } from "drizzle-orm/pg-core";
import { orm, changes } from "@/modules/platform/orm";
import { rowsTable } from "@/modules/platform/db-schema/rows";
import { rowTrashTable } from "@/modules/platform/db-schema/row-trash";
import { pageInkTable } from "@/modules/platform/db-schema/page-ink";
import { pageInkVersionsTable } from "@/modules/platform/db-schema/page-ink-versions";
import { HttpError } from "@/modules/platform/http-error";
import { emptyInk, INK_LIMITS, inkText, mapInkFiles, parseInk, serializeInk, type InkDoc } from "@/modules/shared/ink/model";
import { cleanRecognizedText } from "@/modules/shared/ink/recognized";

export type InkRow = { data: string; version: number; updated_by: string | null; updated_at: number; recognized: string; row_id: string };
// One surface of a page.
export const surfaceOf = (pageId: string, surface: string) => and(eq(pageInkTable.page_id, pageId), eq(pageInkTable.surface, surface));
// The versions of one surface.
export const versionsOf = (pageId: string, surface: string) => and(eq(pageInkVersionsTable.page_id, pageId), eq(pageInkVersionsTable.surface, surface));
export const stored = async (pageId: string, surface: string): Promise<InkRow | undefined> =>
  (
    await orm
      .select({
        data: pageInkTable.data,
        version: pageInkTable.version,
        updated_by: pageInkTable.updated_by,
        updated_at: pageInkTable.updated_at,
        recognized: pageInkTable.recognized,
        row_id: pageInkTable.row_id,
      })
      .from(pageInkTable)
      .where(surfaceOf(pageId, surface))
      .limit(1)
  )[0];
// A save over a stored surface: everything but its record.
export const INK_UPDATE = {
  data: sql`excluded.data`,
  text: sql`excluded.text`,
  recognized: sql`excluded.recognized`,
  version: sql`excluded.version`,
  updated_by: sql`excluded.updated_by`,
  updated_at: sql`excluded.updated_at`,
};
// Only the surface's own page key is kept.
export function surfaceDoc(doc: InkDoc, surface: string): InkDoc {
  const out = emptyInk();
  if (doc.pages[surface]?.length) out.pages[surface] = doc.pages[surface];
  return out;
}
// Stores ink for a surface as a new version (imports, copies, templates).
export async function writeSurface(pageId: string, surface: string, doc: InkDoc, recognized = "", by: string | null = null, now = Date.now(), row = "") {
  const clean = surfaceDoc(doc, surface);
  const data = serializeInk(clean);
  if (data.length > INK_LIMITS.bytes) throw new HttpError(413, "Zu viel Handschrift auf einer Fläche.");
  const version = ((await stored(pageId, surface))?.version ?? 0) + 1;
  await orm
    .insert(pageInkTable)
    .values({
      page_id: pageId,
      surface,
      data,
      text: inkText(clean).slice(0, 100000),
      recognized: cleanRecognizedText(recognized),
      version,
      updated_by: by,
      updated_at: now,
      row_id: row,
    })
    .onConflictDoUpdate({ target: [pageInkTable.page_id, pageInkTable.surface], set: { ...INK_UPDATE, row_id: sql`excluded.row_id` } });
  await orm.insert(pageInkVersionsTable).values({ page_id: pageId, surface, version, data, created_by: by, created_at: now });
}
// Drawing blocks a document's HTML names (data-ink-block="…").
export function inkBlockIds(html: string) {
  return [...new Set([...html.matchAll(/data-ink-block="([\w-]{1,40})"/g)].map((m) => m[1]))];
}
// ---- Record documents (#812) ----

// New ids for the drawing blocks of a document's HTML (a record duplicated
// in the same database): old id → new id, and the HTML with the new ids.
export function rekeyInkBlocks(html: string, newId: () => string) {
  const ids = new Map<string, string>();
  for (const old of inkBlockIds(html)) ids.set(old, newId());
  if (!ids.size) return { html, ids };
  return { html: html.replace(/data-ink-block="([\w-]{1,40})"/g, (match, old: string) => `data-ink-block="${ids.get(old) ?? old}"`), ids };
}
// Copies the drawing blocks of a record's document to another record
// (`surfaces`: old id → new id; null keeps the ids, for another page).
// Only the record's own surfaces, without versions.
// `files`: attachments of the source → their copies (pictures of files
// without a copy are left out), as in copyPageInk.
export async function copyRecordInk(
  from: { page: string; row: string },
  to: { page: string; row: string },
  surfaces: Map<string, string> | null,
  by: string | null = null,
  files?: Map<string, string>,
) {
  for (const row of await orm
    .select({ surface: pageInkTable.surface, data: pageInkTable.data, recognized: pageInkTable.recognized })
    .from(pageInkTable)
    .where(and(eq(pageInkTable.page_id, from.page), eq(pageInkTable.row_id, from.row)))) {
    const target = surfaces ? surfaces.get(row.surface) : row.surface;
    if (!target || (await stored(to.page, target))) continue;
    const doc = parseInk(row.data);
    const items = (files ? mapInkFiles(doc, (file) => files.get(file) ?? files.get(file.toLowerCase()) ?? null) : doc).pages[row.surface] || [];
    const moved = emptyInk();
    if (items.length) moved.pages[target] = items;
    await writeSurface(to.page, target, moved, row.recognized, by, Date.now(), to.row);
  }
}
// A page becomes a record of a database (modules/databases/page-to-record.ts) or a record
// a page (modules/databases/record-to-page.ts): its drawing blocks keep ids, ink and
// versions.
export async function moveSurfaces(from: { page: string; row: string }, to: { page: string; row: string }) {
  for (const { surface } of await orm
    .select({ surface: pageInkTable.surface })
    .from(pageInkTable)
    .where(and(eq(pageInkTable.page_id, from.page), eq(pageInkTable.row_id, from.row)))) {
    if (from.page !== to.page && (await stored(to.page, surface))) continue;
    await orm.update(pageInkVersionsTable).set({ page_id: to.page }).where(versionsOf(from.page, surface));
    await orm.update(pageInkTable).set({ page_id: to.page, row_id: to.row }).where(surfaceOf(from.page, surface));
  }
}
// The ink of records gone for good: neither a record nor in the trash.
export async function purgeRecordInk() {
  // The surface `of` (page_ink or page_ink_versions) belongs to a record
  // that is neither there nor in the trash.
  const orphan = (of: { page_id: AnyPgColumn; surface: AnyPgColumn }) => {
    const i = alias(pageInkTable, "i");
    return exists(
      orm
        .select({ one: sql`1` })
        .from(i)
        .where(
          and(
            eq(i.page_id, of.page_id),
            eq(i.surface, of.surface),
            ne(i.row_id, ""),
            notExists(orm.select({ one: sql`1` }).from(rowsTable).where(eq(rowsTable.id, i.row_id))),
            notExists(orm.select({ one: sql`1` }).from(rowTrashTable).where(eq(rowTrashTable.id, i.row_id))),
          ),
        ),
    );
  };
  await orm.delete(pageInkVersionsTable).where(orphan(pageInkVersionsTable));
  return await changes(orm.delete(pageInkTable).where(orphan(pageInkTable)));
}
