// The links in the text of pages and records, kept as a table for the
// backlinks (modules/document-model/text-backlinks.ts, #383) instead of a LIKE over all HTML of
// the workspace on every page GET.
//
// text_links holds, per source, what its HTML points at: `p:<id>` for each
// "#page=<id>" in it, `r:<id>` for each "row=<id>" (a record link is
// "#page=<database>&amp;row=<record>"). A source is a page's document
// (page_id, row_id '') or a record's text (page_id '', row_id: its record
// document, else the legacy rows.content) – the same HTML the scan read.
//
// Triggers (modules/platform/db.ts, schema 107) only mark changed sources in
// text_link_dirty – whatever writes documents, records or record documents
// (saves, imports, templates, restores, older versions) – and drop the
// links of deleted ones; drainTextLinks() reads the marked sources again
// before backlinks are looked up. Schema 108's data step marks them all once.
import { and, asc, eq, sql } from "drizzle-orm";
import { run, transaction } from "@/modules/platform/db";
import { orm } from "@/modules/platform/orm";
import { documentsTable } from "@/modules/platform/db-schema/documents";
import { rowDocumentsTable } from "@/modules/platform/db-schema/row-documents";
import { rowsTable } from "@/modules/platform/db-schema/rows";
import { textLinkDirtyTable } from "./db-schema/text-link-dirty";
import { textLinksTable } from "./db-schema/text-links";
import { readerThread } from "@/modules/platform/db-driver/context";

// The characters of a page or record id (UUIDs); an id with others is
// looked up by the scan (modules/document-model/text-backlinks.ts).
export const LINK_ID = /^[A-Za-z0-9_-]+$/;
const PAGE_TOKEN = /#page=([A-Za-z0-9_-]+)/g;
const ROW_TOKEN = /row=([A-Za-z0-9_-]+)/g;

// What a piece of HTML links to, each target once.
export function linkTargets(html: string): string[] {
  const targets = new Set<string>();
  if (html.includes("#page=")) for (const m of html.matchAll(PAGE_TOKEN)) targets.add(`p:${m[1]}`);
  if (html.includes("row=")) for (const m of html.matchAll(ROW_TOKEN)) targets.add(`r:${m[1]}`);
  return [...targets];
}

const BATCH = 200;
// Reads the marked sources again: the table is current afterwards. Cheap
// when nothing is marked (one indexed read, no write). A worker thread
// (modules/platform/worker-pool.ts) only reads: it takes the table as the request
// thread left it – opening a database drains it there before handing the
// work over (modules/databases/page-open.ts); typing elsewhere marks sources all the time.
export async function drainTextLinks() {
  if (readerThread()) return;
  for (;;) {
    const dirty = textLinkDirtyTable,
      links = textLinksTable;
    if (!(await orm.select({ dirty: sql`1` }).from(dirty).limit(1)).length) return;
    await transaction(async () => {
      for (const source of await orm
        .select({ page_id: dirty.page_id, row_id: dirty.row_id })
        .from(dirty)
        .orderBy(asc(dirty.page_id), asc(dirty.row_id))
        .limit(BATCH)) {
        // The mark goes first: a change that comes in meanwhile marks the
        // source again (PostgreSQL: another instance's save).
        await orm.delete(dirty).where(and(eq(dirty.page_id, source.page_id), eq(dirty.row_id, source.row_id)));
        await orm.delete(links).where(and(eq(links.page_id, source.page_id), eq(links.row_id, source.row_id)));
        const r = rowsTable,
          rd = rowDocumentsTable;
        const html = source.row_id
          ? (await orm
              .select({ html: sql<string>`coalesce(${rd.html}, ${r.content}, '')` })
              .from(r)
              .leftJoin(rd, eq(rd.row_id, r.id))
              .where(eq(r.id, source.row_id))
              .limit(1))[0]?.html
          : (await orm.select({ html: documentsTable.html }).from(documentsTable).where(eq(documentsTable.page_id, source.page_id)).limit(1))[0]?.html;
        for (const target of linkTargets(html || ""))
          await orm.insert(links).values({ page_id: source.page_id, row_id: source.row_id, target }).onConflictDoNothing();
      }
    });
  }
}

// Schema 108's data step: every source once. Raw: a bulk data step.
export async function markAllTextLinks() {
  await run("INSERT INTO text_link_dirty(page_id,row_id) SELECT page_id,'' FROM documents WHERE true ON CONFLICT DO NOTHING");
  await run("INSERT INTO text_link_dirty(page_id,row_id) SELECT '',id FROM rows WHERE COALESCE(content,'')<>'' ON CONFLICT DO NOTHING");
  await run("INSERT INTO text_link_dirty(page_id,row_id) SELECT '',row_id FROM row_documents WHERE true ON CONFLICT DO NOTHING");
}
